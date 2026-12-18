import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import {
  execFfmpegWithProgress,
  ExportCancelledError,
  getTargetDimensions,
  isExportCancelledError,
} from '../ffmpeg.ts';
import { computePersonCropPlan, createDefaultSplitScreenConfig } from '../splitScreen.ts';
import { storage } from '../storage.ts';
import type {
  AspectRatio,
  AutoColorConfig,
  AutoHookConfig,
  AutoSfxConfig,
  AutoTransitionConfig,
  AutoZoomConfig,
  FramingMode,
  MediaCropRect,
  MotionGraphicsConfig,
  SmartLayoutConfig,
  SplitScreenConfig,
  SubtitlePosition,
  TalkingEditClipMetadata,
  TalkingExportCodec,
  TalkingExportResolution,
  TimelineMainBackgroundConfig,
  TimelineMainTransformConfig,
  TranscriptSegment,
} from '../types.ts';
import {
  buildMainCanvasTransformAndBackgroundPlan,
  computeEvenCropPixels,
} from '../timelineMedia.ts';
import {
  buildAutoSfxFilterGraph,
  resolveEffectiveAutoSfxEvents,
} from '../autosfx/AutoSfxMixerService.ts';
import { listSfxLibrary } from '../autosfx/SfxLibraryService.ts';
import {
  buildFfmpegEmojiOverlayPlan,
  type EmojiOverlayPlacement,
} from '../aiemoji/EmojiOverlayPlanner.ts';
import {
  buildAutoHookVideoFilters,
  prependVisualIntroIfNeeded,
} from '../autohook/AutoHookCompositionService.ts';
import {
  buildSpeechPlusMusicGraph,
  buildVoiceEnhancementFilters,
  resolveBackgroundMusicPath,
} from './AudioEnhancementService.ts';
import { ensureIllustrativeBRollAsset } from './BRollSuggestionService.ts';
import {
  getKeptIntervals,
  mapSourceTimeToEditedTime,
  type KeptIntervalMap,
} from './SmartCutEngine.ts';
import { buildZoomFactorExpression } from './SmartZoomEngine.ts';
import {
  buildAutoZoomVideoFilters,
  resolveEffectiveAutoZoomKeyframes,
} from '../autozoom/AutoZoomRenderer.ts';
import { buildAutoTransitionsVideoFilters } from '../autotransitions/AutoTransitionsRenderer.ts';
import { buildAutoColorVideoFilters } from '../autocolor/AutoColorRenderer.ts';
import { buildDynamicAnimatedLayoutGraph } from '../smartlayout/DynamicAnimationFfmpeg.ts';
import { buildSmartLayoutFilterGraph } from '../smartlayout/SmartLayoutRenderer.ts';
import { buildVideoEnhancementFilters } from './VideoEnhancementService.ts';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

function escapeFilterPath(filePath: string): string {
  return filePath
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'")
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]');
}

export function resolveExportDimensions(
  aspectRatio: AspectRatio,
  resolution: TalkingExportResolution
): { width: number; height: number } {
  const base = getTargetDimensions(aspectRatio);
  const scale =
    resolution === '720p' ? 2 / 3 : resolution === '4k' ? 2 : 1;
  const w = Math.max(360, Math.round((base.width * scale) / 2) * 2);
  const h = Math.max(360, Math.round((base.height * scale) / 2) * 2);
  return { width: w, height: h };
}

function resolveCodecArgs(codec: TalkingExportCodec): string[] {
  if (codec === 'h265') {
    return ['-c:v', 'libx265', '-preset', 'veryfast', '-crf', '24', '-tag:v', 'hvc1'];
  }
  return ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22'];
}

export interface RenderTalkingClipParams {
  projectId: string;
  originalPath: string;
  outClipPath: string;
  assPath?: string;
  startTime: number;
  endTime: number;
  srcWidth: number;
  srcHeight: number;
  hasAudio: boolean;
  aspectRatio: AspectRatio;
  framingMode: FramingMode;
  cropOffsetX: number;
  splitScreen?: SplitScreenConfig;
  smartLayout?: SmartLayoutConfig;
  subtitleEnabled: boolean;
  subtitlePosition?: SubtitlePosition;
  autoHook?: AutoHookConfig;
  hookTitle?: string;
  motionGraphics?: MotionGraphicsConfig;
  talkingEdit: TalkingEditClipMetadata;
  autoSfx?: AutoSfxConfig;
  autoZoom?: AutoZoomConfig;
  autoTransitions?: AutoTransitionConfig;
  autoColor?: AutoColorConfig;
  dubAudioPath?: string;
  dubIsPreMixed?: boolean;
  enhancedAudioPath?: string;
  emojiOverlays?: EmojiOverlayPlacement[];
  manualCrop?: MediaCropRect | null;
  mainTransform?: TimelineMainTransformConfig | null;
  mainBackground?: TimelineMainBackgroundConfig | null;
  srcFps?: number;
  transcriptSegments?: TranscriptSegment[];
  onProgress?: (ratio: number) => void;
  signal?: AbortSignal;
}

