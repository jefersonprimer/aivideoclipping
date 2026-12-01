import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { storage } from '../storage.ts';
import type {
  Clip,
  EnhanceAudioAnalysis,
  EnhanceAudioAppliedParams,
  EnhanceAudioConfig,
  EnhanceAudioProgressEvent,
} from '../types.ts';
import {
  analyzeAudioForEnhance,
  clampNumber,
  computeAdaptiveDspPlan,
  computeEnhanceAudioHash,
  createDefaultEnhanceAudioConfig,
  EnhanceAudioCancelledError,
  runCancellableProcess,
  sanitizeEnhanceAudioConfig,
} from './AudioAnalyzer.ts';
import {
  resolveDenoiserBackend,
  type ResolvedDenoiserEngine,
} from './DenoiserBackends.ts';

const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

const activeAbortControllers = new Map<string, AbortController>();
const progressListeners = new Map<string, Set<(ev: EnhanceAudioProgressEvent) => void>>();
const latestProgressByClip = new Map<string, EnhanceAudioProgressEvent>();

function isValidId(value: string): boolean {
  return /^[a-zA-Z0-9_-]+$/.test(value);
}

export function getEnhanceAudioRelativeCachePath(
  projectId: string,
  clipId: string,
  cacheHash: string
): string {
  if (!isValidId(projectId) || !isValidId(clipId) || !/^[a-f0-9]{8,64}$/i.test(cacheHash)) {
    throw new Error('Identificador inválido para cache de áudio aprimorado.');
  }
  return path.join('audio_enhanced', projectId, `${clipId}-${cacheHash}.wav`);
}

export function resolveSafeEnhanceAudioFilePath(relativePath: string): string {
  const baseDir = path.resolve(storage.rootDir);
  const absPath = path.resolve(storage.resolveSafePath(relativePath));
  if (!absPath.startsWith(baseDir + path.sep)) {
    throw new Error('Caminho de áudio fora do diretório de armazenamento.');
  }
  return absPath;
}

export function emitEnhanceAudioProgress(event: EnhanceAudioProgressEvent): void {
  latestProgressByClip.set(event.clipId, event);
  const subs = progressListeners.get(event.clipId);
  if (subs) {
    subs.forEach((cb) => cb(event));
  }
}

export function getLatestEnhanceAudioProgress(
  clipId: string
): EnhanceAudioProgressEvent | undefined {
  return latestProgressByClip.get(clipId);
}

export function subscribeEnhanceAudioProgress(
  clipId: string,
  listener: (ev: EnhanceAudioProgressEvent) => void
): () => void {
  let listeners = progressListeners.get(clipId);
  if (!listeners) {
    listeners = new Set();
    progressListeners.set(clipId, listeners);
  }
  listeners.add(listener);
  return () => {
    listeners?.delete(listener);
    if (listeners && listeners.size === 0) {
      progressListeners.delete(clipId);
    }
  };
}

export function cancelEnhanceAudioTask(clipId: string): boolean {
  const controller = activeAbortControllers.get(clipId);
  if (!controller) return false;
  controller.abort();
  return true;
}

export function isEnhanceAudioProcessing(clipId: string): boolean {
  return activeAbortControllers.has(clipId);
}

export function buildPreNormVoiceFilters(
  analysis: EnhanceAudioAnalysis,
  plan: EnhanceAudioAppliedParams,
  config: Pick<EnhanceAudioConfig, 'voiceIntensity'>
): string[] {
  const filters: string[] = [];

  if (plan.deMudDb < -0.2) {
    filters.push(`equalizer=f=260:t=q:w=1.3:g=${plan.deMudDb.toFixed(1)}`);
  }
  if (plan.presenceBoostDb > 0.2) {
    filters.push(`equalizer=f=3000:t=q:w=1.2:g=${plan.presenceBoostDb.toFixed(1)}`);
  }
  if (plan.airBoostDb > 0.2) {
    filters.push(`equalizer=f=4800:t=q:w=1.4:g=${plan.airBoostDb.toFixed(1)}`);
  }

  if (config.voiceIntensity > 5 || analysis.dynamicRangeDb > 10) {
    filters.push(
      `acompressor=threshold=${plan.compressionThresholdDb.toFixed(1)}dB:ratio=${plan.compressionRatio.toFixed(1)}:attack=12:release=110:knee=2.8`
    );
  }

  return filters;
}

interface LoudnormStats {
  input_i: string;
  input_tp: string;
  input_lra: string;
  input_thresh: string;
  target_offset: string;
}

