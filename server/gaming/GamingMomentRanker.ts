import type {
  GamingIntensity,
  GamingMomentCategory,
  TranscriptSegment,
} from '../types.ts';
import type { MultimodalGamingAnalysis } from './GamingContentAnalyzer.ts';

export interface RankedSecondMoment {
  t: number;
  category: GamingMomentCategory;
  relevanceScore: number; // 0..100 raw multimodal signal
  viralityScore: number; // 0..100 estimated virality
  audioPeakDb: number;
  visualMotionScore: number;
  facecamReactionScore: number;
  hasTranscript: boolean;
  transcriptHits: string[];
  signalsSummary: string[];
}

const CATEGORY_LEXICON: Record<GamingMomentCategory, RegExp> = {
  clutch:
    /\b(clutch|ganhei|vencemos|vitoria|vitória|win|gg|easy|ez|ultimo|último|sobrevivi|1v\d|quadra|penta|ace|virada|in extremis|quase morri|no limite)\b/i,
  funny:
    /\b(haha|kkkk|rsrs|lol|lmao|engraçado|rindo|morri de rir|bug|bugou|troll|meme|cair|caiu|errei tudo|que isso|mds|mano do ceu|mano do céu)\b/i,
  rage:
    /\b(raiva|odio|ódio|impossivel|impossível|roubado|hacker|lag|desgraça|droga|porra|caralho|merda|nao acredito|não acredito|como assim|lixo|quebrei|aff)\b/i,
  reaction:
    /\b(nossa|caramba|meu deus|oh my god|omg|wtf|uau|wow|susto|espere|espera|olha isso|oloco|eita|socorro|chocado|surpresa)\b/i,
  epic:
    /\b(epico|épico|insano|monstro|absurdo|imparavel|imparável|lenda|mitou|mita|combo|headshot|knockout|gol|golaço|kill|elimin|destrui|destruí)\b/i,
  interesting:
    /\b(historia|história|segredo|dica|verdade|sabia|porque|por que|entao|então|aconteceu|aprendi|importante|explica|curiosidade)\b/i,
};

const PROMPT_STOPWORDS = new Set([
  'todos', 'todas', 'todo', 'toda', 'momentos', 'momento', 'partes', 'parte',
  'cortes', 'corte', 'clipes', 'clipe', 'clips', 'clip', 'compile', 'compilar',
  'incluir', 'incluindo', 'mais', 'menos', 'muito', 'muita', 'para', 'com',
  'sobre', 'quando', 'onde', 'como', 'que', 'dos', 'das', 'nos', 'nas', 'uma',
  'uns', 'umas', 'esse', 'essa', 'isso', 'este', 'esta', 'all', 'the', 'and',
  'for', 'with', 'from', 'moments', 'moment', 'hilarious', 'funny', 'best',
]);

const PROMPT_CATEGORY_INTENT: Record<GamingMomentCategory, RegExp> = {
  clutch: /\b(clutch|virad\w*|1v\d|sobreviv\w*|final|decisiv\w*)\b/i,
  funny: /\b(engracad\w*|engraçad\w*|hilari\w*|humor\w*|comedi\w*|risad\w*|rir|piad\w*|funny|meme\w*|fail\w*)\b/i,
  rage: /\b(rage|raiv\w*|brav\w*|surto|grit\w*|tilt\w*|pistola)\b/i,
  reaction: /\b(rea[cç][aã]o|rea[cç][oõ]es|react\w*|sust\w*|chocado|surpres\w*)\b/i,
  epic: /\b([eé]pic\w*|insan\w*|mitad\w*|jogad\w*|kill\w*|headshot|ace|highlight\w*)\b/i,
  interesting: /\b(interessant\w*|curios\w*|dica\w*|explic\w*|hist[oó]ri\w*|segred\w*)\b/i,
};

function tokenizePrompt(prompt?: string): string[] {
  return (prompt ?? '')
    .toLowerCase()
    .split(/[\s,.;:!?()]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !PROMPT_STOPWORDS.has(t));
}

function detectPromptCategoryBoosts(
  prompt?: string
): Set<GamingMomentCategory> {
  const boosted = new Set<GamingMomentCategory>();
  const text = (prompt ?? '').trim();
  if (!text) return boosted;
  for (const [cat, regex] of Object.entries(PROMPT_CATEGORY_INTENT) as Array<
    [GamingMomentCategory, RegExp]
  >) {
    if (regex.test(text)) {
      boosted.add(cat);
    }
  }
  return boosted;
}

