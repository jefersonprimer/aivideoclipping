import crypto from 'crypto';
import type {
  AutoColorAdjustments,
  AutoColorAnalysisCache,
  AutoColorConfig,
  AutoColorFrameDiagnostics,
  AutoColorIssueTag,
  AutoColorMode,
  AutoColorSegment,
  AutoColorSnapshot,
} from '../types.ts';

export const ZERO_COLOR_ADJUSTMENTS: AutoColorAdjustments = {
  brightness: 0,
  exposure: 0,
  contrast: 0,
  saturation: 0,
  temperature: 0,
  tint: 0,
  highlights: 0,
  shadows: 0,
};

export function clampAdjustment(val: unknown, min = -100, max = 100): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round(Math.max(min, Math.min(max, n)));
}

export function sanitizeAdjustments(
  input?: Partial<AutoColorAdjustments> | null
): AutoColorAdjustments {
  return {
    brightness: clampAdjustment(input?.brightness ?? 0),
    exposure: clampAdjustment(input?.exposure ?? 0),
    contrast: clampAdjustment(input?.contrast ?? 0),
    saturation: clampAdjustment(input?.saturation ?? 0),
    temperature: clampAdjustment(input?.temperature ?? 0),
    tint: clampAdjustment(input?.tint ?? 0),
    highlights: clampAdjustment(input?.highlights ?? 0),
    shadows: clampAdjustment(input?.shadows ?? 0),
  };
}

export function hasNonZeroAdjustments(adj: AutoColorAdjustments): boolean {
  return (
    Math.abs(adj.brightness) >= 1 ||
    Math.abs(adj.exposure) >= 1 ||
    Math.abs(adj.contrast) >= 1 ||
    Math.abs(adj.saturation) >= 1 ||
    Math.abs(adj.temperature) >= 1 ||
    Math.abs(adj.tint) >= 1 ||
    Math.abs(adj.highlights) >= 1 ||
    Math.abs(adj.shadows) >= 1
  );
}

/**
 * Computes natural, non-destructive Auto Color adjustments from sampled frame metrics.
 * Avoids artificial skin tones, over-saturation, and highlight/shadow clipping.
 */
