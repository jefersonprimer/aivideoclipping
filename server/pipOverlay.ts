import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import {
  buildPipVisibilityEnableExpr,
  evaluatePipSwapFrame,
  isPipSwapActive,
  resolvePipCornerAspectNumeric,
  sanitizePipSwapBoxConfig,
  sanitizePipVisibilityWindows,
} from '../src/lib/pipSwapLayout.ts';
import { computeCoverCropRect, evenInt } from '../src/lib/smartLayoutGeometry.ts';
import { computeEvenCropPixels, sanitizeMediaCropRect } from './cropUtils.ts';
import {
  ensureAlphaCornerMaskPngSync,
  ensureCornerSpandrelPngSync,
  escapeSendcmdFilterPath,
  type CornerKey,
} from './smartlayout/DynamicAnimationFfmpeg.ts';
import { storage } from './storage.ts';
import type {
  BorderImageTransform,
  DynamicLayoutEasing,
  MediaCropRect,
  PipAnimationMode,
  PipOverlayAspectRatio,
  PipOverlayConfig,
  PipSwapCustomState,
  PipSwapInitialFocus,
  PipSwapStyle,
  TimelineMainBackgroundConfig,
  TimelineMainTransformConfig,
} from './types.ts';

const ALLOWED_PIP_RATIOS = new Set<PipOverlayAspectRatio>([
  'original',
  '16:9',
  '9:16',
  '1:1',
  '4:5',
]);