function parseLoudnormStats(stderr: string): LoudnormStats | null {
  const start = stderr.lastIndexOf('{');
  const end = stderr.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(stderr.slice(start, end + 1)) as Partial<LoudnormStats>;
    if (
      typeof parsed.input_i === 'string' &&
      typeof parsed.input_tp === 'string' &&
      typeof parsed.input_lra === 'string' &&
      typeof parsed.input_thresh === 'string' &&
      typeof parsed.target_offset === 'string'
    ) {
      const numericI = Number(parsed.input_i);
      if (!Number.isFinite(numericI) || numericI <= -65) {
        return null;
      }
      return {
        input_i: parsed.input_i,
        input_tp: parsed.input_tp,
        input_lra: parsed.input_lra,
        input_thresh: parsed.input_thresh,
        target_offset: parsed.target_offset,
      };
    }
  } catch {
    return null;
  }
  return null;
}

export function buildPostDenoiseVoiceEnhancementFilters(
  analysis: EnhanceAudioAnalysis,
  plan: EnhanceAudioAppliedParams,
  config: Pick<EnhanceAudioConfig, 'voiceIntensity' | 'volumeDb'>,
  measured?: LoudnormStats | null
): string[] {
  const filters = buildPreNormVoiceFilters(analysis, plan, config);

  if (measured) {
    filters.push(
      `loudnorm=I=${plan.targetLufs}:TP=-1.5:LRA=11:measured_I=${measured.input_i}:measured_TP=${measured.input_tp}:measured_LRA=${measured.input_lra}:measured_thresh=${measured.input_thresh}:offset=${measured.target_offset}:linear=true`
    );
  } else {
    // Fallback if stream is near-silent or unmeasurable
    filters.push(`loudnorm=I=${plan.targetLufs}:TP=-1.5:LRA=11`);
  }

  if (Math.abs(config.volumeDb) >= 0.2) {
    const clampedVol = clampNumber(config.volumeDb, -12, 12);
    filters.push(`volume=${clampedVol.toFixed(1)}dB`);
  }

  filters.push('alimiter=limit=0.95:attack=5:release=50');
  filters.push('aresample=48000:async=1:first_pts=0');

  return filters;
}

async function extractClipSliceWav(params: {
  mediaPath: string;
  outWavPath: string;
  startTime: number;
  durationSec: number;
  signal?: AbortSignal;
}): Promise<void> {
  const { mediaPath, outWavPath, startTime, durationSec, signal } = params;
  await fs.promises.mkdir(path.dirname(outWavPath), { recursive: true });
  await runCancellableProcess(
    FFMPEG_PATH,
    [
      '-y',
      '-ss',
      Math.max(0, startTime).toFixed(3),
      '-t',
      Math.max(0.25, durationSec).toFixed(3),
      '-i',
      mediaPath,
      '-vn',
      '-sn',
      '-dn',
      '-af',
      'aresample=48000:async=1:first_pts=0',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-t',
      Math.max(0.25, durationSec).toFixed(3),
      '-c:a',
      'pcm_s16le',
      outWavPath,
    ],
    signal,
    120_000
  );
}

