import crypto from 'crypto';
import { detectFillersAndRepetitions } from '../talking/FillerWordDetectionService.ts';
import type {
  SpeechCleanupChange,
  SpeechCleanupFillerCategories,
  TranscriptSegment,
} from '../types.ts';

const INTENTIONAL_EMPHASIS_WORDS = new Set([
  'muito',
  'nunca',
  'sempre',
  'bem',
  'mais',
  'menos',
  'devagar',
  'calma',
  'calmo',
  'very',
  'never',
  'always',
  'really',
  'so',
  'mucho',
  'nunca',
  'siempre',
]);

const HESITATION_TOKENS = new Set([
  'ah',
  'ahn',
  'uh',
  'uhm',
  'hum',
  'hmm',
  'ehm',
  'hã',
  'é',
  'um',
  'er',
  'erm',
  'eh',
  'euh',
]);

const FALSE_START_BIGRAMS = new Set([
  'tipo assim',
  'quer dizer',
  'ou seja',
  'you know',
  'i mean',
  'o sea',
  'es decir',
]);

const EXTRA_DISCOURSE_RULES: Array<{
  tokens: string[];
  label: string;
  meaningfulRegex?: RegExp;
}> = [
  {
    tokens: ['bom', 'olha'],
    label: 'Marcador conversacional inicial',
    meaningfulRegex: /\b(é\s+bom|muito\s+bom|bom\s+dia|bom\s+trabalho|olha\s+(só\s+)?(para|isso|como|esse|essa|o|a))\b/i,
  },
  {
    tokens: ['enfim', 'digamos'],
    label: 'Vício de linguagem ("enfim/digamos")',
  },
  {
    tokens: ['literalmente'],
    label: 'Advérbio de preenchimento ("literalmente")',
  },
];

