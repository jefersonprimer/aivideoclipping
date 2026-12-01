import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { probeVideo } from '../ffmpeg.ts';
import { storage } from '../storage.ts';
import type { TalkingEditClipMetadata, TranscriptSegment } from '../types.ts';
import { SUBTITLE_PRESETS } from '../../src/types/studio.ts';
import {
  buildSpeechPlusMusicGraph,
  buildVoiceEnhancementFilters,
  MUSIC_LIBRARY_TRACKS,
  resolveAudioPresetConfig,
} from './AudioEnhancementService.ts';
import { generateBRollSuggestions } from './BRollSuggestionService.ts';
import { buildTalkingEditAssContent } from './CaptionEngine.ts';
import { detectFillersAndRepetitions } from './FillerWordDetectionService.ts';
import { generateSmartGraphics } from './GraphicsEngine.ts';
import { generateTalkingHookSuggestions } from './HookGenerationService.ts';
import {
  detectSilencesForClip,
  resolveEffectiveMinSilenceSec,
} from './SilenceDetectionService.ts';
import {
  buildSmartCutTimeline,
  getKeptIntervals,
  recomputeSmartCutMetrics,
  remapSegmentsAfterCuts,
} from './SmartCutEngine.ts';
import { resolveTalkingSmartLayout } from './SmartLayoutEngine.ts';
import {
  buildZoomFactorExpression,
  generateSmartZoomKeyframes,
} from './SmartZoomEngine.ts';
import { renderTalkingEditVideo } from './TalkingVideoRenderer.ts';
import {
  adaptVideoEnhancementForDiagnostics,
  buildVideoEnhancementFilters,
  resolveColorPresetConfig,
} from './VideoEnhancementService.ts';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

function findSubtitlePreset(name: string) {
  const found = SUBTITLE_PRESETS.find((p) => p.name === name);
  assert.ok(found, `Preset ${name} deve existir`);
  return found.style;
}

async function createSyntheticTalkingMp4(params: {
  outPath: string;
  durationSec: number;
  width?: number;
  height?: number;
  color?: string;
  withLongSilence?: boolean;
}) {
  const {
    outPath,
    durationSec,
    width = 1280,
    height = 720,
    color = '#1E293B',
    withLongSilence = false,
  } = params;

  const audioExpr = withLongSilence
    ? // 0..1.4s voice, 1.4..3.2s silence, 3.2..end voice
      `if(between(t,1.4,3.2),0,0.22*sin(2*PI*330*t)+0.12*sin(2*PI*660*t))`
    : `0.24*sin(2*PI*340*t)+0.1*sin(2*PI*510*t)`;

  await execFileAsync(
    FFMPEG_PATH,
    [
      '-y',
      '-f',
      'lavfi',
      '-i',
      `color=c=${color}:s=${width}x${height}:r=24:d=${durationSec}`,
      '-f',
      'lavfi',
      '-i',
      `aevalsrc='${audioExpr}':d=${durationSec}:s=44100`,
      '-vf',
      `drawbox=x=iw*0.38:y=ih*0.2:w=iw*0.24:h=ih*0.42:color=#E2E8F0@0.8:t=fill`,
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-shortest',
      outPath,
    ],
    { maxBuffer: 1024 * 1024 * 16 }
  );
}

