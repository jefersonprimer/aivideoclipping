import type { TrackedFaceCluster } from '../core/SpeakerDetectionService.ts';
import type {
  AspectRatio,
  AutoHookConfig,
  FramingMode,
  GamingClipMetadata,
  LongVideoClipMetadata,
  MotionGraphicsConfig,
  MotionGraphicsElement,
  SubtitlePosition,
  SubtitleStyle,
  TalkingEditClipMetadata,
  TranscriptSegment,
} from '../types.ts';
import { mapSourceTimeToEditedTime, type KeptIntervalMap } from '../talking/SmartCutEngine.ts';
import { buildAnimatedIconAssDialogues } from './AnimatedIconEngine.ts';
import { buildAnimatedTextAssDialogues } from './AnimatedTextEngine.ts';
import { buildCandidateElementsFromAnalysis } from './ContextualElementDetector.ts';
import { buildDynamicNumberAssDialogues } from './DynamicNumberEngine.ts';
import { buildHighlightAssDialogues } from './HighlightElementEngine.ts';
import { buildInfographicAssDialogues } from './InfographicGenerator.ts';
import { analyzeClipForMotionGraphics } from './MotionGraphicsAnalyzer.ts';
import {
  buildDefaultMotionGraphicsConfig,
  recommendMotionTemplate,
  sanitizeMotionGraphicsConfig,
} from './MotionTemplateEngine.ts';
import { scheduleMotionTimeline } from './MotionTimelineManager.ts';
import { applySmartPlacementToElements } from './SmartPlacementEngine.ts';

export interface PreparedMotionAssLayer {
  styleLines: string[];
  dialogues: string[];
}

export function prepareMotionGraphicsForClip(params: {
  clipStart: number;
  clipEnd: number;
  segments: TranscriptSegment[];
  aspectRatio: AspectRatio;
  framingMode?: FramingMode;
  subtitleStyle?: SubtitleStyle;
  autoHook?: AutoHookConfig;
  faces?: Array<Pick<TrackedFaceCluster, 'cx' | 'cy' | 'width' | 'height'>>;
  gamingMetadata?: GamingClipMetadata;
  longVideoMetadata?: LongVideoClipMetadata;
  talkingMetadata?: TalkingEditClipMetadata;
  baseConfig?: Partial<MotionGraphicsConfig>;
  preserveManualElements?: MotionGraphicsElement[];
}): MotionGraphicsConfig {
  const {
    clipStart,
    clipEnd,
    segments,
    aspectRatio,
    framingMode = 'center',
    subtitleStyle,
    autoHook,
    faces = [],
    gamingMetadata,
    longVideoMetadata,
    talkingMetadata,
    baseConfig,
    preserveManualElements = [],
  } = params;

  const normalized = sanitizeMotionGraphicsConfig(
    baseConfig,
    buildDefaultMotionGraphicsConfig({ enabled: Boolean(baseConfig?.enabled) })
  );

  const analysis = analyzeClipForMotionGraphics({
    clipStart,
    clipEnd,
    segments,
    gamingMetadata,
    longVideoMetadata,
    talkingMetadata,
  });

  const effectiveTemplateId = normalized.autoSelectTemplate
    ? recommendMotionTemplate({
        contentType: analysis.contentType,
        topics: analysis.mainTopics,
        aspectRatio,
      })
    : normalized.templateId;

  const candidates = buildCandidateElementsFromAnalysis({
    analysis,
    templateId: effectiveTemplateId,
    enabledCategories: normalized.enabledCategories,
    aspectRatio,
  });

  const mergedCandidates = [
    ...preserveManualElements.filter((el) => el.position.manualOverride),
    ...candidates,
  ];

  const placed = applySmartPlacementToElements({
    elements: mergedCandidates,
    faces,
    aspectRatio,
    framingMode,
    subtitlesEnabled: subtitleStyle?.enabled ?? true,
    subtitlePosition: subtitleStyle?.position ?? 'bottom',
    autoHook,
    smartPlacement: normalized.smartPlacement,
  });

  const scheduled = scheduleMotionTimeline({
    candidates: placed,
    clipDurationSec: Math.max(1, clipEnd - clipStart),
    intensity: normalized.intensity,
    avoidOverlap: normalized.smartTiming.avoidOverlap,
    maxConcurrent: normalized.smartTiming.maxConcurrent,
  });

  return {
    ...normalized,
    templateId: effectiveTemplateId,
    elements: scheduled,
    analysisSummary: {
      mainTopics: analysis.mainTopics,
      detectedNumbersCount: analysis.spokenNumbers.length,
      detectedEntitiesCount: analysis.entities.length,
      contentType: analysis.contentType,
    },
  };
}

