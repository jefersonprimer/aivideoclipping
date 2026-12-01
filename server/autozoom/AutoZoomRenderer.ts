import { mapSourceTimeToEditedTime } from '../talking/SmartCutEngine.ts';
import type {
  AutoZoomConfig,
  AutoZoomKeyframe,
  FramingMode,
  SpeechKeptInterval,
} from '../types.ts';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function resolveEffectiveAutoZoomKeyframes(
  config?: AutoZoomConfig,
  options?: { includeDraft?: boolean }
): AutoZoomKeyframe[] {
  if (!config) return [];
  if (options?.includeDraft && config.hasPendingDraft && config.draftKeyframes) {
    return config.draftKeyframes.filter((k) => k.enabled && k.peakZoom > 1.005 && k.endSec > k.startSec);
  }
  if (!config.enabled) return [];
  return config.keyframes.filter((k) => k.enabled && k.peakZoom > 1.005 && k.endSec > k.startSec);
}

/**
 * Remaps source-timeline Auto Zoom keyframes into cut-edited timeline coordinates
 * after Speech Cleanup / Smart Cut pauses and filler cuts are removed.
 */
export function remapAutoZoomKeyframesForCuts(
  keyframes: AutoZoomKeyframe[],
  keptIntervals: SpeechKeptInterval[] | undefined,
  editedDurationSec: number
): AutoZoomKeyframe[] {
  if (!keyframes.length) return [];
  if (!keptIntervals || keptIntervals.length <= 1) {
    return keyframes
      .filter((k) => k.enabled && k.endSec > 0.1 && k.startSec < editedDurationSec - 0.1)
      .map((k) => {
        const s = clamp(k.startSec, 0, Math.max(0, editedDurationSec - 0.35));
        const e = clamp(k.endSec, s + 0.35, editedDurationSec);
        const span = e - s;
        const origSpan = Math.max(0.1, k.endSec - k.startSec);
        const scale = span / origSpan;
        return {
          ...k,
          startSec: Number(s.toFixed(3)),
          endSec: Number(e.toFixed(3)),
          rampInSec: Number(Math.max(0.1, k.rampInSec * scale).toFixed(3)),
          holdSec: Number(Math.max(0.04, k.holdSec * scale).toFixed(3)),
          rampOutSec: Number(Math.max(0.1, k.rampOutSec * scale).toFixed(3)),
        };
      });
  }

  const mapped: AutoZoomKeyframe[] = [];
  for (const kf of keyframes) {
    if (!kf.enabled) continue;
    const overlapsAnyKept = keptIntervals.some(
      (iv) => Math.min(kf.endSec, iv.sourceEnd) - Math.max(kf.startSec, iv.sourceStart) >= 0.25
    );
    if (!overlapsAnyKept) continue;

    const edStart = clamp(
      mapSourceTimeToEditedTime(kf.startSec, keptIntervals),
      0,
      Math.max(0, editedDurationSec - 0.35)
    );
    const edEnd = clamp(
      mapSourceTimeToEditedTime(kf.endSec, keptIntervals),
      edStart + 0.35,
      editedDurationSec
    );
    const edSpan = edEnd - edStart;
    if (edSpan < 0.35) continue;

    const origSpan = Math.max(0.1, kf.endSec - kf.startSec);
    const ratio = edSpan / origSpan;
    const rIn = Math.max(0.1, kf.rampInSec * ratio);
    const rOut = Math.max(0.1, kf.rampOutSec * ratio);
    const hold = Math.max(0.02, edSpan - rIn - rOut);

    mapped.push({
      ...kf,
      startSec: Number(edStart.toFixed(3)),
      endSec: Number(edEnd.toFixed(3)),
      rampInSec: Number(rIn.toFixed(3)),
      holdSec: Number(hold.toFixed(3)),
      rampOutSec: Number(Math.max(0.1, edSpan - rIn - hold).toFixed(3)),
    });
  }

  return mapped.sort((a, b) => a.startSec - b.startSec);
}

