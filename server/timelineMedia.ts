import { execFile } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import {
  resolveMainTransformAtTime,
  sanitizeMainTimeSegments,
} from '../src/lib/mainTransformTimeline.ts';
import { evenInt } from '../src/lib/smartLayoutGeometry.ts';
import {
  buildPipVisibilityEnableExpr,
  sanitizePipVisibilityWindows,
} from '../src/lib/pipSwapLayout.ts';
import { computeEvenCropPixels, sanitizeMediaCropRect } from './cropUtils.ts';
import {
  buildFfmpegPipOverlayPlan,
  ensurePipOverlayPngAssets,
  resolvePipRenderPixels,
  sanitizeBorderImageTransform,
} from './pipOverlay.ts';
import {
  ensureAlphaCornerMaskPngSync,
  escapeSendcmdFilterPath,
  type CornerKey,
} from './smartlayout/DynamicAnimationFfmpeg.ts';
import { execFfmpegWithProgress, ExportCancelledError } from './ffmpeg.ts';
import { storage } from './storage.ts';
import type {
  Clip,
  MediaCropRect,
  MediaLibraryKind,
  PipOverlayAspectRatio,
  PipOverlayConfig,
  TimelineAudioMuteZone,
  TimelineAudioOverlayItem,
  TimelineLayerFramingMode,
  TimelineMainBackgroundConfig,
  TimelineMainSourceConfig,
  TimelineMainTransformConfig,
  TimelineMediaOverlayFit,
  TimelineMediaOverlayItem,
  TimelineMediaSequenceConfig,
  TimelineSequenceItem,
} from './types.ts';

export { computeEvenCropPixels, sanitizeMediaCropRect };

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';
const FFPROBE_PATH = process.env.FFPROBE_PATH || '/usr/bin/ffprobe';

const ALLOWED_RATIOS = new Set<PipOverlayAspectRatio>([
  'original',
  '16:9',
  '9:16',
  '1:1',
  '4:5',
]);

function clamp(value: number, min: number, max: number, fallback: number): number {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

function buildTimelineAssetCropFilterPrefix(
  crop?: MediaCropRect,
  srcWidth?: number,
  srcHeight?: number
): string {
  if (!crop) return '';
  if (srcWidth && srcHeight && srcWidth >= 16 && srcHeight >= 16) {
    const { cropW, cropH, cropX, cropY } = computeEvenCropPixels(crop, srcWidth, srcHeight);
    return `crop=${cropW}:${cropH}:${cropX}:${cropY},`;
  }
  const w = clamp(crop.width, 0.05, 1, 1).toFixed(4);
  const h = clamp(crop.height, 0.05, 1, 1).toFixed(4);
  const x = clamp(crop.x, 0, 0.95, 0).toFixed(4);
  const y = clamp(crop.y, 0, 0.95, 0).toFixed(4);
  return `crop=w='max(2,floor(iw*${w}/2)*2)':h='max(2,floor(ih*${h}/2)*2)':x='min(iw-ow,max(0,floor(iw*${x})))':y='min(ih-oh,max(0,floor(ih*${y})))',`;
}

function buildCoverCropFilter(
  targetW: number,
  targetH: number,
  framingMode?: TimelineLayerFramingMode,
  cropOffsetX?: number,
  cropOffsetY?: number
): string {
  if (framingMode !== 'manual') {
    return `crop=${targetW}:${targetH}`;
  }
  const ox = clamp(Number(cropOffsetX ?? 0.5), 0, 1, 0.5);
  const oy = clamp(Number(cropOffsetY ?? 0.5), 0, 1, 0.5);
  if (Math.abs(ox - 0.5) < 0.005 && Math.abs(oy - 0.5) < 0.005) {
    return `crop=${targetW}:${targetH}`;
  }
  return `crop=${targetW}:${targetH}:x='(iw-ow)*${ox.toFixed(3)}':y='(ih-oh)*${oy.toFixed(3)}'`;
}

export interface MediaAssetProbeResult {
  durationSec?: number;
  width?: number;
  height?: number;
  fps?: number;
  hasAudio: boolean;
}

export async function probeMediaLibraryAsset(
  absPath: string,
  kind: MediaLibraryKind
): Promise<MediaAssetProbeResult> {
  const { stdout } = await execFileAsync(FFPROBE_PATH, [
    '-v',
    'quiet',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    absPath,
  ]);

  const data = JSON.parse(stdout) as {
    format?: { duration?: string };
    streams?: Array<{
      codec_type?: string;
      width?: number;
      height?: number;
      avg_frame_rate?: string;
      r_frame_rate?: string;
      duration?: string;
    }>;
  };

  const videoStream = data.streams?.find((s) => s.codec_type === 'video');
  const audioStream = data.streams?.find((s) => s.codec_type === 'audio');

  if (kind === 'video' && (!videoStream || !videoStream.width || !videoStream.height)) {
    throw new Error('O arquivo de vídeo enviado não contém um stream de vídeo válido.');
  }
  if (kind === 'image' && (!videoStream || !videoStream.width || !videoStream.height)) {
    throw new Error('O arquivo de imagem enviado não é válido.');
  }
  if (kind === 'audio' && !audioStream) {
    throw new Error('O arquivo de áudio enviado não contém um stream de áudio válido.');
  }

  const rawDur =
    Number(data.format?.duration) ||
    Number(videoStream?.duration) ||
    Number(audioStream?.duration) ||
    0;

  let fps = 30;
  const rateStr = videoStream?.avg_frame_rate || videoStream?.r_frame_rate;
  if (rateStr) {
    const parts = rateStr.split('/');
    if (parts.length === 2 && Number(parts[1]) > 0) {
      fps = Math.round((Number(parts[0]) / Number(parts[1])) * 100) / 100;
    } else if (Number(rateStr) > 0) {
      fps = Math.round(Number(rateStr) * 100) / 100;
    }
  }

  return {
    durationSec:
      kind === 'image'
        ? undefined
        : Math.max(0.1, Math.round(rawDur * 100) / 100),
    width: videoStream?.width,
    height: videoStream?.height,
    fps,
    hasAudio: Boolean(audioStream),
  };
}

export function sanitizeAllowedClipAssetPath(
  rawPath: unknown,
  projectId: string
): string | undefined {
  if (typeof rawPath !== 'string' || !rawPath.trim()) return undefined;
  const normalized = rawPath.trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.includes('..') || normalized.includes('\0')) {
    return undefined;
  }
  const allowedPrefixes = [
    `media_library/${projectId}/`,
    `originals/${projectId}/`,
    `broll_assets/${projectId}/`,
    `pip_assets/${projectId}/`,
    `music_library/${projectId}/`,
  ];
  if (!allowedPrefixes.some((prefix) => normalized.startsWith(prefix))) {
    return undefined;
  }
  const osPath = normalized.split('/').join(path.sep);
  if (!storage.fileExists(osPath)) {
    return undefined;
  }
  return osPath;
}

export function sanitizeMainSource(
  raw: unknown,
  projectId: string
): TimelineMainSourceConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Partial<TimelineMainSourceConfig>;
  const cleanRel = sanitizeAllowedClipAssetPath(obj.relativePath, projectId);
  if (!cleanRel) return undefined;
  const kind: 'image' | 'video' = obj.kind === 'image' ? 'image' : 'video';
  return {
    libraryItemId:
      typeof obj.libraryItemId === 'string' && obj.libraryItemId.trim()
        ? obj.libraryItemId.trim().slice(0, 64)
        : undefined,
    kind,
    relativePath: cleanRel,
    originalFilename: String(obj.originalFilename || path.basename(cleanRel)).slice(0, 140),
    fitMode: obj.fitMode === 'contain' ? 'contain' : 'cover',
    muted: Boolean(obj.muted),
    volume: Number(clamp(Number(obj.volume ?? 1), 0, 1, 1).toFixed(2)),
    srcWidth:
      typeof obj.srcWidth === 'number' && Number.isFinite(obj.srcWidth)
        ? obj.srcWidth
        : undefined,
    srcHeight:
      typeof obj.srcHeight === 'number' && Number.isFinite(obj.srcHeight)
        ? obj.srcHeight
        : undefined,
    durationSec:
      typeof obj.durationSec === 'number' && Number.isFinite(obj.durationSec)
        ? obj.durationSec
        : undefined,
    hasAudio: typeof obj.hasAudio === 'boolean' ? obj.hasAudio : undefined,
  };
}

export function sanitizeMainTransform(
  raw: unknown,
  projectId?: string
): TimelineMainTransformConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Partial<TimelineMainTransformConfig>;
  const scale = Number(clamp(Number(obj.scale ?? 1), 0.15, 1, 1).toFixed(3));
  const hasWidth = typeof obj.width === 'number' && Number.isFinite(obj.width);
  const hasHeight = typeof obj.height === 'number' && Number.isFinite(obj.height);
  const width = hasWidth
    ? Number(clamp(obj.width as number, 0.15, 1, scale).toFixed(3))
    : undefined;
  const height = hasHeight
    ? Number(clamp(obj.height as number, 0.15, 1, scale).toFixed(3))
    : undefined;
  const effW = width ?? scale;
  const effH = height ?? scale;
  const fitMode: TimelineMediaOverlayFit =
    obj.fitMode === 'contain' ? 'contain' : 'cover';
  const borderRadius = Math.round(
    clamp(Number(obj.borderRadius ?? 0), 0, 48, 0)
  );
  const borderWidth = Math.round(
    clamp(Number(obj.borderWidth ?? 0), 0, 24, 0)
  );
  const borderColor = sanitizeHexColor(obj.borderColor, '#FFFFFF');
  const rawX = Number(obj.x ?? (1 - effW) / 2);
  const rawY = Number(obj.y ?? (1 - effH) / 2);
  const x = Number(clamp(rawX, 0, 0.85, 0).toFixed(3));
  const y = Number(clamp(rawY, 0, 0.85, 0).toFixed(3));

  const flipX = Boolean(obj.flipX);
  const flipY = Boolean(obj.flipY);

  let borderImageRelativePath: string | undefined;
  if (typeof obj.borderImageRelativePath === 'string' && obj.borderImageRelativePath.trim()) {
    borderImageRelativePath = projectId
      ? sanitizeAllowedClipAssetPath(obj.borderImageRelativePath, projectId)
      : obj.borderImageRelativePath.trim();
  }
  const borderImageFilename =
    borderImageRelativePath &&
    typeof obj.borderImageFilename === 'string' &&
    obj.borderImageFilename.trim()
      ? obj.borderImageFilename.trim().slice(0, 140)
      : borderImageRelativePath
        ? path.basename(borderImageRelativePath)
        : undefined;

  const borderImageTransform =
    borderImageRelativePath && obj.borderImageTransform
      ? sanitizeBorderImageTransform(obj.borderImageTransform)
      : undefined;

  const timeSegments = sanitizeMainTimeSegments(obj.timeSegments);

  if (
    effW >= 0.995 &&
    effH >= 0.995 &&
    fitMode === 'cover' &&
    borderRadius === 0 &&
    borderWidth === 0 &&
    !flipX &&
    !flipY &&
    !borderImageRelativePath &&
    timeSegments.length === 0
  ) {
    return undefined;
  }

  return {
    scale: Number(Math.max(scale, effW, effH).toFixed(3)),
    ...(width !== undefined ? { width } : {}),
    ...(height !== undefined ? { height } : {}),
    x,
    y,
    fitMode,
    borderRadius,
    ...(borderWidth > 0 ? { borderWidth, borderColor } : {}),
    ...(flipX ? { flipX: true } : {}),
    ...(flipY ? { flipY: true } : {}),
    ...(borderImageRelativePath
      ? {
          borderImageRelativePath,
          ...(borderImageFilename ? { borderImageFilename } : {}),
          ...(borderImageTransform ? { borderImageTransform } : {}),
        }
      : {}),
    ...(timeSegments.length > 0 ? { timeSegments } : {}),
  };
}

