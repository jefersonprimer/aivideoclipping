import { spawn } from 'child_process';
import fs from 'fs';
import { scanVideoVisualStream, buildSceneTimeline } from '../core/SceneDetectionService.ts';
import type {
  AutoSfxAnalysisCache,
  AutoSfxAnalysisMoment,
  AutoSfxMomentKind,
  AutoSfxProgressEvent,
  Clip,
  TranscriptSegment,
} from '../types.ts';

const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

export class AutoSfxCancelledError extends Error {
  constructor(message = 'Geração de Auto SFX cancelada pelo usuário.') {
    super(message);
    this.name = 'AutoSfxCancelledError';
  }
}

interface ActiveAutoSfxTask {
  controller: AbortController;
}

const activeAutoSfxTasks = new Map<string, ActiveAutoSfxTask>();
const progressListeners = new Map<string, Set<(ev: AutoSfxProgressEvent) => void>>();

export function subscribeAutoSfxProgress(
  clipId: string,
  listener: (ev: AutoSfxProgressEvent) => void
): () => void {
  let set = progressListeners.get(clipId);
  if (!set) {
    set = new Set();
    progressListeners.set(clipId, set);
  }
  set.add(listener);
  return () => {
    const existing = progressListeners.get(clipId);
    if (!existing) return;
    existing.delete(listener);
    if (existing.size === 0) {
      progressListeners.delete(clipId);
    }
  };
}

export function emitAutoSfxProgress(event: AutoSfxProgressEvent): void {
  const listeners = progressListeners.get(event.clipId);
  if (!listeners) return;
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // Ignore failing SSE client listeners
    }
  }
}

export function registerAutoSfxTask(clipId: string): AbortController {
  const prev = activeAutoSfxTasks.get(clipId);
  if (prev) {
    prev.controller.abort();
  }
  const controller = new AbortController();
  activeAutoSfxTasks.set(clipId, { controller });
  return controller;
}

export function finishAutoSfxTask(clipId: string, controller: AbortController): void {
  const current = activeAutoSfxTasks.get(clipId);
  if (current?.controller === controller) {
    activeAutoSfxTasks.delete(clipId);
  }
}

export function cancelAutoSfxTask(clipId: string): boolean {
  const current = activeAutoSfxTasks.get(clipId);
  if (!current) return false;
  current.controller.abort();
  activeAutoSfxTasks.delete(clipId);
  return true;
}

export function isAutoSfxProcessing(clipId: string): boolean {
  return activeAutoSfxTasks.has(clipId);
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new AutoSfxCancelledError();
  }
}

function spawnCancellable(
  cmd: string,
  args: string[],
  signal?: AbortSignal
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AutoSfxCancelledError());
      return;
    }
    const child = spawn(cmd, args, { shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];

    const onAbort = () => {
      try {
        child.kill('SIGKILL');
      } catch {
        // Ignore kill error
      }
      reject(new AutoSfxCancelledError());
    };

    signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout.on('data', (chunk: Buffer) => outChunks.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => errChunks.push(chunk));

    child.on('error', (err) => {
      signal?.removeEventListener('abort', onAbort);
      reject(err);
    });

    child.on('close', (code) => {
      signal?.removeEventListener('abort', onAbort);
      if (signal?.aborted) {
        reject(new AutoSfxCancelledError());
        return;
      }
      const stdout = Buffer.concat(outChunks).toString('utf-8');
      const stderr = Buffer.concat(errChunks).toString('utf-8');
      if (code === 0) {
        resolve({ stdout, stderr });
      } else {
        reject(new Error(`FFmpeg falhou (${code}): ${stderr.slice(-260)}`));
      }
    });
  });
}

interface AudioFrameMetric {
  t: number;
  rmsDb: number;
  peakDb: number;
}

interface AudioScanResult {
  transients: Array<{ t: number; deltaDb: number; peakDb: number }>;
  pauses: Array<{ startSec: number; endSec: number; durationSec: number }>;
}

