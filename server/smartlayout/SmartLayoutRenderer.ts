import os from 'os';
import {
  clamp,
  resolveIntervalCompositionGeometry,
} from '../../src/lib/smartLayoutGeometry.ts';
import type { KeptIntervalMap } from '../talking/SmartCutEngine.ts';
import type { SmartLayoutConfig, SmartLayoutInterval, TranscriptSegment } from '../types.ts';
import { buildDynamicAnimatedLayoutGraph } from './DynamicAnimationFfmpeg.ts';

export interface SmartLayoutFilterGraphResult {
  filters: string[];
  outLabel: string;
  outWidth: number;
  outHeight: number;
  extraInputArgs?: string[];
  extraInputCount?: number;
  cleanupPaths?: string[];
}

function mapIntervalsForCutPlan(params: {
  intervals: SmartLayoutInterval[];
  sourceDuration: number;
  effectiveDuration: number;
  cutPlanApplied: boolean;
  keptIntervals: KeptIntervalMap[];
  mapTime: (t: number, kept: KeptIntervalMap[]) => number;
}): SmartLayoutInterval[] {
  const {
    intervals,
    sourceDuration,
    effectiveDuration,
    cutPlanApplied,
    keptIntervals,
    mapTime,
  } = params;

  const mapped = intervals
    .map((item) => {
      const s = cutPlanApplied
        ? mapTime(Math.max(0, item.start), keptIntervals)
        : Math.max(0, item.start);
      const e = cutPlanApplied
        ? mapTime(Math.min(sourceDuration, item.end), keptIntervals)
        : Math.min(sourceDuration, item.end);
      return {
        ...item,
        start: Math.max(0, Math.min(effectiveDuration, s)),
        end: Math.max(0, Math.min(effectiveDuration, e)),
      };
    })
    .filter((item) => item.end - item.start >= 0.08)
    .sort((a, b) => a.start - b.start);

  if (!mapped.length) return [];

  // Close tiny rounding gaps so timeline covers [0 .. effectiveDuration] continuously.
  mapped[0].start = 0;
  for (let i = 1; i < mapped.length; i++) {
    mapped[i].start = mapped[i - 1].end;
  }
  mapped[mapped.length - 1].end = Number(effectiveDuration.toFixed(3));
  return mapped.filter((item) => item.end - item.start >= 0.08);
}

/**
 * Builds the complete FFmpeg filter_complex graph for AI Smart Layout (all 6+ composition modes),
 * including aspect-matched cover crops, horizontal/vertical multi-panel stacking, smooth xfade transitions,
 * and optional Dynamic Layout Animation container interpolation.
 */
