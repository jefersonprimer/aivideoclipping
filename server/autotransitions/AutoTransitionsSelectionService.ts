import crypto from 'crypto';
import type {
  AutoTransitionAnalysisCache,
  AutoTransitionAnalysisMoment,
  AutoTransitionCategory,
  AutoTransitionConfig,
  AutoTransitionDirection,
  AutoTransitionEvent,
  AutoTransitionIntensity,
  AutoTransitionMomentKind,
  AutoTransitionSnapshot,
  AutoTransitionStyle,
  AutoTransitionType,
  AutoZoomKeyframe,
} from '../types.ts';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export interface TransitionPresetMeta {
  type: AutoTransitionType;
  label: string;
  category: AutoTransitionCategory;
  description: string;
  defaultDurationSec: number;
  supportedDirections: AutoTransitionDirection[];
  defaultDirection: AutoTransitionDirection;
  isZoomBased: boolean;
  isBoundaryOnly?: 'start' | 'end';
}

export const TRANSITION_LIBRARY: TransitionPresetMeta[] = [
  // Basic Transitions
  {
    type: 'cross_dissolve',
    label: 'Cross Dissolve',
    category: 'basic',
    description: 'Fusão suave entre duas cenas ou assuntos.',
    defaultDurationSec: 0.45,
    supportedDirections: ['auto'],
    defaultDirection: 'auto',
    isZoomBased: false,
  },
  {
    type: 'fade_in',
    label: 'Fade In',
    category: 'basic',
    description: 'Aparição gradual na abertura do vídeo.',
    defaultDurationSec: 0.45,
    supportedDirections: ['in'],
    defaultDirection: 'in',
    isZoomBased: false,
    isBoundaryOnly: 'start',
  },
  {
    type: 'fade_out',
    label: 'Fade Out',
    category: 'basic',
    description: 'Desvanecimento elegante no encerramento.',
    defaultDurationSec: 0.5,
    supportedDirections: ['out'],
    defaultDirection: 'out',
    isZoomBased: false,
    isBoundaryOnly: 'end',
  },
  {
    type: 'dip_to_black',
    label: 'Dip to Black',
    category: 'basic',
    description: 'Breve passagem pelo preto para indicar pausa ou mudança temporal.',
    defaultDurationSec: 0.55,
    supportedDirections: ['auto'],
    defaultDirection: 'auto',
    isZoomBased: false,
  },
  {
    type: 'dip_to_white',
    label: 'Dip to White',
    category: 'basic',
    description: 'Flash suave em branco para viradas luminosas e flashbacks.',
    defaultDurationSec: 0.45,
    supportedDirections: ['auto'],
    defaultDirection: 'auto',
    isZoomBased: false,
  },

  // Motion Transitions
  {
    type: 'smooth_zoom_in',
    label: 'Smooth Zoom In',
    category: 'motion',
    description: 'Aproximação contínua e orgânica no ponto de corte.',
    defaultDurationSec: 0.38,
    supportedDirections: ['in'],
    defaultDirection: 'in',
    isZoomBased: true,
  },
  {
    type: 'smooth_zoom_out',
    label: 'Smooth Zoom Out',
    category: 'motion',
    description: 'Afastamento fluido para revelar o próximo plano.',
    defaultDurationSec: 0.4,
    supportedDirections: ['out'],
    defaultDirection: 'out',
    isZoomBased: true,
  },
  {
    type: 'swipe_left',
    label: 'Swipe Left',
    category: 'motion',
    description: 'Deslizamento lateral rápido para a esquerda.',
    defaultDurationSec: 0.35,
    supportedDirections: ['left'],
    defaultDirection: 'left',
    isZoomBased: false,
  },
  {
    type: 'swipe_right',
    label: 'Swipe Right',
    category: 'motion',
    description: 'Deslizamento lateral rápido para a direita.',
    defaultDurationSec: 0.35,
    supportedDirections: ['right'],
    defaultDirection: 'right',
    isZoomBased: false,
  },
  {
    type: 'slide_up',
    label: 'Slide Up',
    category: 'motion',
    description: 'Entrada vertical de baixo para cima com energia moderna.',
    defaultDurationSec: 0.38,
    supportedDirections: ['up'],
    defaultDirection: 'up',
    isZoomBased: false,
  },
  {
    type: 'slide_down',
    label: 'Slide Down',
    category: 'motion',
    description: 'Entrada vertical de cima para baixo.',
    defaultDurationSec: 0.38,
    supportedDirections: ['down'],
    defaultDirection: 'down',
    isZoomBased: false,
  },

  // Dynamic Transitions
  {
    type: 'zoom_blur',
    label: 'Zoom Blur',
    category: 'dynamic',
    description: 'Zoom ágil com desfoque óptico no pico do corte.',
    defaultDurationSec: 0.32,
    supportedDirections: ['in', 'out'],
    defaultDirection: 'in',
    isZoomBased: true,
  },
  {
    type: 'motion_blur',
    label: 'Motion Blur',
    category: 'dynamic',
    description: 'Desfoque direcional rápido que disfarça cortes dinâmicos.',
    defaultDurationSec: 0.3,
    supportedDirections: ['auto', 'left', 'right'],
    defaultDirection: 'auto',
    isZoomBased: false,
  },
  {
    type: 'whip_pan',
    label: 'Whip Pan',
    category: 'dynamic',
    description: 'Chicote lateral de câmera com rastro de movimento.',
    defaultDurationSec: 0.3,
    supportedDirections: ['left', 'right', 'auto'],
    defaultDirection: 'left',
    isZoomBased: false,
  },
  {
    type: 'push_transition',
    label: 'Push Transition',
    category: 'dynamic',
    description: 'Nova cena empurra a anterior para fora do quadro.',
    defaultDurationSec: 0.36,
    supportedDirections: ['left', 'right', 'up', 'down', 'auto'],
    defaultDirection: 'left',
    isZoomBased: false,
  },

  // Cinematic Transitions
  {
    type: 'film_dissolve',
    label: 'Film Dissolve',
    category: 'cinematic',
    description: 'Dissolução orgânica com contraste cinematográfico.',
    defaultDurationSec: 0.65,
    supportedDirections: ['auto'],
    defaultDirection: 'auto',
    isZoomBased: false,
  },
  {
    type: 'soft_blur',
    label: 'Soft Blur',
    category: 'cinematic',
    description: 'Desfoque suave intermediário para transições delicadas.',
    defaultDurationSec: 0.48,
    supportedDirections: ['auto'],
    defaultDirection: 'auto',
    isZoomBased: false,
  },
  {
    type: 'light_leak',
    label: 'Light Leak',
    category: 'cinematic',
    description: 'Brilho quente de película que atravessa o corte.',
    defaultDurationSec: 0.55,
    supportedDirections: ['auto', 'left', 'right'],
    defaultDirection: 'auto',
    isZoomBased: false,
  },
];