export async function processEnhanceAudioForClip(params: {
  projectId: string;
  clipId: string;
  mediaId: string;
  mediaPath: string;
  hasAudio: boolean;
  startTime: number;
  endTime: number;
  config?: Partial<EnhanceAudioConfig>;
  force?: boolean;
  onProgress?: (ev: EnhanceAudioProgressEvent) => void;
}): Promise<{ config: EnhanceAudioConfig; wavPath: string }> {
  const {
    projectId,
    clipId,
    mediaId,
    mediaPath,
    hasAudio,
    startTime,
    endTime,
    force = false,
  } = params;

  if (!hasAudio) {
    throw new Error('A mídia selecionada não possui faixa de áudio.');
  }
  if (!fs.existsSync(mediaPath)) {
    throw new Error('Arquivo de mídia original não encontrado.');
  }

  // Cancel any prior active job for this clip cleanly before starting
  const existing = activeAbortControllers.get(clipId);
  if (existing) {
    existing.abort();
  }
  const controller = new AbortController();
  activeAbortControllers.set(clipId, controller);

  const sanitized = sanitizeEnhanceAudioConfig({
    ...(params.config ?? {}),
    enabled: true,
    status: 'processing',
  });

  const emit = (
    status: EnhanceAudioConfig['status'],
    stage: NonNullable<EnhanceAudioConfig['progressStage']>,
    progressPct: number,
    message: string,
    engine?: ResolvedDenoiserEngine
  ) => {
    const payload: EnhanceAudioProgressEvent = {
      clipId,
      status,
      stage,
      progressPct,
      message,
      engine,
    };
    emitEnhanceAudioProgress(payload);
    params.onProgress?.(payload);
  };

  const cacheHash = computeEnhanceAudioHash({
    mediaId,
    startTime,
    endTime,
    noiseIntensity: sanitized.noiseIntensity,
    voiceIntensity: sanitized.voiceIntensity,
    volumeDb: sanitized.volumeDb,
    engine: sanitized.engine,
  });

  const cacheRelPath = getEnhanceAudioRelativeCachePath(projectId, clipId, cacheHash);
  const cacheAbsPath = resolveSafeEnhanceAudioFilePath(cacheRelPath);

  if (
    !force &&
    fs.existsSync(cacheAbsPath) &&
    fs.statSync(cacheAbsPath).size > 2048 &&
    sanitized.analysis &&
    sanitized.appliedParams
  ) {
    const resolved = await resolveDenoiserBackend(sanitized.engine);
    emit('ready', 'done', 100, 'Áudio aprimorado recuperado do cache.', resolved.id);
    activeAbortControllers.delete(clipId);
    return {
      wavPath: cacheAbsPath,
      config: {
        ...sanitized,
        enabled: true,
        resolvedEngine: sanitized.resolvedEngine ?? resolved.id,
        status: 'ready',
        progressPct: 100,
        progressStage: 'done',
        progressMessage: 'Áudio aprimorado pronto (cache).',
        cacheHash,
        cachedRelativePath: cacheRelPath,
        error: undefined,
      },
    };
  }

  const workId = crypto.randomUUID().slice(0, 8);
  const workDir = path.dirname(cacheAbsPath);
  const sliceWavPath = path.join(workDir, `.tmp-${clipId}-${workId}-slice.wav`);
  const denoisedWavPath = path.join(workDir, `.tmp-${clipId}-${workId}-denoised.wav`);
  const finalTmpWavPath = path.join(workDir, `.tmp-${clipId}-${workId}-final.wav`);
  const sourceDuration = Math.max(0.25, endTime - startTime);

  try {
    await fs.promises.mkdir(workDir, { recursive: true });

    emit('processing', 'analyzing', 12, 'Extraindo trecho de áudio e analisando perfil acústico...');
    await extractClipSliceWav({
      mediaPath,
      outWavPath: sliceWavPath,
      startTime,
      durationSec: sourceDuration,
      signal: controller.signal,
    });

    const analysis = await analyzeAudioForEnhance({
      mediaPath: sliceWavPath,
      signal: controller.signal,
    });
    const plan = computeAdaptiveDspPlan(analysis, sanitized);
    const backend = await resolveDenoiserBackend(sanitized.engine);

    emit(
      'processing',
      'denoising',
      45,
      `Reduzindo ruídos com ${backend.label}...`,
      backend.id
    );

    await backend.denoiseWav({
      inputWavPath: sliceWavPath,
      outputWavPath: denoisedWavPath,
      analysis,
      plan,
      config: sanitized,
      signal: controller.signal,
    });

    emit(
      'processing',
      'enhancing',
      74,
      'Aplicando equalização vocal adaptativa e clareza...',
      backend.id
    );

    const preNormFilters = buildPreNormVoiceFilters(analysis, plan, sanitized);
    const measureChain = [
      ...preNormFilters,
      `loudnorm=I=${plan.targetLufs}:TP=-1.5:LRA=11:print_format=json`,
    ];

    emit(
      'processing',
      'normalizing',
      82,
      'Medindo loudness (LUFS) e aplicando normalização linear sem elevar ruído...',
      backend.id
    );

    const { stderr: normMeasureStderr } = await runCancellableProcess(
      FFMPEG_PATH,
      ['-y', '-i', denoisedWavPath, '-af', measureChain.join(','), '-f', 'null', '-'],
      controller.signal,
      120_000
    );
    const measuredStats = parseLoudnormStats(normMeasureStderr);
    const postFilters = buildPostDenoiseVoiceEnhancementFilters(
      analysis,
      plan,
      sanitized,
      measuredStats
    );

    await runCancellableProcess(
      FFMPEG_PATH,
      [
        '-y',
        '-i',
        denoisedWavPath,
        '-af',
        postFilters.join(','),
        '-ar',
        '48000',
        '-ac',
        '2',
        '-t',
        sourceDuration.toFixed(3),
        '-c:a',
        'pcm_s16le',
        finalTmpWavPath,
      ],
      controller.signal,
      120_000
    );

    if (!fs.existsSync(finalTmpWavPath) || fs.statSync(finalTmpWavPath).size < 1024) {
      throw new Error('FFmpeg gerou um arquivo de áudio aprimorado vazio.');
    }

    await fs.promises.rename(finalTmpWavPath, cacheAbsPath);

    // Clean stale cached audio files from previous hashes for the same clip
    try {
      const files = await fs.promises.readdir(workDir);
      await Promise.all(
        files
          .filter(
            (name) =>
              name.startsWith(`${clipId}-`) &&
              name.endsWith('.wav') &&
              path.join(workDir, name) !== cacheAbsPath
          )
          .map((name) => fs.promises.unlink(path.join(workDir, name)).catch(() => undefined))
      );
    } catch {
      // Ignore cleanup errors
    }

    emit('ready', 'done', 100, 'Áudio aprimorado pronto para comparação e exportação.', backend.id);

    const nextConfig: EnhanceAudioConfig = {
      ...sanitized,
      enabled: true,
      resolvedEngine: backend.id,
      status: 'ready',
      progressPct: 100,
      progressStage: 'done',
      progressMessage: 'Áudio aprimorado pronto.',
      cacheHash,
      cachedRelativePath: cacheRelPath,
      lastProcessedAt: new Date().toISOString(),
      error: undefined,
      analysis,
      appliedParams: plan,
    };

    return { config: nextConfig, wavPath: cacheAbsPath };
  } catch (err) {
    if (err instanceof EnhanceAudioCancelledError) {
      emit('cancelled', 'cancelled', 0, 'Processamento cancelado pelo usuário.');
    } else {
      emit(
        'error',
        'error',
        0,
        err instanceof Error ? err.message : 'Falha ao processar melhoria de áudio.'
      );
    }
    throw err;
  } finally {
    if (activeAbortControllers.get(clipId) === controller) {
      activeAbortControllers.delete(clipId);
    }
    await Promise.all([
      fs.promises.unlink(sliceWavPath).catch(() => undefined),
      fs.promises.unlink(denoisedWavPath).catch(() => undefined),
      fs.promises.unlink(finalTmpWavPath).catch(() => undefined),
    ]);
  }
}

