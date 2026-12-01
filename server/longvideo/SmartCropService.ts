import type {
  AspectRatio,
  FramingMode,
  SmartCropMode,
  SmartLayoutConfig,
  SmartLayoutInterval,
  SplitScreenConfig,
  TranscriptSegment,
} from '../types.ts';
import type { MultimodalLongVideoAnalysis } from './LongVideoAnalyzer.ts';

export interface ResolvedSmartCropPlan {
  smartCropMode: SmartCropMode;
  framingMode: FramingMode;
  aspectRatio: AspectRatio;
  cropOffsetX: number;
  splitScreen?: SplitScreenConfig;
  smartLayout?: SmartLayoutConfig;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, Number(v.toFixed(3))));
}

function buildVisualSalienceIntervals(
  analysis: MultimodalLongVideoAnalysis,
  clipStart: number,
  clipEnd: number,
  preferStackedCam: boolean
): SmartLayoutInterval[] {
  const relStart = Math.max(0, clipStart - analysis.startTime);
  const relEnd = Math.max(relStart + 1, clipEnd - analysis.startTime);
  const duration = relEnd - relStart;
  const stepSec = duration <= 25 ? 4 : 6;
  const intervals: SmartLayoutInterval[] = [];

  for (let t = 0; t < duration; t += stepSec) {
    const segEnd = Math.min(duration, t + stepSec);
    const sIdx = Math.max(0, Math.floor(relStart + t));
    const eIdx = Math.min(analysis.scene.events.length - 1, Math.ceil(relStart + segEnd));
    const slice = analysis.scene.events.slice(sIdx, Math.max(sIdx + 1, eIdx + 1));

    const avgFocusX = slice.length
      ? slice.reduce((sum, ev) => sum + ev.focusX, 0) / slice.length
      : 0.5;
    const avgFocusY = slice.length
      ? slice.reduce((sum, ev) => sum + ev.focusY, 0) / slice.length
      : 0.5;
    const maxMotion = slice.length ? Math.max(...slice.map((ev) => ev.motionScore)) : 25;

    const focus = {
      x: clamp01(avgFocusX),
      y: clamp01(avgFocusY),
      width: 0.56,
      height: 0.88,
    };

    const mode: SmartLayoutInterval['mode'] = preferStackedCam
      ? maxMotion < 12 && analysis.audio.events[sIdx]?.energyScore > 42
        ? 'camera_full'
        : 'stacked'
      : 'gameplay_full';

    const prev = intervals[intervals.length - 1];
    if (
      prev &&
      prev.mode === mode &&
      Math.abs((prev.focus?.x ?? 0.5) - focus.x) < 0.08
    ) {
      prev.end = Number(segEnd.toFixed(2));
    } else {
      intervals.push({
        start: Number(t.toFixed(2)),
        end: Number(segEnd.toFixed(2)),
        mode,
        confidence: 0.82,
        focus,
      });
    }
  }

  return intervals.length
    ? intervals
    : [
        {
          start: 0,
          end: Number(duration.toFixed(2)),
          mode: preferStackedCam ? 'stacked' : 'gameplay_full',
          confidence: 0.75,
          focus: { x: 0.5, y: 0.5, width: 0.56, height: 0.88 },
        },
      ];
}

function buildSplitConfigFromFaces(
  faces: MultimodalLongVideoAnalysis['speakers']['faces']
): SplitScreenConfig | undefined {
  if (faces.length < 2) return undefined;
  const sorted = [...faces].sort((a, b) => a.cx - b.cx);
  const f1 = sorted[0];
  const f2 = sorted[1];

  return {
    top: {
      offsetX: 0,
      offsetY: 0,
      zoom: 1,
      keyframes: [
        { t: 0, x: f1.cx, y: Math.min(0.85, f1.cy + f1.height * 0.12), faceHeight: Math.max(0.16, f1.height) },
      ],
    },
    bottom: {
      offsetX: 0,
      offsetY: 0,
      zoom: 1,
      keyframes: [
        { t: 0, x: f2.cx, y: Math.min(0.85, f2.cy + f2.height * 0.12), faceHeight: Math.max(0.16, f2.height) },
      ],
    },
    swapPositions: false,
    autoDetected: true,
    detectedAt: new Date().toISOString(),
  };
}

/**
 * Resolves a SmartCropMode into concrete vertical 9:16 FFmpeg framing configuration
 * handling 1 speaker, 2+ speakers, active speaker, corner overlay react/gaming, and no-face visual salience.
 */
