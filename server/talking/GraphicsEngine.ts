import crypto from 'crypto';
import type { TalkingGraphicElement, TranscriptSegment } from '../types.ts';

function pickEmojiForSentence(text: string): string {
  const lower = text.toLowerCase();
  if (/(dinheiro|lucro|venda|faturamento|preço|invest)/.test(lower)) return '💰';
  if (/(erro|cuidado|atenção|nunca|perigo|problema)/.test(lower)) return '⚠️';
  if (/(dica|ideia|segredo|estratégia|aprenda|método)/.test(lower)) return '💡';
  if (/(crescimento|resultado|sucesso|escalar|meta|topo)/.test(lower)) return '🚀';
  if (/\d+%|\d+x/i.test(lower)) return '📈';
  if (/\?/.test(lower)) return '❓';
  return '✨';
}

function extractStatToken(text: string): string | null {
  const m = text.match(
    /(?:R\$\s?\d+(?:[.,]\d+)?(?:\s?(?:mil|mi|k|M))?|\d+(?:[.,]\d+)?%|\d+x|\b\d{2,}\s?(?:minutos|horas|dias|anos|vezes|passos|dicas)\b)/i
  );
  return m ? m[0].trim() : null;
}

function extractHeadlineKeyword(text: string): string | null {
  const clean = text
    .replace(/[.,!?;:"'()[\]—-]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 5);
  if (!clean.length) return null;
  clean.sort((a, b) => b.length - a.length);
  return clean[0].toUpperCase().slice(0, 18);
}

/**
 * Generates contextual Motion Graphics overlays (keywords, stats/numbers, section titles,
 * arrows/circles/emojis) placed safely outside bottom caption regions and centered faces.
 */
export function generateSmartGraphics(params: {
  clipStart: number;
  clipEnd: number;
  enabled: boolean;
  segments: TranscriptSegment[];
  faceFocusY?: number;
}): TalkingGraphicElement[] {
  const { clipStart, clipEnd, enabled, segments, faceFocusY = 0.44 } = params;
  if (!enabled) return [];

  const duration = Math.max(1, clipEnd - clipStart);
  const items: TalkingGraphicElement[] = [];

  // Safe vertical zone above speaker forehead/top banner so bottom subtitles & face stay unobstructed
  const safeTopY = faceFocusY > 0.32 ? 0.16 : 0.12;
  const maxItems = Math.max(1, Math.min(5, Math.floor(duration / 4.5)));

  for (const seg of segments) {
    if (items.length >= maxItems) break;
    if (seg.end <= clipStart || seg.start >= clipEnd) continue;

    const relStart = Math.max(0.4, seg.start - clipStart);
    const relEnd = Math.min(duration - 0.3, relStart + 2.6);
    if (relEnd - relStart < 1.1) continue;
    if (items.some((it) => Math.abs(it.start - relStart) < 3.6)) continue;

    const txt = seg.text.trim();
    const stat = extractStatToken(txt);
    if (stat) {
      items.push({
        id: `gfx-${crypto.randomUUID().slice(0, 6)}`,
        start: Number(relStart.toFixed(2)),
        end: Number(relEnd.toFixed(2)),
        type: 'stat',
        text: stat,
        subtext: extractHeadlineKeyword(txt) ?? 'DESTAQUE',
        x: 0.5,
        y: safeTopY,
        enabled: true,
      });
      continue;
    }

    if (/^(passo|etapa|regra|segredo|dica|ponto|1\.|2\.|3\.)/i.test(txt)) {
      items.push({
        id: `gfx-${crypto.randomUUID().slice(0, 6)}`,
        start: Number(relStart.toFixed(2)),
        end: Number(relEnd.toFixed(2)),
        type: 'title',
        text: txt.split(/\s+/).slice(0, 4).join(' ').toUpperCase(),
        x: 0.5,
        y: safeTopY,
        enabled: true,
      });
      continue;
    }

    const kw = extractHeadlineKeyword(txt);
    if (kw) {
      const emoji = pickEmojiForSentence(txt);
      items.push({
        id: `gfx-${crypto.randomUUID().slice(0, 6)}`,
        start: Number(relStart.toFixed(2)),
        end: Number(relEnd.toFixed(2)),
        type: items.length % 2 === 0 ? 'keyword' : 'emoji',
        text: `${emoji} ${kw}`,
        x: items.length % 2 === 0 ? 0.5 : 0.24,
        y: safeTopY,
        enabled: true,
      });
    }
  }

  return items;
}
