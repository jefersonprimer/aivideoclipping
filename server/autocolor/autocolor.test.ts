import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { probeVideo, renderClipVideo } from '../ffmpeg.ts';
import type { Clip, SubtitleStyle } from '../types.ts';
import {
  analyzeClipForAutoColor,
  analyzeRgbFrameBuffer,
} from './AutoColorAnalyzer.ts';
import { buildAutoColorVideoFilters } from './AutoColorRenderer.ts';
import {
  applyAutoColorAction,
  computeSuggestedAdjustmentsFromMetrics,
  createDefaultAutoColorConfig,
  smoothSegmentSequence,
} from './AutoColorSelectionService.ts';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

function makeSolidRgbFrame(
  w: number,
  h: number,
  r: number,
  g: number,
  b: number,
  variation = 0
): Buffer {
  const buf = Buffer.alloc(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    const offset = variation > 0 ? ((i % 7) - 3) * variation : 0;
    buf[i * 3] = Math.max(0, Math.min(255, Math.round(r + offset)));
    buf[i * 3 + 1] = Math.max(0, Math.min(255, Math.round(g + offset)));
    buf[i * 3 + 2] = Math.max(0, Math.min(255, Math.round(b + offset)));
  }
  return buf;
}

const DEFAULT_TEST_SUBSTYLE: SubtitleStyle = {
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
  wordHighlight: false,
  uppercase: false,
};