function makeBaseTalkingEditMetadata(
  overrides: Partial<TalkingEditClipMetadata> = {}
): TalkingEditClipMetadata {
  return {
    talkingType: 'talking_head',
    preset: 'dynamic',
    qualityDiagnostics: {
      audioBaselineDb: -22,
      noisyAudio: false,
      speechRatio: 0.78,
      avgLuma: 118,
      lowLight: false,
      overExposed: false,
      lowContrast: false,
      cameraMotion: 6,
    },
    smartCuts: {
      enabled: true,
      mode: 'balanced',
      minSilenceSec: 0.55,
      softTransitions: true,
      cutCount: 0,
      savedSec: 0,
      segments: [],
    },
    fillers: [],
    zoom: {
      enabled: false,
      intensity: 'medium',
      keyframes: [],
    },
    broll: {
      mode: 'none',
      suggestions: [],
    },
    graphics: {
      enabled: false,
      items: [],
    },
    hooks: {
      enabled: false,
      keepOriginal: true,
      animatedIntro: true,
      selectedIndex: 0,
      suggestions: [],
    },
    audioEnhancement: resolveAudioPresetConfig('voice_clean', true),
    videoEnhancement: resolveColorPresetConfig('natural', true),
    backgroundMusic: {
      enabled: false,
      trackId: 'lofi-chill',
      volume: 0.14,
      autoDucking: true,
      fadeInSec: 0.5,
      fadeOutSec: 0.8,
    },
    exportSettings: {
      codec: 'h264',
      resolution: '720p',
    },
    ...overrides,
  };
}

test('FillerWordDetectionService detecta vícios/repetições e preserva uso contextual válido', () => {
  const segments: TranscriptSegment[] = [
    {
      id: 'seg-1',
      start: 0,
      end: 6.5,
      text: 'Ahn, eu eu encontrei um tipo de estratégia que funciona assim como esperado, tipo, muito bem.',
      words: [
        { word: 'Ahn,', start: 0.1, end: 0.5 },
        { word: 'eu', start: 0.6, end: 0.85 },
        { word: 'eu', start: 0.9, end: 1.2 },
        { word: 'encontrei', start: 1.3, end: 1.8 },
        { word: 'um', start: 1.85, end: 2.0 },
        { word: 'tipo', start: 2.05, end: 2.35 },
        { word: 'de', start: 2.4, end: 2.55 },
        { word: 'estratégia', start: 2.6, end: 3.1 },
        { word: 'que', start: 3.15, end: 3.35 },
        { word: 'funciona', start: 3.4, end: 3.9 },
        { word: 'assim', start: 3.95, end: 4.3 },
        { word: 'como', start: 4.35, end: 4.6 },
        { word: 'esperado,', start: 4.65, end: 5.1 },
        { word: 'tipo,', start: 5.35, end: 5.75 },
        { word: 'muito', start: 5.8, end: 6.1 },
        { word: 'bem.', start: 6.15, end: 6.45 },
      ],
    },
  ];

  const fillers = detectFillersAndRepetitions({
    clipStart: 0,
    clipEnd: 6.5,
    segments,
    language: 'pt-BR',
    autoApproveSafe: true,
  });

  const ahn = fillers.find((f) => f.word.toLowerCase().startsWith('ahn'));
  assert.ok(ahn && ahn.approved, 'Hesitação Ahn deve ser detectada e aprovada');

  const repEu = fillers.find((f) => f.reason.includes('Repetição imediata'));
  assert.ok(repEu && repEu.approved, 'Repetição imediata "eu eu" deve ser aprovada para corte');

  const validTipo = fillers.find((f) => f.word === 'tipo');
  assert.ok(validTipo && validTipo.contextualPreserve && !validTipo.approved, '"um tipo de" deve ser preservado pelo contexto');

  const validAssim = fillers.find((f) => f.word === 'assim');
  assert.ok(validAssim && validAssim.contextualPreserve && !validAssim.approved, '"assim como" deve ser preservado pelo contexto');

  const isolatedTipo = fillers.find((f) => f.word === 'tipo,');
  assert.ok(isolatedTipo && !isolatedTipo.contextualPreserve && isolatedTipo.approved, '"tipo," isolado deve ser aprovado');
});

