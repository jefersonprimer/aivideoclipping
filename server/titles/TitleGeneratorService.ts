import crypto from 'crypto';
import type {
  Clip,
  ClipTitleGeneratorState,
  GeneratedTitleSuggestion,
  MediaFile,
  Project,
  TitleContentAnalysis,
  TitleScoreBreakdown,
  TitleStyle,
  TitleToneMode,
  TranscriptSegment,
} from '../types.ts';

export const TITLE_STYLE_LABELS: Record<TitleStyle, string> = {
  curiosity: 'Curiosidade',
  humor: 'Humor',
  surprise: 'Surpresa',
  reaction: 'Reação',
  controversial: 'Polêmica',
  direct: 'Direto',
  storytelling: 'Storytelling',
};

export const ALL_TITLE_STYLES: TitleStyle[] = [
  'curiosity',
  'humor',
  'surprise',
  'reaction',
  'controversial',
  'direct',
  'storytelling',
];

export interface RawTitleCandidate {
  title: string;
  style: TitleStyle;
  rationale?: string;
}

export interface TitleProviderInput {
  clipStart: number;
  clipEnd: number;
  durationSec: number;
  mode: TitleToneMode;
  targetCount: number;
  attemptSeed: number;
  language: string;
  currentTitle?: string;
  analysis: TitleContentAnalysis;
  timestampedTranscript: string;
  beforeExcerpt: string;
  afterExcerpt: string;
  clipSignals: string[];
}

export interface TitleGenerationProvider {
  id: string;
  label: string;
  isAvailable(): boolean;
  generateCandidates(input: TitleProviderInput): Promise<RawTitleCandidate[]>;
}

const STOPWORDS = new Set([
  'para', 'como', 'mais', 'muito', 'muita', 'isso', 'essa', 'esse', 'aqui', 'voce', 'você',
  'porque', 'quando', 'onde', 'quem', 'qual', 'entao', 'então', 'agora', 'sobre', 'tudo',
  'todo', 'toda', 'todos', 'todas', 'mesmo', 'ainda', 'depois', 'antes', 'entre', 'comigo',
  'gente', 'coisa', 'fazer', 'feito', 'pode', 'vai', 'vamos', 'estou', 'esta', 'está',
  'estao', 'estão', 'tinha', 'tenho', 'temos', 'seria', 'foram', 'sido', 'disse', 'fala',
  'falou', 'video', 'vídeo', 'clip', 'corte', 'cortes', 'shorts', 'reels', 'tiktok',
  'youtube', 'download', 'arquivo', 'projeto', 'novo', 'nova', 'the', 'that', 'this',
  'with', 'from', 'have', 'they', 'what', 'when', 'just', 'like', 'about', 'your', 'you',
  'and', 'for', 'are', 'was', 'oficial', 'official', 'hd', '4k', '1080p', '720p', 'mp4',
  'mov', 'mkv', 'webm', 'gameplay', 'trailer', 'react', 'podcast',
]);

const GENERIC_CLICKBAIT_PATTERNS = [
  /voc[eê]\s+n[aã]o\s+vai\s+acreditar\s+nisso/i,
  /ningu[eé]m\s+esperava\s+por\s+isso/i,
  /isso\s+mudou\s+tudo\s*!*$/i,
  /o\s+que\s+aconteceu\s+vai\s+te\s+chocar/i,
  /sequ[eê]ncia\s+visual\s+de\s+alto\s+impacto/i,
  /corte\s+selecionado\s+em/i,
  /ponto\s+principal\s*\(/i,
  /destaque\s+direto\s+em/i,
];

function formatTimecode(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatNaturalSlugCase(text: string): string {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  const upperCount = words.filter((w) => w.length >= 2 && w === w.toUpperCase() && /[A-ZÁÉÍÓÚÂÊÔÃÕÇ]/.test(w)).length;
  const mostlyUpper = upperCount >= Math.max(2, Math.ceil(words.length * 0.65));
  if (!mostlyUpper) return text;

  const lowerJoiners = new Set(['de', 'da', 'do', 'dos', 'das', 'e', 'em', 'na', 'no', 'com', 'a', 'o', 'para', 'por', 'foi', 'mais']);
  const keepAcronyms = new Set(['GTA', 'FPS', 'RPG', 'IRL', 'TV', 'PC', 'PS5', 'FIFA', 'UFC', 'NBA', 'BR']);
  return words
    .map((word, idx) => {
      const upper = word.toUpperCase();
      if (keepAcronyms.has(upper) || /^[A-Z]{2,4}\d*$/.test(word) && word.length <= 4 && !/^(ESSA|MAIS|PARA|COM)$/.test(upper)) {
        if (keepAcronyms.has(upper)) return upper;
      }
      const lower = word.toLowerCase();
      if (idx > 0 && lowerJoiners.has(lower)) return lower;
      return `${lower.charAt(0).toUpperCase()}${lower.slice(1)}`;
    })
    .join(' ');
}

export function cleanMediaOrProjectLabel(raw?: string): string {
  if (!raw) return '';
  let text = raw
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[_|]+/g, ' ')
    .replace(/\b(?:ytdown|y2mate|snapinsta|ssyoutube|savefrom|snaptik|musicallydown)(?:\.[a-z]{2,4})?\b/gi, ' ')
    .replace(/(?:^|\s)\.(?:com|net|org|app|io|br)\b/gi, ' ')
    .replace(/\bYouTube\s+Media\b/gi, ' ')
    .replace(/\[[^\]]{4,}\]/g, ' ')
    .replace(/\([^)]*(?:1080p|720p|4k|60fps|hd|mp4|h264)[^)]*\)/gi, ' ')
    .replace(/\b(?:1080p|720p|480p|2160p|4k|60fps|30fps|x264|x265|hevc|webrip|official|oficial|trailer|full\s*hd)\b/gi, ' ')
    .replace(/(?<=[a-zA-Z0-9])-(?=[a-zA-Z0-9])/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Strip downloader artifact tokens like random video IDs ("UcRP3180ARU", "CSov8o", "0fFo") and trailing sequence numbers ("001", "002")
  const tokens = text.split(' ').filter((tok) => {
    if (!tok) return false;
    if (/^\d{3,}$/.test(tok)) return false;
    if (/^(?:youtube|media|download|video)$/i.test(tok)) return false;
    // Mixed-case/digit YouTube IDs (e.g. UcRP3180ARU, CSov8o, 0fFo)
    const hasDigit = /\d/.test(tok);
    const hasUpper = /[A-Z]/.test(tok);
    const hasLower = /[a-z]/.test(tok);
    if ((hasDigit && (hasUpper || hasLower) && tok.length >= 4 && !/^\d+[pk]$/i.test(tok) && !/^[A-Z]+\d+$/.test(tok))) {
      return false;
    }
    if (hasUpper && hasLower && tok.length >= 9 && /[A-Z].*[A-Z]/.test(tok) && !/[áéíóúâêôãõç]/i.test(tok)) {
      return false;
    }
    return true;
  });

  text = formatNaturalSlugCase(tokens.join(' ').replace(/\s+/g, ' ').trim());
  if (text.length < 3) return '';
  return text.slice(0, 72).trim();
}

