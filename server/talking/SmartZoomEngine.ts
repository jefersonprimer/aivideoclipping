import crypto from 'crypto';
import type { AudioEventTimeline } from '../core/AudioTranscriptionService.ts';
import type { SecondHookSignal } from '../longvideo/HookDetectionService.ts';
import type {
  SmartZoomIntensity,
  TalkingVideoType,
  TalkingZoomKeyframe,
  TranscriptSegment,
} from '../types.ts';

function peakZoomForIntensity(
  intensity: SmartZoomIntensity,
  signalStrength: number
): number {
  switch (intensity) {
    case 'off':
      return 1;
    case 'light':
      return 1.07;
    case 'strong':
      return 1.18;
    case 'dynamic':
      return Number((1.08 + Math.min(1, signalStrength / 100) * 0.11).toFixed(2));
    case 'medium':
    default:
      return 1.12;
  }
}

/**
 * Generates non-excessive, face-centered zoom keyframes on emphasis points, questions,
 * topic shifts, hooks, and acoustic reactions.
 */
export function generateSmartZoomKeyframes(params: {
  clipStart: number;
  clipEnd: number;
  intensity: SmartZoomIntensity;
  talkingType: TalkingVideoType;
  segments: TranscriptSegment[];
  audio?: AudioEventTimeline;
  hooks?: SecondHookSignal[];
  faceFocusX?: number;
  faceFocusY?: number;
}): TalkingZoomKeyframe[] {
  const {
    clipStart,
    clipEnd,
    intensity,
    talkingType,
    segments,
    audio,
    hooks = [],
    faceFocusX = 0.5,
    faceFocusY = 0.42,
  } = params;

  if (intensity === 'off') return [];

  const duration = Math.max(1, clipEnd - clipStart);
  const minGap = intensity === 'strong' || intensity === 'dynamic' ? 3.5 : 5.0;
  const maxKeyframes = Math.max(1, Math.min(8, Math.floor(duration / minGap)));

  const candidateMoments: Array<{
    t: number;
    score: number;
    label: string;
    reason: string;
  }> = [];

  for (const seg of segments) {
    if (seg.end <= clipStart || seg.start >= clipEnd) continue;
    const relT = Math.max(0.2, seg.start - clipStart);
    const txt = seg.text.trim();
    if (!txt) continue;

    let score = 20;
    let label = 'Ênfase';
    let reason = 'Ênfase discursiva';

    if (/\?/.test(txt)) {
      score += 34;
      label = 'Pergunta';
      reason = 'Pergunta direta ao público';
    } else if (/!/.test(txt) || /\b(nunca|sempre|segredo|erro|verdade|melhor|pior|agora)\b/i.test(txt)) {
      score += 30;
      label = 'Destaque';
      reason = 'Palavra de alto impacto';
    } else if (/^(então|agora|porém|mas|primeiro|segundo|terceiro|resumo)/i.test(txt)) {
      score += 24;
      label = 'Transição';
      reason = 'Mudança de tópico';
    } else if (talkingType === 'educational' && /\d+/.test(txt)) {
      score += 26;
      label = 'Dado-chave';
      reason = 'Dado ou etapa numérica';
    }

    const sec = Math.max(0, Math.min((audio?.events.length ?? 1) - 1, Math.floor(relT)));
    const a = audio?.events[sec];
    if (a?.spikeScore && a.spikeScore >= 32) {
      score += Math.round(a.spikeScore * 0.4);
      reason = 'Pico de energia na voz';
    }
    if (a?.laughterCadence) {
      score += 28;
      label = 'Reação';
      reason = 'Reação espontânea / risada';
    }

    const h = hooks[sec];
    if (h && h.hookScore >= 45) {
      score += 25;
      label = 'Hook';
      reason = h.reasons[0] || 'Momento de retenção';
    }

    candidateMoments.push({ t: relT, score, label, reason });
  }

  // Ensure even short videos without strong punctuation get a subtle engagement zoom
  if (!candidateMoments.length && duration >= 4) {
    candidateMoments.push({
      t: Number((duration * 0.25).toFixed(2)),
      score: 48,
      label: 'Ênfase inicial',
      reason: 'Abertura dinâmica para retenção',
    });
  }

  candidateMoments.sort((a, b) => b.score - a.score);
  const selected: TalkingZoomKeyframe[] = [];

  for (const cand of candidateMoments) {
    if (selected.length >= maxKeyframes) break;
    if (selected.some((item) => Math.abs(item.start - cand.t) < minGap)) continue;

    const zoomStart = Math.max(0.2, Number((cand.t - 0.15).toFixed(2)));
    const span = intensity === 'light' ? 2.4 : intensity === 'strong' ? 2.8 : 2.5;
    const zoomEnd = Math.min(duration - 0.1, Number((zoomStart + span).toFixed(2)));
    if (zoomEnd - zoomStart < 1.0) continue;

    selected.push({
      id: `zm-${crypto.randomUUID().slice(0, 6)}`,
      start: zoomStart,
      end: zoomEnd,
      peakZoom: peakZoomForIntensity(intensity, cand.score),
      focusX: Number(Math.max(0.25, Math.min(0.75, faceFocusX)).toFixed(3)),
      focusY: Number(Math.max(0.22, Math.min(0.68, faceFocusY)).toFixed(3)),
      label: cand.label,
      reason: cand.reason,
      enabled: true,
    });
  }

  return selected.sort((a, b) => a.start - b.start);
}

/**
 * Builds a single smooth FFmpeg zoom factor expression z(t) over edited timeline [t]
 * combining enabled keyframes with smooth raised-cosine ease-in / ease-out envelopes.
 */
export function buildZoomFactorExpression(keyframes: TalkingZoomKeyframe[]): string {
  const active = keyframes.filter((k) => k.enabled && k.peakZoom > 1.005 && k.end > k.start);
  if (!active.length) return '1';
  const terms = active.slice(0, 8).map((k) => {
    const amp = (k.peakZoom - 1).toFixed(3);
    const s = k.start.toFixed(2);
    const e = k.end.toFixed(2);
    const dur = Math.max(0.3, k.end - k.start).toFixed(2);
    return `if(between(t,${s},${e}),${amp}*sin(PI*(t-${s})/${dur}),0)`;
  });
  return `1+${terms.join('+')}`;
}
