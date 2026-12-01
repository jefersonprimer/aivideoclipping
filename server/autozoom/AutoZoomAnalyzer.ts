import crypto from 'crypto';
import fs from 'fs';
import { analyzeAudioEnergyPerSecond, extractAudio } from '../ffmpeg.ts';
import { buildSceneTimeline, scanVideoVisualStream } from '../core/SceneDetectionService.ts';
import type {
  AutoZoomAnalysisCache,
  AutoZoomAnalysisMoment,
  AutoZoomMomentKind,
  AutoZoomMovementType,
  AutoZoomTrackSample,
  Clip,
  TranscriptSegment,
} from '../types.ts';
import {
  analyzeUnifiedTracking,
  throwIfAutoZoomAborted,
  type UnifiedTrackingResult,
} from './UnifiedTrackingService.ts';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

const TOPIC_SHIFT_REGEX =
  /^(então|agora|mas|porém|contudo|olha só|o ponto é|primeiro|segundo|terceiro|resumindo|outra coisa|escuta isso|now|here'?s the thing|the truth is|wait|listen|however|actually)\b/i;

const HUMOR_REACTION_REGEX =
  /\b(haha+|hehe+|k{3,}|rsrs+|mds|meu deus|caramba|sério|mentira|impossível|absurdo|bizarro|nossa|eita|vish|wtf|no way|insane|crazy|unbelievable|omg)\b|[😂🤣💀😱😳🤯😡🤬👏🙌😬]/i;

const EMPHASIS_WORDS_REGEX =
  /\b(nunca|sempre|segredo|erro|verdade|melhor|pior|incrível|importante|exatamente|cuidado|atenção|dinheiro|milhão|milhões|resultado|regra|chave|never|always|secret|mistake|truth|important|exactly|watch out)\b|[!?]/i;

const SUSPENSE_REGEX =
  /\b(espera|calma|olha isso|presta atenção|o que acontece|adivinha|revelação|no final|de repente|silêncio|wait|watch|guess what|suddenly|what happens next)\b|\.{3}|\?$/i;

const GAMEPLAY_REGEX =
  /\b(kill|clutch|headshot|ace|boss|combo|win|vitória|derrota|explosão|gol|recorde|play|insane play|gg)\b/i;

function nearestTrackSample(
  samples: AutoZoomTrackSample[],
  relT: number
): AutoZoomTrackSample | undefined {
  if (!samples.length) return undefined;
  let best = samples[0];
  let bestDist = Math.abs(best.t - relT);
  for (let i = 1; i < samples.length; i++) {
    const d = Math.abs(samples[i].t - relT);
    if (d < bestDist) {
      best = samples[i];
      bestDist = d;
    }
  }
  return best;
}

function isNearSceneCut(t: number, sceneChanges: number[]): boolean {
  return sceneChanges.some((cutT) => Math.abs(cutT - t) <= 0.45);
}

function defaultMovementForKind(kind: AutoZoomMomentKind): AutoZoomMovementType {
  switch (kind) {
    case 'facial_reaction':
    case 'funny_expression':
      return 'reaction';
    case 'vocal_intensity':
    case 'gameplay_highlight':
      return 'dynamic';
    case 'suspense':
    case 'static_camera':
      return 'slow';
    case 'speech_start':
    case 'topic_change':
    default:
      return 'gentle';
  }
}

async function safeAudioEnergyProfile(
  mediaPath: string,
  clipStart: number,
  durationSec: number,
  hasAudio: boolean
): Promise<number[]> {
  if (!hasAudio) return [];
  const tempPath = `/tmp/az-audio-${crypto.randomUUID().slice(0, 8)}.mp3`;
  try {
    await extractAudio(mediaPath, tempPath, Math.max(0, clipStart), durationSec);
    if (!fs.existsSync(tempPath)) return [];
    return await analyzeAudioEnergyPerSecond(tempPath);
  } catch {
    return [];
  } finally {
    await fs.promises.rm(tempPath, { force: true }).catch(() => undefined);
  }
}

async function refineMomentsWithOllamaIfEnabled(
  moments: AutoZoomAnalysisMoment[],
  clipSegments: TranscriptSegment[],
  clipStart: number,
  signal?: AbortSignal
): Promise<AutoZoomAnalysisMoment[]> {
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
    .slice(0, 10)
    .map((m) => ({ id: m.id, t: m.startSec, kind: m.kind, score: m.score, reason: m.reason }));

  try {
    const res = await fetch(`${baseUrl}/api/generate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: process.env.OLLAMA_MODEL || 'qwen2.5:3b',
        stream: false,
        format: 'json',
        prompt: `Adjust confidence boost (-0.12 to +0.18) for candidate video zoom moments based on emotional/narrative impact. Respond ONLY JSON {"adjustments":[{"id":string,"delta":number,"reason":string}]}.\nTranscript:\n${transcriptLines}\nCandidates:${JSON.stringify(candidateSummary)}`,
      }),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(8000)]) : AbortSignal.timeout(8000),
    });
    if (!res.ok) return moments;
    const payload = (await res.json()) as { response?: string };
    const parsed = JSON.parse(payload.response || '{}') as {
      adjustments?: Array<{ id?: string; delta?: number; reason?: string }>;
    };
    const byId = new Map(
      (parsed.adjustments ?? [])
        .filter((a) => typeof a.id === 'string')
        .map((a) => [a.id!, a])
    );
    return moments.map((m) => {
      const adj = byId.get(m.id);
      if (!adj) return m;
      const delta = typeof adj.delta === 'number' && Number.isFinite(adj.delta) ? clamp(adj.delta, -0.15, 0.2) : 0;
      return {
        ...m,
        score: Number(clamp(m.score + delta, 0.2, 0.99).toFixed(3)),
        reason: typeof adj.reason === 'string' && adj.reason.trim() ? adj.reason.trim().slice(0, 120) : m.reason,
      };
    });
  } catch {
    return moments;
  }
}

/**
 * Multimodal Auto Zoom Analyzer:
 * Combines Unified Face/Speaker Tracking, Visual Scene/Static Scan, Audio RMS Peaks,
 * and Transcript Context to detect emotionally meaningful zoom moments (never fixed intervals).
 */
export async function analyzeClipForAutoZoom(params: {
  clip: Clip;
  mediaPath: string;
  srcWidth: number;
  srcHeight: number;
  hasAudio: boolean;
  segments: TranscriptSegment[];
  speakerTurns?: Array<{ start: number; end: number; speaker: string }>;
  existingTracking?: UnifiedTrackingResult;
  signal?: AbortSignal;
  onProgress?: (stage: 'tracking_faces' | 'analyzing_moments', pct: number, message: string) => void;
}): Promise<{ analysis: AutoZoomAnalysisCache; tracking: UnifiedTrackingResult }> {
  const {
    clip,
    mediaPath,
    srcWidth,
    srcHeight,
    hasAudio,
    segments,
    speakerTurns,
    existingTracking,
    signal,
    onProgress,
  } = params;

  const clipStart = Math.max(0, clip.startTime);
  const clipEnd = Math.max(clipStart + 0.5, clip.endTime);
  const durationSec = Math.max(0.5, clipEnd - clipStart);

  throwIfAutoZoomAborted(signal);

  const tracking =
    existingTracking ??
    (await analyzeUnifiedTracking({
      mediaPath,
      clipStart,
      clipEnd,
      srcWidth,
      srcHeight,
      segments,
      existingSplitScreen: clip.splitScreen,
      speakerTurns,
      signal,
      onProgress: (pct, msg) => onProgress?.('tracking_faces', pct, msg),
    }));

  throwIfAutoZoomAborted(signal);
  onProgress?.('analyzing_moments', 48, 'Analisando cena visual, picos de voz e emoções da fala...');

  const [visualScan, audioRmsPerSec] = await Promise.all([
    scanVideoVisualStream(mediaPath, clipStart, durationSec).catch(() => ({
      sampleFps: 1,
      frameCount: 0,
      samples: [],
    })),
    safeAudioEnergyProfile(mediaPath, clipStart, durationSec, hasAudio),
  ]);

  throwIfAutoZoomAborted(signal);
  const sceneTimeline = buildSceneTimeline(visualScan, durationSec);
  onProgress?.('analyzing_moments', 66, 'Cruzando transcrição, expressões faciais e dinâmica de áudio...');

  const clipSegments = segments
    .filter((seg) => seg.end > clipStart && seg.start < clipEnd && seg.text.trim().length > 0)
    .map((seg) => ({
      ...seg,
      relStart: clamp(seg.start - clipStart, 0, durationSec),
      relEnd: clamp(seg.end - clipStart, 0, durationSec),
    }))
    .sort((a, b) => a.relStart - b.relStart);

  const validAudio = audioRmsPerSec.filter((v) => v > -85);
  const baselineAudioDb = validAudio.length
    ? validAudio.reduce((acc, v) => acc + v, 0) / validAudio.length
    : -30;

  const rawMoments: AutoZoomAnalysisMoment[] = [];

  // 1. Speech & emotional transcript moments fused with audio intensity + face tracking
  let prevSpeaker: string | undefined;
  let prevSegEnd = 0;
  for (let i = 0; i < clipSegments.length; i++) {
    const seg = clipSegments[i];
    const txt = seg.text.trim();
    const secIdx = Math.min(Math.max(0, audioRmsPerSec.length - 1), Math.floor(seg.relStart));
    const localDb = audioRmsPerSec[secIdx] ?? baselineAudioDb;
    const dbGain = localDb - baselineAudioDb;
    const track = nearestTrackSample(tracking.trackSamples, seg.relStart + 0.15);
    const visualEvent = sceneTimeline.events[Math.min(sceneTimeline.events.length - 1, secIdx)];

    // Avoid cutting across a sudden scene transition
    const startOffset = isNearSceneCut(seg.relStart, sceneTimeline.sceneChanges) ? 0.5 : 0;
    const momentT = clamp(seg.relStart + startOffset, 0.15, Math.max(0.2, durationSec - 0.8));

    const gapSincePrev = i === 0 ? seg.relStart : seg.relStart - prevSegEnd;
    const isSpeakerChange = Boolean(seg.speaker && prevSpeaker && seg.speaker !== prevSpeaker);
    const isFunnyOrReaction = HUMOR_REACTION_REGEX.test(txt);
    const isSuspense = SUSPENSE_REGEX.test(txt);
    const isTopicChange = TOPIC_SHIFT_REGEX.test(txt);
    const isGameplay = GAMEPLAY_REGEX.test(txt);
    const hasEmphasis = EMPHASIS_WORDS_REGEX.test(txt);

    const signalSources: AutoZoomAnalysisMoment['signalSources'] = ['transcript'];
    if (track?.faceDetected) signalSources.push('visual_face');
    if (dbGain >= 3.5) signalSources.push('audio_peak');
    if (isSpeakerChange) signalSources.push('speaker_turn');

    let kind: AutoZoomMomentKind = 'speech_start';
    let score = 0.44;
    let reason = 'Início de fala relevante';

    if (isFunnyOrReaction || (track && track.activity >= 0.42 && dbGain >= 3.5)) {
      kind = isFunnyOrReaction && /\b(haha|hehe|k{3,}|rsrs)\b|[😂🤣]/i.test(txt)
        ? 'funny_expression'
        : 'facial_reaction';
      score = 0.72 + clamp(dbGain / 18, 0, 0.15) + (track?.faceDetected ? 0.08 : 0);
      reason =
        kind === 'funny_expression'
          ? 'Expressão engraçada / humor detectado'
          : 'Reação facial e vocal expressiva';
    } else if (isGameplay && (visualEvent?.motionScore ?? 0) >= 35) {
      kind = 'gameplay_highlight';
      signalSources.push('visual_motion', 'gaming_event');
      score = 0.76 + clamp((visualEvent?.motionScore ?? 40) / 300, 0, 0.16);
      reason = 'Ação intensa / destaque de gameplay';
    } else if (dbGain >= 4.5 || (hasEmphasis && dbGain >= 2.2)) {
      kind = 'vocal_intensity';
      score = 0.68 + clamp(dbGain / 16, 0, 0.2) + (hasEmphasis ? 0.08 : 0);
      reason = 'Pico de intensidade e ênfase na fala';
    } else if (isSuspense) {
      kind = 'suspense';
      score = 0.66 + (track?.faceDetected ? 0.08 : 0);
      reason = 'Momento de suspense ou expectativa';
    } else if (isTopicChange || isSpeakerChange) {
      kind = 'topic_change';
      score = 0.63 + (isSpeakerChange ? 0.12 : 0.05) + (hasEmphasis ? 0.06 : 0);
      reason = isSpeakerChange ? 'Mudança de falante com foco automático' : 'Mudança de assunto importante';
    } else if (i === 0 || gapSincePrev >= 0.65 || hasEmphasis) {
      kind = 'speech_start';
      score = 0.58 + (i === 0 ? 0.14 : 0) + (hasEmphasis ? 0.12 : 0) + clamp(dbGain / 20, 0, 0.08);
      reason = i === 0 ? 'Abertura de fala importante' : 'Retomada de fala após pausa';
    } else {
      prevSpeaker = seg.speaker ?? prevSpeaker;
      prevSegEnd = seg.relEnd;
      continue;
    }

    const spanSec = clamp(Math.min(3.4, Math.max(1.8, seg.relEnd - momentT + 0.6)), 1.6, 3.6);
    rawMoments.push({
      id: `azm_${crypto.randomUUID().slice(0, 8)}`,
      startSec: Number(momentT.toFixed(2)),
      endSec: Number(Math.min(durationSec - 0.1, momentT + spanSec).toFixed(2)),
      kind,
      score: Number(clamp(score, 0.2, 0.99).toFixed(3)),
      focusX: track?.focusX ?? 0.5,
      focusY: track?.focusY ?? 0.42,
      headTopY: track?.headTopY,
      faceHeight: track?.faceHeight,
      faceDetected: Boolean(track?.faceDetected),
      speaker: seg.speaker ?? track?.speaker,
      signalSources: [...new Set(signalSources)],
      reason,
      recommendedMovement: defaultMovementForKind(kind),
    });

    prevSpeaker = seg.speaker ?? prevSpeaker;
    prevSegEnd = seg.relEnd;
  }

  // 2. Visual facial-activity reactions & visual motion bursts (works even when transcript is sparse or muted!)
  for (let i = 1; i < tracking.trackSamples.length; i++) {
    const prev = tracking.trackSamples[i - 1];
    const cur = tracking.trackSamples[i];
    const actJump = cur.activity - prev.activity;
    const visualEvent = sceneTimeline.events[Math.min(sceneTimeline.events.length - 1, Math.floor(cur.t))];
    const secIdx = Math.min(Math.max(0, audioRmsPerSec.length - 1), Math.floor(cur.t));
    const dbGain = (audioRmsPerSec[secIdx] ?? baselineAudioDb) - baselineAudioDb;

    if (cur.t < 0.25 || cur.t > durationSec - 1.1) continue;
    if (isNearSceneCut(cur.t, sceneTimeline.sceneChanges)) continue;

    if (cur.faceDetected && (actJump >= 0.18 || (cur.activity >= 0.36 && dbGain >= 3.2))) {
      const kind: AutoZoomMomentKind = actJump >= 0.26 ? 'facial_reaction' : 'vocal_intensity';
      const score = clamp(0.64 + actJump * 0.65 + clamp(dbGain / 20, 0, 0.15), 0.5, 0.95);
      rawMoments.push({
        id: `azm_${crypto.randomUUID().slice(0, 8)}`,
        startSec: Number(cur.t.toFixed(2)),
        endSec: Number(Math.min(durationSec - 0.1, cur.t + 2.3).toFixed(2)),
        kind,
        score: Number(score.toFixed(3)),
        focusX: cur.focusX,
        focusY: cur.focusY,
        headTopY: cur.headTopY,
        faceHeight: cur.faceHeight,
        faceDetected: true,
        speaker: cur.speaker,
        signalSources: dbGain >= 3 ? ['visual_face', 'visual_motion', 'audio_peak'] : ['visual_face', 'visual_motion'],
        reason: kind === 'facial_reaction' ? 'Mudança brusca de expressão facial' : 'Pico de energia e movimento facial',
        recommendedMovement: defaultMovementForKind(kind),
      });
    } else if (!cur.faceDetected && (visualEvent?.motionScore ?? 0) >= 58) {
      rawMoments.push({
        id: `azm_${crypto.randomUUID().slice(0, 8)}`,
        startSec: Number(cur.t.toFixed(2)),
        endSec: Number(Math.min(durationSec - 0.1, cur.t + 2.2).toFixed(2)),
        kind: 'gameplay_highlight',
        score: Number(clamp(0.6 + ((visualEvent?.motionScore ?? 60) - 50) / 110, 0.55, 0.92).toFixed(3)),
        focusX: visualEvent?.focusX ?? cur.focusX,
        focusY: visualEvent?.focusY ?? cur.focusY,
        faceDetected: false,
        signalSources: dbGain >= 3 ? ['visual_motion', 'audio_peak'] : ['visual_motion'],
        reason: 'Movimento visual intenso em destaque na tela',
        recommendedMovement: 'dynamic',
      });
    }
  }

  // 3. Pure audio peaks that weren't caught by transcript words
  if (audioRmsPerSec.length >= 2) {
    for (let s = 1; s < audioRmsPerSec.length; s++) {
      const dbGain = audioRmsPerSec[s] - baselineAudioDb;
      const prevGain = audioRmsPerSec[s] - audioRmsPerSec[s - 1];
      if (dbGain < 5.0 || prevGain < 4.0) continue;
      if (s < 0.3 || s > durationSec - 1.2) continue;
      if (isNearSceneCut(s, sceneTimeline.sceneChanges)) continue;
      const track = nearestTrackSample(tracking.trackSamples, s);
      rawMoments.push({
        id: `azm_${crypto.randomUUID().slice(0, 8)}`,
        startSec: Number(s.toFixed(2)),
        endSec: Number(Math.min(durationSec - 0.1, s + 2.4).toFixed(2)),
        kind: 'vocal_intensity',
        score: Number(clamp(0.65 + dbGain / 18, 0.55, 0.94).toFixed(3)),
        focusX: track?.focusX ?? 0.5,
        focusY: track?.focusY ?? 0.42,
        headTopY: track?.headTopY,
        faceHeight: track?.faceHeight,
        faceDetected: Boolean(track?.faceDetected),
        speaker: track?.speaker,
        signalSources: track?.faceDetected ? ['audio_peak', 'visual_face'] : ['audio_peak'],
        reason: `Pico súbito de áudio (+${dbGain.toFixed(1)} dB)`,
        recommendedMovement: 'dynamic',
      });
    }
  }

  // 4. Long static camera segments (>= 3.8s without motion or scene cuts)
  let staticStart: number | null = null;
  for (let i = 0; i < sceneTimeline.events.length; i++) {
    const ev = sceneTimeline.events[i];
    if (ev.isStatic && !ev.isSceneCut) {
      if (staticStart === null) staticStart = ev.t;
    } else {
      if (staticStart !== null && ev.t - staticStart >= 3.8) {
        const midT = clamp(staticStart + 0.8, 0.4, Math.max(0.6, durationSec - 2.2));
        const track = nearestTrackSample(tracking.trackSamples, midT);
        rawMoments.push({
          id: `azm_${crypto.randomUUID().slice(0, 8)}`,
          startSec: Number(midT.toFixed(2)),
          endSec: Number(Math.min(durationSec - 0.15, midT + 3.4).toFixed(2)),
          kind: 'static_camera',
          score: 0.61,
          focusX: track?.focusX ?? 0.5,
          focusY: track?.focusY ?? 0.42,
          headTopY: track?.headTopY,
          faceHeight: track?.faceHeight,
          faceDetected: Boolean(track?.faceDetected),
          speaker: track?.speaker,
          signalSources: track?.faceDetected ? ['visual_static', 'visual_face'] : ['visual_static'],
          reason: 'Câmera estática prolongada — movimento lento para manter atenção',
          recommendedMovement: 'slow',
        });
      }
      staticStart = null;
    }
  }
  if (staticStart !== null && sceneTimeline.durationSec - staticStart >= 3.8) {
    const midT = clamp(staticStart + 0.8, 0.4, Math.max(0.6, durationSec - 2.2));
    const track = nearestTrackSample(tracking.trackSamples, midT);
    rawMoments.push({
      id: `azm_${crypto.randomUUID().slice(0, 8)}`,
      startSec: Number(midT.toFixed(2)),
      endSec: Number(Math.min(durationSec - 0.15, midT + 3.4).toFixed(2)),
      kind: 'static_camera',
      score: 0.61,
      focusX: track?.focusX ?? 0.5,
      focusY: track?.focusY ?? 0.42,
      headTopY: track?.headTopY,
      faceHeight: track?.faceHeight,
      faceDetected: Boolean(track?.faceDetected),
      speaker: track?.speaker,
      signalSources: track?.faceDetected ? ['visual_static', 'visual_face'] : ['visual_static'],
      reason: 'Câmera estática prolongada — movimento lento para manter atenção',
      recommendedMovement: 'slow',
    });
  }

  // Merge moments falling within 1.1s of each other keeping the strongest fused signal
  rawMoments.sort((a, b) => b.score - a.score);
  const consolidated: AutoZoomAnalysisMoment[] = [];
  for (const cand of rawMoments) {
    const near = consolidated.find((existing) => Math.abs(existing.startSec - cand.startSec) < 1.15);
    if (!near) {
      consolidated.push(cand);
    } else {
      near.signalSources = [...new Set([...near.signalSources, ...cand.signalSources])];
      near.score = Number(Math.min(0.99, near.score + 0.04).toFixed(3));
    }
  }

  // Guarantee at least one intelligent anchor if video has faces/speech but didn't cross strict spikes
  if (consolidated.length === 0 && durationSec >= 2.2) {
    const midTrack = nearestTrackSample(tracking.trackSamples, durationSec * 0.35);
    consolidated.push({
      id: `azm_${crypto.randomUUID().slice(0, 8)}`,
      startSec: Number(Math.min(durationSec - 1.5, Math.max(0.35, durationSec * 0.25)).toFixed(2)),
      endSec: Number(Math.min(durationSec - 0.15, Math.max(2.0, durationSec * 0.25 + 2.6)).toFixed(2)),
      kind: midTrack?.faceDetected ? 'speech_start' : 'static_camera',
      score: 0.56,
      focusX: midTrack?.focusX ?? 0.5,
      focusY: midTrack?.focusY ?? 0.42,
      headTopY: midTrack?.headTopY,
      faceHeight: midTrack?.faceHeight,
      faceDetected: Boolean(midTrack?.faceDetected),
      speaker: midTrack?.speaker,
      signalSources: midTrack?.faceDetected ? ['visual_face', 'visual_static'] : ['visual_static'],
      reason: 'Enquadramento progressivo para retenção inicial',
      recommendedMovement: 'gentle',
    });
  }

  const enriched = await refineMomentsWithOllamaIfEnabled(
    consolidated,
    clipSegments,
    clipStart,
    signal
  );

  enriched.sort((a, b) => a.startSec - b.startSec);

  return {
    analysis: {
      clipStart,
      clipEnd,
      analyzedAt: new Date().toISOString(),
      srcWidth,
      srcHeight,
      avgMotionScore: sceneTimeline.avgMotionScore,
      staticRatio: sceneTimeline.staticRatio,
      facesDetectedCount: tracking.facesDetectedCount,
      trackSamples: tracking.trackSamples,
      moments: enriched,
    },
    tracking,
  };
}
