import { spawn } from 'child_process';
import { detectAudioEvents } from '../core/AudioTranscriptionService.ts';
import {
  CANDIDATE_CAM_ZONES,
  withCandidateFrames,
} from '../core/SceneDetectionService.ts';
import { localVisionProvider } from '../providers.ts';
import type {
  SmartLayoutPreset,
  SmartLayoutRegionAdjustment,
  TranscriptSegment,
} from '../types.ts';

const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';
const GRID_COLS = 16;
const GRID_ROWS = 9;
const SAMPLE_W = 160;
const SAMPLE_H = 90;

export interface AnalyzedFaceCluster {
  id: string;
  cx: number;
  cy: number;
  width: number;
  height: number;
  persistence: number;
  isCornerOverlay: boolean;
}

export interface SmartLayoutAnalysisWindow {
  start: number;
  end: number;
  speechActive: boolean;
  activeSpeakerIds: string[];
  audioEnergy: number;
  silenceStreakSec: number;
  webcamMotion: number;
  streamerReactionScore: number;
  gameplayMotion: number;
  contentActivityScore: number;
  contentImportanceScore: number;
  hasDemonstration: boolean;
  isSceneCut: boolean;
  person1?: SmartLayoutRegionAdjustment;
  person2?: SmartLayoutRegionAdjustment;
  contentRegion?: SmartLayoutRegionAdjustment;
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

function isLikelySkinRgb(r: number, g: number, b: number): boolean {
  if (r <= 68 || g <= 36 || b <= 20) return false;
  if (r <= g || r <= b) return false;
  if (Math.abs(r - g) < 12) return false;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max - min > 15;
}

interface RawFrameMetrics {
  t: number;
  cellMotion: number[]; // GRID_COLS * GRID_ROWS
  cellSkin: number[];
  cellEdge: number[];
  zoneStats: Array<{
    motion: number;
    skinRatio: number;
    borderStrength: number;
    skinCx: number;
    skinCy: number;
    skinSpanW: number;
    skinSpanH: number;
  }>;
  avgLumaDelta: number;
  sceneCutScore: number;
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
      const cellCount = new Array<number>(cells).fill(0);

      let totalLumaDelta = 0;
      let totalPixels = 0;
      let highChangePixels = 0;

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

          // Horizontal + vertical local edge strength for UI / slides / screen / object detection.
          const rx = Math.min(SAMPLE_W - 1, x + 2);
          const by = Math.min(SAMPLE_H - 1, y + 2);
          const rIdx = (y * SAMPLE_W + rx) * 3;
          const bIdx = (by * SAMPLE_W + x) * 3;
          const luma = 0.299 * r + 0.587 * g + 0.114 * b;
          const lumaR = 0.299 * frame[rIdx] + 0.587 * frame[rIdx + 1] + 0.114 * frame[rIdx + 2];
          const lumaB = 0.299 * frame[bIdx] + 0.587 * frame[bIdx + 1] + 0.114 * frame[bIdx + 2];
          cellEdge[c] += Math.abs(luma - lumaR) + Math.abs(luma - lumaB);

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
      }

