import { spawn } from 'child_process';
import { detectAudioEvents } from '../core/AudioTranscriptionService.ts';
import {
  CANDIDATE_CAM_ZONES,
  withCandidateFrames,
} from '../core/SceneDetectionService.ts';
import { localVisionProvider } from '../providers.ts';
import type {
  SmartLayoutDetectedParticipant,
  SmartLayoutPreset,
  SmartLayoutRegionAdjustment,
  SmartLayoutSceneClass,
  SmartLayoutVisualElement,
  TranscriptSegment,
} from '../types.ts';
import { analyzeKeyframesWithGeminiVision, type GeminiShotVisionInsight } from './GeminiSceneVisionService.ts';
import { detectNeuralFacesOnVideoFrames } from './LocalNeuralFaceDetector.ts';
import {
  deduplicateCrossRegionParticipants,
  extractFaceAppearanceSignature,
  measureMouthZoneMotion,
  resolveActiveSpeakersForWindow,
  selectRelevantParticipantsForWindow,
  type FaceAppearanceSignature,
} from './ParticipantTracker.ts';
import {
  analyzeWideTextAndContentFromRgb,
  classifyWindowScene,
  consolidateShotFaceDetections,
  evaluateObjectDemoSignal,
  mapSceneClassToPreset,
  type FrameTextAndWideContentMetrics,
} from './SceneUnderstandingService.ts';

const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';
const GRID_COLS = 16;
const GRID_ROWS = 9;
const BLOB_COLS = 30;
const BLOB_ROWS = 17;
const SAMPLE_W = 240;
const SAMPLE_H = 135;

export interface AnalyzedFaceCluster {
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

export interface SmartLayoutAnalysisWindow {
  start: number;
  end: number;
  sceneClass?: SmartLayoutSceneClass;
  speechActive: boolean;
  activeSpeakerIds: string[];
  activeRelevantCount?: number;
  visibleFaceCount?: number;
  audioEnergy: number;
  silenceStreakSec: number;
  soloSpeakerStreakSec?: number;
  webcamMotion: number;
  streamerReactionScore: number;
  gameplayMotion: number;
  contentActivityScore: number;
  contentImportanceScore: number;
  wideTextScore?: number;
  requiresWideFit?: boolean;
  isObjectDemo?: boolean;
  hasDemonstration: boolean;
  isSceneCut: boolean;
  hasSplitSeam?: boolean;
  person1?: SmartLayoutRegionAdjustment;
  person2?: SmartLayoutRegionAdjustment;
  person3?: SmartLayoutRegionAdjustment;
  person4?: SmartLayoutRegionAdjustment;
  contentRegion?: SmartLayoutRegionAdjustment;
  detectedParticipants?: SmartLayoutDetectedParticipant[];
  visualElements?: SmartLayoutVisualElement[];
  geminiReason?: string;
}

export interface SmartLayoutAnalysisTimeline {
  durationSec: number;
  sampleIntervalSec: number;
  srcWidth: number;
  srcHeight: number;
  hasWebcam: boolean;
  webcamConfidence: number;
  webcamBox: SmartLayoutRegionAdjustment;
  faces: AnalyzedFaceCluster[];
  speakerCount: number;
  hasContentRegion: boolean;
  contentRegion: SmartLayoutRegionAdjustment;
  usedVisionWorker: boolean;
  geminiVisionUsed?: boolean;
  textOrWideContentDetected?: boolean;
  objectDemoDetected?: boolean;
  duplicateIdentitySuppressedCount?: number;
  dominantSceneClass?: SmartLayoutSceneClass;
  recommendedScenario: SmartLayoutPreset;
  windows: SmartLayoutAnalysisWindow[];
}

export interface SmartLayoutAnalyzeParams {
  mediaPath: string;
  startTime: number;
  endTime: number;
  hasAudio?: boolean;
  srcWidth?: number;
  srcHeight?: number;
  segments?: TranscriptSegment[];
  userCameraBox?: { x: number; y: number; width: number; height: number };
  respectUserCameraBox?: boolean;
  sampleIntervalSec?: number;
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function stdDev(values: number[], meanVal: number): number {
  if (values.length <= 1) return 0;
  const variance = values.reduce((acc, v) => acc + (v - meanVal) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

/**
 * Dual RGB + YCbCr human skin chromaticity test across diverse skin tones.
 * Rejects grey/cool screens, white text, dark backgrounds, and most non-skin studio props.
 */
function isLikelySkinRgb(r: number, g: number, b: number): boolean {
  if (r <= 62 || g <= 34 || b <= 20) return false;
  if (r <= g || r <= b) return false;
  if (r - g < 10) return false;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max - min <= 15) return false;

  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  return y >= 42 && cb >= 76 && cb <= 130 && cr >= 132 && cr <= 175;
}

interface RawSkinBlob {
  cx: number;
  cy: number;
  headCx: number;
  headCy: number;
  width: number;
  height: number;
  headHeight: number;
  area: number;
  skinPixels: number;
  meanMotion: number;
  internalEdge: number;
  crownContrast: number;
}

interface RawFrameMetrics {
  t: number;
  rgbFrame?: Buffer;
  cellMotion: number[]; // GRID_COLS * GRID_ROWS
  cellSkin: number[];
  cellEdge: number[];
  cellLuma: number[];
  zoneStats: Array<{
    motion: number;
    skinRatio: number;
    borderStrength: number;
    lBorderRatio: number;
    skinCx: number;
    skinCy: number;
    skinSpanW: number;
    skinSpanH: number;
  }>;
  skinBlobs: RawSkinBlob[];
  wideText: FrameTextAndWideContentMetrics;
  hasHorizontalSplitSeam: boolean;
  hasVerticalSplitSeam: boolean;
  avgLumaDelta: number;
  sceneCutScore: number;
  zeroEdgeRatio: number;
}

function extractFrameSkinBlobs(
  frame: Buffer,
  prevFrame: Buffer | null
): {
  blobs: RawSkinBlob[];
  hasHorizontalSplitSeam: boolean;
  hasVerticalSplitSeam: boolean;
} {
  const cells = BLOB_COLS * BLOB_ROWS;
  const cellSkinCnt = new Array<number>(cells).fill(0);
  const cellSampCnt = new Array<number>(cells).fill(0);
  const cellEdgeSum = new Array<number>(cells).fill(0);
  const cellMotSum = new Array<number>(cells).fill(0);
  const cellLumaSum = new Array<number>(cells).fill(0);

  const skinPts: Array<{ nx: number; ny: number; edge: number; mot: number; bx: number; by: number }> = [];

  for (let y = 0; y < SAMPLE_H; y += 2) {
    const by = Math.min(BLOB_ROWS - 1, Math.floor((y / SAMPLE_H) * BLOB_ROWS));
    const ny = (y + 0.5) / SAMPLE_H;
    for (let x = 0; x < SAMPLE_W; x += 2) {
      const bx = Math.min(BLOB_COLS - 1, Math.floor((x / SAMPLE_W) * BLOB_COLS));
      const c = by * BLOB_COLS + bx;
      const idx = (y * SAMPLE_W + x) * 3;
      const r = frame[idx];
      const g = frame[idx + 1];
      const b = frame[idx + 2];

      const rx = Math.min(SAMPLE_W - 1, x + 2);
      const bty = Math.min(SAMPLE_H - 1, y + 2);
      const rIdx = (y * SAMPLE_W + rx) * 3;
      const bIdx = (bty * SAMPLE_W + x) * 3;
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      const lumaR = 0.299 * frame[rIdx] + 0.587 * frame[rIdx + 1] + 0.114 * frame[rIdx + 2];
      const lumaB = 0.299 * frame[bIdx] + 0.587 * frame[bIdx + 1] + 0.114 * frame[bIdx + 2];
      const edge = Math.abs(luma - lumaR) + Math.abs(luma - lumaB);

      let mot = 0;
      if (prevFrame) {
        mot =
          (Math.abs(r - prevFrame[idx]) +
            Math.abs(g - prevFrame[idx + 1]) +
            Math.abs(b - prevFrame[idx + 2])) /
          3;
      }

      cellSampCnt[c]++;
      cellEdgeSum[c] += edge;
      cellMotSum[c] += mot;
      cellLumaSum[c] += luma;

      if (isLikelySkinRgb(r, g, b)) {
        cellSkinCnt[c]++;
        skinPts.push({ nx: (x + 0.5) / SAMPLE_W, ny, edge, mot, bx, by });
      }
    }
  }

  // Detect rectilinear mid-frame horizontal/vertical divider seams (2x2 / 3-tile Zoom/Discord calls).
  let horizSeamHits = 0;
  let horizSeamChecks = 0;
  const midY0 = Math.floor(SAMPLE_H * 0.46);
  const midY1 = Math.ceil(SAMPLE_H * 0.54);
  for (let x = Math.floor(SAMPLE_W * 0.08); x < Math.floor(SAMPLE_W * 0.92); x += 4) {
    let bestStep = 0;
    for (let y = midY0; y <= midY1; y += 2) {
      const topIdx = (Math.max(0, y - 2) * SAMPLE_W + x) * 3;
      const botIdx = (Math.min(SAMPLE_H - 1, y + 2) * SAMPLE_W + x) * 3;
      const topL = 0.299 * frame[topIdx] + 0.587 * frame[topIdx + 1] + 0.114 * frame[topIdx + 2];
      const botL = 0.299 * frame[botIdx] + 0.587 * frame[botIdx + 1] + 0.114 * frame[botIdx + 2];
      bestStep = Math.max(bestStep, Math.abs(topL - botL));
    }
    if (bestStep >= 22) horizSeamHits++;
    horizSeamChecks++;
  }

  let vertSeamHits = 0;
  let vertSeamChecks = 0;
  const midX0 = Math.floor(SAMPLE_W * 0.46);
  const midX1 = Math.ceil(SAMPLE_W * 0.54);
  for (let y = Math.floor(SAMPLE_H * 0.08); y < Math.floor(SAMPLE_H * 0.92); y += 3) {
    let bestStep = 0;
    for (let x = midX0; x <= midX1; x += 2) {
      const lIdx = (y * SAMPLE_W + Math.max(0, x - 2)) * 3;
      const rIdx = (y * SAMPLE_W + Math.min(SAMPLE_W - 1, x + 2)) * 3;
      const lL = 0.299 * frame[lIdx] + 0.587 * frame[lIdx + 1] + 0.114 * frame[lIdx + 2];
      const rL = 0.299 * frame[rIdx] + 0.587 * frame[rIdx + 1] + 0.114 * frame[rIdx + 2];
      bestStep = Math.max(bestStep, Math.abs(lL - rL));
    }
    if (bestStep >= 22) vertSeamHits++;
    vertSeamChecks++;
  }

  const hasHorizontalSplitSeam = horizSeamChecks > 0 && horizSeamHits / horizSeamChecks >= 0.55;
  const hasVerticalSplitSeam = vertSeamChecks > 0 && vertSeamHits / vertSeamChecks >= 0.55;

  const active = new Uint8Array(cells);
  for (let c = 0; c < cells; c++) {
    const ratio = cellSkinCnt[c] / Math.max(1, cellSampCnt[c]);
    if (ratio >= 0.2) active[c] = 1;
  }

  // 8-connected components across active skin cells
  const compId = new Int16Array(cells).fill(-1);
  const blobs: RawSkinBlob[] = [];
  let nextComp = 0;

  for (let by = 0; by < BLOB_ROWS; by++) {
    for (let bx = 0; bx < BLOB_COLS; bx++) {
      const start = by * BLOB_COLS + bx;
      if (!active[start] || compId[start] !== -1) continue;

      const queue: number[] = [start];
      compId[start] = nextComp;
      const memberCells = new Set<number>([start]);
      let qHead = 0;
      let minBx = bx;
      let maxBx = bx;
      let minBy = by;
      let maxBy = by;

      while (qHead < queue.length) {
        const cur = queue[qHead++];
        const cxCell = cur % BLOB_COLS;
        const cyCell = Math.floor(cur / BLOB_COLS);
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = cxCell + dx;
            const ny = cyCell + dy;
            if (nx < 0 || nx >= BLOB_COLS || ny < 0 || ny >= BLOB_ROWS) continue;
            const nb = ny * BLOB_COLS + nx;
            if (active[nb] && compId[nb] === -1) {
              compId[nb] = nextComp;
              queue.push(nb);
              memberCells.add(nb);
              if (nx < minBx) minBx = nx;
              if (nx > maxBx) maxBx = nx;
              if (ny < minBy) minBy = ny;
              if (ny > maxBy) maxBy = ny;
            }
          }
        }
      }

      nextComp++;

      // Gather exact skin pixel samples inside this connected component
      const compPts = skinPts.filter((p) => memberCells.has(p.by * BLOB_COLS + p.bx));
      if (compPts.length < 5) continue;

      let minX = 1;
      let maxX = 0;
      let minY = 1;
      let maxY = 0;
      let sumX = 0;
      let sumY = 0;
      let sumEdge = 0;
      let sumMot = 0;

      for (const p of compPts) {
        if (p.nx < minX) minX = p.nx;
        if (p.nx > maxX) maxX = p.nx;
        if (p.ny < minY) minY = p.ny;
        if (p.ny > maxY) maxY = p.ny;
        sumX += p.nx;
        sumY += p.ny;
        sumEdge += p.edge;
        sumMot += p.mot;
      }

      const bw = Math.max(0.035, maxX - minX);
      const bh = Math.max(0.045, maxY - minY);
      const area = bw * bh;

      // Skip huge background wall blobs spanning more than half the width
      if (bw > 0.52 && bh > 0.55) continue;

      // Focus head centroid on the upper head sub-band so connected neck/chest never drags faceCy down
      const headSpanByWidth = bw * (SAMPLE_W / SAMPLE_H) * 1.28;
      const headCutoffY = minY + Math.min(bh * 0.78, Math.max(bh * 0.54, headSpanByWidth));
      const headPts = compPts.filter((p) => p.ny <= headCutoffY);
      const refPts = headPts.length >= 4 ? headPts : compPts;

      let headSumX = 0;
      let headSumY = 0;
      let headMaxY = minY;
      for (const p of refPts) {
        headSumX += p.nx;
        headSumY += p.ny;
        if (p.ny > headMaxY) headMaxY = p.ny;
      }
      const headCx = headSumX / refPts.length;
      const headCy = headSumY / refPts.length;
      const headHeight = clamp(Math.max(0.06, headMaxY - minY), 0.06, 0.36);

      // Crown contrast immediately above minBy vs inside top of blob
      let crownContrast = 0;
      if (minBy > 0) {
        let topLuma = 0;
        let aboveLuma = 0;
        let cnt = 0;
        for (let gx = minBx; gx <= maxBx; gx++) {
          const inCell = minBy * BLOB_COLS + gx;
          const upCell = (minBy - 1) * BLOB_COLS + gx;
          topLuma += cellLumaSum[inCell] / Math.max(1, cellSampCnt[inCell]);
          aboveLuma += cellLumaSum[upCell] / Math.max(1, cellSampCnt[upCell]);
          cnt++;
        }
        if (cnt > 0) crownContrast = Math.abs(topLuma - aboveLuma) / cnt;
      }

      blobs.push({
        cx: sumX / compPts.length,
        cy: sumY / compPts.length,
        headCx,
        headCy,
        width: bw,
        height: bh,
        headHeight,
        area,
        skinPixels: compPts.length,
        meanMotion: sumMot / compPts.length,
        internalEdge: sumEdge / compPts.length,
        crownContrast,
      });
    }
  }