function sanitizeHexColor(raw: unknown, fallback = '#09090B'): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

export function sanitizeMainBackground(
  raw: unknown,
  projectId: string
): TimelineMainBackgroundConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Partial<TimelineMainBackgroundConfig>;
  if (obj.type === 'color') {
    return {
      type: 'color',
      color: sanitizeHexColor(obj.color, '#09090B'),
    };
  }
  if (obj.type === 'image') {
    const cleanRel = sanitizeAllowedClipAssetPath(obj.imageRelativePath, projectId);
    if (!cleanRel) return undefined;
    return {
      type: 'image',
      imageRelativePath: cleanRel,
      imageLibraryItemId:
        typeof obj.imageLibraryItemId === 'string' && obj.imageLibraryItemId.trim()
          ? obj.imageLibraryItemId.trim().slice(0, 64)
          : undefined,
      originalFilename:
        typeof obj.originalFilename === 'string' && obj.originalFilename.trim()
          ? obj.originalFilename.trim().slice(0, 140)
          : path.basename(cleanRel),
      fitMode: obj.fitMode === 'contain' ? 'contain' : 'cover',
      blur: Math.round(clamp(Number(obj.blur ?? 0), 0, 20, 0)),
    };
  }
  return undefined;
}

export interface MainCanvasTransformPlan {
  applied: boolean;
  inputArgs: string[];
  inputCount: number;
  filterChain: string[];
  outLabel: string;
  cleanupPaths?: string[];
}

interface MainBoxStepSnap {
  t: number;
  cw: number;
  ch: number;
  cx: number;
  cy: number;
  ow: number;
  oh: number;
  ox: number;
  oy: number;
  r: number;
  fitMode: TimelineMediaOverlayFit;
}

function computeMainCoverCropPixels(
  srcW: number,
  srcH: number,
  targetW: number,
  targetH: number,
  cropOffsetX: number
): { cw: number; ch: number; cx: number; cy: number } {
  const safeSrcW = Math.max(16, evenInt(srcW, 16));
  const safeSrcH = Math.max(16, evenInt(srcH, 16));
  const targetRatio = targetW / Math.max(1, targetH);
  const srcRatio = safeSrcW / Math.max(1, safeSrcH);
  const ox = clamp(cropOffsetX, 0, 1, 0.5);

  let cw: number;
  let ch: number;
  let cx: number;
  let cy: number;
  if (srcRatio > targetRatio) {
    ch = safeSrcH;
    cw = Math.min(safeSrcW, Math.max(16, Math.floor((ch * targetRatio) / 2) * 2));
    cx = Math.max(0, Math.min(safeSrcW - cw, Math.round((safeSrcW - cw) * ox)));
    cy = Math.max(0, Math.round((safeSrcH - ch) / 2));
  } else {
    cw = safeSrcW;
    ch = Math.min(safeSrcH, Math.max(16, Math.floor(cw / targetRatio / 2) * 2));
    cx = Math.max(0, Math.round((safeSrcW - cw) / 2));
    cy = Math.max(0, Math.round((safeSrcH - ch) / 2));
  }
  return { cw, ch, cx, cy };
}

