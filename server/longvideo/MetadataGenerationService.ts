import type {
  LongVideoContentType,
  LongVideoMomentCategory,
  SmartCropMode,
} from '../types.ts';
import type { SelectedLongVideoClip } from './ClipBoundaryDetector.ts';

export const LONG_VIDEO_CATEGORY_LABELS: Record<LongVideoMomentCategory, string> = {
  interesting: 'Interesting',
  funny: 'Funny',
  controversial: 'Controversial',
  emotional: 'Emotional',
  educational: 'Educational',
  storytelling: 'Storytelling',
  epic: 'Epic',
};

export interface GeneratedLongVideoMetadata {
  title: string;
  titleSuggestions: string[];
  selectedTitleIndex: number;
  summary: string;
  description: string;
  reason: string;
  hashtags: string[];
  keywords: string[];
}

function formatSecLabel(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function extractShortPhrase(excerpt: string, maxChars = 54): string {
  const clean = excerpt.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const sentences = clean.split(/[.!?]+/).map((s) => s.trim()).filter((s) => s.length >= 10);
  const first = sentences[0] || clean;
  const words = first.split(' ').slice(0, 8).join(' ').replace(/[,:;]+$/, '');
  if (words.length <= maxChars) return words;
  return `${words.slice(0, maxChars - 3).trim()}...`;
}

function buildDeterministicThreeTitles(params: {
  excerpt: string;
  category: LongVideoMomentCategory;
  contentType: LongVideoContentType;
  peakTime: number;
  keywords: string[];
  variationSeed?: number;
}): string[] {
  const { excerpt, category, contentType, peakTime, keywords, variationSeed = 0 } = params;
  const phrase = extractShortPhrase(excerpt, 52);
  const timeTag = formatSecLabel(peakTime);
  const topicWord = keywords[variationSeed % Math.max(1, keywords.length)] || '';
  const topicDisplay = topicWord ? `${topicWord.charAt(0).toUpperCase()}${topicWord.slice(1)}` : '';

  const categoryDirectPrefix: Record<LongVideoMomentCategory, string> = {
    interesting: topicDisplay ? `O ponto chave sobre ${topicDisplay}` : `Destaque direto em ${timeTag}`,
    funny: `Momento espontâneo e bem-humorado (${timeTag})`,
    controversial: topicDisplay ? `A opinião direta sobre ${topicDisplay}` : `Ponto de vista polêmico em ${timeTag}`,
    emotional: `Relato emocionante em ${timeTag}`,
    educational: topicDisplay ? `Como funciona ${topicDisplay} na prática` : `Explicação prática em ${timeTag}`,
    storytelling: `A história completa por trás desse momento`,
    epic: `Sequência visual de alto impacto (${timeTag})`,
  };

  const categoryQuestion: Record<LongVideoMomentCategory, string> = {
    interesting: topicDisplay ? `Você já tinha pensado nisso sobre ${topicDisplay}?` : `Por que esse trecho chama tanta atenção?`,
    funny: `Como ninguém esperava por essa reação?`,
    controversial: topicDisplay ? `Você concorda com essa visão sobre ${topicDisplay}?` : `Concorda ou discorda desse ponto?`,
    emotional: `O que torna esse relato tão marcante?`,
    educational: topicDisplay ? `O segredo por trás de ${topicDisplay}` : `Qual é a lição principal desse trecho?`,
    storytelling: `Como essa história terminou desse jeito?`,
    epic: `O que aconteceu exatamente nesse instante (${timeTag})?`,
  };

  const titles: string[] = [];

  // Title 1: Direct factual anchor from transcript or measured moment
  if (phrase.length >= 12) {
    titles.push(phrase);
  } else {
    titles.push(categoryDirectPrefix[category]);
  }

  // Title 2: Curiosity / insight angle grounded in topic keywords or content format
  const insightByType: Partial<Record<LongVideoContentType, string>> = {
    podcast: `Trecho de podcast: ${topicDisplay || categoryDirectPrefix[category]}`,
    interview: `Entrevista (${timeTag}): ${topicDisplay || 'resposta marcante'}`,
    educational: `Aula rápida: ${topicDisplay || 'conceito essencial'}`,
    lecture: `Ponto central da palestra (${timeTag})`,
    documentary: `Bastidores e contexto (${timeTag})`,
    visual: `Cena visual em destaque (${timeTag})`,
  };
  const alt2 =
    variationSeed % 2 === 1 && phrase.length >= 12
      ? `Insight: ${phrase.slice(0, 46)}`
      : insightByType[contentType] || categoryDirectPrefix[category];
  titles.push(alt2.slice(0, 62));

  // Title 3: Question / discussion angle
  titles.push(categoryQuestion[category].slice(0, 62));

  // Ensure 3 unique non-empty strings
  const unique: string[] = [];
  for (const t of titles) {
    const clean = t.trim();
    if (clean && !unique.includes(clean)) unique.push(clean);
  }
  const fallbacks = [
    `Corte selecionado em ${timeTag}`,
    `Ponto principal (${LONG_VIDEO_CATEGORY_LABELS[category]})`,
    `Resumo em ${timeTag}: ${topicDisplay || 'momento chave'}`,
  ];
  for (const fb of fallbacks) {
    if (unique.length >= 3) break;
    if (!unique.includes(fb)) unique.push(fb);
  }
  return unique.slice(0, 3);
}

function buildHashtags(
  category: LongVideoMomentCategory,
  contentType: LongVideoContentType,
  keywords: string[]
): string[] {
  const tags = ['#shorts', '#reels', '#cortes'];
  const typeTag: Partial<Record<LongVideoContentType, string>> = {
    podcast: '#podcast',
    interview: '#entrevista',
    react: '#react',
    educational: '#aprenda',
    lecture: '#palestra',
    documentary: '#documentario',
    gameplay: '#gaming',
    visual: '#visual',
  };
  if (typeTag[contentType]) tags.push(typeTag[contentType]!);

  switch (category) {
    case 'funny':
      tags.push('#humor');
      break;
    case 'controversial':
      tags.push('#opiniao');
      break;
    case 'emotional':
      tags.push('#emocao');
      break;
    case 'educational':
      tags.push('#dicas');
      break;
    case 'storytelling':
      tags.push('#historia');
      break;
    case 'epic':
      tags.push('#destaque');
      break;
    default:
      tags.push('#insights');
  }

  for (const kw of keywords.slice(0, 2)) {
    const sanitized = kw.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
    if (sanitized.length >= 4) tags.push(`#${sanitized}`);
  }
  return [...new Set(tags)].slice(0, 6);
}

async function tryRefineTitlesWithOllama(params: {
  excerpt: string;
  category: LongVideoMomentCategory;
  contentType: LongVideoContentType;
  signals: string[];
  keywords: string[];
}): Promise<{ titleSuggestions: string[]; summary: string } | null> {
  const ollamaUrl = process.env.OLLAMA_URL;
  if (!ollamaUrl) return null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const prompt = [
      'Gere exatamente 3 sugestões distintas de título (máx 58 caracteres cada) e 1 resumo factual curto (máx 140 caracteres) em português.',
      'REGRA ESTRITA: Baseie-se APENAS nos fatos da transcrição e sinais medidos abaixo. Nunca invente nomes, números ou promessas.',
      `Tipo de conteúdo: ${params.contentType}`,
      `Categoria: ${LONG_VIDEO_CATEGORY_LABELS[params.category]}`,
      `Palavras-chave: ${params.keywords.join(', ') || 'gerais'}`,
      `Sinais reais medidos: ${params.signals.join(', ') || 'dinâmica audiovisual'}`,
      `Transcrição: ${params.excerpt ? `"${params.excerpt.slice(0, 320)}"` : 'Sem falas transcritas (vídeo visual/ação).'}`,
      'Responda apenas JSON: {"titleSuggestions":["t1","t2","t3"],"summary":"..."}',
    ].join('\n');

    const res = await fetch(`${ollamaUrl.replace(/\/$/, '')}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: process.env.OLLAMA_MODEL || 'qwen2.5:3b',
        prompt,
        stream: false,
        format: 'json',
      }),
    });
    clearTimeout(timer);
    if (!res.ok) return null;

    const data = (await res.json()) as { response?: string };
    if (!data.response) return null;
    const parsed = JSON.parse(data.response) as {
      titleSuggestions?: unknown;
      summary?: unknown;
    };
    if (!Array.isArray(parsed.titleSuggestions)) return null;
    const cleanTitles = parsed.titleSuggestions
      .filter((t): t is string => typeof t === 'string' && t.trim().length >= 5)
      .map((t) => t.trim().slice(0, 64))
      .slice(0, 3);
    if (cleanTitles.length < 3) return null;

    const summary =
      typeof parsed.summary === 'string' && parsed.summary.trim().length >= 10
        ? parsed.summary.trim().slice(0, 180)
        : '';
    return { titleSuggestions: cleanTitles, summary };
  } catch {
    return null;
  }
}

export async function generateLongVideoMetadata(params: {
  clip: SelectedLongVideoClip;
  contentType: LongVideoContentType;
  smartCropMode: SmartCropMode;
  keywords: string[];
  generateTitles: boolean;
  variationSeed?: number;
}): Promise<GeneratedLongVideoMetadata> {
  const { clip, contentType, keywords, generateTitles, variationSeed = 0 } = params;
  const catLabel = LONG_VIDEO_CATEGORY_LABELS[clip.category];
  const timeTag = formatSecLabel(clip.peakTime);

  const deterministicTitles = buildDeterministicThreeTitles({
    excerpt: clip.excerpt,
    category: clip.category,
    contentType,
    peakTime: clip.peakTime,
    keywords,
    variationSeed,
  });

  const signalsText =
    clip.signalsSummary.length > 0
      ? clip.signalsSummary.join(', ')
      : 'dinâmica de áudio e movimento visual';

  const summary = clip.excerpt
    ? `${clip.excerpt.slice(0, 150)}${clip.excerpt.length > 150 ? '...' : ''}`
    : `Trecho ${catLabel.toLowerCase()} em ${timeTag} identificado por ${signalsText}.`;

  const description = clip.excerpt
    ? `${catLabel} (${contentType}) em ${timeTag} — "${clip.excerpt.slice(0, 120)}${clip.excerpt.length > 120 ? '...' : ''}"`
    : `${catLabel} em ${timeTag} · ${signalsText}.`;

  // Honest factual rationale explaining why this clip scored as it did (no false virality guarantees)
  const reasonParts = [
    `Estimativa ${clip.viralityScore}/100 (${catLabel})`,
    `Hook ${clip.hookScore}/100`,
    `sinais: ${signalsText}`,
  ];
  if (clip.audioPeakDb > -32) {
    reasonParts.push(`pico ${clip.audioPeakDb} dB`);
  }
  if (clip.visualMotionScore >= 25) {
    reasonParts.push(`movimento ${clip.visualMotionScore}%`);
  }
  const reason = `${reasonParts.join(' · ')}.`;

  let titleSuggestions = generateTitles ? deterministicTitles : [deterministicTitles[0]];
  let finalSummary = summary;

  if (generateTitles) {
    const refined = await tryRefineTitlesWithOllama({
      excerpt: clip.excerpt,
      category: clip.category,
      contentType,
      signals: clip.signalsSummary,
      keywords,
    });
    if (refined) {
      titleSuggestions = refined.titleSuggestions;
      if (refined.summary) finalSummary = refined.summary;
    }
  }

  return {
    title: titleSuggestions[0],
    titleSuggestions,
    selectedTitleIndex: 0,
    summary: finalSummary,
    description,
    reason,
    hashtags: buildHashtags(clip.category, contentType, keywords),
    keywords: keywords.slice(0, 6),
  };
}

export async function regenerateTitlesForClipData(params: {
  excerpt: string;
  category: LongVideoMomentCategory;
  contentType: LongVideoContentType;
  peakTime: number;
  keywords: string[];
  signals: string[];
  attemptSeed?: number;
}): Promise<string[]> {
  const refined = await tryRefineTitlesWithOllama({
    excerpt: params.excerpt,
    category: params.category,
    contentType: params.contentType,
    signals: params.signals,
    keywords: params.keywords,
  });
  if (refined?.titleSuggestions.length === 3) {
    return refined.titleSuggestions;
  }
  return buildDeterministicThreeTitles({
    excerpt: params.excerpt,
    category: params.category,
    contentType: params.contentType,
    peakTime: params.peakTime,
    keywords: params.keywords,
    variationSeed: (params.attemptSeed ?? 1) + 1,
  });
}
