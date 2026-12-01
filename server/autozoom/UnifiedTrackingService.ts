import { execFile, spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import {
  buildAdaptiveSpeakerIntervals,
  buildIntervalsFromSpeakerTurns,
  type AdaptiveFramingPlan,
  type AdaptiveSpeakerInterval,
} from '../adaptiveFraming.ts';
import { localVisionProvider } from '../providers.ts';
import type {
  AutoZoomProgressEvent,
  AutoZoomTrackSample,
  SplitPersonSettings,
  SplitScreenConfig,
  TranscriptSegment,
} from '../types.ts';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

export class AutoZoomCancelledError extends Error {
  constructor(message = 'Geração de Auto Zoom cancelada pelo usuário.') {
    super(message);
    this.name = 'AutoZoomCancelledError';
  }
}

interface ActiveAutoZoomTask {
  controller: AbortController;
}

const activeAutoZoomTasks = new Map<string, ActiveAutoZoomTask>();
const progressListeners = new Map<string, Set<(ev: AutoZoomProgressEvent) => void>>();

export function subscribeAutoZoomProgress(
  clipId: string,
  listener: (ev: AutoZoomProgressEvent) => void
): () => void {
  let set = progressListeners.get(clipId);
  if (!set) {
    set = new Set();
    progressListeners.set(clipId, set);
  }
  set.add(listener);
  return () => {
    const existing = progressListeners.get(clipId);
    if (!existing) return;
    existing.delete(listener);
    if (existing.size === 0) {
      progressListeners.delete(clipId);
    }
  };
}

export function emitAutoZoomProgress(event: AutoZoomProgressEvent): void {
  const listeners = progressListeners.get(event.clipId);
  if (!listeners) return;
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // Ignore failing SSE listeners
    }
  }
}

export function registerAutoZoomTask(clipId: string): AbortController {
  const prev = activeAutoZoomTasks.get(clipId);
  if (prev) {
    prev.controller.abort();
  }
  const controller = new AbortController();
  activeAutoZoomTasks.set(clipId, { controller });
  return controller;
}

export function finishAutoZoomTask(clipId: string, controller: AbortController): void {
  const current = activeAutoZoomTasks.get(clipId);
  if (current?.controller === controller) {
    activeAutoZoomTasks.delete(clipId);
  }
}

export function cancelAutoZoomTask(clipId: string): boolean {
  const current = activeAutoZoomTasks.get(clipId);
  if (!current) return false;
  current.controller.abort();
  activeAutoZoomTasks.delete(clipId);
  return true;
}

export function isAutoZoomProcessing(clipId: string): boolean {
  return activeAutoZoomTasks.has(clipId);
}

export function throwIfAutoZoomAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new AutoZoomCancelledError();
  }
}

export function spawnCancellable(
  cmd: string,
  args: string[],
  signal?: AbortSignal
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AutoZoomCancelledError());
      return;
    }
    const child = spawn(cmd, args, { shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];

    const onAbort = () => {
      try {
        child.kill('SIGKILL');
      } catch {
        // Ignore kill error
      }
      reject(new AutoZoomCancelledError());
    };

    signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout.on('data', (chunk: Buffer) => outChunks.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => errChunks.push(chunk));

    child.on('error', (err) => {
      signal?.removeEventListener('abort', onAbort);
      reject(err);
    });

    child.on('close', (code) => {
      signal?.removeEventListener('abort', onAbort);
      if (signal?.aborted) {
        reject(new AutoZoomCancelledError());
        return;
      }
      const stdout = Buffer.concat(outChunks).toString('utf-8');
      const stderr = Buffer.concat(errChunks).toString('utf-8');
      if (code === 0) {
        resolve({ stdout, stderr });
      } else {
        reject(new Error(`FFmpeg falhou (${code}): ${stderr.slice(-260)}`));
      }
    });
  });
}

export interface DetectedSubjectCluster {
  focusX: number;
  focusY: number;
  headTopY: number;
  faceHeight: number;
  areaRatio: number;
  activity: number;
  isSkinBased: boolean;
}

export interface FrameSubjectObservation {
  t: number;
  subjects: DetectedSubjectCluster[];
  frameMotion: number;
}

