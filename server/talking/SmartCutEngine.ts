import crypto from 'crypto';
import type {
  SmartCutIntensity,
  TalkingCutSegment,
  TalkingFillerCandidate,
  TranscriptSegment,
} from '../types.ts';
import type { DetectedSilenceCandidate } from './SilenceDetectionService.ts';

export interface KeptIntervalMap {
  sourceStart: number;
  sourceEnd: number;
  editedStart: number;
  editedEnd: number;
}

/**
 * Builds the non-overlapping cut & keep timeline from silences and filler candidates.
 * Words are never sliced inside speech unless the user explicitly approves a filler cut.
 */
export function buildSmartCutTimeline(params: {
  clipDuration: number;
  mode: SmartCutIntensity;
  silences: DetectedSilenceCandidate[];
  fillers: TalkingFillerCandidate[];
  enableCuts: boolean;
  enableFillerRemoval: boolean;
}): {
  segments: TalkingCutSegment[];
  cutCount: number;
  savedSec: number;
} {
  const duration = Math.max(0.5, Number(params.clipDuration.toFixed(3)));
  const rawCuts: Array<{
    start: number;
    end: number;
    kind: 'silence' | 'filler' | 'repetition';
    reason: string;
    approved: boolean;
  }> = [];

  if (params.enableCuts) {
    for (const s of params.silences) {
      if (s.end - s.start < 0.16) continue;
      rawCuts.push({
        start: Math.max(0, s.start),
        end: Math.min(duration, s.end),
        kind: 'silence',
        reason: s.reason,
        approved: params.mode === 'manual' ? false : !s.protectedPause,
      });
    }
  }

  if (params.enableFillerRemoval) {
    for (const f of params.fillers) {
      if (f.end - f.start < 0.08) continue;
      const isRep = /repeti/i.test(f.reason);
      rawCuts.push({
        start: Math.max(0, f.start),
        end: Math.min(duration, f.end),
        kind: isRep ? 'repetition' : 'filler',
        reason: f.reason,
        approved: f.approved,
      });
    }
  }

  rawCuts.sort((a, b) => a.start - b.start);

  // Deduplicate overlapping cut suggestions while keeping independent review items
  const cleanedCuts: typeof rawCuts = [];
  for (const c of rawCuts) {
    const last = cleanedCuts[cleanedCuts.length - 1];
    if (last && c.start < last.end) {
      if (c.approved && !last.approved) {
        cleanedCuts[cleanedCuts.length - 1] = c;
      } else if (c.approved && last.approved) {
        last.end = Math.max(last.end, c.end);
      }
      continue;
    }
    cleanedCuts.push({ ...c });
  }

  const timeline: TalkingCutSegment[] = [];
  let cursor = 0;
  let cutCount = 0;
  let savedSec = 0;

  for (const c of cleanedCuts) {
    if (c.start > cursor + 0.04) {
      timeline.push({
        id: `seg-keep-${crypto.randomUUID().slice(0, 6)}`,
        start: Number(cursor.toFixed(3)),
        end: Number(c.start.toFixed(3)),
        kind: 'keep',
        reason: 'Fala principal',
        approved: false,
      });
    }
    const clampedStart = Math.max(cursor, c.start);
    const clampedEnd = Math.max(clampedStart, c.end);
    if (clampedEnd - clampedStart >= 0.08) {
      timeline.push({
        id: `seg-cut-${crypto.randomUUID().slice(0, 6)}`,
        start: Number(clampedStart.toFixed(3)),
        end: Number(clampedEnd.toFixed(3)),
        kind: c.kind,
        reason: c.reason,
        approved: c.approved,
      });
      if (c.approved) {
        cutCount++;
        savedSec += clampedEnd - clampedStart;
      }
      cursor = clampedEnd;
    }
  }

  if (duration > cursor + 0.04) {
    timeline.push({
      id: `seg-keep-${crypto.randomUUID().slice(0, 6)}`,
      start: Number(cursor.toFixed(3)),
      end: Number(duration.toFixed(3)),
      kind: 'keep',
      reason: 'Fala principal',
      approved: false,
    });
  }

  if (!timeline.length) {
    timeline.push({
      id: `seg-keep-${crypto.randomUUID().slice(0, 6)}`,
      start: 0,
      end: Number(duration.toFixed(3)),
      kind: 'keep',
      reason: 'Fala contínua preservada',
      approved: false,
    });
  }

  return {
    segments: timeline,
    cutCount,
    savedSec: Number(savedSec.toFixed(2)),
  };
}

/**
 * Recomputes cut metrics after user toggles approvals in the Clip Editor.
 */
export function recomputeSmartCutMetrics(segments: TalkingCutSegment[]): {
  cutCount: number;
  savedSec: number;
} {
  let cutCount = 0;
  let savedSec = 0;
  for (const s of segments) {
    if (s.kind !== 'keep' && s.approved) {
      cutCount++;
      savedSec += Math.max(0, s.end - s.start);
    }
  }
  return { cutCount, savedSec: Number(savedSec.toFixed(2)) };
}

/**
 * Resolves final kept intervals (contiguous output chunks in clip-relative source seconds)
 * merging unapproved cut segments back into kept playback.
 */
