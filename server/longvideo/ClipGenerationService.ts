import type {
  AiAvailableLayoutId,
  AspectRatio,
  ClipTitleGeneratorState,
  FitLayoutCropRatio,
  FramingMode,
  LongVideoClipMetadata,
  LongVideoConfig,
  MediaFile,
  Project,
  SmartCropMode,
  SmartLayoutConfig,
  SplitScreenConfig,
  TranscriptSegment,
} from '../types.ts';
import { generateLongVideoClipBoundaries } from './ClipBoundaryDetector.ts';
import { analyzeLongVideoContent, type MultimodalLongVideoAnalysis } from './LongVideoAnalyzer.ts';
import { generateLongVideoMetadata } from './MetadataGenerationService.ts';
import { rankLongVideoMoments } from './MomentRankingService.ts';
import { resolveSmartCropPlanWithAnalysis } from './SmartCropService.ts';

export interface GeneratedLongVideoCandidate {
  start: number;
  end: number;
  title: string;
  reason: string;
  score: number;
  aspectRatio: AspectRatio;
  framingMode: FramingMode;
  cropOffsetX: number;
  smartCropMode: SmartCropMode;
  splitScreen?: SplitScreenConfig;
  smartLayout?: SmartLayoutConfig;
  longVideo: LongVideoClipMetadata;
  titleGenerator?: ClipTitleGeneratorState;
}

export async function generateLongVideoCandidates(params: {
  projectId: string;
  mediaId: string;
  mediaPath: string;
  mediaWidth?: number;
  mediaHeight?: number;
  hasAudio: boolean;
  sourceStartTime: number;
  sourceEndTime: number;
  segments: TranscriptSegment[];
  allTranscriptSegments: TranscriptSegment[];
  targetClips: number;
  minDurationSec: number;
  maxDurationSec: number;
  fallbackAspectRatio: AspectRatio;
  aiLayouts?: AiAvailableLayoutId[];
  fitCropRatio?: FitLayoutCropRatio;
  momentsPrompt?: string;
  media?: MediaFile | null;
  project?: Project | null;
  config: LongVideoConfig;
}): Promise<{
  analysis: MultimodalLongVideoAnalysis;
  candidates: GeneratedLongVideoCandidate[];
}> {
  const analysis = await analyzeLongVideoContent({
    projectId: params.projectId,
    mediaId: params.mediaId,
    mediaPath: params.mediaPath,
    hasAudio: params.hasAudio,
    startTime: params.sourceStartTime,
    endTime: params.sourceEndTime,
    segments: params.segments,
  });

  const ranked = rankLongVideoMoments(analysis, params.segments, {
    categories: params.config.categories,
    intensity: params.config.intensity,
    momentsPrompt: params.momentsPrompt,
  });

  const boundaries = generateLongVideoClipBoundaries(analysis, ranked, params.segments, {
    targetClips: params.targetClips,
    durationPreset: params.config.autoMode ? 'auto' : params.config.durationPreset,
    minDurationSec: params.minDurationSec,
    maxDurationSec: params.maxDurationSec,
    intensity: params.config.intensity,
  });

  const candidates: GeneratedLongVideoCandidate[] = [];

  for (let i = 0; i < boundaries.length; i++) {
    const sel = boundaries[i];
    const absStart = Number((sel.start + params.sourceStartTime).toFixed(2));
    const absEnd = Number((sel.end + params.sourceStartTime).toFixed(2));

    const meta = await generateLongVideoMetadata({
      clip: sel,
      contentType: analysis.understanding.contentType,
      smartCropMode: params.config.smartCropMode,
      keywords: analysis.understanding.keywords,
      generateTitles: params.config.generateTitles,
      variationSeed: i,
      absStart,
      absEnd,
      allTranscriptSegments: params.allTranscriptSegments,
      media: params.media,
      project: params.project,
      mediaPath: params.mediaPath,
    });

    const cropPlan = await resolveSmartCropPlanWithAnalysis({
      mode: params.config.smartCropMode,
      analysis,
      mediaPath: params.mediaPath,
      hasAudio: params.hasAudio,
      srcWidth: params.mediaWidth,
      srcHeight: params.mediaHeight,
      clipStart: absStart,
      clipEnd: absEnd,
      segments: params.allTranscriptSegments,
      fallbackAspectRatio: params.fallbackAspectRatio,
      aiLayouts: params.aiLayouts,
      fitCropRatio: params.fitCropRatio,
    });

    candidates.push({
      start: absStart,
      end: absEnd,
      title: meta.title,
      reason: meta.reason,
      score: sel.viralityScore,
      aspectRatio: cropPlan.aspectRatio,
      framingMode: cropPlan.framingMode,
      cropOffsetX: cropPlan.cropOffsetX,
      smartCropMode: cropPlan.smartCropMode,
      splitScreen: cropPlan.splitScreen,
      smartLayout: cropPlan.smartLayout,
      titleGenerator: meta.titleGenerator,
      longVideo: {
        category: sel.category,
        viralityScore: sel.viralityScore,
        viralityTier: sel.viralityTier,
        hookScore: sel.hookScore,
        contentType: analysis.understanding.contentType,
        smartCropMode: cropPlan.smartCropMode,
        titleSuggestions: meta.titleSuggestions,
        selectedTitleIndex: meta.selectedTitleIndex,
        summary: meta.summary,
        description: meta.description,
        hashtags: meta.hashtags,
        keywords: meta.keywords,
      },
    });
  }

  return { analysis, candidates };
}
