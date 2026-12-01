import { spawn } from 'child_process';
import crypto from 'crypto';
import type {
  EnhanceAudioAnalysis,
  EnhanceAudioAppliedParams,
  EnhanceAudioConfig,
  EnhanceAudioEngine,
  EnhanceAudioNoiseIntensity,
} from '../types.ts';

const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';
const FFPROBE_PATH = process.env.FFPROBE_PATH || '/usr/bin/ffprobe';
const CACHE_SCHEMA_VERSION = 'v1';

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function sanitizeEnhanceAudioConfig(
  incoming?: Partial<EnhanceAudioConfig>,
  fallback?: EnhanceAudioConfig
): EnhanceAudioConfig {
  const base = fallback ?? createDefaultEnhanceAudioConfig();
  const noiseIntensity: EnhanceAudioNoiseIntensity =
    incoming?.noiseIntensity === 'low' ||
    incoming?.noiseIntensity === 'medium' ||
    incoming?.noiseIntensity === 'high'
      ? incoming.noiseIntensity
      : base.noiseIntensity;

  const engine: EnhanceAudioEngine =
    incoming?.engine === 'auto' ||
    incoming?.engine === 'ffmpeg_adaptive' ||
    incoming?.engine === 'rnnoise' ||
    incoming?.engine === 'deepfilternet'
      ? incoming.engine
      : base.engine;

  const voiceIntensity =
    typeof incoming?.voiceIntensity === 'number' && Number.isFinite(incoming.voiceIntensity)
      ? Math.round(clampNumber(incoming.voiceIntensity, 0, 100))
      : base.voiceIntensity;

  const volumeDb =
    typeof incoming?.volumeDb === 'number' && Number.isFinite(incoming.volumeDb)
      ? Math.round(clampNumber(incoming.volumeDb, -12, 12) * 2) / 2
      : base.volumeDb;

  return {
    ...base,
    ...incoming,
    enabled: typeof incoming?.enabled === 'boolean' ? incoming.enabled : base.enabled,
    noiseIntensity,
    voiceIntensity,
    volumeDb,
    engine,
    status: incoming?.status ?? base.status,
  };
}

export function createDefaultEnhanceAudioConfig(
  overrides?: Partial<EnhanceAudioConfig>
): EnhanceAudioConfig {
  const base: EnhanceAudioConfig = {
    enabled: false,
    noiseIntensity: 'medium',
    voiceIntensity: 70,
    volumeDb: 0,
    engine: 'auto',
    status: 'idle',
    progressPct: 0,
    progressStage: 'idle',
    progressMessage: '',
  };
  return overrides ? sanitizeEnhanceAudioConfig(overrides, base) : base;
}

export function computeEnhanceAudioHash(params: {
  mediaId: string;
  startTime: number;
  endTime: number;
  noiseIntensity: EnhanceAudioNoiseIntensity;
  voiceIntensity: number;
  volumeDb: number;
  engine: EnhanceAudioEngine;
}): string {
  const payload = JSON.stringify({
    v: CACHE_SCHEMA_VERSION,
    mediaId: params.mediaId,
    startTime: Number(params.startTime.toFixed(2)),
    endTime: Number(params.endTime.toFixed(2)),
    noiseIntensity: params.noiseIntensity,
    voiceIntensity: Math.round(params.voiceIntensity),
    volumeDb: Number(params.volumeDb.toFixed(1)),
    engine: params.engine,
  });
  return crypto.createHash('sha256').update(payload).digest('hex').slice(0, 16);
}

export class EnhanceAudioCancelledError extends Error {
  constructor(message = 'Processamento de áudio cancelado pelo usuário.') {
    super(message);
    this.name = 'EnhanceAudioCancelledError';
  }
}

