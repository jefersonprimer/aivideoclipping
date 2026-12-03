import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'util';
import {
  computeCoverCropRect,
  resolveIntervalCompositionGeometry,
} from '../../src/lib/smartLayoutGeometry.ts';
import { probeVideo, renderClipVideo } from '../ffmpeg.ts';
import { suggestSmartLayout } from '../smartLayout.ts';
import type { SmartLayoutConfig, TranscriptSegment } from '../types.ts';
import { validateAndRepairSmartLayout } from './LayoutValidator.ts';
import {
  deduplicateCrossRegionParticipants,
  extractFaceAppearanceSignature,
} from './ParticipantTracker.ts';
import {
  analyzeWideTextAndContentFromRgb,
  evaluateObjectDemoSignal,
} from './SceneUnderstandingService.ts';
import { analyzeForSmartLayout } from './SmartLayoutAnalysisEngine.ts';
import { composeSmartLayout } from './SmartCompositionEngine.ts';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

async function runFfmpeg(args: string[]): Promise<void> {
  await execFileAsync(FFMPEG_PATH, args, { maxBuffer: 20 * 1024 * 1024 });
}

test('smartLayoutGeometry: cover crop preserves aspect ratios, 40/60 webcam_gameplay split, side-by-side two_speakers, and vertical input support', () => {
  // 1. Webcam + Gameplay 40/60 on 1920x1080
  const cam = { x: 0.72, y: 0.03, width: 0.26, height: 0.34 };
  const wgConfig: SmartLayoutConfig = {
    enabled: true,
    preset: 'webcam_gameplay',
    camera: cam,
    webcamRatio: 0.4,
    intervals: [
      {
        start: 0,
        end: 10,
        mode: 'webcam_gameplay',
        regions: {
          person1: { ...cam, faceCx: 0.85, faceCy: 0.17, faceHeight: 0.14 },
          contentRegion: { x: 0.15, y: 0.1, width: 0.55, height: 0.85 },
        },
      },
    ],
    autoDetected: true,
    facecamDetected: true,
  };

  const wgGeom = resolveIntervalCompositionGeometry({
    config: wgConfig,
    interval: wgConfig.intervals[0],
    srcWidth: 1920,
    srcHeight: 1080,
    roundToEven: true,
  });

  assert.equal(wgGeom.topHeight, 768);
  assert.equal(wgGeom.bottomHeight, 1152);
  assert.equal(wgGeom.cells.length, 2);
  assert.equal(wgGeom.cells[0].outW, 1080);
  assert.equal(wgGeom.cells[0].outH, 768);
  assert.equal(wgGeom.cells[1].outW, 1080);
  assert.equal(wgGeom.cells[1].outH, 1152);

  // Zero stretching: crop aspect matches cell aspect within 3% even-rounding tolerance
  for (const cell of wgGeom.cells) {
    const cellAspect = cell.outW / cell.outH;
    const cropAspect = cell.crop.cropW / cell.crop.cropH;
    assert.ok(
      Math.abs(cropAspect - cellAspect) / cellAspect < 0.03,
      `Expected aspect match for ${cell.id}: got ${cropAspect} vs ${cellAspect}`
    );
  }
  // Webcam crop must stay inside webcam overlay ROI (no gameplay bleed)
  assert.ok(wgGeom.cells[0].crop.normX >= cam.x - 0.01);
  assert.ok(wgGeom.cells[0].crop.normX + wgGeom.cells[0].crop.normW <= cam.x + cam.width + 0.01);

  // 2. Two Speakers side-by-side + wide bottom & full-height horizontal mode
  const tsConfig: SmartLayoutConfig = {
    enabled: true,
    preset: 'two_speakers',
    camera: cam,
    speakerTopRatio: 0.55,
    intervals: [
      {
        start: 0,
        end: 10,
        mode: 'two_speakers',
        regions: {
          person1: { x: 0.1, y: 0.1, width: 0.32, height: 0.8, faceCx: 0.26, faceCy: 0.38, faceHeight: 0.22 },
          person2: { x: 0.58, y: 0.1, width: 0.32, height: 0.8, faceCx: 0.74, faceCy: 0.38, faceHeight: 0.22 },
        },
      },
    ],
    autoDetected: true,
  };
  const tsGeom = resolveIntervalCompositionGeometry({
    config: tsConfig,
    interval: tsConfig.intervals[0],
    srcWidth: 1920,
    srcHeight: 1080,
    roundToEven: true,
  });
  assert.equal(tsGeom.cells.length, 3);
  assert.equal(tsGeom.cells[0].outW, 540);
  assert.equal(tsGeom.cells[1].outX, 540);
  assert.equal(tsGeom.cells[1].outW, 540);
  assert.equal(tsGeom.cells[2].outY, tsGeom.topHeight);

  // 3. Vertical 9:16 source input never exceeds source bounds or stretches
  const vertCrop = computeCoverCropRect({
    srcWidth: 1080,
    srcHeight: 1920,
    targetWidth: 1080,
    targetHeight: 1920,
    roi: { x: 0, y: 0, width: 1, height: 1, faceCx: 0.5, faceCy: 0.4, faceHeight: 0.25 },
    roundToEven: true,
  });
  assert.equal(vertCrop.cropW, 1080);
  assert.equal(vertCrop.cropH, 1920);
});

