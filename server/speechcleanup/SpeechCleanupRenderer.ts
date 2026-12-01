import type { SpeechCleanupConfig, SpeechKeptInterval } from '../types.ts';
import { buildSpeechKeptIntervals } from './SpeechEditTimeline.ts';

export function resolveEffectiveKeptIntervals(
  speechCleanup: SpeechCleanupConfig | undefined,
  clipDurationSec: number
): SpeechKeptInterval[] {
  const safeDur = Math.max(0.5, clipDurationSec);
  if (!speechCleanup?.enabled) {
    return [{ sourceStart: 0, sourceEnd: safeDur, editedStart: 0, editedEnd: safeDur }];
  }
  const hasApproved = speechCleanup.changes.some((c) => c.status === 'approved');
  if (!hasApproved) {
    return [{ sourceStart: 0, sourceEnd: safeDur, editedStart: 0, editedEnd: safeDur }];
  }
  return buildSpeechKeptIntervals(speechCleanup.changes, safeDur);
}

/**
 * Generates non-destructive FFmpeg video + audio trim/concat filter segments
 * with smooth audio crossfade/fade transitions so A/V remain 100% synchronized.
 */
export function buildNonDestructiveCutConcatFilters(params: {
  hasAudio: boolean;
  keptIntervals: SpeechKeptInterval[];
  softTransitions?: boolean;
  inVideoLabel?: string;
  outVideoLabel?: string;
  inAudioLabel?: string;
  outAudioLabel?: string;
}): {
  filters: string[];
  editedDurationSec: number;
  appliedCuts: boolean;
} {
  const {
    hasAudio,
    keptIntervals,
    softTransitions = true,
    inVideoLabel = '[0:v]',
    outVideoLabel = '[vsc_cut]',
    inAudioLabel = '[0:a]',
    outAudioLabel = '[asc_cut]',
  } = params;

  if (!keptIntervals.length) {
    return { filters: [], editedDurationSec: 0, appliedCuts: false };
  }

  const editedDurationSec = keptIntervals[keptIntervals.length - 1].editedEnd;

  if (keptIntervals.length === 1) {
    const k = keptIntervals[0];
    // Skip trim+concat completely when keeping virtually the whole clip untouched
    if (k.sourceStart <= 0.04 && Math.abs(k.editedEnd - k.sourceEnd) <= 0.05 && k.sourceStart === 0) {
      return {
        filters: [],
        editedDurationSec: k.editedEnd,
        appliedCuts: false,
      };
    }
    const filters: string[] = [
      `${inVideoLabel}trim=start=${k.sourceStart.toFixed(3)}:end=${k.sourceEnd.toFixed(3)},setpts=PTS-STARTPTS${outVideoLabel}`,
    ];
    if (hasAudio) {
      filters.push(
        `${inAudioLabel}atrim=start=${k.sourceStart.toFixed(3)}:end=${k.sourceEnd.toFixed(3)},asetpts=PTS-STARTPTS${outAudioLabel}`
      );
    }
    return { filters, editedDurationSec, appliedCuts: true };
  }

  const filters: string[] = [];
  const vSplits = keptIntervals.map((_, i) => `[sc_vin${i}]`).join('');
  filters.push(`${inVideoLabel}split=${keptIntervals.length}${vSplits}`);
  const vParts: string[] = [];

  if (hasAudio) {
    const aSplits = keptIntervals.map((_, i) => `[sc_ain${i}]`).join('');
    filters.push(`${inAudioLabel}asplit=${keptIntervals.length}${aSplits}`);
  }
  const aParts: string[] = [];

  const fadeSec = softTransitions ? 0.022 : 0.008;
  keptIntervals.forEach((k, i) => {
    const dur = Math.max(0.08, k.sourceEnd - k.sourceStart);
    filters.push(
      `[sc_vin${i}]trim=start=${k.sourceStart.toFixed(3)}:end=${k.sourceEnd.toFixed(3)},setpts=PTS-STARTPTS[sc_v${i}]`
    );
    vParts.push(`[sc_v${i}]`);

    if (hasAudio) {
      const safeFade = Math.min(fadeSec, dur * 0.25);
      const fadeOutStart = Math.max(0, dur - safeFade);
      const fadeFilter =
        safeFade >= 0.008
          ? `,afade=t=in:st=0:d=${safeFade.toFixed(3)},afade=t=out:st=${fadeOutStart.toFixed(3)}:d=${safeFade.toFixed(3)}`
          : '';
      filters.push(
        `[sc_ain${i}]atrim=start=${k.sourceStart.toFixed(3)}:end=${k.sourceEnd.toFixed(3)},asetpts=PTS-STARTPTS${fadeFilter}[sc_a${i}]`
      );
      aParts.push(`[sc_a${i}]`);
    }
  });

  filters.push(`${vParts.join('')}concat=n=${vParts.length}:v=1:a=0${outVideoLabel}`);
  if (hasAudio) {
    filters.push(`${aParts.join('')}concat=n=${aParts.length}:v=0:a=1${outAudioLabel}`);
  }

  return { filters, editedDurationSec, appliedCuts: true };
}

export function buildSpeechCleanupAudioFilters(
  speechCleanup?: SpeechCleanupConfig
): string[] {
  if (!speechCleanup?.enabled || !speechCleanup.audioNoiseCleanup) {
    return [];
  }
  if (speechCleanup.audioNoiseMode === 'noise_only') {
    return ['highpass=f=80', 'afftdn=nf=-18', 'loudnorm=I=-16:TP=-1.5:LRA=11'];
  }
  return [
    'highpass=f=85',
    'afftdn=nf=-24',
    'acompressor=threshold=-20dB:ratio=2.8:attack=6:release=55',
    'loudnorm=I=-16:TP=-1.5:LRA=11',
  ];
}
