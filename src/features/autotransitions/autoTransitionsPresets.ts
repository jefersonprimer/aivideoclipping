import type React from 'react';
import type {
  AutoTransitionCategory,
  AutoTransitionConfig,
  AutoTransitionDirection,
  AutoTransitionEvent,
  AutoTransitionIntensity,
  AutoTransitionMomentKind,
  AutoTransitionStyle,
  AutoTransitionType,
} from '../../types/studio';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export interface TransitionLibraryItem {
  type: AutoTransitionType;
  label: string;
  category: AutoTransitionCategory;
  description: string;
  defaultDurationSec: number;
  supportedDirections: AutoTransitionDirection[];
  defaultDirection: AutoTransitionDirection;
  isZoomBased: boolean;
  isMotionSfxCandidate: boolean;
  isBoundaryOnly?: 'start' | 'end';
  trackBgClass: string;
}

export const AUTO_TRANSITION_CATEGORY_LABELS: Record<AutoTransitionCategory, string> = {
  basic: 'Basic',
  motion: 'Motion',
  dynamic: 'Dynamic',
  cinematic: 'Cinematic',
};

export const AUTO_TRANSITION_STYLE_OPTIONS: Array<{
  id: AutoTransitionStyle;
  label: string;
  description: string;
}> = [
  {
    id: 'cinematic',
    label: 'Cinematic',
    description: 'Dissoluções orgânicas, blur suave, light leaks e abertura/fechamento em fade.',
  },
  {
    id: 'modern',
    label: 'Modern',
    description: 'Equilíbrio entre cortes limpos, zooms suaves e slides fluidos.',
  },
  {
    id: 'minimal',
    label: 'Minimal',
    description: 'Máxima discrição: prioriza cortes secos e dissolve sutil apenas em viradas fortes.',
  },
  {
    id: 'dynamic',
    label: 'Dynamic',
    description: 'Ritmo ágil com whip pan, swipe, zoom blur e push direcional.',
  },
];

export const AUTO_TRANSITION_INTENSITY_OPTIONS: Array<{
  id: AutoTransitionIntensity;
  label: string;
  description: string;
}> = [
  {
    id: 'subtle',
    label: 'Subtle',
    description: 'Movimentos curtos e opacidade discreta para preservar naturalidade.',
  },
  {
    id: 'balanced',
    label: 'Balanced',
    description: 'Intensidade profissional equilibrada para podcasts, talking e cortes.',
  },
  {
    id: 'dynamic',
    label: 'Dynamic',
    description: 'Maior amplitude de zoom, blur direcional e impacto visual.',
  },
];

export const AUTO_TRANSITION_DIRECTION_LABELS: Record<AutoTransitionDirection, string> = {
  auto: 'Automática',
  left: 'Esquerda',
  right: 'Direita',
  up: 'Cima',
  down: 'Baixo',
  in: 'Aproximar (In)',
  out: 'Afastar (Out)',
};

export const AUTO_TRANSITION_MOMENT_LABELS: Record<AutoTransitionMomentKind, string> = {
  clip_start: 'Abertura',
  clip_end: 'Encerramento',
  scene_change: 'Mudança de cena',
  camera_shift: 'Troca de câmera',
  environment_change: 'Novo ambiente',
  topic_change: 'Mudança de assunto',
  gameplay_switch: 'Gameplay ↔ Facecam',
  story_beat: 'Virada narrativa',
  time_passage: 'Passagem de tempo',
  speech_cut: 'Corte de fala',
  manual: 'Manual',
};