test('SmartCutEngine constrói timeline, recalcula métricas e remapeia legendas pós-corte', () => {
  const timeline = buildSmartCutTimeline({
    clipDuration: 10,
    mode: 'balanced',
    silences: [
      { start: 2.0, end: 3.5, duration: 1.5, reason: 'Silêncio prolongado', protectedPause: false },
      { start: 6.0, end: 6.6, duration: 0.6, reason: 'Pausa dramática preservada', protectedPause: true },
    ],
    fillers: [
      {
        id: 'f1',
        word: 'ahn',
        start: 4.5,
        end: 4.9,
        language: 'pt-BR',
        contextualPreserve: false,
        approved: true,
        reason: 'Hesitação vocal',
      },
    ],
    enableCuts: true,
    enableFillerRemoval: true,
  });

  assert.equal(timeline.cutCount, 2);
  assert.ok(Math.abs(timeline.savedSec - 1.9) < 0.05);

  const kept = getKeptIntervals(timeline.segments, 10);
  assert.equal(kept.length, 3);
  const editedEnd = kept[kept.length - 1].editedEnd;
  assert.ok(Math.abs(editedEnd - 8.1) < 0.1);

  const remapped = remapSegmentsAfterCuts(
    [
      {
        id: 'seg-r1',
        start: 0.5,
        end: 5.8,
        text: 'Olá ahn mundo',
        words: [
          { word: 'Olá', start: 0.5, end: 1.2 },
          { word: 'ahn', start: 4.55, end: 4.85 },
          { word: 'mundo', start: 5.0, end: 5.8 },
        ],
      },
    ],
    0,
    10,
    kept
  );
  assert.equal(remapped.segments[0].text, 'Olá mundo');

  // Toggle user approval off on one cut segment and recompute
  const firstApproved = timeline.segments.find((s) => s.kind !== 'keep' && s.approved);
  assert.ok(firstApproved);
  firstApproved.approved = false;
  const metrics = recomputeSmartCutMetrics(timeline.segments);
  assert.equal(metrics.cutCount, 1);
});

test('Zoom, B-Roll (isIllustrative), Graphics (safe top zone) e Hooks ([Texto adicionado]) geram metadados válidos', () => {
  const segs: TranscriptSegment[] = [
    { id: 's1', start: 0.2, end: 3.5, text: 'Você sabia que 78% dos vídeos falham nos primeiros segundos?', words: [] },
    { id: 's2', start: 4.0, end: 8.5, text: 'Passo 1: melhorar o áudio de estúdio e a iluminação com estratégia.', words: [] },
    { id: 's3', start: 9.0, end: 13.5, text: 'Isso gera crescimento real em tecnologia e negócio digital!', words: [] },
  ];

  const keyframes = generateSmartZoomKeyframes({
    clipStart: 0,
    clipEnd: 14,
    intensity: 'dynamic',
    talkingType: 'educational',
    segments: segs,
    faceFocusX: 0.52,
    faceFocusY: 0.4,
  });
  assert.ok(keyframes.length >= 1);
  assert.ok(keyframes.every((k) => k.peakZoom > 1.0 && k.focusX >= 0.25 && k.focusX <= 0.75));
  const expr = buildZoomFactorExpression(keyframes);
  assert.ok(expr.includes('between(t,'));

  const broll = generateBRollSuggestions({
    clipStart: 0,
    clipEnd: 14,
    mode: 'auto',
    segments: segs,
  });
  assert.ok(broll.length >= 1);
  assert.ok(broll.every((b) => b.isIllustrative === true && b.status === 'accepted'));

  const gfx = generateSmartGraphics({
    clipStart: 0,
    clipEnd: 14,
    enabled: true,
    segments: segs,
    faceFocusY: 0.44,
  });
  assert.ok(gfx.some((g) => g.type === 'stat' && g.text.includes('78%')));
  assert.ok(gfx.every((g) => g.y <= 0.2), 'Gráficos ficam na zona segura superior sem cobrir legenda inferior');

  const hooks = generateTalkingHookSuggestions({
    clipStart: 0,
    clipEnd: 14,
    segments: segs,
    keywords: ['áudio', 'retenção'],
  });
  assert.equal(hooks.length, 3);
  assert.ok(hooks.some((h) => h.isAddedText === true));
  assert.ok(hooks.some((h) => h.isAddedText === false));

  const ass = buildTalkingEditAssContent({
    remappedSegments: segs,
    editedDuration: 14,
    subtitleStyle: findSubtitlePreset('Karaoke'),
    aspectRatio: '9:16',
    autoHook: { enabled: true, styleId: 'statement', placement: 'headline' },
    hookText: hooks[0].text,
    graphics: gfx,
    keptIntervals: [{ sourceStart: 0, sourceEnd: 14, editedStart: 0, editedEnd: 14 }],
    aiEmojis: true,
  });
  assert.ok(ass.includes('GfxStat') && ass.includes('Dialogue:'));
});

