import { escapeAssText, formatAssTime, hexToAssColor } from '../autohook/HeadlineAnimationEngine.ts';
import type {
  MotionGraphicsElement,
  MotionGraphicsElementContent,
  MotionInfographicType,
} from '../types.ts';
import type { SpokenNumberMatch } from './DynamicNumberEngine.ts';

export const ALL_INFOGRAPHIC_TYPES: MotionInfographicType[] = [
  'bar_chart',
  'percentage_chart',
  'comparison',
  'numeric_kpi',
  'progress_bar',
  'timeline',
  'ranking',
  'numbered_list',
  'flow_diagram',
];

export interface GroundedInfographicCue {
  infographicType: MotionInfographicType;
  startSec: number;
  endSec: number;
  reason: string;
  contextTopic: string;
  content: MotionGraphicsElementContent;
}

/**
 * Extracts strictly grounded infographic candidates from real spoken transcript text,
 * numbers, comparisons, enumerations, or timeline years. Never hallucinates figures.
 */
export function detectGroundedInfographics(params: {
  clipSegments: Array<{ start: number; end: number; text: string }>;
  spokenNumbers: SpokenNumberMatch[];
}): GroundedInfographicCue[] {
  const { clipSegments, spokenNumbers } = params;
  const results: GroundedInfographicCue[] = [];

  // 1. Two-value percentage/bar/comparison detection inside spoken segments
  for (const seg of clipSegments) {
    const segNums = spokenNumbers.filter(
      (n) => n.startSec >= seg.start - 0.5 && n.startSec <= seg.end + 0.5
    );
    const text = seg.text.trim();
    const lower = text.toLowerCase();

    // Comparison pattern: "antes ... agora", "X vs Y", "de X para Y", "enquanto"
    const deParaMatch = text.match(/de\s+(\d+(?:[\.,]\d+)?%?)\s+(?:para|até)\s+(\d+(?:[\.,]\d+)?%?)/i);
    if (deParaMatch) {
      results.push({
        infographicType: 'comparison',
        startSec: seg.start,
        endSec: Math.min(seg.end + 1.5, seg.start + 4.2),
        reason: 'Comparação direta de evolução mencionada na fala',
        contextTopic: 'comparison',
        content: {
          text: 'EVOLUÇÃO',
          infographicType: 'comparison',
          comparisonLeft: { label: 'ANTES', value: deParaMatch[1] },
          comparisonRight: { label: 'AGORA', value: deParaMatch[2] },
        },
      });
      continue;
    }

    const vsMatch = text.match(/\b([A-Za-zÀ-ÿ0-9]{2,14})\s+(?:vs\.?|versus|contra|em vez de)\s+([A-Za-zÀ-ÿ0-9]{2,14})\b/i);
    if (vsMatch) {
      results.push({
        infographicType: 'comparison',
        startSec: seg.start,
        endSec: Math.min(seg.end + 1.4, seg.start + 4),
        reason: 'Comparativo direto entre dois conceitos citados',
        contextTopic: 'comparison',
        content: {
          text: 'COMPARATIVO',
          infographicType: 'comparison',
          comparisonLeft: { label: vsMatch[1].toUpperCase(), value: 'Opção A' },
          comparisonRight: { label: vsMatch[2].toUpperCase(), value: 'Opção B' },
        },
      });
      continue;
    }

    // Percentage progress bar / chart when speaker states an explicit %
    const pctMatch = segNums.find((n) => n.kind === 'percentage');
    if (pctMatch) {
      results.push({
        infographicType: segNums.length >= 2 ? 'bar_chart' : 'percentage_chart',
        startSec: pctMatch.startSec,
        endSec: Math.min(seg.end + 1.8, pctMatch.startSec + 3.8),
        reason: 'Estatística percentual falada no trecho',
        contextTopic: 'statistics',
        content: {
          text: `${pctMatch.value}%`,
          secondaryText: text.split(/\s+/).slice(0, 5).join(' '),
          infographicType: segNums.length >= 2 ? 'bar_chart' : 'percentage_chart',
          progressPct: Math.max(4, Math.min(100, pctMatch.value)),
          bars:
            segNums.length >= 2
              ? segNums.slice(0, 3).map((n, idx) => ({
                  label: `Dado ${idx + 1}`,
                  value: Math.max(5, Math.min(100, n.value)),
                  displayValue: n.formattedFinal,
                }))
              : undefined,
        },
      });
      continue;
    }

    // Timeline pattern: two years mentioned (e.g. 2018 ... 2026)
    const years = Array.from(text.matchAll(/\b(19\d{2}|20[0-3]\d)\b/g)).map((m) => m[1]);
    if (years.length >= 2) {
      results.push({
        infographicType: 'timeline',
        startSec: seg.start,
        endSec: Math.min(seg.end + 1.5, seg.start + 4.2),
        reason: 'Linha do tempo histórica citada na fala',
        contextTopic: 'history',
        content: {
          text: 'LINHA DO TEMPO',
          infographicType: 'timeline',
          listItems: Array.from(new Set(years))
            .slice(0, 4)
            .map((yr) => ({ label: yr })),
        },
      });
      continue;
    }

    // Enumerated list cues: "primeiro ... segundo", "três passos", "top 3", "1) ... 2)"
    if (/\b(primeiro|segundo|terceiro|três passos|3 passos|3 pilares|top\s*3|etapas)\b/i.test(lower)) {
      const items: Array<{ label: string; value?: string }> = [];
      if (/primeiro/i.test(lower)) items.push({ label: '1. Primeiro ponto' });
      if (/segundo/i.test(lower)) items.push({ label: '2. Segundo ponto' });
      if (/terceiro/i.test(lower)) items.push({ label: '3. Terceiro ponto' });
      if (items.length < 2) {
        items.push({ label: 'Passo 1' }, { label: 'Passo 2' }, { label: 'Passo 3' });
      }
      results.push({
        infographicType: /top/i.test(lower) ? 'ranking' : 'numbered_list',
        startSec: seg.start,
        endSec: Math.min(seg.end + 1.6, seg.start + 4),
        reason: 'Estrutura sequencial / lista mencionada na fala',
        contextTopic: 'list',
        content: {
          text: /top/i.test(lower) ? 'RANKING' : 'PONTOS-CHAVE',
          infographicType: /top/i.test(lower) ? 'ranking' : 'numbered_list',
          listItems: items.slice(0, 4),
        },
      });
    }
  }

  return results;
}

