import crypto from 'crypto';
import fs from 'fs';
import { buildSceneTimeline, scanVideoVisualStream } from '../core/SceneDetectionService.ts';
import type {
  AutoTransitionAnalysisCache,
  AutoTransitionAnalysisMoment,
  AutoTransitionMomentKind,
  AutoTransitionProgressEvent,
  AutoZoomKeyframe,
  Clip,
  TranscriptSegment,
} from '../types.ts';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export class AutoTransitionsCancelledError extends Error {
  constructor(message = 'Análise de Auto Transitions cancelada pelo usuário.') {
    super(message);
    this.name = 'AutoTransitionsCancelledError';
  }
}

interface ActiveAutoTransitionsTask {
  controller: AbortController;
}

const activeTasks = new Map<string, ActiveAutoTransitionsTask>();
const progressListeners = new Map<string, Set<(ev: AutoTransitionProgressEvent) => void>>();

export function subscribeAutoTransitionsProgress(
  clipId: string,
  listener: (ev: AutoTransitionProgressEvent) => void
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

export function emitAutoTransitionsProgress(event: AutoTransitionProgressEvent): void {
  const listeners = progressListeners.get(event.clipId);
  if (!listeners) return;
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // Ignore failing SSE listeners
    }
  }
}

export function registerAutoTransitionsTask(clipId: string): AbortController {
  const prev = activeTasks.get(clipId);
  if (prev) {
    prev.controller.abort();
  }
  const controller = new AbortController();
  activeTasks.set(clipId, { controller });
  return controller;
}

export function finishAutoTransitionsTask(clipId: string, controller: AbortController): void {
  const current = activeTasks.get(clipId);
  if (current?.controller === controller) {
    activeTasks.delete(clipId);
  }
}

export function cancelAutoTransitionsTask(clipId: string): boolean {
  const current = activeTasks.get(clipId);
  if (!current) return false;
  current.controller.abort();
  activeTasks.delete(clipId);
  return true;
}

export function isAutoTransitionsProcessing(clipId: string): boolean {
  return activeTasks.has(clipId);
}

export function throwIfAutoTransitionsAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new AutoTransitionsCancelledError();
  }
}