export async function buildMainCanvasTransformAndBackgroundPlan(params: {
  inVideoLabel: string;
  outVideoLabel: string;
  outW: number;
  outH: number;
  durationSec: number;
  mainTransform?: TimelineMainTransformConfig | null;
  mainBackground?: TimelineMainBackgroundConfig | null;
  manualCrop?: MediaCropRect | null;
  cacheDir: string;
  firstInputIndex: number;
  mediaAspectRatio?: number;
  inVideoWidth?: number;
  inVideoHeight?: number;
  cropOffsetX?: number;
  fps?: number;
}): Promise<MainCanvasTransformPlan> {
  const {
    inVideoLabel,
    outVideoLabel,
    outW,
    outH,
    durationSec,
    mainTransform,
    mainBackground,
    manualCrop = null,
    cacheDir,
    firstInputIndex,
    mediaAspectRatio,
    inVideoWidth,
    inVideoHeight,
    cropOffsetX = 0.5,
  } = params;

  const safeDurNum = Math.max(0.5, durationSec);
  const safeDur = safeDurNum.toFixed(3);
  const fps = Math.max(24, Math.min(60, Math.round(params.fps ?? 30)));
  const hasExplicitInputDims = Boolean(
    typeof inVideoWidth === 'number' &&
      Number.isFinite(inVideoWidth) &&
      inVideoWidth >= 16 &&
      typeof inVideoHeight === 'number' &&
      Number.isFinite(inVideoHeight) &&
      inVideoHeight >= 16
  );
  const rawSrcW = hasExplicitInputDims ? evenInt(inVideoWidth as number, 16) : outW;
  const rawSrcH = hasExplicitInputDims ? evenInt(inVideoHeight as number, 16) : outH;
  const sourceNeedsCropToCanvas =
    hasExplicitInputDims && (rawSrcW !== outW || rawSrcH !== outH);
  const mainPreScale =
    hasExplicitInputDims && (inVideoWidth !== rawSrcW || inVideoHeight !== rawSrcH)
      ? `scale=${rawSrcW}:${rawSrcH}:flags=bilinear,`
      : '';

  const borderWidth = Math.round(
    clamp(Number(mainTransform?.borderWidth ?? 0), 0, 24, 0)
  );
  const borderColor = sanitizeHexColor(mainTransform?.borderColor, '#FFFFFF');
  const flipX = Boolean(mainTransform?.flipX);
  const flipY = Boolean(mainTransform?.flipY);
  const flipFilters = [flipX ? 'hflip' : '', flipY ? 'vflip' : ''].filter(Boolean).join(',');
  const hasCustomBg = Boolean(
    mainBackground &&
      (mainBackground.type === 'color' ||
        (mainBackground.type === 'image' &&
          mainBackground.imageRelativePath &&
          storage.fileExists(mainBackground.imageRelativePath)))
  );

  const hasBorderImage = Boolean(
    mainTransform?.borderImageRelativePath &&
      storage.fileExists(mainTransform.borderImageRelativePath)
  );
  const scaledBorderPx =
    borderWidth > 0 && !hasBorderImage
      ? Math.max(1, Math.min(48, Math.round(borderWidth * (Math.min(outW, outH) / 1080))))
      : 0;

  const canvasRatio = outW / Math.max(1, outH);
  const resolveBoxStepAtTransform = (
    tSec: number,
    tx: TimelineMainTransformConfig | null | undefined,
    effectiveCrop?: MediaCropRect | null,
    isSegmentCrop = false
  ): MainBoxStepSnap => {
    const sc = clamp(Number(tx?.scale ?? 1), 0.15, 1, 1);
    const boxWCap =
      typeof tx?.width === 'number' && Number.isFinite(tx.width)
        ? clamp(tx.width, 0.15, 1, sc)
        : sc;
    const boxHCap =
      typeof tx?.height === 'number' && Number.isFinite(tx.height)
        ? clamp(tx.height, 0.15, 1, sc)
        : sc;
    const fit: TimelineMediaOverlayFit = tx?.fitMode === 'contain' ? 'contain' : 'cover';

    const roi = effectiveCrop
      ? computeEvenCropPixels(effectiveCrop, rawSrcW, rawSrcH)
      : null;

    let widthNorm = boxWCap;
    let heightNorm = boxHCap;
    const effMediaRatio = roi
      ? roi.cropW / Math.max(1, roi.cropH)
      : hasExplicitInputDims && rawSrcH > 0
        ? rawSrcW / rawSrcH
        : typeof mediaAspectRatio === 'number' &&
            Number.isFinite(mediaAspectRatio) &&
            mediaAspectRatio > 0.1
          ? mediaAspectRatio
          : canvasRatio;

    if (fit === 'contain' && effMediaRatio > 0.1) {
      if ((boxWCap * canvasRatio) / effMediaRatio <= boxHCap) {
        widthNorm = boxWCap;
        heightNorm = Math.min(
          boxHCap,
          Math.max(0.05, boxWCap * (canvasRatio / effMediaRatio))
        );
      } else {
        heightNorm = boxHCap;
        widthNorm = Math.min(
          boxWCap,
          Math.max(0.05, boxHCap * (effMediaRatio / canvasRatio))
        );
      }
    }

    const maxX = Math.max(0, 1 - widthNorm);
    const maxY = Math.max(0, 1 - heightNorm);
    const normX = clamp(Number(tx?.x ?? maxX / 2), 0, maxX, maxX / 2);
    const normY = clamp(Number(tx?.y ?? maxY / 2), 0, maxY, maxY / 2);

    const boxOw = Math.max(16, Math.min(outW, Math.round((outW * widthNorm) / 2) * 2));
    const boxOh = Math.max(16, Math.min(outH, Math.round((outH * heightNorm) / 2) * 2));
    const boxOx = Math.max(0, Math.min(outW - boxOw, Math.round(outW * normX)));
    const boxOy = Math.max(0, Math.min(outH - boxOh, Math.round(outH * normY)));

    let ow = boxOw;
    let oh = boxOh;
    let ox = boxOx;
    let oy = boxOy;

    let cropRect: { cw: number; ch: number; cx: number; cy: number };
    if (roi) {
      const roiFitMode =
        effectiveCrop?.fitMode ?? (isSegmentCrop ? 'cover' : 'contain');
      if (fit === 'contain') {
        cropRect = {
          cw: roi.cropW,
          ch: roi.cropH,
          cx: roi.cropX,
          cy: roi.cropY,
        };
      } else if (roiFitMode === 'contain') {
        cropRect = {
          cw: roi.cropW,
          ch: roi.cropH,
          cx: roi.cropX,
          cy: roi.cropY,
        };
        const boxAspectPx = boxOw / Math.max(1, boxOh);
        const roiAspectPx = roi.cropW / Math.max(1, roi.cropH);
        if (Math.abs(roiAspectPx - boxAspectPx) > 0.01) {
          if (roiAspectPx > boxAspectPx) {
            oh = Math.max(16, evenInt(boxOw / roiAspectPx, 16));
            oy = boxOy + Math.max(0, Math.round((boxOh - oh) / 2));
          } else {
            ow = Math.max(16, evenInt(boxOh * roiAspectPx, 16));
            ox = boxOx + Math.max(0, Math.round((boxOw - ow) / 2));
          }
        }
      } else {
        const subCrop = computeMainCoverCropPixels(roi.cropW, roi.cropH, ow, oh, 0.5);
        cropRect = {
          cw: subCrop.cw,
          ch: subCrop.ch,
          cx: roi.cropX + subCrop.cx,
          cy: roi.cropY + subCrop.cy,
        };
      }
    } else {
      cropRect =
        fit === 'contain'
          ? { cw: rawSrcW, ch: rawSrcH, cx: 0, cy: 0 }
          : computeMainCoverCropPixels(rawSrcW, rawSrcH, ow, oh, cropOffsetX);
    }

    const bRadius = Math.round(clamp(Number(tx?.borderRadius ?? 0), 0, 48, 0));
    const maxRadius = Math.floor(Math.min(ow, oh) / 2);
    const r = Math.min(maxRadius, Math.round(bRadius * (Math.min(outW, outH) / 640)));

    return {
      t: tSec,
      cw: cropRect.cw,
      ch: cropRect.ch,
      cx: cropRect.cx,
      cy: cropRect.cy,
      ow,
      oh,
      ox,
      oy,
      r,
      fitMode: fit,
    };
  };

  const cleanSegments = sanitizeMainTimeSegments(mainTransform?.timeSegments, safeDurNum);
  const rawBreakpoints = [0, safeDurNum];
  for (const seg of cleanSegments) {
    const s = clamp(seg.startSec, 0, safeDurNum, 0);
    const e = clamp(seg.endSec, 0, safeDurNum, 0);
    if (e > s + 0.03) {
      rawBreakpoints.push(s, e);
    }
  }
  rawBreakpoints.sort((a, b) => a - b);
  const breakpoints: number[] = [];
  for (const bp of rawBreakpoints) {
    if (breakpoints.length === 0 || bp - breakpoints[breakpoints.length - 1] >= 0.02) {
      breakpoints.push(bp);
    }
  }
  if (breakpoints.length < 2) {
    breakpoints.splice(0, breakpoints.length, 0, safeDurNum);
  }

  const normalizedTxForResolve: TimelineMainTransformConfig | null = mainTransform
    ? { ...mainTransform, timeSegments: cleanSegments }
    : null;
  const rawSteps: MainBoxStepSnap[] = [];
  for (let i = 0; i < breakpoints.length - 1; i++) {
    const tStart = breakpoints[i];
    const tEnd = breakpoints[i + 1];
    if (tEnd - tStart < 0.01) continue;
    const midT = (tStart + tEnd) * 0.5;
    const resolved = resolveMainTransformAtTime(
      normalizedTxForResolve,
      midT,
      safeDurNum
    );
    const effectiveCrop = resolved.activeSegmentCrop ?? manualCrop ?? null;
    rawSteps.push(
      resolveBoxStepAtTransform(
        tStart,
        resolved.transform,
        effectiveCrop,
        Boolean(resolved.activeSegmentCrop)
      )
    );
  }
  if (rawSteps.length === 0) {
    rawSteps.push(resolveBoxStepAtTransform(0, normalizedTxForResolve, manualCrop ?? null, false));
  }

  const steps: MainBoxStepSnap[] = [];
  for (const s of rawSteps) {
    const prev = steps[steps.length - 1];
    if (
      prev &&
      prev.cw === s.cw &&
      prev.ch === s.ch &&
      prev.cx === s.cx &&
      prev.cy === s.cy &&
      prev.ow === s.ow &&
      prev.oh === s.oh &&
      prev.ox === s.ox &&
      prev.oy === s.oy &&
      prev.r === s.r &&
      prev.fitMode === s.fitMode
    ) {
      continue;
    }
    steps.push(s);
  }

  // Static fast/standard path when the entire clip resolves to a single box configuration
  if (steps.length === 1) {
    const only = steps[0];
    const fullFrame = only.ow >= outW && only.oh >= outH;
    const cropPrefix =
      sourceNeedsCropToCanvas ||
      only.cw !== rawSrcW ||
      only.ch !== rawSrcH ||
      only.cx !== 0 ||
      only.cy !== 0
        ? `${mainPreScale}crop=${only.cw}:${only.ch}:${only.cx}:${only.cy},`
        : mainPreScale;
    const fgScaleCrop = `${cropPrefix}scale=${only.ow}:${only.oh}:flags=lanczos,${flipFilters ? `${flipFilters},` : ''}setsar=1`;

    if (
      fullFrame &&
      only.fitMode === 'cover' &&
      only.r === 0 &&
      scaledBorderPx === 0 &&
      !hasCustomBg &&
      !hasBorderImage
    ) {
      if (
        !flipFilters &&
        !sourceNeedsCropToCanvas &&
        only.cw === rawSrcW &&
        only.ch === rawSrcH &&
        only.cx === 0 &&
        only.cy === 0
      ) {
        return {
          applied: false,
          inputArgs: [],
          inputCount: 0,
          filterChain: [],
          outLabel: inVideoLabel,
        };
      }
      return {
        applied: true,
        inputArgs: [],
        inputCount: 0,
        filterChain: [`${inVideoLabel}${fgScaleCrop}${outVideoLabel}`],
        outLabel: outVideoLabel,
      };
    }

    if (
      fullFrame &&
      only.fitMode === 'cover' &&
      only.r === 0 &&
      !hasCustomBg &&
      hasBorderImage &&
      mainTransform?.borderImageRelativePath
    ) {
      const borderAbs = storage.getFilePath(mainTransform.borderImageRelativePath);
      const bTx = sanitizeBorderImageTransform(mainTransform.borderImageTransform);
      const bdrW = Math.max(16, Math.min(outW * 2, Math.round((outW * bTx.width) / 2) * 2));
      const bdrH = Math.max(16, Math.min(outH * 2, Math.round((outH * bTx.height) / 2) * 2));
      const bdrX = Math.round(bTx.x * outW);
      const bdrY = Math.round(bTx.y * outH);
      const opacityFilter =
        (bTx.opacity ?? 1) < 0.995
          ? `,colorchannelmixer=aa=${clamp(Number(bTx.opacity ?? 1), 0.1, 1, 1).toFixed(2)}`
          : '';
      return {
        applied: true,
        inputArgs: ['-i', borderAbs],
        inputCount: 1,
        filterChain: [
          `${inVideoLabel}${fgScaleCrop},format=rgba[vmain_fg_s]`,
          `[${firstInputIndex}:v]scale=${bdrW}:${bdrH}:flags=lanczos,setsar=1,format=rgba${opacityFilter},loop=loop=-1:size=1:start=0,fps=${fps},setpts=PTS-STARTPTS[vmain_bdr]`,
          `[vmain_fg_s][vmain_bdr]overlay=x=${bdrX}:y=${bdrY}:shortest=1,format=yuv420p,setsar=1${outVideoLabel}`,
        ],
        outLabel: outVideoLabel,
      };
    }

    if (
      fullFrame &&
      only.fitMode === 'cover' &&
      only.r === 0 &&
      !hasCustomBg &&
      !hasBorderImage &&
      scaledBorderPx > 0
    ) {
      const { borderPngPath } = await ensurePipOverlayPngAssets({
        cacheDir,
        width: outW,
        height: outH,
        radiusPx: 0,
        borderPx: scaledBorderPx,
        borderColor,
        opacity: 1,
      });
      if (borderPngPath) {
        return {
          applied: true,
          inputArgs: ['-i', borderPngPath],
          inputCount: 1,
          filterChain: [
            `${inVideoLabel}${fgScaleCrop},format=rgba[vmain_fg_s]`,
            `[${firstInputIndex}:v]format=rgba,loop=loop=-1:size=1:start=0,fps=${fps},setpts=PTS-STARTPTS[vmain_solid_bdr]`,
            `[vmain_fg_s][vmain_solid_bdr]overlay=0:0:shortest=1,format=yuv420p,setsar=1${outVideoLabel}`,
          ],
          outLabel: outVideoLabel,
        };
      }
    }

    const inputArgs: string[] = [];
    const filterChain: string[] = [];
    let curIdx = firstInputIndex;

    if (
      mainBackground?.type === 'image' &&
      mainBackground.imageRelativePath &&
      storage.fileExists(mainBackground.imageRelativePath)
    ) {
      const bgAbs = storage.getFilePath(mainBackground.imageRelativePath);
      const bgIdx = curIdx++;
      inputArgs.push('-i', bgAbs);
      const blur = Math.round(clamp(Number(mainBackground.blur ?? 0), 0, 20, 0));
      const blurStr = blur > 0 ? `,gblur=sigma=${blur}` : '';
      const bgLoopTail = `format=yuv420p,loop=loop=-1:size=1:start=0,fps=30,trim=duration=${safeDur},setpts=PTS-STARTPTS[vmain_bg]`;
      if (mainBackground.fitMode === 'contain') {
        filterChain.push(
          `[${bgIdx}:v]scale=${outW}:${outH}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${outW}:${outH}:(ow-iw)/2:(oh-ih)/2:black,setsar=1${blurStr},${bgLoopTail}`
        );
      } else {
        filterChain.push(
          `[${bgIdx}:v]scale=${outW}:${outH}:force_original_aspect_ratio=increase:flags=lanczos,crop=${outW}:${outH},setsar=1${blurStr},${bgLoopTail}`
        );
      }
    } else {
      const cleanHex = sanitizeHexColor(
        mainBackground?.type === 'color' ? mainBackground.color : '#000000',
        '#000000'
      ).slice(1);
      const bgIdx = curIdx++;
      inputArgs.push(
        '-f',
        'lavfi',
        '-i',
        `color=c=0x${cleanHex}:s=${outW}x${outH}:r=30:d=${safeDur}`
      );
      filterChain.push(`[${bgIdx}:v]setsar=1,format=yuv420p[vmain_bg]`);
    }

    const fgScaleLabel = '[vmain_fg_s]';
    const boxFgFilter =
      only.fitMode === 'contain'
        ? `${cropPrefix}scale=${only.ow}:${only.oh}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${only.ow}:${only.oh}:(ow-iw)/2:(oh-ih)/2:color=black@0,${flipFilters ? `${flipFilters},` : ''}setsar=1,format=rgba`
        : `${cropPrefix}scale=${only.ow}:${only.oh}:force_original_aspect_ratio=increase:flags=lanczos,crop=${only.ow}:${only.oh},${flipFilters ? `${flipFilters},` : ''}setsar=1,format=rgba`;
    filterChain.push(`${inVideoLabel}${boxFgFilter}${fgScaleLabel}`);

    let readyFgLabel = fgScaleLabel;
    if (only.r > 0 || scaledBorderPx > 0) {
      const { maskPngPath, borderPngPath } = await ensurePipOverlayPngAssets({
        cacheDir,
        width: only.ow,
        height: only.oh,
        radiusPx: only.r,
        borderPx: !hasBorderImage ? scaledBorderPx : 0,
        borderColor,
        opacity: 1,
      });
      if (maskPngPath) {
        const maskIdx = curIdx++;
        inputArgs.push('-i', maskPngPath);
        filterChain.push(`[${maskIdx}:v]format=gray[vmain_mask]`);
        filterChain.push(`${readyFgLabel}[vmain_mask]alphamerge[vmain_masked]`);
        readyFgLabel = '[vmain_masked]';
      }
      if (borderPngPath && !hasBorderImage) {
        const solidBdrIdx = curIdx++;
        inputArgs.push('-i', borderPngPath);
        filterChain.push(
          `[${solidBdrIdx}:v]format=rgba,loop=loop=-1:size=1:start=0,fps=${fps},setpts=PTS-STARTPTS[vmain_sbdr_loop]`,
          `${readyFgLabel}[vmain_sbdr_loop]overlay=0:0:shortest=1[vmain_solid_bdr]`
        );
        readyFgLabel = '[vmain_solid_bdr]';
      }
    }

    if (hasBorderImage && mainTransform?.borderImageRelativePath) {
      const borderAbs = storage.getFilePath(mainTransform.borderImageRelativePath);
      const borderIdx = curIdx++;
      inputArgs.push('-i', borderAbs);
      const bTx = sanitizeBorderImageTransform(mainTransform.borderImageTransform);
      const bdrW = Math.max(16, Math.min(outW * 2, Math.round((only.ow * bTx.width) / 2) * 2));
      const bdrH = Math.max(16, Math.min(outH * 2, Math.round((only.oh * bTx.height) / 2) * 2));
      const bdrX = Math.round(only.ox + bTx.x * only.ow);
      const bdrY = Math.round(only.oy + bTx.y * only.oh);
      const opacityFilter =
        (bTx.opacity ?? 1) < 0.995
          ? `,colorchannelmixer=aa=${clamp(Number(bTx.opacity ?? 1), 0.1, 1, 1).toFixed(2)}`
          : '';
      filterChain.push(
        `[vmain_bg]${readyFgLabel}overlay=x=${only.ox}:y=${only.oy}:shortest=1[vmain_with_fg]`
      );
      filterChain.push(
        `[${borderIdx}:v]scale=${bdrW}:${bdrH}:flags=lanczos,setsar=1,format=rgba${opacityFilter},loop=loop=-1:size=1:start=0,fps=${fps},setpts=PTS-STARTPTS[vmain_bdr]`
      );
      filterChain.push(
        `[vmain_with_fg][vmain_bdr]overlay=x=${bdrX}:y=${bdrY}:shortest=1,format=yuv420p,setsar=1${outVideoLabel}`
      );
    } else {
      filterChain.push(
        `[vmain_bg]${readyFgLabel}overlay=x=${only.ox}:y=${only.oy}:shortest=1,format=yuv420p,setsar=1${outVideoLabel}`
      );
    }

    return {
      applied: true,
      inputArgs,
      inputCount: curIdx - firstInputIndex,
      filterChain,
      outLabel: outVideoLabel,
    };
  }

  // Dynamic multi-segment timeline using FFmpeg sendcmd (per-segment size, position, & rounded corners)
  await fs.promises.mkdir(cacheDir, { recursive: true });
  const init = steps[0];
  const maxW = Math.max(16, ...steps.map((s) => s.ow));
  const maxH = Math.max(16, ...steps.map((s) => s.oh));
  const constSize = steps.every((s) => s.ow === init.ow && s.oh === init.oh);
  const rawMaxR = Math.max(...steps.map((s) => s.r));
  const minDim = Math.min(...steps.map((s) => Math.min(s.ow, s.oh)));
  const effR =
    rawMaxR >= 2 ? Math.max(2, Math.min(36, rawMaxR, Math.floor(minDim / 2) - 1)) : 0;
  const imgDurStr = (safeDurNum + 0.5).toFixed(3);
  const offscreenX = outW + 128;

  const inputArgs: string[] = [];
  const filterChain: string[] = [];
  let curIdx = firstInputIndex;

  const localCornerPosForRow = (box: MainBoxStepSnap) => {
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

  let solidBorderPath: string | undefined;
  if (!hasBorderImage && scaledBorderPx > 0) {
    const bdrW = constSize ? init.ow : maxW;
    const bdrH = constSize ? init.oh : maxH;
    const { borderPngPath } = await ensurePipOverlayPngAssets({
      cacheDir,
      width: bdrW,
      height: bdrH,
      radiusPx: effR,
      borderPx: scaledBorderPx,
      borderColor,
      opacity: 1,
    });
    solidBorderPath = borderPngPath;
  }

  const customBorderPath =
    hasBorderImage && mainTransform?.borderImageRelativePath
      ? storage.getFilePath(mainTransform.borderImageRelativePath)
      : undefined;
  const activeBorderPath = customBorderPath ?? solidBorderPath;
  let borderIdx: number | undefined;
  if (activeBorderPath) {
    borderIdx = curIdx++;
    inputArgs.push('-i', activeBorderPath);
  }
  const bTx = sanitizeBorderImageTransform(mainTransform?.borderImageTransform);
  const borderForRow = (box: MainBoxStepSnap) => {
    if (customBorderPath) {
      return {
        bw: evenInt(clamp(box.ow * bTx.width, 16, outW * 2, box.ow), 16),
        bh: evenInt(clamp(box.oh * bTx.height, 16, outH * 2, box.oh), 16),
        bx: Math.round(box.ox + bTx.x * box.ow),
        by: Math.round(box.oy + bTx.y * box.oh),
      };
    }
    return {
      bw: box.ow,
      bh: box.oh,
      bx: box.ox,
      by: box.oy,
    };
  };
  void offscreenX;

  const cmdLines: string[] = [];
  for (let i = 1; i < steps.length; i++) {
    const prev = steps[i - 1];
    const cur = steps[i];
    const parts: string[] = [];

    if (cur.cw !== prev.cw || cur.ch !== prev.ch || cur.cx !== prev.cx || cur.cy !== prev.cy) {
      parts.push(
        `crop@mt_c x 0, crop@mt_c y 0, crop@mt_c w ${cur.cw}, crop@mt_c h ${cur.ch}, crop@mt_c x ${cur.cx}, crop@mt_c y ${cur.cy}`
      );
    }
    if (cur.ow !== prev.ow || cur.oh !== prev.oh) {
      parts.push(`scale@mt_s w ${cur.ow}, scale@mt_s h ${cur.oh}`);
      if (effR > 0 && !constSize) {
        parts.push(`scale@mt_ms w ${cur.ow}, scale@mt_ms h ${cur.oh}`);
      }
    }
    if (cur.ox !== prev.ox || cur.oy !== prev.oy) {
      parts.push(`overlay@mt_o x ${cur.ox}, overlay@mt_o y ${cur.oy}`);
    }
    if (effR > 0) {
      const pC = localCornerPosForRow(prev);
      const cC = localCornerPosForRow(cur);
      if (cC.tlx !== pC.tlx || cC.tly !== pC.tly) {
        parts.push(`overlay@mt_c_tl x ${cC.tlx}, overlay@mt_c_tl y ${cC.tly}`);
      }
      if (cC.trx !== pC.trx || cC.try_ !== pC.try_) {
        parts.push(`overlay@mt_c_tr x ${cC.trx}, overlay@mt_c_tr y ${cC.try_}`);
      }
      if (cC.blx !== pC.blx || cC.bly !== pC.bly) {
        parts.push(`overlay@mt_c_bl x ${cC.blx}, overlay@mt_c_bl y ${cC.bly}`);
      }
      if (cC.brx !== pC.brx || cC.bry !== pC.bry) {
        parts.push(`overlay@mt_c_br x ${cC.brx}, overlay@mt_c_br y ${cC.bry}`);
      }
    }
    if (borderIdx !== undefined) {
      const pB = borderForRow(prev);
      const cB = borderForRow(cur);
      if (!constSize && (cB.bw !== pB.bw || cB.bh !== pB.bh)) {
        parts.push(`scale@mt_bdr_s w ${cB.bw}, scale@mt_bdr_s h ${cB.bh}`);
      }
      if (cB.bx !== pB.bx || cB.by !== pB.by) {
        parts.push(`overlay@mt_bdr_o x ${cB.bx}, overlay@mt_bdr_o y ${cB.by}`);
      }
    }
    if (parts.length > 0) {
      cmdLines.push(`${cur.t.toFixed(4)} ${parts.join(', ')};`);
    }
  }

  const cleanupPaths: string[] = [];
  const hasSendCmd = cmdLines.length > 0;
  let sendCmdSuffix = '';
  if (hasSendCmd) {
    const cmdFilePath = path.join(
      cacheDir,
      `main-transform-${crypto.randomUUID().slice(0, 10)}.sendcmd`
    );
    fs.writeFileSync(cmdFilePath, cmdLines.join('\n') + '\n', 'utf-8');
    cleanupPaths.push(cmdFilePath);
    sendCmdSuffix = `,sendcmd=f='${escapeSendcmdFilterPath(cmdFilePath)}'`;
  }

  if (
    mainBackground?.type === 'image' &&
    mainBackground.imageRelativePath &&
    storage.fileExists(mainBackground.imageRelativePath)
  ) {
    const bgAbs = storage.getFilePath(mainBackground.imageRelativePath);
    const bgIdx = curIdx++;
    inputArgs.push('-i', bgAbs);
    const blur = Math.round(clamp(Number(mainBackground.blur ?? 0), 0, 20, 0));
    const blurStr = blur > 0 ? `,gblur=sigma=${blur}` : '';
    const bgLoopTail = `format=yuv420p,loop=loop=-1:size=1:start=0,fps=${fps},trim=duration=${safeDur},setpts=PTS-STARTPTS${sendCmdSuffix}[vmain_bg]`;
    if (mainBackground.fitMode === 'contain') {
      filterChain.push(
        `[${bgIdx}:v]scale=${outW}:${outH}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${outW}:${outH}:(ow-iw)/2:(oh-ih)/2:black,setsar=1${blurStr},${bgLoopTail}`
      );
    } else {
      filterChain.push(
        `[${bgIdx}:v]scale=${outW}:${outH}:force_original_aspect_ratio=increase:flags=lanczos,crop=${outW}:${outH},setsar=1${blurStr},${bgLoopTail}`
      );
    }
  } else {
    const cleanHex = sanitizeHexColor(
      mainBackground?.type === 'color' ? mainBackground.color : '#000000',
      '#000000'
    ).slice(1);
    filterChain.push(
      `color=c=0x${cleanHex}:s=${outW}x${outH}:r=${fps}:d=${safeDur},format=yuv420p,setsar=1${sendCmdSuffix}[vmain_bg]`
    );
  }

  const flipTail = flipFilters ? `${flipFilters},` : '';
  let readyFgLabel = '[vmain_fg_cell]';

  if (effR > 0) {
    const cornerLabels: Record<CornerKey, string> = {
      tl: '[mt_cm_tl]',
      tr: '[mt_cm_tr]',
      bl: '[mt_cm_bl]',
      br: '[mt_cm_br]',
    };
    (['tl', 'tr', 'bl', 'br'] as CornerKey[]).forEach((ck) => {
      const pngPath = ensureAlphaCornerMaskPngSync(cacheDir, ck, effR);
      const cIdx = curIdx++;
      inputArgs.push('-i', pngPath);
      filterChain.push(
        `[${cIdx}:v]format=yuva420p,loop=loop=-1:size=1:start=0,fps=${fps},trim=duration=${imgDurStr},setpts=PTS-STARTPTS${cornerLabels[ck]}`
      );
    });

    const maskLutExpr = 'clip((val-16)*255/219,0,255)';
    const initC = localCornerPosForRow(init);
    const fgScaleOut = constSize
      ? `scale@mt_s=${init.ow}:${init.oh}:eval=frame:flags=bilinear,${flipTail}setsar=1,format=yuva420p[vmain_fg_framed]`
      : `scale@mt_s=${init.ow}:${init.oh}:eval=frame:flags=bilinear,${flipTail}setsar=1[vmain_fg_raw]`;
    filterChain.push(
      `${inVideoLabel}fps=${fps},setpts=PTS-STARTPTS,${mainPreScale}format=yuv420p,setsar=1,crop@mt_c=${init.cw}:${init.ch}:${init.cx}:${init.cy},${fgScaleOut}`
    );
    if (!constSize) {
      filterChain.push(
        `color=c=0x00000000:s=${maxW}x${maxH}:r=${fps}:d=${imgDurStr},format=yuva420p[vmain_tbg]`,
        `[vmain_tbg][vmain_fg_raw]overlay=0:0:format=auto:shortest=1[vmain_fg_framed]`,
        `color=c=black:s=${maxW}x${maxH}:r=${fps}:d=${imgDurStr},format=yuv420p[vmain_k0]`,
        `color=c=white:s=16x16:r=${fps}:d=${imgDurStr},format=yuv420p,scale@mt_ms=${init.ow}:${init.oh}:eval=frame:flags=neighbor[vmain_wbox]`,
        `[vmain_k0][vmain_wbox]overlay=0:0:shortest=1[vmain_m0]`
      );
    } else {
      filterChain.push(
        `color=c=white:s=${maxW}x${maxH}:r=${fps}:d=${imgDurStr},format=yuv420p[vmain_m0]`
      );
    }
    filterChain.push(
      `[vmain_m0]${cornerLabels.tl}overlay@mt_c_tl=${initC.tlx}:${initC.tly}:eval=frame:shortest=1[vmain_m1]`,
      `[vmain_m1]${cornerLabels.tr}overlay@mt_c_tr=${initC.trx}:${initC.try_}:eval=frame:shortest=1[vmain_m2]`,
      `[vmain_m2]${cornerLabels.bl}overlay@mt_c_bl=${initC.blx}:${initC.bly}:eval=frame:shortest=1[vmain_m3]`,
      `[vmain_m3]${cornerLabels.br}overlay@mt_c_br=${initC.brx}:${initC.bry}:eval=frame:shortest=1,format=gray,lut=y='${maskLutExpr}'[vmain_mask]`,
      `[vmain_fg_framed][vmain_mask]alphamerge${readyFgLabel}`
    );
  } else {
    filterChain.push(
      `${inVideoLabel}fps=${fps},setpts=PTS-STARTPTS,${mainPreScale}format=yuv420p,setsar=1,crop@mt_c=${init.cw}:${init.ch}:${init.cx}:${init.cy},scale@mt_s=${init.ow}:${init.oh}:eval=frame:flags=bilinear,${flipTail}setsar=1${readyFgLabel}`
    );
  }

  if (borderIdx !== undefined) {
    const initB = borderForRow(init);
    const bOpacity = customBorderPath
      ? clamp(Number(bTx.opacity ?? 1), 0.1, 1, 1)
      : 1;
    const opacityFilter =
      bOpacity < 0.995 ? `,colorchannelmixer=aa=${bOpacity.toFixed(2)}` : '';
    if (constSize) {
      filterChain.push(
        `[${borderIdx}:v]scale=${initB.bw}:${initB.bh}:flags=lanczos,setsar=1,format=yuva420p${opacityFilter},loop=loop=-1:size=1:start=0,fps=${fps},trim=duration=${imgDurStr},setpts=PTS-STARTPTS[vmain_bdr]`
      );
    } else {
      filterChain.push(
        `[${borderIdx}:v]format=yuva420p,loop=loop=-1:size=1:start=0,fps=${fps},trim=duration=${imgDurStr},setpts=PTS-STARTPTS,scale@mt_bdr_s=${initB.bw}:${initB.bh}:eval=frame:flags=lanczos,setsar=1${opacityFilter}[vmain_bdr]`
      );
    }
    filterChain.push(
      `[vmain_bg]${readyFgLabel}overlay@mt_o=${init.ox}:${init.oy}:eval=frame:shortest=1[vmain_with_fg]`,
      `[vmain_with_fg][vmain_bdr]overlay@mt_bdr_o=${initB.bx}:${initB.by}:eval=frame:format=auto:shortest=1,format=yuv420p,setsar=1${outVideoLabel}`
    );
  } else {
    filterChain.push(
      `[vmain_bg]${readyFgLabel}overlay@mt_o=${init.ox}:${init.oy}:eval=frame:shortest=1,format=yuv420p,setsar=1${outVideoLabel}`
    );
  }

  return {
    applied: true,
    inputArgs,
    inputCount: curIdx - firstInputIndex,
    filterChain,
    outLabel: outVideoLabel,
    cleanupPaths,
  };
}

export function sanitizeMediaOverlays(
  rawList: unknown,
  projectId: string,
  maxTimelineSec: number
): TimelineMediaOverlayItem[] {
  if (!Array.isArray(rawList)) return [];
  const safeMax = Math.max(10, maxTimelineSec + 120);
  const out: TimelineMediaOverlayItem[] = [];

  for (const raw of rawList.slice(0, 50)) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Partial<TimelineMediaOverlayItem>;
    const cleanRel = sanitizeAllowedClipAssetPath(item.relativePath, projectId);
    if (!cleanRel) continue;

    const kind = item.kind === 'video' ? 'video' : 'image';
    const startSec = Number(clamp(Number(item.startSec ?? 0), 0, safeMax - 0.3, 0).toFixed(2));
    const endSec = Number(
      clamp(Number(item.endSec ?? startSec + 3), startSec + 0.3, safeMax, startSec + 3).toFixed(2)
    );

    const mode = item.mode === 'fullscreen' ? 'fullscreen' : 'overlay';
    const fitMode: TimelineMediaOverlayFit =
      item.fitMode === 'contain' ? 'contain' : 'cover';
    const framingMode: TimelineLayerFramingMode =
      item.framingMode === 'manual' ? 'manual' : 'center';
    const cropOffsetX = Number(clamp(Number(item.cropOffsetX ?? 0.5), 0, 1, 0.5).toFixed(3));
    const cropOffsetY = Number(clamp(Number(item.cropOffsetY ?? 0.5), 0, 1, 0.5).toFixed(3));

    out.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 64) : `mov-${crypto.randomUUID().slice(0, 8)}`,
      libraryItemId: typeof item.libraryItemId === 'string' ? item.libraryItemId.slice(0, 64) : undefined,
      kind,
      relativePath: cleanRel,
      originalFilename: String(item.originalFilename || path.basename(cleanRel)).slice(0, 140),
      startSec,
      endSec,
      mode,
      fitMode,
      framingMode,
      cropOffsetX,
      cropOffsetY,
      x: Number(clamp(Number(item.x ?? 0.56), 0, 0.92, 0.56).toFixed(3)),
      y: Number(clamp(Number(item.y ?? 0.08), 0, 0.92, 0.08).toFixed(3)),
      width: Number(clamp(Number(item.width ?? 0.36), 0.14, 1, 0.36).toFixed(3)),
      aspectRatio:
        item.aspectRatio && ALLOWED_RATIOS.has(item.aspectRatio)
          ? item.aspectRatio
          : 'original',
      borderRadius: Math.round(clamp(Number(item.borderRadius ?? 14), 0, 64, 14)),
      opacity: Number(clamp(Number(item.opacity ?? 1), 0.15, 1, 1).toFixed(2)),
      muted: item.muted !== false,
      volume: Number(clamp(Number(item.volume ?? 0.8), 0, 1, 0.8).toFixed(2)),
      loopVideo: item.loopVideo !== false,
      crop: sanitizeMediaCropRect(item.crop),
      srcWidth:
        typeof item.srcWidth === 'number' && Number.isFinite(item.srcWidth)
          ? item.srcWidth
          : undefined,
      srcHeight:
        typeof item.srcHeight === 'number' && Number.isFinite(item.srcHeight)
          ? item.srcHeight
          : undefined,
      durationSec:
        typeof item.durationSec === 'number' && Number.isFinite(item.durationSec)
          ? item.durationSec
          : undefined,
      sourceStartSec:
        typeof item.sourceStartSec === 'number' && Number.isFinite(item.sourceStartSec) && item.sourceStartSec >= 0
          ? Number(item.sourceStartSec.toFixed(2))
          : undefined,
      sourceEndSec:
        typeof item.sourceEndSec === 'number' &&
        Number.isFinite(item.sourceEndSec) &&
        item.sourceEndSec > (typeof item.sourceStartSec === 'number' && Number.isFinite(item.sourceStartSec) ? item.sourceStartSec : 0) + 0.1
          ? Number(item.sourceEndSec.toFixed(2))
          : undefined,
      hasAudio: typeof item.hasAudio === 'boolean' ? item.hasAudio : undefined,
      ...(item.flipX ? { flipX: true } : {}),
      ...(item.flipY ? { flipY: true } : {}),
    });
  }

  return out;
}