export function getKeptIntervals(
  segments: TalkingCutSegment[],
  clipDuration: number
): KeptIntervalMap[] {
  const safeDur = Math.max(0.5, clipDuration);
  const approvedCuts = segments
    .filter((s) => s.kind !== 'keep' && s.approved && s.end > s.start)
    .sort((a, b) => a.start - b.start);

  const rawKept: Array<{ start: number; end: number }> = [];
  let cursor = 0;
  for (const cut of approvedCuts) {
    const cs = Math.max(cursor, Math.min(safeDur, cut.start));
    const ce = Math.max(cs, Math.min(safeDur, cut.end));
    if (cs - cursor >= 0.08) {
      rawKept.push({ start: cursor, end: cs });
    }
    cursor = Math.max(cursor, ce);
  }
  if (safeDur - cursor >= 0.08) {
    rawKept.push({ start: cursor, end: safeDur });
  }

  if (!rawKept.length) {
    rawKept.push({ start: 0, end: safeDur });
  }

  let editedCursor = 0;
  return rawKept.map((item) => {
    const len = item.end - item.start;
    const mapped: KeptIntervalMap = {
      sourceStart: Number(item.start.toFixed(3)),
      sourceEnd: Number(item.end.toFixed(3)),
      editedStart: Number(editedCursor.toFixed(3)),
      editedEnd: Number((editedCursor + len).toFixed(3)),
    };
    editedCursor += len;
    return mapped;
  });
}

/**
 * Maps a timestamp relative to the unedited clip start into the edited post-cut timeline.
 */
export function mapSourceTimeToEditedTime(
  relSourceTime: number,
  kept: KeptIntervalMap[]
): number {
  if (!kept.length) return Math.max(0, relSourceTime);
  for (const interval of kept) {
    if (relSourceTime <= interval.sourceStart) {
      return interval.editedStart;
    }
    if (relSourceTime <= interval.sourceEnd) {
      return Number(
        (interval.editedStart + (relSourceTime - interval.sourceStart)).toFixed(3)
      );
    }
  }
  return kept[kept.length - 1].editedEnd;
}

/**
 * Remaps transcript segments from absolute source time into edited post-cut timeline [0..editedDur],
 * removing words that fall inside approved cuts so subtitles stay frame-accurate after Smart Cuts.
 */
export function remapSegmentsAfterCuts(
  segments: TranscriptSegment[],
  clipStart: number,
  clipEnd: number,
  kept: KeptIntervalMap[]
): { segments: TranscriptSegment[]; editedDuration: number } {
  const editedDuration = kept.length
    ? kept[kept.length - 1].editedEnd
    : Math.max(0.5, clipEnd - clipStart);

  const remapped: TranscriptSegment[] = [];
  for (const seg of segments) {
    if (seg.end <= clipStart || seg.start >= clipEnd) continue;
    const words =
      seg.words && seg.words.length > 0
        ? seg.words
        : seg.text
            .trim()
            .split(/\s+/)
            .filter(Boolean)
            .map((w, idx, arr) => {
              const span = (seg.end - seg.start) / Math.max(1, arr.length);
              return {
                word: w,
                start: seg.start + idx * span,
                end: seg.start + (idx + 1) * span,
              };
            });

    const keptWordEntries = words
      .map((w, origIdx) => {
        const relS = Math.max(0, w.start - clipStart);
        const relE = Math.min(clipEnd - clipStart, w.end - clipStart);
        const mid = (relS + relE) / 2;
        const insideKept = kept.some(
          (k) => mid >= k.sourceStart - 0.02 && mid <= k.sourceEnd + 0.02
        );
        if (!insideKept || relE <= relS) return null;
        const es = mapSourceTimeToEditedTime(relS, kept);
        const ee = Math.max(es + 0.05, mapSourceTimeToEditedTime(relE, kept));
        return { origIdx, word: { word: w.word, start: es, end: ee } };
      })
      .filter(
        (item): item is { origIdx: number; word: { word: string; start: number; end: number } } =>
          item !== null
      );

    if (!keptWordEntries.length) continue;

    const keptWords = keptWordEntries.map((item) => item.word);
    const origToNewIdx = new Map<number, number>();
    keptWordEntries.forEach((item, newIdx) => {
      origToNewIdx.set(item.origIdx, newIdx);
    });

    const remappedEmojis = Array.isArray(seg.emojis)
      ? seg.emojis
          .map((emo) => {
            let newWordIdx: number | undefined;
            if (emo.position === 'start') {
              newWordIdx = 0;
            } else if (emo.position === 'end') {
              newWordIdx = keptWords.length - 1;
            } else if (Number.isInteger(emo.wordIndex)) {
              const exact = origToNewIdx.get(Number(emo.wordIndex));
              if (exact !== undefined) {
                newWordIdx = exact;
              } else {
                // Find closest surviving word at or before the original word index
                const prevEntry = keptWordEntries
                  .filter((k) => k.origIdx <= Number(emo.wordIndex))
                  .pop();
                newWordIdx = prevEntry
                  ? origToNewIdx.get(prevEntry.origIdx)
                  : 0;
              }
            } else {
              newWordIdx = keptWords.length - 1;
            }

            const clampedIdx = Math.max(0, Math.min(keptWords.length - 1, newWordIdx ?? 0));
            const newTs =
              emo.position === 'start'
                ? keptWords[0].start
                : keptWords[clampedIdx].end;

            return {
              ...emo,
              wordIndex: clampedIdx,
              timestamp: Number(newTs.toFixed(3)),
            };
          })
          .filter((e) => Boolean(e.emoji))
      : undefined;

    remapped.push({
      ...seg,
      start: keptWords[0].start,
      end: keptWords[keptWords.length - 1].end,
      text: keptWords.map((w) => w.word).join(' '),
      words: keptWords,
      emojis: remappedEmojis && remappedEmojis.length > 0 ? remappedEmojis : undefined,
    });
  }

  return { segments: remapped, editedDuration };
}