export function computeSuggestedAdjustmentsFromMetrics(
  metrics: Omit<AutoColorFrameDiagnostics, 'timeSec'>,
  mode: AutoColorMode
): AutoColorAdjustments {
  if (mode === 'reset') {
    return { ...ZERO_COLOR_ADJUSTMENTS };
  }

  const targetLuma = 126; // Natural balanced mid-grey luminance (0..255)
  const lumaDiff = targetLuma - metrics.meanLuma;

  // Exposure & brightness: moderate step toward balanced target, stronger lift for dark footage,
  // conservative recovery for blown highlights
  let exposure = 0;
  let brightness = 0;
  if (metrics.meanLuma < 105) {
    const deficit = Math.min(1, (105 - metrics.meanLuma) / 65);
    exposure = Math.round(12 + deficit * 26); // up to +38
    brightness = Math.round(4 + deficit * 14); // up to +18
  } else if (metrics.meanLuma > 160) {
    const excess = Math.min(1, (metrics.meanLuma - 160) / 65);
    exposure = Math.round(-(10 + excess * 26)); // down to -36
    brightness = Math.round(-(4 + excess * 12)); // down to -16
  } else {
    exposure = clampAdjustment(lumaDiff * 0.22, -16, 16);
    brightness = clampAdjustment(lumaDiff * 0.1, -8, 8);
  }

  // Highlights & Shadows recovery
  let highlights = 0;
  if (metrics.highlightClipRatio > 0.04 || metrics.p95Luma > 234) {
    const blowSeverity = Math.min(
      1,
      Math.max((metrics.p95Luma - 220) / 35, metrics.highlightClipRatio * 4.5)
    );
    highlights = Math.round(-(14 + blowSeverity * 34)); // recover highlights up to -48
  } else if (metrics.p95Luma < 175 && metrics.meanLuma < 115) {
    highlights = Math.round(Math.min(16, (175 - metrics.p95Luma) * 0.22));
  }

  let shadows = 0;
  if (metrics.shadowClipRatio > 0.08 || metrics.p5Luma < 24) {
    const crushSeverity = Math.min(
      1,
      Math.max((32 - metrics.p5Luma) / 32, metrics.shadowClipRatio * 3.5)
    );
    shadows = Math.round(14 + crushSeverity * 34); // lift shadows up to +48
  } else if (metrics.p5Luma > 55 && metrics.contrastSpread < 130) {
    shadows = Math.round(-Math.min(18, (metrics.p5Luma - 45) * 0.35));
  }

  // Contrast: pull up flat/washed footage, gently soften overly harsh footage,
  // and keep contrast modest on very dark footage so shadows don't re-crush.
  let contrast = 0;
  if (metrics.meanLuma < 82) {
    contrast = metrics.contrastSpread < 45 ? 4 : 0;
  } else if (metrics.contrastSpread < 135) {
    const flatRatio = Math.min(1, (135 - metrics.contrastSpread) / 75);
    contrast = Math.round(8 + flatRatio * 22); // up to +30
  } else if (metrics.contrastSpread > 215 && (metrics.shadowClipRatio > 0.1 || metrics.highlightClipRatio > 0.1)) {
    contrast = -12;
  } else {
    contrast = 6;
  }

  // Saturation: protect natural skin tones!
  // Skin tones become orange/plastic easily if saturation > +18 when skinToneRatio > 0.08.
  const hasSkin = metrics.skinToneRatio > 0.06;
  const skinGuard = hasSkin ? 0.65 : 1.0;
  let saturation = 0;
  if (metrics.meanSaturation < 0.24) {
    const dullRatio = Math.min(1, (0.24 - metrics.meanSaturation) / 0.16);
    saturation = Math.round((8 + dullRatio * 20) * skinGuard);
  } else if (metrics.meanSaturation > 0.52) {
    const hotRatio = Math.min(1, (metrics.meanSaturation - 0.52) / 0.25);
    saturation = -Math.round(10 + hotRatio * 24);
  } else {
    saturation = Math.round(6 * skinGuard);
  }

  // White Balance: neutralize strong warm/cool or green/magenta casts gently (65% correction keeps original mood)
  let temperature = 0;
  if (Math.abs(metrics.warmCoolBias) > 0.045) {
    temperature = clampAdjustment(-metrics.warmCoolBias * 240, -36, 36);
  }
  let tint = 0;
  if (Math.abs(metrics.greenMagentaBias) > 0.035) {
    tint = clampAdjustment(-metrics.greenMagentaBias * 220, -28, 28);
  }

  const base: AutoColorAdjustments = {
    brightness,
    exposure,
    contrast,
    saturation,
    temperature,
    tint,
    highlights,
    shadows,
  };

  // Apply Correction Mode weighting / flavor
  if (mode === 'natural') {
    return sanitizeAdjustments({
      brightness: Math.round(base.brightness * 0.6),
      exposure: Math.round(base.exposure * 0.6),
      contrast: clampAdjustment(Math.round(base.contrast * 0.65), -15, 16),
      saturation: clampAdjustment(Math.round(base.saturation * 0.55), -18, hasSkin ? 10 : 14),
      temperature: Math.round(base.temperature * 0.65),
      tint: Math.round(base.tint * 0.65),
      highlights: Math.round(base.highlights * 0.75),
      shadows: Math.round(base.shadows * 0.75),
    });
  }

  if (mode === 'vibrant') {
    return sanitizeAdjustments({
      brightness: clampAdjustment(base.brightness + 3, -25, 25),
      exposure: clampAdjustment(base.exposure + 4, -40, 40),
      contrast: clampAdjustment(base.contrast + 10, -15, 36),
      saturation: clampAdjustment(base.saturation + (hasSkin ? 12 : 20), -20, hasSkin ? 24 : 36),
      temperature: base.temperature,
      tint: base.tint,
      highlights: clampAdjustment(base.highlights - 4, -55, 25),
      shadows: clampAdjustment(base.shadows + 6, -25, 55),
    });
  }

  if (mode === 'cinematic') {
    // Filmic contrast + controlled highlights + slight rich warmth or cool depth without crushing skin
    return sanitizeAdjustments({
      brightness: clampAdjustment(base.brightness - 2, -25, 22),
      exposure: clampAdjustment(base.exposure - 2, -40, 36),
      contrast: clampAdjustment(Math.max(12, base.contrast + 12), -12, 38),
      saturation: clampAdjustment(base.saturation + (hasSkin ? 2 : 6), -24, hasSkin ? 16 : 22),
      temperature: clampAdjustment(base.temperature + 6, -38, 38),
      tint: clampAdjustment(base.tint - 3, -30, 30),
      highlights: clampAdjustment(Math.min(-8, base.highlights - 8), -60, 20),
      shadows: clampAdjustment(base.shadows > 18 ? base.shadows - 4 : base.shadows - 6, -28, 45),
    });
  }

  // 'auto' mode: clean balanced AI correction
  return sanitizeAdjustments(base);
}

