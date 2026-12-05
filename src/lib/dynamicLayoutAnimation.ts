import type {
  DynamicLayoutAnimationConfig,
  DynamicLayoutAnimationMode,
  DynamicLayoutAnimationSpeed,
  DynamicLayoutArrangement,
  DynamicLayoutEasing,
  DynamicLayoutElementAnimOverride,
  DynamicLayoutInitialDirection,
  SmartLayoutInterval,
  SmartLayoutRegionAdjustment,
  SplitPersonSettings,
  SplitScreenConfig,
  TranscriptSegment,
} from '../types/studio.ts';
import {
  clamp,
  computeCoverCropRect,
  evenInt,
  type CompositionCell,
  type CompositionCellSpec,
  type CompositionLayoutFrame,
  type CoverCropRect,
} from './smartLayoutGeometry.ts';

export const DEFAULT_DYNAMIC_LAYOUT_ANIMATION: DynamicLayoutAnimationConfig = {
  enabled: false,
  mode: 'alternating',
  speed: 'normal',
  transitionDurationSec: 1.5,
  holdDurationSec: 2.0,
  zoomIntensity: 0.15,
  easing: 'ease-in-out',
  loopInfinite: true,
  repeatCount: 3,
  initialDirection: 'content_first',
  arrangement: 'split_swap',
  borderRadius: 0,
  cardGapPx: 0,
  minSwitchIntervalSec: 2.5,
  stateACreatorShare: 0.3,
  stateBCreatorShare: 0.65,
  elements: {},
};

const ALLOWED_MODES = new Set<DynamicLayoutAnimationMode>([
  'alternating',
  'pulse',
  'smart',
]);
const ALLOWED_SPEEDS = new Set<DynamicLayoutAnimationSpeed>([
  'slow',
  'normal',
  'fast',
]);
const ALLOWED_EASINGS = new Set<DynamicLayoutEasing>([
  'linear',
  'ease-in',
  'ease-out',
  'ease-in-out',
]);
const ALLOWED_DIRECTIONS = new Set<DynamicLayoutInitialDirection>([
  'content_first',
  'creator_first',
]);
const ALLOWED_ARRANGEMENTS = new Set<DynamicLayoutArrangement>([
  'split_swap',
  'floating_focus',
]);

export function sanitizeDynamicLayoutAnimationConfig(
  raw?: Partial<DynamicLayoutAnimationConfig> | null,
  fallback?: DynamicLayoutAnimationConfig
): DynamicLayoutAnimationConfig {
  const base = fallback ?? DEFAULT_DYNAMIC_LAYOUT_ANIMATION;
  if (!raw || typeof raw !== 'object') {
    return {
      ...base,
      elements: base.elements ? { ...base.elements } : {},
    };
  }

  const num = (v: unknown, min: number, max: number, fb: number) => {
    const parsed = Number(v);
    return Number.isFinite(parsed) ? Math.max(min, Math.min(max, parsed)) : fb;
  };

  const sanitizedElements: Record<string, DynamicLayoutElementAnimOverride> = {};
  const rawElems =
    raw.elements && typeof raw.elements === 'object' ? raw.elements : base.elements ?? {};
  for (const [key, val] of Object.entries(rawElems).slice(0, 8)) {
    if (!val || typeof val !== 'object') continue;
    const safeKey = String(key).slice(0, 32);
    sanitizedElements[safeKey] = {
      enabled: typeof val.enabled === 'boolean' ? val.enabled : true,
      ...(typeof val.stateAScale === 'number' && Number.isFinite(val.stateAScale)
        ? { stateAScale: num(val.stateAScale, 0.7, 1.6, 1) }
        : {}),
      ...(typeof val.stateBScale === 'number' && Number.isFinite(val.stateBScale)
        ? { stateBScale: num(val.stateBScale, 0.7, 1.6, 1) }
        : {}),
      ...(typeof val.highlightShare === 'number' && Number.isFinite(val.highlightShare)
        ? { highlightShare: num(val.highlightShare, 0.2, 0.85, 0.65) }
        : {}),
      ...(typeof val.borderRadius === 'number' && Number.isFinite(val.borderRadius)
        ? { borderRadius: Math.round(num(val.borderRadius, 0, 48, 0)) }
        : {}),
    };
  }

  const shareA = num(
    raw.stateACreatorShare,
    0.18,
    0.78,
    base.stateACreatorShare ?? 0.3
  );
  const shareB = num(
    raw.stateBCreatorShare,
    0.22,
    0.82,
    base.stateBCreatorShare ?? 0.65
  );

  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : base.enabled,
    mode:
      raw.mode && ALLOWED_MODES.has(raw.mode)
        ? raw.mode
        : base.mode,
    speed:
      raw.speed && ALLOWED_SPEEDS.has(raw.speed)
        ? raw.speed
        : base.speed,
    transitionDurationSec: Number(
      num(raw.transitionDurationSec, 0.2, 5.0, base.transitionDurationSec).toFixed(2)
    ),
    holdDurationSec: Number(
      num(raw.holdDurationSec, 0.2, 30.0, base.holdDurationSec).toFixed(2)
    ),
    zoomIntensity: Number(
      num(raw.zoomIntensity, 0, 0.45, base.zoomIntensity).toFixed(3)
    ),
    easing:
      raw.easing && ALLOWED_EASINGS.has(raw.easing)
        ? raw.easing
        : base.easing,
    loopInfinite:
      typeof raw.loopInfinite === 'boolean'
        ? raw.loopInfinite
        : base.loopInfinite,
    repeatCount: Math.round(num(raw.repeatCount, 1, 30, base.repeatCount)),
    initialDirection:
      raw.initialDirection && ALLOWED_DIRECTIONS.has(raw.initialDirection)
        ? raw.initialDirection
        : base.initialDirection,
    arrangement:
      raw.arrangement && ALLOWED_ARRANGEMENTS.has(raw.arrangement)
        ? raw.arrangement
        : base.arrangement ?? 'split_swap',
    borderRadius: Math.round(
      num(raw.borderRadius, 0, 48, base.borderRadius ?? 0)
    ),
    cardGapPx: Math.round(
      num(raw.cardGapPx, 0, 36, base.cardGapPx ?? 0)
    ),
    minSwitchIntervalSec: Number(
      num(raw.minSwitchIntervalSec, 0.8, 12.0, base.minSwitchIntervalSec ?? 2.5).toFixed(2)
    ),
    stateACreatorShare: Number(shareA.toFixed(3)),
    stateBCreatorShare: Number(shareB.toFixed(3)),
    elements: sanitizedElements,
  };
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function applyEasing(rawT: number, easing: DynamicLayoutEasing): number {
  const t = clamp(rawT, 0, 1);
  switch (easing) {
    case 'linear':
      return t;
    case 'ease-in':
      return t * t * t;
    case 'ease-out':
      return 1 - Math.pow(1 - t, 3);
    case 'ease-in-out':
    default:
      return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }
}

