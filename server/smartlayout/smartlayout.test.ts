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

