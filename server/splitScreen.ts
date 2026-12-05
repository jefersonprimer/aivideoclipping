import { localVisionProvider } from './providers.ts';
import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import type {
  SplitPersonSettings,
  SplitScreenConfig,
  SplitTrackKeyframe,
} from './types.ts';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

interface RawFaceBox {
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
}

interface FrameDetection {
  t: number;
  faces: Array<{
    cx: number;
    cy: number;
    faceTop: number;
    faceHeight: number;
    area: number;
  }>;
}

async function extractSampledFrames(
  videoPath: string,
  startTime: number,
  endTime: number,
  maxFrames: number = 14
): Promise<{ tempDir: string; frames: Array<{ t: number; filePath: string }> }> {
  const duration = Math.max(0.5, endTime - startTime);
  const targetCount = Math.max(3, Math.min(maxFrames, Math.ceil(duration / 1.2) + 1));
  const sampleFps = targetCount / duration;

  const tempDir = await fs.promises.mkdtemp(
    path.join(os.tmpdir(), 'clipper-split-')
  );
  const pattern = path.join(tempDir, 'frame_%03d.jpg');

  await execFileAsync(
    FFMPEG_PATH,
    [
      '-y',
      '-ss',
      String(Math.max(0, startTime)),
      '-t',
      String(duration),
      '-i',
      videoPath,
      '-vf',
      `fps=${sampleFps.toFixed(4)},scale=640:-2`,
      '-q:v',
      '4',
      '-frames:v',
      String(targetCount),
      pattern,
    ],
    { maxBuffer: 1024 * 1024 * 10 }
  );

  const files = (await fs.promises.readdir(tempDir))
    .filter((f) => f.endsWith('.jpg'))
    .sort();

  const frames = files.map((file, idx) => {
    const t =
      files.length <= 1
        ? 0
        : Number(((idx / (files.length - 1)) * duration).toFixed(2));
    return {
      t,
      filePath: path.join(tempDir, file),
    };
  });

  return { tempDir, frames };
}

async function detectFacesInFrames(
  frames: Array<{ t: number; filePath: string }>
): Promise<FrameDetection[]> {
  if (frames.length === 0) return [];

  const detected = await localVisionProvider.detectFaces(frames);
  const parsed = { frames: detected.map((frame, frameIndex) => ({
    frameIndex,
    faces: frame.faces.map(box => ({ ymin: box.ymin * 1000, xmin: box.xmin * 1000, ymax: box.ymax * 1000, xmax: box.xmax * 1000 })),
  })) };

  const byIndex = new Map<number, RawFaceBox[]>();
  for (const item of parsed.frames ?? []) {
    byIndex.set(item.frameIndex, item.faces ?? []);
  }

  return frames.map((frame, idx) => {
    const rawFaces = (byIndex.get(idx) ?? [])
      .map((box) => {
        const ymin = Math.max(0, Math.min(990, Number(box.ymin) || 0)) / 1000;
        const xmin = Math.max(0, Math.min(990, Number(box.xmin) || 0)) / 1000;
        const ymax = Math.max(ymin + 0.04, Math.min(1, (Number(box.ymax) || 400) / 1000));
        const xmax = Math.max(xmin + 0.04, Math.min(1, (Number(box.xmax) || 400) / 1000));
        const faceHeight = ymax - ymin;
        const faceWidth = xmax - xmin;
        const cx = (xmin + xmax) / 2;
        // Anchor vertical center slightly lower than exact midpoint so top of head gets headroom
        const cy = Math.min(0.92, ymin + faceHeight * 0.62);
        return {
          cx,
          cy,
          faceTop: ymin,
          faceHeight,
          area: faceWidth * faceHeight,
        };
      })
      .sort((a, b) => b.area - a.area)
      .slice(0, 2);

    return {
      t: frame.t,
      faces: rawFaces,
    };
  });
}