export function resolveSmartCropPlan(params: {
  mode: SmartCropMode;
  analysis?: MultimodalLongVideoAnalysis;
  clipStart: number;
  clipEnd: number;
  segments?: TranscriptSegment[];
  fallbackAspectRatio?: AspectRatio;
  manualCropOffsetX?: number;
}): ResolvedSmartCropPlan {
  const {
    mode,
    analysis,
    clipStart,
    clipEnd,
    segments = [],
    fallbackAspectRatio = '9:16',
    manualCropOffsetX = 0.5,
  } = params;
  const duration = Math.max(1, clipEnd - clipStart);

  if (mode === 'manual') {
    return {
      smartCropMode: 'manual',
      framingMode: 'manual',
      aspectRatio: fallbackAspectRatio,
      cropOffsetX: clamp01(manualCropOffsetX),
    };
  }

  const speakers = analysis?.speakers;
  const faceCount = speakers?.faces.length ?? 0;
  const speakerCount = speakers?.estimatedSpeakerCount ?? 1;
  const hasCornerCam = Boolean(speakers?.hasCornerWebcamOverlay);
  const primaryFace = speakers?.faces[0];

  const defaultCamBox = primaryFace
    ? {
        x: clamp01(primaryFace.cx - Math.max(0.24, primaryFace.width) / 2),
        y: clamp01(primaryFace.cy - Math.max(0.28, primaryFace.height) / 2),
        width: clamp01(Math.max(0.24, primaryFace.width)),
        height: clamp01(Math.max(0.28, primaryFace.height)),
      }
    : { x: 0.36, y: 0.18, width: 0.28, height: 0.45 };

  // 1. Single Speaker: lock vertical 9:16 focus smoothly onto main speaker (never cut face)
  if (mode === 'single_speaker') {
    const focusX = primaryFace ? clamp01(primaryFace.cx) : 0.5;
    return {
      smartCropMode: 'single_speaker',
      framingMode: 'smart_layout',
      aspectRatio: '9:16',
      cropOffsetX: focusX,
      smartLayout: {
        camera: defaultCamBox,
        intervals: [
          {
            start: 0,
            end: Number(duration.toFixed(2)),
            mode: 'gameplay_full', // Full 1080x1920 vertical crop centered around speaker focus
            confidence: 0.9,
            focus: {
              x: focusX,
              y: primaryFace ? clamp01(primaryFace.cy) : 0.48,
              width: 0.56,
              height: 0.92,
            },
          },
        ],
        autoDetected: true,
        facecamDetected: faceCount > 0,
        contentType: analysis?.understanding.contentType,
      },
    };
  }

  // 2. Multiple Speakers: 2-panel vertical split screen framing distinct people without cropping faces
  if (mode === 'multiple_speakers') {
    const splitFromFaces = speakers ? buildSplitConfigFromFaces(speakers.faces) : undefined;
    return {
      smartCropMode: 'multiple_speakers',
      framingMode: 'split_screen',
      aspectRatio: '9:16',
      cropOffsetX: 0.5,
      splitScreen: splitFromFaces,
    };
  }

  // 3. Active Speaker: dynamic speaker switching across turns, or alternating focus if no diarization turns
  if (mode === 'active_speaker') {
    const clipSegs = segments.filter((s) => s.end > clipStart && s.start < clipEnd);
    const hasDiarizationTurns = clipSegs.some((s) => s.speaker || (s.speakers?.length ?? 0) > 0);
    if (hasDiarizationTurns || faceCount >= 2) {
      const splitFromFaces = speakers ? buildSplitConfigFromFaces(speakers.faces) : undefined;
      return {
        smartCropMode: 'active_speaker',
        framingMode: 'split_screen',
        aspectRatio: '9:16',
        cropOffsetX: 0.5,
        splitScreen: splitFromFaces,
      };
    }

    // Fallback alternating or tracked speaker focus if turns weren't diarized
    const intervals = analysis
      ? buildVisualSalienceIntervals(analysis, clipStart, clipEnd, false)
      : [
          {
            start: 0,
            end: Number(duration.toFixed(2)),
            mode: 'gameplay_full' as const,
            confidence: 0.75,
            focus: { x: primaryFace?.cx ?? 0.5, y: primaryFace?.cy ?? 0.48, width: 0.56, height: 0.92 },
          },
        ];

    return {
      smartCropMode: 'active_speaker',
      framingMode: 'smart_layout',
      aspectRatio: '9:16',
      cropOffsetX: primaryFace?.cx ?? 0.5,
      smartLayout: {
        camera: defaultCamBox,
        intervals,
        autoDetected: true,
        facecamDetected: faceCount > 0,
        contentType: analysis?.understanding.contentType,
      },
    };
  }

  // 4. Smart Dynamic Crop (Default): adapts intelligently to format & participants
  if (hasCornerCam && analysis) {
    return {
      smartCropMode: 'smart_dynamic',
      framingMode: 'smart_layout',
      aspectRatio: '9:16',
      cropOffsetX: 0.5,
      smartLayout: {
        camera: defaultCamBox,
        intervals: buildVisualSalienceIntervals(analysis, clipStart, clipEnd, true),
        autoDetected: true,
        facecamDetected: true,
        facecamConfidence: speakers?.faces[0]?.persistence,
        contentType: analysis.understanding.contentType,
      },
    };
  }

  if (speakerCount >= 2 && (faceCount >= 2 || segments.some((s) => s.speaker || s.speakers?.length))) {
    const splitFromFaces = speakers ? buildSplitConfigFromFaces(speakers.faces) : undefined;
    return {
      smartCropMode: 'smart_dynamic',
      framingMode: 'split_screen',
      aspectRatio: '9:16',
      cropOffsetX: 0.5,
      splitScreen: splitFromFaces,
    };
  }

  // Single speaker or purely visual content: dynamic 1080x1920 vertical salience crop
  const intervals = analysis
    ? buildVisualSalienceIntervals(analysis, clipStart, clipEnd, false)
    : [
        {
          start: 0,
          end: Number(duration.toFixed(2)),
          mode: 'gameplay_full' as const,
          confidence: 0.8,
          focus: { x: primaryFace?.cx ?? 0.5, y: primaryFace?.cy ?? 0.48, width: 0.56, height: 0.92 },
        },
      ];

  return {
    smartCropMode: 'smart_dynamic',
    framingMode: 'smart_layout',
    aspectRatio: '9:16',
    cropOffsetX: primaryFace?.cx ?? 0.5,
    smartLayout: {
      camera: defaultCamBox,
      intervals,
      autoDetected: true,
      facecamDetected: faceCount > 0,
      contentType: analysis?.understanding.contentType,
    },
  };
}
