import { clamp } from '../../src/lib/smartLayoutGeometry.ts';
import type {
  SmartLayoutPreset,
  SmartLayoutRegionAdjustment,
  SmartLayoutSceneClass,
} from '../types.ts';

export interface FrameTextAndWideContentMetrics {
  /** Density (0..1) of horizontal glyph/UI bands spanning across the frame width */
  wideTextDensity: number;
  /** True when readable text/UI spans wider than a centered 9:16 vertical slice (~31.6% width) */
  wideContentExceedsVertical: boolean;
  /** Fraction (0..1) of frame width occupied by sharp horizontal text/UI bands */
  horizontalContentSpan: number;
  /** Likelihood (0..1) that an article, webpage, slide, or UI document dominates the frame */
  documentScore: number;
  /** Flat-background ratio (articles/slides have crisp text on clean solid blocks) */
  cleanBackdropRatio: number;
}

export interface NeuralFaceObservation {
  cx: number;
  cy: number;
  width: number;
  height: number;
  score: number;
}

export interface ObjectDemoCheckParams {
  frameMetrics: FrameTextAndWideContentMetrics;
  faces: Array<{ cx: number; cy: number; width: number; height: number }>;
  outsideMotion: number;
  outsideEdge: number;
  leftBandEdge: number;
  leftBandMotion: number;
  rightBandEdge: number;
  rightBandMotion: number;
  leftBandSkin: number;
  rightBandSkin: number;
  sustainedSidePropRatio?: number;
}

/**
 * Analyzes an RGB24 frame buffer (e.g. 240x135) for horizontal text bands, article headlines,
 * code/slides, and wide UI panels that would be severed by a vertical 9:16 center crop.
 * Uses crisp high-contrast glyph transitions paired with locally uniform row backdrop runs
 * so natural photographic textures (dark studio walls, couches, clothing, foliage) never trigger false positives.
 */
