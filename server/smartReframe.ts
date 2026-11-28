import { localVisionProvider } from './providers.ts';
import { execFile } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
interface SplitPersonAdjustment { offsetX: number; offsetY: number; zoom: number }
interface TrackKeyframe { t: number; x: number; y: number; headTopY: number; faceHeight: number }
interface LegacySplitScreenConfig { tracked: boolean; topTrack: TrackKeyframe[]; bottomTrack: TrackKeyframe[]; topAdjustment: SplitPersonAdjustment; bottomAdjustment: SplitPersonAdjustment }

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

export const DEFAULT_SPLIT_ADJUSTMENT: SplitPersonAdjustment = {
  offsetX: 0,
  offsetY: 0,
  zoom: 1,
};

export function createDefaultSplitScreenConfig(
  durationSec: number = 10
): LegacySplitScreenConfig {
  const safeDur = Math.max(1, durationSec);
  return {
    tracked: false,
    topTrack: [
      { t: 0, x: 0.25, y: 0.38, headTopY: 0.14, faceHeight: 0.26 },
      { t: safeDur, x: 0.25, y: 0.38, headTopY: 0.14, faceHeight: 0.26 },
    ],
    bottomTrack: [
      { t: 0, x: 0.75, y: 0.38, headTopY: 0.14, faceHeight: 0.26 },
      { t: safeDur, x: 0.75, y: 0.38, headTopY: 0.14, faceHeight: 0.26 },
    ],
    topAdjustment: { ...DEFAULT_SPLIT_ADJUSTMENT },
    bottomAdjustment: { ...DEFAULT_SPLIT_ADJUSTMENT },
  };
}

interface SampledFrame {
  t: number;
  filePath: string;
}

async function extractSampledFrames(
  videoPath: string,
  startTime: number,
  durationSec: number
): Promise<{ tempDir: string; frames: SampledFrame[] }> {
  const safeDur = Math.max(0.8, durationSec);
  const count = Math.max(4, Math.min(12, Math.ceil(safeDur / 1.8)));
  const tempDir = path.join(
    os.tmpdir(),
    `reframe-${crypto.randomUUID().slice(0, 8)}`
  );
  await fs.promises.mkdir(tempDir, { recursive: true });

  const frames: SampledFrame[] = [];
  for (let i = 0; i < count; i++) {
    const relT =
      count === 1 ? 0 : Number(((i / (count - 1)) * Math.max(0.2, safeDur - 0.15)).toFixed(2));
    const absT = Number((Math.max(0, startTime) + relT).toFixed(2));
    const outFile = path.join(tempDir, `frame_${String(i).padStart(3, '0')}.jpg`);
    await execFileAsync(FFMPEG_PATH, [
      '-y',
      '-ss',
      String(absT),
      '-i',
      videoPath,
      '-vframes',
      '1',
      '-vf',
      'scale=640:-1',
      '-q:v',
      '3',
      outFile,
    ]);
    if (fs.existsSync(outFile)) {
      frames.push({ t: relT, filePath: outFile });
    }
  }

  return { tempDir, frames };
}

interface RawPersonBox {
  detected: boolean;
  faceCenterX: number;
  faceCenterY: number;
  headTopY: number;
  faceHeight: number;
}

interface RawFrameDetection {
  frameIndex: number;
  person1: RawPersonBox;
  person2: RawPersonBox;
}

function clamp01(val: number, fallback: number): number {
  if (!Number.isFinite(val)) return fallback;
  return Math.max(0, Math.min(1, val));
}