function interpolateMissingPoints(
  points: Array<SplitTrackKeyframe | null>,
  times: number[],
  fallbackX: number,
  fallbackY: number
): SplitTrackKeyframe[] {
  const result: SplitTrackKeyframe[] = [];

  for (let i = 0; i < times.length; i++) {
    const existing = points[i];
    if (existing) {
      result.push(existing);
      continue;
    }

    let prevIdx = i - 1;
    while (prevIdx >= 0 && !points[prevIdx]) prevIdx--;

    let nextIdx = i + 1;
    while (nextIdx < times.length && !points[nextIdx]) nextIdx++;

    const prev = prevIdx >= 0 ? points[prevIdx]! : null;
    const next = nextIdx < times.length ? points[nextIdx]! : null;

    if (prev && next) {
      const span = Math.max(0.001, next.t - prev.t);
      const alpha = (times[i] - prev.t) / span;
      result.push({
        t: times[i],
        x: Number((prev.x + (next.x - prev.x) * alpha).toFixed(4)),
        y: Number((prev.y + (next.y - prev.y) * alpha).toFixed(4)),
        faceHeight: Number(
          (prev.faceHeight + (next.faceHeight - prev.faceHeight) * alpha).toFixed(4)
        ),
      });
    } else if (prev) {
      result.push({ ...prev, t: times[i] });
    } else if (next) {
      result.push({ ...next, t: times[i] });
    } else {
      result.push({
        t: times[i],
        x: fallbackX,
        y: fallbackY,
        faceHeight: 0.24,
      });
    }
  }

  return result;
}

function smoothKeyframes(keyframes: SplitTrackKeyframe[]): SplitTrackKeyframe[] {
  if (keyframes.length <= 2) return keyframes;

  // Apply deadzone to ignore tiny detection jitter on stationary speakers
  const stabilized: SplitTrackKeyframe[] = [{ ...keyframes[0] }];
  for (let i = 1; i < keyframes.length; i++) {
    const prev = stabilized[i - 1];
    const curr = keyframes[i];
    const dx = Math.abs(curr.x - prev.x);
    const dy = Math.abs(curr.y - prev.y);
    stabilized.push({
      t: curr.t,
      x: dx < 0.012 ? prev.x : curr.x,
      y: dy < 0.012 ? prev.y : curr.y,
      faceHeight: curr.faceHeight,
    });
  }

  // Forward-backward exponential moving average for zero-lag smooth panning
  const alpha = 0.42;
  const fwd = stabilized.map((k) => ({ ...k }));
  for (let i = 1; i < fwd.length; i++) {
    fwd[i].x = fwd[i - 1].x * (1 - alpha) + fwd[i].x * alpha;
    fwd[i].y = fwd[i - 1].y * (1 - alpha) + fwd[i].y * alpha;
    fwd[i].faceHeight =
      fwd[i - 1].faceHeight * (1 - alpha) + fwd[i].faceHeight * alpha;
  }

  const bwd = fwd.map((k) => ({ ...k }));
  for (let i = bwd.length - 2; i >= 0; i--) {
    bwd[i].x = Number((bwd[i + 1].x * (1 - alpha) + bwd[i].x * alpha).toFixed(4));
    bwd[i].y = Number((bwd[i + 1].y * (1 - alpha) + bwd[i].y * alpha).toFixed(4));
    bwd[i].faceHeight = Number(
      (bwd[i + 1].faceHeight * (1 - alpha) + bwd[i].faceHeight * alpha).toFixed(4)
    );
  }

  return bwd;
}