  return { blobs, hasHorizontalSplitSeam, hasVerticalSplitSeam };
}

async function scanFineVisualGrid(
  mediaPath: string,
  startTime: number,
  durationSec: number,
  sampleFps: number
): Promise<RawFrameMetrics[]> {
  const safeDur = Math.max(0.5, durationSec);
  const frameBytes = SAMPLE_W * SAMPLE_H * 3;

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
      `fps=${sampleFps},scale=${SAMPLE_W}:${SAMPLE_H},format=rgb24`,
      '-f',
      'rawvideo',
      'pipe:1',
    ];

    const proc = spawn(FFMPEG_PATH, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const samples: RawFrameMetrics[] = [];
    let pending: Buffer = Buffer.alloc(0);
    let prevFrame: Buffer | null = null;
    let frameIdx = 0;
    let errTail = '';

    const processFrame = (frame: Buffer) => {
      const t = Number((frameIdx / sampleFps).toFixed(3));
      const cells = GRID_COLS * GRID_ROWS;
      const cellMotion = new Array<number>(cells).fill(0);
      const cellSkin = new Array<number>(cells).fill(0);
      const cellEdge = new Array<number>(cells).fill(0);
      const cellLuma = new Array<number>(cells).fill(0);
      const cellCount = new Array<number>(cells).fill(0);

      let totalLumaDelta = 0;
      let totalPixels = 0;
      let highChangePixels = 0;
      let flatEdgePixels = 0;

      for (let y = 0; y < SAMPLE_H; y += 2) {
        const gy = Math.min(GRID_ROWS - 1, Math.floor((y / SAMPLE_H) * GRID_ROWS));
        for (let x = 0; x < SAMPLE_W; x += 2) {
          const gx = Math.min(GRID_COLS - 1, Math.floor((x / SAMPLE_W) * GRID_COLS));
          const c = gy * GRID_COLS + gx;
          const idx = (y * SAMPLE_W + x) * 3;
          const r = frame[idx];
          const g = frame[idx + 1];
          const b = frame[idx + 2];

          if (isLikelySkinRgb(r, g, b)) cellSkin[c]++;

          const rx = Math.min(SAMPLE_W - 1, x + 2);
          const by = Math.min(SAMPLE_H - 1, y + 2);
          const rIdx = (y * SAMPLE_W + rx) * 3;
          const bIdx = (by * SAMPLE_W + x) * 3;
          const luma = 0.299 * r + 0.587 * g + 0.114 * b;
          const lumaR = 0.299 * frame[rIdx] + 0.587 * frame[rIdx + 1] + 0.114 * frame[rIdx + 2];
          const lumaB = 0.299 * frame[bIdx] + 0.587 * frame[bIdx + 1] + 0.114 * frame[bIdx + 2];
          const edgeVal = Math.abs(luma - lumaR) + Math.abs(luma - lumaB);
          cellEdge[c] += edgeVal;
          if (edgeVal <= 0.6) flatEdgePixels++;
          cellLuma[c] += luma;

          let diff = 0;
          if (prevFrame) {
            const pr = prevFrame[idx];
            const pg = prevFrame[idx + 1];
            const pb = prevFrame[idx + 2];
            diff = (Math.abs(r - pr) + Math.abs(g - pg) + Math.abs(b - pb)) / 3;
            const prevLuma = 0.299 * pr + 0.587 * pg + 0.114 * pb;
            totalLumaDelta += Math.abs(luma - prevLuma);
            if (diff > 28) highChangePixels++;
          }
          cellMotion[c] += diff;
          cellCount[c]++;
          totalPixels++;
        }
      }

      for (let c = 0; c < cells; c++) {
        const n = Math.max(1, cellCount[c]);
        cellMotion[c] = Number((cellMotion[c] / n).toFixed(2));
        cellSkin[c] = Number((cellSkin[c] / n).toFixed(4));
        cellEdge[c] = Number((cellEdge[c] / n).toFixed(2));
        cellLuma[c] = Number((cellLuma[c] / n).toFixed(2));
      }

      // Compute L-shaped corner PIP border contrast along inner horizontal & vertical edges
      const zoneStats = CANDIDATE_CAM_ZONES.map((zone) => {
        const x0 = Math.max(2, Math.floor(zone.x * SAMPLE_W));
        const y0 = Math.max(2, Math.floor(zone.y * SAMPLE_H));
        const x1 = Math.min(SAMPLE_W - 3, Math.ceil((zone.x + zone.width) * SAMPLE_W));
        const y1 = Math.min(SAMPLE_H - 3, Math.ceil((zone.y + zone.height) * SAMPLE_H));

        let motionSum = 0;
        let skinHits = 0;
        let skinSumX = 0;
        let skinSumY = 0;
        let minSkinX = x1;
        let maxSkinX = x0;
        let minSkinY = y1;
        let maxSkinY = y0;
        let zoneCount = 0;
        let horizGrad = 0;
        let horizCnt = 0;
        let vertGrad = 0;
        let vertCnt = 0;

        for (let y = y0; y < y1; y += 2) {
          for (let x = x0; x < x1; x += 2) {
            const idx = (y * SAMPLE_W + x) * 3;
            const r = frame[idx];
            const g = frame[idx + 1];
            const b = frame[idx + 2];

            if (isLikelySkinRgb(r, g, b)) {
              skinHits++;
              skinSumX += x / SAMPLE_W;
              skinSumY += y / SAMPLE_H;
              if (x < minSkinX) minSkinX = x;
              if (x > maxSkinX) maxSkinX = x;
              if (y < minSkinY) minSkinY = y;
              if (y > maxSkinY) maxSkinY = y;
            }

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

        // Measure inner horizontal border (inset slightly inside zone vs outside) & inner vertical border
        const innerY =
          zone.y < 0.4 ? Math.max(0, y1 - 3) : Math.min(SAMPLE_H - 1, y0 + 3);
        const outerY =
          zone.y < 0.4 ? Math.min(SAMPLE_H - 1, y1 + 3) : Math.max(0, y0 - 3);
        for (let x = x0 + 2; x <= x1 - 2; x += 3) {
          const inIdx = (innerY * SAMPLE_W + x) * 3;
          const outIdx = (outerY * SAMPLE_W + x) * 3;
          horizGrad +=
            (Math.abs(frame[inIdx] - frame[outIdx]) +
              Math.abs(frame[inIdx + 1] - frame[outIdx + 1]) +
              Math.abs(frame[inIdx + 2] - frame[outIdx + 2])) /
            3;
          horizCnt++;
        }

        const innerX =
          zone.x < 0.5 ? Math.max(0, x1 - 3) : Math.min(SAMPLE_W - 1, x0 + 3);
        const outerX =
          zone.x < 0.5 ? Math.min(SAMPLE_W - 1, x1 + 3) : Math.max(0, x0 - 3);
        for (let y = y0 + 2; y <= y1 - 2; y += 3) {
          const inIdx = (y * SAMPLE_W + innerX) * 3;
          const outIdx = (y * SAMPLE_W + outerX) * 3;
          vertGrad +=
            (Math.abs(frame[inIdx] - frame[outIdx]) +
              Math.abs(frame[inIdx + 1] - frame[outIdx + 1]) +
              Math.abs(frame[inIdx + 2] - frame[outIdx + 2])) /
            3;
          vertCnt++;
        }

        const avgH = horizCnt > 0 ? horizGrad / horizCnt : 0;
        const avgV = vertCnt > 0 ? vertGrad / vertCnt : 0;
        const borderStrength = avgH + avgV;
        const lBorderRatio = Math.min(avgH, avgV) / Math.max(1, Math.max(avgH, avgV));

        const fallbackCx = zone.x + zone.width * 0.5;
        const fallbackCy = zone.y + zone.height * 0.44;
        return {
          motion: zoneCount > 0 ? Number((motionSum / zoneCount).toFixed(2)) : 0,
          skinRatio: zoneCount > 0 ? Number((skinHits / zoneCount).toFixed(4)) : 0,
          borderStrength: Number(borderStrength.toFixed(2)),
          lBorderRatio: Number(lBorderRatio.toFixed(2)),
          skinCx: skinHits > 0 ? skinSumX / skinHits : fallbackCx,
          skinCy: skinHits > 0 ? skinSumY / skinHits : fallbackCy,
          skinSpanW: skinHits > 2 ? Math.max(0.06, (maxSkinX - minSkinX) / SAMPLE_W) : zone.width * 0.4,
          skinSpanH: skinHits > 2 ? Math.max(0.08, (maxSkinY - minSkinY) / SAMPLE_H) : zone.height * 0.45,
        };
      });

      const blobResult = extractFrameSkinBlobs(frame, prevFrame);
      const wideText = analyzeWideTextAndContentFromRgb(frame, SAMPLE_W, SAMPLE_H);

      // Spatial luma shift across 16x9 cells catches hard camera switches even under matching studio exposure.
      let changedCells = 0;
      if (samples.length > 0) {
        const prevCellLuma = samples[samples.length - 1].cellLuma;
        for (let c = 0; c < cells; c++) {
          if (Math.abs(cellLuma[c] - (prevCellLuma[c] ?? 0)) >= 18) changedCells++;
        }
      }
      const changedCellScore = Math.round((changedCells / cells) * 100);
      const avgLumaDelta = totalPixels > 0 ? Number((totalLumaDelta / totalPixels).toFixed(2)) : 0;
      const rawCutScore =
        totalPixels > 0 ? Math.min(100, Math.round((highChangePixels / totalPixels) * 140)) : 0;
      const sceneCutScore = Math.max(rawCutScore, changedCellScore);

      const zeroEdgeRatio =
        totalPixels > 0 ? Number((flatEdgePixels / totalPixels).toFixed(3)) : 0;

      samples.push({
        t,
        ...(samples.length < 180 ? { rgbFrame: Buffer.from(frame) } : {}),
        cellMotion,
        cellSkin,
        cellEdge,
        cellLuma,
        zoneStats,
        skinBlobs: blobResult.blobs,
        wideText,
        hasHorizontalSplitSeam: blobResult.hasHorizontalSplitSeam,
        hasVerticalSplitSeam: blobResult.hasVerticalSplitSeam,
        avgLumaDelta,
        sceneCutScore,
        zeroEdgeRatio,
      });

      prevFrame = Buffer.from(frame);
      frameIdx++;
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
      errTail = (errTail + chunk.toString('utf8')).slice(-800);
    });
    proc.on('error', (err) => reject(err));
    proc.on('close', (code) => {
      if (code !== 0 && samples.length === 0) {
        reject(new Error(errTail || `FFmpeg smart layout scan exited with ${code}`));
        return;
      }
      resolve(samples);
    });
  });
}

