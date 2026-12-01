import crypto from 'crypto';
import type { AudioEventTimeline } from '../core/AudioTranscriptionService.ts';
import {
  detectSilencesForClip,
  type DetectedSilenceCandidate,
} from '../talking/SilenceDetectionService.ts';
import type {
  SmartCutIntensity,
  SpeechCleanupChange,
  SpeechCleanupPauseMode,
  TranscriptSegment,
} from '../types.ts';

function isOverlappingSpeechWindow(
  relStart: number,
  relEnd: number,
  clipStart: number,
  segments: TranscriptSegment[]
): boolean {
  const absStart = clipStart + relStart;
  const absEnd = clipStart + relEnd;
  const activeSpeakers = new Set<string>();
  for (const seg of segments) {
    if (seg.end <= absStart - 0.12 || seg.start >= absEnd + 0.12) continue;
    if (seg.speakers && seg.speakers.length > 1) return true;
    if (seg.speaker) activeSpeakers.add(seg.speaker);
  }
  return activeSpeakers.size > 1;
}

function resolvePauseThreshold(mode: SpeechCleanupPauseMode, minSilenceSec: number): number {
  const safeMin = Math.max(0.25, Math.min(2.5, minSilenceSec || 0.55));
  switch (mode) {
    case 'light':
      return Math.max(0.95, safeMin + 0.35);
    case 'aggressive':
      return Math.min(0.38, safeMin);
    case 'balanced':
      return safeMin;
    case 'off':
    default:
      return 999;
  }
}

export async function detectPausesForSpeechCleanup(params: {
  mediaPath: string;
  hasAudio: boolean;
  clipStart: number;
  clipEnd: number;
  baselineRmsDb?: number;
  audio?: AudioEventTimeline;
  segments: TranscriptSegment[];
  pauseMode: SpeechCleanupPauseMode;
  minSilenceSec: number;
  noisyAudio?: boolean;
}): Promise<{
  changes: SpeechCleanupChange[];
  overlapProtectedCount: number;
  preservedCount: number;
  rawSilences: DetectedSilenceCandidate[];
}> {
  const {
    mediaPath,
    hasAudio,
    clipStart,
    clipEnd,
    baselineRmsDb = -26,
    audio,
    segments,
    pauseMode,
    minSilenceSec,
    noisyAudio = false,
  } = params;

  if (pauseMode === 'off' || !hasAudio) {
    return {
      changes: [],
      overlapProtectedCount: 0,
      preservedCount: 0,
      rawSilences: [],
    };
  }

  const mappedMode: SmartCutIntensity =
    pauseMode === 'light'
      ? 'light'
      : pauseMode === 'aggressive'
        ? 'aggressive'
        : 'balanced';

  const effectiveMin = resolvePauseThreshold(pauseMode, minSilenceSec);
  // In noisy recordings, adjust baseline slightly higher so background hiss isn't treated as speech
  const adjustedBaseline = noisyAudio ? Math.max(-24, baselineRmsDb + 3) : baselineRmsDb;

  const rawSilences = await detectSilencesForClip({
    mediaPath,
    hasAudio,
    clipStart,
    clipEnd,
    baselineRmsDb: adjustedBaseline,
    audio,
    segments,
    mode: mappedMode,
    minSilenceSec: effectiveMin,
  });

  const changes: SpeechCleanupChange[] = [];
  let overlapProtectedCount = 0;
  let preservedCount = 0;

  // Keep a small natural breath/cadence window instead of slamming phrases unnaturally
  const targetRetainedPause =
    pauseMode === 'light' ? 0.24 : pauseMode === 'balanced' ? 0.14 : 0.05;

  for (const cand of rawSilences) {
    const overlapsMultiSpeaker = isOverlappingSpeechWindow(
      cand.start,
      cand.end,
      clipStart,
      segments
    );

    if (overlapsMultiSpeaker) {
      overlapProtectedCount++;
      preservedCount++;
      changes.push({
        id: `sc-pause-${crypto.randomUUID().slice(0, 6)}`,
        type: 'pause',
        subType: 'overlapping_speech_protected',
        originalStartSec: cand.start,
        originalEndSec: cand.end,
        durationSec: cand.duration,
        originalText: `[pausa ${cand.duration.toFixed(2)}s]`,
        resultingText: `[pausa preservada ${cand.duration.toFixed(2)}s]`,
        reason: 'Pausa preservada durante troca ou sobreposição de falantes',
        confidence: 0.95,
        status: 'rejected',
        needsUserApproval: false,
        protectedReason: 'Fala simultânea ou transição multi-falante',
      });
      continue;
    }

    if (cand.protectedPause) {
      preservedCount++;
      changes.push({
        id: `sc-pause-${crypto.randomUUID().slice(0, 6)}`,
        type: 'pause',
        subType: 'dramatic_or_natural_pause',
        originalStartSec: cand.start,
        originalEndSec: cand.end,
        durationSec: cand.duration,
        originalText: `[pausa ${cand.duration.toFixed(2)}s]`,
        resultingText: `[pausa preservada ${cand.duration.toFixed(2)}s]`,
        reason: cand.reason,
        confidence: 0.9,
        status: 'rejected',
        needsUserApproval: false,
        protectedReason: cand.reason,
      });
      continue;
    }

    // Leave natural breathing margin inside longer silences
    const trimEnd = Number(Math.max(cand.start, cand.end - targetRetainedPause).toFixed(3));
    const cutDuration = Number((trimEnd - cand.start).toFixed(3));
    if (cutDuration < 0.18) {
      preservedCount++;
      continue;
    }

    const resultingPause = Math.max(0, Number((cand.duration - cutDuration).toFixed(2)));
    changes.push({
      id: `sc-pause-${crypto.randomUUID().slice(0, 6)}`,
      type: 'pause',
      subType: pauseMode === 'light' ? 'long_silence' : 'silence_shorten',
      originalStartSec: cand.start,
      originalEndSec: trimEnd,
      durationSec: cutDuration,
      originalText: `[silêncio ${cand.duration.toFixed(2)}s]`,
      resultingText:
        resultingPause > 0.04 ? `[pausa natural ${resultingPause.toFixed(2)}s]` : '[removido]',
      reason:
        resultingPause > 0.04
          ? `Silêncio longo reduzido de ${cand.duration.toFixed(2)}s para ${resultingPause.toFixed(2)}s`
          : `Silêncio excessivo removido (${cutDuration.toFixed(2)}s)`,
      confidence: 0.92,
      status: 'approved',
      needsUserApproval: false,
    });
  }

  return {
    changes,
    overlapProtectedCount,
    preservedCount,
    rawSilences,
  };
}
