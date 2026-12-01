import test from 'node:test';
import assert from 'node:assert/strict';
import type { TranscriptSegment } from './types.ts';
import { rulesContentAnalysisProvider, selectClipsFromEnergyProfile } from './providers.ts';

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
