import type {
  AutoColorAdjustments,
  AutoColorConfig,
  AutoColorIssueTag,
  AutoColorMode,
  AutoColorSegment,
} from '../../types/studio';

export const ZERO_CLIENT_COLOR_ADJUSTMENTS: AutoColorAdjustments = {
  brightness: 0,
  exposure: 0,
  contrast: 0,
  saturation: 0,
  temperature: 0,
  tint: 0,
  highlights: 0,
  shadows: 0,
};

export const AUTO_COLOR_MODE_OPTIONS: Array<{
  id: AutoColorMode;
  label: string;
  description: string;
}> = [
  {
    id: 'auto',
    label: 'Auto Correction',
    description: 'IA equilibra exposição, contraste, branco e pele naturalmente',
  },
  {
    id: 'natural',
    label: 'Natural',
    description: 'Correção discreta preservando ao máximo a imagem original',
  },
  {
    id: 'vibrant',
    label: 'Vibrant',
    description: 'Cores vivas e contraste equilibrado sem saturar a pele',
  },
  {
    id: 'cinematic',
    label: 'Cinematic',
    description: 'Contraste fílmico e profundidade tonal sem exageros',
  },
  {
    id: 'reset',
    label: 'Reset',
    description: 'Restaura os valores originais do vídeo',
  },
];

export const AUTO_COLOR_ISSUE_LABELS: Record<AutoColorIssueTag, string> = {
  underexposed: 'Subexposta / escura',
  overexposed: 'Superexposta / clara',
  low_contrast: 'Contraste baixo',
  high_contrast: 'Contraste excessivo',
  desaturated: 'Cores apagadas',
  oversaturated: 'Saturação excessiva',
  warm_cast: 'Temperatura muito quente',
  cool_cast: 'Temperatura muito fria',
  tint_cast: 'Dominância verde/magenta',
  crushed_shadows: 'Sombras fechadas',
  blown_highlights: 'Realces estourados',
  tonal_imbalance: 'Desequilíbrio tonal',
  balanced: 'Iluminação equilibrada',
};

export function clampColorVal(val: number, min = -100, max = 100): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(Math.max(min, Math.min(max, val)));
}

export function sanitizeClientAdjustments(
  raw?: Partial<AutoColorAdjustments> | null
): AutoColorAdjustments {
  return {
    brightness: clampColorVal(raw?.brightness ?? 0),
    exposure: clampColorVal(raw?.exposure ?? 0),
    contrast: clampColorVal(raw?.contrast ?? 0),
    saturation: clampColorVal(raw?.saturation ?? 0),
    temperature: clampColorVal(raw?.temperature ?? 0),
    tint: clampColorVal(raw?.tint ?? 0),
    highlights: clampColorVal(raw?.highlights ?? 0),
    shadows: clampColorVal(raw?.shadows ?? 0),
  };
}

export function createDefaultClientAutoColorConfig(
  overrides?: Partial<AutoColorConfig>
): AutoColorConfig {
  return {
    enabled: Boolean(overrides?.enabled),
    mode: overrides?.mode ?? 'auto',
    smartScene: overrides?.smartScene ?? false,
    adjustments: sanitizeClientAdjustments(overrides?.adjustments),
    segments: Array.isArray(overrides?.segments) ? overrides.segments : [],
    draftAdjustments: overrides?.draftAdjustments
      ? sanitizeClientAdjustments(overrides.draftAdjustments)
      : undefined,
    draftSegments: overrides?.draftSegments,
    hasPendingDraft: Boolean(overrides?.hasPendingDraft),
    undoStack: Array.isArray(overrides?.undoStack) ? overrides.undoStack : [],
    redoStack: Array.isArray(overrides?.redoStack) ? overrides.redoStack : [],
    analysisCache: overrides?.analysisCache,
    status: overrides?.status ?? 'idle',
    progressPct: overrides?.progressPct ?? 0,
    progressStage: overrides?.progressStage,
    progressMessage: overrides?.progressMessage,
    lastGeneratedAt: overrides?.lastGeneratedAt,
    error: overrides?.error,
  };
}

export function resolveEffectiveClientColorState(
  config: AutoColorConfig,
  relPlayheadSec: number
): {
  adjustments: AutoColorAdjustments;
  segments: AutoColorSegment[];
  activeSegment: AutoColorSegment | null;
} {
  const baseAdj =
    config.hasPendingDraft && config.draftAdjustments
      ? config.draftAdjustments
      : config.adjustments;
  const segments =
    config.hasPendingDraft && config.draftSegments
      ? config.draftSegments
      : config.segments;

  if (!config.enabled || config.mode === 'reset') {
    return {
      adjustments: ZERO_CLIENT_COLOR_ADJUSTMENTS,
      segments,
      activeSegment: null,
    };
  }

  if (config.smartScene && segments.length > 0) {
    const active =
      segments.find(
        (s) => s.enabled && relPlayheadSec >= s.startSec && relPlayheadSec <= s.endSec
      ) ??
      segments.find((s) => s.enabled) ??
      null;
    if (active) {
      return {
        adjustments: active.adjustments,
        segments,
        activeSegment: active,
      };
    }
  }

  return {
    adjustments: baseAdj,
    segments,
    activeSegment: null,
  };
}

/**
 * Converts 8-parameter AutoColorAdjustments into a faithful real-time CSS filter chain
 * so the live preview and Before/After interactive split slider reflect changes immediately.
 */
export function buildClientCssColorFilter(adj: AutoColorAdjustments): string | undefined {
  const b = clampColorVal(adj.brightness);
  const e = clampColorVal(adj.exposure);
  const c = clampColorVal(adj.contrast);
  const s = clampColorVal(adj.saturation);
  const temp = clampColorVal(adj.temperature);
  const tint = clampColorVal(adj.tint);
  const hi = clampColorVal(adj.highlights);
  const sh = clampColorVal(adj.shadows);

  if (
    Math.abs(b) < 1 &&
    Math.abs(e) < 1 &&
    Math.abs(c) < 1 &&
    Math.abs(s) < 1 &&
    Math.abs(temp) < 1 &&
    Math.abs(tint) < 1 &&
    Math.abs(hi) < 1 &&
    Math.abs(sh) < 1
  ) {
    return undefined;
  }

  // Approximate combined luminance gain from brightness + exposure + shadows/highlights balance
  const brightnessFactor = Math.max(
    0.5,
    Math.min(1.65, 1 + b * 0.0028 + e * 0.0038 + sh * 0.0014 + hi * 0.0011)
  );
  // Contrast combined with tonal compression/expansion from shadows & highlights
  const contrastFactor = Math.max(
    0.6,
    Math.min(1.5, 1 + c * 0.0042 + (hi - sh) * 0.001)
  );
  const saturateFactor = Math.max(0.25, Math.min(1.65, 1 + s * 0.006));

  const parts = [
    `brightness(${brightnessFactor.toFixed(3)})`,
    `contrast(${contrastFactor.toFixed(3)})`,
    `saturate(${saturateFactor.toFixed(3)})`,
  ];

  if (temp > 2) {
    parts.push(`sepia(${Math.min(0.28, temp * 0.0028).toFixed(3)})`);
  }
  const hueShift = (temp < -2 ? temp * 0.14 : 0) + tint * 0.16;
  if (Math.abs(hueShift) >= 0.5) {
    parts.push(`hue-rotate(${Math.round(hueShift)}deg)`);
  }

  return parts.join(' ');
}
