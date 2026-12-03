import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

export interface WebcamBorderBox {
  x: number;
  y: number;
  width: number;
  height: number;
  snappedEdges: {
    left: boolean;
    right: boolean;
    top: boolean;
    bottom: boolean;
  };
}

export interface WebcamFaceSeed {
  xmin: number;
  ymin: number;
  xmax: number;
  ymax: number;
  score?: number;
}

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

function medianValue(values: number[]): number {
  if (!values.length) return 0;
  if (values.length === 1) return values[0];
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/**
 * Keeps only persistent, high-confidence face detections inside the corner/side zone
 * so 1-frame outliers never stretch the webcam bounding box.
 */
export function selectPersistentCornerFaces(
  rawFaces: WebcamFaceSeed[],
  frameCount: number
): WebcamFaceSeed[] {
  const valid = rawFaces.filter((f) => (f.score ?? 0.8) >= 0.55);
  if (!valid.length) return [];

  interface FaceCluster {
    cx: number;
    cy: number;
    items: WebcamFaceSeed[];
  }
  const clusters: FaceCluster[] = [];
  for (const f of valid) {
    const cx = (f.xmin + f.xmax) * 0.5;
    const cy = (f.ymin + f.ymax) * 0.5;
    const match = clusters.find((c) => Math.hypot(c.cx - cx, c.cy - cy) < 0.1);
    if (match) {
      match.items.push(f);
      match.cx = match.items.reduce((s, it) => s + (it.xmin + it.xmax) * 0.5, 0) / match.items.length;
      match.cy = match.items.reduce((s, it) => s + (it.ymin + it.ymax) * 0.5, 0) / match.items.length;
    } else {
      clusters.push({ cx, cy, items: [f] });
    }
  }

  const minHits = frameCount >= 3 ? Math.max(2, Math.ceil(frameCount * 0.45)) : 1;
  const persistent = clusters
    .filter((c) => c.items.length >= minHits)
    .sort((a, b) => {
      const aScore = a.items.reduce((s, it) => s + (it.score ?? 0.8), 0);
      const bScore = b.items.reduce((s, it) => s + (it.score ?? 0.8), 0);
      return bScore - aScore;
    });

  const chosen = persistent.length ? persistent : clusters.sort((a, b) => b.items.length - a.items.length).slice(0, 1);
  // Keep primary cluster (and up to 1 nearby co-host inside the same PIP box)
  const primary = chosen[0];
  if (!primary) return [];
  const selectedClusters = chosen.filter(
    (c) => Math.abs(c.cx - primary.cx) <= 0.18 && Math.abs(c.cy - primary.cy) <= 0.14
  );

  return selectedClusters.map((c) => ({
    xmin: medianValue(c.items.map((it) => it.xmin)),
    ymin: medianValue(c.items.map((it) => it.ymin)),
    xmax: medianValue(c.items.map((it) => it.xmax)),
    ymax: medianValue(c.items.map((it) => it.ymax)),
    score: medianValue(c.items.map((it) => it.score ?? 0.8)),
  }));
}

async function extractScaledRgbFrame(
  mediaPath: string,
  timestampSec: number,
  width: number,
  height: number
): Promise<Buffer | null> {
  const safeT = Math.max(0, Number(timestampSec.toFixed(3)));
  const args = [
    '-v',
    'error',
    '-ss',
    String(safeT),
    '-i',
    mediaPath,
    '-an',
    '-frames:v',
    '1',
    '-vf',
    `scale=${width}:${height},format=rgb24`,
    '-f',
    'rawvideo',
    '-',
  ];
  try {
    const { stdout } = await execFileAsync(FFMPEG_PATH, args, {
      encoding: 'buffer',
      maxBuffer: width * height * 4,
    });
    const expected = width * height * 3;
    if (!Buffer.isBuffer(stdout) || stdout.length < expected) return null;
    return stdout.subarray(0, expected);
  } catch {
    return null;
  }
}

function rgbDiffAt(frame: Buffer, w: number, x1: number, y1: number, x2: number, y2: number): number {
  const i1 = (y1 * w + x1) * 3;
  const i2 = (y2 * w + x2) * 3;
  return (
    (Math.abs(frame[i1] - frame[i2]) +
      Math.abs(frame[i1 + 1] - frame[i2 + 1]) +
      Math.abs(frame[i1 + 2] - frame[i2 + 2])) /
    3
  );
}

interface EdgeCandidate {
  posNorm: number;
  avgDiff: number;
  hitRatio: number;
  score: number;
  distFromAnchor: number;
}

function measureHorizontalLineContinuity(params: {
  frames: Buffer[];
  w: number;
  h: number;
  yNorm: number;
  x0Norm: number;
  x1Norm: number;
}): { avgDiff: number; hitRatio: number } {
  const { frames, w, h, yNorm, x0Norm, x1Norm } = params;
  const y = clamp(Math.round(yNorm * h), 2, h - 3);
  const yT = Math.max(0, y - 2);
  const yB = Math.min(h - 1, y + 2);
  const xStart = Math.max(2, Math.floor(clamp(x0Norm, 0, 0.96) * w));
  const xEnd = Math.min(w - 3, Math.ceil(clamp(x1Norm, 0.04, 1) * w));
  if (xEnd - xStart < 4) return { avgDiff: 0, hitRatio: 0 };

  let diffSum = 0;
  let hits = 0;
  let checks = 0;
  for (let x = xStart; x <= xEnd; x++) {
    const frameDiffs: number[] = [];
    for (const frame of frames) {
      const d2 = rgbDiffAt(frame, w, x, yT, x, yB);
      const d1 = rgbDiffAt(frame, w, x, Math.max(0, y - 1), x, Math.min(h - 1, y + 1));
      frameDiffs.push(Math.max(d2, d1));
    }
    const med = medianValue(frameDiffs);
    diffSum += med;
    if (med >= 12) hits++;
    checks++;
  }
  return {
    avgDiff: checks > 0 ? diffSum / checks : 0,
    hitRatio: checks > 0 ? hits / checks : 0,
  };
}

function measureVerticalLineContinuity(params: {
  frames: Buffer[];
  w: number;
  h: number;
  xNorm: number;
  y0Norm: number;
  y1Norm: number;
}): { avgDiff: number; hitRatio: number } {
  const { frames, w, h, xNorm, y0Norm, y1Norm } = params;
  const x = clamp(Math.round(xNorm * w), 2, w - 3);
  const xL = Math.max(0, x - 2);
  const xR = Math.min(w - 1, x + 2);
  const yStart = Math.max(2, Math.floor(clamp(y0Norm, 0, 0.96) * h));
  const yEnd = Math.min(h - 3, Math.ceil(clamp(y1Norm, 0.04, 1) * h));
  if (yEnd - yStart < 4) return { avgDiff: 0, hitRatio: 0 };

  let diffSum = 0;
  let hits = 0;
  let checks = 0;
  for (let y = yStart; y <= yEnd; y++) {
    const frameDiffs: number[] = [];
    for (const frame of frames) {
      const d2 = rgbDiffAt(frame, w, xL, y, xR, y);
      const d1 = rgbDiffAt(frame, w, Math.max(0, x - 1), y, Math.min(w - 1, x + 1), y);
      frameDiffs.push(Math.max(d2, d1));
    }
    const med = medianValue(frameDiffs);
    diffSum += med;
    if (med >= 12) hits++;
    checks++;
  }
  return {
    avgDiff: checks > 0 ? diffSum / checks : 0,
    hitRatio: checks > 0 ? hits / checks : 0,
  };
}

function findBestVerticalBorderMultiFrame(params: {
  frames: Buffer[];
  w: number;
  h: number;
  minNormX: number;
  maxNormX: number;
  y0Norm: number;
  y1Norm: number;
  anchorNormX: number;
}): EdgeCandidate | null {
  const { frames, w, h, minNormX, maxNormX, y0Norm, y1Norm, anchorNormX } = params;
  const xStart = Math.max(2, Math.floor(clamp(minNormX, 0, 0.98) * w));
  const xEnd = Math.min(w - 3, Math.ceil(clamp(maxNormX, 0.02, 1) * w));
  if (xEnd < xStart) return null;

  const yStart = Math.max(2, Math.floor(clamp(y0Norm, 0, 0.94) * h));
  const yEnd = Math.min(h - 3, Math.ceil(clamp(y1Norm, 0.06, 1) * h));
  if (yEnd - yStart < 12) return null;

  const candidates: EdgeCandidate[] = [];
  for (let x = xStart; x <= xEnd; x++) {
    const xL = Math.max(0, x - 2);
    const xR = Math.min(w - 1, x + 2);
    let diffSum = 0;
    let hits = 0;
    let checks = 0;

    for (let y = yStart; y <= yEnd; y += 2) {
      const frameDiffs: number[] = [];
      for (const frame of frames) {
        const d2 = rgbDiffAt(frame, w, xL, y, xR, y);
        const d1 = rgbDiffAt(frame, w, Math.max(0, x - 1), y, Math.min(w - 1, x + 1), y);
        frameDiffs.push(Math.max(d2, d1));
      }
      const med = medianValue(frameDiffs);
      diffSum += med;
      if (med >= 12) hits++;
      checks++;
    }

    const avgDiff = checks > 0 ? diffSum / checks : 0;
    const hitRatio = checks > 0 ? hits / checks : 0;
    if (hitRatio >= 0.68 && avgDiff >= 14) {
      const posNorm = x / w;
      const distFromAnchor = Math.abs(posNorm - anchorNormX);
      const proximityWeight = 1 / (1 + distFromAnchor * 0.9);
      const score = avgDiff * hitRatio * hitRatio * proximityWeight;
      candidates.push({ posNorm, avgDiff, hitRatio, score, distFromAnchor });
    }
  }

  if (!candidates.length) return null;
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0];
}

