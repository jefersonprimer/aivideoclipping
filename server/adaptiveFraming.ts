import { execFile } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import { localVisionProvider } from './providers.ts';
import type { SplitPersonSettings, TranscriptSegment } from './types.ts';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

export interface AdaptiveSpeakerInterval {
  start: number;
  end: number;
  speakers: string[];
}

export interface AdaptiveFramingPlan {
  people: Record<string, SplitPersonSettings>;
  speakerToPerson: Record<string, string>;
  intervals: AdaptiveSpeakerInterval[];
}

interface FaceSample {
  x: number;
  y: number;
  faceHeight: number;
  activity: number;
}

interface FaceTrack {
  id: string;
  last: FaceSample;
  lastSeen: number;
  samples: Array<FaceSample | null>;
}

function speakerIds(segment: TranscriptSegment): string[] {
  return [...new Set([...(segment.speakers ?? []), ...(segment.speaker ? [segment.speaker] : [])])];
}

export function buildAdaptiveSpeakerIntervals(
  segments: TranscriptSegment[],
  clipStart: number,
  clipEnd: number
): AdaptiveSpeakerInterval[] {
  const duration = Math.max(0, clipEnd - clipStart);
  const relevant = segments
    .map((segment) => ({
      start: Math.max(0, segment.start - clipStart),
      end: Math.min(duration, segment.end - clipStart),
      speakers: speakerIds(segment),
    }))
    .filter((segment) => segment.end > segment.start && segment.speakers.length > 0);
  const boundaries = [...new Set([0, duration, ...relevant.flatMap((s) => [s.start, s.end])])].sort((a, b) => a - b);
  const intervals: AdaptiveSpeakerInterval[] = [];

  for (let index = 0; index < boundaries.length - 1; index++) {
    const start = boundaries[index];
    const end = boundaries[index + 1];
    if (end - start < 0.04) continue;
    const midpoint = (start + end) / 2;
    const active = [...new Set(relevant
      .filter((segment) => midpoint >= segment.start && midpoint < segment.end)
      .flatMap((segment) => segment.speakers))];
    const previous = intervals[intervals.length - 1];
    if (previous && previous.speakers.join('\0') === active.join('\0')) previous.end = end;
    else intervals.push({ start, end, speakers: active });
  }

  // Hold the current composition across short pauses to prevent rapid reframing.
  for (let index = 0; index < intervals.length; index++) {
    const interval = intervals[index];
    if (interval.speakers.length || interval.end - interval.start > 0.55) continue;
    const previous = intervals[index - 1];
    const next = intervals[index + 1];
    interval.speakers = previous?.speakers.length ? [...previous.speakers] : next?.speakers ?? [];
  }
  const compact: AdaptiveSpeakerInterval[] = [];
  for (const interval of intervals) {
    const previous = compact[compact.length - 1];
    if (previous && previous.speakers.join('\0') === interval.speakers.join('\0')) previous.end = interval.end;
    else compact.push({ ...interval });
  }
  return compact;
}

export function buildIntervalsFromSpeakerTurns(
  turns: Array<{ start: number; end: number; speaker: string }>,
  clipStart: number,
  clipEnd: number
): AdaptiveSpeakerInterval[] {
  const duration = Math.max(0, clipEnd - clipStart);
  const relevant = turns.map((turn) => ({
    start: Math.max(0, turn.start - clipStart),
    end: Math.min(duration, turn.end - clipStart),
    speaker: turn.speaker,
  })).filter((turn) => turn.end > turn.start);
  const boundaries = [...new Set([0, duration, ...relevant.flatMap((turn) => [turn.start, turn.end])])].sort((a, b) => a - b);
  const intervals: AdaptiveSpeakerInterval[] = [];
  for (let index = 0; index < boundaries.length - 1; index++) {
    const start = boundaries[index];
    const end = boundaries[index + 1];
    if (end - start < 0.04) continue;
    const midpoint = (start + end) / 2;
    const speakers = [...new Set(relevant.filter((turn) => midpoint >= turn.start && midpoint < turn.end).map((turn) => turn.speaker))];
    const previous = intervals[intervals.length - 1];
    if (previous && previous.speakers.join('\0') === speakers.join('\0')) previous.end = end;
    else intervals.push({ start, end, speakers });
  }
  for (let index = 0; index < intervals.length; index++) {
    const interval = intervals[index];
    if (interval.speakers.length || interval.end - interval.start > 0.55) continue;
    const previous = intervals[index - 1];
    const next = intervals[index + 1];
    interval.speakers = previous?.speakers.length ? [...previous.speakers] : next?.speakers ?? [];
  }
  const compact: AdaptiveSpeakerInterval[] = [];
  for (const interval of intervals) {
    const previous = compact[compact.length - 1];
    if (previous && previous.speakers.join('\0') === interval.speakers.join('\0')) previous.end = interval.end;
    else compact.push({ ...interval });
  }
  return compact;
}

