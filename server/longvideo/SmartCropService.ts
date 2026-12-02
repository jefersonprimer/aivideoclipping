import { suggestSmartLayout } from '../smartLayout.ts';
import type {
  AiAvailableLayoutId,
  AspectRatio,
  FitLayoutCropRatio,
  FramingMode,
  SmartCropMode,
  SmartLayoutConfig,
  SmartLayoutInterval,
  SmartLayoutPreset,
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
        : 'webcam_gameplay'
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
        regions: {
          topRegion: { y: 0, height: mode === 'camera_full' ? 1 : mode === 'gameplay_full' ? 0 : 0.4 },
          bottomRegion: { y: mode === 'camera_full' ? 1 : mode === 'gameplay_full' ? 0 : 0.4, height: mode === 'camera_full' ? 0 : mode === 'gameplay_full' ? 1 : 0.6 },
          contentRegion: {
            x: clamp01(avgFocusX - 0.31),
            y: clamp01(avgFocusY - 0.44),
            width: 0.62,
            height: 0.88,
          },
          splitRatioTop: mode === 'camera_full' ? 1 : mode === 'gameplay_full' ? 0 : 0.4,
        },
      });
    }
  }

  return intervals.length
    ? intervals
    : [
        {
          start: 0,
          end: Number(duration.toFixed(2)),
          mode: preferStackedCam ? 'webcam_gameplay' : 'gameplay_full',
          confidence: 0.75,
          focus: { x: 0.5, y: 0.5, width: 0.62, height: 0.88 },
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
        { t: 0, x: f1.cx, y: clamp01(f1.cy), faceHeight: Math.min(0.36, Math.max(0.14, f1.height)) },
      ],
    },
    bottom: {
      offsetX: 0,
      offsetY: 0,
      zoom: 1,
      keyframes: [
        { t: 0, x: f2.cx, y: clamp01(f2.cy), faceHeight: Math.min(0.36, Math.max(0.14, f2.height)) },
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

  // 1. Single Speaker: lock focus smoothly onto main speaker (never cut face)
  if (mode === 'single_speaker') {
    const focusX = primaryFace ? clamp01(primaryFace.cx) : 0.5;
    const focusY = primaryFace ? clamp01(primaryFace.cy) : 0.44;
    return {
      smartCropMode: 'single_speaker',
      framingMode: 'smart_layout',
      aspectRatio: fallbackAspectRatio,
      cropOffsetX: focusX,
      smartLayout: {
        enabled: true,
        preset: 'single_speaker',
        targetAspectRatio: fallbackAspectRatio,
        webcamRatio: 0.4,
        speakerTopRatio: 0.5,
        transitionDurationSec: 0.35,
        minDwellSec: 3.0,
        hysteresisMargin: 0.15,
        primaryFocus: 'speaker',
        camera: defaultCamBox,
        intervals: [
          {
            start: 0,
            end: Number(duration.toFixed(2)),
            mode: 'single_speaker',
            confidence: 0.9,
            focus: {
              x: focusX,
              y: focusY,
              width: 0.56,
              height: 0.92,
            },
            regions: {
              topRegion: { y: 0, height: 1 },
              bottomRegion: { y: 1, height: 0 },
              person1: {
                x: clamp01(focusX - 0.22),
                y: clamp01(focusY - 0.34),
                width: 0.44,
                height: 0.85,
                faceCx: focusX,
                faceCy: focusY,
                faceHeight: primaryFace?.height ?? 0.24,
              },
              splitRatioTop: 1,
            },
          },
        ],
        autoDetected: true,
        facecamDetected: faceCount > 0,
        contentType: analysis?.understanding.contentType,
      },
    };
  }

  // 2. Multiple Speakers: 2-panel horizontal side-by-side or vertical split framing distinct people
  if (mode === 'multiple_speakers') {
    const splitFromFaces = speakers ? buildSplitConfigFromFaces(speakers.faces) : undefined;
    const nonCorner = (speakers?.faces ?? []).filter((f) => !f.isCornerOverlay).sort((a, b) => a.cx - b.cx);
    const f1 = nonCorner[0];
    const f2 = nonCorner[1];
    return {
      smartCropMode: 'multiple_speakers',
      framingMode: nonCorner.length >= 2 ? 'smart_layout' : 'split_screen',
      aspectRatio: nonCorner.length >= 2 ? fallbackAspectRatio : '9:16',
      cropOffsetX: 0.5,
      splitScreen: splitFromFaces,
      smartLayout: nonCorner.length >= 2
        ? {
            enabled: true,
            preset: 'two_speakers',
            targetAspectRatio: fallbackAspectRatio,
            webcamRatio: 0.4,
            speakerTopRatio: 0.5,
            transitionDurationSec: 0.35,
            minDwellSec: 3.0,
            hysteresisMargin: 0.15,
            primaryFocus: 'balanced',
            camera: defaultCamBox,
            intervals: [
              {
                start: 0,
                end: Number(duration.toFixed(2)),
                mode: 'two_speakers',
                confidence: 0.88,
                regions: {
                  topRegion: { y: 0, height: 0.5 },
                  bottomRegion: { y: 0.5, height: 0.5 },
                  person1: {
                    x: clamp01(f1.cx - 0.2),
                    y: clamp01(f1.cy - 0.32),
                    width: 0.4,
                    height: 0.85,
                    faceCx: f1.cx,
                    faceCy: f1.cy,
                    faceHeight: f1.height,
                  },
                  person2: {
                    x: clamp01(f2.cx - 0.2),
                    y: clamp01(f2.cy - 0.32),
                    width: 0.4,
                    height: 0.85,
                    faceCx: f2.cx,
                    faceCy: f2.cy,
                    faceHeight: f2.height,
                  },
                  splitRatioTop: 0.5,
                },
              },
            ],
            autoDetected: true,
            facecamDetected: false,
            contentType: analysis?.understanding.contentType,
          }
        : undefined,
    };
  }

  // 3. Active Speaker: dynamic speaker switching across turns, or alternating focus if no diarization turns
  if (mode === 'active_speaker') {
    if (faceCount >= 2) {
      const splitFromFaces = speakers ? buildSplitConfigFromFaces(speakers.faces) : undefined;
      return {
        smartCropMode: 'active_speaker',
        framingMode: 'split_screen',
        aspectRatio: '9:16',
        cropOffsetX: 0.5,
        splitScreen: splitFromFaces,
      };
    }

    const intervals = analysis
      ? buildVisualSalienceIntervals(analysis, clipStart, clipEnd, false)
      : [
          {
            start: 0,
            end: Number(duration.toFixed(2)),
            mode: 'single_speaker' as const,
            confidence: 0.75,
            focus: { x: primaryFace?.cx ?? 0.5, y: primaryFace?.cy ?? 0.44, width: 0.56, height: 0.92 },
          },
        ];

    return {
      smartCropMode: 'active_speaker',
      framingMode: 'smart_layout',
      aspectRatio: '9:16',
      cropOffsetX: primaryFace?.cx ?? 0.5,
      smartLayout: {
        enabled: true,
        preset: 'single_speaker',
        webcamRatio: 0.4,
        transitionDurationSec: 0.35,
        minDwellSec: 3.0,
        hysteresisMargin: 0.15,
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
        enabled: true,
        preset: 'smart_gaming_switch',
        webcamRatio: 0.4,
        transitionDurationSec: 0.35,
        minDwellSec: 3.0,
        hysteresisMargin: 0.15,
        camera: defaultCamBox,
        intervals: buildVisualSalienceIntervals(analysis, clipStart, clipEnd, true),
        autoDetected: true,
        facecamDetected: true,
        facecamConfidence: speakers?.faces[0]?.persistence,
        contentType: analysis.understanding.contentType,
      },
    };
  }

  if (speakerCount >= 2 && faceCount >= 2) {
    const splitFromFaces = speakers ? buildSplitConfigFromFaces(speakers.faces) : undefined;
    return {
      smartCropMode: 'smart_dynamic',
      framingMode: 'split_screen',
      aspectRatio: '9:16',
      cropOffsetX: 0.5,
      splitScreen: splitFromFaces,
    };
  }

  const intervals = analysis
    ? buildVisualSalienceIntervals(analysis, clipStart, clipEnd, false)
    : [
        {
          start: 0,
          end: Number(duration.toFixed(2)),
          mode: 'single_speaker' as const,
          confidence: 0.8,
          focus: { x: primaryFace?.cx ?? 0.5, y: primaryFace?.cy ?? 0.44, width: 0.56, height: 0.92 },
        },
      ];

  return {
    smartCropMode: 'smart_dynamic',
    framingMode: 'smart_layout',
    aspectRatio: fallbackAspectRatio,
    cropOffsetX: primaryFace?.cx ?? 0.5,
    smartLayout: {
      enabled: true,
      preset: 'auto',
      targetAspectRatio: fallbackAspectRatio,
      webcamRatio: 0.4,
      transitionDurationSec: 0.35,
      minDwellSec: 3.0,
      hysteresisMargin: 0.15,
      camera: defaultCamBox,
      intervals,
      autoDetected: true,
      facecamDetected: faceCount > 0,
      contentType: analysis?.understanding.contentType,
    },
  };
}

/**
 * Full per-clip multimodal Smart Layout analysis (VAD, multi-face shot segmentation,
 * screenshare/demo detection, corner PIP disambiguation, and allowedAiLayouts enforcement).
 */
export async function resolveSmartCropPlanWithAnalysis(params: {
  mode: SmartCropMode;
  analysis?: MultimodalLongVideoAnalysis;
  mediaPath: string;
  hasAudio?: boolean;
  srcWidth?: number;
  srcHeight?: number;
  clipStart: number;
  clipEnd: number;
  segments?: TranscriptSegment[];
  fallbackAspectRatio?: AspectRatio;
  manualCropOffsetX?: number;
  aiLayouts?: AiAvailableLayoutId[];
  fitCropRatio?: FitLayoutCropRatio;
}): Promise<ResolvedSmartCropPlan> {
  const {
    mode,
    analysis,
    mediaPath,
    hasAudio = true,
    srcWidth = 1920,
    srcHeight = 1080,
    clipStart,
    clipEnd,
    segments = [],
    fallbackAspectRatio = '9:16',
    manualCropOffsetX = 0.5,
    aiLayouts,
    fitCropRatio,
  } = params;

  if (mode === 'manual') {
    return resolveSmartCropPlan({
      mode,
      analysis,
      clipStart,
      clipEnd,
      segments,
      fallbackAspectRatio,
      manualCropOffsetX,
    });
  }

  const presetMap: Record<Exclude<SmartCropMode, 'manual'>, SmartLayoutPreset> = {
    single_speaker: 'single_speaker',
    multiple_speakers: 'two_speakers',
    active_speaker: 'auto',
    smart_dynamic: 'auto',
  };

  try {
    const smartLayout = await suggestSmartLayout(
      mediaPath,
      clipStart,
      clipEnd,
      segments,
      undefined,
      {
        preset: presetMap[mode],
        targetAspectRatio: fallbackAspectRatio,
        allowedAiLayouts: aiLayouts,
        fitCropRatio,
        hasAudio,
        srcWidth,
        srcHeight,
      }
    );
    if (analysis?.understanding.contentType) {
      smartLayout.contentType = analysis.understanding.contentType;
    }
    return {
      smartCropMode: mode,
      framingMode: 'smart_layout',
      aspectRatio: fallbackAspectRatio,
      cropOffsetX: smartLayout.intervals[0]?.focus?.x ?? 0.5,
      smartLayout,
    };
  } catch {
    return resolveSmartCropPlan({
      mode,
      analysis,
      clipStart,
      clipEnd,
      segments,
      fallbackAspectRatio,
      manualCropOffsetX,
    });
  }
}