function normalizeWord(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/^[.,!?;:"'()[\]—…-]+|[.,!?;:"'()[\]—…-]+$/g, '');
}

function classifyFillerSubType(word: string, reason: string): {
  category: keyof SpeechCleanupFillerCategories;
  subType: string;
} {
  const norm = normalizeWord(word);
  if (/repeti/i.test(reason)) {
    return { category: 'repetitions', subType: 'word_repetition' };
  }
  if (FALSE_START_BIGRAMS.has(norm) || /expressão de preenchimento/i.test(reason)) {
    return { category: 'falseStarts', subType: 'false_start_phrase' };
  }
  if (HESITATION_TOKENS.has(norm) || /hesita/i.test(reason)) {
    return { category: 'hesitations', subType: 'vocal_hesitation' };
  }
  return { category: 'discourseMarkers', subType: 'discourse_filler' };
}

function segmentHasOverlappingSpeakers(
  seg: TranscriptSegment,
  allSegments: TranscriptSegment[]
): boolean {
  if (seg.speakers && seg.speakers.length > 1) return true;
  if (!seg.speaker) return false;
  return allSegments.some(
    (other) =>
      other.id !== seg.id &&
      other.speaker &&
      other.speaker !== seg.speaker &&
      other.start < seg.end - 0.05 &&
      other.end > seg.start + 0.05
  );
}

export function detectFillersForSpeechCleanup(params: {
  clipStart: number;
  clipEnd: number;
  segments: TranscriptSegment[];
  language?: string;
  categories: SpeechCleanupFillerCategories;
  noisyAudio?: boolean;
}): {
  changes: SpeechCleanupChange[];
  overlapProtectedCount: number;
  preservedCount: number;
} {
  const {
    clipStart,
    clipEnd,
    segments,
    language = 'pt-BR',
    categories,
    noisyAudio = false,
  } = params;

  const duration = Math.max(0.5, clipEnd - clipStart);
  const baseFillers = detectFillersAndRepetitions({
    clipStart,
    clipEnd,
    segments,
    language,
    autoApproveSafe: true,
  });

  const changes: SpeechCleanupChange[] = [];
  let overlapProtectedCount = 0;
  let preservedCount = 0;

  const matchedKeys = new Set<string>();

  for (const f of baseFillers) {
    const key = `${f.start.toFixed(2)}:${normalizeWord(f.word)}`;
    matchedKeys.add(key);

    const { category, subType } = classifyFillerSubType(f.word, f.reason);
    if (!categories[category]) continue;

    const absMid = clipStart + (f.start + f.end) / 2;
    const ownerSeg = segments.find((s) => absMid >= s.start - 0.08 && absMid <= s.end + 0.08);
    const overlapping = ownerSeg ? segmentHasOverlappingSpeakers(ownerSeg, segments) : false;

    if (overlapping) {
      overlapProtectedCount++;
      preservedCount++;
      changes.push({
        id: `sc-fil-${crypto.randomUUID().slice(0, 6)}`,
        type: 'filler',
        subType: 'overlap_protected',
        originalStartSec: f.start,
        originalEndSec: f.end,
        durationSec: Number((f.end - f.start).toFixed(3)),
        originalText: f.word,
        resultingText: f.word,
        reason: `Preservado em fala simultânea ("${f.word}")`,
        confidence: 0.94,
        status: 'rejected',
        needsUserApproval: false,
        protectedReason: 'Fala simultânea entre falantes',
        segmentId: ownerSeg?.id,
        speaker: ownerSeg?.speaker,
        language,
      });
      continue;
    }

    const norm = normalizeWord(f.word);
    const isIntentionalRepeat =
      category === 'repetitions' && INTENTIONAL_EMPHASIS_WORDS.has(norm);

    if (f.contextualPreserve) {
      preservedCount++;
      changes.push({
        id: `sc-fil-${crypto.randomUUID().slice(0, 6)}`,
        type: 'filler',
        subType,
        originalStartSec: f.start,
        originalEndSec: f.end,
        durationSec: Number((f.end - f.start).toFixed(3)),
        originalText: f.word,
        resultingText: f.word,
        reason: f.reason,
        confidence: 0.88,
        status: 'rejected',
        needsUserApproval: false,
        protectedReason: 'Palavra necessária para o sentido da frase',
        segmentId: ownerSeg?.id,
        speaker: ownerSeg?.speaker,
        language,
      });
      continue;
    }

    if (isIntentionalRepeat) {
      changes.push({
        id: `sc-fil-${crypto.randomUUID().slice(0, 6)}`,
        type: 'filler',
        subType: 'emphasis_repetition_review',
        originalStartSec: f.start,
        originalEndSec: f.end,
        durationSec: Number((f.end - f.start).toFixed(3)),
        originalText: f.word,
        resultingText: '[removido]',
        reason: `Possível ênfase intencional ("${norm} ${norm}") — aguardando revisão`,
        confidence: 0.54,
        status: 'pending',
        needsUserApproval: true,
        segmentId: ownerSeg?.id,
        speaker: ownerSeg?.speaker,
        language,
      });
      continue;
    }

    // Extra noise caution for ultra-short single vowel fillers (< 0.14s) in noisy audio
    const itemDur = f.end - f.start;
    const lowConfidenceNoisy = noisyAudio && itemDur < 0.14 && norm.length <= 2;

    changes.push({
      id: `sc-fil-${crypto.randomUUID().slice(0, 6)}`,
      type: 'filler',
      subType,
      originalStartSec: f.start,
      originalEndSec: f.end,
      durationSec: Number(itemDur.toFixed(3)),
      originalText: f.word,
      resultingText: '[removido]',
      reason: lowConfidenceNoisy
        ? `${f.reason} (baixa duração em áudio com ruído — revisar)`
        : f.reason,
      confidence: lowConfidenceNoisy ? 0.58 : 0.89,
      status: lowConfidenceNoisy ? 'pending' : 'approved',
      needsUserApproval: lowConfidenceNoisy,
      segmentId: ownerSeg?.id,
      speaker: ownerSeg?.speaker,
      language,
    });
  }

  // Scan extra discourse markers ("bom,", "olha,", "enfim,", "digamos") with comma/pause isolation check
  if (categories.discourseMarkers) {
    for (const seg of segments) {
      if (seg.end <= clipStart || seg.start >= clipEnd) continue;
      if (segmentHasOverlappingSpeakers(seg, segments)) continue;
      const words =
        seg.words && seg.words.length > 0
          ? seg.words
          : seg.text
              .trim()
              .split(/\s+/)
              .filter(Boolean)
              .map((w, idx, arr) => {
                const span = (seg.end - seg.start) / Math.max(1, arr.length);
                return { word: w, start: seg.start + idx * span, end: seg.start + (idx + 1) * span };
              });

      for (let i = 0; i < words.length; i++) {
        const w = words[i];
        const relStart = Number(Math.max(0, w.start - clipStart).toFixed(3));
        const relEnd = Number(Math.min(duration, w.end - clipStart).toFixed(3));
        if (relEnd - relStart < 0.08) continue;

        const norm = normalizeWord(w.word);
        const key = `${relStart.toFixed(2)}:${norm}`;
        if (matchedKeys.has(key)) continue;

        const rule = EXTRA_DISCOURSE_RULES.find((r) => r.tokens.includes(norm));
        if (!rule) continue;

        const isIsolated =
          /[,;…-]$/.test(w.word) ||
          (i === 0 && words.length > 3 && (words[1]?.start ?? w.end) - w.end >= 0.16);
        if (!isIsolated) continue;

        const contextSlice = words
          .slice(Math.max(0, i - 1), Math.min(words.length, i + 3))
          .map((item) => item.word)
          .join(' ');
        if (rule.meaningfulRegex && rule.meaningfulRegex.test(contextSlice)) {
          preservedCount++;
          continue;
        }

        changes.push({
          id: `sc-fil-${crypto.randomUUID().slice(0, 6)}`,
          type: 'filler',
          subType: 'discourse_filler',
          originalStartSec: relStart,
          originalEndSec: relEnd,
          durationSec: Number((relEnd - relStart).toFixed(3)),
          originalText: w.word,
          resultingText: '[removido]',
          reason: rule.label,
          confidence: 0.78,
          status: 'approved',
          needsUserApproval: false,
          segmentId: seg.id,
          speaker: seg.speaker,
          language,
        });
      }
    }
  }

  changes.sort((a, b) => a.originalStartSec - b.originalStartSec);
  return {
    changes,
    overlapProtectedCount,
    preservedCount,
  };
}
