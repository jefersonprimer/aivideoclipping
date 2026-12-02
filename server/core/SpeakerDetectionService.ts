import { localVisionProvider } from '../providers.ts';
import { detectNeuralFacesOnVideoFrames } from '../smartlayout/LocalNeuralFaceDetector.ts';
import type { TranscriptSegment } from '../types.ts';
import {
  CANDIDATE_CAM_ZONES,
  type VisualScanSummary,
  withCandidateFrames,
} from './SceneDetectionService.ts';

export interface TrackedFaceCluster {
  id: string;
  cx: number;
  cy: number;
  width: number;
  height: number;
  hits: number;
  persistence: number; // 0..1
  isCornerOverlay: boolean;
}

export interface WindowSpeakerAnalysis {
  hasFaces: boolean;
  estimatedSpeakerCount: number;
  hasCornerWebcamOverlay: boolean;
  faces: TrackedFaceCluster[];
  usedVisionWorker: boolean;
  dominantFocusX: number;
  dominantFocusY: number;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, Number(v.toFixed(4))));
}

/**
 * Estimates speakers & face locations over a video window using candidate frame sampling
 * (640px frames when vision worker is available), local BlazeFace neural detection,
 * and lightweight skin/motion heuristic fallback when no faces were resolved.
 */
export async function detectSpeakersAndFacesForWindow(params: {
  mediaPath: string;
  startTime: number;
  durationSec: number;
  visualScan: VisualScanSummary;
  segments: TranscriptSegment[];
  maxSampleFrames?: number;
}): Promise<WindowSpeakerAnalysis> {
  const { mediaPath, startTime, durationSec, visualScan, segments, maxSampleFrames = 8 } = params;

  // Count distinct diarized speaker labels in segments if available
  const diarizedSpeakers = new Set<string>();
  for (const s of segments) {
    if (s.speaker) diarizedSpeakers.add(s.speaker);
    for (const sp of s.speakers ?? []) diarizedSpeakers.add(sp);
  }

  let usedVisionWorker = false;
  let usedNeuralDetector = false;
  const clusters: TrackedFaceCluster[] = [];

  if (process.env.AI_WORKER_URL) {
    const count = Math.min(maxSampleFrames, Math.max(3, Math.floor(durationSec / 10) + 3));
    const timestamps = Array.from({ length: count }, (_, idx) =>
      startTime + ((idx + 0.5) / count) * durationSec
    );

    try {
      const detectedFrames = await withCandidateFrames(mediaPath, timestamps, async (frames) => {
        if (!frames.length) return [];
        return localVisionProvider.detectFaces(frames);
      });

      if (detectedFrames.length > 0) {
        usedVisionWorker = true;
        const rawClusters: Array<{
          cx: number;
          cy: number;
          w: number;
          h: number;
          hits: number;
        }> = [];

        for (const frame of detectedFrames) {
          for (const face of frame.faces) {
            const cx = (face.xmin + face.xmax) / 2;
            const cy = (face.ymin + face.ymax) / 2;
            const fw = face.xmax - face.xmin;
            const fh = face.ymax - face.ymin;
            const existing = rawClusters.find((c) => Math.hypot(c.cx - cx, c.cy - cy) < 0.13);
            if (existing) {
              existing.cx = (existing.cx * existing.hits + cx) / (existing.hits + 1);
              existing.cy = (existing.cy * existing.hits + cy) / (existing.hits + 1);
              existing.w = Math.max(existing.w, fw);
              existing.h = Math.max(existing.h, fh);
              existing.hits++;
            } else {
              rawClusters.push({ cx, cy, w: fw, h: fh, hits: 1 });
            }
          }
        }

        const minHits = Math.max(1, Math.floor(detectedFrames.length * 0.3));
        const kept = rawClusters
          .filter((c) => c.hits >= minHits)
          .sort((a, b) => b.hits - a.hits)
          .slice(0, 6);

        kept.forEach((c, idx) => {
          const isCorner = (c.cx < 0.34 || c.cx > 0.66) && (c.cy < 0.38 || c.cy > 0.62) && c.w < 0.35;
          clusters.push({
            id: `person-${idx + 1}`,
            cx: clamp01(c.cx),
            cy: clamp01(c.cy),
            width: clamp01(c.w),
            height: clamp01(c.h),
            hits: c.hits,
            persistence: clamp01(c.hits / detectedFrames.length),
            isCornerOverlay: isCorner,
          });
        });
      }
    } catch {
      usedVisionWorker = false;
    }
  } else {
    const count = Math.min(5, Math.max(3, Math.floor(durationSec / 12) + 3));
    const timestamps = Array.from({ length: count }, (_, idx) =>
      Number((startTime + ((idx + 0.5) / count) * durationSec).toFixed(2))
    );

    try {
      const neuralFrames = await detectNeuralFacesOnVideoFrames({
        mediaPath,
        timestamps,
      });

      if (neuralFrames.length > 0) {
        usedNeuralDetector = true;
        const rawClusters: Array<{
          cx: number;
          cy: number;
          w: number;
          h: number;
          hits: number;
          maxScore: number;
        }> = [];

        for (const frame of neuralFrames) {
          for (const face of frame.faces) {
            const existing = rawClusters.find((c) => Math.hypot(c.cx - face.cx, c.cy - face.cy) < 0.14);
            if (existing) {
              existing.cx = (existing.cx * existing.hits + face.cx) / (existing.hits + 1);
              existing.cy = (existing.cy * existing.hits + face.cy) / (existing.hits + 1);
              existing.w = Math.max(existing.w, face.width);
              existing.h = Math.max(existing.h, face.height);
              existing.maxScore = Math.max(existing.maxScore, face.score);
              existing.hits++;
            } else {
              rawClusters.push({
                cx: face.cx,
                cy: face.cy,
                w: face.width,
                h: face.height,
                hits: 1,
                maxScore: face.score,
              });
            }
          }
        }

        const kept = rawClusters
          .filter((c) => c.hits >= 2 || c.maxScore >= 0.52)
          .sort((a, b) => b.hits - a.hits || b.maxScore - a.maxScore)
          .slice(0, 6);

        const sampleCount = Math.max(1, visualScan.samples.length);
        kept.forEach((c, idx) => {
          let isCorner = false;
          if (kept.length === 1 && (c.cx < 0.34 || c.cx > 0.66) && (c.cy < 0.38 || c.cy > 0.62) && c.w < 0.28) {
            const zoneIdx = CANDIDATE_CAM_ZONES.findIndex(
              (z) => c.cx >= z.x - 0.04 && c.cx <= z.x + z.width + 0.04 && c.cy >= z.y - 0.04 && c.cy <= z.y + z.height + 0.04
            );
            if (zoneIdx >= 0 && visualScan.samples.length > 0) {
              const zone = CANDIDATE_CAM_ZONES[zoneIdx];
              let borderSum = 0;
              let outsideMotionSum = 0;
              const oppCols = zone.x < 0.5 ? [2, 3] : [0, 1];
              for (const s of visualScan.samples) {
                borderSum += s.zoneStats[zoneIdx]?.borderStrength ?? 0;
                let oppSum = 0;
                for (let gy = 0; gy < 3; gy++) {
                  for (const gx of oppCols) {
                    oppSum += s.gridMotion[gy * 4 + gx] ?? 0;
                  }
                }
                outsideMotionSum += oppSum / 6;
              }
              isCorner = borderSum / sampleCount >= 16 && outsideMotionSum / sampleCount >= 1.5;
            }
          }

          clusters.push({
            id: `person-${idx + 1}`,
            cx: clamp01(c.cx),
            cy: clamp01(c.cy),
            width: clamp01(c.w),
            height: clamp01(c.h),
            hits: c.hits,
            persistence: clamp01(c.hits / neuralFrames.length),
            isCornerOverlay: isCorner,
          });
        });
      }
    } catch {
      usedNeuralDetector = false;
    }
  }

  // Fallback / augmentation only when no neural/vision faces were resolved: only classify corner PIP webcams
  // when a true rectangular border + outside gameplay/screen motion exist; otherwise estimate
  // full-frame speakers cleanly without inventing a false corner webcam (and skip when neural detector verified 0 faces cleanly).
  if (!clusters.length && !usedNeuralDetector && visualScan.samples.length > 0) {
    const sampleCount = visualScan.samples.length;
    const zoneScores = CANDIDATE_CAM_ZONES.map((zone, idx) => {
      let skinHits = 0;
      let steadyHits = 0;
      let borderSum = 0;
      let outsideMotionSum = 0;
      for (const s of visualScan.samples) {
        const stat = s.zoneStats[idx];
        if (!stat) continue;
        if (stat.skinRatio >= 0.045) skinHits++;
        if (stat.motion >= 0.45 && stat.motion <= 26) steadyHits++;
        borderSum += stat.borderStrength;

        // Average motion on the opposite side of the frame (4x3 grid).
        const oppCols = zone.x < 0.5 ? [2, 3] : [0, 1];
        let oppSum = 0;
        for (let gy = 0; gy < 3; gy++) {
          for (const gx of oppCols) {
            oppSum += s.gridMotion[gy * 4 + gx] ?? 0;
          }
        }
        outsideMotionSum += oppSum / 6;
      }
      const persistence = skinHits / sampleCount;
      const steady = steadyHits / sampleCount;
      const avgBorder = borderSum / sampleCount;
      const outsideMotion = outsideMotionSum / sampleCount;
      const isMidZone = zone.id === 'mid-left' || zone.id === 'mid-right';
      const hasPipBorder = isMidZone
        ? avgBorder >= 24 && outsideMotion >= 2.5
        : avgBorder >= 18 && outsideMotion >= 1.5;

      return {
        zone,
        persistence,
        steady,
        avgBorder,
        outsideMotion,
        hasPipBorder,
        score: persistence * 0.55 + steady * 0.25 + Math.min(1, avgBorder / 36) * 0.2,
      };
    }).filter((z) => z.hasPipBorder && z.persistence >= 0.4 && z.steady >= 0.25 && z.score >= 0.45);

    if (zoneScores.length > 0) {
      zoneScores
        .sort((a, b) => b.score - a.score)
        .slice(0, 1)
        .forEach((z, idx) => {
          clusters.push({
            id: `person-${idx + 1}`,
            cx: clamp01(z.zone.x + z.zone.width / 2),
            cy: clamp01(z.zone.y + z.zone.height / 2),
            width: z.zone.width,
            height: z.zone.height,
            hits: Math.round(z.persistence * sampleCount),
            persistence: clamp01(z.persistence),
            isCornerOverlay: true,
          });
        });
    } else {
      // No corner PIP overlay: infer full-frame speaker positions from 4x3 grid upper/mid motion & diarization.
      const colActivity = [0, 0, 0, 0];
      for (const s of visualScan.samples) {
        for (let gy = 0; gy < 2; gy++) {
          for (let gx = 0; gx < 4; gx++) {
            colActivity[gx] += s.gridMotion[gy * 4 + gx] ?? 0;
          }
        }
      }
      const leftAct = (colActivity[0] + colActivity[1]) / (2 * sampleCount);
      const rightAct = (colActivity[2] + colActivity[3]) / (2 * sampleCount);
      const centerAct = (colActivity[1] + colActivity[2]) / (2 * sampleCount);
      const multiDiarized = diarizedSpeakers.size >= 2;
      const balancedSplit =
        multiDiarized ||
        (leftAct >= 1.8 &&
          rightAct >= 1.8 &&
          Math.min(leftAct, rightAct) / Math.max(leftAct, rightAct) >= 0.55 &&
          centerAct < Math.min(leftAct, rightAct) * 0.9);

      if (balancedSplit && centerAct < Math.max(leftAct, rightAct) * 1.1) {
        clusters.push(
          {
            id: 'person-1',
            cx: 0.26,
            cy: 0.42,
            width: 0.24,
            height: 0.3,
            hits: sampleCount,
            persistence: 0.8,
            isCornerOverlay: false,
          },
          {
            id: 'person-2',
            cx: 0.74,
            cy: 0.42,
            width: 0.24,
            height: 0.3,
            hits: sampleCount,
            persistence: 0.8,
            isCornerOverlay: false,
          }
        );
      } else {
        const focusX =
          centerAct >= leftAct && centerAct >= rightAct
            ? 0.5
            : leftAct > rightAct * 1.3
              ? 0.35
              : rightAct > leftAct * 1.3
                ? 0.65
                : 0.5;
        clusters.push({
          id: 'person-1',
          cx: focusX,
          cy: 0.42,
          width: 0.26,
          height: 0.32,
          hits: sampleCount,
          persistence: 0.85,
          isCornerOverlay: false,
        });
      }
    }
  }

  const estimatedSpeakerCount = Math.max(
    diarizedSpeakers.size,
    clusters.length,
    segments.length > 0 ? 1 : 0
  );

  const hasCornerWebcamOverlay = clusters.some((c) => c.isCornerOverlay);
  const primaryFace = clusters[0];

  return {
    hasFaces: clusters.length > 0,
    estimatedSpeakerCount,
    hasCornerWebcamOverlay,
    faces: clusters,
    usedVisionWorker,
    dominantFocusX: primaryFace ? primaryFace.cx : 0.5,
    dominantFocusY: primaryFace ? primaryFace.cy : 0.48,
  };
}
