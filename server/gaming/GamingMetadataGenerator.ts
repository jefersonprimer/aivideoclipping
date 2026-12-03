import { generateTitlesForClip } from '../titles/TitleGeneratorService.ts';
import type {
  Clip,
  ClipTitleGeneratorState,
  GamingContentType,
  GamingMomentCategory,
  MediaFile,
  Project,
  TranscriptSegment,
} from '../types.ts';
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
  titleGenerator?: ClipTitleGeneratorState;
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

function buildFallbackGamingTitle(
  clip: SelectedGamingClip,
  index: number
): string {
  const cleanExcerpt = clip.excerpt.replace(/\s+/g, ' ').trim();
  if (cleanExcerpt.length >= 12) {
    const words = cleanExcerpt.split(' ').slice(0, 8).join(' ');
    const sanitized = words.replace(/[,:;]+$/, '');
    if (sanitized.length >= 10) {
      return sanitized.length > 60 ? `${sanitized.slice(0, 57)}...` : sanitized;
    }
  }

  switch (clip.category) {
    case 'clutch':
      return `Jogada decisiva da partida #${index + 1}`;
    case 'funny':
      return `Lance inesperado na gameplay #${index + 1}`;
    case 'rage':
      return `Reação intensa durante a partida #${index + 1}`;
    case 'reaction':
      return `Reação ao vivo na gameplay #${index + 1}`;
    case 'epic':
      return `Sequência decisiva de gameplay #${index + 1}`;
    case 'interesting':
    default:
      return `Lance principal da gameplay #${index + 1}`;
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

export async function generateGamingMetadata(
  clip: SelectedGamingClip,
  index: number,
  contentType: GamingContentType,
  context?: {
    media?: MediaFile | null;
    project?: Project | null;
    mediaPath?: string;
    allTranscriptSegments?: TranscriptSegment[];
    absStart?: number;
    absEnd?: number;
  }
): Promise<GeneratedGamingMetadata> {
  const categoryLabel = GAMING_CATEGORY_LABELS[clip.category];
  const signals = buildGroundedSummaryPieces(clip, contentType);
  const startTime = context?.absStart ?? clip.start;
  const endTime = context?.absEnd ?? clip.end;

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

  const hashtags = buildHashtags(clip.category, contentType);
  const syntheticClip: Clip = {
    id: 'draft-gaming',
    projectId: context?.project?.id ?? 'draft',
    mediaId: context?.media?.id ?? 'draft',
    title: '',
    reason,
    score: clip.viralityScore,
    startTime,
    endTime,
    aspectRatio: '9:16',
    framingMode: 'smart_layout',
    cropOffsetX: 0.5,
    gaming: {
      category: clip.category,
      viralityScore: clip.viralityScore,
      viralityTier: clip.viralityTier,
      description,
      hashtags,
      contentType,
      layoutMode: 'smart_dynamic',
      audioPeakDb: clip.audioPeakDb,
      visualMotionScore: clip.visualMotionScore,
      facecamReactionScore: clip.facecamReactionScore,
    },
    subtitleStyle: {
      enabled: true,
      presetId: 'viral-bold',
      fontFamily: 'DejaVu Sans',
      fontSize: 56,
      primaryColor: '#FFFFFF',
      highlightColor: '#FACC15',
      outlineColor: '#000000',
      backgroundBox: false,
      backgroundColor: '#000000',
      position: 'bottom',
      wordHighlight: true,
      uppercase: true,
    },
    renderStatus: 'idle',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const segmentsToAnalyze: TranscriptSegment[] =
    context?.allTranscriptSegments && context.allTranscriptSegments.length > 0
      ? context.allTranscriptSegments
      : clip.excerpt
        ? [{ id: 'gaming-excerpt-0', start: startTime, end: endTime, text: clip.excerpt, words: [] }]
        : [];

  let titleGenerator: ClipTitleGeneratorState | undefined;
  try {
    titleGenerator = await generateTitlesForClip({
      clip: syntheticClip,
      segments: segmentsToAnalyze,
      media: context?.media,
      project: context?.project,
      mediaPath: context?.mediaPath,
      hasAudio: context?.media?.hasAudio,
      mode: 'balanced',
      count: 7,
      attemptSeed: index,
    });
  } catch {
    titleGenerator = undefined;
  }

  const title =
    titleGenerator?.selectedTitle ||
    titleGenerator?.suggestions[0]?.title ||
    buildFallbackGamingTitle(clip, index);

  return {
    title,
    reason,
    description,
    hashtags,
    titleGenerator,
  };
}
