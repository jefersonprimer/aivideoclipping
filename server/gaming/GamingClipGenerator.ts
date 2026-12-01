import type {
  GamingDurationPreset,
  GamingMomentCategory,
  TranscriptSegment,
} from '../types.ts';
import type { MultimodalGamingAnalysis } from './GamingContentAnalyzer.ts';
import type { RankedSecondMoment } from './GamingMomentRanker.ts';

export interface SelectedGamingClip {
  start: number;
  end: number;
  peakTime: number;
  category: GamingMomentCategory;
  viralityScore: number;
  viralityTier: 'excelente' | 'alto' | 'bom' | 'moderado';
  audioPeakDb: number;
  visualMotionScore: number;
  facecamReactionScore: number;
  signalsSummary: string[];
  excerpt: string;
}

export function resolveDurationWindow(
  preset: GamingDurationPreset,
  fallbackMin: number,
  fallbackMax: number
): { minSec: number; maxSec: number } {
  switch (preset) {
    case '15-30':
      return { minSec: 15, maxSec: 30 };
    case '30-45':
      return { minSec: 30, maxSec: 45 };
    case '45-60':
      return { minSec: 45, maxSec: 60 };
    case '60-90':
      return { minSec: 60, maxSec: 90 };
    case 'auto':
    default:
      return {
        minSec: Math.max(12, Math.min(45, fallbackMin || 18)),
        maxSec: Math.max(25, Math.min(90, fallbackMax || 55)),
      };
  }
}

export function getViralityTier(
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
    (s) => s.start < targetStart && s.end > targetStart + 0.4
  );
  if (!overlapping) return targetStart;
  // Avoid cutting mid-sentence if start of sentence is within 4.5s
  if (targetStart - overlapping.start <= 4.5 && overlapping.start >= minBound) {
    return overlapping.start;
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
    (s) => s.start < targetEnd - 0.4 && s.end > targetEnd
  );
  if (!overlapping) return targetEnd;
  if (overlapping.end - targetEnd <= 5 && overlapping.end <= maxBound) {
    return overlapping.end;
  }
  return targetEnd;
}