test('AI Analysis & Composition Engine: detects 1 speaker, 2 speakers, speaker+content, and gaming webcam with hysteresis/dwell + renders real MP4s with xfade', async () => {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'smartlayout-e2e-'));

  try {
    // Fixture 1: 16:9 Single Speaker (centered warm skin-tone silhouette) - 6s
    const soloPath = path.join(tmpDir, 'solo_16x9.mp4');
    await runFfmpeg([
      '-y',
      '-f', 'lavfi', '-i', 'color=c=0x1e2430:s=1280x720:d=6:r=24',
      '-f', 'lavfi', '-i', 'sine=frequency=240:duration=6',
      '-vf', "drawbox=x=540:y=160:w=200:h=240:color=0xe0a888:t=fill,drawbox=x=520:y=410:w=240:h=260:color=0x334466:t=fill",
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest', soloPath,
    ]);

    const soloAnalysis = await analyzeForSmartLayout({
      mediaPath: soloPath,
      startTime: 0,
      endTime: 6,
      hasAudio: true,
      srcWidth: 1280,
      srcHeight: 720,
      segments: [{ id: 's1', start: 0.2, end: 5.5, text: 'Bem-vindos ao vídeo de hoje', speaker: 'Host', words: [] }],
    });
    assert.equal(soloAnalysis.hasWebcam, false);
    assert.ok(soloAnalysis.faces.length >= 1, 'Should detect centered speaker cluster');
    const soloLayout = composeSmartLayout(soloAnalysis, { preset: 'auto' });
    assert.equal(soloLayout.intervals[0].mode, 'single_speaker');

    // Fixture 2: 16:9 Two Speakers (left & right clusters) - 6s
    const twoPath = path.join(tmpDir, 'two_speakers_16x9.mp4');
    await runFfmpeg([
      '-y',
      '-f', 'lavfi', '-i', 'color=c=0x19202a:s=1280x720:d=6:r=24',
      '-f', 'lavfi', '-i', 'sine=frequency=280:duration=6',
      '-vf', "drawbox=x=210:y=170:w=190:h=230:color=0xe0a888:t=fill,drawbox=x=880:y=170:w=190:h=230:color=0xd89c7c:t=fill",
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest', twoPath,
    ]);

    const twoSegments: TranscriptSegment[] = [
      { id: 't1', start: 0.2, end: 2.8, text: 'O que você acha disso?', speaker: 'Speaker A', words: [] },
      { id: 't2', start: 2.9, end: 5.7, text: 'Concordo totalmente com esse ponto.', speaker: 'Speaker B', words: [] },
    ];
    const twoLayout = await suggestSmartLayout(twoPath, 0, 6, twoSegments, undefined, {
      preset: 'two_speakers',
      srcWidth: 1280,
      srcHeight: 720,
    });
    assert.equal(twoLayout.intervals[0].mode, 'two_speakers');
    assert.ok(twoLayout.intervals[0].regions?.person1);
    assert.ok(twoLayout.intervals[0].regions?.person2);

    // Render Two Speakers MP4 and probe exact 1080x1920 + duration
    const twoOut = path.join(tmpDir, 'two_out.mp4');
    await renderClipVideo({
      originalPath: twoPath,
      outClipPath: twoOut,
      startTime: 0,
      endTime: 6,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '9:16',
      framingMode: 'smart_layout',
      cropOffsetX: 0.5,
      smartLayout: twoLayout,
      subtitleEnabled: false,
    });
    const twoProbe = await probeVideo(twoOut);
    assert.equal(twoProbe.width, 1080);
    assert.equal(twoProbe.height, 1920);
    assert.equal(twoProbe.hasAudio, true);
    assert.ok(Math.abs(twoProbe.durationSec - 6) < 0.35);

    // Fixture 3: Speaker + Presentation/Content (left speaker + dynamic high-contrast right screen) - 6s
    const spContentPath = path.join(tmpDir, 'speaker_content_16x9.mp4');
    await runFfmpeg([
      '-y',
      '-f', 'lavfi', '-i', 'color=c=0x111827:s=1280x720:d=6:r=24',
      '-f', 'lavfi', '-i', 'sine=frequency=320:duration=6',
      '-vf', "drawbox=x=120:y=180:w=180:h=220:color=0xe0a888:t=fill,drawbox=x=540:y=90:w=660:h=520:color=0xf8fafc:t=fill,drawgrid=w=80:h=80:t=3:c=0x2563eb",
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest', spContentPath,
    ]);

    const spContentLayout = await suggestSmartLayout(spContentPath, 0, 6, twoSegments.slice(0, 1), undefined, {
      preset: 'speaker_content',
      speakerTopRatio: 0.42,
      srcWidth: 1280,
      srcHeight: 720,
    });
    assert.equal(spContentLayout.intervals[0].mode, 'speaker_content');

    const spContentOut = path.join(tmpDir, 'sp_content_out.mp4');
    await renderClipVideo({
      originalPath: spContentPath,
      outClipPath: spContentOut,
      startTime: 0,
      endTime: 6,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '9:16',
      framingMode: 'smart_layout',
      cropOffsetX: 0.5,
      smartLayout: spContentLayout,
      subtitleEnabled: false,
    });
    const spContentProbe = await probeVideo(spContentOut);
    assert.equal(spContentProbe.width, 1080);
    assert.equal(spContentProbe.height, 1920);

    // Render Two Speakers + Content (mode D)
    const twoContentOut = path.join(tmpDir, 'two_content_out.mp4');
    const twoContentConfig = composeSmartLayout(soloAnalysis, {
      preset: 'two_speakers_content',
      speakerTopRatio: 0.4,
    });
    await renderClipVideo({
      originalPath: spContentPath,
      outClipPath: twoContentOut,
      startTime: 0,
      endTime: 6,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '9:16',
      framingMode: 'smart_layout',
      cropOffsetX: 0.5,
      smartLayout: twoContentConfig,
      subtitleEnabled: false,
    });
    const twoContentProbe = await probeVideo(twoContentOut);
    assert.equal(twoContentProbe.width, 1080);
    assert.equal(twoContentProbe.height, 1920);

    // Fixture 4: Gaming + Corner Webcam + Multi-interval Smart Switch with smooth xfade transitions - 10s
    const gamingPath = path.join(tmpDir, 'gaming_cam_16x9.mp4');
    await runFfmpeg([
      '-y',
      '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:d=10:r=24',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=10',
      '-vf', "drawbox=x=920:y=20:w=340:h=240:color=0x1e293b:t=fill,drawbox=x=1030:y=65:w=120:h=130:color=0xe0a888:t=fill",
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest', gamingPath,
    ]);

    const gamingAnalysis = await analyzeForSmartLayout({
      mediaPath: gamingPath,
      startTime: 0,
      endTime: 10,
      hasAudio: true,
      srcWidth: 1280,
      srcHeight: 720,
      segments: [{ id: 'g1', start: 0, end: 4, text: 'Olha essa jogada insana!', words: [] }],
    });
    assert.equal(gamingAnalysis.hasWebcam, true, 'Should detect top-right corner webcam');
    assert.ok(gamingAnalysis.webcamBox.x > 0.65 && gamingAnalysis.webcamBox.y < 0.25);

    const multiSwitchConfig: SmartLayoutConfig = {
      enabled: true,
      preset: 'smart_gaming_switch',
      camera: gamingAnalysis.webcamBox,
      webcamRatio: 0.4,
      transitionDurationSec: 0.35,
      minDwellSec: 3.0,
      hysteresisMargin: 0.15,
      intervals: [
        { start: 0, end: 3.5, mode: 'webcam_gameplay', focus: { x: 0.45, y: 0.5, width: 0.62, height: 0.88 } },
        { start: 3.5, end: 7.0, mode: 'camera_full' },
        { start: 7.0, end: 10.0, mode: 'gameplay_full', focus: { x: 0.5, y: 0.5, width: 0.56, height: 0.9 } },
      ],
      autoDetected: true,
      facecamDetected: true,
    };

    const gamingOut = path.join(tmpDir, 'gaming_switch_xfade_out.mp4');
    await renderClipVideo({
      originalPath: gamingPath,
      outClipPath: gamingOut,
      startTime: 0,
      endTime: 10,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '9:16',
      framingMode: 'smart_layout',
      cropOffsetX: 0.5,
      smartLayout: multiSwitchConfig,
      subtitleEnabled: false,
    });

    const gamingProbe = await probeVideo(gamingOut);
    assert.equal(gamingProbe.width, 1080);
    assert.equal(gamingProbe.height, 1920);
    assert.equal(gamingProbe.hasAudio, true);
    // Exact A/V duration preservation across xfade transitions
    assert.ok(
      Math.abs(gamingProbe.durationSec - 10) < 0.35,
      `Expected ~10s with xfade overlap compensation, got ${gamingProbe.durationSec}`
    );

    // Fixture 5: Vertical 9:16 input compatibility
    const vertInPath = path.join(tmpDir, 'vertical_9x16.mp4');
    await runFfmpeg([
      '-y',
      '-f', 'lavfi', '-i', 'color=c=0x0f172a:s=720x1280:d=4:r=24',
      '-f', 'lavfi', '-i', 'sine=frequency=300:duration=4',
      '-vf', "drawbox=x=260:y=280:w=200:h=240:color=0xe0a888:t=fill",
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest', vertInPath,
    ]);
    const vertConfig: SmartLayoutConfig = {
      enabled: true,
      preset: 'single_speaker',
      camera: { x: 0.3, y: 0.2, width: 0.4, height: 0.4 },
      intervals: [
        {
          start: 0,
          end: 4,
          mode: 'single_speaker',
          regions: {
            person1: { x: 0.25, y: 0.15, width: 0.5, height: 0.65, faceCx: 0.5, faceCy: 0.31, faceHeight: 0.19 },
          },
        },
      ],
      autoDetected: true,
    };
    const vertOut = path.join(tmpDir, 'vertical_out.mp4');
    await renderClipVideo({
      originalPath: vertInPath,
      outClipPath: vertOut,
      startTime: 0,
      endTime: 4,
      srcWidth: 720,
      srcHeight: 1280,
      hasAudio: true,
      aspectRatio: '9:16',
      framingMode: 'smart_layout',
      cropOffsetX: 0.5,
      smartLayout: vertConfig,
      subtitleEnabled: false,
    });
    const vertProbe = await probeVideo(vertOut);
    assert.equal(vertProbe.width, 1080);
    assert.equal(vertProbe.height, 1920);
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
});

test('composeSmartLayout: enforces hysteresisMargin and minDwellSec to prevent rapid oscillating layout switches', () => {
  const cam = { x: 0.72, y: 0.04, width: 0.25, height: 0.34, faceCx: 0.84, faceCy: 0.18, faceHeight: 0.14 };
  const windows = Array.from({ length: 12 }, (_, idx) => {
    const start = idx;
    const end = idx + 1;
    // Brief 1s spike at t=4s (too short for minDwellSec=3.0), then sustained silence at t=6..11s (exceeds minDwellSec)
    const briefSpike = idx === 4;
    const sustainedSilence = idx >= 6;
    return {
      start,
      end,
      speechActive: !sustainedSilence,
      activeSpeakerIds: sustainedSilence ? [] : ['webcam-1'],
      audioEnergy: sustainedSilence ? 10 : 65,
      silenceStreakSec: sustainedSilence ? idx - 5 : 0,
      webcamMotion: briefSpike ? 80 : sustainedSilence ? 2 : 25,
      streamerReactionScore: briefSpike ? 72 : sustainedSilence ? 8 : 42,
      gameplayMotion: briefSpike ? 10 : sustainedSilence ? 75 : 28,
      contentActivityScore: 60,
      contentImportanceScore: sustainedSilence ? 82 : 30,
      hasDemonstration: true,
      isSceneCut: false,
      person1: cam,
      contentRegion: { x: 0.15, y: 0.1, width: 0.62, height: 0.88 },
    };
  });

  const composed = composeSmartLayout(
    {
      durationSec: 12,
      sampleIntervalSec: 1,
      srcWidth: 1920,
      srcHeight: 1080,
      hasWebcam: true,
      webcamConfidence: 0.92,
      webcamBox: cam,
      faces: [{ id: 'webcam-1', cx: 0.84, cy: 0.18, width: 0.25, height: 0.34, persistence: 0.92, isCornerOverlay: true }],
      speakerCount: 1,
      hasContentRegion: true,
      contentRegion: { x: 0.15, y: 0.1, width: 0.62, height: 0.88 },
      usedVisionWorker: false,
      recommendedScenario: 'smart_gaming_switch',
      windows,
    },
    {
      preset: 'smart_gaming_switch',
      minDwellSec: 3.0,
      hysteresisMargin: 0.15,
    }
  );

  // Brief 1s reaction spike must be absorbed by minDwellSec=3.0; sustained silence transitions cleanly to gameplay_full
  assert.ok(composed.intervals.length >= 2, 'Expected smooth switch from webcam_gameplay to gameplay_full');
  assert.equal(composed.intervals[0].mode, 'webcam_gameplay');
  assert.ok(
    composed.intervals.every((iv) => iv.end - iv.start >= 3.0 - 0.01),
    `Every interval must satisfy minDwellSec >= 3.0s, got ${JSON.stringify(composed.intervals.map((i) => [i.start, i.end, i.mode]))}`
  );
  assert.equal(composed.intervals[composed.intervals.length - 1].mode, 'gameplay_full');
});