export function rankGamingMoments(
  analysis: MultimodalGamingAnalysis,
  segments: TranscriptSegment[],
  options: {
    categories: GamingMomentCategory[];
    intensity: GamingIntensity;
    momentsPrompt?: string;
  }
): RankedSecondMoment[] {
  const totalSeconds = Math.max(1, Math.ceil(analysis.durationSec));
  const allowedCategories = new Set<GamingMomentCategory>(
    options.categories.length
      ? options.categories
      : ['clutch', 'funny', 'rage', 'reaction', 'epic', 'interesting']
  );
  const promptTokens = tokenizePrompt(options.momentsPrompt);
  const promptBoostedCategories = detectPromptCategoryBoosts(options.momentsPrompt);

  const rawSignals = Array.from({ length: totalSeconds }, (_, sec) => {
    const audio = analysis.audio.events[sec] ?? {
      t: sec,
      rmsDb: -90,
      peakDb: -90,
      voiceDb: -90,
      spikeScore: 0,
      screamBurst: false,
      laughterCadence: false,
      energyScore: 0,
    };
    const gameplay = analysis.gameplay.events[sec] ?? {
      t: sec,
      motionScore: 0,
      flashBurst: false,
      sceneCutScore: 0,
      focusX: 0.5,
      focusY: 0.5,
      isStatic: false,
    };
    const facial = analysis.facialReactions[sec] ?? {
      t: sec,
      reactionScore: 0,
      headMovementBurst: false,
    };

    const overlappingSegs = segments.filter(
      (s) => s.end > sec - 0.5 && s.start < sec + 1.5
    );
    const segText = overlappingSegs.map((s) => s.text).join(' ').trim();
    const lowerText = segText.toLowerCase();

    return { sec, audio, gameplay, facial, segText, lowerText };
  });

  const ranked: RankedSecondMoment[] = [];

  for (let i = 0; i < rawSignals.length; i++) {
    const curr = rawSignals[i];

    // Context window check: combine current second with [-3s .. +3s] neighborhood
    // so an isolated single-frame pop or random noise without buildup/reaction is suppressed.
    const neighborStart = Math.max(0, i - 3);
    const neighborEnd = Math.min(rawSignals.length - 1, i + 3);
    const window = rawSignals.slice(neighborStart, neighborEnd + 1);

    const avgWindowAudio =
      window.reduce((sum, x) => sum + x.audio.energyScore, 0) / window.length;
    const avgWindowSpike =
      window.reduce((sum, x) => sum + x.audio.spikeScore, 0) / window.length;
    const avgWindowMotion =
      window.reduce((sum, x) => sum + x.gameplay.motionScore, 0) / window.length;
    const avgWindowFace =
      window.reduce((sum, x) => sum + x.facial.reactionScore, 0) / window.length;

    const preWindow = rawSignals.slice(Math.max(0, i - 4), i);
    const preAudioAvg =
      preWindow.length > 0
        ? preWindow.reduce((sum, x) => sum + x.audio.energyScore, 0) / preWindow.length
        : avgWindowAudio;
    const tensionToReleaseDelta = Math.max(0, curr.audio.energyScore - preAudioAvg);

    const hasTranscript = curr.segText.length > 0;
    const promptMatches = promptTokens.reduce(
      (acc, tok) => acc + (curr.lowerText.includes(tok) ? 1 : 0),
      0
    );

    // Category scoring from multimodal cues + optional transcript lexicon
    const rawCatScores: Record<GamingMomentCategory, number> = {
      clutch:
        curr.gameplay.motionScore * 0.42 +
        tensionToReleaseDelta * 0.85 +
        (curr.gameplay.flashBurst ? 18 : 0) +
        (CATEGORY_LEXICON.clutch.test(curr.segText) ? 28 : 0),
      funny:
        (curr.audio.laughterCadence ? 32 : 0) +
        curr.facial.reactionScore * 0.35 +
        curr.audio.spikeScore * 0.25 +
        (CATEGORY_LEXICON.funny.test(curr.segText) ? 30 : 0),
      rage:
        (curr.audio.screamBurst ? 36 : 0) +
        curr.audio.spikeScore * 0.45 +
        curr.facial.reactionScore * 0.25 +
        (CATEGORY_LEXICON.rage.test(curr.segText) ? 32 : 0),
      reaction:
        curr.facial.reactionScore * 0.48 +
        (curr.facial.headMovementBurst ? 20 : 0) +
        curr.audio.spikeScore * 0.42 +
        (CATEGORY_LEXICON.reaction.test(curr.segText) ? 26 : 0),
      epic:
        curr.gameplay.motionScore * 0.48 +
        curr.gameplay.sceneCutScore * 0.28 +
        (curr.gameplay.flashBurst ? 22 : 0) +
        curr.audio.energyScore * 0.22 +
        (CATEGORY_LEXICON.epic.test(curr.segText) ? 26 : 0),
      interesting:
        (hasTranscript ? Math.min(35, curr.segText.split(/\s+/).length * 2.2) : 0) +
        (curr.segText.includes('?') || curr.segText.includes('!') ? 18 : 0) +
        avgWindowAudio * 0.25 +
        (CATEGORY_LEXICON.interesting.test(curr.segText) ? 28 : 0),
    };

    const catScores = { ...rawCatScores };
    let promptCategoryBonus = 0;
    for (const boostedCat of promptBoostedCategories) {
      if (rawCatScores[boostedCat] >= 12) {
        catScores[boostedCat] = rawCatScores[boostedCat] * 1.45 + 14;
      }
      promptCategoryBonus = Math.max(
        promptCategoryBonus,
        Math.min(20, rawCatScores[boostedCat] * 0.35)
      );
    }

    // Prefer user-selected categories; fallback to highest scoring allowed category
    let bestCat: GamingMomentCategory = 'epic';
    let bestCatScore = -1;
    for (const cat of allowedCategories) {
      if (catScores[cat] > bestCatScore) {
        bestCatScore = catScores[cat];
        bestCat = cat;
      }
    }

    // Contextual consistency multiplier: penalize isolated 1-sec noise with zero neighborhood support
    const neighborhoodSupport =
      avgWindowSpike * 0.35 +
      avgWindowMotion * 0.35 +
      avgWindowFace * 0.2 +
      (hasTranscript ? 15 : 0);
    const isolatedNoisePenalty =
      curr.audio.spikeScore > 45 && neighborhoodSupport < 16 ? 0.55 : 1.0;

    // Combine multimodal factors cleanly into 0..100 relevance & virality estimate
    const audioClarityBonus =
      analysis.audio.baselineRmsDb > -50 && analysis.audio.baselineRmsDb < -12 ? 8 : 2;

    const rawRelevance =
      (curr.audio.spikeScore * 0.28 +
        curr.audio.energyScore * 0.16 +
        curr.gameplay.motionScore * 0.24 +
        (curr.gameplay.flashBurst ? 12 : 0) +
        curr.facial.reactionScore * 0.18 +
        Math.min(24, bestCatScore * 0.26) +
        Math.min(20, promptMatches * 12 + promptCategoryBonus) +
        audioClarityBonus) *
      isolatedNoisePenalty;

    const intensityBias =
      options.intensity === 'high' ? 6 : options.intensity === 'low' ? -6 : 0;

    const relevanceScore = Math.round(
      Math.max(0, Math.min(100, rawRelevance + intensityBias))
    );

    const viralityScore = Math.round(
      Math.max(
        18,
        Math.min(
          98,
          relevanceScore * 0.72 +
            neighborhoodSupport * 0.35 +
            (curr.audio.screamBurst || curr.audio.laughterCadence ? 7 : 0) +
            (curr.gameplay.flashBurst ? 6 : 0)
        )
      )
    );

    const signalsSummary: string[] = [];
    if (curr.audio.screamBurst) signalsSummary.push('pico vocal intenso');
    else if (curr.audio.laughterCadence) signalsSummary.push('cadência de risada/reação');
    else if (curr.audio.spikeScore >= 35) signalsSummary.push('salto de intensidade no áudio');

    if (curr.gameplay.flashBurst) signalsSummary.push('evento visual repentino na gameplay');
    else if (curr.gameplay.motionScore >= 45) signalsSummary.push('alta ação visual na gameplay');

    if (analysis.facecam.detected && curr.facial.reactionScore >= 38) {
      signalsSummary.push('expressão/movimento forte na facecam');
    }

    const transcriptHits: string[] = [];
    if (CATEGORY_LEXICON[bestCat].test(curr.segText)) {
      const m = curr.segText.match(CATEGORY_LEXICON[bestCat]);
      if (m?.[0]) transcriptHits.push(m[0]);
    }

    ranked.push({
      t: curr.sec,
      category: bestCat,
      relevanceScore,
      viralityScore,
      audioPeakDb: curr.audio.peakDb,
      visualMotionScore: curr.gameplay.motionScore,
      facecamReactionScore: curr.facial.reactionScore,
      hasTranscript,
      transcriptHits,
      signalsSummary,
    });
  }

  return ranked;
}
