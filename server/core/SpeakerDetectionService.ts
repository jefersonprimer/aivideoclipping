import { localVisionProvider } from '../providers.ts';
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
 * (640px frames when vision worker is available) + lightweight skin/motion heuristic fallback.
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
  }

  // Fallback / augmentation when vision worker is unavailable: infer face zones & speakers from
  // corner zone heuristics + alternating spatial speech cues
  if (!clusters.length && visualScan.samples.length > 0) {
    const sampleCount = visualScan.samples.length;
    const zoneScores = CANDIDATE_CAM_ZONES.map((zone, idx) => {
      let skinHits = 0;
      let steadyHits = 0;
      for (const s of visualScan.samples) {
        const stat = s.zoneStats[idx];
        if (!stat) continue;
        if (stat.skinRatio >= 0.045) skinHits++;
        if (stat.motion >= 1.5 && stat.motion <= 26) steadyHits++;
      }
      const persistence = skinHits / sampleCount;
      const steady = steadyHits / sampleCount;
      return {
        zone,
        persistence,
        steady,
        score: persistence * 0.65 + steady * 0.35,
      };
    }).filter((z) => z.persistence >= 0.35 && z.steady >= 0.25 && z.score >= 0.4);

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
  }

  const estimatedSpeakerCount = Math.max(
    diarizedSpeakers.size,
    clusters.length,
    segments.some((s) => /\?/.test(s.text)) && segments.length >= 6 ? 2 : segments.length > 0 ? 1 : 0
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
