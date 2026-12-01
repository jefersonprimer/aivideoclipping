import crypto from 'crypto';
import type {
  AiEmojiCategory,
  AiEmojiConfig,
  AiEmojiIntensity,
  SubtitleEmojiItem,
  SubtitleEmojiPosition,
  TranscriptSegment,
  TranscriptWord,
} from '../types.ts';
import {
  AI_EMOJI_CATEGORY_ORDER,
  EMOJI_CATEGORY_CATALOG,
  createDefaultAiEmojiConfig,
} from './EmojiCategoryCatalog.ts';

interface CategorySignalRule {
  category: AiEmojiCategory;
  strongPatterns: RegExp[];
  moderatePatterns: RegExp[];
  negationSuppressors?: RegExp[];
  contextualBoosters?: RegExp[];
  emojis: string[];
}

const CATEGORY_RULES: CategorySignalRule[] = [
  {
    category: 'surprise',
    strongPatterns: [
      /\b(n[aã]o acredito|inacredit[aá]vel|imposs[ií]vel|nunca imaginei|do nada|meu deus|caramba|eita|nossa senhora|plot twist|shocked|unbelievable|no way)\b/i,
    ],
    moderatePatterns: [
      /\b(surpresa|surpreend\w*|espanto|inesperado|chocado|oloko|caraca|s[eé]rio isso|quem diria|uau|wow)\b/i,
    ],
    negationSuppressors: [
      /\b(n[aã]o foi surpresa|nada inesperado|sem surpresa|esperado mesmo|previs[ií]vel)\b/i,
    ],
    contextualBoosters: [/!{1,}/, /\?!+/, /\b(mano|cara|velho|gente)\b/i],
    emojis: ['😱', '😳', '🤯'],
  },
  {
    category: 'shock',
    strongPatterns: [
      /\b(sem palavras|explodiu a mente|mind blown|zerou a vida|caiu o queixo|destruiu tudo|aconteceu isso mesmo|n[aã]o pode ser)\b/i,
    ],
    moderatePatterns: [
      /\b(choque|chocou|chocante|paralisado|bizarro|sinistro demais|surreal)\b/i,
    ],
    negationSuppressors: [/\b(nada chocante|normalzinho|sem choque)\b/i],
    contextualBoosters: [/!/, /\b(aconteceu|revelou|descobri)\b/i],
    emojis: ['🤯', '💀'],
  },
  {
    category: 'humor',
    strongPatterns: [
      /\b(morri de rir|rachei o bico|hil[aá]rio|piada pronta|kkk+|haha+|rsrs+|muito engra[cç]ado|c[oô]mico|meme)\b/i,
    ],
    moderatePatterns: [
      /\b(engra[cç]ado|rir|risada|rindo|gargalhada|piada|zoeira|zuando|brincadeira|ironia|funny|laugh|lol)\b/i,
    ],
    negationSuppressors: [
      /\b(n[aã]o [eé] engra[cç]ado|sem gra[cç]a|nada engra[cç]ado|n[aã]o teve gra[cç]a|n[aã]o ri|n[aã]o foi piada)\b/i,
    ],
    emojis: ['😂', '🤣', '💀'],
  },
  {
    category: 'excitement',
    strongPatterns: [
      /\b(absurdo de bom|espetacular|sensacional|insano|lend[aá]rio|explodiu|voando alto|decolou|viralizou|recorde hist[oó]rico|boraaa+|let'?s go)\b/i,
    ],
    moderatePatterns: [
      /\b(incr[ií]vel|empolgante|animado|demais|foda|brabo|irado|top demais|energia|r[aá]pido|poderoso|[eé]pico|fire|amazing|insane)\b/i,
    ],
    negationSuppressors: [
      /\b(nada incr[ií]vel|n[aã]o foi bom|sem energia|desanimado|chato demais)\b/i,
    ],
    contextualBoosters: [/!/, /\b(conseguimos|bateu|lan[cç]ou|transformou)\b/i],
    emojis: ['🔥', '🚀', '⚡'],
  },
  {
    category: 'money',
    strongPatterns: [
      /\b(milh[aã]o|milh[oõ]es|faturamento|lucro l[ií]quido|perdeu dinheiro|ganhou muito|faturei|bilh[aã]o|ficou rico|quebrou financeiramente)\b/i,
      /(?:r\$|\$|€)\s*\d+/i,
    ],
    moderatePatterns: [
      /\b(dinheiro|grana|lucro|receita|pre[cç]o|caro|barato|investimento|sal[aá]rio|pagar|custo|venda|vendas|or[cç]amento|dinheiro)\b/i,
    ],
    negationSuppressors: [
      /\b(sem falar de dinheiro|n[aã]o [eé] sobre dinheiro|de gra[cç]a mesmo)\b/i,
    ],
    emojis: ['💸', '💰'],
  },
  {
    category: 'anger',
    strongPatterns: [
      /\b(que raiva|que [oó]dio|revoltante|inadmiss[ií]vel|sacanagem|palha[cç]ada|absurdo total|me tirou do s[eé]rio|insuport[aá]vel)\b/i,
    ],
    moderatePatterns: [
      /\b(raiva|indigna[cç][aã]o|indignado|irritado|revoltado|puto|furioso|injusto|p[eé]ssimo|odeio|hate|angry|furious)\b/i,
    ],
    negationSuppressors: [
      /\b(sem raiva|n[aã]o fiquei com raiva|n[aã]o tenho [oó]dio|tranquilo)\b/i,
    ],
    emojis: ['😡', '🤬'],
  },
  {
    category: 'sadness',
    strongPatterns: [
      /\b(chorei muito|partiu o cora[cç][aã]o|perdi tudo|triste demais|decep[cç][aã]o profunda|luto|n[aã]o aguentei|desabei)\b/i,
    ],
    moderatePatterns: [
      /\b(triste|tristeza|chorar|chorando|chorei|decep[cç][aã]o|frustrado|frustrante|saudade|sozinho|lamento|infelizmente|sad|crying|heartbreak)\b/i,
    ],
    negationSuppressors: [
      /\b(n[aã]o fique triste|sem tristeza|n[aã]o chore|passou a tristeza|felizmente)\b/i,
    ],
    emojis: ['😢', '😭', '💔'],
  },
  {
    category: 'love',
    strongPatterns: [
      /\b(amo muito|apaixonado|amor da minha vida|gratid[aã]o eterna|de cora[cç][aã]o|muito carinho|i love)\b/i,
    ],
    moderatePatterns: [
      /\b(amor|amo|carinho|fofo|lindo demais|querido|cora[cç][aã]o|obrigado de verdade|abra[cç]o|love|grateful)\b/i,
    ],
    negationSuppressors: [
      /\b(n[aã]o amo|sem amor|n[aã]o gosto|sem carinho)\b/i,
    ],
    emojis: ['❤️', '🥰'],
  },
  {
    category: 'confusion',
    strongPatterns: [
      /\b(bugou minha mente|n[aã]o faz sentido nenhum|como assim|o que est[aá] acontecendo|n[aã]o entendi nada|que loucura [eé] essa)\b/i,
    ],
    moderatePatterns: [
      /\b(confuso|confus[aã]o|n[aã]o entendi|estranho|d[uú]vida|ser[aá] que|paradoxo|complicado|dif[ií]cil entender|confused|what)\b/i,
    ],
    negationSuppressors: [
      /\b(sem d[uú]vida|ficou claro|entendi tudo|faz todo sentido)\b/i,
    ],
    contextualBoosters: [/\?{1,}/],
    emojis: ['🤔', '😵‍💫'],
  },
  {
    category: 'fear',
    strongPatterns: [
      /\b(morrendo de medo|p[aâ]nico total|assustador demais|arrepiou|terror puro|que susto|quase morri de susto)\b/i,
    ],
    moderatePatterns: [
      /\b(medo|terror|susto|assustado|assustador|sinistro|fantasma|pesadelo|amea[cç]a|perigo|scary|afraid|fear)\b/i,
    ],
    negationSuppressors: [
      /\b(sem medo|n[aã]o tenha medo|n[aã]o tive medo|seguro agora)\b/i,
    ],
    emojis: ['😨', '👻'],
  },
  {
    category: 'approval',
    strongPatterns: [
      /\b(mandou muito bem|parab[eé]ns demais|mereceu muito|genial|obra de arte|aplausos|nota dez|fechou com chave de ouro)\b/i,
    ],
    moderatePatterns: [
      /\b(parab[eé]ns|aprovado|merecido|acertou|vit[oó]ria|conquista|sucesso|excelente|perfeito|brilhante|congrats|nailed it)\b/i,
    ],
    negationSuppressors: [
      /\b(n[aã]o aprovei|longe de ser perfeito|errou feio|reprovado)\b/i,
    ],
    emojis: ['👏', '🙌'],
  },
  {
    category: 'embarrassment',
    strongPatterns: [
      /\b(passei vergonha|maior mico|constrangedor demais|que vergonha|queria sumir|enterrar a cabe[cç]a)\b/i,
    ],
    moderatePatterns: [
      /\b(vergonha|mico|gafe|constrangido|constrangedor|sem gra[cç]a|desconfort[aá]vel|awkward|embarrassing)\b/i,
    ],
    negationSuppressors: [
      /\b(sem vergonha nenhuma|n[aã]o tive vergonha|orgulho disso)\b/i,
    ],
    emojis: ['😬', '🫣'],
  },
];

const NEUTRAL_CONNECTOR_REGEX =
  /^(e|ent[aã]o|mas|bom|agora|hoje|neste v[ií]deo|nesse v[ií]deo|basicamente|ou seja|por exemplo|primeiro|segundo|terceiro|em seguida|vamos l[aá]|olha s[oó]|bem|t[aá]|ok|certo)[.,!?]*$/i;

function normalizeSegmentWords(seg: TranscriptSegment): TranscriptWord[] {
  if (Array.isArray(seg.words) && seg.words.length > 0) {
    return seg.words;
  }
  const tokens = seg.text.trim().split(/\s+/).filter(Boolean);
  const span = Math.max(0.1, seg.end - seg.start) / Math.max(1, tokens.length);
  return tokens.map((word, idx) => ({
    word,
    start: Number((seg.start + idx * span).toFixed(3)),
    end: Number((seg.start + (idx + 1) * span).toFixed(3)),
  }));
}

interface ScoredSegmentEmotion {
  category: AiEmojiCategory;
  score: number;
  triggerWordIdx: number | null;
  reason: string;
}

function findBestTriggerWordIndex(
  words: TranscriptWord[],
  patterns: RegExp[]
): number | null {
  for (let i = 0; i < words.length; i++) {
    const token = words[i].word.replace(/[.,!?;:"'()]/g, '');
    if (patterns.some((re) => re.test(token))) {
      return i;
    }
  }
  return null;
}

function scoreSegmentContextually(
  seg: TranscriptSegment,
  prevSeg: TranscriptSegment | undefined,
  nextSeg: TranscriptSegment | undefined,
  allowedCategories: Record<AiEmojiCategory, boolean>
): ScoredSegmentEmotion[] {
  const text = seg.text.trim();
  if (!text) return [];
  const words = normalizeSegmentWords(seg);
  if (words.length === 0) return [];
  if (NEUTRAL_CONNECTOR_REGEX.test(text)) return [];

  // Build local conversational context window (sentence + gentle neighbor awareness)
  const neighborContext = `${prevSeg?.text ?? ''} ${text} ${nextSeg?.text ?? ''}`.trim();
  const hasExclamation = /!/.test(text);
  const hasDoubleExclaim = /!{2,}|\?!/.test(text);
  const hasQuestion = /\?/.test(text);
  const upperRatio =
    text.replace(/[^A-Za-zÀ-ÿ]/g, '').length > 4
      ? text.replace(/[^A-ZÀ-Ý]/g, '').length /
        Math.max(1, text.replace(/[^A-Za-zÀ-ÿ]/g, '').length)
      : 0;
  const isShouting = upperRatio >= 0.65;

  const candidates: ScoredSegmentEmotion[] = [];

  for (const rule of CATEGORY_RULES) {
    if (!allowedCategories[rule.category]) continue;

    // Check explicit negation / contradicting tone inside this segment
    if (rule.negationSuppressors?.some((re) => re.test(text))) {
      continue;
    }

    let score = 0;
    let triggerIdx: number | null = null;
    let matchReason = '';

    for (const re of rule.strongPatterns) {
      if (re.test(text)) {
        score = Math.max(score, 0.78);
        matchReason = `Expressão forte de ${EMOJI_CATEGORY_CATALOG[rule.category].label.toLowerCase()}`;
      }
    }

    for (const re of rule.moderatePatterns) {
      if (re.test(text)) {
        score = Math.max(score, 0.52);
        if (!matchReason) {
          matchReason = `Contexto emocional de ${EMOJI_CATEGORY_CATALOG[rule.category].label.toLowerCase()}`;
        }
      }
    }

    // Weak neighbor carry-over ONLY when current segment has expressive punctuation or shouting
    if (score === 0 && (hasExclamation || isShouting) && words.length >= 3) {
      if (rule.strongPatterns.some((re) => re.test(neighborContext))) {
        score = 0.34;
        matchReason = `Continuidade emocional (${EMOJI_CATEGORY_CATALOG[rule.category].label.toLowerCase()})`;
      }
    }

    if (score === 0) continue;

    // Boost by sentence delivery intensity
    if (hasExclamation) score += 0.12;
    if (hasDoubleExclaim) score += 0.08;
    if (isShouting) score += 0.14;
    if (rule.contextualBoosters?.some((re) => re.test(text))) {
      score += 0.08;
    }

    // Pure informative questions without emotional markers should gently favor confusion only when questioning
    if (hasQuestion && rule.category === 'confusion') {
      score += 0.14;
    }

    // Locate trigger word within segment for mid-phrase anchoring
    triggerIdx = findBestTriggerWordIndex(words, [
      ...rule.strongPatterns,
      ...rule.moderatePatterns,
    ]);

    candidates.push({
      category: rule.category,
      score: Math.min(1, Number(score.toFixed(3))),
      triggerWordIdx: triggerIdx,
      reason: matchReason || EMOJI_CATEGORY_CATALOG[rule.category].label,
    });
  }

  // Fallback for pure high-intensity exclamations ("MANO, OLHA O QUE DEU!") without category lexicon match
  if (candidates.length === 0 && (hasDoubleExclaim || (hasExclamation && isShouting && words.length >= 4))) {
    const fallbackOrder: AiEmojiCategory[] = ['surprise', 'excitement', 'shock', 'approval'];
    const allowedCat = fallbackOrder.find((c) => allowedCategories[c]);
    if (allowedCat) {
      candidates.push({
        category: allowedCat,
        score: isShouting ? 0.72 : 0.56,
        triggerWordIdx: null,
        reason: 'Ênfase vocal e exclamação intensa',
      });
    }
  }

  return candidates.sort((a, b) => b.score - a.score);
}

function getIntensityThreshold(intensity: AiEmojiIntensity): number {
  switch (intensity) {
    case 'discrete':
      return 0.76;
    case 'expressive':
      return 0.36;
    case 'balanced':
    default:
      return 0.50;
  }
}

function pickNonRepeatingEmoji(
  category: AiEmojiCategory,
  recentEmojis: string[],
  preferredEmoji?: string
): string {
  const def = EMOJI_CATEGORY_CATALOG[category];
  const pool = [...def.primaryEmojis, ...def.extendedEmojis];

  if (preferredEmoji && !recentEmojis.includes(preferredEmoji)) {
    return preferredEmoji;
  }
  const fresh = pool.find((e) => !recentEmojis.includes(e));
  if (fresh) return fresh;
  return pool.find((e) => e !== recentEmojis[recentEmojis.length - 1]) ?? pool[0];
}

interface LlmSegmentEmojiHint {
  segmentId: string;
  emojis: Array<{
    emoji: string;
    category?: AiEmojiCategory;
    position?: SubtitleEmojiPosition;
    wordIndex?: number;
    reason?: string;
  }>;
}

async function tryLlmEmojiAnalysis(params: {
  segments: TranscriptSegment[];
  language: string;
  config: AiEmojiConfig;
}): Promise<LlmSegmentEmojiHint[] | null> {
  const workerUrl = process.env.AI_WORKER_URL?.trim();
  const ollamaUrl = process.env.OLLAMA_URL?.trim();
  if (!workerUrl && !ollamaUrl) return null;

  const allowedList = AI_EMOJI_CATEGORY_ORDER.filter(
    (c) => params.config.allowedCategories[c]
  );
  if (allowedList.length === 0) return null;

  const compactSegs = params.segments.slice(0, 40).map((seg) => ({
    id: seg.id,
    text: seg.text,
    words: normalizeSegmentWords(seg).map((w, idx) => `${idx}:${w.word}`),
  }));

  const prompt = `Analise o contexto completo das frases abaixo (${params.language}) e escolha emojis inteligentes estilo OpusClip.
Regras obrigatórias:
- Intensidade: ${params.config.intensity} (discrete = apenas picos muito expressivos; balanced = momentos emocionais claros; expressive = bem expressivo mas ainda natural).
- Categorias permitidas: ${allowedList.join(', ')}.
- NÃO coloque emojis em todas as frases. Frases neutras devem retornar lista vazia.
- NÃO repita o mesmo emoji em segmentos consecutivos.
- Evite emojis que contradigam o sentido da frase (ex: negações).
- Se uma frase tiver duas reações fortes, pode colocar 1 após palavra-chave (after_word + wordIndex) e 1 no final (end).

Segmentos:
${JSON.stringify(compactSegs)}

Responda APENAS JSON válido no formato:
{"items":[{"segmentId":"...","emojis":[{"emoji":"😱","category":"surprise","position":"after_word","wordIndex":3,"reason":"Espanto repentino"}]}]}`;

  try {
    if (ollamaUrl) {
      const res = await fetch(`${ollamaUrl.replace(/\/$/, '')}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: process.env.OLLAMA_MODEL || 'llama3.1:8b',
          prompt,
          stream: false,
          format: 'json',
        }),
        signal: AbortSignal.timeout(12000),
      });
      if (res.ok) {
        const data = (await res.json()) as { response?: string };
        const parsed = JSON.parse(data.response || '{}') as { items?: LlmSegmentEmojiHint[] };
        if (Array.isArray(parsed.items)) return parsed.items;
      }
    }
    if (workerUrl) {
      const res = await fetch(`${workerUrl.replace(/\/$/, '')}/ai-emojis`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          segments: compactSegs,
          language: params.language,
          intensity: params.config.intensity,
          allowedCategories: allowedList,
        }),
        signal: AbortSignal.timeout(12000),
      });
      if (res.ok) {
        const parsed = (await res.json()) as { items?: LlmSegmentEmojiHint[] };
        if (Array.isArray(parsed.items)) return parsed.items;
      }
    }
  } catch {
    // Graceful fallback to deterministic contextual NLP engine
  }
  return null;
}

export interface AnalyzeAiEmojisResult {
  segments: TranscriptSegment[];
  config: AiEmojiConfig;
  totalEmojis: number;
  analyzedSegments: number;
  categoriesUsed: AiEmojiCategory[];
}

export async function analyzeTranscriptForAiEmojis(params: {
  segments: TranscriptSegment[];
  language?: string;
  config?: Partial<AiEmojiConfig>;
  clipStart?: number;
  clipEnd?: number;
}): Promise<AnalyzeAiEmojisResult> {
  const resolvedConfig = createDefaultAiEmojiConfig({
    ...params.config,
    enabled: params.config?.enabled ?? true,
  });
  const threshold = getIntensityThreshold(resolvedConfig.intensity);
  const enabledCats = AI_EMOJI_CATEGORY_ORDER.filter(
    (c) => resolvedConfig.allowedCategories[c]
  );

  const inRange = (seg: TranscriptSegment) =>
    params.clipStart !== undefined && params.clipEnd !== undefined
      ? seg.end > params.clipStart && seg.start < params.clipEnd
      : true;

  if (!resolvedConfig.enabled || enabledCats.length === 0) {
    const cleared = params.segments.map((seg) =>
      inRange(seg) ? { ...seg, emojis: undefined } : seg
    );
    return {
      segments: cleared,
      config: {
        ...resolvedConfig,
        stats: { totalEmojis: 0, analyzedSegments: 0, categoriesUsed: [] },
      },
      totalEmojis: 0,
      analyzedSegments: 0,
      categoriesUsed: [],
    };
  }

  const targetSegments = params.segments.filter(inRange);
  const llmHints = await tryLlmEmojiAnalysis({
    segments: targetSegments,
    language: params.language || 'pt-BR',
    config: resolvedConfig,
  });
  const llmBySegId = new Map<string, LlmSegmentEmojiHint>();
  if (llmHints) {
    for (const h of llmHints) {
      if (h?.segmentId) llmBySegId.set(h.segmentId, h);
    }
  }

  const recentEmojis: string[] = [];
  const categoriesUsedSet = new Set<AiEmojiCategory>();
  let totalEmojis = 0;
  let lastPlacedSegIndex = -10;

  const updatedTargetMap = new Map<string, SubtitleEmojiItem[] | undefined>();

  for (let i = 0; i < targetSegments.length; i++) {
    const seg = targetSegments[i];
    const words = normalizeSegmentWords(seg);
    const prevSeg = targetSegments[i - 1];
    const nextSeg = targetSegments[i + 1];

    const scored = scoreSegmentContextually(
      seg,
      prevSeg,
      nextSeg,
      resolvedConfig.allowedCategories
    );

    const llmHint = llmBySegId.get(seg.id);
    const validLlmItems = (llmHint?.emojis ?? []).filter(
      (e) =>
        e &&
        typeof e.emoji === 'string' &&
        e.emoji.trim().length > 0 &&
        (!e.category || resolvedConfig.allowedCategories[e.category])
    );

    // Restraint: avoid flooding consecutive neutral/low-impact lines in discrete/balanced modes
    const minGapSegments =
      resolvedConfig.intensity === 'discrete' ? 2 : resolvedConfig.intensity === 'balanced' ? 1 : 0;

    const top = scored[0];
    const chosen: SubtitleEmojiItem[] = [];

    if (validLlmItems.length > 0 && (!top || top.score >= threshold * 0.7)) {
      const maxPerSeg = resolvedConfig.intensity === 'discrete' ? 1 : 2;
      for (const item of validLlmItems.slice(0, maxPerSeg)) {
        const cat =
          item.category && resolvedConfig.allowedCategories[item.category]
            ? item.category
            : top?.category ?? enabledCats[0];
        const emojiChar = recentEmojis.includes(item.emoji.trim())
          ? pickNonRepeatingEmoji(cat, recentEmojis)
          : item.emoji.trim();
        const pos: SubtitleEmojiPosition =
          item.position === 'start' || item.position === 'after_word' || item.position === 'end'
            ? item.position
            : 'end';
        const wIdx =
          pos === 'start'
            ? 0
            : pos === 'after_word' && Number.isInteger(item.wordIndex)
              ? Math.max(0, Math.min(words.length - 1, Number(item.wordIndex)))
              : Math.max(0, words.length - 1);
        const ts =
          words[wIdx]?.[pos === 'start' ? 'start' : 'end'] ??
          (pos === 'start' ? seg.start : seg.end);

        chosen.push({
          id: `emo-${crypto.randomUUID().slice(0, 8)}`,
          emoji: emojiChar,
          position: pos,
          wordIndex: wIdx,
          timestamp: Number(ts.toFixed(3)),
          category: cat,
          reason: item.reason || EMOJI_CATEGORY_CATALOG[cat].label,
          source: 'ai',
        });
        recentEmojis.push(emojiChar);
        if (recentEmojis.length > 3) recentEmojis.shift();
        categoriesUsedSet.add(cat);
      }
    } else if (top && top.score >= threshold) {
      const gapOk = i - lastPlacedSegIndex >= minGapSegments || top.score >= 0.85;
      if (gapOk) {
        const firstEmoji = pickNonRepeatingEmoji(top.category, recentEmojis);
        const useMidClauseAnchor =
          top.triggerWordIdx !== null &&
          words.length >= 5 &&
          top.triggerWordIdx >= 1 &&
          top.triggerWordIdx < words.length - 2;

        // Multi-clause emotional peak check (allows 2 emojis when genuinely justified)
        const second = scored[1];
        const allowSecond =
          resolvedConfig.intensity !== 'discrete' &&
          words.length >= 5 &&
          ((second && second.score >= threshold + 0.08 && second.category !== top.category) ||
            (top.score >= 0.86 && words.length >= 6 && /!/.test(seg.text)));

        if (allowSecond) {
          const midAnchor =
            useMidClauseAnchor && top.triggerWordIdx !== null
              ? top.triggerWordIdx
              : Math.max(1, Math.min(words.length - 3, Math.floor(words.length / 2)));

          chosen.push({
            id: `emo-${crypto.randomUUID().slice(0, 8)}`,
            emoji: firstEmoji,
            position: 'after_word',
            wordIndex: midAnchor,
            timestamp: Number((words[midAnchor]?.end ?? seg.start).toFixed(3)),
            category: top.category,
            reason: top.reason,
            source: 'ai',
          });
          recentEmojis.push(firstEmoji);
          if (recentEmojis.length > 3) recentEmojis.shift();
          categoriesUsedSet.add(top.category);

          const secondCat = second?.category ?? (top.category === 'surprise' && resolvedConfig.allowedCategories.shock ? 'shock' : top.category);
          const secondEmoji = pickNonRepeatingEmoji(secondCat, recentEmojis);
          const endIdx = Math.max(0, words.length - 1);
          chosen.push({
            id: `emo-${crypto.randomUUID().slice(0, 8)}`,
            emoji: secondEmoji,
            position: 'end',
            wordIndex: endIdx,
            timestamp: Number((words[endIdx]?.end ?? seg.end).toFixed(3)),
            category: secondCat,
            reason: second?.reason ?? `${top.reason} (clímax)`,
            source: 'ai',
          });
          recentEmojis.push(secondEmoji);
          if (recentEmojis.length > 3) recentEmojis.shift();
          categoriesUsedSet.add(secondCat);
        } else {
          const pos: SubtitleEmojiPosition = useMidClauseAnchor ? 'after_word' : 'end';
          const wIdx =
            pos === 'after_word' && top.triggerWordIdx !== null
              ? top.triggerWordIdx
              : Math.max(0, words.length - 1);
          chosen.push({
            id: `emo-${crypto.randomUUID().slice(0, 8)}`,
            emoji: firstEmoji,
            position: pos,
            wordIndex: wIdx,
            timestamp: Number((words[wIdx]?.end ?? seg.end).toFixed(3)),
            category: top.category,
            reason: top.reason,
            source: 'ai',
          });
          recentEmojis.push(firstEmoji);
          if (recentEmojis.length > 3) recentEmojis.shift();
          categoriesUsedSet.add(top.category);
        }

        lastPlacedSegIndex = i;
      }
    }

    if (chosen.length > 0) {
      totalEmojis += chosen.length;
      updatedTargetMap.set(seg.id, chosen);
    } else {
      updatedTargetMap.set(seg.id, undefined);
    }
  }

  const nextSegments = params.segments.map((seg) =>
    updatedTargetMap.has(seg.id)
      ? { ...seg, emojis: updatedTargetMap.get(seg.id) }
      : seg
  );

  const categoriesUsed = Array.from(categoriesUsedSet);
  const nextConfig: AiEmojiConfig = {
    ...resolvedConfig,
    enabled: true,
    lastGeneratedAt: new Date().toISOString(),
    stats: {
      totalEmojis,
      analyzedSegments: targetSegments.length,
      categoriesUsed,
    },
  };

  return {
    segments: nextSegments,
    config: nextConfig,
    totalEmojis,
    analyzedSegments: targetSegments.length,
    categoriesUsed,
  };
}

/**
 * Synchronous fallback contextual emoji analyzer used during standalone ASS generation
 * when a clip has `enhancements.aiEmojis === true` but segments do not yet carry pre-analyzed `emojis`.
 */
export function analyzeSegmentsSyncForFallback(
  segments: TranscriptSegment[],
  config?: Partial<AiEmojiConfig>
): TranscriptSegment[] {
  const resolved = createDefaultAiEmojiConfig({
    ...config,
    enabled: true,
  });
  const threshold = getIntensityThreshold(resolved.intensity);
  const recentEmojis: string[] = [];
  let lastPlacedIdx = -10;
  const minGap = resolved.intensity === 'discrete' ? 2 : resolved.intensity === 'balanced' ? 1 : 0;

  return segments.map((seg, i) => {
    if (Array.isArray(seg.emojis) && seg.emojis.length > 0) return seg;
    const words = normalizeSegmentWords(seg);
    const scored = scoreSegmentContextually(
      seg,
      segments[i - 1],
      segments[i + 1],
      resolved.allowedCategories
    );
    const top = scored[0];
    if (!top || top.score < threshold) return seg;
    if (i - lastPlacedIdx < minGap && top.score < 0.85) return seg;

    lastPlacedIdx = i;
    const emojiChar = pickNonRepeatingEmoji(top.category, recentEmojis);
    recentEmojis.push(emojiChar);
    if (recentEmojis.length > 3) recentEmojis.shift();

    const wIdx = Math.max(0, words.length - 1);
    return {
      ...seg,
      emojis: [
        {
          id: `emo-${i}-${wIdx}`,
          emoji: emojiChar,
          position: 'end',
          wordIndex: wIdx,
          timestamp: Number((words[wIdx]?.end ?? seg.end).toFixed(3)),
          category: top.category,
          reason: top.reason,
          source: 'ai',
        },
      ],
    };
  });
}
