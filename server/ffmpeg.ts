import { execFile, spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import {
  buildPipVisibilityEnableExpr,
  isPipSwapActive,
  sanitizePipVisibilityWindows,
} from '../src/lib/pipSwapLayout.ts';
import {
  computePersonCropPlan,
  createDefaultSplitScreenConfig,
} from './splitScreen.ts';
import type { AdaptiveFramingPlan } from './adaptiveFraming.ts';
import { buildDynamicAnimatedLayoutGraph } from './smartlayout/DynamicAnimationFfmpeg.ts';
import { buildSmartLayoutFilterGraph } from './smartlayout/SmartLayoutRenderer.ts';
import type {
  AiAvailableLayoutId,
  AiEmojiConfig,
  AspectRatio,
  AutoColorConfig,
  AutoHookConfig,
  AutoSfxConfig,
  AutoTransitionConfig,
  AutoZoomConfig,
  EnhancementOptions,
  FitLayoutCropRatio,
  FramingMode,
  MediaCropRect,
  MotionGraphicsConfig,
  PipOverlayConfig,
  SplitScreenConfig,
  SmartLayoutConfig,
  SubtitlePosition,
  SubtitleStyle,
  TimelineMainBackgroundConfig,
  TimelineMainTransformConfig,
  TimelineMediaOverlayItem,
  TranscriptSegment,
} from './types.ts';
import {
  buildFfmpegMediaOverlaysPlan,
  buildMainCanvasTransformAndBackgroundPlan,
  computeEvenCropPixels,
} from './timelineMedia.ts';
import {
  buildFfmpegPipOverlayPlan,
  type PipFfmpegOverlayPlan,
} from './pipOverlay.ts';
import {
  buildAutoSfxFilterGraph,
  resolveEffectiveAutoSfxEvents,
} from './autosfx/AutoSfxMixerService.ts';
import { listSfxLibrary } from './autosfx/SfxLibraryService.ts';
import { analyzeSegmentsSyncForFallback } from './aiemoji/AiEmojiAnalyzer.ts';
import {
  buildChunkTokensAndPlacements,
  buildFfmpegEmojiOverlayPlan,
  getEmojisForChunk,
  resolveSegmentWords,
  type EmojiOverlayPlacement,
} from './aiemoji/EmojiOverlayPlanner.ts';
import {
  buildAutoHookAssLayer,
  buildAutoHookVideoFilters,
  prependVisualIntroIfNeeded,
} from './autohook/AutoHookCompositionService.ts';
import { buildMotionGraphicsAssLayer } from './motiongraphics/MotionGraphicsRenderer.ts';
import {
  buildNonDestructiveCutConcatFilters,
  buildSpeechCleanupAudioFilters,
  resolveEffectiveKeptIntervals,
} from './speechcleanup/SpeechCleanupRenderer.ts';
import { mapSourceTimeToEditedTime } from './talking/SmartCutEngine.ts';
import type { KeptIntervalMap } from './talking/SmartCutEngine.ts';
import { buildAutoZoomVideoFilters } from './autozoom/AutoZoomRenderer.ts';
import { buildAutoTransitionsVideoFilters } from './autotransitions/AutoTransitionsRenderer.ts';
import { buildAutoColorVideoFilters } from './autocolor/AutoColorRenderer.ts';
import type { SpeechCleanupConfig, SpeechKeptInterval } from './types.ts';

const execFileAsync = promisify(execFile);

const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';
const FFPROBE_PATH = process.env.FFPROBE_PATH || '/usr/bin/ffprobe';

function parseFfmpegTimeToSeconds(chunk: string): number | undefined {
  let latestSec: number | undefined;
  const hmsRegex = /time=(\d{1,3}):(\d{2}):(\d{2}(?:\.\d+)?)/g;
  for (const match of chunk.matchAll(hmsRegex)) {
    const hrs = Number(match[1]);
    const mins = Number(match[2]);
    const secs = Number(match[3]);
    if (Number.isFinite(hrs) && Number.isFinite(mins) && Number.isFinite(secs)) {
      latestSec = hrs * 3600 + mins * 60 + secs;
    }
  }
  if (latestSec !== undefined) return latestSec;
  const usRegex = /out_time_us=(\d+)/g;
  for (const match of chunk.matchAll(usRegex)) {
    const us = Number(match[1]);
    if (Number.isFinite(us) && us >= 0) {
      latestSec = us / 1_000_000;
    }
  }
  return latestSec;
}

export class ExportCancelledError extends Error {
  constructor(message = 'Exportação cancelada pelo usuário.') {
    super(message);
    this.name = 'ExportCancelledError';
  }
}

export function isExportCancelledError(err: unknown): boolean {
  return (
    err instanceof ExportCancelledError ||
    (err instanceof Error &&
      (err.name === 'ExportCancelledError' || err.name === 'AbortError'))
  );
}

export async function execFfmpegWithProgress(
  args: string[],
  options?: {
    durationSec?: number;
    onProgress?: (ratio: number) => void;
    ffmpegPath?: string;
    signal?: AbortSignal;
  }
): Promise<void> {
  const signal = options?.signal;
  if (signal?.aborted) {
    throw new ExportCancelledError();
  }

  const bin = options?.ffmpegPath || FFMPEG_PATH;
  const durationSec =
    typeof options?.durationSec === 'number' &&
    Number.isFinite(options.durationSec) &&
    options.durationSec > 0
      ? options.durationSec
      : undefined;
  const onProgress = options?.onProgress;

  await new Promise<void>((resolve, reject) => {
    const child = spawn(bin, args, {
      stdio: ['ignore', 'ignore', 'pipe'],
    });

    let stderrTail = '';
    let lastRatio = -1;
    let settled = false;
    let aborted = false;
    let forceKillTimer: ReturnType<typeof setTimeout> | undefined;

    const cleanup = () => {
      if (forceKillTimer) {
        clearTimeout(forceKillTimer);
        forceKillTimer = undefined;
      }
      signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      if (settled || aborted) return;
      aborted = true;
      try {
        child.kill('SIGTERM');
      } catch {
        // Ignore if process already exited
      }
      forceKillTimer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // Ignore if process already exited
        }
      }, 600);
    };

    signal?.addEventListener('abort', onAbort, { once: true });

    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      stderrTail = (stderrTail + chunk).slice(-65536);
      if (onProgress && durationSec && !aborted) {
        const curSec = parseFfmpegTimeToSeconds(chunk);
        if (curSec !== undefined) {
          const ratio = Math.max(0, Math.min(1, curSec / Math.max(0.1, durationSec)));
          if (ratio - lastRatio >= 0.005 || ratio >= 1) {
            lastRatio = ratio;
            try {
              onProgress(ratio);
            } catch {
              // Ignore caller callback errors
            }
          }
        }
      }
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(aborted || signal?.aborted ? new ExportCancelledError() : err);
    });

    child.on('close', (code, termSignal) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (aborted || signal?.aborted) {
        reject(new ExportCancelledError());
        return;
      }
      if (code === 0) {
        if (onProgress && lastRatio < 1) {
          try {
            onProgress(1);
          } catch {
            // Ignore caller callback errors
          }
        }
        resolve();
        return;
      }
      const tail = stderrTail.slice(-1500).trim();
      reject(
        new Error(
          `FFmpeg falhou (${termSignal ? `sinal ${termSignal}` : `código ${code ?? 'desconhecido'}`})${tail ? `: ${tail}` : '.'}`
        )
      );
    });
  });
}

export interface VideoProbeResult {
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  videoCodec: string;
  audioCodec: string;
  hasAudio: boolean;
}

function parseFps(rateStr?: string): number {
  if (!rateStr) return 30;
  const parts = rateStr.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (den > 0 && Number.isFinite(num)) {
      return Math.round((num / den) * 100) / 100;
    }
  }
  const val = Number(rateStr);
  return Number.isFinite(val) && val > 0 ? Math.round(val * 100) / 100 : 30;
}

export async function probeVideo(filePath: string): Promise<VideoProbeResult> {
  const { stdout } = await execFileAsync(FFPROBE_PATH, [
    '-v',
    'quiet',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    filePath,
  ]);

  const data = JSON.parse(stdout) as {
    format?: { duration?: string };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      avg_frame_rate?: string;
      r_frame_rate?: string;
      duration?: string;
    }>;
  };

  const videoStream = data.streams?.find((s) => s.codec_type === 'video');
  const audioStream = data.streams?.find((s) => s.codec_type === 'audio');

  if (!videoStream || !videoStream.width || !videoStream.height) {
    throw new Error('O arquivo enviado não contém um stream de vídeo válido.');
  }

  const durationRaw =
    Number(data.format?.duration) || Number(videoStream.duration) || 0;

  return {
    durationSec: Math.max(0, Math.round(durationRaw * 100) / 100),
    width: videoStream.width,
    height: videoStream.height,
    fps: parseFps(videoStream.avg_frame_rate || videoStream.r_frame_rate),
    videoCodec: videoStream.codec_name || 'unknown',
    audioCodec: audioStream?.codec_name || 'none',
    hasAudio: Boolean(audioStream),
  };
}

export interface VideoPlaybackDiagnostics {
  exists: boolean;
  sizeBytes: number;
  expectedSizeBytes?: number;
  magicFormat?: string;
  formatName?: string;
  moovBeforeMdat?: boolean | null;
  video?: {
    codec?: string;
    profile?: string;
    pixFmt?: string;
    codecTag?: string;
    level?: number;
    width?: number;
    height?: number;
  };
  audio?: {
    codec?: string;
    profile?: string;
    channels?: number;
    sampleRate?: string;
  };
  issues: string[];
}

export async function diagnoseVideoPlayback(
  filePath: string,
  expectedSizeBytes?: number
): Promise<VideoPlaybackDiagnostics> {
  const issues: string[] = [];
  if (!fs.existsSync(filePath)) {
    return {
      exists: false,
      sizeBytes: 0,
      expectedSizeBytes,
      issues: ['Arquivo de vídeo não encontrado no servidor.'],
    };
  }

  const stat = await fs.promises.stat(filePath);
  const sizeBytes = stat.size;
  if (sizeBytes <= 0) {
    return {
      exists: true,
      sizeBytes: 0,
      expectedSizeBytes,
      issues: ['O arquivo no servidor está vazio (0 bytes).'],
    };
  }

  if (
    typeof expectedSizeBytes === 'number' &&
    expectedSizeBytes > 0 &&
    Math.abs(sizeBytes - expectedSizeBytes) > 1024
  ) {
    issues.push(
      `Tamanho no servidor (${(sizeBytes / 1024 / 1024).toFixed(1)} MB) difere do arquivo original (${(expectedSizeBytes / 1024 / 1024).toFixed(1)} MB) — upload possivelmente incompleto.`
    );
  }

  let magicFormat: string | undefined;
  let moovBeforeMdat: boolean | null = null;
  const fh = await fs.promises.open(filePath, 'r');
  try {
    const headerLen = Math.min(sizeBytes, 128 * 1024);
    const buf = Buffer.alloc(headerLen);
    const { bytesRead } = await fh.read(buf, 0, headerLen, 0);
    if (bytesRead >= 4) {
      if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
        magicFormat = 'matroska/webm';
      } else if (bytesRead >= 12 && buf.toString('ascii', 4, 8) === 'ftyp') {
        magicFormat = `mp4:${buf.toString('ascii', 8, 12).trim()}`;
      }
    }

    if (magicFormat?.startsWith('mp4:')) {
      // Walk top-level MP4 boxes within the file (seeking across mdat up to 16 hops)
      let offset = 0;
      let moovPos = -1;
      let mdatPos = -1;
      const hdr = Buffer.alloc(16);
      for (let hop = 0; hop < 24 && offset + 8 <= sizeBytes; hop++) {
        const readRes = await fh.read(hdr, 0, Math.min(16, sizeBytes - offset), offset);
        if (readRes.bytesRead < 8) break;
        const size32 = hdr.readUInt32BE(0);
        const type = hdr.toString('ascii', 4, 8);
        let boxSize = size32;
        if (size32 === 1) {
          if (readRes.bytesRead < 16) break;
          const big = hdr.readBigUInt64BE(8);
          if (big > BigInt(Number.MAX_SAFE_INTEGER)) break;
          boxSize = Number(big);
        } else if (size32 === 0) {
          boxSize = sizeBytes - offset;
        }
        if (type === 'moov' && moovPos < 0) moovPos = offset;
        if (type === 'mdat' && mdatPos < 0) mdatPos = offset;
        if (moovPos >= 0 && mdatPos >= 0) break;
        if (boxSize < 8) break;
        offset += boxSize;
      }
      if (moovPos >= 0 && (mdatPos < 0 || moovPos < mdatPos)) {
        moovBeforeMdat = true;
      } else if (mdatPos >= 0 && moovPos > mdatPos) {
        moovBeforeMdat = false;
      }
    }
  } finally {
    await fh.close();
  }

  let formatName: string | undefined;
  let video: VideoPlaybackDiagnostics['video'];
  let audio: VideoPlaybackDiagnostics['audio'];

  try {
    const { stdout } = await execFileAsync(FFPROBE_PATH, [
      '-v',
      'quiet',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      filePath,
    ]);
    const data = JSON.parse(stdout) as {
      format?: { format_name?: string };
      streams?: Array<{
        codec_type?: string;
        codec_name?: string;
        profile?: string;
        pix_fmt?: string;
        codec_tag_string?: string;
        level?: number;
        width?: number;
        height?: number;
        channels?: number;
        sample_rate?: string;
      }>;
    };
    formatName = data.format?.format_name;
    const vs = data.streams?.find((s) => s.codec_type === 'video');
    const as = data.streams?.find((s) => s.codec_type === 'audio');
    if (vs) {
      video = {
        codec: vs.codec_name,
        profile: vs.profile,
        pixFmt: vs.pix_fmt,
        codecTag: vs.codec_tag_string,
        level: vs.level,
        width: vs.width,
        height: vs.height,
      };
    }
    if (as) {
      audio = {
        codec: as.codec_name,
        profile: as.profile,
        channels: as.channels,
        sampleRate: as.sample_rate,
      };
    }
  } catch {
    issues.push('Não foi possível ler os metadados do arquivo com ffprobe.');
  }

  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.mp4' && formatName && !formatName.includes('mp4') && !formatName.includes('mov')) {
    issues.push(`Contêiner real é "${formatName}", não MP4.`);
  }
  if (video?.pixFmt && video.pixFmt !== 'yuv420p' && video.pixFmt !== 'yuvj420p') {
    issues.push(
      `Formato de cor ${video.pixFmt}${video.profile ? ` (${video.profile})` : ''} não é suportado pela maioria dos navegadores (exige yuv420p 8-bit).`
    );
  }
  if (
    video?.profile &&
    /high\s*10|4:2:2|4:4:4/i.test(video.profile) &&
    !issues.some((i) => i.includes('Formato de cor'))
  ) {
    issues.push(`Perfil H.264 "${video.profile}" não é suportado pelo navegador.`);
  }
  if (audio?.codec && ['ac3', 'eac3', 'dts', 'truehd', 'mlp'].includes(audio.codec.toLowerCase())) {
    issues.push(`Áudio "${audio.codec}" não é suportado nativamente pelo navegador.`);
  }
  if (audio?.channels && audio.channels > 2) {
    issues.push(`Áudio multicanal (${audio.channels} canais) pode impedir a reprodução no navegador.`);
  }
  if (moovBeforeMdat === false) {
    issues.push('Índice MP4 (moov) está no final do arquivo — pode causar falha/lentidão em arquivos grandes.');
  }

  return {
    exists: true,
    sizeBytes,
    expectedSizeBytes,
    magicFormat,
    formatName,
    moovBeforeMdat,
    video,
    audio,
    issues,
  };
}

