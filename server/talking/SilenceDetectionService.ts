import { spawn } from 'child_process';
import type { AudioEventTimeline } from '../core/AudioTranscriptionService.ts';
import type { SmartCutIntensity, TranscriptSegment } from '../types.ts';

const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

export interface DetectedSilenceCandidate {
  start: number; // clip-relative seconds
  end: number;
  duration: number;
  reason: string;
  protectedPause: boolean;
}

function runFfmpegSilenceDetect(
  mediaPath: string,
  startTime: number,
  durationSec: number,
  noiseDb: number,
  minDurSec: number
): Promise<Array<{ start: number; end: number; duration: number }>> {
  return new Promise((resolve) => {
    const args = [
      '-v',
      'info',
      ...(startTime > 0 ? ['-ss', String(startTime)] : []),
      '-t',
      String(Math.max(0.5, durationSec)),
      '-i',
      mediaPath,
      '-vn',
      '-af',
      `silencedetect=noise=${noiseDb}dB:d=${Math.max(0.18, minDurSec).toFixed(2)}`,
      '-f',
      'null',
      '-',
    ];

    const proc = spawn(FFMPEG_PATH, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
      if (stderr.length > 500_000) stderr = stderr.slice(-250_000);
    });
    proc.on('error', () => resolve([]));
    proc.on('close', () => {
      const results: Array<{ start: number; end: number; duration: number }> = [];
      let pendingStart: number | null = null;
      for (const line of stderr.split(/\r?\n/)) {
        const sMatch = line.match(/silence_start:\s*([0-9.]+)/);
        if (sMatch) {
          pendingStart = Number(sMatch[1]);
          continue;
        }
        const eMatch = line.match(/silence_end:\s*([0-9.]+)\s*\|\s*silence_duration:\s*([0-9.]+)/);
        if (eMatch) {
          const end = Number(eMatch[1]);
          const dur = Number(eMatch[2]);
          const start = pendingStart !== null ? pendingStart : Math.max(0, end - dur);
          if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
            results.push({ start, end, duration: Number((end - start).toFixed(3)) });
          }
          pendingStart = null;
        }
      }
      if (pendingStart !== null && durationSec - pendingStart >= minDurSec) {
        results.push({
          start: pendingStart,
          end: durationSec,
          duration: Number((durationSec - pendingStart).toFixed(3)),
        });
      }
      resolve(results);
    });
  });
}

export function resolveEffectiveMinSilenceSec(
  mode: SmartCutIntensity,
  configuredMinSec: number
): number {
  const safeConfigured = Math.max(0.25, Math.min(2.5, configuredMinSec || 0.55));
  switch (mode) {
    case 'light':
      return Math.max(0.85, safeConfigured + 0.25);
    case 'aggressive':
      return Math.min(0.4, safeConfigured);
    case 'manual':
      return safeConfigured;
    case 'balanced':
    default:
      return safeConfigured;
  }
}

/**
 * Detects silences & pause candidates in a clip window [clipStart, clipEnd].
 * Protects natural breath gaps, sentence boundaries, and dramatic/emotional pauses
 * right before high-energy peaks or questions/exclamations.
 */