const TRANSITION_META_MAP = new Map<AutoTransitionType, TransitionPresetMeta>(
  TRANSITION_LIBRARY.map((item) => [item.type, item])
);

const VALID_TYPES = new Set<AutoTransitionType>(TRANSITION_LIBRARY.map((m) => m.type));
const VALID_STYLES = new Set<AutoTransitionStyle>(['cinematic', 'modern', 'minimal', 'dynamic']);
const VALID_INTENSITIES = new Set<AutoTransitionIntensity>(['subtle', 'balanced', 'dynamic']);
const VALID_DIRECTIONS = new Set<AutoTransitionDirection>([
  'auto',
  'left',
  'right',
  'up',
  'down',
  'in',
  'out',
]);
const VALID_MOMENT_KINDS = new Set<AutoTransitionMomentKind>([
  'clip_start',
  'clip_end',
  'scene_change',
  'camera_shift',
  'environment_change',
  'topic_change',
  'gameplay_switch',
  'story_beat',
  'time_passage',
  'speech_cut',
  'manual',
]);

export function getTransitionMeta(type: AutoTransitionType): TransitionPresetMeta {
  return TRANSITION_META_MAP.get(type) ?? TRANSITION_LIBRARY[0];
}

export function isZoomTransitionType(type: AutoTransitionType): boolean {
  return getTransitionMeta(type).isZoomBased;
}