test('smartLayoutGeometry: supports fit, three_speakers, four_speakers and 4:5 / 16:9 canvas dimensions', () => {
  const fitConfig: SmartLayoutConfig = {
    enabled: true,
    preset: 'fit',
    targetAspectRatio: '4:5',
    fitCropRatio: '16:9',
    camera: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 },
    autoDetected: true,
    intervals: [
      {
        start: 0,
        end: 5,
        mode: 'fit',
        regions: {
          person1: { x: 0.3, y: 0.15, width: 0.4, height: 0.7, faceCx: 0.5, faceCy: 0.35, faceHeight: 0.2 },
        },
      },
    ],
  };

  const fitGeom = resolveIntervalCompositionGeometry({
    config: fitConfig,
    interval: fitConfig.intervals[0],
    srcWidth: 1920,
    srcHeight: 1080,
    roundToEven: true,
  });
  assert.equal(fitGeom.canvasWidth, 1080);
  assert.equal(fitGeom.canvasHeight, 1350);
  assert.equal(fitGeom.cells.length, 1);
  assert.equal(fitGeom.cells[0].fitContain, true);
  assert.equal(fitGeom.cells[0].outW, 1080);
  assert.equal(fitGeom.cells[0].outH, 1350);

  const threeConfig: SmartLayoutConfig = {
    enabled: true,
    preset: 'three_speakers',
    targetAspectRatio: '9:16',
    camera: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 },
    autoDetected: true,
    intervals: [
      {
        start: 0,
        end: 5,
        mode: 'three_speakers',
        regions: {
          person1: { x: 0.05, y: 0.15, width: 0.28, height: 0.7, faceCx: 0.19, faceCy: 0.35, faceHeight: 0.18 },
          person2: { x: 0.36, y: 0.15, width: 0.28, height: 0.7, faceCx: 0.5, faceCy: 0.35, faceHeight: 0.18 },
          person3: { x: 0.67, y: 0.15, width: 0.28, height: 0.7, faceCx: 0.81, faceCy: 0.35, faceHeight: 0.18 },
        },
      },
    ],
  };
  const threeGeom = resolveIntervalCompositionGeometry({
    config: threeConfig,
    interval: threeConfig.intervals[0],
    srcWidth: 1920,
    srcHeight: 1080,
    roundToEven: true,
  });
  assert.equal(threeGeom.canvasWidth, 1080);
  assert.equal(threeGeom.canvasHeight, 1920);
  assert.equal(threeGeom.cells.length, 3);

  const fourConfig: SmartLayoutConfig = {
    enabled: true,
    preset: 'four_speakers',
    targetAspectRatio: '16:9',
    camera: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 },
    autoDetected: true,
    intervals: [
      {
        start: 0,
        end: 5,
        mode: 'four_speakers',
        regions: {
          person1: { x: 0.04, y: 0.15, width: 0.2, height: 0.7, faceCx: 0.14, faceCy: 0.35, faceHeight: 0.16 },
          person2: { x: 0.28, y: 0.15, width: 0.2, height: 0.7, faceCx: 0.38, faceCy: 0.35, faceHeight: 0.16 },
          person3: { x: 0.52, y: 0.15, width: 0.2, height: 0.7, faceCx: 0.62, faceCy: 0.35, faceHeight: 0.16 },
          person4: { x: 0.76, y: 0.15, width: 0.2, height: 0.7, faceCx: 0.86, faceCy: 0.35, faceHeight: 0.16 },
        },
      },
    ],
  };
  const fourGeom = resolveIntervalCompositionGeometry({
    config: fourConfig,
    interval: fourConfig.intervals[0],
    srcWidth: 1920,
    srcHeight: 1080,
    roundToEven: true,
  });
  assert.equal(fourGeom.canvasWidth, 1920);
  assert.equal(fourGeom.canvasHeight, 1080);
  assert.equal(fourGeom.cells.length, 4);
});

test('composeSmartLayout: preset=auto enforces allowedAiLayouts and switches dynamically between split and screenshare', () => {
  const p1 = { x: 0.08, y: 0.15, width: 0.34, height: 0.72, faceCx: 0.25, faceCy: 0.36, faceHeight: 0.2 };
  const p2 = { x: 0.58, y: 0.15, width: 0.34, height: 0.72, faceCx: 0.75, faceCy: 0.36, faceHeight: 0.2 };
  const content = { x: 0.2, y: 0.12, width: 0.62, height: 0.78 };

  const analysis = {
    durationSec: 12,
    sampleIntervalSec: 1,
    srcWidth: 1920,
    srcHeight: 1080,
    hasWebcam: false,
    webcamConfidence: 0.05,
    webcamBox: { x: 0.3, y: 0.2, width: 0.4, height: 0.6 },
    faces: [
      { id: 'person-1', cx: 0.25, cy: 0.36, width: 0.34, height: 0.72, persistence: 0.9, isCornerOverlay: false },
      { id: 'person-2', cx: 0.75, cy: 0.36, width: 0.34, height: 0.72, persistence: 0.9, isCornerOverlay: false },
    ],
    speakerCount: 2,
    hasContentRegion: true,
    contentRegion: content,
    usedVisionWorker: false,
    recommendedScenario: 'two_speakers' as const,
    windows: Array.from({ length: 12 }, (_, idx) => {
      const showingContent = idx >= 6;
      return {
        start: idx,
        end: idx + 1,
        speechActive: true,
        activeSpeakerIds: idx % 2 === 0 ? ['person-1'] : ['person-2'],
        visibleFaceCount: 2,
        audioEnergy: 65,
        silenceStreakSec: 0,
        webcamMotion: 24,
        streamerReactionScore: 28,
        gameplayMotion: showingContent ? 65 : 8,
        contentActivityScore: showingContent ? 82 : 10,
        contentImportanceScore: showingContent ? 85 : 10,
        hasDemonstration: showingContent,
        isSceneCut: idx === 6,
        person1: p1,
        person2: p2,
        contentRegion: showingContent ? content : undefined,
      };
    }),
  };

  // Fill only
  const fillOnly = composeSmartLayout(analysis, {
    preset: 'auto',
    allowedAiLayouts: ['fill'],
  });
  assert.ok(fillOnly.intervals.every((iv) => iv.mode === 'single_speaker'));

  // Fit only
  const fitOnly = composeSmartLayout(analysis, {
    preset: 'auto',
    allowedAiLayouts: ['fit'],
    fitCropRatio: '16:9',
  });
  assert.ok(fitOnly.intervals.every((iv) => iv.mode === 'fit'));
  assert.equal(fitOnly.fitCropRatio, '16:9');

  // Split + Screenshare: switches from two_speakers (first half) to two_speakers_content (second half)
  const splitAndShare = composeSmartLayout(analysis, {
    preset: 'auto',
    allowedAiLayouts: ['split', 'screenshare'],
    minDwellSec: 3.0,
  });
  assert.equal(splitAndShare.intervals[0].mode, 'two_speakers');
  assert.equal(splitAndShare.intervals[splitAndShare.intervals.length - 1].mode, 'two_speakers_content');
});

test('AI Analysis: off-center single speaker without corner PIP border does not trigger false-positive hasWebcam', async () => {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'smartlayout-nopip-'));
  try {
    const offCenterPath = path.join(tmpDir, 'offcenter_solo.mp4');
    await runFfmpeg([
      '-y',
      '-f', 'lavfi', '-i', 'color=c=0x1e2430:s=1280x720:d=5:r=24',
      '-f', 'lavfi', '-i', 'sine=frequency=240:duration=5',
      '-vf', "drawbox=x=920:y=140:w=220:h=260:color=0xe0a888:t=fill,drawbox=x=890:y=410:w=280:h=280:color=0x2c3e50:t=fill",
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest', offCenterPath,
    ]);

    const analysis = await analyzeForSmartLayout({
      mediaPath: offCenterPath,
      startTime: 0,
      endTime: 5,
      hasAudio: true,
      srcWidth: 1280,
      srcHeight: 720,
      segments: [{ id: 's1', start: 0.2, end: 4.5, text: 'Falando em estúdio sem gameplay', speaker: 'Host', words: [] }],
    });
    assert.equal(analysis.hasWebcam, false, 'Off-center studio speaker should not trigger corner webcam PIP');
    const layout = composeSmartLayout(analysis, { preset: 'auto' });
    assert.equal(layout.intervals[0].mode, 'single_speaker');
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
});

test('smartLayoutGeometry: manual user-drawn webcam recenters cleanly inside drawn box ignoring stale person1 faceCx', () => {
  // User drew a clean 16:9 webcam box excluding chat on the right, while interval.regions.person1 still holds stale chat-shifted faceCx
  const drawnCam = { x: 0.65, y: 0.55, width: 0.24, height: 0.24 };
  const config: SmartLayoutConfig = {
    enabled: true,
    preset: 'webcam_gameplay',
    camera: drawnCam,
    webcamRatio: 0.4,
    autoDetected: false,
    facecamDetected: true,
    intervals: [
      {
        start: 0,
        end: 10,
        mode: 'webcam_gameplay',
        regions: {
          person1: {
            x: 0.65,
            y: 0.55,
            width: 0.34,
            height: 0.4,
            faceCx: 0.92, // stale coordinate outside drawnCam right edge!
            faceCy: 0.85, // stale coordinate outside drawnCam bottom edge!
            faceHeight: 0.16,
          },
          contentRegion: { x: 0.1, y: 0.05, width: 0.55, height: 0.9 },
        },
      },
    ],
  };

  const geom = resolveIntervalCompositionGeometry({
    config,
    interval: config.intervals[0],
    srcWidth: 1920,
    srcHeight: 1080,
    roundToEven: false,
  });

  const camCrop = geom.cells[0].crop;
  // Must stay strictly inside user-drawn webcam box (zero chat bleed)
  assert.ok(camCrop.normX >= drawnCam.x - 0.001);
  assert.ok(camCrop.normX + camCrop.normW <= drawnCam.x + drawnCam.width + 0.001);
  assert.ok(camCrop.normY >= drawnCam.y - 0.001);
  assert.ok(camCrop.normY + camCrop.normH <= drawnCam.y + drawnCam.height + 0.001);

  // Must recenter around the center of drawnCam (0.65 + 0.12 = 0.77, 0.55 + 0.12 = 0.67)
  const cropCenterX = camCrop.normX + camCrop.normW * 0.5;
  const cropCenterY = camCrop.normY + camCrop.normH * 0.5;
  assert.ok(Math.abs(cropCenterX - (drawnCam.x + drawnCam.width * 0.5)) < 0.01);
  assert.ok(Math.abs(cropCenterY - (drawnCam.y + drawnCam.height * 0.5)) < 0.01);
});

