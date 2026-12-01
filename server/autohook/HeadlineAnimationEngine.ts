import type { AutoHookAnimationConfig } from '../types.ts';

export function escapeAssText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\{/g, '\\{').replace(/\}/g, '\\}');
}

export function formatAssTime(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = Math.floor(clamped % 60);
  const cs = Math.min(99, Math.floor((clamped % 1) * 100));
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function hexToAssColor(hex: string, alphaHex: string = '00'): string {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    return `&H${alphaHex}FFFFFF`;
  }
  const r = clean.slice(0, 2).toUpperCase();
  const g = clean.slice(2, 4).toUpperCase();
  const b = clean.slice(4, 6).toUpperCase();
  return `&H${alphaHex}${b}${g}${r}`;
}

function wrapHookText(text: string, maxCharsPerLine: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines: string[] = [];
  let current = '';

  for (const w of words) {
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= maxCharsPerLine) {
      current = `${current} ${w}`;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, 3);
}

/**
 * Generates native libass animation override tags & dialogue lines for all 8 Auto Hook
 * animation modes (Fade In, Slide Up, Slide Down, Zoom In, Scale Pop, Typewriter,
 * Smooth Reveal, and Word-by-Word), honoring configured speed, intro/outro duration,
 * direction, and intensity.
 */