export function getSpeedMultiplier(speed: DynamicLayoutAnimationSpeed): number {
  switch (speed) {
    case 'slow':
      return 0.65;
    case 'fast':
      return 1.6;
    case 'normal':
    default:
      return 1.0;
  }
}

export function resolveEffectiveTimings(config: DynamicLayoutAnimationConfig): {
  transitionSec: number;
  holdSec: number;
  cycleSec: number;
  pulsePeriodSec: number;
  minSwitchSec: number;
} {
  const mult = getSpeedMultiplier(config.speed);
  const transitionSec = clamp(config.transitionDurationSec / mult, 0.15, 8.0);
  const holdSec = clamp(config.holdDurationSec / mult, 0.1, 45.0);
  const cycleSec = 2 * holdSec + 2 * transitionSec;
  const pulsePeriodSec = Math.max(0.4, holdSec + transitionSec);
  const minSwitchSec = clamp(
    (config.minSwitchIntervalSec ?? 2.5) / mult,
    0.6,
    12.0
  );
  return {
    transitionSec,
    holdSec,
    cycleSec,
    pulsePeriodSec,
    minSwitchSec,
  };
}

export interface DynamicTimelineBlock {
  startSec: number;
  endSec: number;
  kind: 'hold' | 'transition' | 'pulse';
  fromFocusIdx: number;
  toFocusIdx: number;
  label: string;
}

export interface DynamicAnimationEvalState {
  activeMode: DynamicLayoutAnimationMode;
  usedSpeechFallback: boolean;
  /** Weight per cell [0..1] summing to ~1 (which cell holds spotlight) */
  focusWeights: number[];
  /** 0..1 smooth pulse oscillation */
  pulseAmount: number;
  /** Primary index currently in spotlight */
  activeFocusIndex: number;
  phase: 'hold' | 'transition' | 'pulse' | 'idle';
  timelineBlocks: DynamicTimelineBlock[];
}

function buildAlternatingFocusState(params: {
  tSec: number;
  durationSec: number;
  config: DynamicLayoutAnimationConfig;
  cellsCount: number;
}): {
  focusWeights: number[];
  activeFocusIndex: number;
  phase: 'hold' | 'transition';
  blocks: DynamicTimelineBlock[];
} {
  const { tSec, durationSec, config, cellsCount } = params;
  const count = Math.max(1, cellsCount);
  const { transitionSec, holdSec } = resolveEffectiveTimings(config);

  const weights = new Array<number>(count).fill(0);
  if (count === 1) {
    weights[0] = 1;
    return {
      focusWeights: weights,
      activeFocusIndex: 0,
      phase: 'hold',
      blocks: [
        {
          startSec: 0,
          endSec: Math.max(0.2, durationSec),
          kind: 'hold',
          fromFocusIdx: 0,
          toFocusIdx: 0,
          label: 'Quadro único',
        },
      ],
    };
  }

  // Order of focus targets across cycles:
  // If 2 cells: content_first starts at idx 1 (Partner/Content) -> idx 0 (Creator) -> idx 1 ...
  //             creator_first starts at idx 0 (Creator) -> idx 1 (Partner/Content) -> idx 0 ...
  // If >=3 cells: cycles 0 -> 1 -> 2 (-> 3) or starting from 1 -> 0 -> 2 ...
  const order: number[] =
    count === 2
      ? config.initialDirection === 'creator_first'
        ? [0, 1]
        : [1, 0]
      : config.initialDirection === 'creator_first'
        ? Array.from({ length: count }, (_, i) => i)
        : [count - 1, ...Array.from({ length: count - 1 }, (_, i) => i)];

  const stepDur = holdSec + transitionSec;
  const fullLoopDur = order.length * stepDur;
  const maxRepeats = config.loopInfinite
    ? Math.max(1, Math.ceil((durationSec + 0.1) / Math.max(0.2, fullLoopDur)))
    : Math.max(1, Math.round(config.repeatCount || 1));

  // Build blocks covering [0 .. durationSec] (or up to repeatCount loops)
  const blocks: DynamicTimelineBlock[] = [];
  let cursor = 0;
  let stepCount = 0;
  const totalStepsAllowed = maxRepeats * order.length;

  while (cursor < Math.max(durationSec, 0.2) - 0.001 && stepCount < totalStepsAllowed + 1) {
    const curIdx = order[stepCount % order.length];
    const nextIdx = order[(stepCount + 1) % order.length];

    const holdEnd = cursor + holdSec;
    blocks.push({
      startSec: cursor,
      endSec: holdEnd,
      kind: 'hold',
      fromFocusIdx: curIdx,
      toFocusIdx: curIdx,
      label: curIdx === 0 ? 'Criador' : count === 2 ? 'Conteúdo' : `Quadro ${curIdx + 1}`,
    });

    if (stepCount + 1 >= totalStepsAllowed && !config.loopInfinite) {
      // Finite loop ends cleanly holding the last focus state
      if (holdEnd < durationSec) {
        blocks[blocks.length - 1].endSec = durationSec;
      }
      break;
    }

    const transEnd = holdEnd + transitionSec;
    blocks.push({
      startSec: holdEnd,
      endSec: transEnd,
      kind: 'transition',
      fromFocusIdx: curIdx,
      toFocusIdx: nextIdx,
      label: 'Transição',
    });

    cursor = transEnd;
    stepCount++;
  }

  const clampedT = Math.max(0, tSec);
  const hit =
    blocks.find((b) => clampedT >= b.startSec && clampedT < b.endSec) ??
    blocks[blocks.length - 1];

  if (!hit) {
    weights[order[0]] = 1;
    return {
      focusWeights: weights,
      activeFocusIndex: order[0],
      phase: 'hold',
      blocks,
    };
  }

  if (hit.kind === 'hold' || hit.fromFocusIdx === hit.toFocusIdx) {
    weights[hit.toFocusIdx] = 1;
    return {
      focusWeights: weights,
      activeFocusIndex: hit.toFocusIdx,
      phase: 'hold',
      blocks,
    };
  }

  const rawP = clamp(
    (clampedT - hit.startSec) / Math.max(0.01, hit.endSec - hit.startSec),
    0,
    1
  );
  const eased = applyEasing(rawP, config.easing);
  weights[hit.fromFocusIdx] = 1 - eased;
  weights[hit.toFocusIdx] = eased;
  return {
    focusWeights: weights,
    activeFocusIndex: eased >= 0.5 ? hit.toFocusIdx : hit.fromFocusIdx,
    phase: 'transition',
    blocks,
  };
}