export function resolveExistingEnhancedAudioPath(clip: Clip): string | null {
  const cfg = clip.enhanceAudio;
  if (!cfg?.enabled || !cfg.cachedRelativePath || !cfg.cacheHash) {
    return null;
  }
  const expectedRel = getEnhanceAudioRelativeCachePath(clip.projectId, clip.id, cfg.cacheHash);
  if (path.normalize(cfg.cachedRelativePath) !== path.normalize(expectedRel)) {
    return null;
  }
  const absPath = resolveSafeEnhanceAudioFilePath(expectedRel);
  if (!fs.existsSync(absPath) || fs.statSync(absPath).size < 2048) {
    return null;
  }
  return absPath;
}

export async function ensureEnhancedAudioForClip(params: {
  clip: Clip;
  mediaPath: string;
  hasAudio: boolean;
}): Promise<{ config: EnhanceAudioConfig; wavPath: string } | null> {
  const { clip, mediaPath, hasAudio } = params;
  const shouldEnhance = Boolean(clip.enhanceAudio?.enabled || clip.enhancements?.enhanceAudio);
  if (!shouldEnhance || !hasAudio || !fs.existsSync(mediaPath)) {
    return null;
  }

  const baseConfig = sanitizeEnhanceAudioConfig({
    ...(clip.enhanceAudio ?? createDefaultEnhanceAudioConfig()),
    enabled: true,
  });

  const expectedHash = computeEnhanceAudioHash({
    mediaId: clip.mediaId,
    startTime: clip.startTime,
    endTime: clip.endTime,
    noiseIntensity: baseConfig.noiseIntensity,
    voiceIntensity: baseConfig.voiceIntensity,
    volumeDb: baseConfig.volumeDb,
    engine: baseConfig.engine,
  });

  if (
    baseConfig.cacheHash === expectedHash &&
    baseConfig.cachedRelativePath
  ) {
    try {
      const candidate = resolveSafeEnhanceAudioFilePath(baseConfig.cachedRelativePath);
      if (fs.existsSync(candidate) && fs.statSync(candidate).size > 2048) {
        return { config: baseConfig, wavPath: candidate };
      }
    } catch {
      // Rebuild below
    }
  }

  const res = await processEnhanceAudioForClip({
    projectId: clip.projectId,
    clipId: clip.id,
    mediaId: clip.mediaId,
    mediaPath,
    hasAudio,
    startTime: clip.startTime,
    endTime: clip.endTime,
    config: baseConfig,
  });
  clip.enhanceAudio = res.config;
  if (clip.enhancements) {
    clip.enhancements.enhanceAudio = true;
  }
  return res;
}

export function restoreOriginalAudioForClip(clip: Clip): EnhanceAudioConfig {
  cancelEnhanceAudioTask(clip.id);
  const next = sanitizeEnhanceAudioConfig({
    ...(clip.enhanceAudio ?? createDefaultEnhanceAudioConfig()),
    enabled: false,
    status: 'idle',
    progressPct: 0,
    progressStage: 'idle',
    progressMessage: 'Áudio original restaurado.',
    error: undefined,
  });
  clip.enhanceAudio = next;
  if (clip.enhancements) {
    clip.enhancements.enhanceAudio = false;
  }
  emitEnhanceAudioProgress({
    clipId: clip.id,
    status: 'idle',
    stage: 'idle',
    progressPct: 0,
    message: 'Áudio original restaurado.',
  });
  return next;
}
