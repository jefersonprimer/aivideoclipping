import type {
  AutoZoomConfig,
  AutoZoomIntensity,
  AutoZoomKeyframe,
  AutoZoomMomentKind,
  AutoZoomMovementType,
  AutoZoomStyle,
} from '../../types/studio';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export const AUTO_ZOOM_INTENSITY_OPTIONS: Array<{
  id: AutoZoomIntensity;
  label: string;
  rangeLabel: string;
  description: string;
}> = [
  {
    id: 'subtle',
    label: 'Sutil',
    rangeLabel: '1.05–1.10×',
    description: 'Microaproximação discreta para manter naturalidade em falas contínuas.',
  },
  {
    id: 'balanced',
    label: 'Equilibrado',
    rangeLabel: '1.10–1.20×',
    description: 'Ritmo dinâmico equilibrado entre falas importantes e expressões.',
  },
  {
    id: 'dynamic',
    label: 'Dinâmico',
    rangeLabel: '1.20–1.35×',
    description: 'Ênfase marcante em reações, picos vocais e momentos de retenção.',
  },
];

export const AUTO_ZOOM_STYLE_OPTIONS: Array<{
  id: AutoZoomStyle;
  label: string;
  description: string;
}> = [
  {
    id: 'gentle',
    label: 'Gentle',
    description: 'Aproximação lenta e suave para falas e pontos-chave.',
  },
  {
    id: 'dynamic',
    label: 'Dynamic',
    description: 'Transição mais ágil ideal para reações e viradas engraçadas.',
  },
  {
    id: 'reaction',
    label: 'Reaction',
    description: 'Destaca automaticamente rosto e expressão no instante da reação.',
  },
  {
    id: 'cinematic',
    label: 'Cinematic',
    description: 'Push-in progressivo contínuo e reveal amplo com câmera estável.',
  },
];

export const AUTO_ZOOM_MOVEMENT_OPTIONS: Array<{
  id: AutoZoomMovementType;
  label: string;
  trackBgClass: string;
}> = [
  {
    id: 'gentle',
    label: 'Gentle Zoom',
    trackBgClass: 'bg-indigo-500/80 border-indigo-300/60',
  },
  {
    id: 'dynamic',
    label: 'Dynamic Zoom',
    trackBgClass: 'bg-sky-500/80 border-sky-300/60',
  },
  {
    id: 'reaction',
    label: 'Reaction Zoom',
    trackBgClass: 'bg-amber-500/80 border-amber-300/60',
  },
  {
    id: 'slow',
    label: 'Slow Push',
    trackBgClass: 'bg-violet-500/80 border-violet-300/60',
  },
  {
    id: 'zoom_out',
    label: 'Zoom Out',
    trackBgClass: 'bg-emerald-500/80 border-emerald-300/60',
  },
];

export const AUTO_ZOOM_MOVEMENT_LABELS: Record<AutoZoomMovementType, string> = {
  gentle: 'Gentle Zoom',
  dynamic: 'Dynamic Zoom',
  reaction: 'Reaction Zoom',
  slow: 'Slow Push',
  zoom_out: 'Zoom Out',
};

export const AUTO_ZOOM_MOMENT_LABELS: Record<AutoZoomMomentKind, string> = {
  speech_start: 'Início de fala',
  facial_reaction: 'Reação facial',
  funny_expression: 'Expressão engraçada',
  vocal_intensity: 'Ênfase vocal',
  topic_change: 'Mudança de assunto',
  suspense: 'Suspense',
  gameplay_highlight: 'Momento gameplay',
  static_camera: 'Câmera estática',
  manual: 'Manual',
};

