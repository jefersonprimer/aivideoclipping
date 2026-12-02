import fs from 'fs';
import path from 'path';
import {
  detectAudioEvents,
  type AudioEventTimeline,
} from '../core/AudioTranscriptionService.ts';
import {
  buildSceneTimeline,
  scanVideoVisualStream,
  type SceneTimeline,
  type VisualScanSummary,
} from '../core/SceneDetectionService.ts';
import {
  detectSpeakersAndFacesForWindow,
  type WindowSpeakerAnalysis,
} from '../core/SpeakerDetectionService.ts';
import { storage } from '../storage.ts';
import type { TranscriptSegment } from '../types.ts';
import {
  understandLongVideoContent,
  type ContentUnderstandingResult,
} from './ContentUnderstandingService.ts';
import { detectHooksTimeline, type SecondHookSignal } from './HookDetectionService.ts';

export interface MultimodalLongVideoAnalysis {
  version: 2;
  mediaId: string;
  startTime: number;
  endTime: number;
  durationSec: number;
  audio: AudioEventTimeline;
  scene: SceneTimeline;
  speakers: WindowSpeakerAnalysis;
  understanding: ContentUnderstandingResult;
  hooks: SecondHookSignal[];
  createdAt: string;
}

export async function analyzeLongVideoContent(params: {
  projectId: string;
  mediaId: string;
  mediaPath: string;
  hasAudio: boolean;
  startTime: number;
  endTime: number;
  segments: TranscriptSegment[];
  forceRefresh?: boolean;
}): Promise<MultimodalLongVideoAnalysis> {
  const startKey = Math.round(params.startTime);
  const endKey = Math.round(params.endTime);
  const segSig = params.segments.length;
  const cacheRelPath = path.join(
    'longvideo_analysis',
    params.projectId,
    `${params.mediaId}-${startKey}-${endKey}-s${segSig}.json`
  );
  const cacheAbsPath = storage.getFilePath(cacheRelPath);

  if (!params.forceRefresh && storage.fileExists(cacheRelPath)) {
    try {
      const raw = await fs.promises.readFile(cacheAbsPath, 'utf-8');
      const cached = JSON.parse(raw) as MultimodalLongVideoAnalysis;
      if (
        cached &&
        cached.version === 2 &&
        cached.audio?.events?.length &&
        cached.scene?.events?.length &&
        cached.hooks?.length
      ) {
        return cached;
      }
    } catch {
      // Cache stale or corrupted; recompute
    }
  }

  const durationSec = Math.max(2, params.endTime - params.startTime);

  // Concurrent bounded O(1)-RAM audio & low-res visual stream passes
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

  const scene = buildSceneTimeline(visualScan, durationSec);

  const speakers = await detectSpeakersAndFacesForWindow({
    mediaPath: params.mediaPath,
    startTime: params.startTime,
    durationSec,
    visualScan,
    segments: params.segments,
  });

  const understanding = understandLongVideoContent({
    durationSec,
    segments: params.segments,
    audio,
    scene,
    speakers,
  });

  const hooks = detectHooksTimeline({
    durationSec,
    segments: params.segments,
    audio,
    scene,
  });

  const analysis: MultimodalLongVideoAnalysis = {
    version: 2,
    mediaId: params.mediaId,
    startTime: params.startTime,
    endTime: params.endTime,
    durationSec,
    audio,
    scene,
    speakers,
    understanding,
    hooks,
    createdAt: new Date().toISOString(),
  };

  await storage
    .saveBuffer(cacheRelPath, Buffer.from(JSON.stringify(analysis), 'utf-8'))
    .catch(() => undefined);

  return analysis;
}
