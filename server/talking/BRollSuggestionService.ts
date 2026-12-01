import { execFile } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import { storage } from '../storage.ts';
import type {
  BRollSuggestionMode,
  TalkingBRollSuggestion,
  TranscriptSegment,
} from '../types.ts';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

const STOP_WORDS = new Set([
  'para', 'como', 'mais', 'muito', 'esse', 'essa', 'isso', 'este', 'esta', 'isto',
  'aqui', 'quando', 'onde', 'porque', 'entao', 'então', 'sobre', 'voce', 'você',
  'todos', 'todas', 'tudo', 'nada', 'sempre', 'nunca', 'agora', 'depois', 'antes',
  'with', 'that', 'this', 'from', 'they', 'what', 'when', 'where', 'have', 'your',
  'just', 'like', 'about', 'there', 'which', 'would', 'could', 'should', 'their',
]);

function inferTheme(text: string): TalkingBRollSuggestion['visualTheme'] {
  const lower = text.toLowerCase();
  if (/(código|ia|inteligência|sistema|software|app|dados|tecnologia|algoritmo|digital|code|tech)/.test(lower)) {
    return 'tech';
  }
  if (/(dinheiro|lucro|venda|preço|mercado|negócio|empresa|invest|receita|faturamento|money)/.test(lower)) {
    return 'finance';
  }
  if (/(viagem|lugar|país|cidade|mundo|aeroporto|hotel|estrada|travel)/.test(lower)) {
    return 'travel';
  }
  if (/(aula|estudo|aprender|livro|método|passo|dica|curso|educa|escola)/.test(lower)) {
    return 'education';
  }
  if (/(câmera|microfone|gravação|estúdio|vídeo|áudio|edição|roteiro|podcast)/.test(lower)) {
    return 'studio';
  }
  return 'abstract';
}

function themePalette(theme: TalkingBRollSuggestion['visualTheme']): {
  bg: string;
  accent: string;
  badge: string;
} {
  switch (theme) {
    case 'tech':
      return { bg: '#0F172A', accent: '#38BDF8', badge: 'TECH & IA' };
    case 'finance':
      return { bg: '#052E16', accent: '#34D399', badge: 'MERCADO & VALOR' };
    case 'travel':
      return { bg: '#1E1B4B', accent: '#A78BFA', badge: 'CONTEXTO VISUAL' };
    case 'education':
      return { bg: '#172554', accent: '#60A5FA', badge: 'PONTO-CHAVE' };
    case 'studio':
      return { bg: '#18181B', accent: '#F472B6', badge: 'PRODUÇÃO' };
    case 'abstract':
    default:
      return { bg: '#111827', accent: '#FBBF24', badge: 'ILUSTRAÇÃO' };
  }
}

