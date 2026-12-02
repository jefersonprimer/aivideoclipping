import {
  analyzeAudioEnergyForClips,
  analyzeTranscriptForClips,
} from '../ai.ts';
import { extractAudio } from '../ffmpeg.ts';
import { storage } from '../storage.ts';
import type {
  AiAvailableLayoutId,
  AspectRatio,
  FitLayoutCropRatio,
  FramingMode,
  SmartCropMode,
  SmartLayoutConfig,
  SplitScreenConfig,
  TalkingEditClipMetadata,
  TalkingEditConfig,
  TranscriptSegment,
} from '../types.ts';
import { generateBRollSuggestions } from './BRollSuggestionService.ts';
import { detectFillersAndRepetitions } from './FillerWordDetectionService.ts';
import { generateSmartGraphics } from './GraphicsEngine.ts';
import { generateTalkingHookSuggestions } from './HookGenerationService.ts';
import { detectSilencesForClip } from './SilenceDetectionService.ts';
import { buildSmartCutTimeline } from './SmartCutEngine.ts';
import { resolveTalkingSmartLayoutAsync } from './SmartLayoutEngine.ts';
import { generateSmartZoomKeyframes } from './SmartZoomEngine.ts';
import { analyzeTalkingVideo } from './TalkingVideoAnalyzer.ts';
import { adaptVideoEnhancementForDiagnostics } from './VideoEnhancementService.ts';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface TalkingEditCandidate {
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
  talkingEdit: TalkingEditClipMetadata;
}

