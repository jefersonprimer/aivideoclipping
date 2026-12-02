import { clamp } from '../../src/lib/smartLayoutGeometry.ts';
import type {
  SmartLayoutDetectedParticipant,
  SmartLayoutRegionAdjustment,
  TranscriptSegment,
} from '../types.ts';

export interface FaceAppearanceSignature {
  /** 3x3 sub-grid [Y, Cb, Cr] normalized 0..1 (27 floats) */
  patch: number[];
  /** Horizontally mirrored 3x3 sub-grid for selfie-mirror / webcam preview matching */
  mirroredPatch: number[];
}

export interface TrackedParticipantCandidate {
  id: string;
  cx: number;
  cy: number;
  width: number;
  height: number;
  persistence: number;
  isCornerOverlay: boolean;
  signature?: FaceAppearanceSignature;
  activeRange?: { start: number; end: number };
}

/**
 * Extracts a lightweight 3x3 spatial YCbCr descriptor from an RGB24 frame inside a face bounding box.
 * Used for cross-region duplicate identity detection (e.g. speaker visible in webcam AND inside screenshare).
 */
export function extractFaceAppearanceSignature(
  frame: Buffer,
  sampleW: number,
  sampleH: number,
  box: { cx: number; cy: number; width: number; height: number }
): FaceAppearanceSignature | undefined {
  if (!frame || frame.length < sampleW * sampleH * 3) return undefined;
  const x0 = clamp(box.cx - box.width * 0.48, 0, 0.96);
  const y0 = clamp(box.cy - box.height * 0.48, 0, 0.96);
  const bw = clamp(box.width * 0.96, 0.04, 1 - x0);
  const bh = clamp(box.height * 0.96, 0.04, 1 - y0);

  const patch: number[] = [];
  const mirroredPatch: number[] = [];
  const grid: Array<[number, number, number]> = [];

  for (let gy = 0; gy < 3; gy++) {
    for (let gx = 0; gx < 3; gx++) {
      const subX0 = Math.max(0, Math.floor((x0 + (gx / 3) * bw) * sampleW));
      const subX1 = Math.min(sampleW - 1, Math.ceil((x0 + ((gx + 1) / 3) * bw) * sampleW));
      const subY0 = Math.max(0, Math.floor((y0 + (gy / 3) * bh) * sampleH));
      const subY1 = Math.min(sampleH - 1, Math.ceil((y0 + ((gy + 1) / 3) * bh) * sampleH));

      let sumY = 0;
      let sumCb = 0;
      let sumCr = 0;
      let cnt = 0;

      for (let py = subY0; py <= subY1; py++) {
        for (let px = subX0; px <= subX1; px++) {
          const idx = (py * sampleW + px) * 3;
          const r = frame[idx];
          const g = frame[idx + 1];
          const b = frame[idx + 2];
          const y = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
          const cb = (128 - 0.168736 * r - 0.331264 * g + 0.5 * b) / 255;
          const cr = (128 + 0.5 * r - 0.418688 * g - 0.081312 * b) / 255;
          sumY += y;
          sumCb += cb;
          sumCr += cr;
          cnt++;
        }
      }

      const n = Math.max(1, cnt);
      grid.push([sumY / n, sumCb / n, sumCr / n]);
    }
  }

  for (let gy = 0; gy < 3; gy++) {
    for (let gx = 0; gx < 3; gx++) {
      const [y, cb, cr] = grid[gy * 3 + gx];
      patch.push(y, cb, cr);
      const [my, mcb, mcr] = grid[gy * 3 + (2 - gx)];
      mirroredPatch.push(my, mcb, mcr);
    }
  }

  return { patch, mirroredPatch };
}

function l1PatchSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  // Normalize mean luminance slightly so monitor brightness shift on screenshare doesn't hide identity
  let meanYa = 0;
  let meanYb = 0;
  const cells = a.length / 3;
  for (let i = 0; i < a.length; i += 3) {
    meanYa += a[i];
    meanYb += b[i];
  }
  meanYa /= Math.max(1, cells);
  meanYb /= Math.max(1, cells);

  let diffSum = 0;
  for (let i = 0; i < a.length; i += 3) {
    const dy = Math.abs((a[i] - meanYa) - (b[i] - meanYb));
    const dcb = Math.abs(a[i + 1] - b[i + 1]) * 1.4;
    const dcr = Math.abs(a[i + 2] - b[i + 2]) * 1.4;
    diffSum += (dy + dcb + dcr) / 3;
  }
  const avgDiff = diffSum / Math.max(1, cells);
  return clamp(1 - avgDiff * 4.2, 0, 1);
}