function interpolateMissing(
  samples: Array<TrackKeyframe | null>,
  fallback: Omit<TrackKeyframe, 't'>,
  timestamps: number[]
): TrackKeyframe[] {
  const validIndices = samples
    .map((s, idx) => (s ? idx : -1))
    .filter((idx) => idx !== -1);

  if (validIndices.length === 0) {
    return timestamps.map((t) => ({ t, ...fallback }));
  }

  return timestamps.map((t, idx) => {
    const existing = samples[idx];
    if (existing) return existing;

    // Find closest preceding and succeeding valid samples
    let prevIdx = -1;
    let nextIdx = -1;
    for (const v of validIndices) {
      if (v < idx) prevIdx = v;
      if (v > idx && nextIdx === -1) nextIdx = v;
    }

    if (prevIdx === -1) {
      const first = samples[nextIdx]!;
      return { ...first, t };
    }
    if (nextIdx === -1) {
      const last = samples[prevIdx]!;
      return { ...last, t };
    }

    const p = samples[prevIdx]!;
    const n = samples[nextIdx]!;
    const span = Math.max(0.01, n.t - p.t);
    const ratio = (t - p.t) / span;
    return {
      t,
      x: p.x + (n.x - p.x) * ratio,
      y: p.y + (n.y - p.y) * ratio,
      headTopY: p.headTopY + (n.headTopY - p.headTopY) * ratio,
      faceHeight: p.faceHeight + (n.faceHeight - p.faceHeight) * ratio,
    };
  });
}

function smoothTrack(track: TrackKeyframe[]): TrackKeyframe[] {
  if (track.length <= 2) return track;

  const alpha = 0.45;
  const forward = track.map((k) => ({ ...k }));
  for (let i = 1; i < forward.length; i++) {
    forward[i].x = alpha * forward[i].x + (1 - alpha) * forward[i - 1].x;
    forward[i].y = alpha * forward[i].y + (1 - alpha) * forward[i - 1].y;
    forward[i].headTopY =
      alpha * forward[i].headTopY + (1 - alpha) * forward[i - 1].headTopY;
    forward[i].faceHeight =
      alpha * forward[i].faceHeight + (1 - alpha) * forward[i - 1].faceHeight;
  }

  // Backward pass for zero-phase smoothing
  const smoothed = forward.map((k) => ({ ...k }));
  for (let i = smoothed.length - 2; i >= 0; i--) {
    smoothed[i].x = Number((alpha * smoothed[i].x + (1 - alpha) * smoothed[i + 1].x).toFixed(4));
    smoothed[i].y = Number((alpha * smoothed[i].y + (1 - alpha) * smoothed[i + 1].y).toFixed(4));
    smoothed[i].headTopY = Number(
      (alpha * smoothed[i].headTopY + (1 - alpha) * smoothed[i + 1].headTopY).toFixed(4)
    );
    smoothed[i].faceHeight = Number(
      (alpha * smoothed[i].faceHeight + (1 - alpha) * smoothed[i + 1].faceHeight).toFixed(4)
    );
  }

  return smoothed;
}