function stripExcessiveEmojis(title: string): string {
  const emojiRegex = /[\p{Extended_Pictographic}\uFE0F]/gu;
  const matches = [...title.matchAll(emojiRegex)];
  if (matches.length <= 1) return title.trim();
  let kept = 0;
  return title
    .replace(emojiRegex, (ch) => {
      kept += 1;
      return kept <= 1 ? ch : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

function jaccardSimilarity(a: string, b: string): number {
  const setA = new Set(normalizeWords(a));
  const setB = new Set(normalizeWords(b));
  if (setA.size === 0 || setB.size === 0) return 0;
  let inter = 0;
  for (const w of setA) {
    if (setB.has(w)) inter += 1;
  }
  return inter / (setA.size + setB.size - inter);
}

function extractEntitiesFromText(text: string): string[] {
  if (!text) return [];
  const entities: string[] = [];
  // Multi-word capitalized phrases or notable game/brand tokens (e.g., "GTA 6", "Brino", "Amazônia")
  const regex = /\b([A-ZÁÉÍÓÚÂÊÔÃÕÇ][a-zA-ZÁÉÍÓÚÂÊÔÃÕÇáéíóúâêôãõç0-9]{1,}(?:\s+(?:[A-ZÁÉÍÓÚÂÊÔÃÕÇ0-9][a-zA-ZÁÉÍÓÚÂÊÔÃÕÇáéíóúâêôãõç0-9]*|da|de|do|dos|das)){0,2})\b/g;
  const seen = new Set<string>();
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const candidate = match[1].trim();
    const lower = candidate.toLowerCase();
    if (candidate.length < 3 || STOPWORDS.has(lower)) continue;
    // Skip sentence-initial common Portuguese starters
    if (/^(Então|Mas|Quando|Como|Porque|Olha|Cara|Mano|Hoje|Agora|Aqui|Isso|Esse|Essa|Depois|Antes|Nunca|Sempre|Todo|Toda|Você|Vocês|Ninguém|Alguém)$/i.test(candidate)) {
      continue;
    }
    if (!seen.has(lower)) {
      seen.add(lower);
      entities.push(candidate);
    }
  }
  return entities.slice(0, 8);
}

function detectEmotions(text: string, clip?: Partial<Clip>): string[] {
  const lower = text.toLowerCase();
  const emotions: string[] = [];
  const push = (label: string) => {
    if (!emotions.includes(label)) emotions.push(label);
  };

  if (/(!{1,}|choque|meu deus|caraca|mentira|imposs[ií]vel|n[aã]o acredito|inacredit[aá]vel|absurdo|bizarro|inesperad)/i.test(lower)) {
    push('Surpresa');
  }
  if (/(haha|kkkk|rsrs|engra[çc]ado|rindo|rir|piada|com[eé]dia|zoando|perdi tudo|humor)/i.test(lower) || clip?.longVideo?.category === 'funny') {
    push('Humor');
  }
  if (/(\?|ser[aá]|por que|como assim|explica|curioso|segredo|mist[eé]rio|coincid[eê]ncia)/i.test(lower)) {
    push('Curiosidade');
  }
  if (/(discordo|pol[eê]mica|absurdo|errado|culpa|briga|treta|verdade|pol[ií]tica|debate)/i.test(lower) || clip?.longVideo?.category === 'controversial') {
    push('Polêmica / Opinião');
  }
  if (/(rea[cç][aã]o|reagindo|olha isso|olha l[aá]|mano|nossa|eita|uau|medo|susto)/i.test(lower) || clip?.longVideo?.contentType === 'react') {
    push('Reação');
  }
  if (/(emo[çc][aã]o|chor|saudade|sonho|conquista|hist[oó]ria|lenda|vida)/i.test(lower) || clip?.longVideo?.category === 'emotional') {
    push('Emoção');
  }
  if (clip?.longVideo?.category === 'epic' || clip?.longVideo?.contentType === 'gameplay' || clip?.gaming) {
    push('Tensão / Ação');
  }

  if (emotions.length === 0) {
    push('Interesse');
  }
  return emotions.slice(0, 4);
}

function extractMemorableQuotes(segments: TranscriptSegment[]): string[] {
  if (!segments.length) return [];
  const fullText = segments.map((s) => s.text.trim()).filter(Boolean).join(' ');
  const sentences = fullText
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s.length >= 12 && s.length <= 130);

  const scored = (sentences.length > 0 ? sentences : segments.map((s) => s.text.trim()).filter((s) => s.length >= 10))
    .map((sentence) => {
      let weight = 0;
      if (/[!?]/.test(sentence)) weight += 3;
      if (/\b(nunca|sempre|segredo|verdade|mentira|imposs[ií]vel|choque|mano|cara|olha|cuidado|hist[oó]ria|problema|melhor|pior|absurdo|inacredit[aá]vel)\b/i.test(sentence)) {
        weight += 3;
      }
      const words = sentence.split(/\s+/).length;
      if (words >= 4 && words <= 14) weight += 2;
      return { sentence, weight };
    })
    .sort((a, b) => b.weight - a.weight);

  const unique: string[] = [];
  for (const item of scored) {
    const clean = item.sentence.replace(/^[,;:\-—\s]+/, '').trim();
    if (!clean) continue;
    if (unique.some((existing) => jaccardSimilarity(existing, clean) > 0.65)) continue;
    unique.push(clean);
    if (unique.length >= 4) break;
  }
  return unique;
}

function buildVisualAndClipSignals(clip: Clip, media?: MediaFile | null, project?: Project | null): {
  signals: string[];
  visualSummary: string;
} {
  const signals: string[] = [];
  const cleanReason = (clip.reason || '')
    .replace(/\(worker Whisper indisponível no ambiente atual\)\.?/gi, '')
    .replace(/Selecionado automaticamente por\s*/gi, '')
    .trim();
  if (cleanReason) signals.push(cleanReason.slice(0, 120));

  if (clip.longVideo?.contentType) {
    signals.push(`Formato detectado: ${clip.longVideo.contentType}`);
  }
  if (clip.longVideo?.category) {
    signals.push(`Categoria: ${clip.longVideo.category}`);
  }
  if (clip.longVideo?.summary && !GENERIC_CLICKBAIT_PATTERNS.some((re) => re.test(clip.longVideo!.summary))) {
    signals.push(`Resumo existente: ${clip.longVideo.summary.slice(0, 140)}`);
  }
  if (clip.smartLayout?.contentType) {
    signals.push(`Enquadramento visual: ${clip.smartLayout.contentType}`);
  }
  if (clip.gaming) {
    signals.push(`Sinais de gameplay (${clip.gaming.contentType}, score ${clip.gaming.viralityScore})`);
  }
  if (clip.talkingEdit) {
    signals.push(`Estilo de fala: ${clip.talkingEdit.talkingType}`);
  }

  const projectLabel = cleanMediaOrProjectLabel(project?.name);
  const mediaLabel = cleanMediaOrProjectLabel(media?.originalFilename);
  const visualSummary = [
    projectLabel && projectLabel !== mediaLabel ? `Projeto "${projectLabel}"` : '',
    mediaLabel ? `Mídia "${mediaLabel}"` : '',
    clip.longVideo?.contentType ? `formato ${clip.longVideo.contentType}` : '',
    clip.gaming ? 'cenas de gameplay' : '',
    clip.smartLayout?.facecamDetected ? 'câmera de reação + conteúdo principal' : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return { signals, visualSummary };
}

export function analyzeClipContentForTitles(params: {
  clip: Clip;
  segments: TranscriptSegment[];
  media?: MediaFile | null;
  project?: Project | null;
}): {
  analysis: TitleContentAnalysis;
  timestampedTranscript: string;
  beforeExcerpt: string;
  afterExcerpt: string;
  clipSignals: string[];
} {
  const { clip, segments, media, project } = params;
  const sorted = [...segments].sort((a, b) => a.start - b.start);

  const clipSegments = sorted.filter(
    (seg) => seg.end > clip.startTime && seg.start < clip.endTime && seg.text.trim().length > 0
  );
  const beforeWindowStart = Math.max(0, clip.startTime - 18);
  const afterWindowEnd = clip.endTime + 18;

  const beforeSegments = sorted
    .filter((seg) => seg.end <= clip.startTime + 0.4 && seg.end >= beforeWindowStart && seg.text.trim().length > 0)
    .slice(-4);
  const afterSegments = sorted
    .filter((seg) => seg.start >= clip.endTime - 0.4 && seg.start <= afterWindowEnd && seg.text.trim().length > 0)
    .slice(0, 4);

  const clipText = clipSegments.map((s) => s.text.trim()).join(' ').trim();
  const beforeExcerpt = beforeSegments.map((s) => s.text.trim()).join(' ').trim();
  const afterExcerpt = afterSegments.map((s) => s.text.trim()).join(' ').trim();
  const timestampedTranscript = clipSegments
    .map((s) => `[${formatTimecode(s.start)}-${formatTimecode(s.end)}] ${s.text.trim()}`)
    .join('\n');

  const hasTranscript = clipSegments.length > 0 && clipText.length >= 6;
  const usedBeforeAfterContext = Boolean(beforeExcerpt || afterExcerpt);

  const projectLabel = cleanMediaOrProjectLabel(project?.name);
  const mediaLabel = cleanMediaOrProjectLabel(media?.originalFilename);
  const metadataSeed = [projectLabel, mediaLabel, ...(clip.longVideo?.keywords ?? [])]
    .filter(Boolean)
    .join(' ');

  const detectedEntities = [
    ...extractEntitiesFromText(clipText),
    ...extractEntitiesFromText(beforeExcerpt),
    ...extractEntitiesFromText(metadataSeed),
  ].filter((entity, idx, arr) => {
    const lower = entity.toLowerCase();
    return arr.findIndex((item) => item.toLowerCase() === lower) === idx;
  }).slice(0, 6);

  const keywordCounts = new Map<string, number>();
  for (const word of normalizeWords(`${clipText} ${beforeExcerpt} ${afterExcerpt} ${metadataSeed}`)) {
    keywordCounts.set(word, (keywordCounts.get(word) ?? 0) + 1);
  }
  const topKeywords = [...keywordCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([w]) => w);

  const memorableQuotes = extractMemorableQuotes(clipSegments);
  const emotions = detectEmotions(`${beforeExcerpt} ${clipText} ${afterExcerpt}`, clip);
  const { signals: clipSignals, visualSummary } = buildVisualAndClipSignals(clip, media, project);

  const primaryEntity = detectedEntities[0] || '';
  const fallbackTopicLabel =
    projectLabel && !/^projeto\s*\d*$/i.test(projectLabel)
      ? projectLabel
      : mediaLabel || (topKeywords[0] ? `${topKeywords[0].charAt(0).toUpperCase()}${topKeywords[0].slice(1)}` : 'Momento do vídeo');

  const mainSubject = hasTranscript
    ? primaryEntity
      ? `${primaryEntity}${topKeywords[0] && primaryEntity.toLowerCase() !== topKeywords[0] ? ` e ${topKeywords[0]}` : ''}`
      : topKeywords.slice(0, 2).join(' e ') || fallbackTopicLabel
    : fallbackTopicLabel;

  const keyEvent = hasTranscript
    ? memorableQuotes[0] || clipText.slice(0, 110)
    : clip.longVideo?.summary && !GENERIC_CLICKBAIT_PATTERNS.some((re) => re.test(clip.longVideo!.summary))
      ? clip.longVideo.summary
      : clipSignals[0] || `Trecho de ${formatTimecode(clip.startTime)} a ${formatTimecode(clip.endTime)} em ${fallbackTopicLabel}`;

  return {
    analysis: {
      mainSubject: mainSubject.slice(0, 90),
      keyEvent: keyEvent.slice(0, 140),
      emotions,
      memorableQuotes,
      contextBefore: beforeExcerpt ? beforeExcerpt.slice(0, 180) : undefined,
      contextAfter: afterExcerpt ? afterExcerpt.slice(0, 180) : undefined,
      visualSummary: visualSummary || undefined,
      detectedEntities,
      hasTranscript,
      usedBeforeAfterContext,
    },
    timestampedTranscript,
    beforeExcerpt,
    afterExcerpt,
    clipSignals,
  };
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(val)));
}

