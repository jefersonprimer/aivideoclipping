import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';
const MODEL_INPUT_SIZE = 256;

export interface NeuralDetectedFace {
  xmin: number;
  ymin: number;
  xmax: number;
  ymax: number;
  cx: number;
  cy: number;
  width: number;
  height: number;
  score: number;
  eyeLineY?: number;
}

export interface NeuralFrameDetection {
  t: number;
  faces: NeuralDetectedFace[];
}

interface HumanInstanceLike {
  tf: {
    tensor3d: (
      values: Uint8Array,
      shape: [number, number, number],
      dtype: 'int32' | 'float32'
    ) => { dispose: () => void };
  };
  load: () => Promise<void>;
  detect: (input: unknown) => Promise<{
    face?: Array<{
      score?: number;
      boxScore?: number;
      boxRaw?: [number, number, number, number];
      annotations?: Record<string, Array<[number, number, number?]>>;
    }>;
  }>;
}

let humanPromise: Promise<HumanInstanceLike> | null = null;
let detectQueue: Promise<unknown> = Promise.resolve();
let fetchPatched = false;

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

function ensureLocalModelFetch(): void {
  if (fetchPatched) return;
  fetchPatched = true;
  if (typeof (globalThis as Record<string, unknown>).WorkerGlobalScope === 'undefined') {
    (globalThis as Record<string, unknown>).WorkerGlobalScope = function WorkerGlobalScope() {};
  }
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (urlStr.startsWith('file://')) {
      const fileBuf = await fs.promises.readFile(new URL(urlStr));
      return new Response(fileBuf, { status: 200 });
    }
    return origFetch(input, init);
  };
}

async function getHumanDetector(): Promise<HumanInstanceLike> {
  if (humanPromise) return humanPromise;
  humanPromise = (async () => {
    ensureLocalModelFetch();
    const humanDistPath = path.resolve(
      process.cwd(),
      'node_modules/@vladmandic/human/dist/human.esm.js'
    );
    const modelsDir =
      pathToFileURL(
        path.resolve(process.cwd(), 'node_modules/@vladmandic/human/models')
      ).href + '/';
    const mod = (await import(pathToFileURL(humanDistPath).href)) as {
      Human: new (config: Record<string, unknown>) => HumanInstanceLike;
    };
    const instance = new mod.Human({
      modelBasePath: modelsDir,
      backend: 'cpu',
      async: true,
      debug: false,
      warmup: 'none',
      cacheSensitivity: 0,
      face: {
        enabled: true,
        detector: {
          enabled: true,
          modelPath: 'blazeface.json',
          maxDetected: 6,
          minConfidence: 0.42,
          iouThreshold: 0.3,
          rotation: false,
          return: false,
        },
        mesh: { enabled: false },
        iris: { enabled: false },
        description: { enabled: false },
        emotion: { enabled: false },
        antispoof: { enabled: false },
        liveness: { enabled: false },
      },
      body: { enabled: false },
      hand: { enabled: false },
      object: { enabled: false },
      gesture: { enabled: false },
      segmentation: { enabled: false },
    });
    await instance.load();
    return instance;
  })().catch((err) => {
    humanPromise = null;
    throw err;
  });
  return humanPromise;
}

async function extractSquarePaddedRgbFrame(
  mediaPath: string,
  timestampSec: number
): Promise<Buffer | null> {
  const safeT = Math.max(0, Number(timestampSec.toFixed(3)));
  const vf = `scale=${MODEL_INPUT_SIZE}:${MODEL_INPUT_SIZE}:force_original_aspect_ratio=decrease,pad=${MODEL_INPUT_SIZE}:${MODEL_INPUT_SIZE}:(ow-iw)/2:(oh-ih)/2:black,format=rgb24`;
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
    vf,
    '-f',
    'rawvideo',
    '-',
  ];
  try {
    const { stdout } = await execFileAsync(FFMPEG_PATH, args, {
      encoding: 'buffer',
      maxBuffer: MODEL_INPUT_SIZE * MODEL_INPUT_SIZE * 4,
    });
    const expected = MODEL_INPUT_SIZE * MODEL_INPUT_SIZE * 3;
    if (!Buffer.isBuffer(stdout) || stdout.length < expected) return null;
    return stdout.subarray(0, expected);
  } catch {
    return null;
  }
}

function unpadPoint(
  normX: number,
  normY: number,
  srcAspect: number
): { x: number; y: number } {
  if (srcAspect >= 1) {
    const contentH = 1 / srcAspect;
    const padY = (1 - contentH) / 2;
    return {
      x: clamp01(normX),
      y: clamp01((normY - padY) / contentH),
    };
  }
  const contentW = srcAspect;
  const padX = (1 - contentW) / 2;
  return {
    x: clamp01((normX - padX) / contentW),
    y: clamp01(normY),
  };
}