function measureBoxInSamples(
  samples: RawFrameMetrics[],
  box: { x: number; y: number; width: number; height: number }
): {
  avgMotion: number;
  avgSkin: number;
  avgEdge: number;
  skinCx: number;
  skinCy: number;
  skinHeight: number;
  perFrameMotion: number[];
} {
  if (!samples.length) {
    return {
      avgMotion: 0,
      avgSkin: 0,
      avgEdge: 0,
      skinCx: box.x + box.width * 0.5,
      skinCy: box.y + box.height * 0.42,
      skinHeight: box.height * 0.42,
      perFrameMotion: [],
    };
  }
  const gx0 = Math.max(0, Math.floor(box.x * GRID_COLS));
  const gy0 = Math.max(0, Math.floor(box.y * GRID_ROWS));
  const gx1 = Math.min(GRID_COLS - 1, Math.floor((box.x + box.width) * GRID_COLS));
  const gy1 = Math.min(GRID_ROWS - 1, Math.floor((box.y + box.height) * GRID_ROWS));

  let motionTotal = 0;
  let skinTotal = 0;
  let edgeTotal = 0;
  let skinWeightedX = 0;
  let skinWeightedY = 0;
  let skinWeightSum = 0;
  let minSkinRow = gy1;
  let maxSkinRow = gy0;
  const perFrameMotion: number[] = [];

  for (const s of samples) {
    let fm = 0;
    let fs = 0;
    let fe = 0;
    let cnt = 0;
    for (let gy = gy0; gy <= gy1; gy++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const idx = gy * GRID_COLS + gx;
        fm += s.cellMotion[idx] ?? 0;
        const sk = s.cellSkin[idx] ?? 0;
        fs += sk;
        fe += s.cellEdge[idx] ?? 0;
        if (sk > 0.04) {
          skinWeightedX += ((gx + 0.5) / GRID_COLS) * sk;
          skinWeightedY += ((gy + 0.5) / GRID_ROWS) * sk;
          skinWeightSum += sk;
          if (gy < minSkinRow) minSkinRow = gy;
          if (gy > maxSkinRow) maxSkinRow = gy;
        }
        cnt++;
      }
    }
    const n = Math.max(1, cnt);
    const frameMotion = fm / n;
    perFrameMotion.push(frameMotion);
    motionTotal += frameMotion;
    skinTotal += fs / n;
    edgeTotal += fe / n;
  }

  return {
    avgMotion: motionTotal / samples.length,
    avgSkin: skinTotal / samples.length,
    avgEdge: edgeTotal / samples.length,
    skinCx: skinWeightSum > 0 ? skinWeightedX / skinWeightSum : box.x + box.width * 0.5,
    skinCy: skinWeightSum > 0 ? skinWeightedY / skinWeightSum : box.y + box.height * 0.42,
    skinHeight:
      skinWeightSum > 0
        ? clamp(((maxSkinRow - minSkinRow + 1) / GRID_ROWS) * 0.72, box.height * 0.25, box.height * 0.65)
        : box.height * 0.42,
    perFrameMotion,
  };
}

interface TrackedHeadCluster extends AnalyzedFaceCluster {
  perFrame: Map<number, { cx: number; cy: number; height: number }>;
  jitter: number;
  area: number;
  meanMotion: number;
}

/**
 * Cross-frame head blob tracker with strict torso/gesture-cone hand suppression:
 * - Prevents gesturing hands above, beside, or below a speaker from creating Split (2) or Four (4).
 * - Preserves true 2, 3, and 4-person layouts (side-by-side podcasts and 2x2 / 3-tile video calls).
 * - Produces sub-pixel continuous headCx/headCy for accurate speaker centering.
 */
function detectFullFrameFaceTracksHeuristic(
  samples: RawFrameMetrics[],
  excludeZone?: { x: number; y: number; width: number; height: number }
): TrackedHeadCluster[] {
  if (!samples.length) return [];

  const nSamp = samples.length;
  const splitSeamRatio =
    samples.filter((s) => s.hasHorizontalSplitSeam).length / nSamp;
  const hasHorizontalSplitSeam = splitSeamRatio >= 0.42;

  interface AccTrack {
    observations: Array<{ frameIdx: number; blob: RawSkinBlob }>;
    meanCx: number;
    meanCy: number;
  }

  const rawTracks: AccTrack[] = [];

  for (let fIdx = 0; fIdx < nSamp; fIdx++) {
    const frameBlobs = samples[fIdx].skinBlobs.filter((b) => {
      if (!excludeZone) return true;
      return !(
        b.headCx >= excludeZone.x &&
        b.headCx <= excludeZone.x + excludeZone.width &&
        b.headCy >= excludeZone.y &&
        b.headCy <= excludeZone.y + excludeZone.height
      );
    });

    // Greedy nearest-neighbor association per frame so two blobs in the same frame never merge into one track
    const usedTracks = new Set<number>();
    const sortedBlobs = [...frameBlobs].sort((a, b) => b.area - a.area);
    for (const blob of sortedBlobs) {
      let bestIdx = -1;
      let bestDist = 0.16;
      for (let ti = 0; ti < rawTracks.length; ti++) {
        if (usedTracks.has(ti)) continue;
        const tr = rawTracks[ti];
        const d = Math.hypot(tr.meanCx - blob.headCx, tr.meanCy - blob.headCy);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = ti;
        }
      }
      if (bestIdx >= 0) {
        const tr = rawTracks[bestIdx];
        tr.observations.push({ frameIdx: fIdx, blob });
        const len = tr.observations.length;
        tr.meanCx = (tr.meanCx * (len - 1) + blob.headCx) / len;
        tr.meanCy = (tr.meanCy * (len - 1) + blob.headCy) / len;
        usedTracks.add(bestIdx);
      } else {
        rawTracks.push({
          observations: [{ frameIdx: fIdx, blob }],
          meanCx: blob.headCx,
          meanCy: blob.headCy,
        });
      }
    }
  }

  const minHits = nSamp >= 4 ? Math.max(2, Math.ceil(nSamp * 0.34)) : 1;

  interface ScoredCandidate {
    headCx: number;
    headCy: number;
    width: number;
    height: number;
    area: number;
    persistence: number;
    jitter: number;
    meanMotion: number;
    internalEdge: number;
    crownContrast: number;
    headScore: number;
    perFrame: Map<number, { cx: number; cy: number; height: number }>;
  }

  const candidates: ScoredCandidate[] = [];
  for (const tr of rawTracks) {
    const persistence = tr.observations.length / nSamp;
    if (tr.observations.length < minHits) continue;

    const cxs = tr.observations.map((o) => o.blob.headCx);
    const cys = tr.observations.map((o) => o.blob.headCy);
    const ws = tr.observations.map((o) => o.blob.width);
    const hs = tr.observations.map((o) => o.blob.headHeight);
    const areas = tr.observations.map((o) => o.blob.area);

    const medCx = median(cxs);
    const medCy = median(cys);
    const medW = median(ws);
    const medH = median(hs);
    const medArea = median(areas);
    const jitter = Math.hypot(stdDev(cxs, medCx), stdDev(cys, medCy));

    const meanMotion =
      tr.observations.reduce((s, o) => s + o.blob.meanMotion, 0) / tr.observations.length;
    const internalEdge =
      tr.observations.reduce((s, o) => s + o.blob.internalEdge, 0) / tr.observations.length;
    const crownContrast =
      tr.observations.reduce((s, o) => s + o.blob.crownContrast, 0) / tr.observations.length;

    // Reject tiny noise specks, ultra-flat edge smudges, or wildly sweeping hands
    if (medArea < 0.0028 || medW < 0.036 || medH < 0.055) continue;
    if (jitter > 0.085 && persistence < 0.7) continue;

    // Head plausibility favors: high persistence, low jitter, upper/mid frame position (0.14..0.58), and head-sized area
    const upperBandBonus = medCy >= 0.12 && medCy <= 0.58 ? 1.35 : medCy <= 0.68 ? 1.0 : 0.58;
    const stabilityWeight = 1 / (1 + jitter * 22);
    const edgeBonus = 1 + Math.min(0.25, internalEdge / 40) + Math.min(0.2, crownContrast / 60);
    const headScore =
      Math.pow(persistence, 1.35) *
      Math.sqrt(Math.max(0.003, medArea)) *
      upperBandBonus *
      stabilityWeight *
      edgeBonus;

    const perFrame = new Map<number, { cx: number; cy: number; height: number }>();
    for (const o of tr.observations) {
      perFrame.set(o.frameIdx, {
        cx: o.blob.headCx,
        cy: o.blob.headCy,
        height: o.blob.headHeight,
      });
    }

    candidates.push({
      headCx: medCx,
      headCy: medCy,
      width: medW,
      height: medH,
      area: medArea,
      persistence,
      jitter,
      meanMotion,
      internalEdge,
      crownContrast,
      headScore,
      perFrame,
    });
  }

  if (!candidates.length) return [];

  candidates.sort((a, b) => b.headScore - a.headScore);
  const accepted: ScoredCandidate[] = [];

  for (const cand of candidates) {
    if (accepted.length >= 4) break;
    let isDuplicateOrHand = false;

    for (const existing of accepted) {
      const dx = Math.abs(cand.headCx - existing.headCx);
      const dy = Math.abs(cand.headCy - existing.headCy);
      const dist = Math.hypot(dx, dy);

      // 1. Same person jitter duplicate
      if (dist < 0.17) {
        isDuplicateOrHand = true;
        break;
      }

      // 2. Lower torso / gesturing hand / forearm on table below a speaker (unless a horizontal split seam or ultra-stable grid tile separates panels!)
      const areaRatioToExisting =
        Math.min(cand.area, existing.area) / Math.max(cand.area, existing.area);
      const isUltraStableGridTile =
        areaRatioToExisting >= 0.55 &&
        cand.persistence >= 0.72 &&
        cand.jitter <= 0.026 &&
        cand.meanMotion <= 7.5 &&
        cand.headCy >= 0.62;
      const torsoConeX = Math.max(0.26, existing.width * 2.2);
      if (
        !hasHorizontalSplitSeam &&
        !isUltraStableGridTile &&
        dx < torsoConeX &&
        cand.headCy > existing.headCy + 0.1
      ) {
        isDuplicateOrHand = true;
        break;
      }

      // 3. Gesturing hand passing ABOVE or BESIDE a seated speaker
      const nearSpeakerX = dx < Math.max(0.32, existing.width * 2.5);
      const muchSmaller = cand.area < existing.area * 0.44;
      const fleetingOrSweeping =
        cand.persistence < Math.min(0.7, existing.persistence * 0.78) ||
        (cand.jitter > 0.036 && cand.jitter > existing.jitter * 1.9);
      const hyperactiveHand =
        cand.meanMotion > Math.max(9, existing.meanMotion * 2.2) &&
        (cand.persistence < 0.85 || cand.area < existing.area * 0.65);

      if (
        !hasHorizontalSplitSeam &&
        nearSpeakerX &&
        (muchSmaller || fleetingOrSweeping || hyperactiveHand)
      ) {
        isDuplicateOrHand = true;
        break;
      }

      // 4. Same-row secondary check: require solid gap & comparable head proportions for a real second speaker
      if (dy < 0.22 && dx < 0.22) {
        isDuplicateOrHand = true;
        break;
      }
    }

    if (isDuplicateOrHand) continue;

    // Require genuine persistence/stability for 2nd, 3rd, and 4th heads so transient artifacts never inflate 1->2 or 2->4
    if (accepted.length >= 1) {
      const primary = accepted[0];
      const areaRatio = Math.min(cand.area, primary.area) / Math.max(cand.area, primary.area);
      if (cand.persistence < 0.48 || cand.jitter > 0.048 || areaRatio < 0.34) {
        continue;
      }
      // Without a horizontal split seam, a lower-edge blob (cy > 0.62) must look like a true static video tile, not hands on a table
      const isStaticLowerTile =
        areaRatio >= 0.55 &&
        cand.persistence >= 0.72 &&
        cand.jitter <= 0.026 &&
        cand.meanMotion <= 7.5;
      if (!hasHorizontalSplitSeam && cand.headCy > 0.62 && !isStaticLowerTile) {
        continue;
      }
    }

    if (accepted.length >= 2) {
      // Extra strictness for 3rd and 4th participants to prevent 2 speakers -> 4 layout
      if (cand.persistence < 0.56 || cand.jitter > 0.038) {
        continue;
      }
    }

    accepted.push(cand);
  }

  // Deterministic reading order: top-to-bottom row (when 3-4 grid), left-to-right within row
  accepted.sort((a, b) =>
    Math.abs(a.headCy - b.headCy) < 0.22 ? a.headCx - b.headCx : a.headCy - b.headCy
  );

  return accepted.map((p, idx) => ({
    id: `person-${idx + 1}`,
    cx: Number(p.headCx.toFixed(3)),
    cy: Number(p.headCy.toFixed(3)),
    width: Number(clamp(p.width, 0.1, 0.42).toFixed(3)),
    height: Number(clamp(p.height, 0.08, 0.36).toFixed(3)),
    persistence: Number(clamp(p.persistence, 0.35, 0.98).toFixed(2)),
    isCornerOverlay: false,
    perFrame: p.perFrame,
    jitter: p.jitter,
    area: p.area,
    meanMotion: p.meanMotion,
  }));
}