const TOPIC_SHIFT_REGEX =
  /^(então|agora|mas|porém|contudo|mudando de assunto|o ponto é|primeiro|segundo|terceiro|por outro lado|resumindo|outra coisa|now|moving on|here'?s the thing|the truth is|chapter|part \d|next)\b/i;

const STORY_BEAT_REGEX =
  /\b(de repente|no final|imagina|aconteceu|descobri|a verdade é|o segredo|turns out|suddenly|what happened next|the secret|plot twist)\b/i;

const TIME_PASSAGE_REGEX =
  /\b(horas depois|dias depois|no dia seguinte|semana passada|meses depois|anos depois|mais tarde|no outro dia|later that day|hours later|days later|next day|weeks later|years later)\b/i;

const REACT_SHORTS_PACE_REGEX =
  /\b(react|reagindo|shorts|reels|tiktok|clip|cortes rápidos|olha isso|mano|cara)\b/i;

function isNearZoomKeyframe(t: number, keyframes: AutoZoomKeyframe[] | undefined): boolean {
  if (!keyframes?.length) return false;
  return keyframes.some(
    (kf) =>
      kf.enabled &&
      kf.peakZoom > 1.005 &&
      t >= kf.startSec - 0.5 &&
      t <= kf.endSec + 0.5
  );
}

async function refineMomentsWithOllamaIfEnabled(
  moments: AutoTransitionAnalysisMoment[],
  clipSegments: TranscriptSegment[],
  clipStart: number,
  signal?: AbortSignal
): Promise<AutoTransitionAnalysisMoment[]> {
  if (
    process.env.CONTENT_ANALYSIS_PROVIDER !== 'ollama' ||
    !clipSegments.length ||
    !moments.length
  ) {
    return moments;
  }

  const baseUrl = (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/$/, '');
  const transcriptLines = clipSegments
    .slice(0, 18)
    .map((s) => `[${Math.max(0, s.start - clipStart).toFixed(1)}s] ${s.text.trim()}`)
    .join('\n');
  const candidateSummary = moments
    .filter((m) => m.kind !== 'clip_start' && m.kind !== 'clip_end')
    .slice(0, 12)
    .map((m) => ({ id: m.id, t: m.timeSec, kind: m.kind, confidence: m.confidence, reason: m.reason }));

  if (!candidateSummary.length) return moments;

  try {
    const res = await fetch(`${baseUrl}/api/generate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: process.env.OLLAMA_MODEL || 'qwen2.5:3b',
        stream: false,
        format: 'json',
        prompt: `You are a professional video editor deciding which scene/topic cuts deserve a visual transition vs a dry hard cut. Adjust confidence (-0.25 to +0.20) and optionally refine kind ('scene_change'|'camera_shift'|'environment_change'|'topic_change'|'story_beat'|'time_passage'). Penalize rapid reaction cuts that should stay dry cuts. Respond ONLY JSON {"adjustments":[{"id":string,"delta":number,"kind":string,"reason":string}]}.\nTranscript:\n${transcriptLines}\nCandidates:${JSON.stringify(candidateSummary)}`,
      }),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(8000)]) : AbortSignal.timeout(8000),
    });
    if (!res.ok) return moments;
    const payload = (await res.json()) as { response?: string };
    const parsed = JSON.parse(payload.response || '{}') as {
      adjustments?: Array<{ id?: string; delta?: number; kind?: AutoTransitionMomentKind; reason?: string }>;
    };
    const byId = new Map(
      (parsed.adjustments ?? [])
        .filter((a) => typeof a.id === 'string')
        .map((a) => [a.id!, a])
    );

    const validKinds = new Set<AutoTransitionMomentKind>([
      'scene_change',
      'camera_shift',
      'environment_change',
      'topic_change',
      'story_beat',
      'time_passage',
    ]);

    return moments.map((m) => {
      const adj = byId.get(m.id);
      if (!adj) return m;
      const delta = typeof adj.delta === 'number' && Number.isFinite(adj.delta) ? clamp(adj.delta, -0.3, 0.25) : 0;
      const nextKind = adj.kind && validKinds.has(adj.kind) ? adj.kind : m.kind;
      return {
        ...m,
        kind: nextKind,
        confidence: Number(clamp(m.confidence + delta, 0.15, 0.99).toFixed(3)),
        reason: typeof adj.reason === 'string' && adj.reason.trim() ? adj.reason.trim().slice(0, 140) : m.reason,
      };
    });
  } catch {
    return moments;
  }
}

export async function analyzeClipForAutoTransitions(params: {
  clip: Clip;
  mediaPath?: string;
  transcriptSegments: TranscriptSegment[];
  signal?: AbortSignal;
  onProgress?: (ev: Omit<AutoTransitionProgressEvent, 'clipId'>) => void;
}): Promise<AutoTransitionAnalysisCache> {
  const { clip, mediaPath, transcriptSegments, signal, onProgress } = params;
  const clipStart = Math.max(0, clip.startTime);
  const clipEnd = Math.max(clipStart + 0.5, clip.endTime);
  const durationSec = Number((clipEnd - clipStart).toFixed(3));

  const activeZoomKeyframes = clip.autoZoom?.enabled ? clip.autoZoom.keyframes : undefined;
  const moments: AutoTransitionAnalysisMoment[] = [];

  const pushMoment = (
    timeSec: number,
    kind: AutoTransitionMomentKind,
    confidence: number,
    label: string,
    reason: string,
    opts?: { visualDelta?: number; colorShift?: number; isFastCut?: boolean }
  ) => {
    const safeT = Number(clamp(timeSec, 0, durationSec).toFixed(3));
    moments.push({
      id: `tm-${crypto.randomUUID().slice(0, 8)}`,
      timeSec: safeT,
      kind,
      confidence: Number(clamp(confidence, 0.15, 0.99).toFixed(3)),
      visualDelta: Number((opts?.visualDelta ?? 0).toFixed(2)),
      colorShift: Number((opts?.colorShift ?? 0).toFixed(2)),
      isFastCut: Boolean(opts?.isFastCut),
      hasActiveZoomNearby: isNearZoomKeyframe(safeT, activeZoomKeyframes),
      label,
      reason,
    });
  };

  throwIfAutoTransitionsAborted(signal);
  onProgress?.({
    status: 'processing',
    stage: 'analyzing_scenes',
    progressPct: 18,
    message: 'Detectando cortes, mudanças de cena e enquadramento...',
  });

  // 1. Visual Scene & Frame Delta Analysis
  let sceneCutRatePerMin = 0;
  let visualCutTimes: number[] = [];

  if (mediaPath && fs.existsSync(mediaPath)) {
    try {
      const visualScan = await scanVideoVisualStream(mediaPath, clipStart, durationSec);
      throwIfAutoTransitionsAborted(signal);
      const timeline = buildSceneTimeline(visualScan, durationSec);
      sceneCutRatePerMin = timeline.sceneCutRatePerMin;
      visualCutTimes = [...timeline.sceneChanges];

      for (let i = 0; i < timeline.events.length; i++) {
        const ev = timeline.events[i];
        if (ev.t < 0.8 || ev.t > durationSec - 0.8) continue;
        if (!ev.isSceneCut && ev.sceneCutScore < 34 && ev.avgLumaDelta < 14) continue;

        const prevCut = moments
          .filter((m) => m.kind !== 'clip_start' && m.kind !== 'clip_end')
          .at(-1)?.timeSec;
        const gapFromPrev = prevCut !== undefined ? ev.t - prevCut : 99;
        if (gapFromPrev < 0.75) continue;

        const isFastCut = gapFromPrev < 2.6;
        const isEnvChange = ev.sceneCutScore >= 64 && ev.avgLumaDelta >= 22;
        const isCameraShift = !isEnvChange && ev.sceneCutScore >= 34 && ev.sceneCutScore < 58 && ev.avgLumaDelta < 18;

        const kind: AutoTransitionMomentKind = isEnvChange
          ? 'environment_change'
          : isCameraShift
            ? 'camera_shift'
            : 'scene_change';

        const baseConf = isEnvChange ? 0.86 : kind === 'scene_change' ? 0.78 : 0.68;

        pushMoment(
          ev.t,
          kind,
          clamp(baseConf + ev.sceneCutScore / 450, 0.4, 0.96),
          kind === 'environment_change'
            ? 'Mudança de ambiente'
            : kind === 'camera_shift'
              ? 'Troca de câmera'
              : 'Mudança de cena',
          isEnvChange
            ? `Variação visual expressiva (${ev.sceneCutScore}%) indicando novo ambiente.`
            : kind === 'camera_shift'
              ? `Troca de enquadramento detectada (${ev.sceneCutScore}% delta visual).`
              : `Corte visual identificado em ${ev.t.toFixed(1)}s (score ${ev.sceneCutScore}).`,
          {
            visualDelta: ev.sceneCutScore,
            colorShift: ev.avgLumaDelta,
            isFastCut,
          }
        );
      }
    } catch (err) {
      if (err instanceof AutoTransitionsCancelledError) throw err;
    }
  }

  throwIfAutoTransitionsAborted(signal);

  // 2. Smart Layout Switches (Gameplay <-> Facecam / Stacked)
  const layoutIntervals = clip.smartLayout?.intervals ?? [];
  if (layoutIntervals.length > 1) {
    for (let i = 1; i < layoutIntervals.length; i++) {
      const prev = layoutIntervals[i - 1];
      const curr = layoutIntervals[i];
      if (prev.mode === curr.mode) continue;
      const relT = curr.start - clipStart;
      if (relT < 0.6 || relT > durationSec - 0.6) continue;
      const ivSpan = curr.end - curr.start;
      pushMoment(
        relT,
        'gameplay_switch',
        0.9,
        'Gameplay ↔ Facecam',
        `Alternância de layout (${prev.mode} → ${curr.mode}).`,
        { visualDelta: 75, isFastCut: ivSpan < 2.2 }
      );
    }
  }

  // 3. Speech Cleanup / Smart Cut Seams
  const keptIntervals = clip.speechCleanup?.enabled ? clip.speechCleanup.keptIntervals : undefined;
  let speechCutCount = 0;
  if (keptIntervals && keptIntervals.length > 1) {
    for (let i = 1; i < keptIntervals.length; i++) {
      const prev = keptIntervals[i - 1];
      const curr = keptIntervals[i];
      const removedGap = Math.max(0, curr.sourceStart - prev.sourceEnd);
      if (removedGap < 0.25) continue;
      speechCutCount++;
      const seamT = curr.sourceStart;
      if (seamT < 0.6 || seamT > durationSec - 0.6) continue;

      const isTimeSkip = removedGap >= 3.0;
      const isShortPauseCut = removedGap < 0.9;
      pushMoment(
        seamT,
        isTimeSkip ? 'time_passage' : 'speech_cut',
        isTimeSkip ? 0.84 : isShortPauseCut ? 0.45 : 0.68,
        isTimeSkip ? 'Salto temporal no corte' : 'Corte de fala',
        isTimeSkip
          ? `Remoção de intervalo longo (${removedGap.toFixed(1)}s) sugere transição suave.`
          : `Corte automático de Speech Cleanup (${removedGap.toFixed(1)}s removidos).`,
        { isFastCut: isShortPauseCut }
      );
    }
  }

  throwIfAutoTransitionsAborted(signal);
  onProgress?.({
    status: 'processing',
    stage: 'analyzing_transcript',
    progressPct: 54,
    message: 'Analisando mudanças de assunto, ritmo e estrutura narrativa...',
  });

  // 4. Transcript Context: Topic Shifts, Speaker Switches, Story Beats, Time Passage
  const clipSegments = transcriptSegments
    .filter((s) => s.end > clipStart && s.start < clipEnd)
    .sort((a, b) => a.start - b.start);

  let shortGapCount = 0;
  for (let i = 0; i < clipSegments.length; i++) {
    const seg = clipSegments[i];
    const relStart = Math.max(0, seg.start - clipStart);
    const prev = i > 0 ? clipSegments[i - 1] : undefined;
    const gap = prev ? Math.max(0, seg.start - prev.end) : 0;
    if (prev && gap < 0.25 && seg.end - seg.start < 2.2) {
      shortGapCount++;
    }

    if (relStart < 0.6 || relStart > durationSec - 0.6) continue;
    const text = seg.text.trim();

    if (prev?.speaker && seg.speaker && prev.speaker !== seg.speaker) {
      pushMoment(
        relStart,
        'camera_shift',
        0.82,
        'Troca de falante',
        `Mudança de interlocutor (${prev.speaker} → ${seg.speaker}).`,
        { isFastCut: gap < 0.25 && seg.end - seg.start < 2.0 }
      );
    }

    if (TIME_PASSAGE_REGEX.test(text) || gap >= 1.9) {
      pushMoment(
        relStart,
        'time_passage',
        TIME_PASSAGE_REGEX.test(text) && gap >= 1.9 ? 0.86 : gap >= 1.9 ? 0.83 : 0.8,
        'Passagem de tempo',
        gap >= 1.9
          ? `Pausa narrativa longa (${gap.toFixed(1)}s) antes de nova fala.`
          : `Expressão temporal detectada: "${text.slice(0, 45)}".`
      );
    } else if (TOPIC_SHIFT_REGEX.test(text) && gap >= 0.45) {
      pushMoment(
        relStart,
        'topic_change',
        0.82,
        'Mudança de assunto',
        `Novo tópico iniciado em "${text.slice(0, 45)}".`
      );
    } else if (STORY_BEAT_REGEX.test(text)) {
      pushMoment(
        relStart,
        'story_beat',
        0.8,
        'Virada na história',
        `Ponto narrativo importante: "${text.slice(0, 45)}".`
      );
    }
  }

  // Merge moments that sit within 0.65s keeping the highest-priority / highest-confidence moment
  const sortedRaw = [...moments].sort((a, b) => a.timeSec - b.timeSec);
  const merged: AutoTransitionAnalysisMoment[] = [];
  const kindPriorityBoost = (kind: AutoTransitionMomentKind) => {
    if (kind === 'gameplay_switch' || kind === 'environment_change') return 0.14;
    if (kind === 'time_passage' || kind === 'topic_change' || kind === 'story_beat') return 0.08;
    return 0;
  };
  for (const m of sortedRaw) {
    const last = merged[merged.length - 1];
    if (last && Math.abs(m.timeSec - last.timeSec) <= 0.65) {
      const lastBoost = kindPriorityBoost(last.kind);
      const currBoost = kindPriorityBoost(m.kind);
      if (m.confidence + currBoost > last.confidence + lastBoost) {
        merged[merged.length - 1] = {
          ...m,
          visualDelta: Math.max(m.visualDelta, last.visualDelta),
          colorShift: Math.max(m.colorShift, last.colorShift),
          hasActiveZoomNearby: m.hasActiveZoomNearby || last.hasActiveZoomNearby,
        };
      } else {
        last.visualDelta = Math.max(m.visualDelta, last.visualDelta);
        last.colorShift = Math.max(m.colorShift, last.colorShift);
        last.hasActiveZoomNearby = m.hasActiveZoomNearby || last.hasActiveZoomNearby;
      }
      continue;
    }
    merged.push(m);
  }

  // Add subtle clip intro/outro candidates when clip >= 4s
  if (durationSec >= 4.0) {
    merged.unshift({
      id: `tm-start-${crypto.randomUUID().slice(0, 6)}`,
      timeSec: 0,
      kind: 'clip_start',
      confidence: 0.72,
      visualDelta: 0,
      colorShift: 0,
      isFastCut: false,
      hasActiveZoomNearby: isNearZoomKeyframe(0, activeZoomKeyframes),
      label: 'Abertura do clipe',
      reason: 'Entrada suave opcional para abertura cinematográfica ou moderna.',
    });
    merged.push({
      id: `tm-end-${crypto.randomUUID().slice(0, 6)}`,
      timeSec: durationSec,
      kind: 'clip_end',
      confidence: 0.7,
      visualDelta: 0,
      colorShift: 0,
      isFastCut: false,
      hasActiveZoomNearby: isNearZoomKeyframe(durationSec, activeZoomKeyframes),
      label: 'Encerramento do clipe',
      reason: 'Fechamento suave opcional ao final do vídeo.',
    });
  }

  const combinedText = `${clip.title} ${clipSegments.map((s) => s.text).join(' ')}`;
  const cutDensityPerMin = Number(
    (
      sceneCutRatePerMin ||
      ((visualCutTimes.length + speechCutCount + shortGapCount * 0.5) / Math.max(1, durationSec)) * 60
    ).toFixed(2)
  );
  const isFastPaced =
    cutDensityPerMin >= 14 ||
    speechCutCount / Math.max(1, durationSec / 60) >= 16 ||
    (clip.aspectRatio === '9:16' && REACT_SHORTS_PACE_REGEX.test(combinedText));

  const refined = await refineMomentsWithOllamaIfEnabled(merged, clipSegments, clipStart, signal);
  throwIfAutoTransitionsAborted(signal);

  const midMoments = refined.filter((m) => m.kind !== 'clip_start' && m.kind !== 'clip_end');

  return {
    clipStart,
    clipEnd,
    analyzedAt: new Date().toISOString(),
    sceneCutRatePerMin: cutDensityPerMin,
    isFastPaced,
    detectedChangesCount: midMoments.length,
    dryCutsPreservedCount: 0,
    moments: refined,
  };
}
