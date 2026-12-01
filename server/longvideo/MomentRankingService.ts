import type {
  LongVideoMomentCategory,
  TranscriptSegment,
} from '../types.ts';
import type { MultimodalLongVideoAnalysis } from './LongVideoAnalyzer.ts';

export interface RankedLongVideoSecond {
  t: number;
  category: LongVideoMomentCategory;
  relevanceScore: number; // 0..100
  viralityScore: number; // 0..100
  hookScore: number; // 0..100
  audioPeakDb: number;
  visualMotionScore: number;
  signalsSummary: string[];
  hasTranscript: boolean;
}

const CATEGORY_LEXICON: Record<LongVideoMomentCategory, RegExp> = {
  interesting:
    /\b(interessante|curioso|curiosidade|sabia|segredo|dica|verdade|descobri|detalhe|fascinante|incrivel|incrível|importante)\b/i,
  funny:
    /\b(haha|kkkk|rsrs|engraçado|rindo|morri de rir|piada|meme|absurdo|hilário|hilario|comédia|comedia|cair|troll)\b/i,
  controversial:
    /\b(polemica|polêmica|errado|mentira|discordo|impopular|nunca faça|pior erro|ninguem fala|ninguém fala|absurdo|verdade dura|cancelado)\b/i,
  emotional:
    /\b(chorar|chorei|emocionante|emoção|emocao|triste|amor|gratidão|gratidao|medo|coração|coracao|superação|superacao|tocante|saudade)\b/i,
  educational:
    /\b(aprenda|passo a passo|como fazer|aula|explicar|funciona|método|metodo|exemplo|técnica|tecnica|estratégia|estrategia|regra|princípio|principio)\b/i,
  storytelling:
    /\b(história|historia|aconteceu|lembro|um dia|naquela época|naquela epoca|de repente|no final|começou|então eu|aí ele|relato)\b/i,
  epic:
    /\b(épico|epico|insano|histórico|historico|vitória|vitoria|conquista|recorde|monstro|espetacular|virada|memorável|memoravel)\b/i,
};

const PROMPT_STOPWORDS = new Set([
  'todos', 'todas', 'todo', 'toda', 'momentos', 'momento', 'partes', 'parte',
  'cortes', 'corte', 'clipes', 'clipe', 'clips', 'clip', 'compile', 'compilar',
  'incluir', 'incluindo', 'mais', 'menos', 'muito', 'muita', 'para', 'com',
  'sobre', 'quando', 'onde', 'como', 'que', 'dos', 'das', 'nos', 'nas', 'uma',
  'uns', 'umas', 'esse', 'essa', 'isso', 'este', 'esta', 'all', 'the', 'and',
  'for', 'with', 'from', 'moments', 'moment', 'hilarious', 'funny', 'best',
]);

const PROMPT_CATEGORY_INTENT: Record<LongVideoMomentCategory, RegExp> = {
  interesting: /\b(interessant\w*|curios\w*|segred\w*|revel\w*|descobert\w*|surpreend\w*|interesting)\b/i,
  funny: /\b(engracad\w*|engraçad\w*|hilari\w*|humor\w*|comedi\w*|risad\w*|rir|piad\w*|funny|meme\w*|zoeir\w*)\b/i,
  controversial: /\b(polemic\w*|polêmic\w*|controvers\w*|opini[aã]o|opini[oõ]es|discu\w*|discord\w*|debate\w*|treta\w*)\b/i,
  emotional: /\b(emocion\w*|emoç\w*|chor\w*|tocant\w*|emotion\w*|impactant\w*|comov\w*|surpres\w*)\b/i,
  educational: /\b(educat\w*|aul\w*|ensin\w*|explic\w*|apren\w*|dica\w*|tutori\w*|como fazer|passo a passo)\b/i,
  storytelling: /\b(hist[oó]ri\w*|relat\w*|narrativ\w*|causo\w*|story\w*|aconteceu)\b/i,
  epic: /\b([eé]pic\w*|insan\w*|conquist\w*|vit[oó]ri\w*|memor[aá]v\w*|incr[ií]ve\w*|viral\w*)\b/i,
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
): Set<LongVideoMomentCategory> {
  const boosted = new Set<LongVideoMomentCategory>();
  const text = (prompt ?? '').trim();
  if (!text) return boosted;
  for (const [cat, regex] of Object.entries(PROMPT_CATEGORY_INTENT) as Array<
    [LongVideoMomentCategory, RegExp]
  >) {
    if (regex.test(text)) {
      boosted.add(cat);
    }
  }
  return boosted;
}