/**
 * Detects genuine screenshare / presentation / slide regions while rejecting
 * symmetrical studio backgrounds flanking a centered talking head.
 */
function detectNonSpeakerContentRegion(
  samples: RawFrameMetrics[],
  speakerBoxes: Array<{ x: number; y: number; width: number; height: number }>,
  webcamBox?: { x: number; y: number; width: number; height: number }
): {
  hasContentRegion: boolean;
  contentScore: number;
  region: SmartLayoutRegionAdjustment;
} {
  if (!samples.length) {
    return {
      hasContentRegion: false,
      contentScore: 0,
      region: { x: 0.18, y: 0.06, width: 0.64, height: 0.88 },
    };
  }

  // If 1 speaker is centered without a corner PIP webcam, left/right studio backdrop is NOT a screenshare
  if (!webcamBox && speakerBoxes.length === 1) {
    const spCx = speakerBoxes[0].x + speakerBoxes[0].width * 0.5;
    if (spCx >= 0.36 && spCx <= 0.64) {
      const leftStats = measureBoxInSamples(samples, { x: 0, y: 0.08, width: 0.28, height: 0.84 });
      const rightStats = measureBoxInSamples(samples, { x: 0.72, y: 0.08, width: 0.28, height: 0.84 });
      const asymmetricScreen =
        Math.abs(leftStats.avgEdge - rightStats.avgEdge) > 10 ||
        Math.abs(leftStats.avgMotion - rightStats.avgMotion) > 4.5;
      if (!asymmetricScreen) {
        return {
          hasContentRegion: false,
          contentScore: 0,
          region: { x: 0.18, y: 0.06, width: 0.64, height: 0.88 },
        };
      }
    }
  }

  const excludeAll = [...speakerBoxes, ...(webcamBox ? [webcamBox] : [])];
  const cellScore = new Array<number>(GRID_COLS * GRID_ROWS).fill(0);
  let activeContentCells = 0;
  let totalCheckedCells = 0;

  for (let gy = 0; gy < GRID_ROWS; gy++) {
    const cy = (gy + 0.5) / GRID_ROWS;
    for (let gx = 0; gx < GRID_COLS; gx++) {
      const cx = (gx + 0.5) / GRID_COLS;
      const inExcluded = excludeAll.some(
        (b) => cx >= b.x && cx <= b.x + b.width && cy >= b.y && cy <= b.y + b.height
      );
      if (inExcluded) continue;

      const idx = gy * GRID_COLS + gx;
      let edgeSum = 0;
      let motionSum = 0;
      let skinSum = 0;
      for (const s of samples) {
        edgeSum += s.cellEdge[idx] ?? 0;
        motionSum += s.cellMotion[idx] ?? 0;
        skinSum += s.cellSkin[idx] ?? 0;
      }
      const avgEdge = edgeSum / samples.length;
      const avgMotion = motionSum / samples.length;
      const avgSkin = skinSum / samples.length;

      // Structured UI / slides / charts / screens have crisp edges or dynamic non-skin screen motion.
      const nonSkinBonus = avgSkin < 0.07 ? 1.0 : 0.35;
      const score = (Math.min(42, avgEdge) * 0.72 + Math.min(35, avgMotion) * 1.15) * nonSkinBonus;
      cellScore[idx] = score;
      if (score >= 11.0) activeContentCells++;
      totalCheckedCells++;
    }
  }

  const coverageRatio = activeContentCells / Math.max(1, totalCheckedCells);
  const sortedScores = [...cellScore].filter((v) => v > 0).sort((a, b) => b - a);
  const topQuartileCount = Math.max(4, Math.floor(sortedScores.length * 0.25));
  const topQuartileAvg =
    sortedScores.length > 0
      ? sortedScores.slice(0, topQuartileCount).reduce((a, b) => a + b, 0) / topQuartileCount
      : 0;

  const contentScore = clamp(topQuartileAvg / 24, 0, 1);

  // Cluster active cells (>= threshold) into 8-connected regions so scattered corner overlays
  // (e.g. QR code + studio shelf + chat) never merge into a fake {0,0,1,1} full-frame screenshare.
  const threshold = Math.max(9.5, topQuartileAvg * 0.58);
  const visited = new Uint8Array(GRID_COLS * GRID_ROWS);
  interface GridCluster {
    minGx: number;
    maxGx: number;
    minGy: number;
    maxGy: number;
    cellCount: number;
    scoreSum: number;
  }
  const clusters: GridCluster[] = [];

  for (let gy = 0; gy < GRID_ROWS; gy++) {
    for (let gx = 0; gx < GRID_COLS; gx++) {
      const start = gy * GRID_COLS + gx;
      if (visited[start] || cellScore[start] < threshold) continue;
      visited[start] = 1;
      const queue = [start];
      let head = 0;
      const cl: GridCluster = {
        minGx: gx,
        maxGx: gx,
        minGy: gy,
        maxGy: gy,
        cellCount: 0,
        scoreSum: 0,
      };
      while (head < queue.length) {
        const cur = queue[head++];
        const cx = cur % GRID_COLS;
        const cy = Math.floor(cur / GRID_COLS);
        cl.cellCount++;
        cl.scoreSum += cellScore[cur];
        if (cx < cl.minGx) cl.minGx = cx;
        if (cx > cl.maxGx) cl.maxGx = cx;
        if (cy < cl.minGy) cl.minGy = cy;
        if (cy > cl.maxGy) cl.maxGy = cy;

        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 0 || nx >= GRID_COLS || ny < 0 || ny >= GRID_ROWS) continue;
            const nb = ny * GRID_COLS + nx;
            if (!visited[nb] && cellScore[nb] >= threshold) {
              visited[nb] = 1;
              queue.push(nb);
            }
          }
        }
      }
      clusters.push(cl);
    }
  }

  let bestValidCluster: {
    rx: number;
    ry: number;
    rw: number;
    rh: number;
    scoreSum: number;
  } | null = null;

  for (const cl of clusters) {
    const rx = clamp(cl.minGx / GRID_COLS, 0, 0.7);
    const ry = clamp(cl.minGy / GRID_ROWS, 0, 0.7);
    const rw = clamp((cl.maxGx - cl.minGx + 1) / GRID_COLS, 0.06, 1 - rx);
    const rh = clamp((cl.maxGy - cl.minGy + 1) / GRID_ROWS, 0.06, 1 - ry);
    const bboxCells = (cl.maxGx - cl.minGx + 1) * (cl.maxGy - cl.minGy + 1);
    const fillRatio = cl.cellCount / Math.max(1, bboxCells);

    if (cl.cellCount < 12 || rw < 0.36 || rh < 0.36 || fillRatio < 0.38) continue;

    // Reject full-frame / horizontal-strip bounding boxes that engulf seated speaker(s) in a non-webcam studio/react video
    const engulfedSpeakers = speakerBoxes.filter((sb) => {
      const scx = sb.x + sb.width * 0.5;
      const scy = sb.y + sb.height * 0.45;
      return scx >= rx + 0.04 && scx <= rx + rw - 0.04 && scy >= ry + 0.04 && scy <= ry + rh - 0.04;
    }).length;
    if (!webcamBox && engulfedSpeakers >= 1 && rw >= 0.75 && rh >= 0.52) {
      continue;
    }

    if (!bestValidCluster || cl.scoreSum > bestValidCluster.scoreSum) {
      bestValidCluster = { rx, ry, rw, rh, scoreSum: cl.scoreSum };
    }
  }

  if (!bestValidCluster) {
    return {
      hasContentRegion: false,
      contentScore: 0,
      region: { x: 0.18, y: 0.06, width: 0.64, height: 0.88 },
    };
  }

  const { rx, ry, rw, rh } = bestValidCluster;
  const hasContentRegion =
    coverageRatio >= 0.18 && contentScore >= 0.42 && rw >= 0.36 && rh >= 0.36;

  return {
    hasContentRegion,
    contentScore: Number(contentScore.toFixed(2)),
    region: {
      x: Number(rx.toFixed(3)),
      y: Number(ry.toFixed(3)),
      width: Number(rw.toFixed(3)),
      height: Number(rh.toFixed(3)),
    },
  };
}

function buildPersonRoiFromCluster(
  c: Pick<AnalyzedFaceCluster, 'cx' | 'cy' | 'width' | 'height'>,
  override?: { cx: number; cy: number; height: number }
): SmartLayoutRegionAdjustment {
  const cx = override ? override.cx : c.cx;
  const cy = override ? override.cy : c.cy;
  const fh = clamp(override ? override.height : c.height, 0.12, 0.34);
  return {
    x: Number(clamp(cx - 0.18, 0, 0.64).toFixed(3)),
    y: Number(clamp(cy - 0.28, 0, 0.55).toFixed(3)),
    width: 0.36,
    height: 0.82,
    faceCx: Number(cx.toFixed(3)),
    faceCy: Number(cy.toFixed(3)),
    faceHeight: Number(fh.toFixed(3)),
  };
}

