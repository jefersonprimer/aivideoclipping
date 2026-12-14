import { getMediaLibraryAssetUrl } from '../../lib/api';
import { sanitizePipVisibilityWindows } from '../../lib/pipSwapLayout';
import type {
  AspectRatio,
  BorderImageTransform,
  PipOverlayAspectRatio,
  PipOverlayConfig,
} from '../../types/studio';

function clamp(value: number, min: number, max: number, fallback: number): number {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

export function parsePipHexColor(
  raw: string | undefined | null,
  allowShorthand: boolean = true
): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/^#+/, '');
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) {
    return `#${trimmed.toUpperCase()}`;
  }
  if (allowShorthand && /^[0-9a-fA-F]{3}$/.test(trimmed)) {
    const expanded = trimmed
      .split('')
      .map((ch) => ch + ch)
      .join('')
      .toUpperCase();
    return `#${expanded}`;
  }
  return null;
}

export function normalizePipHexColor(
  raw: string | undefined | null,
  fallback: string = '#FFFFFF'
): string {
  return parsePipHexColor(raw, true) ?? fallback;
}

export function sanitizeClientBorderImageTransform(
  raw?: Partial<BorderImageTransform> | null
): BorderImageTransform {
  const width = Number(clamp(Number(raw?.width ?? 1), 0.2, 2.0, 1).toFixed(3));
  const height = Number(clamp(Number(raw?.height ?? 1), 0.2, 2.0, 1).toFixed(3));
  const x = Number(clamp(Number(raw?.x ?? 0), -0.6, 0.8, 0).toFixed(3));
  const y = Number(clamp(Number(raw?.y ?? 0), -0.6, 0.8, 0).toFixed(3));
  const opacity = Number(clamp(Number(raw?.opacity ?? 1), 0.1, 1, 1).toFixed(2));
  return { x, y, width, height, opacity };
}

export function createDefaultClientPipOverlay(
  overrides?: Partial<PipOverlayConfig> | null
): PipOverlayConfig {
  const topY = clamp(Number(overrides?.topY ?? 0.06), 0, 0.92, 0.06);
  const rawBottom = clamp(Number(overrides?.bottomY ?? 0.68), 0, 0.92, 0.68);
  const bottomY = Math.max(topY, rawBottom);

  return {
    enabled: Boolean(overrides?.enabled),
    videoRelativePath: overrides?.videoRelativePath,
    originalFilename: overrides?.originalFilename,
    srcWidth: overrides?.srcWidth,
    srcHeight: overrides?.srcHeight,
    durationSec: overrides?.durationSec,
    hasAudio: overrides?.hasAudio,
    x: clamp(Number(overrides?.x ?? 0.62), 0, 0.92, 0.62),
    y: clamp(Number(overrides?.y ?? 0.08), 0, 0.92, 0.08),
    width: clamp(Number(overrides?.width ?? 0.33), 0.12, 0.88, 0.33),
    aspectRatio: overrides?.aspectRatio ?? 'original',
    borderRadius: Math.round(clamp(Number(overrides?.borderRadius ?? 18), 0, 64, 18)),
    borderWidth: Math.round(clamp(Number(overrides?.borderWidth ?? 2), 0, 24, 2)),
    borderColor: normalizePipHexColor(overrides?.borderColor, '#FFFFFF'),
    borderImageRelativePath: overrides?.borderImageRelativePath || undefined,
    borderImageFilename: overrides?.borderImageRelativePath
      ? overrides?.borderImageFilename || undefined
      : undefined,
    borderImageTransform:
      overrides?.borderImageRelativePath && overrides?.borderImageTransform
        ? sanitizeClientBorderImageTransform(overrides.borderImageTransform)
        : undefined,
    opacity: clamp(Number(overrides?.opacity ?? 1), 0.2, 1, 1),
    loopVideo: overrides?.loopVideo !== false,
    muted: overrides?.muted !== false,
    volume: clamp(Number(overrides?.volume ?? 0.8), 0, 1, 0.8),
    animationEnabled: Boolean(overrides?.animationEnabled),
    animationMode:
      overrides?.animationMode === 'swap_focus' ? 'swap_focus' : 'vertical_bounce',
    cycleDurationSec: clamp(Number(overrides?.cycleDurationSec ?? 10), 2, 120, 10),
    topY,
    bottomY,
    swapIntervalSec: clamp(Number(overrides?.swapIntervalSec ?? 5), 1, 60, 5),
    swapTransitionSec: clamp(Number(overrides?.swapTransitionSec ?? 0.85), 0.2, 3, 0.85),
    swapStyle:
      overrides?.swapStyle === 'split_swap' ||
      overrides?.swapStyle === 'pip_corner' ||
      overrides?.swapStyle === 'custom'
        ? overrides.swapStyle
        : 'floating_cards',
    swapInitialFocus:
      overrides?.swapInitialFocus === 'main_first' ? 'main_first' : 'pip_first',
    swapBigShare: clamp(Number(overrides?.swapBigShare ?? 0.68), 0.55, 0.82, 0.68),
    swapEasing:
      overrides?.swapEasing === 'linear' ||
      overrides?.swapEasing === 'ease-in' ||
      overrides?.swapEasing === 'ease-out'
        ? overrides.swapEasing
        : 'ease-in-out',
    swapStateA: overrides?.swapStateA,
    swapStateB: overrides?.swapStateB,
    swapBorderBySize: Boolean(overrides?.swapBorderBySize),
    visibilityWindowEnabled: Boolean(overrides?.visibilityWindowEnabled),
    visibilityWindows: sanitizePipVisibilityWindows(overrides?.visibilityWindows),
    visibilitySyncMode:
      overrides?.visibilitySyncMode === 'from_window_start'
        ? 'from_window_start'
        : 'sync_with_main',
    layerOrder:
      overrides?.layerOrder === 'below_overlays' ? 'below_overlays' : 'above_overlays',
    flipX: Boolean(overrides?.flipX),
    flipY: Boolean(overrides?.flipY),
    crop: overrides?.crop ?? undefined,
  };
}

