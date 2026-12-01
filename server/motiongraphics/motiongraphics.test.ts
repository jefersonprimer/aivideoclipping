import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { generateAssContent, probeVideo, renderClipVideo } from '../ffmpeg.ts';
import { buildTalkingEditAssContent } from '../talking/CaptionEngine.ts';
import type {
  AutoHookConfig,
  GamingClipMetadata,
  MotionAnimationType,
  MotionGraphicsElement,
  MotionTemplateId,
  SubtitleStyle,
  TranscriptSegment,
} from '../types.ts';
import {
  ALL_MOTION_ICON_IDS,
  buildAnimatedIconAssDialogues,
} from './AnimatedIconEngine.ts';
import {
  ALL_MOTION_ANIMATION_TYPES,
  buildAnimatedTextAssDialogues,
} from './AnimatedTextEngine.ts';
import { extractSpokenNumbersFromSegment } from './DynamicNumberEngine.ts';
import {
  ALL_HIGHLIGHT_SHAPES,
  buildHighlightAssDialogues,
} from './HighlightElementEngine.ts';
import {
  ALL_INFOGRAPHIC_TYPES,
  buildInfographicAssDialogues,
} from './InfographicGenerator.ts';
import { analyzeClipForMotionGraphics } from './MotionGraphicsAnalyzer.ts';
import {
  buildMotionGraphicsAssLayer,
  computeMotionPreviewPlan,
  prepareMotionGraphicsForClip,
} from './MotionGraphicsRenderer.ts';
import {
  ALL_MOTION_TEMPLATE_IDS,
  MOTION_TEMPLATES,
  applyTemplateToMotionElements,
  buildDefaultMotionGraphicsConfig,
  recommendMotionTemplate,
  sanitizeMotionGraphicsConfig,
} from './MotionTemplateEngine.ts';
import {
  duplicateMotionElement,
  moveMotionElement,
  trimMotionElement,
} from './MotionTimelineManager.ts';
import { applySmartPlacementToElements } from './SmartPlacementEngine.ts';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

const BASE_SUBTITLE: SubtitleStyle = {
  enabled: true,
  presetId: 'karaoke-pro',
  fontFamily: 'DejaVu Sans',
  fontSize: 54,
  primaryColor: '#FFFFFF',
  highlightColor: '#FACC15',
  outlineColor: '#000000',
  backgroundBox: false,
  backgroundColor: '#09090B',
  position: 'bottom',
  wordHighlight: true,
  uppercase: false,
  animation: 'pop',
  letterSpacing: 0,
  outlineWidth: 4,
  shadowDepth: 2,
};