function buildSmartFocusState(params: {
  tSec: number;
  durationSec: number;
  config: DynamicLayoutAnimationConfig;
  cellsCount: number;
  cellIds: string[];
  intervals?: SmartLayoutInterval[];
  transcriptSegments?: TranscriptSegment[];
  clipStartSec?: number;
}): {
  usedSpeechFallback: boolean;
  focusWeights: number[];
  activeFocusIndex: number;
  phase: 'hold' | 'transition';
  blocks: DynamicTimelineBlock[];
} {
  const {
    tSec,
    durationSec,
    config,
    cellsCount,
    cellIds,
    intervals = [],
    transcriptSegments = [],
    clipStartSec = 0,
  } = params;
  const count = Math.max(1, cellsCount);
  const safeDur = Math.max(0.2, durationSec);
  const { transitionSec, minSwitchSec } = resolveEffectiveTimings(config);

  const clipEndSec = clipStartSec + safeDur;
  const relSegments = transcriptSegments
    .filter((s) => s.end > clipStartSec && s.start < clipEndSec)
    .map((s) => ({
      start: Math.max(0, s.start - clipStartSec),
      end: Math.min(safeDur, s.end - clipStartSec),
      speaker: s.speaker,
      speakers: s.speakers,
    }))
    .filter((s) => s.end - s.start >= 0.08);

  const hasIntervalSpeechSignals = intervals.some(
    (iv) =>
      (iv.activeSpeakerIds && iv.activeSpeakerIds.length > 0) ||
      Boolean(iv.detectedParticipants?.some((p) => p.isSpeaking))
  );
  const hasMultipleIntervalModes =
    new Set(intervals.map((iv) => iv.mode)).size > 1;
  const hasSpeechSignals =
    relSegments.length > 0 || hasIntervalSpeechSignals || hasMultipleIntervalModes;

  if (!hasSpeechSignals || count <= 1) {
    const fallback = buildAlternatingFocusState({
      tSec,
      durationSec: safeDur,
      config,
      cellsCount: count,
    });
    return {
      usedSpeechFallback: true,
      ...fallback,
    };
  }

  // Collect ordered unique speakers in transcript to map Speaker N -> cell index
  const speakerOrder: string[] = [];
  for (const seg of relSegments) {
    const candidates =
      seg.speakers && seg.speakers.length > 0
        ? seg.speakers
        : seg.speaker
          ? [seg.speaker]
          : [];
    for (const sp of candidates) {
      if (sp && !speakerOrder.includes(sp)) {
        speakerOrder.push(sp);
      }
    }
  }

  const defaultCreatorIdx = 0;
  const defaultContentIdx = count >= 2 ? (cellIds.includes('content') ? cellIds.indexOf('content') : 1) : 0;
  const initialFocus =
    config.initialDirection === 'creator_first' ? defaultCreatorIdx : defaultContentIdx;

  // Sample desired target focus every 0.15s
  const step = 0.15;
  const samples: Array<{ t: number; target: number }> = [];
  for (let t = 0; t < safeDur + 0.001; t += step) {
    const sampleT = Math.min(safeDur - 0.01, t);
    const activeIv = intervals.find((iv) => sampleT >= iv.start && sampleT < iv.end);
    const activeSeg = relSegments.find((s) => sampleT >= s.start && sampleT < s.end);

    let target = defaultContentIdx;

    if (activeIv) {
      if (activeIv.mode === 'camera_full' || activeIv.mode === 'single_speaker') {
        target = defaultCreatorIdx;
      } else if (activeIv.mode === 'gameplay_full' || activeIv.mode === 'fit') {
        target = defaultContentIdx;
      } else if (activeIv.activeSpeakerIds?.length) {
        const spId = activeIv.activeSpeakerIds[0];
        const matchedIdx = cellIds.findIndex((cid) => cid === spId);
        if (matchedIdx >= 0) {
          target = matchedIdx;
        } else {
          const spNum = Number(spId.replace(/\D/g, ''));
          target =
            Number.isFinite(spNum) && spNum >= 1
              ? Math.min(count - 1, spNum - 1)
              : defaultCreatorIdx;
        }
      } else if (activeIv.detectedParticipants?.some((p) => p.isSpeaking)) {
        const speakingIdx = activeIv.detectedParticipants.findIndex((p) => p.isSpeaking);
        target = speakingIdx >= 0 ? Math.min(count - 1, speakingIdx) : defaultCreatorIdx;
      }
    }

    if (activeSeg) {
      const segSpeaker = activeSeg.speakers?.[0] ?? activeSeg.speaker;
      if (segSpeaker && speakerOrder.length >= 2) {
        const idx = speakerOrder.indexOf(segSpeaker);
        if (idx >= 0) {
          target = Math.min(count - 1, idx);
        }
      } else {
        // Single-speaker reaction/gameplay: speech active -> creator camera!
        target = defaultCreatorIdx;
      }
    } else if (!hasIntervalSpeechSignals) {
      // Non-speech gap -> highlight content/gameplay
      target = defaultContentIdx;
    }

    samples.push({ t: sampleT, target: clamp(target, 0, count - 1) });
  }

  // Stabilize with hysteresis / minSwitchSec cooldown so state never flickers
  const rawSwitches: Array<{ startSec: number; focusIdx: number }> = [];
  let currentFocus = samples[0]?.target ?? initialFocus;
  // If speech starts just after t=0 (e.g. 0.1s-0.35s), adopt it cleanly as the initial state
  const earlyActive = samples.find(
    (s) => s.t > 0 && s.t <= 0.45 && s.target !== currentFocus && s.target !== defaultContentIdx
  );
  if (earlyActive) {
    currentFocus = earlyActive.target;
  }

  let lastSwitchT = 0;
  let hasSwitched = false;
  rawSwitches.push({ startSec: 0, focusIdx: currentFocus });

  for (let i = 0; i < samples.length; i++) {
    const smp = samples[i];
    if (smp.target === currentFocus) continue;
    const nextMatch = i + 1 >= samples.length || samples[i + 1].target === smp.target;
    if (!hasSwitched) {
      if (smp.t >= 0.3 && nextMatch) {
        currentFocus = smp.target;
        lastSwitchT = smp.t;
        hasSwitched = true;
        rawSwitches.push({ startSec: Number(smp.t.toFixed(2)), focusIdx: currentFocus });
      }
      continue;
    }
    if (smp.t - lastSwitchT >= minSwitchSec && nextMatch) {
      currentFocus = smp.target;
      lastSwitchT = smp.t;
      rawSwitches.push({ startSec: Number(smp.t.toFixed(2)), focusIdx: currentFocus });
    }
  }

  // If the entire clip resulted in only 1 static state (e.g. continuous speech),
  // subdivide gracefully or keep focus if speaker stayed constant; if user enabled smart
  // and speech never pauses at all on a 2-panel reaction, periodically breathe?
  // No — honor speech detection cleanly, unless NO state changes happened AND user has continuous single speaker -> still hold speaker!
  // Build hold + smooth transition blocks
  const blocks: DynamicTimelineBlock[] = [];
  for (let i = 0; i < rawSwitches.length; i++) {
    const cur = rawSwitches[i];
    const next = rawSwitches[i + 1];
    const nextStart = next ? next.startSec : safeDur;
    const span = nextStart - cur.startSec;
    if (span <= 0.05) continue;

    if (!next) {
      blocks.push({
        startSec: cur.startSec,
        endSec: safeDur,
        kind: 'hold',
        fromFocusIdx: cur.focusIdx,
        toFocusIdx: cur.focusIdx,
        label: cur.focusIdx === 0 ? 'Criador (Fala)' : count === 2 ? 'Conteúdo' : `Falante ${cur.focusIdx + 1}`,
      });
    } else {
      const actualTrans = Math.min(transitionSec, Math.max(0.2, span * 0.45));
      const holdEnd = Math.max(cur.startSec, nextStart - actualTrans);
      if (holdEnd > cur.startSec + 0.02) {
        blocks.push({
          startSec: cur.startSec,
          endSec: holdEnd,
          kind: 'hold',
          fromFocusIdx: cur.focusIdx,
          toFocusIdx: cur.focusIdx,
          label: cur.focusIdx === 0 ? 'Criador (Fala)' : count === 2 ? 'Conteúdo' : `Falante ${cur.focusIdx + 1}`,
        });
      }
      blocks.push({
        startSec: holdEnd,
        endSec: nextStart,
        kind: 'transition',
        fromFocusIdx: cur.focusIdx,
        toFocusIdx: next.focusIdx,
        label: 'Transição IA',
      });
    }
  }

  if (blocks.length === 0) {
    blocks.push({
      startSec: 0,
      endSec: safeDur,
      kind: 'hold',
      fromFocusIdx: initialFocus,
      toFocusIdx: initialFocus,
      label: initialFocus === 0 ? 'Criador' : 'Conteúdo',
    });
  }

  const clampedT = clamp(tSec, 0, safeDur);
  const hit =
    blocks.find((b) => clampedT >= b.startSec && clampedT < b.endSec) ??
    blocks[blocks.length - 1];
  const weights = new Array<number>(count).fill(0);

  if (hit.kind === 'hold' || hit.fromFocusIdx === hit.toFocusIdx) {
    weights[hit.toFocusIdx] = 1;
    return {
      usedSpeechFallback: false,
      focusWeights: weights,
      activeFocusIndex: hit.toFocusIdx,
      phase: 'hold',
      blocks,
    };
  }

  const rawP = clamp(
    (clampedT - hit.startSec) / Math.max(0.01, hit.endSec - hit.startSec),
    0,
    1
  );
  const eased = applyEasing(rawP, config.easing);
  weights[hit.fromFocusIdx] = 1 - eased;
  weights[hit.toFocusIdx] = eased;

  return {
    usedSpeechFallback: false,
    focusWeights: weights,
    activeFocusIndex: eased >= 0.5 ? hit.toFocusIdx : hit.fromFocusIdx,
    phase: 'transition',
    blocks,
  };
}