      const zoneStats = CANDIDATE_CAM_ZONES.map((zone) => {
        const x0 = Math.max(1, Math.floor(zone.x * SAMPLE_W));
        const y0 = Math.max(1, Math.floor(zone.y * SAMPLE_H));
        const x1 = Math.min(SAMPLE_W - 2, Math.ceil((zone.x + zone.width) * SAMPLE_W));
        const y1 = Math.min(SAMPLE_H - 2, Math.ceil((zone.y + zone.height) * SAMPLE_H));

        let motionSum = 0;
        let skinHits = 0;
        let skinSumX = 0;
        let skinSumY = 0;
        let minSkinX = x1;
        let maxSkinX = x0;
        let minSkinY = y1;
        let maxSkinY = y0;
        let zoneCount = 0;
        let borderGrad = 0;
        let borderCount = 0;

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

        // Measure both horizontal & vertical inner boundary gradient to identify rectangular webcam borders.
        for (let x = x0; x <= x1; x += 3) {
          const topIn = (y0 * SAMPLE_W + x) * 3;
          const topOut = (Math.max(0, y0 - 2) * SAMPLE_W + x) * 3;
          borderGrad +=
            Math.abs(frame[topIn] - frame[topOut]) +
            Math.abs(frame[topIn + 1] - frame[topOut + 1]) +
            Math.abs(frame[topIn + 2] - frame[topOut + 2]);
          const botIn = (y1 * SAMPLE_W + x) * 3;
          const botOut = (Math.min(SAMPLE_H - 1, y1 + 2) * SAMPLE_W + x) * 3;
          borderGrad +=
            Math.abs(frame[botIn] - frame[botOut]) +
            Math.abs(frame[botIn + 1] - frame[botOut + 1]) +
            Math.abs(frame[botIn + 2] - frame[botOut + 2]);
          borderCount += 6;
        }
        for (let y = y0; y <= y1; y += 3) {
          const leftIn = (y * SAMPLE_W + x0) * 3;
          const leftOut = (y * SAMPLE_W + Math.max(0, x0 - 2)) * 3;
          borderGrad +=
            Math.abs(frame[leftIn] - frame[leftOut]) +
            Math.abs(frame[leftIn + 1] - frame[leftOut + 1]) +
            Math.abs(frame[leftIn + 2] - frame[leftOut + 2]);
          const rightIn = (y * SAMPLE_W + x1) * 3;
          const rightOut = (y * SAMPLE_W + Math.min(SAMPLE_W - 1, x1 + 2)) * 3;
          borderGrad +=
            Math.abs(frame[rightIn] - frame[rightOut]) +
            Math.abs(frame[rightIn + 1] - frame[rightOut + 1]) +
            Math.abs(frame[rightIn + 2] - frame[rightOut + 2]);
          borderCount += 6;
        }

        const fallbackCx = zone.x + zone.width * 0.5;
        const fallbackCy = zone.y + zone.height * 0.44;
        return {
          motion: zoneCount > 0 ? Number((motionSum / zoneCount).toFixed(2)) : 0,
          skinRatio: zoneCount > 0 ? Number((skinHits / zoneCount).toFixed(4)) : 0,
          borderStrength: borderCount > 0 ? Number((borderGrad / borderCount).toFixed(2)) : 0,
          skinCx: skinHits > 0 ? skinSumX / skinHits : fallbackCx,
          skinCy: skinHits > 0 ? skinSumY / skinHits : fallbackCy,
          skinSpanW: skinHits > 2 ? Math.max(0.06, (maxSkinX - minSkinX) / SAMPLE_W) : zone.width * 0.4,
          skinSpanH: skinHits > 2 ? Math.max(0.08, (maxSkinY - minSkinY) / SAMPLE_H) : zone.height * 0.45,
        };
      });

      const avgLumaDelta = totalPixels > 0 ? Number((totalLumaDelta / totalPixels).toFixed(2)) : 0;
      const sceneCutScore =
        totalPixels > 0 ? Math.min(100, Math.round((highChangePixels / totalPixels) * 140)) : 0;