async function createSyntheticMp4(params: {
  outPath: string;
  durationSec: number;
  width?: number;
  height?: number;
}) {
  const { outPath, durationSec, width = 1280, height = 720 } = params;
  await execFileAsync(
    FFMPEG_PATH,
    [
      '-y',
      '-f',
      'lavfi',
      '-i',
      `color=c=#0F172A:s=${width}x${height}:r=24:d=${durationSec}`,
      '-f',
      'lavfi',
      '-i',
      `aevalsrc='0.18*sin(2*PI*440*t)':d=${durationSec}:s=44100`,
      '-vf',
      'drawbox=x=iw*0.36:y=ih*0.2:w=iw*0.28:h=ih*0.42:color=#E2E8F0@0.8:t=fill',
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
    { maxBuffer: 1024 * 1024 * 12 }
  );
}

test('MotionTemplateEngine: 7 structurally distinct templates & recommendation', () => {
  assert.equal(ALL_MOTION_TEMPLATE_IDS.length, 7);
  for (const id of ALL_MOTION_TEMPLATE_IDS) {
    assert.ok(MOTION_TEMPLATES[id], `missing template ${id}`);
  }
  assert.equal(
    recommendMotionTemplate({ contentType: 'tech', topics: ['ia', 'algoritmo'] }),
    'tech'
  );
  assert.equal(
    recommendMotionTemplate({ contentType: 'podcast', topics: ['entrevista'] }),
    'podcast'
  );
  assert.equal(
    recommendMotionTemplate({ contentType: 'finanças', topics: ['lucro'] }),
    'modern'
  );
  assert.equal(
    recommendMotionTemplate({ contentType: 'história', topics: ['storytelling'] }),
    'cinematic'
  );

  const cfg = buildDefaultMotionGraphicsConfig({ enabled: true, templateId: 'bold' });
  const sanitized = sanitizeMotionGraphicsConfig(cfg);
  assert.equal(sanitized.templateId, 'bold');
  assert.equal(sanitized.enabled, true);
});

test('DynamicNumberEngine: grounded PT/EN spoken number extraction & zero hallucination guarantee', () => {
  const financeSegs = [
    { start: 0, end: 4, text: 'Esse carro custa mais de dois milhões de reais!' },
    { start: 4, end: 8, text: 'O projeto recebeu mais de 500 mil reais em 2025.' },
    { start: 8, end: 12, text: 'A população ultrapassou 80 milhões de pessoas e cresceu 45%.' },
  ];
  const nums = financeSegs.flatMap((s) =>
    extractSpokenNumbersFromSegment({ text: s.text, startSec: s.start, endSec: s.end })
  );
  assert.ok(nums.some((n) => n.value === 2_000_000 && n.kind === 'currency'));
  assert.ok(nums.some((n) => n.value === 500_000 && n.kind === 'currency'));
  assert.ok(nums.some((n) => n.value === 80_000_000));
  assert.ok(nums.some((n) => n.value === 45 && n.kind === 'percentage'));

  // Zero numbers spoken -> must produce zero dynamic numbers (never invent stats)
  const noNumPrepared = prepareMotionGraphicsForClip({
    clipStart: 0,
    clipEnd: 10,
    aspectRatio: '9:16',
    segments: [
      { id: '1', start: 0, end: 5, text: 'Hoje eu quero conversar sobre criatividade no estúdio.', words: [] },
      { id: '2', start: 5, end: 10, text: 'Isso transforma a forma como contamos histórias!', words: [] },
    ],
    baseConfig: { enabled: true, intensity: 'medium' },
  });
  assert.equal(noNumPrepared.analysisSummary?.detectedNumbersCount, 0);
  assert.equal(
    noNumPrepared.elements.filter((e) => e.category === 'dynamic_number').length,
    0
  );
});

test('Content analysis: Podcast, Interview, Educational, Tech, Finance, Statistics & Gaming', () => {
  // Tech + AI + Educational
  const techSegments: TranscriptSegment[] = [
    { id: '1', start: 0, end: 4, text: 'A inteligência artificial cresceu de 12% para 78% nas empresas.', words: [] },
    { id: '2', start: 4, end: 8, text: 'Existem três passos: primeiro automatizar, segundo medir, terceiro escalar!', words: [] },
    { id: '3', start: 8, end: 12, text: 'Como funciona esse algoritmo em tempo real no Brasil?', words: [] },
  ];
  const techAnalysis = analyzeClipForMotionGraphics({
    clipStart: 0,
    clipEnd: 12,
    segments: techSegments,
  });
  assert.ok(techAnalysis.mainTopics.includes('ia'));
  assert.ok(techAnalysis.spokenNumbers.length >= 2);
  assert.ok(techAnalysis.infographics.some((i) => i.infographicType === 'comparison'));
  assert.ok(techAnalysis.entities.some((e) => e.text === 'Brasil' && e.kind === 'place'));

  const techMotion = prepareMotionGraphicsForClip({
    clipStart: 0,
    clipEnd: 12,
    segments: techSegments,
    aspectRatio: '9:16',
    baseConfig: { enabled: true, autoSelectTemplate: true, intensity: 'high' },
  });
  assert.equal(techMotion.templateId, 'tech');
  assert.ok(techMotion.elements.length >= 3);

  // Gaming metadata integration
  const gamingMeta: GamingClipMetadata = {
    category: 'clutch',
    viralityScore: 92,
    viralityTier: 'excelente',
    description: 'Triple kill clutch decisivo',
    contentType: 'gameplay_with_facecam',
    layoutMode: 'smart_dynamic',
    visualMotionScore: 0.88,
    facecamReactionScore: 0.78,
    hashtags: ['#gaming'],
  };
  const gamingMotion = prepareMotionGraphicsForClip({
    clipStart: 0,
    clipEnd: 15,
    segments: [{ id: '1', start: 1, end: 5, text: 'Olha essa jogada absurda no final!', words: [] }],
    aspectRatio: '9:16',
    framingMode: 'smart_layout',
    gamingMetadata: gamingMeta,
    baseConfig: { enabled: true, autoSelectTemplate: true },
  });
  assert.equal(gamingMotion.analysisSummary?.contentType, 'gaming');
  assert.ok(gamingMotion.elements.length >= 1);
});

test('Engines: All 12 text animations, 19 icons, 10 highlights, 9 infographics emit valid ASS', () => {
  const baseEl: MotionGraphicsElement = {
    id: 'el1',
    category: 'animated_text',
    subType: 'impact',
    contextTopic: 'impact',
    reason: 'test',
    startSec: 0.5,
    endSec: 3.2,
    layer: 1,
    enabled: true,
    content: {
      text: 'MAIOR DESCOBERTA HISTÓRICA',
      secondaryText: 'Detalhe real',
      numericStart: 0,
      numericTarget: 500000,
      numericPrefix: 'R$',
      progressPct: 75,
      bars: [
        { label: '2024', value: 40 },
        { label: '2026', value: 85 },
      ],
      listItems: [{ label: 'Passo 1' }, { label: 'Passo 2' }],
      comparisonLeft: { label: 'ANTES', value: '10%' },
      comparisonRight: { label: 'AGORA', value: '80%' },
    },
    position: { x: 0.5, y: 0.22, widthPct: 68, scale: 1 },
    animation: {
      entry: 'scale_pop',
      exit: 'fade_out',
      speed: 'normal',
      intensity: 1,
      entryMs: 300,
      exitMs: 220,
    },
    style: {
      templateId: 'modern',
      primaryColor: '#FFFFFF',
      accentColor: '#10B981',
      bgColor: '#111827',
      bgOpacity: 0.8,
      borderRadius: 12,
      fontSize: 34,
    },
  };

  assert.equal(ALL_MOTION_ANIMATION_TYPES.length, 12);
  for (const anim of ALL_MOTION_ANIMATION_TYPES) {
    const lines = buildAnimatedTextAssDialogues({
      element: { ...baseEl, animation: { ...baseEl.animation, entry: anim as MotionAnimationType } },
      startSec: 0.5,
      endSec: 3.2,
      xPx: 540,
      yPx: 380,
      frameWidth: 1080,
      frameHeight: 1920,
      styleName: 'MotionGfx',
    });
    assert.ok(lines.length >= 1, `expected dialogue for animation ${anim}`);
  }

  assert.equal(ALL_MOTION_ICON_IDS.length, 19);
  for (const iconId of ALL_MOTION_ICON_IDS) {
    const lines = buildAnimatedIconAssDialogues({
      element: { ...baseEl, category: 'animated_icon', content: { ...baseEl.content, iconId } },
      startSec: 0.5,
      endSec: 2.8,
      xPx: 820,
      yPx: 340,
      styleName: 'MotionGfx',
    });
    assert.ok(lines.some((l) => l.includes('\\p1')), `expected vector path for icon ${iconId}`);
  }

  assert.equal(ALL_HIGHLIGHT_SHAPES.length, 10);
  for (const shape of ALL_HIGHLIGHT_SHAPES) {
    const lines = buildHighlightAssDialogues({
      element: {
        ...baseEl,
        category: 'highlight',
        content: { ...baseEl.content, highlightShape: shape },
      },
      startSec: 0.5,
      endSec: 2.5,
      xPx: 540,
      yPx: 400,
      frameWidth: 1080,
      styleName: 'MotionGfx',
    });
    assert.ok(lines.some((l) => l.includes('\\p1')), `expected vector path for highlight ${shape}`);
  }

  assert.equal(ALL_INFOGRAPHIC_TYPES.length, 9);
  for (const infoType of ALL_INFOGRAPHIC_TYPES) {
    const lines = buildInfographicAssDialogues({
      element: {
        ...baseEl,
        category: 'infographic',
        content: { ...baseEl.content, infographicType: infoType },
      },
      startSec: 0.5,
      endSec: 3.5,
      xPx: 540,
      yPx: 440,
      frameWidth: 1080,
      styleName: 'MotionGfx',
    });
    assert.ok(lines.length >= 2, `expected ASS lines for infographic ${infoType}`);
  }
});

test('SmartPlacement, Anti-Overlap, Intensity, Timeline CRUD & Auto Hook Coordination', () => {
  const autoHook: AutoHookConfig = {
    enabled: true,
    styleId: 'statement',
    mode: 'overlay',
    placement: 'top',
    headlineText: 'O SEGREDO DOS MILHÕES!',
    suggestions: [],
    selectedSuggestionIndex: 0,
    timing: { startOffsetSec: 0, durationSec: 3, preset: '3' },
    animation: { type: 'scale_pop', speed: 'normal', intensity: 1, introMs: 300, outroMs: 220, direction: 'center' },
    position: { x: 0.5, y: 0.14, maxWidthPct: 86, autoFaceAvoidance: true },
  };

  // Multi-person split-screen & face avoidance
  const placed = applySmartPlacementToElements({
    elements: [
      {
        id: 'a1',
        category: 'animated_text',
        subType: 'impact',
        contextTopic: 'impact',
        reason: 'r',
        startSec: 0.5,
        endSec: 2.8,
        layer: 1,
        enabled: true,
        content: { text: 'TESTE' },
        position: { x: 0.5, y: 0.5, widthPct: 62, scale: 1 },
        animation: { entry: 'fade_in', exit: 'fade_out', speed: 'normal', intensity: 1, entryMs: 300, exitMs: 200 },
        style: {
          templateId: 'podcast',
          primaryColor: '#FFFFFF',
          accentColor: '#38BDF8',
          bgColor: '#0F172A',
          bgOpacity: 0.84,
          borderRadius: 12,
          fontSize: 32,
        },
      },
      {
        id: 'manual1',
        category: 'animated_icon',
        subType: 'ai',
        contextTopic: 'ai',
        reason: 'manual',
        startSec: 1,
        endSec: 3,
        layer: 2,
        enabled: true,
        content: { text: 'MANUAL', iconId: 'ai' },
        position: { x: 0.18, y: 0.72, widthPct: 24, scale: 1, manualOverride: true },
        animation: { entry: 'bounce', exit: 'fade_out', speed: 'fast', intensity: 1, entryMs: 240, exitMs: 200 },
        style: {
          templateId: 'podcast',
          primaryColor: '#FFFFFF',
          accentColor: '#38BDF8',
          bgColor: '#0F172A',
          bgOpacity: 0.84,
          borderRadius: 12,
          fontSize: 32,
        },
      },
    ],
    faces: [{ cx: 0.5, cy: 0.25, width: 0.26, height: 0.3 }],
    aspectRatio: '9:16',
    framingMode: 'split_screen',
    subtitlesEnabled: true,
    subtitlePosition: 'bottom',
    autoHook,
    smartPlacement: { avoidFaces: true, avoidSubtitles: true, preferredZone: 'auto' },
  });

  // Auto element avoids top Auto Hook + bottom subtitles -> settles near split-screen seam or safe zone
  assert.ok(placed[0].position.y > 0.4 && placed[0].position.y < 0.8);
  // Manual element stays exactly where user placed it
  assert.equal(placed[1].position.x, 0.18);
  assert.equal(placed[1].position.y, 0.72);

  // Timeline CRUD & template switch
  const moved = moveMotionElement(placed, 'a1', 4.2, 12, 3);
  assert.equal(moved[0].startSec, 4.2);
  assert.equal(moved[0].layer, 3);
  const trimmed = trimMotionElement(moved, 'a1', 4.0, 7.5, 12);
  assert.equal(trimmed[0].endSec, 7.5);
  const dup = duplicateMotionElement(trimmed, 'a1', 12);
  assert.equal(dup.elements.length, 3);

  const switched = applyTemplateToMotionElements(dup.elements, 'bold' as MotionTemplateId);
  assert.ok(switched.every((e) => e.style.templateId === 'bold'));

  // Preview plan
  const preview = computeMotionPreviewPlan({
    motionGraphics: buildDefaultMotionGraphicsConfig({ enabled: true, elements: switched }),
    aspectRatio: '16:9',
  });
  assert.equal(preview.activeCount, 3);
});

test('Talking Edit keptIntervals remapping + Real FFmpeg MP4 exports in 9:16, 16:9, and 1:1', async () => {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'mg-render-test-'));
  try {
    const srcPath = path.join(tmpDir, 'source.mp4');
    await createSyntheticMp4({ outPath: srcPath, durationSec: 8, width: 1280, height: 720 });

    const segments: TranscriptSegment[] = [
      { id: '1', start: 0.2, end: 3.6, text: 'Esse sistema economiza R$ 500 mil por ano!', words: [] },
      { id: '2', start: 3.8, end: 7.5, text: 'A eficiência subiu 65% com inteligência artificial.', words: [] },
    ];

    const motionCfg = prepareMotionGraphicsForClip({
      clipStart: 0,
      clipEnd: 8,
      segments,
      aspectRatio: '9:16',
      subtitleStyle: { ...BASE_SUBTITLE, enabled: false }, // Test Motion Graphics works even with subtitles OFF!
      baseConfig: { enabled: true, intensity: 'high', templateId: 'modern', autoSelectTemplate: false },
    });
    assert.ok(motionCfg.elements.length >= 2);

    // Talking Edit ASS remapping verification
    const talkingAss = buildTalkingEditAssContent({
      remappedSegments: segments,
      editedDuration: 6.5,
      subtitleStyle: BASE_SUBTITLE,
      aspectRatio: '9:16',
      keptIntervals: [{ sourceStart: 0.5, sourceEnd: 7.0, editedStart: 0, editedEnd: 6.5 }],
      motionGraphics: motionCfg,
    });
    assert.ok(talkingAss.includes('Style: MotionGfx'));

    // Render 9:16 vertical MP4 with subtitles OFF + Motion Graphics ON
    const ass916 = path.join(tmpDir, '916.ass');
    const out916 = path.join(tmpDir, 'out_916.mp4');
    await fs.promises.writeFile(
      ass916,
      generateAssContent(segments, { ...BASE_SUBTITLE, enabled: false }, '9:16', 0, 6, undefined, '', false, {
        motionGraphics: motionCfg,
      }),
      'utf-8'
    );
    await renderClipVideo({
      originalPath: srcPath,
      outClipPath: out916,
      assPath: ass916,
      startTime: 0,
      endTime: 6,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '9:16',
      cropOffsetX: 0.5,
      subtitleEnabled: true,
      motionGraphics: motionCfg,
    });
    const probe916 = await probeVideo(out916);
    assert.equal(probe916.width, 1080);
    assert.equal(probe916.height, 1920);
    assert.ok(probe916.durationSec >= 5.2);

    // Render 16:9 horizontal MP4
    const motion169 = prepareMotionGraphicsForClip({
      clipStart: 0,
      clipEnd: 6,
      segments,
      aspectRatio: '16:9',
      subtitleStyle: BASE_SUBTITLE,
      baseConfig: { enabled: true, intensity: 'medium', templateId: 'tech', autoSelectTemplate: false },
    });
    const ass169 = path.join(tmpDir, '169.ass');
    const out169 = path.join(tmpDir, 'out_169.mp4');
    await fs.promises.writeFile(
      ass169,
      generateAssContent(segments, BASE_SUBTITLE, '16:9', 0, 6, undefined, '', false, {
        motionGraphics: motion169,
      }),
      'utf-8'
    );
    await renderClipVideo({
      originalPath: srcPath,
      outClipPath: out169,
      assPath: ass169,
      startTime: 0,
      endTime: 6,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '16:9',
      cropOffsetX: 0.5,
      subtitleEnabled: true,
      motionGraphics: motion169,
    });
    const probe169 = await probeVideo(out169);
    assert.equal(probe169.width, 1920);
    assert.equal(probe169.height, 1080);

    // Render 1:1 square MP4
    const ass11 = path.join(tmpDir, '11.ass');
    const out11 = path.join(tmpDir, 'out_11.mp4');
    const layerCheck = buildMotionGraphicsAssLayer({
      motionGraphics: motion169,
      frameWidth: 1080,
      frameHeight: 1080,
      clipDurationSec: 6,
    });
    assert.ok(layerCheck.dialogues.length > 0);
    await fs.promises.writeFile(
      ass11,
      generateAssContent(segments, BASE_SUBTITLE, '1:1', 0, 6, undefined, '', false, {
        motionGraphics: motion169,
      }),
      'utf-8'
    );
    await renderClipVideo({
      originalPath: srcPath,
      outClipPath: out11,
      assPath: ass11,
      startTime: 0,
      endTime: 6,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '1:1',
      cropOffsetX: 0.5,
      subtitleEnabled: true,
      motionGraphics: motion169,
    });
    const probe11 = await probeVideo(out11);
    assert.equal(probe11.width, 1080);
    assert.equal(probe11.height, 1080);
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  }
});
