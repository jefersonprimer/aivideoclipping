import type {
  AspectRatio,
  MediaLibraryItem,
  PipOverlayAspectRatio,
  TimelineAudioOverlayItem,
  TimelineMediaOverlayItem,
  TimelineMediaOverlayMode,
  TimelineMediaSequenceConfig,
  TimelineSequenceItem,
} from '../../types/studio';
import { getCanvasAspectNumeric, getPipAspectNumeric } from './pipOverlayUtils';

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

export function computeTimelineOverlayBoxLayout(params: {
  overlay: TimelineMediaOverlayItem;
  aspectRatio: AspectRatio;
  fallbackSrcWidth?: number;
  fallbackSrcHeight?: number;
}): ComputedTimelineOverlayLayout {
  const { overlay, aspectRatio, fallbackSrcWidth, fallbackSrcHeight } = params;
  const canvasRatio = getCanvasAspectNumeric(aspectRatio);
  const srcW = overlay.srcWidth ?? fallbackSrcWidth;
  const srcH = overlay.srcHeight ?? fallbackSrcHeight;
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

function makeLayerId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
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
