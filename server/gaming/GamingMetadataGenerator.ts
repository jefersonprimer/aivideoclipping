import type { GamingContentType, GamingMomentCategory } from '../types.ts';
import type { SelectedGamingClip } from './GamingClipGenerator.ts';

export const GAMING_CATEGORY_LABELS: Record<GamingMomentCategory, string> = {
  clutch: 'Clutch',
  funny: 'Funny',
  rage: 'Rage',
  reaction: 'Reactions',
  epic: 'Epic',
  interesting: 'Interesting',
};

export interface GeneratedGamingMetadata {
  title: string;
  reason: string;
  description: string;
  hashtags: string[];
}

function formatSecLabel(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function buildGroundedSummaryPieces(
  clip: SelectedGamingClip,
  contentType: GamingContentType
): string[] {
  const parts: string[] = [];

  if (clip.audioPeakDb > -30) {
    parts.push(`pico de áudio em ${clip.audioPeakDb} dB`);
  }
  if (clip.visualMotionScore >= 40) {
    parts.push(`alta movimentação visual (${clip.visualMotionScore}%)`);
  } else if (clip.visualMotionScore >= 20) {
    parts.push(`atividade na gameplay (${clip.visualMotionScore}%)`);
  }
  if (contentType !== 'gameplay_only' && clip.facecamReactionScore >= 32) {
    parts.push(`reação detectada na facecam (${clip.facecamReactionScore}%)`);
  }
  for (const sig of clip.signalsSummary) {
    if (!parts.some((p) => p.toLowerCase().includes(sig.toLowerCase()))) {
      parts.push(sig);
    }
  }
  return parts.slice(0, 3);
}

function buildDeterministicTitle(
  clip: SelectedGamingClip,
  index: number
): string {
  const cleanExcerpt = clip.excerpt.replace(/\s+/g, ' ').trim();
  if (cleanExcerpt.length >= 12) {
    const words = cleanExcerpt.split(' ').slice(0, 7).join(' ');
    const sanitized = words.replace(/[,:;]+$/, '');
    if (sanitized.length >= 10) {
      return sanitized.length > 56 ? `${sanitized.slice(0, 53)}...` : sanitized;
    }
  }

  const timeTag = formatSecLabel(clip.peakTime);
  switch (clip.category) {
    case 'clutch':
      return `Jogada decisiva em ${timeTag}`;
    case 'funny':
      return `Momento inesperado e engraçado (${timeTag})`;
    case 'rage':
      return `Explosão e frustração intensa (${timeTag})`;
    case 'reaction':
      return `Reação espontânea no momento chave (${timeTag})`;
    case 'epic':
      return `Sequência épica de gameplay #${index + 1}`;
    case 'interesting':
    default:
      return `Trecho de destaque na stream (${timeTag})`;
  }
}

function buildHashtags(
  category: GamingMomentCategory,
  contentType: GamingContentType
): string[] {
  const base = ['#gaming', '#shorts', '#clips'];
  switch (category) {
    case 'clutch':
      base.push('#clutch', '#gameplay');
      break;
    case 'funny':
      base.push('#funny', '#gamingfails');
      break;
    case 'rage':
      base.push('#rage', '#streamhighlights');
      break;
    case 'reaction':
      base.push('#reaction', '#streamer');
      break;
    case 'epic':
      base.push('#epic', '#highlights');
      break;
    case 'interesting':
      base.push('#stream', '#podcastgaming');
      break;
  }
  if (contentType === 'gameplay_only') {
    base.push('#nofacecam');
  }
  return [...new Set(base)].slice(0, 6);
}

async function tryRefineWithOllama(
  clip: SelectedGamingClip,
  fallback: GeneratedGamingMetadata
): Promise<GeneratedGamingMetadata | null> {
  const ollamaUrl = process.env.OLLAMA_URL;
  if (!ollamaUrl) return null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const prompt = [
      'Gere título curto (máx 55 caracteres) e descrição curta (máx 140 caracteres) em português para um clipe de gameplay.',
      'REGRA ESTRITA: Não invente nomes de jogos, personagens ou fatos que não estejam explícitos abaixo.',
      `Categoria: ${GAMING_CATEGORY_LABELS[clip.category]}`,
      `Sinais reais medidos: ${clip.signalsSummary.join(', ') || 'pico audiovisual'}`,
      `Transcrição do trecho: ${clip.excerpt ? `"${clip.excerpt.slice(0, 260)}"` : 'Sem falas transcritas (som apenas do jogo).'}`,
      'Responda apenas JSON: {"title":"...","description":"..."}',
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
      title?: string;
      description?: string;
    };
    const title = (parsed.title ?? '').trim().slice(0, 72);
    const description = (parsed.description ?? '').trim().slice(0, 180);
    if (!title || !description) return null;
    return {
      ...fallback,
      title,
      description,
    };
  } catch {
    return null;
  }
}

export async function generateGamingMetadata(
  clip: SelectedGamingClip,
  index: number,
  contentType: GamingContentType
): Promise<GeneratedGamingMetadata> {
  const categoryLabel = GAMING_CATEGORY_LABELS[clip.category];
  const signals = buildGroundedSummaryPieces(clip, contentType);
  const title = buildDeterministicTitle(clip, index);

  const reasonParts: string[] = [
    `Classificado como ${categoryLabel} (${clip.viralityScore}/100)`,
  ];
  if (signals.length) {
    reasonParts.push(`com base em ${signals.join(', ')}`);
  }
  if (clip.excerpt) {
    const snippet =
      clip.excerpt.length > 90
        ? `${clip.excerpt.slice(0, 87)}...`
        : clip.excerpt;
    reasonParts.push(`trecho falado: "${snippet}"`);
  } else {
    reasonParts.push('análise puramente audiovisual (sem dependência de fala)');
  }

  const reason = `${reasonParts.join(' · ')}.`;
  const description = clip.excerpt
    ? `${categoryLabel} em ${formatSecLabel(clip.peakTime)} — "${clip.excerpt.slice(0, 110)}${clip.excerpt.length > 110 ? '...' : ''}"`
    : `${categoryLabel} detectado por ${signals.join(' e ') || 'picos audiovisuais'} em ${formatSecLabel(clip.peakTime)}.`;

  const fallback: GeneratedGamingMetadata = {
    title,
    reason,
    description,
    hashtags: buildHashtags(clip.category, contentType),
  };

  const refined = await tryRefineWithOllama(clip, fallback);
  return refined ?? fallback;
}
