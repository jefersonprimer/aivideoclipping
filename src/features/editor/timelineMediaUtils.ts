import type React from 'react';
import type {
  AspectRatio,
  BorderImageTransform,
  FramingMode,
  MediaCropRect,
  MediaLibraryItem,
  PipOverlayAspectRatio,
  TimelineAudioOverlayItem,
  TimelineMainBackgroundConfig,
  TimelineMainTransformConfig,
  TimelineMediaOverlayFit,
  TimelineMediaOverlayItem,
  TimelineMediaOverlayMode,
  TimelineMediaSequenceConfig,
  TimelineSequenceItem,
} from '../../types/studio';
import {
  getCanvasAspectNumeric,
  getPipAspectNumeric,
  normalizePipHexColor,
  sanitizeClientBorderImageTransform,
} from './pipOverlayUtils';
import { sanitizeMainTimeSegments } from '../../lib/mainTransformTimeline';

export const MEDIA_DND_MIME = 'application/x-clipper-media';

function clamp(value: number, min: number, max: number, fallback: number): number {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

export function createEmptyMediaSequence(): TimelineMediaSequenceConfig {
  return { before: [], after: [] };
}

export function sanitizeClientMediaSequence(
  seq?: Partial<TimelineMediaSequenceConfig> | null
): TimelineMediaSequenceConfig {
  return {
    before: Array.isArray(seq?.before) ? seq.before : [],
    after: Array.isArray(seq?.after) ? seq.after : [],
  };
}

export interface ComposedSequenceSegment {
  kind: 'before' | 'after';
  item: TimelineSequenceItem;
  index: number;
  startSec: number;
  endSec: number;
  durationSec: number;
}

export interface ComposedTimelineMetrics {
  beforeDuration: number;
  mainDuration: number;
  afterDuration: number;
  totalDuration: number;
  mainStartSec: number;
  mainEndSec: number;
  beforeSegments: ComposedSequenceSegment[];
  afterSegments: ComposedSequenceSegment[];
}

export function computeComposedTimelineMetrics(
  mainDurationSec: number,
  mediaSequence?: TimelineMediaSequenceConfig | null
): ComposedTimelineMetrics {
  const safeMain = Math.max(0.5, mainDurationSec);
  const beforeList = mediaSequence?.before ?? [];
  const afterList = mediaSequence?.after ?? [];

  let cursor = 0;
  const beforeSegments: ComposedSequenceSegment[] = [];
  beforeList.forEach((item, index) => {
    const dur = Math.max(0.4, Number(item.durationSec) || 3);
    const seg: ComposedSequenceSegment = {
      kind: 'before',
      item,
      index,
      startSec: cursor,
      endSec: cursor + dur,
      durationSec: dur,
    };
    beforeSegments.push(seg);
    cursor += dur;
  });

  const beforeDuration = cursor;
  const mainStartSec = beforeDuration;
  const mainEndSec = mainStartSec + safeMain;
  cursor = mainEndSec;

  const afterSegments: ComposedSequenceSegment[] = [];
  afterList.forEach((item, index) => {
    const dur = Math.max(0.4, Number(item.durationSec) || 3);
    const seg: ComposedSequenceSegment = {
      kind: 'after',
      item,
      index,
      startSec: cursor,
      endSec: cursor + dur,
      durationSec: dur,
    };
    afterSegments.push(seg);
    cursor += dur;
  });

  const totalDuration = Math.max(safeMain, cursor);
  const afterDuration = Math.max(0, totalDuration - mainEndSec);

  return {
    beforeDuration,
    mainDuration: safeMain,
    afterDuration,
    totalDuration,
    mainStartSec,
    mainEndSec,
    beforeSegments,
    afterSegments,
  };
}

export type ResolvedComposedSegment =
  | {
      kind: 'before' | 'after';
      item: TimelineSequenceItem;
      index: number;
      segmentStartSec: number;
      segmentEndSec: number;
      localTimeSec: number;
    }
  | {
      kind: 'main';
      segmentStartSec: number;
      segmentEndSec: number;
      localTimeSec: number;
      absSourceTimeSec: number;
    };

export function resolveComposedPlaybackSegment(
  composedTimeSec: number,
  clipStartTime: number,
  metrics: ComposedTimelineMetrics
): ResolvedComposedSegment {
  const t = Math.max(0, Math.min(metrics.totalDuration, composedTimeSec));

  for (const seg of metrics.beforeSegments) {
    if (t < seg.endSec - 0.0005) {
      return {
        kind: 'before',
        item: seg.item,
        index: seg.index,
        segmentStartSec: seg.startSec,
        segmentEndSec: seg.endSec,
        localTimeSec: Math.max(0, t - seg.startSec),
      };
    }
  }

  if (t < metrics.mainEndSec - 0.0005 || metrics.afterSegments.length === 0) {
    const local = Math.max(0, Math.min(metrics.mainDuration, t - metrics.mainStartSec));
    return {
      kind: 'main',
      segmentStartSec: metrics.mainStartSec,
      segmentEndSec: metrics.mainEndSec,
      localTimeSec: local,
      absSourceTimeSec: clipStartTime + local,
    };
  }

  for (let i = 0; i < metrics.afterSegments.length; i++) {
    const seg = metrics.afterSegments[i];
    if (t < seg.endSec - 0.0005 || i === metrics.afterSegments.length - 1) {
      return {
        kind: 'after',
        item: seg.item,
        index: seg.index,
        segmentStartSec: seg.startSec,
        segmentEndSec: seg.endSec,
        localTimeSec: Math.max(0, Math.min(seg.durationSec, t - seg.startSec)),
      };
    }
  }

  return {
    kind: 'main',
    segmentStartSec: metrics.mainStartSec,
    segmentEndSec: metrics.mainEndSec,
    localTimeSec: 0,
    absSourceTimeSec: clipStartTime,
  };
}

export interface ComputedTimelineOverlayLayout {
  widthNorm: number;
  heightNorm: number;
  maxX: number;
  maxY: number;
  clampedX: number;
  clampedY: number;
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
}

export function isFullFrameCrop(crop?: Partial<MediaCropRect> | null): boolean {
  if (!crop) return true;
  const x = Number(crop.x ?? 0);
  const y = Number(crop.y ?? 0);
  const w = Number(crop.width ?? 1);
  const h = Number(crop.height ?? 1);
  return x <= 0.002 && y <= 0.002 && w >= 0.996 && h >= 0.996;
}

export function sanitizeClientMediaCropRect(
  crop?: Partial<MediaCropRect> | null
): MediaCropRect | undefined {
  if (!crop) return undefined;
  const x = Number(clamp(Number(crop.x ?? 0), 0, 0.95, 0).toFixed(4));
  const y = Number(clamp(Number(crop.y ?? 0), 0, 0.95, 0).toFixed(4));
  const width = Number(
    clamp(Number(crop.width ?? 1), 0.05, Math.max(0.05, 1 - x), 1).toFixed(4)
  );
  const height = Number(
    clamp(Number(crop.height ?? 1), 0.05, Math.max(0.05, 1 - y), 1).toFixed(4)
  );
  if (isFullFrameCrop({ x, y, width, height })) return undefined;
  return {
    x,
    y,
    width,
    height,
    ...(crop.aspectPreset ? { aspectPreset: crop.aspectPreset } : {}),
    ...(crop.fitMode ? { fitMode: crop.fitMode } : {}),
  };
}

export function getCroppedMediaAspect(
  srcWidth?: number,
  srcHeight?: number,
  crop?: MediaCropRect | null
): number {
  const safeW = srcWidth && srcWidth > 0 ? srcWidth : 16;
  const safeH = srcHeight && srcHeight > 0 ? srcHeight : 9;
  const cropW = crop ? clamp(crop.width, 0.05, 1, 1) : 1;
  const cropH = crop ? clamp(crop.height, 0.05, 1, 1) : 1;
  return Math.max(0.15, (safeW * cropW) / Math.max(0.01, safeH * cropH));
}

export function computeCroppedInnerElementStyle(
  crop?: MediaCropRect | null
): React.CSSProperties | undefined {
  if (!crop || isFullFrameCrop(crop)) return undefined;
  const w = clamp(crop.width, 0.05, 1, 1);
  const h = clamp(crop.height, 0.05, 1, 1);
  const x = clamp(crop.x, 0, 0.95, 0);
  const y = clamp(crop.y, 0, 0.95, 0);
  return {
    position: 'absolute',
    top: 0,
    left: 0,
    maxWidth: 'none',
    maxHeight: 'none',
    width: `${(1 / w) * 100}%`,
    height: `${(1 / h) * 100}%`,
    objectFit: 'fill',
    transform: `translate3d(${-x * 100}%, ${-y * 100}%, 0)`,
  };
}

export function computeCroppedViewportBoxStyle(params: {
  containerAspect: number;
  croppedSourceAspect: number;
  fitMode: TimelineMediaOverlayFit;
}): React.CSSProperties {
  const { containerAspect, croppedSourceAspect, fitMode } = params;
  const c = Math.max(0.15, containerAspect);
  const s = Math.max(0.15, croppedSourceAspect);

  if (Math.abs(s - c) < 0.015) {
    return { width: '100%', height: '100%' };
  }

  if (fitMode === 'contain') {
    if (s >= c) {
      return {
        width: '100%',
        height: `${(c / s) * 100}%`,
      };
    }
    return {
      height: '100%',
      width: `${(s / c) * 100}%`,
    };
  }

  // cover
  if (s >= c) {
    return {
      height: '100%',
      width: `${(s / c) * 100}%`,
    };
  }
  return {
    width: '100%',
    height: `${(c / s) * 100}%`,
  };
}

export function computeTimelineOverlayBoxLayout(params: {
  overlay: TimelineMediaOverlayItem;
  aspectRatio: AspectRatio;
  fallbackSrcWidth?: number;
  fallbackSrcHeight?: number;
}): ComputedTimelineOverlayLayout {
  const { overlay, aspectRatio, fallbackSrcWidth, fallbackSrcHeight } = params;
  const canvasRatio = getCanvasAspectNumeric(aspectRatio);
  const rawW = overlay.srcWidth ?? fallbackSrcWidth;
  const rawH = overlay.srcHeight ?? fallbackSrcHeight;
  const srcW = rawW && overlay.crop ? Math.max(16, rawW * clamp(overlay.crop.width, 0.05, 1, 1)) : rawW;
  const srcH = rawH && overlay.crop ? Math.max(16, rawH * clamp(overlay.crop.height, 0.05, 1, 1)) : rawH;
  const ovRatio = Math.max(
    0.25,
    getPipAspectNumeric(overlay.aspectRatio as PipOverlayAspectRatio, srcW, srcH)
  );

  const widthNorm = clamp(overlay.width, 0.14, 0.96, 0.36);
  const heightNorm = Math.min(0.96, Math.max(0.06, widthNorm * (canvasRatio / ovRatio)));
  const maxX = Math.max(0, 1 - widthNorm);
  const maxY = Math.max(0, 1 - heightNorm);
  const clampedX = Math.max(0, Math.min(maxX, clamp(overlay.x, 0, 1, 0.56)));
  const clampedY = Math.max(0, Math.min(maxY, clamp(overlay.y, 0, 1, 0.08)));

  return {
    widthNorm,
    heightNorm,
    maxX,
    maxY,
    clampedX,
    clampedY,
    leftPct: clampedX * 100,
    topPct: clampedY * 100,
    widthPct: widthNorm * 100,
    heightPct: heightNorm * 100,
  };
}

export interface ComputedMainStageLayout {
  scale: number;
  fitMode: TimelineMediaOverlayFit;
  borderRadius: number;
  borderWidth: number;
  borderColor: string;
  widthNorm: number;
  heightNorm: number;
  maxX: number;
  maxY: number;
  clampedX: number;
  clampedY: number;
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
  flipX: boolean;
  flipY: boolean;
  borderImageRelativePath?: string;
  borderImageFilename?: string;
  borderImageTransform?: BorderImageTransform;
  isIdentity: boolean;
}

export function computeMainStageBoxLayout(params: {
  transform?: Partial<TimelineMainTransformConfig> | null;
  aspectRatio: AspectRatio;
  mediaWidth?: number;
  mediaHeight?: number;
  manualCrop?: MediaCropRect | null;
  framingMode?: FramingMode;
  fallbackFitMode?: TimelineMediaOverlayFit;
}): ComputedMainStageLayout {
  const {
    transform,
    aspectRatio,
    mediaWidth,
    mediaHeight,
    manualCrop,
    framingMode,
    fallbackFitMode = 'cover',
  } = params;

  const canvasRatio = getCanvasAspectNumeric(aspectRatio);
  const scale = clamp(Number(transform?.scale ?? 1), 0.15, 1, 1);
  const boxWCap =
    typeof transform?.width === 'number' && Number.isFinite(transform.width)
      ? clamp(transform.width, 0.15, 1, scale)
      : scale;
  const boxHCap =
    typeof transform?.height === 'number' && Number.isFinite(transform.height)
      ? clamp(transform.height, 0.15, 1, scale)
      : scale;
  const fitMode: TimelineMediaOverlayFit =
    transform?.fitMode === 'contain' ||
    (!transform?.fitMode && fallbackFitMode === 'contain')
      ? 'contain'
      : 'cover';
  const borderRadius = Math.round(
    clamp(Number(transform?.borderRadius ?? 0), 0, 48, 0)
  );
  const borderWidth = Math.round(
    clamp(Number(transform?.borderWidth ?? 0), 0, 24, 0)
  );
  const borderColor = normalizePipHexColor(transform?.borderColor, '#FFFFFF');
  const flipX = Boolean(transform?.flipX);
  const flipY = Boolean(transform?.flipY);
  const borderImageRelativePath = transform?.borderImageRelativePath || undefined;
  const borderImageFilename = borderImageRelativePath
    ? transform?.borderImageFilename || undefined
    : undefined;
  const borderImageTransform =
    borderImageRelativePath && transform?.borderImageTransform
      ? sanitizeClientBorderImageTransform(transform.borderImageTransform)
      : undefined;

  let widthNorm = boxWCap;
  let heightNorm = boxHCap;
  if (fitMode === 'contain') {
    let effMediaAspect = canvasRatio;
    if (framingMode === 'split_screen' || framingMode === 'smart_layout') {
      effMediaAspect = canvasRatio;
    } else if (manualCrop) {
      effMediaAspect = getCroppedMediaAspect(mediaWidth, mediaHeight, manualCrop);
    } else {
      const safeW = mediaWidth && mediaWidth > 0 ? mediaWidth : 16;
      const safeH = mediaHeight && mediaHeight > 0 ? mediaHeight : 9;
      effMediaAspect = Math.max(0.15, safeW / safeH);
    }

    if ((boxWCap * canvasRatio) / effMediaAspect <= boxHCap) {
      widthNorm = boxWCap;
      heightNorm = Math.min(
        boxHCap,
        Math.max(0.05, boxWCap * (canvasRatio / effMediaAspect))
      );
    } else {
      heightNorm = boxHCap;
      widthNorm = Math.min(
        boxWCap,
        Math.max(0.05, boxHCap * (effMediaAspect / canvasRatio))
      );
    }
  }

  const maxX = Math.max(0, 1 - widthNorm);
  const maxY = Math.max(0, 1 - heightNorm);
  const clampedX = Math.max(
    0,
    Math.min(maxX, clamp(Number(transform?.x ?? maxX / 2), 0, 1, maxX / 2))
  );
  const clampedY = Math.max(
    0,
    Math.min(maxY, clamp(Number(transform?.y ?? maxY / 2), 0, 1, maxY / 2))
  );

  return {
    scale,
    fitMode,
    borderRadius,
    borderWidth,
    borderColor,
    widthNorm,
    heightNorm,
    maxX,
    maxY,
    clampedX,
    clampedY,
    leftPct: clampedX * 100,
    topPct: clampedY * 100,
    widthPct: widthNorm * 100,
    heightPct: heightNorm * 100,
    flipX,
    flipY,
    borderImageRelativePath,
    borderImageFilename,
    borderImageTransform,
    isIdentity:
      boxWCap >= 0.995 &&
      boxHCap >= 0.995 &&
      fitMode === 'cover' &&
      borderRadius === 0 &&
      borderWidth === 0 &&
      !flipX &&
      !flipY &&
      !borderImageRelativePath,
  };
}

export function sanitizeClientMainTransform(
  raw?: Partial<TimelineMainTransformConfig> | null
): TimelineMainTransformConfig | null {
  if (!raw) return null;
  const scale = Number(clamp(Number(raw.scale ?? 1), 0.15, 1, 1).toFixed(3));
  const hasWidth = typeof raw.width === 'number' && Number.isFinite(raw.width);
  const hasHeight = typeof raw.height === 'number' && Number.isFinite(raw.height);
  const width = hasWidth
    ? Number(clamp(raw.width as number, 0.15, 1, scale).toFixed(3))
    : undefined;
  const height = hasHeight
    ? Number(clamp(raw.height as number, 0.15, 1, scale).toFixed(3))
    : undefined;
  const effW = width ?? scale;
  const effH = height ?? scale;
  const fitMode: TimelineMediaOverlayFit =
    raw.fitMode === 'contain' ? 'contain' : 'cover';
  const borderRadius = Math.round(
    clamp(Number(raw.borderRadius ?? 0), 0, 48, 0)
  );
  const borderWidth = Math.round(
    clamp(Number(raw.borderWidth ?? 0), 0, 24, 0)
  );
  const borderColor = normalizePipHexColor(raw.borderColor, '#FFFFFF');
  const flipX = Boolean(raw.flipX);
  const flipY = Boolean(raw.flipY);
  const borderImageRelativePath =
    typeof raw.borderImageRelativePath === 'string' && raw.borderImageRelativePath.trim()
      ? raw.borderImageRelativePath.trim()
      : undefined;
  const borderImageFilename =
    borderImageRelativePath &&
    typeof raw.borderImageFilename === 'string' &&
    raw.borderImageFilename.trim()
      ? raw.borderImageFilename.trim()
      : undefined;
  const borderImageTransform =
    borderImageRelativePath && raw.borderImageTransform
      ? sanitizeClientBorderImageTransform(raw.borderImageTransform)
      : undefined;
  const timeSegments = sanitizeMainTimeSegments(raw.timeSegments);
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
    return null;
  }
  return {
    scale: Number(Math.max(scale, effW, effH).toFixed(3)),
    ...(width !== undefined ? { width } : {}),
    ...(height !== undefined ? { height } : {}),
    x: Number(clamp(Number(raw.x ?? (1 - effW) / 2), 0, 0.85, 0).toFixed(3)),
    y: Number(clamp(Number(raw.y ?? (1 - effH) / 2), 0, 0.85, 0).toFixed(3)),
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

export function sanitizeClientMainBackground(
  raw?: Partial<TimelineMainBackgroundConfig> | null
): TimelineMainBackgroundConfig | null {
  if (!raw || raw.type === 'none') return null;
  if (raw.type === 'color') {
    const clean =
      typeof raw.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.color.trim())
        ? raw.color.trim().toUpperCase()
        : '#09090B';
    return { type: 'color', color: clean };
  }
  if (raw.type === 'image' && raw.imageRelativePath) {
    return {
      type: 'image',
      imageRelativePath: raw.imageRelativePath,
      imageLibraryItemId: raw.imageLibraryItemId,
      originalFilename: raw.originalFilename,
      fitMode: raw.fitMode === 'contain' ? 'contain' : 'cover',
      blur: Math.round(clamp(Number(raw.blur ?? 0), 0, 20, 0)),
    };
  }
  return null;
}

function makeLayerId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getTimelineLayerObjectPosition(item: {
  fitMode: TimelineMediaOverlayFit;
  framingMode?: 'center' | 'manual';
  cropOffsetX?: number;
  cropOffsetY?: number;
}): string {
  if (item.fitMode === 'contain' || item.framingMode !== 'manual') {
    return '50% 50%';
  }
  const ox = clamp(Number(item.cropOffsetX ?? 0.5), 0, 1, 0.5);
  const oy = clamp(Number(item.cropOffsetY ?? 0.5), 0, 1, 0.5);
  return `${Math.round(ox * 100)}% ${Math.round(oy * 100)}%`;
}

export function getTimelineOverlayLayoutLabel(
  ov: Pick<
    TimelineMediaOverlayItem,
    'mode' | 'fitMode' | 'framingMode' | 'crop' | 'aspectRatio'
  >
): string {
  const modeLabel = ov.mode === 'fullscreen' ? 'Tela Cheia' : 'Janela';
  if (ov.crop) {
    return `${modeLabel} · Crop`;
  }
  if (ov.fitMode === 'contain') {
    return `${modeLabel} · Ajustar`;
  }
  if (ov.framingMode === 'manual') {
    return `${modeLabel} · Manual`;
  }
  return `${modeLabel} · Preencher`;
}

export function getTimelineSequenceLayoutLabel(
  item: Pick<TimelineSequenceItem, 'fitMode' | 'framingMode' | 'crop'>
): string {
  if (item.crop) return 'Crop Manual';
  if (item.fitMode === 'contain') return 'Ajustar';
  if (item.framingMode === 'manual') return 'Posição Manual';
  return 'Preencher';
}

export function createDefaultMediaOverlayFromItem(
  item: MediaLibraryItem,
  atSec: number,
  totalDuration: number,
  mode: TimelineMediaOverlayMode = 'overlay'
): TimelineMediaOverlayItem {
  const safeTotal = Math.max(1, totalDuration);
  const defaultSpan =
    item.kind === 'video' && item.durationSec
      ? Math.min(Math.max(1.5, item.durationSec), 8)
      : 4;
  const startSec = Number(Math.max(0, Math.min(safeTotal - 0.5, atSec)).toFixed(2));
  const endSec = Number(
    Math.min(Math.max(safeTotal, startSec + 0.5), startSec + defaultSpan).toFixed(2)
  );

  return {
    id: makeLayerId('mov'),
    libraryItemId: item.id,
    kind: item.kind === 'video' ? 'video' : 'image',
    relativePath: item.relativePath,
    originalFilename: item.originalFilename,
    startSec,
    endSec: Math.max(startSec + 0.5, endSec),
    mode,
    fitMode: 'cover',
    framingMode: 'center',
    cropOffsetX: 0.5,
    cropOffsetY: 0.5,
    x: 0.3,
    y: 0.08,
    width: 0.42,
    aspectRatio: 'original',
    borderRadius: 12,
    opacity: 1,
    muted: item.kind === 'video' ? true : true,
    volume: 0.8,
    loopVideo: true,
    srcWidth: item.width,
    srcHeight: item.height,
    durationSec: item.durationSec,
    hasAudio: item.hasAudio,
  };
}

export function createDefaultSequenceItemFromItem(
  item: MediaLibraryItem
): TimelineSequenceItem {
  const defaultDur =
    item.kind === 'video' && item.durationSec
      ? Number(Math.max(0.5, Math.min(60, item.durationSec)).toFixed(2))
      : 3;

  return {
    id: makeLayerId('seq'),
    libraryItemId: item.id,
    kind: item.kind === 'video' ? 'video' : 'image',
    relativePath: item.relativePath,
    originalFilename: item.originalFilename,
    durationSec: defaultDur,
    sourceDurationSec: item.durationSec,
    fitMode: 'cover',
    framingMode: 'center',
    cropOffsetX: 0.5,
    cropOffsetY: 0.5,
    muted: false,
    volume: 1,
    srcWidth: item.width,
    srcHeight: item.height,
    hasAudio: item.hasAudio,
  };
}

export function createDefaultAudioOverlayFromItem(
  item: MediaLibraryItem,
  atSec: number,
  totalDuration: number
): TimelineAudioOverlayItem {
  const safeTotal = Math.max(1, totalDuration);
  const span = item.durationSec ? Math.min(Math.max(1.5, item.durationSec), 15) : 6;
  const startSec = Number(Math.max(0, Math.min(safeTotal - 0.5, atSec)).toFixed(2));
  const endSec = Number(Math.min(Math.max(safeTotal, startSec + 0.5), startSec + span).toFixed(2));

  return {
    id: makeLayerId('aov'),
    libraryItemId: item.id,
    relativePath: item.relativePath,
    originalFilename: item.originalFilename,
    startSec,
    endSec: Math.max(startSec + 0.5, endSec),
    volume: 0.75,
    durationSec: item.durationSec,
  };
}