export function createDefaultAutoTransitionConfig(
  overrides: Partial<AutoTransitionConfig> = {}
): AutoTransitionConfig {
  return {
    enabled: Boolean(overrides.enabled),
    style: VALID_STYLES.has(overrides.style as AutoTransitionStyle)
      ? (overrides.style as AutoTransitionStyle)
      : 'modern',
    defaultDurationSec:
      typeof overrides.defaultDurationSec === 'number' &&
      Number.isFinite(overrides.defaultDurationSec)
        ? Number(clamp(overrides.defaultDurationSec, 0.15, 1.5).toFixed(2))
        : 0.4,
    intensity: VALID_INTENSITIES.has(overrides.intensity as AutoTransitionIntensity)
      ? (overrides.intensity as AutoTransitionIntensity)
      : 'balanced',
    smartSelection: overrides.smartSelection !== false,
    preserveDryCutsOnFastPace: overrides.preserveDryCutsOnFastPace !== false,
    avoidZoomConflict: overrides.avoidZoomConflict !== false,
    events: Array.isArray(overrides.events) ? overrides.events : [],
    draftEvents: Array.isArray(overrides.draftEvents) ? overrides.draftEvents : undefined,
    hasPendingDraft: Boolean(overrides.hasPendingDraft),
    undoStack: Array.isArray(overrides.undoStack) ? overrides.undoStack.slice(-25) : [],
    redoStack: Array.isArray(overrides.redoStack) ? overrides.redoStack.slice(-25) : [],
    analysisCache: overrides.analysisCache,
    status: overrides.status ?? 'idle',
    progressPct: overrides.progressPct,
    progressStage: overrides.progressStage,
    progressMessage: overrides.progressMessage,
    lastGeneratedAt: overrides.lastGeneratedAt,
    lastSeed: overrides.lastSeed,
    error: overrides.error,
  };
}

export function sanitizeAutoTransitionEvent(
  raw: unknown,
  clipDurationSec?: number
): AutoTransitionEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const type: AutoTransitionType = VALID_TYPES.has(obj.type as AutoTransitionType)
    ? (obj.type as AutoTransitionType)
    : 'cross_dissolve';
  const meta = getTransitionMeta(type);
  const maxDur = typeof clipDurationSec === 'number' && clipDurationSec > 0 ? clipDurationSec : 3600;

  let startSec = Number(obj.startSec);
  if (!Number.isFinite(startSec)) startSec = type === 'fade_in' ? 0 : type === 'fade_out' ? maxDur : maxDur * 0.5;
  if (type === 'fade_in') startSec = 0;
  else if (type === 'fade_out') startSec = maxDur;
  else startSec = clamp(startSec, 0.1, Math.max(0.2, maxDur - 0.1));

  const rawDur = Number(obj.durationSec);
  const durationSec = Number(
    clamp(
      Number.isFinite(rawDur) ? rawDur : meta.defaultDurationSec,
      0.15,
      Math.min(1.5, Math.max(0.2, maxDur * 0.45))
    ).toFixed(2)
  );

  const rawDir = obj.direction as AutoTransitionDirection;
  const direction: AutoTransitionDirection =
    VALID_DIRECTIONS.has(rawDir) &&
    (meta.supportedDirections.includes(rawDir) || rawDir === 'auto')
      ? rawDir
      : meta.defaultDirection;

  const intensity: AutoTransitionIntensity = VALID_INTENSITIES.has(
    obj.intensity as AutoTransitionIntensity
  )
    ? (obj.intensity as AutoTransitionIntensity)
    : 'balanced';

  const momentKind: AutoTransitionMomentKind = VALID_MOMENT_KINDS.has(
    obj.momentKind as AutoTransitionMomentKind
  )
    ? (obj.momentKind as AutoTransitionMomentKind)
    : 'manual';

  return {
    id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `tr-${crypto.randomUUID().slice(0, 8)}`,
    clipId: typeof obj.clipId === 'string' ? obj.clipId : '',
    startSec: Number(startSec.toFixed(3)),
    durationSec,
    type,
    category: meta.category,
    direction,
    intensity,
    momentKind,
    reason:
      typeof obj.reason === 'string' && obj.reason.trim()
        ? obj.reason.trim().slice(0, 180)
        : meta.description,
    confidence: Number.isFinite(Number(obj.confidence))
      ? Number(clamp(Number(obj.confidence), 0.1, 1).toFixed(2))
      : 0.85,
    enabled: obj.enabled !== false,
    isManual: Boolean(obj.isManual),
  };
}