function makeTrackKeyframes(track: FaceTrack, times: number[]): SplitPersonSettings {
  const valid = track.samples
    .map((sample, index) => sample ? { ...sample, t: times[index] } : null)
    .filter((sample): sample is FaceSample & { t: number } => sample !== null);
  if (!valid.length) {
    return { offsetX: 0, offsetY: 0, zoom: 1, keyframes: [{ t: 0, x: 0.5, y: 0.5, faceHeight: 0.24 }] };
  }

  const rawKeyframes = times.map((t, index) => {
    const exact = track.samples[index];
    if (exact) return { t, x: exact.x, y: exact.y, faceHeight: exact.faceHeight };
    const before = valid.filter((sample) => sample.t < t).at(-1);
    const after = valid.find((sample) => sample.t > t);
    if (before && after) {
      const ratio = (t - before.t) / Math.max(0.001, after.t - before.t);
      return {
        t,
        x: before.x + (after.x - before.x) * ratio,
        y: before.y + (after.y - before.y) * ratio,
        faceHeight: before.faceHeight + (after.faceHeight - before.faceHeight) * ratio,
      };
    }
    const nearest = before ?? after ?? valid[0];
    return { t, x: nearest.x, y: nearest.y, faceHeight: nearest.faceHeight };
  });

  const alpha = 0.42;
  const forward = rawKeyframes.map((keyframe) => ({ ...keyframe }));
  for (let index = 1; index < forward.length; index++) {
    const previous = forward[index - 1];
    if (Math.abs(forward[index].x - previous.x) < 0.008) forward[index].x = previous.x;
    else forward[index].x = previous.x * (1 - alpha) + forward[index].x * alpha;
    if (Math.abs(forward[index].y - previous.y) < 0.008) forward[index].y = previous.y;
    else forward[index].y = previous.y * (1 - alpha) + forward[index].y * alpha;
    forward[index].faceHeight = previous.faceHeight * (1 - alpha) + forward[index].faceHeight * alpha;
  }
  const keyframes = forward.map((keyframe) => ({ ...keyframe }));
  for (let index = keyframes.length - 2; index >= 0; index--) {
    keyframes[index].x = keyframes[index].x * alpha + keyframes[index + 1].x * (1 - alpha);
    keyframes[index].y = keyframes[index].y * alpha + keyframes[index + 1].y * (1 - alpha);
    keyframes[index].faceHeight = keyframes[index].faceHeight * alpha + keyframes[index + 1].faceHeight * (1 - alpha);
  }

  return { offsetX: 0, offsetY: 0, zoom: 1, keyframes };
}

function assignSpeakersToFaces(
  tracks: FaceTrack[],
  detections: Array<Array<{ trackId: string; activity: number }>>,
  times: number[],
  intervals: AdaptiveSpeakerInterval[]
): Record<string, string> {
  const votes = new Map<string, Map<string, number>>();
  const addVote = (speaker: string, face: { trackId: string; activity: number }) => {
    const speakerVotes = votes.get(speaker) ?? new Map<string, number>();
    speakerVotes.set(face.trackId, (speakerVotes.get(face.trackId) ?? 0) + face.activity);
    votes.set(speaker, speakerVotes);
  };

  // Learn identities from unambiguous solo speech first.
  for (let i = 0; i < times.length; i++) {
    const active = intervals.find((interval) => times[i] >= interval.start && times[i] < interval.end)?.speakers ?? [];
    if (active.length !== 1) continue;
    const ranked = detections[i].filter((face) => face.activity >= 0.015).sort((a, b) => b.activity - a.activity);
    if (!ranked.length) continue;
    addVote(active[0], ranked[0]);
  }

  const result: Record<string, string> = {};
  const usedFaces = new Set<string>();
  const assignTopVotes = () => {
    const pairs = [...votes.entries()].flatMap(([speaker, faceVotes]) =>
      [...faceVotes.entries()].map(([trackId, score]) => ({ speaker, trackId, score }))
    ).sort((a, b) => b.score - a.score);
    for (const pair of pairs) {
      if (result[pair.speaker] || usedFaces.has(pair.trackId)) continue;
      result[pair.speaker] = pair.trackId;
      usedFaces.add(pair.trackId);
    }
  };
  assignTopVotes();

  // Use the solo-speaker map during overlap; infer only speakers without a known face.
  for (let i = 0; i < times.length; i++) {
    const active = intervals.find((interval) => times[i] >= interval.start && times[i] < interval.end)?.speakers ?? [];
    if (active.length < 2) continue;
    const ranked = detections[i].filter((face) => face.activity >= 0.015).sort((a, b) => b.activity - a.activity);
    const claimed = new Set(active.map((speaker) => result[speaker]).filter(Boolean));
    const unknown = [...active].sort().filter((speaker) => !result[speaker]);
    const available = ranked.filter((face) => !claimed.has(face.trackId));
    for (let rank = 0; rank < Math.min(unknown.length, available.length); rank++) addVote(unknown[rank], available[rank]);
  }
  assignTopVotes();

  // If mouth motion is too subtle, use a deterministic first-speaking/left-to-right fallback.
  const speakerOrder = [...new Set(intervals.flatMap((interval) => interval.speakers))];
  const faceOrder = [...tracks].sort((a, b) => a.samples.find(Boolean)!.x - b.samples.find(Boolean)!.x);
  for (let index = 0; index < speakerOrder.length; index++) {
    const speaker = speakerOrder[index];
    if (!result[speaker] && faceOrder[index]) result[speaker] = faceOrder[index].id;
  }
  return result;
}