export function buildAssHookDialogueLines(params: {
  text: string;
  animation: AutoHookAnimationConfig;
  startSec: number;
  endSec: number;
  xPx: number;
  yPx: number;
  frameWidth: number;
  frameHeight: number;
  assAlign: number;
  maxCharsPerLine: number;
  primaryAssColor: string;
  accentAssColor: string;
  italicAccent?: boolean;
  styleName?: string;
}): string[] {
  const {
    text,
    animation,
    startSec,
    endSec,
    xPx,
    yPx,
    frameWidth,
    frameHeight,
    assAlign,
    maxCharsPerLine,
    primaryAssColor,
    accentAssColor,
    italicAccent = false,
    styleName = 'Hook',
  } = params;

  const clean = text.trim();
  if (!clean || endSec <= startSec + 0.1) return [];

  const speedMult =
    animation.speed === 'fast' ? 0.72 : animation.speed === 'slow' ? 1.4 : 1;
  const introMs = Math.max(80, Math.round(animation.introMs * speedMult));
  const outroMs = Math.max(60, Math.round(animation.outroMs * speedMult));
  const intensity = Math.max(0.4, Math.min(1.8, animation.intensity || 1));

  const lines = wrapHookText(clean, maxCharsPerLine);
  const formattedBody = lines.map((l) => escapeAssText(l)).join('\\N');

  // Emphasize the last impactful word or phrase in accent color when multi-word
  const highlightLastWord = (inputLines: string[]): string => {
    if (inputLines.length === 0) return '';
    const lastIdx = inputLines.length - 1;
    const lastWords = inputLines[lastIdx].split(' ');
    if (lastWords.length >= 2 && (accentAssColor !== primaryAssColor || italicAccent)) {
      const head = lastWords.slice(0, -1).map(escapeAssText).join(' ');
      const tail = escapeAssText(lastWords[lastWords.length - 1]);
      const openTags = `${italicAccent ? '\\i1' : ''}\\c${accentAssColor}`;
      const closeTags = `${italicAccent ? '\\i0' : ''}\\c${primaryAssColor}`;
      const builtLast = `${head} {${openTags}}${tail}{${closeTags}}`;
      return [...inputLines.slice(0, lastIdx).map(escapeAssText), builtLast].join('\\N');
    }
    return inputLines.map(escapeAssText).join('\\N');
  };

  if (animation.type === 'word_by_word') {
    const words = clean.split(/\s+/).filter(Boolean);
    const totalMs = Math.max(300, (endSec - startSec) * 1000);
    const revealSpanSec = Math.min((endSec - startSec) * 0.65, Math.max(0.6, words.length * 0.18 * speedMult));
    const stepSec = revealSpanSec / Math.max(1, words.length);
    const dialogues: string[] = [];

    for (let i = 0; i < words.length; i++) {
      const wStart = startSec + i * stepSec;
      const wEnd = i === words.length - 1 ? endSec : Math.min(endSec, startSec + (i + 1) * stepSec);
      if (wEnd <= wStart + 0.02) continue;

      const visibleSlice = words.slice(0, i + 1);
      const wrapped = wrapHookText(visibleSlice.join(' '), maxCharsPerLine);
      const renderedText = highlightLastWord(wrapped);
      const outroTag = i === words.length - 1 ? `\\fad(0,${Math.min(Math.round(totalMs * 0.25), outroMs)})` : '';
      const pop = `\\fscx108\\fscy108\\t(0,95,\\fscx100\\fscy100)`;

      dialogues.push(
        `Dialogue: 3,${formatAssTime(wStart)},${formatAssTime(wEnd)},${styleName},,0,0,0,,{\\an${assAlign}\\pos(${xPx},${yPx})${pop}${outroTag}}${renderedText}`
      );
    }
    return dialogues;
  }

  if (animation.type === 'typewriter') {
    const words = clean.split(/\s+/).filter(Boolean);
    const revealSpanSec = Math.min((endSec - startSec) * 0.6, Math.max(0.55, words.length * 0.14 * speedMult));
    const stepSec = revealSpanSec / Math.max(1, words.length);
    const dialogues: string[] = [];

    for (let i = 0; i < words.length; i++) {
      const wStart = startSec + i * stepSec;
      const wEnd = i === words.length - 1 ? endSec : Math.min(endSec, startSec + (i + 1) * stepSec);
      if (wEnd <= wStart + 0.02) continue;
      const partialWrapped = wrapHookText(words.slice(0, i + 1).join(' '), maxCharsPerLine);
      const cursor = i < words.length - 1 ? '▌' : '';
      const outroTag = i === words.length - 1 ? `\\fad(0,${outroMs})` : '';
      dialogues.push(
        `Dialogue: 3,${formatAssTime(wStart)},${formatAssTime(wEnd)},${styleName},,0,0,0,,{\\an${assAlign}\\pos(${xPx},${yPx})${outroTag}}${partialWrapped.map(escapeAssText).join('\\N')}${cursor}`
      );
    }
    return dialogues;
  }

  const styledBody = highlightLastWord(lines);
  const shiftPx = Math.round(38 * intensity);
  const dirOffsetY =
    animation.direction === 'down'
      ? -shiftPx
      : animation.direction === 'center'
        ? 0
        : shiftPx;
  let motionTag = `\\pos(${xPx},${yPx})\\fad(${introMs},${outroMs})`;

  switch (animation.type) {
    case 'fade_in':
      motionTag = `\\pos(${xPx},${yPx})\\fad(${introMs},${outroMs})`;
      break;
    case 'slide_up': {
      const fromY = animation.direction === 'down' ? Math.max(24, yPx - shiftPx) : yPx + shiftPx;
      motionTag = `\\move(${xPx},${fromY},${xPx},${yPx},0,${introMs})\\fad(${Math.round(introMs * 0.6)},${outroMs})`;
      break;
    }
    case 'slide_down': {
      const fromY = animation.direction === 'up' ? yPx + shiftPx : Math.max(24, yPx - shiftPx);
      motionTag = `\\move(${xPx},${fromY},${xPx},${yPx},0,${introMs})\\fad(${Math.round(introMs * 0.6)},${outroMs})`;
      break;
    }
    case 'zoom_in': {
      const startScale = Math.round(78 / intensity);
      const moveOrPos =
        dirOffsetY !== 0
          ? `\\move(${xPx},${Math.max(24, yPx + Math.round(dirOffsetY * 0.35))},${xPx},${yPx},0,${introMs})`
          : `\\pos(${xPx},${yPx})`;
      motionTag = `${moveOrPos}\\fscx${Math.max(45, startScale)}\\fscy${Math.max(45, startScale)}\\t(0,${introMs},\\fscx100\\fscy100)\\fad(${Math.round(introMs * 0.5)},${outroMs})`;
      break;
    }
    case 'scale_pop': {
      const overScale = Math.round(118 * Math.min(1.25, intensity));
      const settleStart = Math.round(introMs * 0.65);
      motionTag = `\\pos(${xPx},${yPx})\\fscx80\\fscy80\\t(0,${settleStart},\\fscx${overScale}\\fscy${overScale})\\t(${settleStart},${introMs},\\fscx100\\fscy100)\\fad(60,${outroMs})`;
      break;
    }
    case 'smooth_reveal': {
      const halfW = Math.round(frameWidth * 0.48);
      const topY = Math.max(0, yPx - Math.round(frameHeight * 0.14));
      const botY = Math.min(frameHeight, yPx + Math.round(frameHeight * 0.14));
      const startClip = `${xPx},${topY},${xPx},${botY}`;
      const endClip = `${Math.max(0, xPx - halfW)},${topY},${Math.min(frameWidth, xPx + halfW)},${botY}`;
      motionTag = `\\pos(${xPx},${yPx})\\clip(${startClip})\\t(0,${introMs},\\clip(${endClip}))\\fad(60,${outroMs})`;
      break;
    }
    default:
      motionTag = `\\pos(${xPx},${yPx})\\fad(${introMs},${outroMs})`;
  }

  return [
    `Dialogue: 3,${formatAssTime(startSec)},${formatAssTime(endSec)},${styleName},,0,0,0,,{\\an${assAlign}${motionTag}}${styledBody || formattedBody}`,
  ];
}