export function buildInfographicAssDialogues(params: {
  element: MotionGraphicsElement;
  startSec: number;
  endSec: number;
  xPx: number;
  yPx: number;
  frameWidth: number;
  styleName: string;
}): string[] {
  const { element, startSec, endSec, xPx, yPx, frameWidth, styleName } = params;
  if (endSec - startSec < 0.4) return [];

  const kind: MotionInfographicType = element.content.infographicType || 'bar_chart';
  const primaryAss = hexToAssColor(element.style.primaryColor);
  const accentAss = hexToAssColor(element.style.accentColor);
  const bgAlpha = Math.round((1 - element.style.bgOpacity) * 255)
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
  const bgAss = hexToAssColor(element.style.bgColor, bgAlpha);

  const cardW = Math.round((element.position.widthPct / 100) * frameWidth * element.position.scale);
  const cardH = Math.round(
    (kind === 'numbered_list' || kind === 'ranking' ? 156 : 138) * element.position.scale
  );
  const hw = Math.round(cardW / 2);
  const hh = Math.round(cardH / 2);
  const r = Math.min(18, element.style.borderRadius);

  const cardVec = `m ${-hw + r} ${-hh} l ${hw - r} ${-hh} b ${hw} ${-hh} ${hw} ${-hh} ${hw} ${-hh + r} l ${hw} ${hh - r} b ${hw} ${hh} ${hw} ${hh} ${hw - r} ${hh} l ${-hw + r} ${hh} b ${-hw} ${hh} ${-hw} ${hh} ${-hw} ${hh - r} l ${-hw} ${-hh + r} b ${-hw} ${-hh} ${-hw} ${-hh} ${-hw + r} ${-hh}`;
  const dialogues: string[] = [];

  // Card Container
  dialogues.push(
    `Dialogue: 1,${formatAssTime(startSec)},${formatAssTime(endSec)},${styleName},,0,0,0,,{\\an5\\pos(${xPx},${yPx})\\p1\\c${bgAss}\\bord1.5\\3c${accentAss}\\fad(${element.animation.entryMs},${element.animation.exitMs})}${cardVec}{\\p0}`
  );

  // Header Title
  const titleSize = Math.max(15, Math.round(element.style.fontSize * 0.56));
  const titleY = yPx - hh + Math.round(24 * element.position.scale);
  dialogues.push(
    `Dialogue: 2,${formatAssTime(startSec)},${formatAssTime(endSec)},${styleName},,0,0,0,,{\\an5\\pos(${xPx},${titleY})\\fs${titleSize}\\c${accentAss}\\b1\\fad(${element.animation.entryMs},${element.animation.exitMs})}${escapeAssText(element.content.text || 'RESUMO')}`
  );

  const bodySize = Math.max(14, Math.round(element.style.fontSize * 0.48));

  if (kind === 'comparison' && element.content.comparisonLeft && element.content.comparisonRight) {
    const colOffset = Math.round(hw * 0.48);
    const valY = yPx + Math.round(14 * element.position.scale);
    const leftText = `${escapeAssText(element.content.comparisonLeft.label)}\\N{\\fs${Math.round(titleSize * 1.15)}\\c${primaryAss}\\b1}${escapeAssText(element.content.comparisonLeft.value)}`;
    const rightText = `${escapeAssText(element.content.comparisonRight.label)}\\N{\\fs${Math.round(titleSize * 1.15)}\\c${accentAss}\\b1}${escapeAssText(element.content.comparisonRight.value)}`;

    dialogues.push(
      `Dialogue: 2,${formatAssTime(startSec)},${formatAssTime(endSec)},${styleName},,0,0,0,,{\\an5\\pos(${xPx - colOffset},${valY})\\fs${bodySize}\\c&HB4B4B8&\\fad(${element.animation.entryMs},${element.animation.exitMs})}${leftText}`
    );
    dialogues.push(
      `Dialogue: 2,${formatAssTime(startSec)},${formatAssTime(endSec)},${styleName},,0,0,0,,{\\an5\\pos(${xPx + colOffset},${valY})\\fs${bodySize}\\c${accentAss}\\fad(${element.animation.entryMs},${element.animation.exitMs})}${rightText}`
    );
    // Divider line
    dialogues.push(
      `Dialogue: 2,${formatAssTime(startSec)},${formatAssTime(endSec)},${styleName},,0,0,0,,{\\an5\\pos(${xPx},${valY})\\p1\\c&H50FFFFFF&\\bord0}m -1 -28 l 1 -28 l 1 28 l -1 28{\\p0}`
    );
    return dialogues;
  }

  if (kind === 'percentage_chart' || kind === 'progress_bar') {
    const pct = Math.max(5, Math.min(100, element.content.progressPct ?? 65));
    const barW = Math.round(cardW * 0.8);
    const fillW = Math.max(10, Math.round(barW * (pct / 100)));
    const bx0 = -Math.round(barW / 2);
    const barY = yPx + Math.round(24 * element.position.scale);
    dialogues.push(
      `Dialogue: 2,${formatAssTime(startSec)},${formatAssTime(endSec)},${styleName},,0,0,0,,{\\an5\\pos(${xPx},${barY})\\p1\\c&H38FFFFFF&\\bord0}m ${bx0} -7 l ${bx0 + barW} -7 l ${bx0 + barW} 7 l ${bx0} 7{\\p0}`
    );
    dialogues.push(
      `Dialogue: 2,${formatAssTime(startSec)},${formatAssTime(endSec)},${styleName},,0,0,0,,{\\an5\\pos(${xPx},${barY})\\p1\\c${accentAss}\\bord0\\fscx10\\t(0,580,\\fscx100)}m ${bx0} -7 l ${bx0 + fillW} -7 l ${bx0 + fillW} 7 l ${bx0} 7{\\p0}`
    );
    if (element.content.secondaryText) {
      dialogues.push(
        `Dialogue: 2,${formatAssTime(startSec)},${formatAssTime(endSec)},${styleName},,0,0,0,,{\\an5\\pos(${xPx},${yPx - 4})\\fs${bodySize}\\c${primaryAss}}${escapeAssText(element.content.secondaryText)}`
      );
    }
    return dialogues;
  }

  if (kind === 'bar_chart' && element.content.bars?.length) {
    const bars = element.content.bars.slice(0, 4);
    const maxVal = Math.max(1, ...bars.map((b) => b.value));
    const trackW = Math.round(cardW * 0.56);
    bars.forEach((b, idx) => {
      const rowY = yPx - 14 + idx * Math.round(24 * element.position.scale);
      const fw = Math.max(10, Math.round((b.value / maxVal) * trackW));
      dialogues.push(
        `Dialogue: 2,${formatAssTime(startSec)},${formatAssTime(endSec)},${styleName},,0,0,0,,{\\an4\\pos(${xPx - hw + 18},${rowY})\\fs${bodySize}\\c${primaryAss}}${escapeAssText(b.label)}`
      );
      dialogues.push(
        `Dialogue: 2,${formatAssTime(startSec)},${formatAssTime(endSec)},${styleName},,0,0,0,,{\\an5\\pos(${xPx + 24},${rowY})\\p1\\c${accentAss}\\bord0\\fscx15\\t(0,${420 + idx * 90},\\fscx100)}m ${-Math.round(trackW / 2)} -5 l ${-Math.round(trackW / 2) + fw} -5 l ${-Math.round(trackW / 2) + fw} 5 l ${-Math.round(trackW / 2)} 5{\\p0}`
      );
    });
    return dialogues;
  }

  // Timeline / numbered_list / ranking / flow_diagram / numeric_kpi
  const list = element.content.listItems?.slice(0, 4) ?? [];
  if (list.length > 0) {
    const lines = list.map((it) =>
      it.value ? `${escapeAssText(it.label)} (${escapeAssText(it.value)})` : escapeAssText(it.label)
    );
    const joined = kind === 'timeline' || kind === 'flow_diagram' ? lines.join('  ->  ') : lines.join('\\N');
    dialogues.push(
      `Dialogue: 2,${formatAssTime(startSec)},${formatAssTime(endSec)},${styleName},,0,0,0,,{\\an5\\pos(${xPx},${yPx + 14})\\fs${bodySize}\\c${primaryAss}\\fad(${element.animation.entryMs},${element.animation.exitMs})}${joined}`
    );
  } else if (element.content.secondaryText) {
    dialogues.push(
      `Dialogue: 2,${formatAssTime(startSec)},${formatAssTime(endSec)},${styleName},,0,0,0,,{\\an5\\pos(${xPx},${yPx + 14})\\fs${bodySize}\\c${primaryAss}\\fad(${element.animation.entryMs},${element.animation.exitMs})}${escapeAssText(element.content.secondaryText)}`
    );
  }

  return dialogues;
}