export function evaluateDynamicAnimationState(params: {
  tSec: number;
  durationSec: number;
  config: DynamicLayoutAnimationConfig;
  cellsCount: number;
  cellIds: string[];
  intervals?: SmartLayoutInterval[];
  transcriptSegments?: TranscriptSegment[];
  clipStartSec?: number;
}): DynamicAnimationEvalState {
  const {
    tSec,
    durationSec,
    config,
    cellsCount,
    cellIds,
    intervals,
    transcriptSegments,
    clipStartSec,
  } = params;
  const count = Math.max(1, cellsCount);
  const safeDur = Math.max(0.2, durationSec);

  if (!config.enabled) {
    const weights = new Array<number>(count).fill(0);
    weights[0] = 1;
    return {
      activeMode: config.mode,
      usedSpeechFallback: false,
      focusWeights: weights,
      pulseAmount: 0,
      activeFocusIndex: 0,
      phase: 'idle',
      timelineBlocks: [],
    };
  }

  if (config.mode === 'pulse') {
    const { pulsePeriodSec } = resolveEffectiveTimings(config);
    const maxLoops = config.loopInfinite
      ? Infinity
      : Math.max(1, Math.round(config.repeatCount || 1));
    const maxTime = Number.isFinite(maxLoops) ? maxLoops * pulsePeriodSec : Infinity;
    const clampedT = Math.max(0, Math.min(tSec, maxTime));
    const atEnd = Number.isFinite(maxTime) && tSec >= maxTime;
    const u = atEnd ? 0 : (clampedT % pulsePeriodSec) / pulsePeriodSec;
    const tri = u <= 0.5 ? u * 2 : (1 - u) * 2;
    const pulseAmount = applyEasing(tri, config.easing);

    const blocks: DynamicTimelineBlock[] = [];
    const blockCap = Math.min(
      Number.isFinite(maxLoops) ? maxLoops : 40,
      Math.ceil(safeDur / pulsePeriodSec)
    );
    for (let i = 0; i < blockCap; i++) {
      const s = i * pulsePeriodSec;
      const e = Math.min(safeDur, (i + 1) * pulsePeriodSec);
      if (e > s) {
        blocks.push({
          startSec: s,
          endSec: e,
          kind: 'pulse',
          fromFocusIdx: 0,
          toFocusIdx: 0,
          label: 'Pulso',
        });
      }
    }

    return {
      activeMode: 'pulse',
      usedSpeechFallback: false,
      focusWeights: new Array<number>(count).fill(1 / count),
      pulseAmount,
      activeFocusIndex: 0,
      phase: 'pulse',
      timelineBlocks: blocks,
    };
  }

  if (config.mode === 'smart') {
    const smart = buildSmartFocusState({
      tSec,
      durationSec: safeDur,
      config,
      cellsCount: count,
      cellIds,
      intervals,
      transcriptSegments,
      clipStartSec,
    });
    return {
      activeMode: smart.usedSpeechFallback ? 'alternating' : 'smart',
      usedSpeechFallback: smart.usedSpeechFallback,
      focusWeights: smart.focusWeights,
      pulseAmount: 0,
      activeFocusIndex: smart.activeFocusIndex,
      phase: smart.phase,
      timelineBlocks: smart.blocks,
    };
  }

  const alt = buildAlternatingFocusState({
    tSec,
    durationSec: safeDur,
    config,
    cellsCount: count,
  });
  return {
    activeMode: 'alternating',
    usedSpeechFallback: false,
    focusWeights: alt.focusWeights,
    pulseAmount: 0,
    activeFocusIndex: alt.activeFocusIndex,
    phase: alt.phase,
    timelineBlocks: alt.blocks,
  };
}

