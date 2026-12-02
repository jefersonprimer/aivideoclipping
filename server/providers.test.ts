import test from 'node:test';
import assert from 'node:assert/strict';
import type { TranscriptSegment } from './types.ts';
import { rulesContentAnalysisProvider, selectClipsFromEnergyProfile } from './providers.ts';
import { rankLongVideoMoments } from './longvideo/MomentRankingService.ts';
import type { MultimodalLongVideoAnalysis } from './longvideo/LongVideoAnalyzer.ts';

const segments: TranscriptSegment[] = [
  { id: '1', start: 0, end: 3, text: 'Hoje vou contar um segredo importante!', words: [] },
  { id: '2', start: 3, end: 7, text: 'A primeira coisa é planejar bem.', words: [] },
  { id: '3', start: 10, end: 14, text: 'E esse resultado mudou tudo?', words: [] },
];

test('regras selecionam momentos dentro da duração e retornam campos válidos', async () => {
  const clips = await rulesContentAnalysisProvider.suggestClips(segments, 20, {
    targetClips: 2, minDurationSec: 4, maxDurationSec: 8, language: 'pt-BR',
  });
  assert.equal(clips.length, 2);
  for (const clip of clips) {
    assert.ok(clip.start >= 0 && clip.end <= 20 && clip.end - clip.start >= 2);
    assert.ok(clip.score >= 1 && clip.score <= 100);
    assert.ok(clip.title && clip.reason);
  }
});

test('análise por regras informa quando a transcrição está vazia', async () => {
  await assert.rejects(() => rulesContentAnalysisProvider.suggestClips([], 10, {
    targetClips: 1, minDurationSec: 4, maxDurationSec: 8, language: 'pt-BR',
  }), /Não há falas transcritas/);
});

test('análise por energia de áudio seleciona picos sem sobreposição', () => {
  const profile = [
    -50, -50, -50, -12, -10, -14, -11, -55, -55, -55,
    -55, -55, -55, -15, -9, -13, -12, -52, -52, -52,
  ];
  const clips = selectClipsFromEnergyProfile(profile, 20, {
    targetClips: 2,
    minDurationSec: 3,
    maxDurationSec: 5,
  });
  assert.equal(clips.length, 2);
  for (const clip of clips) {
    assert.ok(clip.start >= 0 && clip.end <= 20 && clip.end > clip.start);
    assert.ok(clip.score >= 55 && clip.score <= 96);
  }
});

test('momentsPrompt com intenção cômica prioriza momentos engraçados no ranking', () => {
  const durationSec = 4;
  const mockAnalysis: MultimodalLongVideoAnalysis = {
    version: 2,
    mediaId: 'test-media',
    startTime: 0,
    endTime: durationSec,
    durationSec,
    createdAt: new Date().toISOString(),
    audio: {
      durationSec,
      baselineRmsDb: -24,
      speechActiveRatio: 1,
      silenceGaps: [],
      events: [
        { t: 0, rmsDb: -22, peakDb: -12, voiceDb: -22, spikeScore: 20, screamBurst: false, laughterCadence: false, energyScore: 45, isSilence: false },
        { t: 1, rmsDb: -22, peakDb: -12, voiceDb: -22, spikeScore: 22, screamBurst: false, laughterCadence: true, energyScore: 48, isSilence: false },
        { t: 2, rmsDb: -24, peakDb: -15, voiceDb: -24, spikeScore: 10, screamBurst: false, laughterCadence: false, energyScore: 30, isSilence: false },
        { t: 3, rmsDb: -24, peakDb: -15, voiceDb: -24, spikeScore: 10, screamBurst: false, laughterCadence: false, energyScore: 30, isSilence: false },
      ],
    },
    scene: {
      durationSec,
      avgMotionScore: 25,
      staticRatio: 0,
      sceneChanges: [],
      sceneCutRatePerMin: 0,
      events: Array.from({ length: durationSec }, (_, t) => ({
        t,
        motionScore: 25,
        sceneCutScore: 5,
        isSceneCut: false,
        avgLumaDelta: 4,
        focusX: 0.5,
        focusY: 0.5,
        isStatic: false,
      })),
    },
    speakers: {
      hasFaces: true,
      estimatedSpeakerCount: 1,
      hasCornerWebcamOverlay: false,
      faces: [],
      usedVisionWorker: false,
      dominantFocusX: 0.5,
      dominantFocusY: 0.5,
    },
    understanding: {
      contentType: 'entertainment',
      confidence: 0.9,
      keywords: [],
      topicBoundaries: [],
      questionDensity: 0,
      speechDensity: 1,
      categoryWeights: {
        interesting: 1,
        funny: 1,
        controversial: 1,
        emotional: 1,
        educational: 1,
        storytelling: 1,
        epic: 1,
      },
    },
    hooks: Array.from({ length: durationSec }, (_, t) => ({
      t,
      hookScore: 25,
      reasons: [],
    })),
  };

  const mockSegments: TranscriptSegment[] = [
    { id: 'a', start: 0, end: 1.2, text: 'Hoje vamos falar sobre planejamento.', words: [] },
    { id: 'b', start: 1.2, end: 2.5, text: 'kkkk isso foi uma piada absurda!', words: [] },
  ];

  const withoutPrompt = rankLongVideoMoments(mockAnalysis, mockSegments, {
    categories: ['interesting', 'funny', 'educational'],
    intensity: 'medium',
  });
  const withPrompt = rankLongVideoMoments(mockAnalysis, mockSegments, {
    categories: ['interesting', 'funny', 'educational'],
    intensity: 'medium',
    momentsPrompt: 'compile todos os momentos mais engraçados',
  });

  assert.equal(withPrompt[1].category, 'funny');
  assert.ok(withPrompt[1].relevanceScore > withoutPrompt[1].relevanceScore);
});