export function scoreTitleCandidate(params: {
  candidate: RawTitleCandidate;
  analysis: TitleContentAnalysis;
  mode: TitleToneMode;
  siblingTitles: string[];
}): {
  score: number;
  breakdown: TitleScoreBreakdown;
  rationale: string;
} {
  const { candidate, analysis, mode, siblingTitles } = params;
  const cleanTitle = candidate.title.trim();
  const titleWords = normalizeWords(cleanTitle);

  // 1. Relevance to real content (0..30)
  const contentAnchorText = [
    analysis.mainSubject,
    analysis.keyEvent,
    ...analysis.memorableQuotes,
    ...analysis.detectedEntities,
    analysis.contextBefore || '',
    analysis.contextAfter || '',
    analysis.visualSummary || '',
  ].join(' ');
  const contentWordSet = new Set(normalizeWords(contentAnchorText));
  let matchedWords = 0;
  for (const w of titleWords) {
    if (contentWordSet.has(w)) matchedWords += 1;
  }
  const entityMatchCount = analysis.detectedEntities.filter((ent) =>
    cleanTitle.toLowerCase().includes(ent.toLowerCase())
  ).length;
  const relevanceRatio = titleWords.length > 0 ? matchedWords / Math.min(5, titleWords.length) : 0;
  let relevance = 14 + relevanceRatio * 12 + Math.min(6, entityMatchCount * 4);
  if (GENERIC_CLICKBAIT_PATTERNS.some((re) => re.test(cleanTitle))) {
    relevance = Math.min(relevance, 10);
  }
  relevance = clamp(relevance, 6, 30);

  // 2. Curiosity potential (0..25)
  let curiosity = 12;
  if (/\?/.test(cleanTitle)) curiosity += 5;
  if (/\b(por que|como|o que|quando|ningu[eé]m|segredo|verdade|mudou|inesperad|choque|coincid[eê]ncia|revel|aconteceu|reag|motivo)\b/i.test(cleanTitle)) {
    curiosity += 6;
  }
  if (candidate.style === 'curiosity' || candidate.style === 'surprise' || candidate.style === 'storytelling') {
    curiosity += 3;
  }
  if (mode === 'direct' && candidate.style === 'direct') {
    curiosity += 2;
  }
  if (GENERIC_CLICKBAIT_PATTERNS.some((re) => re.test(cleanTitle))) {
    curiosity -= 8;
  }
  curiosity = clamp(curiosity, 5, 25);

  // 3. Clarity & comprehension (0..20)
  const len = cleanTitle.length;
  const targetMax = mode === 'shorter' ? 46 : 64;
  const targetMin = mode === 'shorter' ? 16 : 22;
  let clarity = 14;
  if (len >= targetMin && len <= targetMax) {
    clarity += 5;
  } else if (len > targetMax + 15 || len < 14) {
    clarity -= 6;
  } else {
    clarity += 1;
  }
  if (/\.\.\.$/.test(cleanTitle) || /\(\d{2}:\d{2}\)/.test(cleanTitle)) {
    clarity -= 4;
  }
  if (candidate.style === 'direct') {
    clarity += 2;
  }
  clarity = clamp(clarity, 5, 20);

  // 4. Originality (0..15)
  const maxSiblingSim = siblingTitles.reduce(
    (max, other) => (other === cleanTitle ? max : Math.max(max, jaccardSimilarity(cleanTitle, other))),
    0
  );
  let originality = 12 - maxSiblingSim * 6;
  if (candidate.style === 'storytelling' || candidate.style === 'humor' || candidate.style === 'controversial') {
    originality += 2;
  }
  if (mode === 'creative') {
    originality += 2;
  }
  if (GENERIC_CLICKBAIT_PATTERNS.some((re) => re.test(cleanTitle))) {
    originality = 3;
  }
  originality = clamp(originality, 3, 15);

  // 5. Engagement potential (0..10)
  let engagement = 6;
  if (/[!?]/.test(cleanTitle)) engagement += 1.5;
  if (entityMatchCount > 0 || analysis.emotions.some((emo) => cleanTitle.toLowerCase().includes(emo.toLowerCase().split(' ')[0]))) {
    engagement += 1.5;
  }
  if (cleanTitle.split(/\s+/).length >= 4 && cleanTitle.split(/\s+/).length <= 10) {
    engagement += 1;
  }
  engagement = clamp(engagement, 2, 10);

  const breakdown: TitleScoreBreakdown = {
    relevance,
    curiosity,
    clarity,
    originality,
    engagement,
  };
  const score = clamp(
    relevance + curiosity + clarity + originality + engagement,
    0,
    100
  );

  const strengths: string[] = [];
  if (relevance >= 23) strengths.push('forte aderência ao conteúdo real do corte');
  if (curiosity >= 20) strengths.push('gancho claro de curiosidade sem exagero');
  if (clarity >= 17) strengths.push('leitura rápida e direta');
  if (originality >= 12) strengths.push('estrutura original entre as opções');
  const rationale =
    candidate.rationale?.trim() ||
    (strengths.length > 0
      ? `Estilo ${TITLE_STYLE_LABELS[candidate.style]} com ${strengths.slice(0, 2).join(' e ')}.`
      : `Equilíbrio consistente de clareza e contexto no estilo ${TITLE_STYLE_LABELS[candidate.style]}.`);

  return { score, breakdown, rationale };
}

