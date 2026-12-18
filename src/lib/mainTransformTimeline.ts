import type {
  MediaCropAspectPreset,
  MediaCropRect,
  TimelineMainTransformConfig,
  TimelineMainTransformSegment,
  TimelineMediaOverlayFit,
} from '../types/studio';

const ALLOWED_CROP_PRESETS = new Set<MediaCropAspectPreset>([
  'free',
  'original',
  '9:16',
  '16:9',
  '1:1',
  '4:5',
]);

function clampNum(value: number, min: number, max: number, fallback: number): number {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

export function sanitizeSegmentCropRect(raw: unknown): MediaCropRect | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const c = raw as Partial<MediaCropRect>;
  const x = Number(clampNum(Number(c.x ?? 0), 0, 0.95, 0).toFixed(4));
  const y = Number(clampNum(Number(c.y ?? 0), 0, 0.95, 0).toFixed(4));
  const width = Number(
    clampNum(Number(c.width ?? 1), 0.05, Math.max(0.05, 1 - x), 1).toFixed(4)
  );
  const height = Number(
    clampNum(Number(c.height ?? 1), 0.05, Math.max(0.05, 1 - y), 1).toFixed(4)
  );
  if (x <= 0.005 && y <= 0.005 && width >= 0.995 && height >= 0.995) {
    return undefined;
  }
  return {
    x,
    y,
    width,
    height,
    ...(c.aspectPreset && ALLOWED_CROP_PRESETS.has(c.aspectPreset)
      ? { aspectPreset: c.aspectPreset }
      : {}),
    ...(c.fitMode === 'cover' || c.fitMode === 'contain'
      ? { fitMode: c.fitMode }
      : {}),
  };
}

export function sanitizeMainTimeSegments(
  rawSegments: unknown,
  maxDurSec?: number
): TimelineMainTransformSegment[] {
  if (!Array.isArray(rawSegments)) return [];
  const capDur =
    typeof maxDurSec === 'number' && Number.isFinite(maxDurSec) && maxDurSec > 0.5
      ? Math.max(1, maxDurSec + 30)
      : 3600;

  const cleaned: TimelineMainTransformSegment[] = [];
  for (let i = 0; i < Math.min(50, rawSegments.length); i++) {
    const raw = rawSegments[i];
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Partial<TimelineMainTransformSegment>;
    const startSec = Number(clampNum(Number(obj.startSec ?? 0), 0, capDur - 0.1, 0).toFixed(2));
    const rawEnd = Number(obj.endSec ?? startSec + 3);
    const endSec = Number(
      clampNum(rawEnd, startSec + 0.1, capDur, startSec + 3).toFixed(2)
    );
    if (endSec - startSec < 0.08) continue;

    const scale = Number(clampNum(Number(obj.scale ?? 1), 0.15, 1, 1).toFixed(3));
    const hasWidth =
      typeof obj.width === 'number' && Number.isFinite(obj.width);
    const hasHeight =
      typeof obj.height === 'number' && Number.isFinite(obj.height);
    const width = hasWidth
      ? Number(clampNum(obj.width as number, 0.15, 1, scale).toFixed(3))
      : undefined;
    const height = hasHeight
      ? Number(clampNum(obj.height as number, 0.15, 1, scale).toFixed(3))
      : undefined;
    const effW = width ?? scale;
    const effH = height ?? scale;
    const maxX = Math.max(0, 1 - effW);
    const maxY = Math.max(0, 1 - effH);
    const x = Number(clampNum(Number(obj.x ?? maxX / 2), 0, 0.85, 0).toFixed(3));
    const y = Number(clampNum(Number(obj.y ?? maxY / 2), 0, 0.85, 0).toFixed(3));
    const fitMode: TimelineMediaOverlayFit | undefined =
      obj.fitMode === 'contain'
        ? 'contain'
        : obj.fitMode === 'cover'
          ? 'cover'
          : undefined;
    const borderRadius =
      typeof obj.borderRadius === 'number' && Number.isFinite(obj.borderRadius)
        ? Math.round(clampNum(obj.borderRadius, 0, 48, 0))
        : undefined;
    const crop = sanitizeSegmentCropRect(obj.crop);

    cleaned.push({
      id:
        typeof obj.id === 'string' && obj.id.trim()
          ? obj.id.trim().slice(0, 64)
          : `mts-${i + 1}`,
      startSec,
      endSec,
      scale: Number(Math.max(scale, effW, effH).toFixed(3)),
      ...(width !== undefined ? { width } : {}),
      ...(height !== undefined ? { height } : {}),
      x: Math.min(Number(maxX.toFixed(3)), x),
      y: Math.min(Number(maxY.toFixed(3)), y),
      ...(fitMode ? { fitMode } : {}),
      ...(borderRadius !== undefined ? { borderRadius } : {}),
      ...(crop ? { crop } : {}),
    });
  }

  return cleaned.sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);
}

