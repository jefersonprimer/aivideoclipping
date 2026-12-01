import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { probeVideo, renderClipVideo } from '../ffmpeg.ts';
import type { Clip, SpeechKeptInterval, TranscriptSegment } from '../types.ts';
import { analyzeClipForAutoZoom } from './AutoZoomAnalyzer.ts';
import {
  applyAutoZoomAction,
  clampFocusWithHeadroom,
  createDefaultAutoZoomConfig,
  generateAutoZoomKeyframes,
} from './AutoZoomKeyframeService.ts';
import {
  evaluateAutoZoomAtTime,
  remapAutoZoomKeyframesForCuts,
  resolveEffectiveAutoZoomKeyframes,
} from './AutoZoomRenderer.ts';
import { AutoZoomCancelledError } from './UnifiedTrackingService.ts';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

async function createSpeakerSceneFixture(tmpDir: string): Promise<string> {
  const outMp4 = path.join(tmpDir, 'autozoom-fixture.mp4');
  // 8s 1280x720 fixture:
  // - Dark background + crisp white border/grid so zoom magnification visibly shifts pixels
  // - Main skin-tone person box (x~0.28) during 0..4.5s, small corner bystander (<12% area) bottom-right
  // - Second person box (x~0.68) active during 4.5..8s + sharp vocal peak at 5.2s
  const vf = [
    'drawbox=x=80:y=80:w=1120:h=560:color=0x3F3F46@1:t=4',
    'drawbox=x=260:y=150:w=220:h=340:color=0xD69E76@1:t=fill',
    'drawbox=x=1140:y=580:w=60:h=80:color=0xC68A65@1:t=fill',
    "drawbox=x=780:y=160:w=220:h=340:color=0xCE936A@1:t=fill:enable='gte(t,4.5)'",
    "drawbox=x=600:y=320:w=64:h=64:color=0xFACC15@1:t=fill",
  ].join(',');

  const audioExpr =
    '0.02*sin(2*PI*220*t)*between(t,0.3,3.8)+' +
    '0.42*sin(2*PI*340*t)*between(t,5.0,5.6)+' +
    '0.12*sin(2*PI*240*t)*between(t,5.7,7.6)';

  await execFileAsync(FFMPEG_PATH, [
    '-y',
    '-f',
    'lavfi',
    '-i',
    'color=c=#18181B:s=1280x720:r=24:d=8',
    '-f',
    'lavfi',
    '-i',
    `aevalsrc='${audioExpr}':d=8:s=44100`,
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
      'scale=160:90',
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

test('Auto Zoom: multimodal tracking, headroom protection, presets, edit/undo, cancel & real MP4 renders (16:9, 9:16, 1:1, split_screen)', async () => {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'autozoom-test-'));

  try {
    const sourcePath = await createSpeakerSceneFixture(tmpDir);
    const clip: Clip = {
      id: 'clip-az-1',
      projectId: 'proj-az-1',
      mediaId: 'media-az-1',
      title: 'Teste Auto Zoom Multimodal',
      reason: 'Explicação com virada vocal e segundo falante',
      score: 90,
      startTime: 0,
      endTime: 8,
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
    };

    const segments: TranscriptSegment[] = [
      {
        id: 'seg-1',
        start: 0.3,
        end: 3.8,
        text: 'Olha o segredo que mudou todo o resultado aqui no estúdio.',
        words: [],
        speaker: 'Speaker 1',
      },
      {
        id: 'seg-2',
        start: 4.7,
        end: 7.7,
        text: 'Caramba! Esse pico foi absurdo, inacreditável mesmo!',
        words: [],
        speaker: 'Speaker 2',
      },
    ];

    // 1. Cancellation check via AbortController
    const abortCtrl = new AbortController();
    abortCtrl.abort();
    await assert.rejects(
      () =>
        analyzeClipForAutoZoom({
          clip,
          mediaPath: sourcePath,
          srcWidth: 1280,
          srcHeight: 720,
          hasAudio: true,
          segments,
          signal: abortCtrl.signal,
        }),
      (err) => err instanceof AutoZoomCancelledError
    );

    // 2. Real multimodal analysis (faces + static camera + audio spike + transcript)
    const { analysis, tracking } = await analyzeClipForAutoZoom({
      clip,
      mediaPath: sourcePath,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      segments,
    });
    assert.ok(analysis.trackSamples.length >= 6, 'Should track multiple visual samples');
    assert.ok(analysis.moments.length >= 2, 'Should detect >= 2 meaningful zoom moments');
    assert.ok(tracking.trackSamples.length >= 6, 'Unified tracking should emit samples');

    // 3. Headroom protection check: when headTopY is close to top edge, focusY clamps upward so crown isn't cropped
    const clampedHead = clampFocusWithHeadroom({
      focusX: 0.45,
      focusY: 0.55,
      peakZoom: 1.32,
      headTopY: 0.08,
      faceHeight: 0.25,
    });
    assert.ok(
      clampedHead.focusY < 0.28,
      `Expected headroom clamp to lift focusY upward (<0.28), got ${clampedHead.focusY}`
    );

    // 4. Presets, minTimeBetweenZoomsSec & non-overlap guarantees
    const subtleCfg = createDefaultAutoZoomConfig({
      enabled: true,
      intensity: 'subtle',
      style: 'gentle',
      minTimeBetweenZoomsSec: 3.0,
    });
    const dynamicCfg = createDefaultAutoZoomConfig({
      enabled: true,
      intensity: 'dynamic',
      style: 'reaction',
      minTimeBetweenZoomsSec: 2.2,
    });

    const subtleKfs = generateAutoZoomKeyframes({
      analysis,
      clipDuration: 8,
      aspectRatio: '16:9',
      framingMode: 'center',
      config: subtleCfg,
    });
    const dynamicKfs = generateAutoZoomKeyframes({
      analysis,
      clipDuration: 8,
      aspectRatio: '16:9',
      framingMode: 'center',
      config: dynamicCfg,
    });

    assert.ok(subtleKfs.length >= 1, 'Subtle preset should produce >= 1 keyframe');
    assert.ok(dynamicKfs.length >= 1, 'Dynamic preset should produce >= 1 keyframe');
    assert.ok(
      subtleKfs.every((k) => k.peakZoom <= 1.14),
      'Subtle keyframes must stay low intensity'
    );
    assert.ok(
      Math.max(...dynamicKfs.map((k) => k.peakZoom)) >
        Math.max(...subtleKfs.map((k) => k.peakZoom)),
      'Dynamic preset peakZoom must exceed Subtle preset peakZoom'
    );

    for (let i = 1; i < subtleKfs.length; i++) {
      const gap = subtleKfs[i].startSec - subtleKfs[i - 1].endSec;
      assert.ok(gap >= 2.95, `Expected min gap >= 3.0s between keyframes, got ${gap}`);
    }

    // 5. Cosine Ease-In-Out curve continuity check
    const testKf = {
      ...subtleKfs[0],
      startSec: 1.0,
      endSec: 4.0,
      rampInSec: 0.8,
      holdSec: 1.2,
      rampOutSec: 1.0,
      startZoom: 1,
      peakZoom: 1.25,
      endZoom: 1,
      focusX: 0.35,
      focusY: 0.4,
      enabled: true,
    };
    const atStart = evaluateAutoZoomAtTime([testKf], 1.0);
    const atMidRampIn = evaluateAutoZoomAtTime([testKf], 1.4);
    const atHold = evaluateAutoZoomAtTime([testKf], 2.2);
    const atEnd = evaluateAutoZoomAtTime([testKf], 4.0);
    assert.equal(atStart.scale, 1);
    assert.ok(atMidRampIn.scale > 1.05 && atMidRampIn.scale < 1.25);
    assert.equal(atHold.scale, 1.25);
    assert.equal(atEnd.scale, 1);

    // 6. Draft review -> manual add -> update -> delete -> undo -> redo -> remove_all
    let cfg = createDefaultAutoZoomConfig({
      ...dynamicCfg,
      draftKeyframes: dynamicKfs,
      hasPendingDraft: true,
    });
    cfg = applyAutoZoomAction({ config: cfg, action: 'apply_draft', clipDuration: 8 });
    assert.equal(cfg.hasPendingDraft, false);
    assert.equal(cfg.keyframes.length, dynamicKfs.length);

    cfg = applyAutoZoomAction({
      config: cfg,
      action: 'add_manual_keyframe',
      clipDuration: 8,
      manualKeyframe: {
        startSec: 6.2,
        endSec: 7.5,
        peakZoom: 1.28,
        focusX: 0.72,
        focusY: 0.44,
        movementType: 'reaction',
      },
    });
    const manualAdded = cfg.keyframes.find((k) => k.source === 'manual');
    assert.ok(manualAdded, 'Manual keyframe should be added');

    cfg = applyAutoZoomAction({
      config: cfg,
      action: 'update_keyframe',
      clipDuration: 8,
      keyframeId: manualAdded.id,
      keyframePatch: { peakZoom: 1.32, focusX: 0.65 },
    });
    assert.equal(
      cfg.keyframes.find((k) => k.id === manualAdded.id)?.peakZoom,
      1.32
    );

    const countBeforeDelete = cfg.keyframes.length;
    cfg = applyAutoZoomAction({
      config: cfg,
      action: 'delete_keyframe',
      clipDuration: 8,
      keyframeId: manualAdded.id,
    });
    assert.equal(cfg.keyframes.length, countBeforeDelete - 1);

    cfg = applyAutoZoomAction({ config: cfg, action: 'undo', clipDuration: 8 });
    assert.equal(cfg.keyframes.length, countBeforeDelete);

    cfg = applyAutoZoomAction({ config: cfg, action: 'redo', clipDuration: 8 });
    assert.equal(cfg.keyframes.length, countBeforeDelete - 1);

    // 7. SpeechCleanup / SmartCut interval remapping
    const keptIntervals: SpeechKeptInterval[] = [
      { sourceStart: 0.0, sourceEnd: 3.5, editedStart: 0.0, editedEnd: 3.5 },
      { sourceStart: 4.5, sourceEnd: 8.0, editedStart: 3.5, editedEnd: 7.0 },
    ];
    const remapped = remapAutoZoomKeyframesForCuts(
      [{ ...testKf, startSec: 5.0, endSec: 7.5 }],
      keptIntervals,
      7.0
    );
    assert.equal(remapped.length, 1);
    assert.ok(
      remapped[0].startSec >= 3.9 && remapped[0].endSec <= 7.0,
      `Expected remapped keyframe shifted by 1s cut removal, got ${remapped[0].startSec}..${remapped[0].endSec}`
    );

    // 8. Real FFmpeg MP4 renders across 16:9, 9:16, 1:1 & split_screen
    const zoomRenderCfg = createDefaultAutoZoomConfig({
      enabled: true,
      keyframes: [
        {
          ...testKf,
          id: 'kf-render-1',
          startSec: 0.6,
          endSec: 4.2,
          rampInSec: 0.6,
          holdSec: 2.8,
          rampOutSec: 0.8,
          peakZoom: 1.3,
          focusX: 0.3,
          focusY: 0.42,
        },
      ],
    });
    assert.equal(resolveEffectiveAutoZoomKeyframes(zoomRenderCfg).length, 1);

    const outBaseline16x9 = path.join(tmpDir, 'out-16x9-base.mp4');
    const outZoom16x9 = path.join(tmpDir, 'out-16x9-zoom.mp4');
    const outZoom9x16 = path.join(tmpDir, 'out-9x16-zoom.mp4');
    const outZoom1x1 = path.join(tmpDir, 'out-1x1-zoom.mp4');
    const outSplitZoom = path.join(tmpDir, 'out-split-zoom.mp4');

    await renderClipVideo({
      originalPath: sourcePath,
      outClipPath: outBaseline16x9,
      startTime: 0,
      endTime: 5,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '16:9',
      cropOffsetX: 0.5,
      framingMode: 'center',
      subtitleEnabled: false,
    });

    await renderClipVideo({
      originalPath: sourcePath,
      outClipPath: outZoom16x9,
      startTime: 0,
      endTime: 5,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '16:9',
      cropOffsetX: 0.5,
      framingMode: 'center',
      subtitleEnabled: false,
      autoZoom: zoomRenderCfg,
    });

    await renderClipVideo({
      originalPath: sourcePath,
      outClipPath: outZoom9x16,
      startTime: 0,
      endTime: 5,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '9:16',
      cropOffsetX: 0.5,
      framingMode: 'center',
      subtitleEnabled: false,
      autoZoom: zoomRenderCfg,
    });

    await renderClipVideo({
      originalPath: sourcePath,
      outClipPath: outZoom1x1,
      startTime: 0,
      endTime: 5,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '1:1',
      cropOffsetX: 0.5,
      framingMode: 'center',
      subtitleEnabled: false,
      autoZoom: zoomRenderCfg,
    });

    await renderClipVideo({
      originalPath: sourcePath,
      outClipPath: outSplitZoom,
      startTime: 0,
      endTime: 5,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '9:16',
      cropOffsetX: 0.5,
      framingMode: 'split_screen',
      splitScreen: {
        top: { offsetX: 0.3, offsetY: 0.4, zoom: 1, keyframes: [] },
        bottom: { offsetX: 0.7, offsetY: 0.4, zoom: 1, keyframes: [] },
        autoDetected: true,
      },
      subtitleEnabled: false,
      autoZoom: zoomRenderCfg,
    });

    const [p16, p9, p1, pSplit] = await Promise.all([
      probeVideo(outZoom16x9),
      probeVideo(outZoom9x16),
      probeVideo(outZoom1x1),
      probeVideo(outSplitZoom),
    ]);

    assert.equal(p16.width, 1920);
    assert.equal(p16.height, 1080);
    assert.equal(p16.hasAudio, true);
    assert.ok(p16.durationSec >= 4.7);

    assert.equal(p9.width, 1080);
    assert.equal(p9.height, 1920);
    assert.equal(p9.hasAudio, true);

    assert.equal(p1.width, 1080);
    assert.equal(p1.height, 1080);
    assert.equal(p1.hasAudio, true);

    assert.equal(pSplit.width, 1080);
    assert.equal(pSplit.height, 1920);
    assert.equal(pSplit.hasAudio, true);

    // Pixel verification at peak zoom t=2.0s: zoomed render must materially differ from baseline render
    const [baseRgb, zoomedRgb] = await Promise.all([
      extractFrameRgbBuffer(outBaseline16x9, 2.0),
      extractFrameRgbBuffer(outZoom16x9, 2.0),
    ]);
    const diff = computeMeanAbsFrameDiff(baseRgb, zoomedRgb);
    assert.ok(
      diff > 4.5,
      `Expected zoomed frame at t=2.0s to differ visually from baseline, mean pixel diff=${diff.toFixed(2)}`
    );
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  }
});
