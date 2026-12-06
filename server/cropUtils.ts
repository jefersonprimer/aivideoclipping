import type {
  MediaCropAspectPreset,
  MediaCropRect,
  TimelineMediaOverlayFit,
} from './types.ts';

const ALLOWED_CROP_PRESETS = new Set<MediaCropAspectPreset>([
  'free',
  'original',
  '9:16',
  '16:9',
  '1:1',
  '4:5',
]);

function clamp(value: number, min: number, max: number, fallback: number): number {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

export function sanitizeMediaCropRect(rawCrop: unknown): MediaCropRect | undefined {
  if (!rawCrop || typeof rawCrop !== 'object') return undefined;
  const obj = rawCrop as Partial<MediaCropRect>;
  const rawX = Number(obj.x ?? 0);
  const rawY = Number(obj.y ?? 0);
  const rawW = Number(obj.width ?? 1);
  const rawH = Number(obj.height ?? 1);
  if (
    !Number.isFinite(rawX) ||
    !Number.isFinite(rawY) ||
    !Number.isFinite(rawW) ||
    !Number.isFinite(rawH)
  ) {
    return undefined;
  }
  const x = Number(clamp(rawX, 0, 0.95, 0).toFixed(4));
  const y = Number(clamp(rawY, 0, 0.95, 0).toFixed(4));
  const width = Number(clamp(rawW, 0.05, Math.max(0.05, 1 - x), 1).toFixed(4));
  const height = Number(clamp(rawH, 0.05, Math.max(0.05, 1 - y), 1).toFixed(4));

  const isFullFrame = x <= 0.002 && y <= 0.002 && width >= 0.996 && height >= 0.996;
  if (isFullFrame) return undefined;

  const aspectPreset =
    obj.aspectPreset && ALLOWED_CROP_PRESETS.has(obj.aspectPreset)
      ? obj.aspectPreset
      : undefined;
  const fitMode: TimelineMediaOverlayFit | undefined =
    obj.fitMode === 'cover' || obj.fitMode === 'contain' ? obj.fitMode : undefined;

  return {
    x,
    y,
    width,
    height,
    ...(aspectPreset ? { aspectPreset } : {}),
    ...(fitMode ? { fitMode } : {}),
  };
}

export function computeEvenCropPixels(
  crop: MediaCropRect,
  srcWidth: number,
  srcHeight: number
): { cropW: number; cropH: number; cropX: number; cropY: number } {
  const evenSrcW = Math.max(2, srcWidth - (srcWidth % 2));
  const evenSrcH = Math.max(2, srcHeight - (srcHeight % 2));
  const minDimW = Math.min(evenSrcW, 16);
  const minDimH = Math.min(evenSrcH, 16);

  const x = Math.max(0, Math.min(0.95, crop.x));
  const y = Math.max(0, Math.min(0.95, crop.y));
  const w = Math.max(0.05, Math.min(1 - x, crop.width));
  const h = Math.max(0.05, Math.min(1 - y, crop.height));

  let cropW = Math.floor((evenSrcW * w) / 2) * 2;
  cropW = Math.max(minDimW, Math.min(evenSrcW, cropW));
  let cropH = Math.floor((evenSrcH * h) / 2) * 2;
  cropH = Math.max(minDimH, Math.min(evenSrcH, cropH));

  let cropX = Math.round((evenSrcW * x) / 2) * 2;
  cropX = Math.max(0, Math.min(evenSrcW - cropW, cropX));
  let cropY = Math.round((evenSrcH * y) / 2) * 2;
  cropY = Math.max(0, Math.min(evenSrcH - cropH, cropY));

  return { cropW, cropH, cropX, cropY };
}