export function analyzeWideTextAndContentFromRgb(
  frame: Buffer,
  sampleW: number,
  sampleH: number
): FrameTextAndWideContentMetrics {
  if (!frame || frame.length < sampleW * sampleH * 3) {
    return {
      wideTextDensity: 0,
      wideContentExceedsVertical: false,
      horizontalContentSpan: 0,
      documentScore: 0,
      cleanBackdropRatio: 0,
    };
  }

  let textLikeRows = 0;
  let checkedRows = 0;
  let wideSpanRows = 0;
  let cleanPixels = 0;
  let sampledPixels = 0;
  let globalMinTextX = 1;
  let globalMaxTextX = 0;

  // Scan horizontal scanlines looking for crisp high-contrast glyph strokes sitting on locally flat text rows.
  for (let y = 4; y < sampleH - 4; y += 2) {
    checkedRows++;
    let transitions = 0;
    let sharpGlyphTransitions = 0;
    let rowCleanPixels = 0;
    let rowPixels = 0;
    let rowMinX = sampleW;
    let rowMaxX = -1;
    let prevLuma = -1;
    let prevStepSign = 0;

    for (let x = 2; x < sampleW - 2; x += 2) {
      const idx = (y * sampleW + x) * 3;
      const r = frame[idx];
      const g = frame[idx + 1];
      const b = frame[idx + 2];
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;

      const idxNext = (y * sampleW + Math.min(sampleW - 1, x + 2)) * 3;
      const lumaNext =
        0.299 * frame[idxNext] + 0.587 * frame[idxNext + 1] + 0.114 * frame[idxNext + 2];

      const idxDown = (Math.min(sampleH - 1, y + 2) * sampleW + x) * 3;
      const lumaDown =
        0.299 * frame[idxDown] + 0.587 * frame[idxDown + 1] + 0.114 * frame[idxDown + 2];

      const hDiff = Math.abs(luma - lumaNext);
      const vDiff = Math.abs(luma - lumaDown);

      if (hDiff <= 2.0 && vDiff <= 2.0) {
        cleanPixels++;
        rowCleanPixels++;
      }
      sampledPixels++;
      rowPixels++;

      if (prevLuma >= 0) {
        const delta = luma - prevLuma;
        const absDelta = Math.abs(delta);
        if (absDelta >= 40) {
          transitions++;
          if (
            absDelta >= 60 ||
            (prevStepSign !== 0 && Math.sign(delta) !== prevStepSign && absDelta >= 44)
          ) {
            sharpGlyphTransitions++;
          }
          prevStepSign = Math.sign(delta);
          if (x < rowMinX) rowMinX = x;
          if (x > rowMaxX) rowMaxX = x;
        }
      }
      prevLuma = luma;
    }

    const rowCleanRatio = rowPixels > 0 ? rowCleanPixels / rowPixels : 0;
    // Rendered articles / slides / code lines alternate crisp dark-vs-light strokes inside rows with flat page margins/backdrops
    if (rowCleanRatio >= 0.24 && transitions >= 8 && sharpGlyphTransitions >= 6 && rowMaxX > rowMinX) {
      textLikeRows++;
      const span = (rowMaxX - rowMinX) / sampleW;
      if (span >= 0.44) {
        wideSpanRows++;
        globalMinTextX = Math.min(globalMinTextX, rowMinX / sampleW);
        globalMaxTextX = Math.max(globalMaxTextX, rowMaxX / sampleW);
      }
    }
  }

  const wideTextDensity = checkedRows > 0 ? clamp(textLikeRows / checkedRows, 0, 1) : 0;
  const wideRowRatio = checkedRows > 0 ? clamp(wideSpanRows / checkedRows, 0, 1) : 0;
  const cleanBackdropRatio = sampledPixels > 0 ? clamp(cleanPixels / sampledPixels, 0, 1) : 0;
  const horizontalContentSpan =
    globalMaxTextX > globalMinTextX ? clamp(globalMaxTextX - globalMinTextX, 0, 1) : 0;

  // Articles / dark-mode webpages / slides pair crisp text lines with uniform clean backdrops
  const backdropGate =
    cleanBackdropRatio >= 0.42
      ? 1
      : cleanBackdropRatio >= 0.34 && wideRowRatio >= 0.12
        ? 0.92
        : 0.3;
  const documentScore = clamp(
    (wideTextDensity * 1.55 +
      wideRowRatio * 1.45 +
      (cleanBackdropRatio >= 0.4 ? 0.22 : 0) +
      (horizontalContentSpan >= 0.48 ? 0.2 : 0)) *
      backdropGate,
    0,
    1
  );

  const wideContentExceedsVertical =
    backdropGate >= 0.85 &&
    ((wideRowRatio >= 0.1 && horizontalContentSpan >= 0.48) ||
      (documentScore >= 0.65 && horizontalContentSpan >= 0.44));

  return {
    wideTextDensity: Number(wideTextDensity.toFixed(3)),
    wideContentExceedsVertical,
    horizontalContentSpan: Number(horizontalContentSpan.toFixed(3)),
    documentScore: Number(documentScore.toFixed(3)),
    cleanBackdropRatio: Number(cleanBackdropRatio.toFixed(3)),
  };
}

/**
 * Computes normalized bounding-box Intersection over Union (IoU) between two crop/ROI boxes.
 */
export function computeRectIoU(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number }
): number {
  const ax1 = a.x;
  const ay1 = a.y;
  const ax2 = a.x + a.width;
  const ay2 = a.y + a.height;
  const bx1 = b.x;
  const by1 = b.y;
  const bx2 = b.x + b.width;
  const by2 = b.y + b.height;

  const ix1 = Math.max(ax1, bx1);
  const iy1 = Math.max(ay1, by1);
  const ix2 = Math.min(ax2, bx2);
  const iy2 = Math.min(ay2, by2);

  if (ix2 <= ix1 || iy2 <= iy1) return 0;
  const interArea = (ix2 - ix1) * (iy2 - iy1);
  const areaA = Math.max(1e-6, a.width * a.height);
  const areaB = Math.max(1e-6, b.width * b.height);
  return interArea / Math.max(1e-6, areaA + areaB - interArea);
}

/**
 * Deduplicates neural face detections inside the same shot/frame so slight zoom/camera jitter
 * or overlapping detections on the same person never create duplicate Split/Four panels.
 */
