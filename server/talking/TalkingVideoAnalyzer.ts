import { spawn } from 'child_process';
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
import {
  understandLongVideoContent,
  type ContentUnderstandingResult,
} from '../longvideo/ContentUnderstandingService.ts';
import {
  detectHooksTimeline,
  type SecondHookSignal,
} from '../longvideo/HookDetectionService.ts';
import { storage } from '../storage.ts';
import type { TalkingVideoType, TranscriptSegment } from '../types.ts';

const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

export interface VideoVisualDiagnostics {
  avgLuma: number; // 0..255
  minLuma: number;
  maxLuma: number;
  lumaSpread: number;
  lowLight: boolean;
  overExposed: boolean;
  lowContrast: boolean;
}

export interface TalkingVideoAnalysis {
  version: 2;
  mediaId: string;
  startTime: number;
  endTime: number;
  durationSec: number;
  talkingType: TalkingVideoType;
  audio: AudioEventTimeline;
  scene: SceneTimeline;
  speakers: WindowSpeakerAnalysis;
  understanding: ContentUnderstandingResult;
  hooks: SecondHookSignal[];
  visualDiagnostics: VideoVisualDiagnostics;
  qualityDiagnostics: {
    audioBaselineDb: number;
    noisyAudio: boolean;
    speechRatio: number;
    avgLuma: number;
    lowLight: boolean;
    overExposed: boolean;
    lowContrast: boolean;
    cameraMotion: number;
  };
  createdAt: string;
}

async function probeVisualSignalStats(
  mediaPath: string,
  startTime: number,
  durationSec: number
): Promise<VideoVisualDiagnostics> {
  return new Promise((resolve) => {
    const args = [
      '-v',
      'error',
      ...(startTime > 0 ? ['-ss', String(startTime)] : []),
      '-t',
      String(Math.min(180, Math.max(1, durationSec))),
      '-i',
      mediaPath,
      '-an',
      '-vf',
      'fps=0.5,scale=160:-2,signalstats,metadata=print:file=-',
      '-f',
      'null',
      '-',
    ];
    const proc = spawn(FFMPEG_PATH, args, { stdio: ['ignore', 'pipe', 'ignore'] });
    let stdout = '';
    proc.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
      if (stdout.length > 200_000) stdout = stdout.slice(-100_000);
    });
    proc.on('error', () =>
      resolve({
        avgLuma: 118,
        minLuma: 18,
        maxLuma: 228,
        lumaSpread: 210,
        lowLight: false,
        overExposed: false,
        lowContrast: false,
      })
    );
    proc.on('close', () => {
      const avgs: number[] = [];
      const mins: number[] = [];
      const maxs: number[] = [];
      for (const line of stdout.split(/\r?\n/)) {
        const mAvg = line.match(/lavfi\.signalstats\.YAVG=([0-9.]+)/);
        if (mAvg) avgs.push(Number(mAvg[1]));
        const mMin = line.match(/lavfi\.signalstats\.YMIN=([0-9.]+)/);
        if (mMin) mins.push(Number(mMin[1]));
        const mMax = line.match(/lavfi\.signalstats\.YMAX=([0-9.]+)/);
        if (mMax) maxs.push(Number(mMax[1]));
      }
      if (!avgs.length) {
        resolve({
          avgLuma: 118,
          minLuma: 18,
          maxLuma: 228,
          lumaSpread: 210,
          lowLight: false,
          overExposed: false,
          lowContrast: false,
        });
        return;
      }
      const avgLuma = Math.round(avgs.reduce((a, b) => a + b, 0) / avgs.length);
      const minLuma = mins.length
        ? Math.round(mins.reduce((a, b) => a + b, 0) / mins.length)
        : 20;
      const maxLuma = maxs.length
        ? Math.round(maxs.reduce((a, b) => a + b, 0) / maxs.length)
        : 220;
      const lumaSpread = Math.max(0, maxLuma - minLuma);
      resolve({
        avgLuma,
        minLuma,
        maxLuma,
        lumaSpread,
        lowLight: avgLuma < 86,
        overExposed: avgLuma > 188,
        lowContrast: lumaSpread < 115,
      });
    });
  });
}

