import type { AudioEventTimeline } from '../core/AudioTranscriptionService.ts';
import type { SceneTimeline } from '../core/SceneDetectionService.ts';
import type { WindowSpeakerAnalysis } from '../core/SpeakerDetectionService.ts';
import type {
  LongVideoContentType,
  LongVideoMomentCategory,
  TranscriptSegment,
} from '../types.ts';

export interface ContentUnderstandingResult {
  contentType: LongVideoContentType;
  confidence: number;
  keywords: string[];
  topicBoundaries: number[]; // relative seconds where subject/pause shifts occur
  categoryWeights: Record<LongVideoMomentCategory, number>;
  questionDensity: number;
  speechDensity: number;
}

const PT_STOPWORDS = new Set([
  'para', 'como', 'mais', 'muito', 'muita', 'isso', 'essa', 'esse', 'aqui', 'voce', 'você',
  'porque', 'quando', 'onde', 'quem', 'qual', 'entao', 'então', 'agora', 'sobre', 'tudo',
  'todo', 'toda', 'todos', 'todas', 'mesmo', 'ainda', 'depois', 'antes', 'entre', 'comigo',
  'gente', 'coisa', 'fazer', 'feito', 'pode', 'vai', 'vamos', 'estou', 'esta', 'está',
  'estao', 'estão', 'tinha', 'tenho', 'temos', 'seria', 'foram', 'sido', 'disse', 'fala',
  'falou', 'the', 'that', 'this', 'with', 'from', 'have', 'they', 'what', 'when', 'just',
  'like', 'about', 'your', 'you', 'and', 'for', 'are', 'was',
]);