export interface UnifiedTrackingResult {
  trackSamples: AutoZoomTrackSample[];
  rawTrackPeople: Record<string, SplitPersonSettings>;
  speakerToPerson: Record<string, string>;
  speakerIntervals: AdaptiveSpeakerInterval[];
  facesDetectedCount: number;
  frameObservations: FrameSubjectObservation[];
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function isLikelySkinRgb(r: number, g: number, b: number): boolean {
  if (r <= 68 || g <= 38 || b <= 22) return false;
  if (r <= g || r <= b) return false;
  if (Math.abs(r - g) < 11) return false;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max - min <= 14) return false;
  // Exclude oversaturated pure red UI/overlays
  if (r > 235 && g < 70 && b < 70) return false;
  return true;
}

/**
 * Extracts spatial clusters of skin/facial motion blobs from raw RGB24 stream in O(1) memory.
 * Works reliably offline without OpenCV/MediaPipe while detecting up to 3 active foreground subjects
 * and filtering small background bystanders.
 */
async function scanSubjectClustersOffline(params: {
  mediaPath: string;
  clipStart: number;
  durationSec: number;
  signal?: AbortSignal;
}): Promise<FrameSubjectObservation[]> {
  const { mediaPath, clipStart, durationSec, signal } = params;
  throwIfAutoZoomAborted(signal);

  const safeDur = Math.max(0.5, durationSec);
  const targetFrames = Math.min(64, Math.max(10, Math.round(safeDur * 2)));
  const fps = clamp(targetFrames / safeDur, 0.25, 3);
  const W = 192;
  const H = 108;
  const frameBytes = W * H * 3;

  return new Promise((resolve, reject) => {
    const args = [
      '-v',
      'error',
      ...(clipStart > 0 ? ['-ss', String(clipStart)] : []),
      '-t',
      String(safeDur),
      '-i',
      mediaPath,
      '-an',
      '-vf',
      `fps=${fps.toFixed(4)},scale=${W}:${H},format=rgb24`,
      '-frames:v',
      String(targetFrames),
      '-f',
      'rawvideo',
      'pipe:1',
    ];

    const proc = spawn(FFMPEG_PATH, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const observations: FrameSubjectObservation[] = [];
    let pending: Buffer = Buffer.alloc(0);
    let prevFrame: Buffer | null = null;
    let frameIndex = 0;
    let errTail = '';

    const onAbort = () => {
      try {
        proc.kill('SIGKILL');
      } catch {
        // ignore
      }
      reject(new AutoZoomCancelledError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    const analyzeFrame = (frame: Buffer) => {
      const t = Number(Math.min(safeDur, frameIndex / fps).toFixed(2));
      // Grid of 12 horizontal columns x 8 rows to group contiguous skin/motion faces
      const COLS = 12;
      const ROWS = 8;
      const colSpan = W / COLS;
      const rowSpan = H / ROWS;
      const cellSkin = new Float32Array(COLS * ROWS);
      const cellMotion = new Float32Array(COLS * ROWS);
      const cellSamples = new Float32Array(COLS * ROWS);
      const colTopY = new Float32Array(COLS).fill(1);
      const colBottomY = new Float32Array(COLS).fill(0);

      let frameDiffSum = 0;
      let framePixelCount = 0;

      for (let y = 0; y < H; y += 2) {
        const ry = Math.min(ROWS - 1, Math.floor(y / rowSpan));
        const yNorm = y / H;
        for (let x = 0; x < W; x += 2) {
          const cx = Math.min(COLS - 1, Math.floor(x / colSpan));
          const idx = (y * W + x) * 3;
          const r = frame[idx];
          const g = frame[idx + 1];
          const b = frame[idx + 2];

          let diff = 0;
          if (prevFrame) {
            diff =
              (Math.abs(r - prevFrame[idx]) +
                Math.abs(g - prevFrame[idx + 1]) +
                Math.abs(b - prevFrame[idx + 2])) /
              3;
            frameDiffSum += diff;
          }
          framePixelCount++;

          const skin = isLikelySkinRgb(r, g, b) ? 1 : 0;
          const cellIdx = ry * COLS + cx;
          cellSamples[cellIdx] += 1;
          cellSkin[cellIdx] += skin;
          cellMotion[cellIdx] += diff;

          // Focus head top detection in upper 78% of frame to ignore hands at bottom
          if (skin && yNorm < 0.78) {
            if (yNorm < colTopY[cx]) colTopY[cx] = yNorm;
            if (yNorm > colBottomY[cx]) colBottomY[cx] = yNorm;
          }
        }
      }

      // Compute column saliency (combining upper/mid skin density + localized motion)
      const colScores = new Array<{
        col: number;
        skinScore: number;
        motionScore: number;
        weightedY: number;
        topY: number;
        bottomY: number;
      }>();

      for (let c = 0; c < COLS; c++) {
        let skinWeight = 0;
        let motionWeight = 0;
        let wy = 0;
        for (let r = 0; r < ROWS - 1; r++) {
          const idx = r * COLS + c;
          const cnt = Math.max(1, cellSamples[idx]);
          const sr = cellSkin[idx] / cnt;
          const mr = Math.min(1, cellMotion[idx] / (cnt * 24));
          // Weight upper 75% higher for heads vs torso
          const verticalPrior = r <= 5 ? 1.25 : 0.6;
          const score = sr * verticalPrior;
          skinWeight += score;
          motionWeight += mr;
          wy += ((r + 0.5) / ROWS) * (score + mr * 0.4 + 0.01);
        }
        const totalW = skinWeight + motionWeight * 0.4 + 0.01 * (ROWS - 1);
        colScores.push({
          col: c,
          skinScore: skinWeight / (ROWS - 1),
          motionScore: motionWeight / (ROWS - 1),
          weightedY: wy / totalW,
          topY: colTopY[c],
          bottomY: colBottomY[c],
        });
      }

      // Group adjacent salient columns into distinct subject peaks (up to 3)
      const activeCols = colScores.filter((cs) => cs.skinScore >= 0.065 || cs.motionScore >= 0.16);
      const clusters: DetectedSubjectCluster[] = [];

      if (activeCols.length > 0) {
        const groups: Array<typeof activeCols> = [];
        let currentGroup: typeof activeCols = [activeCols[0]];
        for (let i = 1; i < activeCols.length; i++) {
          if (activeCols[i].col - activeCols[i - 1].col <= 1) {
            currentGroup.push(activeCols[i]);
          } else {
            groups.push(currentGroup);
            currentGroup = [activeCols[i]];
          }
        }
        groups.push(currentGroup);

        for (const grp of groups) {
          let wSum = 0;
          let wx = 0;
          let wy = 0;
          let mSum = 0;
          let sSum = 0;
          let minTop = 1;
          let maxBot = 0;

          for (const g of grp) {
            const w = Math.max(0.05, g.skinScore * 2 + g.motionScore * 0.5);
            wSum += w;
            wx += ((g.col + 0.5) / COLS) * w;
            wy += g.weightedY * w;
            mSum += g.motionScore;
            sSum += g.skinScore;
            if (g.topY < minTop) minTop = g.topY;
            if (g.bottomY > maxBot) maxBot = g.bottomY;
          }

          const hasSkin = sSum / grp.length >= 0.06;
          const areaRatio = (grp.length / COLS) * Math.max(0.14, maxBot > minTop ? maxBot - minTop : 0.24);
          const rawTop = minTop < 0.9 ? clamp(minTop - 0.04, 0.03, 0.72) : clamp(wy / wSum - 0.14, 0.04, 0.72);
          const rawFaceHeight = clamp(maxBot > minTop ? (maxBot - minTop) * 0.88 : 0.22, 0.1, 0.45);
          const focusY = clamp(rawTop + rawFaceHeight * 0.58, 0.14, 0.78);

          clusters.push({
            focusX: clamp(wx / wSum, 0.08, 0.92),
            focusY,
            headTopY: rawTop,
            faceHeight: rawFaceHeight,
            areaRatio,
            activity: clamp(mSum / grp.length, 0, 1),
            isSkinBased: hasSkin,
          });
        }
      }

      // Bystander suppression: remove tiny edge clusters < 28% area of main subject
      clusters.sort((a, b) => b.areaRatio - a.areaRatio);
      const largestArea = clusters[0]?.areaRatio ?? 0;
      const filteredClusters = clusters
        .filter((c, idx) => idx === 0 || (c.areaRatio >= largestArea * 0.28 && c.areaRatio >= 0.015))
        .slice(0, 3);

      observations.push({
        t,
        subjects: filteredClusters,
        frameMotion: framePixelCount > 0 ? clamp(frameDiffSum / (framePixelCount * 32), 0, 1) : 0,
      });

      prevFrame = Buffer.from(frame);
      frameIndex++;
    };

    proc.stdout.on('data', (chunk: Buffer) => {
      pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
      while (pending.length >= frameBytes) {
        const frame = pending.subarray(0, frameBytes);
        pending = pending.subarray(frameBytes);
        analyzeFrame(frame);
      }
    });

    proc.stderr.on('data', (chunk: Buffer) => {
      errTail = (errTail + chunk.toString('utf8')).slice(-800);
    });

    proc.on('error', (err) => {
      signal?.removeEventListener('abort', onAbort);
      reject(err);
    });

    proc.on('close', (code) => {
      signal?.removeEventListener('abort', onAbort);
      if (signal?.aborted) {
        reject(new AutoZoomCancelledError());
        return;
      }
      if (code !== 0 && observations.length === 0) {
        reject(new Error(errTail || `FFmpeg tracking scan falhou (${code})`));
        return;
      }
      resolve(observations);
    });
  });
}

/**
 * Optionally enriches observations with bounding boxes from localVisionProvider
 * when AI_WORKER_URL is configured. Returns null quickly when worker is absent.
 */
async function tryVisionProviderBoxes(params: {
  mediaPath: string;
  clipStart: number;
  durationSec: number;
  times: number[];
  signal?: AbortSignal;
}): Promise<FrameSubjectObservation[] | null> {
  if (!process.env.AI_WORKER_URL?.trim()) return null;
  const { mediaPath, clipStart, durationSec, times, signal } = params;
  throwIfAutoZoomAborted(signal);

  const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'az-vision-'));
  try {
    const fps = clamp(times.length / Math.max(0.5, durationSec), 0.25, 3);
    const pattern = path.join(tempDir, 'frame_%04d.jpg');
    await execFileAsync(
      FFMPEG_PATH,
      [
        '-y',
        '-ss',
        String(Math.max(0, clipStart)),
        '-t',
        String(Math.max(0.5, durationSec)),
        '-i',
        mediaPath,
        '-vf',
        `fps=${fps.toFixed(3)},scale=640:-2`,
        '-q:v',
        '4',
        '-frames:v',
        String(Math.min(64, Math.max(8, times.length))),
        pattern,
      ],
      { maxBuffer: 8 * 1024 * 1024 }
    );
    const files = (await fs.promises.readdir(tempDir)).filter((f) => f.endsWith('.jpg')).sort();
    if (!files.length) return null;

    const frames = files.map((file, i) => ({
      t: Number(Math.min(durationSec, i / fps).toFixed(2)),
      filePath: path.join(tempDir, file),
    }));
    const detected = await localVisionProvider.detectFaces(frames);
    const hasAnyFace = detected.some((f) => f.faces.length > 0);
    if (!hasAnyFace) return null;

    return detected.map((frame) => {
      const boxes = [...frame.faces].sort(
        (a, b) => (b.xmax - b.xmin) * (b.ymax - b.ymin) - (a.xmax - a.xmin) * (a.ymax - a.ymin)
      );
      const maxArea = boxes[0] ? (boxes[0].xmax - boxes[0].xmin) * (boxes[0].ymax - boxes[0].ymin) : 0;
      const subjects: DetectedSubjectCluster[] = boxes
        .filter((box, idx) => {
          const area = (box.xmax - box.xmin) * (box.ymax - box.ymin);
          return idx === 0 || area >= maxArea * 0.28;
        })
        .slice(0, 3)
        .map((box) => {
          const fh = clamp(box.ymax - box.ymin, 0.06, 0.65);
          const headTopY = clamp(box.ymin - 0.03, 0.02, 0.8);
          return {
            focusX: clamp((box.xmin + box.xmax) / 2, 0.06, 0.94),
            focusY: clamp(box.ymin + fh * 0.58, 0.1, 0.86),
            headTopY,
            faceHeight: fh,
            areaRatio: (box.xmax - box.xmin) * fh,
            activity: clamp(box.activity ?? 0.2, 0, 1),
            isSkinBased: true,
          };
        });

      return {
        t: frame.t,
        subjects,
        frameMotion: subjects.reduce((m, s) => Math.max(m, s.activity), 0),
      };
    });
  } catch {
    return null;
  } finally {
    await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

interface InternalFaceTrack {
  id: string;
  lastX: number;
  lastY: number;
  lastSeenIdx: number;
  samples: Array<DetectedSubjectCluster | null>;
}

function stabilizeSamples(raw: AutoZoomTrackSample[]): AutoZoomTrackSample[] {
  if (raw.length <= 2) return raw;
  const deadzoned = raw.map((item, idx) => {
    if (idx === 0) return { ...item };
    const prev = raw[idx - 1];
    // Preserve deliberate speaker switches without deadzone clamping
    if (prev.trackId && item.trackId && prev.trackId !== item.trackId) {
      return { ...item };
    }
    return {
      ...item,
      focusX: Math.abs(item.focusX - prev.focusX) < 0.012 ? prev.focusX : item.focusX,
      focusY: Math.abs(item.focusY - prev.focusY) < 0.012 ? prev.focusY : item.focusY,
    };
  });

  const alpha = 0.42;
  const fwd = deadzoned.map((s) => ({ ...s }));
  for (let i = 1; i < fwd.length; i++) {
    // Allow snappy transition when switching speaker tracks
    const a = fwd[i].trackId && fwd[i - 1].trackId && fwd[i].trackId !== fwd[i - 1].trackId ? 0.72 : alpha;
    fwd[i].focusX = fwd[i - 1].focusX * (1 - a) + fwd[i].focusX * a;
    fwd[i].focusY = fwd[i - 1].focusY * (1 - a) + fwd[i].focusY * a;
    fwd[i].headTopY = fwd[i - 1].headTopY * (1 - a) + fwd[i].headTopY * a;
    fwd[i].faceHeight = fwd[i - 1].faceHeight * (1 - a) + fwd[i].faceHeight * a;
  }

  const bwd = fwd.map((s) => ({ ...s }));
  for (let i = bwd.length - 2; i >= 0; i--) {
    const a = bwd[i].trackId && bwd[i + 1].trackId && bwd[i].trackId !== bwd[i + 1].trackId ? 0.72 : alpha;
    bwd[i].focusX = Number(clamp(bwd[i + 1].focusX * (1 - a) + bwd[i].focusX * a, 0.06, 0.94).toFixed(4));
    bwd[i].focusY = Number(clamp(bwd[i + 1].focusY * (1 - a) + bwd[i].focusY * a, 0.1, 0.88).toFixed(4));
    bwd[i].headTopY = Number(clamp(bwd[i + 1].headTopY * (1 - a) + bwd[i].headTopY * a, 0.02, 0.78).toFixed(4));
    bwd[i].faceHeight = Number(clamp(bwd[i + 1].faceHeight * (1 - a) + bwd[i].faceHeight * a, 0.08, 0.55).toFixed(4));
  }

  return bwd;
}

function buildPersonSettingsFromTrack(track: InternalFaceTrack, times: number[]): SplitPersonSettings {
  const valid = track.samples
    .map((s, idx) => (s ? { s, t: times[idx] } : null))
    .filter((v): v is { s: DetectedSubjectCluster; t: number } => v !== null);

  if (!valid.length) {
    return {
      offsetX: 0,
      offsetY: 0,
      zoom: 1,
      keyframes: [{ t: 0, x: 0.5, y: 0.42, faceHeight: 0.22 }],
    };
  }

  const rawSamples: AutoZoomTrackSample[] = times.map((t, i) => {
    const exact = track.samples[i];
    if (exact) {
      return {
        t,
        faceDetected: exact.isSkinBased,
        focusX: exact.focusX,
        focusY: exact.focusY,
        headTopY: exact.headTopY,
        faceHeight: exact.faceHeight,
        activity: exact.activity,
        trackId: track.id,
      };
    }
    const before = valid.filter((v) => v.t < t).at(-1);
    const after = valid.find((v) => v.t > t);
    if (before && after) {
      const ratio = (t - before.t) / Math.max(0.01, after.t - before.t);
      return {
        t,
        faceDetected: before.s.isSkinBased || after.s.isSkinBased,
        focusX: before.s.focusX + (after.s.focusX - before.s.focusX) * ratio,
        focusY: before.s.focusY + (after.s.focusY - before.s.focusY) * ratio,
        headTopY: before.s.headTopY + (after.s.headTopY - before.s.headTopY) * ratio,
        faceHeight: before.s.faceHeight + (after.s.faceHeight - before.s.faceHeight) * ratio,
        activity: before.s.activity,
        trackId: track.id,
      };
    }
    const nearest = before ?? after ?? valid[0];
    return {
      t,
      faceDetected: nearest.s.isSkinBased,
      focusX: nearest.s.focusX,
      focusY: nearest.s.focusY,
      headTopY: nearest.s.headTopY,
      faceHeight: nearest.s.faceHeight,
      activity: nearest.s.activity,
      trackId: track.id,
    };
  });

  const smooth = stabilizeSamples(rawSamples);
  return {
    offsetX: 0,
    offsetY: 0,
    zoom: 1,
    keyframes: smooth.map((s) => ({
      t: s.t,
      x: s.focusX,
      y: s.focusY,
      faceHeight: s.faceHeight,
    })),
  };
}

/**
 * Shared Unified Tracking Service used by Auto Zoom, Smart Speaker Focus, and Auto Reframe.
 * Eliminates duplicate FFmpeg passes and keeps face/speaker coordinates mathematically synchronized.
 */
export async function analyzeUnifiedTracking(params: {
  mediaPath: string;
  clipStart: number;
  clipEnd: number;
  srcWidth: number;
  srcHeight: number;
  segments: TranscriptSegment[];
  existingSplitScreen?: SplitScreenConfig;
  speakerTurns?: Array<{ start: number; end: number; speaker: string }>;
  signal?: AbortSignal;
  onProgress?: (pct: number, message: string) => void;
}): Promise<UnifiedTrackingResult> {
  const {
    mediaPath,
    clipStart,
    clipEnd,
    segments,
    existingSplitScreen,
    speakerTurns,
    signal,
    onProgress,
  } = params;

  const durationSec = Math.max(0.5, clipEnd - clipStart);
  throwIfAutoZoomAborted(signal);
  onProgress?.(12, 'Mapeando rostos e posições de sujeito no vídeo...');

  const speakerIntervals = speakerTurns?.length
    ? buildIntervalsFromSpeakerTurns(speakerTurns, clipStart, clipEnd)
    : buildAdaptiveSpeakerIntervals(segments, clipStart, clipEnd);

  // If split-screen already tracked left/right speakers and AI worker isn't active,
  // still run lightweight cluster scan to capture per-frame facial activity bursts.
  const offlineObs = await scanSubjectClustersOffline({
    mediaPath,
    clipStart,
    durationSec,
    signal,
  });

  onProgress?.(30, 'Refinando rastreamento facial e foco por falante...');
  const times = offlineObs.map((o) => o.t);
  const visionObs = await tryVisionProviderBoxes({
    mediaPath,
    clipStart,
    durationSec,
    times: times.length ? times : [0, durationSec * 0.5],
    signal,
  });

  const observations = visionObs && visionObs.length ? visionObs : offlineObs;
  const obsTimes = observations.map((o) => o.t);

  // Build consistent multi-person spatial tracks across frames
  const tracks: InternalFaceTrack[] = [];
  const frameTrackActivities: Array<Array<{ trackId: string; activity: number; subject: DetectedSubjectCluster }>> = [];

  for (let fi = 0; fi < observations.length; fi++) {
    const subjects = observations[fi].subjects;
    const assigned = new Map<number, InternalFaceTrack>();
    const pairs = subjects
      .flatMap((subj, sIdx) =>
        tracks
          .filter((tr) => fi - tr.lastSeenIdx <= 5)
          .map((tr) => ({
            sIdx,
            tr,
            dist: Math.hypot(subj.focusX - tr.lastX, subj.focusY - tr.lastY),
          }))
          .filter((p) => p.dist < 0.22)
      )
      .sort((a, b) => a.dist - b.dist);

    const usedTracks = new Set<string>();
    for (const pair of pairs) {
      if (assigned.has(pair.sIdx) || usedTracks.has(pair.tr.id)) continue;
      assigned.set(pair.sIdx, pair.tr);
      usedTracks.add(pair.tr.id);
    }

    for (let sIdx = 0; sIdx < subjects.length; sIdx++) {
      if (!assigned.has(sIdx)) {
        const track: InternalFaceTrack = {
          id: `face-${tracks.length + 1}`,
          lastX: subjects[sIdx].focusX,
          lastY: subjects[sIdx].focusY,
          lastSeenIdx: fi,
          samples: Array(fi).fill(null),
        };
        tracks.push(track);
        assigned.set(sIdx, track);
      }
    }

    for (const tr of tracks) {
      tr.samples.push(null);
    }

    const frameEntries: Array<{ trackId: string; activity: number; subject: DetectedSubjectCluster }> = [];
    for (let sIdx = 0; sIdx < subjects.length; sIdx++) {
      const tr = assigned.get(sIdx)!;
      const subj = subjects[sIdx];
      tr.lastX = subj.focusX;
      tr.lastY = subj.focusY;
      tr.lastSeenIdx = fi;
      tr.samples[fi] = subj;
      frameEntries.push({ trackId: tr.id, activity: subj.activity, subject: subj });
    }
    frameTrackActivities.push(frameEntries);
  }

  // Merge split-screen pre-tracked coordinates if offline tracker missed a face
  if (!tracks.length && existingSplitScreen?.autoDetected) {
    const fallbackKfs = [
      ...(existingSplitScreen.top.keyframes ?? []),
      ...(existingSplitScreen.bottom.keyframes ?? []),
    ];
    if (fallbackKfs.length) {
      const tr: InternalFaceTrack = {
        id: 'face-1',
        lastX: fallbackKfs[0].x,
        lastY: fallbackKfs[0].y,
        lastSeenIdx: 0,
        samples: obsTimes.map((t) => {
          const best =
            existingSplitScreen.top.keyframes.reduce((prev, cur) =>
              Math.abs(cur.t - t) < Math.abs(prev.t - t) ? cur : prev
            ) ?? fallbackKfs[0];
          return {
            focusX: clamp(best.x, 0.08, 0.92),
            focusY: clamp(best.y, 0.14, 0.84),
            headTopY: clamp(best.y - (best.faceHeight || 0.24) * 0.62, 0.03, 0.75),
            faceHeight: best.faceHeight || 0.24,
            areaRatio: 0.08,
            activity: 0.2,
            isSkinBased: true,
          };
        }),
      };
      tracks.push(tr);
    }
  }

  // Map transcript speakers to spatial tracks using solo-speech voting + spatial ordering fallback
  const speakerToPerson: Record<string, string> = {};
  const votes = new Map<string, Map<string, number>>();
  for (let i = 0; i < obsTimes.length; i++) {
    const activeSpeakers =
      speakerIntervals.find((iv) => obsTimes[i] >= iv.start && obsTimes[i] < iv.end)?.speakers ?? [];
    if (activeSpeakers.length !== 1) continue;
    const ranked = [...(frameTrackActivities[i] ?? [])].sort(
      (a, b) => b.activity * b.subject.areaRatio - a.activity * a.subject.areaRatio
    );
    if (!ranked.length) continue;
    const spVotes = votes.get(activeSpeakers[0]) ?? new Map<string, number>();
    spVotes.set(ranked[0].trackId, (spVotes.get(ranked[0].trackId) ?? 0) + ranked[0].activity + 0.05);
    votes.set(activeSpeakers[0], spVotes);
  }

  const usedTrackIds = new Set<string>();
  const votePairs = [...votes.entries()]
    .flatMap(([speaker, map]) =>
      [...map.entries()].map(([trackId, score]) => ({ speaker, trackId, score }))
    )
    .sort((a, b) => b.score - a.score);
  for (const p of votePairs) {
    if (speakerToPerson[p.speaker] || usedTrackIds.has(p.trackId)) continue;
    speakerToPerson[p.speaker] = p.trackId;
    usedTrackIds.add(p.trackId);
  }

  const orderedSpeakers = [...new Set(speakerIntervals.flatMap((iv) => iv.speakers))];
  const orderedTracks = [...tracks].sort((a, b) => {
    const ax = a.samples.find(Boolean)?.focusX ?? 0.5;
    const bx = b.samples.find(Boolean)?.focusX ?? 0.5;
    return ax - bx;
  });
  for (let i = 0; i < orderedSpeakers.length; i++) {
    if (!speakerToPerson[orderedSpeakers[i]] && orderedTracks[i]) {
      speakerToPerson[orderedSpeakers[i]] = orderedTracks[i].id;
    }
  }

  // Build unified primary-subject timeline selecting the active speaker or highest facial activity track
  const rawSamples: AutoZoomTrackSample[] = obsTimes.map((t, i) => {
    const entries = frameTrackActivities[i] ?? [];
    const activeIv = speakerIntervals.find((iv) => t >= iv.start && t < iv.end);
    const activeSpeaker = activeIv?.speakers?.[0];
    const mappedTrackId = activeSpeaker ? speakerToPerson[activeSpeaker] : undefined;

    let chosen = mappedTrackId
      ? entries.find((e) => e.trackId === mappedTrackId)
      : undefined;

    if (!chosen && entries.length) {
      // Pick the subject with highest facial/mouth activity weighted by foreground size
      chosen = [...entries].sort(
        (a, b) =>
          (b.activity * 1.4 + (b.subject.isSkinBased ? 0.35 : 0)) * Math.sqrt(b.subject.areaRatio) -
          (a.activity * 1.4 + (a.subject.isSkinBased ? 0.35 : 0)) * Math.sqrt(a.subject.areaRatio)
      )[0];
    }

    if (!chosen && mappedTrackId) {
      const tr = tracks.find((item) => item.id === mappedTrackId);
      const fallbackSubj = tr?.samples.find(Boolean);
      if (fallbackSubj) {
        return {
          t,
          faceDetected: fallbackSubj.isSkinBased,
          focusX: fallbackSubj.focusX,
          focusY: fallbackSubj.focusY,
          headTopY: fallbackSubj.headTopY,
          faceHeight: fallbackSubj.faceHeight,
          activity: fallbackSubj.activity,
          speaker: activeSpeaker,
          trackId: mappedTrackId,
        };
      }
    }

    if (!chosen) {
      return {
        t,
        faceDetected: false,
        focusX: 0.5,
        focusY: 0.42,
        headTopY: 0.14,
        faceHeight: 0.22,
        activity: observations[i]?.frameMotion ?? 0,
        speaker: activeSpeaker,
      };
    }

    return {
      t,
      faceDetected: chosen.subject.isSkinBased,
      focusX: chosen.subject.focusX,
      focusY: chosen.subject.focusY,
      headTopY: chosen.subject.headTopY,
      faceHeight: chosen.subject.faceHeight,
      activity: chosen.activity,
      speaker: activeSpeaker,
      trackId: chosen.trackId,
    };
  });

  const trackSamples = stabilizeSamples(rawSamples);
  const rawTrackPeople = Object.fromEntries(
    tracks.map((tr) => [tr.id, buildPersonSettingsFromTrack(tr, obsTimes)])
  );
  const facesDetectedCount = trackSamples.filter((s) => s.faceDetected).length;

  return {
    trackSamples,
    rawTrackPeople,
    speakerToPerson,
    speakerIntervals,
    facesDetectedCount,
    frameObservations: observations,
  };
}

/**
 * Allows Adaptive Framing / Split Screen Speaker Focus to consume UnifiedTrackingResult directly
 * without running another video frame extraction pass.
 */
export function buildAdaptiveFramingFromUnifiedTracking(
  tracking: UnifiedTrackingResult
): AdaptiveFramingPlan | undefined {
  if (!Object.keys(tracking.rawTrackPeople).length) return undefined;
  if (!tracking.speakerIntervals.some((iv) => iv.speakers.length > 0)) return undefined;
  return {
    people: tracking.rawTrackPeople,
    speakerToPerson: tracking.speakerToPerson,
    intervals: tracking.speakerIntervals,
  };
}