export interface AnimatedCompositionCell extends CompositionCell {
  borderRadius: number;
  zIndex: number;
  zoomMul: number;
  /** Exact inner fitted box (x, y, w, h in canvas px) when fitContain === true */
  fitBox?: { x: number; y: number; w: number; h: number };
}

export interface AnimatedCompositionFrame {
  canvasWidth: number;
  canvasHeight: number;
  cells: AnimatedCompositionCell[];
  state: DynamicAnimationEvalState;
  hasAnimatedGeometry: boolean;
}

export interface DynamicCellSourceSpec {
  id: CompositionCell['id'];
  label: string;
  roi: Partial<SmartLayoutRegionAdjustment>;
  keepWithinRoi: boolean;
  fitContain?: boolean;
  fixedCrop?: CoverCropRect;
}

function computeFitBoxInsideRect(params: {
  outX: number;
  outY: number;
  outW: number;
  outH: number;
  crop: CoverCropRect;
  roundToEven?: boolean;
}): { x: number; y: number; w: number; h: number } {
  const { outX, outY, outW, outH, crop, roundToEven } = params;
  const innerAspect = crop.cropW / Math.max(1, crop.cropH);
  const boxAspect = outW / Math.max(1, outH);
  let fgW = outW;
  let fgH = outH;
  if (innerAspect >= boxAspect) {
    fgW = outW;
    fgH = outW / Math.max(0.1, innerAspect);
  } else {
    fgH = outH;
    fgW = outH * innerAspect;
  }
  if (roundToEven) {
    fgW = Math.min(outW, evenInt(fgW, 16));
    fgH = Math.min(outH, evenInt(fgH, 16));
  }
  const x = outX + (outW - fgW) / 2;
  const y = outY + (outH - fgH) / 2;
  return {
    x: roundToEven ? Math.round(x) : x,
    y: roundToEven ? Math.round(y) : y,
    w: fgW,
    h: fgH,
  };
}

/**
 * Evaluates exact container boxes + aspect-preserving cover/contain crops at timestamp tSec.
 * Shared 1:1 between React live stage preview and FFmpeg export.
 */