export async function analyzeAdaptiveFraming(
  videoPath: string,
  clipStart: number,
  clipEnd: number,
  transcriptSegments: TranscriptSegment[],
  speakerTurns?: Array<{ start: number; end: number; speaker: string }>
): Promise<AdaptiveFramingPlan | undefined> {
  const intervals = speakerTurns?.length
    ? buildIntervalsFromSpeakerTurns(speakerTurns, clipStart, clipEnd)
    : buildAdaptiveSpeakerIntervals(transcriptSegments, clipStart, clipEnd);
  if (!intervals.some((interval) => interval.speakers.length)) return undefined;
  const duration = Math.max(0.5, clipEnd - clipStart);
  const fps = Math.min(4, Math.max(0.02, 96 / duration));
  const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'adaptive-reframe-'));
  const pattern = path.join(tempDir, 'frame_%04d.jpg');

  try {
    await execFileAsync(FFMPEG_PATH, [
      '-y', '-ss', String(Math.max(0, clipStart)), '-t', String(duration), '-i', videoPath,
      '-vf', `fps=${fps.toFixed(3)},scale=640:-2`, '-q:v', '4', '-frames:v', '96', pattern,
    ], { maxBuffer: 10 * 1024 * 1024 });
    const files = (await fs.promises.readdir(tempDir)).filter((file) => file.endsWith('.jpg')).sort();
    if (!files.length) return undefined;
    const frames = files.map((file, index) => ({
      t: Math.min(duration, index / fps),
      filePath: path.join(tempDir, file),
    }));
    const detected = await localVisionProvider.detectFaces(frames);
    const tracks: FaceTrack[] = [];
    const faceSamples: Array<Array<{ trackId: string; activity: number }>> = [];
    const times = frames.map((frame) => frame.t);

    for (let frameIndex = 0; frameIndex < frames.length; frameIndex++) {
      const faces = [...(detected[frameIndex]?.faces ?? [])]
        .sort((a, b) => ((b.xmax - b.xmin) * (b.ymax - b.ymin)) - ((a.xmax - a.xmin) * (a.ymax - a.ymin)));
      const current = faces.map((box) => ({
        x: (box.xmin + box.xmax) / 2,
        y: box.ymin + (box.ymax - box.ymin) * 0.62,
        faceHeight: Math.max(0.04, box.ymax - box.ymin),
        activity: Math.max(0, Math.min(1, box.activity ?? 0)),
      }));
      const assignments = new Map<number, FaceTrack>();
      const candidates = current.flatMap((face, faceIndex) => tracks
        .filter((track) => frameIndex - track.lastSeen <= 4)
        .map((track) => ({ faceIndex, track, distance: Math.hypot(face.x - track.last.x, face.y - track.last.y) }))
        .filter((pair) => pair.distance < 0.2)
      ).sort((a, b) => a.distance - b.distance);
      const usedTracks = new Set<string>();
      for (const candidate of candidates) {
        if (assignments.has(candidate.faceIndex) || usedTracks.has(candidate.track.id)) continue;
        assignments.set(candidate.faceIndex, candidate.track);
        usedTracks.add(candidate.track.id);
      }
      for (let faceIndex = 0; faceIndex < current.length; faceIndex++) {
        if (!assignments.has(faceIndex)) {
          const id = `face-${tracks.length + 1}`;
          const track: FaceTrack = { id, last: current[faceIndex], lastSeen: frameIndex, samples: Array(frameIndex).fill(null) };
          tracks.push(track);
          assignments.set(faceIndex, track);
        }
      }
      for (const track of tracks) track.samples.push(null);
      const frameFaces: Array<{ trackId: string; activity: number }> = [];
      for (let faceIndex = 0; faceIndex < current.length; faceIndex++) {
        const track = assignments.get(faceIndex)!;
        const face = current[faceIndex];
        track.last = face;
        track.lastSeen = frameIndex;
        track.samples[frameIndex] = face;
        frameFaces.push({ trackId: track.id, activity: face.activity });
      }
      faceSamples.push(frameFaces);
    }

    if (!tracks.length) return undefined;
    const speakerToPerson = assignSpeakersToFaces(tracks, faceSamples, times, intervals);
    const people = Object.fromEntries(tracks.map((track) => [track.id, makeTrackKeyframes(track, times)]));
    return { people, speakerToPerson, intervals };
  } finally {
    await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