test('AI Layout Intelligence: solo speaker + gesturing hand stays Fill, 2 speakers + table hands stays Split, 2x2 grid stays Four, and angle-cut solo clip stays centered on each speaker', async () => {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'smartlayout-intel-'));
  try {
    // Case 1: Solo speaker (center-right) + gesturing hand waving above head & beside torso -> MUST stay single_speaker (Fill), NEVER Split!
    const soloHandPath = path.join(tmpDir, 'solo_waving_hand.mp4');
    await runFfmpeg([
      '-y',
      '-f', 'lavfi', '-i', 'color=c=0x161b26:s=1280x720:d=5:r=24',
      '-f', 'lavfi', '-i', 'sine=frequency=250:duration=5',
      '-vf',
      "drawbox=x=550:y=240:w=180:h=220:color=0xe0a888:t=fill," +
        "drawbox=x=490:y=465:w=300:h=250:color=0x263248:t=fill," +
        "drawbox=x=585:y=95:w=70:h=85:color=0xe0a888:t=fill:enable='lt(mod(t,2),1.2)'",
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest', soloHandPath,
    ]);
    const soloHandAnalysis = await analyzeForSmartLayout({
      mediaPath: soloHandPath,
      startTime: 0,
      endTime: 5,
      hasAudio: true,
      srcWidth: 1280,
      srcHeight: 720,
      segments: [
        { id: 'sh1', start: 0.1, end: 4.8, text: 'Vocês sabiam que isso acontece o tempo todo?', speaker: 'Host', words: [] },
      ],
    });
    const nonCornerSolo = soloHandAnalysis.faces.filter((f) => !f.isCornerOverlay);
    assert.equal(nonCornerSolo.length, 1, `Expected 1 speaker (hand suppressed), got ${nonCornerSolo.length}`);
    assert.equal(soloHandAnalysis.recommendedScenario, 'single_speaker');
    const soloHandLayout = composeSmartLayout(soloHandAnalysis, { preset: 'auto' });
    assert.equal(soloHandLayout.intervals[0].mode, 'single_speaker');
    const soloFaceCx = soloHandLayout.intervals[0].regions?.person1?.faceCx ?? 0;
    assert.ok(Math.abs(soloFaceCx - 0.5) < 0.06, `Expected centered solo speaker ~0.50, got ${soloFaceCx}`);

    // Case 2: 2 speakers side-by-side + hands/arms resting on lower table -> MUST stay Split (2 speakers), NEVER Four!
    const twoHandsPath = path.join(tmpDir, 'two_speakers_hands.mp4');
    await runFfmpeg([
      '-y',
      '-f', 'lavfi', '-i', 'color=c=0x17202b:s=1280x720:d=5:r=24',
      '-f', 'lavfi', '-i', 'sine=frequency=280:duration=5',
      '-vf',
      "drawbox=x=210:y=150:w=185:h=225:color=0xe0a888:t=fill," +
        "drawbox=x=885:y=150:w=185:h=225:color=0xd89b7c:t=fill," +
        "drawbox=x=245:y=515:w=110:h=95:color=0xe0a888:t=fill," +
        "drawbox=x=925:y=515:w=110:h=95:color=0xd89b7c:t=fill",
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest', twoHandsPath,
    ]);
    const twoHandsAnalysis = await analyzeForSmartLayout({
      mediaPath: twoHandsPath,
      startTime: 0,
      endTime: 5,
      hasAudio: true,
      srcWidth: 1280,
      srcHeight: 720,
      segments: [
        { id: 'th1', start: 0.1, end: 2.4, text: 'Concordo com você.', speaker: 'Speaker A', words: [] },
        { id: 'th2', start: 2.5, end: 4.8, text: 'Exatamente isso.', speaker: 'Speaker B', words: [] },
      ],
    });
    const nonCornerTwo = twoHandsAnalysis.faces.filter((f) => !f.isCornerOverlay);
    assert.equal(nonCornerTwo.length, 2, `Expected strictly 2 speakers (table hands suppressed), got ${nonCornerTwo.length}`);
    assert.equal(twoHandsAnalysis.recommendedScenario, 'two_speakers');
    const twoHandsLayout = composeSmartLayout(twoHandsAnalysis, { preset: 'auto' });
    assert.equal(twoHandsLayout.intervals[0].mode, 'two_speakers');

    // Case 3: True 2x2 4-speaker video call with distinct divider grid -> MUST detect 4 speakers (Four)
    const fourGridPath = path.join(tmpDir, 'four_call_grid.mp4');
    await runFfmpeg([
      '-y',
      '-f', 'lavfi', '-i', 'color=c=0x131a24:s=1280x720:d=5:r=24',
      '-f', 'lavfi', '-i', 'sine=frequency=300:duration=5',
      '-vf',
      "drawbox=x=0:y=356:w=1280:h=8:color=0xf8fafc:t=fill," +
        "drawbox=x=636:y=0:w=8:h=720:color=0xf8fafc:t=fill," +
        "drawbox=x=240:y=80:w=150:h=185:color=0xe0a888:t=fill," +
        "drawbox=x=890:y=80:w=150:h=185:color=0xd89b7c:t=fill," +
        "drawbox=x=240:y=430:w=150:h=185:color=0xe0a888:t=fill," +
        "drawbox=x=890:y=430:w=150:h=185:color=0xd89b7c:t=fill",
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest', fourGridPath,
    ]);
    const fourAnalysis = await analyzeForSmartLayout({
      mediaPath: fourGridPath,
      startTime: 0,
      endTime: 5,
      hasAudio: true,
      srcWidth: 1280,
      srcHeight: 720,
    });
    const nonCornerFour = fourAnalysis.faces.filter((f) => !f.isCornerOverlay);
    assert.equal(nonCornerFour.length, 4, `Expected 4 speakers in 2x2 call grid, got ${nonCornerFour.length}`);
    assert.equal(fourAnalysis.recommendedScenario, 'four_speakers');
    const fourLayout = composeSmartLayout(fourAnalysis, { preset: 'auto' });
    assert.equal(fourLayout.intervals[0].mode, 'four_speakers');

    // Case 4: Two-angle cut clip (Speaker A left 0..4s -> camera cut -> Speaker B right 4..8s)
    // MUST produce 2 separate single_speaker intervals centered on ~0.24 then ~0.77 (NEVER averaged to 0.50!)
    const shotAPath = path.join(tmpDir, 'shot_a_left.mp4');
    const shotBPath = path.join(tmpDir, 'shot_b_right.mp4');
    const cutClipPath = path.join(tmpDir, 'two_angle_cut.mp4');
    await runFfmpeg([
      '-y',
      '-f', 'lavfi', '-i', 'color=c=0x162032:s=1280x720:d=4:r=24',
      '-f', 'lavfi', '-i', 'sine=frequency=240:duration=4',
      '-vf', "drawbox=x=210:y=165:w=190:h=230:color=0xe0a888:t=fill",
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest', shotAPath,
    ]);
    await runFfmpeg([
      '-y',
      '-f', 'lavfi', '-i', 'color=c=0x334155:s=1280x720:d=4:r=24',
      '-f', 'lavfi', '-i', 'sine=frequency=340:duration=4',
      '-vf', "drawbox=x=890:y=165:w=190:h=230:color=0xe0a888:t=fill",
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest', shotBPath,
    ]);
    await runFfmpeg([
      '-y',
      '-i', shotAPath,
      '-i', shotBPath,
      '-filter_complex', '[0:v][0:a][1:v][1:a]concat=n=2:v=1:a=1[v][a]',
      '-map', '[v]', '-map', '[a]',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', cutClipPath,
    ]);

    const cutAnalysis = await analyzeForSmartLayout({
      mediaPath: cutClipPath,
      startTime: 0,
      endTime: 8,
      hasAudio: true,
      srcWidth: 1280,
      srcHeight: 720,
      segments: [
        { id: 'c1', start: 0.1, end: 3.8, text: 'Primeiro ângulo na esquerda.', speaker: 'Speaker 1', words: [] },
        { id: 'c2', start: 4.1, end: 7.8, text: 'Agora outro ângulo na direita.', speaker: 'Speaker 2', words: [] },
      ],
    });
    const cutLayout = composeSmartLayout(cutAnalysis, { preset: 'auto', minDwellSec: 3.0 });
    assert.ok(
      cutLayout.intervals.length >= 2,
      `Expected camera-cut split into >= 2 intervals, got ${JSON.stringify(cutLayout.intervals)}`
    );
    const firstCx = cutLayout.intervals[0].regions?.person1?.faceCx ?? 0.5;
    const lastCx = cutLayout.intervals[cutLayout.intervals.length - 1].regions?.person1?.faceCx ?? 0.5;
    assert.ok(firstCx < 0.36, `First shot should center left speaker (<0.36), got ${firstCx}`);
    assert.ok(lastCx > 0.65, `Second shot should center right speaker (>0.65), got ${lastCx}`);
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
});

test('Local BlazeFace Neural Detection: ignores foreground hand + brown leather couch (stays Fill), detects 2 real speakers (Split)', async () => {
  const screenshotPath = path.resolve(
    process.cwd(),
    'public/assets/aistudio/Screenshot_From_2026-12-02_17-34-40_7644a165.png'
  );
  assert.ok(fs.existsSync(screenshotPath), 'Expected reference screenshot fixture to exist');

  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'smartlayout-neural-'));
  try {
    // 1. Wide 16:9 frame: Left = hand + brown leather couch + warm lamp, Right = man with cap & headphones
    const couchSpeakerPath = path.join(tmpDir, 'couch_hand_plus_speaker_16x9.mp4');
    await runFfmpeg([
      '-y',
      '-loop', '1', '-t', '4', '-i', screenshotPath,
      '-f', 'lavfi', '-i', 'sine=frequency=240:duration=4',
      '-filter_complex',
      '[0:v]split=2[top][bot];' +
        '[top]crop=202:154:96:2,scale=640:720:force_original_aspect_ratio=increase,crop=640:720[left];' +
        '[bot]crop=202:170:96:158,scale=640:720:force_original_aspect_ratio=increase,crop=640:720[right];' +
        '[left][right]hstack=inputs=2[v]',
      '-map', '[v]', '-map', '1:a',
      '-r', '24', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest', couchSpeakerPath,
    ]);

    const couchAnalysis = await analyzeForSmartLayout({
      mediaPath: couchSpeakerPath,
      startTime: 0,
      endTime: 4,
      hasAudio: true,
      srcWidth: 1280,
      srcHeight: 720,
      segments: [
        { id: 'n1', start: 0.1, end: 3.8, text: 'Falando sentado no sofá com a mão gesticulando.', speaker: 'Host', words: [] },
      ],
    });
    const couchNonCorner = couchAnalysis.faces.filter((f) => !f.isCornerOverlay);
    assert.equal(
      couchNonCorner.length,
      1,
      `BlazeFace must detect strictly 1 real face (ignoring hand & brown couch), got ${JSON.stringify(couchNonCorner)}`
    );
    assert.equal(couchAnalysis.hasWebcam, false);
    assert.equal(couchAnalysis.recommendedScenario, 'single_speaker');
    const couchLayout = composeSmartLayout(couchAnalysis, { preset: 'auto' });
    assert.equal(couchLayout.intervals[0].mode, 'single_speaker');
    const speakerCx = couchLayout.intervals[0].regions?.person1?.faceCx ?? 0;
    assert.ok(
      speakerCx > 0.65,
      `Expected Fill crop to center on right-side speaker (>0.65), got ${speakerCx}`
    );

    // 2. Wide 16:9 frame with 2 real faces side-by-side -> MUST detect strictly 2 faces and choose Split
    const twoRealPath = path.join(tmpDir, 'two_real_speakers_16x9.mp4');
    await runFfmpeg([
      '-y',
      '-loop', '1', '-t', '4', '-i', screenshotPath,
      '-f', 'lavfi', '-i', 'sine=frequency=280:duration=4',
      '-filter_complex',
      '[0:v]crop=202:170:96:158,scale=640:720:force_original_aspect_ratio=increase,crop=640:720,split=2[l][r];' +
        '[r]hflip[rf];[l][rf]hstack=inputs=2[v]',
      '-map', '[v]', '-map', '1:a',
      '-r', '24', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest', twoRealPath,
    ]);

    const twoRealAnalysis = await analyzeForSmartLayout({
      mediaPath: twoRealPath,
      startTime: 0,
      endTime: 4,
      hasAudio: true,
      srcWidth: 1280,
      srcHeight: 720,
      segments: [
        { id: 'n2a', start: 0.1, end: 1.9, text: 'Primeiro convidado falando.', speaker: 'Guest 1', words: [] },
        { id: 'n2b', start: 2.0, end: 3.8, text: 'Segundo convidado respondendo.', speaker: 'Guest 2', words: [] },
      ],
    });
    const twoRealNonCorner = twoRealAnalysis.faces.filter((f) => !f.isCornerOverlay);
    assert.equal(
      twoRealNonCorner.length,
      2,
      `Expected strictly 2 real speakers, got ${JSON.stringify(twoRealNonCorner)}`
    );
    assert.ok(twoRealNonCorner[0].cx < 0.42);
    assert.ok(twoRealNonCorner[1].cx > 0.58);
    assert.equal(twoRealAnalysis.recommendedScenario, 'two_speakers');
    const twoRealLayout = composeSmartLayout(twoRealAnalysis, { preset: 'auto' });
    assert.equal(twoRealLayout.intervals[0].mode, 'two_speakers');
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
});