export const AUTO_TRANSITION_LIBRARY: TransitionLibraryItem[] = [
  // Basic
  {
    type: 'cross_dissolve',
    label: 'Cross Dissolve',
    category: 'basic',
    description: 'Fusão suave entre duas cenas ou assuntos.',
    defaultDurationSec: 0.45,
    supportedDirections: ['auto'],
    defaultDirection: 'auto',
    isZoomBased: false,
    isMotionSfxCandidate: false,
    trackBgClass: 'bg-sky-500/80 border-sky-300/60',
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
    isMotionSfxCandidate: false,
    isBoundaryOnly: 'start',
    trackBgClass: 'bg-sky-600/80 border-sky-300/60',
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
    isMotionSfxCandidate: false,
    isBoundaryOnly: 'end',
    trackBgClass: 'bg-sky-600/80 border-sky-300/60',
  },
  {
    type: 'dip_to_black',
    label: 'Dip to Black',
    category: 'basic',
    description: 'Passagem breve pelo preto para pausa ou passagem de tempo.',
    defaultDurationSec: 0.55,
    supportedDirections: ['auto'],
    defaultDirection: 'auto',
    isZoomBased: false,
    isMotionSfxCandidate: false,
    trackBgClass: 'bg-slate-600/85 border-slate-300/60',
  },
  {
    type: 'dip_to_white',
    label: 'Dip to White',
    category: 'basic',
    description: 'Flash suave em branco para viradas luminosas.',
    defaultDurationSec: 0.45,
    supportedDirections: ['auto'],
    defaultDirection: 'auto',
    isZoomBased: false,
    isMotionSfxCandidate: false,
    trackBgClass: 'bg-zinc-400/85 border-white/70',
  },

  // Motion
  {
    type: 'smooth_zoom_in',
    label: 'Smooth Zoom In',
    category: 'motion',
    description: 'Aproximação contínua e orgânica no ponto de corte.',
    defaultDurationSec: 0.38,
    supportedDirections: ['in'],
    defaultDirection: 'in',
    isZoomBased: true,
    isMotionSfxCandidate: true,
    trackBgClass: 'bg-indigo-500/85 border-indigo-300/60',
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
    isMotionSfxCandidate: true,
    trackBgClass: 'bg-indigo-600/85 border-indigo-300/60',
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
    isMotionSfxCandidate: true,
    trackBgClass: 'bg-violet-500/85 border-violet-300/60',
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
    isMotionSfxCandidate: true,
    trackBgClass: 'bg-violet-500/85 border-violet-300/60',
  },
  {
    type: 'slide_up',
    label: 'Slide Up',
    category: 'motion',
    description: 'Entrada vertical de baixo para cima.',
    defaultDurationSec: 0.38,
    supportedDirections: ['up'],
    defaultDirection: 'up',
    isZoomBased: false,
    isMotionSfxCandidate: true,
    trackBgClass: 'bg-purple-500/85 border-purple-300/60',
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
    isMotionSfxCandidate: true,
    trackBgClass: 'bg-purple-500/85 border-purple-300/60',
  },

  // Dynamic
  {
    type: 'zoom_blur',
    label: 'Zoom Blur',
    category: 'dynamic',
    description: 'Zoom ágil com desfoque óptico no pico do corte.',
    defaultDurationSec: 0.32,
    supportedDirections: ['in', 'out'],
    defaultDirection: 'in',
    isZoomBased: true,
    isMotionSfxCandidate: true,
    trackBgClass: 'bg-amber-500/85 border-amber-300/60',
  },
  {
    type: 'motion_blur',
    label: 'Motion Blur',
    category: 'dynamic',
    description: 'Desfoque direcional rápido para disfarçar cortes ágeis.',
    defaultDurationSec: 0.3,
    supportedDirections: ['auto', 'left', 'right', 'up', 'down'],
    defaultDirection: 'auto',
    isZoomBased: false,
    isMotionSfxCandidate: true,
    trackBgClass: 'bg-orange-500/85 border-orange-300/60',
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
    isMotionSfxCandidate: true,
    trackBgClass: 'bg-rose-500/85 border-rose-300/60',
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
    isMotionSfxCandidate: true,
    trackBgClass: 'bg-pink-500/85 border-pink-300/60',
  },

  // Cinematic
  {
    type: 'film_dissolve',
    label: 'Film Dissolve',
    category: 'cinematic',
    description: 'Dissolução orgânica com contraste cinematográfico.',
    defaultDurationSec: 0.65,
    supportedDirections: ['auto'],
    defaultDirection: 'auto',
    isZoomBased: false,
    isMotionSfxCandidate: false,
    trackBgClass: 'bg-emerald-500/85 border-emerald-300/60',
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
    isMotionSfxCandidate: false,
    trackBgClass: 'bg-teal-500/85 border-teal-300/60',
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
    isMotionSfxCandidate: true,
    trackBgClass: 'bg-yellow-500/85 border-yellow-200/70',
  },
];

export const AUTO_TRANSITION_META_MAP = new Map<AutoTransitionType, TransitionLibraryItem>(
  AUTO_TRANSITION_LIBRARY.map((item) => [item.type, item])
);

export function getClientTransitionMeta(type: AutoTransitionType): TransitionLibraryItem {
  return AUTO_TRANSITION_META_MAP.get(type) ?? AUTO_TRANSITION_LIBRARY[0];
}