/**
 * Evaluates exact zoom & focal coordinate at time `relTimeSec` using smooth cosine ease-in-out.
 * Shared mathematically with the frontend video preview so preview matches rendered MP4 frames.
 */
export function evaluateAutoZoomAtTime(
  keyframes: AutoZoomKeyframe[],
  relTimeSec: number
): { scale: number; focusX: number; focusY: number; activeKeyframeId: string | null } {
  const active = keyframes.filter((k) => k.enabled && k.peakZoom > 1.005 && k.endSec > k.startSec);
  if (!active.length) {
    return { scale: 1, focusX: 0.5, focusY: 0.45, activeKeyframeId: null };
  }

  let totalDelta = 0;
  let weightSum = 0;
  let weightedX = 0;
  let weightedY = 0;
  let strongestId: string | null = null;
  let strongestDelta = 0;

  for (const kf of active) {
    if (relTimeSec < kf.startSec || relTimeSec > kf.endSec) continue;

    const span = Math.max(0.35, kf.endSec - kf.startSec);
    const rIn = clamp(kf.rampInSec, 0.08, span * 0.8);
    const rOut = clamp(kf.rampOutSec, 0.08, span - rIn);
    const hold = Math.max(0, span - rIn - rOut);
    const holdStart = kf.startSec + rIn;
    const holdEnd = holdStart + hold;

    const sAmp = Math.max(0, kf.startZoom - 1);
    const pAmp = Math.max(0.01, kf.peakZoom - 1);
    const eAmp = Math.max(0, kf.endZoom - 1);

    let delta = 0;
    if (relTimeSec <= holdStart) {
      const p = clamp((relTimeSec - kf.startSec) / rIn, 0, 1);
      const ease = 0.5 - 0.5 * Math.cos(Math.PI * p);
      delta = sAmp + (pAmp - sAmp) * ease;
    } else if (relTimeSec <= holdEnd) {
      delta = pAmp;
    } else {
      const p = clamp((relTimeSec - holdEnd) / rOut, 0, 1);
      const ease = 0.5 + 0.5 * Math.cos(Math.PI * p);
      delta = eAmp + (pAmp - eAmp) * ease;
    }

    totalDelta += delta;
    if (delta > strongestDelta) {
      strongestDelta = delta;
      strongestId = kf.id;
    }
    const w = Math.max(0.0005, delta);
    weightSum += w;
    weightedX += kf.focusX * w;
    weightedY += kf.focusY * w;
  }

  if (totalDelta <= 0.0005) {
    return { scale: 1, focusX: 0.5, focusY: 0.45, activeKeyframeId: null };
  }

  return {
    scale: Number(clamp(1 + totalDelta, 1, 1.48).toFixed(4)),
    focusX: weightSum > 0 ? clamp(weightedX / weightSum, 0.04, 0.96) : 0.5,
    focusY: weightSum > 0 ? clamp(weightedY / weightSum, 0.02, 0.95) : 0.45,
    activeKeyframeId: strongestId,
  };
}

function buildKeyframeDeltaExpr(kf: AutoZoomKeyframe): string {
  const s = kf.startSec.toFixed(3);
  const e = kf.endSec.toFixed(3);
  const span = Math.max(0.35, kf.endSec - kf.startSec);
  const rIn = clamp(kf.rampInSec, 0.08, span * 0.8);
  const rOut = clamp(kf.rampOutSec, 0.08, span - rIn);
  const hold = Math.max(0, span - rIn - rOut);
  const hStart = (kf.startSec + rIn).toFixed(3);
  const hEnd = (kf.startSec + rIn + hold).toFixed(3);

  const sAmp = Math.max(0, kf.startZoom - 1);
  const pAmp = Math.max(0.01, kf.peakZoom - 1);
  const eAmp = Math.max(0, kf.endZoom - 1);

  const inExpr = `${sAmp.toFixed(4)}+(${(pAmp - sAmp).toFixed(4)})*(0.5-0.5*cos(PI*(t-${s})/${rIn.toFixed(3)}))`;
  const holdExpr = `${pAmp.toFixed(4)}`;
  const outExpr = `${eAmp.toFixed(4)}+(${(pAmp - eAmp).toFixed(4)})*(0.5+0.5*cos(PI*(t-${hEnd})/${rOut.toFixed(3)}))`;

  return `if(between(t,${s},${e}),if(lte(t,${hStart}),${inExpr},if(lte(t,${hEnd}),${holdExpr},${outExpr})),0)`;
}

