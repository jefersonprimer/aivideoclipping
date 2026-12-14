import type {
  DynamicLayoutEasing,
  PipOverlayAspectRatio,
  PipOverlayConfig,
  PipSwapBoxAspectRatio,
  PipSwapBoxConfig,
  PipSwapCustomState,
  PipSwapInitialFocus,
  PipSwapStyle,
  PipVisibilityWindow,
} from '../types/studio.ts';
import { applyEasing, lerp } from './dynamicLayoutAnimation.ts';
import {
  clamp,
  computeCoverCropRect,
  evenInt,
  type CoverCropRect,
} from './smartLayoutGeometry.ts';

export interface PipSwapTimelineBlock {
  startSec: number;
  endSec: number;
  kind: 'hold' | 'transition';
  activeBig: 'main' | 'pip';
  label: string;
}

export interface PipSwapState {
  phase: 'hold_a' | 'trans_ab' | 'hold_b' | 'trans_ba';
  /** Raw transition progress within the active phase [0..1]. */
  phaseProgress: number;
  /** Eased morph factor [0..1] between State A (0) and State B (1). */
  morphP: number;
  activeBig: 'main' | 'pip';
  holdSec: number;
  transSec: number;
  cycleSec: number;
  timelineBlocks: PipSwapTimelineBlock[];
}

export interface PipSwapBoxFrame {
  id: 'main' | 'pip';
  outX: number;
  outY: number;
  outW: number;
  outH: number;
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
  zIndex: number;
  borderRadius: number;
  borderWidth: number;
  borderColor: string;
  opacity: number;
  crop: CoverCropRect;
  isBig: boolean;
}

export interface PipSwapFrameResult {
  style: PipSwapStyle;
  canvasWidth: number;
  canvasHeight: number;
  state: PipSwapState;
  main: PipSwapBoxFrame;
  pip: PipSwapBoxFrame;
  /** True dark backdrop needed when gaps exist (floating_cards / split_swap). */
  usesCanvasBackdrop: boolean;
  /** True when visibilityWindowEnabled hides the PiP at the evaluated timestamp. */
  pipHidden?: boolean;
}

export function isPipSwapActive(pip?: PipOverlayConfig | null): boolean {
  return Boolean(
    pip?.enabled &&
      pip.animationEnabled &&
      pip.animationMode === 'swap_focus' &&
      pip.videoRelativePath
  );
}

export function sanitizePipVisibilityWindows(
  windows?: PipVisibilityWindow[] | null,
  maxDurationSec?: number
): PipVisibilityWindow[] {
  if (!Array.isArray(windows) || windows.length === 0) return [];
  const cap =
    typeof maxDurationSec === 'number' && Number.isFinite(maxDurationSec) && maxDurationSec > 0
      ? maxDurationSec
      : undefined;
  const cleaned: PipVisibilityWindow[] = [];
  for (let i = 0; i < windows.length; i++) {
    const raw = windows[i];
    if (!raw || typeof raw !== 'object') continue;
    const rawStart = Number(raw.startSec);
    const rawEnd = Number(raw.endSec);
    if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd)) continue;
    const start = Math.max(0, cap !== undefined ? Math.min(cap - 0.05, rawStart) : rawStart);
    const end = cap !== undefined ? Math.min(cap, rawEnd) : rawEnd;
    if (end <= start + 0.05) continue;
    const id =
      typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim()
        : `pip-win-${i + 1}`;
    cleaned.push({
      id,
      startSec: Number(start.toFixed(3)),
      endSec: Number(end.toFixed(3)),
    });
  }
  cleaned.sort((a, b) => a.startSec - b.startSec);
  return cleaned;
}

export function getActivePipVisibilityWindow(
  pip: PipOverlayConfig | null | undefined,
  tSec: number,
  clipDurationSec?: number
): PipVisibilityWindow | null {
  if (!pip?.enabled || !pip.visibilityWindowEnabled) return null;
  const t = Math.max(0, Number.isFinite(tSec) ? tSec : 0);
  const windows = sanitizePipVisibilityWindows(pip.visibilityWindows, clipDurationSec);
  for (const win of windows) {
    if (t >= win.startSec - 0.001 && t <= win.endSec + 0.001) {
      return win;
    }
  }
  return null;
}

export function isPipVisibleAtTime(
  pip: PipOverlayConfig | null | undefined,
  tSec: number,
  clipDurationSec?: number
): boolean {
  if (!pip?.enabled) return false;
  if (!pip.visibilityWindowEnabled) return true;
  return Boolean(getActivePipVisibilityWindow(pip, tSec, clipDurationSec));
}

export function resolvePipPlaybackTimeSec(params: {
  pip: PipOverlayConfig;
  relTimeSec: number;
  pipDurationSec?: number;
  clipDurationSec?: number;
}): number {
  const { pip, relTimeSec, pipDurationSec = 0, clipDurationSec } = params;
  const rel = Math.max(0, Number.isFinite(relTimeSec) ? relTimeSec : 0);
  let effective = rel;
  if (pip.visibilityWindowEnabled && pip.visibilitySyncMode === 'from_window_start') {
    const windows = sanitizePipVisibilityWindows(pip.visibilityWindows, clipDurationSec);
    if (windows.length > 0) {
      effective = Math.max(0, rel - windows[0].startSec);
    }
  }
  if (pipDurationSec > 0) {
    return pip.loopVideo !== false
      ? effective % pipDurationSec
      : Math.min(effective, pipDurationSec);
  }
  return effective;
}

export function buildPipVisibilityEnableExpr(
  pip: PipOverlayConfig | null | undefined,
  clipDurationSec?: number,
  offsetSec: number = 0
): string | undefined {
  if (!pip?.visibilityWindowEnabled) return undefined;
  const windows = sanitizePipVisibilityWindows(pip.visibilityWindows, clipDurationSec);
  if (windows.length === 0) return '0';
  const offset = Number.isFinite(offsetSec) && offsetSec > 0 ? offsetSec : 0;
  return windows
    .map((w) => `between(t,${(w.startSec + offset).toFixed(3)},${(w.endSec + offset).toFixed(3)})`)
    .join('+');
}

