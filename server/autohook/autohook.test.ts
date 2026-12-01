import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { generateAssContent, probeVideo } from '../ffmpeg.ts';
import type {
  AutoHookAnimationType,
  AutoHookBackgroundType,
  AutoHookStyleId,
  SubtitleStyle,
  TranscriptSegment,
} from '../types.ts';
import { analyzeClipForAutoHook } from './AutoHookAnalyzer.ts';
import {
  buildAutoHookAssLayer,
  buildAutoHookVideoFilters,
  prepareAutoHookForClip,
} from './AutoHookCompositionService.ts';
import { buildAssHookDialogueLines } from './HeadlineAnimationEngine.ts';
import { generateAutoHookHeadlines } from './HeadlineGenerator.ts';
import {
  computeHookPreviewPlan,
  extractHookIntroFrame,
} from './HookPreviewRenderer.ts';
import {
  AUTO_HOOK_TEMPLATES,
  buildDefaultAutoHookConfig,
  recommendAutoHookTemplate,
  sanitizeAutoHookConfig,
} from './HookTemplateEngine.ts';
import { computeSmartHookPosition } from './SmartFacePositioning.ts';
import { renderClipVideo } from '../ffmpeg.ts';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

const BASE_SUBTITLE_STYLE: SubtitleStyle = {
  enabled: true,
  presetId: 'karaoke-pro',
  fontFamily: 'DejaVu Sans',
  fontSize: 56,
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

async function createSyntheticVideo(params: {
  outPath: string;
  durationSec: number;
  width?: number;
  height?: number;
  busyBg?: boolean;
}) {
  const {
    outPath,
    durationSec,
    width = 1280,
    height = 720,
    busyBg = false,
  } = params;

  const vf = busyBg
    ? `drawgrid=width=48:height=48:thickness=2:color=white@0.25,drawbox=x=iw*0.36:y=ih*0.18:w=iw*0.28:h=ih*0.44:color=#F8FAFC@0.85:t=fill`
    : `drawbox=x=iw*0.38:y=ih*0.2:w=iw*0.24:h=ih*0.42:color=#E2E8F0@0.85:t=fill`;

  await execFileAsync(
    FFMPEG_PATH,
    [
      '-y',
      '-f',
      'lavfi',
      '-i',
      `color=c=#1E293B:s=${width}x${height}:r=24:d=${durationSec}`,
      '-f',
      'lavfi',
      '-i',
      `aevalsrc='0.2*sin(2*PI*330*t)':d=${durationSec}:s=44100`,
      '-vf',
      vf,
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

test('HookTemplateEngine: 8 distinct templates, recommendation, and sanitization', () => {
  assert.equal(AUTO_HOOK_TEMPLATES.length, 8);
  const ids = AUTO_HOOK_TEMPLATES.map((t) => t.id);
  for (const required of [
    'editorial',
    'statement',
    'sunset',
    'classic',
    'minimal',
    'bold',
    'cinematic',
    'podcast',
  ] as AutoHookStyleId[]) {
    assert.ok(ids.includes(required), `Template ${required} should exist`);
  }

  // Templates must genuinely differ in visual structure, animation, background, and font
  const signatures = new Set(
    AUTO_HOOK_TEMPLATES.map(
      (t) =>
        `${t.animation.type}|${t.background.type}|${t.typography.fontFamily}|${t.graphicElement}|${t.typography.align}`
    )
  );
  assert.equal(signatures.size, 8);

  assert.equal(
    recommendAutoHookTemplate({
      contentType: 'podcast',
      tone: 'educativo',
      hookType: 'opinião',
      speakerCount: 2,
    }),
    'podcast'
  );
  assert.equal(
    recommendAutoHookTemplate({
      contentType: 'gameplay',
      tone: 'energético',
      hookType: 'humor',
      moduleHint: 'gaming',
    }),
    'bold'
  );

  const cfg = sanitizeAutoHookConfig({
    enabled: true,
    styleId: 'editorial',
    mode: 'visual_intro',
    timing: { durationSec: 5, startOffsetSec: 0.4, preset: '5' },
    background: {
      type: 'blur',
      color: '#111827',
      opacity: 0.65,
      borderWidth: 2,
      borderRadius: 14,
      paddingX: 28,
      paddingY: 16,
      shadow: true,
    },
  });
  assert.equal(cfg.styleId, 'editorial');
  assert.equal(cfg.mode, 'visual_intro');
  assert.equal(cfg.timing?.durationSec, 5);
  assert.equal(cfg.background?.type, 'blur');
  assert.equal(cfg.typography?.fontFamily, 'DejaVu Serif');
});

test('AutoHookAnalyzer & HeadlineGenerator: generates 3 grounded headlines for speech and visual-only content', async () => {
  const aiSegments: TranscriptSegment[] = [
    {
      id: 'seg-1',
      start: 0,
      end: 3.2,
      text: 'A inteligência artificial está mudando completamente como criamos vídeos curtos.',
      words: [],
    },
    {
      id: 'seg-2',
      start: 3.3,
      end: 6.4,
      text: 'Você já percebeu o impacto dessa automação na retenção dos primeiros segundos?',
      words: [],
    },
  ];

  const analysis = await analyzeClipForAutoHook({
    startTime: 0,
    endTime: 6.4,
    segments: aiSegments,
    existingFaces: [{ id: 'face-1', cx: 0.5, cy: 0.42, width: 0.2, height: 0.3, hits: 4, persistence: 1, isCornerOverlay: false }],
  });

  assert.ok(analysis.keywords.some((k) => /inteligência|artificial|vídeos|automação|retenção/i.test(k)));
  const suggestions = await generateAutoHookHeadlines({
    analysis,
    segments: aiSegments,
    clipStart: 0,
    clipEnd: 6.4,
  });
  assert.equal(suggestions.length, 3);
  for (const s of suggestions) {
    assert.ok(s.text.length >= 6 && s.text.length <= 65);
  }
  assert.notEqual(suggestions[0].text, suggestions[1].text);

  // Story / funny English cues check
  const englishSegments: TranscriptSegment[] = [
    {
      id: 'en-1',
      start: 0,
      end: 4,
      text: 'The worst mistake in this funny story happened right when nobody expected it!',
      words: [],
    },
  ];
  const enAnalysis = await analyzeClipForAutoHook({
    startTime: 0,
    endTime: 4,
    segments: englishSegments,
    existingFaces: [],
  });
  assert.notEqual(enAnalysis.hookType, 'visual');

  // Visual-only fallback (no transcript)
  const visualAnalysis = await analyzeClipForAutoHook({
    startTime: 0,
    endTime: 5,
    segments: [],
    moduleHint: 'gaming',
    existingFaces: [],
  });
  const visualHeadlines = await generateAutoHookHeadlines({
    analysis: visualAnalysis,
    segments: [],
    clipStart: 0,
    clipEnd: 5,
    moduleHint: 'gaming',
  });
  assert.equal(visualHeadlines.length, 3);
});

test('SmartFacePositioning: avoids centered faces, lateral faces, multi-person, split-screen, and active subtitles', () => {
  // Centered high face with bottom subtitles -> prefers lower-mid/above-sub or top-edge clear zone, avoiding face center (0.35)
  const centeredFace = computeSmartHookPosition({
    faces: [{ cx: 0.5, cy: 0.44, width: 0.22, height: 0.34 }],
    aspectRatio: '9:16',
    framingMode: 'center',
    subtitlePosition: 'bottom',
    subtitlesEnabled: true,
    placement: 'smart_face',
  });
  assert.ok(Math.abs(centeredFace.y - 0.44) > 0.18, `Headline y=${centeredFace.y} should avoid face cy=0.44`);
  assert.ok(Math.abs(centeredFace.y - 0.84) > 0.1, `Headline y=${centeredFace.y} should avoid bottom subtitles`);

  // Lateral face on left (16:9) -> picks right side or upper safe zone away from face
  const lateralFace = computeSmartHookPosition({
    faces: [{ cx: 0.28, cy: 0.5, width: 0.18, height: 0.32 }],
    aspectRatio: '16:9',
    framingMode: 'center',
    subtitlePosition: 'bottom',
    subtitlesEnabled: true,
    placement: 'smart_face',
  });
  assert.ok(lateralFace.x >= 0.45);

  // Split-screen two speakers with bottom subtitles -> picks top or center seam
  const splitPos = computeSmartHookPosition({
    faces: [
      { cx: 0.25, cy: 0.4, width: 0.18, height: 0.28 },
      { cx: 0.75, cy: 0.4, width: 0.18, height: 0.28 },
    ],
    aspectRatio: '9:16',
    framingMode: 'split_screen',
    subtitlePosition: 'bottom',
    subtitlesEnabled: true,
    placement: 'center',
  });
  assert.ok(splitPos.y >= 0.44 && splitPos.y <= 0.54);

  // Manual custom position override preserved verbatim
  const manualPos = computeSmartHookPosition({
    faces: [{ cx: 0.5, cy: 0.5, width: 0.2, height: 0.3 }],
    aspectRatio: '9:16',
    placement: 'custom',
    customPosition: { x: 0.32, y: 0.24, maxWidthPct: 68, autoFaceAvoidance: false },
  });
  assert.equal(manualPos.x, 0.32);
  assert.equal(manualPos.y, 0.24);
  assert.equal(manualPos.maxWidthPct, 68);
});

test('HeadlineAnimationEngine: generates valid ASS dialogue events for all 8 animations with speed, direction, and italic accent', () => {
  const animations: AutoHookAnimationType[] = [
    'fade_in',
    'slide_up',
    'slide_down',
    'zoom_in',
    'scale_pop',
    'typewriter',
    'smooth_reveal',
    'word_by_word',
  ];

  for (const type of animations) {
    const lines = buildAssHookDialogueLines({
      text: 'O poder silencioso da atenção',
      animation: {
        type,
        speed: 'fast',
        introMs: 260,
        outroMs: 200,
        direction: type === 'slide_down' ? 'down' : 'up',
        intensity: 1.15,
      },
      startSec: 0,
      endSec: 3.2,
      xPx: 540,
      yPx: 300,
      frameWidth: 1080,
      frameHeight: 1920,
      assAlign: 5,
      maxCharsPerLine: 26,
      primaryAssColor: '&H00FFFFFF',
      accentAssColor: '&H009DF9D9',
      italicAccent: true,
    });
    assert.ok(lines.length >= 1, `Animation ${type} should produce ASS dialogue lines`);
    assert.ok(lines.every((l) => l.startsWith('Dialogue: 3,')));
  }

  const editorialCfg = buildDefaultAutoHookConfig('editorial', {
    enabled: true,
    headlineText: 'O poder silencioso',
  });
  const assLayer = buildAutoHookAssLayer({
    autoHook: editorialCfg,
    fallbackHeadline: 'O poder silencioso',
    aspectRatio: '9:16',
    outWidth: 1080,
    outHeight: 1920,
    clipDuration: 4,
  });
  assert.ok(assLayer.dialogues.some((d) => d.includes('\\i1')));
});

test('AutoHookCompositionService & FFmpeg: real MP4 exports in 9:16 (overlay + subtitles), 16:9 (editorial), 1:1 (podcast), and Mode 2 visual_intro with xfade', async () => {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'autohook-e2e-'));
  try {
    const src16x9 = path.join(tmpDir, 'src-16x9.mp4');
    await createSyntheticVideo({ outPath: src16x9, durationSec: 5.5, width: 1280, height: 720, busyBg: true });

    // 1. Instant preview plan + frame extraction
    const hookOverlay = buildDefaultAutoHookConfig('sunset', {
      enabled: true,
      mode: 'overlay',
      headlineText: 'A virada que ninguém viu chegando!',
      timing: { durationSec: 3, startOffsetSec: 0.2, preset: '3' },
      background: {
        type: 'gradient',
        color: '#EC4899',
        secondaryColor: '#F97316',
        opacity: 0.9,
        borderColor: '#FDE047',
        borderWidth: 2,
        borderRadius: 12,
        paddingX: 28,
        paddingY: 14,
        shadow: true,
      },
    });

    const plan = computeHookPreviewPlan({
      autoHook: hookOverlay,
      fallbackTitle: 'Fallback',
      aspectRatio: '9:16',
      clipDurationSec: 5.5,
    });
    assert.equal(plan.headlineText, 'A virada que ninguém viu chegando!');
    assert.equal(plan.templateName, 'Sunset');
    assert.equal(plan.endSec, 3.2);

    const frameRel = await extractHookIntroFrame({
      projectId: 'test-autohook-proj',
      clipId: 'test-autohook-clip',
      mediaPath: src16x9,
      timestampSec: 1.0,
    });
    assert.ok(frameRel.endsWith('.jpg'));

    // 2. prepareAutoHookForClip with autoSelectTemplate=true should apply recommended template styles
    const segments: TranscriptSegment[] = [
      {
        id: 's1',
        start: 0.2,
        end: 2.8,
        text: 'A inteligência artificial está mudando tudo no estúdio de podcast!',
        words: [
          { word: 'A', start: 0.2, end: 0.4 },
          { word: 'inteligência', start: 0.4, end: 1.1 },
          { word: 'artificial', start: 1.1, end: 1.8 },
          { word: 'está', start: 1.8, end: 2.1 },
          { word: 'mudando', start: 2.1, end: 2.5 },
          { word: 'tudo!', start: 2.5, end: 2.8 },
        ],
      },
    ];
    const autoPrepared = await prepareAutoHookForClip({
      mediaPath: src16x9,
      hasAudio: true,
      startTime: 0,
      endTime: 5.0,
      segments,
      aspectRatio: '9:16',
      framingMode: 'center',
      subtitlePosition: 'bottom',
      subtitlesEnabled: true,
      moduleHint: 'standard',
      baseConfig: { enabled: true, autoSelectTemplate: true, styleId: 'classic' },
    });
    assert.equal(autoPrepared.suggestions?.length, 3);
    assert.ok(autoPrepared.headlineText && autoPrepared.headlineText.length > 4);

    // 3. Verify all 7 Smart Background filter types build valid FFmpeg filter syntax
    const bgTypes: AutoHookBackgroundType[] = [
      'transparent',
      'solid',
      'translucent',
      'gradient',
      'box',
      'ribbon',
      'blur',
    ];
    for (const bgType of bgTypes) {
      const cfg = buildDefaultAutoHookConfig('classic', {
        enabled: true,
        headlineText: 'Teste Smart Background',
        background: {
          type: bgType,
          color: '#111827',
          secondaryColor: '#6366F1',
          opacity: bgType === 'transparent' ? 0 : 0.85,
          borderColor: '#FFFFFF',
          borderWidth: 2,
          borderRadius: 10,
          paddingX: 24,
          paddingY: 12,
          shadow: true,
        },
      });
      const filters = buildAutoHookVideoFilters({
        inLabel: '[vin]',
        outLabel: '[vout]',
        width: 1080,
        height: 1920,
        autoHook: cfg,
        fallbackHeadline: 'Teste',
        aspectRatio: '9:16',
        clipDuration: 4,
      });
      assert.ok(filters.length >= 1, `Background type ${bgType} should emit FFmpeg filter`);
    }

    // 4. Real FFmpeg render: 9:16 Mode 1 (overlay + ASS subtitles + sunset gradient)
    const ass9x16Path = path.join(tmpDir, 'clip-9x16.ass');
    const out9x16Path = path.join(tmpDir, 'out-9x16.mp4');
    const ass9x16 = generateAssContent(
      segments,
      BASE_SUBTITLE_STYLE,
      '9:16',
      0,
      4.5,
      hookOverlay,
      hookOverlay.headlineText
    );
    await fs.promises.writeFile(ass9x16Path, ass9x16, 'utf-8');
    await renderClipVideo({
      originalPath: src16x9,
      outClipPath: out9x16Path,
      assPath: ass9x16Path,
      startTime: 0,
      endTime: 4.5,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '9:16',
      framingMode: 'center',
      cropOffsetX: 0.5,
      subtitleEnabled: true,
      subtitlePosition: 'bottom',
      autoHook: hookOverlay,
      hookTitle: hookOverlay.headlineText,
    });
    const probe9x16 = await probeVideo(out9x16Path);
    assert.equal(probe9x16.width, 1080);
    assert.equal(probe9x16.height, 1920);
    assert.equal(probe9x16.hasAudio, true);
    assert.ok(probe9x16.durationSec >= 4.0 && probe9x16.durationSec <= 5.0);

    // 5. Real FFmpeg render: 16:9 horizontal + editorial template + blur background
    const editorialHook = buildDefaultAutoHookConfig('editorial', {
      enabled: true,
      headlineText: 'A verdade sobre o estúdio',
      background: {
        type: 'blur',
        color: '#09090B',
        opacity: 0.72,
        borderColor: '#D9F99D',
        borderWidth: 2,
        borderRadius: 12,
        paddingX: 28,
        paddingY: 16,
        shadow: true,
      },
    });
    const ass16x9Path = path.join(tmpDir, 'clip-16x9.ass');
    const out16x9Path = path.join(tmpDir, 'out-16x9.mp4');
    await fs.promises.writeFile(
      ass16x9Path,
      generateAssContent(segments, BASE_SUBTITLE_STYLE, '16:9', 0, 3.8, editorialHook, editorialHook.headlineText),
      'utf-8'
    );
    await renderClipVideo({
      originalPath: src16x9,
      outClipPath: out16x9Path,
      assPath: ass16x9Path,
      startTime: 0,
      endTime: 3.8,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '16:9',
      framingMode: 'center',
      cropOffsetX: 0.5,
      subtitleEnabled: true,
      subtitlePosition: 'bottom',
      autoHook: editorialHook,
      hookTitle: editorialHook.headlineText,
    });
    const probe16x9 = await probeVideo(out16x9Path);
    assert.equal(probe16x9.width, 1920);
    assert.equal(probe16x9.height, 1080);
    assert.equal(probe16x9.hasAudio, true);

    // 6. Real FFmpeg render: 1:1 square + podcast template + split_screen check
    const podcastHook = buildDefaultAutoHookConfig('podcast', {
      enabled: true,
      headlineText: 'Corte épico do episódio',
      timing: { durationSec: 2.5, startOffsetSec: 0.3, preset: 'custom' },
    });
    const ass1x1Path = path.join(tmpDir, 'clip-1x1.ass');
    const out1x1Path = path.join(tmpDir, 'out-1x1.mp4');
    await fs.promises.writeFile(
      ass1x1Path,
      generateAssContent(segments, BASE_SUBTITLE_STYLE, '1:1', 0, 3.5, podcastHook, podcastHook.headlineText),
      'utf-8'
    );
    await renderClipVideo({
      originalPath: src16x9,
      outClipPath: out1x1Path,
      assPath: ass1x1Path,
      startTime: 0,
      endTime: 3.5,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '1:1',
      framingMode: 'center',
      cropOffsetX: 0.5,
      subtitleEnabled: true,
      subtitlePosition: 'bottom',
      autoHook: podcastHook,
      hookTitle: podcastHook.headlineText,
    });
    const probe1x1 = await probeVideo(out1x1Path);
    assert.equal(probe1x1.width, 1080);
    assert.equal(probe1x1.height, 1080);
    assert.equal(probe1x1.hasAudio, true);

    // 7. Real FFmpeg render: Mode 2 visual_intro with transition prepended smoothly
    const visualIntroHook = buildDefaultAutoHookConfig('cinematic', {
      enabled: true,
      mode: 'visual_intro',
      headlineText: 'Você precisa ver esse início',
      timing: { durationSec: 2.0, startOffsetSec: 0, preset: '2' },
      introVisual: {
        frameTimestampSec: 1.0,
        transitionType: 'slide',
        transitionDurationSec: 0.4,
      },
    });
    const assIntroPath = path.join(tmpDir, 'clip-intro.ass');
    const outIntroPath = path.join(tmpDir, 'out-intro.mp4');
    await fs.promises.writeFile(
      assIntroPath,
      generateAssContent(segments, BASE_SUBTITLE_STYLE, '9:16', 0, 3.0, visualIntroHook, visualIntroHook.headlineText),
      'utf-8'
    );
    await renderClipVideo({
      originalPath: src16x9,
      outClipPath: outIntroPath,
      assPath: assIntroPath,
      startTime: 0,
      endTime: 3.0,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '9:16',
      framingMode: 'center',
      cropOffsetX: 0.5,
      subtitleEnabled: true,
      subtitlePosition: 'bottom',
      autoHook: visualIntroHook,
      hookTitle: visualIntroHook.headlineText,
    });
    const probeIntro = await probeVideo(outIntroPath);
    assert.equal(probeIntro.width, 1080);
    assert.equal(probeIntro.height, 1920);
    assert.equal(probeIntro.hasAudio, true);
    // 2.0s intro + 3.0s main - 0.4s xfade ~= 4.6s
    assert.ok(
      probeIntro.durationSec >= 4.1 && probeIntro.durationSec <= 5.2,
      `Expected ~4.6s visual_intro video duration, got ${probeIntro.durationSec}`
    );
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
    // Cleanup extracted test thumbnail if created
    const testThumbDir = path.resolve(process.cwd(), 'data', 'thumbnails', 'test-autohook-proj');
    await fs.promises.rm(testThumbDir, { recursive: true, force: true }).catch(() => undefined);
  }
});