function unpadFaceBox(
  boxRaw: [number, number, number, number],
  score: number,
  srcAspect: number,
  annotations?: Record<string, Array<[number, number, number?]>>
): NeuralDetectedFace | null {
  const [bx, by, bw, bh] = boxRaw;
  const tl = unpadPoint(bx, by, srcAspect);
  const br = unpadPoint(bx + bw, by + bh, srcAspect);
  const w = br.x - tl.x;
  const h = br.y - tl.y;
  if (w < 0.03 || h < 0.04) return null;

  let cx = (tl.x + br.x) * 0.5;
  let cy = (tl.y + br.y) * 0.5;
  let eyeLineY: number | undefined;

  const leftEye = annotations?.leftEye?.[0];
  const rightEye = annotations?.rightEye?.[0];
  const nose = annotations?.nose?.[0];
  if (leftEye && rightEye) {
    const lPt = unpadPoint(leftEye[0] / MODEL_INPUT_SIZE, leftEye[1] / MODEL_INPUT_SIZE, srcAspect);
    const rPt = unpadPoint(rightEye[0] / MODEL_INPUT_SIZE, rightEye[1] / MODEL_INPUT_SIZE, srcAspect);
    eyeLineY = (lPt.y + rPt.y) * 0.5;
    if (nose) {
      const nPt = unpadPoint(nose[0] / MODEL_INPUT_SIZE, nose[1] / MODEL_INPUT_SIZE, srcAspect);
      // Anchor slightly above nose / below eyes for natural head framing
      cx = cx * 0.45 + nPt.x * 0.55;
      cy = eyeLineY * 0.52 + nPt.y * 0.48;
    } else {
      cy = Math.min(br.y, eyeLineY + h * 0.14);
    }
  }

  if (cx < 0.02 || cx > 0.98 || cy < 0.02 || cy > 0.98) return null;

  return {
    xmin: Number(tl.x.toFixed(4)),
    ymin: Number(tl.y.toFixed(4)),
    xmax: Number(br.x.toFixed(4)),
    ymax: Number(br.y.toFixed(4)),
    cx: Number(cx.toFixed(4)),
    cy: Number(cy.toFixed(4)),
    width: Number(w.toFixed(4)),
    height: Number(h.toFixed(4)),
    score: Number(score.toFixed(3)),
    ...(typeof eyeLineY === 'number' ? { eyeLineY: Number(eyeLineY.toFixed(4)) } : {}),
  };
}

async function extractSquarePaddedRgbRegionFrame(
  mediaPath: string,
  timestampSec: number,
  region: { x: number; y: number; width: number; height: number }
): Promise<Buffer | null> {
  const safeT = Math.max(0, Number(timestampSec.toFixed(3)));
  const rx = clamp01(region.x);
  const ry = clamp01(region.y);
  const rw = Math.max(0.08, Math.min(1 - rx, region.width));
  const rh = Math.max(0.08, Math.min(1 - ry, region.height));
  const vf = `crop=iw*${rw.toFixed(4)}:ih*${rh.toFixed(4)}:iw*${rx.toFixed(4)}:ih*${ry.toFixed(4)},scale=${MODEL_INPUT_SIZE}:${MODEL_INPUT_SIZE}:force_original_aspect_ratio=decrease,pad=${MODEL_INPUT_SIZE}:${MODEL_INPUT_SIZE}:(ow-iw)/2:(oh-ih)/2:black,format=rgb24`;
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
    vf,
    '-f',
    'rawvideo',
    '-',
  ];
  try {
    const { stdout } = await execFileAsync(FFMPEG_PATH, args, {
      encoding: 'buffer',
      maxBuffer: MODEL_INPUT_SIZE * MODEL_INPUT_SIZE * 4,
    });
    const expected = MODEL_INPUT_SIZE * MODEL_INPUT_SIZE * 3;
    if (!Buffer.isBuffer(stdout) || stdout.length < expected) return null;
    return stdout.subarray(0, expected);
  } catch {
    return null;
  }
}

/**
 * Runs local BlazeFace neural face detection on sampled video timestamps.
 * Distinguishes true human faces (with eyes/nose/mouth geometry) from hands, sofas, lamps, and backgrounds.
 */
