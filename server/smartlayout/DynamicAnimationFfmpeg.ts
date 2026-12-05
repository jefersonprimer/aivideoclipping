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

function encodeRgbaPng(width: number, height: number, rawScanlines: Buffer): Buffer {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const compressed = zlib.deflateSync(rawScanlines, { level: 4 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

export type CornerKey = 'tl' | 'tr' | 'bl' | 'br';

export function ensureCornerSpandrelPngSync(
  cacheDir: string,
  corner: CornerKey,
  radiusPx: number
): string {
  const safeR = Math.max(2, Math.min(48, Math.round(radiusPx)));
  fs.mkdirSync(cacheDir, { recursive: true });
  const filePath = path.join(cacheDir, `dyn_corner_${corner}_r${safeR}_v1.png`);
  if (fs.existsSync(filePath)) return filePath;

  // Background color 0x09090B -> RGB (9, 9, 11)
  const bgR = 9;
  const bgG = 9;
  const bgB = 11;
  const rowStride = 1 + safeR * 4;
  const raw = Buffer.alloc(rowStride * safeR);

  const cx = corner === 'tl' || corner === 'bl' ? safeR : 0;
  const cy = corner === 'tl' || corner === 'tr' ? safeR : 0;

  for (let y = 0; y < safeR; y++) {
    const rowOff = y * rowStride;
    raw[rowOff] = 0; // filter none
    for (let x = 0; x < safeR; x++) {
      const dist = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      // Outside radius -> opaque canvas bg; inside radius -> transparent (shows video)
      const alpha = Math.round(Math.max(0, Math.min(1, dist - safeR + 0.5)) * 255);
      const pxOff = rowOff + 1 + x * 4;
      raw[pxOff] = bgR;
      raw[pxOff + 1] = bgG;
      raw[pxOff + 2] = bgB;
      raw[pxOff + 3] = alpha;
    }
  }

  fs.writeFileSync(filePath, encodeRgbaPng(safeR, safeR, raw));
  return filePath;
}

export function ensureAlphaCornerMaskPngSync(
  cacheDir: string,
  corner: CornerKey,
  radiusPx: number
): string {
  const safeR = Math.max(2, Math.min(48, Math.round(radiusPx)));
  fs.mkdirSync(cacheDir, { recursive: true });
  const filePath = path.join(cacheDir, `dyn_alphacut_${corner}_r${safeR}_v1.png`);
  if (fs.existsSync(filePath)) return filePath;

  const rowStride = 1 + safeR * 4;
  const raw = Buffer.alloc(rowStride * safeR);

  const cx = corner === 'tl' || corner === 'bl' ? safeR : 0;
  const cy = corner === 'tl' || corner === 'tr' ? safeR : 0;

  for (let y = 0; y < safeR; y++) {
    const rowOff = y * rowStride;
    raw[rowOff] = 0; // filter none
    for (let x = 0; x < safeR; x++) {
      const dist = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      // Outside radius -> opaque black (zeros out luma mask); inside -> transparent
      const alpha = Math.round(Math.max(0, Math.min(1, dist - safeR + 0.5)) * 255);
      const pxOff = rowOff + 1 + x * 4;
      raw[pxOff] = 0;
      raw[pxOff + 1] = 0;
      raw[pxOff + 2] = 0;
      raw[pxOff + 3] = alpha;
    }
  }

  fs.writeFileSync(filePath, encodeRgbaPng(safeR, safeR, raw));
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
  const cornerInputByKey = new Map<string, number>();
  const cornerConsumers = new Map<number, string[]>();
  let nextInputIdx = firstInputIndex;

  const allocateCornerStream = (
    corner: CornerKey,
    radiusPx: number,
    groupIdx: number,
    cellIdx: number
  ): string => {
    const safeR = Math.max(2, Math.min(48, Math.round(radiusPx)));
    const key = `${corner}_${safeR}`;
    let idx = cornerInputByKey.get(key);
    if (idx === undefined) {
      const pngPath = ensureCornerSpandrelPngSync(cacheDir, corner, safeR);
      idx = nextInputIdx++;
      extraInputArgs.push('-i', pngPath);
      cornerInputByKey.set(key, idx);
    }
    const label = `[dl_csrc_${idx}_${groupIdx}_${cellIdx}_${corner}]`;
    const list = cornerConsumers.get(idx) ?? [];
    list.push(label);
    cornerConsumers.set(idx, list);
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

    // Pre-sample [0 .. gDur] at fps so we know minimum box sizes & build compact sendcmd timeline
    const sampledFrames: Array<{ tLocal: number; snap: CellSnapshot[] }> = [];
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
      sampledFrames.push({ tLocal, snap });
      prevSnap = snap;
    }

    // Clamp per-cell corner radius so the 4 corner overlays can never overlap on small frames
    const cellEffectiveRadii: number[] = initEval.cells.map((cell, ci) => {
      const reqR = Math.round(cell.borderRadius);
      if (reqR <= 0) return 0;
      const minCellDim = sampledFrames.reduce(
        (acc, item) => Math.min(acc, item.snap[ci].ow, item.snap[ci].oh),
        Math.min(initSnap[ci].ow, initSnap[ci].oh)
      );
      const maxAllowedR = Math.floor(minCellDim / 2);
      if (maxAllowedR < 2) return 0;
      return Math.max(2, Math.min(48, reqR, maxAllowedR));
    });

    const cmdLines: string[] = [];
    for (const sample of sampledFrames) {
      const parts: string[] = [];
      for (let ci = 0; ci < initEval.cells.length; ci++) {
        const cell = initEval.cells[ci];
        const s = sample.snap[ci];
        const cTag = `dlc${gIdx}_${ci}`;
        const sTag = `dls${gIdx}_${ci}`;
        const oTag = `dlo${gIdx}_${ci}`;
        const effR = cellEffectiveRadii[ci];

        if (cell.fitContain) {
          const bgsTag = `dlbgs${gIdx}_${ci}`;
          const bgoTag = `dlbgo${gIdx}_${ci}`;
          const fgsTag = `dlfgs${gIdx}_${ci}`;
          const fgoTag = `dlfgo${gIdx}_${ci}`;
          parts.push(
            `scale@${bgsTag} w ${s.ow}`,
            `scale@${bgsTag} h ${s.oh}`,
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
            `overlay@${oTag} x ${s.ox}`,
            `overlay@${oTag} y ${s.oy}`
          );
        }

        if (effR > 0) {
          parts.push(
            `overlay@dlrtl_${gIdx}_${ci} x ${s.ox}`,
            `overlay@dlrtl_${gIdx}_${ci} y ${s.oy}`,
            `overlay@dlrtr_${gIdx}_${ci} x ${s.ox + s.ow - effR}`,
            `overlay@dlrtr_${gIdx}_${ci} y ${s.oy}`,
            `overlay@dlrbl_${gIdx}_${ci} x ${s.ox}`,
            `overlay@dlrbl_${gIdx}_${ci} y ${s.oy + s.oh - effR}`,
            `overlay@dlrbr_${gIdx}_${ci} x ${s.ox + s.ow - effR}`,
            `overlay@dlrbr_${gIdx}_${ci} y ${s.oy + s.oh - effR}`
          );
        }
      }

      if (parts.length > 0) {
        cmdLines.push(`${sample.tLocal.toFixed(4)} ${parts.join(', ')};`);
      }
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
      const effR = cellEffectiveRadii[ci];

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
        groupFilters.push(
          `${bgIn}scale=360:-2:flags=bilinear,gblur=sigma=12,eq=brightness=-0.12,scale@${bgsTag}=${s.ow}:${s.oh}:eval=frame:flags=bilinear,setsar=1${bgReady}`
        );

        const midAfterBg = `[dl_comp_${gIdx}_${ci}_bg]`;
        groupFilters.push(
          `${currentComposite}${bgReady}overlay@${bgoTag}=${s.ox}:${s.oy}:eval=frame:shortest=1,format=yuv420p${midAfterBg}`
        );

        groupFilters.push(
          `${fgIn}crop=${s.cw}:${s.ch}:${s.cx}:${s.cy},scale@${fgsTag}=${s.fw ?? s.ow}:${s.fh ?? s.oh}:eval=frame:flags=lanczos,setsar=1${fgReady}`
        );
        const nextComp = `[dl_comp_${gIdx}_${ci}_pre]`;
        groupFilters.push(
          `${midAfterBg}${fgReady}overlay@${fgoTag}=${s.fx ?? s.ox}:${s.fy ?? s.oy}:eval=frame:shortest=1,format=yuv420p${nextComp}`
        );
        currentComposite = nextComp;
      } else {
        const cellReady = `[dl_cell_${gIdx}_${ci}]`;
        groupFilters.push(
          `${inLabel}crop@${cTag}=${s.cw}:${s.ch}:${s.cx}:${s.cy},scale@${sTag}=${s.ow}:${s.oh}:eval=frame:flags=lanczos,setsar=1${cellReady}`
        );

        const nextComp = `[dl_comp_${gIdx}_${ci}_pre]`;
        groupFilters.push(
          `${currentComposite}${cellReady}overlay@${oTag}=${s.ox}:${s.oy}:eval=frame:shortest=1,format=yuv420p${nextComp}`
        );
        currentComposite = nextComp;
      }

      if (effR > 0) {
        const corners: Array<{ key: CornerKey; x: number; y: number; tag: string }> = [
          { key: 'tl', x: s.ox, y: s.oy, tag: `dlrtl_${gIdx}_${ci}` },
          { key: 'tr', x: s.ox + s.ow - effR, y: s.oy, tag: `dlrtr_${gIdx}_${ci}` },
          { key: 'bl', x: s.ox, y: s.oy + s.oh - effR, tag: `dlrbl_${gIdx}_${ci}` },
          {
            key: 'br',
            x: s.ox + s.ow - effR,
            y: s.oy + s.oh - effR,
            tag: `dlrbr_${gIdx}_${ci}`,
          },
        ];
        for (const c of corners) {
          const cSrc = allocateCornerStream(c.key, effR, gIdx, ci);
          const cOut = `[dl_comp_${gIdx}_${ci}_${c.key}]`;
          groupFilters.push(
            `${currentComposite}${cSrc}overlay@${c.tag}=${c.x}:${c.y}:eval=frame:shortest=1,format=yuv420p${cOut}`
          );
          currentComposite = cOut;
        }
      }
    });

    const grpOut = `[dl_gout_${gIdx}]`;
    groupFilters.push(`${currentComposite}setsar=1${grpOut}`);
    groupOutLabels.push(grpOut);
  });

  // Prepend corner overlay split chains before group filters
  const cornerDurStr = (safeDur + 0.5).toFixed(3);
  for (const [cIdx, consumers] of cornerConsumers.entries()) {
    const loopChain = `[${cIdx}:v]format=yuva420p,loop=loop=-1:size=1:start=0,fps=${fps},trim=duration=${cornerDurStr},setpts=PTS-STARTPTS`;
    if (consumers.length === 1) {
      filters.push(`${loopChain}${consumers[0]}`);
    } else {
      filters.push(`${loopChain},split=${consumers.length}${consumers.join('')}`);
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
    extraInputCount: cornerInputByKey.size,
    cleanupPaths,
  };
}
