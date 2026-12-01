import crypto from 'crypto';
import type {
  AspectRatio,
  AutoZoomAnalysisCache,
  AutoZoomAnalysisMoment,
  AutoZoomConfig,
  AutoZoomIntensity,
  AutoZoomKeyframe,
  AutoZoomMomentKind,
  AutoZoomMovementType,
  AutoZoomSnapshot,
  AutoZoomStyle,
  FramingMode,
} from '../types.ts';

const VALID_INTENSITIES = new Set<AutoZoomIntensity>(['subtle', 'balanced', 'dynamic']);
const VALID_STYLES = new Set<AutoZoomStyle>(['gentle', 'dynamic', 'reaction', 'cinematic']);
const VALID_MOVEMENTS = new Set<AutoZoomMovementType>([
  'gentle',
  'dynamic',
  'reaction',
  'slow',
  'zoom_out',
]);
const VALID_MOMENT_KINDS = new Set<AutoZoomMomentKind>([
  'speech_start',
  'facial_reaction',
  'funny_expression',
  'vocal_intensity',
  'topic_change',
  'suspense',
  'gameplay_highlight',
  'static_camera',
  'manual',
]);

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function createDefaultAutoZoomConfig(
  overrides: Partial<AutoZoomConfig> = {}
): AutoZoomConfig {
  return {
    enabled: Boolean(overrides.enabled),
    intensity: VALID_INTENSITIES.has(overrides.intensity as AutoZoomIntensity)
      ? (overrides.intensity as AutoZoomIntensity)
      : 'balanced',
    style: VALID_STYLES.has(overrides.style as AutoZoomStyle)
      ? (overrides.style as AutoZoomStyle)
      : 'gentle',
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

/**
 * Guarantees headroom above detected headTopY so zooming in never slices the top of a speaker's head.
 */
export function clampFocusWithHeadroom(params: {
  focusX: number;
  focusY: number;
  peakZoom: number;
  headTopY?: number;
  faceHeight?: number;
}): { focusX: number; focusY: number } {
  const focusX = clamp(params.focusX, 0.04, 0.96);
  let focusY = clamp(params.focusY, 0.04, 0.96);

  if (params.peakZoom > 1.01 && typeof params.headTopY === 'number' && Number.isFinite(params.headTopY)) {
    const zoomShiftSpan = Math.max(0.02, 1 - 1 / params.peakZoom);
    const desiredHeadroom = Math.max(0.035, Math.min(0.08, (params.faceHeight ?? 0.22) * 0.24));
    const maxSafeTopVis = Math.max(0, params.headTopY - desiredHeadroom);
    const maxSafeFocusY = maxSafeTopVis / zoomShiftSpan;
    focusY = Math.min(focusY, clamp(maxSafeFocusY, 0.02, 0.94));
  }

  return {
    focusX: Number(focusX.toFixed(4)),
    focusY: Number(clamp(focusY, 0.02, 0.95).toFixed(4)),
  };
}

function normalizeKeyframeDurations(
  startSec: number,
  endSec: number,
  rampInSec: number,
  holdSec: number,
  rampOutSec: number
): { rampInSec: number; holdSec: number; rampOutSec: number } {
  const total = Math.max(0.4, endSec - startSec);
  const rawIn = Math.max(0.12, rampInSec);
  const rawHold = Math.max(0.05, holdSec);
  const rawOut = Math.max(0.12, rampOutSec);
  const sum = rawIn + rawHold + rawOut;

  if (Math.abs(sum - total) < 0.01) {
    return {
      rampInSec: Number(rawIn.toFixed(3)),
      holdSec: Number(rawHold.toFixed(3)),
      rampOutSec: Number(Math.max(0.1, total - rawIn - rawHold).toFixed(3)),
    };
  }

  const ratio = total / sum;
  const rIn = Number(Math.max(0.12, rawIn * ratio).toFixed(3));
  const rOut = Number(Math.max(0.12, rawOut * ratio).toFixed(3));
  const h = Number(Math.max(0.02, total - rIn - rOut).toFixed(3));
  return {
    rampInSec: rIn,
    holdSec: h,
    rampOutSec: Number(Math.max(0.1, total - rIn - h).toFixed(3)),
  };
}

export function sanitizeAutoZoomKeyframe(
  raw: unknown,
  maxDurationSec?: number
): AutoZoomKeyframe | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const durLimit = typeof maxDurationSec === 'number' && maxDurationSec > 0 ? maxDurationSec : 3600;
  const rawStart = Number(obj.startSec);
  const startSec = Number.isFinite(rawStart)
    ? clamp(rawStart, 0, Math.max(0, durLimit - 0.4))
    : 0;
  const rawEnd = Number(obj.endSec);
  const endSec = Number.isFinite(rawEnd)
    ? clamp(rawEnd, startSec + 0.4, durLimit)
    : Math.min(durLimit, startSec + 2.2);

  if (endSec - startSec < 0.35) return null;

  const peakRaw = Number(obj.peakZoom);
  const peakZoom = Number.isFinite(peakRaw) ? Number(clamp(peakRaw, 1.02, 1.55).toFixed(3)) : 1.15;

  const startZoomRaw = Number(obj.startZoom);
  const startZoom = Number.isFinite(startZoomRaw)
    ? Number(clamp(startZoomRaw, 1.0, peakZoom).toFixed(3))
    : 1.0;

  const endZoomRaw = Number(obj.endZoom);
  const endZoom = Number.isFinite(endZoomRaw)
    ? Number(clamp(endZoomRaw, 1.0, peakZoom).toFixed(3))
    : 1.0;

  const headTopY =
    typeof obj.headTopY === 'number' && Number.isFinite(obj.headTopY)
      ? Number(clamp(obj.headTopY, 0, 0.9).toFixed(4))
      : undefined;
  const faceHeight =
    typeof obj.faceHeight === 'number' && Number.isFinite(obj.faceHeight)
      ? Number(clamp(obj.faceHeight, 0.05, 0.7).toFixed(4))
      : undefined;

  const clampedFocus = clampFocusWithHeadroom({
    focusX: typeof obj.focusX === 'number' && Number.isFinite(obj.focusX) ? obj.focusX : 0.5,
    focusY: typeof obj.focusY === 'number' && Number.isFinite(obj.focusY) ? obj.focusY : 0.42,
    peakZoom,
    headTopY,
    faceHeight,
  });

  const durations = normalizeKeyframeDurations(
    startSec,
    endSec,
    typeof obj.rampInSec === 'number' && Number.isFinite(obj.rampInSec) ? obj.rampInSec : 0.45,
    typeof obj.holdSec === 'number' && Number.isFinite(obj.holdSec) ? obj.holdSec : 1.2,
    typeof obj.rampOutSec === 'number' && Number.isFinite(obj.rampOutSec) ? obj.rampOutSec : 0.55
  );

  const movementType = VALID_MOVEMENTS.has(obj.movementType as AutoZoomMovementType)
    ? (obj.movementType as AutoZoomMovementType)
    : 'gentle';
  const momentKind = VALID_MOMENT_KINDS.has(obj.momentKind as AutoZoomMomentKind)
    ? (obj.momentKind as AutoZoomMomentKind)
    : 'speech_start';

  return {
    id:
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim().slice(0, 64)
        : `azk_${crypto.randomUUID().slice(0, 8)}`,
    startSec: Number(startSec.toFixed(2)),
    endSec: Number(endSec.toFixed(2)),
    ...durations,
    startZoom,
    peakZoom,
    endZoom,
    focusX: clampedFocus.focusX,
    focusY: clampedFocus.focusY,
    headTopY,
    faceHeight,
    movementType,
    easing: 'ease_in_out',
    momentKind,
    reason:
      typeof obj.reason === 'string' && obj.reason.trim()
        ? obj.reason.trim().slice(0, 140)
        : 'Zoom inteligente por contexto',
    label:
      typeof obj.label === 'string' && obj.label.trim()
        ? obj.label.trim().slice(0, 48)
        : 'Zoom IA',
    confidence:
      typeof obj.confidence === 'number' && Number.isFinite(obj.confidence)
        ? Number(clamp(obj.confidence, 0, 1).toFixed(2))
        : 0.85,
    enabled: obj.enabled !== false,
    source: obj.source === 'manual' ? 'manual' : 'ai',
    speaker: typeof obj.speaker === 'string' ? obj.speaker.slice(0, 32) : undefined,
  };
}

export function sanitizeAutoZoomConfig(
  incoming: Partial<AutoZoomConfig>,
  base?: AutoZoomConfig,
  maxDurationSec?: number
): AutoZoomConfig {
  const merged = createDefaultAutoZoomConfig({
    ...(base ?? {}),
    ...incoming,
  });

  if (Array.isArray(incoming.keyframes)) {
    merged.keyframes = incoming.keyframes
      .map((kf) => sanitizeAutoZoomKeyframe(kf, maxDurationSec))
      .filter((kf): kf is AutoZoomKeyframe => kf !== null)
      .sort((a, b) => a.startSec - b.startSec)
      .slice(0, 32);
  } else if (base?.keyframes) {
    merged.keyframes = base.keyframes;
  }

  if (Array.isArray(incoming.draftKeyframes)) {
    merged.draftKeyframes = incoming.draftKeyframes
      .map((kf) => sanitizeAutoZoomKeyframe(kf, maxDurationSec))
      .filter((kf): kf is AutoZoomKeyframe => kf !== null)
      .sort((a, b) => a.startSec - b.startSec)
      .slice(0, 32);
  } else if (incoming.draftKeyframes === undefined && base?.draftKeyframes) {
    merged.draftKeyframes = base.draftKeyframes;
  }

  return merged;
}

const MOMENT_LABELS: Record<AutoZoomMomentKind, string> = {
  speech_start: 'Início de Fala',
  facial_reaction: 'Reação Facial',
  funny_expression: 'Humor',
  vocal_intensity: 'Ênfase Vocal',
  topic_change: 'Mudança de Tópico',
  suspense: 'Suspense',
  gameplay_highlight: 'Gameplay',
  static_camera: 'Câmera Estática',
  manual: 'Zoom Manual',
};

function computePeakZoomForMoment(params: {
  intensity: AutoZoomIntensity;
  movementType: AutoZoomMovementType;
  momentScore: number;
  srcWidth: number;
  aspectRatio: AspectRatio;
  framingMode: FramingMode;
}): number {
  const { intensity, movementType, momentScore, srcWidth, aspectRatio, framingMode } = params;
  const range =
    intensity === 'subtle'
      ? { min: 1.05, max: 1.1 }
      : intensity === 'dynamic'
        ? { min: 1.2, max: 1.35 }
        : { min: 1.1, max: 1.2 };

  const strengthRatio = clamp((momentScore - 0.45) / 0.5, 0, 1);
  let zoom = range.min + (range.max - range.min) * strengthRatio;

  if (movementType === 'reaction') zoom += 0.025;
  else if (movementType === 'slow' || movementType === 'zoom_out') zoom -= 0.02;

  // Slightly temper zoom on split screen or low-res sources to protect sharpness & headroom
  if (framingMode === 'split_screen') zoom = 1 + (zoom - 1) * 0.72;
  else if (aspectRatio === '9:16' && srcWidth < 1080) zoom = 1 + (zoom - 1) * 0.85;

  return Number(clamp(zoom, 1.04, 1.38).toFixed(3));
}

function chooseMovementForMoment(
  moment: AutoZoomAnalysisMoment,
  style: AutoZoomStyle,
  includeZoomOut: boolean,
  idx: number
): AutoZoomMovementType {
  if (moment.kind === 'static_camera' || moment.kind === 'suspense') {
    if (style === 'cinematic' && includeZoomOut && idx % 2 === 1) {
      return 'zoom_out';
    }
    return 'slow';
  }
  if (style === 'cinematic') {
    return includeZoomOut && idx % 3 === 2 ? 'zoom_out' : 'slow';
  }
  if (style === 'reaction') {
    return moment.kind === 'vocal_intensity' ? 'dynamic' : 'reaction';
  }
  if (style === 'dynamic') {
    if (moment.kind === 'facial_reaction' || moment.kind === 'funny_expression') return 'reaction';
    return 'dynamic';
  }
  // gentle
  if (moment.kind === 'facial_reaction' && moment.score >= 0.8) return 'reaction';
  if (moment.kind === 'gameplay_highlight') return 'dynamic';
  return 'gentle';
}

function buildTimingForMovement(
  movement: AutoZoomMovementType,
  config: AutoZoomConfig
): { rampInSec: number; holdSec: number; rampOutSec: number } {
  const baseIn = config.defaultRampInSec || 0.45;
  const baseHold = config.defaultHoldSec || 1.2;
  const baseOut = config.defaultRampOutSec || 0.55;

  switch (movement) {
    case 'dynamic':
      return {
        rampInSec: Number(clamp(baseIn * 0.58, 0.16, 0.5).toFixed(2)),
        holdSec: Number(clamp(baseHold * 0.85, 0.45, 2.2).toFixed(2)),
        rampOutSec: Number(clamp(baseOut * 0.75, 0.25, 0.8).toFixed(2)),
      };
    case 'reaction':
      return {
        rampInSec: Number(clamp(baseIn * 0.45, 0.15, 0.42).toFixed(2)),
        holdSec: Number(clamp(baseHold * 0.95, 0.6, 2.4).toFixed(2)),
        rampOutSec: Number(clamp(baseOut * 0.8, 0.28, 0.9).toFixed(2)),
      };
    case 'slow':
      return {
        rampInSec: Number(clamp(Math.max(1.1, baseIn * 2.4), 0.9, 2.4).toFixed(2)),
        holdSec: Number(clamp(baseHold * 1.15, 0.5, 3.2).toFixed(2)),
        rampOutSec: Number(clamp(Math.max(0.85, baseOut * 1.6), 0.7, 2.0).toFixed(2)),
      };
    case 'zoom_out':
      return {
        rampInSec: 0.26,
        holdSec: Number(clamp(baseHold * 0.45, 0.25, 1.1).toFixed(2)),
        rampOutSec: Number(clamp(Math.max(1.3, baseOut * 2.5), 1.0, 2.8).toFixed(2)),
      };
    case 'gentle':
    default:
      return {
        rampInSec: Number(clamp(baseIn, 0.25, 1.4).toFixed(2)),
        holdSec: Number(clamp(baseHold, 0.5, 3.0).toFixed(2)),
        rampOutSec: Number(clamp(baseOut, 0.3, 1.6).toFixed(2)),
      };
  }
}

/**
 * Converts multimodal analysis moments into smooth, non-overlapping, headroom-safe
 * Auto Zoom keyframes strictly honoring minTimeBetweenZoomsSec and style/intensity presets.
 */
export function generateAutoZoomKeyframes(params: {
  analysis: AutoZoomAnalysisCache;
  clipDuration: number;
  aspectRatio: AspectRatio;
  framingMode: FramingMode;
  config: AutoZoomConfig;
  seed?: number;
}): AutoZoomKeyframe[] {
  const { analysis, clipDuration, aspectRatio, framingMode, config, seed = 0 } = params;
  const safeDuration = Math.max(0.5, clipDuration);
  if (safeDuration < 1.2 || !analysis.moments.length) return [];

  const minGap = Math.max(0.8, config.minTimeBetweenZoomsSec || 3.2);
  const minThreshold =
    config.intensity === 'dynamic' ? 0.48 : config.intensity === 'balanced' ? 0.54 : 0.6;
  const maxKeyframes = Math.max(
    1,
    Math.min(14, Math.floor(safeDuration / Math.max(2.2, minGap)))
  );

  // Rank candidates deterministically with optional seed rotation for "Regenerate" variations
  const ranked = analysis.moments
    .filter((m) => m.score >= minThreshold && m.startSec >= 0.05 && m.startSec <= safeDuration - 0.7)
    .map((m, idx) => ({
      moment: m,
      priority: m.score + (seed > 0 ? (((idx + seed) % 5) - 2) * 0.035 : 0),
    }))
    .sort((a, b) => b.priority - a.priority);

  const accepted: AutoZoomKeyframe[] = [];

  for (const { moment } of ranked) {
    if (accepted.length >= maxKeyframes) break;

    const movementType = chooseMovementForMoment(
      moment,
      config.style,
      config.includeZoomOut,
      accepted.length + seed
    );
    const timing = buildTimingForMovement(movementType, config);
    const totalSpan = clamp(
      timing.rampInSec + timing.holdSec + timing.rampOutSec,
      0.9,
      Math.min(5.2, Math.max(1.2, safeDuration * 0.48))
    );

    const startSec = Number(
      clamp(moment.startSec, 0.1, Math.max(0.1, safeDuration - 0.95)).toFixed(2)
    );
    const endSec = Number(clamp(startSec + totalSpan, startSec + 0.7, safeDuration - 0.08).toFixed(2));
    if (endSec - startSec < 0.7) continue;

    // Enforce minimum gap between existing zoom regions (neither overlap nor rush)
    const tooClose = accepted.some((k) => {
      const overlaps = startSec < k.endSec + minGap && endSec + minGap > k.startSec;
      return overlaps;
    });
    if (tooClose) continue;

    const peakZoom = computePeakZoomForMoment({
      intensity: config.intensity,
      movementType,
      momentScore: moment.score,
      srcWidth: analysis.srcWidth,
      aspectRatio,
      framingMode,
    });

    const useTracking = config.faceTracking && (config.smartSpeakerFocus || !moment.speaker);
    const rawFocusX = useTracking ? moment.focusX : 0.5;
    const rawFocusY = useTracking ? moment.focusY : 0.42;

    const safeFocus = clampFocusWithHeadroom({
      focusX: rawFocusX,
      focusY: rawFocusY,
      peakZoom,
      headTopY: useTracking ? moment.headTopY : undefined,
      faceHeight: useTracking ? moment.faceHeight : undefined,
    });

    const normTiming = normalizeKeyframeDurations(
      startSec,
      endSec,
      timing.rampInSec,
      timing.holdSec,
      timing.rampOutSec
    );

    accepted.push({
      id: `azk_${crypto.randomUUID().slice(0, 8)}`,
      startSec,
      endSec,
      ...normTiming,
      startZoom: 1,
      peakZoom,
      endZoom: 1,
      focusX: safeFocus.focusX,
      focusY: safeFocus.focusY,
      headTopY: moment.headTopY,
      faceHeight: moment.faceHeight,
      movementType,
      easing: 'ease_in_out',
      momentKind: moment.kind,
      reason: moment.reason,
      label: MOMENT_LABELS[moment.kind] || 'Zoom IA',
      confidence: Number(clamp(moment.score, 0.2, 0.99).toFixed(2)),
      enabled: true,
      source: 'ai',
      speaker: moment.speaker,
    });
  }

  return accepted.sort((a, b) => a.startSec - b.startSec);
}

function pushSnapshot(config: AutoZoomConfig, label: string): AutoZoomConfig {
  const snap: AutoZoomSnapshot = {
    id: `azsnap_${crypto.randomUUID().slice(0, 8)}`,
    label,
    createdAt: new Date().toISOString(),
    keyframes: config.keyframes.map((k) => ({ ...k })),
  };
  return {
    ...config,
    undoStack: [...config.undoStack, snap].slice(-25),
    redoStack: [],
  };
}

export type AutoZoomActionType =
  | 'apply_draft'
  | 'discard_draft'
  | 'update_keyframe'
  | 'delete_keyframe'
  | 'add_manual_keyframe'
  | 'remove_all'
  | 'undo'
  | 'redo';

export function applyAutoZoomAction(params: {
  config: AutoZoomConfig;
  action: AutoZoomActionType;
  clipDuration: number;
  keyframeId?: string;
  keyframePatch?: Partial<AutoZoomKeyframe>;
  manualKeyframe?: {
    startSec: number;
    endSec?: number;
    peakZoom?: number;
    focusX?: number;
    focusY?: number;
    movementType?: AutoZoomMovementType;
    label?: string;
  };
}): AutoZoomConfig {
  const { config, action, clipDuration, keyframeId, keyframePatch, manualKeyframe } = params;

  if (action === 'apply_draft') {
    if (!config.draftKeyframes) return config;
    const withSnap = pushSnapshot(config, 'Aplicar Auto Zoom');
    return {
      ...withSnap,
      enabled: withSnap.draftKeyframes ? withSnap.draftKeyframes.length > 0 : withSnap.enabled,
      keyframes: withSnap.draftKeyframes!.map((k) => ({ ...k })),
      draftKeyframes: undefined,
      hasPendingDraft: false,
      status: 'ready',
      lastGeneratedAt: new Date().toISOString(),
    };
  }

  if (action === 'discard_draft') {
    return {
      ...config,
      draftKeyframes: undefined,
      hasPendingDraft: false,
    };
  }

  if (action === 'remove_all') {
    const withSnap = pushSnapshot(config, 'Remover todos os zooms');
    return {
      ...withSnap,
      enabled: false,
      keyframes: [],
      draftKeyframes: undefined,
      hasPendingDraft: false,
      status: 'idle',
    };
  }

  if (action === 'undo') {
    if (config.undoStack.length === 0) return config;
    const prevSnap = config.undoStack[config.undoStack.length - 1];
    const currentSnap: AutoZoomSnapshot = {
      id: `azsnap_${crypto.randomUUID().slice(0, 8)}`,
      label: 'Estado atual',
      createdAt: new Date().toISOString(),
      keyframes: config.keyframes.map((k) => ({ ...k })),
    };
    return {
      ...config,
      enabled: prevSnap.keyframes.length > 0,
      keyframes: prevSnap.keyframes.map((k) => ({ ...k })),
      undoStack: config.undoStack.slice(0, -1),
      redoStack: [...config.redoStack, currentSnap].slice(-25),
    };
  }

  if (action === 'redo') {
    if (config.redoStack.length === 0) return config;
    const nextSnap = config.redoStack[config.redoStack.length - 1];
    const currentSnap: AutoZoomSnapshot = {
      id: `azsnap_${crypto.randomUUID().slice(0, 8)}`,
      label: 'Estado anterior',
      createdAt: new Date().toISOString(),
      keyframes: config.keyframes.map((k) => ({ ...k })),
    };
    return {
      ...config,
      enabled: nextSnap.keyframes.length > 0,
      keyframes: nextSnap.keyframes.map((k) => ({ ...k })),
      undoStack: [...config.undoStack, currentSnap].slice(-25),
      redoStack: config.redoStack.slice(0, -1),
    };
  }

  const targetField =
    config.hasPendingDraft && config.draftKeyframes ? 'draftKeyframes' : 'keyframes';
  const currentList = (targetField === 'draftKeyframes'
    ? config.draftKeyframes
    : config.keyframes) ?? [];

  if (action === 'delete_keyframe' && keyframeId) {
    if (!currentList.some((k) => k.id === keyframeId)) return config;
    const withSnap =
      targetField === 'keyframes' ? pushSnapshot(config, 'Remover keyframe de zoom') : config;
    const filtered = currentList.filter((k) => k.id !== keyframeId);
    return {
      ...withSnap,
      ...(targetField === 'draftKeyframes'
        ? { draftKeyframes: filtered }
        : { keyframes: filtered, enabled: filtered.length > 0 }),
    };
  }

  if (action === 'update_keyframe' && keyframeId && keyframePatch) {
    if (!currentList.some((k) => k.id === keyframeId)) return config;
    const withSnap =
      targetField === 'keyframes' ? pushSnapshot(config, 'Editar keyframe de zoom') : config;
    const updated = currentList
      .map((kf) => {
        if (kf.id !== keyframeId) return kf;
        const merged = { ...kf, ...keyframePatch };
        return sanitizeAutoZoomKeyframe(merged, clipDuration) ?? kf;
      })
      .sort((a, b) => a.startSec - b.startSec);

    return {
      ...withSnap,
      ...(targetField === 'draftKeyframes' ? { draftKeyframes: updated } : { keyframes: updated }),
    };
  }

  if (action === 'add_manual_keyframe' && manualKeyframe) {
    const withSnap =
      targetField === 'keyframes' ? pushSnapshot(config, 'Adicionar zoom manual') : config;
    const startSec = clamp(manualKeyframe.startSec, 0, Math.max(0, clipDuration - 0.5));
    const endSec = clamp(
      manualKeyframe.endSec ?? startSec + (config.defaultRampInSec + config.defaultHoldSec + config.defaultRampOutSec),
      startSec + 0.5,
      clipDuration
    );
    const movementType: AutoZoomMovementType =
      manualKeyframe.movementType && VALID_MOVEMENTS.has(manualKeyframe.movementType)
        ? manualKeyframe.movementType
        : config.style === 'cinematic'
          ? 'slow'
          : config.style;
    const timing = buildTimingForMovement(movementType, config);
    const normTiming = normalizeKeyframeDurations(
      startSec,
      endSec,
      timing.rampInSec,
      timing.holdSec,
      timing.rampOutSec
    );
    const peakZoom = clamp(manualKeyframe.peakZoom ?? 1.16, 1.04, 1.45);
    const safeFocus = clampFocusWithHeadroom({
      focusX: manualKeyframe.focusX ?? 0.5,
      focusY: manualKeyframe.focusY ?? 0.42,
      peakZoom,
    });

    const created: AutoZoomKeyframe = {
      id: `azk_${crypto.randomUUID().slice(0, 8)}`,
      startSec: Number(startSec.toFixed(2)),
      endSec: Number(endSec.toFixed(2)),
      ...normTiming,
      startZoom: 1,
      peakZoom: Number(peakZoom.toFixed(3)),
      endZoom: 1,
      focusX: safeFocus.focusX,
      focusY: safeFocus.focusY,
      movementType,
      easing: 'ease_in_out',
      momentKind: 'manual',
      reason: 'Zoom adicionado manualmente na timeline',
      label: manualKeyframe.label?.trim().slice(0, 48) || 'Zoom Manual',
      confidence: 1,
      enabled: true,
      source: 'manual',
    };

    const nextList = [...currentList, created].sort((a, b) => a.startSec - b.startSec);
    return {
      ...withSnap,
      enabled: true,
      status: 'ready',
      ...(targetField === 'draftKeyframes' ? { draftKeyframes: nextList } : { keyframes: nextList }),
    };
  }

  return config;
}
