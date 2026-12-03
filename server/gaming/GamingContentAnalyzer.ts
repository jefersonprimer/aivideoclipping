import path from 'path';
import { storage } from '../storage.ts';
import type {
  GamingContentType,
  GamingFacecamMode,
  TranscriptSegment,
} from '../types.ts';
import { detectAudioEvents, type AudioEventTimeline } from './AudioEventDetector.ts';
import { detectFacecamRegion, type FacecamDetectionResult } from './FacecamDetector.ts';
import {
  analyzeFacialReactions,
  type SecondFacialReaction,
} from './FacialReactionAnalyzer.ts';
import {
  detectGameplayEvents,
  type GameplayEventTimeline,
} from './GameplayEventDetector.ts';
import { scanVideoVisualStream, type VisualScanSummary } from './VisualStreamAnalyzer.ts';

export interface MultimodalGamingAnalysis {
  version: 2;
  mediaId: string;
  startTime: number;
  endTime: number;
  durationSec: number;
  contentType: GamingContentType;
  facecam: FacecamDetectionResult;
  audio: AudioEventTimeline;
  gameplay: GameplayEventTimeline;
  facialReactions: SecondFacialReaction[];
  createdAt: string;
}

function classifyGamingContentType(
  facecam: FacecamDetectionResult,
  audio: AudioEventTimeline,
  gameplay: GameplayEventTimeline,
  segments: TranscriptSegment[]
): GamingContentType {
  if (!facecam.detected) {
    return 'gameplay_only';
  }
  const hasRichSpeech =
    segments.length >= 3 || audio.speechActiveRatio >= 0.42;

  if (gameplay.staticRatio >= 0.7 && hasRichSpeech) {
    return 'talking_stream';
  }
  if (hasRichSpeech && gameplay.avgMotionScore < 34) {
    return 'react_stream';
  }
  return 'gameplay_with_facecam';
}

export async function analyzeGamingContent(params: {
  projectId: string;
  mediaId: string;
  mediaPath: string;
  hasAudio: boolean;
  startTime: number;
  endTime: number;
  segments: TranscriptSegment[];
  useFacecamMode: GamingFacecamMode;
  srcWidth?: number;
  srcHeight?: number;
  forceRefresh?: boolean;
}): Promise<MultimodalGamingAnalysis> {
  const startKey = Math.round(params.startTime);
  const endKey = Math.round(params.endTime);
  const cacheRelPath = path.join(
    'gaming_analysis',
    params.projectId,
    `${params.mediaId}-${startKey}-${endKey}-${params.useFacecamMode}.json`
  );
  const cacheAbsPath = storage.getFilePath(cacheRelPath);

  if (!params.forceRefresh && storage.fileExists(cacheRelPath)) {
    try {
      const raw = await import('fs').then((fs) =>
        fs.promises.readFile(cacheAbsPath, 'utf-8')
      );
      const cached = JSON.parse(raw) as MultimodalGamingAnalysis;
      if (cached && cached.version === 2 && cached.audio?.events?.length) {
        return cached;
      }
    } catch {
      // Cache corrupted or stale; re-compute
    }
  }

  const durationSec = Math.max(2, params.endTime - params.startTime);

  // Run lightweight audio pass + single-pass streaming visual scan concurrently
  const [audio, visualScan]: [AudioEventTimeline, VisualScanSummary] =
    await Promise.all([
      detectAudioEvents(
        params.mediaPath,
        params.startTime,
        durationSec,
        params.hasAudio
      ),
      scanVideoVisualStream(params.mediaPath, params.startTime, durationSec),
    ]);

  const facecam = await detectFacecamRegion(
    params.mediaPath,
    params.startTime,
    durationSec,
    visualScan,
    params.useFacecamMode,
    params.srcWidth ?? 1920,
    params.srcHeight ?? 1080
  );

  const [gameplay, facialReactions] = [
    detectGameplayEvents(visualScan, facecam, durationSec),
    analyzeFacialReactions(visualScan, facecam, durationSec),
  ];

  const contentType = classifyGamingContentType(
    facecam,
    audio,
    gameplay,
    params.segments
  );

  const analysis: MultimodalGamingAnalysis = {
    version: 2,
    mediaId: params.mediaId,
    startTime: params.startTime,
    endTime: params.endTime,
    durationSec,
    contentType,
    facecam,
    audio,
    gameplay,
    facialReactions,
    createdAt: new Date().toISOString(),
  };

  await storage
    .saveBuffer(cacheRelPath, Buffer.from(JSON.stringify(analysis), 'utf-8'))
    .catch(() => undefined);

  return analysis;
}
