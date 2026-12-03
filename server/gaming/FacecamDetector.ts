import { execFile } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import {
  detectExactWebcamOverlayBox,
  selectPersistentCornerFaces,
  type WebcamFaceSeed,
} from '../core/WebcamBorderDetector.ts';
import { localVisionProvider } from '../providers.ts';
import { detectNeuralFacesInRegionOnVideoFrames } from '../smartlayout/LocalNeuralFaceDetector.ts';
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
  faceAnchor?: { cx: number; cy: number; height: number };
  facesCount: number;
  usedVisionWorker: boolean;
}

function clamp01(val: number): number {
  return Math.max(0, Math.min(1, Number(val.toFixed(4))));
}

function buildSampleTimestamps(startTime: number, durationSec: number, count = 4): number[] {
  const safeDur = Math.max(0.5, durationSec);
  const fracs = count === 4 ? [0.16, 0.38, 0.62, 0.84] : [0.2, 0.5, 0.8];
  const raw = fracs.map((f) =>
    Number((startTime + Math.max(0.1, Math.min(Math.max(0.2, safeDur - 0.1), f * safeDur))).toFixed(2))
  );
  return [...new Set(raw)];
}

async function tryVisionFaceOverlayCheck(
  mediaPath: string,
  startTime: number,
  durationSec: number,
  srcWidth: number,
  srcHeight: number
): Promise<{
  usedVisionWorker: boolean;
  cornerBox?: { x: number; y: number; width: number; height: number };
  faceAnchor?: { cx: number; cy: number; height: number };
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
    const sampleTimes: number[] = [];
    for (let i = 0; i < count; i++) {
      const relT = ((i + 0.5) / count) * durationSec;
      const absT = startTime + relT;
      sampleTimes.push(Number(absT.toFixed(2)));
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
      seeds: WebcamFaceSeed[];
    }> = [];

    for (const frame of detected) {
      for (const face of frame.faces) {
        const cx = (face.xmin + face.xmax) / 2;
        const cy = (face.ymin + face.ymax) / 2;
        const fw = face.xmax - face.xmin;
        const fh = face.ymax - face.ymin;
        const seed: WebcamFaceSeed = {
          xmin: face.xmin,
          ymin: face.ymin,
          xmax: face.xmax,
          ymax: face.ymax,
          score: 0.9,
        };
        const existing = anchors.find(
          (a) => Math.hypot(a.cx - cx, a.cy - cy) < 0.11
        );
        if (existing) {
          existing.cx = (existing.cx * existing.hits + cx) / (existing.hits + 1);
          existing.cy = (existing.cy * existing.hits + cy) / (existing.hits + 1);
          existing.w = Math.max(existing.w, fw);
          existing.h = Math.max(existing.h, fh);
          existing.hits++;
          existing.seeds.push(seed);
        } else {
          anchors.push({ cx, cy, w: fw, h: fh, hits: 1, seeds: [seed] });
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
    const fallbackBox = { x, y, width: clamp01(boxW), height: clamp01(boxH) };

    const exact = await detectExactWebcamOverlayBox({
      mediaPath,
      timestamps: sampleTimes,
      srcWidth,
      srcHeight,
      faces: best.seeds,
      fallbackSeed: fallbackBox,
    }).catch(() => null);

    return {
      usedVisionWorker: true,
      cornerBox: exact
        ? { x: exact.x, y: exact.y, width: exact.width, height: exact.height }
        : fallbackBox,
      faceAnchor: {
        cx: clamp01(best.cx),
        cy: clamp01(best.cy),
        height: clamp01(best.h),
      },
      confidence: Math.min(0.98, best.hits / frames.length),
      facesCount: persistent.length,
    };
  } finally {
    await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function tryLocalNeuralCornerFacecamCheck(params: {
  mediaPath: string;
  timestamps: number[];
  srcWidth: number;
  srcHeight: number;
  scoredZones: Array<{
    zoneIndex: number;
    zone: (typeof CANDIDATE_CAM_ZONES)[number];
    score: number;
  }>;
  scanAllQuadrants: boolean;
}): Promise<{
  cornerBox?: { x: number; y: number; width: number; height: number };
  faceAnchor?: { cx: number; cy: number; height: number };
  confidence: number;
  facesCount: number;
}> {
  const { mediaPath, timestamps, srcWidth, srcHeight, scoredZones, scanAllQuadrants } = params;
  if (!timestamps.length) {
    return { confidence: 0, facesCount: 0 };
  }

  const candidateQuads: Array<{ id: string; region: { x: number; y: number; width: number; height: number } }> = [
    { id: 'top-left', region: { x: 0.0, y: 0.0, width: 0.42, height: 0.50 } },
    { id: 'top-right', region: { x: 0.58, y: 0.0, width: 0.42, height: 0.50 } },
    { id: 'bottom-left', region: { x: 0.0, y: 0.50, width: 0.42, height: 0.50 } },
    { id: 'bottom-right', region: { x: 0.58, y: 0.50, width: 0.42, height: 0.50 } },
  ];

  const topScored = scoredZones[0];
  if (topScored && (topScored.zone.id === 'mid-left' || topScored.zone.id === 'mid-right')) {
    candidateQuads.unshift({
      id: topScored.zone.id,
      region: {
        x: topScored.zone.x < 0.5 ? 0.0 : 0.58,
        y: 0.25,
        width: 0.42,
        height: 0.50,
      },
    });
  }

  const rankedQuads = candidateQuads
    .map((q) => {
      const rank = scoredZones.reduce((best, sz) => {
        const zcx = sz.zone.x + sz.zone.width * 0.5;
        const zcy = sz.zone.y + sz.zone.height * 0.5;
        const inX = zcx >= q.region.x && zcx <= q.region.x + q.region.width;
        const inY = zcy >= q.region.y - 0.06 && zcy <= q.region.y + q.region.height + 0.06;
        return inX && inY ? Math.max(best, sz.score) : best;
      }, 0);
      return { ...q, rank };
    })
    .sort((a, b) => b.rank - a.rank);

  const quadsToScan = scanAllQuadrants ? rankedQuads : rankedQuads.slice(0, 3);
  const minHits = timestamps.length >= 3 ? Math.max(2, Math.ceil(timestamps.length * 0.45)) : 1;

  for (const quad of quadsToScan) {
    try {
      const frames = await detectNeuralFacesInRegionOnVideoFrames({
        mediaPath,
        timestamps,
        region: quad.region,
        srcWidth,
        srcHeight,
      });

      const rawSeeds: WebcamFaceSeed[] = [];
      for (const frame of frames) {
        for (const face of frame.faces) {
          if (face.score < 0.48) continue;
          if (face.width >= 0.22 || face.height >= 0.34) continue;
          rawSeeds.push({
            xmin: face.xmin,
            ymin: face.ymin,
            xmax: face.xmax,
            ymax: face.ymax,
            score: face.score,
          });
        }
      }

      if (!rawSeeds.length) continue;

      const persistentFaces = selectPersistentCornerFaces(rawSeeds, timestamps.length);
      if (!persistentFaces.length) continue;

      const primary = persistentFaces[0];
      const primaryCx = (primary.xmin + primary.xmax) * 0.5;
      const primaryCy = (primary.ymin + primary.ymax) * 0.5;
      const matchingHits = rawSeeds.filter((s) => {
        const scx = (s.xmin + s.xmax) * 0.5;
        const scy = (s.ymin + s.ymax) * 0.5;
        return Math.hypot(scx - primaryCx, scy - primaryCy) < 0.1;
      }).length;

      if (matchingHits < minHits && (primary.score ?? 0) < 0.72) {
        continue;
      }

      const exactBox = await detectExactWebcamOverlayBox({
        mediaPath,
        timestamps,
        srcWidth,
        srcHeight,
        faces: rawSeeds,
      });

      if (!exactBox) continue;

      const hitConfidence = Math.min(
        0.98,
        Math.max(0.68, (matchingHits / Math.max(1, timestamps.length)) * 0.65 + (primary.score ?? 0.7) * 0.35)
      );

      return {
        cornerBox: {
          x: exactBox.x,
          y: exactBox.y,
          width: exactBox.width,
          height: exactBox.height,
        },
        faceAnchor: {
          cx: clamp01(primaryCx),
          cy: clamp01(primaryCy),
          height: clamp01(Math.max(0.04, primary.ymax - primary.ymin)),
        },
        confidence: hitConfidence,
        facesCount: persistentFaces.length,
      };
    } catch {
      // Non-fatal: continue scanning next candidate quadrant
    }
  }

  return { confidence: 0, facesCount: 0 };
}

export async function detectFacecamRegion(
  mediaPath: string,
  startTime: number,
  durationSec: number,
  visualScan: VisualScanSummary,
  useFacecamMode: GamingFacecamMode = 'auto',
  srcWidth = 1920,
  srcHeight = 1080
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
  const sampleTimestamps = buildSampleTimestamps(startTime, durationSec, 4);

  const vision = await tryVisionFaceOverlayCheck(
    mediaPath,
    startTime,
    durationSec,
    srcWidth,
    srcHeight
  ).catch(
    () => ({ usedVisionWorker: false, confidence: 0, facesCount: 0 } as {
      usedVisionWorker: boolean;
      cornerBox?: { x: number; y: number; width: number; height: number };
      faceAnchor?: { cx: number; cy: number; height: number };
      confidence: number;
      facesCount: number;
    })
  );

  if (vision.cornerBox && vision.confidence >= 0.5) {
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
      ...(vision.faceAnchor ? { faceAnchor: vision.faceAnchor } : {}),
      facesCount: vision.facesCount,
      usedVisionWorker: true,
    };
  }

  // Local BlazeFace corner detection + exact rectangular border snapping when AI_WORKER_URL is unset
  if (!vision.usedVisionWorker) {
    const localNeural = await tryLocalNeuralCornerFacecamCheck({
      mediaPath,
      timestamps: sampleTimestamps,
      srcWidth,
      srcHeight,
      scoredZones,
      scanAllQuadrants: useFacecamMode === 'always' || (bestZone?.score ?? 0) >= 0.3,
    }).catch(() => ({ confidence: 0, facesCount: 0 } as {
      cornerBox?: { x: number; y: number; width: number; height: number };
      faceAnchor?: { cx: number; cy: number; height: number };
      confidence: number;
      facesCount: number;
    }));

    if (localNeural.cornerBox && localNeural.confidence >= 0.5) {
      const vcx = localNeural.cornerBox.x + localNeural.cornerBox.width / 2;
      const vcy = localNeural.cornerBox.y + localNeural.cornerBox.height / 2;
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
        confidence: Number(Math.max(localNeural.confidence, bestZone?.score ?? 0.5).toFixed(2)),
        zoneIndex: nearestIdx,
        box: localNeural.cornerBox,
        ...(localNeural.faceAnchor ? { faceAnchor: localNeural.faceAnchor } : {}),
        facesCount: localNeural.facesCount,
        usedVisionWorker: false,
      };
    }
  }

  const detectedByHeuristic =
    useFacecamMode === 'always' ||
    (bestZone && bestZone.score >= 0.44 && bestZone.skinPersistence >= 0.35);

  if (detectedByHeuristic && bestZone) {
    const exactFallback = await detectExactWebcamOverlayBox({
      mediaPath,
      timestamps: sampleTimestamps,
      srcWidth,
      srcHeight,
      faces: [],
      fallbackSeed: bestZone.zone,
    }).catch(() => null);

    const resolvedBox = exactFallback
      ? {
          x: exactFallback.x,
          y: exactFallback.y,
          width: exactFallback.width,
          height: exactFallback.height,
        }
      : {
          x: bestZone.zone.x,
          y: bestZone.zone.y,
          width: bestZone.zone.width,
          height: bestZone.zone.height,
        };

    return {
      detected: true,
      confidence: Number(Math.min(0.95, Math.max(0.5, bestZone.score)).toFixed(2)),
      zoneIndex: bestZone.zoneIndex,
      box: resolvedBox,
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
