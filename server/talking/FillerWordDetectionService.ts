import crypto from 'crypto';
import type { TalkingFillerCandidate, TranscriptSegment } from '../types.ts';

interface FillerRule {
  tokens: string[];
  meaningfulContextRegex?: RegExp;
  label: string;
}

const MULTILANG_FILLER_RULES: FillerRule[] = [
  // Portuguese hesitation & discourse fillers
  {
    tokens: ['ah', 'ahn', 'uh', 'uhm', 'hum', 'hmm', 'ehm', 'hã'],
    label: 'Hesitação vocal',
  },
  {
    tokens: ['né'],
    meaningfulContextRegex: /\?$/,
    label: 'Vício de linguagem ("né")',
  },
  {
    tokens: ['tipo'],
    meaningfulContextRegex: /\b(um|uma|esse|este|aquele|cada|outro|qualquer|mesmo|todo|que|qual|algum|nenhum)\s+tipo(\s+de)?\b|\btipo\s+de\b/i,
    label: 'Vício de linguagem ("tipo")',
  },
  {
    tokens: ['então'],
    meaningfulContextRegex: /^\s*então\b.{12,}\b(porque|por isso|acontece|vamos|podemos)\b|\b(e|mas|então)\s+então\b|\bentão\s+(vamos|podemos|você|a gente|eu|ele)\b/i,
    label: 'Marcador de preenchimento ("então")',
  },
  {
    tokens: ['é'],
    meaningfulContextRegex: /\b(isso|ele|ela|você|não|que|como|onde|quando|quem|tudo|nada|sempre|claro|verdade|realmente|importante|possível|preciso|bom)\s+é\b|\bé\s+(um|uma|o|a|que|muito|bem|tão|assim|verdade|importante|fundamental)\b/i,
    label: 'Hesitação ("é...")',
  },
  {
    tokens: ['basicamente'],
    meaningfulContextRegex: /\bbasicamente\s+(significa|funciona|consiste)\b/i,
    label: 'Advérbio repetitivo ("basicamente")',
  },
  {
    tokens: ['assim'],
    meaningfulContextRegex: /\b(mesmo|desse jeito|desta forma|como|faz|fazer|funciona|por|seja|fica|ficou)\s+assim\b|\bassim\s+como\b/i,
    label: 'Vício de linguagem ("assim")',
  },
  {
    tokens: ['sabe'],
    meaningfulContextRegex: /\b(ninguém|você|ele|ela|todo mundo|quem)\s+sabe\b/i,
    label: 'Vício de linguagem ("sabe")',
  },
  // English fillers
  {
    tokens: ['um', 'uh', 'er', 'erm'],
    label: 'Vocal hesitation',
  },
  {
    tokens: ['like'],
    meaningfulContextRegex: /\b(i|we|you|they|would|really|don't|do)\s+like\b|\blooks?\s+like\b/i,
    label: 'Filler word ("like")',
  },
  {
    tokens: ['basically', 'literally'],
    label: 'Overused filler',
  },
  // Spanish & French fillers
  {
    tokens: ['eh', 'este', 'pues'],
    label: 'Muletilla ("este/eh/pues")',
  },
  {
    tokens: ['euh', 'ben'],
    label: 'Hésitation vocale ("euh/ben")',
  },
];

function normalizeToken(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/^[.,!?;:"'()[\]—-]+|[.,!?;:"'()[\]—-]+$/g, '');
}

/**
 * Detects filler words, hesitations, false-starts and duplicate words in clip-relative timestamps.
 * Never alters transcript text destructively; returns candidate items the user can approve/reject.
 */
export function detectFillersAndRepetitions(params: {
  clipStart: number;
  clipEnd: number;
  segments: TranscriptSegment[];
  language?: string;
  autoApproveSafe?: boolean;
}): TalkingFillerCandidate[] {
  const {
    clipStart,
    clipEnd,
    segments,
    language = 'pt-BR',
    autoApproveSafe = true,
  } = params;
  const duration = Math.max(0.5, clipEnd - clipStart);
  const candidates: TalkingFillerCandidate[] = [];

  for (const seg of segments) {
    if (seg.end <= clipStart || seg.start >= clipEnd) continue;
    const segText = seg.text.trim();
    const words =
      seg.words && seg.words.length > 0
        ? seg.words
        : segText
            .split(/\s+/)
            .filter(Boolean)
            .map((w, idx, arr) => {
              const span = (seg.end - seg.start) / Math.max(1, arr.length);
              return {
                word: w,
                start: seg.start + idx * span,
                end: seg.start + (idx + 1) * span,
              };
            });

    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      const relStart = Math.max(0, w.start - clipStart);
      const relEnd = Math.min(duration, w.end - clipStart);
      if (relEnd - relStart < 0.08) continue;

      const norm = normalizeToken(w.word);
      if (!norm) continue;

      // 1. Immediate consecutive repetition ("eu eu", "que que", "the the")
      if (i > 0) {
        const prevNorm = normalizeToken(words[i - 1].word);
        if (prevNorm && prevNorm === norm && norm.length >= 1) {
          candidates.push({
            id: `fil-${crypto.randomUUID().slice(0, 6)}`,
            word: w.word,
            start: Number(relStart.toFixed(3)),
            end: Number(relEnd.toFixed(3)),
            language,
            contextualPreserve: false,
            approved: autoApproveSafe,
            reason: `Repetição imediata ("${prevNorm} ${norm}")`,
          });
          continue;
        }
      }

      // 2. Multi-word phrase check ("tipo assim", "you know", "o sea")
      if (i + 1 < words.length) {
        const nextNorm = normalizeToken(words[i + 1].word);
        const bigram = `${norm} ${nextNorm}`;
        if (
          bigram === 'tipo assim' ||
          bigram === 'you know' ||
          bigram === 'o sea' ||
          bigram === 'quer dizer'
        ) {
          const bEnd = Math.min(duration, words[i + 1].end - clipStart);
          candidates.push({
            id: `fil-${crypto.randomUUID().slice(0, 6)}`,
            word: `${w.word} ${words[i + 1].word}`,
            start: Number(relStart.toFixed(3)),
            end: Number(bEnd.toFixed(3)),
            language,
            contextualPreserve: false,
            approved: autoApproveSafe,
            reason: `Expressão de preenchimento ("${bigram}")`,
          });
          i++;
          continue;
        }
      }

      // 3. Single-token hesitation / filler rules
      const rule = MULTILANG_FILLER_RULES.find(
        (r) => r.tokens.includes(norm)
      );
      if (!rule) continue;

      const localContext = words
        .slice(Math.max(0, i - 2), Math.min(words.length, i + 3))
        .map((item) => item.word)
        .join(' ');
      const hasCommaOrPauseAround =
        /[,;…-]$/.test(w.word) ||
        (i > 0 && w.start - words[i - 1].end >= 0.22) ||
        (i + 1 < words.length && words[i + 1].start - w.end >= 0.22);

      const contextualPreserve = Boolean(
        rule.meaningfulContextRegex &&
          rule.meaningfulContextRegex.test(localContext) &&
          !hasCommaOrPauseAround
      );

      // Avoid chopping ultra-short mid-word articles like PT "é" or "um" unless isolated/hesitant
      if (norm === 'é' && !hasCommaOrPauseAround && words.length > 2) {
        continue;
      }
      if (
        norm === 'um' &&
        !language.toLowerCase().startsWith('en') &&
        !hasCommaOrPauseAround &&
        words.length > 2
      ) {
        continue;
      }

      candidates.push({
        id: `fil-${crypto.randomUUID().slice(0, 6)}`,
        word: w.word,
        start: Number(relStart.toFixed(3)),
        end: Number(relEnd.toFixed(3)),
        language,
        contextualPreserve,
        approved: !contextualPreserve && autoApproveSafe,
        reason: contextualPreserve
          ? `${rule.label} — preservado pelo contexto`
          : rule.label,
      });
    }
  }

  return candidates;
}