function buildFramingBaseFilter(params: {
  inLabel: string;
  outLabel: string;
  outW: number;
  outH: number;
  srcWidth: number;
  srcHeight: number;
  aspectRatio: AspectRatio;
  framingMode: FramingMode;
  cropOffsetX: number;
  splitScreen?: SplitScreenConfig;
  smartLayout?: SmartLayoutConfig;
  manualCrop?: MediaCropRect | null;
  mainTransform?: TimelineMainTransformConfig | null;
  mainBackground?: TimelineMainBackgroundConfig | null;
}): { filters: string[]; mediaAspectRatio: number; outWidth: number; outHeight: number; effOffsetX: number } {
  const {
    inLabel,
    outLabel,
    outW,
    outH,
    srcWidth,
    srcHeight,
    aspectRatio,
    framingMode,
    cropOffsetX,
    splitScreen,
    smartLayout,
    manualCrop,
    mainTransform,
    mainBackground,
  } = params;

  const targetRatio = outW / outH;
  const hasCustomMainBg = Boolean(
    mainBackground &&
      (mainBackground.type === 'color' || mainBackground.type === 'image')
  );
  const hasSegmentCrops = Boolean(
    mainTransform?.timeSegments?.some((seg) => Boolean(seg.crop))
  );
  const hasMainTransform = Boolean(
    mainTransform &&
      (mainTransform.scale < 0.995 ||
        (mainTransform.width ?? 1) < 0.995 ||
        (mainTransform.height ?? 1) < 0.995 ||
        Boolean(mainTransform.timeSegments?.length) ||
        mainTransform.fitMode === 'contain' ||
        (mainTransform.borderRadius ?? 0) > 0 ||
        (mainTransform.borderWidth ?? 0) > 0 ||
        Boolean(mainTransform.flipX) ||
        Boolean(mainTransform.flipY) ||
        Boolean(mainTransform.borderImageRelativePath) ||
        hasSegmentCrops)
  );
  const wantsContain = mainTransform?.fitMode === 'contain';

  if (framingMode === 'split_screen' && aspectRatio === '9:16') {
    const cfg = splitScreen ?? createDefaultSplitScreenConfig();
    const topP = cfg.swapPositions ? cfg.bottom : cfg.top;
    const botP = cfg.swapPositions ? cfg.top : cfg.bottom;
    const topPlan = computePersonCropPlan(topP, srcWidth, srcHeight);
    const botPlan = computePersonCropPlan(botP, srcWidth, srcHeight);
    const halfH = Math.round(outH / 2 / 2) * 2;
    return {
      mediaAspectRatio: targetRatio,
      outWidth: outW,
      outHeight: outH,
      effOffsetX: 0.5,
      filters: [
        `${inLabel}split=2[ts_top][ts_bot]`,
        `[ts_top]crop=w=${topPlan.cropW}:h=${topPlan.cropH}:x='${topPlan.xExpr}':y='${topPlan.yExpr}',scale=${outW}:${halfH}:flags=lanczos,setsar=1[vtop]`,
        `[ts_bot]crop=w=${botPlan.cropW}:h=${botPlan.cropH}:x='${botPlan.xExpr}':y='${botPlan.yExpr}',scale=${outW}:${outH - halfH}:flags=lanczos,setsar=1[vbot]`,
        `[vtop][vbot]vstack=inputs=2,setsar=1${outLabel}`,
      ],
    };
  }

  if (hasSegmentCrops && framingMode !== 'smart_layout') {
    return {
      mediaAspectRatio: srcWidth / Math.max(1, srcHeight),
      outWidth: srcWidth,
      outHeight: srcHeight,
      effOffsetX: cropOffsetX,
      filters: [`${inLabel}setsar=1${outLabel}`],
    };
  }

  if (manualCrop && framingMode !== 'smart_layout') {
    const { cropW, cropH, cropX, cropY } = computeEvenCropPixels(manualCrop, srcWidth, srcHeight);
    const mcRatio = cropW / Math.max(1, cropH);
    const ratioMatches = Math.abs(mcRatio - targetRatio) < 0.025;
    if (
      wantsContain ||
      ((hasCustomMainBg || hasMainTransform) &&
        (manualCrop.fitMode !== 'cover' ? !ratioMatches : true))
    ) {
      return {
        mediaAspectRatio: mcRatio,
        outWidth: cropW,
        outHeight: cropH,
        effOffsetX: 0.5,
        filters: [`${inLabel}crop=${cropW}:${cropH}:${cropX}:${cropY},setsar=1${outLabel}`],
      };
    }
    if (manualCrop.fitMode === 'cover') {
      return {
        mediaAspectRatio: targetRatio,
        outWidth: outW,
        outHeight: outH,
        effOffsetX: 0.5,
        filters: [
          `${inLabel}crop=${cropW}:${cropH}:${cropX}:${cropY},scale=${outW}:${outH}:force_original_aspect_ratio=increase:flags=lanczos,crop=${outW}:${outH},setsar=1${outLabel}`,
        ],
      };
    }
    if (ratioMatches) {
      return {
        mediaAspectRatio: targetRatio,
        outWidth: outW,
        outHeight: outH,
        effOffsetX: 0.5,
        filters: [
          `${inLabel}crop=${cropW}:${cropH}:${cropX}:${cropY},scale=${outW}:${outH}:flags=lanczos,setsar=1${outLabel}`,
        ],
      };
    }
    return {
      mediaAspectRatio: targetRatio,
      outWidth: outW,
      outHeight: outH,
      effOffsetX: 0.5,
      filters: [
        `${inLabel}crop=${cropW}:${cropH}:${cropX}:${cropY},split=2[tcrop_bg_src][tcrop_fg_src]`,
        `[tcrop_bg_src]scale=${outW}:${outH}:force_original_aspect_ratio=increase:flags=lanczos,crop=${outW}:${outH},gblur=sigma=28,eq=brightness=-0.2,setsar=1[tcrop_bg]`,
        `[tcrop_fg_src]scale=${outW}:${outH}:force_original_aspect_ratio=decrease:flags=lanczos,setsar=1[tcrop_fg]`,
        `[tcrop_bg][tcrop_fg]overlay=(W-w)/2:(H-h)/2,setsar=1${outLabel}`,
      ],
    };
  }

  if (wantsContain) {
    return {
      mediaAspectRatio: srcWidth / Math.max(1, srcHeight),
      outWidth: srcWidth,
      outHeight: srcHeight,
      effOffsetX: 0.5,
      filters: [`${inLabel}setsar=1${outLabel}`],
    };
  }

  let effectiveOffsetX = cropOffsetX;
  if (framingMode === 'smart_layout' && smartLayout?.intervals?.length) {
    const focusX = smartLayout.intervals[0]?.focus?.x;
    if (typeof focusX === 'number' && Number.isFinite(focusX)) {
      effectiveOffsetX = focusX;
    }
  }

  if (hasMainTransform || hasCustomMainBg) {
    return {
      mediaAspectRatio: targetRatio,
      outWidth: srcWidth,
      outHeight: srcHeight,
      effOffsetX: effectiveOffsetX,
      filters: [`${inLabel}setsar=1${outLabel}`],
    };
  }

  const srcRatio = srcWidth / Math.max(1, srcHeight);
  let cropW: number;
  let cropH: number;
  let cropX: number;
  let cropY: number;

  if (srcRatio > targetRatio) {
    cropH = srcHeight - (srcHeight % 2);
    cropW = Math.min(
      srcWidth - (srcWidth % 2),
      Math.max(2, Math.floor((cropH * targetRatio) / 2) * 2)
    );
    cropX = Math.max(
      0,
      Math.round(((srcWidth - cropW) * Math.max(0, Math.min(1, effectiveOffsetX))) / 2) * 2
    );
    cropY = Math.max(0, Math.round((srcHeight - cropH) / 4) * 2);
  } else {
    cropW = srcWidth - (srcWidth % 2);
    cropH = Math.min(
      srcHeight - (srcHeight % 2),
      Math.max(2, Math.floor(cropW / targetRatio / 2) * 2)
    );
    cropX = Math.max(0, Math.round((srcWidth - cropW) / 4) * 2);
    cropY = Math.max(0, Math.round((srcHeight - cropH) / 4) * 2);
  }

  return {
    mediaAspectRatio: targetRatio,
    outWidth: outW,
    outHeight: outH,
    effOffsetX: 0.5,
    filters: [
      `${inLabel}crop=${cropW}:${cropH}:${cropX}:${cropY},scale=${outW}:${outH}:flags=lanczos,setsar=1${outLabel}`,
    ],
  };
}