export async function detectNeuralFacesOnVideoFrames(params: {
  mediaPath: string;
  timestamps: number[];
  srcWidth?: number;
  srcHeight?: number;
}): Promise<NeuralFrameDetection[]> {
  const { mediaPath, timestamps, srcWidth = 1920, srcHeight = 1080 } = params;
  if (!timestamps.length) return [];
  const srcAspect = Math.max(0.25, Math.min(4, (srcWidth || 1920) / Math.max(1, srcHeight || 1080)));

  // Extract RGB frames concurrently via FFmpeg before running TFJS inference sequentially.
  const extracted = await Promise.all(
    timestamps.map(async (t) => ({
      t,
      rgb: await extractSquarePaddedRgbFrame(mediaPath, t),
    }))
  );

  const validFrames = extracted.filter((e): e is { t: number; rgb: Buffer } => Boolean(e.rgb));
  if (!validFrames.length) return [];

  const runTask = async (): Promise<NeuralFrameDetection[]> => {
    const human = await getHumanDetector();
    const out: NeuralFrameDetection[] = [];

    for (const item of validFrames) {
      const tensor = human.tf.tensor3d(
        new Uint8Array(item.rgb),
        [MODEL_INPUT_SIZE, MODEL_INPUT_SIZE, 3],
        'int32'
      );
      try {
        const res = await human.detect(tensor);
        const faces: NeuralDetectedFace[] = [];
        for (const f of res.face ?? []) {
          const score = f.score ?? f.boxScore ?? 0;
          if (!f.boxRaw || score < 0.42) continue;
          const mapped = unpadFaceBox(f.boxRaw, score, srcAspect, f.annotations);
          if (mapped) faces.push(mapped);
        }
        out.push({ t: item.t, faces });
      } finally {
        tensor.dispose();
      }
    }

    return out;
  };

  const chained = detectQueue.then(runTask, runTask);
  detectQueue = chained.catch(() => undefined);
  return chained;
}

/**
 * Runs zoomed-in BlazeFace detection strictly inside a candidate corner/inset PIP region
 * so small 1-2 host faces inside a screenshare overlay are resolved cleanly and mapped back to [0..1] full frame.
 */
export async function detectNeuralFacesInRegionOnVideoFrames(params: {
  mediaPath: string;
  timestamps: number[];
  region: { x: number; y: number; width: number; height: number };
  srcWidth?: number;
  srcHeight?: number;
}): Promise<NeuralFrameDetection[]> {
  const { mediaPath, timestamps, region, srcWidth = 1920, srcHeight = 1080 } = params;
  if (!timestamps.length) return [];

  const rx = clamp01(region.x);
  const ry = clamp01(region.y);
  const rw = Math.max(0.08, Math.min(1 - rx, region.width));
  const rh = Math.max(0.08, Math.min(1 - ry, region.height));
  const cropAspect = Math.max(
    0.25,
    Math.min(4, (rw * Math.max(1, srcWidth || 1920)) / Math.max(1, rh * Math.max(1, srcHeight || 1080)))
  );

  const extracted = await Promise.all(
    timestamps.map(async (t) => ({
      t,
      rgb: await extractSquarePaddedRgbRegionFrame(mediaPath, t, { x: rx, y: ry, width: rw, height: rh }),
    }))
  );

  const validFrames = extracted.filter((e): e is { t: number; rgb: Buffer } => Boolean(e.rgb));
  if (!validFrames.length) return [];

  const runTask = async (): Promise<NeuralFrameDetection[]> => {
    const human = await getHumanDetector();
    const out: NeuralFrameDetection[] = [];

    for (const item of validFrames) {
      const tensor = human.tf.tensor3d(
        new Uint8Array(item.rgb),
        [MODEL_INPUT_SIZE, MODEL_INPUT_SIZE, 3],
        'int32'
      );
      try {
        const res = await human.detect(tensor);
        const faces: NeuralDetectedFace[] = [];
        for (const f of res.face ?? []) {
          const score = f.score ?? f.boxScore ?? 0;
          if (!f.boxRaw || score < 0.42) continue;
          const local = unpadFaceBox(f.boxRaw, score, cropAspect, f.annotations);
          if (!local) continue;
          faces.push({
            xmin: Number((rx + local.xmin * rw).toFixed(4)),
            ymin: Number((ry + local.ymin * rh).toFixed(4)),
            xmax: Number((rx + local.xmax * rw).toFixed(4)),
            ymax: Number((ry + local.ymax * rh).toFixed(4)),
            cx: Number((rx + local.cx * rw).toFixed(4)),
            cy: Number((ry + local.cy * rh).toFixed(4)),
            width: Number((local.width * rw).toFixed(4)),
            height: Number((local.height * rh).toFixed(4)),
            score: local.score,
            ...(typeof local.eyeLineY === 'number'
              ? { eyeLineY: Number((ry + local.eyeLineY * rh).toFixed(4)) }
              : {}),
          });
        }
        out.push({ t: item.t, faces });
      } finally {
        tensor.dispose();
      }
    }

    return out;
  };

  const chained = detectQueue.then(runTask, runTask);
  detectQueue = chained.catch(() => undefined);
  return chained;
}