/**
 * Enforces temporal smoothness across adjacent segments in Smart Scene Correction
 * so luminance, contrast, saturation, and white balance never flicker abruptly at cuts.
 */
export function smoothSegmentSequence(
  segments: AutoColorSegment[],
  globalBaseline: AutoColorAdjustments
): AutoColorSegment[] {
  if (segments.length <= 1) return segments;

  const keys: Array<keyof AutoColorAdjustments> = [
    'brightness',
    'exposure',
    'contrast',
    'saturation',
    'temperature',
    'tint',
    'highlights',
    'shadows',
  ];

  // Step 1: Temporal blend (70% self, 10% prev, 10% next, 10% clip global baseline)
  const blended = segments.map((seg, i) => {
    const prev = i > 0 ? segments[i - 1].adjustments : seg.adjustments;
    const next = i < segments.length - 1 ? segments[i + 1].adjustments : seg.adjustments;
    const adj: AutoColorAdjustments = { ...ZERO_COLOR_ADJUSTMENTS };
    for (const k of keys) {
      adj[k] = clampAdjustment(
        seg.adjustments[k] * 0.7 +
          prev[k] * 0.1 +
          next[k] * 0.1 +
          globalBaseline[k] * 0.1
      );
    }
    return { ...seg, adjustments: adj };
  });

  // Step 2: Clamp per-step inter-scene delta so transitions stay smooth and never flicker
  const maxStepDelta = 14;
  for (let i = 1; i < blended.length; i++) {
    const prevAdj = blended[i - 1].adjustments;
    const curAdj = { ...blended[i].adjustments };
    for (const k of keys) {
      const diff = curAdj[k] - prevAdj[k];
      if (Math.abs(diff) > maxStepDelta) {
        curAdj[k] = clampAdjustment(prevAdj[k] + Math.sign(diff) * maxStepDelta);
      }
    }
    blended[i] = { ...blended[i], adjustments: curAdj };
  }

  return blended;
}

