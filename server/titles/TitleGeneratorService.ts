import { spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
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

const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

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
  mediaPath?: string;
  hasAudio?: boolean;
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
  'gente', 'coisa', 'coisas', 'fazer', 'feito', 'pode', 'vai', 'vamos', 'estou', 'esta', 'está',
  'estao', 'estão', 'tinha', 'tenho', 'temos', 'seria', 'foram', 'sido', 'disse', 'fala',
  'falou', 'video', 'vídeo', 'clip', 'clipe', 'corte', 'cortes', 'shorts', 'reels', 'tiktok',
  'youtube', 'download', 'arquivo', 'projeto', 'novo', 'nova', 'the', 'that', 'this',
  'with', 'from', 'have', 'they', 'what', 'when', 'just', 'like', 'about', 'your', 'you',
  'and', 'for', 'are', 'was', 'oficial', 'official', 'hd', '4k', '1080p', '720p', 'mp4',
  'mov', 'mkv', 'webm', 'gameplay', 'trailer', 'react', 'podcast',
  // Generic placeholder / meta words that must never leak as a clip's "topic"
  'momento', 'momentos', 'trecho', 'trechos', 'parte', 'partes', 'cena', 'cenas',
  'destaque', 'destaques', 'assunto', 'conteudo', 'conteúdo', 'sequencia', 'sequência',
  'principal', 'audio', 'áudio', 'visual', 'instante', 'climax', 'clímax', 'roteiro',
  'rumo', 'segundos', 'algo', 'nada', 'cara', 'mano', 'pessoal', 'olha', 'tipo', 'assim',
  'inclusive', 'incluindo', 'ninguem', 'ninguém', 'alguem', 'alguém', 'sempre', 'nunca',
]);