/**
 * Generates exact FFmpeg scale + crop filter chain with cosine Ease-In-Out zoom,
 * dynamic per-keyframe focal panning, headroom safety, and even-dimension zero-border clamping.
 */
export function buildAutoZoomVideoFilters(params: {
  inLabel: string;
  outLabel: string;
  outW: number;
  outH: number;
  autoZoom?: AutoZoomConfig;
  keptIntervals?: SpeechKeptInterval[];
  editedDurationSec: number;
  framingMode?: FramingMode;
  legacyFallbackEnabled?: boolean;
}): { filters: string[]; applied: boolean } {
  const {
    inLabel,
    outLabel,
    outW,
    outH,
    autoZoom,
    keptIntervals,
    editedDurationSec,
    legacyFallbackEnabled,
  } = params;

  const rawKeyframes = resolveEffectiveAutoZoomKeyframes(autoZoom);
  const activeKeyframes = remapAutoZoomKeyframesForCuts(
    rawKeyframes,
    keptIntervals,
    editedDurationSec
  ).slice(0, 14);

  if (activeKeyframes.length === 0) {
    if (legacyFallbackEnabled && (!autoZoom || autoZoom.enabled)) {
      const dur = Math.max(1.5, Math.min(6, editedDurationSec * 0.7)).toFixed(2);
      const zExpr = `1+0.08*(0.5-0.5*cos(PI*min(1,t/${dur})))`;
      return {
        filters: [
          `${inLabel}scale=w='trunc(iw*(${zExpr})/2)*2':h='trunc(ih*(${zExpr})/2)*2':eval=frame:flags=lanczos,` +
            `crop=${outW}:${outH}:x='max(0,min(iw-${outW},(iw-${outW})*0.5))':y='max(0,min(ih-${outH},(ih-${outH})*0.42))',setsar=1${outLabel}`,
        ],
        applied: true,
      };
    }
    return { filters: [], applied: false };
  }

  const deltaTerms = activeKeyframes.map(buildKeyframeDeltaExpr);
  const zExpr = `min(1.48,1+${deltaTerms.join('+')})`;

  // Dynamic focal coordinates weighted smoothly by each active keyframe's instantaneous envelope
  const weightTerms = activeKeyframes.map(
    (kf, idx) => `max(0.0005*between(t,${kf.startSec.toFixed(3)},${kf.endSec.toFixed(3)}),${deltaTerms[idx]})`
  );
  const fxNum = activeKeyframes
    .map((kf, idx) => `(${weightTerms[idx]})*${kf.focusX.toFixed(4)}`)
    .join('+');
  const fyNum = activeKeyframes
    .map((kf, idx) => `(${weightTerms[idx]})*${kf.focusY.toFixed(4)}`)
    .join('+');
  const denom = `0.0001+${weightTerms.join('+')}`;

  const fxExpr = `(0.00005+${fxNum})/(${denom})`;
  const fyExpr = `(0.000042+${fyNum})/(${denom})`;

  const cropX = `max(0,min(iw-${outW},(iw-${outW})*(${fxExpr})))`;
  const cropY = `max(0,min(ih-${outH},(ih-${outH})*(${fyExpr})))`;

  return {
    filters: [
      `${inLabel}scale=w='trunc(iw*(${zExpr})/2)*2':h='trunc(ih*(${zExpr})/2)*2':eval=frame:flags=lanczos,` +
        `crop=${outW}:${outH}:x='${cropX}':y='${cropY}',setsar=1${outLabel}`,
    ],
    applied: true,
  };
}
