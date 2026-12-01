import { escapeAssText, formatAssTime, hexToAssColor } from '../autohook/HeadlineAnimationEngine.ts';
import type { MotionGraphicsElement, MotionIconId } from '../types.ts';

export interface MotionIconDefinition {
  id: MotionIconId;
  label: string;
  /** Normalized ASS vector path in a -24..+24 coordinate box centered at (0,0) */
  assVectorPath: string;
  defaultLoop: 'pulse' | 'float' | 'tilt';
}

export const MOTION_ICON_LIBRARY: Record<MotionIconId, MotionIconDefinition> = {
  money: {
    id: 'money',
    label: 'Dinheiro / Finanças',
    assVectorPath:
      'm -16 -20 l 16 -20 l 20 -16 l 20 16 l 16 20 l -16 20 l -20 16 l -20 -16 m -4 -12 l 4 -12 l 4 12 l -4 12 m -10 -6 l 10 -6 l 10 -1 l -10 -1 m -10 1 l 10 1 l 10 6 l -10 6',
    defaultLoop: 'pulse',
  },
  tech: {
    id: 'tech',
    label: 'Tecnologia / Chip',
    assVectorPath:
      'm -14 -14 l 14 -14 l 14 14 l -14 14 m -7 -7 l 7 -7 l 7 7 l -7 7 m -20 -8 l -14 -8 l -14 -4 l -20 -4 m -20 4 l -14 4 l -14 8 l -20 8 m 14 -8 l 20 -8 l 20 -4 l 14 -4 m 14 4 l 20 4 l 20 8 l 14 8',
    defaultLoop: 'pulse',
  },
  ai: {
    id: 'ai',
    label: 'Inteligência Artificial',
    assVectorPath:
      'm 0 -22 l 6 -6 l 22 0 l 6 6 l 0 22 l -6 6 l -22 0 l -6 -6 m -7 -7 l 7 -7 l 7 7 l -7 7',
    defaultLoop: 'pulse',
  },
  speed: {
    id: 'speed',
    label: 'Velocidade',
    assVectorPath:
      'm -22 10 l -16 -10 l 0 -18 l 16 -10 l 22 10 l 14 10 l 10 -4 l 0 -10 l -10 -4 l -14 10 m -2 8 l 14 -10 l 16 -7 l 2 11',
    defaultLoop: 'tilt',
  },
  location: {
    id: 'location',
    label: 'Localização',
    assVectorPath:
      'm 0 -22 b 12 -22 18 -14 18 -4 b 18 8 0 22 0 22 b 0 22 -18 8 -18 -4 b -18 -14 -12 -22 0 -22 m 0 -10 b 5 -10 8 -7 8 -3 b 8 1 5 4 0 4 b -5 4 -8 1 -8 -3 b -8 -7 -5 -10 0 -10',
    defaultLoop: 'float',
  },
  time: {
    id: 'time',
    label: 'Tempo / Prazo',
    assVectorPath:
      'm 0 -20 b 11 -20 20 -11 20 0 b 20 11 11 20 0 20 b -11 20 -20 11 -20 0 b -20 -11 -11 -20 0 -20 m -2 -12 l 2 -12 l 2 0 l 10 6 l 8 10 l -2 2 l -2 -12',
    defaultLoop: 'pulse',
  },
  health: {
    id: 'health',
    label: 'Saúde',
    assVectorPath:
      'm -6 -20 l 6 -20 l 6 -6 l 20 -6 l 20 6 l 6 6 l 6 20 l -6 20 l -6 6 l -20 6 l -20 -6 l -6 -6',
    defaultLoop: 'pulse',
  },
  education: {
    id: 'education',
    label: 'Educação',
    assVectorPath:
      'm 0 -18 l 24 -6 l 0 6 l -24 -6 m -14 0 l 14 6 l 14 0 l 14 12 l -28 12',
    defaultLoop: 'float',
  },
  security: {
    id: 'security',
    label: 'Segurança',
    assVectorPath:
      'm 0 -22 l 18 -14 l 18 2 b 18 14 0 22 0 22 b 0 22 -18 14 -18 2 l -18 -14 m -6 0 l 0 6 l 10 -8 l 13 -5 l 0 11 l -9 -5',
    defaultLoop: 'pulse',
  },
  internet: {
    id: 'internet',
    label: 'Internet / Rede',
    assVectorPath:
      'm 0 -20 b 12 -20 20 -12 20 0 b 20 12 12 20 0 20 b -12 20 -20 12 -20 0 b -20 -12 -12 -20 0 -20 m -18 -4 l 18 -4 l 18 4 l -18 4',
    defaultLoop: 'pulse',
  },
  energy: {
    id: 'energy',
    label: 'Energia / Impacto',
    assVectorPath:
      'm 4 -22 l -14 2 l -2 2 l -8 20 l 16 -4 l 2 -2',
    defaultLoop: 'pulse',
  },
  transport: {
    id: 'transport',
    label: 'Transporte',
    assVectorPath:
      'm -20 -4 l -14 -14 l 12 -14 l 20 -4 l 20 10 l -20 10 m -12 10 l -6 10 l -6 16 l -12 16 m 6 10 l 12 10 l 12 16 l 6 16',
    defaultLoop: 'float',
  },
  growth: {
    id: 'growth',
    label: 'Crescimento',
    assVectorPath:
      'm -20 14 l -6 0 l 4 -10 l 10 4 l 14 -16 l -6 -2 l 14 -6 l -2 14 l -4 -4 l -16 18 l -10 -4',
    defaultLoop: 'float',
  },
  decline: {
    id: 'decline',
    label: 'Queda',
    assVectorPath:
      'm -20 -14 l -14 -14 l -4 4 l 6 -4 l 14 16 l 6 -2 l -2 14 l -14 -6 l 6 -2 l -14 -16',
    defaultLoop: 'tilt',
  },
  question: {
    id: 'question',
    label: 'Pergunta',
    assVectorPath:
      'm -12 -10 b -12 -20 12 -20 12 -8 b 12 0 3 2 3 8 l -5 8 b -5 0 4 -2 4 -8 b 4 -14 -5 -14 -5 -10 m -4 13 l 4 13 l 4 20 l -4 20',
    defaultLoop: 'tilt',
  },
  alert: {
    id: 'alert',
    label: 'Alerta',
    assVectorPath:
      'm 0 -22 l 22 18 l -22 18 m -3 -12 l 3 -12 l 3 6 l -3 6 m -3 9 l 3 9 l 3 14 l -3 14',
    defaultLoop: 'pulse',
  },
  trophy: {
    id: 'trophy',
    label: 'Conquista / Ranking',
    assVectorPath:
      'm -14 -18 l 14 -18 l 12 2 b 10 10 4 14 0 14 b -4 14 -10 10 -12 2 m -4 14 l 4 14 l 4 20 l -4 20 m -10 18 l 10 18 l 10 22 l -10 22',
    defaultLoop: 'float',
  },
  star: {
    id: 'star',
    label: 'Destaque',
    assVectorPath:
      'm 0 -22 l 6 -7 l 22 -5 l 10 6 l 14 21 l 0 13 l -14 21 l -10 6 l -22 -5 l -6 -7',
    defaultLoop: 'pulse',
  },
  check: {
    id: 'check',
    label: 'Confirmado',
    assVectorPath:
      'm -18 2 l -13 -3 l -4 6 l 12 -16 l 18 -11 l -4 14',
    defaultLoop: 'pulse',
  },
};