test('15-Scenario AI Dynamic Layout Intelligence Suite: covers all 15 composition, anti-duplication, fit-protection, tracking, and stability behaviors', () => {
  const mkRoi = (cx: number, cy = 0.36, w = 0.24, h = 0.44) => ({
    x: Number(Math.max(0, cx - w * 0.5).toFixed(3)),
    y: Number(Math.max(0, cy - h * 0.42).toFixed(3)),
    width: w,
    height: h,
    faceCx: cx,
    faceCy: cy,
    faceHeight: 0.2,
  });

  const baseTimeline = (
    windows: Parameters<typeof composeSmartLayout>[0]['windows'],
    overrides: Partial<Parameters<typeof composeSmartLayout>[0]> = {}
  ): Parameters<typeof composeSmartLayout>[0] => ({
    durationSec: windows[windows.length - 1]?.end ?? 6,
    sampleIntervalSec: 1,
    srcWidth: 1920,
    srcHeight: 1080,
    hasWebcam: false,
    webcamConfidence: 0.05,
    webcamBox: { x: 0.72, y: 0.04, width: 0.25, height: 0.32 },
    faces: [
      { id: 'person-1', cx: 0.25, cy: 0.36, width: 0.24, height: 0.44, persistence: 0.95, isCornerOverlay: false },
    ],
    speakerCount: 1,
    hasContentRegion: false,
    contentRegion: { x: 0.12, y: 0.1, width: 0.76, height: 0.8 },
    usedVisionWorker: false,
    recommendedScenario: 'single_speaker',
    windows,
    ...overrides,
  });

  // 1. 1 pessoa falando -> single_speaker (Fill)
  const s1 = composeSmartLayout(
    baseTimeline(
      Array.from({ length: 5 }, (_, i) => ({
        start: i,
        end: i + 1,
        sceneClass: 'A_solo_speaker',
        speechActive: true,
        activeSpeakerIds: ['person-1'],
        activeRelevantCount: 1,
        visibleFaceCount: 1,
        audioEnergy: 65,
        silenceStreakSec: 0,
        webcamMotion: 20,
        streamerReactionScore: 30,
        gameplayMotion: 5,
        contentActivityScore: 8,
        contentImportanceScore: 10,
        hasDemonstration: false,
        isSceneCut: false,
        person1: mkRoi(0.5),
      }))
    ),
    { preset: 'auto' }
  );
  assert.equal(s1.intervals[0].mode, 'single_speaker');
  assert.ok(s1.intervals[0].scoreBreakdown && s1.intervals[0].scoreBreakdown.total > 0.8);

  // 2. 2 pessoas na cena, apenas 1 falando -> single_speaker (Fill no falante ativo)
  const s2 = composeSmartLayout(
    baseTimeline(
      Array.from({ length: 5 }, (_, i) => ({
        start: i,
        end: i + 1,
        sceneClass: 'A_solo_speaker',
        speechActive: true,
        activeSpeakerIds: ['person-1'],
        activeRelevantCount: 1,
        visibleFaceCount: 2,
        audioEnergy: 62,
        silenceStreakSec: 0,
        soloSpeakerStreakSec: i + 1,
        webcamMotion: 18,
        streamerReactionScore: 25,
        gameplayMotion: 4,
        contentActivityScore: 6,
        contentImportanceScore: 8,
        hasDemonstration: false,
        isSceneCut: false,
        person1: mkRoi(0.75),
        person2: mkRoi(0.25),
      })),
      {
        faces: [
          { id: 'person-1', cx: 0.75, cy: 0.36, width: 0.24, height: 0.44, persistence: 0.95, isCornerOverlay: false },
          { id: 'person-2', cx: 0.25, cy: 0.36, width: 0.24, height: 0.44, persistence: 0.95, isCornerOverlay: false },
        ],
        speakerCount: 2,
      }
    ),
    { preset: 'auto' }
  );
  assert.equal(s2.intervals[0].mode, 'single_speaker');
  assert.ok((s2.intervals[0].regions?.person1?.faceCx ?? 0) > 0.65);

  // 3. 2 pessoas conversando -> two_speakers (Split 2)
  const s3 = composeSmartLayout(
    baseTimeline(
      Array.from({ length: 5 }, (_, i) => ({
        start: i,
        end: i + 1,
        sceneClass: 'B_two_dialogue',
        speechActive: true,
        activeSpeakerIds: [i % 2 === 0 ? 'person-1' : 'person-2'],
        activeRelevantCount: 2,
        visibleFaceCount: 2,
        audioEnergy: 66,
        silenceStreakSec: 0,
        webcamMotion: 22,
        streamerReactionScore: 30,
        gameplayMotion: 6,
        contentActivityScore: 8,
        contentImportanceScore: 10,
        hasDemonstration: false,
        isSceneCut: false,
        person1: mkRoi(0.25),
        person2: mkRoi(0.75),
      })),
      {
        faces: [
          { id: 'person-1', cx: 0.25, cy: 0.36, width: 0.24, height: 0.44, persistence: 0.95, isCornerOverlay: false },
          { id: 'person-2', cx: 0.75, cy: 0.36, width: 0.24, height: 0.44, persistence: 0.95, isCornerOverlay: false },
        ],
        speakerCount: 2,
        recommendedScenario: 'two_speakers',
      }
    ),
    { preset: 'auto' }
  );
  assert.equal(s3.intervals[0].mode, 'two_speakers');

  // 4. 3 pessoas na cena, apenas 2 falando -> two_speakers (Split 2 nas 2 pessoas que conversam)
  const s4 = composeSmartLayout(
    baseTimeline(
      Array.from({ length: 5 }, (_, i) => ({
        start: i,
        end: i + 1,
        sceneClass: 'B_two_dialogue',
        speechActive: true,
        activeSpeakerIds: [i % 2 === 0 ? 'person-1' : 'person-2'],
        activeRelevantCount: 2,
        visibleFaceCount: 3,
        audioEnergy: 64,
        silenceStreakSec: 0,
        webcamMotion: 20,
        streamerReactionScore: 28,
        gameplayMotion: 6,
        contentActivityScore: 8,
        contentImportanceScore: 10,
        hasDemonstration: false,
        isSceneCut: false,
        person1: mkRoi(0.18),
        person2: mkRoi(0.5),
        person3: mkRoi(0.82),
      })),
      {
        faces: [
          { id: 'person-1', cx: 0.18, cy: 0.36, width: 0.2, height: 0.44, persistence: 0.94, isCornerOverlay: false },
          { id: 'person-2', cx: 0.5, cy: 0.36, width: 0.2, height: 0.44, persistence: 0.94, isCornerOverlay: false },
          { id: 'person-3', cx: 0.82, cy: 0.36, width: 0.2, height: 0.44, persistence: 0.94, isCornerOverlay: false },
        ],
        speakerCount: 3,
      }
    ),
    { preset: 'auto' }
  );
  assert.equal(s4.intervals[0].mode, 'two_speakers');

  // 5. 4 pessoas ativas -> four_speakers (Grid 2x2 sem sobreposição vertical)
  const s5 = composeSmartLayout(
    baseTimeline(
      Array.from({ length: 5 }, (_, i) => ({
        start: i,
        end: i + 1,
        sceneClass: 'D_four_grid',
        speechActive: true,
        activeSpeakerIds: [`person-${(i % 4) + 1}`],
        activeRelevantCount: 4,
        visibleFaceCount: 4,
        audioEnergy: 68,
        silenceStreakSec: 0,
        webcamMotion: 22,
        streamerReactionScore: 30,
        gameplayMotion: 6,
        contentActivityScore: 8,
        contentImportanceScore: 10,
        hasDemonstration: false,
        isSceneCut: false,
        person1: mkRoi(0.25, 0.22),
        person2: mkRoi(0.75, 0.22),
        person3: mkRoi(0.25, 0.7),
        person4: mkRoi(0.75, 0.7),
      })),
      {
        faces: [
          { id: 'person-1', cx: 0.25, cy: 0.22, width: 0.2, height: 0.34, persistence: 0.94, isCornerOverlay: false },
          { id: 'person-2', cx: 0.75, cy: 0.22, width: 0.2, height: 0.34, persistence: 0.94, isCornerOverlay: false },
          { id: 'person-3', cx: 0.25, cy: 0.7, width: 0.2, height: 0.34, persistence: 0.94, isCornerOverlay: false },
          { id: 'person-4', cx: 0.75, cy: 0.7, width: 0.2, height: 0.34, persistence: 0.94, isCornerOverlay: false },
        ],
        speakerCount: 4,
        recommendedScenario: 'four_speakers',
      }
    ),
    { preset: 'auto' }
  );
  assert.equal(s5.intervals[0].mode, 'four_speakers');
  assert.equal(s5.intervals[0].validation?.passed, true);

  // 6. 1 pessoa + compartilhamento de tela -> speaker_content
  const s6 = composeSmartLayout(
    baseTimeline(
      Array.from({ length: 5 }, (_, i) => ({
        start: i,
        end: i + 1,
        sceneClass: 'E_speaker_screenshare',
        speechActive: true,
        activeSpeakerIds: ['person-1'],
        activeRelevantCount: 1,
        visibleFaceCount: 1,
        audioEnergy: 64,
        silenceStreakSec: 0,
        webcamMotion: 20,
        streamerReactionScore: 26,
        gameplayMotion: 28,
        contentActivityScore: 55,
        contentImportanceScore: 62,
        hasDemonstration: true,
        isSceneCut: false,
        person1: mkRoi(0.18),
        contentRegion: { x: 0.34, y: 0.08, width: 0.62, height: 0.84 },
      })),
      { hasContentRegion: true, recommendedScenario: 'speaker_content' }
    ),
    { preset: 'auto' }
  );
  assert.equal(s6.intervals[0].mode, 'speaker_content');
  assert.equal(s6.intervals[0].validation?.screenshareLegibilityChecked, true);

  // 7. 2 pessoas + compartilhamento de tela -> two_speakers_content
  const s7 = composeSmartLayout(
    baseTimeline(
      Array.from({ length: 5 }, (_, i) => ({
        start: i,
        end: i + 1,
        sceneClass: 'E_speaker_screenshare',
        speechActive: true,
        activeSpeakerIds: [i % 2 === 0 ? 'person-1' : 'person-2'],
        activeRelevantCount: 2,
        visibleFaceCount: 2,
        audioEnergy: 66,
        silenceStreakSec: 0,
        webcamMotion: 20,
        streamerReactionScore: 28,
        gameplayMotion: 30,
        contentActivityScore: 60,
        contentImportanceScore: 65,
        hasDemonstration: true,
        isSceneCut: false,
        person1: mkRoi(0.16),
        person2: mkRoi(0.38),
        contentRegion: { x: 0.5, y: 0.1, width: 0.48, height: 0.8 },
      })),
      {
        faces: [
          { id: 'person-1', cx: 0.16, cy: 0.36, width: 0.18, height: 0.4, persistence: 0.94, isCornerOverlay: false },
          { id: 'person-2', cx: 0.38, cy: 0.36, width: 0.18, height: 0.4, persistence: 0.94, isCornerOverlay: false },
        ],
        speakerCount: 2,
        hasContentRegion: true,
        recommendedScenario: 'two_speakers_content',
      }
    ),
    { preset: 'auto' }
  );
  assert.equal(s7.intervals[0].mode, 'two_speakers_content');

  // 8. Pessoa segurando objeto -> fit (preserva objeto e mãos)
  const s8 = composeSmartLayout(
    baseTimeline(
      Array.from({ length: 5 }, (_, i) => ({
        start: i,
        end: i + 1,
        sceneClass: 'G_object_demo',
        speechActive: true,
        activeSpeakerIds: ['person-1'],
        activeRelevantCount: 1,
        visibleFaceCount: 1,
        audioEnergy: 64,
        silenceStreakSec: 0,
        webcamMotion: 26,
        streamerReactionScore: 34,
        gameplayMotion: 18,
        contentActivityScore: 36,
        contentImportanceScore: 55,
        requiresWideFit: true,
        isObjectDemo: true,
        hasDemonstration: false,
        isSceneCut: false,
        person1: mkRoi(0.5),
      }))
    ),
    { preset: 'auto' }
  );
  assert.equal(s8.intervals[0].mode, 'fit');

  // 9. Gameplay + webcam (e pausa da gameplay -> camera_full)
  const camBox = { x: 0.72, y: 0.04, width: 0.25, height: 0.32, faceCx: 0.84, faceCy: 0.18, faceHeight: 0.14 };
  const s9 = composeSmartLayout(
    baseTimeline(
      Array.from({ length: 8 }, (_, i) => ({
        start: i,
        end: i + 1,
        sceneClass: 'F_gameplay_facecam',
        speechActive: true,
        activeSpeakerIds: ['webcam-1'],
        visibleFaceCount: 1,
        audioEnergy: 68,
        silenceStreakSec: 0,
        webcamMotion: i >= 4 ? 42 : 20,
        streamerReactionScore: i >= 4 ? 54 : 30,
        gameplayMotion: i >= 4 ? 6 : 62,
        contentActivityScore: i >= 4 ? 10 : 75,
        contentImportanceScore: i >= 4 ? 20 : 72,
        hasDemonstration: true,
        isSceneCut: false,
        person1: camBox,
        contentRegion: { x: 0.12, y: 0.1, width: 0.6, height: 0.85 },
      })),
      {
        hasWebcam: true,
        webcamConfidence: 0.94,
        webcamBox: camBox,
        faces: [{ id: 'webcam-1', cx: 0.84, cy: 0.18, width: 0.25, height: 0.32, persistence: 0.94, isCornerOverlay: true }],
        hasContentRegion: true,
        recommendedScenario: 'smart_gaming_switch',
      }
    ),
    { preset: 'auto', minDwellSec: 2.0 }
  );
  assert.equal(s9.intervals[0].mode, 'webcam_gameplay');
  assert.equal(s9.intervals[s9.intervals.length - 1].mode, 'camera_full');

  // 10. Gameplay sem webcam -> gameplay_full
  const s10 = composeSmartLayout(
    baseTimeline(
      Array.from({ length: 5 }, (_, i) => ({
        start: i,
        end: i + 1,
        sceneClass: 'F_gameplay_facecam',
        speechActive: false,
        activeSpeakerIds: [],
        activeRelevantCount: 0,
        visibleFaceCount: 0,
        audioEnergy: 30,
        silenceStreakSec: 2,
        webcamMotion: 0,
        streamerReactionScore: 0,
        gameplayMotion: 68,
        contentActivityScore: 80,
        contentImportanceScore: 85,
        hasDemonstration: false,
        isSceneCut: false,
      })),
      { faces: [], speakerCount: 0, hasWebcam: false }
    ),
    { preset: 'auto' }
  );
  assert.equal(s10.intervals[0].mode, 'gameplay_full');

  // 11. Pessoa duplicada (webcam + dentro do compartilhamento de tela) -> suprimida, nunca Split consigo mesmo
  const w = 120;
  const h = 68;
  const rgbBuf = Buffer.alloc(w * h * 3, 25);
  const paintFace = (cxNorm: number, cyNorm: number, fw: number, fh: number) => {
    const x0 = Math.floor((cxNorm - fw * 0.5) * w);
    const x1 = Math.ceil((cxNorm + fw * 0.5) * w);
    const y0 = Math.floor((cyNorm - fh * 0.5) * h);
    const y1 = Math.ceil((cyNorm + fh * 0.5) * h);
    for (let y = Math.max(0, y0); y < Math.min(h, y1); y++) {
      for (let x = Math.max(0, x0); x < Math.min(w, x1); x++) {
        const idx = (y * w + x) * 3;
        rgbBuf[idx] = 220;
        rgbBuf[idx + 1] = 162;
        rgbBuf[idx + 2] = 132;
      }
    }
  };
  paintFace(0.84, 0.18, 0.14, 0.22); // Corner webcam
  paintFace(0.34, 0.42, 0.09, 0.15); // Same person nested inside screenshare
  const dedup = deduplicateCrossRegionParticipants({
    candidates: [
      {
        id: 'webcam-1',
        cx: 0.84,
        cy: 0.18,
        width: 0.14,
        height: 0.22,
        persistence: 0.95,
        isCornerOverlay: true,
        signature: extractFaceAppearanceSignature(rgbBuf, w, h, { cx: 0.84, cy: 0.18, width: 0.14, height: 0.22 }),
      },
      {
        id: 'nested-mirror',
        cx: 0.34,
        cy: 0.42,
        width: 0.09,
        height: 0.15,
        persistence: 0.85,
        isCornerOverlay: false,
        signature: extractFaceAppearanceSignature(rgbBuf, w, h, { cx: 0.34, cy: 0.42, width: 0.09, height: 0.15 }),
      },
    ],
    hasWebcam: true,
    webcamBox: { x: 0.72, y: 0.04, width: 0.25, height: 0.3 },
    hasContentRegion: true,
    contentRegion: { x: 0.06, y: 0.08, width: 0.65, height: 0.84 },
    diarizedSpeakerCount: 1,
  });
  assert.equal(dedup.participants.length, 1);
  assert.equal(dedup.suppressedDuplicates.length, 1);

  // 12. Vídeo com conteúdo horizontal largo -> fit (validação bloqueia corte 9:16)
  const s12 = validateAndRepairSmartLayout({
    config: {
      enabled: true,
      preset: 'auto',
      camera: camBox,
      autoDetected: true,
      intervals: [
        {
          start: 0,
          end: 5,
          mode: 'single_speaker',
          fitsVerticalSafe: false,
          sceneClass: 'H_presentation_text',
          regions: { person1: mkRoi(0.5) },
        },
      ],
    },
    srcWidth: 1920,
    srcHeight: 1080,
  });
  assert.equal(s12.intervals[0].mode, 'fit');
  assert.equal(s12.intervals[0].validation?.textClippingPrevented, true);

  // 13. Pessoa andando / mudando de posição -> Fill acompanha variação espacial
  const s13 = composeSmartLayout(
    baseTimeline(
      [0, 1, 2, 3, 4, 5].map((i) => ({
        start: i,
        end: i + 1,
        sceneClass: 'A_solo_speaker',
        speechActive: true,
        activeSpeakerIds: ['person-1'],
        activeRelevantCount: 1,
        visibleFaceCount: 1,
        audioEnergy: 65,
        silenceStreakSec: 0,
        webcamMotion: 25,
        streamerReactionScore: 30,
        gameplayMotion: 5,
        contentActivityScore: 6,
        contentImportanceScore: 8,
        hasDemonstration: false,
        isSceneCut: i === 3,
        person1: mkRoi(i < 3 ? 0.22 : 0.78),
      }))
    ),
    { preset: 'auto', minDwellSec: 2.0 }
  );
  assert.ok(s13.intervals.length >= 2);
  assert.ok((s13.intervals[0].regions?.person1?.faceCx ?? 0.5) < 0.35);
  assert.ok((s13.intervals[s13.intervals.length - 1].regions?.person1?.faceCx ?? 0.5) > 0.65);

  // 14. Apresentação com texto pequeno -> detector de texto largo + Fit
  const slideW = 240;
  const slideH = 135;
  const slideBuf = Buffer.alloc(slideW * slideH * 3, 245); // Clean light slide backdrop
  for (let row = 20; row < 105; row += 10) {
    for (let x = 24; x < 216; x += 6) {
      for (let dy = 0; dy < 3; dy++) {
        for (let dx = 0; dx < 3; dx++) {
          const idx = ((row + dy) * slideW + (x + dx)) * 3;
          slideBuf[idx] = 22;
          slideBuf[idx + 1] = 26;
          slideBuf[idx + 2] = 35;
        }
      }
    }
  }
  const slideMetrics = analyzeWideTextAndContentFromRgb(slideBuf, slideW, slideH);
  assert.equal(slideMetrics.wideContentExceedsVertical, true);
  assert.ok(slideMetrics.horizontalContentSpan >= 0.6);

  // 15. Transições rápidas sem piscar layout (pico isolado de 1s ignorado pela histerese de 2 confirmações)
  const s15 = composeSmartLayout(
    baseTimeline(
      Array.from({ length: 8 }, (_, i) => ({
        start: i,
        end: i + 1,
        sceneClass: i === 3 ? 'E_speaker_screenshare' : 'A_solo_speaker',
        speechActive: true,
        activeSpeakerIds: ['person-1'],
        activeRelevantCount: 1,
        visibleFaceCount: 1,
        audioEnergy: 65,
        silenceStreakSec: 0,
        webcamMotion: 20,
        streamerReactionScore: 28,
        gameplayMotion: i === 3 ? 45 : 6,
        contentActivityScore: i === 3 ? 65 : 8,
        contentImportanceScore: i === 3 ? 65 : 8,
        hasDemonstration: i === 3, // brief 1s flash
        isSceneCut: false,
        person1: mkRoi(0.5),
      }))
    ),
    { preset: 'auto', minDwellSec: 2.0, transitionDurationSec: 0.35 }
  );
  assert.equal(s15.intervals.length, 1);
  assert.equal(s15.intervals[0].mode, 'single_speaker');
  assert.equal(s15.transitionDurationSec, 0.35);
});

