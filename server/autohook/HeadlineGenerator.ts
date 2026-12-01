import type { AutoHookSuggestion, TranscriptSegment } from '../types.ts';
import type { AutoHookContentAnalysis } from './AutoHookAnalyzer.ts';

function tidyHeadline(raw: string, maxChars: number = 58): string {
  const cleaned = raw
    .replace(/\s+/g, ' ')
    .replace(/^[.,;:\-\s]+|[.,;\s]+$/g, '')
    .trim();
  if (!cleaned) return '';
  const capitalized = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  if (capitalized.length <= maxChars) return capitalized;

  const words = capitalized.split(' ');
  let out = '';
  for (const w of words) {
    if (!out) {
      out = w;
    } else if (out.length + 1 + w.length <= maxChars - 1) {
      out = `${out} ${w}`;
    } else {
      break;
    }
  }
  return out.replace(/[.,;:\-]+$/, '').trim();
}

function extractShortClause(sentence: string): string {
  const parts = sentence
    .split(/(?<=[.!?])\s+|[,;—–]\s+/)
    .map((p) => p.trim())
    .filter((p) => p.split(/\s+/).length >= 3);
  if (!parts.length) return tidyHeadline(sentence, 52);

  // Prefer questions or concise punchy clauses under 52 chars
  const question = parts.find((p) => /\?$/.test(p) && p.length <= 58);
  if (question) return tidyHeadline(question, 56);

  const ideal = parts.find((p) => p.length >= 16 && p.length <= 50);
  if (ideal) return tidyHeadline(ideal, 52);

  return tidyHeadline(parts[0], 52);
}

function buildCuriosityHeadline(
  analysis: AutoHookContentAnalysis,
  topQuote: string | undefined,
  variantIndex: number
): string {
  const kw1 = analysis.keywords[0];
  const kw2 = analysis.keywords[1];

  if (topQuote && /\?/.test(topQuote)) {
    return tidyHeadline(topQuote, 54);
  }

  if (kw1 && kw2) {
    const templates = [
      `O detalhe sobre ${kw1} e ${kw2} que faz diferença`,
      `Por que ${kw1} muda o jogo em ${kw2}?`,
      `O que realmente acontece com ${kw1} na prática`,
    ];
    return tidyHeadline(templates[variantIndex % templates.length], 56);
  }

  if (kw1) {
    const templates = [
      `O que quase ninguém percebe sobre ${kw1}`,
      `Por que ${kw1} virou o ponto central aqui?`,
      `A verdade direta sobre ${kw1}`,
    ];
    return tidyHeadline(templates[variantIndex % templates.length], 56);
  }

  if (analysis.hookType === 'visual' || analysis.contentType === 'gameplay') {
    const visualOptions = [
      'A jogada que mudou todo o round',
      'Repare no momento exato dessa virada',
      'Tudo se decide nesses segundos',
    ];
    return visualOptions[variantIndex % visualOptions.length];
  }

  return 'O ponto que resume toda essa conversa';
}

function buildSummaryHeadline(
  analysis: AutoHookContentAnalysis,
  segments: TranscriptSegment[],
  variantIndex: number
): string {
  const kw1 = analysis.keywords[0];
  const kw2 = analysis.keywords[1];

  const firstQuestion = segments.find((s) => /\?/.test(s.text))?.text;
  if (firstQuestion && variantIndex % 2 === 1) {
    return extractShortClause(firstQuestion);
  }

  if (kw1 && kw2) {
    const templates = [
      `${tidyHeadline(kw1, 20)}: o impacto real em ${kw2}`,
      `Como ${kw1} se conecta com ${kw2}`,
      `${tidyHeadline(analysis.mainTopic, 52)}`,
    ];
    return tidyHeadline(templates[variantIndex % templates.length], 56);
  }

  if (analysis.candidateQuotes[1]?.text) {
    return extractShortClause(analysis.candidateQuotes[1].text);
  }

  return tidyHeadline(analysis.mainTopic, 52) || 'Resumo direto do momento principal';
}