export function resolvePipCornerAspectNumeric(
  ratio: PipOverlayAspectRatio,
  srcW?: number,
  srcH?: number
): number {
  switch (ratio) {
    case '16:9':
      return 16 / 9;
    case '9:16':
      return 9 / 16;
    case '1:1':
      return 1;
    case '4:5':
      return 4 / 5;
    case 'original':
    default:
      if (srcW && srcH && srcW > 0 && srcH > 0) {
        return srcW / srcH;
      }
      return 16 / 9;
  }
}

export function resolveSwapBoxAspectNumeric(
  ratio: PipSwapBoxAspectRatio | undefined,
  srcW?: number,
  srcH?: number
): number | null {
  if (!ratio || ratio === 'free') return null;
  return resolvePipCornerAspectNumeric(ratio, srcW, srcH);
}

/**
 * Computes normalized canvas { x, y, width, height } for a box keeping a target aspect ratio,
 * centered around its current center and clamped inside [0..1].
 */
export function fitBoxToAspectRatio(params: {
  box: PipSwapBoxConfig;
  targetAspect: PipSwapBoxAspectRatio;
  canvasWidth: number;
  canvasHeight: number;
  srcWidth?: number;
  srcHeight?: number;
}): PipSwapBoxConfig {
  const { box, targetAspect, canvasWidth, canvasHeight, srcWidth, srcHeight } = params;
  if (targetAspect === 'free') {
    return { ...box, aspectRatio: 'free' };
  }
  const numericAspect = resolveSwapBoxAspectNumeric(targetAspect, srcWidth, srcHeight);
  if (!numericAspect || numericAspect <= 0) {
    return { ...box, aspectRatio: targetAspect };
  }
  const canvasRatio = Math.max(0.1, canvasWidth / Math.max(1, canvasHeight));
  // In normalized coords: (w * canvasWidth) / (h * canvasHeight) = numericAspect
  // => w / h = numericAspect / canvasRatio
  const normRatio = numericAspect / canvasRatio;

  const cx = clamp(box.x + box.width / 2, 0.05, 0.95);
  const cy = clamp(box.y + box.height / 2, 0.05, 0.95);

  let w = clamp(box.width, 0.08, 1);
  let h = w / normRatio;
  if (h > 1) {
    h = 0.96;
    w = h * normRatio;
  }
  if (h < 0.08) {
    h = 0.1;
    w = h * normRatio;
  }
  if (w > 1) {
    w = 0.96;
    h = w / normRatio;
  }
  w = clamp(Number(w.toFixed(3)), 0.08, 1);
  h = clamp(Number(h.toFixed(3)), 0.08, 1);
  const x = clamp(Number((cx - w / 2).toFixed(3)), 0, Math.max(0, 1 - w));
  const y = clamp(Number((cy - h / 2).toFixed(3)), 0, Math.max(0, 1 - h));
  return {
    ...box,
    x,
    y,
    width: w,
    height: h,
    aspectRatio: targetAspect,
  };
}

export function resizeSwapBoxProportionally(params: {
  box: PipSwapBoxConfig;
  nextWidth: number;
  canvasWidth: number;
  canvasHeight: number;
  srcWidth?: number;
  srcHeight?: number;
}): PipSwapBoxConfig {
  const { box, nextWidth, canvasWidth, canvasHeight, srcWidth, srcHeight } = params;
  const cx = clamp(box.x + box.width / 2, 0.04, 0.96);
  const cy = clamp(box.y + box.height / 2, 0.04, 0.96);
  const ratio = box.aspectRatio ?? 'free';

  if (ratio !== 'free') {
    const numericAspect = resolveSwapBoxAspectNumeric(ratio, srcWidth, srcHeight);
    if (numericAspect && numericAspect > 0) {
      const canvasRatio = Math.max(0.1, canvasWidth / Math.max(1, canvasHeight));
      const normRatio = numericAspect / canvasRatio;
      let w = clamp(nextWidth, 0.08, 1);
      let h = w / normRatio;
      if (h > 1) {
        h = 1;
        w = h * normRatio;
      }
      if (h < 0.08) {
        h = 0.08;
        w = h * normRatio;
      }
      if (w > 1) {
        w = 1;
        h = w / normRatio;
      }
      w = clamp(Number(w.toFixed(3)), 0.08, 1);
      h = clamp(Number(h.toFixed(3)), 0.08, 1);
      const x = clamp(Number((cx - w / 2).toFixed(3)), 0, Math.max(0, 1 - w));
      const y = clamp(Number((cy - h / 2).toFixed(3)), 0, Math.max(0, 1 - h));
      return { ...box, x, y, width: w, height: h };
    }
  }

  const prevW = Math.max(0.08, box.width);
  const scale = clamp(nextWidth, 0.08, 1) / prevW;
  const w = clamp(Number((box.width * scale).toFixed(3)), 0.08, 1);
  const h = clamp(Number((box.height * scale).toFixed(3)), 0.08, 1);
  const x = clamp(Number((cx - w / 2).toFixed(3)), 0, Math.max(0, 1 - w));
  const y = clamp(Number((cy - h / 2).toFixed(3)), 0, Math.max(0, 1 - h));
  return { ...box, x, y, width: w, height: h };
}

export function sanitizePipSwapBoxConfig(
  raw?: Partial<PipSwapBoxConfig> | null,
  fallback?: PipSwapBoxConfig
): PipSwapBoxConfig {
  const fb: PipSwapBoxConfig = fallback ?? {
    x: 0.04,
    y: 0.12,
    width: 0.4,
    height: 0.4,
    aspectRatio: 'free',
    borderRadius: 16,
    zIndex: 1,
  };
  if (!raw || typeof raw !== 'object') return { ...fb };

  const num = (v: unknown, min: number, max: number, d: number) => {
    const p = Number(v);
    return Number.isFinite(p) ? Math.max(min, Math.min(max, p)) : d;
  };

  const width = Number(num(raw.width, 0.08, 1.0, fb.width).toFixed(3));
  const height = Number(num(raw.height, 0.08, 1.0, fb.height).toFixed(3));
  const x = Number(num(raw.x, 0, Math.max(0, 1 - width), fb.x).toFixed(3));
  const y = Number(num(raw.y, 0, Math.max(0, 1 - height), fb.y).toFixed(3));

  const validRatios = new Set<PipSwapBoxAspectRatio>([
    'free',
    'original',
    '16:9',
    '9:16',
    '1:1',
    '4:5',
  ]);
  const aspectRatio: PipSwapBoxAspectRatio =
    raw.aspectRatio && validRatios.has(raw.aspectRatio)
      ? raw.aspectRatio
      : fb.aspectRatio ?? 'free';

  return {
    x,
    y,
    width,
    height,
    aspectRatio,
    borderRadius: Math.round(num(raw.borderRadius, 0, 48, fb.borderRadius ?? 16)),
    zIndex: Math.round(num(raw.zIndex, 1, 20, fb.zIndex ?? 1)),
  };
}

