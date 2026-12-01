import {
  detectAudioEvents,
  type AudioEventTimeline,
} from '../core/AudioTranscriptionService.ts';
import {
  buildSceneTimeline,
  scanVideoVisualStream,
  type SceneTimeline,
} from '../core/SceneDetectionService.ts';
import {
  detectSpeakersAndFacesForWindow,
  type TrackedFaceCluster,
} from '../core/SpeakerDetectionService.ts';
import { understandLongVideoContent } from '../longvideo/ContentUnderstandingService.ts';
import { detectHooksTimeline } from '../longvideo/HookDetectionService.ts';
import type { TranscriptSegment } from '../types.ts';

export interface AutoHookContentAnalysis {
  mainTopic: string;
  hookType: 'impacto' | 'curiosidade' | 'revelação' | 'humor' | 'história' | 'opinião' | 'visual';
  tone: string;
  contentType: string;
  keywords: string[];
  candidateQuotes: Array<{ text: string; score: number; start: number; angle: 'impact' | 'curiosity' | 'summary' }>;
  bestFrameTime: number;
  faces: TrackedFaceCluster[];
  speakerCount: number;
  summary: string;
}

const STOPWORDS = new Set([
  'para', 'como', 'mais', 'muito', 'esse', 'essa', 'isso', 'aqui', 'voce', 'você',
  'porque', 'quando', 'onde', 'quem', 'qual', 'tudo', 'nada', 'fazer', 'sobre',
  'entre', 'depois', 'antes', 'ainda', 'entao', 'então', 'mesmo', 'agora', 'sempre',
  'nunca', 'pode', 'vai', 'sao', 'são', 'com', 'sem', 'uma', 'uns', 'umas', 'dos',
  'das', 'nos', 'nas', 'por', 'que', 'nao', 'não', 'sim', 'the', 'and', 'for',
  'that', 'with', 'this', 'you', 'are', 'from', 'they', 'have', 'what', 'when',
]);