async function scanAudioTransientsAndPauses(params: {
  mediaPath: string;
  startTime: number;
  durationSec: number;
  signal?: AbortSignal;
}): Promise<AudioScanResult> {
  throwIfAborted(params.signal);
  if (!fs.existsSync(params.mediaPath) || params.durationSec < 0.8) {
    return { transients: [], pauses: [] };
  }

  const { stderr } = await spawnCancellable(
    FFMPEG_PATH,
    [
      '-hide_banner',
      '-nostats',
      '-ss',
      Math.max(0, params.startTime).toFixed(3),
      '-t',
      Math.max(0.5, params.durationSec).toFixed(3),
      '-i',
      params.mediaPath,
      '-vn',
      '-af',
      'silencedetect=noise=-34dB:d=0.52,astats=metadata=1:reset=8,ametadata=mode=print',
      '-f',
      'null',
      '-',
    ],
    params.signal
  );

  // Parse silence intervals
  const pauses: AudioScanResult['pauses'] = [];
  let pendingSilenceStart: number | null = null;
  for (const line of stderr.split(/\r?\n/)) {
    const startMatch = line.match(/silence_start:\s*([-0-9.]+)/);
    if (startMatch) {
      pendingSilenceStart = Math.max(0, Number.parseFloat(startMatch[1]));
      continue;
    }
    const endMatch = line.match(/silence_end:\s*([-0-9.]+)\s*\|\s*silence_duration:\s*([-0-9.]+)/);
    if (endMatch) {
      const endSec = Math.max(0, Number.parseFloat(endMatch[1]));
      const dur = Math.max(0.1, Number.parseFloat(endMatch[2]));
      const startSec = pendingSilenceStart ?? Math.max(0, endSec - dur);
      pendingSilenceStart = null;
      if (endSec <= params.durationSec + 0.1 && dur >= 0.5 && dur <= 4.5) {
        pauses.push({ startSec, endSec, durationSec: dur });
      }
    }
  }

  // Parse frame RMS/peak timeline
  const frames: AudioFrameMetric[] = [];
  let curT: number | null = null;
  let curRms = -60;
  let curPeak = -60;

  const flushFrame = () => {
    if (curT !== null) {
      frames.push({ t: curT, rmsDb: curRms, peakDb: curPeak });
    }
  };

  for (const line of stderr.split(/\r?\n/)) {
    const ptsMatch = line.match(/pts_time:([-0-9.]+)/);
    if (ptsMatch) {
      flushFrame();
      curT = Math.max(0, Number.parseFloat(ptsMatch[1]));
      curRms = -60;
      curPeak = -60;
      continue;
    }
    const rmsMatch = line.match(/lavfi\.astats\.Overall\.RMS_level=([-0-9.inf-]+)/);
    if (rmsMatch) {
      const val = Number.parseFloat(rmsMatch[1]);
      curRms = Number.isFinite(val) ? Math.max(-75, Math.min(0, val)) : -75;
    }
    const peakMatch = line.match(/lavfi\.astats\.Overall\.Peak_level=([-0-9.inf-]+)/);
    if (peakMatch) {
      const val = Number.parseFloat(peakMatch[1]);
      curPeak = Number.isFinite(val) ? Math.max(-75, Math.min(0, val)) : -75;
    }
  }
  flushFrame();

  if (frames.length < 4) {
    return { transients: [], pauses };
  }

  const nonSilentRms = frames
    .map((f) => f.rmsDb)
    .filter((v) => v > -52)
    .sort((a, b) => a - b);
  const medianRms =
    nonSilentRms.length > 0 ? nonSilentRms[Math.floor(nonSilentRms.length / 2)] : -26;

  const transients: AudioScanResult['transients'] = [];
  let lastTransientT = -10;
  for (let i = 1; i < frames.length; i++) {
    const prev = frames[i - 1];
    const curr = frames[i];
    const jumpFromPrev = curr.rmsDb - prev.rmsDb;
    const aboveMedian = curr.rmsDb - medianRms;
    if (
      (jumpFromPrev >= 8.5 || (aboveMedian >= 6.5 && curr.peakDb >= -8)) &&
      curr.rmsDb > -34 &&
      curr.t - lastTransientT >= 1.2
    ) {
      transients.push({
        t: Number(curr.t.toFixed(2)),
        deltaDb: Number(Math.max(jumpFromPrev, aboveMedian).toFixed(1)),
        peakDb: Number(curr.peakDb.toFixed(1)),
      });
      lastTransientT = curr.t;
    }
  }

  return { transients, pauses };
}

