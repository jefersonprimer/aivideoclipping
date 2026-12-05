import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import type {
  AspectRatio,
  PipOverlayAspectRatio,
  PipOverlayConfig,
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
    borderWidth: Math.round(clamp(Number(overrides?.borderWidth ?? 2), 0, 12, 2)),
    borderColor:
      typeof overrides?.borderColor === 'string' &&
      /^#[0-9a-fA-F]{6}$/.test(overrides.borderColor.trim())
        ? overrides.borderColor.trim().toUpperCase()
        : '#FFFFFF',
    opacity: clamp(Number(overrides?.opacity ?? 1), 0.2, 1, 1),
    loopVideo: overrides?.loopVideo !== false,
    muted: overrides?.muted !== false,
    volume: clamp(Number(overrides?.volume ?? 0.8), 0, 1, 0.8),
    animationEnabled: Boolean(overrides?.animationEnabled),
    cycleDurationSec: clamp(Number(overrides?.cycleDurationSec ?? 10), 2, 120, 10),
    topY,
    bottomY,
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
        ? Math.round(clamp(Number(incoming.borderWidth), 0, 12, base.borderWidth))
        : base.borderWidth,
    borderColor:
      typeof incoming.borderColor === 'string' &&
      /^#[0-9a-fA-F]{6}$/.test(incoming.borderColor.trim())
        ? incoming.borderColor.trim().toUpperCase()
        : base.borderColor,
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
    cycleDurationSec:
      incoming.cycleDurationSec !== undefined
        ? clamp(Number(incoming.cycleDurationSec), 2, 120, base.cycleDurationSec)
        : base.cycleDurationSec,
    topY,
    bottomY,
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
  const borderPx = Math.max(0, Math.min(20, Math.round(pip.borderWidth * scaleFactor)));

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

  const dims = resolvePipRenderPixels({
    pip,
    outW: outWidth,
    outH: outHeight,
    pipSrcW: params.pipSrcWidth ?? pip.srcWidth,
    pipSrcH: params.pipSrcHeight ?? pip.srcHeight,
  });

  const { maskPngPath, borderPngPath } = await ensurePipOverlayPngAssets({
    cacheDir,
    width: dims.pipW,
    height: dims.pipH,
    radiusPx: dims.radiusPx,
    borderPx: dims.borderPx,
    borderColor: pip.borderColor,
    opacity: pip.opacity,
  });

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

  const safeDur = Math.max(0.5, clipDurationSec).toFixed(3);
  const filterChain: string[] = [];

  // Normalize PiP stream size, aspect crop, trim duration and RGBA format for compositing
  filterChain.push(
    `[${pipVideoInputIdx}:v]trim=duration=${safeDur},setpts=PTS-STARTPTS,scale=${dims.pipW}:${dims.pipH}:force_original_aspect_ratio=increase:flags=lanczos,crop=${dims.pipW}:${dims.pipH},setsar=1,format=rgba[pip_scaled]`
  );

  let pipStreamLabel = '[pip_scaled]';
  if (maskInputIdx !== undefined) {
    filterChain.push(`[${maskInputIdx}:v]format=gray[pip_mask]`);
    filterChain.push(`${pipStreamLabel}[pip_mask]alphamerge[pip_masked]`);
    pipStreamLabel = '[pip_masked]';
  }

  if (borderInputIdx !== undefined) {
    filterChain.push(`${pipStreamLabel}[${borderInputIdx}:v]overlay=0:0:repeatlast=1[pip_bordered]`);
    pipStreamLabel = '[pip_bordered]';
  }

  const cycleStr = Math.max(1, pip.cycleDurationSec).toFixed(2);
  const yExpr = pip.animationEnabled
    ? `${dims.topYPx}+(${dims.bottomYPx}-${dims.topYPx})*(1-abs(1-2*mod(max(0,t)/${cycleStr},1)))`
    : String(dims.yPx);

  filterChain.push(
    `${inVideoLabel}${pipStreamLabel}overlay=x=${dims.xPx}:y='${yExpr}':eof_action=pass,format=yuv420p,setsar=1${outVideoLabel}`
  );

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
  };
}