export function buildDefaultPipSwapCustomStates(params: {
  outW: number;
  outH: number;
  mainSrcW?: number;
  mainSrcH?: number;
  pipSrcW?: number;
  pipSrcH?: number;
  initialFocus?: PipSwapInitialFocus;
  borderRadius?: number;
}): { stateA: PipSwapCustomState; stateB: PipSwapCustomState } {
  const {
    outW,
    outH,
    mainSrcW = 1920,
    mainSrcH = 1080,
    pipSrcW = 1280,
    pipSrcH = 720,
    initialFocus = 'pip_first',
    borderRadius = 16,
  } = params;
  const r = Math.max(0, Math.min(48, Math.round(borderRadius)));
  const isHorizontal = outW > outH;

  const makeBox = (
    x: number,
    y: number,
    w: number,
    ratio: PipSwapBoxAspectRatio,
    srcW: number,
    srcH: number,
    zIndex: number
  ): PipSwapBoxConfig => {
    const numAspect = resolveSwapBoxAspectNumeric(ratio, srcW, srcH);
    const canvasRatio = Math.max(0.1, outW / Math.max(1, outH));
    let width = clamp(w, 0.12, 0.96);
    let height = numAspect ? width / (numAspect / canvasRatio) : width;
    if (height > 0.92) {
      height = 0.92;
      if (numAspect) width = height * (numAspect / canvasRatio);
    }
    const cx = clamp(x, 0, Math.max(0, 1 - width));
    const cy = clamp(y, 0, Math.max(0, 1 - height));
    return {
      x: Number(cx.toFixed(3)),
      y: Number(cy.toFixed(3)),
      width: Number(width.toFixed(3)),
      height: Number(height.toFixed(3)),
      aspectRatio: ratio,
      borderRadius: r,
      zIndex,
    };
  };

  if (isHorizontal) {
    // 16:9 Horizontal React layout: Webcam 1:1 on Left + Reaction video 16:9 on Right
    const stateA: PipSwapCustomState =
      initialFocus === 'main_first'
        ? {
            pip: makeBox(0.025, 0.12, 0.30, '1:1', pipSrcW, pipSrcH, 2),
            main: makeBox(0.35, 0.12, 0.625, '16:9', mainSrcW, mainSrcH, 1),
          }
        : {
            pip: makeBox(0.025, 0.08, 0.50, '1:1', pipSrcW, pipSrcH, 2),
            main: makeBox(0.55, 0.12, 0.425, '16:9', mainSrcW, mainSrcH, 1),
          };
    const stateB: PipSwapCustomState =
      initialFocus === 'main_first'
        ? {
            pip: makeBox(0.025, 0.08, 0.50, '1:1', pipSrcW, pipSrcH, 2),
            main: makeBox(0.55, 0.12, 0.425, '16:9', mainSrcW, mainSrcH, 1),
          }
        : {
            pip: makeBox(0.025, 0.12, 0.30, '1:1', pipSrcW, pipSrcH, 2),
            main: makeBox(0.35, 0.12, 0.625, '16:9', mainSrcW, mainSrcH, 1),
          };
    return { stateA, stateB };
  }

  // Vertical (9:16 / 4:5 / 1:1): clean aspect-respecting Top & Bottom cards (never stretched!)
  const stateA: PipSwapCustomState =
    initialFocus === 'main_first'
      ? {
          pip: makeBox(0.05, 0.05, 0.44, '1:1', pipSrcW, pipSrcH, 2),
          main: makeBox(0.04, 0.36, 0.92, '16:9', mainSrcW, mainSrcH, 1),
        }
      : {
          pip: makeBox(0.05, 0.05, 0.88, '1:1', pipSrcW, pipSrcH, 2),
          main: makeBox(0.08, 0.62, 0.84, '16:9', mainSrcW, mainSrcH, 1),
        };
  const stateB: PipSwapCustomState =
    initialFocus === 'main_first'
      ? {
          pip: makeBox(0.05, 0.05, 0.88, '1:1', pipSrcW, pipSrcH, 2),
          main: makeBox(0.08, 0.62, 0.84, '16:9', mainSrcW, mainSrcH, 1),
        }
      : {
          pip: makeBox(0.05, 0.05, 0.44, '1:1', pipSrcW, pipSrcH, 2),
          main: makeBox(0.04, 0.36, 0.92, '16:9', mainSrcW, mainSrcH, 1),
        };
  return { stateA, stateB };
}

