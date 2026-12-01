import { execFile } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import { localVisionProvider } from '../providers.ts';
import type { GamingFacecamMode } from '../types.ts';
import {
  CANDIDATE_CAM_ZONES,
  type VisualScanSummary,
} from './VisualStreamAnalyzer.ts';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

export interface FacecamDetectionResult {
  detected: boolean;
  confidence: number; // 0..1
  zoneIndex: number; // -1 if none or refined via vision
  box: { x: number; y: number; width: number; height: number };
  facesCount: number;
  usedVisionWorker: boolean;
}

function clamp01(val: number): number {
  return Math.max(0, Math.min(1, Number(val.toFixed(4))));
}

async function tryVisionFaceOverlayCheck(
  mediaPath: string,
  startTime: number,
  durationSec: number
): Promise<{
  usedVisionWorker: boolean;
  cornerBox?: { x: number; y: number; width: number; height: number };
  confidence: number;
  facesCount: number;
}> {
  if (!process.env.AI_WORKER_URL) {
    return { usedVisionWorker: false, confidence: 0, facesCount: 0 };
  }

  const count = Math.min(6, Math.max(3, Math.floor(durationSec / 8) + 2));
  const tempDir = await fs.promises.mkdtemp(
    path.join(os.tmpdir(), `gaming-cam-${crypto.randomUUID().slice(0, 6)}-`)
  );

  try {
    const frames: Array<{ t: number; filePath: string }> = [];
    for (let i = 0; i < count; i++) {
      const relT = ((i + 0.5) / count) * durationSec;
      const absT = startTime + relT;
      const outPath = path.join(tempDir, `f_${i}.jpg`);
      await execFileAsync(
        FFMPEG_PATH,
        ['-y', '-ss', absT.toFixed(2), '-i', mediaPath, '-vframes', '1', '-vf', 'scale=640:-2', '-q:v', '4', outPath],
        { maxBuffer: 4 * 1024 * 1024 }
      ).catch(() => undefined);
      if (fs.existsSync(outPath)) {
        frames.push({ t: Number(relT.toFixed(2)), filePath: outPath });
      }
    }

    if (!frames.length) {
      return { usedVisionWorker: false, confidence: 0, facesCount: 0 };
    }

    const detected = await localVisionProvider.detectFaces(frames);
    // Group faces by spatial persistence (ignore transient center-screen NPCs)
    const anchors: Array<{
      cx: number;
      cy: number;
      w: number;
      h: number;
      hits: number;
    }> = [];

    for (const frame of detected) {
      for (const face of frame.faces) {
        const cx = (face.xmin + face.xmax) / 2;
        const cy = (face.ymin + face.ymax) / 2;
        const fw = face.xmax - face.xmin;
        const fh = face.ymax - face.ymin;
        // Streamer facecam overlays rarely sit dead-center unless full-camera react; prioritize corner/side persistence
        const existing = anchors.find(
          (a) => Math.hypot(a.cx - cx, a.cy - cy) < 0.11
        );
        if (existing) {
          existing.cx = (existing.cx * existing.hits + cx) / (existing.hits + 1);
          existing.cy = (existing.cy * existing.hits + cy) / (existing.hits + 1);
          existing.w = Math.max(existing.w, fw);
          existing.h = Math.max(existing.h, fh);
          existing.hits++;
        } else {
          anchors.push({ cx, cy, w: fw, h: fh, hits: 1 });
        }
      }
    }

    const persistent = anchors
      .filter((a) => a.hits >= Math.max(2, Math.floor(frames.length * 0.45)))
      .sort((a, b) => {
        const aCorner = a.cx < 0.34 || a.cx > 0.66 ? 1 : 0;
        const bCorner = b.cx < 0.34 || b.cx > 0.66 ? 1 : 0;
        if (aCorner !== bCorner) return bCorner - aCorner;
        return b.hits - a.hits;
      });

    if (!persistent.length) {
      return { usedVisionWorker: true, confidence: 0, facesCount: 0 };
    }

    const best = persistent[0];
    const boxW = Math.max(0.2, Math.min(0.42, best.w * 2.2));
    const boxH = Math.max(0.24, Math.min(0.48, best.h * 2.2));
    const x = clamp01(Math.max(0, Math.min(1 - boxW, best.cx - boxW / 2)));
    const y = clamp01(Math.max(0, Math.min(1 - boxH, best.cy - boxH * 0.44)));

    return {
      usedVisionWorker: true,
      cornerBox: { x, y, width: clamp01(boxW), height: clamp01(boxH) },
      confidence: Math.min(0.98, best.hits / frames.length),
      facesCount: persistent.length,
    };
  } finally {
    await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function detectFacecamRegion(
  mediaPath: string,
  startTime: number,
  durationSec: number,
  visualScan: VisualScanSummary,
  useFacecamMode: GamingFacecamMode = 'auto'
): Promise<FacecamDetectionResult> {
  if (useFacecamMode === 'off') {
    return {
      detected: false,
      confidence: 0,
      zoneIndex: -1,
      box: { x: 0.68, y: 0.58, width: 0.29, height: 0.39 },
      facesCount: 0,
      usedVisionWorker: false,
    };
  }

  const vision = await tryVisionFaceOverlayCheck(mediaPath, startTime, durationSec).catch(
    () => ({ usedVisionWorker: false, confidence: 0, facesCount: 0 } as {
      usedVisionWorker: boolean;
      cornerBox?: { x: number; y: number; width: number; height: number };
      confidence: number;
      facesCount: number;
    })
  );

  // Evaluate corner overlay persistence from the single-pass visual scan
  const sampleCount = Math.max(1, visualScan.samples.length);
  const scoredZones = CANDIDATE_CAM_ZONES.map((zone, zoneIndex) => {
    let skinPresenceFrames = 0;
    let steadyMotionFrames = 0;
    let avgBorder = 0;
    let avgSkin = 0;

    for (const s of visualScan.samples) {
      const stat = s.zoneStats[zoneIndex];
      if (!stat) continue;
      if (stat.skinRatio >= 0.045) skinPresenceFrames++;
      if (stat.motion >= 0.6 && stat.motion <= 24) steadyMotionFrames++;
      avgBorder += stat.borderStrength;
      avgSkin += stat.skinRatio;
    }

    avgBorder /= sampleCount;
    avgSkin /= sampleCount;

    const skinPersistence = skinPresenceFrames / sampleCount;
    const motionPersistence = steadyMotionFrames / sampleCount;
    const borderScore = Math.min(1, avgBorder / 42);

    // A persistent webcam overlay scores high on steady skin + rectangular boundary + local motion
    const heuristicScore =
      skinPersistence * 0.45 +
      Math.min(1, avgSkin * 5) * 0.25 +
      motionPersistence * 0.2 +
      borderScore * 0.1;

    return {
      zoneIndex,
      zone,
      score: heuristicScore,
      skinPersistence,
      avgSkin,
    };
  }).sort((a, b) => b.score - a.score);

  const bestZone = scoredZones[0];

  if (vision.cornerBox && vision.confidence >= 0.5) {
    // Find nearest candidate zone index for fast per-second facial reaction correlation
    const vcx = vision.cornerBox.x + vision.cornerBox.width / 2;
    const vcy = vision.cornerBox.y + vision.cornerBox.height / 2;
    let nearestIdx = bestZone?.zoneIndex ?? 3;
    let nearestDist = Infinity;
    CANDIDATE_CAM_ZONES.forEach((z, idx) => {
      const dist = Math.hypot(z.x + z.width / 2 - vcx, z.y + z.height / 2 - vcy);
      if (dist < nearestDist) {
        nearestDist = dist;
        nearestIdx = idx;
      }
    });

    return {
      detected: true,
      confidence: Number(Math.max(vision.confidence, bestZone?.score ?? 0.5).toFixed(2)),
      zoneIndex: nearestIdx,
      box: vision.cornerBox,
      facesCount: vision.facesCount,
      usedVisionWorker: true,
    };
  }

  const detectedByHeuristic =
    useFacecamMode === 'always' ||
    (bestZone && bestZone.score >= 0.44 && bestZone.skinPersistence >= 0.35);

  if (detectedByHeuristic && bestZone) {
    return {
      detected: true,
      confidence: Number(Math.min(0.95, Math.max(0.5, bestZone.score)).toFixed(2)),
      zoneIndex: bestZone.zoneIndex,
      box: {
        x: bestZone.zone.x,
        y: bestZone.zone.y,
        width: bestZone.zone.width,
        height: bestZone.zone.height,
      },
      facesCount: 1,
      usedVisionWorker: vision.usedVisionWorker,
    };
  }

  return {
    detected: false,
    confidence: Number((bestZone?.score ?? 0).toFixed(2)),
    zoneIndex: -1,
    box: { x: 0.68, y: 0.58, width: 0.29, height: 0.39 },
    facesCount: 0,
    usedVisionWorker: vision.usedVisionWorker,
  };
}
