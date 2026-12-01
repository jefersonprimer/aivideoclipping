import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { analyzeVideoForAutoSfx } from '../autosfx/AutoSfxAnalyzer.ts';
import { probeVideo, renderClipVideo } from '../ffmpeg.ts';
import type {
  AutoTransitionEvent,
  AutoTransitionType,
  Clip,
  SpeechKeptInterval,
  TranscriptSegment,
} from '../types.ts';
import { analyzeClipForAutoTransitions } from './AutoTransitionsAnalyzer.ts';
import {
  buildAutoTransitionsVideoFilters,
  remapAutoTransitionEventsForCuts,
  resolveEffectiveAutoTransitionEvents,
} from './AutoTransitionsRenderer.ts';
import {
  applyAutoTransitionsAction,
  createDefaultAutoTransitionConfig,
  selectAutoTransitions,
  TRANSITION_LIBRARY,
} from './AutoTransitionsSelectionService.ts';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

async function createMultiSceneFixture(tmpDir: string): Promise<string> {
  const outMp4 = path.join(tmpDir, 'autotransitions-fixture.mp4');
  // 10s 1280x720 fixture with 3 strongly distinct visual scenes:
  // 0..3.5s: deep navy studio + warm amber box
  // 3.5..7.0s: emerald green room + white card
  // 7.0..10.0s: crimson stage + cyan highlight bar
  const vf = [
    "drawbox=x=0:y=0:w=1280:h=720:color=0x0F172A@1:t=fill:enable='lt(t,3.5)'",
    "drawbox=x=180:y=160:w=360:h=360:color=0xF59E0B@1:t=fill:enable='lt(t,3.5)'",
    "drawbox=x=0:y=0:w=1280:h=720:color=0x064E3B@1:t=fill:enable='between(t,3.5,7.0)'",
    "drawbox=x=680:y=140:w=400:h=420:color=0xF8FAFC@1:t=fill:enable='between(t,3.5,7.0)'",
    "drawbox=x=0:y=0:w=1280:h=720:color=0x7F1D1D@1:t=fill:enable='gte(t,7.0)'",
    "drawbox=x=320:y=240:w=640:h=220:color=0x06B6D4@1:t=fill:enable='gte(t,7.0)'",
  ].join(',');

  const audioExpr =
    '0.08*sin(2*PI*220*t)*between(t,0.2,3.2)+' +
    '0.12*sin(2*PI*310*t)*between(t,3.6,6.8)+' +
    '0.10*sin(2*PI*260*t)*between(t,7.1,9.7)';

  await execFileAsync(FFMPEG_PATH, [
    '-y',
    '-f',
    'lavfi',
    '-i',
    'color=c=#18181B:s=1280x720:r=24:d=10',
    '-f',
    'lavfi',
    '-i',
    `aevalsrc='${audioExpr}':d=10:s=44100`,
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
    outMp4,
  ]);
  return outMp4;
}

async function extractFrameRgbBuffer(videoPath: string, atSec: number): Promise<Buffer> {
  const { stdout } = await execFileAsync(
    FFMPEG_PATH,
    [
      '-ss',
      String(atSec),
      '-i',
      videoPath,
      '-frames:v',
      '1',
      '-vf',
      'scale=128:72',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      'pipe:1',
    ],
    { encoding: 'buffer', maxBuffer: 2 * 1024 * 1024 }
  );
  return stdout;
}

function computeMeanAbsFrameDiff(a: Buffer, b: Buffer): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let sum = 0;
  for (let i = 0; i < len; i++) {
    sum += Math.abs(a[i] - b[i]);
  }
  return sum / len;
}