test('AudioEnhancementService e VideoEnhancementService cobrem presets, adaptive lighting e sidechaincompress', () => {
  assert.equal(MUSIC_LIBRARY_TRACKS.length, 5);

  const strongNoise = resolveAudioPresetConfig('strong_noise_reduction', true);
  const voiceFilters = buildVoiceEnhancementFilters(strongNoise);
  assert.ok(voiceFilters.some((f) => f.includes('afftdn=nf=-30')));
  assert.ok(voiceFilters.some((f) => f.includes('loudnorm')));

  const mixGraph = buildSpeechPlusMusicGraph({
    voiceInLabel: '[acut]',
    musicInputIdx: 1,
    outLabel: '[aout]',
    durationSec: 12,
    audioConfig: resolveAudioPresetConfig('podcast', true),
    musicConfig: {
      enabled: true,
      trackId: 'lofi-chill',
      volume: 0.16,
      autoDucking: true,
      fadeInSec: 0.8,
      fadeOutSec: 1.2,
    },
  });
  assert.ok(mixGraph.some((g) => g.includes('sidechaincompress=')));

  const adaptedLowLight = adaptVideoEnhancementForDiagnostics(
    resolveColorPresetConfig('natural', true),
    { lowLight: true, overExposed: false, lowContrast: true }
  );
  assert.ok(adaptedLowLight.exposure >= 0.06);
  assert.ok(adaptedLowLight.whiteBalance === true);
  const vFilters = buildVideoEnhancementFilters(adaptedLowLight);
  assert.ok(vFilters.some((f) => f.startsWith('eq=brightness=')));
});

