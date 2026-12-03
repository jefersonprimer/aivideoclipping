import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzeClipContentForTitles,
  generateTitlesForClip,
  type TitleGenerationProvider,
} from './TitleGeneratorService.ts';
import type { Clip, MediaFile, Project, TranscriptSegment } from '../types.ts';

function makeBaseClip(overrides: Partial<Clip> = {}): Clip {
  return {
    id: 'clip-test-1',
    projectId: 'proj-test-1',
    mediaId: 'media-test-1',
    title: 'Corte 1',
    reason: 'Pico de reação e humor durante vídeo na Amazônia',
    score: 88,
    startTime: 40,
    endTime: 72,
    aspectRatio: '9:16',
    framingMode: 'smart_layout',
    cropOffsetX: 0.5,
    subtitleStyle: {
      enabled: true,
      presetId: 'viral-bold',
      fontFamily: 'DejaVu Sans',
      fontSize: 56,
      primaryColor: '#FFFFFF',
      highlightColor: '#FACC15',
      outlineColor: '#000000',
      backgroundBox: false,
      backgroundColor: '#000000',
      position: 'bottom',
      wordHighlight: true,
      uppercase: true,
    },
    renderStatus: 'idle',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

const sampleSegments: TranscriptSegment[] = [
  {
    id: 'seg-before',
    start: 28,
    end: 39,
    text: 'Antes disso o Brino abriu o vídeo mostrando um rapaz tentando construir uma cabana na Amazônia.',
    words: [],
  },
  {
    id: 'seg-1',
    start: 40,
    end: 50,
    text: 'Mano, olha o telhado que esse cara improvisou no meio da floresta!',
    words: [],
  },
  {
    id: 'seg-2',
    start: 50,
    end: 62,
    text: 'Eu não tô acreditando que a chuva derrubou tudo bem na hora que ele ia dormir, haha!',
    words: [],
  },
  {
    id: 'seg-3',
    start: 62,
    end: 72,
    text: 'Por que ninguém avisou ele antes? Que reação bizarra!',
    words: [],
  },
  {
    id: 'seg-after',
    start: 73,
    end: 84,
    text: 'Logo depois ele começou a rir e decidiu refazer a parede inteira com bambu.',
    words: [],
  },
];

const sampleProject: Project = {
  id: 'proj-test-1',
  name: 'React do Brino na Amazônia',
  description: '',
  language: 'pt-BR',
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

const sampleMedia: MediaFile = {
  id: 'media-test-1',
  projectId: 'proj-test-1',
  originalFilename: 'brino_reagindo_cabana_amazonia_1080p.mp4',
  mimeType: 'video/mp4',
  relativePath: 'uploads/test.mp4',
  sizeBytes: 1000,
  durationSec: 180,
  width: 1920,
  height: 1080,
  fps: 30,
  videoCodec: 'h264',
  audioCodec: 'aac',
  hasAudio: true,
  createdAt: '2026-12-01T10:00:00.000Z',
};

test('analyzeClipContentForTitles extracts transcript quotes, entities, emotions, and before/after context', () => {
  const result = analyzeClipContentForTitles({
    clip: makeBaseClip(),
    segments: sampleSegments,
    media: sampleMedia,
    project: sampleProject,
  });

  assert.equal(result.analysis.hasTranscript, true);
  assert.equal(result.analysis.usedBeforeAfterContext, true);
  assert.ok(result.beforeExcerpt.includes('Brino'));
  assert.ok(result.afterExcerpt.includes('bambu'));
  assert.ok(result.analysis.memorableQuotes.length >= 1);
  assert.ok(result.analysis.emotions.length >= 1);
  assert.ok(result.analysis.detectedEntities.some((e) => /Brino|Amazônia/i.test(e)));
});

test('generateTitlesForClip produces 5 to 10 diverse scored suggestions with valid 0-100 rubric', async () => {
  const state = await generateTitlesForClip({
    clip: makeBaseClip(),
    segments: sampleSegments,
    media: sampleMedia,
    project: sampleProject,
    mode: 'balanced',
    count: 7,
    attemptSeed: 1,
  });

  assert.ok(state.suggestions.length >= 5 && state.suggestions.length <= 10);
  const styles = new Set(state.suggestions.map((s) => s.style));
  assert.ok(styles.size >= 4, 'Expected at least 4 distinct title styles');
  assert.equal(state.suggestions[0].recommended, true);

  for (let i = 0; i < state.suggestions.length; i++) {
    const item = state.suggestions[i];
    const sum =
      item.breakdown.relevance +
      item.breakdown.curiosity +
      item.breakdown.clarity +
      item.breakdown.originality +
      item.breakdown.engagement;
    assert.equal(item.score, sum);
    assert.ok(item.breakdown.relevance >= 0 && item.breakdown.relevance <= 30);
    assert.ok(item.breakdown.curiosity >= 0 && item.breakdown.curiosity <= 25);
    assert.ok(item.breakdown.clarity >= 0 && item.breakdown.clarity <= 20);
    assert.ok(item.breakdown.originality >= 0 && item.breakdown.originality <= 15);
    assert.ok(item.breakdown.engagement >= 0 && item.breakdown.engagement <= 10);
    if (i > 0) {
      assert.ok(state.suggestions[i - 1].score >= item.score);
    }
  }
});

test('generateTitlesForClip enforces shorter mode length limits and rejects empty generic clickbait', async () => {
  const badProvider: TitleGenerationProvider = {
    id: 'mock-bad-clickbait',
    label: 'Mock Provider',
    isAvailable: () => true,
    async generateCandidates() {
      return [
        { title: 'VOCÊ NÃO VAI ACREDITAR NISSO!', style: 'surprise' },
        { title: 'NINGUÉM ESPERAVA POR ISSO!', style: 'curiosity' },
        { title: 'Brino reage ao telhado improvisado na Amazônia', style: 'direct' },
      ];
    },
  };

  const state = await generateTitlesForClip({
    clip: makeBaseClip(),
    segments: sampleSegments,
    media: sampleMedia,
    project: sampleProject,
    mode: 'shorter',
    count: 6,
    providers: [badProvider],
  });

  assert.ok(state.suggestions.length >= 5);
  for (const s of state.suggestions) {
    assert.ok(!/VOCÊ NÃO VAI ACREDITAR NISSO/i.test(s.title));
    assert.ok(!/NINGUÉM ESPERAVA POR ISSO/i.test(s.title));
    assert.ok(s.title.length <= 46, `Title too long for shorter mode: "${s.title}"`);
  }
});

test('generateTitlesForClip falls back gracefully when primary LLM provider fails and when transcript is empty', async () => {
  const failingProvider: TitleGenerationProvider = {
    id: 'mock-failing-llm',
    label: 'Failing LLM',
    isAvailable: () => true,
    async generateCandidates() {
      throw new Error('LLM offline');
    },
  };

  const { groundedFallbackTitleProvider } = await import('./TitleGeneratorService.ts');

  const visualMedia: MediaFile = {
    ...sampleMedia,
    originalFilename: 'GTA_6_Trailer_Oficial_Dublado_4K_720p.mp4',
  };
  const visualProject: Project = {
    ...sampleProject,
    name: 'GTA 6 Trailer',
  };

  const state = await generateTitlesForClip({
    clip: makeBaseClip({
      reason: 'Pico de energia e ação em cena de gameplay',
      longVideo: {
        category: 'epic',
        viralityScore: 91,
        viralityTier: 'excelente',
        hookScore: 86,
        contentType: 'gameplay',
        smartCropMode: 'smart_dynamic',
        titleSuggestions: [],
        selectedTitleIndex: 0,
        summary: '',
        description: '',
        hashtags: ['#gaming'],
        keywords: ['GTA 6'],
      },
    }),
    segments: [],
    media: visualMedia,
    project: visualProject,
    mode: 'creative',
    count: 7,
    providers: [failingProvider, groundedFallbackTitleProvider],
  });

  assert.equal(state.provider, 'grounded-nlp-fallback');
  assert.equal(state.analysis.hasTranscript, false);
  assert.ok(state.suggestions.length >= 5);
  assert.ok(
    state.suggestions.some((s) => /GTA 6/i.test(s.title)),
    'Expected fallback titles to ground in real project/media entity GTA 6'
  );
  assert.ok(
    state.suggestions.every((s) => !/Sequência visual de alto impacto/i.test(s.title)),
    'Should never emit old generic timecode placeholder'
  );
});

test('generateTitlesForClip strips downloader prefixes/IDs and preserves real topic from slug filenames', async () => {
  const { cleanMediaOrProjectLabel } = await import('./TitleGeneratorService.ts');
  const cleanedGta = cleanMediaOrProjectLabel(
    'YTDown.com_YouTube_Media_CSov8o_0fFo_ESSA-FOI-A-MORTE-MAIS-TRISTE-DO-GTA-6_001_1080p.mp4'
  );
  assert.equal(cleanedGta, 'Essa foi a Morte mais Triste do GTA 6');

  const cleanedCollab = cleanMediaOrProjectLabel(
    'YTDown.com_YouTube_Media_UcRP3180ARU_COLLAB-COM-SIMSOUSILVA_001_1080p.mp4'
  );
  assert.equal(cleanedCollab, 'Collab com Simsousilva');

  const state = await generateTitlesForClip({
    clip: makeBaseClip(),
    segments: [],
    media: {
      ...sampleMedia,
      originalFilename: 'YTDown.com_YouTube_Media_UcRP3180ARU_COLLAB-COM-SIMSOUSILVA_001_1080p.mp4',
    },
    project: {
      ...sampleProject,
      name: 'YTDown.com_YouTube_Media_UcRP3180ARU_COLLAB-COM-SIMSOUSILVA_001_1080p',
    },
    mode: 'balanced',
    count: 7,
  });

  assert.ok(state.suggestions.length >= 5 && state.suggestions.length <= 10);
  assert.ok(state.suggestions.every((s) => !/YTDown|UcRP3180ARU/i.test(s.title)));
  assert.ok(state.suggestions.some((s) => /Simsousilva|Collab/i.test(s.title)));
});

test('generateTitlesForClip turns lowercase unpunctuated ASR claims like "nenhum jogo está salvo, incluindo o gta 6" into specific headlines without generic Momento filler', async () => {
  const { groundedFallbackTitleProvider } = await import('./TitleGeneratorService.ts');
  const unpunctuatedSegments: TranscriptSegment[] = [
    {
      id: 'seg-gta-1',
      start: 40,
      end: 58,
      text: 'então cara falando sério agora sobre a indústria atual nenhum jogo está salvo, incluindo o gta 6 porque os custos dispararam muito nos últimos anos',
      words: [],
    },
  ];

  const result = analyzeClipContentForTitles({
    clip: makeBaseClip({ title: 'Corte 1', reason: 'Selecionado automaticamente por picos de energia' }),
    segments: unpunctuatedSegments,
    media: { ...sampleMedia, originalFilename: 'video_001.mp4' },
    project: { ...sampleProject, name: 'Projeto 1' },
  });

  assert.equal(result.analysis.hasTranscript, true);
  assert.ok(result.analysis.detectedEntities.includes('GTA 6'));
  assert.ok(result.analysis.memorableQuotes.some((q) => /GTA 6/i.test(q)));

  const state = await generateTitlesForClip({
    clip: makeBaseClip({ title: 'Corte 1', reason: 'Selecionado automaticamente por picos de energia' }),
    segments: unpunctuatedSegments,
    media: { ...sampleMedia, originalFilename: 'video_001.mp4' },
    project: { ...sampleProject, name: 'Projeto 1' },
    mode: 'balanced',
    count: 7,
    providers: [groundedFallbackTitleProvider],
  });

  assert.ok(state.suggestions.length >= 5);
  assert.ok(
    state.suggestions.some((s) => /GTA 6/i.test(s.title) && /salvo|escapa|risco|jogo/i.test(s.title)),
    `Expected specific GTA 6 headline, got: ${state.suggestions.map((s) => s.title).join(' | ')}`
  );
  assert.ok(
    state.suggestions.every(
      (s) =>
        !/em poucos segundos, o rumo mudou/i.test(s.title) &&
        !/dentro de momento/i.test(s.title) &&
        !/momento chave/i.test(s.title)
    ),
    'Should never emit generic Momento filler templates'
  );
});

test('generateTitlesForClip blocks "Em poucos segundos, o rumo mudou dentro de Momento" even with zero transcript and generic project name', async () => {
  const { groundedFallbackTitleProvider } = await import('./TitleGeneratorService.ts');
  const genericProvider: TitleGenerationProvider = {
    id: 'mock-cliche',
    label: 'Mock Cliché',
    isAvailable: () => true,
    async generateCandidates() {
      return [
        { title: 'Em poucos segundos, o rumo mudou dentro de Momento', style: 'storytelling' },
        { title: 'Momento chave (00:40)', style: 'direct' },
        { title: 'Isso em Momento foi habilidade ou pura sorte?', style: 'controversial' },
      ];
    },
  };

  const state = await generateTitlesForClip({
    clip: makeBaseClip({ title: 'Destaque de Áudio 1', reason: 'Selecionado automaticamente por picos de energia e dinâmica do áudio' }),
    segments: [],
    media: { ...sampleMedia, originalFilename: 'clip_1080p.mp4' },
    project: { ...sampleProject, name: 'Projeto 1' },
    providers: [genericProvider, groundedFallbackTitleProvider],
  });

  assert.ok(state.suggestions.length >= 5);
  for (const s of state.suggestions) {
    assert.ok(!/em poucos segundos, o rumo mudou/i.test(s.title));
    assert.ok(!/dentro de momento/i.test(s.title));
    assert.ok(!/momento chave/i.test(s.title));
    assert.ok(!/habilidade ou pura sorte/i.test(s.title));
  }
});

test('resolveTitleProviderChain prioritizes gemini before local providers and GamingMetadataGenerator emits grounded titles', async () => {
  const { resolveTitleProviderChain } = await import('./TitleGeneratorService.ts');
  const { generateGamingMetadata } = await import('../gaming/GamingMetadataGenerator.ts');

  const prevPref = process.env.TITLE_AI_PROVIDER;
  delete process.env.TITLE_AI_PROVIDER;
  try {
    const chain = resolveTitleProviderChain();
    assert.equal(chain[0].id, 'gemini');
  } finally {
    if (prevPref !== undefined) process.env.TITLE_AI_PROVIDER = prevPref;
  }

  const gamingMeta = await generateGamingMetadata(
    {
      start: 10,
      end: 35,
      peakTime: 22,
      category: 'interesting',
      viralityScore: 86,
      viralityTier: 'alto',
      audioPeakDb: -16,
      visualMotionScore: 42,
      facecamReactionScore: 55,
      excerpt: 'nenhum jogo está salvo, incluindo o gta 6',
      signalsSummary: ['pico vocal', 'reação facecam'],
    },
    0,
    'gameplay_with_facecam',
    {
      media: { ...sampleMedia, originalFilename: 'live_gta6.mp4' },
      project: { ...sampleProject, name: 'Análise GTA 6' },
      allTranscriptSegments: [
        { id: 'g1', start: 10, end: 35, text: 'nenhum jogo está salvo, incluindo o gta 6', words: [] },
      ],
      absStart: 10,
      absEnd: 35,
    }
  );

  assert.ok(/GTA 6/i.test(gamingMeta.title), `Expected GTA 6 in gaming title, got: ${gamingMeta.title}`);
  assert.ok(gamingMeta.titleGenerator && gamingMeta.titleGenerator.suggestions.length >= 5);
});

