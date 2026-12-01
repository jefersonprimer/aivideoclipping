import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import { storage } from '../storage.ts';
import type { AspectRatio, AutoHookConfig } from '../types.ts';
import { getAutoHookTemplate } from './HookTemplateEngine.ts';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

export interface HookPreviewPlan {
  headlineText: string;
  templateName: string;
  mode: 'overlay' | 'visual_intro';
  startOffsetSec: number;
  durationSec: number;
  endSec: number;
  aspectRatio: AspectRatio;
  position: {
    x: number;
    y: number;
    maxWidthPct: number;
    zoneReason: string;
  };
  cssTransformHint: string;
}

/**
 * Produces an instant zero-render preview descriptor so UI editors can display exact
 * coordinates, timing, typography, and motion without invoking FFmpeg for live text/color edits.
 */
export function computeHookPreviewPlan(params: {
  autoHook: AutoHookConfig;
  fallbackTitle: string;
  aspectRatio: AspectRatio;
  clipDurationSec: number;
}): HookPreviewPlan {
  const { autoHook, fallbackTitle, aspectRatio, clipDurationSec } = params;
  const tpl = getAutoHookTemplate(autoHook.styleId);
  const startOffsetSec = autoHook.timing?.startOffsetSec ?? tpl.timing.startOffsetSec;
  const durationSec = Math.min(
    Math.max(1, clipDurationSec),
    autoHook.timing?.durationSec ?? tpl.timing.durationSec
  );

  return {
    headlineText: (autoHook.headlineText || fallbackTitle || 'Gancho de abertura').trim(),
    templateName: tpl.name,
    mode: autoHook.mode ?? 'overlay',
    startOffsetSec,
    durationSec,
    endSec: Number((startOffsetSec + durationSec).toFixed(2)),
    aspectRatio,
    position: {
      x: autoHook.position?.x ?? 0.5,
      y: autoHook.position?.y ?? 0.16,
      maxWidthPct: autoHook.position?.maxWidthPct ?? 84,
      zoneReason: autoHook.position?.zoneReason ?? 'Zona superior segura',
    },
    cssTransformHint: autoHook.animation?.type ?? tpl.animation.type,
  };
}

/**
 * Extracts a single crisp JPEG frame at the clip's hook timestamp (or introVisual frame timestamp)
 * for visual intro preview cards in the workspace and editor.
 */
export async function extractHookIntroFrame(params: {
  projectId: string;
  clipId: string;
  mediaPath: string;
  timestampSec: number;
}): Promise<string> {
  const relPath = path.join('thumbnails', params.projectId, `${params.clipId}-hook-intro.jpg`);
  const absPath = storage.getFilePath(relPath);
  await fs.promises.mkdir(path.dirname(absPath), { recursive: true });
  await execFileAsync(FFMPEG_PATH, [
    '-y',
    '-ss',
    String(Math.max(0, params.timestampSec)),
    '-i',
    params.mediaPath,
    '-vframes',
    '1',
    '-q:v',
    '2',
    absPath,
  ]);
  return relPath;
}
