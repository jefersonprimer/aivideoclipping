import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import {
  computePersonCropPlan,
  createDefaultSplitScreenConfig,
} from './splitScreen.ts';
import type { AdaptiveFramingPlan } from './adaptiveFraming.ts';
import type {
  AiEmojiConfig,
  AspectRatio,
  AutoColorConfig,
  AutoHookConfig,
  AutoSfxConfig,
  AutoTransitionConfig,
  AutoZoomConfig,
  EnhancementOptions,
  FramingMode,
  MotionGraphicsConfig,
  SplitScreenConfig,
  SmartLayoutConfig,
  SubtitlePosition,
  SubtitleStyle,
  TranscriptSegment,
} from './types.ts';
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

export async function extractThumbnail(
  videoPath: string,
  outImagePath: string,
  timestampSec: number = 1
): Promise<void> {
  await fs.promises.mkdir(path.dirname(outImagePath), { recursive: true });
  await execFileAsync(FFMPEG_PATH, [
    '-y',
    '-ss',
    String(Math.max(0, timestampSec)),
    '-i',
    videoPath,
    '-vframes',
    '1',
    '-q:v',
    '2',
    outImagePath,
  ]);
}

export async function extractFilmstrip(
  videoPath: string,
  outDir: string,
  filePrefix: string,
  durationSec: number,
  frameCount: number = 8
): Promise<string[]> {
  await fs.promises.mkdir(outDir, { recursive: true });
  const safeCount = Math.max(2, Math.min(12, Math.round(frameCount)));
  const safeDuration = Math.max(1, durationSec);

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

  await Promise.all(
    filenames.map(async (name, index) => {
      const outPath = path.join(outDir, name);
      if (fs.existsSync(outPath)) return;
      const ratio = (index + 0.5) / safeCount;
      const ts = Math.max(0, Math.min(safeDuration - 0.1, safeDuration * ratio));
      await execFileAsync(
        FFMPEG_PATH,
        [
          '-y',
          '-ss',
          ts.toFixed(2),
          '-i',
          videoPath,
          '-vframes',
          '1',
          '-vf',
          'scale=180:-2',
          '-q:v',
          '5',
          outPath,
        ],
        { maxBuffer: 1024 * 1024 * 4 }
      ).catch(() => undefined);
    })
  );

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
    aspectRatio === '9:16' ? style.fontSize : Math.round(style.fontSize * 0.85);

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

    // Group words into compact 3-word lines for vertical readability (6 for landscape/square)
    const chunkSize = aspectRatio === '9:16' ? 3 : 6;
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
  const hasEmojiOverlays = Boolean(params.emojiOverlays?.length);
  const postOutLabel = hasEmojiOverlays ? '[v_pre_emo]' : '[vout]';
  filters.push(
    ...buildPostVideoEffectsChain(
      '[vadapt]',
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
  const emojiPlan = await buildFfmpegEmojiOverlayPlan({
    placements: params.emojiOverlays ?? [],
    inVideoLabel: postOutLabel,
    outVideoLabel: '[vout]',
    firstInputIndex: 1 + audioPlan.extraInputCount,
  });
  filters.push(...emojiPlan.filterChain);
  filters.push(...audioPlan.extraFilterGraph);
  const finalVideoMap = emojiPlan.finalLabel;
  const args = [
    '-y', '-ss', String(Math.max(0, startTime)), '-t', String(sourceDuration), '-i', originalPath,
    ...audioPlan.extraInputArgs,
    ...emojiPlan.inputArgs,
    '-filter_complex', filters.join(';'), '-map', finalVideoMap,
    ...audioPlan.audioOutputArgs,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outClipPath,
  ];
  await fs.promises.mkdir(path.dirname(outClipPath), { recursive: true });
  await execFileAsync(FFMPEG_PATH, args, { maxBuffer: 20 * 1024 * 1024 });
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

  if (framingMode === 'smart_layout') {
    renderedOutW = 1080;
    renderedOutH = 1920;
    const config = params.smartLayout;
    if (!config?.intervals.length) throw new Error('Configure a câmera e gere a timeline do Smart Layout antes de renderizar.');
    const scenes = config.intervals.map((item) => ({
      start: cutPlan.appliedCuts
        ? mapSourceTimeToEditedTime(Math.max(0, item.start), keptIntervals)
        : Math.max(0, item.start),
      end: cutPlan.appliedCuts
        ? mapSourceTimeToEditedTime(Math.min(sourceDuration, item.end), keptIntervals)
        : Math.min(sourceDuration, item.end),
      mode: item.mode,
      focus: item.focus,
    })).filter((item) => item.end - item.start >= 0.08).sort((a, b) => a.start - b.start);
    if (!scenes.length) throw new Error('A timeline do Smart Layout está vazia.');
    const cam = config.camera;
    const camX = Math.max(0, Math.min(srcWidth - 2, Math.round(cam.x * srcWidth / 2) * 2));
    const camY = Math.max(0, Math.min(srcHeight - 2, Math.round(cam.y * srcHeight / 2) * 2));
    const regionW = Math.max(2, Math.min(srcWidth - camX, Math.round(cam.width * srcWidth / 2) * 2));
    const regionH = Math.max(2, Math.min(srcHeight - camY, Math.round(cam.height * srcHeight / 2) * 2));
    const cameraCrop = (targetAspect: number) => {
      let width = regionW; let height = regionH;
      if (width / height > targetAspect) width = Math.max(2, Math.floor((height * targetAspect) / 2) * 2);
      else height = Math.max(2, Math.floor((width / targetAspect) / 2) * 2);
      return { width, height, x: camX + Math.floor((regionW - width) / 4) * 2, y: camY + Math.floor((regionH - height) / 4) * 2 };
    };
    const branches = scenes.reduce((sum, scene) => sum + (scene.mode === 'stacked' ? 2 : 1), 0);
    const labels = Array.from({ length: branches }, (_, i) => `[sl${i}]`).join('');
    const filters: string[] = [
      ...cutPlan.filters,
      branches === 1 ? `${vSourceLabel}null${labels}` : `${vSourceLabel}split=${branches}${labels}`,
    ];
    const sceneLabels: string[] = [];
    let branch = 0;
    scenes.forEach((scene, index) => {
      const trim = `trim=start=${scene.start.toFixed(3)}:end=${scene.end.toFixed(3)},setpts=PTS-STARTPTS`;
      if (scene.mode === 'camera_full') {
        const camInput = `[sl${branch++}]`;
        const camLabel = `[slcam${index}]`;
        const crop = cameraCrop(1080 / 1920);
        filters.push(`${camInput}crop=${crop.width}:${crop.height}:${crop.x}:${crop.y},scale=1080:1920:flags=lanczos,${trim},setsar=1${camLabel}`);
        sceneLabels.push(camLabel);
      } else if (scene.mode === 'gameplay_full') {
        const gpInput = `[sl${branch++}]`;
        const gpLabel = `[slgp${index}]`;
        const targetAspect = 1080 / 1920;
        let gpW = srcWidth - (srcWidth % 2);
        let gpH = srcHeight - (srcHeight % 2);
        if (gpW / gpH > targetAspect) {
          gpW = Math.max(2, Math.floor((gpH * targetAspect) / 2) * 2);
        } else {
          gpH = Math.max(2, Math.floor((gpW / targetAspect) / 2) * 2);
        }
        const fx = Math.max(0, Math.min(1, scene.focus?.x ?? 0.5));
        const fy = Math.max(0, Math.min(1, scene.focus?.y ?? 0.5));
        const gpX = Math.max(0, Math.min(srcWidth - gpW, Math.round((fx * srcWidth - gpW / 2) / 2) * 2));
        const gpY = Math.max(0, Math.min(srcHeight - gpH, Math.round((fy * srcHeight - gpH / 2) / 2) * 2));
        filters.push(`${gpInput}crop=${gpW}:${gpH}:${gpX}:${gpY},scale=1080:1920:flags=lanczos,${trim},setsar=1${gpLabel}`);
        sceneLabels.push(gpLabel);
      } else {
        const camInput = `[sl${branch++}]`;
        const camLabel = `[slcam${index}]`;
        const crop = cameraCrop(1080 / 720);
        filters.push(`${camInput}crop=${crop.width}:${crop.height}:${crop.x}:${crop.y},scale=1080:720:flags=lanczos,${trim},setsar=1${camLabel}`);
        const contentLabel = `[slcontent${index}]`;
        const contentW = Math.max(2, Math.min(srcWidth - (srcWidth % 2), Math.floor(Math.min(srcWidth, srcHeight * 0.9) / 2) * 2));
        const contentH = Math.max(2, Math.min(srcHeight - (srcHeight % 2), Math.floor(contentW / 0.9 / 2) * 2));
        const fx = Math.max(0, Math.min(1, scene.focus?.x ?? 0.5));
        const fy = Math.max(0, Math.min(1, scene.focus?.y ?? 0.5));
        const contentX = Math.max(0, Math.min(srcWidth - contentW, Math.round((fx * srcWidth - contentW / 2) / 2) * 2));
        const contentY = Math.max(0, Math.min(srcHeight - contentH, Math.round((fy * srcHeight - contentH / 2) / 2) * 2));
        filters.push(`[sl${branch++}]crop=${contentW}:${contentH}:${contentX}:${contentY},scale=1080:1200:flags=lanczos,${trim},setsar=1${contentLabel}`);
        const stacked = `[slscene${index}]`;
        filters.push(`${camLabel}${contentLabel}vstack=inputs=2${stacked}`);
        sceneLabels.push(stacked);
      }
    });
    const hasEmojiOverlays = Boolean(params.emojiOverlays?.length);
    const postOutLabel = hasEmojiOverlays ? '[v_pre_emo]' : '[vout]';
    filters.push(`${sceneLabels.join('')}concat=n=${sceneLabels.length}:v=1:a=0[slconcat]`);
    filters.push(
      ...buildPostVideoEffectsChain(
        '[slconcat]',
        postOutLabel,
        1080,
        1920,
        effectiveDuration,
        assPath,
        hasSubtitles,
        enhancements,
        { ...hookCtx, aspectRatio: '9:16' },
        { autoZoom: params.autoZoom, autoTransitions: params.autoTransitions, autoColor: params.autoColor, keptIntervals, framingMode: 'smart_layout' }
      )
    );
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
    const emojiPlan = await buildFfmpegEmojiOverlayPlan({
      placements: params.emojiOverlays ?? [],
      inVideoLabel: postOutLabel,
      outVideoLabel: '[vout]',
      firstInputIndex: 1 + audioPlan.extraInputCount,
    });
    filters.push(...emojiPlan.filterChain);
    filters.push(...audioPlan.extraFilterGraph);
    const args = [
      '-y', '-ss', String(Math.max(0, startTime)), '-t', String(sourceDuration), '-i', originalPath,
      ...audioPlan.extraInputArgs,
      ...emojiPlan.inputArgs,
      '-filter_complex', filters.join(';'), '-map', emojiPlan.finalLabel,
      ...audioPlan.audioOutputArgs,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outClipPath,
    ];
    await execFileAsync(FFMPEG_PATH, args, { maxBuffer: 20 * 1024 * 1024 });
  } else if (framingMode === 'split_screen') {
    renderedOutW = 1080;
    renderedOutH = 1920;
    if (params.adaptiveFraming) {
      await renderAdaptiveSpeakerVideo({ ...params, adaptiveFraming: params.adaptiveFraming, speechKeptIntervals: keptIntervals });
    } else {
      const config = splitScreen ?? createDefaultSplitScreenConfig();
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
      const emojiPlan = await buildFfmpegEmojiOverlayPlan({
        placements: params.emojiOverlays ?? [],
        inVideoLabel: postOutLabel,
        outVideoLabel: '[vout]',
        firstInputIndex: 1 + audioPlan.extraInputCount,
      });
      const filterComplex = [
        ...cutPlan.filters,
        `${vSourceLabel}split=2[s_top][s_bot]`,
        `[s_top]crop=w=${topPlan.cropW}:h=${topPlan.cropH}:x='${topPlan.xExpr}':y='${topPlan.yExpr}',scale=1080:960:flags=lanczos,setsar=1[vtop]`,
        `[s_bot]crop=w=${botPlan.cropW}:h=${botPlan.cropH}:x='${botPlan.xExpr}':y='${botPlan.yExpr}',scale=1080:960:flags=lanczos,setsar=1[vbot]`,
        `[vtop][vbot]vstack=inputs=2,setsar=1[vstack]`,
        ...buildPostVideoEffectsChain(
          '[vstack]',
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

      await execFileAsync(FFMPEG_PATH, args, {
        maxBuffer: 1024 * 1024 * 20,
      });
    }
  } else {
    const { width: outW, height: outH } = getTargetDimensions(aspectRatio);
    renderedOutW = outW;
    renderedOutH = outH;
    const targetRatio = outW / outH;
    const srcRatio = srcWidth / Math.max(1, srcHeight);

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

    const hasEmojiOverlays = Boolean(params.emojiOverlays?.length);
    const postOutLabel = hasEmojiOverlays ? '[v_pre_emo]' : '[vout]';
    const baseFilter = `${vSourceLabel}crop=${cropW}:${cropH}:${Math.max(0, cropX)}:${Math.max(0, cropY)},scale=${outW}:${outH}:flags=lanczos,setsar=1[vbase]`;
    const postEffects = buildPostVideoEffectsChain(
      '[vbase]',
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
    const emojiPlan = await buildFfmpegEmojiOverlayPlan({
      placements: params.emojiOverlays ?? [],
      inVideoLabel: postOutLabel,
      outVideoLabel: '[vout]',
      firstInputIndex: 1 + audioPlan.extraInputCount,
    });

    const args = [
      '-y',
      '-ss',
      String(Math.max(0, startTime)),
      '-t',
      String(sourceDuration),
      '-i',
      originalPath,
      ...audioPlan.extraInputArgs,
      ...emojiPlan.inputArgs,
      '-filter_complex',
      [...cutPlan.filters, baseFilter, ...postEffects, ...emojiPlan.filterChain, ...audioPlan.extraFilterGraph].join(';'),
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

    await execFileAsync(FFMPEG_PATH, args, {
      maxBuffer: 1024 * 1024 * 20,
    });
  }

  if (params.autoHook?.enabled && params.autoHook.mode === 'visual_intro') {
    await prependVisualIntroIfNeeded({
      originalPath,
      clipPath: outClipPath,
      tempDir: path.dirname(outClipPath),
      width: renderedOutW,
      height: renderedOutH,
      aspectRatio: framingMode === 'split_screen' || framingMode === 'smart_layout' ? '9:16' : aspectRatio,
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