interface ContextPatternRule {
  kind: AutoSfxMomentKind;
  regex: RegExp;
  baseScore: number;
  reason: string;
}

const CONTEXT_RULES: ContextPatternRule[] = [
  {
    kind: 'surprise',
    regex: /\b(nao acredito|não acredito|meu deus|caraca|caramba|nossa|absurdo|incrivel|incrível|chocado|choque|uau|sério|serio mesmo|impossivel|impossível|oh my god|what the|no way|omg|mind blown)\b/i,
    baseScore: 0.86,
    reason: 'Reação contextual de surpresa ou espanto',
  },
  {
    kind: 'comedy',
    regex: /\b(haha+|hehe+|kkk+|rsrs+|piada|engracado|engraçado|comedia|comédia|zoeira|zuando|ridiculo|ridículo|meme|bruh|plot twist|hilarious|funny)\b/i,
    baseScore: 0.84,
    reason: 'Momento cômico ou situação inesperada na fala',
  },
  {
    kind: 'confusion',
    regex: /\b(como assim|que isso|que que|não entendi|nao entendi|confuso|buguei|bugou|oi\?|hã\??|espera aí|perai|wait what|confused)\b/i,
    baseScore: 0.8,
    reason: 'Expressão de dúvida ou confusão',
  },
  {
    kind: 'failure',
    regex: /\b(deu ruim|ferrou|errei|falhou|falha|quebrou|perdi|estraguei|fail|messed up|broken)\b/i,
    baseScore: 0.82,
    reason: 'Erro, falha ou reviravolta negativa',
  },
  {
    kind: 'explosion',
    regex: /\b(explodiu|explosao|explosão|boom|bum|estourou|detonou|explosion)\b/i,
    baseScore: 0.88,
    reason: 'Menção ou evento de explosão/estouro',
  },
  {
    kind: 'fall',
    regex: /\b(caiu|cair|tombou|tombo|despencou|escorregou|fell|dropped)\b/i,
    baseScore: 0.8,
    reason: 'Ação de queda ou impacto físico',
  },
  {
    kind: 'impact',
    regex: /\b(bateu|batida|pancada|colisao|colisão|porrada|soco|esbarrou|hit|crash|slam)\b/i,
    baseScore: 0.83,
    reason: 'Momento de impacto ou colisão',
  },
  {
    kind: 'suspense',
    regex: /\b(segredo|ninguem sabe|ninguém sabe|misterio|mistério|cuidado|silencio|silêncio|olha só|agora vem|revelacao|revelação|verdade|secret|mystery|wait for it)\b/i,
    baseScore: 0.78,
    reason: 'Construção de suspense ou revelação',
  },
  {
    kind: 'victory',
    regex: /\b(ganhei|vencemos|vitoria|vitória|consegui|campeao|campeão|clutch|mvp|gg|ace|recorde|level up)\b/i,
    baseScore: 0.85,
    reason: 'Momento de conquista, vitória ou destaque gamer',
  },
  {
    kind: 'gaming_action',
    regex: /\b(tiro|atira|headshot|matou|eliminei|boss|ultimate|ult|alerta|perigo|sniper|kill)\b/i,
    baseScore: 0.83,
    reason: 'Evento de ação gamer / combate',
  },
  {
    kind: 'transition',
    regex: /\b(primeiro|segundo|terceiro|por outro lado|agora|entao vamos|então vamos|resumindo|dica|passo)\b/i,
    baseScore: 0.68,
    reason: 'Mudança de tópico ou transição narrativa',
  },
];