export function sanitizeAudioOverlays(
  rawList: unknown,
  projectId: string,
  maxTimelineSec: number
): TimelineAudioOverlayItem[] {
  if (!Array.isArray(rawList)) return [];
  const safeMax = Math.max(10, maxTimelineSec + 120);
  const out: TimelineAudioOverlayItem[] = [];

  for (const raw of rawList.slice(0, 30)) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Partial<TimelineAudioOverlayItem>;
    const cleanRel = sanitizeAllowedClipAssetPath(item.relativePath, projectId);
    if (!cleanRel) continue;

    const startSec = Number(clamp(Number(item.startSec ?? 0), 0, safeMax - 0.3, 0).toFixed(2));
    const endSec = Number(
      clamp(Number(item.endSec ?? startSec + 5), startSec + 0.3, safeMax, startSec + 5).toFixed(2)
    );

    out.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 64) : `aov-${crypto.randomUUID().slice(0, 8)}`,
      libraryItemId: typeof item.libraryItemId === 'string' ? item.libraryItemId.slice(0, 64) : undefined,
      relativePath: cleanRel,
      originalFilename: String(item.originalFilename || path.basename(cleanRel)).slice(0, 140),
      startSec,
      endSec,
      muted: Boolean(item.muted),
      volume: Number(clamp(Number(item.volume ?? 0.75), 0, 1, 0.75).toFixed(2)),
      durationSec:
        typeof item.durationSec === 'number' && Number.isFinite(item.durationSec)
          ? item.durationSec
          : undefined,
    });
  }

  return out;
}