export function evaluateDynamicLayoutFrame(params: {
  config: DynamicLayoutAnimationConfig;
  baseFrame: CompositionLayoutFrame;
  cellSpecs: DynamicCellSourceSpec[];
  tSec: number;
  durationSec: number;
  srcWidth: number;
  srcHeight: number;
  roundToEven?: boolean;
  intervals?: SmartLayoutInterval[];
  transcriptSegments?: TranscriptSegment[];
  clipStartSec?: number;
}): AnimatedCompositionFrame {
  const {
    config,
    baseFrame,
    cellSpecs,
    tSec,
    durationSec,
    srcWidth,
    srcHeight,
    roundToEven = false,
    intervals,
    transcriptSegments,
    clipStartSec,
  } = params;

  const W = baseFrame.canvasWidth;
  const H = baseFrame.canvasHeight;
  const cells = baseFrame.cells;
  const scaleRef = Math.min(W, H) / 1080;

  const state = evaluateDynamicAnimationState({
    tSec,
    durationSec,
    config,
    cellsCount: cells.length,
    cellIds: cells.map((c) => c.id),
    intervals,
    transcriptSegments,
    clipStartSec,
  });

  if (!config.enabled || cells.length === 0) {
    return {
      canvasWidth: W,
      canvasHeight: H,
      hasAnimatedGeometry: false,
      state,
      cells: cells.map((c) => ({
        ...c,
        borderRadius: 0,
        zIndex: 1,
        zoomMul: 1,
        ...(c.fitContain
          ? {
              fitBox: computeFitBoxInsideRect({
                outX: c.outX,
                outY: c.outY,
                outW: c.outW,
                outH: c.outH,
                crop: c.crop,
                roundToEven,
              }),
            }
          : {}),
      })),
    };
  }

  const baseRadiusPx = Math.round(clamp(config.borderRadius ?? 0, 0, 48) * scaleRef);
  const arrangement: DynamicLayoutArrangement = config.arrangement ?? 'split_swap';
  const rawGap =
    config.cardGapPx !== undefined && config.cardGapPx > 0
      ? config.cardGapPx
      : arrangement === 'floating_focus'
        ? 18
        : baseRadiusPx > 0
          ? 10
          : 0;
  const gapPx = roundToEven
    ? evenInt(rawGap * scaleRef, 0)
    : rawGap * scaleRef;
  const padPx = gapPx;

  const isElemEnabled = (id: string) => config.elements?.[id]?.enabled !== false;
  const getElemOverride = (id: string) => config.elements?.[id];

  // 1. PULSE MODE: maintain container positions, smoothly pulse scale/zoom
  if (state.activeMode === 'pulse') {
    const animatedCells: AnimatedCompositionCell[] = cells.map((baseCell, idx) => {
      const spec = cellSpecs[idx];
      const ov = getElemOverride(baseCell.id);
      const enabled = isElemEnabled(baseCell.id);
      const radius =
        typeof ov?.borderRadius === 'number'
          ? Math.round(ov.borderRadius * scaleRef)
          : baseRadiusPx;

      let outX = baseCell.outX;
      let outY = baseCell.outY;
      let outW = baseCell.outW;
      let outH = baseCell.outH;

      // Apply optional gap/padding cleanly if user configured card gap
      if (padPx > 0 && cells.length <= 4) {
        const inset = padPx * 0.5;
        outX = clamp(outX + inset, 0, W - 32);
        outY = clamp(outY + inset, 0, H - 32);
        outW = Math.max(32, outW - inset * 2);
        outH = Math.max(32, outH - inset * 2);
        if (roundToEven) {
          outX = Math.round(outX / 2) * 2;
          outY = Math.round(outY / 2) * 2;
          outW = evenInt(outW, 32);
          outH = evenInt(outH, 32);
        }
      }

      const baseScale = ov?.stateAScale ?? 1;
      const pulsePeak = ov?.stateBScale ?? 1 + config.zoomIntensity;
      const zoomMul = enabled ? lerp(baseScale, pulsePeak, state.pulseAmount) : 1;

      const crop =
        baseCell.fitContain && spec?.fixedCrop
          ? spec.fixedCrop
          : computeCoverCropRect({
              srcWidth,
              srcHeight,
              targetWidth: outW,
              targetHeight: outH,
              roi: {
                ...(spec?.roi ?? {}),
                zoom: clamp((spec?.roi?.zoom ?? 1) * zoomMul, 0.8, 2.5),
              },
              keepWithinRoi: Boolean(spec?.keepWithinRoi),
              roundToEven,
            });

      return {
        ...baseCell,
        outX,
        outY,
        outW,
        outH,
        crop,
        zoomMul,
        borderRadius: radius,
        zIndex: idx + 1,
        ...(baseCell.fitContain
          ? {
              fitBox: computeFitBoxInsideRect({
                outX,
                outY,
                outW,
                outH,
                crop,
                roundToEven,
              }),
            }
          : {}),
      };
    });

    return {
      canvasWidth: W,
      canvasHeight: H,
      cells: animatedCells,
      state,
      hasAnimatedGeometry: true,
    };
  }

  // 2. ALTERNATING or SMART MODE
  const weights = state.focusWeights;
  const isLandscape = W > H;
  const rects: Array<{
    x: number;
    y: number;
    w: number;
    h: number;
    r: number;
    z: number;
  }> = [];

  if (cells.length === 1) {
    // 1-panel layout: smooth subtle inset card vs full-bleed breathing
    const w0 = weights[0] ?? 1;
    const insetMax = Math.max(padPx, Math.round(Math.min(W, H) * 0.04));
    const inset = roundToEven ? evenInt(insetMax * (1 - w0), 0) : insetMax * (1 - w0);
    const outW = roundToEven ? evenInt(W - inset * 2, 32) : W - inset * 2;
    const outH = roundToEven ? evenInt(H - inset * 2, 32) : H - inset * 2;
    rects.push({
      x: inset,
      y: inset,
      w: outW,
      h: outH,
      r: baseRadiusPx,
      z: 1,
    });
  } else if (cells.length === 2) {
    // 2-panel layout (creator + content, or 2 speakers, or split_screen)
    // weights[0] = focus on cell 0 (creator), weights[1] = focus on cell 1 (content/person2)
    const creatorFocus = clamp(weights[0] ?? 0, 0, 1);
    const shareA = clamp(config.stateACreatorShare ?? 0.3, 0.18, 0.78);
    const shareB = clamp(config.stateBCreatorShare ?? 0.65, 0.22, 0.82);

    const usableW = Math.max(64, W - 2 * padPx);
    const usableH = Math.max(64, H - 2 * padPx);

    if (arrangement === 'floating_focus') {
      const cardR =
        baseRadiusPx > 0
          ? baseRadiusPx
          : Math.round(18 * scaleRef);

      if (isLandscape) {
        // Horizontal Left/Right Reaction Cards:
        // State A (creatorFocus = 0): Creator smaller on left (30% w, 58% h centered vertically), Content large on right (66% w, 92% h)
        // State B (creatorFocus = 1): Creator expands left (62% w, 92% h), Content shrinks right (34% w, 58% h centered vertically)
        const availW = Math.max(64, usableW - gapPx);
        const w0 = lerp(availW * shareA, availW * shareB, creatorFocus);
        const w1 = availW - w0;
        const h0 = lerp(usableH * 0.62, usableH, creatorFocus);
        const h1 = lerp(usableH, usableH * 0.62, creatorFocus);
        const y0 = padPx + (usableH - h0) * 0.5;
        const y1 = padPx + (usableH - h1) * 0.5;

        const r0 = roundToEven ? evenInt(w0, 48) : w0;
        const r1 = availW - r0;
        const rh0 = roundToEven ? evenInt(h0, 48) : h0;
        const rh1 = roundToEven ? evenInt(h1, 48) : h1;
        const ry0 = roundToEven ? Math.round((padPx + (usableH - rh0) * 0.5) / 2) * 2 : y0;
        const ry1 = roundToEven ? Math.round((padPx + (usableH - rh1) * 0.5) / 2) * 2 : y1;

        rects.push(
          { x: padPx, y: ry0, w: r0, h: rh0, r: cardR, z: creatorFocus >= 0.5 ? 2 : 1 },
          { x: padPx + r0 + gapPx, y: ry1, w: r1, h: rh1, r: cardR, z: creatorFocus >= 0.5 ? 1 : 2 }
        );
      } else {
        // Vertical Top/Bottom Reaction Cards (smoothly changing width + height + centered x + y):
        // State A (creatorFocus = 0): Creator compact card at top-left/center (62% w, 30% h), Content full-width hero below (100% w, 68% h)
        // State B (creatorFocus = 1): Creator expands hero (100% w, 64% h), Content shrinks compact below (66% w, 34% h)
        const availH = Math.max(64, usableH - gapPx);
        const h0 = lerp(availH * shareA, availH * shareB, creatorFocus);
        const rh0 = roundToEven ? evenInt(h0, 48) : h0;
        const rh1 = availH - rh0;
        const w0 = lerp(usableW * 0.62, usableW, creatorFocus);
        const w1 = lerp(usableW, usableW * 0.64, creatorFocus);
        const rw0 = roundToEven ? evenInt(w0, 48) : w0;
        const rw1 = roundToEven ? evenInt(w1, 48) : w1;
        const rx0 = padPx + (usableW - rw0) * 0.5;
        const rx1 = padPx + (usableW - rw1) * 0.5;

        rects.push(
          {
            x: roundToEven ? Math.round(rx0 / 2) * 2 : rx0,
            y: padPx,
            w: rw0,
            h: rh0,
            r: cardR,
            z: creatorFocus >= 0.5 ? 2 : 1,
          },
          {
            x: roundToEven ? Math.round(rx1 / 2) * 2 : rx1,
            y: padPx + rh0 + gapPx,
            w: rw1,
            h: rh1,
            r: cardR,
            z: creatorFocus >= 0.5 ? 1 : 2,
          }
        );
      }
    } else {
      // 'split_swap': Seamless edge-to-edge split (or padded cards if gap > 0)
      const creatorShare = lerp(shareA, shareB, creatorFocus);
      const baseSideBySide =
        cells[0].outY === cells[1].outY && cells[0].outX !== cells[1].outX;
      const horizontalSplit = isLandscape || baseSideBySide;

      if (horizontalSplit) {
        const availW = Math.max(64, usableW - gapPx);
        const w0 = roundToEven ? evenInt(availW * creatorShare, 48) : availW * creatorShare;
        const w1 = availW - w0;
        rects.push(
          {
            x: padPx,
            y: padPx,
            w: w0,
            h: usableH,
            r: baseRadiusPx,
            z: creatorFocus >= 0.5 ? 2 : 1,
          },
          {
            x: padPx + w0 + gapPx,
            y: padPx,
            w: w1,
            h: usableH,
            r: baseRadiusPx,
            z: creatorFocus >= 0.5 ? 1 : 2,
          }
        );
      } else {
        const availH = Math.max(64, usableH - gapPx);
        const h0 = roundToEven ? evenInt(availH * creatorShare, 48) : availH * creatorShare;
        const h1 = availH - h0;
        rects.push(
          {
            x: padPx,
            y: padPx,
            w: usableW,
            h: h0,
            r: baseRadiusPx,
            z: creatorFocus >= 0.5 ? 2 : 1,
          },
          {
            x: padPx,
            y: padPx + h0 + gapPx,
            w: usableW,
            h: h1,
            r: baseRadiusPx,
            z: creatorFocus >= 0.5 ? 1 : 2,
          }
        );
      }
    }
  } else if (cells.length === 3) {
    // 3-panel layout (1+2 or 2+1 or 3 horizontal columns)
    const w0 = weights[0] ?? 0;
    const w1 = weights[1] ?? 0;
    const w2 = weights[2] ?? 0;
    const usableW = Math.max(96, W - 2 * padPx);
    const usableH = Math.max(96, H - 2 * padPx);

    if (isLandscape) {
      const availW = Math.max(96, usableW - gapPx * 2);
      const raw0 = 0.28 + 0.22 * w0;
      const raw1 = 0.28 + 0.22 * w1;
      const raw2 = 0.28 + 0.22 * w2;
      const sum = raw0 + raw1 + raw2;
      const cw0 = roundToEven ? evenInt((availW * raw0) / sum, 48) : (availW * raw0) / sum;
      const cw1 = roundToEven ? evenInt((availW * raw1) / sum, 48) : (availW * raw1) / sum;
      const cw2 = availW - cw0 - cw1;
      rects.push(
        { x: padPx, y: padPx, w: cw0, h: usableH, r: baseRadiusPx, z: 1 },
        { x: padPx + cw0 + gapPx, y: padPx, w: cw1, h: usableH, r: baseRadiusPx, z: 1 },
        { x: padPx + cw0 + cw1 + gapPx * 2, y: padPx, w: cw2, h: usableH, r: baseRadiusPx, z: 1 }
      );
    } else {
      // Detect 1 top + 2 bottom (three_speakers) vs 2 top + 1 bottom (two_speakers_content)
      const isOneTopTwoBot = cells[0].outW > W * 0.75 && cells[1].outY > 0;
      const availH = Math.max(96, usableH - gapPx);
      const availW = Math.max(96, usableW - gapPx);

      if (isOneTopTwoBot) {
        const topRatio = clamp(lerp(0.36, 0.58, w0), 0.3, 0.65);
        const botLeftRatio = clamp(0.5 + 0.16 * (w1 - w2), 0.32, 0.68);
        const topH = roundToEven ? evenInt(availH * topRatio, 48) : availH * topRatio;
        const botH = availH - topH;
        const leftW = roundToEven ? evenInt(availW * botLeftRatio, 48) : availW * botLeftRatio;
        const rightW = availW - leftW;
        rects.push(
          { x: padPx, y: padPx, w: usableW, h: topH, r: baseRadiusPx, z: 1 },
          { x: padPx, y: padPx + topH + gapPx, w: leftW, h: botH, r: baseRadiusPx, z: 1 },
          { x: padPx + leftW + gapPx, y: padPx + topH + gapPx, w: rightW, h: botH, r: baseRadiusPx, z: 1 }
        );
      } else {
        // 2 top + 1 bottom
        const topFocus = w0 + w1;
        const topRatio = clamp(lerp(0.34, 0.58, topFocus), 0.28, 0.65);
        const topLeftRatio = clamp(0.5 + 0.16 * (w0 - w1), 0.32, 0.68);
        const topH = roundToEven ? evenInt(availH * topRatio, 48) : availH * topRatio;
        const botH = availH - topH;
        const leftW = roundToEven ? evenInt(availW * topLeftRatio, 48) : availW * topLeftRatio;
        const rightW = availW - leftW;
        rects.push(
          { x: padPx, y: padPx, w: leftW, h: topH, r: baseRadiusPx, z: 1 },
          { x: padPx + leftW + gapPx, y: padPx, w: rightW, h: topH, r: baseRadiusPx, z: 1 },
          { x: padPx, y: padPx + topH + gapPx, w: usableW, h: botH, r: baseRadiusPx, z: 1 }
        );
      }
    }
  } else {
    // 4-panel 2x2 grid: smooth row + col split toward active quadrant
    const w0 = weights[0] ?? 0;
    const w1 = weights[1] ?? 0;
    const w2 = weights[2] ?? 0;
    const w3 = weights[3] ?? 0;
    const topWeight = w0 + w1;
    const botWeight = w2 + w3;
    const leftWeight = w0 + w2;
    const rightWeight = w1 + w3;

    const rowRatio = clamp(0.5 + 0.14 * (topWeight - botWeight), 0.34, 0.66);
    const colRatio = clamp(0.5 + 0.14 * (leftWeight - rightWeight), 0.34, 0.66);
    const usableW = Math.max(96, W - 2 * padPx - gapPx);
    const usableH = Math.max(96, H - 2 * padPx - gapPx);

    const leftW = roundToEven ? evenInt(usableW * colRatio, 48) : usableW * colRatio;
    const rightW = usableW - leftW;
    const topH = roundToEven ? evenInt(usableH * rowRatio, 48) : usableH * rowRatio;
    const botH = usableH - topH;

    rects.push(
      { x: padPx, y: padPx, w: leftW, h: topH, r: baseRadiusPx, z: 1 },
      { x: padPx + leftW + gapPx, y: padPx, w: rightW, h: topH, r: baseRadiusPx, z: 1 },
      { x: padPx, y: padPx + topH + gapPx, w: leftW, h: botH, r: baseRadiusPx, z: 1 },
      { x: padPx + leftW + gapPx, y: padPx + topH + gapPx, w: rightW, h: botH, r: baseRadiusPx, z: 1 }
    );
  }

  const animatedCells: AnimatedCompositionCell[] = cells.map((baseCell, idx) => {
    const spec = cellSpecs[idx];
    const rect = rects[idx] ?? {
      x: baseCell.outX,
      y: baseCell.outY,
      w: baseCell.outW,
      h: baseCell.outH,
      r: baseRadiusPx,
      z: 1,
    };
    const ov = getElemOverride(baseCell.id);
    const enabled = isElemEnabled(baseCell.id);
    const cellWeight = clamp(weights[idx] ?? 0, 0, 1);

    const radius =
      typeof ov?.borderRadius === 'number'
        ? Math.round(ov.borderRadius * scaleRef)
        : rect.r;

    const baseScaleA = ov?.stateAScale ?? 1;
    const highlightBoost =
      typeof ov?.stateBScale === 'number'
        ? ov.stateBScale
        : 1 + config.zoomIntensity;
    const zoomMul = enabled ? lerp(baseScaleA, highlightBoost, cellWeight) : 1;

    const crop =
      baseCell.fitContain && spec?.fixedCrop
        ? spec.fixedCrop
        : computeCoverCropRect({
            srcWidth,
            srcHeight,
            targetWidth: rect.w,
            targetHeight: rect.h,
            roi: {
              ...(spec?.roi ?? {}),
              zoom: clamp((spec?.roi?.zoom ?? 1) * zoomMul, 0.8, 2.5),
            },
            keepWithinRoi: Boolean(spec?.keepWithinRoi),
            roundToEven,
          });

    return {
      ...baseCell,
      outX: rect.x,
      outY: rect.y,
      outW: rect.w,
      outH: rect.h,
      crop,
      zoomMul,
      borderRadius: radius,
      zIndex: rect.z,
      ...(baseCell.fitContain
        ? {
            fitBox: computeFitBoxInsideRect({
              outX: rect.x,
              outY: rect.y,
              outW: rect.w,
              outH: rect.h,
              crop,
              roundToEven,
            }),
          }
        : {}),
    };
  });

  return {
    canvasWidth: W,
    canvasHeight: H,
    cells: animatedCells,
    state,
    hasAnimatedGeometry: true,
  };
}

