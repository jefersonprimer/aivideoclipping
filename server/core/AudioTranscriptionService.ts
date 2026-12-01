import { spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { extractAudio } from '../ffmpeg.ts';
import {
  localSpeakerProvider,
  localTranscriptionProvider,
  WorkerUnavailableError,
} from '../providers.ts';
import { db, storage } from '../storage.ts';
import type { Transcript, TranscriptSegment } from '../types.ts';

const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

export interface SecondAudioEvent {
  t: number;
  rmsDb: number;
  peakDb: number;
  voiceDb: number;
  spikeScore: number; // 0..100 sudden jump over local baseline
  screamBurst: boolean;
  laughterCadence: boolean;
  energyScore: number; // 0..100 normalized loudness
  isSilence: boolean;
}

export interface SilenceGap {
  start: number;
  end: number;
  duration: number;
}

export interface AudioEventTimeline {
  durationSec: number;
  baselineRmsDb: number;
  speechActiveRatio: number;
  events: SecondAudioEvent[];
  silenceGaps: SilenceGap[];
}

async function runAstatsPass(
  mediaPath: string,
  startTime: number,
  durationSec: number,
  extraFilter?: string
): Promise<Array<{ rms: number; peak: number }>> {
  return new Promise((resolve, reject) => {
    const filterPrefix = extraFilter ? `${extraFilter},` : '';
    const args = [
      '-v',
      'error',
      ...(startTime > 0 ? ['-ss', String(startTime)] : []),
      '-t',
      String(durationSec),
      '-i',
      mediaPath,
      '-vn',
      '-ac',
      '1',
      '-ar',
      '16000',
      '-af',
      `aresample=16000,${filterPrefix}asetnsamples=16000,astats=metadata=1:reset=1,ametadata=print:file=-`,
      '-f',
      'null',
      '-',
    ];

    const proc = spawn(FFMPEG_PATH, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let pending = '';
    const rows: Array<{ rms: number; peak: number }> = [];
    let currentRms: number | null = null;
    let errTail = '';

    proc.stdout.on('data', (chunk: Buffer) => {
      pending += chunk.toString('utf8');
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() ?? '';
      for (const line of lines) {
        const rmsMatch = line.match(/lavfi\.astats\.Overall\.RMS_level=([^\s]+)/);
        if (rmsMatch) {
          const val = Number(rmsMatch[1]);
          currentRms = Number.isFinite(val) ? Math.max(-90, Math.min(0, val)) : -90;
          continue;
        }
        const peakMatch = line.match(/lavfi\.astats\.Overall\.Peak_level=([^\s]+)/);
        if (peakMatch) {
          const val = Number(peakMatch[1]);
          const peak = Number.isFinite(val) ? Math.max(-90, Math.min(0, val)) : -90;
          rows.push({ rms: currentRms ?? -90, peak });
          currentRms = null;
        }
      }
    });

    proc.stderr.on('data', (chunk: Buffer) => {
      errTail = (errTail + chunk.toString('utf8')).slice(-1000);
    });

    proc.on('error', (err) => reject(err));
    proc.on('close', (code) => {
      if (currentRms !== null) {
        rows.push({ rms: currentRms, peak: currentRms });
      }
      if (code !== 0 && rows.length === 0) {
        reject(new Error(errTail || `FFmpeg astats saiu com código ${code}`));
        return;
      }
      resolve(rows);
    });
  });
}

export async function detectAudioEvents(
  mediaPath: string,
  startTime: number,
  durationSec: number,
  hasAudio: boolean
): Promise<AudioEventTimeline> {
  const safeDur = Math.max(1, Math.ceil(durationSec));
  if (!hasAudio) {
    return {
      durationSec,
      baselineRmsDb: -90,
      speechActiveRatio: 0,
      silenceGaps: [{ start: 0, end: durationSec, duration: durationSec }],
      events: Array.from({ length: safeDur }, (_, t) => ({
        t,
        rmsDb: -90,
        peakDb: -90,
        voiceDb: -90,
        spikeScore: 0,
        screamBurst: false,
        laughterCadence: false,
        energyScore: 0,
        isSilence: true,
      })),
    };
  }

  const [fullBand, voiceBand] = await Promise.all([
    runAstatsPass(mediaPath, startTime, durationSec),
    runAstatsPass(mediaPath, startTime, durationSec, 'highpass=f=280,lowpass=f=3400').catch(
      () => [] as Array<{ rms: number; peak: number }>
    ),
  ]);

  const len = Math.max(1, fullBand.length || safeDur);
  const rmsSorted = fullBand.map((r) => r.rms).sort((a, b) => a - b);
  const medianRms =
    rmsSorted.length > 0 ? rmsSorted[Math.floor(rmsSorted.length * 0.5)] : -35;
  const baselineRmsDb = Math.max(-65, Math.min(-12, medianRms));
  const silenceThresholdDb = Math.max(-54, baselineRmsDb - 10);

  let activeVoiceSeconds = 0;
  const events: SecondAudioEvent[] = [];
  const silenceGaps: SilenceGap[] = [];
  let silenceStart: number | null = null;

  for (let t = 0; t < len; t++) {
    const row = fullBand[t] ?? { rms: -90, peak: -90 };
    const voice = voiceBand[t] ?? row;

    const winStart = Math.max(0, t - 6);
    const prevSlice = fullBand.slice(winStart, t);
    const localAvg =
      prevSlice.length > 0
        ? prevSlice.reduce((sum, item) => sum + item.rms, 0) / prevSlice.length
        : baselineRmsDb;

    const deltaAboveLocal = Math.max(0, row.rms - localAvg);
    const deltaAboveMedian = Math.max(0, row.rms - baselineRmsDb);
    const crestDb = Math.max(0, row.peak - row.rms);

    const energyScore = Math.round(
      Math.max(0, Math.min(100, ((row.rms + 55) / 45) * 100))
    );
    const spikeScore = Math.round(
      Math.max(
        0,
        Math.min(100, deltaAboveLocal * 5.2 + deltaAboveMedian * 3.1 + Math.max(0, crestDb - 8) * 1.4)
      )
    );

    const voiceActive = voice.rms > Math.max(-46, baselineRmsDb - 4);
    if (voiceActive) activeVoiceSeconds++;

    const isSilence = row.rms < silenceThresholdDb && !voiceActive;
    if (isSilence) {
      if (silenceStart === null) silenceStart = t;
    } else if (silenceStart !== null) {
      const gapDur = t - silenceStart;
      if (gapDur >= 1.5) {
        silenceGaps.push({ start: silenceStart, end: t, duration: gapDur });
      }
      silenceStart = null;
    }

    const screamBurst =
      row.rms > baselineRmsDb + 7.5 &&
      voice.rms > -26 &&
      (row.peak > -6 || deltaAboveLocal > 6.5);

    const prevVoice = voiceBand[t - 1]?.rms ?? voice.rms;
    const nextVoice = voiceBand[t + 1]?.rms ?? voice.rms;
    const modulation = Math.abs(voice.rms - prevVoice) + Math.abs(nextVoice - voice.rms);
    const laughterCadence =
      voiceActive &&
      modulation >= 7 &&
      crestDb >= 9 &&
      voice.rms > baselineRmsDb + 2.5;

    events.push({
      t,
      rmsDb: Number(row.rms.toFixed(2)),
      peakDb: Number(row.peak.toFixed(2)),
      voiceDb: Number(voice.rms.toFixed(2)),
      spikeScore,
      screamBurst,
      laughterCadence,
      energyScore,
      isSilence,
    });
  }

  if (silenceStart !== null && len - silenceStart >= 1.5) {
    silenceGaps.push({
      start: silenceStart,
      end: len,
      duration: len - silenceStart,
    });
  }

  return {
    durationSec,
    baselineRmsDb: Number(baselineRmsDb.toFixed(2)),
    speechActiveRatio: Number((activeVoiceSeconds / len).toFixed(3)),
    events,
    silenceGaps,
  };
}

export function applySpeakerLabelsToSegments(
  segments: TranscriptSegment[],
  turns: Array<{ start: number; end: number; speaker: string }>
): void {
  for (const segment of segments) {
    const overlaps = turns
      .map((turn) => ({
        speaker: turn.speaker,
        overlap: Math.max(0, Math.min(segment.end, turn.end) - Math.max(segment.start, turn.start)),
      }))
      .filter((match) => match.overlap >= Math.min(0.12, (segment.end - segment.start) * 0.2))
      .sort((a, b) => b.overlap - a.overlap);
    if (!overlaps.length) continue;
    segment.speakers = [...new Set(overlaps.map((match) => match.speaker))];
    if (segment.speakers.length === 1) segment.speaker = segment.speakers[0];
    else delete segment.speaker;
  }
}

export async function transcribeMediaRangeWithCache(params: {
  projectId: string;
  mediaId: string;
  mediaPath: string;
  hasAudio: boolean;
  language: string;
  startTime: number;
  endTime: number;
  onStatus?: (progress: number, message: string) => void;
}): Promise<{
  transcript: Transcript | undefined;
  workerOffline: boolean;
  rangeAudioPath?: string;
}> {
  const { projectId, mediaId, mediaPath, hasAudio, language, startTime, endTime, onStatus } = params;
  const state = db.get();
  let transcript = state.transcripts.find(
    (t) => t.projectId === projectId && t.mediaId === mediaId
  );

  if (!hasAudio) {
    return { transcript, workerOffline: false };
  }

  const rangeAlreadyTranscribed = Boolean(
    transcript &&
      (!transcript.coverage ||
        transcript.coverage.some((range) => range.start <= startTime && range.end >= endTime))
  );

  if (rangeAlreadyTranscribed) {
    onStatus?.(45, 'Reutilizando transcrição em cache do vídeo...');
    return { transcript, workerOffline: false };
  }

  const durationSec = Math.max(2, endTime - startTime);
  onStatus?.(22, `Extraindo áudio do trecho ${startTime.toFixed(0)}s–${endTime.toFixed(0)}s...`);
  const rangeAudioPath = storage.getFilePath(
    path.join('audio', projectId, `.range-${crypto.randomUUID()}.mp3`)
  );

  let workerOffline = false;
  try {
    await extractAudio(mediaPath, rangeAudioPath, startTime, durationSec);
    onStatus?.(38, `Transcrevendo o trecho selecionado (${Math.round(durationSec)}s)...`);

    let localSegments: TranscriptSegment[] | null = null;
    try {
      localSegments = await localTranscriptionProvider.transcribe(
        rangeAudioPath,
        language || 'pt-BR',
        durationSec
      );
    } catch (error) {
      if (!(error instanceof WorkerUnavailableError)) {
        throw error;
      }
      workerOffline = true;
    }

    if (localSegments) {
      const segments = localSegments.map((segment) => ({
        ...segment,
        id: `seg-${crypto.randomUUID().slice(0, 8)}`,
        start: segment.start + startTime,
        end: segment.end + startTime,
        words: segment.words.map((word) => ({
          ...word,
          start: word.start + startTime,
          end: word.end + startTime,
        })),
      }));

      if (process.env.SPEAKER_DIARIZATION_ENABLED === 'true') {
        try {
          const localTurns = await localSpeakerProvider.diarize(rangeAudioPath);
          applySpeakerLabelsToSegments(
            segments,
            localTurns.map((turn) => ({
              ...turn,
              start: turn.start + startTime,
              end: turn.end + startTime,
            }))
          );
        } catch (error) {
          console.warn(
            'Diarização local ignorada:',
            error instanceof Error ? error.message : error
          );
        }
      }

      const keptSegments = (transcript?.segments ?? []).filter(
        (segment) => segment.end <= startTime || segment.start >= endTime
      );
      const coverage = [...(transcript?.coverage ?? []), { start: startTime, end: endTime }]
        .sort((a, b) => a.start - b.start)
        .reduce<Array<{ start: number; end: number }>>((merged, range) => {
          const last = merged[merged.length - 1];
          if (last && range.start <= last.end) last.end = Math.max(last.end, range.end);
          else merged.push({ ...range });
          return merged;
        }, []);

      const now = new Date().toISOString();
      transcript = {
        id: transcript?.id ?? `tr-${crypto.randomUUID().slice(0, 8)}`,
        projectId,
        mediaId,
        language: language || 'pt-BR',
        segments: [...keptSegments, ...segments].sort((a, b) => a.start - b.start),
        coverage,
        createdAt: transcript?.createdAt ?? now,
        updatedAt: now,
      };
      const existingIndex = state.transcripts.findIndex(
        (item) => item.projectId === projectId && item.mediaId === mediaId
      );
      if (existingIndex >= 0) state.transcripts[existingIndex] = transcript;
      else state.transcripts.push(transcript);
      const transcriptRelPath = path.join('transcripts', projectId, 'transcript.json');
      await storage.saveBuffer(
        transcriptRelPath,
        Buffer.from(JSON.stringify(transcript, null, 2), 'utf-8')
      );
      db.commit();
    }
  } finally {
    await fs.promises.unlink(rangeAudioPath).catch(() => undefined);
  }

  return { transcript, workerOffline };
}