test('Regression: 2-person react scene with scattered overlays & brief listener reaction stays Fill on active speaker (no fake {0,0,1,1} screenshare)', async () => {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'smartlayout-react-reg-'));
  try {
    // 2 faces (left listener silent/nodding briefly at t=4..5s, right speaker active continuously) + scattered QR/plaque/chat corners
    const reactPath = path.join(tmpDir, 'react_one_speaker.mp4');
    await runFfmpeg([
      '-y',
      '-f', 'lavfi', '-i', 'color=c=0x161b26:s=1280x720:d=8:r=24',
      '-f', 'lavfi', '-i', 'sine=frequency=260:duration=8',
      '-vf',
      "drawbox=x=180:y=110:w=185:h=225:color=0xe0a888:t=fill," +
        "drawbox=x=920:y=160:w=165:h=195:color=0xd89b7c:t=fill," +
        "drawbox=x=12:y=530:w=150:h=160:color=0xf8fafc:t=fill," +
        "drawbox=x=560:y=120:w=160:h=210:color=0xcbd5e1:t=fill," +
        "drawbox=x=950:y=500:w=280:h=190:color=0xe2e8f0:t=fill," +
        "drawbox=x=970:y=290:w=65:h=28:color=0x3a1818:t=fill:enable='lt(mod(t,0.4),0.2)'," +
        "drawbox=x=240:y=265:w=65:h=25:color=0x3a1818:t=fill:enable='between(t,4.0,4.8)'",
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest', reactPath,
    ]);

    const analysis = await analyzeForSmartLayout({
      mediaPath: reactPath,
      startTime: 0,
      endTime: 8,
      hasAudio: true,
      srcWidth: 1280,
      srcHeight: 720,
    });

    assert.equal(
      analysis.hasContentRegion,
      false,
      `Scattered overlays around 2 faces must not fabricate a full-frame screenshare: ${JSON.stringify(analysis.contentRegion)}`
    );
    const composed = composeSmartLayout(analysis, { preset: 'auto' });
    assert.equal(composed.intervals[0].mode, 'single_speaker');
    assert.ok(
      (composed.intervals[0].regions?.person1?.faceCx ?? 0) > 0.65,
      `Expected Fill centered on right-side speaker (>0.65), got ${composed.intervals[0].regions?.person1?.faceCx}`
    );
    assert.deepEqual(composed.intervals[0].includedParticipantIds, ['person-2']);
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }

  // Validator safety guard: reject invalid full-frame {0,0,1,1} contentRegion enclosing speakers in two_speakers_content
  const repaired = validateAndRepairSmartLayout({
    config: {
      enabled: true,
      preset: 'auto',
      camera: { x: 0.68, y: 0.58, width: 0.29, height: 0.39 },
      autoDetected: true,
      facecamDetected: false,
      intervals: [
        {
          start: 0,
          end: 10,
          mode: 'two_speakers_content',
          sceneClass: 'E_speaker_screenshare',
          visibleFaceCount: 2,
          activeSpeakerCount: 1,
          regions: {
            topRegion: { y: 0, height: 0.3 },
            bottomRegion: { y: 0.3, height: 0.7 },
            person1: { x: 0.08, y: 0.06, width: 0.36, height: 0.82, faceCx: 0.22, faceCy: 0.28, faceHeight: 0.25 },
            person2: { x: 0.64, y: 0.06, width: 0.36, height: 0.82, faceCx: 0.82, faceCy: 0.33, faceHeight: 0.24 },
            contentRegion: { x: 0, y: 0, width: 1, height: 1 },
            splitRatioTop: 0.3,
          },
        },
      ],
    },
    srcWidth: 1920,
    srcHeight: 1080,
  });
  assert.equal(repaired.intervals[0].mode, 'single_speaker');
  assert.equal(repaired.intervals[0].decisionStatus, 'repaired');
});

