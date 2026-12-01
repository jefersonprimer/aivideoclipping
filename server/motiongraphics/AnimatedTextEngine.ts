import { escapeAssText, formatAssTime, hexToAssColor } from '../autohook/HeadlineAnimationEngine.ts';
import type { MotionAnimationType, MotionGraphicsElement } from '../types.ts';
import { getMotionTemplate } from './MotionTemplateEngine.ts';

export const ALL_MOTION_ANIMATION_TYPES: MotionAnimationType[] = [
  'fade_in',
  'fade_out',
  'slide_up',
  'slide_down',
  'zoom_in',
  'zoom_out',
  'scale_pop',
  'bounce',
  'typewriter',
  'word_reveal',
  'smooth_reveal',
  'glitch',
];

export function formatImpactCalloutText(raw: string, uppercase: boolean): string {
  const cleaned = raw
    .replace(/\s+/g, ' ')
    .replace(/["""'']+/g, '')
    .trim();
  const words = cleaned.split(/\s+/).filter(Boolean).slice(0, 6);
  const joined = words.join(' ');
  return uppercase ? joined.toUpperCase() : joined;
}

function buildEntryOverrideTag(params: {
  entry: MotionAnimationType;
  exit: MotionAnimationType;
  entryMs: number;
  exitMs: number;
  intensity: number;
  xPx: number;
  yPx: number;
  frameHeight: number;
}): string {
  const { entry, exit, entryMs, exitMs, intensity, xPx, yPx, frameHeight } = params;
  const shift = Math.round(Math.max(24, frameHeight * 0.036) * intensity);

  let exitFade = `\\fad(${entry === 'fade_in' ? entryMs : Math.round(entryMs * 0.45)},${exitMs})`;
  if (exit === 'fade_out') {
    exitFade = `\\fad(${entry === 'fade_in' ? entryMs : Math.round(entryMs * 0.4)},${Math.max(180, exitMs)})`;
  }

  switch (entry) {
    case 'fade_in':
      return `\\pos(${xPx},${yPx})\\fad(${entryMs},${exitMs})`;
    case 'fade_out':
      return `\\pos(${xPx},${yPx})\\fad(120,${Math.max(260, exitMs)})`;
    case 'slide_up':
      return `\\move(${xPx},${yPx + shift},${xPx},${yPx},0,${entryMs})${exitFade}`;
    case 'slide_down':
      return `\\move(${xPx},${yPx - shift},${xPx},${yPx},0,${entryMs})${exitFade}`;
    case 'zoom_in':
      return `\\pos(${xPx},${yPx})\\fscx72\\fscy72\\t(0,${entryMs},\\fscx100\\fscy100)${exitFade}`;
    case 'zoom_out':
      return `\\pos(${xPx},${yPx})\\fscx132\\fscy132\\t(0,${entryMs},\\fscx100\\fscy100)${exitFade}`;
    case 'scale_pop': {
      const peak = Math.round(108 + 10 * intensity);
      const mid = Math.round(entryMs * 0.65);
      return `\\pos(${xPx},${yPx})\\fscx60\\fscy60\\t(0,${mid},\\fscx${peak}\\fscy${peak})\\t(${mid},${entryMs},\\fscx100\\fscy100)${exitFade}`;
    }
    case 'bounce': {
      const m1 = Math.round(entryMs * 0.45);
      const m2 = Math.round(entryMs * 0.78);
      return `\\pos(${xPx},${yPx})\\fscx65\\fscy65\\t(0,${m1},\\fscx118\\fscy118)\\t(${m1},${m2},\\fscx95\\fscy95)\\t(${m2},${entryMs},\\fscx100\\fscy100)${exitFade}`;
    }
    case 'smooth_reveal':
      return `\\move(${xPx},${yPx + Math.round(shift * 0.4)},${xPx},${yPx},0,${entryMs})\\blur4\\t(0,${entryMs},\\blur0)\\fad(${entryMs},${exitMs})`;
    case 'glitch':
      return `\\pos(${xPx},${yPx})\\fscx106\\fscy94\\t(0,70,\\fscx96\\fscy104)\\t(70,150,\\fscx100\\fscy100)${exitFade}`;
    default:
      return `\\pos(${xPx},${yPx})${exitFade}`;
  }
}

export function buildAnimatedTextAssDialogues(params: {
  element: MotionGraphicsElement;
  startSec: number;
  endSec: number;
  xPx: number;
  yPx: number;
  frameWidth: number;
  frameHeight: number;
  styleName: string;
}): string[] {
  const { element, startSec, endSec, xPx, yPx, frameWidth, frameHeight, styleName } = params;
  const dur = endSec - startSec;
  if (dur < 0.35) return [];

  const tpl = getMotionTemplate(element.style.templateId);
  const text = formatImpactCalloutText(element.content.text, tpl.uppercaseText);
  if (!text) return [];

  const speedMult =
    element.animation.speed === 'fast' ? 0.72 : element.animation.speed === 'slow' ? 1.38 : 1;
  const entryMs = Math.max(120, Math.round(element.animation.entryMs * speedMult));
  const exitMs = Math.max(120, Math.round(element.animation.exitMs * speedMult));
  const primaryAss = hexToAssColor(element.style.primaryColor);
  const accentAss = hexToAssColor(element.style.accentColor);
  const bgAlpha = Math.round((1 - element.style.bgOpacity) * 255)
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
  const bgAss = hexToAssColor(element.style.bgColor, bgAlpha);

  const dialogues: string[] = [];
  const cardW = Math.round((element.position.widthPct / 100) * frameWidth * element.position.scale);
  const cardH = Math.round((element.content.secondaryText ? 98 : 74) * element.position.scale);
  const hw = Math.round(cardW / 2);
  const hh = Math.round(cardH / 2);
  const r = Math.min(18, element.style.borderRadius, Math.round(hh * 0.45));

  const cardVec = `m ${-hw + r} ${-hh} l ${hw - r} ${-hh} b ${hw} ${-hh} ${hw} ${-hh} ${hw} ${-hh + r} l ${hw} ${hh - r} b ${hw} ${hh} ${hw} ${hh} ${hw - r} ${hh} l ${-hw + r} ${hh} b ${-hw} ${hh} ${-hw} ${hh} ${-hw} ${hh - r} l ${-hw} ${-hh + r} b ${-hw} ${-hh} ${-hw} ${-hh} ${-hw + r} ${-hh}`;

  // Backdrop layer
  dialogues.push(
    `Dialogue: 1,${formatAssTime(startSec)},${formatAssTime(endSec)},${styleName},,0,0,0,,{\\an5\\pos(${xPx},${yPx})\\p1\\c${bgAss}\\bord${tpl.borderAccentWidth}\\3c${accentAss}\\fad(${Math.min(entryMs, 260)},${exitMs})}${cardVec}{\\p0}`
  );

  // Typewriter animation
  if (element.animation.entry === 'typewriter') {
    const chars = Array.from(text);
    const maxSteps = Math.min(chars.length, 24);
    const revealSpan = Math.min(dur * 0.55, Math.max(0.45, maxSteps * 0.045 * speedMult));
    const stepDur = revealSpan / Math.max(1, maxSteps);
    for (let s = 1; s <= maxSteps; s++) {
      const charCount = Math.ceil((s / maxSteps) * chars.length);
      const slice = chars.slice(0, charCount).join('');
      const t0 = startSec + (s - 1) * stepDur;
      const t1 = s === maxSteps ? endSec : startSec + s * stepDur;
      if (t1 <= t0 + 0.01) continue;
      dialogues.push(
        `Dialogue: 2,${formatAssTime(t0)},${formatAssTime(t1)},${styleName},,0,0,0,,{\\an5\\pos(${xPx},${yPx})\\c${primaryAss}\\b1${s === maxSteps ? `\\fad(0,${exitMs})` : ''}}${escapeAssText(slice)}`
      );
    }
    return dialogues;
  }

  // Word Reveal animation
  if (element.animation.entry === 'word_reveal') {
    const words = text.split(/\s+/).filter(Boolean);
    const revealSpan = Math.min(dur * 0.58, Math.max(0.45, words.length * 0.17 * speedMult));
    const stepDur = revealSpan / Math.max(1, words.length);
    for (let i = 0; i < words.length; i++) {
      const t0 = startSec + i * stepDur;
      const t1 = i === words.length - 1 ? endSec : startSec + (i + 1) * stepDur;
      const visible = words.slice(0, i + 1).map((w, idx) =>
        idx === i ? `{\\c${accentAss}}${escapeAssText(w)}{\\c${primaryAss}}` : escapeAssText(w)
      );
      dialogues.push(
        `Dialogue: 2,${formatAssTime(t0)},${formatAssTime(t1)},${styleName},,0,0,0,,{\\an5\\pos(${xPx},${yPx})\\c${primaryAss}\\b1${i === words.length - 1 ? `\\fad(0,${exitMs})` : ''}}${visible.join(' ')}`
      );
    }
    return dialogues;
  }

  // Glitch accent duplicate frame
  if (element.animation.entry === 'glitch') {
    const glitchEnd = Math.min(endSec, startSec + 0.24);
    dialogues.push(
      `Dialogue: 2,${formatAssTime(startSec)},${formatAssTime(glitchEnd)},${styleName},,0,0,0,,{\\an5\\pos(${xPx + 4},${yPx - 2})\\c&H80FF00FF&\\b1}${escapeAssText(text)}`
    );
  }

  const animTags = buildEntryOverrideTag({
    entry: element.animation.entry,
    exit: element.animation.exit,
    entryMs,
    exitMs,
    intensity: element.animation.intensity,
    xPx,
    yPx,
    frameHeight,
  });

  const subLine = element.content.secondaryText
    ? `\\N{\\fs${Math.max(15, Math.round(element.style.fontSize * 0.55))}\\c${accentAss}\\b0}${escapeAssText(element.content.secondaryText)}`
    : '';

  dialogues.push(
    `Dialogue: 2,${formatAssTime(startSec)},${formatAssTime(endSec)},${styleName},,0,0,0,,{\\an5${animTags}\\c${primaryAss}\\b1}${escapeAssText(text)}${subLine}`
  );

  return dialogues;
}