export function createDefaultAutoColorConfig(
  overrides?: Partial<AutoColorConfig>
): AutoColorConfig {
  const mode: AutoColorMode = overrides?.mode ?? 'auto';
  return {
    enabled: Boolean(overrides?.enabled),
    mode,
    smartScene: overrides?.smartScene ?? false,
    adjustments: sanitizeAdjustments(overrides?.adjustments),
    segments: Array.isArray(overrides?.segments)
      ? overrides.segments.map((seg) => sanitizeSegment(seg))
      : [],
    draftAdjustments: overrides?.draftAdjustments
      ? sanitizeAdjustments(overrides.draftAdjustments)
      : undefined,
    draftSegments: Array.isArray(overrides?.draftSegments)
      ? overrides.draftSegments.map((seg) => sanitizeSegment(seg))
      : undefined,
    hasPendingDraft: Boolean(overrides?.hasPendingDraft),
    undoStack: Array.isArray(overrides?.undoStack) ? overrides.undoStack.slice(-15) : [],
    redoStack: Array.isArray(overrides?.redoStack) ? overrides.redoStack.slice(-15) : [],
    analysisCache: overrides?.analysisCache,
    status: overrides?.status ?? 'idle',
    progressPct: overrides?.progressPct ?? 0,
    progressStage: overrides?.progressStage,
    progressMessage: overrides?.progressMessage,
    lastGeneratedAt: overrides?.lastGeneratedAt,
    error: overrides?.error,
  };
}

export function sanitizeSegment(
  seg: Partial<AutoColorSegment>,
  clipDurationSec = 600
): AutoColorSegment {
  const startSec = Math.max(0, Number(seg.startSec) || 0);
  const endSec = Math.max(startSec + 0.25, Math.min(clipDurationSec, Number(seg.endSec) || startSec + 2));
  const mode: AutoColorMode =
    seg.mode === 'natural' ||
    seg.mode === 'vibrant' ||
    seg.mode === 'cinematic' ||
    seg.mode === 'reset' ||
    seg.mode === 'auto'
      ? seg.mode
      : 'auto';
  return {
    id: seg.id && typeof seg.id === 'string' ? seg.id : `cseg_${crypto.randomUUID().slice(0, 8)}`,
    startSec: Number(startSec.toFixed(2)),
    endSec: Number(endSec.toFixed(2)),
    label: typeof seg.label === 'string' && seg.label.trim() ? seg.label.trim() : 'Cena',
    mode,
    adjustments: sanitizeAdjustments(seg.adjustments),
    issues: Array.isArray(seg.issues) ? seg.issues : ['balanced'],
    skinToneRatio: Math.max(0, Math.min(1, Number(seg.skinToneRatio) || 0)),
    enabled: seg.enabled !== false,
    isManual: Boolean(seg.isManual),
  };
}

export function sanitizeAutoColorConfig(
  raw?: Partial<AutoColorConfig> | null,
  clipDurationSec = 600
): AutoColorConfig {
  const base = createDefaultAutoColorConfig(raw ?? undefined);
  return {
    ...base,
    segments: (raw?.segments ?? base.segments).map((s) => sanitizeSegment(s, clipDurationSec)),
    draftSegments: raw?.draftSegments?.map((s) => sanitizeSegment(s, clipDurationSec)),
  };
}

function pushUndoSnapshot(
  config: AutoColorConfig,
  label: string
): AutoColorSnapshot[] {
  const snapshot: AutoColorSnapshot = {
    id: `csnap_${crypto.randomUUID().slice(0, 8)}`,
    label,
    createdAt: new Date().toISOString(),
    mode: config.mode,
    smartScene: config.smartScene,
    enabled: config.enabled,
    adjustments: { ...config.adjustments },
    segments: config.segments.map((s) => ({
      ...s,
      adjustments: { ...s.adjustments },
      issues: [...s.issues],
    })),
  };
  return [...(config.undoStack ?? []).slice(-14), snapshot];
}