export function buildSmartLayoutFilterGraph(params: {
  config: SmartLayoutConfig;
  vSourceLabel: string;
  srcWidth: number;
  srcHeight: number;
  sourceDuration: number;
  effectiveDuration: number;
  cutPlanFilters: string[];
  cutPlanApplied: boolean;
  keptIntervals: KeptIntervalMap[];
  mapTime: (t: number, kept: KeptIntervalMap[]) => number;
  fps?: number;
  firstInputIndex?: number;
  cacheDir?: string;
  workDir?: string;
  transcriptSegments?: TranscriptSegment[];
  clipStartSec?: number;
}): SmartLayoutFilterGraphResult {
  const {
    config,
    vSourceLabel,
    srcWidth,
    srcHeight,
    sourceDuration,
    effectiveDuration,
    cutPlanFilters,
    cutPlanApplied,
    keptIntervals,
    mapTime,
    fps,
    firstInputIndex = 1,
    cacheDir,
    workDir,
    transcriptSegments,
    clipStartSec = 0,
  } = params;

  if (!config?.intervals?.length) {
    throw new Error('Configure a câmera e gere a timeline do Smart Layout antes de renderizar.');
  }

  const scenes = mapIntervalsForCutPlan({
    intervals: config.intervals,
    sourceDuration,
    effectiveDuration,
    cutPlanApplied,
    keptIntervals,
    mapTime,
  });

  if (!scenes.length) {
    throw new Error('A timeline do Smart Layout está vazia.');
  }

  if (config.dynamicAnimation?.enabled) {
    const resolvedWorkDir = workDir ?? os.tmpdir();
    const resolvedCacheDir = cacheDir ?? resolvedWorkDir;
    const dynGraph = buildDynamicAnimatedLayoutGraph({
      mode: 'smart_layout',
      animationConfig: config.dynamicAnimation,
      smartLayout: config,
      scenes,
      vSourceLabel,
      cutPlanFilters,
      srcWidth,
      srcHeight,
      effectiveDuration,
      fps,
      firstInputIndex,
      cacheDir: resolvedCacheDir,
      workDir: resolvedWorkDir,
      transcriptSegments,
      clipStartSec,
    });
    return {
      filters: dynGraph.filters,
      outLabel: dynGraph.outLabel,
      outWidth: dynGraph.outWidth,
      outHeight: dynGraph.outHeight,
      extraInputArgs: dynGraph.extraInputArgs,
      extraInputCount: dynGraph.extraInputCount,
      cleanupPaths: dynGraph.cleanupPaths,
    };
  }

  const geometries = scenes.map((scene) =>
    resolveIntervalCompositionGeometry({
      config,
      interval: scene,
      srcWidth,
      srcHeight,
      roundToEven: true,
    })
  );

  // Determine per-boundary transition durations (with lead/trail overlap so total duration == effectiveDuration).
  const requestedTrans = clamp(config.transitionDurationSec ?? 0.35, 0, 1.2);
  const boundaryTrans: number[] = [];
  for (let i = 0; i < scenes.length - 1; i++) {
    const durA = scenes[i].end - scenes[i].start;
    const durB = scenes[i + 1].end - scenes[i + 1].start;
    const maxAllowed = Math.min(durA * 0.35, durB * 0.35);
    const td = requestedTrans >= 0.08 && maxAllowed >= 0.08 ? Math.min(requestedTrans, maxAllowed) : 0;
    boundaryTrans.push(Number(td.toFixed(3)));
  }

  const useXfade = scenes.length > 1 && boundaryTrans.every((td) => td >= 0.08);
  const trimWindows = scenes.map((scene, i) => {
    const lead = useXfade && i > 0 ? boundaryTrans[i - 1] / 2 : 0;
    const trail = useXfade && i < scenes.length - 1 ? boundaryTrans[i] / 2 : 0;
    const start = Math.max(0, scene.start - lead);
    const end = Math.min(effectiveDuration, scene.end + trail);
    return {
      start: Number(start.toFixed(3)),
      end: Number(end.toFixed(3)),
      duration: Number(Math.max(0.08, end - start).toFixed(3)),
    };
  });

  const totalBranches = geometries.reduce((sum, g) => sum + g.cells.length, 0);
  const splitLabels = Array.from({ length: totalBranches }, (_, i) => `[sl${i}]`).join('');
  const filters: string[] = [
    ...cutPlanFilters,
    totalBranches === 1
      ? `${vSourceLabel}null${splitLabels}`
      : `${vSourceLabel}split=${totalBranches}${splitLabels}`,
  ];

  const sceneLabels: string[] = [];
  let branchIdx = 0;

  geometries.forEach((geom, sceneIdx) => {
    const win = trimWindows[sceneIdx];
    const trim = `trim=start=${win.start.toFixed(3)}:end=${win.end.toFixed(3)},setpts=PTS-STARTPTS`;

    const topCells = geom.cells
      .filter((c) => c.outY === 0)
      .sort((a, b) => a.outX - b.outX);
    const botCells = geom.cells
      .filter((c) => c.outY > 0)
      .sort((a, b) => a.outX - b.outX);

    const buildRow = (cells: typeof geom.cells, rowTag: string): string | null => {
      if (!cells.length) return null;
      const cellLabels = cells.map((cell, ci) => {
        const inLabel = `[sl${branchIdx++}]`;
        const outCell = `[slc${sceneIdx}_${rowTag}${ci}]`;
        const { cropX, cropY, cropW, cropH } = cell.crop;
        if (cell.fitContain) {
          const bgIn = `[slfit_bg_in${sceneIdx}_${rowTag}${ci}]`;
          const fgIn = `[slfit_fg_in${sceneIdx}_${rowTag}${ci}]`;
          const bgOut = `[slfit_bg${sceneIdx}_${rowTag}${ci}]`;
          const fgOut = `[slfit_fg${sceneIdx}_${rowTag}${ci}]`;
          filters.push(`${inLabel}split=2${bgIn}${fgIn}`);
          filters.push(
            `${bgIn}${trim},scale=${cell.outW}:${cell.outH}:force_original_aspect_ratio=increase:flags=lanczos,crop=${cell.outW}:${cell.outH},gblur=sigma=28,eq=brightness=-0.12,format=yuv420p,setsar=1${bgOut}`
          );
          filters.push(
            `${fgIn}${trim},crop=${cropW}:${cropH}:${cropX}:${cropY},scale=${cell.outW}:${cell.outH}:force_original_aspect_ratio=decrease:flags=lanczos,format=yuv420p,setsar=1${fgOut}`
          );
          filters.push(
            `${bgOut}${fgOut}overlay=(W-w)/2:(H-h)/2,format=yuv420p,setsar=1${outCell}`
          );
        } else {
          filters.push(
            `${inLabel}crop=${cropW}:${cropH}:${cropX}:${cropY},scale=${cell.outW}:${cell.outH}:flags=lanczos,${trim},format=yuv420p,setsar=1${outCell}`
          );
        }
        return outCell;
      });
      if (cellLabels.length === 1) return cellLabels[0];
      const rowOut = `[slrow${sceneIdx}_${rowTag}]`;
      filters.push(`${cellLabels.join('')}hstack=inputs=${cellLabels.length},format=yuv420p,setsar=1${rowOut}`);
      return rowOut;
    };

    const topLabel = buildRow(topCells, 't');
    const botLabel = buildRow(botCells, 'b');
    const sceneOut = `[slscene${sceneIdx}]`;

    if (topLabel && botLabel) {
      filters.push(`${topLabel}${botLabel}vstack=inputs=2,format=yuv420p,setsar=1${sceneOut}`);
    } else if (topLabel) {
      filters.push(`${topLabel}null${sceneOut}`);
    } else if (botLabel) {
      filters.push(`${botLabel}null${sceneOut}`);
    }
    sceneLabels.push(sceneOut);
  });

  if (sceneLabels.length === 1) {
    filters.push(`${sceneLabels[0]}null[slconcat]`);
  } else if (useXfade) {
    let curLabel = sceneLabels[0];
    let cumDur = trimWindows[0].duration;
    for (let i = 1; i < sceneLabels.length; i++) {
      const td = boundaryTrans[i - 1];
      const offset = Math.max(0.02, cumDur - td);
      const out = i === sceneLabels.length - 1 ? '[slconcat]' : `[slxf${i}]`;
      filters.push(
        `${curLabel}${sceneLabels[i]}xfade=transition=fade:duration=${td.toFixed(3)}:offset=${offset.toFixed(3)},format=yuv420p,setsar=1${out}`
      );
      cumDur = offset + trimWindows[i].duration;
      curLabel = out;
    }
  } else {
    filters.push(`${sceneLabels.join('')}concat=n=${sceneLabels.length}:v=1:a=0,format=yuv420p,setsar=1[slconcat]`);
  }

  return {
    filters,
    outLabel: '[slconcat]',
    outWidth: geometries[0].canvasWidth,
    outHeight: geometries[0].canvasHeight,
  };
}