export function evaluatePipSwapState(params: {
  tSec: number;
  durationSec: number;
  pip: PipOverlayConfig;
}): PipSwapState {
  const { tSec, durationSec, pip } = params;
  const safeDur = Math.max(0.5, durationSec || 10);
  const holdSec = clamp(Number(pip.swapIntervalSec ?? 5), 1, 60);
  const transSec = clamp(Number(pip.swapTransitionSec ?? 0.85), 0.2, 3.0);
  const easing: DynamicLayoutEasing = pip.swapEasing ?? 'ease-in-out';
  const initialFocus: PipSwapInitialFocus = pip.swapInitialFocus ?? 'pip_first';
  const cycleSec = 2 * holdSec + 2 * transSec;

  const customFirstIsPip =
    pip.swapStyle === 'custom' && pip.swapStateA
      ? pip.swapStateA.pip.width * pip.swapStateA.pip.height >=
        pip.swapStateA.main.width * pip.swapStateA.main.height
      : initialFocus === 'pip_first';
  const firstBig: 'main' | 'pip' = customFirstIsPip ? 'pip' : 'main';
  const secondBig: 'main' | 'pip' = firstBig === 'pip' ? 'main' : 'pip';
  const firstLabel =
    pip.swapStyle === 'custom'
      ? 'Estado A'
      : firstBig === 'pip'
        ? 'PiP Grande'
        : 'Principal Grande';
  const secondLabel =
    pip.swapStyle === 'custom'
      ? 'Estado B'
      : secondBig === 'pip'
        ? 'PiP Grande'
        : 'Principal Grande';

  const timelineBlocks: PipSwapTimelineBlock[] = [];
  let cursor = 0;
  let guard = 0;
  while (cursor < safeDur - 0.02 && guard < 240) {
    guard++;
    const segs: Array<{ len: number; kind: 'hold' | 'transition'; activeBig: 'main' | 'pip'; label: string }> = [
      { len: holdSec, kind: 'hold', activeBig: firstBig, label: firstLabel },
      { len: transSec, kind: 'transition', activeBig: secondBig, label: 'Troca' },
      { len: holdSec, kind: 'hold', activeBig: secondBig, label: secondLabel },
      { len: transSec, kind: 'transition', activeBig: firstBig, label: 'Troca' },
    ];
    for (const seg of segs) {
      if (cursor >= safeDur - 0.01) break;
      const nextEnd = Math.min(safeDur, cursor + seg.len);
      timelineBlocks.push({
        startSec: cursor,
        endSec: nextEnd,
        kind: seg.kind,
        activeBig: seg.activeBig,
        label: seg.label,
      });
      cursor = nextEnd;
    }
  }

  const clampedT = Math.max(0, tSec);
  const localT = ((clampedT % cycleSec) + cycleSec) % cycleSec;

  if (localT < holdSec) {
    return {
      phase: 'hold_a',
      phaseProgress: holdSec > 0 ? localT / holdSec : 0,
      morphP: 0,
      activeBig: firstBig,
      holdSec,
      transSec,
      cycleSec,
      timelineBlocks,
    };
  }
  if (localT < holdSec + transSec) {
    const raw = clamp((localT - holdSec) / transSec, 0, 1);
    const eased = applyEasing(raw, easing);
    return {
      phase: 'trans_ab',
      phaseProgress: raw,
      morphP: eased,
      activeBig: raw < 0.5 ? firstBig : secondBig,
      holdSec,
      transSec,
      cycleSec,
      timelineBlocks,
    };
  }
  if (localT < 2 * holdSec + transSec) {
    const startB = holdSec + transSec;
    return {
      phase: 'hold_b',
      phaseProgress: holdSec > 0 ? (localT - startB) / holdSec : 0,
      morphP: 1,
      activeBig: secondBig,
      holdSec,
      transSec,
      cycleSec,
      timelineBlocks,
    };
  }
  const startBA = 2 * holdSec + transSec;
  const raw = clamp((localT - startBA) / transSec, 0, 1);
  const eased = applyEasing(raw, easing);
  return {
    phase: 'trans_ba',
    phaseProgress: raw,
    morphP: 1 - eased,
    activeBig: raw < 0.5 ? secondBig : firstBig,
    holdSec,
    transSec,
    cycleSec,
    timelineBlocks,
  };
}

function finalizeBox(params: {
  id: 'main' | 'pip';
  x: number;
  y: number;
  w: number;
  h: number;
  outW: number;
  outH: number;
  srcW: number;
  srcH: number;
  offsetX: number;
  zIndex: number;
  borderRadius: number;
  borderWidth: number;
  borderColor: string;
  opacity: number;
  isBig: boolean;
  roundToEven: boolean;
}): PipSwapBoxFrame {
  const {
    id,
    outW,
    outH,
    srcW,
    srcH,
    offsetX,
    zIndex,
    borderRadius,
    borderWidth,
    borderColor,
    opacity,
    isBig,
    roundToEven,
  } = params;

  const w = roundToEven
    ? Math.min(outW, evenInt(clamp(params.w, 16, outW), 16))
    : clamp(params.w, 16, outW);
  const h = roundToEven
    ? Math.min(outH, evenInt(clamp(params.h, 16, outH), 16))
    : clamp(params.h, 16, outH);
  const x = roundToEven
    ? clamp(Math.round(params.x / 2) * 2, 0, outW - w)
    : clamp(params.x, 0, outW - w);
  const y = roundToEven
    ? clamp(Math.round(params.y / 2) * 2, 0, outH - h)
    : clamp(params.y, 0, outH - h);

  const crop = computeCoverCropRect({
    srcWidth: Math.max(2, srcW),
    srcHeight: Math.max(2, srcH),
    targetWidth: w,
    targetHeight: h,
    roi: Math.abs(offsetX - 0.5) > 0.005 ? { offsetX: offsetX - 0.5 } : undefined,
    roundToEven,
  });

  return {
    id,
    outX: x,
    outY: y,
    outW: w,
    outH: h,
    leftPct: (x / Math.max(1, outW)) * 100,
    topPct: (y / Math.max(1, outH)) * 100,
    widthPct: (w / Math.max(1, outW)) * 100,
    heightPct: (h / Math.max(1, outH)) * 100,
    zIndex,
    borderRadius: Math.max(0, Math.min(Math.floor(Math.min(w, h) / 2), borderRadius)),
    borderWidth,
    borderColor,
    opacity,
    crop,
    isBig,
  };
}