test('SilenceDetectionService + SmartLayoutEngine + Pipeline FFmpeg real (9:16, 16:9, 1:1, split-screen, música ducking, H.265)', async () => {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'talking-test-'));
  const testProjectId = `test-talking-${Date.now()}`;
  const srcWithSilence = path.join(tmpDir, 'src-silence.mp4');
  const darkSrc = path.join(tmpDir, 'src-dark.mp4');

  try {
    await createSyntheticTalkingMp4({
      outPath: srcWithSilence,
      durationSec: 6.0,
      width: 1280,
      height: 720,
      color: '#1E293B',
      withLongSilence: true,
    });

    // 1. Real silencedetect FFmpeg pass + dramatic pause protection
    assert.ok(resolveEffectiveMinSilenceSec('light', 0.55) > resolveEffectiveMinSilenceSec('aggressive', 0.55));
    const detectedSilences = await detectSilencesForClip({
      mediaPath: srcWithSilence,
      hasAudio: true,
      clipStart: 0,
      clipEnd: 6.0,
      baselineRmsDb: -18,
      segments: [
        { id: 'ds-1', start: 0.1, end: 1.35, text: 'Início claro da fala.', words: [] },
        { id: 'ds-2', start: 3.25, end: 5.8, text: 'Continuação sem pausa longa.', words: [] },
      ],
      mode: 'balanced',
      minSilenceSec: 0.5,
    });
    assert.ok(
      detectedSilences.some((s) => !s.protectedPause && s.duration >= 1.0),
      'FFmpeg silencedetect deve detectar silêncio longo entre 1.4s e 3.2s'
    );

    const cutPlan = buildSmartCutTimeline({
      clipDuration: 6.0,
      mode: 'balanced',
      silences: detectedSilences,
      fillers: [],
      enableCuts: true,
      enableFillerRemoval: false,
    });
    assert.ok(cutPlan.cutCount >= 1 && cutPlan.savedSec >= 0.9);

    // 2. Vertical 9:16 render with Smart Cuts + Smart Zoom + Graphics + Karaoke ASS + Podcast Audio + Auto-Ducking Music
    const subStyle = findSubtitlePreset('Karaoke');
    const segments: TranscriptSegment[] = [
      {
        id: 'sv-1',
        start: 0.1,
        end: 1.35,
        text: 'Primeiro passo!',
        words: [
          { word: 'Primeiro', start: 0.1, end: 0.7 },
          { word: 'passo!', start: 0.75, end: 1.35 },
        ],
      },
      {
        id: 'sv-2',
        start: 3.3,
        end: 5.7,
        text: 'Resultado de 85% confirmado.',
        words: [
          { word: 'Resultado', start: 3.3, end: 4.0 },
          { word: 'de', start: 4.05, end: 4.25 },
          { word: '85%', start: 4.3, end: 4.9 },
          { word: 'confirmado.', start: 4.95, end: 5.7 },
        ],
      },
    ];
    const keptIntervals = getKeptIntervals(cutPlan.segments, 6.0);
    const { segments: remappedSegs, editedDuration } = remapSegmentsAfterCuts(
      segments,
      0,
      6.0,
      keptIntervals
    );
    const gfx = generateSmartGraphics({
      clipStart: 0,
      clipEnd: 6.0,
      enabled: true,
      segments,
    });
    const zoomKfs = generateSmartZoomKeyframes({
      clipStart: 0,
      clipEnd: 6.0,
      intensity: 'medium',
      talkingType: 'educational',
      segments,
    });
    const assPath = path.join(tmpDir, 'karaoke.ass');
    await fs.promises.writeFile(
      assPath,
      buildTalkingEditAssContent({
        remappedSegments: remappedSegs,
        editedDuration,
        subtitleStyle: subStyle,
        aspectRatio: '9:16',
        autoHook: { enabled: true, styleId: 'classic', placement: 'headline' },
        hookText: 'Resultado de 85% confirmado.',
        graphics: gfx,
        keptIntervals,
      }),
      'utf-8'
    );

    const outVertical = path.join(tmpDir, 'out-vertical-9-16.mp4');
    const renderVertical = await renderTalkingEditVideo({
      projectId: testProjectId,
      originalPath: srcWithSilence,
      outClipPath: outVertical,
      assPath,
      startTime: 0,
      endTime: 6.0,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '9:16',
      framingMode: 'center',
      cropOffsetX: 0.5,
      subtitleEnabled: true,
      talkingEdit: makeBaseTalkingEditMetadata({
        smartCuts: {
          enabled: true,
          mode: 'balanced',
          minSilenceSec: 0.5,
          softTransitions: true,
          cutCount: cutPlan.cutCount,
          savedSec: cutPlan.savedSec,
          segments: cutPlan.segments,
        },
        zoom: { enabled: true, intensity: 'medium', keyframes: zoomKfs },
        graphics: { enabled: true, items: gfx },
        hooks: {
          enabled: true,
          keepOriginal: false,
          animatedIntro: true,
          selectedIndex: 0,
          suggestions: [{ id: 'h1', text: 'Resultado de 85% confirmado.', isAddedText: false, reason: 'Verbatim' }],
        },
        audioEnhancement: resolveAudioPresetConfig('strong_noise_reduction', true),
        backgroundMusic: {
          enabled: true,
          trackId: 'lofi-chill',
          volume: 0.15,
          autoDucking: true,
          fadeInSec: 0.4,
          fadeOutSec: 0.6,
        },
        exportSettings: { codec: 'h264', resolution: '720p' },
      }),
    });

    const probeVert = await probeVideo(outVertical);
    assert.equal(probeVert.width, 720);
    assert.equal(probeVert.height, 1280);
    assert.ok(probeVert.hasAudio);
    assert.ok(
      probeVert.durationSec < 5.3 && renderVertical.editedDurationSec < 5.3,
      `Duração após Smart Cuts (${probeVert.durationSec}s) deve ser menor que 6.0s`
    );

    // 3. Podcast split-screen 9:16
    const outSplit = path.join(tmpDir, 'out-podcast-split.mp4');
    await renderTalkingEditVideo({
      projectId: testProjectId,
      originalPath: srcWithSilence,
      outClipPath: outSplit,
      startTime: 0,
      endTime: 3.0,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '9:16',
      framingMode: 'split_screen',
      cropOffsetX: 0.5,
      splitScreen: {
        top: { offsetX: 0.25, offsetY: 0.5, zoom: 1, keyframes: [] },
        bottom: { offsetX: 0.75, offsetY: 0.5, zoom: 1, keyframes: [] },
        swapPositions: false,
        autoDetected: true,
      },
      subtitleEnabled: false,
      talkingEdit: makeBaseTalkingEditMetadata({
        talkingType: 'podcast',
        smartCuts: {
          enabled: false,
          mode: 'balanced',
          minSilenceSec: 0.55,
          softTransitions: true,
          cutCount: 0,
          savedSec: 0,
          segments: [],
        },
      }),
    });
    const probeSplit = await probeVideo(outSplit);
    assert.equal(probeSplit.width, 720);
    assert.equal(probeSplit.height, 1280);

    // 4. Horizontal 16:9 + Square 1:1 layout resolution & FFmpeg export + H.265 codec test on dark clip
    const layout16 = resolveTalkingSmartLayout({
      mode: 'smart_dynamic',
      targetAspectRatio: '16:9',
      clipStart: 0,
      clipEnd: 3,
    });
    assert.equal(layout16.aspectRatio, '16:9');
    assert.equal(layout16.framingMode, 'center');

    const layout11 = resolveTalkingSmartLayout({
      mode: 'single_speaker',
      targetAspectRatio: '1:1',
      clipStart: 0,
      clipEnd: 3,
    });
    assert.equal(layout11.aspectRatio, '1:1');

    await createSyntheticTalkingMp4({
      outPath: darkSrc,
      durationSec: 2.5,
      width: 1280,
      height: 720,
      color: '#09090B',
      withLongSilence: false,
    });

    const outSquareH265 = path.join(tmpDir, 'out-square-h265.mp4');
    await renderTalkingEditVideo({
      projectId: testProjectId,
      originalPath: darkSrc,
      outClipPath: outSquareH265,
      startTime: 0,
      endTime: 2.5,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '1:1',
      framingMode: 'center',
      cropOffsetX: 0.5,
      subtitleEnabled: false,
      talkingEdit: makeBaseTalkingEditMetadata({
        smartCuts: {
          enabled: false,
          mode: 'balanced',
          minSilenceSec: 0.55,
          softTransitions: true,
          cutCount: 0,
          savedSec: 0,
          segments: [],
        },
        videoEnhancement: adaptVideoEnhancementForDiagnostics(
          resolveColorPresetConfig('studio', true),
          { lowLight: true, overExposed: false, lowContrast: true }
        ),
        exportSettings: { codec: 'h265', resolution: '720p' },
      }),
    });

    const probeSq = await probeVideo(outSquareH265);
    assert.equal(probeSq.width, 720);
    assert.equal(probeSq.height, 720);
    assert.equal(probeSq.videoCodec, 'hevc');
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
    await fs.promises
      .rm(storage.getFilePath(path.join('broll_assets', testProjectId)), {
        recursive: true,
        force: true,
      })
      .catch(() => undefined);
  }
});
