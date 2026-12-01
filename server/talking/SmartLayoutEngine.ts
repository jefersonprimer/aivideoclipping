import {
  resolveSmartCropPlan,
  type ResolvedSmartCropPlan,
} from '../longvideo/SmartCropService.ts';
import type { AspectRatio, SmartCropMode, TranscriptSegment } from '../types.ts';
import type { TalkingVideoAnalysis } from './TalkingVideoAnalyzer.ts';

/**
 * Resolves vertical (9:16), horizontal (16:9), or square (1:1) Smart Layout plan
 * for Talking Videos, preserving manual aspect ratio choices while wrapping
 * LongVideo's SmartCropService for vertical speaker tracking and split-screen.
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

  // If user specifically wants 16:9 or 1:1, center framing on detected speaker without forcing 9:16 split
  if (targetAspectRatio !== '9:16') {
    return {
      smartCropMode: mode,
      framingMode: mode === 'manual' ? 'manual' : 'center',
      aspectRatio: targetAspectRatio,
      cropOffsetX: primaryFace ? primaryFace.cx : manualCropOffsetX,
    };
  }

  return resolveSmartCropPlan({
    mode,
    analysis: analysis
      ? {
          version: 1,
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
