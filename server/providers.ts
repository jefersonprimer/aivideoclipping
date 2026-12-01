import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import type { TranscriptSegment } from './types.ts';
import { Agent, fetch as undiciFetch } from 'undici';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

export class WorkerUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkerUnavailableError';
  }
}

export interface TranscriptionProvider {
  transcribe(audioPath: string, language: string, durationSec: number): Promise<TranscriptSegment[]>;
}
export interface SpeakerProvider {
  diarize(audioPath: string): Promise<Array<{ start: number; end: number; speaker: string }>>;
}
export interface ContentAnalysisProvider {
  suggestClips(segments: TranscriptSegment[], duration: number, options: { targetClips: number; minDurationSec: number; maxDurationSec: number; language: string; prompt?: string }): Promise<Array<{ start: number; end: number; title: string; reason: string; score: number }>>;
}
interface ProviderClipCandidate { start: number; end: number; title: string; reason: string; score: number }
export interface VisionProvider {
  detectFaces(frames: Array<{ t: number; filePath: string }>): Promise<Array<{ t: number; faces: Array<{ xmin: number; ymin: number; xmax: number; ymax: number; activity?: number }> }>>;
}
export interface TextToSpeechProvider {
  synthesize(text: string, outputPath: string): Promise<void>;
}

const workerUrl = process.env.AI_WORKER_URL?.replace(/\/$/, '');
// Whisper can take several minutes before returning its first response byte.
// Node's fetch uses Undici's default 300 s headers timeout unless overridden.
const workerHttpAgent = new Agent({
  connectTimeout: 3000,
  headersTimeout: 30 * 60 * 1000,
  bodyTimeout: 30 * 60 * 1000,
});
async function worker<T>(route: string, body: unknown): Promise<T> {
  if (!workerUrl) {
    throw new WorkerUnavailableError(`Worker local não configurado. Instale os extras Python e defina AI_WORKER_URL para ativar ${route}.`);
  }
  let response: Awaited<ReturnType<typeof undiciFetch>>;
  try {
    // Use the fetch implementation from the same Undici version as the Agent.
    // Node's built-in fetch may use a different Undici dispatcher protocol.
    response = await undiciFetch(`${workerUrl}${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(35 * 60 * 1000), dispatcher: workerHttpAgent });
  } catch (error) {
    const cause = error instanceof Error && 'cause' in error ? (error as Error & { cause?: unknown }).cause : undefined;
    const causeDetail = cause instanceof Error
      ? `${cause.name}: ${cause.message}${'code' in cause ? ` (code ${(cause as Error & { code?: unknown }).code})` : ''}`
      : '';
    throw new WorkerUnavailableError(`Worker de IA local indisponível em ${workerUrl}. Verifique AI_WORKER_URL e se o serviço está ativo. ${error instanceof Error ? error.message : ''}${causeDetail ? `; causa: ${causeDetail}` : ''}`);
  }
  const data = await response.json().catch(() => ({})) as T & { detail?: string };
  if (!response.ok) throw new Error(data.detail || `Worker local respondeu HTTP ${response.status}.`);
  return data;
}

function sanitizeFliteText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9.,!? ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 800) || 'AI Video Clipper demonstration audio.';
}

async function synthesizeWithFfmpegFlite(text: string, outputPath: string): Promise<void> {
  await fs.promises.mkdir(path.dirname(outputPath), { recursive: true });
  const safeText = sanitizeFliteText(text);
  await execFileAsync(
    FFMPEG_PATH,
    ['-y', '-f', 'lavfi', '-i', `flite=text='${safeText}'`, '-ar', '22050', '-ac', '1', outputPath],
    { maxBuffer: 1024 * 1024 * 10 }
  );
}

export function selectClipsFromEnergyProfile(
  rmsDbPerSecond: number[],
  durationSec: number,
  options: { targetClips: number; minDurationSec: number; maxDurationSec: number }
): ProviderClipCandidate[] {
  const safeDuration = Math.max(2, durationSec);
  const minLen = Math.max(2, Math.min(safeDuration, Math.min(options.minDurationSec, options.maxDurationSec)));
  const maxLen = Math.max(minLen, Math.min(safeDuration, options.maxDurationSec));
  const targetLen = Math.min(maxLen, Math.max(minLen, Math.round((minLen + maxLen) / 2)));

  if (safeDuration <= minLen + 1 || rmsDbPerSecond.length < 2) {
    return [
      {
        start: 0,
        end: Number(safeDuration.toFixed(2)),
        title: 'Destaque Principal (Áudio)',
        reason: 'Selecionado automaticamente por análise de energia do áudio (worker Whisper indisponível no ambiente atual).',
        score: 78,
      },
    ];
  }

  const winSec = Math.max(2, Math.min(rmsDbPerSecond.length, Math.round(targetLen)));
  const candidates: Array<{ start: number; end: number; rawScore: number }> = [];

  for (let startSec = 0; startSec <= Math.max(0, rmsDbPerSecond.length - winSec); startSec++) {
    const slice = rmsDbPerSecond.slice(startSec, startSec + winSec);
    if (!slice.length) continue;
    const meanDb = slice.reduce((acc, v) => acc + v, 0) / slice.length;
    const peakDb = Math.max(...slice);
    const variance = slice.reduce((acc, v) => acc + Math.abs(v - meanDb), 0) / slice.length;
    const rawScore = meanDb + variance * 0.6 + peakDb * 0.25;
    candidates.push({
      start: startSec,
      end: Math.min(safeDuration, startSec + winSec),
      rawScore,
    });
  }

  candidates.sort((a, b) => b.rawScore - a.rawScore);

  const chosen: Array<{ start: number; end: number; rawScore: number }> = [];
  for (const cand of candidates) {
    const overlaps = chosen.some((existing) => {
      const inter = Math.max(0, Math.min(cand.end, existing.end) - Math.max(cand.start, existing.start));
      const shortest = Math.max(1, Math.min(cand.end - cand.start, existing.end - existing.start));
      return inter / shortest > 0.35;
    });
    if (!overlaps) {
      chosen.push(cand);
      if (chosen.length >= options.targetClips) break;
    }
  }

  if (!chosen.length) {
    chosen.push({
      start: 0,
      end: Number(Math.min(safeDuration, targetLen).toFixed(2)),
      rawScore: -25,
    });
  }

  const maxRaw = Math.max(...chosen.map((c) => c.rawScore));
  const minRaw = Math.min(...chosen.map((c) => c.rawScore));
  const span = Math.max(1, maxRaw - minRaw);

  return chosen
    .sort((a, b) => a.start - b.start)
    .map((c, idx) => {
      const normalized = Math.round(72 + ((c.rawScore - minRaw) / span) * 23);
      return {
        start: Number(c.start.toFixed(2)),
        end: Number(c.end.toFixed(2)),
        title: `Destaque de Áudio ${idx + 1}`,
        reason: 'Selecionado automaticamente por picos de energia e dinâmica do áudio (worker Whisper indisponível no ambiente atual).',
        score: Math.max(55, Math.min(96, normalized)),
      };
    });
}

export const localTranscriptionProvider: TranscriptionProvider = {
  async transcribe(audioPath, language, durationSec) {
    const result = await worker<{ segments: TranscriptSegment[] }>('/transcribe', { audioPath, language, durationSec });
    return result.segments;
  },
};
export const localSpeakerProvider: SpeakerProvider = {
  async diarize(audioPath) {
    try {
      const result = await worker<{ segments: Array<{ start: number; end: number; speaker: string }> }>('/diarize', { audioPath });
      return result.segments;
    } catch (error) {
      if (error instanceof WorkerUnavailableError) {
        return [];
      }
      throw error;
    }
  },
};
export const localVisionProvider: VisionProvider = {
  async detectFaces(frames) {
    try {
      const result = await worker<{ frames: Array<{ t: number; faces: Array<{ xmin: number; ymin: number; xmax: number; ymax: number; activity?: number }> }> }>('/detect-faces', { frames });
      return result.frames;
    } catch (error) {
      if (error instanceof WorkerUnavailableError) {
        return frames.map((frame) => ({ t: frame.t, faces: [] }));
      }
      throw error;
    }
  },
};
export const localTextToSpeechProvider: TextToSpeechProvider = {
  async synthesize(text, outputPath) {
    try {
      await worker('/tts', { text, outputPath });
    } catch (error) {
      if (error instanceof WorkerUnavailableError) {
        await synthesizeWithFfmpegFlite(text, outputPath);
        return;
      }
      throw error;
    }
  },
};

export const rulesContentAnalysisProvider: ContentAnalysisProvider = {
  async suggestClips(segments, duration, options) {
    if (!segments.length) throw new Error('Não há falas transcritas para analisar momentos de corte.');
    const keywords = /\?|!|porque|como|segredo|erro|nunca|sempre|melhor|pior|incrível|importante|aprendi|história|resultado|dinheiro|problema|solução|surpreendente/i;
    const promptTokens = (options.prompt ?? '')
      .toLowerCase()
      .split(/[\s,.;:!?()]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 3);
    const minLen = Math.max(2, Math.min(options.minDurationSec, options.maxDurationSec));
    const maxLen = Math.max(minLen, options.maxDurationSec);
    const ranked = segments.map((segment, index) => {
      const text = segment.text.trim();
      const lower = text.toLowerCase();
      const words = text.split(/\s+/).length;
      const emphasis = (text.match(/[!?]/g) ?? []).length;
      const promptMatches = promptTokens.reduce(
        (acc, token) => acc + (lower.includes(token) ? 1 : 0),
        0
      );
      const score = Math.min(
        100,
        35 +
          Math.min(30, words) +
          (keywords.test(text) ? 18 : 0) +
          Math.min(12, emphasis * 6) +
          Math.min(25, promptMatches * 12)
      );
      return { index, score, promptMatches };
    }).sort((a, b) => b.score - a.score);
    const chosen: Array<{start:number;end:number;title:string;reason:string;score:number}> = [];
    for (const { index, score, promptMatches } of ranked) {
      let first = index, last = index, start = segments[index].start, end = segments[index].end;
      while (end - start < minLen && (first > 0 || last < segments.length - 1)) {
        const addPrev = first > 0 && (last >= segments.length - 1 || segments[first - 1].end - start < end - segments[last + 1].start);
        if (addPrev) { first--; start = segments[first].start; } else { last++; end = segments[last].end; }
      }
      if (end - start > maxLen) end = Math.min(duration, start + maxLen);
      start = Math.max(0, start); end = Math.min(duration, end);
      if (end - start < 2 || chosen.some(c => Math.max(0, Math.min(end,c.end)-Math.max(start,c.start)) / Math.min(end-start,c.end-c.start) > .5)) continue;
      const excerpt = segments.slice(first,last+1).map(s=>s.text).join(' ').trim();
      chosen.push({
        start:Number(start.toFixed(2)),
        end:Number(end.toFixed(2)),
        title:excerpt.split(/[.!?]/)[0].slice(0,60) || `Destaque ${chosen.length+1}`,
        reason: promptMatches > 0
          ? `Selecionado com prioridade pelo critério informado ("${options.prompt?.slice(0, 60)}") e impacto da fala.`
          : 'Selecionado por regras locais com base em palavras de impacto, perguntas e pontuação da fala. Revise o trecho antes de publicar.',
        score,
      });
      if (chosen.length >= options.targetClips) break;
    }
    return chosen;
  },
};

export const ollamaContentAnalysisProvider: ContentAnalysisProvider = {
  async suggestClips(segments, duration, options) {
    const baseUrl = (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/$/, '');
    const transcript = segments.map(s => `[${s.start.toFixed(2)}-${s.end.toFixed(2)}] ${s.text}`).join('\n');
    const promptInstruction = options.prompt?.trim()
      ? ` Priorize momentos relacionados a: "${options.prompt.trim()}".`
      : '';
    let response: Response;
    try {
      response = await fetch(`${baseUrl}/api/generate`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: process.env.OLLAMA_MODEL || 'qwen2.5:3b', stream: false, format: 'json',
          prompt: `Selecione até ${options.targetClips} bons trechos para vídeos curtos, sem sobreposição. Duração ${options.minDurationSec}-${options.maxDurationSec}s, vídeo total ${duration}s.${promptInstruction} Responda JSON {"clips":[{"start":number,"end":number,"title":string,"reason":string,"score":number}]}. Transcrição:\n${transcript}`,
        }), signal: AbortSignal.timeout(10 * 60 * 1000),
      });
    } catch {
      return rulesContentAnalysisProvider.suggestClips(segments, duration, options);
    }
    if (!response.ok) return rulesContentAnalysisProvider.suggestClips(segments, duration, options);
    try {
      const result = await response.json() as { response?: string };
      const parsed = JSON.parse(result.response || '{}') as { clips?: ProviderClipCandidate[] };
      const valid = (parsed.clips || []).filter(c => Number.isFinite(c.start) && Number.isFinite(c.end) && c.end > c.start)
        .map(c => ({ start: Math.max(0, Math.min(duration - 2, c.start)), end: Math.min(duration, c.end), title: String(c.title || 'Destaque').slice(0, 80), reason: String(c.reason || 'Trecho sugerido por análise local.'), score: Math.max(1, Math.min(100, Math.round(c.score || 70))) }))
        .filter(c => c.end - c.start >= 2).slice(0, options.targetClips);
      return valid.length ? valid : rulesContentAnalysisProvider.suggestClips(segments, duration, options);
    } catch {
      return rulesContentAnalysisProvider.suggestClips(segments, duration, options);
    }
  },
};

export const contentAnalysisProvider: ContentAnalysisProvider =
  process.env.CONTENT_ANALYSIS_PROVIDER === 'ollama' ? ollamaContentAnalysisProvider : rulesContentAnalysisProvider;

const LANGUAGE_DISPLAY_NAMES: Record<string, string> = {
  'en-US': 'English',
  'es-ES': 'Spanish',
  'pt-BR': 'Portuguese (Brazil)',
  'fr-FR': 'French',
  'de-DE': 'German',
  'it-IT': 'Italian',
};

const OFFLINE_WORD_MAPS: Record<string, Record<string, string>> = {
  'en-US': {
    o: 'the', a: 'the', os: 'the', as: 'the', um: 'a', uma: 'a', e: 'and', ou: 'or',
    de: 'of', do: 'of the', da: 'of the', em: 'in', no: 'in the', na: 'in the',
    para: 'for', por: 'by', com: 'with', sem: 'without', que: 'that', quem: 'who',
    como: 'how', quando: 'when', onde: 'where', porque: 'because', mas: 'but', se: 'if',
    não: 'not', sim: 'yes', mais: 'more', muito: 'very', todo: 'all', tudo: 'everything',
    você: 'you', eu: 'I', nós: 'we', eles: 'they', isso: 'this', aqui: 'here',
    agora: 'now', hoje: 'today', sempre: 'always', nunca: 'never', melhor: 'best',
    pior: 'worst', grande: 'great', novo: 'new', tempo: 'time', vídeo: 'video',
    cortes: 'clips', gancho: 'hook', áudio: 'audio', história: 'story', segredo: 'secret',
    erro: 'mistake', resultado: 'result', incrível: 'amazing', importante: 'important',
  },
  'es-ES': {
    o: 'el', a: 'la', os: 'los', as: 'las', um: 'un', uma: 'una', e: 'y', ou: 'o',
    de: 'de', do: 'del', da: 'de la', em: 'en', para: 'para', com: 'con', sem: 'sin',
    que: 'que', como: 'cómo', quando: 'cuando', porque: 'porque', mas: 'pero',
    não: 'no', sim: 'sí', mais: 'más', muito: 'muy', você: 'tú', nós: 'nosotros',
    agora: 'ahora', hoje: 'hoy', sempre: 'siempre', nunca: 'nunca', melhor: 'mejor',
    tempo: 'tiempo', vídeo: 'video', história: 'historia', segredo: 'secreto',
    erro: 'error', resultado: 'resultado', incrível: 'increíble', importante: 'importante',
  },
  'pt-BR': {
    the: 'o', a: 'um', an: 'um', and: 'e', or: 'ou', of: 'de', in: 'em', for: 'para',
    with: 'com', without: 'sem', that: 'que', how: 'como', when: 'quando', why: 'por que',
    but: 'mas', not: 'não', yes: 'sim', more: 'mais', very: 'muito', you: 'você',
    we: 'nós', they: 'eles', this: 'isso', now: 'agora', today: 'hoje', always: 'sempre',
    never: 'nunca', best: 'melhor', time: 'tempo', video: 'vídeo', story: 'história',
    secret: 'segredo', mistake: 'erro', result: 'resultado', amazing: 'incrível',
  },
};

function rebuildSegmentWithTranslatedText(seg: TranscriptSegment, translatedText: string): TranscriptSegment {
  const clean = translatedText.trim() || seg.text;
  const tokens = clean.split(/\s+/).filter(Boolean);
  const span = Math.max(0.05, seg.end - seg.start);
  const wordStep = span / Math.max(1, tokens.length);
  return {
    ...seg,
    text: clean,
    words: tokens.map((word, idx) => ({
      word,
      start: Number((seg.start + idx * wordStep).toFixed(3)),
      end: Number((seg.start + (idx + 1) * wordStep).toFixed(3)),
    })),
  };
}

function offlineTranslateText(text: string, targetLanguage: string): string {
  const dict = OFFLINE_WORD_MAPS[targetLanguage];
  if (!dict) return text;
  return text.replace(/\b[\p{L}\p{N}-]+\b/gu, (token) => {
    const mapped = dict[token.toLowerCase()];
    if (!mapped) return token;
    if (token[0] === token[0].toUpperCase()) {
      return mapped.charAt(0).toUpperCase() + mapped.slice(1);
    }
    return mapped;
  });
}

export async function translateTranscriptSegments(
  segments: TranscriptSegment[],
  targetLanguage: string
): Promise<TranscriptSegment[]> {
  if (!segments.length || !targetLanguage) return segments;
  const langName = LANGUAGE_DISPLAY_NAMES[targetLanguage] || targetLanguage;

  if (workerUrl) {
    try {
      const res = await worker<{ translations: string[] }>('/translate', {
        texts: segments.map((s) => s.text),
        targetLanguage,
      });
      if (Array.isArray(res.translations) && res.translations.length === segments.length) {
        return segments.map((seg, i) =>
          rebuildSegmentWithTranslatedText(seg, String(res.translations[i] || seg.text))
        );
      }
    } catch {
      // Fall through to Ollama or offline translator
    }
  }

  const ollamaUrl = (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/$/, '');
  try {
    const response = await fetch(`${ollamaUrl}/api/generate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: process.env.OLLAMA_MODEL || 'qwen2.5:3b',
        stream: false,
        format: 'json',
        prompt: `Translate each item in the JSON array to ${langName}. Preserve meaning concisely for video captions. Respond ONLY with JSON {"translations": string[]} with exact length ${segments.length}. Input: ${JSON.stringify(segments.map((s) => s.text))}`,
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (response.ok) {
      const data = (await response.json()) as { response?: string };
      const parsed = JSON.parse(data.response || '{}') as { translations?: unknown[] };
      if (Array.isArray(parsed.translations) && parsed.translations.length === segments.length) {
        return segments.map((seg, i) =>
          rebuildSegmentWithTranslatedText(seg, String(parsed.translations![i] || seg.text))
        );
      }
    }
  } catch {
    // Fall back to lightweight offline dictionary translation
  }

  return segments.map((seg) =>
    rebuildSegmentWithTranslatedText(seg, offlineTranslateText(seg.text, targetLanguage))
  );
}