      samples.push({
        t,
        cellMotion,
        cellSkin,
        cellEdge,
        zoneStats,
        avgLumaDelta,
        sceneCutScore,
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

function detectFullFrameFaceClustersHeuristic(
  samples: RawFrameMetrics[],
  excludeZone?: { x: number; y: number; width: number; height: number }
): AnalyzedFaceCluster[] {
  if (!samples.length) return [];
  // Accumulate per-column skin & upper-body motion persistence across left/center/right thirds.
  const colSkin = new Array<number>(GRID_COLS).fill(0);
  const colMotion = new Array<number>(GRID_COLS).fill(0);
  const colRowWeightedY = new Array<number>(GRID_COLS).fill(0);

  for (const s of samples) {
    for (let gx = 0; gx < GRID_COLS; gx++) {
      const cx = (gx + 0.5) / GRID_COLS;
      for (let gy = 0; gy < Math.min(GRID_ROWS, 7); gy++) {
        const cy = (gy + 0.5) / GRID_ROWS;
        if (
          excludeZone &&
          cx >= excludeZone.x &&
          cx <= excludeZone.x + excludeZone.width &&
          cy >= excludeZone.y &&
          cy <= excludeZone.y + excludeZone.height
        ) {
          continue;
        }
        const idx = gy * GRID_COLS + gx;
        const sk = s.cellSkin[idx] ?? 0;
        const mo = s.cellMotion[idx] ?? 0;
        colSkin[gx] += sk;
        colMotion[gx] += mo;
        colRowWeightedY[gx] += cy * (sk + 0.001);
      }
    }
  }

  const norm = Math.max(1, samples.length * 7);
  const colScore = colSkin.map((sk, gx) => (sk / norm) * 1.4 + Math.min(0.25, colMotion[gx] / norm / 140));

  // Find up to 2 distinct spatial peaks separated by at least 4 columns (~0.25 normalized X).
  const peaks: Array<{ gx: number; score: number; skin: number; cy: number }> = [];
  for (let gx = 1; gx < GRID_COLS - 1; gx++) {
    const skinDensity = colSkin[gx] / norm;
    if (skinDensity < 0.035) continue;
    if (colScore[gx] >= colScore[gx - 1] && colScore[gx] >= colScore[gx + 1]) {
      const totalSk = colSkin[gx] + 0.007;
      peaks.push({
        gx,
        score: colScore[gx],
        skin: skinDensity,
        cy: clamp(colRowWeightedY[gx] / totalSk, 0.22, 0.65),
      });
    }
  }

  // Fallback check on boundary columns 0 & 15.
  if (peaks.length === 0) {
    let bestGx = -1;
    let bestSk = 0;
    for (let gx = 0; gx < GRID_COLS; gx++) {
      const sk = colSkin[gx] / norm;
      if (sk > bestSk) {
        bestSk = sk;
        bestGx = gx;
      }
    }
    if (bestGx >= 0 && bestSk >= 0.03) {
      peaks.push({
        gx: bestGx,
        score: colScore[bestGx],
        skin: bestSk,
        cy: clamp(colRowWeightedY[bestGx] / (colSkin[bestGx] + 0.007), 0.22, 0.65),
      });
    }
  }

  peaks.sort((a, b) => b.score - a.score);
  const chosen: typeof peaks = [];
  for (const p of peaks) {
    if (chosen.every((c) => Math.abs(c.gx - p.gx) >= 4)) {
      chosen.push(p);
      if (chosen.length >= 2) break;
    }
  }
  chosen.sort((a, b) => a.gx - b.gx);

  return chosen.map((p, idx) => ({
    id: `person-${idx + 1}`,
    cx: Number(((p.gx + 0.5) / GRID_COLS).toFixed(3)),
    cy: Number(p.cy.toFixed(3)),
    width: 0.22,
    height: 0.28,
    persistence: Number(clamp(p.skin * 6.5, 0.35, 0.96).toFixed(2)),
    isCornerOverlay: false,
  }));
}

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

      // Structured non-skin graphics/screens/UI have strong edge gradients or dynamic motion.
      const nonSkinBonus = avgSkin < 0.08 ? 1.0 : 0.45;
      const score = (Math.min(40, avgEdge) * 0.7 + Math.min(35, avgMotion) * 1.1) * nonSkinBonus;
      cellScore[idx] = score;
      if (score >= 9.5) activeContentCells++;
      totalCheckedCells++;
    }
  }