/**
 * Full real FFmpeg rendering pipeline for Auto-Edit Talking Videos:
 * - Smart Cuts concat + subtle audio fades
 * - Smart Layout framing (9:16, 16:9, 1:1)
 * - Face-centered Smart Zoom keyframes
 * - Accepted B-Roll overlays (illustrative cards or custom uploads)
 * - Video Color/Light Enhancement
 * - ASS Subtitles + Smart Graphics + Hook
 * - Audio Enhancement + Background Music with FFmpeg sidechaincompress ducking
 * - H.264 / H.265 export in 720p / 1080p / 4K
 */
export async function renderTalkingEditVideo(
  params: RenderTalkingClipParams
): Promise<{ editedDurationSec: number; keptIntervals: KeptIntervalMap[] }> {
  const {
    projectId,
    originalPath,
    outClipPath,
    assPath,
    startTime,
    endTime,
    srcWidth,
    srcHeight,
    hasAudio,
    aspectRatio,
    framingMode,
    cropOffsetX,
    splitScreen,
    smartLayout,
    subtitleEnabled,
    talkingEdit,
  } = params;

  if (params.signal?.aborted) {
    throw new ExportCancelledError();
  }
  await fs.promises.mkdir(path.dirname(outClipPath), { recursive: true });
  const clipDuration = Math.max(0.5, endTime - startTime);
  const { width: outW, height: outH } = resolveExportDimensions(
    aspectRatio,
    talkingEdit.exportSettings?.resolution ?? '1080p'
  );

  const keptIntervals = talkingEdit.smartCuts.enabled
    ? getKeptIntervals(talkingEdit.smartCuts.segments, clipDuration)
    : [{ sourceStart: 0, sourceEnd: clipDuration, editedStart: 0, editedEnd: clipDuration }];

  const editedDuration = keptIntervals[keptIntervals.length - 1].editedEnd;

  // Prepare accepted B-Roll overlays mapped into post-cut timeline
  const acceptedBrolls =
    talkingEdit.broll.mode !== 'none'
      ? talkingEdit.broll.suggestions
          .filter((s) => s.status === 'accepted')
          .map((s) => {
            const edStart = mapSourceTimeToEditedTime(s.start, keptIntervals);
            const edEnd = Math.min(
              editedDuration,
              Math.max(edStart + 0.8, mapSourceTimeToEditedTime(s.end, keptIntervals))
            );
            return { suggestion: s, edStart, edEnd };
          })
          .filter((item) => item.edEnd - item.edStart >= 0.6)
          .slice(0, 4)
      : [];

  const brollInputs: Array<{
    filePath: string;
    isImage: boolean;
    edStart: number;
    edEnd: number;
  }> = [];

  for (const item of acceptedBrolls) {
    if (item.suggestion.assetRelativePath && storage.fileExists(item.suggestion.assetRelativePath)) {
      const abs = storage.getFilePath(item.suggestion.assetRelativePath);
      const isImage = item.suggestion.assetType === 'custom_image';
      brollInputs.push({ filePath: abs, isImage, edStart: item.edStart, edEnd: item.edEnd });
    } else {
      const cardPath = await ensureIllustrativeBRollAsset({
        projectId,
        suggestion: item.suggestion,
        width: outW,
        height: outH,
      });
      brollInputs.push({ filePath: cardPath, isImage: false, edStart: item.edStart, edEnd: item.edEnd });
    }
  }

  const musicPath =
    hasAudio && talkingEdit.backgroundMusic.enabled
      ? await resolveBackgroundMusicPath(talkingEdit.backgroundMusic)
      : null;

  // Build FFmpeg input arguments
  const inputArgs: string[] = [
    '-y',
    '-ss',
    String(Math.max(0, startTime)),
    '-t',
    String(clipDuration),
    '-i',
    originalPath,
  ];

  let nextInputIdx = 1;
  let enhancedAudioIdx: number | null = null;
  const hasDubAudio = Boolean(hasAudio && params.dubAudioPath && fs.existsSync(params.dubAudioPath));
  if (hasDubAudio) {
    enhancedAudioIdx = nextInputIdx++;
    inputArgs.push('-i', params.dubAudioPath!);
  } else if (hasAudio && params.enhancedAudioPath && fs.existsSync(params.enhancedAudioPath)) {
    enhancedAudioIdx = nextInputIdx++;
    inputArgs.push('-i', params.enhancedAudioPath);
  }
  const voiceInputLabel = enhancedAudioIdx !== null ? `[${enhancedAudioIdx}:a]` : '[0:a]';

  const brollInputEntries = brollInputs.map((b) => {
    const idx = nextInputIdx++;
    if (b.isImage) {
      inputArgs.push('-loop', '1', '-t', (b.edEnd - b.edStart).toFixed(2), '-i', b.filePath);
    } else {
      inputArgs.push('-stream_loop', '-1', '-t', (b.edEnd - b.edStart).toFixed(2), '-i', b.filePath);
    }
    return { ...b, inputIdx: idx };
  });

  let musicInputIdx: number | null = null;
  if (musicPath && fs.existsSync(musicPath)) {
    musicInputIdx = nextInputIdx++;
    inputArgs.push('-stream_loop', '-1', '-t', editedDuration.toFixed(2), '-i', musicPath);
  }

  const filters: string[] = [];

  // 1. Smart Cuts video + audio trim & concat
  if (keptIntervals.length === 1) {
    const k = keptIntervals[0];
    filters.push(
      `[0:v]trim=start=${k.sourceStart.toFixed(3)}:end=${k.sourceEnd.toFixed(3)},setpts=PTS-STARTPTS[vcut]`
    );
    if (hasAudio) {
      filters.push(
        `${voiceInputLabel}atrim=start=${k.sourceStart.toFixed(3)}:end=${k.sourceEnd.toFixed(3)},asetpts=PTS-STARTPTS[acut]`
      );
    }
  } else {
    const vSplits = keptIntervals.map((_, i) => `[vc_in${i}]`).join('');
    filters.push(`[0:v]split=${keptIntervals.length}${vSplits}`);
    const vParts: string[] = [];

    if (hasAudio) {
      const aSplits = keptIntervals.map((_, i) => `[ac_in${i}]`).join('');
      filters.push(`${voiceInputLabel}asplit=${keptIntervals.length}${aSplits}`);
    }
    const aParts: string[] = [];

    const fadeSec = talkingEdit.smartCuts.softTransitions ? 0.025 : 0.01;
    keptIntervals.forEach((k, i) => {
      const dur = Math.max(0.08, k.sourceEnd - k.sourceStart);
      filters.push(
        `[vc_in${i}]trim=start=${k.sourceStart.toFixed(3)}:end=${k.sourceEnd.toFixed(3)},setpts=PTS-STARTPTS[vc${i}]`
      );
      vParts.push(`[vc${i}]`);

      if (hasAudio) {
        const safeFade = Math.min(fadeSec, dur * 0.25);
        const fadeOutStart = Math.max(0, dur - safeFade);
        const fadeFilter =
          safeFade >= 0.01
            ? `,afade=t=in:st=0:d=${safeFade.toFixed(3)},afade=t=out:st=${fadeOutStart.toFixed(3)}:d=${safeFade.toFixed(3)}`
            : '';
        filters.push(
          `[ac_in${i}]atrim=start=${k.sourceStart.toFixed(3)}:end=${k.sourceEnd.toFixed(3)},asetpts=PTS-STARTPTS${fadeFilter}[ac${i}]`
        );
        aParts.push(`[ac${i}]`);
      }
    });

    filters.push(`${vParts.join('')}concat=n=${vParts.length}:v=1:a=0[vcut]`);
    if (hasAudio) {
      filters.push(`${aParts.join('')}concat=n=${aParts.length}:v=0:a=1[acut]`);
    }
  }

  // 2. Smart Layout / Aspect Ratio framing -> [vframed]
  let mainContentAspectRatio = outW / Math.max(1, outH);
  const mainCacheDir = path.join(path.dirname(outClipPath), '.main_cache');
  let baseFramedW = outW;
  let baseFramedH = outH;
  let baseCropOffsetX = 0.5;
  const dynCleanupPaths: string[] = [];
  if (framingMode === 'smart_layout' && smartLayout?.enabled !== false && smartLayout?.intervals?.length) {
    const graph = buildSmartLayoutFilterGraph({
      config: { ...smartLayout, targetAspectRatio: aspectRatio },
      vSourceLabel: '[vcut]',
      srcWidth,
      srcHeight,
      sourceDuration: clipDuration,
      effectiveDuration: editedDuration,
      cutPlanFilters: [],
      cutPlanApplied: true,
      keptIntervals,
      mapTime: mapSourceTimeToEditedTime,
      fps: params.srcFps,
      firstInputIndex: nextInputIdx,
      cacheDir: mainCacheDir,
      workDir: path.dirname(outClipPath),
      transcriptSegments: params.transcriptSegments,
      clipStartSec: startTime,
    });
    if (graph.extraInputArgs?.length) {
      inputArgs.push(...graph.extraInputArgs);
      nextInputIdx += graph.extraInputCount ?? 0;
    }
    if (graph.cleanupPaths?.length) {
      dynCleanupPaths.push(...graph.cleanupPaths);
    }
    filters.push(...graph.filters);
    if (graph.outWidth !== outW || graph.outHeight !== outH) {
      filters.push(`${graph.outLabel}scale=${outW}:${outH}:flags=lanczos,setsar=1[vframed]`);
    } else {
      filters.push(`${graph.outLabel}null[vframed]`);
    }
  } else if (framingMode === 'split_screen' && splitScreen?.dynamicAnimation?.enabled) {
    const dynGraph = buildDynamicAnimatedLayoutGraph({
      mode: 'split_screen',
      animationConfig: splitScreen.dynamicAnimation,
      splitScreen,
      vSourceLabel: '[vcut]',
      cutPlanFilters: [],
      srcWidth,
      srcHeight,
      effectiveDuration: editedDuration,
      fps: params.srcFps,
      firstInputIndex: nextInputIdx,
      cacheDir: mainCacheDir,
      workDir: path.dirname(outClipPath),
      transcriptSegments: params.transcriptSegments,
      clipStartSec: startTime,
    });
    if (dynGraph.extraInputArgs.length) {
      inputArgs.push(...dynGraph.extraInputArgs);
      nextInputIdx += dynGraph.extraInputCount;
    }
    dynCleanupPaths.push(...dynGraph.cleanupPaths);
    filters.push(...dynGraph.filters);
    if (dynGraph.outWidth !== outW || dynGraph.outHeight !== outH) {
      filters.push(`${dynGraph.outLabel}scale=${outW}:${outH}:flags=lanczos,setsar=1[vframed]`);
    } else {
      filters.push(`${dynGraph.outLabel}null[vframed]`);
    }
  } else {
    const basePlan = buildFramingBaseFilter({
      inLabel: '[vcut]',
      outLabel: '[vframed]',
      outW,
      outH,
      srcWidth,
      srcHeight,
      aspectRatio,
      framingMode,
      cropOffsetX,
      splitScreen,
      smartLayout,
      manualCrop: params.manualCrop,
      mainTransform: params.mainTransform,
      mainBackground: params.mainBackground,
    });
    filters.push(...basePlan.filters);
    mainContentAspectRatio = basePlan.mediaAspectRatio;
    baseFramedW = basePlan.outWidth;
    baseFramedH = basePlan.outHeight;
    baseCropOffsetX = basePlan.effOffsetX;
  }

  // 2b. Optional Main Resize + Background composition
  let currentVLabel = '[vframed]';
  const hasSegmentCrops = Boolean(
    params.mainTransform?.timeSegments?.some((seg) => Boolean(seg.crop))
  );
  const mainCanvasPlan = await buildMainCanvasTransformAndBackgroundPlan({
    inVideoLabel: '[vframed]',
    outVideoLabel: '[vframed_main]',
    outW,
    outH,
    durationSec: editedDuration,
    mainTransform: params.mainTransform,
    mainBackground: params.mainBackground,
    manualCrop: hasSegmentCrops ? params.manualCrop : null,
    cacheDir: mainCacheDir,
    firstInputIndex: nextInputIdx,
    mediaAspectRatio: mainContentAspectRatio,
    inVideoWidth: baseFramedW,
    inVideoHeight: baseFramedH,
    cropOffsetX: baseCropOffsetX,
    fps: Math.max(24, Math.min(60, Math.round(params.srcFps ?? 30))),
  });
  if (mainCanvasPlan.applied) {
    inputArgs.push(...mainCanvasPlan.inputArgs);
    filters.push(...mainCanvasPlan.filterChain);
    nextInputIdx += mainCanvasPlan.inputCount;
    currentVLabel = mainCanvasPlan.outLabel;
    if (mainCanvasPlan.cleanupPaths?.length) {
      dynCleanupPaths.push(...mainCanvasPlan.cleanupPaths);
    }
  }

  // 3. Auto Zoom (or legacy Talking Smart Zoom) centered around detected face/speaker -> [vzoom]
  const hasExplicitAutoZoom = resolveEffectiveAutoZoomKeyframes(params.autoZoom).length > 0;
  if (hasExplicitAutoZoom) {
    const azPlan = buildAutoZoomVideoFilters({
      inLabel: currentVLabel,
      outLabel: '[vzoom]',
      outW,
      outH,
      autoZoom: params.autoZoom,
      keptIntervals,
      editedDurationSec: editedDuration,
      framingMode,
    });
    if (azPlan.applied && azPlan.filters.length > 0) {
      filters.push(...azPlan.filters);
      currentVLabel = '[vzoom]';
    }
  } else {
    const remappedZoomKeyframes = talkingEdit.zoom.enabled
      ? talkingEdit.zoom.keyframes.map((k) => {
          const s = mapSourceTimeToEditedTime(k.start, keptIntervals);
          const e = Math.max(s + 0.4, mapSourceTimeToEditedTime(k.end, keptIntervals));
          return { ...k, start: s, end: Math.min(editedDuration, e) };
        })
      : [];

    if (remappedZoomKeyframes.some((k) => k.enabled && k.peakZoom > 1.005)) {
      const zExpr = buildZoomFactorExpression(remappedZoomKeyframes);
      const avgFocusX =
        remappedZoomKeyframes.reduce((sum, k) => sum + k.focusX, 0) /
        remappedZoomKeyframes.length;
      const avgFocusY =
        remappedZoomKeyframes.reduce((sum, k) => sum + k.focusY, 0) /
        remappedZoomKeyframes.length;
      filters.push(
        `${currentVLabel}scale=w='trunc(iw*(${zExpr})/2)*2':h='trunc(ih*(${zExpr})/2)*2':eval=frame:flags=bilinear,` +
          `crop=${outW}:${outH}:x='max(0,min(iw-${outW},(iw-${outW})*${avgFocusX.toFixed(3)}))':y='max(0,min(ih-${outH},(ih-${outH})*${avgFocusY.toFixed(3)}))'[vzoom]`
      );
      currentVLabel = '[vzoom]';
    }
  }

  // 4. B-Roll cutaways overlay -> [vbroll]
  brollInputEntries.forEach((entry, idx) => {
    const brScaled = `[br_s${idx}]`;
    const brNext = `[v_after_br${idx}]`;
    filters.push(
      `[${entry.inputIdx}:v]scale=${outW}:${outH}:force_original_aspect_ratio=increase,crop=${outW}:${outH},setsar=1,setpts=PTS-STARTPTS+${entry.edStart.toFixed(3)}/TB${brScaled}`
    );
    filters.push(
      `${currentVLabel}${brScaled}overlay=x=0:y=0:enable='between(t,${entry.edStart.toFixed(3)},${entry.edEnd.toFixed(3)})'${brNext}`
    );
    currentVLabel = brNext;
  });

  // 4b. Auto Transitions -> [vtr_talk]
  const talkTrPlan = buildAutoTransitionsVideoFilters({
    inLabel: currentVLabel,
    outLabel: '[vtr_talk]',
    outW,
    outH,
    durationSec: editedDuration,
    autoTransitions: params.autoTransitions,
    keptIntervals,
  });
  if (talkTrPlan.applied && talkTrPlan.filters.length > 0) {
    filters.push(...talkTrPlan.filters);
    currentVLabel = '[vtr_talk]';
  }

  // 5. Video Color/Light Enhancement (AutoColor takes precedence when enabled) + Auto Hook Smart Background + Subtitles/Graphics ASS
  const talkingColorPlan = buildAutoColorVideoFilters({
    autoColor: params.autoColor,
    durationSec: editedDuration,
    keptIntervals,
  });
  const postVideoFilters = talkingColorPlan.applied
    ? [...talkingColorPlan.filters]
    : [...buildVideoEnhancementFilters(talkingEdit.videoEnhancement)];
  const needsHookVideoBg = Boolean(
    params.autoHook?.enabled && params.autoHook.mode !== 'visual_intro'
  );
  const hasAss = Boolean(
    (subtitleEnabled ||
      talkingEdit.graphics.enabled ||
      talkingEdit.hooks.enabled ||
      Boolean(params.motionGraphics?.enabled) ||
      needsHookVideoBg) &&
      assPath &&
      fs.existsSync(assPath)
  );

  const hasEmojiOverlays = Boolean(params.emojiOverlays?.length);
  const preEmojiLabel = hasEmojiOverlays ? '[v_pre_emo]' : '[vout]';

  if (needsHookVideoBg) {
    const preHookLabel = '[v_pre_ah]';
    if (postVideoFilters.length) {
      filters.push(`${currentVLabel}${postVideoFilters.join(',')}${preHookLabel}`);
    } else {
      filters.push(`${currentVLabel}null${preHookLabel}`);
    }
    const afterBgLabel = hasAss && assPath ? '[v_ah_bg]' : preEmojiLabel;
    filters.push(
      ...buildAutoHookVideoFilters({
        inLabel: preHookLabel,
        outLabel: afterBgLabel,
        width: outW,
        height: outH,
        autoHook: params.autoHook,
        fallbackHeadline: params.hookTitle ?? '',
        aspectRatio,
        clipDuration: editedDuration,
        subtitlePosition: params.subtitlePosition,
        subtitleEnabled,
      })
    );
    if (hasAss && assPath) {
      filters.push(`${afterBgLabel}ass='${escapeFilterPath(assPath)}'${preEmojiLabel}`);
    }
  } else {
    if (hasAss && assPath) {
      postVideoFilters.push(`ass='${escapeFilterPath(assPath)}'`);
    }
    if (postVideoFilters.length) {
      filters.push(`${currentVLabel}${postVideoFilters.join(',')}${preEmojiLabel}`);
    } else {
      filters.push(`${currentVLabel}null${preEmojiLabel}`);
    }
  }

  // 6. Audio Enhancement + Optional Background Music Auto-Ducking + Auto SFX
  const activeSfxEvents = resolveEffectiveAutoSfxEvents(params.autoSfx);
  const sfxLibrary = activeSfxEvents.length > 0 ? await listSfxLibrary() : [];
  let audioBaseForSfx: string | null = null;
  let audioOutputArgs: string[] = ['-an'];

  if (!hasAudio) {
    if (activeSfxEvents.length > 0) {
      const nullIdx = nextInputIdx++;
      inputArgs.push(
        '-f',
        'lavfi',
        '-i',
        `anullsrc=r=44100:cl=stereo:d=${editedDuration.toFixed(3)}`
      );
      audioBaseForSfx = `[${nullIdx}:a]`;
    }
  } else if (musicInputIdx !== null) {
    const outVoiceMusicLabel = activeSfxEvents.length > 0 ? '[avm_pre_sfx]' : '[aout]';
    filters.push(
      ...buildSpeechPlusMusicGraph({
        voiceInLabel: '[acut]',
        musicInputIdx,
        outLabel: outVoiceMusicLabel,
        durationSec: editedDuration,
        audioConfig: talkingEdit.audioEnhancement,
        musicConfig: talkingEdit.backgroundMusic,
        skipVoiceFilters: enhancedAudioIdx !== null,
      })
    );
    if (activeSfxEvents.length > 0) {
      audioBaseForSfx = outVoiceMusicLabel;
    } else {
      audioOutputArgs = ['-map', '[aout]', '-c:a', 'aac', '-b:a', '192k', '-shortest'];
    }
  } else {
    const voiceFilters =
      enhancedAudioIdx !== null ? [] : buildVoiceEnhancementFilters(talkingEdit.audioEnhancement);
    if (voiceFilters.length) {
      const vLabel = activeSfxEvents.length > 0 ? '[av_pre_sfx]' : '[aout]';
      filters.push(`[acut]${voiceFilters.join(',')}${vLabel}`);
      if (activeSfxEvents.length > 0) {
        audioBaseForSfx = vLabel;
      } else {
        audioOutputArgs = ['-map', '[aout]', '-c:a', 'aac', '-b:a', '192k', '-shortest'];
      }
    } else if (activeSfxEvents.length > 0) {
      audioBaseForSfx = '[acut]';
    } else {
      audioOutputArgs = ['-map', '[acut]', '-c:a', 'aac', '-b:a', '192k', '-shortest'];
    }
  }

  if (audioBaseForSfx && activeSfxEvents.length > 0) {
    const sfxPlan = buildAutoSfxFilterGraph({
      baseAudioLabel: audioBaseForSfx,
      outLabel: '[aout]',
      events: activeSfxEvents,
      library: sfxLibrary,
      firstInputIndex: nextInputIdx,
      masterVolume: params.autoSfx?.masterVolume ?? 0.85,
      clipDurationSec: editedDuration,
      keptIntervals,
    });
    if (sfxPlan.appliedCount > 0) {
      inputArgs.push(...sfxPlan.inputArgs);
      filters.push(...sfxPlan.filterGraph);
      nextInputIdx += sfxPlan.extraInputCount;
      audioOutputArgs = ['-map', sfxPlan.outputLabel, '-c:a', 'aac', '-b:a', '192k', '-shortest'];
    } else if (hasAudio) {
      audioOutputArgs = ['-map', audioBaseForSfx, '-c:a', 'aac', '-b:a', '192k', '-shortest'];
    }
  }

  const emojiPlan = await buildFfmpegEmojiOverlayPlan({
    placements: params.emojiOverlays ?? [],
    inVideoLabel: preEmojiLabel,
    outVideoLabel: '[vout]',
    firstInputIndex: nextInputIdx,
  });
  inputArgs.push(...emojiPlan.inputArgs);
  filters.push(...emojiPlan.filterChain);

  const codecArgs = resolveCodecArgs(talkingEdit.exportSettings?.codec ?? 'h264');
  const ffmpegArgs = [
    ...inputArgs,
    '-filter_complex',
    filters.join(';'),
    '-map',
    emojiPlan.finalLabel,
    ...audioOutputArgs,
    ...codecArgs,
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    outClipPath,
  ];

  try {
    await execFfmpegWithProgress(ffmpegArgs, {
      durationSec: editedDuration,
      onProgress: params.onProgress,
      signal: params.signal,
    });
  } catch (err) {
    if (isExportCancelledError(err)) {
      await fs.promises.rm(outClipPath, { force: true }).catch(() => undefined);
    }
    throw err;
  } finally {
    for (const cp of dynCleanupPaths) {
      await fs.promises.rm(cp, { force: true }).catch(() => undefined);
    }
  }

  if (params.signal?.aborted) {
    await fs.promises.rm(outClipPath, { force: true }).catch(() => undefined);
    throw new ExportCancelledError();
  }

  if (!fs.existsSync(outClipPath) || fs.statSync(outClipPath).size < 1024) {
    throw new Error('FFmpeg produziu um arquivo MP4 vazio na renderização Auto-Edit.');
  }

  if (params.autoHook?.enabled && params.autoHook.mode === 'visual_intro') {
    await prependVisualIntroIfNeeded({
      originalPath,
      clipPath: outClipPath,
      tempDir: path.dirname(outClipPath),
      width: outW,
      height: outH,
      codec: talkingEdit.exportSettings?.codec ?? 'h264',
      autoHook: params.autoHook,
      headlineText: params.hookTitle ?? '',
      aspectRatio,
      clipStartTime: startTime,
      subtitlePosition: params.subtitlePosition,
      subtitleEnabled,
    });
  }

  const finalDur =
    params.autoHook?.enabled && params.autoHook.mode === 'visual_intro'
      ? editedDuration + Math.max(0.8, (params.autoHook.timing?.durationSec ?? 2.6) - (params.autoHook.introVisual?.transitionDurationSec ?? 0.4))
      : editedDuration;

  return { editedDurationSec: finalDur, keptIntervals };
}