export function recomputeForModeFromCache(
  analysisCache: AutoColorAnalysisCache,
  mode: AutoColorMode
): { adjustments: AutoColorAdjustments; segments: AutoColorSegment[] } {
  const adjustments = computeSuggestedAdjustmentsFromMetrics(analysisCache.globalMetrics, mode);
  const rawSegments = analysisCache.suggestedSegments.map((seg) => {
    // Find overlapping sample frames to recompute segment metrics if needed
    const overlapping = analysisCache.sampleFrames.filter(
      (f) => f.timeSec >= seg.startSec - 0.5 && f.timeSec <= seg.endSec + 0.5
    );
    const segMetrics =
      overlapping.length > 0
        ? averageFrameMetrics(overlapping)
        : analysisCache.globalMetrics;
    return {
      ...seg,
      mode,
      adjustments: computeSuggestedAdjustmentsFromMetrics(segMetrics, mode),
    };
  });
  const segments =
    mode === 'reset' ? rawSegments : smoothSegmentSequence(rawSegments, adjustments);
  return { adjustments, segments };
}

export function averageFrameMetrics(
  frames: AutoColorFrameDiagnostics[]
): Omit<AutoColorFrameDiagnostics, 'timeSec'> {
  if (frames.length === 0) {
    return {
      meanLuma: 126,
      contrastSpread: 140,
      p5Luma: 28,
      p95Luma: 222,
      meanSaturation: 0.3,
      warmCoolBias: 0,
      greenMagentaBias: 0,
      shadowClipRatio: 0.02,
      highlightClipRatio: 0.02,
      skinToneRatio: 0,
      issues: ['balanced'],
    };
  }
  const n = frames.length;
  const avg = (fn: (f: AutoColorFrameDiagnostics) => number) =>
    frames.reduce((sum, f) => sum + fn(f), 0) / n;

  const issueCounts = new Map<AutoColorIssueTag, number>();
  for (const f of frames) {
    for (const iss of f.issues) {
      if (iss !== 'balanced') {
        issueCounts.set(iss, (issueCounts.get(iss) ?? 0) + 1);
      }
    }
  }
  const issues = [...issueCounts.entries()]
    .filter(([, cnt]) => cnt >= Math.max(1, Math.ceil(n * 0.25)))
    .sort((a, b) => b[1] - a[1])
    .map(([iss]) => iss);

  return {
    meanLuma: Number(avg((f) => f.meanLuma).toFixed(1)),
    contrastSpread: Number(avg((f) => f.contrastSpread).toFixed(1)),
    p5Luma: Number(avg((f) => f.p5Luma).toFixed(1)),
    p95Luma: Number(avg((f) => f.p95Luma).toFixed(1)),
    meanSaturation: Number(avg((f) => f.meanSaturation).toFixed(3)),
    warmCoolBias: Number(avg((f) => f.warmCoolBias).toFixed(3)),
    greenMagentaBias: Number(avg((f) => f.greenMagentaBias).toFixed(3)),
    shadowClipRatio: Number(avg((f) => f.shadowClipRatio).toFixed(3)),
    highlightClipRatio: Number(avg((f) => f.highlightClipRatio).toFixed(3)),
    skinToneRatio: Number(avg((f) => f.skinToneRatio).toFixed(3)),
    issues: issues.length ? issues : ['balanced'],
  };
}

export type AutoColorActionPayload =
  | { action: 'apply_draft' }
  | { action: 'discard_draft' }
  | { action: 'set_mode'; mode: AutoColorMode }
  | { action: 'update_global'; adjustments: Partial<AutoColorAdjustments>; label?: string }
  | {
      action: 'update_segment';
      segmentId: string;
      patch: Partial<AutoColorSegment>;
    }
  | { action: 'split_segment'; atSec: number; clipDurationSec: number }
  | { action: 'delete_segment'; segmentId: string }
  | { action: 'reset' }
  | { action: 'undo' }
  | { action: 'redo' };