function makeBaseClip(overrides: Partial<Clip> = {}): Clip {
  return {
    id: 'clip-tr-1',
    projectId: 'proj-tr-1',
    mediaId: 'media-tr-1',
    title: 'Teste Auto Transitions Profissional',
    reason: 'Mudança de cena e tópico narrativo',
    score: 91,
    startTime: 0,
    endTime: 10,
    aspectRatio: '16:9',
    framingMode: 'center',
    cropOffsetX: 0.5,
    subtitleStyle: {
      enabled: false,
      presetId: 'viral-bold',
      fontFamily: 'DejaVu Sans',
      fontSize: 48,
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
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

test('Auto Transitions: intelligent analysis, dry cut preservation, anti-Zoom conflict, Auto SFX dedup & undo/redo', async () => {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'autotransitions-unit-'));
  try {
    const sourcePath = await createMultiSceneFixture(tmpDir);

    const segments: TranscriptSegment[] = [
      {
        id: 's1',
        start: 0.2,
        end: 3.1,
        text: 'Primeiro vamos entender o contexto inicial da história.',
        words: [],
        speaker: 'Host',
      },
      {
        id: 's2',
        start: 3.55,
        end: 6.5,
        text: 'Agora mudando de assunto: veja o novo cenário completamente diferente.',
        words: [],
        speaker: 'Guest',
      },
      {
        id: 's3',
        start: 8.6,
        end: 9.8,
        text: 'Dias depois descobrimos a verdade por trás do resultado.',
        words: [],
        speaker: 'Host',
      },
    ];

    const clip = makeBaseClip({
      endTime: 10,
      smartLayout: {
        camera: { x: 0.05, y: 0.05, width: 0.28, height: 0.24 },
        autoDetected: true,
        intervals: [
          { start: 0, end: 5.0, mode: 'gameplay_full' },
          { start: 5.0, end: 10.0, mode: 'camera_full' },
        ],
      },
      autoZoom: {
        enabled: true,
        style: 'dynamic',
        intensity: 'balanced',
        faceTracking: true,
        smartSpeakerFocus: true,
        minTimeBetweenZoomsSec: 2.5,
        defaultRampInSec: 0.35,
        defaultHoldSec: 0.5,
        defaultRampOutSec: 0.35,
        includeZoomOut: false,
        undoStack: [],
        redoStack: [],
        status: 'ready',
        keyframes: [
          {
            id: 'kz-1',
            startSec: 3.2,
            endSec: 4.3,
            rampInSec: 0.4,
            holdSec: 0.4,
            rampOutSec: 0.3,
            startZoom: 1,
            peakZoom: 1.24,
            endZoom: 1,
            focusX: 0.5,
            focusY: 0.45,
            easing: 'ease_in_out',
            movementType: 'dynamic',
            momentKind: 'vocal_intensity',
            label: 'Ênfase em fala',
            reason: 'Ênfase em fala',
            confidence: 0.9,
            source: 'ai',
            enabled: true,
          },
        ],
      },
    });

    const analysis = await analyzeClipForAutoTransitions({
      clip,
      mediaPath: sourcePath,
      transcriptSegments: segments,
    });

    assert.ok(analysis.detectedChangesCount >= 2, 'Should detect multiple scene/topic/gameplay transitions');
    assert.ok(
      analysis.moments.some((m) => m.kind === 'gameplay_switch'),
      'Should detect gameplay <-> facecam switch'
    );
    assert.ok(
      analysis.moments.some((m) => m.kind === 'time_passage' || m.kind === 'story_beat'),
      'Should detect time passage or story beat from transcript'
    );

    // Verify anti-Zoom conflict prevents choosing zoom-based transitions near active Auto Zoom keyframe
    const zoomAwareConfig = createDefaultAutoTransitionConfig({
      enabled: true,
      style: 'dynamic',
      intensity: 'dynamic',
      defaultDurationSec: 0.38,
      avoidZoomConflict: true,
      preserveDryCutsOnFastPace: true,
    });
    const selected = selectAutoTransitions({
      clipId: clip.id,
      durationSec: 10,
      analysis,
      config: zoomAwareConfig,
      activeZoomKeyframes: clip.autoZoom?.keyframes,
    });

    assert.ok(selected.events.length >= 1, 'Should select at least 1 transition');
    for (const ev of selected.events) {
      const nearZoom = Math.abs(ev.startSec - 3.6) < 0.75;
      if (nearZoom) {
        assert.ok(
          ev.type !== 'smooth_zoom_in' && ev.type !== 'smooth_zoom_out' && ev.type !== 'zoom_blur',
          `Transition near active Auto Zoom must not be zoom-based, got ${ev.type}`
        );
      }
    }

    // Verify fast-paced clip preserves dry cuts (cortes secos)
    const fastAnalysis = {
      clipStart: 0,
      clipEnd: 12,
      analyzedAt: new Date().toISOString(),
      sceneCutRatePerMin: 28,
      isFastPaced: true,
      detectedChangesCount: 5,
      dryCutsPreservedCount: 0,
      moments: [
        {
          id: 'f1',
          timeSec: 1.5,
          kind: 'camera_shift' as const,
          confidence: 0.72,
          visualDelta: 42,
          colorShift: 12,
          isFastCut: true,
          hasActiveZoomNearby: false,
          label: 'Corte rápido 1',
          reason: 'Corte react rápido',
        },
        {
          id: 'f2',
          timeSec: 2.8,
          kind: 'speech_cut' as const,
          confidence: 0.65,
          visualDelta: 15,
          colorShift: 8,
          isFastCut: true,
          hasActiveZoomNearby: false,
          label: 'Corte fala',
          reason: 'Silêncio curto',
        },
        {
          id: 'f3',
          timeSec: 6.0,
          kind: 'environment_change' as const,
          confidence: 0.91,
          visualDelta: 78,
          colorShift: 26,
          isFastCut: false,
          hasActiveZoomNearby: false,
          label: 'Novo ambiente',
          reason: 'Mudança forte',
        },
      ],
    };

    const fastSelected = selectAutoTransitions({
      clipId: clip.id,
      durationSec: 12,
      analysis: fastAnalysis,
      config: createDefaultAutoTransitionConfig({
        enabled: true,
        style: 'modern',
        preserveDryCutsOnFastPace: true,
      }),
    });
    assert.ok(
      fastSelected.analysisCache.dryCutsPreservedCount >= 2,
      'Fast-paced react cuts should preserve dry cuts'
    );
    assert.equal(fastSelected.events.length, 1, 'Only major environment_change gets a transition');

    // Verify Randomize with different seeds varies selection coherently
    const rand1 = selectAutoTransitions({
      clipId: clip.id,
      durationSec: 10,
      analysis,
      config: zoomAwareConfig,
      activeZoomKeyframes: clip.autoZoom?.keyframes,
      seed: 101,
    });
    const rand2 = selectAutoTransitions({
      clipId: clip.id,
      durationSec: 10,
      analysis,
      config: zoomAwareConfig,
      activeZoomKeyframes: clip.autoZoom?.keyframes,
      seed: 909,
    });
    assert.ok(rand1.events.length >= 1 && rand2.events.length >= 1);

    // Verify Edit Actions: apply_draft -> add_manual -> update -> delete -> undo -> redo -> remove_all
    let cfg = createDefaultAutoTransitionConfig({
      ...zoomAwareConfig,
      draftEvents: selected.events,
      hasPendingDraft: true,
    });
    cfg = applyAutoTransitionsAction({
      config: cfg,
      clipId: clip.id,
      clipDurationSec: 10,
      payload: { action: 'apply_draft' },
    });
    assert.equal(cfg.hasPendingDraft, false);
    assert.equal(cfg.events.length, selected.events.length);

    cfg = applyAutoTransitionsAction({
      config: cfg,
      clipId: clip.id,
      clipDurationSec: 10,
      payload: {
        action: 'add_manual_event',
        event: { startSec: 5.2, type: 'whip_pan', durationSec: 0.35, direction: 'right' },
      },
    });
    const manualEv = cfg.events.find((e) => e.isManual);
    assert.ok(manualEv, 'Manual transition should be added');

    cfg = applyAutoTransitionsAction({
      config: cfg,
      clipId: clip.id,
      clipDurationSec: 10,
      payload: {
        action: 'update_event',
        eventId: manualEv.id,
        patch: { durationSec: 0.6, type: 'light_leak' },
      },
    });
    const updatedEv = cfg.events.find((e) => e.id === manualEv.id);
    assert.equal(updatedEv?.type, 'light_leak');
    assert.equal(updatedEv?.durationSec, 0.6);

    const beforeDel = cfg.events.length;
    cfg = applyAutoTransitionsAction({
      config: cfg,
      clipId: clip.id,
      clipDurationSec: 10,
      payload: { action: 'delete_event', eventId: manualEv.id },
    });
    assert.equal(cfg.events.length, beforeDel - 1);

    cfg = applyAutoTransitionsAction({
      config: cfg,
      clipId: clip.id,
      clipDurationSec: 10,
      payload: { action: 'undo' },
    });
    assert.equal(cfg.events.length, beforeDel);

    cfg = applyAutoTransitionsAction({
      config: cfg,
      clipId: clip.id,
      clipDurationSec: 10,
      payload: { action: 'redo' },
    });
    assert.equal(cfg.events.length, beforeDel - 1);

    cfg = applyAutoTransitionsAction({
      config: cfg,
      clipId: clip.id,
      clipDurationSec: 10,
      payload: { action: 'remove_all' },
    });
    assert.equal(cfg.events.length, 0);

    // Verify Speech Cleanup interval remapping
    const keptIntervals: SpeechKeptInterval[] = [
      { sourceStart: 0.0, sourceEnd: 3.0, editedStart: 0.0, editedEnd: 3.0 },
      { sourceStart: 4.0, sourceEnd: 10.0, editedStart: 3.0, editedEnd: 9.0 },
    ];
    const remapped = remapAutoTransitionEventsForCuts(
      [
        {
          id: 'tr-remap-1',
          clipId: clip.id,
          startSec: 6.0,
          durationSec: 0.4,
          type: 'cross_dissolve',
          category: 'basic',
          direction: 'auto',
          intensity: 'balanced',
          momentKind: 'scene_change',
          reason: 'Cut shift check',
          confidence: 0.9,
          enabled: true,
        },
      ],
      keptIntervals,
      9.0
    );
    assert.equal(remapped.length, 1);
    assert.equal(remapped[0].startSec, 5.0);

    // Verify Auto SFX integration suggests transition SFX without duplicating close timestamps
    const clipWithTransitions = makeBaseClip({
      endTime: 10,
      autoTransitions: createDefaultAutoTransitionConfig({
        enabled: true,
        events: [
          {
            id: 'tr-sfx-1',
            clipId: clip.id,
            startSec: 3.5,
            durationSec: 0.36,
            type: 'whip_pan',
            category: 'dynamic',
            direction: 'left',
            intensity: 'dynamic',
            momentKind: 'scene_change',
            reason: 'Whip pan em mudança de cena',
            confidence: 0.92,
            enabled: true,
          },
        ],
      }),
    });
    const sfxAnalysis = await analyzeVideoForAutoSfx({
      clip: clipWithTransitions,
      mediaPath: sourcePath,
      hasAudio: true,
      segments,
    });
    const near35 = sfxAnalysis.moments.filter(
      (m) => m.kind === 'transition' && Math.abs(m.startSec - 3.5) <= 0.65
    );
    assert.equal(near35.length, 1, 'Auto SFX should include exactly 1 transition cue near 3.5s without duplicating');
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Auto Transitions FFmpeg Render: all 18 transition effects compile & render cleanly preserving duration, audio & 9:16/1:1/16:9', async () => {
  assert.equal(TRANSITION_LIBRARY.length, 18, 'Library must contain all 18 requested transition types');

  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'autotransitions-ffmpeg-'));
  try {
    const sourcePath = await createMultiSceneFixture(tmpDir);
    const allTypes: AutoTransitionType[] = TRANSITION_LIBRARY.map((m) => m.type);

    // Render batches of non-overlapping transitions to cover ALL 18 effects with real FFmpeg runs
    // Group 1: fade_in + 4 mid transitions + fade_out (9:16)
    // Group 2: 4 mid transitions (16:9)
    // Group 3: 4 mid transitions (1:1)
    // Group 4: remaining 4 mid transitions (16:9)
    const midTypes = allTypes.filter((t) => t !== 'fade_in' && t !== 'fade_out');
    assert.equal(midTypes.length, 16);

    const makeEvent = (id: string, type: AutoTransitionType, startSec: number): AutoTransitionEvent => {
      const meta = TRANSITION_LIBRARY.find((m) => m.type === type)!;
      return {
        id,
        clipId: 'clip-render',
        startSec,
        durationSec: 0.3,
        type,
        category: meta.category,
        direction: meta.defaultDirection,
        intensity: 'balanced',
        momentKind: 'scene_change',
        reason: `Test ${type}`,
        confidence: 0.9,
        enabled: true,
      };
    };

    const batches: Array<{
      name: string;
      aspectRatio: '9:16' | '16:9' | '1:1';
      events: AutoTransitionEvent[];
    }> = [
      {
        name: 'batch-1-9x16',
        aspectRatio: '9:16',
        events: [
          makeEvent('b1-0', 'fade_in', 0),
          makeEvent('b1-1', midTypes[0], 1.1),
          makeEvent('b1-2', midTypes[1], 2.2),
          makeEvent('b1-3', midTypes[2], 3.5),
          makeEvent('b1-4', midTypes[3], 4.6),
          makeEvent('b1-5', 'fade_out', 6.0),
        ],
      },
      {
        name: 'batch-2-16x9',
        aspectRatio: '16:9',
        events: [
          makeEvent('b2-1', midTypes[4], 1.1),
          makeEvent('b2-2', midTypes[5], 2.2),
          makeEvent('b2-3', midTypes[6], 3.5),
          makeEvent('b2-4', midTypes[7], 4.6),
        ],
      },
      {
        name: 'batch-3-1x1',
        aspectRatio: '1:1',
        events: [
          makeEvent('b3-1', midTypes[8], 1.1),
          makeEvent('b3-2', midTypes[9], 2.2),
          makeEvent('b3-3', midTypes[10], 3.5),
          makeEvent('b3-4', midTypes[11], 4.6),
        ],
      },
      {
        name: 'batch-4-16x9',
        aspectRatio: '16:9',
        events: [
          makeEvent('b4-1', midTypes[12], 1.1),
          makeEvent('b4-2', midTypes[13], 2.2),
          makeEvent('b4-3', midTypes[14], 3.5),
          makeEvent('b4-4', midTypes[15], 4.6),
        ],
      },
    ];

    // Baseline render without transitions for pixel-diff verification
    const baseOut = path.join(tmpDir, 'baseline-16x9.mp4');
    await renderClipVideo({
      originalPath: sourcePath,
      outClipPath: baseOut,
      startTime: 0,
      endTime: 6,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '16:9',
      cropOffsetX: 0.5,
      framingMode: 'center',
      subtitleEnabled: false,
    });

    for (const batch of batches) {
      const outPath = path.join(tmpDir, `${batch.name}.mp4`);
      const autoTransitions = createDefaultAutoTransitionConfig({
        enabled: true,
        events: batch.events,
      });
      assert.equal(resolveEffectiveAutoTransitionEvents(autoTransitions).length, batch.events.length);

      const filterPlan = buildAutoTransitionsVideoFilters({
        inLabel: '[v_in]',
        outLabel: '[v_out]',
        outW: batch.aspectRatio === '9:16' ? 1080 : batch.aspectRatio === '16:9' ? 1920 : 1080,
        outH: batch.aspectRatio === '9:16' ? 1920 : 1080,
        durationSec: 6,
        autoTransitions,
      });
      assert.equal(filterPlan.applied, true);
      assert.ok(filterPlan.activeCount >= batch.events.length);

      await renderClipVideo({
        originalPath: sourcePath,
        outClipPath: outPath,
        startTime: 0,
        endTime: 6,
        srcWidth: 1280,
        srcHeight: 720,
        hasAudio: true,
        aspectRatio: batch.aspectRatio,
        cropOffsetX: 0.5,
        framingMode: 'center',
        subtitleEnabled: false,
        autoTransitions,
      });

      const probed = await probeVideo(outPath);
      const expectedW = batch.aspectRatio === '16:9' ? 1920 : 1080;
      const expectedH = batch.aspectRatio === '9:16' ? 1920 : 1080;
      assert.equal(probed.width, expectedW, `${batch.name} width mismatch`);
      assert.equal(probed.height, expectedH, `${batch.name} height mismatch`);
      assert.equal(probed.hasAudio, true, `${batch.name} audio missing`);
      assert.ok(
        probed.durationSec >= 5.75 && probed.durationSec <= 6.25,
        `${batch.name} duration drifted: ${probed.durationSec}s`
      );
    }

    // Verify visually that rendered transitions alter pixels at cut timestamp 3.5s vs baseline
    const [baseAtCut, trAtCut] = await Promise.all([
      extractFrameRgbBuffer(baseOut, 3.5),
      extractFrameRgbBuffer(path.join(tmpDir, 'batch-2-16x9.mp4'), 3.5),
    ]);
    const diff = computeMeanAbsFrameDiff(baseAtCut, trAtCut);
    assert.ok(diff > 1.5, `Expected visible pixel transition effect at t=3.5s, got diff=${diff.toFixed(2)}`);
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  }
});
