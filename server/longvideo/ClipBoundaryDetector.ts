import type {
  LongVideoDurationPreset,
  LongVideoMomentCategory,
  TranscriptSegment,
} from '../types.ts';
import { selectBestHookInsideWindow } from './HookDetectionService.ts';
import type { MultimodalLongVideoAnalysis } from './LongVideoAnalyzer.ts';
import type { RankedLongVideoSecond } from './MomentRankingService.ts';

export interface SelectedLongVideoClip {
  start: number;
  end: number;
  peakTime: number;
  hookTime: number;
  category: LongVideoMomentCategory;
  viralityScore: number;
  viralityTier: 'excelente' | 'alto' | 'bom' | 'moderado';
  hookScore: number;
  audioPeakDb: number;
  visualMotionScore: number;
  signalsSummary: string[];
  excerpt: string;
}

export function resolveLongVideoDurationWindow(
  preset: LongVideoDurationPreset,
  fallbackMin: number,
  fallbackMax: number
): { minSec: number; maxSec: number; isAuto: boolean } {
  switch (preset) {
    case '15-30':
      return { minSec: 15, maxSec: 30, isAuto: false };
    case '30-45':
      return { minSec: 30, maxSec: 45, isAuto: false };
    case '45-60':
      return { minSec: 45, maxSec: 60, isAuto: false };
    case '60-90':
      return { minSec: 60, maxSec: 90, isAuto: false };
    case '90-180':
      return { minSec: 90, maxSec: 180, isAuto: false };
    case 'auto':
    default:
      return {
        minSec: Math.max(15, Math.min(45, fallbackMin || 18)),
        maxSec: Math.max(45, Math.min(180, fallbackMax || 90)),
        isAuto: true,
      };
  }
}

export function getLongVideoViralityTier(
  score: number
): 'excelente' | 'alto' | 'bom' | 'moderado' {
  if (score >= 90) return 'excelente';
  if (score >= 75) return 'alto';
  if (score >= 60) return 'bom';
  return 'moderado';
}

function snapStartToSpeechBoundary(
  targetStart: number,
  segments: TranscriptSegment[],
  minBound: number
): number {
  if (!segments.length) return targetStart;
  const overlapping = segments.find(
    (s) => s.start < targetStart && s.end > targetStart + 0.35
  );
  if (!overlapping) return targetStart;

  // Prefer snapping to the nearest word start or full sentence onset so words are never clipped mid-syllable
  if (targetStart - overlapping.start <= 5.0 && overlapping.start >= minBound) {
    return overlapping.start;
  }
  const wordSnap = overlapping.words.find((w) => w.start >= targetStart - 0.5);
  if (wordSnap && wordSnap.start >= minBound) {
    return wordSnap.start;
  }
  return Math.max(minBound, overlapping.end);
}

function snapEndToSpeechBoundary(
  targetEnd: number,
  segments: TranscriptSegment[],
  maxBound: number
): number {
  if (!segments.length) return targetEnd;
  const overlapping = segments.find(
    (s) => s.start < targetEnd - 0.35 && s.end > targetEnd
  );
  if (!overlapping) return targetEnd;

  // Allow completing sentence up to 6s cleanly without abrupt cutoff
  if (overlapping.end - targetEnd <= 6.0 && overlapping.end <= maxBound) {
    return overlapping.end;
  }
  const lastWord = [...overlapping.words].reverse().find((w) => w.end <= targetEnd + 0.6);
  if (lastWord && lastWord.end <= maxBound) {
    return lastWord.end;
  }
  return targetEnd;
}

function trimDeadEdgePauses(
  start: number,
  end: number,
  analysis: MultimodalLongVideoAnalysis,
  minLength: number
): { start: number; end: number } {
  let s = start;
  let e = end;
  for (const gap of analysis.audio.silenceGaps) {
    if (gap.duration < 1.8) continue;
    // Trim leading dead pause while preserving minimum length
    if (gap.start <= s + 0.5 && gap.end > s + 1.0 && e - gap.end >= minLength) {
      s = Math.max(s, gap.end - 0.35);
    }
    // Trim trailing dead pause while preserving minimum length
    if (gap.end >= e - 0.5 && gap.start < e - 1.0 && gap.start - s >= minLength) {
      e = Math.min(e, gap.start + 0.45);
    }
  }
  return { start: s, end: e };
}

/**
 * Generates chronological, context-preserving clip boundaries adapted to the requested duration preset
 * or Auto mode (which follows complete stories, topic boundaries, and natural endings).
 */