export function sanitizeAutoTransitionConfig(
  raw: unknown,
  clipDurationSec?: number
): AutoTransitionConfig {
  if (!raw || typeof raw !== 'object') {
    return createDefaultAutoTransitionConfig();
  }
  const obj = raw as Partial<AutoTransitionConfig>;
  const base = createDefaultAutoTransitionConfig(obj);
  base.events = (obj.events ?? [])
    .map((ev) => sanitizeAutoTransitionEvent(ev, clipDurationSec))
    .filter((ev): ev is AutoTransitionEvent => ev !== null)
    .sort((a, b) => a.startSec - b.startSec);

  if (Array.isArray(obj.draftEvents)) {
    base.draftEvents = obj.draftEvents
      .map((ev) => sanitizeAutoTransitionEvent(ev, clipDurationSec))
      .filter((ev): ev is AutoTransitionEvent => ev !== null)
      .sort((a, b) => a.startSec - b.startSec);
  }
  return base;
}

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function hasActiveZoomNear(timeSec: number, zoomKeyframes?: AutoZoomKeyframe[]): boolean {
  if (!zoomKeyframes?.length) return false;
  return zoomKeyframes.some(
    (kf) =>
      kf.enabled &&
      kf.peakZoom > 1.005 &&
      timeSec >= kf.startSec - 0.5 &&
      timeSec <= kf.endSec + 0.5
  );
}

