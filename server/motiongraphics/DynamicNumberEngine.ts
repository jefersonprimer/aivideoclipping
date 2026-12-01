import { escapeAssText, formatAssTime, hexToAssColor } from '../autohook/HeadlineAnimationEngine.ts';
import type { MotionGraphicsElement } from '../types.ts';

export interface SpokenNumberMatch {
  rawPhrase: string;
  value: number;
  startSec: number;
  endSec: number;
  prefix: string;
  suffix: string;
  unit: string;
  kind:
    | 'currency'
    | 'percentage'
    | 'speed'
    | 'temperature'
    | 'distance'
    | 'age'
    | 'date'
    | 'quantity';
  decimals: number;
  progressPct?: number;
  formattedFinal: string;
  contextSentence: string;
}

const PT_WORD_NUMBERS: Record<string, number> = {
  zero: 0,
  um: 1,
  uma: 1,
  dois: 2,
  duas: 2,
  três: 3,
  tres: 3,
  quatro: 4,
  cinco: 5,
  seis: 6,
  sete: 7,
  oito: 8,
  nove: 9,
  dez: 10,
  onze: 11,
  doze: 12,
  treze: 13,
  quatorze: 14,
  catorze: 14,
  quinze: 15,
  dezesseis: 16,
  dezessete: 17,
  dezoito: 18,
  dezenove: 19,
  vinte: 20,
  trinta: 30,
  quarenta: 40,
  cinquenta: 50,
  sessenta: 60,
  setenta: 70,
  oitenta: 80,
  noventa: 90,
  cem: 100,
  cento: 100,
  duzentos: 200,
  trezentos: 300,
  quatrocentos: 400,
  quinhentos: 500,
  seiscentos: 600,
  setecentos: 700,
  oitocentos: 800,
  novecentos: 900,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  hundred: 100,
};

function parseBaseNumberToken(token: string): { val: number; decimals: number } | null {
  const lower = token.toLowerCase().trim();
  if (lower in PT_WORD_NUMBERS) {
    return { val: PT_WORD_NUMBERS[lower], decimals: 0 };
  }
  // Handle 1.500 or 2,5 or 500
  const normalized = lower
    .replace(/\.(?=\d{3}(?:\D|$))/g, '')
    .replace(',', '.');
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return null;
  const decMatch = normalized.match(/\.(\d+)$/);
  return { val: parsed, decimals: decMatch ? Math.min(2, decMatch[1].length) : 0 };
}