  const coverageRatio = activeContentCells / Math.max(1, totalCheckedCells);
  const sortedScores = [...cellScore].filter((v) => v > 0).sort((a, b) => b - a);
  const topQuartileAvg =
    sortedScores.length > 0
      ? sortedScores.slice(0, Math.max(4, Math.floor(sortedScores.length * 0.25))).reduce((a, b) => a + b, 0) /
        Math.max(4, Math.floor(sortedScores.length * 0.25))
      : 0;

  const contentScore = clamp(topQuartileAvg / 24, 0, 1);
  const hasContentRegion = coverageRatio >= 0.14 && contentScore >= 0.36;

  // Compute bounding region of top-scoring non-speaker content cells.
  let minGx = GRID_COLS - 1;
  let maxGx = 0;
  let minGy = GRID_ROWS - 1;
  let maxGy = 0;
  let weightedX = 0;
  let weightedY = 0;
  let weightSum = 0;
  const threshold = Math.max(7.5, topQuartileAvg * 0.55);

  for (let gy = 0; gy < GRID_ROWS; gy++) {
    for (let gx = 0; gx < GRID_COLS; gx++) {
      const sc = cellScore[gy * GRID_COLS + gx];
      if (sc < threshold) continue;
      if (gx < minGx) minGx = gx;
      if (gx > maxGx) maxGx = gx;
      if (gy < minGy) minGy = gy;
      if (gy > maxGy) maxGy = gy;
      weightedX += ((gx + 0.5) / GRID_COLS) * sc;
      weightedY += ((gy + 0.5) / GRID_ROWS) * sc;
      weightSum += sc;
    }
  }

  if (weightSum <= 0) {
    return {
      hasContentRegion: false,
      contentScore: 0,
      region: { x: 0.18, y: 0.06, width: 0.64, height: 0.88 },
    };
  }

  const rx = clamp(minGx / GRID_COLS, 0, 0.7);
  const ry = clamp(minGy / GRID_ROWS, 0, 0.7);
  const rw = clamp((maxGx - minGx + 1) / GRID_COLS, 0.32, 1 - rx);
  const rh = clamp((maxGy - minGy + 1) / GRID_ROWS, 0.35, 1 - ry);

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