function compactPhrase(raw: string, maxChars: number): string {
  const clean = raw
    .replace(/^["'“”]+|["'“”]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.length <= maxChars) return clean;
  const words = clean.split(' ');
  let out = '';
  for (const w of words) {
    const next = out ? `${out} ${w}` : w;
    if (next.length > maxChars) break;
    out = next;
  }
  return (out || clean.slice(0, maxChars)).replace(/[,:;—\-]+$/, '').trim();
}

function capitalizeFirst(text: string): string {
  const clean = text.trim();
  if (!clean) return '';
  return `${clean.charAt(0).toUpperCase()}${clean.slice(1)}`;
}

function extractTopicNoun(analysis: TitleContentAnalysis): string {
  if (analysis.detectedEntities.length > 0) {
    return analysis.detectedEntities[0];
  }
  const subjectWords = normalizeWords(analysis.mainSubject);
  if (subjectWords.length > 0) {
    return capitalizeFirst(subjectWords[0]);
  }
  return 'esse momento';
}

function formatShortMode(text: string, mode: TitleToneMode): string {
  const cleaned = stripExcessiveEmojis(text).replace(/\s+/g, ' ').trim();
  if (mode === 'shorter') {
    return compactPhrase(cleaned, 46);
  }
  return compactPhrase(cleaned, 72);
}

export const groundedFallbackTitleProvider: TitleGenerationProvider = {
  id: 'grounded-nlp-fallback',
  label: 'Análise Semântica Local (Fallback)',
  isAvailable: () => true,
  async generateCandidates(input: TitleProviderInput): Promise<RawTitleCandidate[]> {
    const { analysis, mode, attemptSeed, clipSignals } = input;
    const entity = analysis.detectedEntities[0] || '';
    const secondaryEntity = analysis.detectedEntities[1] || '';
    const topic = extractTopicNoun(analysis);
    const quote1 = analysis.memorableQuotes[0] || '';
    const quote2 = analysis.memorableQuotes[1] || '';
    const shortQuote1 = compactPhrase(quote1.replace(/[.!?]+$/, ''), mode === 'shorter' ? 34 : 46);
    const shortQuote2 = compactPhrase(quote2.replace(/[.!?]+$/, ''), mode === 'shorter' ? 34 : 44);
    const hasFunny = analysis.emotions.some((e) => e.toLowerCase().includes('humor'));
    const hasControversial = analysis.emotions.some((e) => e.toLowerCase().includes('polêmica'));
    const isGameplay = clipSignals.some((s) => /gameplay/i.test(s));
    const isReact = clipSignals.some((s) => /react/i.test(s));

    const alt = attemptSeed % 3;
    const candidates: RawTitleCandidate[] = [];

    if (analysis.hasTranscript && shortQuote1.length >= 10) {
      // Grounded in actual speech + before/after context
      const subjectRef = entity || topic;
      candidates.push({
        style: 'direct',
        title:
          alt === 0
            ? `${shortQuote1}`
            : alt === 1
              ? `${subjectRef}: ${shortQuote1}`
              : `O momento em que ${subjectRef} disse "${compactPhrase(shortQuote1, 34)}"`,
        rationale: 'Usa frase real falada no corte como âncora direta.',
      });

      candidates.push({
        style: 'curiosity',
        title:
          mode === 'shorter'
            ? `Por que ${subjectRef} falou isso?`
            : alt === 0
              ? `O que levou ${subjectRef} a dizer "${compactPhrase(shortQuote1, 32)}"?`
              : alt === 1
                ? `A explicação por trás dessa fala sobre ${topic}`
                : `Você reparou no detalhe que ${subjectRef} soltou aqui?`,
        rationale: analysis.usedBeforeAfterContext
          ? 'Conecta o contexto anterior/posterior ao gancho principal da fala.'
          : 'Transforma a fala central em pergunta específica.',
      });

      candidates.push({
        style: 'surprise',
        title:
          mode === 'shorter'
            ? `A virada inesperada com ${subjectRef}`
            : alt === 0
              ? `Ninguém esperava essa resposta sobre ${topic}`
              : alt === 1
                ? `${subjectRef} mudou o rumo da conversa em segundos`
                : `O detalhe sobre ${topic} que pegou todo mundo de surpresa`,
        rationale: 'Destaca a quebra de expectativa identificada na fala.',
      });

      candidates.push({
        style: 'reaction',
        title:
          mode === 'shorter'
            ? `A reação de ${subjectRef} ao vivo`
            : alt === 0
              ? `A reação sincera de ${subjectRef} na hora: "${compactPhrase(shortQuote1, 28)}"`
              : alt === 1
                ? `${subjectRef} não segurou a reação quando viu ${secondaryEntity || topic}`
                : `Olha como ${subjectRef} reagiu logo depois disso`,
        rationale: 'Foca na reação imediata registrada no trecho.',
      });

      candidates.push({
        style: 'humor',
        title:
          hasFunny
            ? alt === 0
              ? `${subjectRef} perdeu a linha com "${compactPhrase(shortQuote1, 28)}" 😂`
              : `Essa saída rápida sobre ${topic} não tinha como dar certo`
            : alt === 0
              ? `O comentário mais ácido da conversa sobre ${topic}`
              : `A resposta sincera demais que quebrou o clima`,
        rationale: 'Explora leveza e timing cômico com base na fala.',
      });

      candidates.push({
        style: 'controversial',
        title:
          hasControversial
            ? alt === 0
              ? `Opinião polêmica: ${shortQuote1}`
              : `Você concorda com o que ${subjectRef} falou sobre ${topic}?`
            : alt === 0
              ? `A verdade incômoda que ${subjectRef} falou sobre ${topic}`
              : `Isso sobre ${topic} divide opiniões — de que lado você fica?`,
        rationale: 'Convida debate sobre o ponto de vista exposto no clipe.',
      });

      candidates.push({
        style: 'storytelling',
        title:
          shortQuote2.length >= 10
            ? `Começou com ${topic} e terminou em "${compactPhrase(shortQuote2, 28)}"`
            : analysis.contextBefore
              ? `Tudo parecia normal até ${subjectRef} falar sobre ${topic}`
              : `Como uma conversa simples sobre ${topic} virou esse corte`,
        rationale: 'Estrutura início, virada e desfecho usando o contexto do trecho.',
      });

      if (mode === 'creative') {
        candidates.push({
          style: 'curiosity',
          title: `O ponto exato em que ${topic} saiu do roteiro`,
          rationale: 'Ângulo criativo focado no ponto de virada do diálogo.',
        });
      }
    } else {
      // Visual / gameplay / silent / non-transcribed clip — strictly grounded in real metadata & signals, NEVER generic timecode placeholders
      const subjectLabel = cleanMediaOrProjectLabel(analysis.mainSubject) || topic;
      const commonGenericNouns = /^(Essa|Esse|Isso|Mais|Morte|Triste|Feliz|Grande|Melhor|Pior|Momento|Hist[oó]ria|V[ií]deo|Parte)$/i;
      const rankedEntities = analysis.detectedEntities
        .filter((ent) => ent.length >= 3 && ent.length <= 28 && !commonGenericNouns.test(ent))
        .sort((a, b) => {
          const aSpec = /\d|[A-Z]{2,}/.test(a) ? 1 : 0;
          const bSpec = /\d|[A-Z]{2,}/.test(b) ? 1 : 0;
          return bSpec - aSpec;
        });
      const conciseEntity = rankedEntities[0];
      const baseSubject =
        subjectLabel.length > (mode === 'shorter' ? 20 : 28) && conciseEntity
          ? conciseEntity
          : subjectLabel;
      const shortSubject = compactPhrase(baseSubject, mode === 'shorter' ? 20 : 28);
      const actionNoun = isGameplay
        ? 'jogada'
        : isReact
          ? 'reação'
          : 'cena';

      candidates.push({
        style: 'direct',
        title:
          mode === 'shorter'
            ? `${shortSubject}: ${actionNoun} chave`
            : alt === 0
              ? `${shortSubject}: o instante em que tudo virou`
              : `${capitalizeFirst(actionNoun)} decisiva em ${shortSubject}`,
        rationale: 'Identifica o assunto real do vídeo com clareza.',
      });

      candidates.push({
        style: 'curiosity',
        title:
          mode === 'shorter'
            ? `O detalhe oculto em ${shortSubject}`
            : alt === 0
              ? `O detalhe em ${shortSubject} que quase passa despercebido`
              : `Por que essa ${actionNoun} em ${shortSubject} chama atenção?`,
        rationale: 'Desperta curiosidade mantendo fidelidade ao contexto real.',
      });

      candidates.push({
        style: 'surprise',
        title:
          mode === 'shorter'
            ? `Virada inesperada: ${shortSubject}`
            : `Ninguém contava com essa reviravolta em ${shortSubject}`,
        rationale: 'Enfatiza a mudança abrupta detectada na dinâmica audiovisual.',
      });

      candidates.push({
        style: 'reaction',
        title:
          mode === 'shorter'
            ? `Pico de tensão em ${shortSubject}`
            : isReact
              ? `Olha a reação imediata durante ${shortSubject}`
              : `O segundo exato de maior tensão em ${shortSubject}`,
        rationale: 'Destaca o pico de energia/reação do trecho.',
      });

      candidates.push({
        style: 'storytelling',
        title:
          mode === 'shorter'
            ? `Quando tudo mudou em ${shortSubject}`
            : `Em poucos segundos, o rumo mudou dentro de ${shortSubject}`,
        rationale: 'Cria arco narrativo curto sobre a cena observada.',
      });

      candidates.push({
        style: 'humor',
        title:
          mode === 'shorter'
            ? `Situação improvável: ${shortSubject}`
            : `Aquela hora em que ${shortSubject} sai totalmente do roteiro`,
        rationale: 'Abordagem leve baseada na imprevisibilidade do momento.',
      });

      candidates.push({
        style: 'controversial',
        title:
          mode === 'shorter'
            ? `${shortSubject}: gênio ou sorte?`
            : `Isso em ${shortSubject} foi habilidade ou pura sorte?`,
        rationale: 'Incentiva comentários e opinião do público sobre a cena.',
      });

      candidates.push({
        style: 'curiosity',
        title:
          mode === 'shorter'
            ? `Reparou nisso em ${shortSubject}?`
            : `Repare no que acontece logo no clímax de ${shortSubject}`,
        rationale: 'Chama atenção para o ponto visual de maior impacto.',
      });
    }

    return candidates.map((c) => ({
      ...c,
      title: formatShortMode(c.title, mode),
    }));
  },
};

function buildPromptForLlm(input: TitleProviderInput): string {
  const modeGuidance: Record<TitleToneMode, string> = {
    balanced: 'Equilíbrio natural entre curiosidade, clareza e impacto editorial.',
    shorter: 'MÁXIMO DE 42 CARACTERES por título. Seja ultra conciso e direto.',
    creative: 'Priorize ângulos originais, storytelling e ganchos criativos sem clichês.',
    direct: 'Priorize títulos claros, objetivos e informativos explicando exatamente o que acontece.',
  };

  return [
    'Você é um editor sênior de vídeos curtos (Shorts/Reels/TikTok).',
    'PASSO 1 — Analise o conteúdo real do clipe abaixo antes de criar títulos.',
    'PASSO 2 — Gere entre 7 e 8 sugestões de títulos em português do Brasil, variando entre os estilos: curiosity, humor, surprise, reaction, controversial, direct, storytelling.',
    '',
    'REGRAS DE QUALIDADE OBRIGATÓRIAS:',
    '- Todo título deve refletir o que REALMENTE acontece ou é dito no clipe.',
    '- NUNCA invente falas, pessoas ou acontecimentos que não estejam nos dados.',
    '- PROIBIDO clickbait genérico vazio como "VOCÊ NÃO VAI ACREDITAR NISSO!" sem conexão factual.',
    '- Não repita a mesma estrutura gramatical entre as sugestões.',
    '- Use o nome do criador/entidade apenas quando aparecer nos dados abaixo.',
    '- Use no máximo 1 emoji (ou nenhum).',
    `- Modo solicitado (${input.mode}): ${modeGuidance[input.mode]}`,
    '',
    `Assunto principal detectado: ${input.analysis.mainSubject}`,
    `Acontecimento chave: ${input.analysis.keyEvent}`,
    `Emoções identificadas: ${input.analysis.emotions.join(', ')}`,
    `Entidades/Pessoas/Temas detectados: ${input.analysis.detectedEntities.join(', ') || 'nenhum específico'}`,
    `Contexto visual/sinais: ${input.clipSignals.join(' | ') || input.analysis.visualSummary || 'dinâmica do clipe'}`,
    input.beforeExcerpt ? `Contexto segundos ANTES do corte: "${input.beforeExcerpt}"` : 'Contexto anterior: indisponível.',
    input.timestampedTranscript
      ? `Transcrição com timestamps do corte:\n${input.timestampedTranscript.slice(0, 1400)}`
      : 'Transcrição do corte: indisponível (baseie-se apenas no assunto e sinais visuais/áudio reais).',
    input.afterExcerpt ? `Contexto segundos DEPOIS do corte: "${input.afterExcerpt}"` : 'Contexto posterior: indisponível.',
    '',
    'Responda APENAS JSON válido no formato:',
    '{"suggestions":[{"title":"...","style":"curiosity|humor|surprise|reaction|controversial|direct|storytelling","rationale":"breve motivo de até 90 chars"}]}',
  ].join('\n');
}

function parseLlmSuggestions(rawText: string): RawTitleCandidate[] {
  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  const parsed = JSON.parse(cleaned) as {
    suggestions?: Array<{ title?: unknown; style?: unknown; rationale?: unknown }>;
  };
  if (!Array.isArray(parsed.suggestions)) return [];

  const validStyles = new Set<string>(ALL_TITLE_STYLES);
  return parsed.suggestions
    .map((item): RawTitleCandidate | null => {
      if (typeof item?.title !== 'string') return null;
      const title = item.title.replace(/\s+/g, ' ').trim();
      if (title.length < 8) return null;
      const rawStyle = typeof item.style === 'string' ? item.style.toLowerCase().trim() : 'curiosity';
      const style: TitleStyle = validStyles.has(rawStyle) ? (rawStyle as TitleStyle) : 'curiosity';
      const rationale = typeof item.rationale === 'string' ? item.rationale.trim().slice(0, 140) : undefined;
      return { title, style, rationale };
    })
    .filter((item): item is RawTitleCandidate => item !== null);
}

export const ollamaTitleProvider: TitleGenerationProvider = {
  id: 'ollama',
  label: 'Ollama Local',
  isAvailable: () => Boolean(process.env.OLLAMA_URL?.trim()),
  async generateCandidates(input: TitleProviderInput): Promise<RawTitleCandidate[]> {
    const baseUrl = process.env.OLLAMA_URL?.trim().replace(/\/$/, '');
    if (!baseUrl) return [];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const response = await fetch(`${baseUrl}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model: process.env.OLLAMA_MODEL || 'qwen2.5:3b',
          prompt: buildPromptForLlm(input),
          stream: false,
          format: 'json',
        }),
      });
      if (!response.ok) return [];
      const data = (await response.json()) as { response?: string };
      return data.response ? parseLlmSuggestions(data.response) : [];
    } finally {
      clearTimeout(timer);
    }
  },
};

export const openAiCompatibleTitleProvider: TitleGenerationProvider = {
  id: 'openai-compatible',
  label: 'Provedor OpenAI-Compatível',
  isAvailable: () =>
    Boolean((process.env.LLM_API_URL || process.env.OPENAI_BASE_URL) && (process.env.LLM_API_KEY || process.env.OPENAI_API_KEY)),
  async generateCandidates(input: TitleProviderInput): Promise<RawTitleCandidate[]> {
    const baseUrl = (process.env.LLM_API_URL || process.env.OPENAI_BASE_URL || '').replace(/\/$/, '');
    const apiKey = process.env.LLM_API_KEY || process.env.OPENAI_API_KEY || '';
    if (!baseUrl || !apiKey) return [];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: process.env.LLM_MODEL || process.env.OPENAI_MODEL || 'gpt-4o-mini',
          temperature: input.mode === 'creative' ? 0.85 : input.mode === 'direct' ? 0.35 : 0.65,
          response_format: { type: 'json_object' },
          messages: [{ role: 'user', content: buildPromptForLlm(input) }],
        }),
      });
      if (!response.ok) return [];
      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content;
      return content ? parseLlmSuggestions(content) : [];
    } finally {
      clearTimeout(timer);
    }
  },
};

export const geminiTitleProvider: TitleGenerationProvider = {
  id: 'gemini',
  label: 'Google Gemini (Opcional)',
  isAvailable: () => Boolean(process.env.GEMINI_API_KEY?.trim()),
  async generateCandidates(input: TitleProviderInput): Promise<RawTitleCandidate[]> {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) return [];
    const model = process.env.GEMINI_TITLE_MODEL || 'gemini-2.5-flash';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: buildPromptForLlm(input) }] }],
            generationConfig: {
              responseMimeType: 'application/json',
              temperature: input.mode === 'creative' ? 0.85 : input.mode === 'direct' ? 0.35 : 0.65,
            },
          }),
        }
      );
      if (!response.ok) return [];
      const data = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
      return text ? parseLlmSuggestions(text) : [];
    } finally {
      clearTimeout(timer);
    }
  },
};

export function validateAndRankTitleCandidates(params: {
  rawCandidates: RawTitleCandidate[];
  fallbackCandidates: RawTitleCandidate[];
  analysis: TitleContentAnalysis;
  mode: TitleToneMode;
  targetCount: number;
}): GeneratedTitleSuggestion[] {
  const { rawCandidates, fallbackCandidates, analysis, mode, targetCount } = params;
  const maxAllowed = Math.max(5, Math.min(10, targetCount));

  const pool = [...rawCandidates, ...fallbackCandidates];
  const accepted: RawTitleCandidate[] = [];

  for (const cand of pool) {
    const clean = formatShortMode(cand.title, mode);
    if (clean.length < 10) continue;
    // Reject ungrounded generic clickbait
    if (GENERIC_CLICKBAIT_PATTERNS.some((re) => re.test(clean))) continue;
    // Enforce distinct phrasing and avoid repeating exact same opener
    const duplicate = accepted.some((existing) => {
      if (existing.title.toLowerCase() === clean.toLowerCase()) return true;
      if (jaccardSimilarity(existing.title, clean) >= 0.72) return true;
      const prefixA = existing.title.toLowerCase().split(/\s+/).slice(0, 3).join(' ');
      const prefixB = clean.toLowerCase().split(/\s+/).slice(0, 3).join(' ');
      return prefixA.length >= 10 && prefixA === prefixB;
    });
    if (duplicate) continue;

    accepted.push({
      title: clean,
      style: ALL_TITLE_STYLES.includes(cand.style) ? cand.style : 'curiosity',
      rationale: cand.rationale,
    });
    if (accepted.length >= maxAllowed) break;
  }

  // Second pass if strict similarity filtering left fewer than 5 suggestions
  if (accepted.length < 5) {
    for (const cand of pool) {
      const clean = formatShortMode(cand.title, mode);
      if (clean.length < 10) continue;
      if (GENERIC_CLICKBAIT_PATTERNS.some((re) => re.test(clean))) continue;
      const alreadyExact = accepted.some(
        (existing) =>
          existing.title.toLowerCase() === clean.toLowerCase() ||
          jaccardSimilarity(existing.title, clean) >= 0.88
      );
      if (alreadyExact) continue;
      accepted.push({
        title: clean,
        style: ALL_TITLE_STYLES.includes(cand.style) ? cand.style : 'curiosity',
        rationale: cand.rationale,
      });
      if (accepted.length >= Math.min(maxAllowed, 6)) break;
    }
  }

  const siblingTitles = accepted.map((c) => c.title);
  const scored: GeneratedTitleSuggestion[] = accepted
    .map((cand) => {
      const { score, breakdown, rationale } = scoreTitleCandidate({
        candidate: cand,
        analysis,
        mode,
        siblingTitles,
      });
      return {
        id: `ttl-${crypto.randomUUID().slice(0, 8)}`,
        title: cand.title,
        style: cand.style,
        score,
        breakdown,
        rationale,
      };
    })
    .sort((a, b) => b.score - a.score);

  if (scored.length > 0) {
    scored[0].recommended = true;
  }

  return scored.slice(0, maxAllowed);
}

export function resolveTitleProviderChain(customProviders?: TitleGenerationProvider[]): TitleGenerationProvider[] {
  if (customProviders && customProviders.length > 0) {
    return customProviders;
  }
  const preferred = (process.env.TITLE_AI_PROVIDER || process.env.CONTENT_ANALYSIS_PROVIDER || '').toLowerCase();
  const llmProviders: TitleGenerationProvider[] = [
    ollamaTitleProvider,
    openAiCompatibleTitleProvider,
    geminiTitleProvider,
  ];
  if (preferred) {
    llmProviders.sort((a, b) => (a.id === preferred ? -1 : b.id === preferred ? 1 : 0));
  }
  return [...llmProviders, groundedFallbackTitleProvider];
}

export async function generateTitlesForClip(params: {
  clip: Clip;
  segments: TranscriptSegment[];
  media?: MediaFile | null;
  project?: Project | null;
  mode?: TitleToneMode;
  count?: number;
  attemptSeed?: number;
  currentTitle?: string;
  providers?: TitleGenerationProvider[];
}): Promise<ClipTitleGeneratorState> {
  const mode: TitleToneMode = params.mode ?? 'balanced';
  const targetCount = Math.max(5, Math.min(10, params.count ?? 7));
  const attemptSeed = params.attemptSeed ?? Math.floor(Math.random() * 100);

  const {
    analysis,
    timestampedTranscript,
    beforeExcerpt,
    afterExcerpt,
    clipSignals,
  } = analyzeClipContentForTitles({
    clip: params.clip,
    segments: params.segments,
    media: params.media,
    project: params.project,
  });

  const providerInput: TitleProviderInput = {
    clipStart: params.clip.startTime,
    clipEnd: params.clip.endTime,
    durationSec: Math.max(1, params.clip.endTime - params.clip.startTime),
    mode,
    targetCount,
    attemptSeed,
    language: params.project?.language || 'pt-BR',
    currentTitle: params.currentTitle ?? params.clip.title,
    analysis,
    timestampedTranscript,
    beforeExcerpt,
    afterExcerpt,
    clipSignals,
  };

  const chain = resolveTitleProviderChain(params.providers);
  let resolvedProviderId = groundedFallbackTitleProvider.id;
  let primaryCandidates: RawTitleCandidate[] = [];

  for (const provider of chain) {
    if (!provider.isAvailable()) continue;
    try {
      const candidates = await provider.generateCandidates(providerInput);
      if (candidates.length > 0) {
        primaryCandidates = candidates;
        resolvedProviderId = provider.id;
        break;
      }
    } catch {
      // Fallback to next available provider
    }
  }

  const fallbackCandidates =
    resolvedProviderId === groundedFallbackTitleProvider.id
      ? primaryCandidates
      : await groundedFallbackTitleProvider.generateCandidates(providerInput);

  const suggestions = validateAndRankTitleCandidates({
    rawCandidates: primaryCandidates,
    fallbackCandidates,
    analysis,
    mode,
    targetCount,
  });

  const matchingExisting = suggestions.find(
    (s) => s.title.toLowerCase() === (params.currentTitle ?? params.clip.title).trim().toLowerCase()
  );

  return {
    suggestions,
    selectedTitleId: matchingExisting?.id ?? suggestions[0]?.id,
    selectedTitle: matchingExisting?.title ?? suggestions[0]?.title,
    mode,
    provider: resolvedProviderId,
    analysis,
    updatedAt: new Date().toISOString(),
  };
}
