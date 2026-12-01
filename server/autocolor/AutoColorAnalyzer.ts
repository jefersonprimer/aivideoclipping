import { execFile } from 'child_process';
import fs from 'fs';
import { promisify } from 'util';
import { scanVideoVisualStream } from '../core/SceneDetectionService.ts';
import type {
  AutoColorAnalysisCache,
  AutoColorFrameDiagnostics,
  AutoColorIssueTag,
  AutoColorMode,
  AutoColorProgressEvent,
  AutoColorSegment,
  Clip,
} from '../types.ts';
import {
  averageFrameMetrics,
  computeSuggestedAdjustmentsFromMetrics,
  smoothSegmentSequence,
} from './AutoColorSelectionService.ts';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

export class AutoColorCancelledError extends Error {
  constructor(message = 'Análise de Auto Color Correction cancelada pelo usuário.') {
    super(message);
    this.name = 'AutoColorCancelledError';
  }
}

interface ActiveAutoColorTask {
  controller: AbortController;
}

const activeTasks = new Map<string, ActiveAutoColorTask>();
const progressListeners = new Map<string, Set<(ev: AutoColorProgressEvent) => void>>();

export function subscribeAutoColorProgress(
  clipId: string,
  listener: (ev: AutoColorProgressEvent) => void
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

export function emitAutoColorProgress(event: AutoColorProgressEvent): void {
  const listeners = progressListeners.get(event.clipId);
  if (!listeners) return;
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // Ignore failing SSE listener
    }
  }
}

export function registerAutoColorTask(clipId: string): AbortController {
  const prev = activeTasks.get(clipId);
  if (prev) {
    prev.controller.abort();
  }
  const controller = new AbortController();
  activeTasks.set(clipId, { controller });
  return controller;
}

export function finishAutoColorTask(clipId: string, controller: AbortController): void {
  const current = activeTasks.get(clipId);
  if (current?.controller === controller) {
    activeTasks.delete(clipId);
  }
}

export function cancelAutoColorTask(clipId: string): boolean {
  const current = activeTasks.get(clipId);
  if (!current) return false;
  current.controller.abort();
  activeTasks.delete(clipId);
  return true;
}

export function isAutoColorProcessing(clipId: string): boolean {
  return activeTasks.has(clipId);
}

export function throwIfAutoColorAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new AutoColorCancelledError();
  }
}

/**
 * Classifies frame issues based on luminance percentiles, saturation, color cast, and clipping.
 */
export function classifyFrameIssues(
  m: Omit<AutoColorFrameDiagnostics, 'timeSec' | 'issues'>
): AutoColorIssueTag[] {
  const issues: AutoColorIssueTag[] = [];
  if (m.meanLuma < 86) issues.push('underexposed');
  if (m.meanLuma > 175) issues.push('overexposed');
  if (m.contrastSpread < 105) issues.push('low_contrast');
  if (m.contrastSpread > 225 && (m.shadowClipRatio > 0.1 || m.highlightClipRatio > 0.1)) {
    issues.push('high_contrast');
  }
  if (m.meanSaturation < 0.2) issues.push('desaturated');
  if (m.meanSaturation > 0.56) issues.push('oversaturated');
  if (m.warmCoolBias > 0.065) issues.push('warm_cast');
  if (m.warmCoolBias < -0.065) issues.push('cool_cast');
  if (Math.abs(m.greenMagentaBias) > 0.055) issues.push('tint_cast');
  if (m.shadowClipRatio > 0.12 || m.p5Luma < 18) issues.push('crushed_shadows');
  if (m.highlightClipRatio > 0.08 || m.p95Luma > 240) issues.push('blown_highlights');
  if (
    !issues.includes('underexposed') &&
    !issues.includes('overexposed') &&
    (m.shadowClipRatio > 0.08 && m.highlightClipRatio > 0.06)
  ) {
    issues.push('tonal_imbalance');
  }
  return issues.length ? issues : ['balanced'];
}

/**
 * Analyzes a raw RGB24 frame buffer and returns photometric + colorimetric diagnostics.
 */