/**
 * Compiles MotionGraphicsConfig elements into native libass styles + animated dialogues
 * for real MP4 FFmpeg compositing (including Talking Edit keptIntervals remapping).
 */
export function buildMotionGraphicsAssLayer(params: {
  motionGraphics?: MotionGraphicsConfig;
  frameWidth: number;
  frameHeight: number;
  clipDurationSec: number;
  fontFamily?: string;
  keptIntervals?: KeptIntervalMap[];
}): PreparedMotionAssLayer {
  const {
    motionGraphics,
    frameWidth,
    frameHeight,
    clipDurationSec,
    fontFamily = 'DejaVu Sans',
    keptIntervals,
  } = params;

  if (!motionGraphics?.enabled || !motionGraphics.elements?.length) {
    return { styleLines: [], dialogues: [] };
  }

  const baseFs = Math.max(22, Math.round(frameWidth * 0.031));
  const styleLines = [
    `Style: MotionGfx,${fontFamily},${baseFs},&H00FFFFFF,&H00FFFFFF,&H0009090B,&H80000000,-1,0,0,0,100,100,0,0,1,2,0,5,32,32,40,1`,
  ];

  const dialogues: string[] = [];

  for (const el of motionGraphics.elements) {
    if (!el.enabled) continue;
    if (motionGraphics.enabledCategories && motionGraphics.enabledCategories[el.category] === false) {
      continue;
    }

    let startSec = Math.max(0, el.startSec);
    let endSec = Math.min(clipDurationSec, el.endSec);

    if (keptIntervals && keptIntervals.length > 0) {
      startSec = mapSourceTimeToEditedTime(startSec, keptIntervals);
      endSec = Math.min(
        clipDurationSec,
        Math.max(startSec + 0.55, mapSourceTimeToEditedTime(el.endSec, keptIntervals))
      );
    }

    if (endSec - startSec < 0.35) continue;

    const xPx = Math.round(Math.max(0.08, Math.min(0.92, el.position.x)) * frameWidth);
    const yPx = Math.round(Math.max(0.08, Math.min(0.92, el.position.y)) * frameHeight);

    switch (el.category) {
      case 'animated_text':
        dialogues.push(
          ...buildAnimatedTextAssDialogues({
            element: el,
            startSec,
            endSec,
            xPx,
            yPx,
            frameWidth,
            frameHeight,
            styleName: 'MotionGfx',
          })
        );
        break;
      case 'dynamic_number':
        dialogues.push(
          ...buildDynamicNumberAssDialogues({
            element: el,
            startSec,
            endSec,
            xPx,
            yPx,
            frameWidth,
            frameHeight,
            styleName: 'MotionGfx',
          })
        );
        break;
      case 'animated_icon':
        dialogues.push(
          ...buildAnimatedIconAssDialogues({
            element: el,
            startSec,
            endSec,
            xPx,
            yPx,
            styleName: 'MotionGfx',
          })
        );
        break;
      case 'highlight':
        dialogues.push(
          ...buildHighlightAssDialogues({
            element: el,
            startSec,
            endSec,
            xPx,
            yPx,
            frameWidth,
            styleName: 'MotionGfx',
          })
        );
        break;
      case 'infographic':
        dialogues.push(
          ...buildInfographicAssDialogues({
            element: el,
            startSec,
            endSec,
            xPx,
            yPx,
            frameWidth,
            styleName: 'MotionGfx',
          })
        );
        break;
    }
  }

  return { styleLines, dialogues };
}

export function computeMotionPreviewPlan(params: {
  motionGraphics?: MotionGraphicsConfig;
  aspectRatio: AspectRatio;
  framingMode?: FramingMode;
  subtitlePosition?: SubtitlePosition;
}): {
  enabled: boolean;
  templateId: string;
  aspectRatio: AspectRatio;
  activeCount: number;
  elements: MotionGraphicsElement[];
} {
  const cfg = sanitizeMotionGraphicsConfig(params.motionGraphics);
  const active = cfg.elements.filter(
    (e) => e.enabled && cfg.enabledCategories[e.category] !== false
  );
  return {
    enabled: cfg.enabled,
    templateId: cfg.templateId,
    aspectRatio: params.aspectRatio,
    activeCount: active.length,
    elements: active,
  };
}