export function rankLongVideoMoments(
  analysis: MultimodalLongVideoAnalysis,
  segments: TranscriptSegment[],
  options: {
    categories: LongVideoMomentCategory[];
    intensity: 'low' | 'medium' | 'high';
    momentsPrompt?: string;
  }
): RankedLongVideoSecond[] {
  const totalSeconds = Math.max(1, Math.ceil(analysis.durationSec));
  const allowedCategories = new Set<LongVideoMomentCategory>(
    options.categories.length
      ? options.categories
      : [
          'interesting',
          'funny',
          'controversial',
          'emotional',
          'educational',
          'storytelling',
          'epic',
        ]
  );
  const promptTokens = tokenizePrompt(options.momentsPrompt);
  const promptBoostedCategories = detectPromptCategoryBoosts(options.momentsPrompt);
  const isLowSpeech =
    analysis.understanding.contentType === 'visual' ||
    (analysis.audio.speechActiveRatio < 0.16 && segments.length < 4);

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
      isSilence: true,
    };
    const scene = analysis.scene.events[sec] ?? {
      t: sec,
      motionScore: 0,
      sceneCutScore: 0,
      isSceneCut: false,
      avgLumaDelta: 0,
      focusX: 0.5,
      focusY: 0.5,
      isStatic: false,
    };
    const hook = analysis.hooks[sec] ?? {
      t: sec,
      hookScore: 0,
      reasons: [],
    };
    const overlapping = segments.filter(
      (s) => s.end > sec - 0.5 && s.start < sec + 1.5
    );
    const segText = overlapping.map((s) => s.text).join(' ').trim();
    const lowerText = segText.toLowerCase();

    return { sec, audio, scene, hook, segText, lowerText };
  });

  const ranked: RankedLongVideoSecond[] = [];

  for (let i = 0; i < rawSignals.length; i++) {
    const curr = rawSignals[i];

    // Neighborhood smoothing [-3s..+3s] avoids over-scoring isolated single-frame pops or noisy rapid cuts
    const wStart = Math.max(0, i - 3);
    const wEnd = Math.min(rawSignals.length - 1, i + 3);
    const window = rawSignals.slice(wStart, wEnd + 1);

    const avgAudioEnergy =
      window.reduce((s, x) => s + x.audio.energyScore, 0) / window.length;
    const avgAudioSpike =
      window.reduce((s, x) => s + x.audio.spikeScore, 0) / window.length;
    const avgMotion =
      window.reduce((s, x) => s + x.scene.motionScore, 0) / window.length;
    const avgHook =
      window.reduce((s, x) => s + x.hook.hookScore, 0) / window.length;
    const localSceneCuts = window.filter((x) => x.scene.isSceneCut).length;

    // Frequent random cuts (>= 4 cuts in 7s without speech coherence) receive stabilization penalty
    const choppyCutPenalty =
      localSceneCuts >= 4 && !curr.segText && avgAudioSpike < 25 ? 0.65 : 1.0;

    // Dead pause penalty unless strong visual action is taking place
    const silencePenalty =
      curr.audio.isSilence && avgMotion < 28 && !curr.segText ? 0.45 : 1.0;

    const hasTranscript = curr.segText.length > 0;
    const wordCount = hasTranscript ? curr.segText.split(/\s+/).length : 0;
    const promptMatches = promptTokens.reduce(
      (acc, tok) => acc + (curr.lowerText.includes(tok) ? 1 : 0),
      0
    );

    const w = analysis.understanding.categoryWeights;
    const rawCatScores: Record<LongVideoMomentCategory, number> = {
      interesting:
        ((hasTranscript ? Math.min(34, wordCount * 2.1) : 0) +
          avgAudioEnergy * 0.28 +
          curr.hook.hookScore * 0.42 +
          (CATEGORY_LEXICON.interesting.test(curr.segText) ? 28 : 0)) *
        w.interesting,
      funny:
        ((curr.audio.laughterCadence ? 38 : 0) +
          curr.audio.spikeScore * 0.28 +
          curr.hook.hookScore * 0.25 +
          (CATEGORY_LEXICON.funny.test(curr.segText) ? 34 : 0)) *
        w.funny,
      controversial:
        ((curr.segText.includes('!') || curr.segText.includes('?') ? 16 : 0) +
          curr.audio.spikeScore * 0.34 +
          curr.hook.hookScore * 0.35 +
          (CATEGORY_LEXICON.controversial.test(curr.segText) ? 38 : 0)) *
        w.controversial,
      emotional:
        ((curr.audio.screamBurst ? 26 : 0) +
          avgAudioSpike * 0.32 +
          curr.hook.hookScore * 0.32 +
          (CATEGORY_LEXICON.emotional.test(curr.segText) ? 38 : 0)) *
        w.emotional,
      educational:
        ((hasTranscript ? Math.min(30, wordCount * 1.9) : 0) +
          (curr.scene.isStatic ? 12 : 6) +
          curr.hook.hookScore * 0.25 +
          (CATEGORY_LEXICON.educational.test(curr.segText) ? 40 : 0)) *
        w.educational,
      storytelling:
        ((hasTranscript ? Math.min(32, wordCount * 2.0) : 0) +
          avgHook * 0.32 +
          avgAudioEnergy * 0.24 +
          (CATEGORY_LEXICON.storytelling.test(curr.segText) ? 36 : 0)) *
        w.storytelling,
      epic:
        (curr.scene.motionScore * 0.52 +
          (curr.scene.isSceneCut && localSceneCuts <= 2 ? 16 : 0) +
          curr.audio.spikeScore * 0.28 +
          (curr.audio.screamBurst ? 20 : 0) +
          (CATEGORY_LEXICON.epic.test(curr.segText) ? 32 : 0)) *
        w.epic,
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

    let bestCat: LongVideoMomentCategory = isLowSpeech ? 'epic' : 'interesting';
    let bestCatScore = -1;
    for (const cat of allowedCategories) {
      if (catScores[cat] > bestCatScore) {
        bestCatScore = catScores[cat];
        bestCat = cat;
      }
    }

    const speechClarityBonus = hasTranscript ? Math.min(18, wordCount * 1.1) : 0;
    const visualContribution = isLowSpeech
      ? curr.scene.motionScore * 0.42 + avgMotion * 0.28
      : curr.scene.motionScore * 0.16 + avgMotion * 0.12;

    const rawRelevance =
      (curr.hook.hookScore * 0.34 +
        curr.audio.spikeScore * 0.22 +
        curr.audio.energyScore * 0.14 +
        visualContribution +
        speechClarityBonus +
        Math.min(24, bestCatScore * 0.24) +
        Math.min(20, promptMatches * 12 + promptCategoryBonus)) *
      choppyCutPenalty *
      silencePenalty;

    const intensityBias =
      options.intensity === 'high' ? 6 : options.intensity === 'low' ? -6 : 0;

    const relevanceScore = Math.round(
      Math.max(0, Math.min(100, rawRelevance + intensityBias))
    );

    const neighborhoodSupport =
      avgAudioSpike * 0.28 +
      avgHook * 0.36 +
      avgMotion * 0.24 +
      (hasTranscript ? 12 : 0);

    const viralityScore = Math.round(
      Math.max(
        22,
        Math.min(
          97,
          relevanceScore * 0.68 +
            neighborhoodSupport * 0.36 +
            (curr.hook.hookScore >= 40 ? 6 : 0) +
            (curr.audio.screamBurst || curr.audio.laughterCadence ? 5 : 0)
        )
      )
    );

    const signalsSummary: string[] = [];
    for (const r of curr.hook.reasons) signalsSummary.push(r);
    if (curr.audio.laughterCadence && !signalsSummary.includes('risada ou reação espontânea')) {
      signalsSummary.push('cadência de risada');
    }
    if (curr.scene.motionScore >= 44) {
      signalsSummary.push('movimentação visual relevante');
    }
    if (hasTranscript && curr.segText.includes('?')) {
      signalsSummary.push('pergunta direta no diálogo');
    }

    ranked.push({
      t: curr.sec,
      category: bestCat,
      relevanceScore,
      viralityScore,
      hookScore: curr.hook.hookScore,
      audioPeakDb: curr.audio.peakDb,
      visualMotionScore: curr.scene.motionScore,
      signalsSummary: [...new Set(signalsSummary)].slice(0, 3),
      hasTranscript,
    });
  }

  return ranked;
}