export async function runCancellableProcess(
  bin: string,
  args: string[],
  signal?: AbortSignal,
  timeoutMs = 180_000
): Promise<{ stdout: string; stderr: string }> {
  if (signal?.aborted) {
    throw new EnhanceAudioCancelledError();
  }

  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let totalStdout = 0;
    let totalStderr = 0;
    const maxBytes = 16 * 1024 * 1024;
    let settled = false;

    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        child.kill('SIGKILL');
      } catch {
        // Ignore kill error if already exited
      }
      reject(new EnhanceAudioCancelledError());
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        child.kill('SIGKILL');
      } catch {
        // Ignore kill error
      }
      reject(new Error(`Tempo limite excedido ao executar ${bin}.`));
    }, timeoutMs);

    signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout.on('data', (chunk: Buffer) => {
      if (totalStdout < maxBytes) {
        stdoutChunks.push(chunk);
        totalStdout += chunk.length;
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      if (totalStderr < maxBytes) {
        stderrChunks.push(chunk);
        totalStderr += chunk.length;
      }
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      cleanup();
      const stdout = Buffer.concat(stdoutChunks).toString('utf-8');
      const stderr = Buffer.concat(stderrChunks).toString('utf-8');
      if (signal?.aborted) {
        reject(new EnhanceAudioCancelledError());
        return;
      }
      if (code !== 0) {
        reject(new Error(stderr.slice(-1200) || `${bin} encerrou com código ${code}.`));
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

async function probeAudioStream(
  mediaPath: string,
  signal?: AbortSignal
): Promise<{ sampleRate: number; channels: number; durationSec: number }> {
  try {
    const { stdout } = await runCancellableProcess(
      FFPROBE_PATH,
      [
        '-v',
        'error',
        '-select_streams',
        'a:0',
        '-show_entries',
        'stream=sample_rate,channels,duration:format=duration',
        '-of',
        'json',
        mediaPath,
      ],
      signal,
      20_000
    );
    const parsed = JSON.parse(stdout) as {
      streams?: Array<{ sample_rate?: string; channels?: number; duration?: string }>;
      format?: { duration?: string };
    };
    const stream = parsed.streams?.[0];
    const sampleRate = Math.max(8000, Number(stream?.sample_rate) || 48000);
    const channels = Math.max(1, Math.min(8, Number(stream?.channels) || 2));
    const durationSec = Math.max(
      0.1,
      Number(stream?.duration) || Number(parsed.format?.duration) || 1
    );
    return { sampleRate, channels, durationSec };
  } catch (err) {
    if (err instanceof EnhanceAudioCancelledError) throw err;
    return { sampleRate: 48000, channels: 2, durationSec: 1 };
  }
}

interface ParsedAstatsBlock {
  rmsDb?: number;
  peakDb?: number;
  noiseFloorDb?: number;
  flatFactor?: number;
}

function parseAstatsBlocks(stderr: string): ParsedAstatsBlock[] {
  const blocks = new Map<number, ParsedAstatsBlock>();
  const lines = stderr.split(/\r?\n/);

  for (const line of lines) {
    const tagMatch = line.match(/\[Parsed_astats_(\d+)\s+@/);
    if (!tagMatch) continue;
    const tagIndex = Number(tagMatch[1]);
    let entry = blocks.get(tagIndex);
    if (!entry) {
      entry = {};
      blocks.set(tagIndex, entry);
    }

    const rmsMatch = line.match(/RMS level dB:\s*([-\d.]+|-inf)/i);
    if (rmsMatch) {
      entry.rmsDb = rmsMatch[1] === '-inf' ? -96 : Number(rmsMatch[1]);
    }
    const peakMatch = line.match(/Peak level dB:\s*([-\d.]+|-inf)/i);
    if (peakMatch) {
      entry.peakDb = peakMatch[1] === '-inf' ? -96 : Number(peakMatch[1]);
    }
    const nfMatch = line.match(/Noise floor dB:\s*([-\d.]+|-inf)/i);
    if (nfMatch) {
      entry.noiseFloorDb = nfMatch[1] === '-inf' ? -96 : Number(nfMatch[1]);
    }
    const flatMatch = line.match(/Flat factor:\s*([\d.]+)/i);
    if (flatMatch) {
      entry.flatFactor = Number(flatMatch[1]);
    }
  }

  return Array.from(blocks.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, block]) => block);
}

function parseSilenceDuration(stderr: string): number {
  let total = 0;
  const regex = /silence_duration:\s*([\d.]+)/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(stderr)) !== null) {
    const val = Number(match[1]);
    if (Number.isFinite(val) && val > 0) total += val;
  }
  return total;
}

function classifyNoiseProfile(params: {
  noiseFloorDb: number;
  estimatedSnrDb: number;
  humRatio: number;
  hissRatio: number;
  clippingCount: number;
}): string {
  const { estimatedSnrDb, humRatio, hissRatio, clippingCount } = params;
  if (clippingCount > 8) return 'Picos próximos de saturação';
  if (humRatio > 0.38 && hissRatio > 0.28) return 'Ventilador / ar-condicionado + chiado';
  if (humRatio > 0.35) return 'Zumbido grave (ventilador / AC / rede elétrica)';
  if (hissRatio > 0.3) return 'Chiado eletrônico / estática de microfone';
  if (estimatedSnrDb < 16) return 'Ruído ambiente moderado a alto';
  if (estimatedSnrDb < 26) return 'Ruído de sala leve';
  return 'Fala limpa (pouco ruído de fundo)';
}

export async function analyzeAudioForEnhance(params: {
  mediaPath: string;
  startTime?: number;
  endTime?: number;
  signal?: AbortSignal;
}): Promise<EnhanceAudioAnalysis> {
  const { mediaPath, signal } = params;
  const probe = await probeAudioStream(mediaPath, signal);
  const startTime = Math.max(0, params.startTime ?? 0);
  const sliceDuration =
    params.endTime && params.endTime > startTime
      ? Math.max(0.25, params.endTime - startTime)
      : probe.durationSec;

  const args: string[] = ['-hide_banner'];
  if (startTime > 0) {
    args.push('-ss', startTime.toFixed(3));
  }
  if (params.endTime && params.endTime > startTime) {
    args.push('-t', sliceDuration.toFixed(3));
  }
  args.push(
    '-i',
    mediaPath,
    '-vn',
    '-sn',
    '-dn',
    '-filter_complex',
    [
      '[0:a]aresample=48000,aformat=channel_layouts=mono,asplit=4[all][low][mid][high]',
      '[all]astats=measure_perchannel=0:measure_overall=RMS_level+Peak_level+Noise_floor+Flat_factor,silencedetect=noise=-38dB:d=0.35[a0]',
      '[low]bandpass=f=110:width_type=h:w=140,astats=measure_perchannel=0:measure_overall=RMS_level[a1]',
      '[mid]bandpass=f=2200:width_type=h:w=2200,astats=measure_perchannel=0:measure_overall=RMS_level[a2]',
      '[high]highpass=f=7500,astats=measure_perchannel=0:measure_overall=RMS_level[a3]',
    ].join(';'),
    '-map',
    '[a0]',
    '-f',
    'null',
    '-',
    '-map',
    '[a1]',
    '-f',
    'null',
    '-',
    '-map',
    '[a2]',
    '-f',
    'null',
    '-',
    '-map',
    '[a3]',
    '-f',
    'null',
    '-'
  );

  const { stderr } = await runCancellableProcess(FFMPEG_PATH, args, signal, 120_000);
  const blocks = parseAstatsBlocks(stderr);

  // Blocks come in parser creation order: [all, low, mid, high]
  const overall = blocks[0] ?? {};
  const lowBlock = blocks[1] ?? {};
  const midBlock = blocks[2] ?? {};
  const highBlock = blocks[3] ?? {};

  const speechRmsDb = clampNumber(
    Number.isFinite(overall.rmsDb) ? overall.rmsDb! : -24,
    -80,
    -1
  );
  const peakDb = clampNumber(
    Number.isFinite(overall.peakDb) ? overall.peakDb! : -6,
    -80,
    0
  );
  const rawNoiseFloor =
    Number.isFinite(overall.noiseFloorDb) && overall.noiseFloorDb! > -90
      ? overall.noiseFloorDb!
      : speechRmsDb - 26;
  const noiseFloorDb = clampNumber(
    Math.min(rawNoiseFloor, speechRmsDb - 4),
    -85,
    -12
  );

  const lowRmsDb = clampNumber(
    Number.isFinite(lowBlock.rmsDb) ? lowBlock.rmsDb! : speechRmsDb - 14,
    -96,
    0
  );
  const midRmsDb = clampNumber(
    Number.isFinite(midBlock.rmsDb) ? midBlock.rmsDb! : speechRmsDb - 4,
    -96,
    0
  );
  const highRmsDb = clampNumber(
    Number.isFinite(highBlock.rmsDb) ? highBlock.rmsDb! : speechRmsDb - 22,
    -96,
    0
  );

  const dynamicRangeDb = Number(clampNumber(peakDb - speechRmsDb, 1, 40).toFixed(1));
  const estimatedSnrDb = Number(clampNumber(speechRmsDb - noiseFloorDb, 3, 55).toFixed(1));

  // Relative band ratios in 0..1 domain
  const humRatio = Number(
    clampNumber((lowRmsDb - midRmsDb + 16) / 22, 0, 1).toFixed(2)
  );
  const hissRatio = Number(
    clampNumber((highRmsDb - midRmsDb + 20) / 20, 0, 1).toFixed(2)
  );
  const muffledScore = Number(
    clampNumber((lowRmsDb - midRmsDb + 12) / 18, 0, 1).toFixed(2)
  );

  const silenceSec = parseSilenceDuration(stderr);
  const silenceRatio = Number(
    clampNumber(silenceSec / Math.max(0.25, sliceDuration), 0, 0.95).toFixed(2)
  );

  const flatFactor = Number.isFinite(overall.flatFactor) ? overall.flatFactor! : 0;
  const clippingCount =
    peakDb >= -0.25
      ? Math.max(6, Math.round(flatFactor * 100) + 6)
      : Math.round(flatFactor * 40);

  return {
    durationSec: Number(sliceDuration.toFixed(2)),
    sampleRate: probe.sampleRate,
    channels: probe.channels,
    noiseFloorDb: Number(noiseFloorDb.toFixed(1)),
    speechRmsDb: Number(speechRmsDb.toFixed(1)),
    peakDb: Number(peakDb.toFixed(1)),
    dynamicRangeDb,
    estimatedSnrDb,
    humRatio,
    hissRatio,
    muffledScore,
    clippingCount,
    silenceRatio,
    noiseTypeLabel: classifyNoiseProfile({
      noiseFloorDb,
      estimatedSnrDb,
      humRatio,
      hissRatio,
      clippingCount,
    }),
  };
}

export function computeAdaptiveDspPlan(
  analysis: EnhanceAudioAnalysis,
  config: Pick<EnhanceAudioConfig, 'noiseIntensity' | 'voiceIntensity'>
): EnhanceAudioAppliedParams {
  const voiceScale = clampNumber(config.voiceIntensity / 100, 0, 1);

  const highpassHz =
    analysis.humRatio > 0.48
      ? 105
      : analysis.humRatio > 0.24
        ? 90
        : 78;

  const intensityNr =
    config.noiseIntensity === 'low'
      ? 8.5
      : config.noiseIntensity === 'high'
        ? 22
        : 14.5;

  // Avoid overly aggressive NR on clean voice so natural timbre stays intact
  const snrCap =
    analysis.estimatedSnrDb >= 32
      ? 11
      : analysis.estimatedSnrDb >= 22
        ? 18
        : 28;
  const denoiseNrDb = Number(
    clampNumber(Math.min(intensityNr + (analysis.estimatedSnrDb < 18 ? 4 : 0), snrCap), 6, 28).toFixed(1)
  );

  // Set noise floor threshold near detected floor + headroom so afftdn tn=1 suppresses room/fan noise cleanly
  const denoiseFloorDb = Number(
    clampNumber(
      Math.max(-48, Math.min(-22, analysis.noiseFloorDb + (config.noiseIntensity === 'high' ? 12 : 7))),
      -52,
      -20
    ).toFixed(1)
  );

  const useAnlmdn =
    config.noiseIntensity !== 'low' &&
    (analysis.estimatedSnrDb < 26 || analysis.humRatio > 0.3 || analysis.hissRatio > 0.25);

  // De-mud low-mids when voice sounds boxy/muffled
  const deMudDb = Number(
    (-clampNumber(analysis.muffledScore * 3.4 * voiceScale, 0, 3.5)).toFixed(1)
  );

  // Vocal intelligibility presence around 3kHz
  const presenceBoostDb = Number(
    clampNumber((1.1 + analysis.muffledScore * 1.4) * voiceScale * 1.8, 0, 4.2).toFixed(1)
  );

  // Air/crispness around 4.8kHz, restrained if mic has strong hiss
  const airHeadroom = analysis.hissRatio > 0.38 ? 0.8 : 2.3;
  const airBoostDb = Number(clampNumber(airHeadroom * voiceScale, 0, 2.5).toFixed(1));

  // Conditional hiss taming when mic has electronic hiss
  const deHissDb =
    analysis.hissRatio > 0.34 && config.noiseIntensity !== 'low'
      ? Number((-clampNumber((analysis.hissRatio - 0.25) * 6, 1.5, 4.5)).toFixed(1))
      : 0;

  // Dynamic compression calibrated to speech dynamic range
  const compressionRatio = Number(
    clampNumber(1.9 + (analysis.dynamicRangeDb > 14 ? 0.9 : 0.4) + voiceScale * 0.5, 1.8, 3.2).toFixed(1)
  );
  const compressionThresholdDb = Number(
    clampNumber(analysis.speechRmsDb + 2, -26, -16).toFixed(1)
  );

  return {
    highpassHz,
    denoiseNrDb,
    denoiseFloorDb,
    useAnlmdn,
    deMudDb,
    presenceBoostDb,
    airBoostDb,
    deHissDb,
    compressionRatio,
    compressionThresholdDb,
    targetLufs: -16,
  };
}