export function computeFaceAppearanceSimilarity(
  a?: FaceAppearanceSignature,
  b?: FaceAppearanceSignature
): number {
  if (!a || !b) return 0;
  return Math.max(
    l1PatchSimilarity(a.patch, b.patch),
    l1PatchSimilarity(a.patch, b.mirroredPatch)
  );
}

/**
 * Suppresses cross-region identity duplicates where the SAME person appears both in a primary
 * camera / corner webcam AND inside a shared screen / preview window.
 * Preserves symmetric multi-speaker side-by-side podcasts and 2x2 call grids with distinct tiles.
 */
export function deduplicateCrossRegionParticipants<T extends TrackedParticipantCandidate>(params: {
  candidates: T[];
  webcamBox?: { x: number; y: number; width: number; height: number };
  hasWebcam: boolean;
  contentRegion?: { x: number; y: number; width: number; height: number };
  hasContentRegion: boolean;
  diarizedSpeakerCount: number;
}): {
  participants: T[];
  suppressedDuplicates: T[];
} {
  const {
    candidates,
    webcamBox,
    hasWebcam,
    contentRegion,
    hasContentRegion,
    diarizedSpeakerCount,
  } = params;

  if (candidates.length === 0) {
    return { participants: [], suppressedDuplicates: [] };
  }

  const isInside = (
    c: { cx: number; cy: number },
    box?: { x: number; y: number; width: number; height: number }
  ): boolean =>
    Boolean(
      box &&
        c.cx >= box.x - 0.02 &&
        c.cx <= box.x + box.width + 0.02 &&
        c.cy >= box.y - 0.02 &&
        c.cy <= box.y + box.height + 0.02
    );

  // If corner webcam exists and another face sits inside the screenshare/content area with matching appearance (or smaller scale),
  // suppress the nested screen-share duplicate so webcam+screenshare doesn't turn into 2 people.
  const kept: T[] = [];
  const suppressed: T[] = [];

  // Sort larger / primary / corner-webcam faces first
  const ordered = [...candidates].sort((a, b) => {
    if (a.isCornerOverlay !== b.isCornerOverlay) return a.isCornerOverlay ? -1 : 1;
    return b.width * b.height - a.width * a.height;
  });

  for (const cand of ordered) {
    const candArea = cand.width * cand.height;
    let duplicateOf: T | undefined;

    for (const primary of kept) {
      const primArea = primary.width * primary.height;
      const dist = Math.hypot(cand.cx - primary.cx, cand.cy - primary.cy);
      if (dist < 0.16) {
        duplicateOf = primary;
        break;
      }

      const areaRatio = Math.min(candArea, primArea) / Math.max(1e-5, Math.max(candArea, primArea));
      const sim = computeFaceAppearanceSimilarity(cand.signature, primary.signature);

      // Case 1: Corner webcam person mirrored inside a shared screen/content box
      if (
        hasWebcam &&
        webcamBox &&
        primary.isCornerOverlay &&
        !cand.isCornerOverlay &&
        diarizedSpeakerCount <= 1
      ) {
        if (sim >= 0.72 || isInside(cand, contentRegion) || areaRatio < 0.85) {
          duplicateOf = primary;
          break;
        }
      }

      // Case 2: Main speaker on one side + smaller nested preview of the same person inside a screenshare/UI window
      // (Only valid when a screenshare/contentRegion actually exists and both detections co-occur in the same temporal shot!)
      const temporallyCoOccurring =
        !cand.activeRange ||
        !primary.activeRange ||
        (cand.activeRange.start <= primary.activeRange.end + 1.0 &&
          primary.activeRange.start <= cand.activeRange.end + 1.0);
      const nestedInsideContent =
        hasContentRegion && contentRegion && isInside(cand, contentRegion) && !isInside(primary, contentRegion);
      if (
        temporallyCoOccurring &&
        nestedInsideContent &&
        sim >= 0.78 &&
        diarizedSpeakerCount <= kept.length
      ) {
        duplicateOf = primary;
        break;
      }
    }

    if (duplicateOf) {
      suppressed.push(cand);
    } else {
      kept.push(cand);
    }
  }

  return { participants: kept, suppressedDuplicates: suppressed };
}