function interpolateSplitScreenKf(
  person: SplitPersonSettings,
  relTimeSec: number
): { x: number; y: number; faceHeight: number } {
  const kfs =
    person.keyframes && person.keyframes.length > 0
      ? person.keyframes
      : [{ t: 0, x: 0.5, y: 0.45, faceHeight: 0.24 }];
  if (kfs.length === 1 || relTimeSec <= kfs[0].t) {
    return {
      x: kfs[0].x,
      y: kfs[0].y,
      faceHeight: kfs[0].faceHeight || 0.24,
    };
  }
  const last = kfs[kfs.length - 1];
  if (relTimeSec >= last.t) {
    return {
      x: last.x,
      y: last.y,
      faceHeight: last.faceHeight || 0.24,
    };
  }
  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i];
    const b = kfs[i + 1];
    if (relTimeSec >= a.t && relTimeSec <= b.t) {
      const span = Math.max(0.001, b.t - a.t);
      const alpha = (relTimeSec - a.t) / span;
      return {
        x: lerp(a.x, b.x, alpha),
        y: lerp(a.y, b.y, alpha),
        faceHeight: lerp(a.faceHeight || 0.24, b.faceHeight || 0.24, alpha),
      };
    }
  }
  return { x: last.x, y: last.y, faceHeight: last.faceHeight || 0.24 };
}