const GENERIC_PLACEHOLDER_WORDS = new Set([
  'momento', 'trecho', 'parte', 'cena', 'destaque', 'assunto', 'conteudo', 'conteúdo',
  'sequencia', 'sequência', 'principal', 'instante', 'clipe', 'corte', 'video', 'vídeo',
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
  /em\s+poucos\s+segundos,?\s+o\s+rumo\s+mudou/i,
  /dentro\s+de\s+momento\b/i,
  /\bmomento\s+chave\b/i,
  /\btrecho\s+de\s+destaque\b/i,
  /\bdestaque\s+de\s+[áa]udio\b/i,
  /\bdestaque\s+principal\b/i,
  /\bcorte\s+visual\b/i,
  /sai\s+totalmente\s+do\s+roteiro/i,
  /saiu\s+do\s+roteiro/i,
  /ningu[eé]m\s+contava\s+com\s+essa\s+reviravolta/i,
  /foi\s+habilidade\s+ou\s+pura\s+sorte/i,
  /o\s+segundo\s+exato\s+de\s+maior\s+tens[aã]o/i,
  /repare\s+no\s+que\s+acontece\s+logo\s+no\s+cl[ií]max/i,
  /mudou\s+o\s+rumo\s+da\s+conversa\s+em\s+segundos/i,
  /explos[aã]o\s+e\s+frustra[cç][aã]o\s+intensa/i,
  /momento\s+inesperado\s+e\s+engra[çc]ado/i,
  /rea[çc][aã]o\s+espont[aâ]nea\s+no\s+momento/i,
  /pegou\s+todo\s+mundo\s+de\s+surpresa/i,
  /ningu[eé]m\s+esperava\s+essa\s+resposta\s+sobre/i,
];

const KNOWN_PROPER_ENTITY_RULES: Array<{ pattern: RegExp; canonical: string | ((m: string, ...g: string[]) => string) }> = [
  { pattern: /\bgta\s*(6|vi)\b/gi, canonical: 'GTA 6' },
  { pattern: /\bgta\s*(5|v)\b/gi, canonical: 'GTA V' },
  { pattern: /\bgta\s*online\b/gi, canonical: 'GTA Online' },
  { pattern: /\bgta\b/gi, canonical: 'GTA' },
  { pattern: /\bred\s+dead(?:\s+redemption)?\s*2\b/gi, canonical: 'Red Dead Redemption 2' },
  { pattern: /\brockstar(?:\s+games)?\b/gi, canonical: 'Rockstar' },
  { pattern: /\bplaystation\s*(\d)?\b/gi, canonical: (_, n) => (n ? `PlayStation ${n}` : 'PlayStation') },
  { pattern: /\bps([345])\b/gi, canonical: (_, n) => `PS${n}` },
  { pattern: /\bxbox\b/gi, canonical: 'Xbox' },
  { pattern: /\bnintendo(?:\s+switch(?:\s*2)?)?\b/gi, canonical: (m) => m.replace(/\bnintendo/i, 'Nintendo').replace(/\bswitch/i, 'Switch') },
  { pattern: /\bpc\b/gi, canonical: 'PC' },
  { pattern: /\bsteam\b/gi, canonical: 'Steam' },
  { pattern: /\bnvidia\b/gi, canonical: 'NVIDIA' },
  { pattern: /\bamd\b/gi, canonical: 'AMD' },
  { pattern: /\bvalorant\b/gi, canonical: 'Valorant' },
  { pattern: /\bminecraft\b/gi, canonical: 'Minecraft' },
  { pattern: /\bfortnite\b/gi, canonical: 'Fortnite' },
  { pattern: /\belden\s+ring\b/gi, canonical: 'Elden Ring' },
  { pattern: /\bcyberpunk\s*2077\b/gi, canonical: 'Cyberpunk 2077' },
  { pattern: /\bcs\s*2\b/gi, canonical: 'CS2' },
  { pattern: /\bcsgo\b/gi, canonical: 'CS:GO' },
  { pattern: /\bfifa\s*(\d{2,4})?\b/gi, canonical: (_, n) => (n ? `FIFA ${n}` : 'FIFA') },
  { pattern: /\bea\s*fc\s*(\d{2,4})?\b/gi, canonical: (_, n) => (n ? `EA FC ${n}` : 'EA FC') },
  { pattern: /\byoutube\b/gi, canonical: 'YouTube' },
  { pattern: /\btwitch\b/gi, canonical: 'Twitch' },
  { pattern: /\btiktok\b/gi, canonical: 'TikTok' },
  { pattern: /\bchatgpt\b/gi, canonical: 'ChatGPT' },
  { pattern: /\bgemini\b/gi, canonical: 'Gemini' },
  { pattern: /\bopenai\b/gi, canonical: 'OpenAI' },
  { pattern: /\biphone\s*(\d{1,2})?\b/gi, canonical: (_, n) => (n ? `iPhone ${n}` : 'iPhone') },
  { pattern: /\bbrasil\b/gi, canonical: 'Brasil' },
];

function normalizeProperNounsInText(text: string): string {
  let out = text;
  for (const rule of KNOWN_PROPER_ENTITY_RULES) {
    out = out.replace(rule.pattern, rule.canonical as string);
  }
  return out;
}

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
      if (keepAcronyms.has(upper) || (/^[A-Z]{2,4}\d*$/.test(word) && word.length <= 4 && !/^(ESSA|MAIS|PARA|COM)$/.test(upper))) {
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

  const tokens = text.split(' ').filter((tok) => {
    if (!tok) return false;
    if (/^\d{3,}$/.test(tok)) return false;
    if (/^(?:youtube|media|download|video|vídeo|projeto|corte|clip)$/i.test(tok)) return false;
    const hasDigit = /\d/.test(tok);
    const hasUpper = /[A-Z]/.test(tok);
    const hasLower = /[a-z]/.test(tok);
    if (hasDigit && (hasUpper || hasLower) && tok.length >= 4 && !/^\d+[pk]$/i.test(tok) && !/^[A-Z]+\d+$/.test(tok)) {
      return false;
    }
    if (hasUpper && hasLower && tok.length >= 9 && /[A-Z].*[A-Z]/.test(tok) && !/[áéíóúâêôãõç]/i.test(tok)) {
      return false;
    }
    return true;
  });

  text = normalizeProperNounsInText(formatNaturalSlugCase(tokens.join(' ').replace(/\s+/g, ' ').trim()));
  if (text.length < 3) return '';
  if (GENERIC_PLACEHOLDER_WORDS.has(text.toLowerCase()) || /^momento\s+do\s+v[ií]deo$/i.test(text)) {
    return '';
  }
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
  const seen = new Set<string>();
  const pushEntity = (raw: string) => {
    const candidate = normalizeProperNounsInText(raw.trim());
    const lower = candidate.toLowerCase();
    if (candidate.length < 2 || STOPWORDS.has(lower) || GENERIC_PLACEHOLDER_WORDS.has(lower)) return;
    if (/^(Então|Mas|Quando|Como|Porque|Olha|Cara|Mano|Hoje|Agora|Aqui|Isso|Esse|Essa|Depois|Antes|Nunca|Sempre|Todo|Toda|Você|Vocês|Ninguém|Alguém|Nenhum|Nenhuma)$/i.test(candidate)) {
      return;
    }
    if (!seen.has(lower)) {
      seen.add(lower);
      entities.push(candidate);
    }
  };

  // 1. Detect known games, platforms, tech brands & numbered franchises even in all-lowercase ASR text
  for (const rule of KNOWN_PROPER_ENTITY_RULES) {
    const cloned = new RegExp(rule.pattern.source, rule.pattern.flags);
    let m: RegExpExecArray | null;
    while ((m = cloned.exec(text)) !== null) {
      pushEntity(m[0]);
    }
  }

  // 2. Detect `<noun> <version/number>` patterns (e.g., "gta 6", "iphone 16", "resident evil 4")
  const versionedRegex = /\b([a-zA-ZÁÉÍÓÚÂÊÔÃÕÇáéíóúâêôãõç]{2,14}\s+(?:\d{1,4}|II|III|IV|VI|VII))\b/gi;
  let vm: RegExpExecArray | null;
  while ((vm = versionedRegex.exec(text)) !== null) {
    const raw = vm[1].trim();
    const firstWord = raw.split(/\s+/)[0].toLowerCase();
    if (!STOPWORDS.has(firstWord) && !/^(em|de|do|da|os|as|uns|umas|por|com|dia|dias|anos|vezes|horas|minutos|segundos|reais|porcento)$/i.test(firstWord)) {
      pushEntity(raw);
    }
  }

  // 3. Multi-word capitalized phrases (e.g., "Brino", "Amazônia")
  const capRegex = /\b([A-ZÁÉÍÓÚÂÊÔÃÕÇ][a-zA-ZÁÉÍÓÚÂÊÔÃÕÇáéíóúâêôãõç0-9]{1,}(?:\s+(?:[A-ZÁÉÍÓÚÂÊÔÃÕÇ0-9][a-zA-ZÁÉÍÓÚÂÊÔÃÕÇáéíóúâêôãõç0-9]*|da|de|do|dos|das)){0,2})\b/g;
  let cm: RegExpExecArray | null;
  while ((cm = capRegex.exec(text)) !== null) {
    pushEntity(cm[1]);
  }

  return entities.slice(0, 8);
}

function detectEmotions(text: string, clip?: Partial<Clip>): string[] {
  const lower = text.toLowerCase();
  const emotions: string[] = [];
  const push = (label: string) => {
    if (!emotions.includes(label)) emotions.push(label);
  };

  if (/(!{1,}|choque|meu deus|caraca|mentira|imposs[ií]vel|n[aã]o acredito|inacredit[aá]vel|absurdo|bizarro|inesperad|ningu[eé]m.*salvo|nem\s+mesmo)/i.test(lower)) {
    push('Surpresa');
  }
  if (/(haha|kkkk|rsrs|engra[çc]ado|rindo|rir|piada|com[eé]dia|zoando|perdi tudo|humor)/i.test(lower) || clip?.longVideo?.category === 'funny') {
    push('Humor');
  }
  if (/(\?|ser[aá]|por que|como assim|explica|curioso|segredo|mist[eé]rio|coincid[eê]ncia)/i.test(lower)) {
    push('Curiosidade');
  }
  if (/(discordo|pol[eê]mica|absurdo|errado|culpa|briga|treta|verdade|pol[ií]tica|debate|nenhum\s+\w+\s+est[aá]\s+salvo|risco|amea[çc]a)/i.test(lower) || clip?.longVideo?.category === 'controversial') {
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

function splitLongUnpunctuatedChunk(chunk: string): string[] {
  const trimmed = chunk.replace(/\s+/g, ' ').trim();
  if (trimmed.length <= 110) return [trimmed];

  // Split long ASR run-ons on pause punctuation or natural Brazilian Portuguese conjunctions
  const subParts = trimmed
    .split(/;\s+|:\s+|\s+—\s+|\s+-\s+|\s+(?=(?:mas|porque|ent[aã]o|e a[ií]|s[oó] que|por isso|enquanto|j[aá] que)\b)/i)
    .map((p) => p.trim())
    .filter((p) => p.length >= 10);

  const flattened: string[] = [];
  for (const part of subParts.length ? subParts : [trimmed]) {
    if (part.length <= 120) {
      flattened.push(part);
      continue;
    }
    // Further split on comma boundaries only when chunks are overly long
    const commaChunks = part.split(/,\s+/).map((s) => s.trim()).filter(Boolean);
    let acc = '';
    for (const piece of commaChunks) {
      const combined = acc ? `${acc}, ${piece}` : piece;
      if (combined.length > 105 && acc.length >= 18) {
        flattened.push(acc);
        acc = piece;
      } else {
        acc = combined;
      }
    }
    if (acc.length >= 10) flattened.push(acc);
  }
  return flattened.length ? flattened : [trimmed];
}

function stripLeadingFillers(text: string): string {
  return text
    .replace(/^(?:ent[aã]o|a[ií]|olha\s*s[oó]?|cara|mano|gente|pessoal|bom|bem|tipo|assim|[eé]\s+que|sabe|n[eé]|v[eé]i|vei|na\s+verdade|basicamente)\s*[,:\-—]?\s+/i, '')
    .replace(/^[,;:\-—\s]+/, '')
    .trim();
}

function extractMemorableQuotes(segments: TranscriptSegment[]): string[] {
  if (!segments.length) return [];
  const fullText = segments.map((s) => s.text.trim()).filter(Boolean).join(' ');
  const rawSentences = fullText
    .split(/(?<=[.!?])\s+|\n+/)
    .flatMap((chunk) => splitLongUnpunctuatedChunk(chunk))
    .map((s) => normalizeProperNounsInText(s.replace(/\s+/g, ' ').trim()))
    .filter((s) => s.length >= 10 && s.length <= 135);

  const pool =
    rawSentences.length > 0
      ? rawSentences
      : segments
          .flatMap((s) => splitLongUnpunctuatedChunk(s.text.trim()))
          .map((s) => normalizeProperNounsInText(s))
          .filter((s) => s.length >= 10);

  const scored = pool
    .map((sentence) => {
      const cleaned = stripLeadingFillers(sentence);
      const target = cleaned.length >= 10 ? cleaned : sentence;
      let weight = 0;
      if (/[!?]/.test(target)) weight += 3;
      if (/\b(nenhum|nenhuma|ningu[eé]m|nunca|jamais|incluindo|nem\s+mesmo|at[eé]\s+[oa]|salvo|risco|perigo|segredo|verdade|mentira|imposs[ií]vel|absurdo|inacredit[aá]vel|problema|erro|mudou|acabou|cancelad|adiad|lan[cç]amento|jog[aá]vel|pre[çc]o|dinheiro)\b/i.test(target)) {
        weight += 4;
      }
      if (extractEntitiesFromText(target).length > 0 || /\b\d+\b/.test(target)) {
        weight += 3;
      }
      const words = target.split(/\s+/).length;
      if (words >= 4 && words <= 15) weight += 2;
      if (/^(fala\s+galera|e\s+a[ií]\s+pessoal|sejam\s+bem[\s-]vindos|deixa\s+o\s+like|se\s+inscreve)/i.test(target)) {
        weight -= 6;
      }
      return { sentence: target, weight };
    })
    .sort((a, b) => b.weight - a.weight);

  const unique: string[] = [];
  for (const item of scored) {
    const clean = item.sentence.replace(/^[,;:\-—\s]+/, '').trim();
    if (clean.length < 10) continue;
    if (unique.some((existing) => jaccardSimilarity(existing, clean) > 0.65)) continue;
    unique.push(clean);
    if (unique.length >= 4) break;
  }
  return unique;
}

function isBoilerplateReason(text: string): boolean {
  return (
    !text.trim() ||
    /^(?:Selecionado automaticamente|Estimativa\s+\d+\/100|Classificado como|Arquivo sem faixa de áudio|Edição automática aplicada)/i.test(text.trim()) ||
    GENERIC_CLICKBAIT_PATTERNS.some((re) => re.test(text))
  );
}

function buildVisualAndClipSignals(clip: Clip, media?: MediaFile | null, project?: Project | null): {
  signals: string[];
  visualSummary: string;
  descriptiveHints: string[];
} {
  const signals: string[] = [];
  const descriptiveHints: string[] = [];

  const cleanReason = (clip.reason || '')
    .replace(/\(worker Whisper indisponível no ambiente atual\)\.?/gi, '')
    .replace(/Selecionado automaticamente por\s*/gi, '')
    .trim();
  if (cleanReason) {
    signals.push(cleanReason.slice(0, 120));
    if (!isBoilerplateReason(clip.reason || '')) {
      descriptiveHints.push(cleanReason.slice(0, 120));
    }
  }

  if (clip.longVideo?.contentType) {
    signals.push(`Formato detectado: ${clip.longVideo.contentType}`);
  }
  if (clip.longVideo?.category) {
    signals.push(`Categoria: ${clip.longVideo.category}`);
  }
  if (clip.longVideo?.summary && !isBoilerplateReason(clip.longVideo.summary)) {
    signals.push(`Resumo: ${clip.longVideo.summary.slice(0, 140)}`);
    descriptiveHints.push(clip.longVideo.summary.slice(0, 140));
  }
  if (clip.gaming?.description && !isBoilerplateReason(clip.gaming.description)) {
    descriptiveHints.push(clip.gaming.description.slice(0, 140));
  }
  if (clip.smartLayout?.contentType) {
    signals.push(`Enquadramento visual: ${clip.smartLayout.contentType}`);
  }
  if (clip.smartLayout?.intervals?.length) {
    const layoutReason = clip.smartLayout.intervals[0]?.reason;
    if (layoutReason && !isBoilerplateReason(layoutReason)) {
      signals.push(`Cena visual: ${layoutReason.slice(0, 120)}`);
    }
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

  return { signals, visualSummary, descriptiveHints };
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

  const { signals: clipSignals, visualSummary, descriptiveHints } = buildVisualAndClipSignals(clip, media, project);

  const projectLabel = cleanMediaOrProjectLabel(project?.name);
  const mediaLabel = cleanMediaOrProjectLabel(media?.originalFilename);
  const safeExistingTitle =
    clip.title &&
    !/^(corte|clip|destaque|momento|vídeo falado)/i.test(clip.title.trim()) &&
    !GENERIC_CLICKBAIT_PATTERNS.some((re) => re.test(clip.title))
      ? clip.title
      : '';

  const metadataSeed = [
    projectLabel,
    mediaLabel,
    safeExistingTitle,
    ...descriptiveHints,
    ...(clip.longVideo?.keywords ?? []),
  ]
    .filter(Boolean)
    .join(' ');

  const detectedEntities = [
    ...extractEntitiesFromText(clipText),
    ...extractEntitiesFromText(beforeExcerpt),
    ...extractEntitiesFromText(afterExcerpt),
    ...extractEntitiesFromText(metadataSeed),
  ]
    .filter((entity, idx, arr) => {
      const lower = entity.toLowerCase();
      return arr.findIndex((item) => item.toLowerCase() === lower) === idx;
    })
    .slice(0, 6);

  const keywordCounts = new Map<string, number>();
  for (const word of normalizeWords(`${clipText} ${beforeExcerpt} ${afterExcerpt} ${metadataSeed}`)) {
    keywordCounts.set(word, (keywordCounts.get(word) ?? 0) + 1);
  }
  const topKeywords = [...keywordCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([w]) => w);

  const memorableQuotes = extractMemorableQuotes(clipSegments);
  const emotions = detectEmotions(`${beforeExcerpt} ${clipText} ${afterExcerpt} ${descriptiveHints.join(' ')}`, clip);

  const primaryEntity = detectedEntities[0] || '';
  const fallbackTopicLabel =
    projectLabel && !/^projeto\s*\d*$/i.test(projectLabel)
      ? projectLabel
      : mediaLabel || (topKeywords[0] ? capitalizeFirst(topKeywords[0]) : '');

  const mainSubject = hasTranscript
    ? primaryEntity
      ? `${primaryEntity}${topKeywords[0] && primaryEntity.toLowerCase() !== topKeywords[0] ? ` e ${topKeywords[0]}` : ''}`
      : memorableQuotes[0]
        ? compactPhrase(memorableQuotes[0], 56)
        : topKeywords.slice(0, 2).join(' e ') || fallbackTopicLabel || 'Fala principal do clipe'
    : primaryEntity || fallbackTopicLabel || (descriptiveHints[0] ? compactPhrase(descriptiveHints[0], 52) : 'Cena audiovisual do clipe');

  const keyEvent = hasTranscript
    ? memorableQuotes[0] || normalizeProperNounsInText(clipText.slice(0, 110))
    : descriptiveHints[0]
      ? descriptiveHints[0]
      : fallbackTopicLabel
        ? `${fallbackTopicLabel} (${formatTimecode(clip.startTime)}–${formatTimecode(clip.endTime)})`
        : clipSignals[0] || `Trecho de ${formatTimecode(clip.startTime)} a ${formatTimecode(clip.endTime)}`;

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
  let relevance = 12 + relevanceRatio * 14 + Math.min(6, entityMatchCount * 4);
  if (matchedWords >= 2) relevance += 2;
  if (GENERIC_CLICKBAIT_PATTERNS.some((re) => re.test(cleanTitle))) {
    relevance = Math.min(relevance, 8);
  }
  relevance = clamp(relevance, 6, 30);

  // 2. Curiosity potential (0..25)
  let curiosity = 12;
  if (/\?/.test(cleanTitle)) curiosity += 4;
  if (/\b(por que|como|o que|quando|nenhum|ningu[eé]m|nunca|nem\s+mesmo|at[eé]|salvo|risco|segredo|verdade|revel|aconteceu|motivo)\b/i.test(cleanTitle)) {
    curiosity += 6;
  }
  if (candidate.style === 'direct' || candidate.style === 'curiosity' || candidate.style === 'surprise') {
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
  const targetMax = mode === 'shorter' ? 46 : 66;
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
  if (/[!?—]/.test(cleanTitle)) engagement += 1.5;
  if (entityMatchCount > 0 || matchedWords >= 2) {
    engagement += 1.5;
  }
  if (cleanTitle.split(/\s+/).length >= 4 && cleanTitle.split(/\s+/).length <= 11) {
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
  if (curiosity >= 20) strengths.push('gancho claro e específico');
  if (clarity >= 17) strengths.push('leitura rápida e direta');
  if (originality >= 12) strengths.push('estrutura original entre as opções');
  const rationale =
    candidate.rationale?.trim() ||
    (strengths.length > 0
      ? `Estilo ${TITLE_STYLE_LABELS[candidate.style]} com ${strengths.slice(0, 2).join(' e ')}.`
      : `Equilíbrio de clareza e fidelidade no estilo ${TITLE_STYLE_LABELS[candidate.style]}.`);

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

function lowerFirstPreservingAcronyms(text: string): string {
  const clean = text.trim();
  if (!clean) return '';
  const firstWord = clean.split(/\s+/)[0] || '';
  if (/^[A-Z0-9]{2,}$/.test(firstWord.replace(/[^A-Za-z0-9]/g, ''))) {
    return clean;
  }
  return `${clean.charAt(0).toLowerCase()}${clean.slice(1)}`;
}

function extractTopicNoun(analysis: TitleContentAnalysis): string {
  for (const ent of analysis.detectedEntities) {
    if (ent && !GENERIC_PLACEHOLDER_WORDS.has(ent.toLowerCase())) {
      return ent;
    }
  }
  const subjectWords = normalizeWords(analysis.mainSubject).filter(
    (w) => !GENERIC_PLACEHOLDER_WORDS.has(w.toLowerCase())
  );
  if (subjectWords.length > 0) {
    return capitalizeFirst(subjectWords[0]);
  }
  return '';
}

function formatShortMode(text: string, mode: TitleToneMode): string {
  const cleaned = stripExcessiveEmojis(normalizeProperNounsInText(text)).replace(/\s+/g, ' ').trim();
  if (mode === 'shorter') {
    return compactPhrase(cleaned, 46);
  }
  return compactPhrase(cleaned, 72);
}

function buildEditorialHeadlineFromQuote(rawQuote: string): {
  headline: string;
  mainClause: string;
  includedEntity?: string;
} {
  const clean = normalizeProperNounsInText(stripLeadingFillers(rawQuote.replace(/[.!?]+$/, '').trim()));
  // Pattern: "nenhum jogo está salvo, incluindo o GTA 6" -> "Nenhum jogo está salvo — nem mesmo o GTA 6"
  const includingMatch = clean.match(/^(.+?)(?:,\s*|\s+)incluindo\s+((?:o|a|os|as)\s+)?(.+)$/i);
  if (includingMatch) {
    const mainClause = capitalizeFirst(includingMatch[1].replace(/[,:;]+$/, '').trim());
    const article = (includingMatch[2] || '').toLowerCase();
    const includedTarget = normalizeProperNounsInText(includingMatch[3].trim());
    return {
      headline: `${mainClause} — nem mesmo ${article}${includedTarget}`.replace(/\s+/g, ' ').trim(),
      mainClause,
      includedEntity: `${article}${includedTarget}`.trim(),
    };
  }
  return {
    headline: capitalizeFirst(clean),
    mainClause: capitalizeFirst(clean),
  };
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
    const quote1Info = quote1 ? buildEditorialHeadlineFromQuote(quote1) : null;
    const quote2Info = quote2 ? buildEditorialHeadlineFromQuote(quote2) : null;
    const hasFunny = analysis.emotions.some((e) => e.toLowerCase().includes('humor'));
    const hasControversial = analysis.emotions.some((e) => e.toLowerCase().includes('polêmica'));
    const isGameplay = clipSignals.some((s) => /gameplay/i.test(s));
    const isReact = clipSignals.some((s) => /react/i.test(s));

    const alt = attemptSeed % 3;
    const candidates: RawTitleCandidate[] = [];
    const maxLen = mode === 'shorter' ? 44 : 68;

    if (analysis.hasTranscript && quote1Info && quote1Info.headline.length >= 10) {
      const subjectRef = entity || topic;
      const crispHeadline = compactPhrase(quote1Info.headline, maxLen);
      const shortClause = compactPhrase(quote1Info.mainClause, mode === 'shorter' ? 32 : 44);
      const shortQuote2 = quote2Info ? compactPhrase(quote2Info.headline, mode === 'shorter' ? 34 : 48) : '';
      const entityAlreadyInHeadline = Boolean(
        subjectRef && crispHeadline.toLowerCase().includes(subjectRef.toLowerCase())
      );

      candidates.push({
        style: 'direct',
        title:
          alt === 1 && subjectRef && !entityAlreadyInHeadline && mode !== 'shorter'
            ? `${subjectRef}: ${lowerFirstPreservingAcronyms(shortClause)}`
            : crispHeadline,
        rationale: 'Transforma a afirmação principal falada no clipe em manchete direta.',
      });

      if (quote1Info.includedEntity && subjectRef) {
        const cleanTarget = quote1Info.includedEntity;
        candidates.push({
          style: 'curiosity',
          title:
            mode === 'shorter'
              ? `Por que nem ${cleanTarget} escapa?`
              : `Por que ${lowerFirstPreservingAcronyms(shortClause)} (nem ${cleanTarget})?`,
          rationale: 'Converte a tese real do corte em pergunta específica.',
        });
        candidates.push({
          style: 'surprise',
          title:
            mode === 'shorter'
              ? `Nem ${cleanTarget} está salvo?`
              : `Até ${cleanTarget} entrou nessa: ${lowerFirstPreservingAcronyms(shortClause)}`,
          rationale: 'Destaca o exemplo mais concreto citado na fala.',
        });
      } else {
        candidates.push({
          style: 'curiosity',
          title:
            /\?$/.test(quote1.trim())
              ? crispHeadline
              : mode === 'shorter'
                ? subjectRef
                  ? `Por que ${subjectRef} virou alerta?`
                  : `Por que isso acontece?`
                : subjectRef && !entityAlreadyInHeadline
                  ? `O que ${subjectRef} revela: ${lowerFirstPreservingAcronyms(shortClause)}`
                  : `Por que ${lowerFirstPreservingAcronyms(shortClause)}?`,
          rationale: analysis.usedBeforeAfterContext
            ? 'Conecta o contexto falado antes/depois à tese central do clipe.'
            : 'Transforma a fala principal em pergunta específica.',
        });

        candidates.push({
          style: 'surprise',
          title:
            shortQuote2.length >= 14
              ? shortQuote2
              : subjectRef && !entityAlreadyInHeadline
                ? `${subjectRef}: ${shortClause}`
                : crispHeadline,
          rationale: 'Evidencia a virada ou afirmação mais marcante da fala.',
        });
      }

      candidates.push({
        style: 'reaction',
        title:
          mode === 'shorter'
            ? subjectRef
              ? `Real sobre ${subjectRef}`
              : shortClause
            : subjectRef && !entityAlreadyInHeadline
              ? `A visão sobre ${subjectRef}: "${compactPhrase(shortClause, 34)}"`
              : `Sem filtro: "${compactPhrase(shortClause, 44)}"`,
        rationale: 'Destaca a fala exata com maior impacto no trecho.',
      });

      candidates.push({
        style: 'humor',
        title:
          hasFunny
            ? `${compactPhrase(shortClause, mode === 'shorter' ? 38 : 54)} 😂`
            : quote1Info.includedEntity
              ? `Se nem ${quote1Info.includedEntity} escapa, imagina o resto`
              : shortQuote2.length >= 14
                ? `${shortQuote2}`
                : `Sincericídio: ${lowerFirstPreservingAcronyms(shortClause)}`,
        rationale: 'Adapta a frase real do clipe para um tom mais leve ou irônico.',
      });

      candidates.push({
        style: 'controversial',
        title:
          hasControversial || quote1Info.includedEntity
            ? mode === 'shorter'
              ? subjectRef
                ? `Concorda sobre ${subjectRef}?`
                : `${compactPhrase(shortClause, 34)}?`
              : `${compactPhrase(shortClause, 42)} — exagero ou fato?`
            : subjectRef
              ? `Você concorda com essa visão sobre ${subjectRef}?`
              : `${compactPhrase(shortClause, 42)} — concorda?`,
        rationale: 'Provoca debate direto sobre a opinião expressa no trecho.',
      });

      candidates.push({
        style: 'storytelling',
        title:
          shortQuote2.length >= 14 && jaccardSimilarity(shortQuote2, crispHeadline) < 0.55
            ? `${compactPhrase(shortClause, 30)} → ${lowerFirstPreservingAcronyms(compactPhrase(shortQuote2, 30))}`
            : analysis.contextBefore && subjectRef
              ? `Antes de citar ${subjectRef}: ${lowerFirstPreservingAcronyms(shortClause)}`
              : secondaryEntity && subjectRef
                ? `De ${secondaryEntity} até ${subjectRef}: ${lowerFirstPreservingAcronyms(shortClause)}`
                : `${crispHeadline}`,
        rationale: 'Costura duas falas reais ou o contexto imediato do trecho.',
      });
    } else {
      // No transcript (silent/visual or offline without ASR) — use real metadata/visual hints ONLY, never "dentro de Momento"
      const subjectLabel = cleanMediaOrProjectLabel(analysis.mainSubject) || topic;
      const hasRealSubject =
        Boolean(subjectLabel) &&
        !GENERIC_PLACEHOLDER_WORDS.has(subjectLabel.toLowerCase()) &&
        !/^(cena audiovisual|fala principal)/i.test(subjectLabel);

      if (hasRealSubject) {
        const shortSubject = compactPhrase(subjectLabel, mode === 'shorter' ? 24 : 36);
        const actionNoun = isGameplay ? 'jogada' : isReact ? 'reação' : 'cena';

        candidates.push({
          style: 'direct',
          title:
            mode === 'shorter'
              ? `${shortSubject}: ${actionNoun}`
              : alt === 0
                ? `${shortSubject} em foco nesta ${actionNoun}`
                : `${capitalizeFirst(actionNoun)} de ${shortSubject}`,
          rationale: 'Identifica diretamente o tema e tipo da cena.',
        });
        candidates.push({
          style: 'curiosity',
          title:
            mode === 'shorter'
              ? `O detalhe em ${shortSubject}`
              : `O detalhe sobre ${shortSubject} que define a cena`,
          rationale: 'Destaca o ponto central visível do conteúdo.',
        });
        candidates.push({
          style: 'surprise',
          title:
            mode === 'shorter'
              ? `Virada em ${shortSubject}`
              : `A virada inesperada envolvendo ${shortSubject}`,
          rationale: 'Enfatiza mudança abrupta na dinâmica da cena.',
        });
        candidates.push({
          style: 'reaction',
          title:
            mode === 'shorter'
              ? `Tensão em ${shortSubject}`
              : isReact
                ? `A reação imediata assistindo a ${shortSubject}`
                : `O ponto mais intenso de ${shortSubject}`,
          rationale: 'Foca no pico de atenção registrado na cena.',
        });
        candidates.push({
          style: 'storytelling',
          title:
            mode === 'shorter'
              ? `Como ${shortSubject} mudou`
              : `Como a cena de ${shortSubject} tomou outro rumo`,
          rationale: 'Resume a progressão visual do corte.',
        });
        candidates.push({
          style: 'controversial',
          title:
            mode === 'shorter'
              ? `O que acha de ${shortSubject}?`
              : `Valeu a pena essa decisão em ${shortSubject}?`,
          rationale: 'Convida opinião sobre o tema real da mídia.',
        });
      } else {
        // Truly zero transcript and zero title/project metadata
        candidates.push(
          {
            style: 'direct',
            title: isGameplay ? 'Lance decisivo da partida' : 'Virada visual da cena',
            rationale: 'Descreve o pico audiovisual sem inventar fatos.',
          },
          {
            style: 'curiosity',
            title: 'O detalhe visual que muda o ritmo da cena',
            rationale: 'Foca na mudança detectada no corte.',
          },
          {
            style: 'surprise',
            title: 'A quebra de ritmo que redefine a sequência',
            rationale: 'Sinaliza a variação brusca de áudio/movimento.',
          },
          {
            style: 'reaction',
            title: 'Pico de energia no enquadramento principal',
            rationale: 'Destaca o instante de maior atividade do vídeo.',
          },
          {
            style: 'storytelling',
            title: 'Da calma ao ponto alto em poucos instantes',
            rationale: 'Resume a curva de energia do corte.',
          },
          {
            style: 'controversial',
            title: 'Foi acerto ou risco desnecessário nessa jogada?',
            rationale: 'Estimula comentários sobre a decisão mostrada.',
          }
        );
      }
    }

    return candidates.map((c) => ({
      ...c,
      title: formatShortMode(c.title, mode),
    }));
  },
};

function buildPromptForLlm(input: TitleProviderInput, hasMultimodalMedia: boolean): string {
  const modeGuidance: Record<TitleToneMode, string> = {
    balanced: 'Equilíbrio natural entre curiosidade, clareza e impacto editorial (30 a 64 caracteres).',
    shorter: 'MÁXIMO DE 42 CARACTERES por título. Seja ultra conciso e direto.',
    creative: 'Priorize ângulos originais, contraste forte e ganchos criativos específicos.',
    direct: 'Priorize títulos claros, objetivos e jornalísticos explicando exatamente a tese ou fato do clipe.',
  };

  return [
    'Você é um editor-chefe de vídeos curtos (Shorts/Reels/TikTok) em português do Brasil.',
    hasMultimodalMedia
      ? 'PASSO 1 — Veja os quadros/áudio reais do clipe anexados (incluindo textos na tela, notícias, jogos e falas) junto com os metadados abaixo.'
      : 'PASSO 1 — Analise cuidadosamente a transcrição real e o contexto do clipe abaixo antes de criar títulos.',
    'PASSO 2 — Crie 7 títulos ALTAMENTE ESPECÍFICOS ao assunto exato deste corte, variando entre os estilos: direct, curiosity, surprise, reaction, controversial, humor, storytelling.',
    '',
    'EXEMPLO DE QUALIDADE ESPERADA:',
    '- Se o corte fala que "nenhum jogo está salvo, incluindo o GTA 6":',
    '  BOM: "Nenhum jogo está salvo — nem mesmo o GTA 6", "Por que até o GTA 6 corre risco agora?", "Nem o GTA 6 escapou dessa análise"',
    '  PROIBIDO: "Em poucos segundos, o rumo mudou dentro de Momento", "Momento chave", "Ninguém esperava isso", "Saiu do roteiro".',
    '',
    'REGRAS OBRIGATÓRIAS:',
    '- Todo título DEVE citar a tese, fato, frase, jogo, pessoa ou manchete REAL deste corte.',
    '- NUNCA use palavras genéricas vazias como "Momento", "Momento chave", "Trecho de destaque", "Em poucos segundos o rumo mudou", "Você não vai acreditar", "Ninguém esperava por isso", "Sai totalmente do roteiro", "Divide opiniões".',
    '- NUNCA invente nomes, jogos ou eventos que não estejam nos dados ou na mídia anexada.',
    '- Não repita a mesma abertura entre as sugestões.',
    '- Use no máximo 1 emoji (apenas se combinar com o estilo, preferencialmente nenhum em estilo direct).',
    `- Modo (${input.mode}): ${modeGuidance[input.mode]}`,
    '',
    `Assunto principal: ${input.analysis.mainSubject}`,
    `Acontecimento/Fala chave: ${input.analysis.keyEvent}`,
    `Emoções identificadas: ${input.analysis.emotions.join(', ')}`,
    `Entidades/Jogos/Pessoas detectados: ${input.analysis.detectedEntities.join(', ') || 'identificar na mídia/fala'}`,
    `Sinais/Enquadramento: ${input.clipSignals.join(' | ') || input.analysis.visualSummary || 'dinâmica do clipe'}`,
    input.beforeExcerpt ? `Contexto segundos ANTES do corte: "${input.beforeExcerpt}"` : '',
    input.timestampedTranscript
      ? `Transcrição do corte:\n${input.timestampedTranscript.slice(0, 1800)}`
      : 'Transcrição em texto indisponível — extraia o assunto real diretamente do áudio e das imagens anexadas.',
    input.afterExcerpt ? `Contexto segundos DEPOIS do corte: "${input.afterExcerpt}"` : '',
  ]
    .filter(Boolean)
    .join('\n');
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

let cachedGeminiClient: GoogleGenAI | null = null;
let cachedGeminiApiKey: string | undefined;

function getGeminiTitleClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!cachedGeminiClient || cachedGeminiApiKey !== apiKey) {
    cachedGeminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedGeminiApiKey = apiKey;
  }
  return cachedGeminiClient;
}

async function extractClipKeyframeBase64(mediaPath: string, absSec: number): Promise<string | null> {
  return new Promise((resolve) => {
    const args = [
      '-v', 'error',
      '-ss', String(Math.max(0, Number(absSec.toFixed(2)))),
      '-i', mediaPath,
      '-frames:v', '1',
      '-vf', 'scale=640:360:force_original_aspect_ratio=decrease',
      '-f', 'image2pipe',
      '-vcodec', 'mjpeg',
      '-q:v', '5',
      'pipe:1',
    ];
    const proc = spawn(FFMPEG_PATH, args, { stdio: ['ignore', 'pipe', 'ignore'] });
    const chunks: Buffer[] = [];
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      resolve(null);
    }, 3500);
    proc.stdout.on('data', (c: Buffer) => chunks.push(c));
    proc.on('error', () => {
      clearTimeout(timer);
      resolve(null);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 || !chunks.length) {
        resolve(null);
        return;
      }
      resolve(Buffer.concat(chunks).toString('base64'));
    });
  });
}

async function extractCompactClipAudioBase64(
  mediaPath: string,
  clipStart: number,
  durationSec: number
): Promise<string | null> {
  const sampleDur = Math.max(2, Math.min(55, durationSec));
  const tmpMp3 = path.join(os.tmpdir(), `title-audio-${crypto.randomUUID()}.mp3`);
  return new Promise((resolve) => {
    const args = [
      '-v', 'error',
      '-ss', String(Math.max(0, Number(clipStart.toFixed(2)))),
      '-t', String(Number(sampleDur.toFixed(2))),
      '-i', mediaPath,
      '-vn',
      '-ac', '1',
      '-ar', '16000',
      '-b:a', '32k',
      '-y',
      tmpMp3,
    ];
    const proc = spawn(FFMPEG_PATH, args, { stdio: ['ignore', 'ignore', 'ignore'] });
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      void fs.promises.unlink(tmpMp3).catch(() => undefined);
      resolve(null);
    }, 5500);
    proc.on('error', () => {
      clearTimeout(timer);
      void fs.promises.unlink(tmpMp3).catch(() => undefined);
      resolve(null);
    });
    proc.on('close', async (code) => {
      clearTimeout(timer);
      try {
        if (code !== 0) {
          resolve(null);
          return;
        }
        const buf = await fs.promises.readFile(tmpMp3);
        if (!buf.length || buf.length > 2 * 1024 * 1024) {
          resolve(null);
          return;
        }
        resolve(buf.toString('base64'));
      } catch {
        resolve(null);
      } finally {
        await fs.promises.unlink(tmpMp3).catch(() => undefined);
      }
    });
  });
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
          prompt: `${buildPromptForLlm(input, false)}\n\nResponda APENAS JSON válido: {"suggestions":[{"title":"...","style":"curiosity|humor|surprise|reaction|controversial|direct|storytelling","rationale":"..."}]}`,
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
          messages: [
            {
              role: 'user',
              content: `${buildPromptForLlm(input, false)}\n\nResponda APENAS JSON válido: {"suggestions":[{"title":"...","style":"curiosity|humor|surprise|reaction|controversial|direct|storytelling","rationale":"..."}]}`,
            },
          ],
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
  label: 'Google Gemini',
  isAvailable: () => Boolean(process.env.GEMINI_API_KEY?.trim()),
  async generateCandidates(input: TitleProviderInput): Promise<RawTitleCandidate[]> {
    const ai = getGeminiTitleClient();
    if (!ai) return [];
    const model = process.env.GEMINI_TITLE_MODEL || 'gemini-4-hydrogen';

    const parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = [];
    let hasMultimodalMedia = false;

    if (input.mediaPath && fs.existsSync(input.mediaPath)) {
      const dur = Math.max(1, input.durationSec);
      const t1 = input.clipStart + Math.min(dur * 0.25, Math.max(0.4, dur - 0.5));
      const t2 = input.clipStart + Math.min(dur * 0.68, Math.max(0.8, dur - 0.2));
      const needsAudioSample =
        (!input.analysis.hasTranscript || input.timestampedTranscript.trim().length < 40) &&
        input.hasAudio !== false &&
        dur <= 120;

      const [frame1, frame2, audioB64] = await Promise.all([
        extractClipKeyframeBase64(input.mediaPath, t1),
        dur >= 2 ? extractClipKeyframeBase64(input.mediaPath, t2) : Promise.resolve(null),
        needsAudioSample
          ? extractCompactClipAudioBase64(input.mediaPath, input.clipStart, dur)
          : Promise.resolve(null),
      ]);

      if (frame1) {
        parts.push({ inlineData: { mimeType: 'image/jpeg', data: frame1 } });
        hasMultimodalMedia = true;
      }
      if (frame2) {
        parts.push({ inlineData: { mimeType: 'image/jpeg', data: frame2 } });
        hasMultimodalMedia = true;
      }
      if (audioB64) {
        parts.push({ inlineData: { mimeType: 'audio/mp3', data: audioB64 } });
        hasMultimodalMedia = true;
      }
    }

    parts.push({ text: buildPromptForLlm(input, hasMultimodalMedia) });

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 14000);
    try {
      const response = await Promise.race([
        ai.models.generateContent({
          model,
          contents: { parts },
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                suggestions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      style: { type: Type.STRING },
                      rationale: { type: Type.STRING },
                    },
                    required: ['title', 'style'],
                  },
                },
              },
              required: ['suggestions'],
            },
          },
        }),
        new Promise<never>((_, reject) => {
          controller.signal.addEventListener('abort', () =>
            reject(new Error('Gemini title generation timeout'))
          );
        }),
      ]);
      const text = (response.text ?? '').trim();
      return text ? parseLlmSuggestions(text) : [];
    } finally {
      clearTimeout(timeoutId);
    }
  },
};

