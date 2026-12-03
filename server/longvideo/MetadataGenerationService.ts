import { generateTitlesForClip } from '../titles/TitleGeneratorService.ts';
import type {
  Clip,
  ClipTitleGeneratorState,
  LongVideoContentType,
  LongVideoMomentCategory,
  MediaFile,
  Project,
  SmartCropMode,
  TranscriptSegment,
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
  titleGenerator?: ClipTitleGeneratorState;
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

export async function generateLongVideoMetadata(params: {
  clip: SelectedLongVideoClip;
  contentType: LongVideoContentType;
  smartCropMode: SmartCropMode;
  keywords: string[];
  generateTitles: boolean;
  variationSeed?: number;
  absStart?: number;
  absEnd?: number;
  allTranscriptSegments?: TranscriptSegment[];
  media?: MediaFile | null;
  project?: Project | null;
  mediaPath?: string;
}): Promise<GeneratedLongVideoMetadata> {
  const {
    clip,
    contentType,
    smartCropMode,
    keywords,
    generateTitles,
    variationSeed = 0,
    absStart,
    absEnd,
    allTranscriptSegments = [],
    media = null,
    project = null,
    mediaPath,
  } = params;
  const catLabel = LONG_VIDEO_CATEGORY_LABELS[clip.category];
  const timeTag = formatSecLabel(clip.peakTime);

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

  const startTime = absStart ?? clip.start;
  const endTime = absEnd ?? clip.end;
  const syntheticClip: Clip = {
    id: 'draft',
    projectId: project?.id ?? 'draft',
    mediaId: media?.id ?? 'draft',
    title: '',
    reason,
    score: clip.viralityScore,
    startTime,
    endTime,
    aspectRatio: '9:16',
    framingMode: 'center',
    cropOffsetX: 0.5,
    smartCropMode,
    longVideo: {
      category: clip.category,
      viralityScore: clip.viralityScore,
      viralityTier: clip.viralityTier,
      hookScore: clip.hookScore,
      contentType,
      smartCropMode,
      titleSuggestions: [],
      selectedTitleIndex: 0,
      summary,
      description,
      hashtags: buildHashtags(clip.category, contentType, keywords),
      keywords: keywords.slice(0, 6),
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
    allTranscriptSegments.length > 0
      ? allTranscriptSegments
      : clip.excerpt
        ? [{ id: 'excerpt-0', start: startTime, end: endTime, text: clip.excerpt, words: [] }]
        : [];

  const titleGenerator = await generateTitlesForClip({
    clip: syntheticClip,
    segments: segmentsToAnalyze,
    media,
    project,
    mediaPath,
    hasAudio: media?.hasAudio,
    mode: 'balanced',
    count: generateTitles ? 7 : 5,
    attemptSeed: variationSeed,
  });

  const titleSuggestions = titleGenerator.suggestions.map((s) => s.title);
  const excerptFallback = clip.excerpt
    ? clip.excerpt.replace(/\s+/g, ' ').trim().slice(0, 64)
    : keywords[0]
      ? `${keywords[0]} em foco`
      : `Virada visual (${timeTag})`;
  const topTitle = titleSuggestions[0] || excerptFallback;

  return {
    title: topTitle,
    titleSuggestions: generateTitles ? titleSuggestions : [topTitle],
    selectedTitleIndex: 0,
    titleGenerator,
    summary,
    description,
    reason,
    hashtags: buildHashtags(clip.category, contentType, keywords),
    keywords: keywords.slice(0, 6),
  };
}

export async function regenerateTitlesForClipData(params: {
  clip: Clip;
  segments: TranscriptSegment[];
  media?: MediaFile | null;
  project?: Project | null;
  mediaPath?: string;
  mode?: 'balanced' | 'shorter' | 'creative' | 'direct';
  count?: number;
  attemptSeed?: number;
  currentTitle?: string;
}): Promise<ClipTitleGeneratorState> {
  return generateTitlesForClip({
    clip: params.clip,
    segments: params.segments,
    media: params.media,
    project: params.project,
    mediaPath: params.mediaPath,
    hasAudio: params.media?.hasAudio,
    mode: params.mode ?? 'balanced',
    count: params.count ?? 7,
    attemptSeed: params.attemptSeed,
    currentTitle: params.currentTitle,
  });
}