export function createDefaultClientAutoTransitionConfig(
  overrides: Partial<AutoTransitionConfig> = {}
): AutoTransitionConfig {
  return {
    enabled: Boolean(overrides.enabled),
    style: overrides.style ?? 'modern',
    defaultDurationSec:
      typeof overrides.defaultDurationSec === 'number' &&
      Number.isFinite(overrides.defaultDurationSec)
        ? Number(clamp(overrides.defaultDurationSec, 0.15, 1.5).toFixed(2))
        : 0.4,
    intensity: overrides.intensity ?? 'balanced',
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

export function resolveClientEffectiveTransitionEvents(
  config?: AutoTransitionConfig,
  includeDraft = true
): AutoTransitionEvent[] {
  if (!config) return [];
  const source =
    includeDraft && config.hasPendingDraft && Array.isArray(config.draftEvents)
      ? config.draftEvents
      : config.enabled
        ? config.events
        : [];
  return source
    .filter((ev) => ev.enabled && ev.durationSec >= 0.1)
    .sort((a, b) => a.startSec - b.startSec);
}

export interface LiveTransitionEvaluation {
  activeEvent: AutoTransitionEvent | null;
  progress: number;
  videoStyle: React.CSSProperties;
  overlayKind: 'none' | 'black' | 'white' | 'light_leak' | 'dissolve' | 'wipe';
  overlayOpacity: number;
  overlayStyle?: React.CSSProperties;
}

/**
 * Computes real-time CSS visual preview for all 18 Auto Transition effects
 * during live video playback / timeline scrubbing in ClipEditorView.
 */
export function evaluateClientAutoTransitionAtTime(
  events: AutoTransitionEvent[],
  relTimeSec: number,
  clipDurationSec: number
): LiveTransitionEvaluation {
  const safeDur = Math.max(0.5, clipDurationSec);
  const enabledEvents = events.filter((ev) => ev.enabled && ev.durationSec >= 0.1);
  if (!enabledEvents.length) {
    return {
      activeEvent: null,
      progress: 0,
      videoStyle: {},
      overlayKind: 'none',
      overlayOpacity: 0,
    };
  }

  for (const ev of enabledEvents) {
    const dur = clamp(ev.durationSec, 0.15, 1.5);
    let winStart = ev.startSec - dur / 2;
    let winEnd = ev.startSec + dur / 2;
    if (ev.type === 'fade_in') {
      winStart = 0;
      winEnd = Math.min(safeDur, dur);
    } else if (ev.type === 'fade_out') {
      winStart = Math.max(0, safeDur - dur);
      winEnd = safeDur;
    }

    if (relTimeSec < winStart || relTimeSec > winEnd) continue;

    const p = clamp((relTimeSec - winStart) / Math.max(0.05, winEnd - winStart), 0, 1);
    const bell = Math.sin(Math.PI * p); // 0 -> 1 -> 0 smoothly centered on cut
    const amp = ev.intensity === 'subtle' ? 0.65 : ev.intensity === 'dynamic' ? 1.35 : 1.0;

    switch (ev.type) {
      case 'fade_in':
        return {
          activeEvent: ev,
          progress: p,
          videoStyle: {},
          overlayKind: 'black',
          overlayOpacity: Number((1 - p).toFixed(3)),
        };
      case 'fade_out':
        return {
          activeEvent: ev,
          progress: p,
          videoStyle: {},
          overlayKind: 'black',
          overlayOpacity: Number(p.toFixed(3)),
        };
      case 'dip_to_black':
        return {
          activeEvent: ev,
          progress: p,
          videoStyle: {},
          overlayKind: 'black',
          overlayOpacity: Number((bell * 0.96).toFixed(3)),
        };
      case 'dip_to_white':
        return {
          activeEvent: ev,
          progress: p,
          videoStyle: {},
          overlayKind: 'white',
          overlayOpacity: Number((bell * 0.94).toFixed(3)),
        };
      case 'cross_dissolve':
      case 'film_dissolve':
        return {
          activeEvent: ev,
          progress: p,
          videoStyle: {
            opacity: Number((1 - bell * 0.42 * amp).toFixed(3)),
            filter:
              ev.type === 'film_dissolve'
                ? `contrast(${(1 + 0.08 * bell).toFixed(3)}) saturate(${(1 + 0.1 * bell).toFixed(3)})`
                : undefined,
          },
          overlayKind: 'dissolve',
          overlayOpacity: Number((bell * 0.25).toFixed(3)),
        };
      case 'soft_blur':
        return {
          activeEvent: ev,
          progress: p,
          videoStyle: {
            filter: `blur(${(bell * 6 * amp).toFixed(2)}px)`,
          },
          overlayKind: 'none',
          overlayOpacity: 0,
        };
      case 'light_leak':
        return {
          activeEvent: ev,
          progress: p,
          videoStyle: {
            filter: `brightness(${(1 + bell * 0.16 * amp).toFixed(3)}) saturate(${(1 + bell * 0.28).toFixed(3)})`,
          },
          overlayKind: 'light_leak',
          overlayOpacity: Number((bell * 0.72 * Math.min(1.2, amp)).toFixed(3)),
        };
      case 'smooth_zoom_in': {
        const s = 1 + 0.16 * amp * 0.5 * (1 - Math.cos(2 * Math.PI * p));
        return {
          activeEvent: ev,
          progress: p,
          videoStyle: { transform: `scale(${s.toFixed(4)})` },
          overlayKind: 'none',
          overlayOpacity: 0,
        };
      }
      case 'smooth_zoom_out': {
        const s = 1 + 0.16 * amp * (1 - 0.5 * (1 - Math.cos(Math.PI * p)));
        return {
          activeEvent: ev,
          progress: p,
          videoStyle: { transform: `scale(${s.toFixed(4)})` },
          overlayKind: 'none',
          overlayOpacity: 0,
        };
      }
      case 'zoom_blur': {
        const s = 1 + 0.2 * amp * 0.5 * (1 - Math.cos(2 * Math.PI * p));
        return {
          activeEvent: ev,
          progress: p,
          videoStyle: {
            transform: `scale(${s.toFixed(4)})`,
            filter: `blur(${(bell * 7 * amp).toFixed(2)}px)`,
          },
          overlayKind: 'none',
          overlayOpacity: 0,
        };
      }
      case 'motion_blur':
        return {
          activeEvent: ev,
          progress: p,
          videoStyle: {
            filter: `blur(${(bell * 8 * amp).toFixed(2)}px)`,
            transform: `scale(${(1 + 0.03 * bell).toFixed(4)})`,
          },
          overlayKind: 'none',
          overlayOpacity: 0,
        };
      case 'whip_pan': {
        const sign = ev.direction === 'right' ? 1 : -1;
        const shift = p < 0.5 ? p * 2 * 14 * sign : (1 - (p - 0.5) * 2) * -14 * sign;
        return {
          activeEvent: ev,
          progress: p,
          videoStyle: {
            transform: `translateX(${shift.toFixed(2)}%) scale(1.08)`,
            filter: `blur(${(bell * 8 * amp).toFixed(2)}px)`,
          },
          overlayKind: 'none',
          overlayOpacity: 0,
        };
      }
      case 'swipe_left':
      case 'swipe_right':
      case 'slide_up':
      case 'slide_down':
      case 'push_transition': {
        const dir =
          ev.type === 'swipe_left'
            ? 'left'
            : ev.type === 'swipe_right'
              ? 'right'
              : ev.type === 'slide_up'
                ? 'up'
                : ev.type === 'slide_down'
                  ? 'down'
                  : ev.direction === 'auto'
                    ? 'left'
                    : ev.direction;
        const offsetPct = (1 - p) * (p < 0.5 ? p * 2 : (1 - p) * 2) * 18;
        const tx = dir === 'left' ? -offsetPct : dir === 'right' ? offsetPct : 0;
        const ty = dir === 'up' ? -offsetPct : dir === 'down' ? offsetPct : 0;
        const barPos =
          dir === 'right'
            ? `${(p * 100).toFixed(1)}%`
            : dir === 'left'
              ? `${((1 - p) * 100).toFixed(1)}%`
              : undefined;
        return {
          activeEvent: ev,
          progress: p,
          videoStyle: {
            transform: `translate(${tx.toFixed(2)}%, ${ty.toFixed(2)}%) scale(1.04)`,
          },
          overlayKind: 'wipe',
          overlayOpacity: Number((bell * 0.55).toFixed(3)),
          overlayStyle: barPos
            ? { left: barPos, top: 0, bottom: 0, width: '3px' }
            : {
                top: dir === 'down' ? `${(p * 100).toFixed(1)}%` : `${((1 - p) * 100).toFixed(1)}%`,
                left: 0,
                right: 0,
                height: '3px',
              },
        };
      }
      default:
        return {
          activeEvent: ev,
          progress: p,
          videoStyle: {},
          overlayKind: 'none',
          overlayOpacity: 0,
        };
    }
  }

  return {
    activeEvent: null,
    progress: 0,
    videoStyle: {},
    overlayKind: 'none',
    overlayOpacity: 0,
  };
}