export async function generateTalkingEditCandidates(params: {
  projectId: string;
  mediaId: string;
  mediaPath: string;
  mediaWidth?: number;
  mediaHeight?: number;
  hasAudio: boolean;
  language: string;
  sourceStartTime: number;
  sourceEndTime: number;
  targetClips: number;
  minDurationSec: number;
  maxDurationSec: number;
  aspectRatio: AspectRatio;
  framingMode: FramingMode;
  aiLayouts?: AiAvailableLayoutId[];
  fitCropRatio?: FitLayoutCropRatio;
  momentsPrompt?: string;
  segments: TranscriptSegment[];
  allTranscriptSegments: TranscriptSegment[];
  config: TalkingEditConfig;
}): Promise<{ candidates: TalkingEditCandidate[]; talkingType: string }> {
  const {
    projectId,
    mediaId,
    mediaPath,
    mediaWidth,
    mediaHeight,
    hasAudio,
    language,
    sourceStartTime,
    sourceEndTime,
    targetClips,
    minDurationSec,
    maxDurationSec,
    aspectRatio,
    aiLayouts,
    fitCropRatio,
    momentsPrompt,
    segments,
    allTranscriptSegments,
    config,
  } = params;

  const sourceDuration = Math.max(2, sourceEndTime - sourceStartTime);

  const analysis = await analyzeTalkingVideo({
    projectId,
    mediaId,
    mediaPath,
    hasAudio,
    startTime: sourceStartTime,
    endTime: sourceEndTime,
    segments,
  });

  // Determine clip boundaries
  let rawWindows: Array<{ start: number; end: number; title: string; reason: string; score: number }> = [];

  if (targetClips === 1 && sourceDuration <= Math.max(maxDurationSec + 15, 180)) {
    rawWindows = [
      {
        start: sourceStartTime,
        end: sourceEndTime,
        title: 'Vídeo Falado Auto-Editado',
        reason: `Edição automática completa (${analysis.talkingType.replace('_', ' ')}) com cortes de silêncio, remoção de vícios e pós-produção.`,
        score: 88,
      },
    ];
  } else if (segments.length > 0) {
    const selected = await analyzeTranscriptForClips(segments, sourceDuration, {
      targetClips,
      minDurationSec,
      maxDurationSec,
      language,
      prompt: momentsPrompt,
    });
    rawWindows = selected
      .map((s) => ({
        ...s,
        start: Number((s.start + sourceStartTime).toFixed(2)),
        end: Number((s.end + sourceStartTime).toFixed(2)),
      }))
      .filter((s) => s.end > s.start && s.start >= sourceStartTime && s.end <= sourceEndTime);
  } else if (hasAudio) {
    const tmpAudio = storage.getFilePath(
      path.join('audio', projectId, `.talking-energy-${crypto.randomUUID()}.mp3`)
    );
    try {
      await extractAudio(mediaPath, tmpAudio, sourceStartTime, sourceDuration);
      const energy = await analyzeAudioEnergyForClips(tmpAudio, sourceDuration, {
        targetClips,
        minDurationSec,
        maxDurationSec,
      });
      rawWindows = energy.map((item) => ({
        ...item,
        start: Number((item.start + sourceStartTime).toFixed(2)),
        end: Number((item.end + sourceStartTime).toFixed(2)),
      }));
    } finally {
      await fs.promises.unlink(tmpAudio).catch(() => undefined);
    }
  }

  if (!rawWindows.length) {
    const end = Math.min(sourceEndTime, sourceStartTime + Math.max(minDurationSec, Math.min(sourceDuration, maxDurationSec)));
    rawWindows = [
      {
        start: sourceStartTime,
        end,
        title: 'Corte Falado Auto-Editado',
        reason: 'Edição automática aplicada sobre o trecho principal.',
        score: 80,
      },
    ];
  }

  const primaryFace = analysis.speakers.faces[0];
  const candidates: TalkingEditCandidate[] = [];

  for (const win of rawWindows) {
    const clipDur = Math.max(1, win.end - win.start);

    // 1. Silences & pauses
    const silences = config.smartCuts.enabled
      ? await detectSilencesForClip({
          mediaPath,
          hasAudio,
          clipStart: win.start,
          clipEnd: win.end,
          baselineRmsDb: analysis.audio.baselineRmsDb,
          audio: analysis.audio,
          segments: allTranscriptSegments,
          mode: config.smartCuts.mode,
          minSilenceSec: config.smartCuts.minSilenceSec,
        })
      : [];

    // 2. Fillers & repetitions
    const fillers = config.fillerRemoval.enabled
      ? detectFillersAndRepetitions({
          clipStart: win.start,
          clipEnd: win.end,
          segments: allTranscriptSegments,
          language,
          autoApproveSafe: config.fillerRemoval.autoApproveSafe,
        })
      : [];

    // 3. Smart Cuts Timeline
    const smartCutsBuilt = buildSmartCutTimeline({
      clipDuration: clipDur,
      mode: config.smartCuts.mode,
      silences,
      fillers,
      enableCuts: config.smartCuts.enabled,
      enableFillerRemoval: config.fillerRemoval.enabled,
    });

    // 4. Smart Zoom keyframes
    const zoomKeyframes = config.smartZoom.enabled
      ? generateSmartZoomKeyframes({
          clipStart: win.start,
          clipEnd: win.end,
          intensity: config.smartZoom.intensity,
          talkingType: analysis.talkingType,
          segments: allTranscriptSegments,
          audio: analysis.audio,
          hooks: analysis.hooks,
          faceFocusX: primaryFace?.cx ?? 0.5,
          faceFocusY: primaryFace?.cy ?? 0.42,
        })
      : [];

    // 5. B-Roll suggestions
    const brollSuggestions = generateBRollSuggestions({
      clipStart: win.start,
      clipEnd: win.end,
      mode: config.broll.mode,
      segments: allTranscriptSegments,
    });

    // 6. Smart Motion Graphics
    const graphicItems = generateSmartGraphics({
      clipStart: win.start,
      clipEnd: win.end,
      enabled: config.smartGraphics.enabled,
      segments: allTranscriptSegments,
      faceFocusY: primaryFace?.cy ?? 0.44,
    });

    // 7. 3 Hook suggestions
    const hookSuggestions = generateTalkingHookSuggestions({
      clipStart: win.start,
      clipEnd: win.end,
      segments: allTranscriptSegments,
      hooks: analysis.hooks,
      keywords: analysis.understanding.keywords,
    });

    // 8. Smart Layout
    const layoutPlan = await resolveTalkingSmartLayoutAsync({
      mode: config.smartLayoutMode,
      targetAspectRatio: aspectRatio,
      analysis,
      mediaPath,
      hasAudio,
      srcWidth: mediaWidth,
      srcHeight: mediaHeight,
      clipStart: win.start,
      clipEnd: win.end,
      segments: allTranscriptSegments,
      manualCropOffsetX: 0.5,
      aiLayouts,
      fitCropRatio,
    });

    // 9. Adaptive Video & Audio configs
    const adaptedVideoConfig = adaptVideoEnhancementForDiagnostics(
      config.videoEnhancement,
      analysis.qualityDiagnostics
    );

    const adaptedAudioConfig = {
      ...config.audioEnhancement,
      noiseReduction:
        config.audioEnhancement.noiseReduction || analysis.qualityDiagnostics.noisyAudio,
    };

    const talkingEdit: TalkingEditClipMetadata = {
      talkingType: analysis.talkingType,
      preset: config.preset,
      qualityDiagnostics: analysis.qualityDiagnostics,
      smartCuts: {
        enabled: config.smartCuts.enabled,
        mode: config.smartCuts.mode,
        minSilenceSec: config.smartCuts.minSilenceSec,
        softTransitions: config.smartCuts.softTransitions,
        cutCount: smartCutsBuilt.cutCount,
        savedSec: smartCutsBuilt.savedSec,
        segments: smartCutsBuilt.segments,
      },
      fillers,
      zoom: {
        enabled: config.smartZoom.enabled,
        intensity: config.smartZoom.intensity,
        keyframes: zoomKeyframes,
      },
      broll: {
        mode: config.broll.mode,
        suggestions: brollSuggestions,
      },
      graphics: {
        enabled: config.smartGraphics.enabled,
        items: graphicItems,
      },
      hooks: {
        enabled: config.hookGenerator.enabled,
        keepOriginal: !config.hookGenerator.enabled,
        animatedIntro: config.hookGenerator.animatedIntro,
        selectedIndex: 0,
        suggestions: hookSuggestions,
      },
      audioEnhancement: adaptedAudioConfig,
      videoEnhancement: adaptedVideoConfig,
      backgroundMusic: { ...config.backgroundMusic },
      exportSettings: { ...config.exportSettings },
    };

    candidates.push({
      start: win.start,
      end: win.end,
      title: win.title,
      reason: win.reason,
      score: win.score,
      aspectRatio: layoutPlan.aspectRatio,
      framingMode: layoutPlan.framingMode,
      cropOffsetX: layoutPlan.cropOffsetX,
      smartCropMode: layoutPlan.smartCropMode,
      splitScreen: layoutPlan.splitScreen,
      smartLayout: layoutPlan.smartLayout,
      talkingEdit,
    });
  }

  return { candidates, talkingType: analysis.talkingType };
}