export function getCanvasAspectNumeric(aspectRatio: AspectRatio): number {
  switch (aspectRatio) {
    case '9:16':
      return 9 / 16;
    case '4:5':
      return 4 / 5;
    case '1:1':
      return 1;
    case '16:9':
    default:
      return 16 / 9;
  }
}

export function getPipAspectNumeric(
  pipRatio: PipOverlayAspectRatio,
  srcWidth?: number,
  srcHeight?: number
): number {
  switch (pipRatio) {
    case '16:9':
      return 16 / 9;
    case '9:16':
      return 9 / 16;
    case '1:1':
      return 1;
    case '4:5':
      return 4 / 5;
    case 'original':
    default:
      if (srcWidth && srcHeight && srcWidth > 0 && srcHeight > 0) {
        return srcWidth / srcHeight;
      }
      return 16 / 9;
  }
}

export interface ComputedPipLayout {
  widthNorm: number;
  heightNorm: number;
  maxX: number;
  maxY: number;
  clampedX: number;
  clampedY: number;
  effectiveTopY: number;
  effectiveBottomY: number;
  currentY: number;
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
  topBoundPct: number;
  bottomBoundPct: number;
}

export function computePipBoxLayout(params: {
  pip: PipOverlayConfig;
  aspectRatio: AspectRatio;
  fallbackSrcWidth?: number;
  fallbackSrcHeight?: number;
  relTimeSec: number;
}): ComputedPipLayout {
  const { pip, aspectRatio, fallbackSrcWidth, fallbackSrcHeight, relTimeSec } = params;
  const canvasRatio = getCanvasAspectNumeric(aspectRatio);
  const rawSrcW = pip.srcWidth ?? fallbackSrcWidth;
  const rawSrcH = pip.srcHeight ?? fallbackSrcHeight;
  const srcW =
    rawSrcW && pip.crop
      ? Math.max(16, rawSrcW * clamp(Number(pip.crop.width ?? 1), 0.05, 1, 1))
      : rawSrcW;
  const srcH =
    rawSrcH && pip.crop
      ? Math.max(16, rawSrcH * clamp(Number(pip.crop.height ?? 1), 0.05, 1, 1))
      : rawSrcH;
  const pipRatio = Math.max(0.25, getPipAspectNumeric(pip.aspectRatio, srcW, srcH));

  const widthNorm = clamp(pip.width, 0.12, 0.88, 0.33);
  const heightNorm = Math.min(0.98, Math.max(0.05, widthNorm * (canvasRatio / pipRatio)));

  const maxX = Math.max(0, 1 - widthNorm);
  const maxY = Math.max(0, 1 - heightNorm);

  const clampedX = Math.max(0, Math.min(maxX, clamp(pip.x, 0, 1, 0.62)));
  const clampedY = Math.max(0, Math.min(maxY, clamp(pip.y, 0, 1, 0.08)));

  const effectiveTopY = Math.max(0, Math.min(maxY, clamp(pip.topY, 0, 1, 0.06)));
  const effectiveBottomY = Math.max(
    effectiveTopY,
    Math.min(maxY, clamp(pip.bottomY, 0, 1, 0.68))
  );

  let currentY = clampedY;
  if (pip.animationEnabled) {
    const cycle = Math.max(1, Number(pip.cycleDurationSec) || 10);
    const t = Math.max(0, relTimeSec);
    const cycleProgress = (((t % cycle) + cycle) % cycle) / cycle;
    // Constant-speed triangle wave: 0 -> 1 (descending) -> 0 (ascending)
    const phase = 1 - Math.abs(1 - 2 * cycleProgress);
    currentY = effectiveTopY + (effectiveBottomY - effectiveTopY) * phase;
  }

  return {
    widthNorm,
    heightNorm,
    maxX,
    maxY,
    clampedX,
    clampedY,
    effectiveTopY,
    effectiveBottomY,
    currentY,
    leftPct: clampedX * 100,
    topPct: currentY * 100,
    widthPct: widthNorm * 100,
    heightPct: heightNorm * 100,
    topBoundPct: effectiveTopY * 100,
    bottomBoundPct: effectiveBottomY * 100,
  };
}

export function resolvePipStreamUrl(
  pip: PipOverlayConfig,
  fallbackMediaId?: string
): string | undefined {
  if (!pip.videoRelativePath) return undefined;
  const resolved = getMediaLibraryAssetUrl(pip.videoRelativePath, fallbackMediaId);
  if (resolved) return resolved;
  if (fallbackMediaId) {
    return `/api/v1/media/${encodeURIComponent(fallbackMediaId)}/stream?layer=pip`;
  }
  return undefined;
}