export function applyAutoColorAction(
  current: AutoColorConfig,
  payload: AutoColorActionPayload,
  clipDurationSec = 600
): AutoColorConfig {
  switch (payload.action) {
    case 'apply_draft': {
      const nextAdj = sanitizeAdjustments(current.draftAdjustments ?? current.adjustments);
      const nextSegs = (current.draftSegments ?? current.segments).map((s) =>
        sanitizeSegment(s, clipDurationSec)
      );
      return {
        ...current,
        enabled: true,
        adjustments: nextAdj,
        segments: nextSegs,
        draftAdjustments: undefined,
        draftSegments: undefined,
        hasPendingDraft: false,
        undoStack: pushUndoSnapshot(current, 'Aplicar rascunho de cor'),
        redoStack: [],
      };
    }

    case 'discard_draft': {
      return {
        ...current,
        draftAdjustments: undefined,
        draftSegments: undefined,
        hasPendingDraft: false,
      };
    }

    case 'set_mode': {
      const undoStack = pushUndoSnapshot(current, `Modo ${payload.mode}`);
      if (payload.mode === 'reset') {
        const zeroSegs = current.segments.map((s) => ({
          ...s,
          mode: 'reset' as const,
          adjustments: { ...ZERO_COLOR_ADJUSTMENTS },
        }));
        return {
          ...current,
          mode: 'reset',
          adjustments: { ...ZERO_COLOR_ADJUSTMENTS },
          segments: zeroSegs,
          draftAdjustments: undefined,
          draftSegments: undefined,
          hasPendingDraft: false,
          undoStack,
          redoStack: [],
        };
      }
      if (current.analysisCache) {
        const recomputed = recomputeForModeFromCache(current.analysisCache, payload.mode);
        return {
          ...current,
          enabled: true,
          mode: payload.mode,
          adjustments: recomputed.adjustments,
          segments: recomputed.segments,
          draftAdjustments: undefined,
          draftSegments: undefined,
          hasPendingDraft: false,
          undoStack,
          redoStack: [],
        };
      }
      // Fallback preset deltas if no analysis cache yet
      const fallbackMetrics: Omit<AutoColorFrameDiagnostics, 'timeSec'> = {
        meanLuma: 120,
        contrastSpread: 130,
        p5Luma: 28,
        p95Luma: 218,
        meanSaturation: 0.28,
        warmCoolBias: 0,
        greenMagentaBias: 0,
        shadowClipRatio: 0.03,
        highlightClipRatio: 0.02,
        skinToneRatio: 0.08,
        issues: ['balanced'],
      };
      const adj = computeSuggestedAdjustmentsFromMetrics(fallbackMetrics, payload.mode);
      return {
        ...current,
        enabled: true,
        mode: payload.mode,
        adjustments: adj,
        undoStack,
        redoStack: [],
      };
    }

    case 'update_global': {
      const nextAdj = sanitizeAdjustments({
        ...current.adjustments,
        ...payload.adjustments,
      });
      return {
        ...current,
        enabled: true,
        adjustments: nextAdj,
        undoStack: pushUndoSnapshot(current, payload.label ?? 'Ajuste manual de cor'),
        redoStack: [],
      };
    }

    case 'update_segment': {
      const list = current.hasPendingDraft && current.draftSegments
        ? current.draftSegments
        : current.segments;
      const nextList = list.map((seg) =>
        seg.id === payload.segmentId
          ? sanitizeSegment(
              {
                ...seg,
                ...payload.patch,
                adjustments: payload.patch.adjustments
                  ? { ...seg.adjustments, ...payload.patch.adjustments }
                  : seg.adjustments,
                isManual: true,
              },
              clipDurationSec
            )
          : seg
      );
      if (current.hasPendingDraft && current.draftSegments) {
        return { ...current, draftSegments: nextList };
      }
      return {
        ...current,
        enabled: true,
        segments: nextList,
        undoStack: pushUndoSnapshot(current, 'Editar cena de cor'),
        redoStack: [],
      };
    }

    case 'split_segment': {
      const at = Math.max(0.3, Math.min(clipDurationSec - 0.3, payload.atSec));
      const baseList = current.segments.length
        ? current.segments
        : [
            sanitizeSegment(
              {
                id: 'cseg_full',
                startSec: 0,
                endSec: clipDurationSec,
                label: 'Clipe completo',
                mode: current.mode,
                adjustments: { ...current.adjustments },
                issues: current.analysisCache?.summaryIssues ?? ['balanced'],
                skinToneRatio: current.analysisCache?.globalMetrics.skinToneRatio ?? 0,
                enabled: true,
              },
              clipDurationSec
            ),
          ];
      const nextList: AutoColorSegment[] = [];
      let didSplit = false;
      for (const seg of baseList) {
        if (!didSplit && at > seg.startSec + 0.25 && at < seg.endSec - 0.25) {
          didSplit = true;
          nextList.push(
            sanitizeSegment({ ...seg, endSec: at, isManual: true }, clipDurationSec),
            sanitizeSegment(
              {
                ...seg,
                id: `cseg_${crypto.randomUUID().slice(0, 8)}`,
                startSec: at,
                label: `${seg.label} (Parte 2)`,
                adjustments: { ...seg.adjustments },
                isManual: true,
              },
              clipDurationSec
            )
          );
        } else {
          nextList.push(seg);
        }
      }
      return {
        ...current,
        enabled: true,
        smartScene: true,
        segments: nextList,
        undoStack: pushUndoSnapshot(current, 'Dividir segmento de cor'),
        redoStack: [],
      };
    }

    case 'delete_segment': {
      const remaining = current.segments.filter((s) => s.id !== payload.segmentId);
      return {
        ...current,
        segments: remaining,
        undoStack: pushUndoSnapshot(current, 'Remover segmento de cor'),
        redoStack: [],
      };
    }

    case 'reset': {
      const zeroSegs = current.segments.map((s) => ({
        ...s,
        mode: 'reset' as const,
        adjustments: { ...ZERO_COLOR_ADJUSTMENTS },
      }));
      return {
        ...current,
        enabled: false,
        mode: 'reset',
        adjustments: { ...ZERO_COLOR_ADJUSTMENTS },
        segments: zeroSegs,
        draftAdjustments: undefined,
        draftSegments: undefined,
        hasPendingDraft: false,
        undoStack: pushUndoSnapshot(current, 'Restaurar cor original'),
        redoStack: [],
      };
    }

    case 'undo': {
      if (!current.undoStack.length) return current;
      const last = current.undoStack[current.undoStack.length - 1];
      const redoSnap: AutoColorSnapshot = {
        id: `csnap_${crypto.randomUUID().slice(0, 8)}`,
        label: 'Refazer',
        createdAt: new Date().toISOString(),
        mode: current.mode,
        smartScene: current.smartScene,
        enabled: current.enabled,
        adjustments: { ...current.adjustments },
        segments: current.segments.map((s) => ({
          ...s,
          adjustments: { ...s.adjustments },
          issues: [...s.issues],
        })),
      };
      return {
        ...current,
        mode: last.mode,
        smartScene: last.smartScene,
        enabled: last.enabled,
        adjustments: { ...last.adjustments },
        segments: last.segments.map((s) => ({
          ...s,
          adjustments: { ...s.adjustments },
          issues: [...s.issues],
        })),
        undoStack: current.undoStack.slice(0, -1),
        redoStack: [...(current.redoStack ?? []).slice(-14), redoSnap],
      };
    }

    case 'redo': {
      if (!current.redoStack.length) return current;
      const nextSnap = current.redoStack[current.redoStack.length - 1];
      return {
        ...current,
        mode: nextSnap.mode,
        smartScene: nextSnap.smartScene,
        enabled: nextSnap.enabled,
        adjustments: { ...nextSnap.adjustments },
        segments: nextSnap.segments.map((s) => ({
          ...s,
          adjustments: { ...s.adjustments },
          issues: [...s.issues],
        })),
        undoStack: pushUndoSnapshot(current, 'Desfazer'),
        redoStack: current.redoStack.slice(0, -1),
      };
    }

    default:
      return current;
  }
}
