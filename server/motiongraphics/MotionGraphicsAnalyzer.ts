import type {
  GamingClipMetadata,
  LongVideoClipMetadata,
  TalkingEditClipMetadata,
  TranscriptSegment,
} from '../types.ts';
import {
  extractSpokenNumbersFromSegment,
  type SpokenNumberMatch,
} from './DynamicNumberEngine.ts';
import {
  detectGroundedInfographics,
  type GroundedInfographicCue,
} from './InfographicGenerator.ts';

export interface AnalyzedEntity {
  text: string;
  kind: 'place' | 'name' | 'topic';
  startSec: number;
  endSec: number;
}

export interface AnalyzedImpactPhrase {
  rawText: string;
  shortCallout: string;
  startSec: number;
  endSec: number;
  kind: 'impact' | 'question' | 'surprise' | 'insight';
  score: number;
}

export interface MotionGraphicsAnalysisResult {
  contentType: string;
  mainTopics: string[];
  spokenNumbers: SpokenNumberMatch[];
  entities: AnalyzedEntity[];
  impactPhrases: AnalyzedImpactPhrase[];
  infographics: GroundedInfographicCue[];
  clipSegments: Array<{ start: number; end: number; text: string }>;
}

const TOPIC_LEXICON: Array<{ topic: string; regex: RegExp }> = [
  { topic: 'ia', regex: /\b(ia|ai|inteligência artificial|modelo|algoritmo|neural|llm|automação)\b/i },
  { topic: 'tech', regex: /\b(tecnologia|software|sistema|código|chip|servidor|nuvem|app|digital)\b/i },
  { topic: 'finanças', regex: /\b(dinheiro|reais|dólares|milhões|bilhões|investimento|lucro|receita|preço|custo|mercado|venda)\b/i },
  { topic: 'crescimento', regex: /\b(cresceu|crescimento|subiu|dobrou|triplicou|recorde|aumentou|escalou)\b/i },
  { topic: 'queda', regex: /\b(caiu|queda|despencou|reduziu|diminuiu|crise|prejuízo)\b/i },
  { topic: 'velocidade', regex: /\b(rápido|velocidade|km\/h|instantâneo|segundos|tempo real|aceleração)\b/i },
  { topic: 'saúde', regex: /\b(saúde|médico|cérebro|corpo|sono|treino|dieta|doença|energia física)\b/i },
  { topic: 'educação', regex: /\b(aprender|educação|aula|curso|estudo|método|passo|dica|ensino)\b/i },
  { topic: 'segurança', regex: /\b(segurança|proteção|risco|fraude|golpe|senha|privacidade|alerta)\b/i },
  { topic: 'gaming', regex: /\b(kill|clutch|headshot|boss|vitória|win|partida|fps|rank|gg)\b/i },
  { topic: 'local', regex: /\b(brasil|são paulo|rio|eua|estados unidos|europa|mundo|planeta|cidade|país)\b/i },
];