export function generateLongVideoClipBoundaries(
  analysis: MultimodalLongVideoAnalysis,
  rankedSeconds: RankedLongVideoSecond[],
  segments: TranscriptSegment[],
  options: {
    targetClips: number;
    durationPreset: LongVideoDurationPreset;
    minDurationSec: number;
    maxDurationSec: number;
    intensity: 'low' | 'medium' | 'high';
  }
): SelectedLongVideoClip[] {
  const totalDur = Math.max(2, analysis.durationSec);
  const { minSec, maxSec, isAuto } = resolveLongVideoDurationWindow(
    options.durationPreset,
    options.minDurationSec,
    options.maxDurationSec
  );

  const effectiveMin = Math.min(totalDur, minSec);
  const effectiveMax = Math.max(effectiveMin, Math.min(totalDur, maxSec));

  if (totalDur <= effectiveMin + 1 || rankedSeconds.length === 0) {
    const top = [...rankedSeconds].sort((a, b) => b.viralityScore - a.viralityScore)[0];
    const score = top?.viralityScore ?? 68;
    const hookSig = selectBestHookInsideWindow(analysis.hooks, 0, totalDur);
    return [
      {
        start: 0,
        end: Number(totalDur.toFixed(2)),
        peakTime: top?.t ?? Number((totalDur / 2).toFixed(2)),
        hookTime: hookSig?.t ?? 0,
        category: top?.category ?? 'interesting',
        viralityScore: score,
        viralityTier: getLongVideoViralityTier(score),
        hookScore: hookSig?.hookScore ?? top?.hookScore ?? 60,
        audioPeakDb: top?.audioPeakDb ?? analysis.audio.baselineRmsDb,
        visualMotionScore: top?.visualMotionScore ?? analysis.scene.avgMotionScore,
        signalsSummary: top?.signalsSummary.length
          ? top.signalsSummary
          : ['trecho completo selecionado automaticamente'],
        excerpt: segments.map((s) => s.text).join(' ').trim(),
      },
    ];
  }

  // Smooth ranked score with 3s window to pick coherent high-value centers
  const smoothed = rankedSeconds.map((item, idx) => {
    const slice = rankedSeconds.slice(
      Math.max(0, idx - 1),
      Math.min(rankedSeconds.length, idx + 2)
    );
    const avg = slice.reduce((acc, s) => acc + s.relevanceScore, 0) / slice.length;
    return { item, smoothedScore: avg };
  });

  const sortedPeaks = [...smoothed].sort((a, b) => b.smoothedScore - a.smoothedScore);
  const minThreshold =
    options.intensity === 'low' ? 42 : options.intensity === 'high' ? 16 : 26;

  const topicBounds = analysis.understanding.topicBoundaries;
  const chosen: SelectedLongVideoClip[] = [];

  for (const cand of sortedPeaks) {
    if (chosen.length >= options.targetClips) break;
    if (cand.smoothedScore < minThreshold && chosen.length > 0) continue;

    const peakT = cand.item.t;

    // 1. Chronological setup start: find the strongest hook near or leading into the peak,
    // or align with the nearest preceding topic/sentence onset within reasonable buildup.
    const prevTopic = [...topicBounds].reverse().find((b) => b <= peakT && peakT - b <= effectiveMax * 0.45);
    const hookInPreWindow = selectBestHookInsideWindow(
      analysis.hooks,
      Math.max(0, peakT - effectiveMax * 0.45),
      peakT + 4
    );

    let start = Math.max(0, peakT - Math.min(18, effectiveMax * 0.3));
    if (hookInPreWindow && hookInPreWindow.hookScore >= 32) {
      // Preserve minimal 2s chronological lead-in so hook context makes sense
      start = Math.max(0, hookInPreWindow.t - 2);
    } else if (prevTopic !== undefined) {
      start = Math.max(0, prevTopic);
    } else {
      for (let t = peakT - 1; t >= Math.max(0, peakT - 20); t--) {
        if (rankedSeconds[t] && rankedSeconds[t].relevanceScore >= cand.item.relevanceScore * 0.5) {
          start = Math.max(0, t - 2);
        } else {
          break;
        }
      }
    }

    // 2. Chronological conclusion / reaction tail
    const nextTopic = topicBounds.find((b) => b > peakT + 6 && b - start <= effectiveMax);
    let end = Math.min(totalDur, peakT + Math.min(24, effectiveMax * 0.45));
    if (isAuto && nextTopic !== undefined && nextTopic - start >= effectiveMin) {
      end = nextTopic;
    } else {
      const expandLimit = isAuto ? Math.min(totalDur - 1, peakT + 48) : Math.min(totalDur - 1, peakT + 26);
      for (let t = peakT + 1; t <= expandLimit; t++) {
        const secRank = rankedSeconds[t];
        if (!secRank) break;
        if (
          secRank.relevanceScore >= cand.item.relevanceScore * 0.45 ||
          secRank.hookScore >= 25 ||
          analysis.audio.events[t]?.energyScore >= 36
        ) {
          end = Math.min(totalDur, t + 3);
        } else if (end - start >= effectiveMin) {
          break;
        }
      }
    }

    // Enforce duration window chronologically around peak/hook
    if (end - start < effectiveMin) {
      const needed = effectiveMin - (end - start);
      const addAfter = Math.min(totalDur - end, needed * 0.7);
      end = Math.min(totalDur, end + addAfter);
      const stillNeeded = effectiveMin - (end - start);
      if (stillNeeded > 0) {
        start = Math.max(0, start - stillNeeded);
      }
      if (end - start < effectiveMin) {
        end = Math.min(totalDur, start + effectiveMin);
      }
    }

    if (end - start > effectiveMax) {
      const anchor = hookInPreWindow && hookInPreWindow.hookScore >= 32
        ? Math.max(0, hookInPreWindow.t - 2)
        : Math.max(0, peakT - effectiveMax * 0.42);
      start = Math.max(0, Math.min(totalDur - effectiveMax, anchor));
      end = Math.min(totalDur, start + effectiveMax);
    }

    // Snap edges to complete sentences/words and trim dead silence
    start = snapStartToSpeechBoundary(start, segments, 0);
    end = snapEndToSpeechBoundary(end, segments, totalDur);
    ({ start, end } = trimDeadEdgePauses(start, end, analysis, Math.min(effectiveMin, 8)));

    if (end - start > effectiveMax) {
      end = snapEndToSpeechBoundary(start + effectiveMax, segments, Math.min(totalDur, start + effectiveMax));
      if (end - start > effectiveMax) {
        end = Math.min(totalDur, start + effectiveMax);
      }
    }
    if (end - start < effectiveMin && totalDur >= effectiveMin) {
      end = Math.min(totalDur, start + effectiveMin);
      if (end - start < effectiveMin) {
        start = Math.max(0, end - effectiveMin);
      }
    }

    start = Number(start.toFixed(2));
    end = Number(end.toFixed(2));
    if (end - start < 4) continue;

    // Deduplicate overlapping intervals (> 28% overlap)
    const overlapsExisting = chosen.some((existing) => {
      const inter = Math.max(0, Math.min(end, existing.end) - Math.max(start, existing.start));
      const shortest = Math.max(1, Math.min(end - start, existing.end - existing.start));
      return inter / shortest > 0.28 || Math.abs(peakT - existing.peakTime) < 6;
    });
    if (overlapsExisting) continue;

    const windowRanked = rankedSeconds.slice(
      Math.max(0, Math.floor(start)),
      Math.min(rankedSeconds.length, Math.ceil(end))
    );
    const peakAudioDb = windowRanked.length
      ? Math.max(...windowRanked.map((w) => w.audioPeakDb))
      : cand.item.audioPeakDb;
    const maxMotion = windowRanked.length
      ? Math.max(...windowRanked.map((w) => w.visualMotionScore))
      : cand.item.visualMotionScore;
    const bestHookInClip = selectBestHookInsideWindow(analysis.hooks, start, end);

    const excerpt = segments
      .filter((s) => s.end > start && s.start < end)
      .map((s) => s.text.trim())
      .filter(Boolean)
      .join(' ')
      .trim();

    chosen.push({
      start,
      end,
      peakTime: peakT,
      hookTime: bestHookInClip?.t ?? start,
      category: cand.item.category,
      viralityScore: cand.item.viralityScore,
      viralityTier: getLongVideoViralityTier(cand.item.viralityScore),
      hookScore: bestHookInClip?.hookScore ?? cand.item.hookScore,
      audioPeakDb: Number(peakAudioDb.toFixed(1)),
      visualMotionScore: Math.round(maxMotion),
      signalsSummary: cand.item.signalsSummary,
      excerpt,
    });
  }

  // Always guarantee at least 1 coherent clip if source >= 4s
  if (chosen.length === 0 && sortedPeaks[0]) {
    const top = sortedPeaks[0].item;
    const start = Number(
      Math.max(0, Math.min(totalDur - effectiveMin, top.t - effectiveMin * 0.4)).toFixed(2)
    );
    const end = Number(Math.min(totalDur, start + effectiveMin).toFixed(2));
    const bestHook = selectBestHookInsideWindow(analysis.hooks, start, end);
    const excerpt = segments
      .filter((s) => s.end > start && s.start < end)
      .map((s) => s.text.trim())
      .join(' ')
      .trim();

    chosen.push({
      start,
      end,
      peakTime: top.t,
      hookTime: bestHook?.t ?? start,
      category: top.category,
      viralityScore: top.viralityScore,
      viralityTier: getLongVideoViralityTier(top.viralityScore),
      hookScore: bestHook?.hookScore ?? top.hookScore,
      audioPeakDb: top.audioPeakDb,
      visualMotionScore: top.visualMotionScore,
      signalsSummary: top.signalsSummary,
      excerpt,
    });
  }

  return chosen.sort((a, b) => a.start - b.start);
}