  // 1. Optional Vision Worker (OpenCV/MediaPipe) face + activity tracking.
  let usedVisionWorker = false;
  const visionTracks: Array<{
    id: string;
    cx: number;
    cy: number;
    w: number;
    h: number;
    hits: number;
    avgActivity: number;
    isCorner: boolean;
    samples: Array<{ t: number; cx: number; cy: number; w: number; h: number; activity: number }>;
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
              existing.samples.push({ t: relT, cx, cy, w: fw, h: fh, activity: act });
            } else {
              visionTracks.push({
                id: `person-${visionTracks.length + 1}`,
                cx,
                cy,
                w: fw,
                h: fh,
                hits: 1,
                avgActivity: act,
                isCorner:
                  (cx < 0.34 || cx > 0.66) && (cy < 0.38 || cy > 0.62) && fw < 0.34,
                samples: [{ t: relT, cx, cy, w: fw, h: fh, activity: act }],
              });
            }
          }
        });
      }
    } catch {
      usedVisionWorker = false;
    }
  }

  // 2. Full-Frame Face Clusters & Corner Webcam Disambiguation.
  const fullFrameVision = visionTracks
    .filter((t) => !t.isCorner && t.hits >= 2)
    .sort((a, b) => a.cx - b.cx)
    .slice(0, 2);

  const heuristicFullFrameFaces = detectFullFrameFaceClustersHeuristic(rawSamples);
  const twoSymmetricSpeakersLikely =
    (fullFrameVision.length >= 2 &&
      fullFrameVision[0].cx < 0.48 &&
      fullFrameVision[1].cx > 0.52 &&
      Math.abs(fullFrameVision[0].cy - fullFrameVision[1].cy) < 0.25) ||
    (heuristicFullFrameFaces.length >= 2 &&
      heuristicFullFrameFaces[0].cx < 0.48 &&
      heuristicFullFrameFaces[1].cx > 0.52 &&
      Math.abs(heuristicFullFrameFaces[0].cy - heuristicFullFrameFaces[1].cy) < 0.25);

  const sampleCount = Math.max(1, rawSamples.length);
  const scoredZones = CANDIDATE_CAM_ZONES.map((zone, idx) => {
    let skinHits = 0;
    let steadyMotionHits = 0;
    let avgBorder = 0;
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
      avgSkin += z.skinRatio;
    }

    const skinPersistence = skinHits / sampleCount;
    const motionPersistence = steadyMotionHits / sampleCount;
    const avgBorderVal = avgBorder / sampleCount;
    const borderScore = Math.min(1, avgBorderVal / 38);
    avgSkin /= sampleCount;

    const outsideStats = measureBoxInSamples(rawSamples, {
      x: zone.x < 0.5 ? 0.35 : 0.05,
      y: 0.05,
      width: 0.6,
      height: 0.9,
    });

    const score =
      skinPersistence * 0.44 +
      Math.min(1, avgSkin * 5.2) * 0.26 +
      motionPersistence * 0.18 +
      borderScore * 0.12;

    return {
      zone,
      score,
      skinPersistence,
      avgBorderVal,
      outsideMotion: outsideStats.avgMotion,
      outsideEdge: outsideStats.avgEdge,
      skinCx: skinValid > 0 ? skinCxSum / skinValid : zone.x + zone.width * 0.5,
      skinCy: skinValid > 0 ? skinCySum / skinValid : zone.y + zone.height * 0.42,
      skinHeight: skinValid > 0 ? skinH / skinValid : zone.height * 0.44,
    };
  }).sort((a, b) => b.score - a.score);

  const visionCornerFace = visionTracks
    .filter((t) => t.isCorner && t.hits >= 2)
    .sort((a, b) => b.hits - a.hits)[0];
  const bestCornerZone = scoredZones[0];

  const isMidZone =
    bestCornerZone?.zone.id === 'mid-left' || bestCornerZone?.zone.id === 'mid-right';
  const heuristicCornerSupported = Boolean(
    bestCornerZone &&
      bestCornerZone.score >= 0.42 &&
      bestCornerZone.skinPersistence >= 0.35 &&
      // Reject symmetric studio podcasts/interviews unless there is a clear PIP border + external content activity.
      (!twoSymmetricSpeakersLikely ||
        (bestCornerZone.avgBorderVal >= 22 && bestCornerZone.outsideMotion >= 2.0)) &&
      // Mid-left / mid-right zones often overlap seated speakers; require real border or external gameplay motion.
      (!isMidZone || bestCornerZone.avgBorderVal >= 14 || bestCornerZone.outsideMotion >= 1.2)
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
      faceCx: Number(clamp(camStats.skinCx, userCameraBox.x + 0.03, userCameraBox.x + userCameraBox.width - 0.03).toFixed(3)),
      faceCy: Number(clamp(camStats.skinCy, userCameraBox.y + 0.03, userCameraBox.y + userCameraBox.height - 0.03).toFixed(3)),
      faceHeight: Number(camStats.skinHeight.toFixed(3)),
      zoom: 1,
    };
  } else if (visionCornerFace && !twoSymmetricSpeakersLikely) {
    hasWebcam = true;
    webcamConfidence = Number(clamp(visionCornerFace.hits / 10, 0.68, 0.98).toFixed(2));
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

  let faces: AnalyzedFaceCluster[] = fullFrameVision.map((t, idx) => ({
    id: `person-${idx + 1}`,
    cx: Number(t.cx.toFixed(3)),
    cy: Number(t.cy.toFixed(3)),
    width: Number(t.w.toFixed(3)),
    height: Number(t.h.toFixed(3)),
    persistence: Number(clamp(t.hits / 8, 0.4, 0.98).toFixed(2)),
    isCornerOverlay: false,
  }));

  if (!faces.length && !hasWebcam) {
    faces = heuristicFullFrameFaces;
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

  // 4. Diarized Speaker Count from Transcript + Visual Faces.
  const diarizedSpeakers = new Set<string>();
  const clipSegments = segments.filter((s) => s.end > startTime && s.start < endTime);
  for (const s of clipSegments) {
    if (s.speaker) diarizedSpeakers.add(s.speaker);
    for (const sp of s.speakers ?? []) diarizedSpeakers.add(sp);
  }

  const nonCornerFaces = faces.filter((f) => !f.isCornerOverlay);
  const speakerCount = hasWebcam
    ? Math.max(1, diarizedSpeakers.size)
    : Math.max(nonCornerFaces.length, diarizedSpeakers.size, clipSegments.length > 0 ? 1 : 0);

  // 5. Non-Speaker Content / Screen / Presentation / Object ROI Detection.
  const speakerBoxes = nonCornerFaces.map((f) => ({
    x: clamp(f.cx - 0.16, 0, 0.8),
    y: clamp(f.cy - 0.24, 0, 0.7),
    width: 0.32,
    height: 0.65,
  }));
  const contentAnalysis = detectNonSpeakerContentRegion(
    rawSamples,
    speakerBoxes,
    hasWebcam ? webcamBox : undefined
  );

  const webcamMetrics = hasWebcam ? measureBoxInSamples(rawSamples, webcamBox) : null;

  // 6. Build 0.5s-1.0s Multimodal Windows with VAD, Active Speaker Correlation & Silence Streak.
  const windowCount = Math.max(1, Math.ceil(durationSec / sampleIntervalSec));
  const windows: SmartLayoutAnalysisWindow[] = [];
  let silenceStreakSec = 0;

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

    // Gameplay / outside-webcam motion & spatial focus centroid.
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

          const inSpeaker = speakerBoxes.some(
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
      frame && (frame.sceneCutScore >= 42 || frame.avgLumaDelta >= 15)
    );

    // Determine active speaker IDs via transcript diarization first, else visual motion correlation.
    let activeSpeakerIds: string[] = [];
    const segSpeakers = [
      ...new Set(
        matchingSegs.flatMap((s) => [
          ...(s.speakers ?? []),
          ...(s.speaker ? [s.speaker] : []),
        ])
      ),
    ];

    if (segSpeakers.length > 0 && nonCornerFaces.length >= 2) {
      const sortedSpeakers = [...diarizedSpeakers];
      activeSpeakerIds = segSpeakers
        .map((sp) => {
          const sIdx = sortedSpeakers.indexOf(sp);
          return nonCornerFaces[Math.min(nonCornerFaces.length - 1, Math.max(0, sIdx))]?.id;
        })
        .filter((id): id is string => Boolean(id));
    } else if (nonCornerFaces.length >= 2 && speechActive && frame) {
      // Compare motion in left vs right face ROI to identify active speaker.
      const f1 = nonCornerFaces[0];
      const f2 = nonCornerFaces[1];
      const m1 = measureBoxInSamples([frame], {
        x: clamp(f1.cx - 0.12, 0, 0.8),
        y: clamp(f1.cy - 0.18, 0, 0.7),
        width: 0.24,
        height: 0.36,
      }).avgMotion;
      const m2 = measureBoxInSamples([frame], {
        x: clamp(f2.cx - 0.12, 0, 0.8),
        y: clamp(f2.cy - 0.18, 0, 0.7),
        width: 0.24,
        height: 0.36,
      }).avgMotion;
      if (Math.abs(m1 - m2) < 1.2) {
        activeSpeakerIds = [f1.id, f2.id];
      } else {
        activeSpeakerIds = [m1 > m2 ? f1.id : f2.id];
      }
    } else if (nonCornerFaces.length >= 1 && speechActive) {
      activeSpeakerIds = [nonCornerFaces[0].id];
    } else if (hasWebcam && speechActive) {
      activeSpeakerIds = ['webcam-1'];
    }

    const focusX = weightTotal > 0 ? clamp(weightedFx / weightTotal, 0.22, 0.78) : 0.5;
    const focusY = weightTotal > 0 ? clamp(weightedFy / weightTotal, 0.22, 0.78) : 0.5;

    // For gaming + corner webcam, compute a gameplay content crop avoiding the webcam corner horizontally when possible.
    let windowContentRegion: SmartLayoutRegionAdjustment = {
      ...contentAnalysis.region,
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

    const p1Cluster = nonCornerFaces[0];
    const p2Cluster = nonCornerFaces[1];

    const person1: SmartLayoutRegionAdjustment | undefined = hasWebcam
      ? webcamBox
      : p1Cluster
        ? {
            x: Number(clamp(p1Cluster.cx - 0.2, 0, 0.6).toFixed(3)),
            y: Number(clamp(p1Cluster.cy - 0.32, 0, 0.4).toFixed(3)),
            width: 0.4,
            height: 0.85,
            faceCx: p1Cluster.cx,
            faceCy: p1Cluster.cy,
            faceHeight: p1Cluster.height,
          }
        : undefined;

    const person2: SmartLayoutRegionAdjustment | undefined = p2Cluster
      ? {
          x: Number(clamp(p2Cluster.cx - 0.2, 0, 0.6).toFixed(3)),
          y: Number(clamp(p2Cluster.cy - 0.32, 0, 0.4).toFixed(3)),
          width: 0.4,
          height: 0.85,
          faceCx: p2Cluster.cx,
          faceCy: p2Cluster.cy,
          faceHeight: p2Cluster.height,
        }
      : undefined;

    windows.push({
      start: winStart,
      end: winEnd,
      speechActive,
      activeSpeakerIds,
      audioEnergy,
      silenceStreakSec,
      webcamMotion,
      streamerReactionScore,
      gameplayMotion,
      contentActivityScore,
      contentImportanceScore,
      hasDemonstration: contentAnalysis.hasContentRegion && contentActivityScore >= 18,
      isSceneCut,
      person1,
      person2,
      contentRegion: windowContentRegion,
    });
  }

  // 7. Recommend overall scenario using combined multimodal cues (never face count alone).
  let recommendedScenario: SmartLayoutPreset = 'single_speaker';
  if (hasWebcam) {
    const avgGpMotion =
      windows.reduce((s, w) => s + w.gameplayMotion, 0) / Math.max(1, windows.length);
    const hasVaryingIntensity =
      windows.some((w) => w.streamerReactionScore >= 65 && w.gameplayMotion < 28) ||
      windows.some((w) => w.silenceStreakSec >= 3.2 && w.gameplayMotion >= 42);
    recommendedScenario = hasVaryingIntensity || avgGpMotion >= 28 ? 'smart_gaming_switch' : 'webcam_gameplay';
  } else if (nonCornerFaces.length >= 2 || speakerCount >= 2) {
    recommendedScenario = contentAnalysis.hasContentRegion
      ? 'two_speakers_content'
      : 'two_speakers';
  } else if (nonCornerFaces.length === 1) {
    recommendedScenario = contentAnalysis.hasContentRegion
      ? 'speaker_content'
      : 'single_speaker';
  } else if (contentAnalysis.hasContentRegion) {
    recommendedScenario = 'webcam_gameplay'; // pure visual/screen focus will resolve to gameplay_full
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
    speakerCount,
    hasContentRegion: contentAnalysis.hasContentRegion,
    contentRegion: contentAnalysis.region,
    usedVisionWorker,
    recommendedScenario,
    windows,
  };
}