function sanitizeSequenceItems(
  rawItems: unknown,
  projectId: string
): TimelineSequenceItem[] {
  if (!Array.isArray(rawItems)) return [];
  const out: TimelineSequenceItem[] = [];
  for (const raw of rawItems.slice(0, 10)) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Partial<TimelineSequenceItem>;
    const cleanRel = sanitizeAllowedClipAssetPath(item.relativePath, projectId);
    if (!cleanRel) continue;
    const kind = item.kind === 'video' ? 'video' : 'image';
    const durationSec = Number(
      clamp(Number(item.durationSec ?? (kind === 'image' ? 3 : 5)), 0.4, 120, 3).toFixed(2)
    );
    out.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 64) : `seq-${crypto.randomUUID().slice(0, 8)}`,
      libraryItemId: typeof item.libraryItemId === 'string' ? item.libraryItemId.slice(0, 64) : undefined,
      kind,
      relativePath: cleanRel,
      originalFilename: String(item.originalFilename || path.basename(cleanRel)).slice(0, 140),
      durationSec,
      sourceDurationSec:
        typeof item.sourceDurationSec === 'number' && Number.isFinite(item.sourceDurationSec)
          ? item.sourceDurationSec
          : undefined,
      fitMode: item.fitMode === 'contain' ? 'contain' : 'cover',
      framingMode: item.framingMode === 'manual' ? 'manual' : 'center',
      cropOffsetX: Number(clamp(Number(item.cropOffsetX ?? 0.5), 0, 1, 0.5).toFixed(3)),
      cropOffsetY: Number(clamp(Number(item.cropOffsetY ?? 0.5), 0, 1, 0.5).toFixed(3)),
      muted: Boolean(item.muted),
      volume: Number(clamp(Number(item.volume ?? 1), 0, 1, 1).toFixed(2)),
      crop: sanitizeMediaCropRect(item.crop),
      srcWidth:
        typeof item.srcWidth === 'number' && Number.isFinite(item.srcWidth)
          ? item.srcWidth
          : undefined,
      srcHeight:
        typeof item.srcHeight === 'number' && Number.isFinite(item.srcHeight)
          ? item.srcHeight
          : undefined,
      hasAudio: typeof item.hasAudio === 'boolean' ? item.hasAudio : undefined,
    });
  }
  return out;
}

export function sanitizeMediaSequence(
  rawSeq: unknown,
  projectId: string
): TimelineMediaSequenceConfig {
  if (!rawSeq || typeof rawSeq !== 'object') {
    return { before: [], after: [] };
  }
  const obj = rawSeq as Partial<TimelineMediaSequenceConfig>;
  return {
    before: sanitizeSequenceItems(obj.before, projectId),
    after: sanitizeSequenceItems(obj.after, projectId),
  };
}

