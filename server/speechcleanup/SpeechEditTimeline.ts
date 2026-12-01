import {
  getKeptIntervals,
  mapSourceTimeToEditedTime,
  remapSegmentsAfterCuts,
} from '../talking/SmartCutEngine.ts';
import type {
  SpeechCleanupChange,
  SpeechCleanupConfig,
  SpeechCleanupStats,
  SpeechKeptInterval,
  TalkingCutSegment,
  TranscriptSegment,
} from '../types.ts';

function changesToCutSegments(changes: SpeechCleanupChange[]): TalkingCutSegment[] {
  return changes.map((c) => ({
    id: c.id,
    start: c.originalStartSec,
    end: c.originalEndSec,
    kind:
      c.type === 'pause'
        ? 'silence'
        : c.type === 'bad_take'
          ? 'repetition'
          : 'filler',
    reason: c.reason,
    approved: c.status === 'approved',
  }));
}

export function buildSpeechKeptIntervals(
  changes: SpeechCleanupChange[],
  clipDurationSec: number
): SpeechKeptInterval[] {
  const safeDur = Math.max(0.5, clipDurationSec);
  const cutSegs = changesToCutSegments(changes);
  return getKeptIntervals(cutSegs, safeDur);
}

export function computeSpeechCleanupStats(params: {
  changes: SpeechCleanupChange[];
  keptIntervals: SpeechKeptInterval[];
  clipDurationSec: number;
  overlapProtectedCount?: number;
  noisyAudioDetected?: boolean;
  audioBaselineDb?: number;
}): SpeechCleanupStats {
  const {
    changes,
    keptIntervals,
    clipDurationSec,
    overlapProtectedCount = 0,
    noisyAudioDetected = false,
    audioBaselineDb,
  } = params;

  const totalOriginalSec = Number(Math.max(0.5, clipDurationSec).toFixed(2));
  const totalCleanedSec = keptIntervals.length
    ? Number(keptIntervals[keptIntervals.length - 1].editedEnd.toFixed(2))
    : totalOriginalSec;
  const savedSec = Number(Math.max(0, totalOriginalSec - totalCleanedSec).toFixed(2));

  let removedPausesCount = 0;
  let removedFillersCount = 0;
  let removedBadTakesCount = 0;
  let pendingApprovalCount = 0;
  let preservedCount = 0;

  for (const c of changes) {
    if (c.status === 'approved') {
      if (c.type === 'pause') removedPausesCount++;
      else if (c.type === 'filler') removedFillersCount++;
      else if (c.type === 'bad_take') removedBadTakesCount++;
    } else if (c.status === 'pending') {
      pendingApprovalCount++;
    } else {
      preservedCount++;
    }
  }

  return {
    totalOriginalSec,
    totalCleanedSec,
    savedSec,
    removedPausesCount,
    removedFillersCount,
    removedBadTakesCount,
    pendingApprovalCount,
    preservedCount,
    overlapProtectedCount,
    noisyAudioDetected,
    audioBaselineDb,
  };
}

export function remapTranscriptWithSpeechCleanup(params: {
  segments: TranscriptSegment[];
  clipStart: number;
  clipEnd: number;
  speechCleanup?: SpeechCleanupConfig;
}): {
  segments: TranscriptSegment[];
  keptIntervals: SpeechKeptInterval[];
  editedDuration: number;
} {
  const { segments, clipStart, clipEnd, speechCleanup } = params;
  const clipDur = Math.max(0.5, clipEnd - clipStart);

  if (!speechCleanup?.enabled || !speechCleanup.changes.some((c) => c.status === 'approved')) {
    const fallbackKept: SpeechKeptInterval[] = [
      { sourceStart: 0, sourceEnd: clipDur, editedStart: 0, editedEnd: clipDur },
    ];
    return {
      segments,
      keptIntervals: fallbackKept,
      editedDuration: clipDur,
    };
  }

  const keptIntervals = buildSpeechKeptIntervals(speechCleanup.changes, clipDur);
  const { segments: remapped, editedDuration } = remapSegmentsAfterCuts(
    segments,
    clipStart,
    clipEnd,
    keptIntervals
  );

  // Convert back to clipStart-relative ASS input coordinates [clipStart + editedStart, clipStart + editedEnd]
  // because generateAssContent subtracts clipStart internally.
  const shiftedBack = remapped.map((seg) => ({
    ...seg,
    start: clipStart + seg.start,
    end: clipStart + seg.end,
    words: seg.words.map((w) => ({
      ...w,
      start: clipStart + w.start,
      end: clipStart + w.end,
    })),
  }));

  return {
    segments: shiftedBack,
    keptIntervals,
    editedDuration,
  };
}

export { mapSourceTimeToEditedTime };
