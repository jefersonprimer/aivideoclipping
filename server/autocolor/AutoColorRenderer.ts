import type {
  AutoColorAdjustments,
  AutoColorConfig,
  AutoColorSegment,
  SpeechKeptInterval,
} from '../types.ts';
import { mapSourceTimeToEditedTime } from '../talking/SmartCutEngine.ts';
import { hasNonZeroAdjustments, sanitizeAdjustments } from './AutoColorSelectionService.ts';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Builds an FFmpeg filter chain for a single AutoColorAdjustments state,
 * optionally constrained with a timeline enable expression `between(t,s,e)`.
 * Uses monotonic curves + bounded eq + gentle colorbalance to prevent clipping
 * and keep skin tones natural.
 */
export function buildFiltersForAdjustments(
  rawAdj: AutoColorAdjustments,
  enableExpr?: string
): string[] {
  const adj = sanitizeAdjustments(rawAdj);
  if (!hasNonZeroAdjustments(adj)) return [];

  const filters: string[] = [];
  const enableSuffix = enableExpr ? `:enable='${enableExpr}'` : '';

  // 1. curves (master): smooth S/lift curve combining exposure, shadows (x=0.12 & x=0.25),
  // and highlights (x=0.75). Applied first so lifted crushed shadows aren't clipped by contrast.
  if (
    Math.abs(adj.exposure) >= 2 ||
    Math.abs(adj.shadows) >= 2 ||
    Math.abs(adj.highlights) >= 2
  ) {
    const expShift = adj.exposure * 0.0018; // +-0.18 max midtone shift
    const shShift = adj.shadows * 0.0015; // +-0.15 at shadow region
    const hiShift = adj.highlights * 0.0014; // +-0.14 at 3/4 tone

    const y0 = 0;
    const y12 = clamp(0.12 + expShift * 0.52 + shShift * 0.85, 0.03, 0.28);
    const y25 = clamp(0.25 + expShift * 0.72 + shShift, y12 + 0.05, 0.46);
    const y50 = clamp(0.5 + expShift + shShift * 0.25 + hiShift * 0.25, y25 + 0.08, 0.78);
    const y75 = clamp(0.75 + expShift * 0.72 + hiShift, y50 + 0.08, 0.96);
    const y100 = adj.highlights < -20 ? clamp(1 + (adj.highlights + 20) * 0.0005, 0.94, 1) : 1;

    filters.push(
      `curves=master='0/${y0.toFixed(3)} 0.12/${y12.toFixed(3)} 0.25/${y25.toFixed(3)} 0.5/${y50.toFixed(3)} 0.75/${y75.toFixed(3)} 1/${y100.toFixed(3)}'${enableSuffix}`
    );
  }

  // 2. eq: brightness (-0.24..0.24), contrast (0.65..1.40), saturation (0.35..1.55)
  const brightness = clamp(adj.brightness * 0.0024, -0.24, 0.24);
  const contrast = clamp(1 + adj.contrast * (adj.contrast >= 0 ? 0.004 : 0.0035), 0.65, 1.4);
  const saturation = clamp(1 + adj.saturation * (adj.saturation >= 0 ? 0.0055 : 0.0065), 0.35, 1.55);

  if (
    Math.abs(brightness) >= 0.004 ||
    Math.abs(contrast - 1) >= 0.005 ||
    Math.abs(saturation - 1) >= 0.005
  ) {
    filters.push(
      `eq=brightness=${brightness.toFixed(3)}:contrast=${contrast.toFixed(3)}:saturation=${saturation.toFixed(3)}${enableSuffix}`
    );
  }

  // 3. colorbalance: subtle temperature (R/B across shadows, midtones, highlights) & tint (G/M midtones)
  if (Math.abs(adj.temperature) >= 2 || Math.abs(adj.tint) >= 2) {
    const t = clamp(adj.temperature / 100, -1, 1);
    const gTint = clamp(-adj.tint / 100, -1, 1); // +tint = magenta => negative green shift

    const rs = clamp(t * 0.14, -0.25, 0.25);
    const bs = clamp(-t * 0.14, -0.25, 0.25);
    const rm = clamp(t * 0.22, -0.35, 0.35);
    const bm = clamp(-t * 0.22, -0.35, 0.35);
    const rh = clamp(t * 0.12, -0.22, 0.22);
    const bh = clamp(-t * 0.12, -0.22, 0.22);

    const gs = clamp(gTint * 0.08, -0.2, 0.2);
    const gm = clamp(gTint * 0.2, -0.35, 0.35);
    const gh = clamp(gTint * 0.08, -0.2, 0.2);

    filters.push(
      `colorbalance=rs=${rs.toFixed(3)}:gs=${gs.toFixed(3)}:bs=${bs.toFixed(3)}:rm=${rm.toFixed(3)}:gm=${gm.toFixed(3)}:bm=${bm.toFixed(3)}:rh=${rh.toFixed(3)}:gh=${gh.toFixed(3)}:bh=${bh.toFixed(3)}${enableSuffix}`
    );
  }

  return filters;
}