export function sanitizeAudioMuteZones(
  rawList: unknown,
  maxTimelineSec = 36000
): TimelineAudioMuteZone[] {
  if (!Array.isArray(rawList)) return [];
  const safeMax = Math.max(1, clamp(Number(maxTimelineSec), 1, 36000, 36000));
  const out: TimelineAudioMuteZone[] = [];

  for (const raw of rawList.slice(0, 100)) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Partial<TimelineAudioMuteZone>;
    const rawStart = Number(item.startSec);
    const rawEnd = Number(item.endSec);
    if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd)) continue;

    const startSec = Number(clamp(rawStart, 0, Math.max(0, safeMax - 0.15), 0).toFixed(2));
    const endSec = Number(
      clamp(rawEnd, Math.min(safeMax, startSec + 0.15), safeMax, Math.min(safeMax, startSec + 1)).toFixed(2)
    );
    if (endSec <= startSec + 0.05) continue;

    const span = endSec - startSec;
    const mode = item.mode === 'muffle' ? 'muffle' : 'mute';
    const fadeSec = Number(clamp(Number(item.fadeSec ?? 0.2), 0, Math.min(1.5, span / 2), 0.2).toFixed(2));
    const muffleCutoffHz = Math.round(clamp(Number(item.muffleCutoffHz ?? 380), 150, 1400, 380));
    const attenuateVolume = Number(clamp(Number(item.attenuateVolume ?? 0.14), 0, 0.6, 0.14).toFixed(2));
    const cleanLabel =
      typeof item.label === 'string' && item.label.trim()
        ? item.label.trim().slice(0, 40)
        : undefined;

    out.push({
      id:
        typeof item.id === 'string' && item.id.trim()
          ? item.id.trim().slice(0, 64)
          : `mz-${crypto.randomUUID().slice(0, 8)}`,
      startSec,
      endSec,
      mode,
      fadeSec,
      muffleCutoffHz,
      attenuateVolume,
      ...(cleanLabel ? { label: cleanLabel } : {}),
    });
  }

  return out.sort((a, b) => a.startSec - b.startSec);
}

function buildAudioMuteZonesFilterChain(
  inLabel: string,
  outLabel: string,
  zones: TimelineAudioMuteZone[],
  totalDur: number
): string[] {
  const validZones = zones
    .map((z) => {
      const s = clamp(z.startSec, 0, Math.max(0.05, totalDur - 0.05), 0);
      const e = clamp(z.endSec, s + 0.05, totalDur, Math.min(totalDur, s + 0.5));
      const span = e - s;
      const fade = clamp(z.fadeSec ?? 0.2, 0, span / 2, 0);
      const targetGain = z.mode === 'mute' ? 0 : clamp(z.attenuateVolume ?? 0.14, 0, 0.6, 0.14);
      const cutoffHz = Math.round(clamp(z.muffleCutoffHz ?? 380, 150, 1400, 380));
      return { s, e, fade, targetGain, mode: z.mode, cutoffHz };
    })
    .filter((z) => z.e > z.s + 0.05);

  if (validZones.length === 0) return [];

  const chainFilters: string[] = [];

  // Group muffle zones by rounded cutoff frequency so each frequency adds one clean lowpass stage
  const muffleGroups = new Map<number, Array<{ s: number; e: number }>>();
  for (const z of validZones) {
    if (z.mode !== 'muffle') continue;
    const hz = Math.round(z.cutoffHz / 10) * 10;
    const list = muffleGroups.get(hz) ?? [];
    list.push({ s: z.s, e: z.e });
    muffleGroups.set(hz, list);
  }
  for (const [hz, intervals] of muffleGroups.entries()) {
    const enableExpr = intervals
      .map((iv) => `between(t,${iv.s.toFixed(3)},${iv.e.toFixed(3)})`)
      .join('+');
    chainFilters.push(`lowpass=f=${hz}:enable='${enableExpr}'`);
  }

  // Smooth volume envelope across all mute/muffle zones in batches of up to 8 zones
  const BATCH_SIZE = 8;
  for (let i = 0; i < validZones.length; i += BATCH_SIZE) {
    const batch = validZones.slice(i, i + BATCH_SIZE);
    const exprFactors = batch.map((z) => {
      const drop = (1 - z.targetGain).toFixed(3);
      const sStr = z.s.toFixed(3);
      const eStr = z.e.toFixed(3);
      if (z.fade <= 0.005) {
        return `(1-${drop}*between(t,${sStr},${eStr}))`;
      }
      const fStr = z.fade.toFixed(3);
      return `(1-${drop}*min(1,max(0,min((t-${sStr})/${fStr},(${eStr}-t)/${fStr}))))`;
    });
    chainFilters.push(`volume=volume='${exprFactors.join('*')}':eval=frame`);
  }

  return [`${inLabel}${chainFilters.join(',')}${outLabel}`];
}

export function clipHasTimelineMedia(clip: Clip): boolean {
  const overlays = clip.mediaOverlays?.length ?? 0;
  const audios = clip.audioOverlays?.length ?? 0;
  const before = clip.mediaSequence?.before?.length ?? 0;
  const after = clip.mediaSequence?.after?.length ?? 0;
  const muteZones = clip.audioMuteZones?.length ?? 0;
  return overlays > 0 || audios > 0 || before > 0 || after > 0 || muteZones > 0;
}

export interface FfmpegMediaOverlaysPlan {
  applied: boolean;
  inputArgs: string[];
  inputCount: number;
  filterChain: string[];
  outLabel: string;
  extraAudioFilterChain: string[];
  extraAudioLabels: string[];
}

export async function buildFfmpegMediaOverlaysPlan(params: {
  overlayItems: TimelineMediaOverlayItem[];
  projectId: string;
  cacheDir?: string;
  inVideoLabel: string;
  outVideoLabel: string;
  outW: number;
  outH: number;
  fps: number;
  totalDur: number;
  firstInputIndex: number;
  labelPrefix?: string;
}): Promise<FfmpegMediaOverlaysPlan> {
  const validItems = (params.overlayItems ?? []).filter((item) =>
    storage.fileExists(item.relativePath)
  );
  if (validItems.length === 0) {
    return {
      applied: false,
      inputArgs: [],
      inputCount: 0,
      filterChain: [],
      outLabel: params.inVideoLabel,
      extraAudioFilterChain: [],
      extraAudioLabels: [],
    };
  }

  const {
    projectId,
    inVideoLabel,
    outVideoLabel,
    outW,
    outH,
    fps,
    totalDur,
    firstInputIndex,
    labelPrefix = 'ov',
  } = params;

  const cacheDir =
    params.cacheDir ??
    storage.getFilePath(path.join('media_library', projectId || '_shared', '.cache'));

  const inputArgs: string[] = [];
  const filterChain: string[] = [];
  const extraAudioFilterChain: string[] = [];
  const extraAudioLabels: string[] = [];
  let nextInputIdx = firstInputIndex;
  let currentVLabel = inVideoLabel;

  for (let i = 0; i < validItems.length; i++) {
    const ov = validItems[i];
    const start = clamp(ov.startSec, 0, Math.max(0.1, totalDur - 0.3), 0);
    const end = clamp(ov.endSec, start + 0.3, totalDur, Math.min(totalDur, start + 3));
    const dur = Math.max(0.3, end - start);
    const abs = storage.getFilePath(ov.relativePath);
    const probe = await probeMediaLibraryAsset(abs, ov.kind).catch(() => ({
      width: ov.srcWidth,
      height: ov.srcHeight,
      durationSec: ov.durationSec,
      hasAudio: Boolean(ov.hasAudio),
    }));

    const ovIdx = nextInputIdx++;
    if (ov.kind === 'image') {
      inputArgs.push('-i', abs);
    } else {
      let effectiveOvAbs = abs;
      const srcDur = probe.durationSec ?? ov.durationSec ?? dur;
      const rawSrcStart = typeof ov.sourceStartSec === 'number' ? Math.max(0, ov.sourceStartSec) : 0;
      const rawSrcEnd =
        typeof ov.sourceEndSec === 'number' && ov.sourceEndSec > rawSrcStart + 0.15
          ? Math.min(srcDur, ov.sourceEndSec)
          : srcDur;
      const needsSubSlice = rawSrcStart > 0.05 || rawSrcEnd < srcDur - 0.15;
      if (needsSubSlice) {
        const subSpan = Math.max(0.3, rawSrcEnd - rawSrcStart);
        await fs.promises.mkdir(cacheDir, { recursive: true });
        const hash = crypto
          .createHash('sha1')
          .update(`${abs}|${rawSrcStart.toFixed(2)}|${subSpan.toFixed(2)}`)
          .digest('hex')
          .slice(0, 14);
        const slicePath = path.join(cacheDir, `ov-slice-${hash}.mp4`);
        const cachedOk =
          fs.existsSync(slicePath) &&
          (await fs.promises.stat(slicePath).then((s) => s.size > 512).catch(() => false));
        if (!cachedOk) {
          const tmpSlice = `${slicePath}.tmp.mp4`;
          const sliceArgs = [
            '-y',
            '-ss',
            rawSrcStart.toFixed(3),
            '-t',
            subSpan.toFixed(3),
            '-i',
            abs,
            '-c:v',
            'libx264',
            '-preset',
            'veryfast',
            '-crf',
            '20',
            '-pix_fmt',
            'yuv420p',
            ...(probe.hasAudio ? ['-c:a', 'aac', '-b:a', '128k'] : ['-an']),
            tmpSlice,
          ];
          await execFileAsync(FFMPEG_PATH, sliceArgs, { maxBuffer: 20 * 1024 * 1024 });
          await fs.promises.rename(tmpSlice, slicePath);
        }
        effectiveOvAbs = slicePath;
      }
      if (ov.loopVideo !== false) {
        inputArgs.push('-stream_loop', '-1');
      }
      inputArgs.push('-t', dur.toFixed(3), '-i', effectiveOvAbs);
    }

    const isLast = i === validItems.length - 1;
    const nextVLabel = isLast ? outVideoLabel : `[v_${labelPrefix}_${i}]`;
    const rawOvW = probe.width ?? ov.srcWidth;
    const rawOvH = probe.height ?? ov.srcHeight;
    const ovCropPrefix = buildTimelineAssetCropFilterPrefix(ov.crop, rawOvW, rawOvH);
    const effOvW = rawOvW && ov.crop ? Math.max(16, Math.round(rawOvW * ov.crop.width)) : rawOvW;
    const effOvH = rawOvH && ov.crop ? Math.max(16, Math.round(rawOvH * ov.crop.height)) : rawOvH;

    const ovTrimPrefix =
      ov.kind === 'image' ? '' : `trim=duration=${dur.toFixed(3)},setpts=PTS-STARTPTS,`;
    const ovImageLoop =
      ov.kind === 'image'
        ? `,loop=loop=-1:size=1:start=0,fps=${fps},trim=duration=${dur.toFixed(3)}`
        : '';

    const ovFlipList = [ov.flipX ? 'hflip' : '', ov.flipY ? 'vflip' : ''].filter(Boolean);
    const ovFlipPrefix = ovFlipList.length ? `${ovFlipList.join(',')},` : '';

    if (ov.mode === 'fullscreen') {
      const scaledLabel = `[${labelPrefix}_fs_${i}]`;
      if (ov.fitMode === 'contain') {
        filterChain.push(
          `[${ovIdx}:v]${ovTrimPrefix}${ovCropPrefix}${ovFlipPrefix}split=2[${labelPrefix}_bg_${i}][${labelPrefix}_fg_${i}]`,
          `[${labelPrefix}_bg_${i}]scale=${outW}:${outH}:force_original_aspect_ratio=increase:flags=lanczos,crop=${outW}:${outH},gblur=sigma=24,eq=brightness=-0.16,setsar=1[${labelPrefix}_bgs_${i}]`,
          `[${labelPrefix}_fg_${i}]scale=${outW}:${outH}:force_original_aspect_ratio=decrease:flags=lanczos,setsar=1[${labelPrefix}_fgs_${i}]`,
          `[${labelPrefix}_bgs_${i}][${labelPrefix}_fgs_${i}]overlay=(W-w)/2:(H-h)/2,format=rgba${ovImageLoop},setpts=PTS-STARTPTS+${start.toFixed(3)}/TB${scaledLabel}`
        );
      } else {
        const fsCoverCrop = buildCoverCropFilter(
          outW,
          outH,
          ov.framingMode,
          ov.cropOffsetX,
          ov.cropOffsetY
        );
        filterChain.push(
          `[${ovIdx}:v]${ovTrimPrefix}${ovCropPrefix}${ovFlipPrefix}scale=${outW}:${outH}:force_original_aspect_ratio=increase:flags=lanczos,${fsCoverCrop},setsar=1,format=rgba${ovImageLoop},setpts=PTS-STARTPTS+${start.toFixed(3)}/TB${scaledLabel}`
        );
      }
      filterChain.push(
        `${currentVLabel}${scaledLabel}overlay=x=0:y=0:enable='between(t,${start.toFixed(3)},${end.toFixed(3)})':eof_action=pass,format=yuv420p,setsar=1${nextVLabel}`
      );
    } else {
      const dims = resolvePipRenderPixels({
        pip: {
          enabled: true,
          x: ov.x,
          y: ov.y,
          width: clamp(ov.width, 0.14, 0.96, 0.36),
          aspectRatio: ov.aspectRatio,
          borderRadius: ov.borderRadius,
          borderWidth: 0,
          borderColor: '#FFFFFF',
          opacity: ov.opacity,
          loopVideo: ov.loopVideo,
          muted: ov.muted,
          volume: ov.volume,
          animationEnabled: false,
          cycleDurationSec: 10,
          topY: ov.y,
          bottomY: ov.y,
          srcWidth: effOvW,
          srcHeight: effOvH,
        },
        outW,
        outH,
        pipSrcW: effOvW,
        pipSrcH: effOvH,
      });

      const { maskPngPath } = await ensurePipOverlayPngAssets({
        cacheDir,
        width: dims.pipW,
        height: dims.pipH,
        radiusPx: dims.radiusPx,
        borderPx: 0,
        borderColor: '#FFFFFF',
        opacity: ov.opacity,
      });

      const scaledBase = `[${labelPrefix}_win_${i}]`;
      if (ov.fitMode === 'contain') {
        filterChain.push(
          `[${ovIdx}:v]${ovTrimPrefix}${ovCropPrefix}${ovFlipPrefix}scale=${dims.pipW}:${dims.pipH}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${dims.pipW}:${dims.pipH}:(ow-iw)/2:(oh-ih)/2:black@0,setsar=1,format=rgba${scaledBase}`
        );
      } else {
        const winCoverCrop = buildCoverCropFilter(
          dims.pipW,
          dims.pipH,
          ov.framingMode,
          ov.cropOffsetX,
          ov.cropOffsetY
        );
        filterChain.push(
          `[${ovIdx}:v]${ovTrimPrefix}${ovCropPrefix}${ovFlipPrefix}scale=${dims.pipW}:${dims.pipH}:force_original_aspect_ratio=increase:flags=lanczos,${winCoverCrop},setsar=1,format=rgba${scaledBase}`
        );
      }

      let readyOvLabel = scaledBase;
      if (maskPngPath) {
        const maskIdx = nextInputIdx++;
        inputArgs.push('-i', maskPngPath);
        const maskLbl = `[${labelPrefix}_mask_${i}]`;
        const maskedLbl = `[${labelPrefix}_masked_${i}]`;
        filterChain.push(`[${maskIdx}:v]format=gray${maskLbl}`);
        filterChain.push(`${readyOvLabel}${maskLbl}alphamerge${maskedLbl}`);
        readyOvLabel = maskedLbl;
      }

      const shiftedLbl = `[${labelPrefix}_shift_${i}]`;
      const shiftFilters = [
        ov.kind === 'image'
          ? `loop=loop=-1:size=1:start=0,fps=${fps},trim=duration=${dur.toFixed(3)}`
          : '',
        `setpts=PTS-STARTPTS+${start.toFixed(3)}/TB`,
      ]
        .filter(Boolean)
        .join(',');
      filterChain.push(`${readyOvLabel}${shiftFilters}${shiftedLbl}`);
      filterChain.push(
        `${currentVLabel}${shiftedLbl}overlay=x=${dims.xPx}:y=${dims.yPx}:enable='between(t,${start.toFixed(3)},${end.toFixed(3)})':eof_action=pass,format=yuv420p,setsar=1${nextVLabel}`
      );
    }

    currentVLabel = nextVLabel;

    if (ov.kind === 'video' && !ov.muted && probe.hasAudio) {
      const vol = clamp(ov.volume, 0, 1, 0.8).toFixed(2);
      const delayMs = Math.max(0, Math.round(start * 1000));
      const aLbl = `[a_${labelPrefix}_${i}]`;
      extraAudioFilterChain.push(
        `[${ovIdx}:a]atrim=duration=${dur.toFixed(3)},asetpts=PTS-STARTPTS,aresample=44100,aformat=channel_layouts=stereo,volume=${vol},adelay=${delayMs}|${delayMs}${aLbl}`
      );
      extraAudioLabels.push(aLbl);
    }
  }

  return {
    applied: true,
    inputArgs,
    inputCount: nextInputIdx - firstInputIndex,
    filterChain,
    outLabel: currentVLabel,
    extraAudioFilterChain,
    extraAudioLabels,
  };
}