function clamp(value: number, min: number, max: number, fallback: number): number {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

function makeEven(n: number, min: number = 2): number {
  const rounded = Math.max(min, Math.round(n));
  return rounded % 2 === 0 ? rounded : Math.max(min, rounded - 1);
}

function normalizeHexColor(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().replace(/^#+/, '');
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) {
    return `#${trimmed.toUpperCase()}`;
  }
  if (/^[0-9a-fA-F]{3}$/.test(trimmed)) {
    const expanded = trimmed
      .split('')
      .map((ch) => ch + ch)
      .join('')
      .toUpperCase();
    return `#${expanded}`;
  }
  return fallback;
}

export function sanitizeBorderImageTransform(
  raw?: Partial<BorderImageTransform> | null
): BorderImageTransform {
  return {
    x: Number(clamp(Number(raw?.x ?? 0), -0.6, 0.8, 0).toFixed(3)),
    y: Number(clamp(Number(raw?.y ?? 0), -0.6, 0.8, 0).toFixed(3)),
    width: Number(clamp(Number(raw?.width ?? 1), 0.2, 2.0, 1).toFixed(3)),
    height: Number(clamp(Number(raw?.height ?? 1), 0.2, 2.0, 1).toFixed(3)),
    opacity: Number(clamp(Number(raw?.opacity ?? 1), 0.1, 1, 1).toFixed(2)),
  };
}

export function createDefaultPipOverlayConfig(
  overrides?: Partial<PipOverlayConfig>
): PipOverlayConfig {
  const topY = clamp(Number(overrides?.topY ?? 0.06), 0, 0.92, 0.06);
  const rawBottom = clamp(Number(overrides?.bottomY ?? 0.68), 0, 0.92, 0.68);
  const bottomY = Math.max(topY, rawBottom);

  return {
    enabled: Boolean(overrides?.enabled),
    videoRelativePath: overrides?.videoRelativePath,
    originalFilename: overrides?.originalFilename,
    srcWidth:
      typeof overrides?.srcWidth === 'number' && Number.isFinite(overrides.srcWidth)
        ? overrides.srcWidth
        : undefined,
    srcHeight:
      typeof overrides?.srcHeight === 'number' && Number.isFinite(overrides.srcHeight)
        ? overrides.srcHeight
        : undefined,
    durationSec:
      typeof overrides?.durationSec === 'number' && Number.isFinite(overrides.durationSec)
        ? overrides.durationSec
        : undefined,
    hasAudio:
      typeof overrides?.hasAudio === 'boolean' ? overrides.hasAudio : undefined,
    x: clamp(Number(overrides?.x ?? 0.62), 0, 0.92, 0.62),
    y: clamp(Number(overrides?.y ?? 0.08), 0, 0.92, 0.08),
    width: clamp(Number(overrides?.width ?? 0.33), 0.12, 0.88, 0.33),
    aspectRatio:
      overrides?.aspectRatio && ALLOWED_PIP_RATIOS.has(overrides.aspectRatio)
        ? overrides.aspectRatio
        : 'original',
    borderRadius: Math.round(clamp(Number(overrides?.borderRadius ?? 18), 0, 64, 18)),
    borderWidth: Math.round(clamp(Number(overrides?.borderWidth ?? 2), 0, 24, 2)),
    borderColor: normalizeHexColor(overrides?.borderColor, '#FFFFFF'),
    borderImageRelativePath: overrides?.borderImageRelativePath || undefined,
    borderImageFilename: overrides?.borderImageRelativePath
      ? overrides?.borderImageFilename || undefined
      : undefined,
    borderImageTransform:
      overrides?.borderImageRelativePath && overrides?.borderImageTransform
        ? sanitizeBorderImageTransform(overrides.borderImageTransform)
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
    swapStateA: overrides?.swapStateA
      ? {
          main: sanitizePipSwapBoxConfig(overrides.swapStateA.main),
          pip: sanitizePipSwapBoxConfig(overrides.swapStateA.pip),
        }
      : undefined,
    swapStateB: overrides?.swapStateB
      ? {
          main: sanitizePipSwapBoxConfig(overrides.swapStateB.main),
          pip: sanitizePipSwapBoxConfig(overrides.swapStateB.pip),
        }
      : undefined,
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
    crop: sanitizeMediaCropRect(overrides?.crop),
  };
}

export function sanitizePipOverlayPatch(
  incoming: Partial<PipOverlayConfig>,
  existing?: PipOverlayConfig
): PipOverlayConfig {
  const base = createDefaultPipOverlayConfig(existing);
  const topY =
    incoming.topY !== undefined
      ? clamp(Number(incoming.topY), 0, 0.92, base.topY)
      : base.topY;
  const rawBottom =
    incoming.bottomY !== undefined
      ? clamp(Number(incoming.bottomY), 0, 0.92, base.bottomY)
      : base.bottomY;
  const bottomY = Math.max(topY, rawBottom);

  return {
    enabled: typeof incoming.enabled === 'boolean' ? incoming.enabled : base.enabled,
    videoRelativePath:
      incoming.videoRelativePath !== undefined
        ? incoming.videoRelativePath || undefined
        : base.videoRelativePath,
    originalFilename:
      incoming.originalFilename !== undefined
        ? incoming.originalFilename || undefined
        : base.originalFilename,
    srcWidth:
      typeof incoming.srcWidth === 'number' && Number.isFinite(incoming.srcWidth)
        ? incoming.srcWidth
        : incoming.videoRelativePath === ''
          ? undefined
          : base.srcWidth,
    srcHeight:
      typeof incoming.srcHeight === 'number' && Number.isFinite(incoming.srcHeight)
        ? incoming.srcHeight
        : incoming.videoRelativePath === ''
          ? undefined
          : base.srcHeight,
    durationSec:
      typeof incoming.durationSec === 'number' && Number.isFinite(incoming.durationSec)
        ? incoming.durationSec
        : incoming.videoRelativePath === ''
          ? undefined
          : base.durationSec,
    hasAudio:
      typeof incoming.hasAudio === 'boolean'
        ? incoming.hasAudio
        : incoming.videoRelativePath === ''
          ? undefined
          : base.hasAudio,
    x: incoming.x !== undefined ? clamp(Number(incoming.x), 0, 0.92, base.x) : base.x,
    y: incoming.y !== undefined ? clamp(Number(incoming.y), 0, 0.92, base.y) : base.y,
    width:
      incoming.width !== undefined
        ? clamp(Number(incoming.width), 0.12, 0.88, base.width)
        : base.width,
    aspectRatio:
      incoming.aspectRatio && ALLOWED_PIP_RATIOS.has(incoming.aspectRatio)
        ? incoming.aspectRatio
        : base.aspectRatio,
    borderRadius:
      incoming.borderRadius !== undefined
        ? Math.round(clamp(Number(incoming.borderRadius), 0, 64, base.borderRadius))
        : base.borderRadius,
    borderWidth:
      incoming.borderWidth !== undefined
        ? Math.round(clamp(Number(incoming.borderWidth), 0, 24, base.borderWidth))
        : base.borderWidth,
    borderColor:
      incoming.borderColor !== undefined
        ? normalizeHexColor(incoming.borderColor, base.borderColor)
        : base.borderColor,
    borderImageRelativePath:
      incoming.borderImageRelativePath !== undefined
        ? incoming.borderImageRelativePath || undefined
        : base.borderImageRelativePath,
    borderImageFilename:
      incoming.borderImageFilename !== undefined
        ? incoming.borderImageFilename || undefined
        : (incoming.borderImageRelativePath as unknown) === null ||
            incoming.borderImageRelativePath === ''
          ? undefined
          : incoming.borderImageRelativePath || base.borderImageRelativePath
            ? base.borderImageFilename
            : undefined,
    borderImageTransform:
      (incoming.borderImageRelativePath as unknown) === null ||
      incoming.borderImageRelativePath === '' ||
      (incoming.borderImageTransform as unknown) === null
        ? undefined
        : incoming.borderImageTransform !== undefined
          ? sanitizeBorderImageTransform(incoming.borderImageTransform)
          : incoming.borderImageRelativePath || base.borderImageRelativePath
            ? base.borderImageTransform
            : undefined,
    opacity:
      incoming.opacity !== undefined
        ? clamp(Number(incoming.opacity), 0.2, 1, base.opacity)
        : base.opacity,
    loopVideo:
      typeof incoming.loopVideo === 'boolean' ? incoming.loopVideo : base.loopVideo,
    muted: typeof incoming.muted === 'boolean' ? incoming.muted : base.muted,
    volume:
      incoming.volume !== undefined
        ? clamp(Number(incoming.volume), 0, 1, base.volume)
        : base.volume,
    animationEnabled:
      typeof incoming.animationEnabled === 'boolean'
        ? incoming.animationEnabled
        : base.animationEnabled,
    animationMode:
      incoming.animationMode === 'swap_focus' || incoming.animationMode === 'vertical_bounce'
        ? incoming.animationMode
        : base.animationMode,
    cycleDurationSec:
      incoming.cycleDurationSec !== undefined
        ? clamp(Number(incoming.cycleDurationSec), 2, 120, base.cycleDurationSec)
        : base.cycleDurationSec,
    topY,
    bottomY,
    swapIntervalSec:
      incoming.swapIntervalSec !== undefined
        ? clamp(Number(incoming.swapIntervalSec), 1, 60, base.swapIntervalSec ?? 5)
        : base.swapIntervalSec,
    swapTransitionSec:
      incoming.swapTransitionSec !== undefined
        ? clamp(Number(incoming.swapTransitionSec), 0.2, 3, base.swapTransitionSec ?? 0.85)
        : base.swapTransitionSec,
    swapStyle:
      incoming.swapStyle === 'floating_cards' ||
      incoming.swapStyle === 'split_swap' ||
      incoming.swapStyle === 'pip_corner' ||
      incoming.swapStyle === 'custom'
        ? incoming.swapStyle
        : base.swapStyle,
    swapInitialFocus:
      incoming.swapInitialFocus === 'main_first' || incoming.swapInitialFocus === 'pip_first'
        ? incoming.swapInitialFocus
        : base.swapInitialFocus,
    swapBigShare:
      incoming.swapBigShare !== undefined
        ? clamp(Number(incoming.swapBigShare), 0.55, 0.82, base.swapBigShare ?? 0.68)
        : base.swapBigShare,
    swapEasing:
      incoming.swapEasing === 'linear' ||
      incoming.swapEasing === 'ease-in' ||
      incoming.swapEasing === 'ease-out' ||
      incoming.swapEasing === 'ease-in-out'
        ? incoming.swapEasing
        : base.swapEasing,
    swapStateA: sanitizeStatePatch(incoming.swapStateA, base.swapStateA),
    swapStateB: sanitizeStatePatch(incoming.swapStateB, base.swapStateB),
    swapBorderBySize:
      typeof incoming.swapBorderBySize === 'boolean'
        ? incoming.swapBorderBySize
        : Boolean(base.swapBorderBySize),
    visibilityWindowEnabled:
      typeof incoming.visibilityWindowEnabled === 'boolean'
        ? incoming.visibilityWindowEnabled
        : Boolean(base.visibilityWindowEnabled),
    visibilityWindows:
      incoming.visibilityWindows !== undefined
        ? sanitizePipVisibilityWindows(incoming.visibilityWindows)
        : sanitizePipVisibilityWindows(base.visibilityWindows),
    visibilitySyncMode:
      incoming.visibilitySyncMode === 'from_window_start' ||
      incoming.visibilitySyncMode === 'sync_with_main'
        ? incoming.visibilitySyncMode
        : base.visibilitySyncMode ?? 'sync_with_main',
    layerOrder:
      incoming.layerOrder === 'below_overlays' || incoming.layerOrder === 'above_overlays'
        ? incoming.layerOrder
        : base.layerOrder ?? 'above_overlays',
    flipX: typeof incoming.flipX === 'boolean' ? incoming.flipX : Boolean(base.flipX),
    flipY: typeof incoming.flipY === 'boolean' ? incoming.flipY : Boolean(base.flipY),
    crop:
      incoming.crop === null
        ? undefined
        : incoming.crop !== undefined
          ? sanitizeMediaCropRect(incoming.crop)
          : base.crop,
  };
}

function buildPipSourceCropInfo(
  crop: MediaCropRect | null | undefined,
  rawW?: number,
  rawH?: number
): {
  cropFilter: string;
  effW?: number;
  effH?: number;
} {
  const cleanCrop = sanitizeMediaCropRect(crop);
  if (!cleanCrop) {
    return { cropFilter: '', effW: rawW, effH: rawH };
  }
  if (rawW && rawH && rawW >= 16 && rawH >= 16) {
    const { cropW, cropH, cropX, cropY } = computeEvenCropPixels(cleanCrop, rawW, rawH);
    return {
      cropFilter: `crop=${cropW}:${cropH}:${cropX}:${cropY},`,
      effW: cropW,
      effH: cropH,
    };
  }
  const w = clamp(cleanCrop.width, 0.05, 1, 1);
  const h = clamp(cleanCrop.height, 0.05, 1, 1);
  const x = clamp(cleanCrop.x, 0, 0.95, 0);
  const y = clamp(cleanCrop.y, 0, 0.95, 0);
  return {
    cropFilter: `crop=w='max(2,floor(iw*${w.toFixed(4)}/2)*2)':h='max(2,floor(ih*${h.toFixed(4)}/2)*2)':x='min(iw-ow,max(0,floor(iw*${x.toFixed(4)})))':y='min(ih-oh,max(0,floor(ih*${y.toFixed(4)})))',`,
    effW: rawW ? makeEven(Math.max(16, rawW * w), 2) : undefined,
    effH: rawH ? makeEven(Math.max(16, rawH * h), 2) : undefined,
  };
}

function sanitizeStatePatch(
  incoming?: Partial<PipSwapCustomState> | null,
  base?: PipSwapCustomState
): PipSwapCustomState | undefined {
  if (incoming === undefined) return base;
  if (!incoming || typeof incoming !== 'object') return base;
  return {
    main: sanitizePipSwapBoxConfig(incoming.main, base?.main),
    pip: sanitizePipSwapBoxConfig(incoming.pip, base?.pip),
  };
}

export function resolvePipAspectValue(
  ratio: PipOverlayAspectRatio,
  srcWidth?: number,
  srcHeight?: number
): number {
  switch (ratio) {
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

export function resolvePipRenderPixels(params: {
  pip: PipOverlayConfig;
  outW: number;
  outH: number;
  pipSrcW?: number;
  pipSrcH?: number;
}): {
  pipW: number;
  pipH: number;
  xPx: number;
  yPx: number;
  topYPx: number;
  bottomYPx: number;
  radiusPx: number;
  borderPx: number;
} {
  const { pip, outW, outH } = params;
  const pipRatio = resolvePipAspectValue(
    pip.aspectRatio,
    params.pipSrcW ?? pip.srcWidth,
    params.pipSrcH ?? pip.srcHeight
  );
  const pipW = makeEven(Math.min(outW - 4, outW * clamp(pip.width, 0.12, 0.88, 0.33)), 24);
  const pipH = makeEven(Math.min(outH - 4, Math.max(24, pipW / Math.max(0.25, pipRatio))), 24);
  const maxX = Math.max(0, outW - pipW);
  const maxY = Math.max(0, outH - pipH);

  const xPx = Math.round(clamp(pip.x, 0, 1, 0.62) * outW);
  const clampedX = Math.max(0, Math.min(maxX, xPx));

  const yPx = Math.round(clamp(pip.y, 0, 1, 0.08) * outH);
  const clampedY = Math.max(0, Math.min(maxY, yPx));

  const topYPx = Math.max(0, Math.min(maxY, Math.round(clamp(pip.topY, 0, 1, 0.06) * outH)));
  const rawBottomPx = Math.round(clamp(pip.bottomY, 0, 1, 0.68) * outH);
  const bottomYPx = Math.max(topYPx, Math.min(maxY, rawBottomPx));

  const scaleFactor = Math.min(outW, outH) / 1080;
  const maxRadius = Math.floor(Math.min(pipW, pipH) / 2);
  const radiusPx = Math.max(0, Math.min(maxRadius, Math.round(pip.borderRadius * scaleFactor)));
  const borderPx = Math.max(0, Math.min(48, Math.round(pip.borderWidth * scaleFactor)));

  return {
    pipW,
    pipH,
    xPx: clampedX,
    yPx: clampedY,
    topYPx,
    bottomYPx,
    radiusPx,
    borderPx,
  };
}

// CRC32 table for fast pure-Node PNG generation
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width: number, height: number, colorType: 0 | 6, rawScanlines: Buffer): Buffer {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = colorType; // 0 = grayscale, 6 = RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(rawScanlines, { level: 3 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function roundedRectSdf(px: number, py: number, w: number, h: number, r: number): number {
  if (r <= 0) {
    const dx = Math.abs(px + 0.5 - w / 2) - w / 2;
    const dy = Math.abs(py + 0.5 - h / 2) - h / 2;
    return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0);
  }
  const qx = Math.abs(px + 0.5 - w / 2) - (w / 2 - r);
  const qy = Math.abs(py + 0.5 - h / 2) - (h / 2 - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return [255, 255, 255];
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export async function ensurePipOverlayPngAssets(params: {
  cacheDir: string;
  width: number;
  height: number;
  radiusPx: number;
  borderPx: number;
  borderColor: string;
  opacity: number;
}): Promise<{ maskPngPath?: string; borderPngPath?: string }> {
  const { cacheDir, width, height, radiusPx, borderPx, borderColor, opacity } = params;
  const needsMask = radiusPx > 0 || opacity < 0.999;
  const needsBorder = borderPx > 0;
  if (!needsMask && !needsBorder) return {};

  await fs.promises.mkdir(cacheDir, { recursive: true });
  const keyHash = crypto
    .createHash('sha1')
    .update(`${width}x${height}_r${radiusPx}_b${borderPx}_${borderColor}_o${opacity.toFixed(2)}`)
    .digest('hex')
    .slice(0, 16);

  let maskPngPath: string | undefined;
  let borderPngPath: string | undefined;

  if (needsMask) {
    maskPngPath = path.join(cacheDir, `mask-${keyHash}.png`);
    if (!fs.existsSync(maskPngPath)) {
      const rowStride = 1 + width;
      const scanlines = Buffer.alloc(rowStride * height);
      for (let y = 0; y < height; y++) {
        const rowOff = y * rowStride;
        scanlines[rowOff] = 0; // filter None
        for (let x = 0; x < width; x++) {
          const dist = roundedRectSdf(x, y, width, height, radiusPx);
          const coverage = Math.max(0, Math.min(1, 0.5 - dist));
          scanlines[rowOff + 1 + x] = Math.round(coverage * opacity * 255);
        }
      }
      await fs.promises.writeFile(maskPngPath, encodePng(width, height, 0, scanlines));
    }
  }

  if (needsBorder) {
    borderPngPath = path.join(cacheDir, `border-${keyHash}.png`);
    if (!fs.existsSync(borderPngPath)) {
      const [r, g, b] = parseHexRgb(borderColor);
      const rowStride = 1 + width * 4;
      const scanlines = Buffer.alloc(rowStride * height);
      for (let y = 0; y < height; y++) {
        const rowOff = y * rowStride;
        scanlines[rowOff] = 0;
        for (let x = 0; x < width; x++) {
          const dist = roundedRectSdf(x, y, width, height, radiusPx);
          const outer = Math.max(0, Math.min(1, 0.5 - dist));
          const inner = Math.max(0, Math.min(1, 0.5 - (dist + borderPx)));
          const ringAlpha = Math.max(0, outer - inner) * opacity;
          const pOff = rowOff + 1 + x * 4;
          scanlines[pOff] = r;
          scanlines[pOff + 1] = g;
          scanlines[pOff + 2] = b;
          scanlines[pOff + 3] = Math.round(ringAlpha * 255);
        }
      }
      await fs.promises.writeFile(borderPngPath, encodePng(width, height, 6, scanlines));
    }
  }

  return { maskPngPath, borderPngPath };
}

export interface PipFfmpegOverlayPlan {
  applied: boolean;
  inputArgs: string[];
  inputCount: number;
  filterChain: string[];
  outLabel: string;
  pipAudioInputIndex?: number;
  pipAudioVolume?: number;
  pipHasAudio?: boolean;
  pipLoopVideo?: boolean;
  pipDurationSec?: number;
  pipTimelineOffsetSec?: number;
  cleanupPaths?: string[];
  handledMainDirectly?: boolean;
}

interface SwapBoxSnap {
  cw: number;
  ch: number;
  cx: number;
  cy: number;
  ox: number;
  oy: number;
  ow: number;
  oh: number;
  z: number;
  r: number;
  isBig: boolean;
}

function snapBox(
  box: ReturnType<typeof evaluatePipSwapFrame>['main'],
  srcEvenW: number,
  srcEvenH: number,
  outW: number,
  outH: number
): SwapBoxSnap {
  const cw = Math.min(srcEvenW, evenInt(clamp(box.crop.cropW, 2, srcEvenW, srcEvenW), 2));
  const ch = Math.min(srcEvenH, evenInt(clamp(box.crop.cropH, 2, srcEvenH, srcEvenH), 2));
  const cx = Math.max(0, Math.min(srcEvenW - cw, Math.round(box.crop.cropX / 2) * 2));
  const cy = Math.max(0, Math.min(srcEvenH - ch, Math.round(box.crop.cropY / 2) * 2));
  const ow = Math.min(outW, evenInt(clamp(box.outW, 16, outW, outW), 16));
  const oh = Math.min(outH, evenInt(clamp(box.outH, 16, outH, outH), 16));
  const ox = Math.max(0, Math.min(outW - ow, Math.round(box.outX / 2) * 2));
  const oy = Math.max(0, Math.min(outH - oh, Math.round(box.outY / 2) * 2));
  return {
    cw,
    ch,
    cx,
    cy,
    ox,
    oy,
    ow,
    oh,
    z: box.zIndex,
    r: Math.max(0, Math.round(box.borderRadius || 0)),
    isBig: Boolean(box.isBig),
  };
}

function snapBoxesEqual(a: SwapBoxSnap, b: SwapBoxSnap): boolean {
  return (
    a.cw === b.cw &&
    a.ch === b.ch &&
    a.cx === b.cx &&
    a.cy === b.cy &&
    a.ox === b.ox &&
    a.oy === b.oy &&
    a.ow === b.ow &&
    a.oh === b.oh &&
    a.z === b.z &&
    a.r === b.r &&
    a.isBig === b.isBig
  );
}

async function buildFfmpegPipSwapPlan(params: {
  pip: PipOverlayConfig;
  pipVideoAbsPath: string;
  pipSrcWidth?: number;
  pipSrcHeight?: number;
  pipHasAudio?: boolean;
  cacheDir: string;
  inVideoLabel: string;
  outVideoLabel: string;
  outWidth: number;
  outHeight: number;
  clipDurationSec: number;
  firstInputIndex: number;
  mainSourceLabel?: string;
  mainSrcWidth?: number;
  mainSrcHeight?: number;
  mainCropOffsetX?: number;
  mainTransform?: TimelineMainTransformConfig | null;
  mainBackground?: TimelineMainBackgroundConfig | null;
  fps?: number;
}): Promise<PipFfmpegOverlayPlan> {
  const {
    pip,
    pipVideoAbsPath,
    cacheDir,
    inVideoLabel,
    outVideoLabel,
    outWidth,
    outHeight,
    clipDurationSec,
    firstInputIndex,
  } = params;

  const fps = Math.max(24, Math.min(60, Math.round(params.fps || 30)));
  const safeDurSec = Math.max(0.5, clipDurationSec);
  const safeDur = safeDurSec.toFixed(3);
  const cleanupPaths: string[] = [];

  const mainInputLabel = params.mainSourceLabel ?? inVideoLabel;
  const mSrcW = evenInt(Math.max(32, params.mainSrcWidth ?? outWidth), 2);
  const mSrcH = evenInt(Math.max(32, params.mainSrcHeight ?? outHeight), 2);
  const mOffsetX = clamp(Number(params.mainCropOffsetX ?? 0.5), 0, 1, 0.5);
  const rawPSrcW = evenInt(Math.max(32, params.pipSrcWidth ?? pip.srcWidth ?? outWidth), 2);
  const rawPSrcH = evenInt(Math.max(32, params.pipSrcHeight ?? pip.srcHeight ?? outHeight), 2);
  const pipSourceCrop = buildPipSourceCropInfo(pip.crop, rawPSrcW, rawPSrcH);
  const pSrcW = evenInt(Math.max(16, pipSourceCrop.effW ?? rawPSrcW), 2);
  const pSrcH = evenInt(Math.max(16, pipSourceCrop.effH ?? rawPSrcH), 2);
  const pipFlipFilters = [
    pip.flipX ? 'hflip' : '',
    pip.flipY ? 'vflip' : '',
  ].filter(Boolean);
  const pipFlipChain = pipFlipFilters.length > 0 ? `${pipFlipFilters.join(',')},` : '';

  const style: PipSwapStyle = pip.swapStyle ?? 'floating_cards';
  const mainHasBorderImage = Boolean(
    params.mainTransform?.borderImageRelativePath &&
      storage.fileExists(params.mainTransform.borderImageRelativePath)
  );
  const mainBorderWidthVal = Math.round(
    clamp(Number(params.mainTransform?.borderWidth ?? 0), 0, 24, 0)
  );
  const mainBorderColorVal = normalizeHexColor(params.mainTransform?.borderColor, '#FFFFFF');
  const dt = 1 / fps;
  const numSteps = Math.max(1, Math.ceil(safeDurSec * fps));

  const cleanVisWindows = sanitizePipVisibilityWindows(pip.visibilityWindows, safeDurSec);
  const visDelaySec =
    pip.visibilityWindowEnabled &&
    pip.visibilitySyncMode === 'from_window_start' &&
    cleanVisWindows.length > 0
      ? cleanVisWindows[0].startSec
      : 0;
  const pipSyncTpadChain =
    visDelaySec > 0.05
      ? `setpts=PTS-STARTPTS,tpad=start_duration=${visDelaySec.toFixed(3)}:start_mode=clone,`
      : '';

  interface SampleRow {
    t: number;
    phase: string;
    pipHidden: boolean;
    m: SwapBoxSnap;
    p: SwapBoxSnap;
  }

  const samples: SampleRow[] = [];
  for (let i = 0; i <= numSteps; i++) {
    const t = Math.min(safeDurSec, i * dt);
    const evalF = evaluatePipSwapFrame({
      pip,
      outW: outWidth,
      outH: outHeight,
      mainSrcW: mSrcW,
      mainSrcH: mSrcH,
      pipSrcW: pSrcW,
      pipSrcH: pSrcH,
      mainCropOffsetX: mOffsetX,
      mainBorderWidth: mainBorderWidthVal,
      mainBorderColor: mainBorderColorVal,
      mainHasBorderImage,
      tSec: t,
      durationSec: safeDurSec,
      roundToEven: true,
    });
    const mSnap = snapBox(evalF.main, mSrcW, mSrcH, outWidth, outHeight);
    const pSnap = snapBox(evalF.pip, pSrcW, pSrcH, outWidth, outHeight);
    const curHidden = Boolean(evalF.pipHidden);
    if (
      samples.length === 0 ||
      samples[samples.length - 1].phase !== evalF.state.phase ||
      samples[samples.length - 1].pipHidden !== curHidden ||
      !snapBoxesEqual(samples[samples.length - 1].m, mSnap) ||
      !snapBoxesEqual(samples[samples.length - 1].p, pSnap)
    ) {
      samples.push({ t, phase: evalF.state.phase, pipHidden: curHidden, m: mSnap, p: pSnap });
    }
  }

  const initEval = evaluatePipSwapFrame({
    pip,
    outW: outWidth,
    outH: outHeight,
    mainSrcW: mSrcW,
    mainSrcH: mSrcH,
    pipSrcW: pSrcW,
    pipSrcH: pSrcH,
    mainCropOffsetX: mOffsetX,
    mainBorderWidth: mainBorderWidthVal,
    mainBorderColor: mainBorderColorVal,
    mainHasBorderImage,
    tSec: 0,
    durationSec: safeDurSec,
    roundToEven: true,
  });
  const initM = samples[0]?.m ?? snapBox(initEval.main, mSrcW, mSrcH, outWidth, outHeight);
  const initP = samples[0]?.p ?? snapBox(initEval.pip, pSrcW, pSrcH, outWidth, outHeight);
  const initHidden = samples[0]?.pipHidden ?? Boolean(initEval.pipHidden);

  const inputArgs: string[] = [];
  let nextIdx = firstInputIndex;

  const pipVideoInputIdx = nextIdx++;
  if (pip.loopVideo !== false) {
    inputArgs.push('-stream_loop', '-1');
  }
  inputArgs.push('-i', pipVideoAbsPath);

  const uid = crypto.randomBytes(4).toString('hex');
  await fs.promises.mkdir(cacheDir, { recursive: true });
  const cmdFilePath = path.join(os.tmpdir(), `pip_swap_${uid}.txt`);
  cleanupPaths.push(cmdFilePath);

  const filterChain: string[] = [];

  if (style === 'pip_corner') {
    const cornerRatio = resolvePipCornerAspectNumeric(pip.aspectRatio, pSrcW, pSrcH);
    const cornerW = evenInt(
      clamp(Number(pip.width ?? 0.34), 0.14, 0.7, 0.34) * outWidth,
      24
    );
    const cornerH = evenInt(
      Math.min(outHeight * 0.72, Math.max(24, cornerW / Math.max(0.25, cornerRatio))),
      24
    );
    const cornerX = Math.max(
      0,
      Math.min(outWidth - cornerW, Math.round((clamp(Number(pip.x ?? 0.62), 0, 1, 0.62) * outWidth) / 2) * 2)
    );
    const cornerY = Math.max(
      0,
      Math.min(outHeight - cornerH, Math.round((clamp(Number(pip.y ?? 0.08), 0, 1, 0.08) * outHeight) / 2) * 2)
    );
    const scaleFactor = Math.min(outWidth, outHeight) / 1080;
    const cornerRadius = Math.max(
      0,
      Math.min(Math.floor(Math.min(cornerW, cornerH) / 2), Math.round((pip.borderRadius ?? 18) * scaleFactor))
    );
    const cornerBorderW = Math.max(
      0,
      Math.min(48, Math.round((pip.borderWidth ?? 2) * scaleFactor))
    );

    const swapBorderBySize = Boolean(pip.swapBorderBySize);
    const customCornerBorderPath =
      pip.borderImageRelativePath && storage.fileExists(pip.borderImageRelativePath)
        ? storage.getFilePath(pip.borderImageRelativePath)
        : undefined;
    const { maskPngPath, borderPngPath: generatedCornerBorderPng } =
      await ensurePipOverlayPngAssets({
        cacheDir,
        width: cornerW,
        height: cornerH,
        radiusPx: cornerRadius,
        borderPx: customCornerBorderPath ? 0 : cornerBorderW,
        borderColor: pip.borderColor || '#FFFFFF',
        opacity: clamp(Number(pip.opacity ?? 1), 0.2, 1, 1),
      });
    const borderPngPath = customCornerBorderPath ?? generatedCornerBorderPng;

    let fullscreenColorBorderPng: string | undefined;
    if (swapBorderBySize && cornerBorderW > 0) {
      const { borderPngPath: fullColorBdr } = await ensurePipOverlayPngAssets({
        cacheDir,
        width: outWidth,
        height: outHeight,
        radiusPx: 0,
        borderPx: cornerBorderW,
        borderColor: normalizeHexColor(pip.borderColor, '#FFFFFF'),
        opacity: 1,
      });
      fullscreenColorBorderPng = fullColorBdr;
    }

    const useHoldCornerMask = Boolean(maskPngPath || borderPngPath);
    let maskInputIdx: number | undefined;
    let borderInputIdx: number | undefined;
    let pipFullBorderInputIdx: number | undefined;
    const imgDurStr = (safeDurSec + 0.5).toFixed(3);
    if (useHoldCornerMask && maskPngPath) {
      maskInputIdx = nextIdx++;
      inputArgs.push('-i', maskPngPath);
    }
    if (useHoldCornerMask && borderPngPath) {
      borderInputIdx = nextIdx++;
      inputArgs.push('-i', borderPngPath);
    }
    if (fullscreenColorBorderPng) {
      pipFullBorderInputIdx = nextIdx++;
      inputArgs.push('-i', fullscreenColorBorderPng);
    }

    const cornerCustomBdrTx = customCornerBorderPath
      ? sanitizeBorderImageTransform(pip.borderImageTransform)
      : null;
    const cornerCustomBdrW = cornerCustomBdrTx
      ? evenInt(clamp(cornerCustomBdrTx.width * cornerW, 16, cornerW * 2, cornerW), 16)
      : 0;
    const cornerCustomBdrH = cornerCustomBdrTx
      ? evenInt(clamp(cornerCustomBdrTx.height * cornerH, 16, cornerH * 2, cornerH), 16)
      : 0;
    const cornerCustomBdrX = cornerCustomBdrTx ? Math.round(cornerCustomBdrTx.x * cornerW) : 0;
    const cornerCustomBdrY = cornerCustomBdrTx ? Math.round(cornerCustomBdrTx.y * cornerH) : 0;

    const offscreenX = outWidth + 128;
    const cmdLines: string[] = [];

    const getCornerControls = (row: SampleRow) => {
      if (row.pipHidden) {
        return {
          underX: offscreenX,
          mTopX: offscreenX,
          mTopY: 0,
          pTopX: offscreenX,
          pTopY: 0,
          mHoldX: offscreenX,
          mHoldY: 0,
          pHoldX: offscreenX,
          pHoldY: 0,
          cBdrX: offscreenX,
          cBdrY: 0,
          pFullBdrX: offscreenX,
        };
      }
      const isHold = row.phase === 'hold_a' || row.phase === 'hold_b';
      const underIsPip = row.p.z <= row.m.z;
      const underX = underIsPip ? 0 : offscreenX;
      const topMainDynamic = !underIsPip ? false : !(isHold && useHoldCornerMask);
      const topPipDynamic = underIsPip ? false : !(isHold && useHoldCornerMask);
      const topMainHold = underIsPip && isHold && useHoldCornerMask;
      const topPipHold = !underIsPip && isHold && useHoldCornerMask;
      const anyCornerHold = topMainHold || topPipHold;
      const showCustomCornerBdr = swapBorderBySize ? topPipHold : anyCornerHold;
      const showFullPipColorBdr = swapBorderBySize && underIsPip && row.p.isBig;
      return {
        underX,
        mTopX: topMainDynamic ? row.m.ox : offscreenX,
        mTopY: topMainDynamic ? row.m.oy : 0,
        pTopX: topPipDynamic ? row.p.ox : offscreenX,
        pTopY: topPipDynamic ? row.p.oy : 0,
        mHoldX: topMainHold ? cornerX : offscreenX,
        mHoldY: topMainHold ? cornerY : 0,
        pHoldX: topPipHold ? cornerX : offscreenX,
        pHoldY: topPipHold ? cornerY : 0,
        cBdrX: showCustomCornerBdr ? cornerX + cornerCustomBdrX : offscreenX,
        cBdrY: showCustomCornerBdr ? cornerY + cornerCustomBdrY : 0,
        pFullBdrX: showFullPipColorBdr ? 0 : offscreenX,
      };
    };

    const initCtrl = getCornerControls(samples[0]);
    for (let i = 1; i < samples.length; i++) {
      const prev = samples[i - 1];
      const cur = samples[i];
      const pCtrl = getCornerControls(prev);
      const cCtrl = getCornerControls(cur);
      const parts: string[] = [];

      if (cur.m.cw !== prev.m.cw || cur.m.ch !== prev.m.ch || cur.m.cx !== prev.m.cx || cur.m.cy !== prev.m.cy) {
        parts.push(`crop@ps_c0 w ${cur.m.cw}, crop@ps_c0 h ${cur.m.ch}, crop@ps_c0 x ${cur.m.cx}, crop@ps_c0 y ${cur.m.cy}`);
      }
      if (cur.m.ow !== prev.m.ow || cur.m.oh !== prev.m.oh) {
        parts.push(`scale@ps_s0 w ${cur.m.ow}, scale@ps_s0 h ${cur.m.oh}`);
      }
      if (cur.p.cw !== prev.p.cw || cur.p.ch !== prev.p.ch || cur.p.cx !== prev.p.cx || cur.p.cy !== prev.p.cy) {
        parts.push(`crop@ps_c1 w ${cur.p.cw}, crop@ps_c1 h ${cur.p.ch}, crop@ps_c1 x ${cur.p.cx}, crop@ps_c1 y ${cur.p.cy}`);
      }
      if (cur.p.ow !== prev.p.ow || cur.p.oh !== prev.p.oh) {
        parts.push(`scale@ps_s1 w ${cur.p.ow}, scale@ps_s1 h ${cur.p.oh}`);
      }
      if (cCtrl.underX !== pCtrl.underX) {
        parts.push(`overlay@ps_uf x ${cCtrl.underX}`);
      }
      if (pipFullBorderInputIdx !== undefined && cCtrl.pFullBdrX !== pCtrl.pFullBdrX) {
        parts.push(`overlay@ps_p_fb x ${cCtrl.pFullBdrX}`);
      }
      if (cCtrl.mTopX !== pCtrl.mTopX || cCtrl.mTopY !== pCtrl.mTopY) {
        parts.push(`overlay@ps_to0 x ${cCtrl.mTopX}, overlay@ps_to0 y ${cCtrl.mTopY}`);
      }
      if (cCtrl.pTopX !== pCtrl.pTopX || cCtrl.pTopY !== pCtrl.pTopY) {
        parts.push(`overlay@ps_to1 x ${cCtrl.pTopX}, overlay@ps_to1 y ${cCtrl.pTopY}`);
      }
      if (useHoldCornerMask) {
        if (cCtrl.mHoldX !== pCtrl.mHoldX || cCtrl.mHoldY !== pCtrl.mHoldY) {
          parts.push(`overlay@ps_ho0 x ${cCtrl.mHoldX}, overlay@ps_ho0 y ${cCtrl.mHoldY}`);
        }
        if (cCtrl.pHoldX !== pCtrl.pHoldX || cCtrl.pHoldY !== pCtrl.pHoldY) {
          parts.push(`overlay@ps_ho1 x ${cCtrl.pHoldX}, overlay@ps_ho1 y ${cCtrl.pHoldY}`);
        }
        if (customCornerBorderPath && borderInputIdx !== undefined) {
          if (cCtrl.cBdrX !== pCtrl.cBdrX || cCtrl.cBdrY !== pCtrl.cBdrY) {
            parts.push(`overlay@ps_hb x ${cCtrl.cBdrX}, overlay@ps_hb y ${cCtrl.cBdrY}`);
          }
        }
      }
      if (parts.length > 0) {
        cmdLines.push(`${cur.t.toFixed(4)} ${parts.join(', ')};`);
      }
    }

    const cornerHasSendCmd = cmdLines.length > 0;
    const escapedCmd = cornerHasSendCmd ? escapeSendcmdFilterPath(cmdFilePath) : '';
    if (cornerHasSendCmd) {
      fs.writeFileSync(cmdFilePath, cmdLines.join('\n') + '\n', 'utf-8');
    }

    const mFullCrop = computeCoverCropRect({
      srcWidth: mSrcW,
      srcHeight: mSrcH,
      targetWidth: outWidth,
      targetHeight: outHeight,
      roi: Math.abs(mOffsetX - 0.5) > 0.005 ? { offsetX: mOffsetX - 0.5 } : undefined,
      roundToEven: true,
    });
    const pFullCrop = computeCoverCropRect({
      srcWidth: pSrcW,
      srcHeight: pSrcH,
      targetWidth: outWidth,
      targetHeight: outHeight,
      roundToEven: true,
    });

    const mSplitCount = useHoldCornerMask ? 3 : 2;
    const mSplitTargets = useHoldCornerMask
      ? '[ps_m_full_in][ps_m_top_in][ps_m_hold_in]'
      : '[ps_m_full_in][ps_m_top_in]';
    const pSplitTargets = useHoldCornerMask
      ? '[ps_p_full_in][ps_p_top_in][ps_p_hold_in]'
      : '[ps_p_full_in][ps_p_top_in]';

    const mainPreScale =
      params.mainSrcWidth === mSrcW && params.mainSrcHeight === mSrcH
        ? ''
        : `scale=${mSrcW}:${mSrcH}:flags=bilinear,`;
    const pipPreScale =
      pipSourceCrop.cropFilter ||
      ((params.pipSrcWidth ?? pip.srcWidth) === pSrcW &&
        (params.pipSrcHeight ?? pip.srcHeight) === pSrcH)
        ? ''
        : `scale=${pSrcW}:${pSrcH}:flags=bilinear,`;

    filterChain.push(
      `${mainInputLabel}fps=${fps},setpts=PTS-STARTPTS,${mainPreScale}format=yuv420p,setsar=1${cornerHasSendCmd ? `,sendcmd=f='${escapedCmd}'` : ''},split=${mSplitCount}${mSplitTargets}`
    );
    filterChain.push(
      `[${pipVideoInputIdx}:v]${pipSyncTpadChain}trim=duration=${safeDur},setpts=PTS-STARTPTS,${pipSourceCrop.cropFilter}${pipFlipChain}fps=${fps},${pipPreScale}format=yuv420p,setsar=1,split=${mSplitCount}${pSplitTargets}`
    );

    filterChain.push(
      `[ps_m_full_in]crop=${mFullCrop.cropW}:${mFullCrop.cropH}:${mFullCrop.cropX}:${mFullCrop.cropY},scale=${outWidth}:${outHeight}:flags=bilinear,setsar=1[ps_m_full]`
    );
    filterChain.push(
      `[ps_p_full_in]crop=${pFullCrop.cropW}:${pFullCrop.cropH}:${pFullCrop.cropX}:${pFullCrop.cropY},scale=${outWidth}:${outHeight}:flags=bilinear,setsar=1[ps_p_full]`
    );

    filterChain.push(
      `[ps_m_top_in]crop@ps_c0=${initM.cw}:${initM.ch}:${initM.cx}:${initM.cy},scale@ps_s0=${initM.ow}:${initM.oh}:eval=frame:flags=bilinear,setsar=1,format=yuva420p[ps_m_top]`
    );
    filterChain.push(
      `[ps_p_top_in]crop@ps_c1=${initP.cw}:${initP.ch}:${initP.cx}:${initP.cy},scale@ps_s1=${initP.ow}:${initP.oh}:eval=frame:flags=bilinear,setsar=1,format=yuva420p[ps_p_top]`
    );

    filterChain.push(
      `[ps_m_full][ps_p_full]overlay@ps_uf=${initCtrl.underX}:0:eval=frame:shortest=1,format=yuv420p[ps_under]`
    );
    let underComp = '[ps_under]';
    if (pipFullBorderInputIdx !== undefined) {
      filterChain.push(
        `[${pipFullBorderInputIdx}:v]format=yuva420p,loop=loop=-1:size=1:start=0,fps=${fps},trim=duration=${imgDurStr},setpts=PTS-STARTPTS[ps_p_fb]`,
        `[ps_under][ps_p_fb]overlay@ps_p_fb=${initCtrl.pFullBdrX}:0:eval=frame:format=auto:shortest=1,format=yuv420p[ps_under_bdr]`
      );
      underComp = '[ps_under_bdr]';
    }
    filterChain.push(
      `${underComp}[ps_m_top]overlay@ps_to0=${initCtrl.mTopX}:${initCtrl.mTopY}:eval=frame:shortest=1,format=yuv420p[ps_after_mtop]`
    );
    let currentComp = '[ps_after_ptop]';
    filterChain.push(
      `[ps_after_mtop][ps_p_top]overlay@ps_to1=${initCtrl.pTopX}:${initCtrl.pTopY}:eval=frame:shortest=1,format=yuv420p${currentComp}`
    );

    if (useHoldCornerMask) {
      const mCornerCrop = computeCoverCropRect({
        srcWidth: mSrcW,
        srcHeight: mSrcH,
        targetWidth: cornerW,
        targetHeight: cornerH,
        roi: Math.abs(mOffsetX - 0.5) > 0.005 ? { offsetX: mOffsetX - 0.5 } : undefined,
        roundToEven: true,
      });
      const pCornerCrop = computeCoverCropRect({
        srcWidth: pSrcW,
        srcHeight: pSrcH,
        targetWidth: cornerW,
        targetHeight: cornerH,
        roundToEven: true,
      });
      filterChain.push(
        `[ps_m_hold_in]crop=${mCornerCrop.cropW}:${mCornerCrop.cropH}:${mCornerCrop.cropX}:${mCornerCrop.cropY},scale=${cornerW}:${cornerH}:flags=bilinear,setsar=1,format=yuva420p[ps_m_hc]`
      );
      filterChain.push(
        `[ps_p_hold_in]crop=${pCornerCrop.cropW}:${pCornerCrop.cropH}:${pCornerCrop.cropX}:${pCornerCrop.cropY},scale=${cornerW}:${cornerH}:flags=bilinear,setsar=1,format=yuva420p[ps_p_hc]`
      );

      let mHoldLbl = '[ps_m_hc]';
      let pHoldLbl = '[ps_p_hc]';
      if (maskInputIdx !== undefined) {
        filterChain.push(
          `[${maskInputIdx}:v]format=gray,loop=loop=-1:size=1:start=0,fps=${fps},trim=duration=${imgDurStr},setpts=PTS-STARTPTS,split=2[ps_hm_m][ps_hm_p]`
        );
        filterChain.push(`${mHoldLbl}[ps_hm_m]alphamerge[ps_m_masked]`);
        filterChain.push(`${pHoldLbl}[ps_hm_p]alphamerge[ps_p_masked]`);
        mHoldLbl = '[ps_m_masked]';
        pHoldLbl = '[ps_p_masked]';
      }
      if (borderInputIdx !== undefined && !customCornerBorderPath) {
        filterChain.push(
          `[${borderInputIdx}:v]format=yuva420p,loop=loop=-1:size=1:start=0,fps=${fps},trim=duration=${imgDurStr},setpts=PTS-STARTPTS,split=2[ps_hb_m][ps_hb_p]`
        );
        filterChain.push(`${mHoldLbl}[ps_hb_m]overlay=0:0:format=auto:shortest=1[ps_m_bdr]`);
        filterChain.push(`${pHoldLbl}[ps_hb_p]overlay=0:0:format=auto:shortest=1[ps_p_bdr]`);
        mHoldLbl = '[ps_m_bdr]';
        pHoldLbl = '[ps_p_bdr]';
      }

      filterChain.push(
        `${currentComp}${mHoldLbl}overlay@ps_ho0=${initCtrl.mHoldX}:${initCtrl.mHoldY}:eval=frame:shortest=1,format=yuv420p[ps_after_mh]`
      );
      if (borderInputIdx !== undefined && customCornerBorderPath && cornerCustomBdrTx) {
        const cornerOpacity = clamp(
          Number(pip.opacity ?? 1) * (cornerCustomBdrTx.opacity ?? 1),
          0.05,
          1,
          1
        );
        const opacityFilter =
          cornerOpacity < 0.995 ? `,colorchannelmixer=aa=${cornerOpacity.toFixed(2)}` : '';
        filterChain.push(
          `[${borderInputIdx}:v]scale=${cornerCustomBdrW}:${cornerCustomBdrH}:flags=lanczos,setsar=1,format=yuva420p${opacityFilter},loop=loop=-1:size=1:start=0,fps=${fps},trim=duration=${imgDurStr},setpts=PTS-STARTPTS[ps_hb]`
        );
        filterChain.push(
          `[ps_after_mh]${pHoldLbl}overlay@ps_ho1=${initCtrl.pHoldX}:${initCtrl.pHoldY}:eval=frame:shortest=1,format=yuv420p[ps_after_ph]`
        );
        filterChain.push(
          `[ps_after_ph][ps_hb]overlay@ps_hb=${initCtrl.cBdrX}:${initCtrl.cBdrY}:eval=frame:format=auto:shortest=1,setsar=1${outVideoLabel}`
        );
      } else {
        filterChain.push(
          `[ps_after_mh]${pHoldLbl}overlay@ps_ho1=${initCtrl.pHoldX}:${initCtrl.pHoldY}:eval=frame:shortest=1,format=yuv420p,setsar=1${outVideoLabel}`
        );
      }
    } else {
      filterChain.push(`${currentComp}setsar=1${outVideoLabel}`);
    }

    return {
      applied: true,
      inputArgs,
      inputCount: nextIdx - firstInputIndex,
      filterChain,
      outLabel: outVideoLabel,
      pipAudioInputIndex: pipVideoInputIdx,
      pipAudioVolume: pip.volume,
      pipHasAudio: Boolean(params.pipHasAudio ?? pip.hasAudio),
      pipLoopVideo: pip.loopVideo !== false,
      pipDurationSec: clipDurationSec,
      cleanupPaths,
      handledMainDirectly: Boolean(params.mainSourceLabel),
    };
  }

  // 'floating_cards', 'split_swap', or 'custom'
  const mb = params.mainBackground;
  const hasCustomBgImage = Boolean(
    mb?.type === 'image' && mb.imageRelativePath && storage.fileExists(mb.imageRelativePath)
  );
  const rawBgColor = mb?.type === 'color' && typeof mb.color === 'string' ? mb.color.trim() : '';
  const bgHex = /^[#]?[0-9a-fA-F]{6}$/.test(rawBgColor)
    ? rawBgColor.replace('#', '').toUpperCase()
    : '09090B';
  const hasCustomBgColor = mb?.type === 'color';
  const hasCustomBg = hasCustomBgImage || (hasCustomBgColor && bgHex !== '09090B');

  const visibleSamples = samples.filter((s) => !s.pipHidden);
  const statSamples = visibleSamples.length > 0 ? visibleSamples : samples;

  const rawMaxRm = Math.max(...statSamples.map((s) => s.m.r));
  const rawMaxRp = Math.max(...statSamples.map((s) => s.p.r));
  const maxMinDimM = Math.min(...statSamples.map((s) => Math.min(s.m.ow, s.m.oh)));
  const maxMinDimP = Math.min(...statSamples.map((s) => Math.min(s.p.ow, s.p.oh)));
  const effRm =
    rawMaxRm >= 2 ? Math.max(2, Math.min(36, rawMaxRm, Math.floor(maxMinDimM / 2) - 1)) : 0;
  const effRp =
    rawMaxRp >= 2 ? Math.max(2, Math.min(36, rawMaxRp, Math.floor(maxMinDimP / 2) - 1)) : 0;

  const hasOverlap = statSamples.some(
    (s) =>
      s.m.ox < s.p.ox + s.p.ow &&
      s.m.ox + s.m.ow > s.p.ox &&
      s.m.oy < s.p.oy + s.p.oh &&
      s.m.oy + s.m.oh > s.p.oy
  );
  const useAlphaCorners = hasCustomBg || hasOverlap;
  const mainAlwaysOnTop =
    !statSamples.some((s) => s.p.z >= s.m.z) && statSamples.some((s) => s.m.z > s.p.z);
  const needsDynamicZ =
    hasOverlap && statSamples.some((s) => s.m.z > s.p.z) && statSamples.some((s) => s.p.z >= s.m.z);
  const offscreenX = outWidth + 128;

  const maxMW = Math.max(16, ...samples.map((s) => s.m.ow));
  const maxMH = Math.max(16, ...samples.map((s) => s.m.oh));
  const maxPW = Math.max(16, ...samples.map((s) => s.p.ow));
  const maxPH = Math.max(16, ...samples.map((s) => s.p.oh));
  const constSizeM = samples.every((s) => s.m.ow === initM.ow && s.m.oh === initM.oh);
  const constSizeP = samples.every((s) => s.p.ow === initP.ow && s.p.oh === initP.oh);
  const imgDurStr = (safeDurSec + 0.5).toFixed(3);

  const cornerPosForRow = (box: SwapBoxSnap, effR: number, visible: boolean) => {
    const show = visible && effR > 0 && box.r >= 2;
    return {
      tlx: show ? box.ox : offscreenX,
      tly: show ? box.oy : 0,
      trx: show ? box.ox + box.ow - effR : offscreenX,
      try_: show ? box.oy : 0,
      blx: show ? box.ox : offscreenX,
      bly: show ? box.oy + box.oh - effR : 0,
      brx: show ? box.ox + box.ow - effR : offscreenX,
      bry: show ? box.oy + box.oh - effR : 0,
    };
  };

  const localCornerPosForRow = (box: SwapBoxSnap, effR: number, maxW: number) => {
    const show = effR > 0 && box.r >= 2;
    const offX = maxW + 32;
    return {
      tlx: show ? 0 : offX,
      tly: 0,
      trx: show ? box.ow - effR : offX,
      try_: 0,
      blx: show ? 0 : offX,
      bly: show ? box.oh - effR : 0,
      brx: show ? box.ow - effR : offX,
      bry: show ? box.oh - effR : 0,
    };
  };

  const mainAlphaCanvasMode = useAlphaCorners && effRm > 0;
  const pipAlphaCanvasMode = useAlphaCorners && effRp > 0;

  const scaleFactor = Math.min(outWidth, outHeight) / 1080;
  const swapBorderBySize = Boolean(pip.swapBorderBySize);
  const customSwapBorderPath =
    pip.borderImageRelativePath && storage.fileExists(pip.borderImageRelativePath)
      ? storage.getFilePath(pip.borderImageRelativePath)
      : undefined;
  const pipSolidBorderPx =
    (swapBorderBySize || !customSwapBorderPath) && (pip.borderWidth ?? 0) > 0
      ? Math.max(1, Math.min(48, Math.round(clamp(Number(pip.borderWidth ?? 0), 0, 24, 0) * scaleFactor)))
      : 0;
  let solidPipBorderPath: string | undefined;
  if (pipSolidBorderPx > 0) {
    const pipBdrW = constSizeP ? initP.ow : maxPW;
    const pipBdrH = constSizeP ? initP.oh : maxPH;
    const { borderPngPath } = await ensurePipOverlayPngAssets({
      cacheDir,
      width: pipBdrW,
      height: pipBdrH,
      radiusPx: effRp,
      borderPx: pipSolidBorderPx,
      borderColor: normalizeHexColor(pip.borderColor, '#FFFFFF'),
      opacity: clamp(Number(pip.opacity ?? 1), 0.2, 1, 1),
    });
    solidPipBorderPath = borderPngPath;
  }
  const activePipBorderPath = customSwapBorderPath ?? solidPipBorderPath;
  let swapBorderInputIdx: number | undefined;
  if (activePipBorderPath) {
    swapBorderInputIdx = nextIdx++;
    inputArgs.push('-i', activePipBorderPath);
  }
  let swapColorBorderInputIdx: number | undefined;
  if (swapBorderBySize && customSwapBorderPath && solidPipBorderPath) {
    swapColorBorderInputIdx = nextIdx++;
    inputArgs.push('-i', solidPipBorderPath);
  }
  const swapBorderTx = sanitizeBorderImageTransform(pip.borderImageTransform);
  const swapBorderForRow = (box: SwapBoxSnap, visible: boolean = true) => {
    const base = customSwapBorderPath
      ? {
          bw: evenInt(clamp(box.ow * swapBorderTx.width, 16, outWidth * 2, box.ow), 16),
          bh: evenInt(clamp(box.oh * swapBorderTx.height, 16, outHeight * 2, box.oh), 16),
          bx: Math.round(box.ox + swapBorderTx.x * box.ow),
          by: Math.round(box.oy + swapBorderTx.y * box.oh),
        }
      : {
          bw: box.ow,
          bh: box.oh,
          bx: box.ox,
          by: box.oy,
        };
    const show = visible && !(swapBorderBySize && customSwapBorderPath && box.isBig);
    return {
      bw: base.bw,
      bh: base.bh,
      bx: show ? base.bx : offscreenX,
      by: show ? base.by : 0,
    };
  };
  const swapColorBorderForRow = (box: SwapBoxSnap, visible: boolean = true) => ({
    bw: box.ow,
    bh: box.oh,
    bx: visible && box.isBig ? box.ox : offscreenX,
    by: visible && box.isBig ? box.oy : 0,
  });

  const customMainBorderPath =
    mainHasBorderImage && params.mainTransform?.borderImageRelativePath
      ? storage.getFilePath(params.mainTransform.borderImageRelativePath)
      : undefined;
  const mainSolidBorderPx =
    !customMainBorderPath && mainBorderWidthVal > 0
      ? Math.max(1, Math.min(48, Math.round(mainBorderWidthVal * scaleFactor)))
      : 0;
  let solidMainBorderPath: string | undefined;
  if (mainSolidBorderPx > 0) {
    const mainBdrW = constSizeM ? initM.ow : maxMW;
    const mainBdrH = constSizeM ? initM.oh : maxMH;
    const { borderPngPath } = await ensurePipOverlayPngAssets({
      cacheDir,
      width: mainBdrW,
      height: mainBdrH,
      radiusPx: effRm,
      borderPx: mainSolidBorderPx,
      borderColor: mainBorderColorVal,
      opacity: 1,
    });
    solidMainBorderPath = borderPngPath;
  }
  const activeMainBorderPath = customMainBorderPath ?? solidMainBorderPath;
  let mainBorderInputIdx: number | undefined;
  if (activeMainBorderPath) {
    mainBorderInputIdx = nextIdx++;
    inputArgs.push('-i', activeMainBorderPath);
  }
  const mainBorderTx = sanitizeBorderImageTransform(params.mainTransform?.borderImageTransform);
  const mainBorderForRow = (box: SwapBoxSnap, visible: boolean) => {
    const base = customMainBorderPath
      ? {
          bw: evenInt(clamp(box.ow * mainBorderTx.width, 16, outWidth * 2, box.ow), 16),
          bh: evenInt(clamp(box.oh * mainBorderTx.height, 16, outHeight * 2, box.oh), 16),
          bx: Math.round(box.ox + mainBorderTx.x * box.ow),
          by: Math.round(box.oy + mainBorderTx.y * box.oh),
        }
      : {
          bw: box.ow,
          bh: box.oh,
          bx: box.ox,
          by: box.oy,
        };
    return {
      bw: base.bw,
      bh: base.bh,
      bx: visible ? base.bx : offscreenX,
      by: visible ? base.by : 0,
    };
  };

  const cmdLines: string[] = [];
  for (let i = 1; i < samples.length; i++) {
    const prev = samples[i - 1];
    const cur = samples[i];
    const parts: string[] = [];

    const prevMainHi = prev.m.z > prev.p.z;
    const curMainHi = cur.m.z > cur.p.z;

    if (cur.m.cw !== prev.m.cw || cur.m.ch !== prev.m.ch || cur.m.cx !== prev.m.cx || cur.m.cy !== prev.m.cy) {
      parts.push(`crop@ps_c0 w ${cur.m.cw}, crop@ps_c0 h ${cur.m.ch}, crop@ps_c0 x ${cur.m.cx}, crop@ps_c0 y ${cur.m.cy}`);
    }
    if (cur.m.ow !== prev.m.ow || cur.m.oh !== prev.m.oh) {
      parts.push(`scale@ps_s0 w ${cur.m.ow}, scale@ps_s0 h ${cur.m.oh}`);
      if (mainAlphaCanvasMode && !constSizeM) {
        parts.push(`scale@ps_ms0 w ${cur.m.ow}, scale@ps_ms0 h ${cur.m.oh}`);
      }
    }

    const prevLoX = needsDynamicZ && prevMainHi ? offscreenX : prev.m.ox;
    const prevLoY = needsDynamicZ && prevMainHi ? 0 : prev.m.oy;
    const curLoX = needsDynamicZ && curMainHi ? offscreenX : cur.m.ox;
    const curLoY = needsDynamicZ && curMainHi ? 0 : cur.m.oy;
    if (curLoX !== prevLoX || curLoY !== prevLoY) {
      parts.push(`overlay@ps_o0 x ${curLoX}, overlay@ps_o0 y ${curLoY}`);
    }
    if (needsDynamicZ) {
      const pHiX = prevMainHi ? prev.m.ox : offscreenX;
      const pHiY = prevMainHi ? prev.m.oy : 0;
      const cHiX = curMainHi ? cur.m.ox : offscreenX;
      const cHiY = curMainHi ? cur.m.oy : 0;
      if (cHiX !== pHiX || cHiY !== pHiY) {
        parts.push(`overlay@ps_o0_hi x ${cHiX}, overlay@ps_o0_hi y ${cHiY}`);
      }
    }

    if (effRm > 0) {
      if (mainAlphaCanvasMode) {
        const pC = localCornerPosForRow(prev.m, effRm, maxMW);
        const cC = localCornerPosForRow(cur.m, effRm, maxMW);
        if (cC.tlx !== pC.tlx || cC.tly !== pC.tly) parts.push(`overlay@ps_m_tl x ${cC.tlx}, overlay@ps_m_tl y ${cC.tly}`);
        if (cC.trx !== pC.trx || cC.try_ !== pC.try_) parts.push(`overlay@ps_m_tr x ${cC.trx}, overlay@ps_m_tr y ${cC.try_}`);
        if (cC.blx !== pC.blx || cC.bly !== pC.bly) parts.push(`overlay@ps_m_bl x ${cC.blx}, overlay@ps_m_bl y ${cC.bly}`);
        if (cC.brx !== pC.brx || cC.bry !== pC.bry) parts.push(`overlay@ps_m_br x ${cC.brx}, overlay@ps_m_br y ${cC.bry}`);
      } else {
        const pC = cornerPosForRow(prev.m, effRm, (!needsDynamicZ || !prevMainHi) && !prev.pipHidden);
        const cC = cornerPosForRow(cur.m, effRm, (!needsDynamicZ || !curMainHi) && !cur.pipHidden);
        if (cC.tlx !== pC.tlx || cC.tly !== pC.tly) parts.push(`overlay@ps_m_tl x ${cC.tlx}, overlay@ps_m_tl y ${cC.tly}`);
        if (cC.trx !== pC.trx || cC.try_ !== pC.try_) parts.push(`overlay@ps_m_tr x ${cC.trx}, overlay@ps_m_tr y ${cC.try_}`);
        if (cC.blx !== pC.blx || cC.bly !== pC.bly) parts.push(`overlay@ps_m_bl x ${cC.blx}, overlay@ps_m_bl y ${cC.bly}`);
        if (cC.brx !== pC.brx || cC.bry !== pC.bry) parts.push(`overlay@ps_m_br x ${cC.brx}, overlay@ps_m_br y ${cC.bry}`);
        if (needsDynamicZ) {
          const pHc = cornerPosForRow(prev.m, effRm, prevMainHi && !prev.pipHidden);
          const cHc = cornerPosForRow(cur.m, effRm, curMainHi && !cur.pipHidden);
          if (cHc.tlx !== pHc.tlx || cHc.tly !== pHc.tly) parts.push(`overlay@ps_mh_tl x ${cHc.tlx}, overlay@ps_mh_tl y ${cHc.tly}`);
          if (cHc.trx !== pHc.trx || cHc.try_ !== pHc.try_) parts.push(`overlay@ps_mh_tr x ${cHc.trx}, overlay@ps_mh_tr y ${cHc.try_}`);
          if (cHc.blx !== pHc.blx || cHc.bly !== pHc.bly) parts.push(`overlay@ps_mh_bl x ${cHc.blx}, overlay@ps_mh_bl y ${cHc.bly}`);
          if (cHc.brx !== pHc.brx || cHc.bry !== pHc.bry) parts.push(`overlay@ps_mh_br x ${cHc.brx}, overlay@ps_mh_br y ${cHc.bry}`);
        }
      }
    }

    if (mainBorderInputIdx !== undefined) {
      const pMb = mainBorderForRow(prev.m, (!needsDynamicZ || !prevMainHi) && !prev.pipHidden);
      const cMb = mainBorderForRow(cur.m, (!needsDynamicZ || !curMainHi) && !cur.pipHidden);
      if (!constSizeM && (cMb.bw !== pMb.bw || cMb.bh !== pMb.bh)) {
        parts.push(`scale@ps_m_bs w ${cMb.bw}, scale@ps_m_bs h ${cMb.bh}`);
      }
      if (cMb.bx !== pMb.bx || cMb.by !== pMb.by) {
        parts.push(`overlay@ps_m_bo x ${cMb.bx}, overlay@ps_m_bo y ${cMb.by}`);
      }
      if (needsDynamicZ) {
        const pMhb = mainBorderForRow(prev.m, prevMainHi && !prev.pipHidden);
        const cMhb = mainBorderForRow(cur.m, curMainHi && !cur.pipHidden);
        if (!constSizeM && (cMhb.bw !== pMhb.bw || cMhb.bh !== pMhb.bh)) {
          parts.push(`scale@ps_mh_bs w ${cMhb.bw}, scale@ps_mh_bs h ${cMhb.bh}`);
        }
        if (cMhb.bx !== pMhb.bx || cMhb.by !== pMhb.by) {
          parts.push(`overlay@ps_mh_bo x ${cMhb.bx}, overlay@ps_mh_bo y ${cMhb.by}`);
        }
      }
    }

    if (cur.p.cw !== prev.p.cw || cur.p.ch !== prev.p.ch || cur.p.cx !== prev.p.cx || cur.p.cy !== prev.p.cy) {
      parts.push(`crop@ps_c1 w ${cur.p.cw}, crop@ps_c1 h ${cur.p.ch}, crop@ps_c1 x ${cur.p.cx}, crop@ps_c1 y ${cur.p.cy}`);
    }
    if (cur.p.ow !== prev.p.ow || cur.p.oh !== prev.p.oh) {
      parts.push(`scale@ps_s1 w ${cur.p.ow}, scale@ps_s1 h ${cur.p.oh}`);
      if (pipAlphaCanvasMode && !constSizeP) {
        parts.push(`scale@ps_ms1 w ${cur.p.ow}, scale@ps_ms1 h ${cur.p.oh}`);
      }
    }
    const prevPipX = prev.pipHidden ? offscreenX : prev.p.ox;
    const prevPipY = prev.pipHidden ? 0 : prev.p.oy;
    const curPipX = cur.pipHidden ? offscreenX : cur.p.ox;
    const curPipY = cur.pipHidden ? 0 : cur.p.oy;
    if (curPipX !== prevPipX || curPipY !== prevPipY) {
      parts.push(`overlay@ps_o1 x ${curPipX}, overlay@ps_o1 y ${curPipY}`);
    }
    if (effRp > 0) {
      const pCp = pipAlphaCanvasMode
        ? localCornerPosForRow(prev.p, effRp, maxPW)
        : cornerPosForRow(prev.p, effRp, !prev.pipHidden);
      const cCp = pipAlphaCanvasMode
        ? localCornerPosForRow(cur.p, effRp, maxPW)
        : cornerPosForRow(cur.p, effRp, !cur.pipHidden);
      if (cCp.tlx !== pCp.tlx || cCp.tly !== pCp.tly) parts.push(`overlay@ps_p_tl x ${cCp.tlx}, overlay@ps_p_tl y ${cCp.tly}`);
      if (cCp.trx !== pCp.trx || cCp.try_ !== pCp.try_) parts.push(`overlay@ps_p_tr x ${cCp.trx}, overlay@ps_p_tr y ${cCp.try_}`);
      if (cCp.blx !== pCp.blx || cCp.bly !== pCp.bly) parts.push(`overlay@ps_p_bl x ${cCp.blx}, overlay@ps_p_bl y ${cCp.bly}`);
      if (cCp.brx !== pCp.brx || cCp.bry !== pCp.bry) parts.push(`overlay@ps_p_br x ${cCp.brx}, overlay@ps_p_br y ${cCp.bry}`);
    }
    if (swapBorderInputIdx !== undefined) {
      const prevB = swapBorderForRow(prev.p, !prev.pipHidden);
      const curB = swapBorderForRow(cur.p, !cur.pipHidden);
      if (!constSizeP && (curB.bw !== prevB.bw || curB.bh !== prevB.bh)) {
        parts.push(`scale@ps_p_bs w ${curB.bw}, scale@ps_p_bs h ${curB.bh}`);
      }
      if (curB.bx !== prevB.bx || curB.by !== prevB.by) {
        parts.push(`overlay@ps_p_bo x ${curB.bx}, overlay@ps_p_bo y ${curB.by}`);
      }
    }
    if (swapColorBorderInputIdx !== undefined) {
      const prevCb = swapColorBorderForRow(prev.p, !prev.pipHidden);
      const curCb = swapColorBorderForRow(cur.p, !cur.pipHidden);
      if (!constSizeP && (curCb.bw !== prevCb.bw || curCb.bh !== prevCb.bh)) {
        parts.push(`scale@ps_p_cbs w ${curCb.bw}, scale@ps_p_cbs h ${curCb.bh}`);
      }
      if (curCb.bx !== prevCb.bx || curCb.by !== prevCb.by) {
        parts.push(`overlay@ps_p_cbo x ${curCb.bx}, overlay@ps_p_cbo y ${curCb.by}`);
      }
    }

    if (parts.length > 0) {
      cmdLines.push(`${cur.t.toFixed(4)} ${parts.join(', ')};`);
    }
  }

  const hasSendCmd = cmdLines.length > 0;
  const escapedCmd = hasSendCmd ? escapeSendcmdFilterPath(cmdFilePath) : '';
  const sendCmdSuffix = hasSendCmd ? `,sendcmd=f='${escapedCmd}'` : '';
  if (hasSendCmd) {
    fs.writeFileSync(cmdFilePath, cmdLines.join('\n') + '\n', 'utf-8');
  }

  const cornerInputs = new Map<string, { idx: number; labels: string[] }>();
  const allocateCorner = (corner: CornerKey, r: number, consumerLabel: string) => {
    const key = `${useAlphaCorners ? 'alpha' : 'bg'}_${corner}_${r}`;
    let entry = cornerInputs.get(key);
    if (!entry) {
      const pngPath = useAlphaCorners
        ? ensureAlphaCornerMaskPngSync(cacheDir, corner, r)
        : ensureCornerSpandrelPngSync(cacheDir, corner, r);
      const idx = nextIdx++;
      inputArgs.push('-i', pngPath);
      entry = { idx, labels: [] };
      cornerInputs.set(key, entry);
    }
    entry.labels.push(consumerLabel);
  };

  if (effRm > 0) {
    (['tl', 'tr', 'bl', 'br'] as CornerKey[]).forEach((ck) =>
      allocateCorner(ck, effRm, `[ps_cm_${ck}]`)
    );
    if (needsDynamicZ && !useAlphaCorners) {
      (['tl', 'tr', 'bl', 'br'] as CornerKey[]).forEach((ck) =>
        allocateCorner(ck, effRm, `[ps_cmh_${ck}]`)
      );
    }
  }
  if (effRp > 0) {
    (['tl', 'tr', 'bl', 'br'] as CornerKey[]).forEach((ck) =>
      allocateCorner(ck, effRp, `[ps_cp_${ck}]`)
    );
  }

  for (const entry of cornerInputs.values()) {
    const baseChain = `[${entry.idx}:v]format=yuva420p,loop=loop=-1:size=1:start=0,fps=${fps},trim=duration=${imgDurStr},setpts=PTS-STARTPTS`;
    if (entry.labels.length === 1) {
      filterChain.push(`${baseChain}${entry.labels[0]}`);
    } else {
      filterChain.push(`${baseChain},split=${entry.labels.length}${entry.labels.join('')}`);
    }
  }

  if (hasCustomBgImage && mb?.imageRelativePath) {
    const bgAbsPath = storage.getFilePath(mb.imageRelativePath);
    const bgIdx = nextIdx++;
    inputArgs.push('-i', bgAbsPath);
    const blur = Math.round(clamp(Number(mb.blur ?? 0), 0, 20, 0));
    const blurStr = blur > 0 ? `,gblur=sigma=${blur}` : '';
    const bgLoopTail = `format=yuv420p,loop=loop=-1:size=1:start=0,fps=${fps},trim=duration=${safeDur},setpts=PTS-STARTPTS${sendCmdSuffix}[ps_canvas]`;
    if (mb.fitMode === 'contain') {
      filterChain.push(
        `[${bgIdx}:v]scale=${outWidth}:${outHeight}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${outWidth}:${outHeight}:(ow-iw)/2:(oh-ih)/2:black,setsar=1${blurStr},${bgLoopTail}`
      );
    } else {
      filterChain.push(
        `[${bgIdx}:v]scale=${outWidth}:${outHeight}:force_original_aspect_ratio=increase:flags=lanczos,crop=${outWidth}:${outHeight},setsar=1${blurStr},${bgLoopTail}`
      );
    }
  } else {
    filterChain.push(
      `color=c=0x${hasCustomBgColor ? bgHex : '09090B'}:s=${outWidth}x${outHeight}:r=${fps}:d=${safeDur},format=yuv420p,setsar=1${sendCmdSuffix}[ps_canvas]`
    );
  }

  const mainPreScale =
    params.mainSrcWidth === mSrcW && params.mainSrcHeight === mSrcH
      ? ''
      : `scale=${mSrcW}:${mSrcH}:flags=bilinear,`;
  const pipPreScale =
    pipSourceCrop.cropFilter ||
    ((params.pipSrcWidth ?? pip.srcWidth) === pSrcW &&
      (params.pipSrcHeight ?? pip.srcHeight) === pSrcH)
      ? ''
      : `scale=${pSrcW}:${pSrcH}:flags=bilinear,`;
  const maskLutExpr = "clip((val-16)*255/219,0,255)";

  const mSplitSuffix = needsDynamicZ ? ',split=2[ps_m_cell][ps_m_hi]' : '[ps_m_cell]';
  if (mainAlphaCanvasMode) {
    const mc = localCornerPosForRow(initM, effRm, maxMW);
    const mainRawScale = constSizeM
      ? `scale=${initM.ow}:${initM.oh}:flags=bilinear,setsar=1,format=yuva420p[ps_m_framed]`
      : `scale@ps_s0=${initM.ow}:${initM.oh}:eval=frame:flags=bilinear,setsar=1[ps_m_raw]`;
    filterChain.push(
      `${mainInputLabel}fps=${fps},setpts=PTS-STARTPTS,${mainPreScale}format=yuv420p,setsar=1,crop@ps_c0=${initM.cw}:${initM.ch}:${initM.cx}:${initM.cy},${mainRawScale}`
    );
    if (!constSizeM) {
      filterChain.push(
        `color=c=0x00000000:s=${maxMW}x${maxMH}:r=${fps}:d=${imgDurStr},format=yuva420p[ps_m_tbg]`,
        `[ps_m_tbg][ps_m_raw]overlay=0:0:format=auto:shortest=1[ps_m_framed]`,
        `color=c=black:s=${maxMW}x${maxMH}:r=${fps}:d=${imgDurStr},format=yuv420p[ps_m_k0]`,
        `color=c=white:s=16x16:r=${fps}:d=${imgDurStr},format=yuv420p,scale@ps_ms0=${initM.ow}:${initM.oh}:eval=frame:flags=neighbor[ps_m_wbox]`,
        `[ps_m_k0][ps_m_wbox]overlay=0:0:shortest=1[ps_m_m0]`
      );
    } else {
      filterChain.push(
        `color=c=white:s=${maxMW}x${maxMH}:r=${fps}:d=${imgDurStr},format=yuv420p[ps_m_m0]`
      );
    }
    filterChain.push(
      `[ps_m_m0][ps_cm_tl]overlay@ps_m_tl=${mc.tlx}:${mc.tly}:eval=frame:shortest=1[ps_m_m1]`,
      `[ps_m_m1][ps_cm_tr]overlay@ps_m_tr=${mc.trx}:${mc.try_}:eval=frame:shortest=1[ps_m_m2]`,
      `[ps_m_m2][ps_cm_bl]overlay@ps_m_bl=${mc.blx}:${mc.bly}:eval=frame:shortest=1[ps_m_m3]`,
      `[ps_m_m3][ps_cm_br]overlay@ps_m_br=${mc.brx}:${mc.bry}:eval=frame:shortest=1,format=gray,lut=y='${maskLutExpr}'[ps_m_mask]`,
      `[ps_m_framed][ps_m_mask]alphamerge${mSplitSuffix}`
    );
  } else {
    filterChain.push(
      `${mainInputLabel}fps=${fps},setpts=PTS-STARTPTS,${mainPreScale}format=yuv420p,setsar=1,crop@ps_c0=${initM.cw}:${initM.ch}:${initM.cx}:${initM.cy},scale@ps_s0=${initM.ow}:${initM.oh}:eval=frame:flags=bilinear,setsar=1${mSplitSuffix}`
    );
  }

  if (pipAlphaCanvasMode) {
    const pc = localCornerPosForRow(initP, effRp, maxPW);
    const pipRawScale = constSizeP
      ? `scale=${initP.ow}:${initP.oh}:flags=bilinear,setsar=1,format=yuva420p[ps_p_framed]`
      : `scale@ps_s1=${initP.ow}:${initP.oh}:eval=frame:flags=bilinear,setsar=1[ps_p_raw]`;
    filterChain.push(
      `[${pipVideoInputIdx}:v]${pipSyncTpadChain}trim=duration=${safeDur},setpts=PTS-STARTPTS,${pipSourceCrop.cropFilter}${pipFlipChain}fps=${fps},${pipPreScale}format=yuv420p,setsar=1,crop@ps_c1=${initP.cw}:${initP.ch}:${initP.cx}:${initP.cy},${pipRawScale}`
    );
    if (!constSizeP) {
      filterChain.push(
        `color=c=0x00000000:s=${maxPW}x${maxPH}:r=${fps}:d=${imgDurStr},format=yuva420p[ps_p_tbg]`,
        `[ps_p_tbg][ps_p_raw]overlay=0:0:format=auto:shortest=1[ps_p_framed]`,
        `color=c=black:s=${maxPW}x${maxPH}:r=${fps}:d=${imgDurStr},format=yuv420p[ps_p_k0]`,
        `color=c=white:s=16x16:r=${fps}:d=${imgDurStr},format=yuv420p,scale@ps_ms1=${initP.ow}:${initP.oh}:eval=frame:flags=neighbor[ps_p_wbox]`,
        `[ps_p_k0][ps_p_wbox]overlay=0:0:shortest=1[ps_p_m0]`
      );
    } else {
      filterChain.push(
        `color=c=white:s=${maxPW}x${maxPH}:r=${fps}:d=${imgDurStr},format=yuv420p[ps_p_m0]`
      );
    }
    filterChain.push(
      `[ps_p_m0][ps_cp_tl]overlay@ps_p_tl=${pc.tlx}:${pc.tly}:eval=frame:shortest=1[ps_p_m1]`,
      `[ps_p_m1][ps_cp_tr]overlay@ps_p_tr=${pc.trx}:${pc.try_}:eval=frame:shortest=1[ps_p_m2]`,
      `[ps_p_m2][ps_cp_bl]overlay@ps_p_bl=${pc.blx}:${pc.bly}:eval=frame:shortest=1[ps_p_m3]`,
      `[ps_p_m3][ps_cp_br]overlay@ps_p_br=${pc.brx}:${pc.bry}:eval=frame:shortest=1,format=gray,lut=y='${maskLutExpr}'[ps_p_mask]`,
      `[ps_p_framed][ps_p_mask]alphamerge[ps_p_cell]`
    );
  } else {
    filterChain.push(
      `[${pipVideoInputIdx}:v]${pipSyncTpadChain}trim=duration=${safeDur},setpts=PTS-STARTPTS,${pipSourceCrop.cropFilter}${pipFlipChain}fps=${fps},${pipPreScale}format=yuv420p,setsar=1,crop@ps_c1=${initP.cw}:${initP.ch}:${initP.cx}:${initP.cy},scale@ps_s1=${initP.ow}:${initP.oh}:eval=frame:flags=bilinear,setsar=1[ps_p_cell]`
    );
  }

  if (swapBorderInputIdx !== undefined) {
    const initPBdr = swapBorderForRow(initP, !initHidden);
    const pBdrOpacity = customSwapBorderPath
      ? clamp(Number(pip.opacity ?? 1) * (swapBorderTx.opacity ?? 1), 0.05, 1, 1)
      : 1;
    const pBdrOpacityFilter =
      pBdrOpacity < 0.995 ? `,colorchannelmixer=aa=${pBdrOpacity.toFixed(2)}` : '';
    if (constSizeP) {
      filterChain.push(
        `[${swapBorderInputIdx}:v]scale=${initPBdr.bw}:${initPBdr.bh}:flags=lanczos,setsar=1,format=yuva420p${pBdrOpacityFilter},loop=loop=-1:size=1:start=0,fps=${fps},trim=duration=${imgDurStr},setpts=PTS-STARTPTS[ps_p_bdr]`
      );
    } else {
      filterChain.push(
        `[${swapBorderInputIdx}:v]format=yuva420p,loop=loop=-1:size=1:start=0,fps=${fps},trim=duration=${imgDurStr},setpts=PTS-STARTPTS,scale@ps_p_bs=${initPBdr.bw}:${initPBdr.bh}:eval=frame:flags=lanczos,setsar=1${pBdrOpacityFilter}[ps_p_bdr]`
      );
    }
  }

  if (swapColorBorderInputIdx !== undefined) {
    const initPCbdr = swapColorBorderForRow(initP, !initHidden);
    if (constSizeP) {
      filterChain.push(
        `[${swapColorBorderInputIdx}:v]scale=${initPCbdr.bw}:${initPCbdr.bh}:flags=lanczos,setsar=1,format=yuva420p,loop=loop=-1:size=1:start=0,fps=${fps},trim=duration=${imgDurStr},setpts=PTS-STARTPTS[ps_p_cbdr]`
      );
    } else {
      filterChain.push(
        `[${swapColorBorderInputIdx}:v]format=yuva420p,loop=loop=-1:size=1:start=0,fps=${fps},trim=duration=${imgDurStr},setpts=PTS-STARTPTS,scale@ps_p_cbs=${initPCbdr.bw}:${initPCbdr.bh}:eval=frame:flags=lanczos,setsar=1[ps_p_cbdr]`
      );
    }
  }

  if (mainBorderInputIdx !== undefined) {
    const initMBdr = mainBorderForRow(initM, !initHidden);
    const mBdrOpacity = customMainBorderPath
      ? clamp(Number(mainBorderTx.opacity ?? 1), 0.05, 1, 1)
      : 1;
    const mBdrOpacityFilter =
      mBdrOpacity < 0.995 ? `,colorchannelmixer=aa=${mBdrOpacity.toFixed(2)}` : '';
    if (constSizeM) {
      const mBdrTargets = needsDynamicZ ? ',split=2[ps_m_bdr][ps_mh_bdr]' : '[ps_m_bdr]';
      filterChain.push(
        `[${mainBorderInputIdx}:v]scale=${initMBdr.bw}:${initMBdr.bh}:flags=lanczos,setsar=1,format=yuva420p${mBdrOpacityFilter},loop=loop=-1:size=1:start=0,fps=${fps},trim=duration=${imgDurStr},setpts=PTS-STARTPTS${mBdrTargets}`
      );
    } else if (needsDynamicZ) {
      filterChain.push(
        `[${mainBorderInputIdx}:v]format=yuva420p,loop=loop=-1:size=1:start=0,fps=${fps},trim=duration=${imgDurStr},setpts=PTS-STARTPTS,split=2[ps_m_bdr_in][ps_mh_bdr_in]`,
        `[ps_m_bdr_in]scale@ps_m_bs=${initMBdr.bw}:${initMBdr.bh}:eval=frame:flags=lanczos,setsar=1${mBdrOpacityFilter}[ps_m_bdr]`,
        `[ps_mh_bdr_in]scale@ps_mh_bs=${initMBdr.bw}:${initMBdr.bh}:eval=frame:flags=lanczos,setsar=1${mBdrOpacityFilter}[ps_mh_bdr]`
      );
    } else {
      filterChain.push(
        `[${mainBorderInputIdx}:v]format=yuva420p,loop=loop=-1:size=1:start=0,fps=${fps},trim=duration=${imgDurStr},setpts=PTS-STARTPTS,scale@ps_m_bs=${initMBdr.bw}:${initMBdr.bh}:eval=frame:flags=lanczos,setsar=1${mBdrOpacityFilter}[ps_m_bdr]`
      );
    }
  }

  let comp = '[ps_canvas]';
  const appendMainLayer = (
    stepTag: string,
    cellLabel: string,
    ovTag: string,
    cornerTagPrefix: string,
    cornerLabelPrefix: string,
    bdrLabel: string,
    bdrOvTag: string,
    visible: boolean,
    isFinal: boolean
  ) => {
    const useSpandrels = !useAlphaCorners && effRm > 0;
    const hasMainBdr = mainBorderInputIdx !== undefined;
    const cellIsFinal = isFinal && !useSpandrels && !hasMainBdr;
    const startX = visible ? initM.ox : offscreenX;
    const startY = visible ? initM.oy : 0;
    const nextComp = cellIsFinal ? outVideoLabel : `[ps_${stepTag}]`;
    filterChain.push(
      `${comp}${cellLabel}overlay@${ovTag}=${startX}:${startY}:eval=frame:shortest=1,format=yuv420p${cellIsFinal ? ',setsar=1' : ''}${nextComp}`
    );
    comp = nextComp;
    if (useSpandrels) {
      const cPos = cornerPosForRow(initM, effRm, visible && !initHidden);
      const corners: Array<{ ck: CornerKey; x: number; y: number }> = [
        { ck: 'tl', x: cPos.tlx, y: cPos.tly },
        { ck: 'tr', x: cPos.trx, y: cPos.try_ },
        { ck: 'bl', x: cPos.blx, y: cPos.bly },
        { ck: 'br', x: cPos.brx, y: cPos.bry },
      ];
      corners.forEach((c, idx) => {
        const lastCorner = isFinal && !hasMainBdr && idx === corners.length - 1;
        const cNext = lastCorner ? outVideoLabel : `[ps_${stepTag}_c_${c.ck}]`;
        filterChain.push(
          `${comp}[${cornerLabelPrefix}_${c.ck}]overlay@${cornerTagPrefix}_${c.ck}=${c.x}:${c.y}:eval=frame:shortest=1,format=yuv420p${lastCorner ? ',setsar=1' : ''}${cNext}`
        );
        comp = cNext;
      });
    }
    if (hasMainBdr) {
      const initMBdr = mainBorderForRow(initM, visible && !initHidden);
      const bNext = isFinal ? outVideoLabel : `[ps_${stepTag}_bdr]`;
      filterChain.push(
        `${comp}[${bdrLabel}]overlay@${bdrOvTag}=${initMBdr.bx}:${initMBdr.by}:eval=frame:format=auto:shortest=1,format=yuv420p${isFinal ? ',setsar=1' : ''}${bNext}`
      );
      comp = bNext;
    }
  };

  const appendPipLayer = (stepTag: string, isFinal: boolean) => {
    const useSpandrels = !useAlphaCorners && effRp > 0;
    const hasSwapBdr = swapBorderInputIdx !== undefined;
    const hasSwapColorBdr = swapColorBorderInputIdx !== undefined;
    const hasAnySwapBdr = hasSwapBdr || hasSwapColorBdr;
    const cellIsFinal = isFinal && !useSpandrels && !hasAnySwapBdr;
    const nextComp = cellIsFinal ? outVideoLabel : `[ps_${stepTag}]`;
    const initPipX = initHidden ? offscreenX : initP.ox;
    const initPipY = initHidden ? 0 : initP.oy;
    filterChain.push(
      `${comp}[ps_p_cell]overlay@ps_o1=${initPipX}:${initPipY}:eval=frame:shortest=1,format=yuv420p${cellIsFinal ? ',setsar=1' : ''}${nextComp}`
    );
    comp = nextComp;
    if (useSpandrels) {
      const cPos = cornerPosForRow(initP, effRp, !initHidden);
      const corners: Array<{ ck: CornerKey; x: number; y: number }> = [
        { ck: 'tl', x: cPos.tlx, y: cPos.tly },
        { ck: 'tr', x: cPos.trx, y: cPos.try_ },
        { ck: 'bl', x: cPos.blx, y: cPos.bly },
        { ck: 'br', x: cPos.brx, y: cPos.bry },
      ];
      corners.forEach((c, idx) => {
        const lastCorner = isFinal && !hasAnySwapBdr && idx === corners.length - 1;
        const cNext = lastCorner ? outVideoLabel : `[ps_${stepTag}_c_${c.ck}]`;
        filterChain.push(
          `${comp}[ps_cp_${c.ck}]overlay@ps_p_${c.ck}=${c.x}:${c.y}:eval=frame:shortest=1,format=yuv420p${lastCorner ? ',setsar=1' : ''}${cNext}`
        );
        comp = cNext;
      });
    }
    if (hasSwapBdr) {
      const initPBdr = swapBorderForRow(initP, !initHidden);
      const bIsFinal = isFinal && !hasSwapColorBdr;
      const bNext = bIsFinal ? outVideoLabel : `[ps_${stepTag}_bdr]`;
      filterChain.push(
        `${comp}[ps_p_bdr]overlay@ps_p_bo=${initPBdr.bx}:${initPBdr.by}:eval=frame:format=auto:shortest=1,format=yuv420p${bIsFinal ? ',setsar=1' : ''}${bNext}`
      );
      comp = bNext;
    }
    if (hasSwapColorBdr) {
      const initPCbdr = swapColorBorderForRow(initP, !initHidden);
      const cbNext = isFinal ? outVideoLabel : `[ps_${stepTag}_cbdr]`;
      filterChain.push(
        `${comp}[ps_p_cbdr]overlay@ps_p_cbo=${initPCbdr.bx}:${initPCbdr.by}:eval=frame:format=auto:shortest=1,format=yuv420p${isFinal ? ',setsar=1' : ''}${cbNext}`
      );
      comp = cbNext;
    }
  };

  if (mainAlwaysOnTop) {
    appendPipLayer('p_bot', false);
    appendMainLayer('m_top', '[ps_m_cell]', 'ps_o0', 'ps_m', 'ps_cm', 'ps_m_bdr', 'ps_m_bo', true, true);
  } else if (needsDynamicZ) {
    const initMainHi = initM.z > initP.z;
    appendMainLayer('m_lo', '[ps_m_cell]', 'ps_o0', 'ps_m', 'ps_cm', 'ps_m_bdr', 'ps_m_bo', !initMainHi, false);
    appendPipLayer('p_mid', false);
    appendMainLayer('m_hi', '[ps_m_hi]', 'ps_o0_hi', 'ps_mh', 'ps_cmh', 'ps_mh_bdr', 'ps_mh_bo', initMainHi, true);
  } else {
    appendMainLayer('m_bot', '[ps_m_cell]', 'ps_o0', 'ps_m', 'ps_cm', 'ps_m_bdr', 'ps_m_bo', true, false);
    appendPipLayer('p_top', true);
  }

  return {
    applied: true,
    inputArgs,
    inputCount: nextIdx - firstInputIndex,
    filterChain,
    outLabel: outVideoLabel,
    pipAudioInputIndex: pipVideoInputIdx,
    pipAudioVolume: pip.volume,
    pipHasAudio: Boolean(params.pipHasAudio ?? pip.hasAudio),
    pipLoopVideo: pip.loopVideo !== false,
    pipDurationSec: clipDurationSec,
    cleanupPaths,
    handledMainDirectly: Boolean(params.mainSourceLabel),
  };
}

export async function buildFfmpegPipOverlayPlan(params: {
  pip?: PipOverlayConfig;
  pipVideoAbsPath?: string;
  pipSrcWidth?: number;
  pipSrcHeight?: number;
  pipHasAudio?: boolean;
  cacheDir: string;
  inVideoLabel: string;
  outVideoLabel: string;
  outWidth: number;
  outHeight: number;
  clipDurationSec: number;
  firstInputIndex: number;
  mainSourceLabel?: string;
  mainSrcWidth?: number;
  mainSrcHeight?: number;
  mainCropOffsetX?: number;
  mainTransform?: TimelineMainTransformConfig | null;
  mainBackground?: TimelineMainBackgroundConfig | null;
  fps?: number;
  timelineOffsetSec?: number;
  constrainToMainWindow?: boolean;
}): Promise<PipFfmpegOverlayPlan> {
  const {
    pip,
    pipVideoAbsPath,
    cacheDir,
    inVideoLabel,
    outVideoLabel,
    outWidth,
    outHeight,
    clipDurationSec,
    firstInputIndex,
  } = params;

  if (!pip?.enabled || !pipVideoAbsPath || !fs.existsSync(pipVideoAbsPath)) {
    return {
      applied: false,
      inputArgs: [],
      inputCount: 0,
      filterChain: [],
      outLabel: inVideoLabel,
    };
  }

  if (isPipSwapActive(pip)) {
    return buildFfmpegPipSwapPlan({
      pip,
      pipVideoAbsPath,
      pipSrcWidth: params.pipSrcWidth,
      pipSrcHeight: params.pipSrcHeight,
      pipHasAudio: params.pipHasAudio,
      cacheDir,
      inVideoLabel,
      outVideoLabel,
      outWidth,
      outHeight,
      clipDurationSec,
      firstInputIndex,
      mainSourceLabel: params.mainSourceLabel,
      mainSrcWidth: params.mainSrcWidth,
      mainSrcHeight: params.mainSrcHeight,
      mainCropOffsetX: params.mainCropOffsetX,
      mainTransform: params.mainTransform,
      mainBackground: params.mainBackground,
      fps: params.fps,
    });
  }

  const rawPipW = params.pipSrcWidth ?? pip.srcWidth;
  const rawPipH = params.pipSrcHeight ?? pip.srcHeight;
  const pipSourceCrop = buildPipSourceCropInfo(pip.crop, rawPipW, rawPipH);
  const dims = resolvePipRenderPixels({
    pip,
    outW: outWidth,
    outH: outHeight,
    pipSrcW: pipSourceCrop.effW,
    pipSrcH: pipSourceCrop.effH,
  });

  const customBorderPngPath =
    pip.borderImageRelativePath && storage.fileExists(pip.borderImageRelativePath)
      ? storage.getFilePath(pip.borderImageRelativePath)
      : undefined;

  const { maskPngPath, borderPngPath: generatedBorderPngPath } =
    await ensurePipOverlayPngAssets({
      cacheDir,
      width: dims.pipW,
      height: dims.pipH,
      radiusPx: dims.radiusPx,
      borderPx: customBorderPngPath ? 0 : dims.borderPx,
      borderColor: pip.borderColor,
      opacity: pip.opacity,
    });
  const borderPngPath = customBorderPngPath ?? generatedBorderPngPath;

  const inputArgs: string[] = [];
  let nextIdx = firstInputIndex;

  const pipVideoInputIdx = nextIdx++;
  if (pip.loopVideo !== false) {
    inputArgs.push('-stream_loop', '-1');
  }
  inputArgs.push('-i', pipVideoAbsPath);

  let maskInputIdx: number | undefined;
  if (maskPngPath) {
    maskInputIdx = nextIdx++;
    inputArgs.push('-i', maskPngPath);
  }

  let borderInputIdx: number | undefined;
  if (borderPngPath) {
    borderInputIdx = nextIdx++;
    inputArgs.push('-i', borderPngPath);
  }

  const safeDurNum = Math.max(0.5, clipDurationSec);
  const safeDur = safeDurNum.toFixed(3);
  const resolvedFps = Math.max(24, Math.min(60, Math.round(params.fps ?? 30)));
  const timelineOffsetSec = Math.max(0, Number(params.timelineOffsetSec ?? 0) || 0);
  const constrainToMainWindow = Boolean(
    params.constrainToMainWindow || timelineOffsetSec > 0.005
  );
  const cleanVisWindows = sanitizePipVisibilityWindows(pip.visibilityWindows, safeDurNum);
  const visDelaySec =
    pip.visibilityWindowEnabled &&
    pip.visibilitySyncMode === 'from_window_start' &&
    cleanVisWindows.length > 0
      ? cleanVisWindows[0].startSec
      : 0;
  const pipSyncTpadChain =
    visDelaySec > 0.05
      ? `setpts=PTS-STARTPTS,tpad=start_duration=${visDelaySec.toFixed(3)}:start_mode=clone,`
      : '';
  const baseVisEnableExpr = buildPipVisibilityEnableExpr(pip, safeDurNum, timelineOffsetSec);
  const visEnableExpr =
    baseVisEnableExpr !== undefined
      ? baseVisEnableExpr
      : constrainToMainWindow
        ? `between(t,${timelineOffsetSec.toFixed(3)},${(timelineOffsetSec + safeDurNum).toFixed(3)})`
        : undefined;
  const visEnableArg = visEnableExpr !== undefined ? `:enable='${visEnableExpr}'` : '';
  const filterChain: string[] = [];

  const pipFlipFilters = [
    pip.flipX ? 'hflip' : '',
    pip.flipY ? 'vflip' : '',
  ].filter(Boolean);
  const pipFlipChain = pipFlipFilters.length > 0 ? `${pipFlipFilters.join(',')},` : '';

  const pipPtsExpr =
    timelineOffsetSec > 0.005
      ? `PTS-STARTPTS+${timelineOffsetSec.toFixed(3)}/TB`
      : 'PTS-STARTPTS';

  // Normalize PiP stream size, source crop, aspect crop, trim duration and RGBA format for compositing
  filterChain.push(
    `[${pipVideoInputIdx}:v]${pipSyncTpadChain}trim=duration=${safeDur},setpts=${pipPtsExpr},${pipSourceCrop.cropFilter}${pipFlipChain}scale=${dims.pipW}:${dims.pipH}:force_original_aspect_ratio=increase:flags=lanczos,crop=${dims.pipW}:${dims.pipH},setsar=1,format=rgba[pip_scaled]`
  );

  let pipStreamLabel = '[pip_scaled]';
  if (maskInputIdx !== undefined) {
    filterChain.push(`[${maskInputIdx}:v]format=gray[pip_mask]`);
    filterChain.push(`${pipStreamLabel}[pip_mask]alphamerge[pip_masked]`);
    pipStreamLabel = '[pip_masked]';
  }

  if (borderInputIdx !== undefined && !customBorderPngPath) {
    filterChain.push(
      `[${borderInputIdx}:v]format=rgba,loop=loop=-1:size=1:start=0,fps=${resolvedFps},setpts=PTS-STARTPTS[pip_solid_bdr]`
    );
    filterChain.push(`${pipStreamLabel}[pip_solid_bdr]overlay=0:0:shortest=1[pip_bordered]`);
    pipStreamLabel = '[pip_bordered]';
  }

  const cycleStr = Math.max(1, pip.cycleDurationSec).toFixed(2);
  const timeVar =
    timelineOffsetSec > 0.005 ? `max(0,t-${timelineOffsetSec.toFixed(3)})` : 'max(0,t)';
  const yExpr = pip.animationEnabled
    ? `${dims.topYPx}+(${dims.bottomYPx}-${dims.topYPx})*(1-abs(1-2*mod(${timeVar}/${cycleStr},1)))`
    : String(dims.yPx);

  if (borderInputIdx !== undefined && customBorderPngPath) {
    const bTx = sanitizeBorderImageTransform(pip.borderImageTransform);
    const bdrW = Math.max(16, Math.min(outWidth * 2, Math.round((dims.pipW * bTx.width) / 2) * 2));
    const bdrH = Math.max(16, Math.min(outHeight * 2, Math.round((dims.pipH * bTx.height) / 2) * 2));
    const bdrXPx = Math.round(dims.xPx + bTx.x * dims.pipW);
    const bdrYOffsetPx = Math.round(bTx.y * dims.pipH);
    const bdrYOffsetStr = bdrYOffsetPx >= 0 ? `+${bdrYOffsetPx}` : `${bdrYOffsetPx}`;
    const bdrYExpr = pip.animationEnabled
      ? `(${yExpr})${bdrYOffsetStr}`
      : String(dims.yPx + bdrYOffsetPx);
    const pipBorderOpacity = clamp(
      Number(pip.opacity ?? 1) * (bTx.opacity ?? 1),
      0.05,
      1,
      1
    );
    const opacityFilter =
      pipBorderOpacity < 0.995 ? `,colorchannelmixer=aa=${pipBorderOpacity.toFixed(2)}` : '';

    filterChain.push(
      `${inVideoLabel}${pipStreamLabel}overlay=x=${dims.xPx}:y='${yExpr}':eof_action=pass${visEnableArg}[pip_base_comp]`
    );
    filterChain.push(
      `[${borderInputIdx}:v]scale=${bdrW}:${bdrH}:flags=lanczos,setsar=1,format=rgba${opacityFilter},loop=loop=-1:size=1:start=0,fps=${resolvedFps},setpts=PTS-STARTPTS[pip_custom_bdr]`
    );
    filterChain.push(
      `[pip_base_comp][pip_custom_bdr]overlay=x=${bdrXPx}:y='${bdrYExpr}':shortest=1${visEnableArg},format=yuv420p,setsar=1${outVideoLabel}`
    );
  } else {
    filterChain.push(
      `${inVideoLabel}${pipStreamLabel}overlay=x=${dims.xPx}:y='${yExpr}':eof_action=pass${visEnableArg},format=yuv420p,setsar=1${outVideoLabel}`
    );
  }

  return {
    applied: true,
    inputArgs,
    inputCount: nextIdx - firstInputIndex,
    filterChain,
    outLabel: outVideoLabel,
    pipAudioInputIndex: pipVideoInputIdx,
    pipAudioVolume: pip.volume,
    pipHasAudio: Boolean(params.pipHasAudio ?? pip.hasAudio),
    pipLoopVideo: pip.loopVideo !== false,
    pipDurationSec: clipDurationSec,
    pipTimelineOffsetSec: timelineOffsetSec,
  };
}