export function createDefaultClientAutoZoomConfig(
  overrides: Partial<AutoZoomConfig> = {}
): AutoZoomConfig {
  return {
    enabled: Boolean(overrides.enabled),
    intensity: overrides.intensity ?? 'balanced',
    style: overrides.style ?? 'gentle',
    faceTracking: overrides.faceTracking !== false,
    smartSpeakerFocus: overrides.smartSpeakerFocus !== false,
    minTimeBetweenZoomsSec:
      typeof overrides.minTimeBetweenZoomsSec === 'number' &&
      Number.isFinite(overrides.minTimeBetweenZoomsSec)
        ? Number(clamp(overrides.minTimeBetweenZoomsSec, 1.0, 12.0).toFixed(1))
        : 3.2,
    defaultRampInSec:
      typeof overrides.defaultRampInSec === 'number' &&
      Number.isFinite(overrides.defaultRampInSec)
        ? Number(clamp(overrides.defaultRampInSec, 0.15, 2.5).toFixed(2))
        : 0.45,
    defaultHoldSec:
      typeof overrides.defaultHoldSec === 'number' &&
      Number.isFinite(overrides.defaultHoldSec)
        ? Number(clamp(overrides.defaultHoldSec, 0.2, 5.0).toFixed(2))
        : 1.2,
    defaultRampOutSec:
      typeof overrides.defaultRampOutSec === 'number' &&
      Number.isFinite(overrides.defaultRampOutSec)
        ? Number(clamp(overrides.defaultRampOutSec, 0.15, 3.0).toFixed(2))
        : 0.55,
    includeZoomOut: overrides.includeZoomOut !== false,
    keyframes: Array.isArray(overrides.keyframes) ? overrides.keyframes : [],
    draftKeyframes: Array.isArray(overrides.draftKeyframes)
      ? overrides.draftKeyframes
      : undefined,
    hasPendingDraft: Boolean(overrides.hasPendingDraft),
    undoStack: Array.isArray(overrides.undoStack) ? overrides.undoStack.slice(-25) : [],
    redoStack: Array.isArray(overrides.redoStack) ? overrides.redoStack.slice(-25) : [],
    analysisCache: overrides.analysisCache,
    status: overrides.status ?? 'idle',
    progressPct: overrides.progressPct,
    progressStage: overrides.progressStage,
    progressMessage: overrides.progressMessage,
    lastGeneratedAt: overrides.lastGeneratedAt,
    error: overrides.error,
  };
}

export function clampClientFocusWithHeadroom(params: {
  focusX: number;
  focusY: number;
  peakZoom: number;
  headTopY?: number;
  faceHeight?: number;
}): { focusX: number; focusY: number } {
  const focusX = clamp(params.focusX, 0.04, 0.96);
  let focusY = clamp(params.focusY, 0.04, 0.96);

  if (
    params.peakZoom > 1.01 &&
    typeof params.headTopY === 'number' &&
    Number.isFinite(params.headTopY)
  ) {
    const zoomShiftSpan = Math.max(0.02, 1 - 1 / params.peakZoom);
    const desiredHeadroom = Math.max(
      0.035,
      Math.min(0.08, (params.faceHeight ?? 0.22) * 0.24)
    );
    const maxSafeTopVis = Math.max(0, params.headTopY - desiredHeadroom);
    const maxSafeFocusY = maxSafeTopVis / zoomShiftSpan;
    focusY = Math.min(focusY, clamp(maxSafeFocusY, 0.02, 0.94));
  }

  return {
    focusX: Number(focusX.toFixed(4)),
    focusY: Number(clamp(focusY, 0.02, 0.95).toFixed(4)),
  };
}

export function resolveClientEffectiveKeyframes(
  config?: AutoZoomConfig,
  includeDraft = true
): AutoZoomKeyframe[] {
  if (!config) return [];
  if (includeDraft && config.hasPendingDraft && Array.isArray(config.draftKeyframes)) {
    return config.draftKeyframes.filter(
      (k) => k.enabled && k.peakZoom > 1.005 && k.endSec > k.startSec
    );
  }
  if (!config.enabled) return [];
  return config.keyframes.filter(
    (k) => k.enabled && k.peakZoom > 1.005 && k.endSec > k.startSec
  );
}

/**
 * Mirrors server/autozoom/AutoZoomRenderer.ts evaluateAutoZoomAtTime using exact cosine ease-in-out
 * so CSS live preview matches exported FFmpeg frames.
 */
export function evaluateClientAutoZoomAtTime(
  keyframes: AutoZoomKeyframe[],
  relTimeSec: number
): { scale: number; focusX: number; focusY: number; activeKeyframeId: string | null } {
  const active = keyframes.filter(
    (k) => k.enabled && k.peakZoom > 1.005 && k.endSec > k.startSec
  );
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
