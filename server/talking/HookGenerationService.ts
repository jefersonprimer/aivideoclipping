import crypto from 'crypto';
import type { SecondHookSignal } from '../longvideo/HookDetectionService.ts';
import type { TalkingHookSuggestion, TranscriptSegment } from '../types.ts';

function cleanSnippet(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Produces 3 opening hook suggestions grounded in the clip content.
 * Non-verbatim editorial hooks are explicitly marked `isAddedText: true` so
 * `[Texto adicionado]` is clearly communicated instead of inventing fake spoken quotes.
 */
export function generateTalkingHookSuggestions(params: {
  clipStart: number;
  clipEnd: number;
  segments: TranscriptSegment[];
  hooks?: SecondHookSignal[];
  keywords?: string[];
}): TalkingHookSuggestion[] {
  const { clipStart, clipEnd, segments, hooks = [], keywords = [] } = params;

  const inRange = segments
    .filter((s) => s.end > clipStart && s.start < clipEnd)
    .map((s) => ({
      text: cleanSnippet(s.text),
      relStart: Math.max(0, Number((s.start - clipStart).toFixed(2))),
    }))
    .filter((s) => s.text.length >= 6);

  const suggestions: TalkingHookSuggestion[] = [];

  // 1. Best verbatim spoken hook from the video itself
  const clipHooks = hooks
    .filter((h) => h.t >= clipStart && h.t <= clipEnd && h.hookText)
    .sort((a, b) => b.hookScore - a.hookScore);

  if (clipHooks[0]?.hookText) {
    suggestions.push({
      id: `hk-${crypto.randomUUID().slice(0, 6)}`,
      text: cleanSnippet(clipHooks[0].hookText).slice(0, 68),
      sourceStart: Number(Math.max(0, clipHooks[0].t - clipStart).toFixed(2)),
      isAddedText: false,
      reason: clipHooks[0].reasons[0] || 'Frase de maior retenção dita no trecho',
    });
  } else if (inRange[0]) {
    suggestions.push({
      id: `hk-${crypto.randomUUID().slice(0, 6)}`,
      text: inRange[0].text.slice(0, 68),
      sourceStart: inRange[0].relStart,
      isAddedText: false,
      reason: 'Abertura direta da fala original',
    });
  }

  // 2. Question / curiosity verbatim or added-text headline
  const questionSeg = inRange.find((s) => /\?/.test(s.text));
  if (questionSeg) {
    suggestions.push({
      id: `hk-${crypto.randomUUID().slice(0, 6)}`,
      text: questionSeg.text.slice(0, 68),
      sourceStart: questionSeg.relStart,
      isAddedText: false,
      reason: 'Pergunta dita no vídeo que gera curiosidade',
    });
  } else {
    const topic =
      keywords[0] ||
      inRange[0]?.text
        .split(/\s+/)
        .filter((w) => w.length >= 5)[0] ||
      'este assunto';
    suggestions.push({
      id: `hk-${crypto.randomUUID().slice(0, 6)}`,
      text: `O detalhe sobre ${topic.toLowerCase()} que muda tudo`,
      isAddedText: true,
      reason: 'Título de abertura editorial [Texto adicionado]',
    });
  }

  // 3. Punchy editorial banner hook (always explicitly marked as added text)
  const coreTopic =
    keywords[1] ||
    keywords[0] ||
    inRange
      .flatMap((s) => s.text.split(/\s+/))
      .find((w) => w.length >= 6) ||
    'este ponto';

  suggestions.push({
    id: `hk-${crypto.randomUUID().slice(0, 6)}`,
    text: `Preste atenção nisso sobre ${coreTopic.replace(/[.,!?]/g, '').toLowerCase()}`,
    isAddedText: true,
    reason: 'Gancho visual de abertura [Texto adicionado]',
  });

  return suggestions.slice(0, 3);
}