async function refineHeadlinesWithLocalLlm(params: {
  excerpt: string;
  mainTopic: string;
  tone: string;
  drafts: string[];
}): Promise<string[] | null> {
  const ollamaUrl = process.env.OLLAMA_URL?.trim();
  if (!ollamaUrl || !params.excerpt.trim()) return null;

  const model = process.env.OLLAMA_MODEL?.trim() || 'llama3.2';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const prompt =
      `Com base exclusivamente nesta transcrição real (tema: ${params.mainTopic}, tom: ${params.tone}), ` +
      `crie 3 headlines curtas (máx. 52 caracteres cada) em português natural que despertem curiosidade sem inventar fatos ou clickbait.\n` +
      `Transcrição: "${params.excerpt.slice(0, 650)}"\n` +
      `Retorne apenas um JSON array de 3 strings.`;

    const res = await fetch(`${ollamaUrl.replace(/\/$/, '')}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, prompt, stream: false }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { response?: string };
    const match = (data.response || '').match(/\[[\s\S]*?\]/);
    if (!match) return null;
    const parsed = JSON.parse(match[0]) as unknown[];
    const cleaned = parsed
      .filter((x): x is string => typeof x === 'string')
      .map((s) => tidyHeadline(s, 56))
      .filter((s) => s.length >= 8 && s.length <= 62);
    return cleaned.length >= 3 ? cleaned.slice(0, 3) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Generates 3 short, natural, curiosity-driven headlines faithfully grounded
 * in the clip's transcript, topic, keywords, and visual/audio context.
 */
export async function generateAutoHookHeadlines(params: {
  analysis: AutoHookContentAnalysis;
  segments: TranscriptSegment[];
  clipStart: number;
  clipEnd: number;
  moduleHint?: 'clip_long_video' | 'gaming' | 'talking_edit' | 'standard';
  seed?: number;
}): Promise<AutoHookSuggestion[]> {
  const { analysis, segments, clipStart, clipEnd, moduleHint = 'standard', seed = 0 } = params;
  const clipSegs = segments.filter((s) => s.end > clipStart && s.start < clipEnd);
  const excerpt = clipSegs.map((s) => s.text.trim()).join(' ').trim();

  const quotePool = analysis.candidateQuotes.map((q) => extractShortClause(q.text)).filter(Boolean);
  const firstFallback =
    quotePool[seed % Math.max(1, quotePool.length)] ||
    (moduleHint === 'gaming'
      ? 'O momento decisivo da partida!'
      : tidyHeadline(analysis.mainTopic, 52) || 'Olhe o que aconteceu aqui!');

  const impactText = tidyHeadline(firstFallback, 56);
  const curiosityRaw = buildCuriosityHeadline(analysis, quotePool[0], seed);
  const summaryRaw = buildSummaryHeadline(analysis, clipSegs, seed);

  // Deduplicate & keep 3 genuinely distinct headlines
  const drafts: Array<{ text: string; angle: 'impact' | 'curiosity' | 'summary'; reason: string; isVerbatim: boolean; score: number }> = [
    {
      text: impactText,
      angle: 'impact',
      reason:
        quotePool.length > 0
          ? `Frase de impacto direta do vídeo (${analysis.hookType})`
          : `Foco principal identificado: ${analysis.mainTopic}`,
      isVerbatim: quotePool.length > 0,
      score: 94,
    },
    {
      text:
        curiosityRaw.toLowerCase() === impactText.toLowerCase()
          ? tidyHeadline(
              analysis.keywords[0]
                ? `O ponto-chave sobre ${analysis.keywords[0]}`
                : 'O detalhe que muda toda a leitura',
              54
            )
          : curiosityRaw,
      angle: 'curiosity',
      reason: 'Gera curiosidade preservando o assunto real do vídeo',
      isVerbatim: false,
      score: 89,
    },
    {
      text:
        summaryRaw.toLowerCase() === impactText.toLowerCase() ||
        summaryRaw.toLowerCase() === curiosityRaw.toLowerCase()
          ? tidyHeadline(
              quotePool[1] ||
                (analysis.keywords[0]
                  ? `Entenda ${analysis.keywords[0]} em segundos`
                  : 'O que realmente importa nesse trecho'),
              54
            )
          : summaryRaw,
      angle: 'summary',
      reason: `Síntese contextual (${analysis.tone})`,
      isVerbatim: Boolean(quotePool[1] && summaryRaw === quotePool[1]),
      score: 85,
    },
  ];

  // Optional local LLM polish (Ollama) when configured; falls back seamlessly to deterministic grounded output
  const llmRefined = await refineHeadlinesWithLocalLlm({
    excerpt,
    mainTopic: analysis.mainTopic,
    tone: analysis.tone,
    drafts: drafts.map((d) => d.text),
  });

  if (llmRefined) {
    drafts.forEach((d, idx) => {
      if (llmRefined[idx]) {
        d.text = llmRefined[idx];
        d.isVerbatim = false;
      }
    });
  }

  return drafts.map((d, idx) => ({
    id: `hk-${seed}-${idx + 1}`,
    text: d.text,
    angle: d.angle,
    reason: d.reason,
    score: d.score,
    isVerbatim: d.isVerbatim,
  }));
}