function analyzeTranscriptContext(
  segments: TranscriptSegment[],
  clipStart: number,
  clipEnd: number
): { moments: AutoSfxAnalysisMoment[]; speechRanges: Array<{ startSec: number; endSec: number }> } {
  const moments: AutoSfxAnalysisMoment[] = [];
  const speechRanges: Array<{ startSec: number; endSec: number }> = [];
  const duration = Math.max(0.5, clipEnd - clipStart);

  for (const seg of segments) {
    if (seg.end <= clipStart || seg.start >= clipEnd) continue;
    const relStart = Math.max(0, seg.start - clipStart);
    const relEnd = Math.min(duration, seg.end - clipStart);
    if (relEnd - relStart < 0.1) continue;

    speechRanges.push({
      startSec: Number(relStart.toFixed(2)),
      endSec: Number(relEnd.toFixed(2)),
    });

    const text = seg.text.trim();
    if (!text) continue;

    // Context punctuation signals
    if (/\?!|!\?/.test(text)) {
      const targetT = Number(Math.min(duration - 0.25, relEnd - 0.15).toFixed(2));
      moments.push({
        id: `ctx_punct_${moments.length}`,
        startSec: Math.max(0.1, targetT),
        endSec: Math.min(duration, targetT + 0.6),
        kind: 'confusion',
        signalSources: ['transcript'],
        score: 0.78,
        reason: `Entonação de choque/dúvida: "${text.slice(0, 48)}"`,
      });
    } else if (/!!+$/.test(text)) {
      const targetT = Number(Math.min(duration - 0.25, relEnd - 0.15).toFixed(2));
      moments.push({
        id: `ctx_excl_${moments.length}`,
        startSec: Math.max(0.1, targetT),
        endSec: Math.min(duration, targetT + 0.6),
        kind: 'surprise',
        signalSources: ['transcript'],
        score: 0.74,
        reason: `Ênfase exclamativa: "${text.slice(0, 48)}"`,
      });
    }

    for (const rule of CONTEXT_RULES) {
      const match = text.match(rule.regex);
      if (!match) continue;
      // Find accurate word timestamp if available for tighter audio sync
      let triggerSec = relStart + Math.min(0.4, (relEnd - relStart) * 0.25);
      const token = match[0].toLowerCase().split(/\s+/)[0];
      if (seg.words && seg.words.length > 0 && token) {
        const matchedWord = seg.words.find((w) =>
          w.word.toLowerCase().includes(token.replace(/[^a-záéíóúâêôãõç]/gi, ''))
        );
        if (matchedWord) {
          triggerSec = Math.max(0, Math.min(duration - 0.2, matchedWord.start - clipStart));
        }
      }
      // For reactions/comedy punchlines, slightly trailing or snapping right after phrase lands feels natural
      const isPunchline = rule.kind === 'comedy' || rule.kind === 'failure' || rule.kind === 'confusion';
      const syncedT = isPunchline
        ? Math.min(duration - 0.25, Math.max(triggerSec, relEnd - 0.12))
        : triggerSec;

      moments.push({
        id: `ctx_rule_${moments.length}`,
        startSec: Number(Math.max(0.05, syncedT).toFixed(2)),
        endSec: Number(Math.min(duration, syncedT + 0.75).toFixed(2)),
        kind: rule.kind,
        signalSources: ['transcript'],
        score: rule.baseScore,
        reason: `${rule.reason} ("${match[0]}")`,
        keywords: [match[0]],
      });
    }
  }

  return { moments, speechRanges };
}

