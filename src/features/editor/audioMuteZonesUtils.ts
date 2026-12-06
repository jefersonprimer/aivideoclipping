import type {
  TimelineAudioMuteZone,
  TimelineAudioMuteZoneMode,
} from '../../types/studio';

export interface AudioMuteEnvelopeState {
  gain: number;
  isMuffled: boolean;
  cutoffHz: number;
  activeZoneId: string | null;
}

export function computeAudioMuteEnvelopeAtTime(
  zones: TimelineAudioMuteZone[],
  composedTimeSec: number
): AudioMuteEnvelopeState {
  if (!Array.isArray(zones) || zones.length === 0) {
    return { gain: 1, isMuffled: false, cutoffHz: 20000, activeZoneId: null };
  }

  let gain = 1;
  let isMuffled = false;
  let cutoffHz = 20000;
  let activeZoneId: string | null = null;

  for (const z of zones) {
    if (!z || !Number.isFinite(z.startSec) || !Number.isFinite(z.endSec)) continue;
    const s = Math.max(0, z.startSec);
    const e = Math.max(s + 0.05, z.endSec);
    if (composedTimeSec < s || composedTimeSec > e) continue;

    const dur = e - s;
    const fade = Math.max(0, Math.min(z.fadeSec ?? 0.2, dur / 2));
    const targetGain =
      z.mode === 'mute'
        ? 0
        : Math.max(0, Math.min(0.6, z.attenuateVolume ?? 0.14));

    const ramp =
      fade <= 0.005
        ? 1
        : Math.max(
            0,
            Math.min(1, Math.min((composedTimeSec - s) / fade, (e - composedTimeSec) / fade))
          );

    const zGain = 1 - (1 - targetGain) * ramp;
    gain *= zGain;
    if (!activeZoneId) {
      activeZoneId = z.id;
    }

    if (z.mode === 'muffle') {
      isMuffled = true;
      const zoneCutoff = Math.max(150, Math.min(1400, z.muffleCutoffHz ?? 380));
      cutoffHz = Math.min(cutoffHz, zoneCutoff);
    }
  }

  return {
    gain: Math.max(0, Math.min(1, gain)),
    isMuffled,
    cutoffHz,
    activeZoneId,
  };
}

export function makeAudioMuteZoneId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `mz-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `mz-${Math.random().toString(36).slice(2, 10)}`;
}

export function createAudioMuteZoneAtCursor(
  composedTimeSec: number,
  totalDurationSec: number,
  mode: TimelineAudioMuteZoneMode = 'mute'
): TimelineAudioMuteZone {
  const maxDur = Math.max(0.5, Number.isFinite(totalDurationSec) ? totalDurationSec : 10);
  const clampedStart = Math.max(0, Math.min(maxDur - 0.5, composedTimeSec));
  const defaultSpan = Math.min(4, Math.max(0.5, maxDur - clampedStart));
  const startSec = Number(clampedStart.toFixed(2));
  const endSec = Number(Math.min(maxDur, startSec + defaultSpan).toFixed(2));
  const fadeSec = Number(Math.min(0.25, (endSec - startSec) / 3).toFixed(2));

  return {
    id: makeAudioMuteZoneId(),
    startSec,
    endSec,
    mode,
    fadeSec,
    muffleCutoffHz: 380,
    attenuateVolume: 0.14,
  };
}
