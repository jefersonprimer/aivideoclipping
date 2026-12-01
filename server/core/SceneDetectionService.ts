import { execFile, spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

export const VISUAL_SAMPLE_W = 160;
export const VISUAL_SAMPLE_H = 90;

export interface CandidateCamZone {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export const CANDIDATE_CAM_ZONES: CandidateCamZone[] = [
  { id: 'top-left', x: 0.015, y: 0.025, width: 0.27, height: 0.34 },
  { id: 'top-right', x: 0.715, y: 0.025, width: 0.27, height: 0.34 },
  { id: 'bottom-left', x: 0.015, y: 0.61, width: 0.27, height: 0.36 },
  { id: 'bottom-right', x: 0.715, y: 0.61, width: 0.27, height: 0.36 },
  { id: 'mid-left', x: 0.015, y: 0.32, width: 0.27, height: 0.36 },
  { id: 'mid-right', x: 0.715, y: 0.32, width: 0.27, height: 0.36 },
];

export interface GridMotionSample {
  t: number;
  // 4 columns x 3 rows normalized motion (0..255 scale)
  gridMotion: number[];
  // Per candidate cam zone: [motion, skinRatio, borderStrength]
  zoneStats: Array<{
    motion: number;
    skinRatio: number;
    borderStrength: number;
  }>;
  avgLumaDelta: number;
  sceneCutScore: number;
}

export interface VisualScanSummary {
  sampleFps: number;
  frameCount: number;
  samples: GridMotionSample[];
}

export interface SecondSceneEvent {
  t: number;
  motionScore: number; // 0..100
  sceneCutScore: number; // 0..100
  isSceneCut: boolean;
  avgLumaDelta: number;
  focusX: number; // 0..1 visual salience center X
  focusY: number; // 0..1 visual salience center Y
  isStatic: boolean;
}

export interface SceneTimeline {
  durationSec: number;
  avgMotionScore: number;
  staticRatio: number;
  sceneChanges: number[];
  sceneCutRatePerMin: number;
  events: SecondSceneEvent[];
}

function isLikelySkinRgb(r: number, g: number, b: number): boolean {
  if (r <= 65 || g <= 35 || b <= 20) return false;
  if (r <= g || r <= b) return false;
  if (Math.abs(r - g) < 12) return false;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max - min > 15;
}

/**
 * Streams 160x90 rgb24 frames from FFmpeg in bounded O(1) memory.
 * Safe for multi-hour VODs, podcasts, documentaries, and livestreams.
 */
export async function scanVideoVisualStream(
  mediaPath: string,
  startTime: number,
  durationSec: number
): Promise<VisualScanSummary> {
  const safeDur = Math.max(1, durationSec);
  // 1 fps up to 40 minutes, 0.5 fps for multi-hour videos to guarantee bounded CPU/RAM
  const sampleFps = safeDur > 2400 ? 0.5 : 1;
  const frameBytes = VISUAL_SAMPLE_W * VISUAL_SAMPLE_H * 3;

  return new Promise((resolve, reject) => {
    const args = [
      '-v',
      'error',
      ...(startTime > 0 ? ['-ss', String(startTime)] : []),
      '-t',
      String(safeDur),
      '-i',
      mediaPath,
      '-an',
      '-vf',
      `fps=${sampleFps},scale=${VISUAL_SAMPLE_W}:${VISUAL_SAMPLE_H},format=rgb24`,
      '-f',
      'rawvideo',
      'pipe:1',
    ];

    const proc = spawn(FFMPEG_PATH, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const samples: GridMotionSample[] = [];
    let pending: Buffer = Buffer.alloc(0);
    let prevFrame: Buffer | null = null;
    let frameIndex = 0;
    let errTail = '';

    const processFrame = (frame: Buffer) => {
      const t = Number((frameIndex / sampleFps).toFixed(2));
      const gridMotion = new Array<number>(12).fill(0);
      const gridCounts = new Array<number>(12).fill(0);

      let totalLumaDelta = 0;
      let totalPixels = 0;
      let highChangePixels = 0;

      for (let y = 0; y < VISUAL_SAMPLE_H; y += 2) {
        const gy = Math.min(2, Math.floor((y / VISUAL_SAMPLE_H) * 3));
        for (let x = 0; x < VISUAL_SAMPLE_W; x += 2) {
          const gx = Math.min(3, Math.floor((x / VISUAL_SAMPLE_W) * 4));
          const idx = (y * VISUAL_SAMPLE_W + x) * 3;
          const r = frame[idx];
          const g = frame[idx + 1];
          const b = frame[idx + 2];

          let diff = 0;
          if (prevFrame) {
            const pr = prevFrame[idx];
            const pg = prevFrame[idx + 1];
            const pb = prevFrame[idx + 2];
            diff = (Math.abs(r - pr) + Math.abs(g - pg) + Math.abs(b - pb)) / 3;
            const prevLuma = 0.299 * pr + 0.587 * pg + 0.114 * pb;
            const currLuma = 0.299 * r + 0.587 * g + 0.114 * b;
            totalLumaDelta += Math.abs(currLuma - prevLuma);
            if (diff > 28) highChangePixels++;
          }

          const cell = gy * 4 + gx;
          gridMotion[cell] += diff;
          gridCounts[cell]++;
          totalPixels++;
        }
      }

      for (let c = 0; c < 12; c++) {
        gridMotion[c] = gridCounts[c] > 0 ? Number((gridMotion[c] / gridCounts[c]).toFixed(2)) : 0;
      }

      const zoneStats = CANDIDATE_CAM_ZONES.map((zone) => {
        const x0 = Math.max(1, Math.floor(zone.x * VISUAL_SAMPLE_W));
        const y0 = Math.max(1, Math.floor(zone.y * VISUAL_SAMPLE_H));
        const x1 = Math.min(VISUAL_SAMPLE_W - 2, Math.ceil((zone.x + zone.width) * VISUAL_SAMPLE_W));
        const y1 = Math.min(VISUAL_SAMPLE_H - 2, Math.ceil((zone.y + zone.height) * VISUAL_SAMPLE_H));

        let motionSum = 0;
        let skinHits = 0;
        let zoneCount = 0;
        let borderGrad = 0;
        let borderCount = 0;

        for (let y = y0; y < y1; y += 2) {
          for (let x = x0; x < x1; x += 2) {
            const idx = (y * VISUAL_SAMPLE_W + x) * 3;
            const r = frame[idx];
            const g = frame[idx + 1];
            const b = frame[idx + 2];

            if (isLikelySkinRgb(r, g, b)) skinHits++;
            if (prevFrame) {
              motionSum +=
                (Math.abs(r - prevFrame[idx]) +
                  Math.abs(g - prevFrame[idx + 1]) +
                  Math.abs(b - prevFrame[idx + 2])) /
                3;
            }
            zoneCount++;
          }
        }

        for (let x = x0; x <= x1; x += 3) {
          const topIn = (y0 * VISUAL_SAMPLE_W + x) * 3;
          const topOut = (Math.max(0, y0 - 2) * VISUAL_SAMPLE_W + x) * 3;
          borderGrad +=
            Math.abs(frame[topIn] - frame[topOut]) +
            Math.abs(frame[topIn + 1] - frame[topOut + 1]) +
            Math.abs(frame[topIn + 2] - frame[topOut + 2]);
          const botIn = (y1 * VISUAL_SAMPLE_W + x) * 3;
          const botOut = (Math.min(VISUAL_SAMPLE_H - 1, y1 + 2) * VISUAL_SAMPLE_W + x) * 3;
          borderGrad +=
            Math.abs(frame[botIn] - frame[botOut]) +
            Math.abs(frame[botIn + 1] - frame[botOut + 1]) +
            Math.abs(frame[botIn + 2] - frame[botOut + 2]);
          borderCount += 6;
        }

        return {
          motion: zoneCount > 0 ? Number((motionSum / zoneCount).toFixed(2)) : 0,
          skinRatio: zoneCount > 0 ? Number((skinHits / zoneCount).toFixed(4)) : 0,
          borderStrength: borderCount > 0 ? Number((borderGrad / borderCount).toFixed(2)) : 0,
        };
      });

      const avgLumaDelta = totalPixels > 0 ? Number((totalLumaDelta / totalPixels).toFixed(2)) : 0;
      const sceneCutScore =
        totalPixels > 0 ? Math.min(100, Math.round((highChangePixels / totalPixels) * 140)) : 0;

      samples.push({
        t,
        gridMotion,
        zoneStats,
        avgLumaDelta,
        sceneCutScore,
      });

      prevFrame = Buffer.from(frame);
      frameIndex++;
    };

    proc.stdout.on('data', (chunk: Buffer) => {
      pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
      while (pending.length >= frameBytes) {
        const frame = pending.subarray(0, frameBytes);
        pending = pending.subarray(frameBytes);
        processFrame(frame);
      }
    });

    proc.stderr.on('data', (chunk: Buffer) => {
      errTail = (errTail + chunk.toString('utf8')).slice(-1000);
    });

    proc.on('error', (err) => reject(err));
    proc.on('close', (code) => {
      if (code !== 0 && samples.length === 0) {
        reject(new Error(errTail || `FFmpeg visual scan saiu com código ${code}`));
        return;
      }
      resolve({
        sampleFps,
        frameCount: samples.length,
        samples,
      });
    });
  });
}

/**
 * Builds a clean per-second scene change & visual saliency timeline from the low-RAM visual scan.
 */
export function buildSceneTimeline(
  visualScan: VisualScanSummary,
  durationSec: number
): SceneTimeline {
  const safeDur = Math.max(1, Math.ceil(durationSec));
  if (!visualScan.samples.length) {
    return {
      durationSec,
      avgMotionScore: 20,
      staticRatio: 0,
      sceneChanges: [],
      sceneCutRatePerMin: 0,
      events: Array.from({ length: safeDur }, (_, t) => ({
        t,
        motionScore: 20,
        sceneCutScore: 0,
        isSceneCut: false,
        avgLumaDelta: 0,
        focusX: 0.5,
        focusY: 0.5,
        isStatic: false,
      })),
    };
  }

  const events: SecondSceneEvent[] = [];
  const sceneChanges: number[] = [];
  let motionSum = 0;
  let staticCount = 0;

  for (let sec = 0; sec < safeDur; sec++) {
    const sampleIdx = Math.min(
      visualScan.samples.length - 1,
      Math.max(0, Math.round(sec * visualScan.sampleFps))
    );
    const sample = visualScan.samples[sampleIdx];

    let weightedX = 0;
    let weightedY = 0;
    let totalWeight = 0;
    let cellSum = 0;

    for (let gy = 0; gy < 3; gy++) {
      for (let gx = 0; gx < 4; gx++) {
        const cell = gy * 4 + gx;
        const m = sample.gridMotion[cell] ?? 0;
        cellSum += m;
        const cx = (gx + 0.5) / 4;
        const cy = (gy + 0.5) / 3;
        const w = m + 0.25;
        weightedX += cx * w;
        weightedY += cy * w;
        totalWeight += w;
      }
    }

    const avgCellMotion = cellSum / 12;
    const motionScore = Math.round(Math.max(0, Math.min(100, avgCellMotion * 4.2)));
    const focusX = totalWeight > 0 ? Number((weightedX / totalWeight).toFixed(3)) : 0.5;
    const focusY = totalWeight > 0 ? Number((weightedY / totalWeight).toFixed(3)) : 0.5;
    const isStatic = avgCellMotion < 2.2;
    const isSceneCut = sample.sceneCutScore >= 42 || sample.avgLumaDelta >= 15;

    if (isStatic) staticCount++;
    motionSum += motionScore;
    if (isSceneCut && (sceneChanges.length === 0 || sec - sceneChanges[sceneChanges.length - 1] >= 2)) {
      sceneChanges.push(sec);
    }

    events.push({
      t: sec,
      motionScore,
      sceneCutScore: sample.sceneCutScore,
      isSceneCut,
      avgLumaDelta: sample.avgLumaDelta,
      focusX,
      focusY,
      isStatic,
    });
  }

  const sceneCutRatePerMin = Number(((sceneChanges.length / Math.max(1, durationSec)) * 60).toFixed(2));

  return {
    durationSec,
    avgMotionScore: Math.round(motionSum / Math.max(1, events.length)),
    staticRatio: Number((staticCount / Math.max(1, events.length)).toFixed(3)),
    sceneChanges,
    sceneCutRatePerMin,
    events,
  };
}

/**
 * Extracts bounded 640px candidate frames ONLY around specified intervals so long videos
 * never overwhelm CPU/RAM. Caller must clean up tempDir or pass a callback.
 */
export async function withCandidateFrames<T>(
  mediaPath: string,
  timestampsSec: number[],
  action: (frames: Array<{ t: number; filePath: string }>) => Promise<T>
): Promise<T> {
  const tempDir = await fs.promises.mkdtemp(
    path.join(os.tmpdir(), `core-frames-${crypto.randomUUID().slice(0, 6)}-`)
  );
  try {
    const uniqueTimes = [...new Set(timestampsSec.map((t) => Math.max(0, Number(t.toFixed(2)))))].slice(0, 24);
    const frames: Array<{ t: number; filePath: string }> = [];
    for (let i = 0; i < uniqueTimes.length; i++) {
      const absT = uniqueTimes[i];
      const outPath = path.join(tempDir, `f_${String(i).padStart(3, '0')}.jpg`);
      await execFileAsync(
        FFMPEG_PATH,
        ['-y', '-ss', absT.toFixed(2), '-i', mediaPath, '-vframes', '1', '-vf', 'scale=640:-2', '-q:v', '4', outPath],
        { maxBuffer: 4 * 1024 * 1024 }
      ).catch(() => undefined);
      if (fs.existsSync(outPath)) {
        frames.push({ t: absT, filePath: outPath });
      }
    }
    return await action(frames);
  } finally {
    await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