function buildTracksFromDetections(detections: FrameDetection[]): {
  top: SplitTrackKeyframe[];
  bottom: SplitTrackKeyframe[];
} {
  const times = detections.map((d) => d.t);
  const trackTopRaw: Array<SplitTrackKeyframe | null> = new Array(detections.length).fill(null);
  const trackBotRaw: Array<SplitTrackKeyframe | null> = new Array(detections.length).fill(null);

  let prevTop: { cx: number; cy: number } | null = null;
  let prevBot: { cx: number; cy: number } | null = null;

  for (let i = 0; i < detections.length; i++) {
    const det = detections[i];
    if (det.faces.length >= 2) {
      const [f0, f1] = det.faces;
      if (!prevTop || !prevBot) {
        // Initial assignment: left person -> top, right person -> bottom
        const ordered = [f0, f1].sort((a, b) => a.cx - b.cx);
        trackTopRaw[i] = {
          t: det.t,
          x: ordered[0].cx,
          y: ordered[0].cy,
          faceHeight: ordered[0].faceHeight,
        };
        trackBotRaw[i] = {
          t: det.t,
          x: ordered[1].cx,
          y: ordered[1].cy,
          faceHeight: ordered[1].faceHeight,
        };
      } else {
        const dA =
          Math.hypot(f0.cx - prevTop.cx, f0.cy - prevTop.cy) +
          Math.hypot(f1.cx - prevBot.cx, f1.cy - prevBot.cy);
        const dB =
          Math.hypot(f1.cx - prevTop.cx, f1.cy - prevTop.cy) +
          Math.hypot(f0.cx - prevBot.cx, f0.cy - prevBot.cy);
        const topFace = dA <= dB ? f0 : f1;
        const botFace = dA <= dB ? f1 : f0;
        trackTopRaw[i] = {
          t: det.t,
          x: topFace.cx,
          y: topFace.cy,
          faceHeight: topFace.faceHeight,
        };
        trackBotRaw[i] = {
          t: det.t,
          x: botFace.cx,
          y: botFace.cy,
          faceHeight: botFace.faceHeight,
        };
      }
      prevTop = { cx: trackTopRaw[i]!.x, cy: trackTopRaw[i]!.y };
      prevBot = { cx: trackBotRaw[i]!.x, cy: trackBotRaw[i]!.y };
    } else if (det.faces.length === 1) {
      const f = det.faces[0];
      if (prevTop && prevBot) {
        const distTop = Math.hypot(f.cx - prevTop.cx, f.cy - prevTop.cy);
        const distBot = Math.hypot(f.cx - prevBot.cx, f.cy - prevBot.cy);
        if (distTop <= distBot) {
          trackTopRaw[i] = { t: det.t, x: f.cx, y: f.cy, faceHeight: f.faceHeight };
          prevTop = { cx: f.cx, cy: f.cy };
        } else {
          trackBotRaw[i] = { t: det.t, x: f.cx, y: f.cy, faceHeight: f.faceHeight };
          prevBot = { cx: f.cx, cy: f.cy };
        }
      } else if (f.cx <= 0.5) {
        trackTopRaw[i] = { t: det.t, x: f.cx, y: f.cy, faceHeight: f.faceHeight };
        prevTop = { cx: f.cx, cy: f.cy };
      } else {
        trackBotRaw[i] = { t: det.t, x: f.cx, y: f.cy, faceHeight: f.faceHeight };
        prevBot = { cx: f.cx, cy: f.cy };
      }
    }
  }

  const topInterp = interpolateMissingPoints(trackTopRaw, times, 0.28, 0.42);
  const botInterp = interpolateMissingPoints(trackBotRaw, times, 0.72, 0.42);

  return {
    top: smoothKeyframes(topInterp),
    bottom: smoothKeyframes(botInterp),
  };
}

export function createDefaultSplitScreenConfig(): SplitScreenConfig {
  return {
    top: {
      offsetX: 0,
      offsetY: 0,
      zoom: 1,
      keyframes: [{ t: 0, x: 0.28, y: 0.42, faceHeight: 0.24 }],
    },
    bottom: {
      offsetX: 0,
      offsetY: 0,
      zoom: 1,
      keyframes: [{ t: 0, x: 0.72, y: 0.42, faceHeight: 0.24 }],
    },
    swapPositions: false,
    autoDetected: false,
  };
}

export async function detectSplitScreenTracks(
  videoPath: string,
  startTime: number,
  endTime: number,
  existing?: SplitScreenConfig
): Promise<SplitScreenConfig> {
  const { tempDir, frames } = await extractSampledFrames(
    videoPath,
    startTime,
    endTime,
    14
  );

  try {
    const detections = await detectFacesInFrames(frames);
    const { top, bottom } = buildTracksFromDetections(detections);

    return {
      top: {
        offsetX: existing?.top.offsetX ?? 0,
        offsetY: existing?.top.offsetY ?? 0,
        zoom: existing?.top.zoom ?? 1,
        keyframes: top,
      },
      bottom: {
        offsetX: existing?.bottom.offsetX ?? 0,
        offsetY: existing?.bottom.offsetY ?? 0,
        zoom: existing?.bottom.zoom ?? 1,
        keyframes: bottom,
      },
      swapPositions: existing?.swapPositions ?? false,
      autoDetected: true,
      detectedAt: new Date().toISOString(),
      ...(existing?.dynamicAnimation ? { dynamicAnimation: existing.dynamicAnimation } : {}),
    };
  } finally {
    await fs.promises
      .rm(tempDir, { recursive: true, force: true })
      .catch(() => undefined);
  }
}