export function validateAndRankTitleCandidates(params: {
  rawCandidates: RawTitleCandidate[];
  fallbackCandidates: RawTitleCandidate[];
  analysis: TitleContentAnalysis;
  mode: TitleToneMode;
  targetCount: number;
  preferPrimaryOrder?: boolean;
}): GeneratedTitleSuggestion[] {
  const { rawCandidates, fallbackCandidates, analysis, mode, targetCount, preferPrimaryOrder } = params;
  const maxAllowed = Math.max(5, Math.min(10, targetCount));

  const taggedPool = [
    ...rawCandidates.map((c) => ({ ...c, isPrimaryLlm: Boolean(preferPrimaryOrder) })),
    ...fallbackCandidates.map((c) => ({ ...c, isPrimaryLlm: false })),
  ];
  const accepted: Array<RawTitleCandidate & { isPrimaryLlm: boolean }> = [];

  for (const cand of taggedPool) {
    const clean = formatShortMode(cand.title, mode);
    if (clean.length < 10) continue;
    if (GENERIC_CLICKBAIT_PATTERNS.some((re) => re.test(clean))) continue;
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
      isPrimaryLlm: cand.isPrimaryLlm,
    });
    if (accepted.length >= maxAllowed) break;
  }

  if (accepted.length < 5) {
    for (const cand of taggedPool) {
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
        isPrimaryLlm: cand.isPrimaryLlm,
      });
      if (accepted.length >= Math.min(maxAllowed, 6)) break;
    }
  }

  const siblingTitles = accepted.map((c) => c.title);
  const scored: Array<{ item: GeneratedTitleSuggestion; isPrimaryLlm: boolean }> = accepted.map((cand) => {
    const { score, breakdown, rationale } = scoreTitleCandidate({
      candidate: cand,
      analysis,
      mode,
      siblingTitles,
    });
    return {
      isPrimaryLlm: cand.isPrimaryLlm,
      item: {
        id: `ttl-${crypto.randomUUID().slice(0, 8)}`,
        title: cand.title,
        style: cand.style,
        score,
        breakdown,
        rationale,
      },
    };
  });

  scored.sort((a, b) => {
    if (a.isPrimaryLlm !== b.isPrimaryLlm) {
      return a.isPrimaryLlm ? -1 : 1;
    }
    return b.item.score - a.item.score;
  });

  const ordered = scored.map((s) => s.item);
  if (ordered.length > 0) {
    ordered[0].recommended = true;
  }

  return ordered.slice(0, maxAllowed);
}

export function resolveTitleProviderChain(customProviders?: TitleGenerationProvider[]): TitleGenerationProvider[] {
  if (customProviders && customProviders.length > 0) {
    return customProviders;
  }
  const preferred = (process.env.TITLE_AI_PROVIDER || process.env.CONTENT_ANALYSIS_PROVIDER || '').toLowerCase();
  const llmProviders: TitleGenerationProvider[] = [
    geminiTitleProvider,
    ollamaTitleProvider,
    openAiCompatibleTitleProvider,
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
  mediaPath?: string;
  hasAudio?: boolean;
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
    mediaPath: params.mediaPath,
    hasAudio: params.hasAudio ?? params.media?.hasAudio,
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
    } catch (err) {
      if (provider.id === 'gemini') {
        console.warn(
          '[titles] Gemini title provider falhou, seguindo para fallback:',
          err instanceof Error ? err.message : err
        );
      }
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
    preferPrimaryOrder: resolvedProviderId !== groundedFallbackTitleProvider.id,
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