function extractMainKeyword(text: string): string | null {
  const words = text
    .replace(/[.,!?;:"'()[\]—-]+/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w.toLowerCase()));
  if (!words.length) return null;
  words.sort((a, b) => b.length - a.length);
  return words[0].slice(0, 24);
}

/**
 * Generates contextual B-Roll cutaway suggestions grounded strictly in transcript segments.
 * Illustrative generated cards are transparently flagged `isIllustrative: true` and never
 * claim to depict historical events or real photographs unless uploaded by the user.
 */
export function generateBRollSuggestions(params: {
  clipStart: number;
  clipEnd: number;
  mode: BRollSuggestionMode;
  segments: TranscriptSegment[];
}): TalkingBRollSuggestion[] {
  const { clipStart, clipEnd, mode, segments } = params;
  if (mode === 'none' || mode === 'manual') return [];

  const duration = Math.max(1, clipEnd - clipStart);
  if (duration < 4.5) return [];

  const suggestions: TalkingBRollSuggestion[] = [];
  const targetCount = Math.max(1, Math.min(3, Math.floor(duration / 9)));
  const minGap = Math.max(5, duration / (targetCount + 0.5));

  for (const seg of segments) {
    if (suggestions.length >= targetCount) break;
    if (seg.end <= clipStart || seg.start >= clipEnd) continue;

    const relStart = Math.max(1.2, seg.start - clipStart);
    if (relStart > duration - 2.2) continue;
    if (suggestions.some((s) => Math.abs(s.start - relStart) < minGap)) continue;

    const keyword = extractMainKeyword(seg.text);
    if (!keyword) continue;

    const theme = inferTheme(seg.text);
    const title = keyword.charAt(0).toUpperCase() + keyword.slice(1);
    const bEnd = Math.min(duration - 0.4, Number((relStart + 2.4).toFixed(2)));
    if (bEnd - relStart < 1.2) continue;

    suggestions.push({
      id: `br-${crypto.randomUUID().slice(0, 6)}`,
      start: Number(relStart.toFixed(2)),
      end: bEnd,
      keyword,
      title,
      prompt: `Cartão visual ilustrativo sobre "${title}" (${seg.text.trim().slice(0, 65)})`,
      visualTheme: theme,
      isIllustrative: true,
      status: mode === 'auto' ? 'accepted' : 'suggested',
      assetType: 'illustrative_card',
    });
  }

  return suggestions;
}

function escapeDrawtext(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'")
    .replace(/%/g, '\\%');
}

/**
 * Ensures an illustrative cutaway MP4 card exists on disk for rendering B-Roll overlays
 * cleanly via FFmpeg when the user hasn't uploaded a custom photo/clip.
 */
export async function ensureIllustrativeBRollAsset(params: {
  projectId: string;
  suggestion: TalkingBRollSuggestion;
  width: number;
  height: number;
}): Promise<string> {
  const { projectId, suggestion, width, height } = params;
  const dur = Math.max(1.0, suggestion.end - suggestion.start);
  const relPath = path.join(
    'broll_assets',
    projectId,
    `${suggestion.id}-${width}x${height}.mp4`
  );
  const absPath = storage.getFilePath(relPath);
  if (fs.existsSync(absPath) && fs.statSync(absPath).size > 1000) {
    return absPath;
  }

  await fs.promises.mkdir(path.dirname(absPath), { recursive: true });
  const palette = themePalette(suggestion.visualTheme);
  const fontBold = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
  const fontReg = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
  const hasFont = fs.existsSync(fontBold);

  const safeTitle = escapeDrawtext(suggestion.title.toUpperCase().slice(0, 26));
  const safeBadge = escapeDrawtext(`${palette.badge} · ILUSTRATIVO`);
  const safeSub = escapeDrawtext(suggestion.keyword.slice(0, 32));

  const titleSize = Math.round(Math.min(width, height) * 0.068);
  const badgeSize = Math.round(Math.min(width, height) * 0.028);

  const filters: string[] = [
    `color=c=${palette.bg}:s=${width}x${height}:r=30:d=${dur.toFixed(2)}[bg]`,
    `[bg]drawbox=x=iw*0.08:y=ih*0.30:w=iw*0.84:h=ih*0.36:color=${palette.accent}@0.16:t=fill,` +
      `drawbox=x=iw*0.08:y=ih*0.30:w=iw*0.84:h=4:color=${palette.accent}:t=fill,` +
      `drawbox=x=iw*0.08:y=ih*0.66:w=iw*0.84:h=4:color=${palette.accent}:t=fill` +
      (hasFont
        ? `,drawtext=fontfile='${fontReg}':text='${safeBadge}':fontsize=${badgeSize}:fontcolor=${palette.accent}:x=(w-text_w)/2:y=ih*0.36` +
          `,drawtext=fontfile='${fontBold}':text='${safeTitle}':fontsize=${titleSize}:fontcolor=#F8FAFC:x=(w-text_w)/2:y=(h-text_h)/2` +
          `,drawtext=fontfile='${fontReg}':text='${safeSub}':fontsize=${Math.round(badgeSize * 1.1)}:fontcolor=#CBD5E1:x=(w-text_w)/2:y=ih*0.58`
        : '') +
      `,fade=t=in:st=0:d=0.18,fade=t=out:st=${Math.max(0.2, dur - 0.18).toFixed(2)}:d=0.18[vout]`,
  ];

  await execFileAsync(
    FFMPEG_PATH,
    [
      '-y',
      '-filter_complex',
      filters.join(';'),
      '-map',
      '[vout]',
      '-t',
      dur.toFixed(2),
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-crf',
      '23',
      '-pix_fmt',
      'yuv420p',
      absPath,
    ],
    { maxBuffer: 1024 * 1024 * 8 }
  );

  return absPath;
}