export function extractTopKeywords(
  segments: TranscriptSegment[],
  maxKeywords = 8
): string[] {
  const counts = new Map<string, number>();
  for (const seg of segments) {
    const words = seg.text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4 && !PT_STOPWORDS.has(w));
    for (const w of words) {
      counts.set(w, (counts.get(w) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxKeywords)
    .map(([word]) => word);
}

export function detectTopicBoundaries(
  segments: TranscriptSegment[],
  audio: AudioEventTimeline,
  scene: SceneTimeline
): number[] {
  const boundaries = new Set<number>();

  // Major silence gaps indicate topic pauses
  for (const gap of audio.silenceGaps) {
    if (gap.duration >= 2.0) {
      boundaries.add(Math.round(gap.end));
    }
  }

  // Lexical topic shift markers in transcript
  const shiftPattern =
    /\b(agora falando|outro ponto|mudando de assunto|em segundo lugar|por outro lado|a verdade e que|a verdade é que|mas espera|resumindo|concluindo|no final das contas|o segredo|entao olha|então olha|next topic|moving on|however)\b/i;

  for (let i = 0; i < segments.length; i++) {
    const curr = segments[i];
    const prev = segments[i - 1];
    if (shiftPattern.test(curr.text)) {
      boundaries.add(Math.max(0, Math.floor(curr.start)));
    }
    if (prev && curr.start - prev.end >= 2.2) {
      boundaries.add(Math.max(0, Math.floor(curr.start)));
    }
  }

  // Major visual scene breaks when spaced apart (>= 8s)
  let lastSceneBreak = -10;
  for (const t of scene.sceneChanges) {
    if (t - lastSceneBreak >= 8) {
      boundaries.add(t);
      lastSceneBreak = t;
    }
  }

  return [...boundaries].sort((a, b) => a - b);
}

export function understandLongVideoContent(params: {
  durationSec: number;
  segments: TranscriptSegment[];
  audio: AudioEventTimeline;
  scene: SceneTimeline;
  speakers: WindowSpeakerAnalysis;
}): ContentUnderstandingResult {
  const { durationSec, segments, audio, scene, speakers } = params;
  const fullText = segments.map((s) => s.text).join(' ').trim();
  const wordCount = fullText ? fullText.split(/\s+/).filter(Boolean).length : 0;
  const speechDensity = Number((wordCount / Math.max(1, durationSec / 60)).toFixed(1)); // words/min
  const questionCount = segments.filter((s) => /\?/.test(s.text)).length;
  const questionDensity = Number((questionCount / Math.max(1, segments.length)).toFixed(3));

  const lower = fullText.toLowerCase();
  const eduHits =
    (lower.match(/\b(aprenda|aprender|passo a passo|primeiro passo|segundo passo|aula|metodo|método|exemplo|explicar|explicando|funciona|estrategia|estratégia|formula|fórmula|tutorial|conceito|regra|dica|entenda|entender|arquitetura)\b/gi) ?? [])
      .length;
  const docHits =
    (lower.match(/\b(documentario|documentário|historia|história|em \d{4}|decada|década|décadas|pesquisa|relato|investigacao|investigação|aconteceu|origem|trajetoria|trajetória)\b/gi) ?? [])
      .length;
  const opinionHits =
    (lower.match(/\b(eu acho|na minha opiniao|na minha opinião|discordo|concordo|polêmica|polemica|verdade|mentira|absurdo|errado|certo|nunca faça)\b/gi) ?? [])
      .length;
  const gamingHits =
    (lower.match(/\b(gameplay|clutch|headshot|boss|fase|level|rank|ranked|streamer|kill|combo|fps|jogo|partida|jogando)\b/gi) ?? [])
      .length;
  const reactHits =
    (lower.match(/\b(reagindo|react|olha esse video|olha esse vídeo|assistindo|vamos ver|olha isso|que loucura)\b/gi) ?? [])
      .length;

  let contentType: LongVideoContentType = 'conversation';
  let confidence = 0.72;

  const lowSpeech = wordCount < 15 && audio.speechActiveRatio < 0.16;

  if (lowSpeech) {
    contentType =
      (audio.baselineRmsDb > -75 || gamingHits >= 1) &&
      scene.avgMotionScore >= 38 &&
      scene.sceneCutRatePerMin < 14
        ? 'gameplay'
        : 'visual';
    confidence = 0.85;
  } else if (speakers.hasCornerWebcamOverlay && (gamingHits >= 2 || (scene.avgMotionScore >= 36 && eduHits < 3 && docHits < 2))) {
    contentType = reactHits >= 2 ? 'react' : 'gameplay';
    confidence = 0.84;
  } else if (reactHits >= 2 || (speakers.hasCornerWebcamOverlay && audio.speechActiveRatio >= 0.25 && eduHits < 3 && docHits < 2)) {
    contentType = 'react';
    confidence = 0.8;
  } else if (speakers.estimatedSpeakerCount >= 2 && questionDensity >= 0.18) {
    contentType = 'interview';
    confidence = 0.86;
  } else if (speakers.estimatedSpeakerCount >= 2 && scene.staticRatio >= 0.35) {
    contentType = 'podcast';
    confidence = 0.88;
  } else if (eduHits >= 3) {
    contentType = speechDensity >= 95 && scene.staticRatio >= 0.55 ? 'lecture' : 'educational';
    confidence = 0.84;
  } else if (docHits >= 2 || (scene.sceneCutRatePerMin >= 4 && scene.avgMotionScore >= 22 && audio.speechActiveRatio >= 0.3)) {
    contentType = 'documentary';
    confidence = 0.78;
  } else if (opinionHits >= 2) {
    contentType = 'opinion';
    confidence = 0.82;
  } else if (speakers.estimatedSpeakerCount === 1 && durationSec >= 600 && audio.speechActiveRatio >= 0.5) {
    contentType = 'live';
    confidence = 0.74;
  } else if (scene.avgMotionScore >= 30 || audio.events.some((e) => e.laughterCadence)) {
    contentType = 'entertainment';
    confidence = 0.75;
  }

  const categoryWeights: Record<LongVideoMomentCategory, number> = {
    interesting: 1.0,
    funny: contentType === 'entertainment' || contentType === 'react' || contentType === 'podcast' ? 1.15 : 1.0,
    controversial: contentType === 'opinion' || contentType === 'podcast' || contentType === 'interview' ? 1.18 : 0.95,
    emotional: contentType === 'documentary' || contentType === 'interview' || contentType === 'podcast' ? 1.15 : 1.0,
    educational: contentType === 'educational' || contentType === 'lecture' || contentType === 'documentary' ? 1.25 : 0.9,
    storytelling: contentType === 'podcast' || contentType === 'documentary' || contentType === 'interview' ? 1.2 : 1.0,
    epic: contentType === 'gameplay' || contentType === 'visual' || contentType === 'entertainment' ? 1.25 : 0.95,
  };

  return {
    contentType,
    confidence,
    keywords: extractTopKeywords(segments),
    topicBoundaries: detectTopicBoundaries(segments, audio, scene),
    categoryWeights,
    questionDensity,
    speechDensity,
  };
}
