import { spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { storage } from '../storage.ts';
import type {
  AutoSfxConfig,
  AutoSfxEvent,
  Clip,
  SfxLibraryItem,
  SpeechKeptInterval,
} from '../types.ts';
import { AutoSfxCancelledError } from './AutoSfxAnalyzer.ts';
import { listSfxLibrary } from './SfxLibraryService.ts';

const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';
const MAX_FFMPEG_SFX_EVENTS = 24;

export function resolveEffectiveAutoSfxEvents(
  config?: AutoSfxConfig,
  options: { includeDraft?: boolean } = {}
): AutoSfxEvent[] {
  if (!config) return [];
  if (options.includeDraft && config.hasPendingDraft && Array.isArray(config.draftEvents)) {
    return config.draftEvents;
  }
  if (!config.enabled) return [];
  return Array.isArray(config.events) ? config.events : [];
}

export function remapAutoSfxEventsForKeptIntervals(
  events: AutoSfxEvent[],
  keptIntervals: SpeechKeptInterval[] | undefined,
  editedDurationSec: number
): AutoSfxEvent[] {
  if (!events.length) return [];
  if (!keptIntervals || keptIntervals.length === 0) {
    return events
      .filter((ev) => ev.startSec >= 0 && ev.startSec < editedDurationSec - 0.08)
      .map((ev) => ({
        ...ev,
        durationSec: Number(
          Math.max(0.12, Math.min(ev.durationSec, editedDurationSec - ev.startSec)).toFixed(3)
        ),
      }));
  }

  const remapped: AutoSfxEvent[] = [];
  for (const ev of events) {
    let matchedStart: number | null = null;
    for (const k of keptIntervals) {
      if (ev.startSec >= k.sourceStart - 0.12 && ev.startSec <= k.sourceEnd + 0.06) {
        const clampedSrc = Math.max(k.sourceStart, Math.min(k.sourceEnd - 0.05, ev.startSec));
        matchedStart = k.editedStart + (clampedSrc - k.sourceStart);
        break;
      }
    }
    if (matchedStart === null || matchedStart >= editedDurationSec - 0.08) {
      continue;
    }
    const maxRem = Math.max(0.12, editedDurationSec - matchedStart);
    const dur = Math.min(ev.durationSec, maxRem);
    remapped.push({
      ...ev,
      startSec: Number(matchedStart.toFixed(3)),
      durationSec: Number(dur.toFixed(3)),
      fadeOutSec: Number(Math.min(ev.fadeOutSec, dur * 0.6).toFixed(3)),
    });
  }
  return remapped.sort((a, b) => a.startSec - b.startSec);
}

export interface AutoSfxFilterGraphPlan {
  inputArgs: string[];
  extraInputCount: number;
  filterGraph: string[];
  outputLabel: string;
  appliedCount: number;
}

export function buildAutoSfxFilterGraph(params: {
  baseAudioLabel: string;
  outLabel: string;
  events: AutoSfxEvent[];
  library: SfxLibraryItem[];
  firstInputIndex: number;
  masterVolume?: number;
  clipDurationSec: number;
  keptIntervals?: SpeechKeptInterval[];
}): AutoSfxFilterGraphPlan {
  const {
    baseAudioLabel,
    outLabel,
    events,
    library,
    firstInputIndex,
    masterVolume = 0.85,
    clipDurationSec,
    keptIntervals,
  } = params;

  const byId = new Map(library.map((item) => [item.id, item]));
  const remapped = remapAutoSfxEventsForKeptIntervals(
    events,
    keptIntervals,
    Math.max(0.5, clipDurationSec)
  ).slice(0, MAX_FFMPEG_SFX_EVENTS);

  const resolvedEntries: Array<{ event: AutoSfxEvent; absPath: string }> = [];
  for (const ev of remapped) {
    const item = byId.get(ev.sfxId);
    if (!item) continue;
    const absPath = storage.resolveSafePath(item.relativePath);
    if (!fs.existsSync(absPath)) continue;
    resolvedEntries.push({ event: ev, absPath });
  }

  if (resolvedEntries.length === 0) {
    return {
      inputArgs: [],
      extraInputCount: 0,
      filterGraph: [],
      outputLabel: baseAudioLabel,
      appliedCount: 0,
    };
  }

  const inputArgs: string[] = [];
  const filterGraph: string[] = [];
  const sfxBusLabels: string[] = [];
  const safeMaster = Math.max(0.1, Math.min(1.5, masterVolume));

  resolvedEntries.forEach((entry, idx) => {
    const inputIdx = firstInputIndex + idx;
    inputArgs.push('-i', entry.absPath);

    const ev = entry.event;
    const trimStart = Math.max(0, ev.trimStartSec || 0);
    const dur = Math.max(0.12, ev.durationSec);
    const trimEnd = trimStart + dur;
    const fadeIn = Math.max(0.005, Math.min(dur * 0.4, ev.fadeInSec || 0.015));
    const fadeOut = Math.max(0.02, Math.min(dur * 0.65, ev.fadeOutSec || 0.14));
    const fadeOutStart = Math.max(0, dur - fadeOut);
    const delayMs = Math.max(0, Math.round(ev.startSec * 1000));
    const vol = Math.max(0.05, Math.min(1.5, ev.volume * safeMaster));
    const label = `[sfx_ev_${idx}]`;

    filterGraph.push(
      `[${inputIdx}:a]atrim=start=${trimStart.toFixed(3)}:end=${trimEnd.toFixed(3)},asetpts=PTS-STARTPTS,` +
        `aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,` +
        `afade=t=in:st=0:d=${fadeIn.toFixed(3)},afade=t=out:st=${fadeOutStart.toFixed(3)}:d=${fadeOut.toFixed(3)},` +
        `volume=${vol.toFixed(3)},adelay=${delayMs}|${delayMs}${label}`
    );
    sfxBusLabels.push(label);
  });

  if (sfxBusLabels.length === 1) {
    filterGraph.push(
      `${sfxBusLabels[0]}apad,atrim=0:${Math.max(0.5, clipDurationSec).toFixed(3)}[sfx_bus]`
    );
  } else {
    filterGraph.push(
      `${sfxBusLabels.join('')}amix=inputs=${sfxBusLabels.length}:duration=longest:normalize=0,apad,atrim=0:${Math.max(0.5, clipDurationSec).toFixed(3)}[sfx_bus]`
    );
  }

  filterGraph.push(
    `${baseAudioLabel}aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo[sfx_base]`
  );
  filterGraph.push(
    `[sfx_base][sfx_bus]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95:attack=5:release=60${outLabel}`
  );

  return {
    inputArgs,
    extraInputCount: resolvedEntries.length,
    filterGraph,
    outputLabel: outLabel,
    appliedCount: resolvedEntries.length,
  };
}

function spawnCancellableFfmpeg(args: string[], signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AutoSfxCancelledError());
      return;
    }
    const child = spawn(FFMPEG_PATH, args, { shell: false, stdio: ['ignore', 'ignore', 'pipe'] });
    const errChunks: Buffer[] = [];

    const onAbort = () => {
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore
      }
      reject(new AutoSfxCancelledError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    child.stderr.on('data', (c: Buffer) => errChunks.push(c));
    child.on('error', (err) => {
      signal?.removeEventListener('abort', onAbort);
      reject(err);
    });
    child.on('close', (code) => {
      signal?.removeEventListener('abort', onAbort);
      if (signal?.aborted) {
        reject(new AutoSfxCancelledError());
        return;
      }
      if (code === 0) resolve();
      else reject(new Error(`FFmpeg preview SFX falhou (${code}): ${Buffer.concat(errChunks).toString('utf-8').slice(-240)}`));
    });
  });
}