export function buildSplitScreenBaseAndSpecs(params: {
  splitScreen: SplitScreenConfig;
  srcWidth: number;
  srcHeight: number;
  relTimeSec: number;
  roundToEven?: boolean;
}): { frame: CompositionLayoutFrame; cellSpecs: CompositionCellSpec[] } {
  const { splitScreen, srcWidth, srcHeight, relTimeSec, roundToEven = false } = params;
  const topPerson = splitScreen.swapPositions ? splitScreen.bottom : splitScreen.top;
  const botPerson = splitScreen.swapPositions ? splitScreen.top : splitScreen.bottom;

  const buildSpec = (
    id: 'person1' | 'person2',
    label: string,
    person: SplitPersonSettings
  ): CompositionCellSpec => {
    const kf = interpolateSplitScreenKf(person, relTimeSec);
    return {
      id,
      label,
      keepWithinRoi: false,
      roi: {
        x: clamp(kf.x - 0.24, 0, 0.52),
        y: 0.05,
        width: 0.48,
        height: 0.9,
        faceCx: clamp(kf.x, 0.05, 0.95),
        faceCy: clamp(kf.y, 0.08, 0.92),
        faceHeight: clamp(kf.faceHeight || 0.24, 0.06, 0.7),
        zoom: clamp(person.zoom || 1, 0.8, 2.2),
        offsetX: clamp(person.offsetX || 0, -0.4, 0.4),
        offsetY: clamp(person.offsetY || 0, -0.4, 0.4),
      },
    };
  };

  const spec1 = buildSpec('person1', 'Pessoa 1', topPerson);
  const spec2 = buildSpec('person2', 'Pessoa 2', botPerson);

  const frame: CompositionLayoutFrame = {
    canvasWidth: 1080,
    canvasHeight: 1920,
    layoutMode: 'two_speakers',
    topHeight: 960,
    bottomHeight: 960,
    cells: [
      {
        id: 'person1',
        label: spec1.label,
        outX: 0,
        outY: 0,
        outW: 1080,
        outH: 960,
        crop: computeCoverCropRect({
          srcWidth,
          srcHeight,
          targetWidth: 1080,
          targetHeight: 960,
          roi: spec1.roi,
          keepWithinRoi: false,
          roundToEven,
        }),
      },
      {
        id: 'person2',
        label: spec2.label,
        outX: 0,
        outY: 960,
        outW: 1080,
        outH: 960,
        crop: computeCoverCropRect({
          srcWidth,
          srcHeight,
          targetWidth: 1080,
          targetHeight: 960,
          roi: spec2.roi,
          keepWithinRoi: false,
          roundToEven,
        }),
      },
    ],
  };

  return { frame, cellSpecs: [spec1, spec2] };
}