export async function extractThumbnail(
  videoPath: string,
  outImagePath: string,
  timestampSec: number = 1
): Promise<void> {
  await fs.promises.mkdir(path.dirname(outImagePath), { recursive: true });
  await execFileAsync(
    FFMPEG_PATH,
    [
      '-nostdin',
      '-y',
      '-threads',
      '1',
      '-ss',
      String(Math.max(0, timestampSec)),
      '-i',
      videoPath,
      '-an',
      '-sn',
      '-dn',
      '-vframes',
      '1',
      '-q:v',
      '2',
      outImagePath,
    ],
    { maxBuffer: 1024 * 1024 * 4, timeout: 30_000 }
  );
}

let activeFilmstripJobs = 0;
const filmstripQueue: Array<() => void> = [];

function runWithFilmstripSlot<T>(maxConcurrent: number, task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      activeFilmstripJobs += 1;
      task()
        .then(resolve, reject)
        .finally(() => {
          activeFilmstripJobs = Math.max(0, activeFilmstripJobs - 1);
          const next = filmstripQueue.shift();
          if (next) next();
        });
    };
    if (activeFilmstripJobs < maxConcurrent) {
      start();
    } else {
      filmstripQueue.push(start);
    }
  });
}

export async function extractFilmstrip(
  videoPath: string,
  outDir: string,
  filePrefix: string,
  durationSec: number,
  frameCount: number = 8,
  startSec: number = 0,
  endSec?: number
): Promise<string[]> {
  await fs.promises.mkdir(outDir, { recursive: true });
  const safeCount = Math.max(2, Math.min(16, Math.round(frameCount)));
  const safeDuration = Math.max(1, durationSec);
  const safeStart = Math.max(0, Math.min(safeDuration - 0.5, startSec));
  const safeEnd =
    typeof endSec === 'number' && Number.isFinite(endSec)
      ? Math.max(safeStart + 0.5, Math.min(safeDuration, endSec))
      : safeDuration;
  const windowSpan = Math.max(0.5, safeEnd - safeStart);

  const filenames: string[] = [];
  for (let i = 0; i < safeCount; i++) {
    filenames.push(`${filePrefix}-strip-${i}.jpg`);
  }

  const allExist = filenames.every((name) =>
    fs.existsSync(path.join(outDir, name))
  );
  if (allExist) {
    return filenames;
  }

  let fileSize = 0;
  try {
    fileSize = (await fs.promises.stat(videoPath)).size;
  } catch {
    return [];
  }
  const maxConcurrent = fileSize >= 300 * 1024 * 1024 ? 1 : 2;
  const effectiveIndices = filenames
    .map((name, index) => ({ name, index }))
    .filter(({ name }) => !fs.existsSync(path.join(outDir, name)));

  await runWithFilmstripSlot(maxConcurrent, async () => {
    for (let i = 0; i < effectiveIndices.length; i += maxConcurrent) {
      const batch = effectiveIndices.slice(i, i + maxConcurrent);
      await Promise.all(
        batch.map(async ({ name, index }) => {
          const outPath = path.join(outDir, name);
          if (fs.existsSync(outPath)) return;
          const ratio = (index + 0.5) / safeCount;
          const ts = Math.max(
            safeStart,
            Math.min(safeEnd - 0.08, safeStart + windowSpan * ratio)
          );
          await execFileAsync(
            FFMPEG_PATH,
            [
              '-nostdin',
              '-y',
              '-threads',
              '1',
              '-ss',
              ts.toFixed(2),
              '-i',
              videoPath,
              '-an',
              '-sn',
              '-dn',
              '-vframes',
              '1',
              '-vf',
              'scale=180:-2',
              '-q:v',
              '5',
              outPath,
            ],
            { maxBuffer: 1024 * 1024 * 2, timeout: 20_000 }
          ).catch(() => undefined);
        })
      );
    }
  });

  return filenames.filter((name) => fs.existsSync(path.join(outDir, name)));
}

export async function extractAudio(
  videoPath: string,
  outAudioPath: string,
  startTime: number = 0,
  durationSec?: number,
): Promise<void> {
  await fs.promises.mkdir(path.dirname(outAudioPath), { recursive: true });
  await execFileAsync(
    FFMPEG_PATH,
    [
      '-y',
      ...(startTime > 0 ? ['-ss', String(startTime)] : []),
      '-i',
      videoPath,
      ...(durationSec !== undefined ? ['-t', String(durationSec)] : []),
      '-vn',
      '-ac',
      '1',
      '-ar',
      '16000',
      '-b:a',
      '64k',
      '-f',
      'mp3',
      outAudioPath,
    ],
    { maxBuffer: 1024 * 1024 * 10 }
  );
}

export async function analyzeAudioEnergyPerSecond(audioPath: string): Promise<number[]> {
  const { stdout } = await execFileAsync(
    FFMPEG_PATH,
    [
      '-v',
      'error',
      '-i',
      audioPath,
      '-af',
      'asetnsamples=16000,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-',
      '-f',
      'null',
      '-',
    ],
    { maxBuffer: 1024 * 1024 * 10 }
  );

  const levels: number[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const match = line.match(/lavfi\.astats\.Overall\.RMS_level=([^\s]+)/);
    if (!match) continue;
    const val = Number(match[1]);
    levels.push(Number.isFinite(val) ? Math.max(-90, Math.min(0, val)) : -90);
  }
  return levels;
}

function hexToAssColor(hex: string, alphaHex: string = '00'): string {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    return `&H${alphaHex}FFFFFF`;
  }
  const r = clean.slice(0, 2).toUpperCase();
  const g = clean.slice(2, 4).toUpperCase();
  const b = clean.slice(4, 6).toUpperCase();
  return `&H${alphaHex}${b}${g}${r}`;
}

function formatAssTime(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = Math.floor(clamped % 60);
  const cs = Math.min(99, Math.floor((clamped % 1) * 100));
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function escapeAssText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\{/g, '\\{').replace(/\}/g, '\\}');
}

export function getTargetDimensions(aspectRatio: AspectRatio): { width: number; height: number } {
  switch (aspectRatio) {
    case '9:16':
      return { width: 1080, height: 1920 };
    case '4:5':
      return { width: 1080, height: 1350 };
    case '1:1':
      return { width: 1080, height: 1080 };
    case '16:9':
    default:
      return { width: 1920, height: 1080 };
  }
}