export function findActiveMainTransformSegment(
  transform: Pick<TimelineMainTransformConfig, 'timeSegments'> | null | undefined,
  relTimeSec: number,
  clipDurationSec?: number
): TimelineMainTransformSegment | null {
  const segments = transform?.timeSegments;
  if (!segments?.length) return null;
  const safeT = Math.max(0, Number.isFinite(relTimeSec) ? relTimeSec : 0);
  const nearClipEnd =
    typeof clipDurationSec === 'number' && Number.isFinite(clipDurationSec) && clipDurationSec > 0
      ? clipDurationSec - 0.03
      : null;

  for (let i = segments.length - 1; i >= 0; i--) {
    const seg = segments[i];
    if (safeT < seg.startSec - 0.0005) continue;
    const inRange =
      safeT < seg.endSec - 0.0005 ||
      (nearClipEnd !== null && seg.endSec >= nearClipEnd && safeT <= seg.endSec + 0.05);
    if (inRange) return seg;
  }
  return null;
}

export interface ResolvedMainTransformResult {
  transform: TimelineMainTransformConfig | null;
  activeSegment: TimelineMainTransformSegment | null;
  activeSegmentCrop: MediaCropRect | null;
}

export function resolveMainTransformAtTime(
  transform: TimelineMainTransformConfig | null | undefined,
  relTimeSec: number,
  clipDurationSec?: number
): ResolvedMainTransformResult {
  if (!transform) {
    return { transform: null, activeSegment: null, activeSegmentCrop: null };
  }
  const activeSeg = findActiveMainTransformSegment(transform, relTimeSec, clipDurationSec);
  if (!activeSeg) {
    return { transform, activeSegment: null, activeSegmentCrop: null };
  }
  return {
    activeSegment: activeSeg,
    activeSegmentCrop: activeSeg.crop ?? null,
    transform: {
      ...transform,
      scale: activeSeg.scale,
      width: activeSeg.width,
      height: activeSeg.height,
      x: activeSeg.x,
      y: activeSeg.y,
      fitMode: activeSeg.fitMode ?? transform.fitMode,
      borderRadius: activeSeg.borderRadius ?? transform.borderRadius,
    },
  };
}

export function isMainTransformIdentityBox(
  t: Partial<TimelineMainTransformConfig> | null | undefined
): boolean {
  if (!t) return true;
  const scale = clampNum(Number(t.scale ?? 1), 0.15, 1, 1);
  const w = t.width !== undefined ? clampNum(Number(t.width), 0.15, 1, scale) : scale;
  const h = t.height !== undefined ? clampNum(Number(t.height), 0.15, 1, scale) : scale;
  const fitMode = t.fitMode === 'contain' ? 'contain' : 'cover';
  return (
    w >= 0.995 &&
    h >= 0.995 &&
    fitMode === 'cover' &&
    (t.borderRadius ?? 0) === 0 &&
    (t.borderWidth ?? 0) === 0 &&
    !t.flipX &&
    !t.flipY &&
    !t.borderImageRelativePath
  );
}
