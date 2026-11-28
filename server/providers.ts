import type { TranscriptSegment } from './types.ts';
import { Agent, fetch as undiciFetch } from 'undici';

export interface TranscriptionProvider {
  transcribe(audioPath: string, language: string, durationSec: number): Promise<TranscriptSegment[]>;
}
export interface SpeakerProvider {
  diarize(audioPath: string): Promise<Array<{ start: number; end: number; speaker: string }>>;
}
export interface ContentAnalysisProvider {
  suggestClips(segments: TranscriptSegment[], duration: number, options: { targetClips: number; minDurationSec: number; maxDurationSec: number; language: string }): Promise<Array<{ start: number; end: number; title: string; reason: string; score: number }>>;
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
  headersTimeout: 30 * 60 * 1000,
  bodyTimeout: 30 * 60 * 1000,
});
async function worker<T>(route: string, body: unknown): Promise<T> {
  if (!workerUrl) throw new Error(`Worker local não configurado. Instale os extras Python e defina AI_WORKER_URL para ativar ${route}.`);
  let response: Response;
  try {
    // Use the fetch implementation from the same Undici version as the Agent.
    // Node's built-in fetch may use a different Undici dispatcher protocol.
    response = await undiciFetch(`${workerUrl}${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(35 * 60 * 1000), dispatcher: workerHttpAgent });
  } catch (error) {
    const cause = error instanceof Error && 'cause' in error ? (error as Error & { cause?: unknown }).cause : undefined;
    const causeDetail = cause instanceof Error
      ? `${cause.name}: ${cause.message}${'code' in cause ? ` (code ${(cause as Error & { code?: unknown }).code})` : ''}`
      : '';
    throw new Error(`Worker de IA local indisponível em ${workerUrl}. Verifique AI_WORKER_URL e se o serviço está ativo. ${error instanceof Error ? error.message : ''}${causeDetail ? `; causa: ${causeDetail}` : ''}`);
  }
  const data = await response.json().catch(() => ({})) as T & { detail?: string };
  if (!response.ok) throw new Error(data.detail || `Worker local respondeu HTTP ${response.status}.`);
  return data;
}

export const localTranscriptionProvider: TranscriptionProvider = {
  async transcribe(audioPath, language, durationSec) {
    const result = await worker<{ segments: TranscriptSegment[] }>('/transcribe', { audioPath, language, durationSec });
    return result.segments;
  },
};
export const localSpeakerProvider: SpeakerProvider = {
  async diarize(audioPath) {
    const result = await worker<{ segments: Array<{ start: number; end: number; speaker: string }> }>('/diarize', { audioPath });
    return result.segments;
  },
};
export const localVisionProvider: VisionProvider = {
  async detectFaces(frames) {
    const result = await worker<{ frames: Array<{ t: number; faces: Array<{ xmin: number; ymin: number; xmax: number; ymax: number; activity?: number }> }> }>('/detect-faces', { frames });
    return result.frames;
  },
};
export const localTextToSpeechProvider: TextToSpeechProvider = {
  async synthesize(text, outputPath) { await worker('/tts', { text, outputPath }); },
};

export const rulesContentAnalysisProvider: ContentAnalysisProvider = {
  async suggestClips(segments, duration, options) {
    if (!segments.length) throw new Error('Não há falas transcritas para analisar momentos de corte.');
    const keywords = /\?|!|porque|como|segredo|erro|nunca|sempre|melhor|pior|incrível|importante|aprendi|história|resultado|dinheiro|problema|solução|surpreendente/i;
    const minLen = Math.max(2, Math.min(options.minDurationSec, options.maxDurationSec));
    const maxLen = Math.max(minLen, options.maxDurationSec);
    const ranked = segments.map((segment, index) => {
      const text = segment.text.trim();
      const words = text.split(/\s+/).length;
      const emphasis = (text.match(/[!?]/g) ?? []).length;
      const score = Math.min(100, 35 + Math.min(30, words) + (keywords.test(text) ? 18 : 0) + Math.min(12, emphasis * 6));
      return { index, score };
    }).sort((a, b) => b.score - a.score);
    const chosen: Array<{start:number;end:number;title:string;reason:string;score:number}> = [];
    for (const { index, score } of ranked) {
      let first = index, last = index, start = segments[index].start, end = segments[index].end;
      while (end - start < minLen && (first > 0 || last < segments.length - 1)) {
        const addPrev = first > 0 && (last >= segments.length - 1 || segments[first - 1].end - start < end - segments[last + 1].start);
        if (addPrev) { first--; start = segments[first].start; } else { last++; end = segments[last].end; }
      }
      if (end - start > maxLen) end = Math.min(duration, start + maxLen);
      start = Math.max(0, start); end = Math.min(duration, end);
      if (end - start < 2 || chosen.some(c => Math.max(0, Math.min(end,c.end)-Math.max(start,c.start)) / Math.min(end-start,c.end-c.start) > .5)) continue;
      const excerpt = segments.slice(first,last+1).map(s=>s.text).join(' ').trim();
      chosen.push({ start:Number(start.toFixed(2)), end:Number(end.toFixed(2)), title:excerpt.split(/[.!?]/)[0].slice(0,60) || `Destaque ${chosen.length+1}`, reason:'Selecionado por regras locais com base em palavras de impacto, perguntas e pontuação da fala. Revise o trecho antes de publicar.', score });
      if (chosen.length >= options.targetClips) break;
    }
    return chosen;
  },
};

export const ollamaContentAnalysisProvider: ContentAnalysisProvider = {
  async suggestClips(segments, duration, options) {
    const baseUrl = (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/$/, '');
    const transcript = segments.map(s => `[${s.start.toFixed(2)}-${s.end.toFixed(2)}] ${s.text}`).join('\n');
    let response: Response;
    try {
      response = await fetch(`${baseUrl}/api/generate`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: process.env.OLLAMA_MODEL || 'qwen2.5:3b', stream: false, format: 'json',
          prompt: `Selecione até ${options.targetClips} bons trechos para vídeos curtos, sem sobreposição. Duração ${options.minDurationSec}-${options.maxDurationSec}s, vídeo total ${duration}s. Responda JSON {"clips":[{"start":number,"end":number,"title":string,"reason":string,"score":number}]}. Transcrição:\n${transcript}`,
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