export function evaluatePipSwapFrame(params: {
  pip: PipOverlayConfig;
  outW: number;
  outH: number;
  mainSrcW: number;
  mainSrcH: number;
  pipSrcW: number;
  pipSrcH: number;
  mainCropOffsetX?: number;
  mainBorderWidth?: number;
  mainBorderColor?: string;
  mainHasBorderImage?: boolean;
  tSec: number;
  durationSec: number;
  roundToEven?: boolean;
}): PipSwapFrameResult {
  const {
    pip,
    outW,
    outH,
    mainSrcW,
    mainSrcH,
    pipSrcW,
    pipSrcH,
    mainCropOffsetX = 0.5,
    mainBorderWidth = 0,
    mainBorderColor = '#FFFFFF',
    mainHasBorderImage = false,
    tSec,
    durationSec,
    roundToEven = false,
  } = params;

  const style: PipSwapStyle = pip.swapStyle ?? 'floating_cards';
  const initialFocus: PipSwapInitialFocus = pip.swapInitialFocus ?? 'pip_first';
  const easing: DynamicLayoutEasing = pip.swapEasing ?? 'ease-in-out';

  const activeVisWin = pip.visibilityWindowEnabled
    ? getActivePipVisibilityWindow(pip, tSec, durationSec)
    : null;
  const isHiddenByWindow = Boolean(pip.visibilityWindowEnabled && !activeVisWin);
  const stateTSec =
    pip.visibilityWindowEnabled && activeVisWin
      ? Math.max(0, tSec - activeVisWin.startSec)
      : tSec;
  const state = evaluatePipSwapState({ tSec: stateTSec, durationSec, pip });

  if (isHiddenByWindow) {
    return {
      style,
      canvasWidth: outW,
      canvasHeight: outH,
      state,
      usesCanvasBackdrop: false,
      pipHidden: true,
      main: finalizeBox({
        id: 'main',
        x: 0,
        y: 0,
        w: outW,
        h: outH,
        outW,
        outH,
        srcW: mainSrcW,
        srcH: mainSrcH,
        offsetX: mainCropOffsetX,
        zIndex: 20,
        borderRadius: 0,
        borderWidth: 0,
        borderColor: mainBorderColor || '#FFFFFF',
        opacity: 1,
        isBig: true,
        roundToEven,
      }),
      pip: finalizeBox({
        id: 'pip',
        x: 0,
        y: 0,
        w: 16,
        h: 16,
        outW,
        outH,
        srcW: pipSrcW,
        srcH: pipSrcH,
        offsetX: 0.5,
        zIndex: 0,
        borderRadius: 0,
        borderWidth: 0,
        borderColor: pip.borderColor || '#FFFFFF',
        opacity: 0,
        isBig: false,
        roundToEven,
      }),
    };
  }

  const minSide = Math.min(outW, outH);
  const scaleFactor = minSide / 1080;

  if (style === 'pip_corner') {
    const cornerRatio = resolvePipCornerAspectNumeric(pip.aspectRatio, pipSrcW, pipSrcH);
    const cornerW = clamp(Number(pip.width ?? 0.34), 0.14, 0.7) * outW;
    const cornerH = Math.min(outH * 0.72, Math.max(24, cornerW / Math.max(0.25, cornerRatio)));
    const cornerX = clamp(Number(pip.x ?? 0.62) * outW, 0, Math.max(0, outW - cornerW));
    const cornerY = clamp(Number(pip.y ?? 0.08) * outH, 0, Math.max(0, outH - cornerH));
    const cornerRadius = Math.max(
      0,
      Math.round((pip.borderRadius ?? 18) * scaleFactor)
    );
    const cornerBorderW = Math.max(0, Math.round((pip.borderWidth ?? 2) * scaleFactor));

    type BoxTarget = {
      x: number;
      y: number;
      w: number;
      h: number;
      z: number;
      r: number;
      bw: number;
      op: number;
      big: boolean;
    };

    const firstIsPip = initialFocus === 'pip_first';
    const boxFirst: BoxTarget = {
      x: 0,
      y: 0,
      w: outW,
      h: outH,
      z: 1,
      r: 0,
      bw: 0,
      op: 1,
      big: true,
    };
    const boxSecond: BoxTarget = {
      x: cornerX,
      y: cornerY,
      w: cornerW,
      h: cornerH,
      z: 18,
      r: cornerRadius,
      bw: cornerBorderW,
      op: pip.opacity ?? 1,
      big: false,
    };

    let firstState: BoxTarget = { ...boxFirst };
    let secondState: BoxTarget = { ...boxSecond };

    const computeCornerTransition = (
      outgoingBig: 'first' | 'second',
      rawProg: number
    ) => {
      // Half 1 (0..0.5): current corner expands smoothly to fullscreen on top
      // Half 2 (0.5..1): previous fullscreen appears cleanly scaling into the corner on top
      if (rawProg < 0.5) {
        const u = applyEasing(clamp(rawProg * 2, 0, 1), easing);
        const expandingCorner: BoxTarget = {
          x: lerp(cornerX, 0, u),
          y: lerp(cornerY, 0, u),
          w: lerp(cornerW, outW, u),
          h: lerp(cornerH, outH, u),
          z: 18,
          r: lerp(cornerRadius, 0, u),
          bw: lerp(cornerBorderW, 0, u),
          op: lerp(pip.opacity ?? 1, 1, u),
          big: u >= 0.5,
        };
        const underFull: BoxTarget = { ...boxFirst, z: 1, big: u < 0.5 };
        if (outgoingBig === 'first') {
          firstState = underFull;
          secondState = expandingCorner;
        } else {
          secondState = underFull;
          firstState = expandingCorner;
        }
      } else {
        const v = applyEasing(clamp((rawProg - 0.5) * 2, 0, 1), easing);
        const sc = lerp(0.18, 1, v);
        const curW = cornerW * sc;
        const curH = cornerH * sc;
        const cx = cornerX + cornerW / 2;
        const cy = cornerY + cornerH / 2;
        const arrivingCorner: BoxTarget = {
          x: cx - curW / 2,
          y: cy - curH / 2,
          w: curW,
          h: curH,
          z: 18,
          r: cornerRadius * sc,
          bw: cornerBorderW,
          op: (pip.opacity ?? 1) * clamp(v * 2, 0.15, 1),
          big: false,
        };
        const underFull: BoxTarget = { ...boxFirst, z: 1, big: true };
        if (outgoingBig === 'first') {
          firstState = arrivingCorner;
          secondState = underFull;
        } else {
          secondState = arrivingCorner;
          firstState = underFull;
        }
      }
    };

    if (state.phase === 'hold_a') {
      firstState = { ...boxFirst };
      secondState = { ...boxSecond };
    } else if (state.phase === 'hold_b') {
      firstState = { ...boxSecond };
      secondState = { ...boxFirst };
    } else if (state.phase === 'trans_ab') {
      computeCornerTransition('first', state.phaseProgress);
    } else {
      computeCornerTransition('second', state.phaseProgress);
    }

    const mainT = firstIsPip ? secondState : firstState;
    const pipT = firstIsPip ? firstState : secondState;
    const pipCornerBorderW = pip.swapBorderBySize
      ? pipT.big || !pip.borderImageRelativePath
        ? cornerBorderW
        : 0
      : Math.round(pipT.bw);

    return {
      style,
      canvasWidth: outW,
      canvasHeight: outH,
      state,
      usesCanvasBackdrop: false,
      main: finalizeBox({
        id: 'main',
        x: mainT.x,
        y: mainT.y,
        w: mainT.w,
        h: mainT.h,
        outW,
        outH,
        srcW: mainSrcW,
        srcH: mainSrcH,
        offsetX: mainCropOffsetX,
        zIndex: mainT.z,
        borderRadius: Math.round(mainT.r),
        borderWidth: Math.round(mainT.bw),
        borderColor: pip.borderColor || '#FFFFFF',
        opacity: mainT.op,
        isBig: mainT.big,
        roundToEven,
      }),
      pip: finalizeBox({
        id: 'pip',
        x: pipT.x,
        y: pipT.y,
        w: pipT.w,
        h: pipT.h,
        outW,
        outH,
        srcW: pipSrcW,
        srcH: pipSrcH,
        offsetX: 0.5,
        zIndex: pipT.z,
        borderRadius: Math.round(pipT.r),
        borderWidth: pipCornerBorderW,
        borderColor: pip.borderColor || '#FFFFFF',
        opacity: pipT.op,
        isBig: pipT.big,
        roundToEven,
      }),
    };
  }

  if (style === 'custom') {
    const defaults = buildDefaultPipSwapCustomStates({
      outW,
      outH,
      mainSrcW,
      mainSrcH,
      pipSrcW,
      pipSrcH,
      initialFocus,
      borderRadius: pip.borderRadius ?? 16,
    });
    const stA: PipSwapCustomState = {
      main: sanitizePipSwapBoxConfig(pip.swapStateA?.main, defaults.stateA.main),
      pip: sanitizePipSwapBoxConfig(pip.swapStateA?.pip, defaults.stateA.pip),
    };
    const stB: PipSwapCustomState = {
      main: sanitizePipSwapBoxConfig(pip.swapStateB?.main, defaults.stateB.main),
      pip: sanitizePipSwapBoxConfig(pip.swapStateB?.pip, defaults.stateB.pip),
    };

    const p = state.morphP;
    const mX = lerp(stA.main.x, stB.main.x, p) * outW;
    const mY = lerp(stA.main.y, stB.main.y, p) * outH;
    const mW = lerp(stA.main.width, stB.main.width, p) * outW;
    const mH = lerp(stA.main.height, stB.main.height, p) * outH;
    const mR = Math.round(
      lerp(stA.main.borderRadius ?? 16, stB.main.borderRadius ?? 16, p) * scaleFactor
    );

    const pX = lerp(stA.pip.x, stB.pip.x, p) * outW;
    const pY = lerp(stA.pip.y, stB.pip.y, p) * outH;
    const pW = lerp(stA.pip.width, stB.pip.width, p) * outW;
    const pH = lerp(stA.pip.height, stB.pip.height, p) * outH;
    const pR = Math.round(
      lerp(stA.pip.borderRadius ?? 16, stB.pip.borderRadius ?? 16, p) * scaleFactor
    );

    const activeSt = p < 0.5 ? stA : stB;
    const mZ = activeSt.main.zIndex ?? 1;
    const pZ = activeSt.pip.zIndex ?? 2;
    const mainArea = mW * mH;
    const pipArea = pW * pH;

    const customMainBorderW = mainHasBorderImage
      ? 0
      : Math.max(0, Math.round(clamp(Number(mainBorderWidth ?? 0), 0, 24) * scaleFactor));
    const rawCustomPipBorderW = Math.max(
      0,
      Math.round(clamp(Number(pip.borderWidth ?? 0), 0, 24) * scaleFactor)
    );
    const customPipIsBig = pipArea >= mainArea;
    const customPipBorderW = pip.swapBorderBySize
      ? customPipIsBig || !pip.borderImageRelativePath
        ? rawCustomPipBorderW
        : 0
      : pip.borderImageRelativePath
        ? 0
        : rawCustomPipBorderW;

    return {
      style,
      canvasWidth: outW,
      canvasHeight: outH,
      state,
      usesCanvasBackdrop: true,
      main: finalizeBox({
        id: 'main',
        x: mX,
        y: mY,
        w: mW,
        h: mH,
        outW,
        outH,
        srcW: mainSrcW,
        srcH: mainSrcH,
        offsetX: mainCropOffsetX,
        zIndex: mZ,
        borderRadius: mR,
        borderWidth: customMainBorderW,
        borderColor: mainBorderColor || '#FFFFFF',
        opacity: 1,
        isBig: mainArea >= pipArea,
        roundToEven,
      }),
      pip: finalizeBox({
        id: 'pip',
        x: pX,
        y: pY,
        w: pW,
        h: pH,
        outW,
        outH,
        srcW: pipSrcW,
        srcH: pipSrcH,
        offsetX: 0.5,
        zIndex: pZ,
        borderRadius: pR,
        borderWidth: customPipBorderW,
        borderColor: pip.borderColor || '#FFFFFF',
        opacity: pip.opacity ?? 1,
        isBig: customPipIsBig,
        roundToEven,
      }),
    };
  }

  // 'floating_cards' or 'split_swap' -> non-overlapping dual dynamic containers
  const isFloating = style === 'floating_cards';
  const bigShare = clamp(Number(pip.swapBigShare ?? 0.68), 0.55, 0.82);
  const smallShare = 1 - bigShare;
  const share0 = lerp(bigShare, smallShare, state.morphP);
  const share1 = 1 - share0;

  const pad = isFloating ? Math.round(minSide * 0.022) : 0;
  const gap = isFloating ? Math.round(minSide * 0.018) : 0;
  const cardRadius = isFloating
    ? Math.max(8, Math.round((pip.borderRadius ?? 18) * scaleFactor))
    : 0;

  const isHorizontal = outW > outH;
  let slot0Rect: { x: number; y: number; w: number; h: number };
  let slot1Rect: { x: number; y: number; w: number; h: number };

  if (isHorizontal) {
    const availW = Math.max(32, outW - 2 * pad - gap);
    const innerH = Math.max(16, outH - 2 * pad);
    const w0 = availW * share0;
    const w1 = Math.max(16, availW - w0);
    slot0Rect = { x: pad, y: pad, w: w0, h: innerH };
    slot1Rect = { x: pad + w0 + gap, y: pad, w: w1, h: innerH };
  } else {
    const availH = Math.max(32, outH - 2 * pad - gap);
    const innerW = Math.max(16, outW - 2 * pad);
    const h0 = availH * share0;
    const h1 = Math.max(16, availH - h0);
    slot0Rect = { x: pad, y: pad, w: innerW, h: h0 };
    slot1Rect = { x: pad, y: pad + h0 + gap, w: innerW, h: h1 };
  }

  const firstIsPip = initialFocus === 'pip_first';
  const mainRect = firstIsPip ? slot1Rect : slot0Rect;
  const pipRect = firstIsPip ? slot0Rect : slot1Rect;
  const mainShare = firstIsPip ? share1 : share0;
  const pipShare = firstIsPip ? share0 : share1;

  const cardMainBorderW = mainHasBorderImage
    ? 0
    : Math.max(0, Math.round(clamp(Number(mainBorderWidth ?? 0), 0, 24) * scaleFactor));
  const rawCardPipBorderW = Math.max(
    0,
    Math.round(clamp(Number(pip.borderWidth ?? 0), 0, 24) * scaleFactor)
  );
  const cardPipIsBig = pipShare >= mainShare;
  const cardPipBorderW = pip.swapBorderBySize
    ? cardPipIsBig || !pip.borderImageRelativePath
      ? rawCardPipBorderW
      : 0
    : pip.borderImageRelativePath
      ? 0
      : rawCardPipBorderW;

  return {
    style,
    canvasWidth: outW,
    canvasHeight: outH,
    state,
    usesCanvasBackdrop: isFloating,
    main: finalizeBox({
      id: 'main',
      x: mainRect.x,
      y: mainRect.y,
      w: mainRect.w,
      h: mainRect.h,
      outW,
      outH,
      srcW: mainSrcW,
      srcH: mainSrcH,
      offsetX: mainCropOffsetX,
      zIndex: 1,
      borderRadius: cardRadius,
      borderWidth: cardMainBorderW,
      borderColor: mainBorderColor || '#FFFFFF',
      opacity: 1,
      isBig: mainShare >= pipShare,
      roundToEven,
    }),
    pip: finalizeBox({
      id: 'pip',
      x: pipRect.x,
      y: pipRect.y,
      w: pipRect.w,
      h: pipRect.h,
      outW,
      outH,
      srcW: pipSrcW,
      srcH: pipSrcH,
      offsetX: 0.5,
      zIndex: 2,
      borderRadius: cardRadius,
      borderWidth: cardPipBorderW,
      borderColor: pip.borderColor || '#FFFFFF',
      opacity: pip.opacity ?? 1,
      isBig: cardPipIsBig,
      roundToEven,
    }),
  };
}

