import type { AudioEventTimeline } from '../core/AudioTranscriptionService.ts';
import type { SceneTimeline } from '../core/SceneDetectionService.ts';
import type { TranscriptSegment } from '../types.ts';

export interface SecondHookSignal {
  t: number;
  hookScore: number; // 0..100
  reasons: string[];
  hookText?: string;
}

const HOOK_PATTERNS: Array<{ regex: RegExp; weight: number; label: string }> = [
  {
    regex: /\b(nunca|jamais|pare de|o maior erro|ninguem te conta|ninguém te conta|segredo|revelacao|revelação|descobri)\b/i,
    weight: 30,
    label: 'afirmação de alto impacto / revelação',
  },
  {
    regex: /\b(voce sabia|você sabia|por que|como assim|sera que|será que|o que acontece|adivinha|imagina se)\b|\?/i,
    weight: 24,
    label: 'pergunta geradora de curiosidade',
  },
  {
    regex: /\b(polemica|polêmica|impopular|verdade dura|mentira|errado|absurdo|discordo|surreal|inacreditavel|inacreditável)\b/i,
    weight: 26,
    label: 'afirmação polêmica / opinativa',
  },
  {
    regex: /\b(um dia|teve uma vez|aconteceu comigo|lembro quando|a historia|a história|no meio da|de repente|inesperado)\b/i,
    weight: 22,
    label: 'abertura narrativa envolvente',
  },
  {
    regex: /\b(uau|nossa|meu deus|caramba|olha isso|eita|chocante|insano|genial|incrivel|incrível)\b|!/i,
    weight: 20,
    label: 'reação emocional / ênfase',
  },
];

export function detectHooksTimeline(params: {
  durationSec: number;
  segments: TranscriptSegment[];
  audio: AudioEventTimeline;
  scene: SceneTimeline;
}): SecondHookSignal[] {
  const { durationSec, segments, audio, scene } = params;
  const totalSec = Math.max(1, Math.ceil(durationSec));
  const timeline: SecondHookSignal[] = [];

  for (let sec = 0; sec < totalSec; sec++) {
    const a = audio?.events?.[sec];
    const v = scene?.events?.[sec];
    const segs = segments.filter((s) => s.end > sec - 0.3 && s.start < sec + 2.2);
    const text = segs.map((s) => s.text.trim()).join(' ').trim();

    let score = 0;
    const reasons: string[] = [];

    for (const pat of HOOK_PATTERNS) {
      if (text && pat.regex.test(text)) {
        score += pat.weight;
        reasons.push(pat.label);
      }
    }

    // Acoustic hook cues (vocal jump, laughter, sudden surge after quiet setup)
    const prevSilence = sec >= 1 && audio?.events?.[sec - 1]?.isSilence;
    if (prevSilence && a && !a.isSilence && a.energyScore >= 32) {
      score += 18;
      reasons.push('entrada vocal forte após pausa');
    }
    if (a?.screamBurst) {
      score += 24;
      reasons.push('pico vocal intenso');
    } else if (a?.laughterCadence) {
      score += 20;
      reasons.push('risada ou reação espontânea');
    } else if ((a?.spikeScore ?? 0) >= 38) {
      score += 16;
      reasons.push('mudança brusca de entonação');
    }

    // Visual hook cues (non-choppy visual impact or motion onset)
    const nearbyCuts = (scene?.events ?? [])
      .slice(Math.max(0, sec - 2), Math.min(totalSec, sec + 3))
      .filter((e) => e.isSceneCut).length;

    if (v?.isSceneCut && nearbyCuts <= 2 && (v.motionScore >= 25 || (a?.spikeScore ?? 0) >= 24)) {
      score += 14;
      reasons.push('transição visual marcante');
    } else if ((v?.motionScore ?? 0) >= 48) {
      score += 14;
      reasons.push('movimento visual expressivo');
    }

    timeline.push({
      t: sec,
      hookScore: Math.round(Math.max(0, Math.min(100, score))),
      reasons: [...new Set(reasons)].slice(0, 3),
      hookText: text ? text.slice(0, 120) : undefined,
    });
  }

  return timeline;
}

/**
 * Finds the strongest chronological entry hook within a clip candidate window without
 * reordering footage out of sequence. If a compelling hook starts partway into an explanation,
 * selects that onset (keeping minimal lead-in context when needed).
 */
export function selectBestHookInsideWindow(
  hooks: SecondHookSignal[],
  windowStart: number,
  windowEnd: number
): SecondHookSignal | undefined {
  const s = Math.max(0, Math.floor(windowStart));
  const e = Math.min(hooks.length, Math.ceil(windowEnd));
  const slice = hooks.slice(s, e);
  if (!slice.length) return undefined;
  return [...slice].sort((a, b) => b.hookScore - a.hookScore)[0];
}