export function analyzeRgbFrameBuffer(
  buf: Buffer,
  width: number,
  height: number,
  timeSec: number
): AutoColorFrameDiagnostics {
  const totalPixels = Math.max(1, Math.min(width * height, Math.floor(buf.length / 3)));
  const lumaHist = new Uint32Array(256);

  let lumaSum = 0;
  let satSum = 0;
  let neutralWeightSum = 0;
  let neutralRbDiffSum = 0;
  let neutralGmDiffSum = 0;
  let allRbDiffSum = 0;
  let allGmDiffSum = 0;
  let shadowClip = 0;
  let highlightClip = 0;
  let skinCount = 0;

  for (let i = 0; i < totalPixels; i++) {
    const offset = i * 3;
    const r = buf[offset];
    const g = buf[offset + 1];
    const b = buf[offset + 2];

    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const yInt = Math.max(0, Math.min(255, Math.round(y)));
    lumaHist[yInt]++;
    lumaSum += y;

    if (y <= 16) shadowClip++;
    if (y >= 238) highlightClip++;

    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
    satSum += sat;

    const rbDiff = (r - b) / 255;
    const gmDiff = ((r + b) * 0.5 - g) / 255; // >0 magenta, <0 green
    allRbDiffSum += rbDiff;
    allGmDiffSum += gmDiff;

    // Gray-world / trimmed midtone sampling reduces false WB cast on vibrant game HUDs or black bars
    if (y >= 28 && y <= 232 && sat <= 0.48) {
      neutralWeightSum++;
      neutralRbDiffSum += rbDiff;
      neutralGmDiffSum += gmDiff;
    }

    // YCbCr skin-tone detection (BT.601)
    const y601 = 0.299 * r + 0.587 * g + 0.114 * b;
    if (y601 > 45 && y601 < 238) {
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
      if (cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173) {
        skinCount++;
      }
    }
  }

  // Compute 5th and 95th percentile luminance
  const p5Target = totalPixels * 0.05;
  const p95Target = totalPixels * 0.95;
  let accum = 0;
  let p5Luma = 0;
  let p95Luma = 255;
  let foundP5 = false;
  for (let v = 0; v < 256; v++) {
    accum += lumaHist[v];
    if (!foundP5 && accum >= p5Target) {
      p5Luma = v;
      foundP5 = true;
    }
    if (accum >= p95Target) {
      p95Luma = v;
      break;
    }
  }

  const meanLuma = lumaSum / totalPixels;
  const contrastSpread = Math.max(0, p95Luma - p5Luma);
  const meanSaturation = satSum / totalPixels;
  const warmCoolBias =
    neutralWeightSum >= totalPixels * 0.1
      ? neutralRbDiffSum / neutralWeightSum
      : allRbDiffSum / totalPixels;
  const greenMagentaBias =
    neutralWeightSum >= totalPixels * 0.1
      ? neutralGmDiffSum / neutralWeightSum
      : allGmDiffSum / totalPixels;
  const shadowClipRatio = shadowClip / totalPixels;
  const highlightClipRatio = highlightClip / totalPixels;
  const skinToneRatio = skinCount / totalPixels;

  const base = {
    meanLuma: Number(meanLuma.toFixed(1)),
    contrastSpread: Number(contrastSpread.toFixed(1)),
    p5Luma,
    p95Luma,
    meanSaturation: Number(meanSaturation.toFixed(3)),
    warmCoolBias: Number(warmCoolBias.toFixed(3)),
    greenMagentaBias: Number(greenMagentaBias.toFixed(3)),
    shadowClipRatio: Number(shadowClipRatio.toFixed(3)),
    highlightClipRatio: Number(highlightClipRatio.toFixed(3)),
    skinToneRatio: Number(skinToneRatio.toFixed(3)),
  };

  return {
    timeSec: Number(timeSec.toFixed(2)),
    ...base,
    issues: classifyFrameIssues(base),
  };
}