async function enrichMomentsWithOllama(
  segments: TranscriptSegment[],
  clipStart: number,
  clipEnd: number,
  signal?: AbortSignal
): Promise<{ usedOllama: boolean; moments: AutoSfxAnalysisMoment[] }> {
  const ollamaUrl = process.env.OLLAMA_URL;
  if (!ollamaUrl || segments.length === 0) {
    return { usedOllama: false, moments: [] };
  }
  const inRange = segments
    .filter((s) => s.end > clipStart && s.start < clipEnd)
    .slice(0, 24)
    .map((s) => `[${Math.max(0, s.start - clipStart).toFixed(1)}s] ${s.text.trim()}`);
  if (inRange.length === 0) return { usedOllama: false, moments: [] };

  try {
    const controller = new AbortController();
    const onOuterAbort = () => controller.abort();
    signal?.addEventListener('abort', onOuterAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), 2800);
    const model = process.env.OLLAMA_MODEL || 'llama3.1';
    const prompt = [
      'Analise os trechos com timestamps relativos e retorne APENAS um JSON array curto com momentos que merecem SFX.',
      'Cada item: {"startSec": number, "kind": "comedy"|"surprise"|"confusion"|"failure"|"impact"|"suspense"|"transition"|"victory", "reason": string}.',
      'Máximo 4 itens. Falas:',
      ...inRange,
    ].join('\n');

    const res = await fetch(`${ollamaUrl.replace(/\/+$/, '')}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, prompt, stream: false, format: 'json' }),
      signal: controller.signal,
    }).finally(() => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onOuterAbort);
    });

    if (!res.ok) return { usedOllama: false, moments: [] };
    const payload = (await res.json()) as { response?: string };
    const raw = payload.response?.trim();
    if (!raw) return { usedOllama: false, moments: [] };
    const parsed = JSON.parse(raw) as unknown;
    const arr = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown }).items)
        ? (parsed as { items: unknown[] }).items
        : [];

    const validKinds = new Set<AutoSfxMomentKind>([
      'comedy',
      'surprise',
      'confusion',
      'failure',
      'impact',
      'suspense',
      'transition',
      'victory',
    ]);
    const clipDur = Math.max(0.5, clipEnd - clipStart);
    const moments: AutoSfxAnalysisMoment[] = [];
    for (const item of arr.slice(0, 5)) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const t = Number(obj.startSec);
      const kind = String(obj.kind) as AutoSfxMomentKind;
      if (!Number.isFinite(t) || t < 0 || t > clipDur || !validKinds.has(kind)) continue;
      moments.push({
        id: `ollama_${moments.length}`,
        startSec: Number(t.toFixed(2)),
        endSec: Number(Math.min(clipDur, t + 0.7).toFixed(2)),
        kind,
        signalSources: ['ai_context'],
        score: 0.85,
        reason: typeof obj.reason === 'string' && obj.reason.trim()
          ? obj.reason.trim().slice(0, 100)
          : `Contexto identificado por IA (${kind})`,
      });
    }
    return { usedOllama: true, moments };
  } catch {
    return { usedOllama: false, moments: [] };
  }
}

function mergeMoments(raw: AutoSfxAnalysisMoment[]): AutoSfxAnalysisMoment[] {
  const sorted = [...raw].sort((a, b) => a.startSec - b.startSec || b.score - a.score);
  const merged: AutoSfxAnalysisMoment[] = [];

  for (const cand of sorted) {
    const nearby = merged.find(
      (m) => Math.abs(m.startSec - cand.startSec) < 0.75 && m.kind === cand.kind
    );
    if (nearby) {
      nearby.score = Number(Math.min(0.99, Math.max(nearby.score, cand.score) + 0.08).toFixed(2));
      for (const src of cand.signalSources) {
        if (!nearby.signalSources.includes(src)) nearby.signalSources.push(src);
      }
      continue;
    }
    merged.push({ ...cand, id: `mom_${merged.length}_${Math.round(cand.startSec * 10)}` });
  }
  return merged;
}

export async function analyzeVideoForAutoSfx(params: {
  clip: Clip;
  mediaPath: string;
  hasAudio: boolean;
  segments: TranscriptSegment[];
  signal?: AbortSignal;
  onProgress?: (stage: AutoSfxProgressEvent['stage'], pct: number, message: string) => void;
}): Promise<AutoSfxAnalysisCache> {
  const { clip, mediaPath, hasAudio, segments, signal, onProgress } = params;
  const clipDuration = Math.max(0.5, clip.endTime - clip.startTime);

  const moments: AutoSfxAnalysisMoment[] = [];
  let usedVisualScan = false;
  let usedAudioScan = false;

  // 1. Visual scene cuts & motion intensity via shared O(1)-memory SceneDetectionService
  onProgress?.('analyzing_visual', 18, 'Analisando cenas, movimentos bruscos e cortes visuais...');
  throwIfAborted(signal);

  if (fs.existsSync(mediaPath)) {
    try {
      const visualScan = await scanVideoVisualStream(
        mediaPath,
        clip.startTime,
        clipDuration
      );
      throwIfAborted(signal);

      if (visualScan.samples.length >= 2) {
        usedVisualScan = true;
        const timeline = buildSceneTimeline(visualScan, clipDuration);
        for (const pt of timeline.events) {
          if (pt.t < 0.2 || pt.t > clipDuration - 0.2) continue;
          if (pt.isSceneCut || pt.sceneCutScore >= 35) {
            moments.push({
              id: `vis_cut_${moments.length}`,
              startSec: Number(pt.t.toFixed(2)),
              endSec: Number(Math.min(clipDuration, pt.t + 0.6).toFixed(2)),
              kind: 'transition',
              signalSources: ['visual_cut'],
              score: Number(
                Math.min(0.95, 0.58 + (pt.sceneCutScore / 100) * 0.4).toFixed(2)
              ),
              reason: 'Mudança de cena ou corte visual brusco',
            });
          } else if (pt.motionScore >= 38) {
            moments.push({
              id: `vis_mot_${moments.length}`,
              startSec: Number(pt.t.toFixed(2)),
              endSec: Number(Math.min(clipDuration, pt.t + 0.55).toFixed(2)),
              kind: pt.motionScore >= 65 ? 'impact' : 'transition',
              signalSources: ['visual_motion'],
              score: Number(
                Math.min(0.9, 0.5 + (pt.motionScore / 100) * 0.4).toFixed(2)
              ),
              reason: 'Movimento visual brusco na cena',
            });
          }
        }
      }
    } catch (err) {
      if (err instanceof AutoSfxCancelledError) throw err;
      // Visual scan fallback handled gracefully via audio + context signals
    }
  }

  // 2. Audio transient spikes & silence intervals
  onProgress?.('analyzing_audio', 46, 'Analisando picos de áudio, impactos e pausas...');
  throwIfAborted(signal);

  if (hasAudio && fs.existsSync(mediaPath)) {
    try {
      const audioScan = await scanAudioTransientsAndPauses({
        mediaPath,
        startTime: clip.startTime,
        durationSec: clipDuration,
        signal,
      });
      usedAudioScan = true;

      for (const tr of audioScan.transients) {
        if (tr.t < 0.15 || tr.t > clipDuration - 0.15) continue;
        moments.push({
          id: `aud_tr_${moments.length}`,
          startSec: tr.t,
          endSec: Number(Math.min(clipDuration, tr.t + 0.65).toFixed(2)),
          kind: tr.deltaDb >= 13 ? 'impact' : 'surprise',
          signalSources: ['audio_transient'],
          score: Number(Math.min(0.92, 0.55 + Math.min(0.35, tr.deltaDb / 35)).toFixed(2)),
          reason: `Pico súbito de energia de áudio (+${tr.deltaDb} dB)`,
        });
      }

      for (const p of audioScan.pauses) {
        if (p.durationSec >= 0.65 && p.startSec >= 0.5 && p.endSec <= clipDuration - 0.4) {
          moments.push({
            id: `aud_pause_${moments.length}`,
            startSec: Number(p.startSec.toFixed(2)),
            endSec: Number(p.endSec.toFixed(2)),
            kind: p.durationSec >= 1.25 ? 'suspense' : 'pause_subtle',
            signalSources: ['audio_pause'],
            score: Number(Math.min(0.76, 0.48 + p.durationSec * 0.12).toFixed(2)),
            reason: `Pausa expressiva detectada (${p.durationSec.toFixed(1)}s)`,
          });
        }
      }
    } catch (err) {
      if (err instanceof AutoSfxCancelledError) throw err;
    }
  }

  // 3. Context: Transcript + Zoom + Motion Graphics + Gaming metadata
  onProgress?.('analyzing_context', 70, 'Correlacionando contexto da fala, zooms e destaques...');
  throwIfAborted(signal);

  const ctxRes = analyzeTranscriptContext(segments, clip.startTime, clip.endTime);
  moments.push(...ctxRes.moments);

  // Zoom cues from talkingEdit or autoZoom
  if (clip.talkingEdit?.zoom.enabled) {
    for (const kf of clip.talkingEdit.zoom.keyframes) {
      if (!kf.enabled) continue;
      moments.push({
        id: `zoom_kf_${moments.length}`,
        startSec: Number(Math.max(0.1, kf.start).toFixed(2)),
        endSec: Number(Math.min(clipDuration, kf.start + 0.6).toFixed(2)),
        kind: 'zoom',
        signalSources: ['zoom'],
        score: 0.78,
        reason: `Zoom automático: ${kf.label || 'destaque'}`,
      });
    }
  } else if (clip.enhancements?.autoZoom && clipDuration >= 3) {
    moments.push({
      id: `zoom_auto_${moments.length}`,
      startSec: 0.25,
      endSec: 0.85,
      kind: 'zoom',
      signalSources: ['zoom'],
      score: 0.66,
      reason: 'Abertura com Auto Zoom',
    });
  }

  // Auto Transitions visual sync (skip fade_in/fade_out and avoid duplicating nearby visual transitions)
  if (clip.autoTransitions?.enabled && clip.autoTransitions.events.length > 0) {
    for (const tr of clip.autoTransitions.events) {
      if (!tr.enabled || tr.type === 'fade_in' || tr.type === 'fade_out') continue;
      if (tr.startSec < 0.15 || tr.startSec > clipDuration - 0.15) continue;
      const alreadyCovered = moments.some(
        (m) => m.kind === 'transition' && Math.abs(m.startSec - tr.startSec) <= 0.45
      );
      if (alreadyCovered) continue;
      const isMotion =
        tr.type === 'whip_pan' ||
        tr.type === 'swipe_left' ||
        tr.type === 'swipe_right' ||
        tr.type === 'slide_up' ||
        tr.type === 'slide_down' ||
        tr.type === 'push_transition' ||
        tr.type === 'zoom_blur' ||
        tr.type === 'motion_blur';
      if (!isMotion && tr.confidence < 0.78) continue;
      moments.push({
        id: `tr_sfx_${moments.length}`,
        startSec: Number(Math.max(0.05, tr.startSec - tr.durationSec * 0.25).toFixed(2)),
        endSec: Number(Math.min(clipDuration, tr.startSec + tr.durationSec * 0.5).toFixed(2)),
        kind: tr.type === 'zoom_blur' ? 'zoom' : 'transition',
        signalSources: ['visual_cut'],
        score: isMotion ? 0.8 : 0.68,
        reason: `Sincronizado com transição ${tr.type}: ${tr.reason}`,
      });
    }
  }

  // Motion Graphics elements sync (pops / swipes / highlights)
  if (clip.motionGraphics?.enabled) {
    for (const el of clip.motionGraphics.elements) {
      if (!el.enabled) continue;
      moments.push({
        id: `mg_${moments.length}`,
        startSec: Number(Math.max(0.05, el.startSec).toFixed(2)),
        endSec: Number(Math.min(clipDuration, el.startSec + 0.45).toFixed(2)),
        kind: el.category === 'dynamic_number' || el.category === 'highlight' ? 'highlight' : 'transition',
        signalSources: ['motion_graphics'],
        score: 0.74,
        reason: `Entrada visual: ${el.content.text.slice(0, 36)}`,
      });
    }
  }

  // Gaming metadata cues if present
  if (clip.gaming) {
    const peakT = Math.min(clipDuration - 0.35, Math.max(0.25, clipDuration * 0.42));
    const kind: AutoSfxMomentKind =
      clip.gaming.category === 'funny'
        ? 'comedy'
        : clip.gaming.category === 'clutch' || clip.gaming.category === 'epic'
          ? 'victory'
          : clip.gaming.category === 'rage'
            ? 'impact'
            : 'gaming_action';
    moments.push({
      id: `gam_meta_${moments.length}`,
      startSec: Number(peakT.toFixed(2)),
      endSec: Number(Math.min(clipDuration, peakT + 0.7).toFixed(2)),
      kind,
      signalSources: ['gaming_event'],
      score: clip.gaming.viralityScore >= 75 ? 0.84 : 0.72,
      reason: `Clipe Gaming (${clip.gaming.category})`,
    });
  }

  // Optional local Ollama enrichment (non-blocking if absent)
  const ollamaRes = await enrichMomentsWithOllama(segments, clip.startTime, clip.endTime, signal);
  moments.push(...ollamaRes.moments);

  // If video is short/silent with zero signals, add gentle intro transition anchor so Auto SFX still offers sensible placement
  if (moments.length === 0 && clipDuration >= 2) {
    moments.push({
      id: 'fallback_intro',
      startSec: 0.15,
      endSec: 0.7,
      kind: 'transition',
      signalSources: ['visual_cut'],
      score: 0.6,
      reason: 'Transição sutil de abertura',
    });
  }

  return {
    clipStart: clip.startTime,
    clipEnd: clip.endTime,
    analyzedAt: new Date().toISOString(),
    usedVisualScan,
    usedAudioScan,
    usedOllama: ollamaRes.usedOllama,
    speechActiveRanges: ctxRes.speechRanges,
    moments: mergeMoments(moments),
  };
}