function pickCandidatePoolForMoment(params: {
  kind: AutoTransitionMomentKind;
  style: AutoTransitionStyle;
  isFastPaced: boolean;
  smartSelection: boolean;
  avoidZoom: boolean;
}): AutoTransitionType[] {
  const { kind, style, isFastPaced, smartSelection, avoidZoom } = params;

  const filterZoom = (pool: AutoTransitionType[]): AutoTransitionType[] => {
    if (!avoidZoom) return pool;
    const filtered = pool.filter((t) => !isZoomTransitionType(t));
    return filtered.length ? filtered : ['cross_dissolve', 'soft_blur'];
  };

  if (!smartSelection) {
    switch (style) {
      case 'cinematic':
        return ['film_dissolve', 'cross_dissolve', 'light_leak'];
      case 'minimal':
        return ['cross_dissolve', 'soft_blur'];
      case 'dynamic':
        return filterZoom(['whip_pan', 'swipe_left', 'zoom_blur', 'motion_blur', 'push_transition']);
      case 'modern':
      default:
        return filterZoom(['cross_dissolve', 'smooth_zoom_in', 'swipe_left', 'slide_up']);
    }
  }

  switch (kind) {
    case 'clip_start':
      return ['fade_in'];
    case 'clip_end':
      return ['fade_out'];
    case 'scene_change':
      if (style === 'cinematic') return ['film_dissolve', 'cross_dissolve', 'soft_blur'];
      if (style === 'dynamic') return filterZoom(['cross_dissolve', 'motion_blur', 'swipe_right']);
      return ['cross_dissolve', 'soft_blur'];
    case 'camera_shift':
      if (isFastPaced) return filterZoom(['smooth_zoom_in', 'cross_dissolve']);
      if (style === 'cinematic') return filterZoom(['soft_blur', 'smooth_zoom_in', 'cross_dissolve']);
      return filterZoom(['smooth_zoom_in', 'smooth_zoom_out', 'cross_dissolve']);
    case 'environment_change':
      if (style === 'cinematic') return ['film_dissolve', 'light_leak', 'cross_dissolve'];
      if (style === 'dynamic') return ['light_leak', 'push_transition', 'cross_dissolve'];
      return ['cross_dissolve', 'film_dissolve'];
    case 'gameplay_switch':
      if (style === 'minimal') return ['cross_dissolve', 'swipe_left'];
      return filterZoom(['swipe_left', 'swipe_right', 'whip_pan', 'motion_blur']);
    case 'time_passage':
      if (style === 'dynamic') return ['dip_to_white', 'dip_to_black', 'light_leak'];
      return ['dip_to_black', 'dip_to_white', 'cross_dissolve'];
    case 'story_beat':
      if (style === 'cinematic') return ['film_dissolve', 'light_leak', 'soft_blur'];
      if (style === 'dynamic') return filterZoom(['light_leak', 'zoom_blur', 'film_dissolve']);
      return ['film_dissolve', 'soft_blur', 'light_leak'];
    case 'topic_change':
      if (style === 'minimal') return ['cross_dissolve', 'soft_blur'];
      if (style === 'cinematic') return ['film_dissolve', 'light_leak', 'cross_dissolve'];
      return ['slide_up', 'push_transition', 'swipe_left', 'cross_dissolve'];
    case 'speech_cut':
      if (isFastPaced) return filterZoom(['cross_dissolve', 'soft_blur']);
      return filterZoom(['smooth_zoom_in', 'cross_dissolve', 'soft_blur']);
    default:
      return ['cross_dissolve'];
  }
}

function durationScaleFactor(
  intensity: AutoTransitionIntensity,
  style: AutoTransitionStyle,
  isFastPaced: boolean
): number {
  let factor = intensity === 'subtle' ? 0.78 : intensity === 'dynamic' ? 1.12 : 1.0;
  if (style === 'cinematic') factor *= 1.2;
  else if (style === 'dynamic') factor *= 0.86;
  else if (style === 'minimal') factor *= 0.82;
  if (isFastPaced) factor *= 0.72;
  return factor;
}