export function consolidateShotFaceDetections(
  detections: NeuralFaceObservation[],
  hasSplitSeam = false
): NeuralFaceObservation[] {
  if (detections.length <= 1) return detections;

  const sorted = [...detections].sort((a, b) => b.score - a.score);
  const kept: NeuralFaceObservation[] = [];

  for (const det of sorted) {
    const detBox = {
      x: clamp(det.cx - Math.max(0.1, det.width * 0.58), 0, 1),
      y: clamp(det.cy - Math.max(0.12, det.height * 0.58), 0, 1),
      width: Math.max(0.2, det.width * 1.16),
      height: Math.max(0.24, det.height * 1.16),
    };

    const duplicate = kept.find((existing) => {
      const dist = Math.hypot(existing.cx - det.cx, existing.cy - det.cy);
      const minDist = hasSplitSeam ? 0.14 : 0.2;
      if (dist < minDist) return true;

      const exBox = {
        x: clamp(existing.cx - Math.max(0.1, existing.width * 0.58), 0, 1),
        y: clamp(existing.cy - Math.max(0.12, existing.height * 0.58), 0, 1),
        width: Math.max(0.2, existing.width * 1.16),
        height: Math.max(0.24, existing.height * 1.16),
      };
      if (computeRectIoU(detBox, exBox) >= 0.42) return true;

      // Without a horizontal split seam, reject smaller secondary ghost hits directly below/above a face (neck/hand/mic).
      if (
        !hasSplitSeam &&
        Math.abs(existing.cx - det.cx) < Math.max(0.18, existing.width * 1.6) &&
        det.height < existing.height * 0.65
      ) {
        return true;
      }
      return false;
    });

    if (!duplicate) {
      kept.push(det);
    }
  }

  return kept;
}

/**
 * Checks whether a speaker is clearly holding/demonstrating a physical object well outside
 * a standard 9:16 portrait crop (far left/right side), with sustained foreground motion and
 * sharp object contours (never triggered by normal talking hand gestures near chest/face or warm studio furniture).
 */
export function evaluateObjectDemoSignal(params: ObjectDemoCheckParams): {
  isObjectDemo: boolean;
  objectScore: number;
} {
  if (params.faces.length !== 1) {
    return { isObjectDemo: false, objectScore: 0 };
  }
  const f = params.faces[0];
  // Warm brown couches / wood cabinets saturate >26% of an entire edge band; genuine held props are localized (<26%)
  const leftValidHandOrProp =
    params.leftBandSkin >= 0.035 &&
    params.leftBandSkin <= 0.26 &&
    params.leftBandMotion >= 9.5 &&
    params.leftBandEdge >= 24;
  const rightValidHandOrProp =
    params.rightBandSkin >= 0.035 &&
    params.rightBandSkin <= 0.26 &&
    params.rightBandMotion >= 9.5 &&
    params.rightBandEdge >= 24;

  const sideMotionMax = Math.max(
    leftValidHandOrProp ? params.leftBandMotion : 0,
    rightValidHandOrProp ? params.rightBandMotion : 0
  );
  const sideEdgeMax = Math.max(
    leftValidHandOrProp ? params.leftBandEdge : 0,
    rightValidHandOrProp ? params.rightBandEdge : 0
  );

  const sustainedOk =
    params.sustainedSidePropRatio === undefined || params.sustainedSidePropRatio >= 0.55;

  const hasRaisedHandsOrProp =
    (leftValidHandOrProp || rightValidHandOrProp) &&
    sustainedOk &&
    !params.frameMetrics.wideContentExceedsVertical;

  // Opposite-side bias when speaker sits off-center
  const propOnOppositeSide =
    (f.cx < 0.4 && rightValidHandOrProp) || (f.cx > 0.6 && leftValidHandOrProp);

  const objectScore = clamp(
    (hasRaisedHandsOrProp ? 0.52 : 0) +
      (propOnOppositeSide || (f.cx >= 0.25 && f.cx <= 0.75) ? 0.08 : 0) +
      Math.min(0.24, sideMotionMax / 26) +
      Math.min(0.2, sideEdgeMax / 60),
    0,
    1
  );

  return {
    isObjectDemo: hasRaisedHandsOrProp && objectScore >= 0.82,
    objectScore: Number(objectScore.toFixed(2)),
  };
}

/**
 * Classifies an analysis window into the explicit Scene Understanding taxonomy A..H
 * before weighted layout scoring or validation runs.
 */