function makeBaseClip(overrides: Partial<Clip> = {}): Clip {
  const now = new Date().toISOString();
  return {
    id: 'clip_color_test',
    projectId: 'proj_color_test',
    mediaId: 'media_color_test',
    title: 'Teste Auto Color',
    reason: 'Teste automatizado',
    score: 90,
    startTime: 0,
    endTime: 4,
    aspectRatio: '16:9',
    framingMode: 'center',
    cropOffsetX: 0.5,
    subtitleStyle: DEFAULT_TEST_SUBSTYLE,
    renderStatus: 'idle',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

test('AutoColor analyzer diagnoses underexposed, overexposed, low contrast, warm/cool casts, and protects skin tones', () => {
  // 1. Dark / Low-light frame
  const darkBuf = makeSolidRgbFrame(160, 90, 22, 24, 28, 3);
  const darkDiag = analyzeRgbFrameBuffer(darkBuf, 160, 90, 1.0);
  assert.ok(darkDiag.issues.includes('underexposed'), 'Should detect underexposed dark footage');
  assert.ok(darkDiag.issues.includes('crushed_shadows'), 'Should detect crushed shadows');
  const darkAdj = computeSuggestedAdjustmentsFromMetrics(darkDiag, 'auto');
  assert.ok(darkAdj.exposure > 10, 'Dark footage should receive positive exposure lift');
  assert.ok(darkAdj.shadows > 10, 'Dark footage should receive positive shadow lift');

  // 2. Overexposed / Blown highlights frame
  const brightBuf = makeSolidRgbFrame(160, 90, 244, 245, 242, 2);
  const brightDiag = analyzeRgbFrameBuffer(brightBuf, 160, 90, 1.0);
  assert.ok(brightDiag.issues.includes('overexposed'), 'Should detect overexposed frame');
  assert.ok(brightDiag.issues.includes('blown_highlights'), 'Should detect blown highlights');
  const brightAdj = computeSuggestedAdjustmentsFromMetrics(brightDiag, 'auto');
  assert.ok(brightAdj.exposure < -8, 'Bright footage should lower exposure');
  assert.ok(brightAdj.highlights < -10, 'Bright footage should recover highlights');

  // 3. Washed / desaturated low-contrast frame + warm cast
  const warmFlatBuf = makeSolidRgbFrame(160, 90, 148, 128, 102, 2);
  const warmFlatDiag = analyzeRgbFrameBuffer(warmFlatBuf, 160, 90, 1.0);
  assert.ok(warmFlatDiag.issues.includes('low_contrast'), 'Should detect low contrast');
  assert.ok(warmFlatDiag.issues.includes('warm_cast'), 'Should detect warm color cast');
  const warmFlatAdj = computeSuggestedAdjustmentsFromMetrics(warmFlatDiag, 'auto');
  assert.ok(warmFlatAdj.contrast > 0, 'Flat image should boost contrast');
  assert.ok(warmFlatAdj.temperature < 0, 'Warm cast should cool temperature down');

  // 4. Skin-tone preservation test (YCbCr skin pixel ~ RGB(205, 148, 118))
  const skinBuf = makeSolidRgbFrame(160, 90, 205, 148, 118, 2);
  const skinDiag = analyzeRgbFrameBuffer(skinBuf, 160, 90, 1.0);
  assert.ok(skinDiag.skinToneRatio > 0.7, 'Should detect skin tone region');
  const naturalSkin = computeSuggestedAdjustmentsFromMetrics(skinDiag, 'natural');
  const autoSkin = computeSuggestedAdjustmentsFromMetrics(skinDiag, 'auto');
  assert.ok(
    naturalSkin.saturation <= 10 && autoSkin.saturation <= 14,
    `Skin tone saturation should stay moderate (got auto=${autoSkin.saturation}, natural=${naturalSkin.saturation})`
  );
});

test('AutoColor selection modes, temporal smoothing, manual overrides, undo/redo, and reset work deterministically', () => {
  const segs = smoothSegmentSequence(
    [
      {
        id: 's1',
        startSec: 0,
        endSec: 2,
        label: 'Cena 1',
        mode: 'auto',
        adjustments: {
          brightness: 18,
          exposure: 34,
          contrast: 16,
          saturation: 10,
          temperature: -12,
          tint: 0,
          highlights: -10,
          shadows: 32,
        },
        issues: ['underexposed'],
        skinToneRatio: 0.1,
        enabled: true,
      },
      {
        id: 's2',
        startSec: 2,
        endSec: 4,
        label: 'Cena 2',
        mode: 'auto',
        adjustments: {
          brightness: -18,
          exposure: -30,
          contrast: 8,
          saturation: 2,
          temperature: 26,
          tint: 4,
          highlights: -36,
          shadows: -12,
        },
        issues: ['overexposed'],
        skinToneRatio: 0.1,
        enabled: true,
      },
    ],
    {
      brightness: 0,
      exposure: 2,
      contrast: 12,
      saturation: 6,
      temperature: 4,
      tint: 2,
      highlights: -16,
      shadows: 8,
    }
  );
  assert.ok(
    Math.abs(segs[1].adjustments.exposure - segs[0].adjustments.exposure) <= 14,
    'Temporal smoothing should bound adjacent scene exposure jumps to prevent flicker'
  );

  let cfg = createDefaultAutoColorConfig({
    enabled: true,
    mode: 'auto',
    adjustments: {
      brightness: 8,
      exposure: 16,
      contrast: 12,
      saturation: 8,
      temperature: -6,
      tint: 0,
      highlights: -10,
      shadows: 18,
    },
    segments: segs,
  });

  cfg = applyAutoColorAction(cfg, {
    action: 'update_global',
    adjustments: { brightness: 20, contrast: 18 },
  });
  assert.equal(cfg.adjustments.brightness, 20);
  assert.equal(cfg.adjustments.contrast, 18);

  cfg = applyAutoColorAction(cfg, { action: 'split_segment', atSec: 1.0, clipDurationSec: 4 });
  assert.equal(cfg.segments.length, 3);
  assert.equal(cfg.smartScene, true);

  cfg = applyAutoColorAction(cfg, { action: 'undo' });
  assert.equal(cfg.segments.length, 2);

  cfg = applyAutoColorAction(cfg, { action: 'redo' });
  assert.equal(cfg.segments.length, 3);

  cfg = applyAutoColorAction(cfg, { action: 'reset' });
  assert.equal(cfg.enabled, false);
  assert.equal(cfg.mode, 'reset');
  assert.equal(cfg.adjustments.brightness, 0);
  assert.equal(cfg.adjustments.exposure, 0);

  const plan = buildAutoColorVideoFilters({ autoColor: cfg, durationSec: 4 });
  assert.equal(plan.applied, false);
  assert.equal(plan.filters.length, 0);
});

test('End-to-end AutoColor analyzes and renders real MP4 clips across React, Interviews, Gameplay, Outdoor, and Low-light profiles', async () => {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'autocolor-e2e-'));
  try {
    // Build a multi-lighting 4s source video (0-2s very dark low-light blue cast, 2-4s bright warm outdoor cast)
    const srcPath = path.join(tmpDir, 'multi_scene_input.mp4');
    await execFileAsync(FFMPEG_PATH, [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=#141826:s=640x360:r=24:d=2',
      '-f',
      'lavfi',
      '-i',
      'color=c=#e8d2b0:s=640x360:r=24:d=2',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=4',
      '-filter_complex',
      '[0:v][1:v]concat=n=2:v=1:a=0[v]',
      '-map',
      '[v]',
      '-map',
      '2:a',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      srcPath,
    ]);

    const profiles: Array<{
      name: string;
      mode: 'auto' | 'natural' | 'vibrant' | 'cinematic';
      smartScene: boolean;
      aspectRatio: '16:9' | '9:16' | '1:1';
    }> = [
      { name: 'low_light_smart_scene', mode: 'auto', smartScene: true, aspectRatio: '16:9' },
      { name: 'interview_natural', mode: 'natural', smartScene: false, aspectRatio: '9:16' },
      { name: 'gameplay_vibrant', mode: 'vibrant', smartScene: false, aspectRatio: '9:16' },
      { name: 'outdoor_cinematic', mode: 'cinematic', smartScene: true, aspectRatio: '1:1' },
      { name: 'react_fast_cuts', mode: 'auto', smartScene: true, aspectRatio: '16:9' },
    ];

    for (const profile of profiles) {
      const clip = makeBaseClip({
        id: `clip_${profile.name}`,
        aspectRatio: profile.aspectRatio,
        startTime: 0,
        endTime: 4,
      });

      const cache = await analyzeClipForAutoColor({
        clip,
        mediaPath: srcPath,
        mode: profile.mode,
        smartScene: profile.smartScene,
      });

      assert.ok(cache.frameCount >= 4, `${profile.name}: should sample multiple frames`);
      assert.ok(
        cache.lightingShiftCount >= 1,
        `${profile.name}: should detect lighting shift across scenes`
      );
      assert.ok(
        cache.suggestedSegments.length >= 2,
        `${profile.name}: should produce multiple scene segments`
      );

      const autoColor = createDefaultAutoColorConfig({
        enabled: true,
        mode: profile.mode,
        smartScene: profile.smartScene,
        adjustments: cache.suggestedAdjustments,
        segments: cache.suggestedSegments,
        analysisCache: cache,
        status: 'ready',
      });

      const outMp4 = path.join(tmpDir, `${profile.name}.mp4`);
      await renderClipVideo({
        originalPath: srcPath,
        outClipPath: outMp4,
        startTime: 0,
        endTime: 4,
        srcWidth: 640,
        srcHeight: 360,
        hasAudio: true,
        aspectRatio: profile.aspectRatio,
        cropOffsetX: 0.5,
        subtitleEnabled: false,
        autoColor,
      });

      const probed = await probeVideo(outMp4);
      assert.ok(probed.durationSec >= 3.8 && probed.durationSec <= 4.3, `${profile.name}: duration preserved`);
      assert.equal(probed.hasAudio, true, `${profile.name}: audio preserved`);

      // Verify Scene 1 (at t=0.8s) was measurably brightened compared to original dark frame (~23 luma)
      if (profile.name === 'low_light_smart_scene') {
        const { stdout: origRgb } = await execFileAsync(
          FFMPEG_PATH,
          ['-v', 'error', '-ss', '0.8', '-i', srcPath, '-frames:v', '1', '-vf', 'scale=160:90', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'],
          { encoding: 'buffer' }
        );
        const { stdout: outRgb } = await execFileAsync(
          FFMPEG_PATH,
          ['-v', 'error', '-ss', '0.8', '-i', outMp4, '-frames:v', '1', '-vf', 'scale=160:90', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'],
          { encoding: 'buffer' }
        );
        const origStats = analyzeRgbFrameBuffer(origRgb, 160, 90, 0.8);
        const outStats = analyzeRgbFrameBuffer(outRgb, 160, 90, 0.8);
        assert.ok(
          outStats.meanLuma > origStats.meanLuma + 8,
          `Dark scene should be brightened cleanly (orig=${origStats.meanLuma}, out=${outStats.meanLuma})`
        );
      }
    }
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  }
});