export interface AutoColorFilterPlan {
  applied: boolean;
  filters: string[];
  modeSummary: string;
}

export function buildAutoColorVideoFilters(params: {
  autoColor?: AutoColorConfig;
  durationSec: number;
  keptIntervals?: SpeechKeptInterval[];
  legacyFallbackEnabled?: boolean;
}): AutoColorFilterPlan {
  const { autoColor, durationSec, keptIntervals, legacyFallbackEnabled } = params;

  if (!autoColor) {
    if (legacyFallbackEnabled) {
      return {
        applied: true,
        filters: [
          'eq=contrast=1.06:brightness=0.02:saturation=1.08',
          'colorlevels=rimin=0.02:gimin=0.02:bimin=0.02:rimax=0.98:gimax=0.98:bimax=0.98',
        ],
        modeSummary: 'legacy-auto',
      };
    }
    return { applied: false, filters: [], modeSummary: 'disabled' };
  }

  if (!autoColor.enabled || autoColor.mode === 'reset') {
    return { applied: false, filters: [], modeSummary: 'disabled' };
  }

  const hasDraft = Boolean(autoColor.hasPendingDraft);
  const rawGlobal = sanitizeAdjustments(
    hasDraft && autoColor.draftAdjustments ? autoColor.draftAdjustments : autoColor.adjustments
  );
  const rawSegments: AutoColorSegment[] =
    hasDraft && autoColor.draftSegments ? autoColor.draftSegments : autoColor.segments;

  // Smart Scene per-segment color filtering using timeline-enabled filters
  if (autoColor.smartScene && rawSegments.length > 1) {
    const remapInterval = (s: number, e: number) => {
      if (!keptIntervals?.length) {
        return {
          start: Math.max(0, s),
          end: Math.min(durationSec, e),
        };
      }
      return {
        start: Math.max(0, mapSourceTimeToEditedTime(s, keptIntervals)),
        end: Math.min(durationSec, mapSourceTimeToEditedTime(e, keptIntervals)),
      };
    };

    const filters: string[] = [];
    const sorted = [...rawSegments].sort((a, b) => a.startSec - b.startSec);
    for (let i = 0; i < sorted.length; i++) {
      const seg = sorted[i];
      if (!seg.enabled) continue;
      const mapped = remapInterval(seg.startSec, seg.endSec);
      if (mapped.end - mapped.start < 0.08) continue;
      // Extend final segment through exact clip end to cover floating point rounding
      const segStart = i === 0 ? 0 : mapped.start;
      const segEnd = i === sorted.length - 1 ? Math.max(mapped.end, durationSec + 0.1) : mapped.end;
      const enableExpr = `between(t,${segStart.toFixed(3)},${segEnd.toFixed(3)})`;
      filters.push(...buildFiltersForAdjustments(seg.adjustments, enableExpr));
    }

    if (filters.length > 0) {
      return {
        applied: true,
        filters,
        modeSummary: `smart-scene:${autoColor.mode}`,
      };
    }
  }

  const globalFilters = buildFiltersForAdjustments(rawGlobal);
  return {
    applied: globalFilters.length > 0,
    filters: globalFilters,
    modeSummary: globalFilters.length > 0 ? autoColor.mode : 'neutral',
  };
}