function findBestHorizontalBorderMultiFrame(params: {
  frames: Buffer[];
  w: number;
  h: number;
  minNormY: number;
  maxNormY: number;
  x0Norm: number;
  x1Norm: number;
  anchorNormY: number;
}): EdgeCandidate | null {
  const { frames, w, h, minNormY, maxNormY, x0Norm, x1Norm, anchorNormY } = params;
  const yStart = Math.max(2, Math.floor(clamp(minNormY, 0, 0.98) * h));
  const yEnd = Math.min(h - 3, Math.ceil(clamp(maxNormY, 0.02, 1) * h));
  if (yEnd < yStart) return null;

  const xStart = Math.max(2, Math.floor(clamp(x0Norm, 0, 0.94) * w));
  const xEnd = Math.min(w - 3, Math.ceil(clamp(x1Norm, 0.06, 1) * w));
  if (xEnd - xStart < 14) return null;

  const candidates: EdgeCandidate[] = [];
  for (let y = yStart; y <= yEnd; y++) {
    const yT = Math.max(0, y - 2);
    const yB = Math.min(h - 1, y + 2);
    let diffSum = 0;
    let hits = 0;
    let checks = 0;

    for (let x = xStart; x <= xEnd; x += 2) {
      const frameDiffs: number[] = [];
      for (const frame of frames) {
        const d2 = rgbDiffAt(frame, w, x, yT, x, yB);
        const d1 = rgbDiffAt(frame, w, x, Math.max(0, y - 1), x, Math.min(h - 1, y + 1));
        frameDiffs.push(Math.max(d2, d1));
      }
      const med = medianValue(frameDiffs);
      diffSum += med;
      if (med >= 12) hits++;
      checks++;
    }

    const avgDiff = checks > 0 ? diffSum / checks : 0;
    const hitRatio = checks > 0 ? hits / checks : 0;
    if (hitRatio >= 0.68 && avgDiff >= 14) {
      const posNorm = y / h;
      const distFromAnchor = Math.abs(posNorm - anchorNormY);
      const proximityWeight = 1 / (1 + distFromAnchor * 0.9);
      const score = avgDiff * hitRatio * hitRatio * proximityWeight;
      candidates.push({ posNorm, avgDiff, hitRatio, score, distFromAnchor });
    }
  }

  if (!candidates.length) return null;
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0];
}