export type PipSwapPresetId =
  | 'webcam_1x1_react_above'
  | 'react_16x9_webcam_above'
  | 'fullscreen_pip'
  | 'cards_stacked';

export function materializePipSwapCustomStates(params: {
  pip: PipOverlayConfig;
  outW: number;
  outH: number;
  mainSrcW: number;
  mainSrcH: number;
  pipSrcW: number;
  pipSrcH: number;
  durationSec: number;
}): { stateA: PipSwapCustomState; stateB: PipSwapCustomState } {
  const {
    pip,
    outW,
    outH,
    mainSrcW,
    mainSrcH,
    pipSrcW,
    pipSrcH,
    durationSec,
  } = params;

  const defaults = buildDefaultPipSwapCustomStates({
    outW,
    outH,
    mainSrcW,
    mainSrcH,
    pipSrcW,
    pipSrcH,
    initialFocus: pip.swapInitialFocus ?? 'pip_first',
    borderRadius: pip.borderRadius ?? 16,
  });

  if ((pip.swapStyle ?? 'floating_cards') === 'custom' && pip.swapStateA && pip.swapStateB) {
    return {
      stateA: {
        main: sanitizePipSwapBoxConfig(pip.swapStateA.main, defaults.stateA.main),
        pip: sanitizePipSwapBoxConfig(pip.swapStateA.pip, defaults.stateA.pip),
      },
      stateB: {
        main: sanitizePipSwapBoxConfig(pip.swapStateB.main, defaults.stateB.main),
        pip: sanitizePipSwapBoxConfig(pip.swapStateB.pip, defaults.stateB.pip),
      },
    };
  }

  const holdSec = clamp(Number(pip.swapIntervalSec ?? 5), 1, 60);
  const transSec = clamp(Number(pip.swapTransitionSec ?? 0.85), 0.2, 3.0);
  const minSide = Math.max(1, Math.min(outW, outH));
  const scaleFactor = Math.max(0.1, minSide / 1080);

  const frameToState = (frame: PipSwapFrameResult): PipSwapCustomState => {
    const mFront = frame.main.zIndex > frame.pip.zIndex;
    const toBox = (
      box: PipSwapBoxFrame,
      aspectRatio: PipSwapBoxAspectRatio,
      zIndex: number
    ): PipSwapBoxConfig =>
      sanitizePipSwapBoxConfig({
        x: box.outX / Math.max(1, outW),
        y: box.outY / Math.max(1, outH),
        width: box.outW / Math.max(1, outW),
        height: box.outH / Math.max(1, outH),
        aspectRatio,
        borderRadius: Math.round(box.borderRadius / scaleFactor),
        zIndex,
      });

    const isCorner = frame.style === 'pip_corner';
    const mainAspect: PipSwapBoxAspectRatio =
      isCorner && !frame.main.isBig ? pip.aspectRatio : 'free';
    const pipAspect: PipSwapBoxAspectRatio =
      isCorner && !frame.pip.isBig ? pip.aspectRatio : 'free';

    return {
      main: toBox(frame.main, mainAspect, mFront ? 2 : 1),
      pip: toBox(frame.pip, pipAspect, mFront ? 1 : 2),
    };
  };

  const evalA = evaluatePipSwapFrame({
    pip,
    outW,
    outH,
    mainSrcW,
    mainSrcH,
    pipSrcW,
    pipSrcH,
    tSec: 0,
    durationSec,
    roundToEven: false,
  });
  const evalB = evaluatePipSwapFrame({
    pip,
    outW,
    outH,
    mainSrcW,
    mainSrcH,
    pipSrcW,
    pipSrcH,
    tSec: holdSec + transSec + 0.05,
    durationSec,
    roundToEven: false,
  });

  return {
    stateA: frameToState(evalA),
    stateB: frameToState(evalB),
  };
}