export async function analyzeForSmartLayout(
  params: SmartLayoutAnalyzeParams
): Promise<SmartLayoutAnalysisTimeline> {
  const {
    mediaPath,
    startTime,
    endTime,
    hasAudio = true,
    srcWidth = 1920,
    srcHeight = 1080,
    segments = [],
    userCameraBox,
    respectUserCameraBox = false,
  } = params;

  const durationSec = Math.max(0.5, endTime - startTime);
  const sampleIntervalSec = params.sampleIntervalSec ?? (durationSec <= 180 ? 0.5 : 1.0);
  const sampleFps = Number((1 / sampleIntervalSec).toFixed(3));

  const [rawSamples, audio] = await Promise.all([
    scanFineVisualGrid(mediaPath, startTime, durationSec, sampleFps).catch(
      () => [] as RawFrameMetrics[]
    ),
    detectAudioEvents(mediaPath, startTime, durationSec, hasAudio).catch(() => ({
      durationSec,
      baselineRmsDb: -35,
      speechActiveRatio: 0.5,
      silenceGaps: [],
      events: [],
    })),
  ]);

  // Compute shot cut boundaries early so neural face verification samples every distinct camera cut.
  const cutIndices: number[] = [0];
  for (let i = 2; i < rawSamples.length; i++) {
    const f = rawSamples[i];
    const prevCut = cutIndices[cutIndices.length - 1];
    if ((f.sceneCutScore >= 36 || f.avgLumaDelta >= 13) && i - prevCut >= 2) {
      cutIndices.push(i);
    }
  }
  const shotBoundaries =
    rawSamples.length > 0
      ? cutIndices.map((s0, k) => ({
          s0,
          s1: k + 1 < cutIndices.length ? cutIndices[k + 1] : rawSamples.length,
        }))
      : [{ s0: 0, s1: 0 }];

  const avgZeroEdgeRatio =
    rawSamples.length > 0
      ? rawSamples.reduce((acc, s) => acc + s.zeroEdgeRatio, 0) / rawSamples.length
      : 0;
  const isSyntheticFlatVideo = rawSamples.length > 0 && avgZeroEdgeRatio >= 0.72;

  // 1. Face Detection: external Vision Worker if configured, else local BlazeFace neural detector on real video.
  let usedVisionWorker = false;
  let usedNeuralFaceDetector = false;
  const neuralSampledRelTimes: number[] = [];
  const visionTracks: Array<{
    id: string;
    cx: number;
    cy: number;
    w: number;
    h: number;
    hits: number;
    maxScore: number;
    avgActivity: number;
    isCorner: boolean;
    samples: Array<{ t: number; cx: number; cy: number; w: number; h: number; activity: number; score: number }>;
  }> = [];

  if (process.env.AI_WORKER_URL) {
    const frameCount = Math.min(18, Math.max(4, Math.floor(durationSec / 2.5) + 3));
    const timestamps = Array.from({ length: frameCount }, (_, i) =>
      startTime + ((i + 0.5) / frameCount) * durationSec
    );
    try {
      const detected = await withCandidateFrames(mediaPath, timestamps, async (frames) => {
        if (!frames.length) return [];
        return localVisionProvider.detectFaces(frames);
      });
      if (detected.length > 0) {
        usedVisionWorker = true;
        detected.forEach((frame, idx) => {
          const relT = timestamps[idx] - startTime;
          neuralSampledRelTimes.push(relT);
          for (const face of frame.faces) {
            const cx = (face.xmin + face.xmax) / 2;
            const cy = (face.ymin + face.ymax) / 2;
            const fw = Math.max(0.04, face.xmax - face.xmin);
            const fh = Math.max(0.05, face.ymax - face.ymin);
            const act = Math.max(0, Math.min(1, face.activity ?? 0));
            const existing = visionTracks.find((tr) => Math.hypot(tr.cx - cx, tr.cy - cy) < 0.14);
            if (existing) {
              existing.cx = (existing.cx * existing.hits + cx) / (existing.hits + 1);
              existing.cy = (existing.cy * existing.hits + cy) / (existing.hits + 1);
              existing.w = Math.max(existing.w, fw);
              existing.h = Math.max(existing.h, fh);
              existing.avgActivity =
                (existing.avgActivity * existing.hits + act) / (existing.hits + 1);
              existing.hits++;
              existing.samples.push({ t: relT, cx, cy, w: fw, h: fh, activity: act, score: 0.9 });
            } else {
              visionTracks.push({
                id: `person-${visionTracks.length + 1}`,
                cx,
                cy,
                w: fw,
                h: fh,
                hits: 1,
                maxScore: 0.9,
                avgActivity: act,
                isCorner: false,
                samples: [{ t: relT, cx, cy, w: fw, h: fh, activity: act, score: 0.9 }],
              });
            }
          }
        });
      }
    } catch {
      usedVisionWorker = false;
    }
  } else if (!isSyntheticFlatVideo) {
    // Sample EVERY camera shot boundary (up to 24 frames) so late shots like 0:50 never fall back to color-skin heuristics.
    const relTimestamps: number[] = [];
    if (shotBoundaries.length <= 1) {
      for (const frac of [0.18, 0.42, 0.66, 0.86]) {
        relTimestamps.push(Number((frac * durationSec).toFixed(2)));
      }
    } else if (shotBoundaries.length <= 6) {
      for (const sh of shotBoundaries) {
        const t0 = rawSamples[sh.s0]?.t ?? 0;
        const lastIdx = Math.max(sh.s0, sh.s1 - 1);
        const t1 = (rawSamples[lastIdx]?.t ?? t0) + sampleIntervalSec;
        const span = Math.max(0.4, t1 - t0);
        relTimestamps.push(Number((t0 + span * 0.3).toFixed(2)));
        relTimestamps.push(Number((t0 + span * 0.7).toFixed(2)));
      }
    } else {
      for (const sh of shotBoundaries.slice(0, 24)) {
        const t0 = rawSamples[sh.s0]?.t ?? 0;
        const lastIdx = Math.max(sh.s0, sh.s1 - 1);
        const t1 = (rawSamples[lastIdx]?.t ?? t0) + sampleIntervalSec;
        const span = Math.max(0.4, t1 - t0);
        relTimestamps.push(Number((t0 + span * 0.5).toFixed(2)));
      }
    }
    const uniqueAbsTimestamps = [
      ...new Set(
        relTimestamps
          .slice(0, 24)
          .map((rt) => Number((startTime + clamp(rt, 0.1, Math.max(0.2, durationSec - 0.1))).toFixed(2)))
      ),
    ];

    try {
      const neuralFrames = await detectNeuralFacesOnVideoFrames({
        mediaPath,
        timestamps: uniqueAbsTimestamps,
        srcWidth,
        srcHeight,
      });
      if (neuralFrames.length > 0) {
        usedNeuralFaceDetector = true;
        const hasSplitSeamClip =
          rawSamples.filter((s) => s.hasHorizontalSplitSeam || s.hasVerticalSplitSeam).length /
            Math.max(1, rawSamples.length) >=
          0.35;

        for (const frame of neuralFrames) {
          const relT = frame.t - startTime;
          neuralSampledRelTimes.push(relT);
          const consolidated = consolidateShotFaceDetections(frame.faces, hasSplitSeamClip);
          for (const face of consolidated) {
            if (face.score < 0.55) continue;
            const existing = visionTracks.find(
              (tr) => Math.hypot(tr.cx - face.cx, tr.cy - face.cy) < 0.17
            );
            if (existing) {
              existing.cx = (existing.cx * existing.hits + face.cx) / (existing.hits + 1);
              existing.cy = (existing.cy * existing.hits + face.cy) / (existing.hits + 1);
              existing.w = Math.max(existing.w, face.width);
              existing.h = Math.max(existing.h, face.height);
              existing.maxScore = Math.max(existing.maxScore, face.score);
              existing.hits++;
              existing.samples.push({
                t: relT,
                cx: face.cx,
                cy: face.cy,
                w: face.width,
                h: face.height,
                activity: 0.5,
                score: face.score,
              });
            } else {
              visionTracks.push({
                id: `person-${visionTracks.length + 1}`,
                cx: face.cx,
                cy: face.cy,
                w: face.width,
                h: face.height,
                hits: 1,
                maxScore: face.score,
                avgActivity: 0.5,
                isCorner: false,
                samples: [
                  {
                    t: relT,
                    cx: face.cx,
                    cy: face.cy,
                    w: face.width,
                    h: face.height,
                    activity: 0.5,
                    score: face.score,
                  },
                ],
              });
            }
          }
        }
      }
    } catch {
      usedNeuralFaceDetector = false;
    }
  }

  // 2. Corner PIP Zone Scoring & Disambiguation (distinguish true corner gaming PIP from podcast/2x2 grids).
  const sampleCount = Math.max(1, rawSamples.length);
  const scoredZones = CANDIDATE_CAM_ZONES.map((zone, idx) => {
    let skinHits = 0;
    let steadyMotionHits = 0;
    let avgBorder = 0;
    let avgLBorder = 0;
    let avgSkin = 0;
    let skinCxSum = 0;
    let skinCySum = 0;
    let skinH = 0;
    let skinValid = 0;

    for (const s of rawSamples) {
      const z = s.zoneStats[idx];
      if (!z) continue;
      if (z.skinRatio >= 0.04) {
        skinHits++;
        skinCxSum += z.skinCx;
        skinCySum += z.skinCy;
        skinH += z.skinSpanH;
        skinValid++;
      }
      if (z.motion >= 0.45 && z.motion <= 26) steadyMotionHits++;
      avgBorder += z.borderStrength;
      avgLBorder += z.lBorderRatio;
      avgSkin += z.skinRatio;
    }

    const skinPersistence = skinHits / sampleCount;
    const motionPersistence = steadyMotionHits / sampleCount;
    const avgBorderVal = avgBorder / sampleCount;
    const avgLBorderRatio = avgLBorder / sampleCount;
    const borderScore = Math.min(1, avgBorderVal / 38);
    avgSkin /= sampleCount;

    const outsideStats = measureBoxInSamples(rawSamples, {
      x: zone.x < 0.5 ? 0.35 : 0.05,
      y: 0.05,
      width: 0.6,
      height: 0.9,
    });

    const score =
      skinPersistence * 0.4 +
      Math.min(1, avgSkin * 5.0) * 0.22 +
      motionPersistence * 0.16 +
      borderScore * 0.14 +
      avgLBorderRatio * 0.08;

    return {
      zone,
      score,
      avgSkin,
      skinPersistence,
      avgBorderVal,
      avgLBorderRatio,
      outsideMotion: outsideStats.avgMotion,
      outsideEdge: outsideStats.avgEdge,
      skinCx: skinValid > 0 ? skinCxSum / skinValid : zone.x + zone.width * 0.5,
      skinCy: skinValid > 0 ? skinCySum / skinValid : zone.y + zone.height * 0.42,
      skinHeight: skinValid > 0 ? skinH / skinValid : zone.height * 0.44,
    };
  }).sort((a, b) => b.score - a.score);

  const hasNeuralData = usedVisionWorker || usedNeuralFaceDetector;
  const reliableVisionTracks = visionTracks.filter((tr) =>
    usedVisionWorker ? tr.hits >= 2 : tr.hits >= 2 || tr.maxScore >= 0.55
  );

  // Only classify a vision track as corner PIP webcam if there is a single corner candidate matching a bordered PIP zone with outside gameplay motion.
  const bestCornerZone = scoredZones[0];
  const matchingCornerZone =
    reliableVisionTracks.length === 1
      ? scoredZones.find(
          (sz) =>
            reliableVisionTracks[0].cx >= sz.zone.x - 0.04 &&
            reliableVisionTracks[0].cx <= sz.zone.x + sz.zone.width + 0.04 &&
            reliableVisionTracks[0].cy >= sz.zone.y - 0.04 &&
            reliableVisionTracks[0].cy <= sz.zone.y + sz.zone.height + 0.04
        )
      : undefined;
  const singleVisionInCorner =
    reliableVisionTracks.length === 1 &&
    (reliableVisionTracks[0].cx < 0.34 || reliableVisionTracks[0].cx > 0.66) &&
    (reliableVisionTracks[0].cy < 0.38 || reliableVisionTracks[0].cy > 0.62) &&
    reliableVisionTracks[0].w < 0.28 &&
    Boolean(
      matchingCornerZone &&
        matchingCornerZone.avgBorderVal >= 16 &&
        matchingCornerZone.avgLBorderRatio >= 0.26 &&
        matchingCornerZone.outsideMotion >= 1.5
    );
  if (singleVisionInCorner) {
    reliableVisionTracks[0].isCorner = true;
  }

  const fullFrameVision = reliableVisionTracks
    .filter((t) => !t.isCorner)
    .sort((a, b) => a.cx - b.cx)
    .slice(0, 4);

  const heuristicFullFrameFaces = detectFullFrameFaceTracksHeuristic(rawSamples);
  const activeGlobalFaces = hasNeuralData
    ? fullFrameVision
    : heuristicFullFrameFaces;

  const twoSymmetricSpeakersLikely =
    activeGlobalFaces.length >= 2 &&
    activeGlobalFaces[0].cx < 0.48 &&
    activeGlobalFaces[1].cx > 0.52 &&
    Math.abs(activeGlobalFaces[0].cy - activeGlobalFaces[1].cy) < 0.25;

  const centerStats = measureBoxInSamples(rawSamples, {
    x: 0.3,
    y: 0.15,
    width: 0.4,
    height: 0.65,
  });

  const visionCornerFace = reliableVisionTracks
    .filter((t) => t.isCorner)
    .sort((a, b) => b.hits - a.hits)[0];

  const isMidZone =
    bestCornerZone?.zone.id === 'mid-left' || bestCornerZone?.zone.id === 'mid-right';
  const hasCenteredFullFrameSpeaker = activeGlobalFaces.some(
    (f) => f.cx >= 0.28 && f.cx <= 0.72
  );
  const centerHasStrongSpeaker =
    hasCenteredFullFrameSpeaker ||
    (!hasNeuralData &&
      centerStats.avgSkin >= 0.055 &&
      heuristicFullFrameFaces.length === 1 &&
      heuristicFullFrameFaces[0].cx >= 0.28 &&
      heuristicFullFrameFaces[0].cx <= 0.72);

  const heuristicCornerSupported = Boolean(
    bestCornerZone &&
      bestCornerZone.score >= 0.46 &&
      bestCornerZone.skinPersistence >= 0.4 &&
      bestCornerZone.avgBorderVal >= (isMidZone ? 24 : 18) &&
      bestCornerZone.avgLBorderRatio >= 0.28 &&
      bestCornerZone.outsideMotion >= (isMidZone ? 2.5 : 1.5) &&
      !centerHasStrongSpeaker &&
      !(hasNeuralData && fullFrameVision.length >= 1) &&
      (!twoSymmetricSpeakersLikely ||
        (bestCornerZone.avgBorderVal >= 26 && bestCornerZone.outsideMotion >= 2.5))
  );

  let hasWebcam = false;
  let webcamConfidence = 0;
  let webcamBox: SmartLayoutRegionAdjustment;

  if (respectUserCameraBox && userCameraBox) {
    const camStats = measureBoxInSamples(rawSamples, userCameraBox);
    hasWebcam = true;
    webcamConfidence = 0.95;
    webcamBox = {
      ...userCameraBox,
      faceCx: Number(
        clamp(
          camStats.skinCx,
          userCameraBox.x + userCameraBox.width * 0.35,
          userCameraBox.x + userCameraBox.width * 0.65
        ).toFixed(3)
      ),
      faceCy: Number(
        clamp(
          camStats.skinCy,
          userCameraBox.y + userCameraBox.height * 0.35,
          userCameraBox.y + userCameraBox.height * 0.55
        ).toFixed(3)
      ),
      faceHeight: Number(camStats.skinHeight.toFixed(3)),
      zoom: 1,
    };
  } else if (visionCornerFace && !twoSymmetricSpeakersLikely) {
    hasWebcam = true;
    webcamConfidence = Number(clamp(visionCornerFace.maxScore, 0.68, 0.98).toFixed(2));
    const boxW = clamp(visionCornerFace.w * 2.4, 0.22, 0.38);
    const boxH = clamp(visionCornerFace.h * 2.4, 0.25, 0.44);
    const bx = clamp(visionCornerFace.cx - boxW / 2, 0, 1 - boxW);
    const by = clamp(visionCornerFace.cy - boxH * 0.44, 0, 1 - boxH);
    webcamBox = {
      x: Number(bx.toFixed(3)),
      y: Number(by.toFixed(3)),
      width: Number(boxW.toFixed(3)),
      height: Number(boxH.toFixed(3)),
      faceCx: Number(visionCornerFace.cx.toFixed(3)),
      faceCy: Number(visionCornerFace.cy.toFixed(3)),
      faceHeight: Number(visionCornerFace.h.toFixed(3)),
      zoom: 1,
    };
  } else if (heuristicCornerSupported && bestCornerZone) {
    hasWebcam = true;
    webcamConfidence = Number(clamp(bestCornerZone.score, 0.5, 0.94).toFixed(2));
    webcamBox = {
      x: bestCornerZone.zone.x,
      y: bestCornerZone.zone.y,
      width: bestCornerZone.zone.width,
      height: bestCornerZone.zone.height,
      faceCx: Number(bestCornerZone.skinCx.toFixed(3)),
      faceCy: Number(bestCornerZone.skinCy.toFixed(3)),
      faceHeight: Number(bestCornerZone.skinHeight.toFixed(3)),
      zoom: 1,
    };
  } else {
    const fallbackBox = userCameraBox ?? { x: 0.68, y: 0.58, width: 0.29, height: 0.39 };
    webcamBox = {
      ...fallbackBox,
      faceCx: Number((fallbackBox.x + fallbackBox.width * 0.5).toFixed(3)),
      faceCy: Number((fallbackBox.y + fallbackBox.height * 0.42).toFixed(3)),
      faceHeight: Number((fallbackBox.height * 0.42).toFixed(3)),
      zoom: 1,
    };
  }

  const clipSegments = segments.filter((s) => s.end > startTime && s.start < endTime);
  const diarizedSpeakers = new Set<string>();
  for (const s of clipSegments) {
    if (s.speaker) diarizedSpeakers.add(s.speaker);
    for (const sp of s.speakers ?? []) diarizedSpeakers.add(sp);
  }

  let faces: AnalyzedFaceCluster[] = fullFrameVision.map((t, idx) => {
    const times = t.samples.map((sp) => sp.t);
    const activeRange =
      times.length > 0
        ? { start: Math.min(...times), end: Math.max(...times) }
        : undefined;
    return {
      id: `person-${idx + 1}`,
      cx: Number(t.cx.toFixed(3)),
      cy: Number(t.cy.toFixed(3)),
      width: Number(t.w.toFixed(3)),
      height: Number(t.h.toFixed(3)),
      persistence: Number(clamp(t.hits / 3, 0.6, 0.98).toFixed(2)),
      isCornerOverlay: false,
      ...(activeRange ? { activeRange } : {}),
    };
  });

  if (!hasNeuralData && !faces.length && !hasWebcam) {
    faces = heuristicFullFrameFaces.map(({ id, cx, cy, width, height, persistence, isCornerOverlay }) => ({
      id,
      cx,
      cy,
      width,
      height,
      persistence,
      isCornerOverlay,
    }));
  }
  if (hasWebcam && !faces.some((f) => f.isCornerOverlay)) {
    faces.unshift({
      id: 'webcam-1',
      cx: webcamBox.faceCx ?? webcamBox.x + webcamBox.width * 0.5,
      cy: webcamBox.faceCy ?? webcamBox.y + webcamBox.height * 0.42,
      width: webcamBox.width,
      height: webcamBox.height,
      persistence: webcamConfidence,
      isCornerOverlay: true,
    });
  }

  // Extract visual appearance signatures from a frame where EACH participant is actually visible
  const midRawFrame = rawSamples[Math.floor(rawSamples.length / 2)]?.rgbFrame;
  const pickRawFrameForCluster = (f: AnalyzedFaceCluster): Buffer | undefined => {
    if (f.activeRange) {
      const targetT = (f.activeRange.start + f.activeRange.end) * 0.5;
      let bestFrame: Buffer | undefined;
      let bestDt = Infinity;
      for (const s of rawSamples) {
        if (!s.rgbFrame) continue;
        const dt = Math.abs(s.t - targetT);
        if (dt < bestDt) {
          bestDt = dt;
          bestFrame = s.rgbFrame;
        }
      }
      if (bestFrame) return bestFrame;
    }
    return midRawFrame;
  };
  faces = faces.map((f) => {
    const raw = pickRawFrameForCluster(f);
    return raw
      ? { ...f, signature: extractFaceAppearanceSignature(raw, SAMPLE_W, SAMPLE_H, f) }
      : f;
  });

  // 5. Global & Per-Shot Segmentation (so cuts between 1-cam, 2-cam, and screenshare get analyzed accurately).
  const initialNonCorner = faces.filter((f) => !f.isCornerOverlay);
  const speakerBoxesGlobal = initialNonCorner.map((f) => ({
    x: clamp(f.cx - 0.16, 0, 0.8),
    y: clamp(f.cy - 0.24, 0, 0.7),
    width: 0.32,
    height: 0.65,
  }));
  const contentAnalysis = detectNonSpeakerContentRegion(
    rawSamples,
    speakerBoxesGlobal,
    hasWebcam ? webcamBox : undefined
  );

  // Cross-region identity anti-duplication (catches webcam/host mirrored inside a shared screen!)
  const dedupResult = deduplicateCrossRegionParticipants({
    candidates: faces,
    webcamBox: hasWebcam ? webcamBox : undefined,
    hasWebcam,
    contentRegion: contentAnalysis.region,
    hasContentRegion: contentAnalysis.hasContentRegion,
    diarizedSpeakerCount: diarizedSpeakers.size,
  });
  faces = dedupResult.participants;
  const suppressedIdentityCoords = dedupResult.suppressedDuplicates.map((d) => ({ cx: d.cx, cy: d.cy }));
  const duplicateIdentitySuppressedCount = dedupResult.suppressedDuplicates.length;

  const nonCornerFaces = faces.filter((f) => !f.isCornerOverlay);
  const speakerCount = hasWebcam
    ? Math.max(1, diarizedSpeakers.size)
    : Math.max(nonCornerFaces.length, diarizedSpeakers.size, clipSegments.length > 0 ? 1 : 0);

  // Attach smooth per-frame tracking to each neural face by matching nearby heuristic tracks.
  const attachSmoothTracking = (
    neuralFaces: Array<{ id: string; cx: number; cy: number; width: number; height: number; persistence: number }>,
    hTracks: TrackedHeadCluster[]
  ): ShotFaceTrack[] =>
    neuralFaces.map((nf) => {
      const matched = hTracks.find((ht) => Math.hypot(ht.cx - nf.cx, ht.cy - nf.cy) < 0.18);
      if (!matched) {
        return { ...nf, isCornerOverlay: false };
      }
      const shiftedPerFrame = new Map<number, { cx: number; cy: number; height: number }>();
      for (const [idx, pos] of matched.perFrame.entries()) {
        shiftedPerFrame.set(idx, {
          cx: clamp(nf.cx + (pos.cx - matched.cx), 0.04, 0.96),
          cy: clamp(nf.cy + (pos.cy - matched.cy), 0.06, 0.94),
          height: clamp(nf.height, 0.1, 0.36),
        });
      }
      return {
        ...nf,
        isCornerOverlay: false,
        perFrame: shiftedPerFrame,
      };
    });

  // Build shot boundaries from scene cuts in rawSamples.
  type ShotFaceTrack = AnalyzedFaceCluster & {
    perFrame?: Map<number, { cx: number; cy: number; height: number }>;
  };
  interface ShotAnalysisInfo {
    startSampleIdx: number;
    endSampleIdx: number;
    midRelTime: number;
    faces: ShotFaceTrack[];
    content: ReturnType<typeof detectNonSpeakerContentRegion>;
    wideTextDocScore: number;
    wideTextSpan: number;
    wideTextExceedsVertical: boolean;
    isObjectDemo: boolean;
    geminiInsight?: GeminiShotVisionInsight;
  }
  const shots: ShotAnalysisInfo[] = [];
  if (rawSamples.length > 0) {
    for (let k = 0; k < shotBoundaries.length; k++) {
      const s0 = shotBoundaries[k].s0;
      const s1 = shotBoundaries[k].s1;
      const shotSamples = rawSamples.slice(s0, s1);
      const shotT0 = shotSamples[0]?.t ?? 0;
      const shotT1 = (shotSamples[shotSamples.length - 1]?.t ?? shotT0) + sampleIntervalSec;
      const midRelTime = Number(((shotT0 + shotT1) * 0.5).toFixed(2));

      const shotHeuristicTracks =
        shotBoundaries.length === 1
          ? heuristicFullFrameFaces
          : detectFullFrameFaceTracksHeuristic(shotSamples);

      let shotFaces: ShotFaceTrack[] = [];
      const shotWasNeuralSampled = neuralSampledRelTimes.some(
        (nt) => nt >= shotT0 - 0.35 && nt <= shotT1 + 0.35
      );

      if (hasNeuralData && !hasWebcam) {
        // Cluster neural samples falling inside this shot and consolidate overlapping/zoom-shifted duplicates
        const shotTracks: Array<{
          cx: number;
          cy: number;
          w: number;
          h: number;
          hits: number;
          maxScore: number;
        }> = [];
        for (const tr of reliableVisionTracks) {
          if (tr.isCorner) continue;
          const shotSp = tr.samples.filter(
            (sp) => sp.t >= shotT0 - 0.35 && sp.t <= shotT1 + 0.35
          );
          if (!shotSp.length) continue;
          const avgCx = shotSp.reduce((acc, p) => acc + p.cx, 0) / shotSp.length;
          const avgCy = shotSp.reduce((acc, p) => acc + p.cy, 0) / shotSp.length;
          const avgW = shotSp.reduce((acc, p) => acc + p.w, 0) / shotSp.length;
          const avgH = shotSp.reduce((acc, p) => acc + p.h, 0) / shotSp.length;
          const maxScore = Math.max(...shotSp.map((p) => p.score));
          if (shotSp.length >= 2 || maxScore >= 0.55 || shotBoundaries.length === 1) {
            shotTracks.push({
              cx: avgCx,
              cy: avgCy,
              w: avgW,
              h: avgH,
              hits: shotSp.length,
              maxScore,
            });
          }
        }
        const shotHasSeam =
          shotSamples.filter((s) => s.hasHorizontalSplitSeam || s.hasVerticalSplitSeam).length /
            Math.max(1, shotSamples.length) >=
          0.4;
        const consolidatedTracks = consolidateShotFaceDetections(
          shotTracks.map((tr) => ({
            cx: tr.cx,
            cy: tr.cy,
            width: tr.w,
            height: tr.h,
            score: tr.maxScore,
          })),
          shotHasSeam
        );
        consolidatedTracks.sort((a, b) =>
          Math.abs(a.cy - b.cy) < 0.22 ? a.cx - b.cx : a.cy - b.cy
        );
        const rawShotNeural = consolidatedTracks.slice(0, 4).map((tr, idx) => ({
          id: `person-${idx + 1}`,
          cx: Number(tr.cx.toFixed(3)),
          cy: Number(tr.cy.toFixed(3)),
          width: Number(tr.width.toFixed(3)),
          height: Number(tr.height.toFixed(3)),
          persistence: Number(clamp(tr.score, 0.6, 0.98).toFixed(2)),
        }));
        shotFaces = attachSmoothTracking(rawShotNeural, shotHeuristicTracks);
      }

      if (!hasNeuralData && !hasWebcam) {
        shotFaces = shotHeuristicTracks;
      }

      // On real videos where neural detection ran, never invent multi-face splits from warm props/lamps/mics!
      const effectiveShotFaces: ShotFaceTrack[] =
        shotFaces.length > 0
          ? shotFaces
          : hasNeuralData && shotWasNeuralSampled
            ? []
            : hasNeuralData && !shotWasNeuralSampled
              ? nonCornerFaces.slice(0, 1)
              : !hasNeuralData && shotSamples.length < 2
                ? heuristicFullFrameFaces.length
                  ? heuristicFullFrameFaces
                  : nonCornerFaces
                : [];

      // Suppress faces flagged as cross-region screen-share duplicates
      const filteredShotFaces = effectiveShotFaces.filter(
        (f) => !suppressedIdentityCoords.some((d) => Math.hypot(d.cx - f.cx, d.cy - f.cy) < 0.16)
      );

      const shotSpeakerBoxes = filteredShotFaces.map((f) => ({
        x: clamp(f.cx - 0.16, 0, 0.8),
        y: clamp(f.cy - 0.24, 0, 0.7),
        width: 0.32,
        height: 0.65,
      }));
      const shotContent =
        cutIndices.length > 1
          ? detectNonSpeakerContentRegion(
              shotSamples,
              shotSpeakerBoxes,
              hasWebcam ? webcamBox : undefined
            )
          : contentAnalysis;

      const avgDocScore =
        shotSamples.reduce((acc, s) => acc + s.wideText.documentScore, 0) /
        Math.max(1, shotSamples.length);
      const avgCleanRatio =
        shotSamples.reduce((acc, s) => acc + s.wideText.cleanBackdropRatio, 0) /
        Math.max(1, shotSamples.length);
      const maxSpan = shotSamples.reduce(
        (mx, s) => Math.max(mx, s.wideText.horizontalContentSpan),
        0
      );
      const wideExceedsRatio =
        shotSamples.filter((s) => s.wideText.wideContentExceedsVertical).length /
        Math.max(1, shotSamples.length);

      // Inspect strictly outer regions well outside a centered 9:16 portrait slice (and above lower-third captions/banners y > 0.72)
      const leftBandBox = { x: 0.02, y: 0.2, width: 0.2, height: 0.52 };
      const rightBandBox = { x: 0.78, y: 0.2, width: 0.2, height: 0.52 };
      const leftBand = measureBoxInSamples(shotSamples, leftBandBox);
      const rightBand = measureBoxInSamples(shotSamples, rightBandBox);
      const outBand = measureBoxInSamples(shotSamples, {
        x: 0.1,
        y: 0.1,
        width: 0.8,
        height: 0.8,
      });
      // Measure sustained side-band activity across individual shot frames so a 1-second hand wave or transition never flips to Fit
      let propActiveFrames = 0;
      for (const sf of shotSamples) {
        const lF = measureBoxInSamples([sf], leftBandBox);
        const rF = measureBoxInSamples([sf], rightBandBox);
        const lActive = lF.avgSkin >= 0.035 && lF.avgSkin <= 0.26 && lF.avgMotion >= 7.5 && lF.avgEdge >= 20;
        const rActive = rF.avgSkin >= 0.035 && rF.avgSkin <= 0.26 && rF.avgMotion >= 7.5 && rF.avgEdge >= 20;
        if (lActive || rActive) propActiveFrames++;
      }
      const sustainedSidePropRatio = propActiveFrames / Math.max(1, shotSamples.length);

      const avgWideMetrics = shotSamples[Math.floor(shotSamples.length / 2)]?.wideText ?? {
        wideTextDensity: 0,
        wideContentExceedsVertical: false,
        horizontalContentSpan: 0,
        documentScore: 0,
        cleanBackdropRatio: 0,
      };
      const objEval = evaluateObjectDemoSignal({
        frameMetrics: avgWideMetrics,
        faces: filteredShotFaces,
        outsideMotion: outBand.avgMotion,
        outsideEdge: outBand.avgEdge,
        leftBandEdge: leftBand.avgEdge,
        leftBandMotion: leftBand.avgMotion,
        rightBandEdge: rightBand.avgEdge,
        rightBandMotion: rightBand.avgMotion,
        leftBandSkin: leftBand.avgSkin,
        rightBandSkin: rightBand.avgSkin,
        sustainedSidePropRatio,
      });

      // Wide presentation/text Fit gate:
      // - If 0 faces: wide text/UI spanning >=45% of frames triggers Fit.
      // - If faces >= 1: ONLY trigger 16:9 Fit when crisp clean-backdrop document metrics genuinely exceed vertical framing.
      const wideFitNoFaces = filteredShotFaces.length === 0 && wideExceedsRatio >= 0.45;
      const wideFitWithSpeakerSlide =
        filteredShotFaces.length >= 1 &&
        wideExceedsRatio >= 0.65 &&
        avgDocScore >= 0.78 &&
        avgCleanRatio >= 0.44 &&
        shotContent.hasContentRegion &&
        !objEval.isObjectDemo;

      shots.push({
        startSampleIdx: s0,
        endSampleIdx: s1,
        midRelTime,
        faces: filteredShotFaces,
        content: shotContent,
        wideTextDocScore: Number(avgDocScore.toFixed(3)),
        wideTextSpan: Number(maxSpan.toFixed(3)),
        wideTextExceedsVertical: wideFitNoFaces || wideFitWithSpeakerSlide,
        isObjectDemo: objEval.isObjectDemo,
      });
    }
  }

  // 5b. Optional Gemini Vision semantic enrichment (only when GEMINI_API_KEY is configured on real videos)
  let geminiVisionUsed = false;
  if (process.env.GEMINI_API_KEY?.trim() && !isSyntheticFlatVideo && shots.length > 0) {
    const candidateTimes = shots
      .filter(
        (sh) =>
          sh.faces.length === 0 ||
          sh.wideTextExceedsVertical ||
          sh.isObjectDemo ||
          sh.faces.length >= 2 ||
          shots.length <= 4
      )
      .slice(0, 5)
      .map((sh) => sh.midRelTime);

    if (candidateTimes.length > 0) {
      const insights = await analyzeKeyframesWithGeminiVision({
        mediaPath,
        startTime,
        timestampsRel: candidateTimes,
      });
      if (insights.length > 0) {
        geminiVisionUsed = true;
        for (const ins of insights) {
          const matchedShot = shots.reduce<ShotAnalysisInfo | null>((best, sh) => {
            if (!best) return sh;
            return Math.abs(sh.midRelTime - ins.timestampSec) <
              Math.abs(best.midRelTime - ins.timestampSec)
              ? sh
              : best;
          }, null);
          if (matchedShot) {
            matchedShot.geminiInsight = ins;
            if (ins.distinctSpeakersVisible > 0 && matchedShot.faces.length > ins.distinctSpeakersVisible) {
              matchedShot.faces = matchedShot.faces.slice(0, ins.distinctSpeakersVisible);
            }
            if (ins.hasReadableWideText || ins.requires16x9Fit) {
              matchedShot.wideTextExceedsVertical = true;
            }
            if (ins.personShowingObject) {
              matchedShot.isObjectDemo = true;
            }
          }
        }
      }
    }
  }

  const webcamMetrics = hasWebcam ? measureBoxInSamples(rawSamples, webcamBox) : null;

  // 6. Build 0.5s-1.0s Multimodal Windows with VAD, Active Speaker Correlation & Shot Context.
  const windowCount = Math.max(1, Math.ceil(durationSec / sampleIntervalSec));
  const windows: SmartLayoutAnalysisWindow[] = [];
  let silenceStreakSec = 0;
  let soloSpeakerStreakSec = 0;
  let lastSoloSpeakerId: string | undefined;

  const resolveSmoothedLocalFace = (
    face: ShotFaceTrack,
    localIdx: number
  ): { cx: number; cy: number; height: number } | undefined => {
    if (!face.perFrame || face.perFrame.size === 0) return undefined;
    const pts: Array<{ cx: number; cy: number; height: number }> = [];
    for (const offset of [-1, 0, 1]) {
      const p = face.perFrame.get(localIdx + offset);
      if (p) pts.push(p);
    }
    if (!pts.length) return undefined;
    const avgCx = pts.reduce((acc, p) => acc + p.cx, 0) / pts.length;
    const avgCy = pts.reduce((acc, p) => acc + p.cy, 0) / pts.length;
    const avgH = pts.reduce((acc, p) => acc + p.height, 0) / pts.length;
    return { cx: avgCx, cy: avgCy, height: avgH };
  };

  for (let w = 0; w < windowCount; w++) {
    const winStart = Number((w * sampleIntervalSec).toFixed(2));
    const winEnd = Number(Math.min(durationSec, (w + 1) * sampleIntervalSec).toFixed(2));
    const winDur = Math.max(0.1, winEnd - winStart);
    const absMid = startTime + (winStart + winEnd) / 2;

    const sampleIdx = Math.min(
      Math.max(0, rawSamples.length - 1),
      Math.round((winStart / Math.max(0.5, durationSec)) * Math.max(0, rawSamples.length - 1))
    );
    const frame = rawSamples[sampleIdx];
    const prevSampleFrame = sampleIdx > 0 ? rawSamples[sampleIdx - 1] : undefined;
    const shotInfo =
      shots.find((sh) => sampleIdx >= sh.startSampleIdx && sampleIdx < sh.endSampleIdx) ??
      shots[0];
    const localSampleIdx = shotInfo ? sampleIdx - shotInfo.startSampleIdx : sampleIdx;
    const shotFaces = shotInfo ? shotInfo.faces : nonCornerFaces;
    const shotContent = shotInfo?.content ?? contentAnalysis;

    const resolvedShotFaces = shotFaces.map((f) => {
      const local = resolveSmoothedLocalFace(f, localSampleIdx);
      return {
        cluster: f,
        local,
        cx: local ? local.cx : f.cx,
        cy: local ? local.cy : f.cy,
        roi: buildPersonRoiFromCluster(f, local),
      };
    });

    const shotSpeakerBoxes = resolvedShotFaces.map((rf) => ({
      x: clamp(rf.cx - 0.16, 0, 0.8),
      y: clamp(rf.cy - 0.24, 0, 0.7),
      width: 0.32,
      height: 0.65,
    }));

    const audioSecIdx = Math.min(
      Math.max(0, audio.events.length - 1),
      Math.floor((winStart + winEnd) / 2)
    );
    const au = audio.events[audioSecIdx];

    const matchingSegs = clipSegments.filter((s) => s.end > absMid - 0.15 && s.start < absMid + 0.15);
    const transcriptSpeaking = matchingSegs.length > 0;
    const audioEnergy = au?.energyScore ?? (transcriptSpeaking ? 55 : 22);
    const vadSpeaking = au ? !au.isSilence && au.energyScore >= 24 : false;
    const speechActive = transcriptSpeaking || vadSpeaking;

    // Webcam motion & streamer reaction score.
    const camFrameMotion = webcamMetrics?.perFrameMotion[sampleIdx] ?? 0;
    const webcamMotion = Math.round(clamp(camFrameMotion * 4.5, 0, 100));
    const reactionBoost = (au?.screamBurst ? 28 : 0) + (au?.laughterCadence ? 24 : 0);
    const streamerReactionScore = Math.round(
      clamp(webcamMotion * 0.65 + (speechActive ? 25 : 0) + reactionBoost, 0, 100)
    );

    if (!speechActive && streamerReactionScore < 32) {
      silenceStreakSec = Number((silenceStreakSec + winDur).toFixed(2));
    } else {
      silenceStreakSec = 0;
    }

    // Gameplay / outside-speaker motion & spatial focus centroid.
    let outsideMotionSum = 0;
    let outsideCount = 0;
    let weightedFx = 0;
    let weightedFy = 0;
    let weightTotal = 0;
    let contentHighEdgeSum = 0;

    if (frame) {
      for (let gy = 0; gy < GRID_ROWS; gy++) {
        const cy = (gy + 0.5) / GRID_ROWS;
        for (let gx = 0; gx < GRID_COLS; gx++) {
          const cx = (gx + 0.5) / GRID_COLS;
          if (
            hasWebcam &&
            cx >= webcamBox.x &&
            cx <= webcamBox.x + webcamBox.width &&
            cy >= webcamBox.y &&
            cy <= webcamBox.y + webcamBox.height
          ) {
            continue;
          }
          const idx = gy * GRID_COLS + gx;
          const m = frame.cellMotion[idx] ?? 0;
          const e = frame.cellEdge[idx] ?? 0;
          outsideMotionSum += m;
          contentHighEdgeSum += e;
          outsideCount++;

          const inSpeaker = shotSpeakerBoxes.some(
            (b) => cx >= b.x && cx <= b.x + b.width && cy >= b.y && cy <= b.y + b.height
          );
          if (!inSpeaker) {
            const wgt = m * 1.2 + e * 0.25 + 0.2;
            weightedFx += cx * wgt;
            weightedFy += cy * wgt;
            weightTotal += wgt;
          }
        }
      }
    }

    const avgOutMotion = outsideCount > 0 ? outsideMotionSum / outsideCount : 4;
    const avgOutEdge = outsideCount > 0 ? contentHighEdgeSum / outsideCount : 6;
    const gameplayMotion = Math.round(clamp(avgOutMotion * 4.4, 0, 100));
    const contentActivityScore = Math.round(
      clamp(avgOutMotion * 3.1 + avgOutEdge * 1.4, 0, 100)
    );
    const contentImportanceScore = Math.round(
      clamp(
        gameplayMotion * 0.6 +
          (frame && frame.sceneCutScore >= 40 ? 22 : 0) +
          (silenceStreakSec >= 2.5 ? 18 : 0),
        0,
        100
      )
    );

    const isSceneCut = Boolean(
      frame && (frame.sceneCutScore >= 36 || frame.avgLumaDelta >= 13)
    );

    // Measure mouth-zone motion & head motion per face to identify true active speaker(s) vs gesturing listeners
    // Never diff across a hard scene cut, where prevSampleFrame belongs to the previous shot.
    const sameShotPrevFrame =
      !isSceneCut && prevSampleFrame && sampleIdx > (shotInfo?.startSampleIdx ?? 0)
        ? prevSampleFrame
        : undefined;
    const faceSpeechInputs = resolvedShotFaces.map((rf) => {
      const mouthMotion = measureMouthZoneMotion(
        sameShotPrevFrame?.rgbFrame ?? null,
        frame?.rgbFrame ?? null,
        SAMPLE_W,
        SAMPLE_H,
        { cx: rf.cx, cy: rf.cy, width: rf.cluster.width, height: rf.cluster.height }
      );
      const headMotion =
        !isSceneCut && frame
          ? measureBoxInSamples([frame], {
              x: clamp(rf.cx - 0.1, 0, 0.84),
              y: clamp(rf.cy - 0.14, 0, 0.74),
              width: 0.2,
              height: 0.28,
            }).avgMotion
          : 0;
      return {
        id: rf.cluster.id,
        cx: rf.cx,
        cy: rf.cy,
        width: rf.cluster.width,
        height: rf.cluster.height,
        persistence: rf.cluster.persistence,
        mouthMotion,
        headMotion,
      };
    });

    const speakerToFaceAffinity = new Map<string, string>();
    const allDiarizedList = [...diarizedSpeakers];
    allDiarizedList.forEach((sp, i) => {
      const f = resolvedShotFaces[Math.min(Math.max(0, resolvedShotFaces.length - 1), i)];
      if (f) speakerToFaceAffinity.set(sp, f.cluster.id);
    });

    const speakerRes = resolveActiveSpeakersForWindow({
      faces: faceSpeechInputs,
      matchingSegments: matchingSegs,
      allClipDiarizedSpeakers: allDiarizedList,
      speakerToFaceAffinity,
      speechActive,
      hasWebcam,
    });
    const activeSpeakerIds = speakerRes.activeSpeakerIds;
    const detectedParticipants = speakerRes.detectedParticipants;

    const focusX = weightTotal > 0 ? clamp(weightedFx / weightTotal, 0.22, 0.78) : 0.5;
    const focusY = weightTotal > 0 ? clamp(weightedFy / weightTotal, 0.22, 0.78) : 0.5;

    // For gaming + corner webcam, compute a gameplay content crop avoiding the webcam corner horizontally when possible.
    let windowContentRegion: SmartLayoutRegionAdjustment = {
      ...shotContent.region,
    };
    if (hasWebcam) {
      const camCenterX = webcamBox.x + webcamBox.width * 0.5;
      const avoidLeft = camCenterX < 0.34 ? 0.14 : 0;
      const avoidRight = camCenterX > 0.66 ? 0.86 : 1;
      const safeX = clamp(focusX - 0.32, avoidLeft, Math.max(avoidLeft, avoidRight - 0.62));
      windowContentRegion = {
        x: Number(safeX.toFixed(3)),
        y: Number(clamp(focusY - 0.44, 0, 0.12).toFixed(3)),
        width: 0.62,
        height: 0.88,
      };
    }

    const person1 = hasWebcam ? webcamBox : resolvedShotFaces[0]?.roi;
    const person2 = resolvedShotFaces[1]?.roi;
    const person3 = resolvedShotFaces[2]?.roi;
    const person4 = resolvedShotFaces[3]?.roi;

    const visibleFaceCount = hasWebcam ? Math.max(1, resolvedShotFaces.length) : resolvedShotFaces.length;

    // Track extended solo monologue duration across 2-3 person scenes
    if (
      (visibleFaceCount === 2 || visibleFaceCount === 3) &&
      speechActive &&
      activeSpeakerIds.length === 1
    ) {
      if (lastSoloSpeakerId === activeSpeakerIds[0]) {
        soloSpeakerStreakSec = Number((soloSpeakerStreakSec + winDur).toFixed(2));
      } else {
        lastSoloSpeakerId = activeSpeakerIds[0];
        soloSpeakerStreakSec = winDur;
      }
    } else {
      soloSpeakerStreakSec = 0;
      lastSoloSpeakerId = undefined;
    }

    const gemini = shotInfo?.geminiInsight;
    const wideTextScore = Math.max(
      shotInfo?.wideTextDocScore ?? 0,
      frame?.wideText.documentScore ?? 0
    );
    const isObjectDemo = Boolean(shotInfo?.isObjectDemo || gemini?.personShowingObject);
    const hasDemonstration = Boolean(
      gemini?.hasScreenShare ||
        (shotContent.hasContentRegion &&
          (shotContent.contentScore >= 0.42 || contentActivityScore >= 18))
    );
    const requiresWideFit = Boolean(
      gemini?.requires16x9Fit ||
        gemini?.hasReadableWideText ||
        shotInfo?.wideTextExceedsVertical ||
        isObjectDemo
    );

    const visualElements: SmartLayoutVisualElement[] = [];
    if (visibleFaceCount >= 1 || hasWebcam) visualElements.push('speaker');
    if (hasDemonstration) visualElements.push('screenshare');
    if (hasWebcam || (visibleFaceCount === 0 && gameplayMotion >= 30)) visualElements.push('gameplay');
    if (isObjectDemo) visualElements.push('object_hand');
    if (requiresWideFit && !isObjectDemo) visualElements.push('wide_text');
    if (wideTextScore >= 0.55) visualElements.push('presentation');

    const hasSplitSeam = Boolean(
      frame && (frame.hasHorizontalSplitSeam || frame.hasVerticalSplitSeam)
    );

    windows.push({
      start: winStart,
      end: winEnd,
      sceneClass: 'A_solo_speaker',
      speechActive,
      activeSpeakerIds,
      visibleFaceCount,
      audioEnergy,
      silenceStreakSec,
      soloSpeakerStreakSec,
      webcamMotion,
      streamerReactionScore,
      gameplayMotion,
      contentActivityScore,
      contentImportanceScore,
      wideTextScore: Number(wideTextScore.toFixed(2)),
      requiresWideFit,
      isObjectDemo,
      hasDemonstration,
      isSceneCut,
      hasSplitSeam,
      person1,
      person2,
      person3,
      person4,
      contentRegion: windowContentRegion,
      detectedParticipants,
      visualElements,
      ...(gemini?.reasonPtBr ? { geminiReason: gemini.reasonPtBr } : {}),
    });
  }

  // 6b. Contextual Active Speaker & Scene Classification Pass across neighborhood (+/- 1.5s within same shot)
  const activeSpeakerIdsPerWindow = windows.map((w) => w.activeSpeakerIds);
  const windowFacesIdsPerWindow = windows.map((w) =>
    (w.detectedParticipants ?? []).map((p) => p.id)
  );
  const shotIdPerWindow: number[] = [];
  let runningShotId = 0;
  for (let wIdx = 0; wIdx < windows.length; wIdx++) {
    if (wIdx > 0 && windows[wIdx].isSceneCut) runningShotId++;
    shotIdPerWindow.push(runningShotId);
  }

  for (let wIdx = 0; wIdx < windows.length; wIdx++) {
    const win = windows[wIdx];
    const allRois = [win.person1, win.person2, win.person3, win.person4].filter(
      (r): r is SmartLayoutRegionAdjustment => Boolean(r)
    );

    let activeRelevantCount = win.visibleFaceCount ?? 0;
    if (!hasWebcam && allRois.length >= 2 && !win.requiresWideFit) {
      const rel = selectRelevantParticipantsForWindow({
        windowIdx: wIdx,
        visibleFaces: allRois,
        activeSpeakerIdsPerWindow,
        windowFacesIdsPerWindow,
        shotIdPerWindow,
        hasDiarizedDialogue: diarizedSpeakers.size >= 2,
        sampleIntervalSec,
        hasDemonstration: win.hasDemonstration,
        hasSplitSeam: win.hasSplitSeam,
      });
      activeRelevantCount = rel.activeRelevantCount;
      // Reorder person1..4 so active speaking participant(s) occupy person1..personN cleanly
      if (rel.relevantFaceIndices.length > 0 && rel.relevantFaceIndices.length < allRois.length) {
        const reordered = rel.relevantFaceIndices.map((i) => allRois[i]).filter(Boolean);
        win.person1 = reordered[0];
        win.person2 = reordered[1];
        win.person3 = reordered[2];
        win.person4 = reordered[3];
      }
    }

    win.activeRelevantCount = activeRelevantCount;
    win.sceneClass = classifyWindowScene({
      hasWebcam,
      visibleFaceCount: win.visibleFaceCount ?? 0,
      activeRelevantCount,
      activeSpeakerIds: win.activeSpeakerIds,
      speechActive: win.speechActive,
      soloSpeakerStreakSec: win.soloSpeakerStreakSec ?? 0,
      hasDemonstration: win.hasDemonstration,
      requiresWideFit: Boolean(win.requiresWideFit),
      isObjectDemo: Boolean(win.isObjectDemo),
      gameplayMotion: win.gameplayMotion,
      wideTextDensity: win.wideTextScore ?? 0,
    });
  }

  // 7. Recommend overall scenario & dominant scene class using classified windows.
  const sceneCounts = new Map<SmartLayoutSceneClass, number>();
  for (const w of windows) {
    if (w.sceneClass) {
      sceneCounts.set(w.sceneClass, (sceneCounts.get(w.sceneClass) ?? 0) + 1);
    }
  }
  const dominantSceneClass =
    [...sceneCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'A_solo_speaker';

  const observedCounts = windows.map((w) =>
    Math.min(w.visibleFaceCount ?? 0, Math.max(1, w.activeRelevantCount ?? w.visibleFaceCount ?? 1))
  );
  const twoPlusRatio = observedCounts.filter((c) => c >= 2).length / Math.max(1, observedCounts.length);
  const threePlusRatio = observedCounts.filter((c) => c >= 3).length / Math.max(1, observedCounts.length);
  const fourPlusRatio = observedCounts.filter((c) => c >= 4).length / Math.max(1, observedCounts.length);

  const hasWindowFaceData = windows.some((w) => typeof w.visibleFaceCount === 'number');
  const dominantMaxFaces = hasWindowFaceData
    ? fourPlusRatio >= 0.25
      ? 4
      : threePlusRatio >= 0.25
        ? 3
        : twoPlusRatio >= 0.25
          ? 2
          : observedCounts.some((c) => c >= 1) && windows.some((w) => (w.visibleFaceCount ?? 0) >= 1)
            ? 1
            : 0
    : nonCornerFaces.length >= 4
      ? 4
      : nonCornerFaces.length === 3
        ? 3
        : nonCornerFaces.length === 2
          ? 2
          : nonCornerFaces.length === 1
            ? 1
            : 0;

  const demoRatio =
    windows.filter((w) => w.hasDemonstration).length / Math.max(1, windows.length);
  const hasMeaningfulDemo = contentAnalysis.hasContentRegion || demoRatio >= 0.3;
  const textOrWideContentDetected = windows.some((w) => Boolean(w.requiresWideFit));
  const objectDemoDetected = windows.some((w) => Boolean(w.isObjectDemo));

  let recommendedScenario: SmartLayoutPreset = mapSceneClassToPreset(
    dominantSceneClass,
    hasWebcam
  );
  if (hasWebcam) {
    const avgGpMotion =
      windows.reduce((s, w) => s + w.gameplayMotion, 0) / Math.max(1, windows.length);
    const hasVaryingIntensity =
      windows.some((w) => w.streamerReactionScore >= 65 && w.gameplayMotion < 28) ||
      windows.some((w) => w.silenceStreakSec >= 3.2 && w.gameplayMotion >= 42);
    recommendedScenario =
      hasVaryingIntensity || avgGpMotion >= 28 ? 'smart_gaming_switch' : 'webcam_gameplay';
  } else if (dominantMaxFaces >= 4 && dominantSceneClass === 'D_four_grid') {
    recommendedScenario = 'four_speakers';
  } else if (dominantMaxFaces === 3 && dominantSceneClass === 'C_three_dialogue') {
    recommendedScenario = 'three_speakers';
  } else if (dominantMaxFaces === 2 && dominantSceneClass === 'B_two_dialogue') {
    recommendedScenario = hasMeaningfulDemo ? 'two_speakers_content' : 'two_speakers';
  } else if (dominantSceneClass === 'H_presentation_text' || dominantSceneClass === 'G_object_demo') {
    recommendedScenario = 'fit';
  } else if (dominantMaxFaces >= 1) {
    recommendedScenario = hasMeaningfulDemo ? 'speaker_content' : 'single_speaker';
  } else if (hasMeaningfulDemo) {
    recommendedScenario = 'fit';
  }

  return {
    durationSec,
    sampleIntervalSec,
    srcWidth,
    srcHeight,
    hasWebcam,
    webcamConfidence,
    webcamBox,
    faces,
    speakerCount: Math.max(speakerCount, dominantMaxFaces),
    hasContentRegion: hasMeaningfulDemo,
    contentRegion: contentAnalysis.region,
    usedVisionWorker,
    geminiVisionUsed,
    textOrWideContentDetected,
    objectDemoDetected,
    duplicateIdentitySuppressedCount,
    dominantSceneClass,
    recommendedScenario,
    windows,
  };
}