function buildShortImpactCallout(sentence: string): string {
  const words = sentence
    .replace(/["""'']/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length <= 4) return words.join(' ');

  // Prefer the ending impact chunk or noun/verb core
  const stopLead = /^(mas|então|porque|e|que|olha|cara|gente|tipo|aí|entendeu|bom|na verdade)\b/i;
  let filtered = words;
  while (filtered.length > 4 && stopLead.test(filtered[0])) {
    filtered = filtered.slice(1);
  }
  return filtered.slice(0, 4).join(' ');
}

export function analyzeClipForMotionGraphics(params: {
  clipStart: number;
  clipEnd: number;
  segments: TranscriptSegment[];
  gamingMetadata?: GamingClipMetadata;
  longVideoMetadata?: LongVideoClipMetadata;
  talkingMetadata?: TalkingEditClipMetadata;
}): MotionGraphicsAnalysisResult {
  const {
    clipStart,
    clipEnd,
    segments,
    gamingMetadata,
    longVideoMetadata,
    talkingMetadata,
  } = params;

  const duration = Math.max(1, clipEnd - clipStart);
  const clipSegments = segments
    .filter((s) => s.end > clipStart && s.start < clipEnd)
    .map((s) => ({
      start: Number(Math.max(0, s.start - clipStart).toFixed(2)),
      end: Number(Math.min(duration, s.end - clipStart).toFixed(2)),
      text: s.text.trim(),
    }))
    .filter((s) => s.text.length > 0 && s.end > s.start + 0.15);

  const spokenNumbers: SpokenNumberMatch[] = [];
  const entities: AnalyzedEntity[] = [];
  const impactPhrases: AnalyzedImpactPhrase[] = [];
  const topicCounts = new Map<string, number>();

  for (const seg of clipSegments) {
    // 1. Extract grounded spoken numbers
    const nums = extractSpokenNumbersFromSegment({
      text: seg.text,
      startSec: seg.start,
      endSec: seg.end,
    });
    spokenNumbers.push(...nums);

    // 2. Count semantic topics
    for (const rule of TOPIC_LEXICON) {
      if (rule.regex.test(seg.text)) {
        topicCounts.set(rule.topic, (topicCounts.get(rule.topic) ?? 0) + 1);
      }
    }

    // 3. Detect capitalized proper nouns / places mid-sentence
    const capMatches = seg.text.matchAll(/(?:\s|^)([A-ZÁÉÍÓÚÂÊÔÃÕÇ][a-záéíóúâêôãõç]{2,}(?:\s+[A-ZÁÉÍÓÚÂÊÔÃÕÇ][a-záéíóúâêôãõç]{2,})?)/g);
    for (const cm of capMatches) {
      const candidate = cm[1].trim();
      if (/^(Mas|Então|Porque|Você|Isso|Essa|Esse|Aqui|Hoje|Agora|Quando|Como)$/.test(candidate)) {
        continue;
      }
      if (!entities.some((e) => e.text.toLowerCase() === candidate.toLowerCase())) {
        const kind: AnalyzedEntity['kind'] = /\b(Brasil|Paulo|Rio|EUA|Europa|China|Japão|Londres|Nova York)\b/i.test(candidate)
          ? 'place'
          : 'name';
        entities.push({
          text: candidate,
          kind,
          startSec: seg.start,
          endSec: Math.min(duration, seg.start + 2.4),
        });
      }
    }

    // 4. Identify impact phrases, surprises, questions
    const isQuestion = /\?/.test(seg.text) || /^(por que|como|você sabia|qual|o que)\b/i.test(seg.text);
    const isSurprise = /\b(nunca|inacreditável|impossível|maior|melhor|pior|segredo|verdade|choque|descobriu|descoberta|mudou tudo|ninguém)\b/i.test(seg.text);
    const hasEmphasis = /!/.test(seg.text) || seg.text.split(/\s+/).length >= 5;

    if (isQuestion || isSurprise || hasEmphasis) {
      const kind: AnalyzedImpactPhrase['kind'] = isQuestion
        ? 'question'
        : isSurprise
          ? 'surprise'
          : 'impact';
      const score = (isSurprise ? 40 : 0) + (isQuestion ? 30 : 0) + (nums.length ? 20 : 15);
      impactPhrases.push({
        rawText: seg.text,
        shortCallout: buildShortImpactCallout(seg.text),
        startSec: seg.start,
        endSec: Math.min(duration, Math.max(seg.start + 1.8, Math.min(seg.end + 0.5, seg.start + 3.2))),
        kind,
        score,
      });
    }
  }

  // Incorporate verified gaming metadata moments (without inventing fake numbers)
  if (gamingMetadata) {
    topicCounts.set('gaming', (topicCounts.get('gaming') ?? 0) + 2);
    if (gamingMetadata.category === 'clutch' || gamingMetadata.category === 'epic') {
      const peakStart = Number(Math.min(Math.max(0, duration - 2), duration * 0.45).toFixed(2));
      impactPhrases.push({
        rawText: gamingMetadata.description || gamingMetadata.category.toUpperCase(),
        shortCallout: `${gamingMetadata.category.toUpperCase()} MOMENT`,
        startSec: peakStart,
        endSec: Math.min(duration, peakStart + 2.4),
        kind: 'impact',
        score: 85,
      });
    }
  }

  const mainTopics = Array.from(topicCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([t]) => t)
    .slice(0, 5);

  let contentType = 'geral';
  if (gamingMetadata) contentType = 'gaming';
  else if (talkingMetadata) contentType = 'talking_video';
  else if (longVideoMetadata?.contentType) contentType = longVideoMetadata.contentType;
  else if (mainTopics.length > 0) contentType = mainTopics[0];

  const infographics = detectGroundedInfographics({
    clipSegments,
    spokenNumbers,
  });

  return {
    contentType,
    mainTopics,
    spokenNumbers,
    entities: entities.slice(0, 8),
    impactPhrases: impactPhrases.sort((a, b) => b.score - a.score).slice(0, 12),
    infographics,
    clipSegments,
  };
}