export function formatDynamicNumberValue(params: {
  value: number;
  prefix?: string;
  suffix?: string;
  unit?: string;
  decimals?: number;
}): string {
  const { value, prefix = '', suffix = '', unit = '', decimals = 0 } = params;
  let displayNum: string;
  let autoUnit = unit;

  if (!unit && Math.abs(value) >= 1_000_000_000) {
    const scaled = value / 1_000_000_000;
    displayNum = Number.isInteger(scaled) ? String(scaled) : scaled.toFixed(1).replace('.', ',');
    autoUnit = 'BI';
  } else if (!unit && Math.abs(value) >= 1_000_000 && prefix === 'R$') {
    const scaled = value / 1_000_000;
    displayNum = Number.isInteger(scaled) ? String(scaled) : scaled.toFixed(1).replace('.', ',');
    autoUnit = scaled === 1 ? 'MILHÃO' : 'MILHÕES';
  } else {
    displayNum = value.toLocaleString('pt-BR', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }

  return `${prefix ? `${prefix} ` : ''}${displayNum}${autoUnit ? ` ${autoUnit}` : ''}${suffix}`.trim();
}

/**
 * Extracts strictly spoken numbers/quantities/currencies/percentages/speeds/dates/temperatures
 * from transcript text + timestamps. Never invents values absent from the spoken text.
 */
export function extractSpokenNumbersFromSegment(params: {
  text: string;
  startSec: number;
  endSec: number;
}): SpokenNumberMatch[] {
  const { text, startSec, endSec } = params;
  const clean = text.trim();
  if (!clean) return [];

  const matches: SpokenNumberMatch[] = [];
  const wordNumPattern = Object.keys(PT_WORD_NUMBERS).join('|');
  const regex = new RegExp(
    `(?:(R\\$|US\\$|\\$)\\s*)?(\\d+(?:[\\.,]\\d+)*|\\b(?:${wordNumPattern})\\b)(?:\\s*(%|°c)|\\s+(milhões|milhao|milhão|bilhões|bilhao|bilhão|mil|millions?|billions?|thousands?|por cento|km\\/h|mph|graus|anos|metros|km|quilômetros|reais|dólares|dolares|pessoas|usuários|clientes|vezes|x))?(?:\\s+(?:de\\s+)?(reais|dólares|dolares|pessoas|usuários|clientes))?`,
    'gi'
  );

  let m: RegExpExecArray | null;
  while ((m = regex.exec(clean)) !== null) {
    const full = m[0].trim();
    const curPrefix = m[1] || '';
    const numToken = m[2] || '';
    const scaleOrUnit = (m[3] || m[4] || '').toLowerCase();
    const trailingNoun = (m[5] || '').toLowerCase();

    const parsed = parseBaseNumberToken(numToken);
    if (!parsed) continue;
    // Ignore isolated "um/uma/one" unless followed by explicit scale/unit/currency
    if (/^(um|uma|one)$/i.test(numToken) && !curPrefix && !scaleOrUnit) {
      continue;
    }

    let multiplier = 1;
    let prefix = curPrefix === '$' || curPrefix.toUpperCase() === 'US$' ? 'US$' : curPrefix;
    let suffix = '';
    let unit = '';
    let kind: SpokenNumberMatch['kind'] = 'quantity';
    let progressPct: number | undefined;

    if (/milh(ão|ao|ões)|million/.test(scaleOrUnit)) {
      multiplier = 1_000_000;
    } else if (/bilh(ão|ao|ões)|billion/.test(scaleOrUnit)) {
      multiplier = 1_000_000_000;
    } else if (scaleOrUnit === 'mil' || /thousand/.test(scaleOrUnit)) {
      multiplier = 1_000;
    }

    if (prefix || /reais/.test(`${scaleOrUnit} ${trailingNoun}`)) {
      prefix = prefix || 'R$';
      kind = 'currency';
    } else if (/dólares|dolares/.test(`${scaleOrUnit} ${trailingNoun}`)) {
      prefix = 'US$';
      kind = 'currency';
    } else if (scaleOrUnit === '%' || scaleOrUnit === 'por cento') {
      suffix = '%';
      kind = 'percentage';
      progressPct = Math.max(2, Math.min(100, parsed.val));
    } else if (scaleOrUnit === 'km/h' || scaleOrUnit === 'mph') {
      unit = scaleOrUnit.toUpperCase();
      kind = 'speed';
    } else if (scaleOrUnit === '°c' || scaleOrUnit === 'graus') {
      suffix = '°C';
      kind = 'temperature';
    } else if (scaleOrUnit === 'km' || scaleOrUnit === 'metros' || scaleOrUnit === 'quilômetros') {
      unit = scaleOrUnit === 'quilômetros' ? 'km' : scaleOrUnit;
      kind = 'distance';
    } else if (scaleOrUnit === 'anos') {
      if (parsed.val >= 1900 && parsed.val <= 2100) {
        kind = 'date';
      } else {
        unit = 'anos';
        kind = 'age';
      }
    } else if (parsed.val >= 1900 && parsed.val <= 2035 && multiplier === 1 && !prefix && !suffix) {
      kind = 'date';
    } else if (scaleOrUnit === 'x' || scaleOrUnit === 'vezes') {
      suffix = 'x';
    } else if (/pessoas|usuários|clientes/.test(`${scaleOrUnit} ${trailingNoun}`)) {
      unit = (scaleOrUnit === 'pessoas' || trailingNoun === 'pessoas') ? 'pessoas' : (trailingNoun || scaleOrUnit);
    }

    const finalValue = parsed.val * multiplier;
    if (finalValue <= 0 && kind !== 'temperature') continue;

    // Avoid trivial single-digit numbers without context units unless speed/pct/currency/date
    if (finalValue < 10 && kind === 'quantity' && !unit && !suffix) {
      continue;
    }

    const formattedFinal = formatDynamicNumberValue({
      value: finalValue,
      prefix,
      suffix,
      unit,
      decimals: parsed.decimals,
    });

    const ratio = clean.length > 0 ? m.index / clean.length : 0;
    const span = Math.max(1.2, endSec - startSec);
    const estStart = startSec + ratio * Math.max(0, span - 1.2);
    const estEnd = Math.min(endSec + 1.4, estStart + Math.min(3.2, Math.max(1.8, span * 0.8)));

    matches.push({
      rawPhrase: full,
      value: finalValue,
      startSec: Number(estStart.toFixed(2)),
      endSec: Number(estEnd.toFixed(2)),
      prefix,
      suffix,
      unit,
      kind,
      decimals: parsed.decimals,
      progressPct,
      formattedFinal,
      contextSentence: clean,
    });
  }

  return matches;
}

/**
 * Generates progressive counting frames + optional percentage progress bar in ASS
 * for a Dynamic Number Motion Graphics element.
 */
export function buildDynamicNumberAssDialogues(params: {
  element: MotionGraphicsElement;
  startSec: number;
  endSec: number;
  xPx: number;
  yPx: number;
  frameWidth: number;
  frameHeight: number;
  styleName: string;
}): string[] {
  const { element, startSec, endSec, xPx, yPx, frameWidth, styleName } = params;
  const dur = endSec - startSec;
  if (dur < 0.35) return [];

  const target = element.content.numericTarget;
  const startVal = element.content.numericStart ?? 0;
  const primaryAss = hexToAssColor(element.style.primaryColor);
  const accentAss = hexToAssColor(element.style.accentColor);
  const bgAss = hexToAssColor(element.style.bgColor, Math.round((1 - element.style.bgOpacity) * 255).toString(16).padStart(2, '0').toUpperCase());
  const dialogues: string[] = [];

  const cardW = Math.round((element.position.widthPct / 100) * frameWidth * element.position.scale);
  const cardH = Math.round(
    (element.content.progressPct !== undefined ? 116 : element.content.secondaryText ? 102 : 84) *
      element.position.scale
  );

  // Vector rounded card backdrop
  const hw = Math.round(cardW / 2);
  const hh = Math.round(cardH / 2);
  const r = Math.min(20, element.style.borderRadius, Math.round(hh * 0.45));
  const cardVec = `m ${-hw + r} ${-hh} l ${hw - r} ${-hh} b ${hw} ${-hh} ${hw} ${-hh} ${hw} ${-hh + r} l ${hw} ${hh - r} b ${hw} ${hh} ${hw} ${hh} ${hw - r} ${hh} l ${-hw + r} ${hh} b ${-hw} ${hh} ${-hw} ${hh} ${-hw} ${hh - r} l ${-hw} ${-hh + r} b ${-hw} ${-hh} ${-hw} ${-hh} ${-hw + r} ${-hh}`;
  const accentBarVec = `m ${-hw} ${-hh} l ${-hw + 7} ${-hh} l ${-hw + 7} ${hh} l ${-hw} ${hh}`;

  dialogues.push(
    `Dialogue: 1,${formatAssTime(startSec)},${formatAssTime(endSec)},${styleName},,0,0,0,,{\\an5\\pos(${xPx},${yPx})\\p1\\c${bgAss}\\bord1.5\\3c${accentAss}\\fad(${element.animation.entryMs},${element.animation.exitMs})\\fscx88\\fscy88\\t(0,220,\\fscx100\\fscy100)}${cardVec}{\\p0}`
  );
  dialogues.push(
    `Dialogue: 1,${formatAssTime(startSec)},${formatAssTime(endSec)},${styleName},,0,0,0,,{\\an5\\pos(${xPx},${yPx})\\p1\\c${accentAss}\\bord0\\fad(${element.animation.entryMs},${element.animation.exitMs})}${accentBarVec}{\\p0}`
  );

  if (typeof target === 'number' && Number.isFinite(target)) {
    const steps = Math.min(10, Math.max(5, Math.round(dur * 6)));
    const countWindow = Math.min(dur * 0.65, 1.35);
    const stepDur = countWindow / steps;
    const textY = element.content.secondaryText ? yPx - Math.round(12 * element.position.scale) : yPx;

    for (let i = 0; i <= steps; i++) {
      const t0 = startSec + (i === 0 ? 0 : i * stepDur);
      const t1 = i === steps ? endSec : startSec + (i + 1) * stepDur;
      if (t1 <= t0 + 0.02) continue;

      const eased = i === steps ? 1 : 1 - Math.pow(1 - i / steps, 2.2);
      const currentVal = startVal + (target - startVal) * eased;
      const numStr = formatDynamicNumberValue({
        value: i === steps ? target : Math.round(currentVal),
        prefix: element.content.numericPrefix,
        suffix: element.content.numericSuffix,
        unit: element.content.numericUnit,
        decimals: i === steps ? (element.content.numericDecimals ?? 0) : 0,
      });

      const popTag =
        i === 0
          ? `\\fscx85\\fscy85\\t(0,${Math.round(stepDur * 900)},\\fscx104\\fscy104)`
          : i === steps
            ? `\\fscx106\\fscy106\\t(0,180,\\fscx100\\fscy100)\\fad(0,${element.animation.exitMs})`
            : '';

      dialogues.push(
        `Dialogue: 2,${formatAssTime(t0)},${formatAssTime(t1)},${styleName},,0,0,0,,{\\an5\\pos(${xPx},${textY})\\c${accentAss}\\b1${popTag}}${escapeAssText(numStr)}`
      );
    }

    if (element.content.secondaryText) {
      const subSize = Math.max(16, Math.round(element.style.fontSize * 0.52));
      const subY = yPx + Math.round(20 * element.position.scale);
      dialogues.push(
        `Dialogue: 2,${formatAssTime(startSec)},${formatAssTime(endSec)},${styleName},,0,0,0,,{\\an5\\pos(${xPx},${subY})\\fs${subSize}\\c${primaryAss}\\b0\\fad(${element.animation.entryMs},${element.animation.exitMs})}${escapeAssText(element.content.secondaryText)}`
      );
    }

    if (typeof element.content.progressPct === 'number') {
      const barW = Math.round(cardW * 0.78);
      const pct = Math.max(0.05, Math.min(1, element.content.progressPct / 100));
      const fillW = Math.max(8, Math.round(barW * pct));
      const barY = yPx + Math.round((hh - 14) * 0.9);
      const bx0 = -Math.round(barW / 2);
      const trackVec = `m ${bx0} -4 l ${bx0 + barW} -4 l ${bx0 + barW} 4 l ${bx0} 4`;
      const fillVec = `m ${bx0} -4 l ${bx0 + fillW} -4 l ${bx0 + fillW} 4 l ${bx0} 4`;
      dialogues.push(
        `Dialogue: 2,${formatAssTime(startSec)},${formatAssTime(endSec)},${styleName},,0,0,0,,{\\an5\\pos(${xPx},${barY})\\p1\\c&H40FFFFFF&\\bord0}${trackVec}{\\p0}`
      );
      dialogues.push(
        `Dialogue: 2,${formatAssTime(startSec)},${formatAssTime(endSec)},${styleName},,0,0,0,,{\\an5\\pos(${xPx},${barY})\\p1\\c${accentAss}\\bord0\\fscx10\\t(0,650,\\fscx100)}${fillVec}{\\p0}`
      );
    }

    return dialogues;
  }

  // Fallback static numeric callout
  dialogues.push(
    `Dialogue: 2,${formatAssTime(startSec)},${formatAssTime(endSec)},${styleName},,0,0,0,,{\\an5\\pos(${xPx},${yPx})\\c${accentAss}\\b1\\fad(${element.animation.entryMs},${element.animation.exitMs})}${escapeAssText(element.content.text)}`
  );
  return dialogues;
}