function extractTopKeywords(segments: TranscriptSegment[]): string[] {
  const counts = new Map<string, number>();
  for (const seg of segments) {
    const tokens = seg.text
      .toLowerCase()
      .replace(/[^a-z0-9áàâãéêíóôõúç\s-]/gi, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4 && !STOPWORDS.has(w));
    for (const tok of tokens) {
      counts.set(tok, (counts.get(tok) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([word]) => word);
}

function classifySentenceHookAngle(text: string): {
  angle: 'impact' | 'curiosity' | 'summary';
  hookType: AutoHookContentAnalysis['hookType'];
  bonus: number;
} {
  const lower = text.toLowerCase();
  if (/\?|\b(por que|como|qual|será|você sabia|adivinha|o que acontece|why|how|what if|did you know)\b/.test(lower)) {
    return { angle: 'curiosity', hookType: 'curiosidade', bonus: 26 };
  }
  if (/\b(segredo|descobri|revelação|ninguém conta|verdade|na verdade|bastidores|secret|truth|actually|nobody tells|revealed)\b/.test(lower)) {
    return { angle: 'impact', hookType: 'revelação', bonus: 28 };
  }
  if (/\b(nunca|jamais|maior erro|pare de|impossível|mudando tudo|mudou tudo|absurdo|choque|never|biggest mistake|stop doing|impossible|changing everything|changed everything)\b/.test(lower)) {
    return { angle: 'impact', hookType: 'impacto', bonus: 25 };
  }
  if (/\b(engraçad|ri|rir|piada|pior|perrengue|mico|zoeira|funny|hilarious|worst|laugh)\b/.test(lower)) {
    return { angle: 'curiosity', hookType: 'humor', bonus: 22 };
  }
  if (/\b(aconteceu|lembro|história|um dia|quando eu|de repente|inesperado|happened|remember|story|suddenly|unexpected)\b/.test(lower)) {
    return { angle: 'curiosity', hookType: 'história', bonus: 21 };
  }
  if (/\b(acho que|na minha opinião|discordo|polêmic|erro|problema|i think|in my opinion|unpopular|mistake|problem)\b/.test(lower)) {
    return { angle: 'impact', hookType: 'opinião', bonus: 19 };
  }
  return { angle: 'summary', hookType: 'impacto', bonus: 10 };
}

function capitalizeFirst(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

/**
 * Analyzes a video window (or full project range) across transcript semantics,
 * acoustic cues, scene transitions, and speaker face locations to ground Auto Hook generation.
 */
export async function analyzeClipForAutoHook(params: {
  mediaPath?: string;
  hasAudio?: boolean;
  startTime: number;
  endTime: number;
  segments: TranscriptSegment[];
  moduleHint?: 'clip_long_video' | 'gaming' | 'talking_edit' | 'standard';
  existingFaces?: TrackedFaceCluster[];
  existingAudio?: AudioEventTimeline;
  existingScene?: SceneTimeline;
}): Promise<AutoHookContentAnalysis> {
  const {
    mediaPath,
    hasAudio = true,
    startTime,
    endTime,
    segments,
    moduleHint = 'standard',
    existingFaces,
    existingAudio,
    existingScene,
  } = params;

  const durationSec = Math.max(2, endTime - startTime);
  const windowSegs = segments
    .filter((s) => s.end > startTime && s.start < endTime)
    .map((s) => ({
      ...s,
      start: Math.max(0, s.start - startTime),
      end: Math.min(durationSec, s.end - startTime),
    }));

  let audio = existingAudio;
  let scene = existingScene;
  let faces: TrackedFaceCluster[] = existingFaces ?? [];
  let speakerCount = faces.length || 1;

  if (mediaPath && (!audio || !scene || !existingFaces)) {
    const scanDur = Math.min(durationSec, 45);
    const [aRes, visualScan] = await Promise.all([
      audio
        ? Promise.resolve(audio)
        : detectAudioEvents(mediaPath, startTime, scanDur, hasAudio).catch(() => undefined),
      scene
        ? Promise.resolve(undefined)
        : scanVideoVisualStream(mediaPath, startTime, scanDur).catch(() => undefined),
    ]);

    if (!audio && aRes) audio = aRes;
    if (!scene && visualScan) scene = buildSceneTimeline(visualScan, scanDur);

    if (!existingFaces && visualScan) {
      const spRes = await detectSpeakersAndFacesForWindow({
        mediaPath,
        startTime,
        durationSec: scanDur,
        visualScan,
        segments: windowSegs,
        maxSampleFrames: 5,
      }).catch(() => undefined);
      if (spRes) {
        faces = spRes.faces;
        speakerCount = Math.max(1, spRes.estimatedSpeakerCount);
      }
    }
  }

  const safeAudio: AudioEventTimeline =
    audio && Array.isArray(audio.events) && audio.events.length > 0
      ? audio
      : {
          durationSec,
          baselineRmsDb: -24,
          speechActiveRatio: windowSegs.length ? 0.65 : 0.1,
          events: Array.from({ length: Math.max(2, Math.ceil(durationSec)) }, (_, t) => ({
            t,
            rmsDb: -24,
            peakDb: -12,
            voiceDb: -22,
            spikeScore: 15,
            screamBurst: false,
            laughterCadence: false,
            energyScore: 35,
            isSilence: false,
          })),
          silenceGaps: [],
        };

  const safeScene: SceneTimeline =
    scene && Array.isArray(scene.events) && scene.events.length > 0
      ? scene
      : {
          durationSec,
          avgMotionScore: 18,
          staticRatio: 0.4,
          sceneChanges: [],
          sceneCutRatePerMin: 2,
          events: Array.from({ length: Math.max(2, Math.ceil(durationSec)) }, (_, t) => ({
            t,
            motionScore: 18,
            sceneCutScore: 10,
            isSceneCut: false,
            avgLumaDelta: 8,
            focusX: 0.5,
            focusY: 0.48,
            isStatic: false,
          })),
        };

  const hookTimeline = detectHooksTimeline({
    durationSec: safeScene.durationSec,
    segments: windowSegs,
    audio: safeAudio,
    scene: safeScene,
  });

  const understanding = understandLongVideoContent({
    durationSec: safeScene.durationSec,
    segments: windowSegs,
    audio: safeAudio,
    scene: safeScene,
    speakers: {
      hasFaces: faces.length > 0,
      estimatedSpeakerCount: speakerCount,
      hasCornerWebcamOverlay: faces.some((f) => f.isCornerOverlay),
      faces,
      usedVisionWorker: false,
      dominantFocusX: faces[0]?.cx ?? 0.5,
      dominantFocusY: faces[0]?.cy ?? 0.48,
    },
  });

  const keywords = extractTopKeywords(windowSegs);
  const scoredQuotes: AutoHookContentAnalysis['candidateQuotes'] = [];

  for (const seg of windowSegs) {
    const clean = seg.text.trim();
    if (clean.split(/\s+/).length < 3) continue;
    const { angle, bonus } = classifySentenceHookAngle(clean);
    const nearbySignal = hookTimeline.find((h) => Math.abs(h.t - seg.start) <= 1.5);
    const acousticBonus = nearbySignal ? nearbySignal.hookScore * 0.45 : 0;
    const score = Math.round(Math.min(100, 42 + bonus + acousticBonus));
    scoredQuotes.push({
      text: clean,
      score,
      start: Number((startTime + seg.start).toFixed(2)),
      angle,
    });
  }

  scoredQuotes.sort((a, b) => b.score - a.score);

  const topHook = scoredQuotes[0];
  const dominantClass = topHook
    ? classifySentenceHookAngle(topHook.text).hookType
    : moduleHint === 'gaming'
      ? 'impacto'
      : windowSegs.length === 0
        ? 'visual'
        : 'curiosidade';

  const bestPeakSignal = [...hookTimeline].sort((a, b) => b.hookScore - a.hookScore)[0];
  const bestFrameTime = Number(
    (startTime + Math.min(Math.max(0.4, durationSec - 0.5), bestPeakSignal ? bestPeakSignal.t + 0.35 : durationSec * 0.25)).toFixed(2)
  );

  const mainTopic = keywords.length >= 2
    ? capitalizeFirst(`${keywords[0]} e ${keywords[1]}`)
    : keywords.length === 1
      ? capitalizeFirst(keywords[0])
      : moduleHint === 'gaming'
        ? 'Momento decisivo de gameplay'
        : 'Destaque principal do vídeo';

  const tone =
    moduleHint === 'gaming'
      ? 'energético e competitivo'
      : safeAudio.events.some((e) => e.laughterCadence)
        ? 'descontraído e engraçado'
        : dominantClass === 'opinião' || dominantClass === 'revelação'
          ? 'direto e provocativo'
          : understanding.contentType === 'educational' || understanding.contentType === 'lecture'
            ? 'didático e esclarecedor'
            : 'envolvente e natural';

  const summary =
    topHook?.text.slice(0, 140) ||
    (keywords.length
      ? `Destaques sobre ${keywords.slice(0, 3).join(', ')}.`
      : 'Trecho selecionado pela combinação de fala, emoção vocal e dinamismo visual.');

  return {
    mainTopic,
    hookType: dominantClass,
    tone,
    contentType:
      moduleHint === 'gaming'
        ? 'gameplay'
        : moduleHint === 'talking_edit'
          ? 'talking'
          : understanding.contentType,
    keywords,
    candidateQuotes: scoredQuotes.slice(0, 6),
    bestFrameTime,
    faces,
    speakerCount,
    summary,
  };
}