export async function applyTimelineMediaComposition(params: {
  clip: Clip;
  mainClipAbsPath: string;
  outClipAbsPath: string;
  skipMediaOverlays?: boolean;
  deferredPip?: {
    pip: PipOverlayConfig;
    pipVideoAbsPath: string;
    cacheDir?: string;
    srcWidth?: number;
    srcHeight?: number;
    hasAudio?: boolean;
  };
  onProgress?: (ratio: number) => void;
  signal?: AbortSignal;
}): Promise<void> {
  const { clip, mainClipAbsPath, outClipAbsPath, onProgress, signal } = params;
  if (signal?.aborted) {
    throw new ExportCancelledError();
  }

  const beforeItems = (clip.mediaSequence?.before ?? []).filter((item) =>
    storage.fileExists(item.relativePath)
  );
  const afterItems = (clip.mediaSequence?.after ?? []).filter((item) =>
    storage.fileExists(item.relativePath)
  );
  const overlayItems = params.skipMediaOverlays
    ? []
    : (clip.mediaOverlays ?? []).filter((item) => storage.fileExists(item.relativePath));
  const audioItems = (clip.audioOverlays ?? []).filter((item) =>
    storage.fileExists(item.relativePath)
  );
  const muteZones = sanitizeAudioMuteZones(clip.audioMuteZones);

  const hasDeferredPip = Boolean(
    params.deferredPip?.pip?.enabled && fs.existsSync(params.deferredPip.pipVideoAbsPath)
  );

  const hasVideoComposition =
    beforeItems.length > 0 ||
    afterItems.length > 0 ||
    overlayItems.length > 0 ||
    hasDeferredPip;

  if (!hasVideoComposition && audioItems.length === 0 && muteZones.length === 0) {
    return;
  }

  const mainProbe = await probeMediaLibraryAsset(mainClipAbsPath, 'video');
  const outW = Math.max(240, (mainProbe.width ?? 1080) - ((mainProbe.width ?? 1080) % 2));
  const outH = Math.max(240, (mainProbe.height ?? 1920) - ((mainProbe.height ?? 1920) % 2));
  const fps = Math.max(24, Math.min(60, Math.round(mainProbe.fps ?? 30)));
  const mainDur = Math.max(0.3, mainProbe.durationSec ?? 5);

  const deferredPipProbe =
    hasDeferredPip && params.deferredPip
      ? await probeMediaLibraryAsset(params.deferredPip.pipVideoAbsPath, 'video').catch(
          () => undefined
        )
      : undefined;
  const hasDeferredPipAudio = Boolean(
    hasDeferredPip &&
      params.deferredPip &&
      !params.deferredPip.pip.muted &&
      (params.deferredPip.hasAudio ??
        params.deferredPip.pip.hasAudio ??
        deferredPipProbe?.hasAudio)
  );

  const beforeDur = beforeItems.reduce((sum, item) => sum + item.durationSec, 0);
  const afterDur = afterItems.reduce((sum, item) => sum + item.durationSec, 0);
  const totalDur = beforeDur + mainDur + afterDur;

  const hasSequence = beforeItems.length > 0 || afterItems.length > 0;
  const hasAnyVideoOverlayAudio = overlayItems.some(
    (ov) => ov.kind === 'video' && !ov.muted && ov.hasAudio
  );
  const hasAnySequenceAudio = [...beforeItems, ...afterItems].some(
    (seq) => seq.kind === 'video' && !seq.muted && seq.hasAudio
  );
  const hasAnyAudio =
    mainProbe.hasAudio ||
    hasAnySequenceAudio ||
    hasAnyVideoOverlayAudio ||
    hasDeferredPipAudio ||
    audioItems.some((ao) => !ao.muted);

  if (!hasVideoComposition && (!hasAnyAudio || (audioItems.every((ao) => ao.muted) && !mainProbe.hasAudio))) {
    return;
  }

  const inputArgs: string[] = ['-y'];
  const filters: string[] = [];
  let nextInputIdx = 0;

  const mainIdx = nextInputIdx++;
  inputArgs.push('-i', mainClipAbsPath);

  const buildSequenceSegment = async (
    item: TimelineSequenceItem,
    tag: string
  ): Promise<{ vLabel: string; aLabel: string }> => {
    const abs = storage.getFilePath(item.relativePath);
    const probe = await probeMediaLibraryAsset(abs, item.kind).catch(() => ({
      durationSec: item.sourceDurationSec,
      width: item.srcWidth,
      height: item.srcHeight,
      hasAudio: Boolean(item.hasAudio),
    }));
    const dur = Math.max(0.4, item.durationSec);
    const idx = nextInputIdx++;

    if (item.kind === 'image') {
      inputArgs.push('-i', abs);
    } else {
      const srcDur = probe.durationSec ?? item.sourceDurationSec ?? dur;
      if (dur > srcDur + 0.05) {
        inputArgs.push('-stream_loop', '-1');
      }
      inputArgs.push('-t', dur.toFixed(3), '-i', abs);
    }

    const vLabel = `[v_${tag}]`;
    const aLabel = `[a_${tag}]`;
    const seqCropPrefix = buildTimelineAssetCropFilterPrefix(
      item.crop,
      probe.width ?? item.srcWidth,
      probe.height ?? item.srcHeight
    );
    const seqTrimPrefix =
      item.kind === 'image' ? '' : `trim=duration=${dur.toFixed(3)},setpts=PTS-STARTPTS,`;
    const seqImageLoopSuffix =
      item.kind === 'image'
        ? `,loop=loop=-1:size=1:start=0,fps=${fps},trim=duration=${dur.toFixed(3)},setpts=PTS-STARTPTS`
        : `,fps=${fps}`;

    if (item.fitMode === 'contain') {
      filters.push(
        `[${idx}:v]${seqTrimPrefix}${seqCropPrefix}split=2[bg_${tag}][fg_${tag}]`,
        `[bg_${tag}]scale=${outW}:${outH}:force_original_aspect_ratio=increase:flags=lanczos,crop=${outW}:${outH},gblur=sigma=24,eq=brightness=-0.16,setsar=1[bgs_${tag}]`,
        `[fg_${tag}]scale=${outW}:${outH}:force_original_aspect_ratio=decrease:flags=lanczos,setsar=1[fgs_${tag}]`,
        `[bgs_${tag}][fgs_${tag}]overlay=(W-w)/2:(H-h)/2,format=yuv420p,setsar=1${seqImageLoopSuffix}${vLabel}`
      );
    } else {
      const seqCoverCrop = buildCoverCropFilter(
        outW,
        outH,
        item.framingMode,
        item.cropOffsetX,
        item.cropOffsetY
      );
      filters.push(
        `[${idx}:v]${seqTrimPrefix}${seqCropPrefix}scale=${outW}:${outH}:force_original_aspect_ratio=increase:flags=lanczos,${seqCoverCrop},format=yuv420p,setsar=1${seqImageLoopSuffix}${vLabel}`
      );
    }

    if (hasAnyAudio) {
      if (item.kind === 'video' && !item.muted && probe.hasAudio) {
        const vol = clamp(item.volume, 0, 1, 1).toFixed(2);
        filters.push(
          `[${idx}:a]atrim=duration=${dur.toFixed(3)},asetpts=PTS-STARTPTS,aresample=44100,aformat=channel_layouts=stereo,volume=${vol}${aLabel}`
        );
      } else {
        const nullIdx = nextInputIdx++;
        inputArgs.push(
          '-f',
          'lavfi',
          '-i',
          `anullsrc=r=44100:cl=stereo:d=${dur.toFixed(3)}`
        );
        filters.push(`[${nullIdx}:a]asetpts=PTS-STARTPTS${aLabel}`);
      }
    }

    return { vLabel, aLabel };
  };

  let currentVLabel = `[${mainIdx}:v]`;
  let currentALabel = mainProbe.hasAudio ? `[${mainIdx}:a]` : '';

  if (hasSequence) {
    const seqParts: Array<{ vLabel: string; aLabel: string }> = [];

    for (let i = 0; i < beforeItems.length; i++) {
      seqParts.push(await buildSequenceSegment(beforeItems[i], `b${i}`));
    }

    const mainV = '[v_seq_main]';
    filters.push(`[${mainIdx}:v]fps=${fps},format=yuv420p,setsar=1${mainV}`);
    let mainA = '[a_seq_main]';
    if (hasAnyAudio) {
      if (mainProbe.hasAudio) {
        filters.push(
          `[${mainIdx}:a]aresample=44100,aformat=channel_layouts=stereo,asetpts=PTS-STARTPTS${mainA}`
        );
      } else {
        const nullIdx = nextInputIdx++;
        inputArgs.push(
          '-f',
          'lavfi',
          '-i',
          `anullsrc=r=44100:cl=stereo:d=${mainDur.toFixed(3)}`
        );
        filters.push(`[${nullIdx}:a]asetpts=PTS-STARTPTS${mainA}`);
      }
    }
    seqParts.push({ vLabel: mainV, aLabel: mainA });

    for (let i = 0; i < afterItems.length; i++) {
      seqParts.push(await buildSequenceSegment(afterItems[i], `a${i}`));
    }

    if (hasAnyAudio) {
      const concatInputs = seqParts.map((p) => `${p.vLabel}${p.aLabel}`).join('');
      filters.push(`${concatInputs}concat=n=${seqParts.length}:v=1:a=1[v_seq_out][a_seq_out]`);
      currentVLabel = '[v_seq_out]';
      currentALabel = '[a_seq_out]';
    } else {
      const concatInputs = seqParts.map((p) => p.vLabel).join('');
      filters.push(`${concatInputs}concat=n=${seqParts.length}:v=1:a=0[v_seq_out]`);
      currentVLabel = '[v_seq_out]';
    }
  } else {
    if (hasVideoComposition) {
      filters.push(`[${mainIdx}:v]format=yuv420p,setsar=1[v_main_norm]`);
      currentVLabel = '[v_main_norm]';
    }
    if (hasAnyAudio) {
      if (mainProbe.hasAudio) {
        filters.push(
          `[${mainIdx}:a]aresample=44100,aformat=channel_layouts=stereo,asetpts=PTS-STARTPTS[a_main_norm]`
        );
      } else {
        const nullIdx = nextInputIdx++;
        inputArgs.push(
          '-f',
          'lavfi',
          '-i',
          `anullsrc=r=44100:cl=stereo:d=${mainDur.toFixed(3)}`
        );
        filters.push(`[${nullIdx}:a]asetpts=PTS-STARTPTS[a_main_norm]`);
      }
      currentALabel = '[a_main_norm]';
    }
  }

  const extraAudioLabels: string[] = [];
  const cacheDir = storage.getFilePath(path.join('media_library', clip.projectId, '.cache'));

  const ovPlan = await buildFfmpegMediaOverlaysPlan({
    overlayItems,
    projectId: clip.projectId,
    cacheDir,
    inVideoLabel: currentVLabel,
    outVideoLabel: '[v_overlays_done]',
    outW,
    outH,
    fps,
    totalDur,
    firstInputIndex: nextInputIdx,
    labelPrefix: 'ov',
  });
  nextInputIdx += ovPlan.inputCount;
  inputArgs.push(...ovPlan.inputArgs);
  filters.push(...ovPlan.filterChain);
  currentVLabel = ovPlan.outLabel;
  filters.push(...ovPlan.extraAudioFilterChain);
  extraAudioLabels.push(...ovPlan.extraAudioLabels);

  const deferredCleanupPaths: string[] = [];
  if (hasDeferredPip && params.deferredPip) {
    const dp = params.deferredPip;
    const deferredPipPlan = await buildFfmpegPipOverlayPlan({
      pip: dp.pip,
      pipVideoAbsPath: dp.pipVideoAbsPath,
      pipSrcWidth: dp.srcWidth ?? deferredPipProbe?.width ?? dp.pip.srcWidth,
      pipSrcHeight: dp.srcHeight ?? deferredPipProbe?.height ?? dp.pip.srcHeight,
      pipHasAudio: dp.hasAudio ?? deferredPipProbe?.hasAudio ?? dp.pip.hasAudio,
      cacheDir:
        dp.cacheDir ??
        storage.getFilePath(path.join('pip_assets', clip.projectId, '.cache')),
      inVideoLabel: currentVLabel,
      outVideoLabel: '[v_deferred_pip]',
      outWidth: outW,
      outHeight: outH,
      clipDurationSec: mainDur,
      timelineOffsetSec: beforeDur,
      constrainToMainWindow: hasSequence,
      firstInputIndex: nextInputIdx,
      fps,
    });
    nextInputIdx += deferredPipPlan.inputCount;
    inputArgs.push(...deferredPipPlan.inputArgs);
    filters.push(...deferredPipPlan.filterChain);
    currentVLabel = deferredPipPlan.outLabel;
    deferredCleanupPaths.push(...(deferredPipPlan.cleanupPaths ?? []));

    if (
      deferredPipPlan.applied &&
      !dp.pip.muted &&
      deferredPipPlan.pipHasAudio &&
      deferredPipPlan.pipAudioInputIndex !== undefined
    ) {
      const vol = clamp(dp.pip.volume ?? 0.8, 0, 1, 0.8).toFixed(2);
      const cleanVisWindows = sanitizePipVisibilityWindows(dp.pip.visibilityWindows, mainDur);
      const visDelaySec =
        dp.pip.visibilityWindowEnabled &&
        dp.pip.visibilitySyncMode === 'from_window_start' &&
        cleanVisWindows.length > 0
          ? cleanVisWindows[0].startSec
          : 0;
      const syncDelayChain =
        visDelaySec > 0.05
          ? `adelay=${Math.round(visDelaySec * 1000)}|${Math.round(visDelaySec * 1000)},`
          : '';
      const seqOffsetChain =
        beforeDur > 0.005
          ? `,adelay=${Math.round(beforeDur * 1000)}|${Math.round(beforeDur * 1000)}`
          : '';
      const visEnableExpr = buildPipVisibilityEnableExpr(dp.pip, mainDur, beforeDur);
      const audioGateChain =
        visEnableExpr !== undefined
          ? visEnableExpr === '0'
            ? ',volume=0'
            : `,volume=0:enable='not(${visEnableExpr})'`
          : '';
      const aPipLbl = '[a_deferred_pip]';
      filters.push(
        `[${deferredPipPlan.pipAudioInputIndex}:a]${syncDelayChain}atrim=duration=${mainDur.toFixed(3)},asetpts=PTS-STARTPTS${seqOffsetChain},aresample=44100,aformat=channel_layouts=stereo,volume=${vol}${audioGateChain}${aPipLbl}`
      );
      extraAudioLabels.push(aPipLbl);
    }
  }

  for (let i = 0; i < audioItems.length; i++) {
    const ao = audioItems[i];
    if (ao.muted) continue;
    const start = clamp(ao.startSec, 0, Math.max(0.1, totalDur - 0.3), 0);
    const end = clamp(ao.endSec, start + 0.3, totalDur, Math.min(totalDur, start + 5));
    const dur = Math.max(0.3, end - start);
    const abs = storage.getFilePath(ao.relativePath);
    const aIdx = nextInputIdx++;
    inputArgs.push('-stream_loop', '-1', '-t', dur.toFixed(3), '-i', abs);
    const vol = clamp(ao.volume, 0, 1, 0.75).toFixed(2);
    const delayMs = Math.max(0, Math.round(start * 1000));
    const aLbl = `[a_ext_${i}]`;
    filters.push(
      `[${aIdx}:a]atrim=duration=${dur.toFixed(3)},asetpts=PTS-STARTPTS,aresample=44100,aformat=channel_layouts=stereo,volume=${vol},adelay=${delayMs}|${delayMs}${aLbl}`
    );
    extraAudioLabels.push(aLbl);
  }

  let finalAudioMapArgs: string[] = ['-an'];
  if (hasAnyAudio && currentALabel) {
    if (muteZones.length > 0) {
      const muteChain = buildAudioMuteZonesFilterChain(
        currentALabel,
        '[a_mute_zones]',
        muteZones,
        totalDur
      );
      if (muteChain.length > 0) {
        filters.push(...muteChain);
        currentALabel = '[a_mute_zones]';
      }
    }

    if (extraAudioLabels.length > 0) {
      const allAudio = [currentALabel, ...extraAudioLabels].join('');
      filters.push(
        `${allAudio}amix=inputs=${1 + extraAudioLabels.length}:duration=first:normalize=0[a_final_comp]`
      );
      finalAudioMapArgs = ['-map', '[a_final_comp]', '-c:a', 'aac', '-b:a', '128k', '-shortest'];
    } else {
      finalAudioMapArgs = ['-map', currentALabel, '-c:a', 'aac', '-b:a', '128k', '-shortest'];
    }
  }

  const tmpOutPath = `${outClipAbsPath}.tmpmix.mp4`;
  const videoCodecArgs = hasVideoComposition
    ? [
        '-map',
        currentVLabel,
        ...finalAudioMapArgs,
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '22',
        '-pix_fmt',
        'yuv420p',
      ]
    : ['-map', `${mainIdx}:v`, ...finalAudioMapArgs, '-c:v', 'copy'];

  const args = [
    ...inputArgs,
    ...(filters.length > 0 ? ['-filter_complex', filters.join(';')] : []),
    ...videoCodecArgs,
    '-movflags',
    '+faststart',
    tmpOutPath,
  ];

  try {
    await execFfmpegWithProgress(args, {
      durationSec: totalDur,
      onProgress,
      signal,
    });
    if (signal?.aborted) {
      throw new ExportCancelledError();
    }
    await fs.promises.rename(tmpOutPath, outClipAbsPath);
  } finally {
    await fs.promises.unlink(tmpOutPath).catch(() => undefined);
    for (const cp of deferredCleanupPaths) {
      await fs.promises.rm(cp, { force: true }).catch(() => undefined);
    }
  }
}