/**
 * Extracts multi-frame RGB samples at 480px width and snaps tightly to the static rectangular
 * borders of a corner/side PIP webcam overlay around the detected face(s), eliminating surrounding
 * stream chat, logos, or gameplay background.
 */
export async function detectExactWebcamOverlayBox(params: {
  mediaPath: string;
  timestamps: number[];
  srcWidth: number;
  srcHeight: number;
  faces: WebcamFaceSeed[];
  fallbackSeed?: { x: number; y: number; width: number; height: number };
}): Promise<WebcamBorderBox | null> {
  const { mediaPath, timestamps, srcWidth, srcHeight, faces, fallbackSeed } = params;
  const persistentFaces = faces.length ? selectPersistentCornerFaces(faces, timestamps.length) : [];
  if (!persistentFaces.length && !fallbackSeed) return null;

  const sampleW = 480;
  const rawH = Math.round((sampleW * Math.max(1, srcHeight)) / Math.max(1, srcWidth));
  const sampleH = Math.max(180, rawH - (rawH % 2));

  const pickedTimes = timestamps.slice(0, 4);
  if (!pickedTimes.length) return null;

  const extracted = await Promise.all(
    pickedTimes.map((t) => extractScaledRgbFrame(mediaPath, t, sampleW, sampleH))
  );
  const frames = extracted.filter((buf): buf is Buffer => buf !== null);
  if (!frames.length) return null;

  const hasFaces = persistentFaces.length > 0;
  const minFaceX = hasFaces
    ? Math.min(...persistentFaces.map((f) => f.xmin))
    : fallbackSeed!.x + fallbackSeed!.width * 0.28;
  const maxFaceX = hasFaces
    ? Math.max(...persistentFaces.map((f) => f.xmax))
    : fallbackSeed!.x + fallbackSeed!.width * 0.72;
  const minFaceY = hasFaces
    ? Math.min(...persistentFaces.map((f) => f.ymin))
    : fallbackSeed!.y + fallbackSeed!.height * 0.25;
  const maxFaceY = hasFaces
    ? Math.max(...persistentFaces.map((f) => f.ymax))
    : fallbackSeed!.y + fallbackSeed!.height * 0.65;
  const avgFaceW = hasFaces
    ? persistentFaces.reduce((s, f) => s + Math.max(0.03, f.xmax - f.xmin), 0) / persistentFaces.length
    : fallbackSeed!.width * 0.42;
  const avgFaceH = hasFaces
    ? persistentFaces.reduce((s, f) => s + Math.max(0.04, f.ymax - f.ymin), 0) / persistentFaces.length
    : fallbackSeed!.height * 0.42;

  const cx = (minFaceX + maxFaceX) * 0.5;
  const cy = (minFaceY + maxFaceY) * 0.5;
  const isLeftSide = cx < 0.5;
  const isTopHalf = cy < 0.5;

  // Protected inner face+shoulder bounds that borders cannot cut through
  const safeLeft = clamp(minFaceX - Math.max(0.018, avgFaceW * 0.4), 0, 0.92);
  const safeRight = clamp(maxFaceX + Math.max(0.018, avgFaceW * 0.4), 0.08, 1);
  const safeTop = clamp(minFaceY - Math.max(0.016, avgFaceH * 0.3), 0, 0.92);
  const safeBottom = clamp(maxFaceY + Math.max(0.018, avgFaceH * 0.3), 0.08, 1);

  // Pass 1: find top & bottom horizontal borders using safe face horizontal span
  const topSearchMinY = isTopHalf ? 0.008 : Math.max(0.32, cy - 0.34);
  const topBorderP1 = findBestHorizontalBorderMultiFrame({
    frames,
    w: sampleW,
    h: sampleH,
    minNormY: topSearchMinY,
    maxNormY: safeTop,
    x0Norm: safeLeft,
    x1Norm: safeRight,
    anchorNormY: safeTop,
  });

  const botSearchMaxY = isTopHalf ? Math.min(0.68, cy + 0.34) : 0.992;
  const botBorderP1 = findBestHorizontalBorderMultiFrame({
    frames,
    w: sampleW,
    h: sampleH,
    minNormY: safeBottom,
    maxNormY: botSearchMaxY,
    x0Norm: safeLeft,
    x1Norm: safeRight,
    anchorNormY: safeBottom,
  });

  const provisionalY0 = topBorderP1
    ? topBorderP1.posNorm
    : isTopHalf && safeTop < 0.09
      ? 0
      : clamp(minFaceY - Math.max(0.04, avgFaceH * 0.8), 0, safeTop);
  const provisionalY1 = botBorderP1
    ? botBorderP1.posNorm
    : !isTopHalf && safeBottom > 0.91
      ? 1
      : clamp(maxFaceY + Math.max(0.04, avgFaceH * 0.95), safeBottom, 1);

  const vertSpanY0 = clamp(provisionalY0 + 0.02, 0.01, Math.max(0.03, provisionalY1 - 0.06));
  const vertSpanY1 = clamp(provisionalY1 - 0.02, Math.min(0.97, vertSpanY0 + 0.05), 0.99);

  // Left & Right borders along the webcam's vertical span
  const leftSearchMinX = isLeftSide ? 0.006 : Math.max(0.45, cx - 0.36);
  let leftBorder = findBestVerticalBorderMultiFrame({
    frames,
    w: sampleW,
    h: sampleH,
    minNormX: leftSearchMinX,
    maxNormX: safeLeft,
    y0Norm: vertSpanY0,
    y1Norm: vertSpanY1,
    anchorNormX: safeLeft,
  });

  const rightSearchMaxX = isLeftSide ? Math.min(0.54, cx + 0.36) : 0.994;
  let rightBorder = findBestVerticalBorderMultiFrame({
    frames,
    w: sampleW,
    h: sampleH,
    minNormX: safeRight,
    maxNormX: rightSearchMaxX,
    y0Norm: vertSpanY0,
    y1Norm: vertSpanY1,
    anchorNormX: safeRight,
  });

  // Guard against snapping left/right to an interior studio shelf edge when the webcam
  // actually runs flush to the outer frame edge (i.e. top & bottom borders continue across [0..leftBorder]).
  if (isLeftSide && leftBorder && leftBorder.posNorm <= 0.065) {
    const topCont = topBorderP1
      ? measureHorizontalLineContinuity({
          frames,
          w: sampleW,
          h: sampleH,
          yNorm: topBorderP1.posNorm,
          x0Norm: 0.006,
          x1Norm: Math.max(0.02, leftBorder.posNorm - 0.006),
        })
      : null;
    const botCont = botBorderP1
      ? measureHorizontalLineContinuity({
          frames,
          w: sampleW,
          h: sampleH,
          yNorm: botBorderP1.posNorm,
          x0Norm: 0.006,
          x1Norm: Math.max(0.02, leftBorder.posNorm - 0.006),
        })
      : null;
    if ((topCont && topCont.hitRatio >= 0.65) || (botCont && botCont.hitRatio >= 0.65)) {
      leftBorder = null;
    }
  }
  if (!isLeftSide && rightBorder && rightBorder.posNorm >= 0.935) {
    const topCont = topBorderP1
      ? measureHorizontalLineContinuity({
          frames,
          w: sampleW,
          h: sampleH,
          yNorm: topBorderP1.posNorm,
          x0Norm: Math.min(0.98, rightBorder.posNorm + 0.006),
          x1Norm: 0.994,
        })
      : null;
    const botCont = botBorderP1
      ? measureHorizontalLineContinuity({
          frames,
          w: sampleW,
          h: sampleH,
          yNorm: botBorderP1.posNorm,
          x0Norm: Math.min(0.98, rightBorder.posNorm + 0.006),
          x1Norm: 0.994,
        })
      : null;
    if ((topCont && topCont.hitRatio >= 0.65) || (botCont && botCont.hitRatio >= 0.65)) {
      rightBorder = null;
    }
  }

  const flushLeft = isLeftSide && !leftBorder && safeLeft <= 0.16;
  const flushRight = !isLeftSide && !rightBorder && safeRight >= 0.84;

  const rawX0 = leftBorder
    ? leftBorder.posNorm
    : flushLeft
      ? 0
      : clamp(minFaceX - Math.max(0.05, avgFaceW * 1.15), 0, safeLeft);

  const rawX1 = rightBorder
    ? rightBorder.posNorm
    : flushRight
      ? 1
      : clamp(maxFaceX + Math.max(0.05, avgFaceW * 1.15), safeRight, 1);

  // Pass 2: re-snap top & bottom borders across the FULL detected webcam width [rawX0 .. rawX1]
  const horizSpanX0 = clamp(rawX0 + 0.015, 0.01, Math.max(0.03, rawX1 - 0.06));
  const horizSpanX1 = clamp(rawX1 - 0.015, Math.min(0.97, horizSpanX0 + 0.05), 0.99);

  let topBorderP2 = findBestHorizontalBorderMultiFrame({
    frames,
    w: sampleW,
    h: sampleH,
    minNormY: topSearchMinY,
    maxNormY: safeTop,
    x0Norm: horizSpanX0,
    x1Norm: horizSpanX1,
    anchorNormY: safeTop,
  });

  let botBorderP2 = findBestHorizontalBorderMultiFrame({
    frames,
    w: sampleW,
    h: sampleH,
    minNormY: safeBottom,
    maxNormY: botSearchMaxY,
    x0Norm: horizSpanX0,
    x1Norm: horizSpanX1,
    anchorNormY: safeBottom,
  });

  // Same flush-to-top/bottom guard
  if (isTopHalf && topBorderP2 && topBorderP2.posNorm <= 0.06 && rightBorder) {
    const rCont = measureVerticalLineContinuity({
      frames,
      w: sampleW,
      h: sampleH,
      xNorm: rightBorder.posNorm,
      y0Norm: 0.008,
      y1Norm: Math.max(0.02, topBorderP2.posNorm - 0.008),
    });
    if (rCont.hitRatio >= 0.68) topBorderP2 = null;
  }
  if (!isTopHalf && botBorderP2 && botBorderP2.posNorm >= 0.94 && rightBorder) {
    const rCont = measureVerticalLineContinuity({
      frames,
      w: sampleW,
      h: sampleH,
      xNorm: rightBorder.posNorm,
      y0Norm: Math.min(0.98, botBorderP2.posNorm + 0.008),
      y1Norm: 0.992,
    });
    if (rCont.hitRatio >= 0.68) botBorderP2 = null;
  }

  const topFinal = topBorderP2 ?? topBorderP1;
  const botFinal = botBorderP2 ?? botBorderP1;

  const flushTop = isTopHalf && !topFinal && safeTop <= 0.1;
  const flushBot = !isTopHalf && !botFinal && safeBottom >= 0.9;

  const rawY0 = topFinal
    ? topFinal.posNorm
    : flushTop
      ? 0
      : clamp(minFaceY - Math.max(0.045, avgFaceH * 0.9), 0, safeTop);

  const rawY1 = botFinal
    ? botFinal.posNorm
    : flushBot
      ? 1
      : clamp(maxFaceY + Math.max(0.05, avgFaceH * 1.0), safeBottom, 1);

  // Inset interior snapped edges slightly (~3px at 1080p) so webcam border stroke / outside pixels never bleed in
  const insetX = 0.003;
  const insetY = 0.004;
  let x0 = leftBorder ? Math.min(safeLeft, rawX0 + insetX) : rawX0;
  let x1 = rightBorder ? Math.max(safeRight, rawX1 - insetX) : rawX1;
  let y0 = topFinal ? Math.min(safeTop, rawY0 + insetY) : rawY0;
  let y1 = botFinal ? Math.max(safeBottom, rawY1 - insetY) : rawY1;

  const width = clamp(x1 - x0, 0.12, 0.48);
  const height = clamp(y1 - y0, 0.12, 0.48);
  x0 = clamp(x0, 0, 1 - width);
  y0 = clamp(y0, 0, 1 - height);

  return {
    x: Number(x0.toFixed(3)),
    y: Number(y0.toFixed(3)),
    width: Number(width.toFixed(3)),
    height: Number(height.toFixed(3)),
    snappedEdges: {
      left: Boolean(leftBorder) || flushLeft,
      right: Boolean(rightBorder) || flushRight,
      top: Boolean(topFinal) || flushTop,
      bottom: Boolean(botFinal) || flushBot,
    },
  };
}