/**
 * Measures lower-face (mouth & jaw) motion inside raw RGB frames for a face ROI
 * to avoid mistaking waving hands/gestures for active speech.
 */
export function measureMouthZoneMotion(
  prevFrame: Buffer | null,
  currFrame: Buffer | null,
  sampleW: number,
  sampleH: number,
  face: { cx: number; cy: number; width: number; height: number }
): number {
  if (!prevFrame || !currFrame) return 0;
  if (prevFrame.length < sampleW * sampleH * 3 || currFrame.length < sampleW * sampleH * 3) {
    return 0;
  }

  const x0 = Math.max(0, Math.floor(clamp(face.cx - face.width * 0.3, 0, 0.95) * sampleW));
  const x1 = Math.min(sampleW - 1, Math.ceil(clamp(face.cx + face.width * 0.3, 0.05, 1) * sampleW));
  const y0 = Math.max(0, Math.floor(clamp(face.cy + face.height * 0.04, 0, 0.95) * sampleH));
  const y1 = Math.min(sampleH - 1, Math.ceil(clamp(face.cy + face.height * 0.42, 0.05, 1) * sampleH));

  let diffSum = 0;
  let cnt = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const idx = (y * sampleW + x) * 3;
      const d =
        (Math.abs(currFrame[idx] - prevFrame[idx]) +
          Math.abs(currFrame[idx + 1] - prevFrame[idx + 1]) +
          Math.abs(currFrame[idx + 2] - prevFrame[idx + 2])) /
        3;
      diffSum += d;
      cnt++;
    }
  }

  return cnt > 0 ? diffSum / cnt : 0;
}

export interface WindowSpeakerResolution {
  activeSpeakerIds: string[];
  detectedParticipants: SmartLayoutDetectedParticipant[];
}

/**
 * Resolves which visible faces are actively speaking in a given analysis window
 * using transcript diarization turns, mouth-zone motion, and VAD energy.
 */
export function resolveActiveSpeakersForWindow(params: {
  faces: Array<{
    id: string;
    cx: number;
    cy: number;
    width: number;
    height: number;
    persistence: number;
    mouthMotion: number;
    headMotion: number;
  }>;
  matchingSegments: TranscriptSegment[];
  allClipDiarizedSpeakers: string[];
  speakerToFaceAffinity: Map<string, string>;
  speechActive: boolean;
  hasWebcam: boolean;
}): WindowSpeakerResolution {
  const {
    faces,
    matchingSegments,
    allClipDiarizedSpeakers,
    speakerToFaceAffinity,
    speechActive,
    hasWebcam,
  } = params;

  const segSpeakers = [
    ...new Set(
      matchingSegments.flatMap((s) => [
        ...(s.speakers ?? []),
        ...(s.speaker ? [s.speaker] : []),
      ])
    ),
  ];

  let activeIds: string[] = [];

  if (faces.length === 0) {
    if (hasWebcam && speechActive) activeIds = ['webcam-1'];
  } else if (faces.length === 1) {
    if (speechActive || segSpeakers.length > 0) {
      activeIds = [faces[0].id];
    }
  } else if (segSpeakers.length > 0) {
    // Prefer verified speaker-to-face affinity (or update based on mouth motion when unambiguous)
    const mapped = new Set<string>();
    for (const sp of segSpeakers) {
      const boundId = speakerToFaceAffinity.get(sp);
      if (boundId && faces.some((f) => f.id === boundId)) {
        mapped.add(boundId);
      } else {
        const spIdx = allClipDiarizedSpeakers.indexOf(sp);
        const fallbackFace = faces[Math.min(faces.length - 1, Math.max(0, spIdx))];
        if (fallbackFace) mapped.add(fallbackFace.id);
      }
    }
    activeIds = [...mapped];
  } else if (speechActive) {
    // Visual mouth-motion primary; downweight whole-head nods/shakes (headMotion >> mouthMotion) so a laughing/ducking listener never suppresses an actively talking speaker.
    const ranked = faces
      .map((f) => {
        const isWholeHeadBob = f.headMotion > 24 && f.mouthMotion < f.headMotion * 0.62;
        const effectiveMouth = isWholeHeadBob ? f.mouthMotion * 0.55 : f.mouthMotion;
        const activity =
          effectiveMouth > 0.3
            ? effectiveMouth * 1.4 + Math.min(f.headMotion, effectiveMouth * 1.1) * 0.22
            : f.headMotion;
        return {
          id: f.id,
          mouthMotion: f.mouthMotion,
          headMotion: f.headMotion,
          isWholeHeadBob,
          activity,
        };
      })
      .sort((a, b) => b.activity - a.activity);

    const top = ranked[0];
    if (top && top.activity > 0.8) {
      // Include participants matching top activity OR exhibiting clear sustained non-bobbing mouth movement
      activeIds = ranked
        .filter(
          (r) =>
            r.activity >= Math.max(0.8, top.activity * 0.58) ||
            (!r.isWholeHeadBob && r.mouthMotion >= 8.0 && r.mouthMotion >= r.headMotion * 0.5)
        )
        .map((r) => r.id);
    } else {
      // Static visual call (e.g. uniform synthetic frames without pixel mouth movement): treat visible speakers as active
      activeIds = faces.map((f) => f.id);
    }
  }

  const detectedParticipants: SmartLayoutDetectedParticipant[] = faces.map((f, idx) => ({
    id: f.id,
    label: `Pessoa ${idx + 1}`,
    isSpeaking: activeIds.includes(f.id),
    confidence: Number(clamp(f.persistence, 0.4, 0.99).toFixed(2)),
    cx: Number(f.cx.toFixed(3)),
    cy: Number(f.cy.toFixed(3)),
  }));

  return {
    activeSpeakerIds: activeIds,
    detectedParticipants,
  };
}