export function generateAssContent(
  segments: TranscriptSegment[],
  style: SubtitleStyle,
  aspectRatio: AspectRatio,
  clipStart: number,
  clipEnd: number,
  autoHook?: AutoHookConfig,
  hookTitle?: string,
  aiEmojis?: boolean,
  options?: {
    omitAutoHook?: boolean;
    widthOverride?: number;
    heightOverride?: number;
    motionGraphics?: MotionGraphicsConfig;
    motionKeptIntervals?: KeptIntervalMap[];
    aiEmojiConfig?: AiEmojiConfig;
    emojiOverlayMode?: 'ass_inline' | 'png_overlay';
    collectEmojiOverlays?: EmojiOverlayPlacement[];
  }
): string {
  const baseDims = getTargetDimensions(aspectRatio);
  const width = options?.widthOverride ?? baseDims.width;
  const height = options?.heightOverride ?? baseDims.height;
  const primaryAss = hexToAssColor(style.primaryColor, '00');
  const highlightAss = hexToAssColor(style.highlightColor, '00');
  const outlineAss = hexToAssColor(style.outlineColor, '00');
  const backAss = style.backgroundBox
    ? hexToAssColor(style.backgroundColor, '30')
    : '&H80000000';

  // Alignment: 8 = top center, 5 = middle center, 2 = bottom center
  const alignment = style.position === 'top' ? 8 : style.position === 'middle' ? 5 : 2;
  const marginV =
    aspectRatio === '9:16'
      ? style.position === 'middle'
        ? 0
        : 260
      : aspectRatio === '4:5'
        ? style.position === 'middle'
          ? 0
          : 150
        : style.position === 'middle'
          ? 0
          : 90;
  const borderStyle = style.backgroundBox ? 3 : 1;
  const outlineWidth =
    typeof style.outlineWidth === 'number' && Number.isFinite(style.outlineWidth)
      ? Math.max(0, Math.min(14, style.outlineWidth))
      : style.backgroundBox
        ? 8
        : 4;
  const shadow =
    typeof style.shadowDepth === 'number' && Number.isFinite(style.shadowDepth)
      ? Math.max(0, Math.min(8, style.shadowDepth))
      : style.backgroundBox
        ? 0
        : 2;
  const letterSpacing =
    typeof style.letterSpacing === 'number' && Number.isFinite(style.letterSpacing)
      ? Math.max(-2, Math.min(12, style.letterSpacing))
      : 0;
  const scaledFontSize =
    aspectRatio === '9:16'
      ? style.fontSize
      : aspectRatio === '4:5'
        ? Math.round(style.fontSize * 0.92)
        : Math.round(style.fontSize * 0.85);

  const clipDuration = Math.max(0.1, clipEnd - clipStart);
  const effectiveHook =
    options?.omitAutoHook || autoHook?.mode === 'visual_intro'
      ? undefined
      : autoHook;
  const hookLayer = buildAutoHookAssLayer({
    autoHook: effectiveHook,
    fallbackHeadline: hookTitle ?? '',
    aspectRatio,
    outWidth: width,
    outHeight: height,
    clipDuration,
    subtitlePosition: style.position,
    subtitleEnabled: style.enabled,
  });

  const motionLayer = buildMotionGraphicsAssLayer({
    motionGraphics: options?.motionGraphics,
    frameWidth: width,
    frameHeight: height,
    clipDurationSec: clipDuration,
    fontFamily: style.fontFamily || 'DejaVu Sans',
    keptIntervals: options?.motionKeptIntervals,
  });

  const extraStyles = [hookLayer.styleLine, ...motionLayer.styleLines]
    .filter(Boolean)
    .join('\n');

  const header = `[Script Info]
ScriptType: v4.00+
PlayResX: ${width}
PlayResY: ${height}
ScaledBorderAndShadow: yes
WrapStyle: 2

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,${style.fontFamily || 'DejaVu Sans'},${scaledFontSize},${primaryAss},${highlightAss},${outlineAss},${backAss},-1,0,0,0,100,100,${letterSpacing},0,${borderStyle},${outlineWidth},${shadow},${alignment},64,64,${marginV},1
${extraStyles}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

  const lines: string[] = [...hookLayer.dialogues, ...motionLayer.dialogues];

  const animMode = style.animation ?? 'pop';
  const animTag =
    animMode === 'pop'
      ? '{\\fscx114\\fscy114\\t(0,95,\\fscx100\\fscy100)}'
      : animMode === 'fade'
        ? '{\\fad(120,90)}'
        : '';

  const inRangeRaw = style.enabled
    ? segments.filter((s) => s.end > clipStart && s.start < clipEnd)
    : [];
  const hasAnyPrecomputedEmojis = inRangeRaw.some(
    (s) => Array.isArray(s.emojis) && s.emojis.length > 0
  );
  const effectiveAiEnabled = options?.aiEmojiConfig
    ? options.aiEmojiConfig.enabled
    : Boolean(aiEmojis);
  const resolvedSegments =
    effectiveAiEnabled && !hasAnyPrecomputedEmojis && inRangeRaw.length > 0
      ? analyzeSegmentsSyncForFallback(inRangeRaw, options?.aiEmojiConfig)
      : inRangeRaw;

  const emojiOverlayMode = options?.emojiOverlayMode ?? 'ass_inline';

  for (const seg of resolvedSegments) {
    if (seg.end <= clipStart || seg.start >= clipEnd) continue;

    const words = resolveSegmentWords(seg);

    // Group words into compact 3-word lines for vertical readability (4 for 4:5, 6 for landscape/square)
    const chunkSize = aspectRatio === '9:16' ? 3 : aspectRatio === '4:5' ? 4 : 6;
    for (let i = 0; i < words.length; i += chunkSize) {
      const chunk = words.slice(i, i + chunkSize);
      if (chunk.length === 0) continue;

      const chunkStart = Math.max(0, chunk[0].start - clipStart);
      const chunkEnd = Math.min(clipDuration, chunk[chunk.length - 1].end - clipStart);
      if (chunkEnd <= chunkStart) continue;

      const chunkEmojis = getEmojisForChunk({
        segmentEmojis: seg.emojis,
        chunkStartWordIdx: i,
        chunkEndWordIdx: i + chunk.length - 1,
        totalWords: words.length,
        aiEmojiConfig: options?.aiEmojiConfig,
        aiEmojisFlag: aiEmojis,
      });

      const tokenPlan = buildChunkTokensAndPlacements({
        chunk,
        style,
        aspectRatio,
        frameWidth: width,
        frameHeight: height,
        marginV,
        scaledFontSize,
        letterSpacing,
        chunkStartSec: chunkStart,
        chunkEndSec: chunkEnd,
        startEmojis: chunkEmojis.startEmojis,
        afterWordEmojis: chunkEmojis.afterWordEmojis,
        endEmojis: chunkEmojis.endEmojis,
        mode: emojiOverlayMode,
      });

      if (options?.collectEmojiOverlays && tokenPlan.overlays.length > 0) {
        options.collectEmojiOverlays.push(...tokenPlan.overlays);
      }

      const renderAssLineTokens = (activeWordIdxInChunk: number | null) =>
        tokenPlan.lines
          .map((lineTokens) =>
            lineTokens
              .map((tok) => {
                if (tok.kind === 'emoji') {
                  return tok.assSpacer ?? tok.text;
                }
                const escaped = escapeAssText(tok.text);
                if (
                  activeWordIdxInChunk !== null &&
                  tok.wordIdxInChunk === activeWordIdxInChunk
                ) {
                  const activePop =
                    animMode === 'pop'
                      ? '\\fscx112\\fscy112\\t(0,80,\\fscx108\\fscy108)'
                      : '\\fscx108\\fscy108';
                  return `{\\c${highlightAss}${activePop}}${escaped}{\\c${primaryAss}\\fscx100\\fscy100}`;
                }
                return escaped;
              })
              .join(' ')
          )
          .join('\\N');

      if (style.wordHighlight) {
        for (let wIdx = 0; wIdx < chunk.length; wIdx++) {
          const active = chunk[wIdx];
          const wStart = Math.max(chunkStart, active.start - clipStart);
          const nextStart =
            wIdx + 1 < chunk.length
              ? Math.max(wStart + 0.05, chunk[wIdx + 1].start - clipStart)
              : chunkEnd;
          const wEnd = Math.min(clipDuration, Math.max(wStart + 0.05, nextStart));
          if (wEnd <= wStart) continue;

          const prefix = animMode === 'fade' ? animTag : '';
          lines.push(
            `Dialogue: 0,${formatAssTime(wStart)},${formatAssTime(wEnd)},Default,,0,0,0,,${prefix}${renderAssLineTokens(wIdx)}`
          );
        }
      } else {
        lines.push(
          `Dialogue: 0,${formatAssTime(chunkStart)},${formatAssTime(chunkEnd)},Default,,0,0,0,,${animTag}${renderAssLineTokens(null)}`
        );
      }
    }
  }

  return header + lines.join('\n') + '\n';
}

function escapeFilterPath(filePath: string): string {
  return filePath
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'")
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]');
}

export interface RenderClipParams {
  originalPath: string;
  outClipPath: string;
  assPath?: string;
  startTime: number;
  endTime: number;
  srcWidth: number;
  srcHeight: number;
  hasAudio: boolean;
  aspectRatio: AspectRatio;
  cropOffsetX: number; // 0..1
  framingMode?: FramingMode;
  selectedAiLayout?: AiAvailableLayoutId;
  fitCropRatio?: FitLayoutCropRatio;
  splitScreen?: SplitScreenConfig;
  smartLayout?: SmartLayoutConfig;
  adaptiveFraming?: AdaptiveFramingPlan;
  subtitleEnabled: boolean;
  subtitlePosition?: SubtitlePosition;
  autoHook?: AutoHookConfig;
  hookTitle?: string;
  motionGraphics?: MotionGraphicsConfig;
  speechCleanup?: SpeechCleanupConfig;
  speechKeptIntervals?: SpeechKeptInterval[];
  enhancements?: EnhancementOptions;
  autoSfx?: AutoSfxConfig;
  autoZoom?: AutoZoomConfig;
  autoTransitions?: AutoTransitionConfig;
  autoColor?: AutoColorConfig;
  dubAudioPath?: string;
  dubIsPreMixed?: boolean;
  enhancedAudioPath?: string;
  emojiOverlays?: EmojiOverlayPlacement[];
  pipOverlay?: PipOverlayConfig;
  manualCrop?: MediaCropRect | null;
  mainTransform?: TimelineMainTransformConfig | null;
  mainBackground?: TimelineMainBackgroundConfig | null;
  pipVideoPath?: string;
  pipOverlayCacheDir?: string;
  pipSrcWidth?: number;
  pipSrcHeight?: number;
  pipHasAudio?: boolean;
  projectId?: string;
  prePipMediaOverlays?: TimelineMediaOverlayItem[];
  skipPipOverlay?: boolean;
  srcFps?: number;
  transcriptSegments?: TranscriptSegment[];
  onProgress?: (ratio: number) => void;
  signal?: AbortSignal;
}

function mixAudioLabelsIntoAudioPlan(
  audioPlan: {
    extraInputArgs: string[];
    extraInputCount: number;
    extraFilterGraph: string[];
    audioOutputArgs: string[];
  },
  newFilterChain: string[],
  newAudioLabels: string[],
  outTag: string,
  clipDurationSec: number
): void {
  if (newAudioLabels.length === 0) return;
  audioPlan.extraFilterGraph.push(...newFilterChain);
  const safeDur = Math.max(0.5, clipDurationSec).toFixed(3);

  if (audioPlan.audioOutputArgs[0] === '-an') {
    if (newAudioLabels.length === 1) {
      audioPlan.extraFilterGraph.push(
        `${newAudioLabels[0]}apad=whole_dur=${safeDur},atrim=duration=${safeDur},asetpts=PTS-STARTPTS[aout_${outTag}]`
      );
    } else {
      audioPlan.extraFilterGraph.push(
        `${newAudioLabels.join('')}amix=inputs=${newAudioLabels.length}:duration=longest:normalize=0,apad=whole_dur=${safeDur},atrim=duration=${safeDur},asetpts=PTS-STARTPTS[aout_${outTag}]`
      );
    }
    audioPlan.audioOutputArgs = [
      '-map',
      `[aout_${outTag}]`,
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-shortest',
    ];
    return;
  }

  const mapIdx = audioPlan.audioOutputArgs.indexOf('-map');
  const mappedLabel = mapIdx >= 0 ? audioPlan.audioOutputArgs[mapIdx + 1] : '';
  const normMainLbl = `[a_main_${outTag}]`;

  if (mappedLabel && mappedLabel.startsWith('[') && mappedLabel.endsWith(']')) {
    audioPlan.extraFilterGraph.push(
      `${mappedLabel}aresample=44100,aformat=channel_layouts=stereo${normMainLbl}`,
      `${normMainLbl}${newAudioLabels.join('')}amix=inputs=${1 + newAudioLabels.length}:duration=first:normalize=0[aout_${outTag}]`
    );
  } else {
    const afIdx = audioPlan.audioOutputArgs.indexOf('-af');
    const afFilter = afIdx >= 0 ? audioPlan.audioOutputArgs[afIdx + 1] : '';
    const baseSpec = mappedLabel ? `[${mappedLabel}]` : '[0:a]';
    const mainPrefix = afFilter ? `${baseSpec}${afFilter},` : baseSpec;
    audioPlan.extraFilterGraph.push(
      `${mainPrefix}aresample=44100,aformat=channel_layouts=stereo${normMainLbl}`,
      `${normMainLbl}${newAudioLabels.join('')}amix=inputs=${1 + newAudioLabels.length}:duration=first:normalize=0[aout_${outTag}]`
    );
  }
  audioPlan.audioOutputArgs = [
    '-map',
    `[aout_${outTag}]`,
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-shortest',
  ];
}

function applyPipAudioMixToAudioPlan(
  audioPlan: {
    extraInputArgs: string[];
    extraInputCount: number;
    extraFilterGraph: string[];
    audioOutputArgs: string[];
  },
  pipPlan: PipFfmpegOverlayPlan,
  pipOverlay?: PipOverlayConfig,
  clipDurationSec?: number
): void {
  if (
    !pipPlan.applied ||
    !pipOverlay ||
    pipOverlay.muted ||
    !pipPlan.pipHasAudio ||
    pipPlan.pipAudioInputIndex === undefined
  ) {
    return;
  }

  const safeDurNum = Math.max(0.5, pipPlan.pipDurationSec ?? clipDurationSec ?? 30);
  const safeDur = safeDurNum.toFixed(3);
  const vol = Math.max(0, Math.min(1, pipOverlay.volume ?? 0.8)).toFixed(2);
  const visEnableExpr = buildPipVisibilityEnableExpr(pipOverlay, safeDurNum);
  const cleanVisWindows = sanitizePipVisibilityWindows(pipOverlay.visibilityWindows, safeDurNum);
  const visDelayMs =
    pipOverlay.visibilityWindowEnabled &&
    pipOverlay.visibilitySyncMode === 'from_window_start' &&
    cleanVisWindows.length > 0 &&
    cleanVisWindows[0].startSec > 0.05
      ? Math.round(cleanVisWindows[0].startSec * 1000)
      : 0;
  const audioPreChain = visDelayMs > 0 ? `adelay=${visDelayMs}:all=1,` : '';
  const audioGateChain =
    visEnableExpr !== undefined
      ? visEnableExpr === '0'
        ? ',volume=0'
        : `,volume=0:enable='not(${visEnableExpr})'`
      : '';
  const pipAudioFilter = `[${pipPlan.pipAudioInputIndex}:a]${audioPreChain}atrim=duration=${safeDur},asetpts=PTS-STARTPTS,aresample=44100,aformat=channel_layouts=stereo,volume=${vol}${audioGateChain}[a_pip_src]`;

  mixAudioLabelsIntoAudioPlan(
    audioPlan,
    [pipAudioFilter],
    ['[a_pip_src]'],
    'pip',
    clipDurationSec ?? safeDurNum
  );
}

function getAudioFilterList(
  enhancements?: EnhancementOptions,
  speechCleanup?: SpeechCleanupConfig
): string[] {
  const filters: string[] = [];
  if (speechCleanup?.enabled && speechCleanup.audioNoiseCleanup) {
    filters.push(...buildSpeechCleanupAudioFilters(speechCleanup));
  } else if (enhancements?.speechCleanup) {
    filters.push(
      enhancements.speechCleanupMode === 'noise_only'
        ? 'highpass=f=80,afftdn=nf=-18'
        : 'highpass=f=85,afftdn=nf=-25,acompressor=threshold=-20dB:ratio=3:attack=5:release=50'
    );
  }
  if (enhancements?.enhanceAudio) {
    filters.push('equalizer=f=200:t=q:w=1.2:g=2,equalizer=f=3200:t=q:w=1.4:g=3');
    if (
      !speechCleanup?.audioNoiseCleanup &&
      (!enhancements?.speechCleanup || enhancements.speechCleanupMode === 'noise_only')
    ) {
      filters.push('acompressor=threshold=-18dB:ratio=2.5:attack=10:release=80');
    }
  }
  if (
    !(speechCleanup?.enabled && speechCleanup.audioNoiseCleanup) &&
    (enhancements?.speechCleanup || enhancements?.enhanceAudio)
  ) {
    filters.push('loudnorm=I=-16:TP=-1.5:LRA=11');
  }
  return filters;
}

async function buildAudioGraphAndArgs(
  hasAudio: boolean,
  enhancements?: EnhancementOptions,
  dubAudioPath?: string,
  speechCleanup?: SpeechCleanupConfig,
  audioInLabel: string = '[0:a]',
  enhancedAudioPath?: string,
  sfxContext?: {
    autoSfx?: AutoSfxConfig;
    clipDurationSec: number;
    keptIntervals?: SpeechKeptInterval[];
    dubIsPreMixed?: boolean;
  }
): Promise<{
  extraInputArgs: string[];
  extraInputCount: number;
  extraFilterGraph: string[];
  audioOutputArgs: string[];
}> {
  const hasDub = Boolean(dubAudioPath && fs.existsSync(dubAudioPath));
  const dubIsPreMixed = Boolean(hasDub && sfxContext?.dubIsPreMixed);
  const hasEnhancedAudio = Boolean(!hasDub && hasAudio && enhancedAudioPath && fs.existsSync(enhancedAudioPath));
  const sfxEvents = resolveEffectiveAutoSfxEvents(sfxContext?.autoSfx);
  const sfxLibrary = sfxEvents.length > 0 ? await listSfxLibrary() : [];
  const masterVol = sfxContext?.autoSfx?.masterVolume ?? 0.85;
  const clipDurationSec = Math.max(0.5, sfxContext?.clipDurationSec ?? 30);

  if (!hasAudio && !hasDub) {
    if (sfxEvents.length > 0) {
      const baseInputArgs = [
        '-f',
        'lavfi',
        '-i',
        `anullsrc=r=44100:cl=stereo:d=${clipDurationSec.toFixed(3)}`,
      ];
      const sfxPlan = buildAutoSfxFilterGraph({
        baseAudioLabel: '[1:a]',
        outLabel: '[aout]',
        events: sfxEvents,
        library: sfxLibrary,
        firstInputIndex: 2,
        masterVolume: masterVol,
        clipDurationSec,
        keptIntervals: sfxContext?.keptIntervals,
      });
      if (sfxPlan.appliedCount > 0) {
        return {
          extraInputArgs: [...baseInputArgs, ...sfxPlan.inputArgs],
          extraInputCount: 1 + sfxPlan.extraInputCount,
          extraFilterGraph: sfxPlan.filterGraph,
          audioOutputArgs: ['-map', '[aout]', '-c:a', 'aac', '-b:a', '128k', '-shortest'],
        };
      }
    }
    return { extraInputArgs: [], extraInputCount: 0, extraFilterGraph: [], audioOutputArgs: ['-an'] };
  }

  const baseInputArgs = hasDub
    ? ['-i', dubAudioPath!]
    : hasEnhancedAudio
      ? ['-i', enhancedAudioPath!]
      : [];
  const baseInputCount = baseInputArgs.length > 0 ? 1 : 0;
  const audioFilters = hasEnhancedAudio || dubIsPreMixed
    ? []
    : getAudioFilterList(enhancements, speechCleanup);
  const usingCustomLabel = audioInLabel !== '[0:a]' || hasEnhancedAudio;

  if (hasDub) {
    const extraFilterGraph: string[] = [];
    let mixLabel = '[dub_voice]';
    const dubInputLbl = dubIsPreMixed && audioInLabel !== '[0:a]' ? audioInLabel : '[1:a]';
    extraFilterGraph.push(`${dubInputLbl}aresample=44100,aformat=channel_layouts=stereo[dub_voice]`);
    if (hasAudio && !dubIsPreMixed) {
      const origChain = audioFilters.length
        ? `${audioInLabel}${audioFilters.join(',')},volume=0.15[orig_bg]`
        : `${audioInLabel}volume=0.15[orig_bg]`;
      extraFilterGraph.push(origChain);
      extraFilterGraph.push(
        `[orig_bg][dub_voice]amix=inputs=2:duration=first:normalize=0[adub]`
      );
      mixLabel = '[adub]';
    }
    if (sfxEvents.length > 0) {
      const sfxPlan = buildAutoSfxFilterGraph({
        baseAudioLabel: mixLabel,
        outLabel: '[aout]',
        events: sfxEvents,
        library: sfxLibrary,
        firstInputIndex: 1 + baseInputCount,
        masterVolume: masterVol,
        clipDurationSec,
        keptIntervals: sfxContext?.keptIntervals,
      });
      if (sfxPlan.appliedCount > 0) {
        extraFilterGraph.push(...sfxPlan.filterGraph);
        return {
          extraInputArgs: [...baseInputArgs, ...sfxPlan.inputArgs],
          extraInputCount: baseInputCount + sfxPlan.extraInputCount,
          extraFilterGraph,
          audioOutputArgs: ['-map', '[aout]', '-c:a', 'aac', '-b:a', '128k', '-shortest'],
        };
      }
    }
    if (enhancements?.autoSfx && !sfxContext?.autoSfx) {
      extraFilterGraph.push(
        `aevalsrc='0.10*sin(2*PI*520*t)*exp(-4.5*t)+0.06*sin(2*PI*780*t)*exp(-6*t)':d=0.6:s=44100[sfx_raw]`,
        `[sfx_raw]afade=t=in:st=0:d=0.04,afade=t=out:st=0.25:d=0.35[sfx]`,
        `${mixLabel}[sfx]amix=inputs=2:duration=first:normalize=0[aout]`
      );
    } else {
      extraFilterGraph.push(`${mixLabel}anull[aout]`);
    }
    return {
      extraInputArgs: baseInputArgs,
      extraInputCount: baseInputCount,
      extraFilterGraph,
      audioOutputArgs: ['-map', '[aout]', '-c:a', 'aac', '-b:a', '128k', '-shortest'],
    };
  }

  if (sfxEvents.length > 0) {
    const baseChain = audioFilters.length
      ? `${audioInLabel}${audioFilters.join(',')}[abase]`
      : `${audioInLabel}anull[abase]`;
    const sfxPlan = buildAutoSfxFilterGraph({
      baseAudioLabel: '[abase]',
      outLabel: '[aout]',
      events: sfxEvents,
      library: sfxLibrary,
      firstInputIndex: 1 + baseInputCount,
      masterVolume: masterVol,
      clipDurationSec,
      keptIntervals: sfxContext?.keptIntervals,
    });
    if (sfxPlan.appliedCount > 0) {
      return {
        extraInputArgs: [...baseInputArgs, ...sfxPlan.inputArgs],
        extraInputCount: baseInputCount + sfxPlan.extraInputCount,
        extraFilterGraph: [baseChain, ...sfxPlan.filterGraph],
        audioOutputArgs: ['-map', '[aout]', '-c:a', 'aac', '-b:a', '128k', '-shortest'],
      };
    }
  }

  if (enhancements?.autoSfx && !sfxContext?.autoSfx) {
    const baseChain = audioFilters.length
      ? `${audioInLabel}${audioFilters.join(',')}[abase]`
      : `${audioInLabel}anull[abase]`;
    const extraFilterGraph = [
      baseChain,
      `aevalsrc='0.10*sin(2*PI*520*t)*exp(-4.5*t)+0.06*sin(2*PI*780*t)*exp(-6*t)':d=0.6:s=44100[sfx_raw]`,
      `[sfx_raw]afade=t=in:st=0:d=0.04,afade=t=out:st=0.25:d=0.35[sfx]`,
      `[abase][sfx]amix=inputs=2:duration=first:normalize=0[aout]`,
    ];
    return {
      extraInputArgs: baseInputArgs,
      extraInputCount: baseInputCount,
      extraFilterGraph,
      audioOutputArgs: ['-map', '[aout]', '-c:a', 'aac', '-b:a', '128k', '-shortest'],
    };
  }

  if (usingCustomLabel) {
    const extraFilterGraph = audioFilters.length
      ? [`${audioInLabel}${audioFilters.join(',')}[aout]`]
      : [`${audioInLabel}anull[aout]`];
    return {
      extraInputArgs: baseInputArgs,
      extraInputCount: baseInputCount,
      extraFilterGraph,
      audioOutputArgs: ['-map', '[aout]', '-c:a', 'aac', '-b:a', '128k', '-shortest'],
    };
  }

  const audioOutputArgs: string[] = ['-map', '0:a'];
  if (audioFilters.length) {
    audioOutputArgs.push('-af', audioFilters.join(','));
  }
  audioOutputArgs.push('-c:a', 'aac', '-b:a', '128k', '-shortest');
  return { extraInputArgs: [], extraInputCount: 0, extraFilterGraph: [], audioOutputArgs };
}

function buildPostVideoEffectsChain(
  inLabel: string,
  outLabel: string,
  outW: number,
  outH: number,
  duration: number,
  assPath: string | undefined,
  hasSubtitles: boolean,
  enhancements?: EnhancementOptions,
  hookContext?: {
    autoHook?: AutoHookConfig;
    hookTitle?: string;
    aspectRatio: AspectRatio;
    subtitlePosition?: SubtitlePosition;
    subtitleEnabled?: boolean;
  },
  autoZoomContext?: {
    autoZoom?: AutoZoomConfig;
    autoTransitions?: AutoTransitionConfig;
    autoColor?: AutoColorConfig;
    keptIntervals?: SpeechKeptInterval[];
    framingMode?: FramingMode;
  }
): string[] {
  const chain: string[] = [];
  let current = inLabel;

  const baseModifiers: string[] = [];
  const zoomPlan = buildAutoZoomVideoFilters({
    inLabel: '',
    outLabel: '',
    outW,
    outH,
    autoZoom: autoZoomContext?.autoZoom,
    keptIntervals: autoZoomContext?.keptIntervals,
    editedDurationSec: duration,
    framingMode: autoZoomContext?.framingMode,
    legacyFallbackEnabled: Boolean(enhancements?.autoZoom),
  });
  if (zoomPlan.applied && zoomPlan.filters.length > 0) {
    baseModifiers.push(zoomPlan.filters[0]);
  }
  const colorPlan = buildAutoColorVideoFilters({
    autoColor: autoZoomContext?.autoColor,
    durationSec: duration,
    keptIntervals: autoZoomContext?.keptIntervals,
    legacyFallbackEnabled: Boolean(enhancements?.autoColorCorrection),
  });
  if (colorPlan.applied && colorPlan.filters.length > 0) {
    baseModifiers.push(...colorPlan.filters);
  } else if (enhancements?.motionGraphics) {
    baseModifiers.push('eq=contrast=1.04:saturation=1.06');
  }

  if (baseModifiers.length) {
    chain.push(`${current}${baseModifiers.join(',')}[v_base_mod]`);
    current = '[v_base_mod]';
  }

  const trPlan = buildAutoTransitionsVideoFilters({
    inLabel: current,
    outLabel: '[v_tr_out]',
    outW,
    outH,
    durationSec: duration,
    autoTransitions: autoZoomContext?.autoTransitions,
    keptIntervals: autoZoomContext?.keptIntervals,
    legacyFallbackEnabled: Boolean(enhancements?.autoTransitions || enhancements?.motionGraphics),
  });
  if (trPlan.applied && trPlan.filters.length > 0) {
    chain.push(...trPlan.filters);
    current = '[v_tr_out]';
  }

  const needsHookVideoBg = Boolean(
    hookContext?.autoHook?.enabled && hookContext.autoHook.mode !== 'visual_intro'
  );
  const preAssLabel = needsHookVideoBg ? '[v_prehook]' : outLabel;

  if (enhancements?.autoBroll && duration >= 6) {
    const bStart = Math.min(duration - 2.2, Math.max(2.5, duration * 0.38));
    const bEnd = Math.min(duration - 0.5, bStart + 2.4);
    chain.push(`${current}split=2[vb_main][vb_cut]`);
    const cutZoom =
      enhancements.autoBrollMode === 'ambient_frame'
        ? `crop=w=floor(iw*0.86/2)*2:h=floor(ih*0.86/2)*2:x=floor(iw*0.07):y=floor(ih*0.07),scale=${outW}:${outH}:flags=lanczos,eq=contrast=1.08:saturation=1.15`
        : `crop=w=floor(iw*0.78/2)*2:h=floor(ih*0.78/2)*2:x=floor(iw*0.11):y=floor(ih*0.11),scale=${outW}:${outH}:flags=lanczos`;
    chain.push(`[vb_cut]${cutZoom}[vb_zoomed]`);
    const tailStr =
      !needsHookVideoBg && hasSubtitles && assPath
        ? `,ass='${escapeFilterPath(assPath)}'`
        : '';
    chain.push(
      `[vb_main][vb_zoomed]overlay=enable='between(t,${bStart.toFixed(2)},${bEnd.toFixed(2)})'${tailStr}${preAssLabel}`
    );
  } else {
    if (!needsHookVideoBg && hasSubtitles && assPath) {
      chain.push(`${current}ass='${escapeFilterPath(assPath)}'${preAssLabel}`);
    } else {
      chain.push(`${current}null${preAssLabel}`);
    }
  }

  if (needsHookVideoBg && hookContext) {
    const postBgLabel = hasSubtitles && assPath ? '[v_hookbg]' : outLabel;
    chain.push(
      ...buildAutoHookVideoFilters({
        inLabel: preAssLabel,
        outLabel: postBgLabel,
        width: outW,
        height: outH,
        autoHook: hookContext.autoHook,
        fallbackHeadline: hookContext.hookTitle ?? '',
        aspectRatio: hookContext.aspectRatio,
        clipDuration: duration,
        subtitlePosition: hookContext.subtitlePosition,
        subtitleEnabled: hookContext.subtitleEnabled,
      })
    );
    if (hasSubtitles && assPath) {
      chain.push(`${postBgLabel}ass='${escapeFilterPath(assPath)}'${outLabel}`);
    }
  }

  return chain;
}

async function renderAdaptiveSpeakerVideo(params: RenderClipParams & { adaptiveFraming: AdaptiveFramingPlan }): Promise<void> {
  const { originalPath, outClipPath, assPath, startTime, endTime, srcWidth, srcHeight, hasAudio, adaptiveFraming } = params;
  const sourceDuration = Math.max(0.5, endTime - startTime);
  const keptIntervals =
    params.speechKeptIntervals && params.speechKeptIntervals.length > 0
      ? params.speechKeptIntervals
      : resolveEffectiveKeptIntervals(params.speechCleanup, sourceDuration);
  const hasPreMixedDub = Boolean(
    params.dubIsPreMixed && params.dubAudioPath && fs.existsSync(params.dubAudioPath)
  );
  const hasEnhancedAudio = Boolean(
    !hasPreMixedDub &&
    hasAudio &&
    !(params.dubAudioPath && fs.existsSync(params.dubAudioPath)) &&
    params.enhancedAudioPath &&
    fs.existsSync(params.enhancedAudioPath)
  );
  const rawAudioInLabel = hasPreMixedDub || hasEnhancedAudio ? '[1:a]' : '[0:a]';
  const cutPlan = buildNonDestructiveCutConcatFilters({
    hasAudio,
    keptIntervals,
    softTransitions: params.speechCleanup?.softTransitions ?? true,
    inAudioLabel: rawAudioInLabel,
  });
  const effectiveDuration = cutPlan.appliedCuts ? cutPlan.editedDurationSec : sourceDuration;
  const vSourceLabel = cutPlan.appliedCuts ? '[vsc_cut]' : '[0:v]';
  const aSourceLabel = cutPlan.appliedCuts ? '[asc_cut]' : rawAudioInLabel;

  const hasSubtitles = Boolean(
    (params.subtitleEnabled || params.motionGraphics?.enabled) && assPath && fs.existsSync(assPath)
  );
  const rawIntervals = adaptiveFraming.intervals.length
    ? adaptiveFraming.intervals
    : [{ start: 0, end: sourceDuration, speakers: [] }];
  const mappedIntervals = cutPlan.appliedCuts
    ? rawIntervals.map((item) => ({
        start: mapSourceTimeToEditedTime(item.start, keptIntervals),
        end: mapSourceTimeToEditedTime(item.end, keptIntervals),
        speakers: item.speakers,
      }))
    : rawIntervals;
  const scenes = mappedIntervals.map((interval) => {
    const people = [...new Set(interval.speakers
      .map((speaker) => adaptiveFraming.speakerToPerson[speaker])
      .filter((personId): personId is string => Boolean(personId && adaptiveFraming.people[personId])))];
    return { start: Math.max(0, interval.start), end: Math.min(effectiveDuration, interval.end), people };
  }).filter((scene) => scene.end - scene.start >= 0.04);
  if (!scenes.length) throw new Error('Não foi possível montar a linha do tempo de enquadramento por falante.');

  const branches = scenes.reduce((count, scene) => count + Math.max(1, scene.people.length), 0);
  const filters: string[] = [...cutPlan.filters];
  const sourceLabels = Array.from({ length: branches }, (_, index) => `[src${index}]`).join('');
  filters.push(branches === 1 ? `${vSourceLabel}null${sourceLabels}` : `${vSourceLabel}split=${branches}${sourceLabels}`);
  let branchIndex = 0;
  const sceneLabels: string[] = [];

  for (let sceneIndex = 0; sceneIndex < scenes.length; sceneIndex++) {
    const scene = scenes[sceneIndex];
    const activePeople = scene.people.length ? scene.people : ['__center__'];
    const cellBaseHeight = activePeople.length === 1
      ? 1920
      : Math.max(2, Math.floor((1920 / activePeople.length) / 2) * 2);
    const cellLabels: string[] = [];
    for (let personIndex = 0; personIndex < activePeople.length; personIndex++) {
      const personId = activePeople[personIndex];
      const cellHeight = personIndex === activePeople.length - 1
        ? 1920 - cellBaseHeight * (activePeople.length - 1)
        : cellBaseHeight;
      const inputLabel = `[src${branchIndex++}]`;
      const cellLabel = `[cell${sceneIndex}_${personIndex}]`;
      if (personId === '__center__') {
        const cropW = Math.max(2, Math.min(srcWidth - (srcWidth % 2), Math.floor((srcHeight * 9 / 16) / 2) * 2));
        const cropH = Math.max(2, srcHeight - (srcHeight % 2));
        const x = Math.max(0, Math.floor((srcWidth - cropW) / 2));
        filters.push(`${inputLabel}crop=w=${cropW}:h=${cropH}:x=${x}:y=0,scale=1080:${cellHeight}:flags=lanczos,trim=start=${scene.start.toFixed(3)}:end=${scene.end.toFixed(3)},setpts=PTS-STARTPTS${cellLabel}`);
      } else {
        const person = adaptiveFraming.people[personId];
        const plan = computePersonCropPlan(person, srcWidth, srcHeight, 1080 / cellHeight);
        filters.push(`${inputLabel}crop=w=${plan.cropW}:h=${plan.cropH}:x='${plan.xExpr}':y='${plan.yExpr}',scale=1080:${cellHeight}:flags=lanczos,trim=start=${scene.start.toFixed(3)}:end=${scene.end.toFixed(3)},setpts=PTS-STARTPTS${cellLabel}`);
      }
      cellLabels.push(cellLabel);
    }

    const sceneLabel = `[scene${sceneIndex}]`;
    const stack = cellLabels.length === 1
      ? `${cellLabels[0]}setsar=1${sceneLabel}`
      : `${cellLabels.join('')}vstack=inputs=${cellLabels.length},scale=1080:1920:flags=lanczos,setsar=1${sceneLabel}`;
    filters.push(stack);
    sceneLabels.push(sceneLabel);
  }

  filters.push(`${sceneLabels.join('')}concat=n=${sceneLabels.length}:v=1:a=0[vadapt]`);
  const audioPlan = await buildAudioGraphAndArgs(
    hasAudio,
    params.enhancements,
    params.dubAudioPath,
    params.speechCleanup,
    aSourceLabel,
    params.enhancedAudioPath,
    {
      autoSfx: params.autoSfx,
      clipDurationSec: effectiveDuration,
      keptIntervals,
      dubIsPreMixed: params.dubIsPreMixed,
    }
  );
  const mainCacheDir =
    params.pipOverlayCacheDir ?? path.join(path.dirname(outClipPath), '.pip_cache');
  const effectivePipOverlay = params.skipPipOverlay ? undefined : params.pipOverlay;
  const pipSwapActiveForExport = Boolean(
    isPipSwapActive(effectivePipOverlay) &&
      params.pipVideoPath &&
      fs.existsSync(params.pipVideoPath)
  );
  const pipSwapNonCornerInAdaptive = Boolean(
    pipSwapActiveForExport && (effectivePipOverlay?.swapStyle ?? 'floating_cards') !== 'pip_corner'
  );
  const mainTransformForAdaptiveCanvas =
    pipSwapNonCornerInAdaptive && params.mainTransform
      ? {
          ...params.mainTransform,
          borderRadius: 0,
          borderWidth: 0,
          borderImageRelativePath: undefined,
          borderImageFilename: undefined,
          borderImageTransform: undefined,
        }
      : params.mainTransform;
  const mainCanvasPlan = await buildMainCanvasTransformAndBackgroundPlan({
    inVideoLabel: '[vadapt]',
    outVideoLabel: '[vadapt_main]',
    outW: 1080,
    outH: 1920,
    durationSec: effectiveDuration,
    mainTransform: mainTransformForAdaptiveCanvas,
    mainBackground: pipSwapActiveForExport ? null : params.mainBackground,
    cacheDir: mainCacheDir,
    firstInputIndex: 1 + audioPlan.extraInputCount,
    mediaAspectRatio: 1080 / 1920,
    inVideoWidth: 1080,
    inVideoHeight: 1920,
    fps: Math.max(24, Math.min(60, Math.round(params.srcFps ?? 30))),
  });
  filters.push(...mainCanvasPlan.filterChain);

  const prePipOvPlan = await buildFfmpegMediaOverlaysPlan({
    overlayItems: params.prePipMediaOverlays ?? [],
    projectId: params.projectId ?? '',
    cacheDir: params.projectId ? undefined : mainCacheDir,
    inVideoLabel: mainCanvasPlan.outLabel,
    outVideoLabel: '[vadapt_prepip_ov]',
    outW: 1080,
    outH: 1920,
    fps: Math.max(24, Math.min(60, Math.round(params.srcFps ?? 30))),
    totalDur: effectiveDuration,
    firstInputIndex: 1 + audioPlan.extraInputCount + mainCanvasPlan.inputCount,
    labelPrefix: 'prepip_ov',
  });
  filters.push(...prePipOvPlan.filterChain);

  const pipPlan = await buildFfmpegPipOverlayPlan({
    pip: effectivePipOverlay,
    pipVideoAbsPath: params.pipVideoPath,
    pipSrcWidth: params.pipSrcWidth,
    pipSrcHeight: params.pipSrcHeight,
    pipHasAudio: params.pipHasAudio,
    cacheDir: mainCacheDir,
    inVideoLabel: prePipOvPlan.outLabel,
    outVideoLabel: '[vadapt_pip]',
    outWidth: 1080,
    outHeight: 1920,
    clipDurationSec: effectiveDuration,
    firstInputIndex:
      1 + audioPlan.extraInputCount + mainCanvasPlan.inputCount + prePipOvPlan.inputCount,
    mainTransform: params.mainTransform,
    mainBackground: params.mainBackground,
  });
  filters.push(...pipPlan.filterChain);

  const hasEmojiOverlays = Boolean(params.emojiOverlays?.length);
  const postOutLabel = hasEmojiOverlays ? '[v_pre_emo]' : '[vout]';
  filters.push(
    ...buildPostVideoEffectsChain(
      pipPlan.outLabel,
      postOutLabel,
      1080,
      1920,
      effectiveDuration,
      assPath,
      hasSubtitles,
      params.enhancements,
      {
        autoHook: params.autoHook,
        hookTitle: params.hookTitle,
        aspectRatio: '9:16',
        subtitlePosition: params.subtitlePosition,
        subtitleEnabled: params.subtitleEnabled,
      },
      {
        autoZoom: params.autoZoom,
        autoTransitions: params.autoTransitions,
        autoColor: params.autoColor,
        keptIntervals,
        framingMode: 'split_screen',
      }
    )
  );
  const emojiPlan = await buildFfmpegEmojiOverlayPlan({
    placements: params.emojiOverlays ?? [],
    inVideoLabel: postOutLabel,
    outVideoLabel: '[vout]',
    firstInputIndex:
      1 +
      audioPlan.extraInputCount +
      mainCanvasPlan.inputCount +
      prePipOvPlan.inputCount +
      pipPlan.inputCount,
  });
  mixAudioLabelsIntoAudioPlan(
    audioPlan,
    prePipOvPlan.extraAudioFilterChain,
    prePipOvPlan.extraAudioLabels,
    'ov',
    effectiveDuration
  );
  applyPipAudioMixToAudioPlan(audioPlan, pipPlan, effectivePipOverlay, effectiveDuration);
  filters.push(...emojiPlan.filterChain);
  filters.push(...audioPlan.extraFilterGraph);
  const finalVideoMap = emojiPlan.finalLabel;
  const args = [
    '-y', '-ss', String(Math.max(0, startTime)), '-t', String(sourceDuration), '-i', originalPath,
    ...audioPlan.extraInputArgs,
    ...mainCanvasPlan.inputArgs,
    ...prePipOvPlan.inputArgs,
    ...pipPlan.inputArgs,
    ...emojiPlan.inputArgs,
    '-filter_complex', filters.join(';'), '-map', finalVideoMap,
    ...audioPlan.audioOutputArgs,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outClipPath,
  ];
  await fs.promises.mkdir(path.dirname(outClipPath), { recursive: true });
  try {
    await execFfmpegWithProgress(args, {
      durationSec: effectiveDuration,
      onProgress: params.onProgress,
      signal: params.signal,
    });
  } catch (err) {
    if (isExportCancelledError(err)) {
      await fs.promises.rm(outClipPath, { force: true }).catch(() => undefined);
    }
    throw err;
  } finally {
    for (const cp of [...(mainCanvasPlan.cleanupPaths ?? []), ...(pipPlan.cleanupPaths ?? [])]) {
      await fs.promises.rm(cp, { force: true }).catch(() => undefined);
    }
  }
}

export async function renderClipVideo(params: RenderClipParams): Promise<void> {
  const {
    originalPath,
    outClipPath,
    assPath,
    startTime,
    endTime,
    srcWidth,
    srcHeight,
    hasAudio,
    aspectRatio,
    cropOffsetX,
    framingMode = 'center',
    splitScreen,
    subtitleEnabled,
    enhancements,
    dubAudioPath,
  } = params;

  if (params.signal?.aborted) {
    throw new ExportCancelledError();
  }

  await fs.promises.mkdir(path.dirname(outClipPath), { recursive: true });
  const sourceDuration = Math.max(0.5, endTime - startTime);
  const keptIntervals =
    params.speechKeptIntervals && params.speechKeptIntervals.length > 0
      ? params.speechKeptIntervals
      : resolveEffectiveKeptIntervals(params.speechCleanup, sourceDuration);
  const hasPreMixedDub = Boolean(
    params.dubIsPreMixed && dubAudioPath && fs.existsSync(dubAudioPath)
  );
  const hasEnhancedAudio = Boolean(
    !hasPreMixedDub &&
    hasAudio &&
    !(dubAudioPath && fs.existsSync(dubAudioPath)) &&
    params.enhancedAudioPath &&
    fs.existsSync(params.enhancedAudioPath)
  );
  const rawAudioInLabel = hasPreMixedDub || hasEnhancedAudio ? '[1:a]' : '[0:a]';
  const cutPlan = buildNonDestructiveCutConcatFilters({
    hasAudio,
    keptIntervals,
    softTransitions: params.speechCleanup?.softTransitions ?? true,
    inAudioLabel: rawAudioInLabel,
  });
  const effectiveDuration = cutPlan.appliedCuts ? cutPlan.editedDurationSec : sourceDuration;
  const vSourceLabel = cutPlan.appliedCuts ? '[vsc_cut]' : '[0:v]';
  const aSourceLabel = cutPlan.appliedCuts ? '[asc_cut]' : rawAudioInLabel;

  const hasSubtitles = Boolean(
    (subtitleEnabled || params.motionGraphics?.enabled) && assPath && fs.existsSync(assPath)
  );

  const hookCtx = {
    autoHook: params.autoHook,
    hookTitle: params.hookTitle,
    aspectRatio,
    subtitlePosition: params.subtitlePosition,
    subtitleEnabled,
  };

  let renderedOutW = getTargetDimensions(aspectRatio).width;
  let renderedOutH = getTargetDimensions(aspectRatio).height;

  let pipSrcWidth = params.pipOverlay?.srcWidth;
  let pipSrcHeight = params.pipOverlay?.srcHeight;
  let pipHasAudio = params.pipOverlay?.hasAudio;
  if (
    params.pipOverlay?.enabled &&
    params.pipVideoPath &&
    fs.existsSync(params.pipVideoPath) &&
    (!pipSrcWidth || !pipSrcHeight || pipHasAudio === undefined)
  ) {
    const pipProbe = await probeVideo(params.pipVideoPath).catch(() => undefined);
    if (pipProbe) {
      pipSrcWidth = pipProbe.width;
      pipSrcHeight = pipProbe.height;
      pipHasAudio = pipProbe.hasAudio;
    }
  }
  const pipCacheDir =
    params.pipOverlayCacheDir ?? path.join(path.dirname(outClipPath), '.pip_cache');
  const effectivePipOverlay = params.skipPipOverlay ? undefined : params.pipOverlay;
  const resolvedSrcFps = Math.max(24, Math.min(60, Math.round(params.srcFps ?? 30)));
  const pipSwapActiveForExport = Boolean(
    isPipSwapActive(effectivePipOverlay) &&
      params.pipVideoPath &&
      fs.existsSync(params.pipVideoPath)
  );
  const pipSwapNonCornerForExport = Boolean(
    pipSwapActiveForExport && (effectivePipOverlay?.swapStyle ?? 'floating_cards') !== 'pip_corner'
  );
  const mainTransformForCanvasPlan =
    pipSwapNonCornerForExport && params.mainTransform
      ? {
          ...params.mainTransform,
          borderRadius: 0,
          borderWidth: 0,
          borderImageRelativePath: undefined,
          borderImageFilename: undefined,
          borderImageTransform: undefined,
        }
      : params.mainTransform;

  if (framingMode === 'smart_layout' && params.smartLayout?.enabled !== false) {
    const baseConfig = params.smartLayout;
    if (!baseConfig?.intervals.length) {
      throw new Error('Configure a câmera e gere a timeline do Smart Layout antes de renderizar.');
    }
    const effectiveAspect = baseConfig.targetAspectRatio ?? aspectRatio;
    const config = {
      ...baseConfig,
      targetAspectRatio: effectiveAspect,
      fitCropRatio: baseConfig.fitCropRatio ?? params.fitCropRatio,
    };
    const audioPlan = await buildAudioGraphAndArgs(
      hasAudio,
      enhancements,
      dubAudioPath,
      params.speechCleanup,
      aSourceLabel,
      params.enhancedAudioPath,
      {
        autoSfx: params.autoSfx,
        clipDurationSec: effectiveDuration,
        keptIntervals,
        dubIsPreMixed: params.dubIsPreMixed,
      }
    );
    const graph = buildSmartLayoutFilterGraph({
      config,
      vSourceLabel,
      srcWidth,
      srcHeight,
      sourceDuration,
      effectiveDuration,
      cutPlanFilters: cutPlan.filters,
      cutPlanApplied: cutPlan.appliedCuts,
      keptIntervals,
      mapTime: mapSourceTimeToEditedTime,
      fps: params.srcFps,
      firstInputIndex: 1 + audioPlan.extraInputCount,
      cacheDir: pipCacheDir,
      workDir: path.dirname(outClipPath),
      transcriptSegments: params.transcriptSegments,
      clipStartSec: startTime,
    });
    const dynInputArgs = graph.extraInputArgs ?? [];
    const dynInputCount = graph.extraInputCount ?? 0;
    const dynCleanupPaths = graph.cleanupPaths ?? [];
    renderedOutW = graph.outWidth;
    renderedOutH = graph.outHeight;
    const filters: string[] = [...graph.filters];
    const mainCanvasPlan = await buildMainCanvasTransformAndBackgroundPlan({
      inVideoLabel: graph.outLabel,
      outVideoLabel: '[vsmart_main]',
      outW: renderedOutW,
      outH: renderedOutH,
      durationSec: effectiveDuration,
      mainTransform: mainTransformForCanvasPlan,
      mainBackground: pipSwapActiveForExport ? null : params.mainBackground,
      cacheDir: pipCacheDir,
      firstInputIndex: 1 + audioPlan.extraInputCount + dynInputCount,
      mediaAspectRatio: renderedOutW / Math.max(1, renderedOutH),
      inVideoWidth: renderedOutW,
      inVideoHeight: renderedOutH,
      fps: resolvedSrcFps,
    });
    filters.push(...mainCanvasPlan.filterChain);

    const prePipOvPlan = await buildFfmpegMediaOverlaysPlan({
      overlayItems: params.prePipMediaOverlays ?? [],
      projectId: params.projectId ?? '',
      cacheDir: params.projectId ? undefined : pipCacheDir,
      inVideoLabel: mainCanvasPlan.outLabel,
      outVideoLabel: '[vsmart_prepip_ov]',
      outW: renderedOutW,
      outH: renderedOutH,
      fps: resolvedSrcFps,
      totalDur: effectiveDuration,
      firstInputIndex:
        1 + audioPlan.extraInputCount + dynInputCount + mainCanvasPlan.inputCount,
      labelPrefix: 'prepip_ov',
    });
    filters.push(...prePipOvPlan.filterChain);

    const pipPlan = await buildFfmpegPipOverlayPlan({
      pip: effectivePipOverlay,
      pipVideoAbsPath: params.pipVideoPath,
      pipSrcWidth,
      pipSrcHeight,
      pipHasAudio,
      cacheDir: pipCacheDir,
      inVideoLabel: prePipOvPlan.outLabel,
      outVideoLabel: '[vsmart_pip]',
      outWidth: renderedOutW,
      outHeight: renderedOutH,
      clipDurationSec: effectiveDuration,
      firstInputIndex:
        1 +
        audioPlan.extraInputCount +
        dynInputCount +
        mainCanvasPlan.inputCount +
        prePipOvPlan.inputCount,
      mainTransform: params.mainTransform,
      mainBackground: params.mainBackground,
    });
    filters.push(...pipPlan.filterChain);

    const hasEmojiOverlays = Boolean(params.emojiOverlays?.length);
    const postOutLabel = hasEmojiOverlays ? '[v_pre_emo]' : '[vout]';
    filters.push(
      ...buildPostVideoEffectsChain(
        pipPlan.outLabel,
        postOutLabel,
        renderedOutW,
        renderedOutH,
        effectiveDuration,
        assPath,
        hasSubtitles,
        enhancements,
        { ...hookCtx, aspectRatio: effectiveAspect },
        { autoZoom: params.autoZoom, autoTransitions: params.autoTransitions, autoColor: params.autoColor, keptIntervals, framingMode: 'smart_layout' }
      )
    );
    const emojiPlan = await buildFfmpegEmojiOverlayPlan({
      placements: params.emojiOverlays ?? [],
      inVideoLabel: postOutLabel,
      outVideoLabel: '[vout]',
      firstInputIndex:
        1 +
        audioPlan.extraInputCount +
        dynInputCount +
        mainCanvasPlan.inputCount +
        prePipOvPlan.inputCount +
        pipPlan.inputCount,
    });
    mixAudioLabelsIntoAudioPlan(
      audioPlan,
      prePipOvPlan.extraAudioFilterChain,
      prePipOvPlan.extraAudioLabels,
      'ov',
      effectiveDuration
    );
    applyPipAudioMixToAudioPlan(audioPlan, pipPlan, effectivePipOverlay, effectiveDuration);
    filters.push(...emojiPlan.filterChain);
    filters.push(...audioPlan.extraFilterGraph);
    const args = [
      '-y', '-ss', String(Math.max(0, startTime)), '-t', String(sourceDuration), '-i', originalPath,
      ...audioPlan.extraInputArgs,
      ...dynInputArgs,
      ...mainCanvasPlan.inputArgs,
      ...prePipOvPlan.inputArgs,
      ...pipPlan.inputArgs,
      ...emojiPlan.inputArgs,
      '-filter_complex', filters.join(';'), '-map', emojiPlan.finalLabel,
      ...audioPlan.audioOutputArgs,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outClipPath,
    ];
    try {
      await execFfmpegWithProgress(args, {
        durationSec: effectiveDuration,
        onProgress: params.onProgress,
        signal: params.signal,
      });
    } catch (err) {
      if (isExportCancelledError(err)) {
        await fs.promises.rm(outClipPath, { force: true }).catch(() => undefined);
      }
      throw err;
    } finally {
      for (const cp of [...dynCleanupPaths, ...(mainCanvasPlan.cleanupPaths ?? []), ...(pipPlan.cleanupPaths ?? [])]) {
        await fs.promises.rm(cp, { force: true }).catch(() => undefined);
      }
    }
  } else if (framingMode === 'split_screen') {
    renderedOutW = 1080;
    renderedOutH = 1920;
    const splitCfg = splitScreen ?? createDefaultSplitScreenConfig();
    if (splitCfg.dynamicAnimation?.enabled) {
      const audioPlan = await buildAudioGraphAndArgs(
        hasAudio,
        enhancements,
        dubAudioPath,
        params.speechCleanup,
        aSourceLabel,
        params.enhancedAudioPath,
        {
          autoSfx: params.autoSfx,
          clipDurationSec: effectiveDuration,
          keptIntervals,
          dubIsPreMixed: params.dubIsPreMixed,
        }
      );
      const dynGraph = buildDynamicAnimatedLayoutGraph({
        mode: 'split_screen',
        animationConfig: splitCfg.dynamicAnimation,
        splitScreen: splitCfg,
        vSourceLabel,
        cutPlanFilters: cutPlan.filters,
        srcWidth,
        srcHeight,
        effectiveDuration,
        fps: params.srcFps,
        firstInputIndex: 1 + audioPlan.extraInputCount,
        cacheDir: pipCacheDir,
        workDir: path.dirname(outClipPath),
        transcriptSegments: params.transcriptSegments,
        clipStartSec: startTime,
      });
      const mainCanvasPlan = await buildMainCanvasTransformAndBackgroundPlan({
        inVideoLabel: dynGraph.outLabel,
        outVideoLabel: '[vstack_main]',
        outW: 1080,
        outH: 1920,
        durationSec: effectiveDuration,
        mainTransform: mainTransformForCanvasPlan,
        mainBackground: pipSwapActiveForExport ? null : params.mainBackground,
        cacheDir: pipCacheDir,
        firstInputIndex: 1 + audioPlan.extraInputCount + dynGraph.extraInputCount,
        mediaAspectRatio: 1080 / 1920,
        inVideoWidth: 1080,
        inVideoHeight: 1920,
        fps: resolvedSrcFps,
      });
      const prePipOvPlan = await buildFfmpegMediaOverlaysPlan({
        overlayItems: params.prePipMediaOverlays ?? [],
        projectId: params.projectId ?? '',
        cacheDir: params.projectId ? undefined : pipCacheDir,
        inVideoLabel: mainCanvasPlan.outLabel,
        outVideoLabel: '[vstack_prepip_ov]',
        outW: 1080,
        outH: 1920,
        fps: resolvedSrcFps,
        totalDur: effectiveDuration,
        firstInputIndex:
          1 + audioPlan.extraInputCount + dynGraph.extraInputCount + mainCanvasPlan.inputCount,
        labelPrefix: 'prepip_ov',
      });
      const pipPlan = await buildFfmpegPipOverlayPlan({
        pip: effectivePipOverlay,
        pipVideoAbsPath: params.pipVideoPath,
        pipSrcWidth,
        pipSrcHeight,
        pipHasAudio,
        cacheDir: pipCacheDir,
        inVideoLabel: prePipOvPlan.outLabel,
        outVideoLabel: '[vstack_pip]',
        outWidth: 1080,
        outHeight: 1920,
        clipDurationSec: effectiveDuration,
        firstInputIndex:
          1 +
          audioPlan.extraInputCount +
          dynGraph.extraInputCount +
          mainCanvasPlan.inputCount +
          prePipOvPlan.inputCount,
        mainTransform: params.mainTransform,
        mainBackground: params.mainBackground,
      });
      const hasEmojiOverlays = Boolean(params.emojiOverlays?.length);
      const postOutLabel = hasEmojiOverlays ? '[v_pre_emo]' : '[vout]';
      const emojiPlan = await buildFfmpegEmojiOverlayPlan({
        placements: params.emojiOverlays ?? [],
        inVideoLabel: postOutLabel,
        outVideoLabel: '[vout]',
        firstInputIndex:
          1 +
          audioPlan.extraInputCount +
          dynGraph.extraInputCount +
          mainCanvasPlan.inputCount +
          prePipOvPlan.inputCount +
          pipPlan.inputCount,
      });
      mixAudioLabelsIntoAudioPlan(
        audioPlan,
        prePipOvPlan.extraAudioFilterChain,
        prePipOvPlan.extraAudioLabels,
        'ov',
        effectiveDuration
      );
      applyPipAudioMixToAudioPlan(audioPlan, pipPlan, effectivePipOverlay, effectiveDuration);
      const filterComplex = [
        ...dynGraph.filters,
        ...mainCanvasPlan.filterChain,
        ...prePipOvPlan.filterChain,
        ...pipPlan.filterChain,
        ...buildPostVideoEffectsChain(
          pipPlan.outLabel,
          postOutLabel,
          1080,
          1920,
          effectiveDuration,
          assPath,
          hasSubtitles,
          enhancements,
          { ...hookCtx, aspectRatio: '9:16' },
          { autoZoom: params.autoZoom, autoTransitions: params.autoTransitions, autoColor: params.autoColor, keptIntervals, framingMode: 'split_screen' }
        ),
        ...emojiPlan.filterChain,
        ...audioPlan.extraFilterGraph,
      ].join(';');
      const args = [
        '-y',
        '-ss',
        String(Math.max(0, startTime)),
        '-t',
        String(sourceDuration),
        '-i',
        originalPath,
        ...audioPlan.extraInputArgs,
        ...dynGraph.extraInputArgs,
        ...mainCanvasPlan.inputArgs,
        ...prePipOvPlan.inputArgs,
        ...pipPlan.inputArgs,
        ...emojiPlan.inputArgs,
        '-filter_complex',
        filterComplex,
        '-map',
        emojiPlan.finalLabel,
        ...audioPlan.audioOutputArgs,
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '22',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        outClipPath,
      ];
      try {
        await execFfmpegWithProgress(args, {
          durationSec: effectiveDuration,
          onProgress: params.onProgress,
          signal: params.signal,
        });
      } catch (err) {
        if (isExportCancelledError(err)) {
          await fs.promises.rm(outClipPath, { force: true }).catch(() => undefined);
        }
        throw err;
      } finally {
        for (const cp of [...dynGraph.cleanupPaths, ...(mainCanvasPlan.cleanupPaths ?? []), ...(pipPlan.cleanupPaths ?? [])]) {
          await fs.promises.rm(cp, { force: true }).catch(() => undefined);
        }
      }
    } else if (params.adaptiveFraming) {
      await renderAdaptiveSpeakerVideo({
        ...params,
        adaptiveFraming: params.adaptiveFraming,
        speechKeptIntervals: keptIntervals,
        pipSrcWidth,
        pipSrcHeight,
        pipHasAudio,
      });
    } else {
      const config = splitCfg;
      const topPerson = config.swapPositions ? config.bottom : config.top;
      const bottomPerson = config.swapPositions ? config.top : config.bottom;

      const topPlan = computePersonCropPlan(topPerson, srcWidth, srcHeight);
      const botPlan = computePersonCropPlan(bottomPerson, srcWidth, srcHeight);

      const hasEmojiOverlays = Boolean(params.emojiOverlays?.length);
      const postOutLabel = hasEmojiOverlays ? '[v_pre_emo]' : '[vout]';
      const audioPlan = await buildAudioGraphAndArgs(
        hasAudio,
        enhancements,
        dubAudioPath,
        params.speechCleanup,
        aSourceLabel,
        params.enhancedAudioPath,
        {
          autoSfx: params.autoSfx,
          clipDurationSec: effectiveDuration,
          keptIntervals,
          dubIsPreMixed: params.dubIsPreMixed,
        }
      );
      const mainCanvasPlan = await buildMainCanvasTransformAndBackgroundPlan({
        inVideoLabel: '[vstack]',
        outVideoLabel: '[vstack_main]',
        outW: 1080,
        outH: 1920,
        durationSec: effectiveDuration,
        mainTransform: mainTransformForCanvasPlan,
        mainBackground: pipSwapActiveForExport ? null : params.mainBackground,
        cacheDir: pipCacheDir,
        firstInputIndex: 1 + audioPlan.extraInputCount,
        mediaAspectRatio: 1080 / 1920,
        inVideoWidth: 1080,
        inVideoHeight: 1920,
        fps: resolvedSrcFps,
      });
      const prePipOvPlan = await buildFfmpegMediaOverlaysPlan({
        overlayItems: params.prePipMediaOverlays ?? [],
        projectId: params.projectId ?? '',
        cacheDir: params.projectId ? undefined : pipCacheDir,
        inVideoLabel: mainCanvasPlan.outLabel,
        outVideoLabel: '[vstack_prepip_ov]',
        outW: 1080,
        outH: 1920,
        fps: resolvedSrcFps,
        totalDur: effectiveDuration,
        firstInputIndex: 1 + audioPlan.extraInputCount + mainCanvasPlan.inputCount,
        labelPrefix: 'prepip_ov',
      });
      const pipPlan = await buildFfmpegPipOverlayPlan({
        pip: effectivePipOverlay,
        pipVideoAbsPath: params.pipVideoPath,
        pipSrcWidth,
        pipSrcHeight,
        pipHasAudio,
        cacheDir: pipCacheDir,
        inVideoLabel: prePipOvPlan.outLabel,
        outVideoLabel: '[vstack_pip]',
        outWidth: 1080,
        outHeight: 1920,
        clipDurationSec: effectiveDuration,
        firstInputIndex:
          1 + audioPlan.extraInputCount + mainCanvasPlan.inputCount + prePipOvPlan.inputCount,
        mainTransform: params.mainTransform,
        mainBackground: params.mainBackground,
      });
      const emojiPlan = await buildFfmpegEmojiOverlayPlan({
        placements: params.emojiOverlays ?? [],
        inVideoLabel: postOutLabel,
        outVideoLabel: '[vout]',
        firstInputIndex:
          1 +
          audioPlan.extraInputCount +
          mainCanvasPlan.inputCount +
          prePipOvPlan.inputCount +
          pipPlan.inputCount,
      });
      mixAudioLabelsIntoAudioPlan(
        audioPlan,
        prePipOvPlan.extraAudioFilterChain,
        prePipOvPlan.extraAudioLabels,
        'ov',
        effectiveDuration
      );
      applyPipAudioMixToAudioPlan(audioPlan, pipPlan, effectivePipOverlay, effectiveDuration);
      const filterComplex = [
        ...cutPlan.filters,
        `${vSourceLabel}split=2[s_top][s_bot]`,
        `[s_top]crop=w=${topPlan.cropW}:h=${topPlan.cropH}:x='${topPlan.xExpr}':y='${topPlan.yExpr}',scale=1080:960:flags=lanczos,setsar=1[vtop]`,
        `[s_bot]crop=w=${botPlan.cropW}:h=${botPlan.cropH}:x='${botPlan.xExpr}':y='${botPlan.yExpr}',scale=1080:960:flags=lanczos,setsar=1[vbot]`,
        `[vtop][vbot]vstack=inputs=2,setsar=1[vstack]`,
        ...mainCanvasPlan.filterChain,
        ...prePipOvPlan.filterChain,
        ...pipPlan.filterChain,
        ...buildPostVideoEffectsChain(
          pipPlan.outLabel,
          postOutLabel,
          1080,
          1920,
          effectiveDuration,
          assPath,
          hasSubtitles,
          enhancements,
          { ...hookCtx, aspectRatio: '9:16' },
          { autoZoom: params.autoZoom, autoTransitions: params.autoTransitions, autoColor: params.autoColor, keptIntervals, framingMode: 'split_screen' }
        ),
        ...emojiPlan.filterChain,
        ...audioPlan.extraFilterGraph,
      ].join(';');

      const args = [
        '-y',
        '-ss',
        String(Math.max(0, startTime)),
        '-t',
        String(sourceDuration),
        '-i',
        originalPath,
        ...audioPlan.extraInputArgs,
        ...mainCanvasPlan.inputArgs,
        ...prePipOvPlan.inputArgs,
        ...pipPlan.inputArgs,
        ...emojiPlan.inputArgs,
        '-filter_complex',
        filterComplex,
        '-map',
        emojiPlan.finalLabel,
        ...audioPlan.audioOutputArgs,
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '22',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        outClipPath,
      ];

      try {
        await execFfmpegWithProgress(args, {
          durationSec: effectiveDuration,
          onProgress: params.onProgress,
          signal: params.signal,
        });
      } catch (err) {
        if (isExportCancelledError(err)) {
          await fs.promises.rm(outClipPath, { force: true }).catch(() => undefined);
        }
        throw err;
      } finally {
        for (const cp of [...(mainCanvasPlan.cleanupPaths ?? []), ...(pipPlan.cleanupPaths ?? [])]) {
          await fs.promises.rm(cp, { force: true }).catch(() => undefined);
        }
      }
    }
  } else {
    const { width: outW, height: outH } = getTargetDimensions(aspectRatio);
    renderedOutW = outW;
    renderedOutH = outH;
    const targetRatio = outW / outH;
    const srcRatio = srcWidth / Math.max(1, srcHeight);
    const hasCustomMainBg = Boolean(
      params.mainBackground &&
        (params.mainBackground.type === 'color' || params.mainBackground.type === 'image')
    );
    const hasSegmentCrops = Boolean(
      params.mainTransform?.timeSegments?.some((seg) => Boolean(seg.crop))
    );
    const hasMainTransform = Boolean(
      params.mainTransform &&
        (params.mainTransform.scale < 0.995 ||
          (params.mainTransform.width ?? 1) < 0.995 ||
          (params.mainTransform.height ?? 1) < 0.995 ||
          Boolean(params.mainTransform.timeSegments?.length) ||
          params.mainTransform.fitMode === 'contain' ||
          (params.mainTransform.borderRadius ?? 0) > 0 ||
          (params.mainTransform.borderWidth ?? 0) > 0 ||
          Boolean(params.mainTransform.flipX) ||
          Boolean(params.mainTransform.flipY) ||
          Boolean(params.mainTransform.borderImageRelativePath) ||
          hasSegmentCrops)
    );
    const wantsContainMain = params.mainTransform?.fitMode === 'contain';

    let cropW: number;
    let cropH: number;
    let cropX: number;
    let cropY: number;

    if (srcRatio > targetRatio) {
      cropH = srcHeight - (srcHeight % 2);
      cropW = Math.floor(cropH * targetRatio);
      cropW -= cropW % 2;
      cropW = Math.min(cropW, srcWidth - (srcWidth % 2));
      const clampedOffset = Math.max(0, Math.min(1, cropOffsetX));
      cropX = Math.round((srcWidth - cropW) * clampedOffset);
      cropY = Math.round((srcHeight - cropH) / 2);
    } else {
      cropW = srcWidth - (srcWidth % 2);
      cropH = Math.floor(cropW / targetRatio);
      cropH -= cropH % 2;
      cropH = Math.min(cropH, srcHeight - (srcHeight % 2));
      cropX = Math.round((srcWidth - cropW) / 2);
      cropY = Math.round((srcHeight - cropH) / 2);
    }

    let baseFilters: string[];
    let mainContentAspectRatio = targetRatio;
    let baseInWidth = outW;
    let baseInHeight = outH;
    let baseCropOffsetX = 0.5;
    if (hasSegmentCrops) {
      baseFilters = [`${vSourceLabel}setsar=1[vbase]`];
      mainContentAspectRatio = srcRatio;
      baseInWidth = srcWidth;
      baseInHeight = srcHeight;
      baseCropOffsetX = cropOffsetX;
    } else if (params.manualCrop) {
      const { cropW: mcW, cropH: mcH, cropX: mcX, cropY: mcY } = computeEvenCropPixels(
        params.manualCrop,
        srcWidth,
        srcHeight
      );
      const mcRatio = mcW / Math.max(1, mcH);
      const ratioMatches = Math.abs(mcRatio - targetRatio) < 0.025;
      if (
        wantsContainMain ||
        (hasCustomMainBg || (hasMainTransform && !pipSwapNonCornerForExport)) &&
          (params.manualCrop.fitMode !== 'cover' ? !ratioMatches : true)
      ) {
        baseFilters = [
          `${vSourceLabel}crop=${mcW}:${mcH}:${mcX}:${mcY},setsar=1[vbase]`,
        ];
        mainContentAspectRatio = mcRatio;
        baseInWidth = mcW;
        baseInHeight = mcH;
      } else if (params.manualCrop.fitMode === 'cover') {
        baseFilters = [
          `${vSourceLabel}crop=${mcW}:${mcH}:${mcX}:${mcY},scale=${outW}:${outH}:force_original_aspect_ratio=increase:flags=lanczos,crop=${outW}:${outH},setsar=1[vbase]`,
        ];
      } else if (ratioMatches) {
        baseFilters = [
          `${vSourceLabel}crop=${mcW}:${mcH}:${mcX}:${mcY},scale=${outW}:${outH}:flags=lanczos,setsar=1[vbase]`,
        ];
      } else {
        baseFilters = [
          `${vSourceLabel}crop=${mcW}:${mcH}:${mcX}:${mcY},split=2[vcrop_bg_src][vcrop_fg_src]`,
          `[vcrop_bg_src]scale=${outW}:${outH}:force_original_aspect_ratio=increase:flags=lanczos,crop=${outW}:${outH},gblur=sigma=28,eq=brightness=-0.2,setsar=1[vcrop_bg]`,
          `[vcrop_fg_src]scale=${outW}:${outH}:force_original_aspect_ratio=decrease:flags=lanczos,setsar=1[vcrop_fg]`,
          `[vcrop_bg][vcrop_fg]overlay=(W-w)/2:(H-h)/2,setsar=1[vbase]`,
        ];
      }
    } else if (params.selectedAiLayout === 'fit') {
      const innerRatioMap: Record<Exclude<FitLayoutCropRatio, 'original'>, number> = {
        '16:9': 16 / 9,
        '4:3': 4 / 3,
        '1:1': 1,
      };
      const innerTargetRatio =
        params.fitCropRatio && params.fitCropRatio !== 'original'
          ? innerRatioMap[params.fitCropRatio]
          : null;
      let innerCropPrefix = '';
      let fitCroppedW = srcWidth;
      let fitCroppedH = srcHeight;
      if (innerTargetRatio) {
        let inW = srcWidth - (srcWidth % 2);
        let inH = srcHeight - (srcHeight % 2);
        if (srcRatio > innerTargetRatio) {
          inH = srcHeight - (srcHeight % 2);
          inW = Math.floor(inH * innerTargetRatio);
          inW -= inW % 2;
          inW = Math.min(inW, srcWidth - (srcWidth % 2));
        } else {
          inW = srcWidth - (srcWidth % 2);
          inH = Math.floor(inW / innerTargetRatio);
          inH -= inH % 2;
          inH = Math.min(inH, srcHeight - (srcHeight % 2));
        }
        const clampedOffset = Math.max(0, Math.min(1, cropOffsetX));
        const inX = Math.max(0, Math.round((srcWidth - inW) * clampedOffset));
        const inY = Math.max(0, Math.round((srcHeight - inH) / 2));
        innerCropPrefix = `crop=${inW}:${inH}:${inX}:${inY},`;
        fitCroppedW = inW;
        fitCroppedH = inH;
      }
      if (hasCustomMainBg || hasMainTransform) {
        baseFilters = [
          `${vSourceLabel}${innerCropPrefix}setsar=1[vbase]`,
        ];
        mainContentAspectRatio = innerTargetRatio ?? srcRatio;
        baseInWidth = fitCroppedW;
        baseInHeight = fitCroppedH;
      } else {
        baseFilters = [
          `${vSourceLabel}split=2[vfit_bg_src][vfit_fg_src]`,
          `[vfit_bg_src]scale=${outW}:${outH}:force_original_aspect_ratio=increase:flags=lanczos,crop=${outW}:${outH},gblur=sigma=28,eq=brightness=-0.12,setsar=1[vfit_bg]`,
          `[vfit_fg_src]${innerCropPrefix}scale=${outW}:${outH}:force_original_aspect_ratio=decrease:flags=lanczos,setsar=1[vfit_fg]`,
          `[vfit_bg][vfit_fg]overlay=(W-w)/2:(H-h)/2,setsar=1[vbase]`,
        ];
      }
    } else if (wantsContainMain) {
      baseFilters = [
        `${vSourceLabel}setsar=1[vbase]`,
      ];
      mainContentAspectRatio = srcRatio;
      baseInWidth = srcWidth;
      baseInHeight = srcHeight;
    } else if ((hasMainTransform && !pipSwapNonCornerForExport) || hasCustomMainBg) {
      baseFilters = [
        `${vSourceLabel}setsar=1[vbase]`,
      ];
      baseInWidth = srcWidth;
      baseInHeight = srcHeight;
      baseCropOffsetX = cropOffsetX;
    } else {
      baseFilters = [
        `${vSourceLabel}crop=${cropW}:${cropH}:${Math.max(0, cropX)}:${Math.max(0, cropY)},scale=${outW}:${outH}:flags=lanczos,setsar=1[vbase]`,
      ];
    }

    const hasMainFlip = Boolean(params.mainTransform?.flipX || params.mainTransform?.flipY);
    const hasPrePipOverlays = Boolean(params.prePipMediaOverlays?.length);
    const bypassBaseForPipSwap = Boolean(
      !hasPrePipOverlays &&
        !hasSegmentCrops &&
        pipSwapActiveForExport &&
        !params.manualCrop &&
        params.selectedAiLayout !== 'fit' &&
        !wantsContainMain &&
        !hasMainFlip &&
        (!hasMainTransform || pipSwapNonCornerForExport)
    );
    if (bypassBaseForPipSwap) {
      baseFilters = [];
    }

    const audioPlan = await buildAudioGraphAndArgs(
      hasAudio,
      enhancements,
      dubAudioPath,
      params.speechCleanup,
      aSourceLabel,
      params.enhancedAudioPath,
      {
        autoSfx: params.autoSfx,
        clipDurationSec: effectiveDuration,
        keptIntervals,
        dubIsPreMixed: params.dubIsPreMixed,
      }
    );
    const mainCanvasPlan = bypassBaseForPipSwap
      ? { inputArgs: [], inputCount: 0, filterChain: [], outLabel: vSourceLabel, cleanupPaths: [] }
      : await buildMainCanvasTransformAndBackgroundPlan({
          inVideoLabel: '[vbase]',
          outVideoLabel: '[vbase_main]',
          outW,
          outH,
          durationSec: effectiveDuration,
          mainTransform: mainTransformForCanvasPlan,
          mainBackground: pipSwapActiveForExport ? null : params.mainBackground,
          manualCrop: hasSegmentCrops ? params.manualCrop : null,
          cacheDir: pipCacheDir,
          firstInputIndex: 1 + audioPlan.extraInputCount,
          mediaAspectRatio: mainContentAspectRatio,
          inVideoWidth: baseInWidth,
          inVideoHeight: baseInHeight,
          cropOffsetX: baseCropOffsetX,
          fps: resolvedSrcFps,
        });
    const prePipOvPlan = await buildFfmpegMediaOverlaysPlan({
      overlayItems: params.prePipMediaOverlays ?? [],
      projectId: params.projectId ?? '',
      cacheDir: params.projectId ? undefined : pipCacheDir,
      inVideoLabel: mainCanvasPlan.outLabel,
      outVideoLabel: '[vbase_prepip_ov]',
      outW,
      outH,
      fps: resolvedSrcFps,
      totalDur: effectiveDuration,
      firstInputIndex: 1 + audioPlan.extraInputCount + mainCanvasPlan.inputCount,
      labelPrefix: 'prepip_ov',
    });
    const pipPlan = await buildFfmpegPipOverlayPlan({
      pip: effectivePipOverlay,
      pipVideoAbsPath: params.pipVideoPath,
      pipSrcWidth,
      pipSrcHeight,
      pipHasAudio,
      cacheDir: pipCacheDir,
      inVideoLabel: prePipOvPlan.outLabel,
      outVideoLabel: '[vbase_pip]',
      outWidth: outW,
      outHeight: outH,
      clipDurationSec: effectiveDuration,
      firstInputIndex:
        1 + audioPlan.extraInputCount + mainCanvasPlan.inputCount + prePipOvPlan.inputCount,
      ...(bypassBaseForPipSwap
        ? {
            mainSourceLabel: vSourceLabel,
            mainSrcWidth: srcWidth,
            mainSrcHeight: srcHeight,
            mainCropOffsetX: cropOffsetX,
          }
        : {}),
      mainTransform: params.mainTransform,
      mainBackground: params.mainBackground,
      fps: params.srcFps,
    });
    const hasEmojiOverlays = Boolean(params.emojiOverlays?.length);
    const postOutLabel = hasEmojiOverlays ? '[v_pre_emo]' : '[vout]';
    const postEffects = buildPostVideoEffectsChain(
      pipPlan.outLabel,
      postOutLabel,
      outW,
      outH,
      effectiveDuration,
      assPath,
      hasSubtitles,
      enhancements,
      hookCtx,
      { autoZoom: params.autoZoom, autoTransitions: params.autoTransitions, autoColor: params.autoColor, keptIntervals, framingMode }
    );
    const emojiPlan = await buildFfmpegEmojiOverlayPlan({
      placements: params.emojiOverlays ?? [],
      inVideoLabel: postOutLabel,
      outVideoLabel: '[vout]',
      firstInputIndex:
        1 +
        audioPlan.extraInputCount +
        mainCanvasPlan.inputCount +
        prePipOvPlan.inputCount +
        pipPlan.inputCount,
    });
    mixAudioLabelsIntoAudioPlan(
      audioPlan,
      prePipOvPlan.extraAudioFilterChain,
      prePipOvPlan.extraAudioLabels,
      'ov',
      effectiveDuration
    );
    applyPipAudioMixToAudioPlan(audioPlan, pipPlan, effectivePipOverlay, effectiveDuration);

    const args = [
      '-y',
      '-ss',
      String(Math.max(0, startTime)),
      '-t',
      String(sourceDuration),
      '-i',
      originalPath,
      ...audioPlan.extraInputArgs,
      ...mainCanvasPlan.inputArgs,
      ...prePipOvPlan.inputArgs,
      ...pipPlan.inputArgs,
      ...emojiPlan.inputArgs,
      '-filter_complex',
      [...cutPlan.filters, ...baseFilters, ...mainCanvasPlan.filterChain, ...prePipOvPlan.filterChain, ...pipPlan.filterChain, ...postEffects, ...emojiPlan.filterChain, ...audioPlan.extraFilterGraph].join(';'),
      '-map',
      emojiPlan.finalLabel,
      ...audioPlan.audioOutputArgs,
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '22',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      outClipPath,
    ];

    try {
      await execFfmpegWithProgress(args, {
        durationSec: effectiveDuration,
        onProgress: params.onProgress,
        signal: params.signal,
      });
    } catch (err) {
      if (isExportCancelledError(err)) {
        await fs.promises.rm(outClipPath, { force: true }).catch(() => undefined);
      }
      throw err;
    } finally {
      for (const cp of [...(mainCanvasPlan.cleanupPaths ?? []), ...(pipPlan.cleanupPaths ?? [])]) {
        await fs.promises.rm(cp, { force: true }).catch(() => undefined);
      }
    }
  }

  if (params.signal?.aborted) {
    await fs.promises.rm(outClipPath, { force: true }).catch(() => undefined);
    throw new ExportCancelledError();
  }

  if (params.autoHook?.enabled && params.autoHook.mode === 'visual_intro') {
    await prependVisualIntroIfNeeded({
      originalPath,
      clipPath: outClipPath,
      tempDir: path.dirname(outClipPath),
      width: renderedOutW,
      height: renderedOutH,
      aspectRatio: framingMode === 'split_screen' ? '9:16' : (params.smartLayout?.targetAspectRatio ?? aspectRatio),
      autoHook: params.autoHook,
      headlineText: params.hookTitle ?? '',
      clipStartTime: startTime,
      subtitlePosition: params.subtitlePosition,
      subtitleEnabled,
    });
  }
}

export async function createDemoVideoFromAudio(
  audioWavPath: string,
  outVideoPath: string
): Promise<void> {
  await fs.promises.mkdir(path.dirname(outVideoPath), { recursive: true });
  const fontPath = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
  const hasFont = fs.existsSync(fontPath);

  const filterParts = [
    '[0:a]showwaves=s=1280x240:mode=cline:rate=30:colors=#6366F1|#A5B4FC[waves]',
    'color=c=#09090B:s=1280x720:r=30[bg]',
    '[bg][waves]overlay=x=0:y=420:shortest=1[v1]',
  ];

  if (hasFont) {
    filterParts.push(
      `[v1]drawtext=fontfile='${fontPath}':text='PODCAST STUDIO · EPISODIO DEMO':fontsize=36:fontcolor=#F4F4F5:x=(w-text_w)/2:y=180,drawtext=fontfile='${fontPath}':text='Produtividade e IA na Pratica':fontsize=22:fontcolor=#A1A1AA:x=(w-text_w)/2:y=235[vout]`
    );
  } else {
    filterParts.push('[v1]copy[vout]');
  }

  await execFileAsync(
    FFMPEG_PATH,
    [
      '-y',
      '-i',
      audioWavPath,
      '-filter_complex',
      filterParts.join(';'),
      '-map',
      '[vout]',
      '-map',
      '0:a',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '23',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-shortest',
      '-movflags',
      '+faststart',
      outVideoPath,
    ],
    { maxBuffer: 1024 * 1024 * 20 }
  );
}