export function selectAutoTransitions(params: {
  clipId: string;
  durationSec: number;
  analysis: AutoTransitionAnalysisCache;
  config: AutoTransitionConfig;
  activeZoomKeyframes?: AutoZoomKeyframe[];
  seed?: number;
}): {
  events: AutoTransitionEvent[];
  analysisCache: AutoTransitionAnalysisCache;
} {
  const { clipId, durationSec, analysis, config, activeZoomKeyframes, seed } = params;
  const rng = typeof seed === 'number' ? mulberry32(seed) : null;
  const isRandomized = rng !== null;

  const style = config.style;
  const intensity = config.intensity;
  const baseDur = clamp(config.defaultDurationSec, 0.15, 1.5);
  const scale = durationScaleFactor(intensity, style, analysis.isFastPaced);

  const minSpacingSec =
    style === 'minimal'
      ? 6.0
      : style === 'cinematic'
        ? 4.2
        : style === 'modern'
          ? 3.2
          : 2.5;

  // Never spam transitions: keep ratio bounded and preserve dry cuts!
  const densityDivisor =
    style === 'minimal'
      ? 14
      : style === 'cinematic'
        ? 9
        : style === 'dynamic'
          ? 6
          : 8;
  const maxMidTransitions = Math.max(
    1,
    Math.min(12, Math.round(durationSec / densityDivisor) + (intensity === 'dynamic' ? 1 : 0))
  );

  let dryCutsPreserved = 0;
  const midCandidates: AutoTransitionAnalysisMoment[] = [];

  const preserveDry = config.preserveDryCutsOnFastPace !== false;

  for (const m of analysis.moments) {
    if (m.kind === 'clip_start' || m.kind === 'clip_end') continue;

    // Rule: Rapid cuts / fast React / Shorts cuts remain dry cuts unless high-significance switch
    if (
      preserveDry &&
      m.isFastCut &&
      (m.kind === 'camera_shift' || m.kind === 'speech_cut') &&
      m.confidence < 0.85
    ) {
      dryCutsPreserved++;
      continue;
    }

    if (style === 'minimal' && m.confidence < 0.76) {
      dryCutsPreserved++;
      continue;
    }

    // Even in fast-paced videos, preserve cuts as dry cuts so rhythm stays punchy
    if (preserveDry && analysis.isFastPaced && m.kind === 'scene_change' && m.confidence < 0.79) {
      dryCutsPreserved++;
      continue;
    }

    midCandidates.push(m);
  }

  // Score moments so the most impactful cuts receive transitions while others stay dry cuts
  const scored = midCandidates
    .map((m) => {
      let priority = m.confidence;
      if (m.kind === 'gameplay_switch' || m.kind === 'environment_change') priority += 0.16;
      else if (m.kind === 'topic_change' || m.kind === 'story_beat') priority += 0.12;
      else if (m.kind === 'time_passage') priority += 0.1;
      else if (m.kind === 'speech_cut') priority -= 0.14;
      if (rng) priority += (rng() - 0.5) * 0.14;
      return { moment: m, priority };
    })
    .sort((a, b) => b.priority - a.priority);

  const chosenMoments: AutoTransitionAnalysisMoment[] = [];
  for (const item of scored) {
    if (chosenMoments.length >= maxMidTransitions) {
      dryCutsPreserved++;
      continue;
    }
    const tooClose = chosenMoments.some(
      (existing) => Math.abs(existing.timeSec - item.moment.timeSec) < minSpacingSec
    );
    if (tooClose || item.moment.timeSec < 0.7 || item.moment.timeSec > durationSec - 0.7) {
      dryCutsPreserved++;
      continue;
    }
    chosenMoments.push(item.moment);
  }

  chosenMoments.sort((a, b) => a.timeSec - b.timeSec);

  const events: AutoTransitionEvent[] = [];

  // Optional cinematic/intro Fade In & Fade Out
  const startMoment = analysis.moments.find((m) => m.kind === 'clip_start');
  const endMoment = analysis.moments.find((m) => m.kind === 'clip_end');
  if (startMoment && (style === 'cinematic' || (isRandomized && rng && rng() > 0.55))) {
    events.push({
      id: `tr-${crypto.randomUUID().slice(0, 8)}`,
      clipId,
      startSec: 0,
      durationSec: Number(clamp(baseDur * (style === 'cinematic' ? 1.1 : 0.85), 0.2, 0.9).toFixed(2)),
      type: 'fade_in',
      category: 'basic',
      direction: 'in',
      intensity,
      momentKind: 'clip_start',
      reason: 'Abertura suave em Fade In para início cinematográfico.',
      confidence: startMoment.confidence,
      enabled: true,
    });
  }

  for (let idx = 0; idx < chosenMoments.length; idx++) {
    const m = chosenMoments[idx];
    const avoidZoom =
      config.avoidZoomConflict !== false &&
      (m.hasActiveZoomNearby || hasActiveZoomNear(m.timeSec, activeZoomKeyframes));
    const pool = pickCandidatePoolForMoment({
      kind: m.kind,
      style,
      isFastPaced: analysis.isFastPaced,
      smartSelection: config.smartSelection,
      avoidZoom,
    });

    const pickIdx = rng ? Math.floor(rng() * pool.length) : idx % Math.max(1, pool.length === 1 ? 1 : Math.min(2, pool.length));
    const chosenType = pool[clamp(pickIdx, 0, pool.length - 1)];
    const meta = getTransitionMeta(chosenType);

    const durJitter = rng ? 0.88 + rng() * 0.24 : 1;
    const rawDuration = baseDur * 0.55 + meta.defaultDurationSec * 0.45;
    const finalDuration = Number(
      clamp(rawDuration * scale * durJitter, 0.15, Math.min(1.5, durationSec * 0.25)).toFixed(2)
    );

    let direction = meta.defaultDirection;
    if (meta.supportedDirections.length > 1) {
      if (rng) {
        const choices = meta.supportedDirections.filter((d) => d !== 'auto');
        direction = choices.length ? choices[Math.floor(rng() * choices.length)] : meta.defaultDirection;
      } else if (chosenType === 'push_transition') {
        direction = idx % 2 === 0 ? 'left' : 'right';
      }
    }

    const antiZoomNote =
      avoidZoom && (m.kind === 'camera_shift' || m.kind === 'speech_cut')
        ? ' (Ajustado para evitar conflito com Auto Zoom ativo)'
        : '';

    events.push({
      id: `tr-${crypto.randomUUID().slice(0, 8)}`,
      clipId,
      startSec: Number(m.timeSec.toFixed(3)),
      durationSec: finalDuration,
      type: chosenType,
      category: meta.category,
      direction,
      intensity,
      momentKind: m.kind,
      reason: `${m.reason}${antiZoomNote}`,
      confidence: m.confidence,
      enabled: true,
    });
  }

  if (endMoment && (style === 'cinematic' || (isRandomized && rng && rng() > 0.6))) {
    events.push({
      id: `tr-${crypto.randomUUID().slice(0, 8)}`,
      clipId,
      startSec: Number(durationSec.toFixed(3)),
      durationSec: Number(clamp(baseDur * (style === 'cinematic' ? 1.15 : 0.9), 0.25, 1.0).toFixed(2)),
      type: 'fade_out',
      category: 'basic',
      direction: 'out',
      intensity,
      momentKind: 'clip_end',
      reason: 'Fechamento elegante em Fade Out no encerramento do clipe.',
      confidence: endMoment.confidence,
      enabled: true,
    });
  }

  return {
    events: events.sort((a, b) => a.startSec - b.startSec),
    analysisCache: {
      ...analysis,
      dryCutsPreservedCount: dryCutsPreserved,
    },
  };
}