function classifyTalkingType(params: {
  understanding: ContentUnderstandingResult;
  speakers: WindowSpeakerAnalysis;
  segments: TranscriptSegment[];
  scene: SceneTimeline;
}): TalkingVideoType {
  const { understanding, speakers, segments, scene } = params;
  const textAll = segments.map((s) => s.text.toLowerCase()).join(' ');
  const multiSpeaker =
    speakers.estimatedSpeakerCount >= 2 || speakers.faces.length >= 2;

  if (speakers.hasCornerWebcamOverlay && scene.avgMotionScore >= 24) {
    return 'reaction';
  }
  if (
    understanding.contentType === 'interview' ||
    (multiSpeaker && understanding.questionDensity >= 0.14)
  ) {
    return 'interview';
  }
  if (understanding.contentType === 'podcast' || multiSpeaker) {
    return 'podcast';
  }
  if (
    understanding.contentType === 'educational' ||
    understanding.contentType === 'lecture' ||
    /\b(passo \d|dica|aprenda|tutorial|explicar|funciona|por exemplo)\b/i.test(textAll)
  ) {
    return 'educational';
  }
  if (
    understanding.contentType === 'opinion' ||
    /\b(na minha opinião|discordo|acho que|polêmica|absurdo|verdade)\b/i.test(textAll)
  ) {
    return 'commentary';
  }
  return 'talking_head';
}

export async function analyzeTalkingVideo(params: {
  projectId: string;
  mediaId: string;
  mediaPath: string;
  hasAudio: boolean;
  startTime: number;
  endTime: number;
  segments: TranscriptSegment[];
  forceRefresh?: boolean;
}): Promise<TalkingVideoAnalysis> {
  const startKey = Math.round(params.startTime);
  const endKey = Math.round(params.endTime);
  const segSig = params.segments.length;
  const cacheRelPath = path.join(
    'talking_analysis',
    params.projectId,
    `${params.mediaId}-${startKey}-${endKey}-s${segSig}.json`
  );
  const cacheAbsPath = storage.getFilePath(cacheRelPath);

  if (!params.forceRefresh && storage.fileExists(cacheRelPath)) {
    try {
      const raw = await fs.promises.readFile(cacheAbsPath, 'utf-8');
      const cached = JSON.parse(raw) as TalkingVideoAnalysis;
      if (cached?.version === 2 && cached.audio?.events?.length && cached.scene?.events?.length) {
        return cached;
      }
    } catch {
      // Cache stale
    }
  }

  const durationSec = Math.max(2, params.endTime - params.startTime);
  const [audio, visualScan, visualDiagnostics]: [
    AudioEventTimeline,
    VisualScanSummary,
    VideoVisualDiagnostics,
  ] = await Promise.all([
    detectAudioEvents(params.mediaPath, params.startTime, durationSec, params.hasAudio),
    scanVideoVisualStream(params.mediaPath, params.startTime, durationSec),
    probeVisualSignalStats(params.mediaPath, params.startTime, durationSec),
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

  const talkingType = classifyTalkingType({
    understanding,
    speakers,
    segments: params.segments,
    scene,
  });

  // Noisy audio heuristic: elevated floor RMS during silent moments or narrow dynamic range
  const quietEvents = audio.events.filter((e) => e.isSilence);
  const floorDb = quietEvents.length
    ? quietEvents.reduce((sum, e) => sum + e.rmsDb, 0) / quietEvents.length
    : audio.baselineRmsDb - 14;
  const noisyAudio = Boolean(
    params.hasAudio && (floorDb > -42 || audio.baselineRmsDb < -36)
  );

  const analysis: TalkingVideoAnalysis = {
    version: 2,
    mediaId: params.mediaId,
    startTime: params.startTime,
    endTime: params.endTime,
    durationSec,
    talkingType,
    audio,
    scene,
    speakers,
    understanding,
    hooks,
    visualDiagnostics,
    qualityDiagnostics: {
      audioBaselineDb: audio.baselineRmsDb,
      noisyAudio,
      speechRatio: audio.speechActiveRatio,
      avgLuma: visualDiagnostics.avgLuma,
      lowLight: visualDiagnostics.lowLight,
      overExposed: visualDiagnostics.overExposed,
      lowContrast: visualDiagnostics.lowContrast,
      cameraMotion: scene.avgMotionScore,
    },
    createdAt: new Date().toISOString(),
  };

  await storage
    .saveBuffer(cacheRelPath, Buffer.from(JSON.stringify(analysis), 'utf-8'))
    .catch(() => undefined);

  return analysis;
}