function buildPiecewiseLinearExpr(
  points: Array<{ t: number; val: number }>
): string {
  if (points.length === 0) return '0';
  if (points.length === 1) return String(Math.round(points[0].val));

  // Deduplicate identical timestamps
  const clean: Array<{ t: number; val: number }> = [];
  for (const p of points) {
    if (clean.length === 0 || p.t > clean[clean.length - 1].t + 0.01) {
      clean.push(p);
    }
  }
  if (clean.length === 1) return String(Math.round(clean[0].val));

  let expr = String(Math.round(clean[clean.length - 1].val));
  for (let i = clean.length - 2; i >= 0; i--) {
    const p0 = clean[i];
    const p1 = clean[i + 1];
    const dt = Math.max(0.01, p1.t - p0.t).toFixed(3);
    const dv = Math.round(p1.val - p0.val);
    const v0 = Math.round(p0.val);
    const t0 = p0.t.toFixed(3);
    const t1 = p1.t.toFixed(3);
    const seg = dv === 0 ? `${v0}` : `${v0}+(${dv})*(t-${t0})/${dt}`;
    expr = `if(lt(t,${t1}),${seg},${expr})`;
  }
  return expr;
}

export function computePersonCropPlan(
  person: SplitPersonSettings,
  srcWidth: number,
  srcHeight: number,
  targetAspect: number = 1080 / 960
): {
  cropW: number;
  cropH: number;
  xExpr: string;
  yExpr: string;
} {
  const safeAspect = Math.max(0.2, targetAspect);
  const keyframes =
    person.keyframes && person.keyframes.length > 0
      ? person.keyframes
      : [{ t: 0, x: 0.5, y: 0.45, faceHeight: 0.24 }];

  const avgFaceH =
    keyframes.reduce((acc, k) => acc + (k.faceHeight || 0.24), 0) /
    keyframes.length;

  const zoom = Math.max(0.8, Math.min(2.2, person.zoom || 1));
  // Adapt base crop width to keep speaker isolated and comfortably framed
  const baseWidthFrac = Math.min(0.54, Math.max(0.34, avgFaceH * 2.35));
  let cropW = Math.round((srcWidth * baseWidthFrac) / zoom);
  cropW = Math.max(240, Math.min(srcWidth, cropW));
  let cropH = Math.round(cropW / safeAspect);

  if (cropH > srcHeight) {
    cropH = srcHeight;
    cropW = Math.min(srcWidth, Math.round(cropH * safeAspect));
  }

  // Ensure even dimensions for yuv420p encoding
  cropW = Math.max(2, cropW - (cropW % 2));
  cropH = Math.max(2, cropH - (cropH % 2));

  const maxCropX = Math.max(0, srcWidth - cropW);
  const maxCropY = Math.max(0, srcHeight - cropH);

  const xPoints = keyframes.map((k) => {
    const cx = Math.max(0, Math.min(1, k.x + (person.offsetX || 0)));
    const px = Math.max(0, Math.min(maxCropX, cx * srcWidth - cropW / 2));
    return { t: k.t, val: px };
  });

  const yPoints = keyframes.map((k) => {
    const cy = Math.max(0, Math.min(1, k.y + (person.offsetY || 0)));
    // Guarantee headroom above the estimated face top
    const faceTopPx = Math.max(0, (k.y - k.faceHeight * 0.62) * srcHeight);
    const desiredHeadroom = Math.max(12, Math.round(cropH * 0.1));
    let py = cy * srcHeight - cropH * 0.45;
    if (py > faceTopPx - desiredHeadroom && (person.offsetY || 0) === 0) {
      py = Math.max(0, faceTopPx - desiredHeadroom);
    }
    py = Math.max(0, Math.min(maxCropY, py));
    return { t: k.t, val: py };
  });

  return {
    cropW,
    cropH,
    xExpr: buildPiecewiseLinearExpr(xPoints),
    yExpr: buildPiecewiseLinearExpr(yPoints),
  };
}