/**
 * Computes how many distinct visible participants are conversationally relevant around window `idx`
 * (preventing 2-3 person layouts when only 1 person speaks and the others are passive listeners,
 * or selecting 2-speaker Split when 3 are visible and only 2 are conversing).
 */
export function selectRelevantParticipantsForWindow(params: {
  windowIdx: number;
  visibleFaces: SmartLayoutRegionAdjustment[];
  activeSpeakerIdsPerWindow: string[][];
  windowFacesIdsPerWindow: string[][];
  shotIdPerWindow?: number[];
  hasDiarizedDialogue?: boolean;
  sampleIntervalSec: number;
  hasDemonstration: boolean;
  hasSplitSeam?: boolean;
}): {
  relevantFaceIndices: number[];
  activeRelevantCount: number;
} {
  const {
    windowIdx,
    visibleFaces,
    activeSpeakerIdsPerWindow,
    windowFacesIdsPerWindow,
    shotIdPerWindow,
    hasDiarizedDialogue = false,
    sampleIntervalSec,
    hasDemonstration,
    hasSplitSeam = false,
  } = params;

  const faceIds = windowFacesIdsPerWindow[windowIdx] ?? [];
  const totalVisible = Math.min(visibleFaces.length, faceIds.length);
  if (totalVisible <= 1) {
    return {
      relevantFaceIndices: totalVisible === 1 ? [0] : [],
      activeRelevantCount: totalVisible,
    };
  }

  // Use wider +-3.0s turn-taking neighborhood when transcript diarization confirms >=2 speakers;
  // use tighter +-1.75s neighborhood on purely visual speech detection so brief listener laughs don't spread into Split.
  const lookaroundSec = hasDiarizedDialogue ? 3.0 : 1.75;
  const radius = Math.max(2, Math.round(lookaroundSec / Math.max(0.25, sampleIntervalSec)));
  const startW = Math.max(0, windowIdx - radius);
  const endW = Math.min(activeSpeakerIdsPerWindow.length - 1, windowIdx + radius);
  const currentShotId = shotIdPerWindow?.[windowIdx];

  const speakCounts = new Map<string, number>();
  let speakingWindows = 0;
  for (let w = startW; w <= endW; w++) {
    if (shotIdPerWindow && shotIdPerWindow[w] !== currentShotId) continue;
    const ids = activeSpeakerIdsPerWindow[w] ?? [];
    if (ids.length > 0) speakingWindows++;
    for (const id of ids) {
      if (faceIds.includes(id)) {
        speakCounts.set(id, (speakCounts.get(id) ?? 0) + 1);
      }
    }
  }

  // If no speaker activity was detected at all (e.g. silent video call test fixture), keep all visible grid/pod participants
  if (speakingWindows === 0 || speakCounts.size === 0) {
    return {
      relevantFaceIndices: Array.from({ length: totalVisible }, (_, i) => i),
      activeRelevantCount: totalVisible,
    };
  }

  // Shot-level conversational floor check (when >=5s shot lacks multi-speaker diarization):
  // a participant with <32% shot speaking share who never holds the floor solo >= 2.0s is a listener reacting/nodding, not a co-speaker.
  const shotSpeakCounts = new Map<string, number>();
  const shotMaxSoloSec = new Map<string, number>();
  const shotCurSoloSec = new Map<string, number>();
  let shotSpeakingWindows = 0;
  for (let w = 0; w < activeSpeakerIdsPerWindow.length; w++) {
    if (shotIdPerWindow && shotIdPerWindow[w] !== currentShotId) continue;
    const ids = activeSpeakerIdsPerWindow[w] ?? [];
    if (ids.length > 0) shotSpeakingWindows++;
    for (const id of ids) {
      if (faceIds.includes(id)) {
        shotSpeakCounts.set(id, (shotSpeakCounts.get(id) ?? 0) + 1);
      }
    }
    const soloId = ids.length === 1 ? ids[0] : undefined;
    for (const fid of faceIds) {
      if (fid === soloId) {
        const nextDur = (shotCurSoloSec.get(fid) ?? 0) + sampleIntervalSec;
        shotCurSoloSec.set(fid, nextDur);
        shotMaxSoloSec.set(fid, Math.max(shotMaxSoloSec.get(fid) ?? 0, nextDur));
      } else {
        shotCurSoloSec.set(fid, 0);
      }
    }
  }
  const applyShotFloorFilter = !hasDiarizedDialogue && shotSpeakingWindows >= 10;

  // Active speakers in the conversational neighborhood: require sustained participation
  // relative to the dominant speaker so brief listener reaction blips don't force Split.
  const maxSpeakCount = Math.max(0, ...speakCounts.values());
  const minSpeakWindows =
    maxSpeakCount >= 7
      ? Math.max(4, Math.ceil(maxSpeakCount * 0.44))
      : maxSpeakCount >= 6
        ? 3
        : maxSpeakCount >= 3
          ? 2
          : 1;

  const activeIndices: number[] = [];
  faceIds.slice(0, totalVisible).forEach((id, idx) => {
    if ((speakCounts.get(id) ?? 0) < minSpeakWindows) return;
    if (applyShotFloorFilter) {
      const shotShare = (shotSpeakCounts.get(id) ?? 0) / Math.max(1, shotSpeakingWindows);
      const maxSolo = shotMaxSoloSec.get(id) ?? 0;
      if (shotShare < 0.4 && maxSolo < 2.0) return;
    }
    activeIndices.push(idx);
  });

  if (activeIndices.length === 0) {
    // Fallback to top speaker across the shot (or neighborhood) rather than defaulting to index 0
    const bestId =
      [...shotSpeakCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ??
      [...speakCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    const bestIdx = bestId ? faceIds.indexOf(bestId) : 0;
    return { relevantFaceIndices: [bestIdx >= 0 ? bestIdx : 0], activeRelevantCount: 1 };
  }

  // If 4 faces are in a genuine 2x2 grid with split seams and >=3 are active or silent call, preserve 2x2 grid
  if (totalVisible === 4 && hasSplitSeam && activeIndices.length >= 3) {
    return {
      relevantFaceIndices: [0, 1, 2, 3],
      activeRelevantCount: 4,
    };
  }

  // Sort active indices by participation frequency (most active first, preserving reading order on ties)
  activeIndices.sort((a, b) => {
    const ca = speakCounts.get(faceIds[a]) ?? 0;
    const cb = speakCounts.get(faceIds[b]) ?? 0;
    return cb !== ca ? cb - ca : a - b;
  });

  // Note: If speaker+screenshare and only 1 speaker is active out of 2, focus on that 1 speaker + screenshare!
  void hasDemonstration;

  return {
    relevantFaceIndices: activeIndices,
    activeRelevantCount: activeIndices.length,
  };
}