function pushUndoSnapshot(config: AutoTransitionConfig, label: string): AutoTransitionConfig {
  const snapshot: AutoTransitionSnapshot = {
    id: `tr-snap-${crypto.randomUUID().slice(0, 8)}`,
    label,
    createdAt: new Date().toISOString(),
    events: config.events.map((e) => ({ ...e })),
  };
  return {
    ...config,
    undoStack: [...(config.undoStack ?? []).slice(-24), snapshot],
    redoStack: [],
  };
}

export type AutoTransitionsActionPayload =
  | { action: 'apply_draft' }
  | { action: 'discard_draft' }
  | { action: 'remove_all' }
  | { action: 'undo' }
  | { action: 'redo' }
  | { action: 'delete_event'; eventId: string }
  | {
      action: 'add_manual_event';
      event: Partial<AutoTransitionEvent> & { startSec: number; type: AutoTransitionType };
    }
  | {
      action: 'update_event';
      eventId: string;
      patch: Partial<AutoTransitionEvent>;
    };

export function applyAutoTransitionsAction(params: {
  config: AutoTransitionConfig;
  clipId: string;
  clipDurationSec: number;
  payload: AutoTransitionsActionPayload;
}): AutoTransitionConfig {
  const { clipId, clipDurationSec, payload } = params;
  let config = sanitizeAutoTransitionConfig(params.config, clipDurationSec);

  switch (payload.action) {
    case 'apply_draft': {
      if (!config.hasPendingDraft || !config.draftEvents) return config;
      const draftEvents = config.draftEvents;
      config = pushUndoSnapshot(config, 'Aplicar rascunho de transições');
      return {
        ...config,
        enabled: true,
        events: draftEvents.map((e) => ({ ...e })),
        draftEvents: undefined,
        hasPendingDraft: false,
        status: 'ready',
      };
    }

    case 'discard_draft': {
      return {
        ...config,
        draftEvents: undefined,
        hasPendingDraft: false,
        status: config.events.length ? 'ready' : 'idle',
      };
    }

    case 'remove_all': {
      config = pushUndoSnapshot(config, 'Remover todas as transições');
      return {
        ...config,
        events: [],
        draftEvents: undefined,
        hasPendingDraft: false,
      };
    }

    case 'delete_event': {
      const targetList =
        config.hasPendingDraft && config.draftEvents ? config.draftEvents : config.events;
      if (!targetList.some((e) => e.id === payload.eventId)) return config;

      if (config.hasPendingDraft && config.draftEvents) {
        return {
          ...config,
          draftEvents: config.draftEvents.filter((e) => e.id !== payload.eventId),
        };
      }
      config = pushUndoSnapshot(config, 'Remover transição');
      return {
        ...config,
        events: config.events.filter((e) => e.id !== payload.eventId),
      };
    }

    case 'add_manual_event': {
      const sanitized = sanitizeAutoTransitionEvent(
        {
          ...payload.event,
          clipId,
          momentKind: 'manual',
          isManual: true,
          enabled: true,
          intensity: payload.event.intensity ?? config.intensity,
          durationSec: payload.event.durationSec ?? config.defaultDurationSec,
        },
        clipDurationSec
      );
      if (!sanitized) return config;

      if (config.hasPendingDraft && config.draftEvents) {
        return {
          ...config,
          draftEvents: [...config.draftEvents, sanitized].sort((a, b) => a.startSec - b.startSec),
        };
      }
      config = pushUndoSnapshot(config, `Adicionar ${getTransitionMeta(sanitized.type).label}`);
      return {
        ...config,
        enabled: true,
        events: [...config.events, sanitized].sort((a, b) => a.startSec - b.startSec),
      };
    }

    case 'update_event': {
      const updateList = (list: AutoTransitionEvent[]) =>
        list
          .map((ev) => {
            if (ev.id !== payload.eventId) return ev;
            return (
              sanitizeAutoTransitionEvent(
                {
                  ...ev,
                  ...payload.patch,
                  id: ev.id,
                  clipId,
                },
                clipDurationSec
              ) ?? ev
            );
          })
          .sort((a, b) => a.startSec - b.startSec);

      if (config.hasPendingDraft && config.draftEvents) {
        return {
          ...config,
          draftEvents: updateList(config.draftEvents),
        };
      }
      config = pushUndoSnapshot(config, 'Editar transição');
      return {
        ...config,
        events: updateList(config.events),
      };
    }

    case 'undo': {
      const undoStack = [...(config.undoStack ?? [])];
      const prev = undoStack.pop();
      if (!prev) return config;
      const redoSnap: AutoTransitionSnapshot = {
        id: `tr-redo-${crypto.randomUUID().slice(0, 8)}`,
        label: prev.label,
        createdAt: new Date().toISOString(),
        events: config.events.map((e) => ({ ...e })),
      };
      return {
        ...config,
        events: prev.events.map((e) => ({ ...e })),
        undoStack,
        redoStack: [...(config.redoStack ?? []).slice(-24), redoSnap],
      };
    }

    case 'redo': {
      const redoStack = [...(config.redoStack ?? [])];
      const next = redoStack.pop();
      if (!next) return config;
      const undoSnap: AutoTransitionSnapshot = {
        id: `tr-undo-${crypto.randomUUID().slice(0, 8)}`,
        label: next.label,
        createdAt: new Date().toISOString(),
        events: config.events.map((e) => ({ ...e })),
      };
      return {
        ...config,
        events: next.events.map((e) => ({ ...e })),
        undoStack: [...(config.undoStack ?? []).slice(-24), undoSnap],
        redoStack,
      };
    }

    default:
      return config;
  }
}
