import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import {
  buildSplitScreenBaseAndSpecs,
  evaluateDynamicLayoutFrame,
  type AnimatedCompositionCell,
  type AnimatedCompositionFrame,
} from '../../src/lib/dynamicLayoutAnimation.ts';
import {
  clamp,
  evenInt,
  resolveIntervalCompositionWithSpecs,
  type CompositionCellSpec,
  type CompositionLayoutFrame,
} from '../../src/lib/smartLayoutGeometry.ts';
import type {
  DynamicLayoutAnimationConfig,
  SmartLayoutConfig,
  SmartLayoutInterval,
  SplitScreenConfig,
  TranscriptSegment,
} from '../types.ts';

export interface DynamicFfmpegGraphResult {
  filters: string[];
  outLabel: string;
  outWidth: number;
  outHeight: number;
  extraInputArgs: string[];
  extraInputCount: number;
  cleanupPaths: string[];
}

// Fast pure-Node PNG encoder for smooth anti-aliased rounded-corner container masks
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodeGrayscalePng(width: number, height: number, rawScanlines: Buffer): Buffer {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // grayscale
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const compressed = zlib.deflateSync(rawScanlines, { level: 3 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function roundedRectSdf(px: number, py: number, w: number, h: number, r: number): number {
  if (r <= 0) {
    const dx = Math.abs(px + 0.5 - w / 2) - w / 2;
    const dy = Math.abs(py + 0.5 - h / 2) - h / 2;
    return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0);
  }
  const qx = Math.abs(px + 0.5 - w / 2) - (w / 2 - r);
  const qy = Math.abs(py + 0.5 - h / 2) - (h / 2 - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function ensureRoundedMaskPngSync(cacheDir: string, radiusPx: number): string {
  const safeR = Math.max(2, Math.min(48, Math.round(radiusPx)));
  fs.mkdirSync(cacheDir, { recursive: true });
  const filePath = path.join(cacheDir, `dyn_mask_r${safeR}.png`);
  if (fs.existsSync(filePath)) return filePath;

  const size = 256;
  // Scale radius relative to typical 480px card width so corners match preview visually
  const maskR = clamp((safeR / 480) * size, 3, size * 0.42);
  const rowStride = 1 + size;
  const raw = Buffer.alloc(rowStride * size);

  for (let y = 0; y < size; y++) {
    const rowOff = y * rowStride;
    raw[rowOff] = 0; // filter none
    for (let x = 0; x < size; x++) {
      const dist = roundedRectSdf(x, y, size, size, maskR);
      const coverage = Math.max(0, Math.min(1, 0.5 - dist));
      raw[rowOff + 1 + x] = Math.round(coverage * 255);
    }
  }

  fs.writeFileSync(filePath, encodeGrayscalePng(size, size, raw));
  return filePath;
}

export function escapeSendcmdFilterPath(filePath: string): string {
  return filePath
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'");
}

function sanitizeCropForEvenSource(
  cell: AnimatedCompositionCell,
  srcEvenW: number,
  srcEvenH: number
): { cw: number; ch: number; cx: number; cy: number } {
  const cw = Math.min(srcEvenW, evenInt(clamp(cell.crop.cropW, 2, srcEvenW), 2));
  const ch = Math.min(srcEvenH, evenInt(clamp(cell.crop.cropH, 2, srcEvenH), 2));
  const cx = Math.max(0, Math.min(srcEvenW - cw, Math.round(cell.crop.cropX / 2) * 2));
  const cy = Math.max(0, Math.min(srcEvenH - ch, Math.round(cell.crop.cropY / 2) * 2));
  return { cw, ch, cx, cy };
}

function sanitizeCellBox(
  cell: AnimatedCompositionCell,
  canvasW: number,
  canvasH: number
): { ox: number; oy: number; ow: number; oh: number } {
  const ow = Math.min(canvasW, evenInt(clamp(cell.outW, 16, canvasW), 16));
  const oh = Math.min(canvasH, evenInt(clamp(cell.outH, 16, canvasH), 16));
  const ox = Math.max(0, Math.min(canvasW - ow, Math.round(cell.outX / 2) * 2));
  const oy = Math.max(0, Math.min(canvasH - oh, Math.round(cell.outY / 2) * 2));
  return { ox, oy, ow, oh };
}

function sanitizeFitBox(
  cell: AnimatedCompositionCell,
  canvasW: number,
  canvasH: number
): { fx: number; fy: number; fw: number; fh: number } {
  const fb = cell.fitBox ?? {
    x: cell.outX,
    y: cell.outY,
    w: cell.outW,
    h: cell.outH,
  };
  const fw = Math.min(canvasW, evenInt(clamp(fb.w, 16, canvasW), 16));
  const fh = Math.min(canvasH, evenInt(clamp(fb.h, 16, canvasH), 16));
  const fx = Math.max(0, Math.min(canvasW - fw, Math.round(fb.x / 2) * 2));
  const fy = Math.max(0, Math.min(canvasH - fh, Math.round(fb.y / 2) * 2));
  return { fx, fy, fw, fh };
}

interface CellSnapshot {
  cw: number;
  ch: number;
  cx: number;
  cy: number;
  ox: number;
  oy: number;
  ow: number;
  oh: number;
  fx?: number;
  fy?: number;
  fw?: number;
  fh?: number;
}

function snapshotFrame(
  frame: AnimatedCompositionFrame,
  srcEvenW: number,
  srcEvenH: number
): CellSnapshot[] {
  return frame.cells.map((cell) => {
    const crop = sanitizeCropForEvenSource(cell, srcEvenW, srcEvenH);
    const box = sanitizeCellBox(cell, frame.canvasWidth, frame.canvasHeight);
    if (cell.fitContain) {
      const fb = sanitizeFitBox(cell, frame.canvasWidth, frame.canvasHeight);
      return { ...crop, ...box, ...fb };
    }
    return { ...crop, ...box };
  });
}

function snapshotsEqual(a: CellSnapshot[], b: CellSnapshot[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.cw !== y.cw ||
      x.ch !== y.ch ||
      x.cx !== y.cx ||
      x.cy !== y.cy ||
      x.ox !== y.ox ||
      x.oy !== y.oy ||
      x.ow !== y.ow ||
      x.oh !== y.oh ||
      x.fx !== y.fx ||
      x.fy !== y.fy ||
      x.fw !== y.fw ||
      x.fh !== y.fh
    ) {
      return false;
    }
  }
  return true;
}

interface SceneGroup {
  start: number;
  end: number;
  cellCount: number;
  scenes: SmartLayoutInterval[];
}

export function buildDynamicAnimatedLayoutGraph(params: {
  mode: 'smart_layout' | 'split_screen';
  animationConfig: DynamicLayoutAnimationConfig;
  smartLayout?: SmartLayoutConfig;
  scenes?: SmartLayoutInterval[];
  splitScreen?: SplitScreenConfig;
  vSourceLabel: string;
  cutPlanFilters: string[];
  srcWidth: number;
  srcHeight: number;
  effectiveDuration: number;
  fps?: number;
  firstInputIndex: number;
  cacheDir: string;
  workDir?: string;
  transcriptSegments?: TranscriptSegment[];
  clipStartSec?: number;
}): DynamicFfmpegGraphResult {
  const {
    mode,
    animationConfig,
    smartLayout,
    scenes = [],
    splitScreen,
    vSourceLabel,
    cutPlanFilters,
    srcWidth,
    srcHeight,
    effectiveDuration,
    firstInputIndex,
    cacheDir,
    workDir,
    transcriptSegments,
    clipStartSec = 0,
  } = params;

  const safeDur = Math.max(0.2, effectiveDuration);
  const fps = clamp(Math.round(params.fps ?? 30), 20, 60);
  const srcEvenW = Math.max(2, srcWidth - (srcWidth % 2));
  const srcEvenH = Math.max(2, srcHeight - (srcHeight % 2));

  // Build uniform cell-count groups so multi-interval Smart Layout can transition cleanly
  // while keeping continuous container motion across same-cell-count scenes.
  const groups: SceneGroup[] = [];
  if (mode === 'split_screen') {
    groups.push({ start: 0, end: safeDur, cellCount: 2, scenes: [] });
  } else {
    if (!smartLayout || scenes.length === 0) {
      throw new Error('Timeline do Smart Layout inválida para animação dinâmica.');
    }
    for (const sc of scenes) {
      const resolved = resolveIntervalCompositionWithSpecs({
        config: smartLayout,
        interval: sc,
        srcWidth,
        srcHeight,
        roundToEven: true,
      });
      const cnt = resolved.frame.cells.length;
      const last = groups[groups.length - 1];
      if (last && last.cellCount === cnt) {
        last.end = sc.end;
        last.scenes.push(sc);
      } else {
        groups.push({ start: sc.start, end: sc.end, cellCount: cnt, scenes: [sc] });
      }
    }
    if (groups.length > 0) {
      groups[0].start = 0;
      groups[groups.length - 1].end = safeDur;
    }
  }

  const resolveBaseAt = (
    group: SceneGroup,
    tGlobal: number
  ): { frame: CompositionLayoutFrame; cellSpecs: CompositionCellSpec[] } => {
    if (mode === 'split_screen' && splitScreen) {
      return buildSplitScreenBaseAndSpecs({
        splitScreen,
        srcWidth,
        srcHeight,
        relTimeSec: tGlobal,
        roundToEven: true,
      });
    }
    const sc =
      group.scenes.find((s) => tGlobal >= s.start && tGlobal < s.end) ??
      group.scenes[group.scenes.length - 1];
    return resolveIntervalCompositionWithSpecs({
      config: smartLayout!,
      interval: sc,
      srcWidth,
      srcHeight,
      roundToEven: true,
    });
  };

  const cmdDir = workDir ?? os.tmpdir();
  fs.mkdirSync(cmdDir, { recursive: true });
  const runUid = crypto.randomUUID().slice(0, 8);

  const filters: string[] = [...cutPlanFilters];
  const extraInputArgs: string[] = [];
  const cleanupPaths: string[] = [];
  const maskInputByRadius = new Map<number, number>();
  const maskConsumers = new Map<number, string[]>();
  let nextInputIdx = firstInputIndex;

  const allocateMaskStream = (radiusPx: number, groupIdx: number, cellIdx: number): string => {
    const safeR = Math.max(2, Math.min(48, Math.round(radiusPx)));
    let idx = maskInputByRadius.get(safeR);
    if (idx === undefined) {
      const pngPath = ensureRoundedMaskPngSync(cacheDir, safeR);
      idx = nextInputIdx++;
      extraInputArgs.push(
        '-loop',
        '1',
        '-framerate',
        String(fps),
        '-t',
        safeDur.toFixed(3),
        '-i',
        pngPath
      );
      maskInputByRadius.set(safeR, idx);
    }
    const label = `[dl_msrc_${idx}_${groupIdx}_${cellIdx}]`;
    const list = maskConsumers.get(idx) ?? [];
    list.push(label);
    maskConsumers.set(idx, list);
    return label;
  };

  const srcGrpLabels =
    groups.length === 1
      ? [vSourceLabel]
      : groups.map((_, gi) => `[dl_gsrc${gi}]`);
  if (groups.length > 1) {
    filters.push(`${vSourceLabel}split=${groups.length}${srcGrpLabels.join('')}`);
  }

  const groupFilters: string[] = [];
  const groupOutLabels: string[] = [];
  let outWidth = 1080;
  let outHeight = 1920;

  groups.forEach((group, gIdx) => {
    const gStart = group.start;
    const gEnd = group.end;
    const gDur = Math.max(0.08, gEnd - gStart);

    const initBase = resolveBaseAt(group, gStart);
    const initEval = evaluateDynamicLayoutFrame({
      config: animationConfig,
      baseFrame: initBase.frame,
      cellSpecs: initBase.cellSpecs,
      tSec: gStart,
      durationSec: safeDur,
      srcWidth,
      srcHeight,
      roundToEven: true,
      intervals: scenes,
      transcriptSegments,
      clipStartSec,
    });

    outWidth = initEval.canvasWidth;
    outHeight = initEval.canvasHeight;
    const initSnap = snapshotFrame(initEval, srcEvenW, srcEvenH);

    // Sample [0 .. gDur] at fps and write compact sendcmd timeline
    const cmdLines: string[] = [];
    let prevSnap: CellSnapshot[] | null = null;
    const totalFrames = Math.max(1, Math.ceil(gDur * fps));

    for (let f = 0; f <= totalFrames; f++) {
      const tLocal = Math.min(gDur, f / fps);
      const tGlobal = Math.min(safeDur, gStart + tLocal);
      const base = resolveBaseAt(group, tGlobal);
      const ev = evaluateDynamicLayoutFrame({
        config: animationConfig,
        baseFrame: base.frame,
        cellSpecs: base.cellSpecs,
        tSec: tGlobal,
        durationSec: safeDur,
        srcWidth,
        srcHeight,
        roundToEven: true,
        intervals: scenes,
        transcriptSegments,
        clipStartSec,
      });
      const snap = snapshotFrame(ev, srcEvenW, srcEvenH);
      if (prevSnap && snapshotsEqual(prevSnap, snap)) {
        continue;
      }

      const parts: string[] = [];
      for (let ci = 0; ci < ev.cells.length; ci++) {
        const cell = ev.cells[ci];
        const s = snap[ci];
        const cTag = `dlc${gIdx}_${ci}`;
        const sTag = `dls${gIdx}_${ci}`;
        const oTag = `dlo${gIdx}_${ci}`;
        const mTag = `dlm${gIdx}_${ci}`;

        if (cell.fitContain) {
          const bgsTag = `dlbgs${gIdx}_${ci}`;
          const bgoTag = `dlbgo${gIdx}_${ci}`;
          const fgsTag = `dlfgs${gIdx}_${ci}`;
          const fgoTag = `dlfgo${gIdx}_${ci}`;
          parts.push(
            `scale@${bgsTag} w ${s.ow}`,
            `scale@${bgsTag} h ${s.oh}`,
            ...(cell.borderRadius > 0
              ? [`scale@${mTag} w ${s.ow}`, `scale@${mTag} h ${s.oh}`]
              : []),
            `overlay@${bgoTag} x ${s.ox}`,
            `overlay@${bgoTag} y ${s.oy}`,
            `scale@${fgsTag} w ${s.fw ?? s.ow}`,
            `scale@${fgsTag} h ${s.fh ?? s.oh}`,
            `overlay@${fgoTag} x ${s.fx ?? s.ox}`,
            `overlay@${fgoTag} y ${s.fy ?? s.oy}`
          );
        } else {
          // Crucial FFmpeg sendcmd ordering: reset x/y to 0 BEFORE updating w/h so x+w <= iw never fails
          parts.push(
            `crop@${cTag} x 0`,
            `crop@${cTag} y 0`,
            `crop@${cTag} w ${s.cw}`,
            `crop@${cTag} h ${s.ch}`,
            `crop@${cTag} x ${s.cx}`,
            `crop@${cTag} y ${s.cy}`,
            `scale@${sTag} w ${s.ow}`,
            `scale@${sTag} h ${s.oh}`,
            ...(cell.borderRadius > 0
              ? [`scale@${mTag} w ${s.ow}`, `scale@${mTag} h ${s.oh}`]
              : []),
            `overlay@${oTag} x ${s.ox}`,
            `overlay@${oTag} y ${s.oy}`
          );
        }
      }

      if (parts.length > 0) {
        cmdLines.push(`${tLocal.toFixed(4)} ${parts.join(', ')};`);
      }
      prevSnap = snap;
    }

    const cmdFilePath = path.join(cmdDir, `dyn_layout_${runUid}_g${gIdx}.txt`);
    fs.writeFileSync(cmdFilePath, cmdLines.join('\n') + '\n', 'utf-8');
    cleanupPaths.push(cmdFilePath);

    // Build FFmpeg filtergraph for this group
    const srcTrimPrefix =
      groups.length > 1
        ? `trim=start=${gStart.toFixed(3)}:end=${gEnd.toFixed(3)},setpts=PTS-STARTPTS,`
        : '';
    const cmdSourceLabel = `[dl_cmd_src${gIdx}]`;
    const escapedCmd = escapeSendcmdFilterPath(cmdFilePath);
    groupFilters.push(
      `${srcGrpLabels[gIdx]}${srcTrimPrefix}fps=${fps},setpts=PTS-STARTPTS,format=yuv420p,sendcmd=f='${escapedCmd}'${cmdSourceLabel}`
    );

    const cellInLabels = initEval.cells.map((_, ci) => `[dl_cin_${gIdx}_${ci}]`);
    if (cellInLabels.length === 1) {
      groupFilters.push(`${cmdSourceLabel}null${cellInLabels[0]}`);
    } else {
      groupFilters.push(`${cmdSourceLabel}split=${cellInLabels.length}${cellInLabels.join('')}`);
    }

    const bgCanvasLabel = `[dl_canvas_${gIdx}_0]`;
    groupFilters.push(
      `color=c=0x09090B:s=${outWidth}x${outHeight}:r=${fps}:d=${gDur.toFixed(3)},format=yuv420p,setsar=1${bgCanvasLabel}`
    );

    let currentComposite = bgCanvasLabel;

    initEval.cells.forEach((cell, ci) => {
      const s = initSnap[ci];
      const inLabel = cellInLabels[ci];
      const cTag = `dlc${gIdx}_${ci}`;
      const sTag = `dls${gIdx}_${ci}`;
      const oTag = `dlo${gIdx}_${ci}`;
      const mTag = `dlm${gIdx}_${ci}`;

      if (cell.fitContain) {
        const bgIn = `[dl_fit_bgin_${gIdx}_${ci}]`;
        const fgIn = `[dl_fit_fgin_${gIdx}_${ci}]`;
        const bgReady = `[dl_fit_bg_${gIdx}_${ci}]`;
        const fgReady = `[dl_fit_fg_${gIdx}_${ci}]`;
        const bgsTag = `dlbgs${gIdx}_${ci}`;
        const bgoTag = `dlbgo${gIdx}_${ci}`;
        const fgsTag = `dlfgs${gIdx}_${ci}`;
        const fgoTag = `dlfgo${gIdx}_${ci}`;

        groupFilters.push(`${inLabel}split=2${bgIn}${fgIn}`);
        const bgPre = `[dl_fit_bgpre_${gIdx}_${ci}]`;
        groupFilters.push(
          `${bgIn}scale=360:-2:flags=bilinear,gblur=sigma=12,eq=brightness=-0.12,scale@${bgsTag}=${s.ow}:${s.oh}:eval=frame:flags=bilinear,setsar=1${bgPre}`
        );

        if (cell.borderRadius > 0) {
          const maskSrc = allocateMaskStream(cell.borderRadius, gIdx, ci);
          const maskScaled = `[dl_mask_${gIdx}_${ci}]`;
          groupFilters.push(
            `${maskSrc}trim=duration=${gDur.toFixed(3)},setpts=PTS-STARTPTS,scale@${mTag}=${s.ow}:${s.oh}:eval=frame:flags=bilinear,format=gray${maskScaled}`
          );
          groupFilters.push(
            `${bgPre}format=yuva420p[dl_fit_bga_${gIdx}_${ci}];[dl_fit_bga_${gIdx}_${ci}]${maskScaled}alphamerge${bgReady}`
          );
        } else {
          groupFilters.push(`${bgPre}null${bgReady}`);
        }

        const midAfterBg = `[dl_comp_${gIdx}_${ci}_bg]`;
        groupFilters.push(
          `${currentComposite}${bgReady}overlay@${bgoTag}=${s.ox}:${s.oy}:eval=frame:shortest=1,format=yuv420p${midAfterBg}`
        );

        groupFilters.push(
          `${fgIn}crop=${s.cw}:${s.ch}:${s.cx}:${s.cy},scale@${fgsTag}=${s.fw ?? s.ow}:${s.fh ?? s.oh}:eval=frame:flags=lanczos,setsar=1${fgReady}`
        );
        const nextComp = `[dl_comp_${gIdx}_${ci}]`;
        groupFilters.push(
          `${midAfterBg}${fgReady}overlay@${fgoTag}=${s.fx ?? s.ox}:${s.fy ?? s.oy}:eval=frame:shortest=1,format=yuv420p${nextComp}`
        );
        currentComposite = nextComp;
      } else {
        const cellPre = `[dl_cellpre_${gIdx}_${ci}]`;
        const cellReady = `[dl_cell_${gIdx}_${ci}]`;
        groupFilters.push(
          `${inLabel}crop@${cTag}=${s.cw}:${s.ch}:${s.cx}:${s.cy},scale@${sTag}=${s.ow}:${s.oh}:eval=frame:flags=lanczos,setsar=1${cellPre}`
        );

        if (cell.borderRadius > 0) {
          const maskSrc = allocateMaskStream(cell.borderRadius, gIdx, ci);
          const maskScaled = `[dl_mask_${gIdx}_${ci}]`;
          const cellAlpha = `[dl_cella_${gIdx}_${ci}]`;
          groupFilters.push(
            `${maskSrc}trim=duration=${gDur.toFixed(3)},setpts=PTS-STARTPTS,scale@${mTag}=${s.ow}:${s.oh}:eval=frame:flags=bilinear,format=gray${maskScaled}`
          );
          groupFilters.push(
            `${cellPre}format=yuva420p${cellAlpha};${cellAlpha}${maskScaled}alphamerge${cellReady}`
          );
        } else {
          groupFilters.push(`${cellPre}null${cellReady}`);
        }

        const nextComp = `[dl_comp_${gIdx}_${ci}]`;
        groupFilters.push(
          `${currentComposite}${cellReady}overlay@${oTag}=${s.ox}:${s.oy}:eval=frame:shortest=1,format=yuv420p${nextComp}`
        );
        currentComposite = nextComp;
      }
    });

    const grpOut = `[dl_gout_${gIdx}]`;
    groupFilters.push(`${currentComposite}setsar=1${grpOut}`);
    groupOutLabels.push(grpOut);
  });

  // Prepend mask split chains before group filters
  for (const [mIdx, consumers] of maskConsumers.entries()) {
    if (consumers.length === 1) {
      filters.push(`[${mIdx}:v]fps=${fps},setpts=PTS-STARTPTS,format=gray${consumers[0]}`);
    } else {
      filters.push(
        `[${mIdx}:v]fps=${fps},setpts=PTS-STARTPTS,format=gray,split=${consumers.length}${consumers.join('')}`
      );
    }
  }
  filters.push(...groupFilters);

  if (groupOutLabels.length === 1) {
    filters.push(`${groupOutLabels[0]}null[dl_final]`);
  } else {
    filters.push(
      `${groupOutLabels.join('')}concat=n=${groupOutLabels.length}:v=1:a=0,format=yuv420p,setsar=1[dl_final]`
    );
  }

  return {
    filters,
    outLabel: '[dl_final]',
    outWidth,
    outHeight,
    extraInputArgs,
    extraInputCount: maskInputByRadius.size,
    cleanupPaths,
  };
}