test('Regression: casual talking hand gestures & warm studio backdrop stay 9:16 Fill while dark-mode wide articles trigger 16:9 Fit', () => {
  // 1. Dark-mode photographic studio room with warm sofa/lamps + normal talking hand gesture beside shoulders -> MUST NOT trigger object demo or wide-text Fit
  const studioW = 240;
  const studioH = 135;
  const studioBuf = Buffer.alloc(studioW * studioH * 3, 24);
  // Warm brown sofa & glowing vertical floor lamp on the right (x: 165..238) + gradient speaker shirt in center
  for (let y = 30; y < studioH; y++) {
    for (let x = 165; x < studioW; x++) {
      const idx = (y * studioW + x) * 3;
      studioBuf[idx] = Math.min(255, 135 + ((x + y) % 30));
      studioBuf[idx + 1] = Math.min(255, 86 + ((x * 2) % 24));
      studioBuf[idx + 2] = 52;
    }
  }
  const studioMetrics = analyzeWideTextAndContentFromRgb(studioBuf, studioW, studioH);
  assert.equal(
    studioMetrics.wideContentExceedsVertical,
    false,
    `Natural studio backdrop must not false-trigger wideText Fit: ${JSON.stringify(studioMetrics)}`
  );

  // Casual talking hand gesture (moderate motion ~6.5, warm sofa saturating rightBandSkin=0.41, low sustained ratio=0.25) -> MUST stay Fill
  const casualGestureEval = evaluateObjectDemoSignal({
    frameMetrics: studioMetrics,
    faces: [{ cx: 0.5, cy: 0.35, width: 0.28, height: 0.5 }],
    outsideMotion: 8,
    outsideEdge: 22,
    leftBandEdge: 23,
    leftBandMotion: 6.5,
    rightBandEdge: 26,
    rightBandMotion: 7.2,
    leftBandSkin: 0.11,
    rightBandSkin: 0.41, // warm leather sofa
    sustainedSidePropRatio: 0.25,
  });
  assert.equal(
    casualGestureEval.isObjectDemo,
    false,
    `Casual hand gestures / warm sofa must stay 9:16 Fill: ${JSON.stringify(casualGestureEval)}`
  );

  // 2. Dark-mode wide news article headline spanning >60% width on uniform dark card -> MUST trigger 16:9 Fit
  const darkArticleBuf = Buffer.alloc(studioW * studioH * 3, 18);
  for (let row = 22; row < 110; row += 10) {
    for (let x = 14; x < 180; x += 6) {
      for (let dy = 0; dy < 3; dy++) {
        for (let dx = 0; dx < 3; dx++) {
          const idx = ((row + dy) * studioW + (x + dx)) * 3;
          darkArticleBuf[idx] = 242;
          darkArticleBuf[idx + 1] = 245;
          darkArticleBuf[idx + 2] = 250;
        }
      }
    }
  }
  const darkArticleMetrics = analyzeWideTextAndContentFromRgb(darkArticleBuf, studioW, studioH);
  assert.equal(
    darkArticleMetrics.wideContentExceedsVertical,
    true,
    `Dark-mode wide news article must preserve 16:9 Fit legibility: ${JSON.stringify(darkArticleMetrics)}`
  );
});

