import {
  resolveSmartCropPlan,
  resolveSmartCropPlanWithAnalysis,
  type ResolvedSmartCropPlan,
} from '../longvideo/SmartCropService.ts';
import type {
  AiAvailableLayoutId,
  AspectRatio,
  FitLayoutCropRatio,
  SmartCropMode,
  TranscriptSegment,
} from '../types.ts';
import type { TalkingVideoAnalysis } from './TalkingVideoAnalyzer.ts';

/**
 * Resolves vertical (9:16), horizontal (16:9), square (1:1), or 4:5 Smart Layout plan
 * for Talking Videos, wrapping SmartCropService's multimodal scene & speaker tracking.
 */
export function resolveTalkingSmartLayout(params: {
  mode: SmartCropMode;
  targetAspectRatio: AspectRatio;
  analysis?: TalkingVideoAnalysis;
  clipStart: number;
  clipEnd: number;
  segments?: TranscriptSegment[];
  manualCropOffsetX?: number;
}): ResolvedSmartCropPlan {
  const {
    mode,
    targetAspectRatio,
    analysis,
    clipStart,
    clipEnd,
    segments = [],
    manualCropOffsetX = 0.5,
  } = params;

  const primaryFace = analysis?.speakers.faces[0];

  if (mode === 'manual') {
    return {
      smartCropMode: mode,
      framingMode: 'manual',
      aspectRatio: targetAspectRatio,
      cropOffsetX: primaryFace ? primaryFace.cx : manualCropOffsetX,
    };
  }

  return resolveSmartCropPlan({
    mode,
    analysis: analysis
      ? {
          version: 2,
          mediaId: analysis.mediaId,
          startTime: analysis.startTime,
          endTime: analysis.endTime,
          durationSec: analysis.durationSec,
          audio: analysis.audio,
          scene: analysis.scene,
          speakers: analysis.speakers,
          understanding: analysis.understanding,
          hooks: analysis.hooks,
          createdAt: analysis.createdAt,
        }
      : undefined,
    clipStart,
    clipEnd,
    segments,
    fallbackAspectRatio: targetAspectRatio,
    manualCropOffsetX,
  });
}

export async function resolveTalkingSmartLayoutAsync(params: {
  mode: SmartCropMode;
  targetAspectRatio: AspectRatio;
  analysis?: TalkingVideoAnalysis;
  mediaPath: string;
  hasAudio?: boolean;
  srcWidth?: number;
  srcHeight?: number;
  clipStart: number;
  clipEnd: number;
  segments?: TranscriptSegment[];
  manualCropOffsetX?: number;
  aiLayouts?: AiAvailableLayoutId[];
  fitCropRatio?: FitLayoutCropRatio;
}): Promise<ResolvedSmartCropPlan> {
  const {
    mode,
    targetAspectRatio,
    analysis,
    mediaPath,
    hasAudio = true,
    srcWidth = 1920,
    srcHeight = 1080,
    clipStart,
    clipEnd,
    segments = [],
    manualCropOffsetX = 0.5,
    aiLayouts,
    fitCropRatio,
  } = params;

  if (mode === 'manual') {
    return resolveTalkingSmartLayout({
      mode,
      targetAspectRatio,
      analysis,
      clipStart,
      clipEnd,
      segments,
      manualCropOffsetX,
    });
  }

  return resolveSmartCropPlanWithAnalysis({
    mode,
    analysis: analysis
      ? {
          version: 2,
          mediaId: analysis.mediaId,
          startTime: analysis.startTime,
          endTime: analysis.endTime,
          durationSec: analysis.durationSec,
          audio: analysis.audio,
          scene: analysis.scene,
          speakers: analysis.speakers,
          understanding: analysis.understanding,
          hooks: analysis.hooks,
          createdAt: analysis.createdAt,
        }
      : undefined,
    mediaPath,
    hasAudio,
    srcWidth,
    srcHeight,
    clipStart,
    clipEnd,
    segments,
    fallbackAspectRatio: targetAspectRatio,
    manualCropOffsetX,
    aiLayouts,
    fitCropRatio,
  });
}