export const ALL_MOTION_ICON_IDS: MotionIconId[] = Object.keys(
  MOTION_ICON_LIBRARY
) as MotionIconId[];

export function buildAnimatedIconAssDialogues(params: {
  element: MotionGraphicsElement;
  startSec: number;
  endSec: number;
  xPx: number;
  yPx: number;
  styleName: string;
}): string[] {
  const { element, startSec, endSec, xPx, yPx, styleName } = params;
  if (endSec - startSec < 0.35) return [];

  const iconId: MotionIconId = element.content.iconId || 'ai';
  const def = MOTION_ICON_LIBRARY[iconId] || MOTION_ICON_LIBRARY.ai;
  const accentAss = hexToAssColor(element.style.accentColor);
  const primaryAss = hexToAssColor(element.style.primaryColor);
  const bgAlpha = Math.round((1 - element.style.bgOpacity) * 255)
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
  const bgAss = hexToAssColor(element.style.bgColor, bgAlpha);

  const scale = Math.round(125 * element.position.scale);
  const badgeR = Math.round(42 * element.position.scale);
  const badgePath = `m 0 ${-badgeR} b ${badgeR} ${-badgeR} ${badgeR} ${badgeR} 0 ${badgeR} b ${-badgeR} ${badgeR} ${-badgeR} ${-badgeR} 0 ${-badgeR}`;

  const dialogues: string[] = [];
  const label = element.content.text?.trim();
  const iconY = label ? yPx - Math.round(18 * element.position.scale) : yPx;

  dialogues.push(
    `Dialogue: 1,${formatAssTime(startSec)},${formatAssTime(endSec)},${styleName},,0,0,0,,{\\an5\\pos(${xPx},${iconY})\\p1\\c${bgAss}\\bord2\\3c${accentAss}\\fad(${element.animation.entryMs},${element.animation.exitMs})\\fscx70\\fscy70\\t(0,220,\\fscx100\\fscy100)}${badgePath}{\\p0}`
  );

  const loopAnim =
    def.defaultLoop === 'pulse'
      ? `\\fscx${Math.round(scale * 0.7)}\\fscy${Math.round(scale * 0.7)}\\t(0,220,\\fscx${Math.round(scale * 1.12)}\\fscy${Math.round(scale * 1.12)})\\t(220,420,\\fscx${scale}\\fscy${scale})`
      : def.defaultLoop === 'tilt'
        ? `\\frz-10\\t(0,260,\\frz8)\\t(260,480,\\frz0)\\fscx${scale}\\fscy${scale}`
        : `\\move(${xPx},${iconY + 14},${xPx},${iconY},0,240)\\fscx${scale}\\fscy${scale}`;

  dialogues.push(
    `Dialogue: 2,${formatAssTime(startSec)},${formatAssTime(endSec)},${styleName},,0,0,0,,{\\an5\\pos(${xPx},${iconY})\\p1\\c${accentAss}\\bord0\\fad(${element.animation.entryMs},${element.animation.exitMs})${loopAnim}}${def.assVectorPath}{\\p0}`
  );

  if (label) {
    const labelSize = Math.max(15, Math.round(element.style.fontSize * 0.54));
    const labelY = yPx + Math.round(36 * element.position.scale);
    dialogues.push(
      `Dialogue: 2,${formatAssTime(startSec)},${formatAssTime(endSec)},${styleName},,0,0,0,,{\\an5\\pos(${xPx},${labelY})\\fs${labelSize}\\c${primaryAss}\\b1\\fad(${element.animation.entryMs},${element.animation.exitMs})}${escapeAssText(label)}`
    );
  }

  return dialogues;
}