test('Regression: PIP webcam (1 or 2 hosts) over static wide dark-mode article stacks webcam TOP + Fit screenshare BOTTOM while article without PIP stays 16:9 Fit', async () => {
  // 1. Geometry test: speaker_content + facecamDetected + contentFitContain keeps PIP webcam tightly cropped on top and 16:9 screenshare Fit on bottom
  const pipCam = { x: 0.71, y: 0.18, width: 0.19, height: 0.21 };
  const pipConfig: SmartLayoutConfig = {
    enabled: true,
    preset: 'auto',
    camera: pipCam,
    autoDetected: true,
    facecamDetected: true,
    intervals: [
      {
        start: 0,
        end: 6,
        mode: 'speaker_content',
        sceneClass: 'E_speaker_screenshare',
        fitsVerticalSafe: true,
        contentFitContain: true,
        regions: {
          topRegion: { y: 0, height: 0.36 },
          bottomRegion: { y: 0.36, height: 0.64 },
          splitRatioTop: 0.36,
          person1: { ...pipCam, faceCx: 0.805, faceCy: 0.27, faceHeight: 0.08 },
          contentRegion: { x: 0, y: 0.04, width: 1, height: 0.92 },
        },
      },
    ],
  };

  const pipGeom = resolveIntervalCompositionGeometry({
    config: pipConfig,
    interval: pipConfig.intervals[0],
    srcWidth: 1920,
    srcHeight: 1080,
    roundToEven: true,
  });
  assert.equal(pipGeom.cells.length, 2);
  assert.equal(pipGeom.cells[0].id, 'person1');
  assert.ok(
    pipGeom.cells[0].crop.normX >= pipCam.x - 0.01 &&
      pipGeom.cells[0].crop.normX + pipGeom.cells[0].crop.normW <= pipCam.x + pipCam.width + 0.01,
    `Expected top PIP webcam crop strictly inside ROI, got ${JSON.stringify(pipGeom.cells[0].crop)}`
  );
  assert.equal(pipGeom.cells[1].id, 'content');
  assert.equal(pipGeom.cells[1].fitContain, true, 'Bottom screenshare cell must use fitContain to keep wide article readable');
  assert.equal(pipGeom.cells[1].crop.cropW, 1920, 'Bottom fitContain screenshare must preserve full 1920px horizontal width');

  // 2. End-to-end FFmpeg analysis + composition test using real photo faces inside a corner PIP over a static wide dark-mode article
  const screenshotPath = path.resolve(
    process.cwd(),
    'public/assets/aistudio/Screenshot_From_2026-12-02_17-34-40_7644a165.png'
  );
  assert.ok(fs.existsSync(screenshotPath), 'Expected reference screenshot fixture to exist');

  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'smartlayout-pip-article-'));
  try {
    // Wide dark-mode article headline + paragraph glyph strokes spanning x=110..830 (plus green banner below)
    const glyphBoxes: string[] = [];
    for (const rowY of [145, 195, 245, 295, 345, 395]) {
      for (let gx = 110; gx <= 810; gx += 26) {
        glyphBoxes.push(`drawbox=x=${gx}:y=${rowY}:w=16:h=18:color=0xf8fafc:t=fill`);
      }
    }
    glyphBoxes.push('drawbox=x=110:y=470:w=740:h=160:color=0x16a34a:t=fill');
    const articleFilters = glyphBoxes.join(',');

    // A) Article WITH inset 2-host PIP webcam at top-right (x=910, y=130, w=240, h=140)
    const pipArticlePath = path.join(tmpDir, 'article_with_pip_2hosts.mp4');
    await runFfmpeg([
      '-y',
      '-f', 'lavfi', '-i', 'color=c=0x141414:s=1280x720:d=5:r=24',
      '-loop', '1', '-t', '5', '-i', screenshotPath,
      '-f', 'lavfi', '-i', 'sine=frequency=260:duration=5',
      '-filter_complex',
      `[0:v]${articleFilters}[bg];` +
        `[1:v]crop=202:170:96:158,scale=120:140:force_original_aspect_ratio=increase,crop=120:140,split=2[p1][p2];` +
        `[p2]hflip[p2f];[p1][p2f]hstack=inputs=2[pip];` +
        `[bg][pip]overlay=x=910:y=130[v]`,
      '-map', '[v]', '-map', '2:a',
      '-r', '24', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest', pipArticlePath,
    ]);

    const pipAnalysis = await analyzeForSmartLayout({
      mediaPath: pipArticlePath,
      startTime: 0,
      endTime: 5,
      hasAudio: true,
      srcWidth: 1280,
      srcHeight: 720,
      segments: [{ id: 'pa1', start: 0.1, end: 4.8, text: 'Olha essa matéria sobre as versões de PC.', speaker: 'Host', words: [] }],
    });
    assert.equal(pipAnalysis.hasWebcam, true, 'Should detect inset 2-host corner PIP webcam over dark-mode article');
    assert.equal(pipAnalysis.hasWideScreenshare, true, 'Should mark clip as wide screenshare with PIP webcam');
    assert.equal(pipAnalysis.recommendedScenario, 'speaker_content');

    const pipComposed = composeSmartLayout(pipAnalysis, { preset: 'auto' });
    assert.equal(pipComposed.intervals[0].mode, 'speaker_content');
    assert.equal(pipComposed.intervals[0].contentFitContain, true);
    assert.equal(pipComposed.intervals[0].fitsVerticalSafe, true);
    assert.equal(pipComposed.intervals[0].validation?.passed, true);
    const topCamGeom = resolveIntervalCompositionGeometry({
      config: pipComposed,
      interval: pipComposed.intervals[0],
      srcWidth: 1280,
      srcHeight: 720,
      roundToEven: true,
    });
    assert.ok(topCamGeom.cells[0].crop.normX >= 0.65, `Top cell must crop inside top-right PIP webcam, got ${topCamGeom.cells[0].crop.normX}`);
    assert.ok(topCamGeom.cells[0].crop.normY < 0.45);
    assert.equal(topCamGeom.cells[1].fitContain, true, 'Bottom cell must render article in Fit mode without horizontal clipping');

    // Verify rendered 9:16 MP4 export works cleanly
    const pipOut = path.join(tmpDir, 'pip_article_out.mp4');
    await renderClipVideo({
      originalPath: pipArticlePath,
      outClipPath: pipOut,
      startTime: 0,
      endTime: 5,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '9:16',
      framingMode: 'smart_layout',
      cropOffsetX: 0.5,
      smartLayout: pipComposed,
      subtitleEnabled: false,
    });
    const pipOutProbe = await probeVideo(pipOut);
    assert.equal(pipOutProbe.width, 1080);
    assert.equal(pipOutProbe.height, 1920);

    // B) Contrast: Same wide dark-mode article WITHOUT any PIP webcam -> MUST still recommend 16:9 Fit
    const noPipArticlePath = path.join(tmpDir, 'article_without_pip.mp4');
    await runFfmpeg([
      '-y',
      '-f', 'lavfi', '-i', 'color=c=0x141414:s=1280x720:d=5:r=24',
      '-f', 'lavfi', '-i', 'sine=frequency=260:duration=5',
      '-vf', articleFilters,
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest', noPipArticlePath,
    ]);
    const noPipAnalysis = await analyzeForSmartLayout({
      mediaPath: noPipArticlePath,
      startTime: 0,
      endTime: 5,
      hasAudio: true,
      srcWidth: 1280,
      srcHeight: 720,
      segments: [{ id: 'np1', start: 0.1, end: 4.8, text: 'Lendo a notícia na tela sem webcam.', speaker: 'Narrator', words: [] }],
    });
    assert.equal(noPipAnalysis.hasWebcam, false);
    const noPipComposed = composeSmartLayout(noPipAnalysis, { preset: 'auto' });
    assert.equal(noPipComposed.intervals[0].mode, 'fit');

    // C) Multi-shot clip: 0..4s centered studio speaker -> 4..9s wide dark-mode article w/ top-right 2-host PIP -> 9..13s studio speaker
    const studioShotPath = path.join(tmpDir, 'studio_speaker.mp4');
    const multiShotPath = path.join(tmpDir, 'multishot_studio_pip_studio.mp4');
    await runFfmpeg([
      '-y',
      '-loop', '1', '-t', '4', '-i', screenshotPath,
      '-f', 'lavfi', '-i', 'sine=frequency=220:duration=4',
      '-filter_complex',
      '[0:v]crop=202:170:96:158,scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720[v]',
      '-map', '[v]', '-map', '1:a',
      '-r', '24', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest', studioShotPath,
    ]);
    await runFfmpeg([
      '-y',
      '-i', studioShotPath,
      '-i', pipArticlePath,
      '-i', studioShotPath,
      '-filter_complex', '[0:v][0:a][1:v][1:a][2:v][2:a]concat=n=3:v=1:a=1[v][a]',
      '-map', '[v]', '-map', '[a]',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', multiShotPath,
    ]);

    const multiAnalysis = await analyzeForSmartLayout({
      mediaPath: multiShotPath,
      startTime: 0,
      endTime: 13,
      hasAudio: true,
      srcWidth: 1280,
      srcHeight: 720,
      segments: [
        { id: 'ms1', start: 0.1, end: 3.9, text: 'Abertura no estúdio.', speaker: 'Host', words: [] },
        { id: 'ms2', start: 4.1, end: 8.9, text: 'Veja a matéria na tela.', speaker: 'Host', words: [] },
        { id: 'ms3', start: 9.1, end: 12.9, text: 'Voltando para o estúdio.', speaker: 'Host', words: [] },
      ],
    });
    const multiComposed = composeSmartLayout(multiAnalysis, { preset: 'auto' });
    const pipInterval = multiComposed.intervals.find((iv) => iv.mode === 'speaker_content');
    assert.ok(
      pipInterval,
      `Expected middle shot (4..9s) in multi-shot clip to use speaker_content, got ${JSON.stringify(multiComposed.intervals.map((i) => ({ s: i.start, e: i.end, m: i.mode })))}`
    );
    assert.equal(pipInterval.contentFitContain, true);
    assert.equal(pipInterval.fitsVerticalSafe, true);
    assert.ok(multiComposed.intervals[0].mode === 'single_speaker');
    assert.ok(multiComposed.intervals[multiComposed.intervals.length - 1].mode === 'single_speaker');

    const multiPipGeom = resolveIntervalCompositionGeometry({
      config: multiComposed,
      interval: pipInterval,
      srcWidth: 1280,
      srcHeight: 720,
      roundToEven: true,
    });
    assert.equal(multiPipGeom.cells.length, 2);
    assert.ok(
      multiPipGeom.cells[0].crop.normX <= 0.74 &&
        multiPipGeom.cells[0].crop.normX + multiPipGeom.cells[0].crop.normW >= 0.87,
      `Expected PIP webcam crop to cover BOTH hosts without clipping, got ${JSON.stringify(multiPipGeom.cells[0].crop)}`
    );
    assert.equal(multiPipGeom.cells[1].fitContain, true);
    assert.equal(multiPipGeom.cells[1].crop.cropW, 1280);
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
});