export async function analyzeSplitScreenTracking(
  videoPath: string,
  startTime: number,
  endTime: number,
  existingAdjustment?: {
    topAdjustment?: SplitPersonAdjustment;
    bottomAdjustment?: SplitPersonAdjustment;
  }
): Promise<LegacySplitScreenConfig> {
  const durationSec = Math.max(0.8, endTime - startTime);
  const { tempDir, frames } = await extractSampledFrames(
    videoPath,
    startTime,
    durationSec
  );

  try {
    if (frames.length === 0) {
      return createDefaultSplitScreenConfig(durationSec);
    }

    const detections = await localVisionProvider.detectFaces(frames);
    const parsed = { frames: detections.map((frame, frameIndex) => {
      const sorted = [...frame.faces].sort((a, b) => a.xmin - b.xmin).slice(0, 2);
      const person = (box: typeof sorted[number] | undefined) => box ? {
        detected: true,
        faceCenterX: (box.xmin + box.xmax) / 2,
        faceCenterY: (box.ymin + box.ymax) / 2,
        headTopY: box.ymin,
        faceHeight: box.ymax - box.ymin,
      } : { detected: false, faceCenterX: 0, faceCenterY: 0, headTopY: 0, faceHeight: 0 };
      return { frameIndex, person1: person(sorted[0]), person2: person(sorted[1]) };
    }) };

    const byIndex = new Map<number, RawFrameDetection>();
    for (const item of parsed.frames ?? []) {
      byIndex.set(item.frameIndex, item);
    }

    const timestamps = frames.map((f) => f.t);
    const rawTop: Array<TrackKeyframe | null> = [];
    const rawBottom: Array<TrackKeyframe | null> = [];

    let lastP1: TrackKeyframe | null = null;
    let lastP2: TrackKeyframe | null = null;

    for (let i = 0; i < frames.length; i++) {
      const det = byIndex.get(i);
      const t = frames[i].t;

      let p1: TrackKeyframe | null =
        det?.person1?.detected
          ? {
              t,
              x: clamp01(det.person1.faceCenterX, 0.25),
              y: clamp01(det.person1.faceCenterY, 0.4),
              headTopY: clamp01(det.person1.headTopY, 0.15),
              faceHeight: Math.max(0.1, Math.min(0.75, Number(det.person1.faceHeight) || 0.26)),
            }
          : null;

      let p2: TrackKeyframe | null =
        det?.person2?.detected
          ? {
              t,
              x: clamp01(det.person2.faceCenterX, 0.75),
              y: clamp01(det.person2.faceCenterY, 0.4),
              headTopY: clamp01(det.person2.headTopY, 0.15),
              faceHeight: Math.max(0.1, Math.min(0.75, Number(det.person2.faceHeight) || 0.26)),
            }
          : null;

      // Enforce identity consistency across frames if model accidentally flipped person1/person2
      if (p1 && p2 && lastP1 && lastP2) {
        const directDist =
          Math.hypot(p1.x - lastP1.x, p1.y - lastP1.y) +
          Math.hypot(p2.x - lastP2.x, p2.y - lastP2.y);
        const swappedDist =
          Math.hypot(p2.x - lastP1.x, p2.y - lastP1.y) +
          Math.hypot(p1.x - lastP2.x, p1.y - lastP2.y);
        if (swappedDist < directDist * 0.6) {
          const tmp = p1;
          p1 = p2;
          p2 = tmp;
        }
      } else if (i === 0 && p1 && p2 && p1.x > p2.x) {
        // Ensure initial left person goes to top and right person goes to bottom
        const tmp = p1;
        p1 = p2;
        p2 = tmp;
      }

      if (p1) lastP1 = p1;
      if (p2) lastP2 = p2;

      rawTop.push(p1);
      rawBottom.push(p2);
    }

    const filledTop = interpolateMissing(
      rawTop,
      { x: 0.25, y: 0.38, headTopY: 0.14, faceHeight: 0.26 },
      timestamps
    );
    const filledBottom = interpolateMissing(
      rawBottom,
      { x: 0.75, y: 0.38, headTopY: 0.14, faceHeight: 0.26 },
      timestamps
    );

    const topTrack = smoothTrack(filledTop);
    const bottomTrack = smoothTrack(filledBottom);

    // Ensure final keyframe reaches durationSec cleanly
    if (topTrack.length > 0 && topTrack[topTrack.length - 1].t < durationSec) {
      topTrack.push({ ...topTrack[topTrack.length - 1], t: Number(durationSec.toFixed(2)) });
    }
    if (bottomTrack.length > 0 && bottomTrack[bottomTrack.length - 1].t < durationSec) {
      bottomTrack.push({ ...bottomTrack[bottomTrack.length - 1], t: Number(durationSec.toFixed(2)) });
    }

    return {
      tracked: true,
      topTrack,
      bottomTrack,
      topAdjustment: existingAdjustment?.topAdjustment
        ? { ...existingAdjustment.topAdjustment }
        : { ...DEFAULT_SPLIT_ADJUSTMENT },
      bottomAdjustment: existingAdjustment?.bottomAdjustment
        ? { ...existingAdjustment.bottomAdjustment }
        : { ...DEFAULT_SPLIT_ADJUSTMENT },
    };
  } finally {
    await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

function buildPiecewiseExpr(points: Array<{ t: number; val: number }>): string {
  if (points.length === 0) return '0';
  const rounded = points.map((p) => ({
    t: Number(p.t.toFixed(3)),
    val: Math.round(p.val),
  }));

  const minVal = Math.min(...rounded.map((p) => p.val));
  const maxVal = Math.max(...rounded.map((p) => p.val));
  if (maxVal - minVal <= 1) {
    return String(rounded[0].val);
  }

  let expr = String(rounded[rounded.length - 1].val);
  for (let i = rounded.length - 2; i >= 0; i--) {
    const a = rounded[i];
    const b = rounded[i + 1];
    const dt = Math.max(0.01, Number((b.t - a.t).toFixed(3)));
    const dv = b.val - a.val;
    const segExpr =
      dv === 0 ? String(a.val) : `${a.val}+(${dv})*(t-${a.t})/${dt}`;
    expr = `if(lt(t,${b.t}),${segExpr},${expr})`;
  }
  return expr;
}

export interface HalfCropSpec {
  cropW: number;
  cropH: number;
  xExpr: string;
  yExpr: string;
}

export function computeHalfCropSpec(
  track: TrackKeyframe[],
  adjustment: SplitPersonAdjustment,
  srcWidth: number,
  srcHeight: number,
  halfOutW: number,
  halfOutH: number
): HalfCropSpec {
  const safeTrack =
    track.length > 0
      ? track
      : [{ t: 0, x: 0.5, y: 0.4, headTopY: 0.15, faceHeight: 0.26 }];

  const avgFaceH =
    safeTrack.reduce((acc, k) => acc + k.faceHeight, 0) / safeTrack.length;

  // Auto-zoom gently frames head + upper torso while leaving headroom
  const autoZoom = Math.max(1.0, Math.min(1.45, 0.36 / Math.max(0.18, avgFaceH)));
  const totalZoom = Math.max(
    0.85,
    Math.min(2.6, autoZoom * Math.max(0.75, Math.min(2.5, adjustment.zoom || 1)))
  );

  const targetHalfRatio = halfOutW / halfOutH; // 1080/960 = 1.125
  let cropH = Math.floor(srcHeight / totalZoom);
  cropH = Math.max(240, Math.min(srcHeight, cropH));
  cropH -= cropH % 2;

  let cropW = Math.floor(cropH * targetHalfRatio);
  if (cropW > srcWidth) {
    cropW = srcWidth - (srcWidth % 2);
    cropH = Math.floor(cropW / targetHalfRatio);
    cropH -= cropH % 2;
  }
  cropW = Math.max(240, Math.min(srcWidth, cropW));
  cropW -= cropW % 2;

  const maxX = Math.max(0, srcWidth - cropW);
  const maxY = Math.max(0, srcHeight - cropH);

  const xPoints = safeTrack.map((kf) => {
    const cx = (kf.x + (adjustment.offsetX || 0)) * srcWidth;
    const rawX = Math.max(0, Math.min(maxX, cx - cropW / 2));
    return { t: kf.t, val: rawX };
  });

  const yPoints = safeTrack.map((kf) => {
    const cy = (kf.y + (adjustment.offsetY || 0)) * srcHeight;
    // Place face center around 44% height to preserve headroom
    let rawY = cy - cropH * 0.44;
    // Protect top of head when user hasn't explicitly pushed Y down
    if (Math.abs(adjustment.offsetY || 0) < 0.02) {
      const minSafeTop = Math.max(0, kf.headTopY * srcHeight - srcHeight * 0.04);
      if (rawY > minSafeTop) {
        rawY = Math.min(rawY, minSafeTop);
      }
    }
    rawY = Math.max(0, Math.min(maxY, rawY));
    return { t: kf.t, val: rawY };
  });

  return {
    cropW,
    cropH,
    xExpr: buildPiecewiseExpr(xPoints),
    yExpr: buildPiecewiseExpr(yPoints),
  };
}

export function interpolateKeyframeAtTime(
  track: TrackKeyframe[],
  relTime: number
): TrackKeyframe {
  if (track.length === 0) {
    return { t: relTime, x: 0.5, y: 0.4, headTopY: 0.15, faceHeight: 0.26 };
  }
  if (relTime <= track[0].t) return track[0];
  if (relTime >= track[track.length - 1].t) return track[track.length - 1];

  for (let i = 0; i < track.length - 1; i++) {
    const a = track[i];
    const b = track[i + 1];
    if (relTime >= a.t && relTime <= b.t) {
      const span = Math.max(0.001, b.t - a.t);
      const r = (relTime - a.t) / span;
      return {
        t: relTime,
        x: a.x + (b.x - a.x) * r,
        y: a.y + (b.y - a.y) * r,
        headTopY: a.headTopY + (b.headTopY - a.headTopY) * r,
        faceHeight: a.faceHeight + (b.faceHeight - a.faceHeight) * r,
      };
    }
  }

  return track[track.length - 1];
}