async function sampleRgbFrameAtTimestamp(
  mediaPath: string,
  absSec: number,
  signal?: AbortSignal
): Promise<Buffer | null> {
  throwIfAutoColorAborted(signal);
  const w = 160;
  const h = 90;
  try {
    const { stdout } = await execFileAsync(
      FFMPEG_PATH,
      [
        '-v',
        'error',
        '-ss',
        Math.max(0, absSec).toFixed(2),
        '-i',
        mediaPath,
        '-frames:v',
        '1',
        '-vf',
        `scale=${w}:${h}:flags=bilinear`,
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgb24',
        'pipe:1',
      ],
      {
        encoding: 'buffer',
        maxBuffer: 2 * 1024 * 1024,
        signal,
      }
    );
    if (!Buffer.isBuffer(stdout) || stdout.length < w * h * 3) {
      return null;
    }
    return stdout;
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError' || signal?.aborted) {
      throw new AutoColorCancelledError();
    }
    return null;
  }
}

export interface AnalyzeClipColorParams {
  clip: Clip;
  mediaPath: string;
  mode?: AutoColorMode;
  smartScene?: boolean;
  signal?: AbortSignal;
  onProgress?: (stage: AutoColorProgressEvent['stage'], pct: number, message: string) => void;
}

export async function analyzeClipForAutoColor(
  params: AnalyzeClipColorParams
): Promise<AutoColorAnalysisCache> {
  const { clip, mediaPath, mode = 'auto', smartScene = false, signal, onProgress } = params;
  const durationSec = Math.max(0.5, clip.endTime - clip.startTime);

  throwIfAutoColorAborted(signal);
  onProgress?.('sampling_frames', 14, 'Mapeando cenas e selecionando frames representativos...');

  // Collect scene boundaries via SceneDetectionService when video exists
  let sceneCutRelTimes: number[] = [];
  if (fs.existsSync(mediaPath)) {
    try {
      const visualScan = await scanVideoVisualStream(
        mediaPath,
        clip.startTime,
        durationSec
      );
      sceneCutRelTimes = visualScan.samples
        .filter((s) => s.sceneCutScore >= 32)
        .map((s) => s.t)
        .filter((t) => t > 0.6 && t < durationSec - 0.6);
    } catch {
      // Fall back to uniform multi-frame sampling if visual scan fails
    }
  }

  throwIfAutoColorAborted(signal);

  // Choose smart sample timestamps across the clip (never just the first frame!)
  const sampleCount = Math.max(5, Math.min(12, Math.round(durationSec / 3.5) + 3));
  const rawTimestamps = new Set<number>();
  for (let i = 0; i < sampleCount; i++) {
    const frac = (i + 0.35) / sampleCount;
    rawTimestamps.add(Number(Math.min(durationSec - 0.15, Math.max(0.1, frac * durationSec)).toFixed(2)));
  }
  for (const cut of sceneCutRelTimes.slice(0, 6)) {
    rawTimestamps.add(Number(Math.max(0.1, cut - 0.25).toFixed(2)));
    rawTimestamps.add(Number(Math.min(durationSec - 0.15, cut + 0.35).toFixed(2)));
  }
  const sampleTimestamps = [...rawTimestamps].sort((a, b) => a - b).slice(0, 14);

  const sampleFrames: AutoColorFrameDiagnostics[] = [];
  if (fs.existsSync(mediaPath)) {
    for (let i = 0; i < sampleTimestamps.length; i++) {
      throwIfAutoColorAborted(signal);
      const relSec = sampleTimestamps[i];
      const absSec = clip.startTime + relSec;
      const buf = await sampleRgbFrameAtTimestamp(mediaPath, absSec, signal);
      if (buf) {
        sampleFrames.push(analyzeRgbFrameBuffer(buf, 160, 90, relSec));
      }
      const pct = 20 + Math.round(((i + 1) / Math.max(1, sampleTimestamps.length)) * 45);
      onProgress?.(
        'analyzing_color',
        pct,
        `Analisando iluminação, contraste e tons de pele (${i + 1}/${sampleTimestamps.length})...`
      );
    }
  }

  throwIfAutoColorAborted(signal);
  onProgress?.('smoothing_scenes', 76, 'Calculando correções naturais e suavizando cenas...');

  const globalMetrics = averageFrameMetrics(sampleFrames);
  const suggestedAdjustments = computeSuggestedAdjustmentsFromMetrics(globalMetrics, mode);

  // Determine scene segments based on scene cuts or significant lighting shifts
  const boundaries = new Set<number>([0, Number(durationSec.toFixed(2))]);
  for (const cut of sceneCutRelTimes) {
    boundaries.add(Number(cut.toFixed(2)));
  }

  let lightingShiftCount = 0;
  for (let i = 1; i < sampleFrames.length; i++) {
    const prev = sampleFrames[i - 1];
    const cur = sampleFrames[i];
    const lumaDelta = Math.abs(cur.meanLuma - prev.meanLuma);
    const castDelta = Math.abs(cur.warmCoolBias - prev.warmCoolBias);
    if (lumaDelta >= 18 || castDelta >= 0.085) {
      lightingShiftCount++;
      const mid = Number(((prev.timeSec + cur.timeSec) / 2).toFixed(2));
      if (mid > 0.8 && mid < durationSec - 0.8) {
        boundaries.add(mid);
      }
    }
  }

  // Filter boundaries so segments are at least 1.6s long
  const sortedBounds = [...boundaries].sort((a, b) => a - b);
  const cleanBounds: number[] = [0];
  for (let i = 1; i < sortedBounds.length - 1; i++) {
    const prevB = cleanBounds[cleanBounds.length - 1];
    if (sortedBounds[i] - prevB >= 1.6 && durationSec - sortedBounds[i] >= 1.4) {
      cleanBounds.push(sortedBounds[i]);
    }
  }
  cleanBounds.push(Number(durationSec.toFixed(2)));

  // If smartScene is desired and clip >= 5s with no detected cuts, create 3 uniform temporal scenes for visual inspection
  if (smartScene && cleanBounds.length === 2 && durationSec >= 6) {
    const t1 = Number((durationSec / 3).toFixed(2));
    const t2 = Number(((durationSec * 2) / 3).toFixed(2));
    cleanBounds.splice(1, 0, t1, t2);
  }

  const rawSegments: AutoColorSegment[] = [];
  for (let i = 0; i < cleanBounds.length - 1; i++) {
    const s = cleanBounds[i];
    const e = cleanBounds[i + 1];
    const framesInSeg = sampleFrames.filter((f) => f.timeSec >= s - 0.3 && f.timeSec <= e + 0.3);
    const segMetrics = framesInSeg.length > 0 ? averageFrameMetrics(framesInSeg) : globalMetrics;
    const segAdj = computeSuggestedAdjustmentsFromMetrics(segMetrics, mode);
    const labelPrefix = `Cena ${i + 1}`;
    const tag =
      segMetrics.issues[0] === 'underexposed'
        ? ' · Escura'
        : segMetrics.issues[0] === 'overexposed'
          ? ' · Superexposta'
          : segMetrics.issues[0] === 'warm_cast'
            ? ' · Quente'
            : segMetrics.issues[0] === 'cool_cast'
              ? ' · Fria'
              : segMetrics.issues[0] === 'low_contrast'
                ? ' · Baixo contraste'
                : ' · Equilibrada';
    rawSegments.push({
      id: `cseg_${i + 1}`,
      startSec: s,
      endSec: e,
      label: cleanBounds.length === 2 ? 'Clipe completo' : `${labelPrefix}${tag}`,
      mode,
      adjustments: segAdj,
      issues: segMetrics.issues,
      skinToneRatio: segMetrics.skinToneRatio,
      enabled: true,
    });
  }

  const suggestedSegments = smoothSegmentSequence(rawSegments, suggestedAdjustments);

  onProgress?.('completed', 96, 'Análise cromática concluída.');

  return {
    clipStart: clip.startTime,
    clipEnd: clip.endTime,
    analyzedAt: new Date().toISOString(),
    frameCount: sampleFrames.length,
    lightingShiftCount,
    skinToneDetected: globalMetrics.skinToneRatio > 0.06,
    summaryIssues: globalMetrics.issues,
    globalMetrics,
    sampleFrames,
    suggestedAdjustments,
    suggestedSegments,
  };
}