export function classifyWindowScene(params: {
  hasWebcam: boolean;
  hasWideScreenshare?: boolean;
  visibleFaceCount: number;
  activeRelevantCount?: number;
  activeSpeakerIds: string[];
  speechActive: boolean;
  soloSpeakerStreakSec: number;
  hasDemonstration: boolean;
  requiresWideFit: boolean;
  isObjectDemo: boolean;
  gameplayMotion: number;
  wideTextDensity: number;
}): SmartLayoutSceneClass {
  const {
    hasWebcam,
    hasWideScreenshare,
    visibleFaceCount,
    activeRelevantCount,
    activeSpeakerIds,
    speechActive,
    soloSpeakerStreakSec,
    hasDemonstration,
    requiresWideFit,
    isObjectDemo,
    gameplayMotion,
    wideTextDensity,
  } = params;

  if (hasWebcam) {
    return hasWideScreenshare ? 'E_speaker_screenshare' : 'F_gameplay_facecam';
  }

  if (visibleFaceCount === 0) {
    if (requiresWideFit || wideTextDensity >= 0.45 || hasDemonstration) {
      return 'H_presentation_text';
    }
    if (gameplayMotion >= 30) {
      return 'F_gameplay_facecam';
    }
    return 'H_presentation_text';
  }

  if (isObjectDemo) {
    return 'G_object_demo';
  }

  if (requiresWideFit && !hasDemonstration) {
    return 'H_presentation_text';
  }

  if (hasDemonstration && visibleFaceCount <= 2) {
    return 'E_speaker_screenshare';
  }

  const effectiveActiveCount = Math.min(
    visibleFaceCount,
    Math.max(1, activeRelevantCount ?? visibleFaceCount)
  );

  // If 2-3 people are visible and only 1 is speaking without screenshare/relevance from others -> Solo Fill
  const isExtendedSoloMonologue =
    (visibleFaceCount === 2 || visibleFaceCount === 3) &&
    speechActive &&
    activeSpeakerIds.length === 1 &&
    soloSpeakerStreakSec > 3.0 &&
    !hasDemonstration;

  if (effectiveActiveCount === 1 || isExtendedSoloMonologue) {
    return 'A_solo_speaker';
  }

  if (effectiveActiveCount >= 4) {
    return 'D_four_grid';
  }

  if (effectiveActiveCount === 3) {
    return 'C_three_dialogue';
  }

  if (effectiveActiveCount === 2) {
    return 'B_two_dialogue';
  }

  return 'A_solo_speaker';
}

export function mapSceneClassToPreset(scene: SmartLayoutSceneClass, hasWebcam: boolean): SmartLayoutPreset {
  switch (scene) {
    case 'A_solo_speaker':
      return 'single_speaker';
    case 'B_two_dialogue':
      return 'two_speakers';
    case 'C_three_dialogue':
      return 'three_speakers';
    case 'D_four_grid':
      return 'four_speakers';
    case 'E_speaker_screenshare':
      return 'speaker_content';
    case 'F_gameplay_facecam':
      return hasWebcam ? 'smart_gaming_switch' : 'fit';
    case 'G_object_demo':
    case 'H_presentation_text':
      return 'fit';
  }
}

export function describeSceneClassPtBr(scene: SmartLayoutSceneClass): string {
  switch (scene) {
    case 'A_solo_speaker':
      return '1 falante ativo';
    case 'B_two_dialogue':
      return 'Diálogo entre 2 pessoas';
    case 'C_three_dialogue':
      return 'Conversa com 3 pessoas';
    case 'D_four_grid':
      return 'Grade com 4 participantes';
    case 'E_speaker_screenshare':
      return 'Falante + compartilhamento de tela';
    case 'F_gameplay_facecam':
      return 'Gameplay + webcam';
    case 'G_object_demo':
      return 'Pessoa mostrando objeto';
    case 'H_presentation_text':
      return 'Artigo, texto ou tela larga';
  }
}

export function isDistinctPersonRoiSet(
  rois: Array<SmartLayoutRegionAdjustment | undefined>,
  minDist = 0.16
): boolean {
  const present = rois.filter((r): r is SmartLayoutRegionAdjustment => Boolean(r));
  for (let i = 0; i < present.length; i++) {
    for (let j = i + 1; j < present.length; j++) {
      const a = present[i];
      const b = present[j];
      const ax = a.faceCx ?? a.x + a.width * 0.5;
      const ay = a.faceCy ?? a.y + a.height * 0.42;
      const bx = b.faceCx ?? b.x + b.width * 0.5;
      const by = b.faceCy ?? b.y + b.height * 0.42;
      if (Math.hypot(ax - bx, ay - by) < minDist) {
        return false;
      }
    }
  }
  return true;
}