export function generateGamingClipBoundaries(
  analysis: MultimodalGamingAnalysis,
  rankedSeconds: RankedSecondMoment[],
  segments: TranscriptSegment[],
  options: {
    targetClips: number;
    durationPreset: GamingDurationPreset;
    minDurationSec: number;
    maxDurationSec: number;
    intensity: 'low' | 'medium' | 'high';
  }
): SelectedGamingClip[] {
  const totalDur = Math.max(2, analysis.durationSec);
  const { minSec, maxSec } = resolveDurationWindow(
    options.durationPreset,
    options.minDurationSec,
    options.maxDurationSec
  );

  const effectiveMin = Math.min(totalDur, minSec);
  const effectiveMax = Math.max(effectiveMin, Math.min(totalDur, maxSec));

  if (totalDur <= effectiveMin + 1 || rankedSeconds.length === 0) {
    const top = [...rankedSeconds].sort((a, b) => b.viralityScore - a.viralityScore)[0];
    const score = top?.viralityScore ?? 68;
    return [
      {
        start: 0,
        end: Number(totalDur.toFixed(2)),
        peakTime: top?.t ?? Number((totalDur / 2).toFixed(2)),
        category: top?.category ?? 'epic',
        viralityScore: score,
        viralityTier: getViralityTier(score),
        audioPeakDb: top?.audioPeakDb ?? analysis.audio.baselineRmsDb,
        visualMotionScore: top?.visualMotionScore ?? analysis.gameplay.avgMotionScore,
        facecamReactionScore: top?.facecamReactionScore ?? 0,
        signalsSummary: top?.signalsSummary ?? ['trecho completo selecionado automaticamente'],
        excerpt: segments.map((s) => s.text).join(' ').trim(),
      },
    ];
  }

  // Smooth ranked score with 3s window to pick true climax centers rather than single ticks
  const smoothed = rankedSeconds.map((item, idx) => {
    const slice = rankedSeconds.slice(Math.max(0, idx - 1), Math.min(rankedSeconds.length, idx + 2));
    const avg = slice.reduce((acc, s) => acc + s.relevanceScore, 0) / slice.length;
    return { item, smoothedScore: avg };
  });

  const sortedPeaks = [...smoothed].sort((a, b) => b.smoothedScore - a.smoothedScore);

  const minThreshold =
    options.intensity === 'low' ? 42 : options.intensity === 'high' ? 18 : 28;

  const chosen: SelectedGamingClip[] = [];

  for (const cand of sortedPeaks) {
    if (chosen.length >= options.targetClips) break;
    if (cand.smoothedScore < minThreshold && chosen.length > 0) continue;

    const peakT = cand.item.t;

    // 1. Find onset of buildup before peak (walk backwards while signal stays elevated)
    let buildupStart = Math.max(0, peakT - 4);
    for (let t = peakT - 1; t >= Math.max(0, peakT - 18); t--) {
      if (rankedSeconds[t] && rankedSeconds[t].relevanceScore >= cand.item.relevanceScore * 0.55) {
        buildupStart = Math.max(0, t - 3);
      } else {
        break;
      }
    }

    // 2. Preserve post-event reaction tail
    let reactionEnd = Math.min(totalDur, peakT + 6);
    for (let t = peakT + 1; t <= Math.min(totalDur - 1, peakT + 18); t++) {
      if (
        rankedSeconds[t] &&
        (rankedSeconds[t].facecamReactionScore >= 30 ||
          rankedSeconds[t].audioPeakDb > analysis.audio.baselineRmsDb + 3)
      ) {
        reactionEnd = Math.min(totalDur, t + 3);
      } else {
        break;
      }
    }

    let start = buildupStart;
    let end = reactionEnd;

    // Enforce min/max duration symmetrically around the climax
    if (end - start < effectiveMin) {
      const needed = effectiveMin - (end - start);
      const addBefore = Math.min(start, needed * 0.45);
      start = Math.max(0, start - addBefore);
      end = Math.min(totalDur, start + effectiveMin);
      if (end - start < effectiveMin) {
        start = Math.max(0, end - effectiveMin);
      }
    }
    if (end - start > effectiveMax) {
      // Keep peak around 55% of clip so pre-context and post-reaction stay balanced
      start = Math.max(0, Math.min(totalDur - effectiveMax, peakT - effectiveMax * 0.55));
      end = Math.min(totalDur, start + effectiveMax);
    }

    // Snap boundaries to speech segment edges so we never cut abruptly mid-word
    start = snapStartToSpeechBoundary(start, segments, 0);
    end = snapEndToSpeechBoundary(end, segments, totalDur);
    if (end - start > effectiveMax) {
      end = Math.min(totalDur, start + effectiveMax);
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

    // Deduplication & overlap suppression (>28% overlap against already selected clips)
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
    const maxVisualMotion = windowRanked.length
      ? Math.max(...windowRanked.map((w) => w.visualMotionScore))
      : cand.item.visualMotionScore;
    const maxFaceReaction = windowRanked.length
      ? Math.max(...windowRanked.map((w) => w.facecamReactionScore))
      : cand.item.facecamReactionScore;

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
      category: cand.item.category,
      viralityScore: cand.item.viralityScore,
      viralityTier: getViralityTier(cand.item.viralityScore),
      audioPeakDb: Number(peakAudioDb.toFixed(1)),
      visualMotionScore: Math.round(maxVisualMotion),
      facecamReactionScore: Math.round(maxFaceReaction),
      signalsSummary: cand.item.signalsSummary,
      excerpt,
    });
  }

  // Always guarantee at least 1 clip if source >= 4s
  if (chosen.length === 0 && sortedPeaks[0]) {
    const top = sortedPeaks[0].item;
    const start = Number(Math.max(0, Math.min(totalDur - effectiveMin, top.t - effectiveMin * 0.45)).toFixed(2));
    const end = Number(Math.min(totalDur, start + effectiveMin).toFixed(2));
    const excerpt = segments
      .filter((s) => s.end > start && s.start < end)
      .map((s) => s.text.trim())
      .join(' ')
      .trim();
    chosen.push({
      start,
      end,
      peakTime: top.t,
      category: top.category,
      viralityScore: top.viralityScore,
      viralityTier: getViralityTier(top.viralityScore),
      audioPeakDb: top.audioPeakDb,
      visualMotionScore: top.visualMotionScore,
      facecamReactionScore: top.facecamReactionScore,
      signalsSummary: top.signalsSummary,
      excerpt,
    });
  }

  return chosen.sort((a, b) => a.start - b.start);
}