export async function renderAutoSfxMixPreviewAudio(params: {
  clip: Clip;
  mediaPath: string;
  hasAudio: boolean;
  events: AutoSfxEvent[];
  masterVolume: number;
  enhancedAudioPath?: string;
  signal?: AbortSignal;
}): Promise<{ cacheHash: string; relativePath: string; absPath: string }> {
  const { clip, mediaPath, hasAudio, events, masterVolume, enhancedAudioPath, signal } = params;
  const clipDuration = Math.max(0.5, clip.endTime - clip.startTime);
  const library = await listSfxLibrary();

  const hashPayload = JSON.stringify({
    start: clip.startTime,
    end: clip.endTime,
    masterVolume,
    enhancedAudioPath: enhancedAudioPath ?? null,
    events: events.map((e) => ({
      sfxId: e.sfxId,
      startSec: e.startSec,
      durationSec: e.durationSec,
      trimStartSec: e.trimStartSec,
      volume: e.volume,
      fadeInSec: e.fadeInSec,
      fadeOutSec: e.fadeOutSec,
    })),
  });
  const cacheHash = crypto.createHash('sha1').update(hashPayload).digest('hex').slice(0, 12);
  const relPath = path.posix.join('sfx_cache', clip.projectId, `${clip.id}-${cacheHash}.wav`);
  const absPath = storage.resolveSafePath(relPath);

  if (fs.existsSync(absPath) && fs.statSync(absPath).size > 512) {
    return { cacheHash, relativePath: relPath, absPath };
  }

  await fs.promises.mkdir(path.dirname(absPath), { recursive: true });
  const useEnhanced = Boolean(hasAudio && enhancedAudioPath && fs.existsSync(enhancedAudioPath));
  const inputArgs: string[] = ['-y'];

  if (useEnhanced) {
    inputArgs.push('-i', enhancedAudioPath!);
  } else if (hasAudio && fs.existsSync(mediaPath)) {
    inputArgs.push('-ss', String(Math.max(0, clip.startTime)), '-t', String(clipDuration), '-i', mediaPath);
  } else {
    inputArgs.push('-f', 'lavfi', '-i', `anullsrc=r=44100:cl=stereo:d=${clipDuration.toFixed(3)}`);
  }

  const graph = buildAutoSfxFilterGraph({
    baseAudioLabel: '[0:a]',
    outLabel: '[aout]',
    events,
    library,
    firstInputIndex: 1,
    masterVolume,
    clipDurationSec: clipDuration,
  });

  if (graph.appliedCount === 0) {
    const tmpPath = `${absPath}.tmp-${process.pid}.wav`;
    try {
      await spawnCancellableFfmpeg(
        [
          ...inputArgs,
          '-vn',
          '-ar',
          '44100',
          '-ac',
          '2',
          '-c:a',
          'pcm_s16le',
          tmpPath,
        ],
        signal
      );
      await fs.promises.rename(tmpPath, absPath);
      return { cacheHash, relativePath: relPath, absPath };
    } finally {
      await fs.promises.unlink(tmpPath).catch(() => undefined);
    }
  }

  const tmpPath = `${absPath}.tmp-${process.pid}.wav`;
  try {
    await spawnCancellableFfmpeg(
      [
        ...inputArgs,
        ...graph.inputArgs,
        '-filter_complex',
        graph.filterGraph.join(';'),
        '-map',
        graph.outputLabel,
        '-ar',
        '44100',
        '-ac',
        '2',
        '-c:a',
        'pcm_s16le',
        tmpPath,
      ],
      signal
    );
    await fs.promises.rename(tmpPath, absPath);
  } finally {
    await fs.promises.unlink(tmpPath).catch(() => undefined);
  }

  return { cacheHash, relativePath: relPath, absPath };
}
