import { execFile } from 'child_process';
import { promisify } from 'util';
import type { SmartLayoutConfig, TranscriptSegment } from './types.ts';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';
const SAMPLE_W = 160;
const SAMPLE_H = 90;

export function createDefaultSmartLayout(duration: number): SmartLayoutConfig {
  return {
    // Common webcam corner; the editor lets the creator adjust this for each source.
    camera: { x: 0.68, y: 0.58, width: 0.29, height: 0.39 },
    intervals: [{ start: 0, end: Math.max(1, duration), mode: 'stacked' }],
    autoDetected: false,
  };
}

/** Suggest camera-only moments when speech continues while the non-webcam image is still. */
export async function suggestSmartLayout(
  filePath: string,
  startTime: number,
  endTime: number,
  segments: TranscriptSegment[],
  camera: SmartLayoutConfig['camera'],
): Promise<SmartLayoutConfig> {
  const duration = Math.max(1, endTime - startTime);
  const { stdout } = await execFileAsync(FFMPEG_PATH, [
    '-v', 'error', '-ss', String(startTime), '-t', String(duration), '-i', filePath,
    '-an', '-vf', `fps=1,scale=${SAMPLE_W}:${SAMPLE_H},format=gray`,
    '-f', 'rawvideo', 'pipe:1',
  ], { encoding: 'buffer', maxBuffer: 16 * 1024 * 1024 });
  const frameSize = SAMPLE_W * SAMPLE_H;
  const frameCount = Math.floor(stdout.length / frameSize);
  const cameraBounds = {
    x0: Math.floor(camera.x * SAMPLE_W), y0: Math.floor(camera.y * SAMPLE_H),
    x1: Math.ceil((camera.x + camera.width) * SAMPLE_W), y1: Math.ceil((camera.y + camera.height) * SAMPLE_H),
  };
  const still: boolean[] = [];
  for (let frame = 0; frame < frameCount; frame++) {
    if (frame === 0) { still.push(false); continue; }
    const before = frame * frameSize - frameSize;
    const after = frame * frameSize;
    let delta = 0; let count = 0;
    for (let y = 0; y < SAMPLE_H; y += 2) for (let x = 0; x < SAMPLE_W; x += 2) {
      if (x >= cameraBounds.x0 && x < cameraBounds.x1 && y >= cameraBounds.y0 && y < cameraBounds.y1) continue;
      const i = y * SAMPLE_W + x;
      delta += Math.abs(stdout[after + i] - stdout[before + i]); count++;
    }
    still.push(count > 0 && delta / count < 4.5);
  }

  const cameraOnly = still.map((isStill, i) => {
    const absolute = startTime + i;
    const speaking = segments.some((segment) => segment.start <= absolute + 0.5 && segment.end >= absolute);
    return isStill && speaking;
  });
  // Require at least two consecutive seconds to avoid reacting to a single quiet frame.
  for (let i = 0; i < cameraOnly.length; i++) {
    const left = cameraOnly[i - 1] ?? false; const right = cameraOnly[i + 1] ?? false;
    if (cameraOnly[i] && !left && !right) cameraOnly[i] = false;
  }
  const intervals: SmartLayoutConfig['intervals'] = [];
  let mode: 'stacked' | 'camera_full' = cameraOnly[0] ? 'camera_full' : 'stacked';
  let start = 0;
  for (let i = 1; i < frameCount; i++) {
    const next = cameraOnly[i] ? 'camera_full' : 'stacked';
    if (next !== mode) {
      intervals.push({ start, end: i, mode, confidence: mode === 'camera_full' ? 0.65 : 0.5 });
      start = i; mode = next;
    }
  }
  if (frameCount > 0) intervals.push({ start, end: duration, mode, confidence: mode === 'camera_full' ? 0.65 : 0.5 });
  if (!intervals.length) intervals.push({ start: 0, end: duration, mode: 'stacked' });
  return { camera, intervals, autoDetected: true };
}