export async function detectSilencesForClip(params: {
  mediaPath: string;
  hasAudio: boolean;
  clipStart: number;
  clipEnd: number;
  baselineRmsDb?: number;
  audio?: AudioEventTimeline;
  segments: TranscriptSegment[];
  mode: SmartCutIntensity;
  minSilenceSec: number;
}): Promise<DetectedSilenceCandidate[]> {
  const {
    mediaPath,
    hasAudio,
    clipStart,
    clipEnd,
    baselineRmsDb = -26,
    audio,
    segments,
    mode,
    minSilenceSec,
  } = params;
  const duration = Math.max(0.5, clipEnd - clipStart);
  if (!hasAudio) return [];

  const effectiveMin = resolveEffectiveMinSilenceSec(mode, minSilenceSec);
  // Keep adaptive threshold relative to recording loudness, clamped safely
  const noiseThresholdDb = Math.round(Math.max(-46, Math.min(-24, baselineRmsDb - 11)));
  const ffmpegRaw = await runFfmpegSilenceDetect(
    mediaPath,
    clipStart,
    duration,
    noiseThresholdDb,
    Math.max(0.22, effectiveMin * 0.7)
  );

  // Collect speech word intervals relative to clipStart so we never cut over active speech
  const wordIntervals: Array<{ start: number; end: number; text: string }> = [];
  for (const seg of segments) {
    if (seg.end <= clipStart || seg.start >= clipEnd) continue;
    if (seg.words?.length) {
      for (const w of seg.words) {
        const s = Math.max(0, w.start - clipStart);
        const e = Math.min(duration, w.end - clipStart);
        if (e > s) wordIntervals.push({ start: s, end: e, text: w.word });
      }
    } else {
      const s = Math.max(0, seg.start - clipStart);
      const e = Math.min(duration, seg.end - clipStart);
      if (e > s) wordIntervals.push({ start: s, end: e, text: seg.text });
    }
  }
  wordIntervals.sort((a, b) => a.start - b.start);

  // Merge FFmpeg silence intervals with transcript word gaps when transcript is dense
  const mergedRaw: Array<{ start: number; end: number }> = ffmpegRaw.map((item) => ({
    start: Math.max(0, item.start),
    end: Math.min(duration, item.end),
  }));

  for (let i = 0; i < wordIntervals.length - 1; i++) {
    const gapStart = wordIntervals[i].end + 0.06;
    const gapEnd = wordIntervals[i + 1].start - 0.06;
    if (gapEnd - gapStart >= effectiveMin) {
      mergedRaw.push({ start: gapStart, end: gapEnd });
    }
  }

  mergedRaw.sort((a, b) => a.start - b.start);
  const consolidated: Array<{ start: number; end: number }> = [];
  for (const interval of mergedRaw) {
    const last = consolidated[consolidated.length - 1];
    if (last && interval.start <= last.end + 0.08) {
      last.end = Math.max(last.end, interval.end);
    } else {
      consolidated.push({ ...interval });
    }
  }

  const paddingKeep = mode === 'aggressive' ? 0.07 : 0.11;
  const candidates: DetectedSilenceCandidate[] = [];

  for (const raw of consolidated) {
    // Trim margins around speech so breaths/consonants are preserved smoothly
    const cutStart = Number((raw.start + paddingKeep).toFixed(3));
    const cutEnd = Number((raw.end - paddingKeep).toFixed(3));
    const cutDur = Number((cutEnd - cutStart).toFixed(3));
    if (cutDur < Math.max(0.18, effectiveMin - paddingKeep * 1.5)) continue;

    // Never overlap any transcribed word
    const overlapsWord = wordIntervals.some(
      (w) => cutStart < w.end - 0.02 && cutEnd > w.start + 0.02
    );
    if (overlapsWord) continue;

    // Check emotional / dramatic pause protection:
    // Short pause (< 1.15s) right before an exclamation, question, or acoustic spike
    const nextSeg = segments.find((s) => s.start - clipStart >= cutEnd - 0.15);
    const nextAudioSec = audio?.events[Math.min((audio?.events.length ?? 1) - 1, Math.ceil(cutEnd))];
    const dramaticCue =
      cutDur < 1.15 &&
      mode !== 'aggressive' &&
      ((nextSeg && /[?!]/.test(nextSeg.text)) ||
        (nextAudioSec && (nextAudioSec.spikeScore >= 42 || nextAudioSec.screamBurst)));

    const naturalSentencePause = cutDur < effectiveMin;
    const protectedPause = Boolean(dramaticCue || naturalSentencePause);

    candidates.push({
      start: cutStart,
      end: cutEnd,
      duration: cutDur,
      protectedPause,
      reason: dramaticCue
        ? `Pausa dramática preservada (${cutDur.toFixed(2)}s)`
        : naturalSentencePause
          ? `Pausa natural entre frases (${cutDur.toFixed(2)}s)`
          : `Silêncio prolongado (${cutDur.toFixed(2)}s)`,
    });
  }

  return candidates;
}
