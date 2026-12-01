import { escapeAssText, formatAssTime, hexToAssColor } from '../autohook/HeadlineAnimationEngine.ts';
import type { MotionGraphicsElement, MotionHighlightShape } from '../types.ts';

export const ALL_HIGHLIGHT_SHAPES: MotionHighlightShape[] = [
  'arrow',
  'circle',
  'rectangle',
  'line',
  'marker',
  'underline',
  'highlight_box',
  'frame',
  'pointer',
  'glow',
];

function buildShapeVectorPath(shape: MotionHighlightShape, w: number, h: number): string {
  const hw = Math.round(w / 2);
  const hh = Math.round(h / 2);
  switch (shape) {
    case 'arrow':
    case 'pointer':
      return `m ${-hw} -6 l ${hw - 26} -6 l ${hw - 26} -18 l ${hw} 0 l ${hw - 26} 18 l ${hw - 26} 6 l ${-hw} 6`;
    case 'circle':
      return `m 0 ${-hh} b ${hw} ${-hh} ${hw} ${hh} 0 ${hh} b ${-hw} ${hh} ${-hw} ${-hh} 0 ${-hh} m 0 ${-hh + 6} b ${-hw + 6} ${-hh + 6} ${-hw + 6} ${hh - 6} 0 ${hh - 6} b ${hw - 6} ${hh - 6} ${hw - 6} ${-hh + 6} 0 ${-hh + 6}`;
    case 'underline':
    case 'line':
      return `m ${-hw} -4 l ${hw} -4 l ${hw} 4 l ${-hw} 4`;
    case 'marker':
      return `m ${-hw} ${-hh} l ${hw} ${-hh} l ${hw - 10} ${hh} l ${-hw + 10} ${hh}`;
    case 'frame':
    case 'rectangle':
    case 'highlight_box':
    case 'glow':
    default: {
      const t = 5;
      return `m ${-hw} ${-hh} l ${hw} ${-hh} l ${hw} ${hh} l ${-hw} ${hh} m ${-hw + t} ${-hh + t} l ${-hw + t} ${hh - t} l ${hw - t} ${hh - t} l ${hw - t} ${-hh + t}`;
    }
  }
}

export function buildHighlightAssDialogues(params: {
  element: MotionGraphicsElement;
  startSec: number;
  endSec: number;
  xPx: number;
  yPx: number;
  frameWidth: number;
  styleName: string;
}): string[] {
  const { element, startSec, endSec, xPx, yPx, frameWidth, styleName } = params;
  if (endSec - startSec < 0.35) return [];

  const shape: MotionHighlightShape = element.content.highlightShape || 'highlight_box';
  const accentAss = hexToAssColor(element.style.accentColor);
  const primaryAss = hexToAssColor(element.style.primaryColor);
  const softBg = hexToAssColor(element.style.accentColor, 'CC');

  const w = Math.max(120, Math.round((element.position.widthPct / 100) * frameWidth * 0.72 * element.position.scale));
  const h = shape === 'circle' ? Math.round(w * 0.56) : Math.round(76 * element.position.scale);
  const path = buildShapeVectorPath(shape, w, h);
  const dialogues: string[] = [];

  if (shape === 'glow' || shape === 'highlight_box' || shape === 'marker') {
    const hw = Math.round(w / 2);
    const hh = Math.round(h / 2);
    const boxPath = `m ${-hw} ${-hh} l ${hw} ${-hh} l ${hw} ${hh} l ${-hw} ${hh}`;
    dialogues.push(
      `Dialogue: 1,${formatAssTime(startSec)},${formatAssTime(endSec)},${styleName},,0,0,0,,{\\an5\\pos(${xPx},${yPx})\\p1\\c${softBg}\\bord0\\fad(${element.animation.entryMs},${element.animation.exitMs})}${boxPath}{\\p0}`
    );
  }

  const shapeY =
    shape === 'underline' || shape === 'line'
      ? yPx + Math.round(28 * element.position.scale)
      : shape === 'arrow' || shape === 'pointer'
        ? yPx + Math.round(30 * element.position.scale)
        : yPx;

  dialogues.push(
    `Dialogue: 1,${formatAssTime(startSec)},${formatAssTime(endSec)},${styleName},,0,0,0,,{\\an5\\pos(${xPx},${shapeY})\\p1\\c${accentAss}\\bord0\\fscx20\\t(0,260,\\fscx100)\\fad(80,${element.animation.exitMs})}${path}{\\p0}`
  );

  if (element.content.text?.trim()) {
    const fs = Math.max(18, Math.round(element.style.fontSize * 0.72));
    dialogues.push(
      `Dialogue: 2,${formatAssTime(startSec)},${formatAssTime(endSec)},${styleName},,0,0,0,,{\\an5\\pos(${xPx},${yPx})\\fs${fs}\\c${primaryAss}\\b1\\fad(${element.animation.entryMs},${element.animation.exitMs})}${escapeAssText(element.content.text)}`
    );
  }

  return dialogues;
}