export function buildPipSwapPresetStates(params: {
  presetId: PipSwapPresetId;
  outW: number;
  outH: number;
  mainSrcW?: number;
  mainSrcH?: number;
  pipSrcW?: number;
  pipSrcH?: number;
  borderRadius?: number;
}): { stateA: PipSwapCustomState; stateB: PipSwapCustomState } {
  const {
    presetId,
    outW,
    outH,
    mainSrcW = 1920,
    mainSrcH = 1080,
    pipSrcW = 1280,
    pipSrcH = 720,
    borderRadius = 16,
  } = params;

  if (presetId === 'cards_stacked') {
    return buildDefaultPipSwapCustomStates({
      outW,
      outH,
      mainSrcW,
      mainSrcH,
      pipSrcW,
      pipSrcH,
      initialFocus: 'pip_first',
      borderRadius,
    });
  }

  const r = Math.max(0, Math.min(48, Math.round(borderRadius)));
  const isHorizontal = outW > outH;
  const canvasRatio = Math.max(0.1, outW / Math.max(1, outH));

  const makeBox = (
    x: number,
    y: number,
    w: number,
    ratio: PipSwapBoxAspectRatio,
    srcW: number,
    srcH: number,
    zIndex: number,
    customRadius: number = r
  ): PipSwapBoxConfig => {
    const numAspect = resolveSwapBoxAspectNumeric(ratio, srcW, srcH);
    let width = clamp(w, 0.08, 1);
    let height = numAspect ? width / (numAspect / canvasRatio) : width;
    if (height > 1) {
      height = 0.96;
      if (numAspect) width = height * (numAspect / canvasRatio);
    }
    const cx = clamp(x, 0, Math.max(0, 1 - width));
    const cy = clamp(y, 0, Math.max(0, 1 - height));
    return sanitizePipSwapBoxConfig({
      x: cx,
      y: cy,
      width,
      height,
      aspectRatio: ratio,
      borderRadius: customRadius,
      zIndex,
    });
  };

  if (presetId === 'fullscreen_pip') {
    const fullBox = (zIndex: number): PipSwapBoxConfig =>
      sanitizePipSwapBoxConfig({
        x: 0,
        y: 0,
        width: 1,
        height: 1,
        aspectRatio: 'free',
        borderRadius: 0,
        zIndex,
      });
    const smallW = isHorizontal ? 0.26 : 0.38;
    const smallX = isHorizontal ? 0.7 : 0.56;
    const smallY = 0.06;
    return {
      stateA: {
        main: fullBox(1),
        pip: makeBox(smallX, smallY, smallW, '1:1', pipSrcW, pipSrcH, 2),
      },
      stateB: {
        main: makeBox(smallX, smallY, smallW, '1:1', mainSrcW, mainSrcH, 2),
        pip: fullBox(1),
      },
    };
  }

  if (presetId === 'webcam_1x1_react_above') {
    if (isHorizontal) {
      return {
        stateA: {
          main: makeBox(0.04, 0.08, 0.46, '1:1', mainSrcW, mainSrcH, 1),
          pip: makeBox(0.42, 0.14, 0.54, '16:9', pipSrcW, pipSrcH, 2),
        },
        stateB: {
          main: makeBox(0.04, 0.2, 0.28, '1:1', mainSrcW, mainSrcH, 2),
          pip: makeBox(0.28, 0.1, 0.68, '16:9', pipSrcW, pipSrcH, 1),
        },
      };
    }
    return {
      stateA: {
        main: makeBox(0.05, 0.34, 0.9, '1:1', mainSrcW, mainSrcH, 1),
        pip: makeBox(0.16, 0.17, 0.68, '16:9', pipSrcW, pipSrcH, 2),
      },
      stateB: {
        main: makeBox(0.27, 0.47, 0.46, '1:1', mainSrcW, mainSrcH, 2),
        pip: makeBox(0.03, 0.18, 0.94, '16:9', pipSrcW, pipSrcH, 1),
      },
    };
  }

  // 'react_16x9_webcam_above'
  if (isHorizontal) {
    return {
      stateA: {
        main: makeBox(0.28, 0.1, 0.68, '16:9', mainSrcW, mainSrcH, 1),
        pip: makeBox(0.04, 0.2, 0.28, '1:1', pipSrcW, pipSrcH, 2),
      },
      stateB: {
        main: makeBox(0.42, 0.14, 0.54, '16:9', mainSrcW, mainSrcH, 2),
        pip: makeBox(0.04, 0.08, 0.46, '1:1', pipSrcW, pipSrcH, 1),
      },
    };
  }
  return {
    stateA: {
      main: makeBox(0.03, 0.3, 0.94, '16:9', mainSrcW, mainSrcH, 1),
      pip: makeBox(0.27, 0.1, 0.46, '1:1', pipSrcW, pipSrcH, 2),
    },
    stateB: {
      main: makeBox(0.16, 0.17, 0.68, '16:9', mainSrcW, mainSrcH, 2),
      pip: makeBox(0.05, 0.34, 0.9, '1:1', pipSrcW, pipSrcH, 1),
    },
  };
}

