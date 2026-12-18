import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import {
  computeMainStageBoxLayout,
  sanitizeClientMainTransform,
} from '../src/features/editor/timelineMediaUtils.ts';
import {
  isMainTransformIdentityBox,
  resolveMainTransformAtTime,
  sanitizeMainTimeSegments,
} from '../src/lib/mainTransformTimeline.ts';
import { renderClipVideo } from './ffmpeg.ts';
import { storage } from './storage.ts';
import { sanitizeMainTransform } from './timelineMedia.ts';
import type { PipOverlayConfig, TimelineMainTransformConfig } from './types.ts';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

async function runFfmpeg(args: string[]): Promise<void> {
  await execFileAsync(FFMPEG_PATH, args, { maxBuffer: 25 * 1024 * 1024 });
}

async function sampleFrameRgbAtTime(
  videoPath: string,
  tSec: number,
  width: number,
  height: number
): Promise<Buffer> {
  const tmpRaw = `${videoPath}.${tSec.toFixed(2)}.rgb`;
  await runFfmpeg([
    '-y',
    '-ss',
    tSec.toFixed(3),
    '-i',
    videoPath,
    '-frames:v',
    '1',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgb24',
    tmpRaw,
  ]);
  const buf = await fs.promises.readFile(tmpRaw);
  await fs.promises.rm(tmpRaw, { force: true }).catch(() => undefined);
  assert.equal(buf.length, width * height * 3);
  return buf;
}

function getRgbAt(buf: Buffer, width: number, x: number, y: number): [number, number, number] {
  const ix = Math.max(0, Math.min(width - 1, Math.round(x)));
  const iy = Math.max(0, Math.round(y));
  const off = (iy * width + ix) * 3;
  return [buf[off], buf[off + 1], buf[off + 2]];
}

test('mainTransformTimeline & UI/server sanitization preserve independent width/height and timeSegments', () => {
  const segs = sanitizeMainTimeSegments(
    [
      { id: 'b', startSec: 8, endSec: 14, width: 0.44, height: 0.52, x: 0.02, y: 0.24, borderRadius: 16 },
      { id: 'a', startSec: 2, endSec: 5, scale: 0.6, x: 0.2, y: 0.2 },
    ],
    20
  );
  assert.equal(segs.length, 2);
  assert.equal(segs[0].id, 'a');
  assert.equal(segs[1].id, 'b');
  assert.equal(segs[1].width, 0.44);
  assert.equal(segs[1].height, 0.52);

  const tx: TimelineMainTransformConfig = {
    scale: 1,
    width: 1,
    height: 1,
    x: 0,
    y: 0,
    fitMode: 'cover',
    borderRadius: 0,
    timeSegments: segs,
  };

  assert.equal(isMainTransformIdentityBox(tx), true);
  assert.ok(sanitizeClientMainTransform(tx) !== null);
  assert.ok(sanitizeMainTransform(tx) !== undefined);

  const at0 = resolveMainTransformAtTime(tx, 1.0, 20);
  assert.equal(at0.activeSegment, null);
  assert.equal(at0.transform?.width, 1);

  const at10 = resolveMainTransformAtTime(tx, 10.0, 20);
  assert.equal(at10.activeSegment?.id, 'b');
  assert.equal(at10.transform?.width, 0.44);
  assert.equal(at10.transform?.height, 0.52);

  const box = computeMainStageBoxLayout({
    transform: at10.transform,
    aspectRatio: '9:16',
    mediaWidth: 1920,
    mediaHeight: 1080,
  });
  assert.ok(Math.abs(box.widthPct - 44) < 0.05);
  assert.ok(Math.abs(box.heightPct - 52) < 0.05);
  assert.ok(Math.abs(box.leftPct - 2) < 0.05);
  assert.ok(Math.abs(box.topPct - 24) < 0.05);
});

test('renderClipVideo renders both static non-square mainTransform and dynamic fullscreen-to-left-card timeSegments accurately', async () => {
  const workDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'clip-main-tx-'));
  try {
    const mainSrc = path.join(workDir, 'webcam.mp4');
    const pipSrc = path.join(workDir, 'pip.mp4');
    const outDynamic = path.join(workDir, 'out_dynamic.mp4');
    const outStatic = path.join(workDir, 'out_static.mp4');
    const cacheDir = path.join(workDir, 'cache');

    // Bright green 16:9 webcam source (6s) and bright red PiP source (3s)
    await runFfmpeg([
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=0x22CC44:s=1280x720:r=24:d=6',
      '-f',
      'lavfi',
      '-i',
      'anullsrc=r=44100:cl=stereo:d=6',
      '-shortest',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      mainSrc,
    ]);
    await runFfmpeg([
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=0xEE3322:s=640x640:r=24:d=3',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      pipSrc,
    ]);

    const pipConfig: PipOverlayConfig = {
      enabled: true,
      x: 0.52,
      y: 0.25,
      width: 0.45,
      aspectRatio: '9:16',
      borderRadius: 12,
      borderWidth: 0,
      borderColor: '#FFFFFF',
      opacity: 1,
      loopVideo: true,
      muted: true,
      volume: 0,
      animationEnabled: false,
      cycleDurationSec: 10,
      topY: 0.25,
      bottomY: 0.25,
      visibilityWindowEnabled: true,
      visibilityWindows: [{ id: 'w1', startSec: 2, endSec: 4.5 }],
      layerOrder: 'above_overlays',
    };

    const dynamicTransform: TimelineMainTransformConfig = {
      scale: 1,
      width: 1,
      height: 1,
      x: 0,
      y: 0,
      fitMode: 'cover',
      borderRadius: 0,
      timeSegments: [
        {
          id: 'react',
          startSec: 2,
          endSec: 4.5,
          scale: 0.5,
          width: 0.46,
          height: 0.42,
          x: 0.02,
          y: 0.28,
          borderRadius: 18,
        },
      ],
    };

    await renderClipVideo({
      originalPath: mainSrc,
      outClipPath: outDynamic,
      assPath: path.join(workDir, 'none.ass'),
      startTime: 0,
      endTime: 6,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '9:16',
      cropOffsetX: 0.5,
      framingMode: 'center',
      subtitleEnabled: false,
      subtitlePosition: 'bottom',
      enhancements: {
        motionGraphics: false,
        aiEmojis: false,
        autoBroll: false,
        autoBrollMode: 'dynamic_cutaway',
        speechCleanup: false,
        speechCleanupMode: 'pauses_and_noise',
        enhanceAudio: false,
        autoSfx: false,
        autoZoom: false,
        autoTransitions: false,
        autoColorCorrection: false,
        voiceDubbing: false,
        voiceDubbingLanguage: 'pt',
        captionTranslation: false,
        captionTranslationLanguage: 'pt',
      },
      mainTransform: dynamicTransform,
      mainBackground: { type: 'color', color: '#102060' },
      pipOverlay: pipConfig,
      pipVideoPath: pipSrc,
      pipOverlayCacheDir: cacheDir,
      srcFps: 24,
    });

    // t = 1.0s: Fullscreen green webcam (corner 40,40 is green; right center 800,900 is green)
    const f1 = await sampleFrameRgbAtTime(outDynamic, 1.0, 1080, 1920);
    const [r1c, g1c, b1c] = getRgbAt(f1, 1080, 40, 40);
    assert.ok(g1c > 160 && r1c < 90 && b1c < 110, `expected fullscreen green at t=1s, got ${r1c},${g1c},${b1c}`);

    // t = 3.2s: Top corner (40,40) is deep blue background (#102060), left box (260, 940) is green webcam, right box (800, 900) is red PiP
    const f2 = await sampleFrameRgbAtTime(outDynamic, 3.2, 1080, 1920);
    const [r2bg, g2bg, b2bg] = getRgbAt(f2, 1080, 40, 40);
    assert.ok(b2bg > 70 && b2bg > r2bg + 35, `expected blue bg at t=3.2s corner, got ${r2bg},${g2bg},${b2bg}`);
    const [r2w, g2w, b2w] = getRgbAt(f2, 1080, 260, 940);
    assert.ok(g2w > 160 && r2w < 90 && b2w < 110, `expected shrunk green webcam on left at t=3.2s, got ${r2w},${g2w},${b2w}`);
    const [r2p, g2p, b2p] = getRgbAt(f2, 1080, 800, 900);
    assert.ok(r2p > 170 && g2p < 100 && b2p < 90, `expected red PiP on right at t=3.2s, got ${r2p},${g2p},${b2p}`);

    // t = 5.3s: Back to fullscreen green webcam
    const f3 = await sampleFrameRgbAtTime(outDynamic, 5.3, 1080, 1920);
    const [r3c, g3c, b3c] = getRgbAt(f3, 1080, 40, 40);
    assert.ok(g3c > 160 && r3c < 90 && b3c < 110, `expected fullscreen green again at t=5.3s, got ${r3c},${g3c},${b3c}`);

    // Static independent width/height path without timeSegments
    await renderClipVideo({
      originalPath: mainSrc,
      outClipPath: outStatic,
      assPath: path.join(workDir, 'none.ass'),
      startTime: 0,
      endTime: 2,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '9:16',
      cropOffsetX: 0.5,
      framingMode: 'center',
      subtitleEnabled: false,
      subtitlePosition: 'bottom',
      enhancements: {
        motionGraphics: false,
        aiEmojis: false,
        autoBroll: false,
        autoBrollMode: 'dynamic_cutaway',
        speechCleanup: false,
        speechCleanupMode: 'pauses_and_noise',
        enhanceAudio: false,
        autoSfx: false,
        autoZoom: false,
        autoTransitions: false,
        autoColorCorrection: false,
        voiceDubbing: false,
        voiceDubbingLanguage: 'pt',
        captionTranslation: false,
        captionTranslationLanguage: 'pt',
      },
      mainTransform: {
        scale: 0.8,
        width: 0.45,
        height: 0.8,
        x: 0.04,
        y: 0.1,
        fitMode: 'cover',
        borderRadius: 12,
      },
      mainBackground: { type: 'color', color: '#102060' },
      pipOverlayCacheDir: cacheDir,
      srcFps: 24,
    });
    const fs1 = await sampleFrameRgbAtTime(outStatic, 1.0, 1080, 1920);
    const [rSbg, gSbg, bSbg] = getRgbAt(fs1, 1080, 900, 960);
    assert.ok(bSbg > 70 && bSbg > rSbg + 35, `expected blue bg on right in static tall-left box, got ${rSbg},${gSbg},${bSbg}`);
    const [rSw, gSw, bSw] = getRgbAt(fs1, 1080, 260, 960);
    assert.ok(gSw > 160 && rSw < 90 && bSw < 110, `expected green webcam on left in static tall-left box, got ${rSw},${gSw},${bSw}`);

    // Verify temporary sendcmd scripts were cleaned up
    const cacheFiles = await fs.promises.readdir(cacheDir).catch(() => []);
    assert.equal(
      cacheFiles.filter((f) => f.endsWith('.sendcmd')).length,
      0,
      'temporary sendcmd files should be cleaned up'
    );
  } finally {
    await fs.promises.rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
});

test('renderClipVideo crops corner webcam only during active timeSegment without cropping fullscreen segments', async () => {
  const workDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'clip-seg-crop-'));
  try {
    const rawSrc = path.join(workDir, 'raw_webcam_then_reaction.mp4');
    const outClip = path.join(workDir, 'out_seg_crop.mp4');
    const cacheDir = path.join(workDir, 'cache');

    // 1280x720 source (6s @ 24fps):
    // - t=0..2s & t=4.5..6s: fullscreen BLUE (0x1144EE) solo webcam
    // - t=2..4.5s: ORANGE reaction video (0xFF6600) with small GREEN corner webcam at x=832..1152 (0.65..0.90), y=72..324 (0.10..0.45)
    //   Putting the corner webcam on the RIGHT/BOTTOM-AWAY side proves x/y crop offsets work in FFmpeg!
    await runFfmpeg([
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=0x1144EE:s=1280x720:r=24:d=6',
      '-f',
      'lavfi',
      '-i',
      'anullsrc=r=44100:cl=stereo:d=6',
      '-filter_complex',
      [
        "[0:v]drawbox=x=0:y=0:w=1280:h=720:color=0xFF6600:t=fill:enable='between(t,2.0,4.5)'," +
          "drawbox=x=832:y=72:w=320:h=252:color=0x22DD44:t=fill:enable='between(t,2.0,4.5)'[vout]",
      ].join(';'),
      '-map',
      '[vout]',
      '-map',
      '1:a',
      '-shortest',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      rawSrc,
    ]);

    const tx: TimelineMainTransformConfig = {
      scale: 1,
      width: 1,
      height: 1,
      x: 0,
      y: 0,
      fitMode: 'cover',
      borderRadius: 0,
      timeSegments: [
        {
          id: 'seg-reaction',
          startSec: 2,
          endSec: 4.5,
          scale: 0.48,
          width: 0.46,
          height: 0.42,
          x: 0.02,
          y: 0.28,
          fitMode: 'cover',
          borderRadius: 12,
          crop: {
            x: 0.65,
            y: 0.1,
            width: 0.25,
            height: 0.35,
            fitMode: 'cover',
          },
        },
      ],
    };

    const resolvedSeg = resolveMainTransformAtTime(tx, 3.2, 6);
    assert.equal(resolvedSeg.activeSegment?.id, 'seg-reaction');
    assert.equal(resolvedSeg.activeSegmentCrop?.x, 0.65);

    await renderClipVideo({
      originalPath: rawSrc,
      outClipPath: outClip,
      assPath: path.join(workDir, 'none.ass'),
      startTime: 0,
      endTime: 6,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '9:16',
      cropOffsetX: 0.5,
      framingMode: 'center',
      subtitleEnabled: false,
      subtitlePosition: 'bottom',
      enhancements: {
        motionGraphics: false,
        aiEmojis: false,
        autoBroll: false,
        autoBrollMode: 'dynamic_cutaway',
        speechCleanup: false,
        speechCleanupMode: 'pauses_and_noise',
        enhanceAudio: false,
        autoSfx: false,
        autoZoom: false,
        autoTransitions: false,
        autoColorCorrection: false,
        voiceDubbing: false,
        voiceDubbingLanguage: 'pt',
        captionTranslation: false,
        captionTranslationLanguage: 'pt',
      },
      mainTransform: tx,
      mainBackground: { type: 'color', color: '#09090B' },
      pipOverlayCacheDir: cacheDir,
      srcFps: 24,
    });

    // t = 1.0s: Fullscreen blue (uncropped!)
    const f1 = await sampleFrameRgbAtTime(outClip, 1.0, 1080, 1920);
    const [r1, g1, b1] = getRgbAt(f1, 1080, 40, 40);
    assert.ok(b1 > 160 && r1 < 80, `expected fullscreen blue at t=1s, got ${r1},${g1},${b1}`);

    // t = 3.2s: Left shrunk box (center ~ x=270, y=940, edges x=60, y=580) must contain ONLY green corner webcam, ZERO orange reaction video!
    const f2 = await sampleFrameRgbAtTime(outClip, 3.2, 1080, 1920);
    for (const [sx, sy] of [
      [270, 940],
      [70, 620],
      [450, 1260],
    ]) {
      const [rw, gw, bw] = getRgbAt(f2, 1080, sx, sy);
      assert.ok(
        gw > 150 && rw < 100 && bw < 110,
        `expected green cropped webcam at (${sx},${sy}), got ${rw},${gw},${bw} (orange bleed would have r>180)`
      );
    }
    const [rbg, gbg, bbg] = getRgbAt(f2, 1080, 820, 940);
    assert.ok(rbg < 35 && gbg < 35 && bbg < 35, `expected dark canvas bg at right during segment, got ${rbg},${gbg},${bbg}`);

    // t = 5.3s: Expanded back from x=0.65 cropped corner to fullscreen blue webcam!
    const f3 = await sampleFrameRgbAtTime(outClip, 5.3, 1080, 1920);
    const [r3, g3, b3] = getRgbAt(f3, 1080, 540, 960);
    assert.ok(b3 > 160 && r3 < 80, `expected fullscreen blue restored at t=5.3s, got ${r3},${g3},${b3}`);
  } finally {
    await fs.promises.rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
});

test('renderClipVideo preserves custom PNG moldura border across delayed animated PiP visibilityWindows and static mainTransform', async () => {
  const workDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'clip-bdr-e2e-'));
  const relBorderPath = path.posix.join(
    'media_library',
    `_test_bdr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.png`
  );
  try {
    const rawMain = path.join(workDir, 'main_blue.mp4');
    const rawPip = path.join(workDir, 'pip_red.mp4');
    const tmpBorderPng = path.join(workDir, 'moldura.png');
    const outPipBdr = path.join(workDir, 'out_pip_bdr.mp4');
    const outMainBdr = path.join(workDir, 'out_main_bdr.mp4');
    const cacheDir = path.join(workDir, 'cache');

    // 1920x1080 blue main source (5s) + 1280x720 red PiP source (5s)
    await runFfmpeg([
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=0x1122CC:s=1920x1080:r=24:d=5',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      rawMain,
    ]);
    await runFfmpeg([
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=0xDD2222:s=1280x720:r=24:d=5',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      rawPip,
    ]);

    // Create hollow bright yellow RGBA frame (320x180, outer 24px rim is opaque yellow 0xFFFF00, center transparent)
    await runFfmpeg([
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=0xFFFF00@1.0:s=320x180:d=0.04,format=rgba',
      '-vf',
      "geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lt(X,24)+gt(X,W-24)+lt(Y,24)+gt(Y,H-24),255,0)'",
      '-frames:v',
      '1',
      tmpBorderPng,
    ]);
    const borderBuf = await fs.promises.readFile(tmpBorderPng);
    await storage.saveBuffer(relBorderPath, borderBuf);

    const enhancements = {
      motionGraphics: false,
      aiEmojis: false,
      autoBroll: false,
      autoBrollMode: 'dynamic_cutaway' as const,
      speechCleanup: false,
      speechCleanupMode: 'pauses_and_noise' as const,
      enhanceAudio: false,
      autoSfx: false,
      autoZoom: false,
      autoTransitions: false,
      autoColorCorrection: false,
      voiceDubbing: false,
      voiceDubbingLanguage: 'pt' as const,
      captionTranslation: false,
      captionTranslationLanguage: 'pt' as const,
    };

    const pipConfig: PipOverlayConfig = {
      enabled: true,
      x: 0.45,
      y: 0.1,
      width: 0.4,
      aspectRatio: 'original',
      borderRadius: 12,
      borderWidth: 0,
      borderColor: '#FFFFFF',
      borderImageRelativePath: relBorderPath,
      borderImageFilename: 'moldura.png',
      borderImageTransform: { x: -0.05, y: -0.1, width: 1.1, height: 1.2, opacity: 1 },
      opacity: 1,
      loopVideo: true,
      muted: true,
      volume: 0,
      animationEnabled: true,
      animationMode: 'vertical_bounce',
      cycleDurationSec: 4,
      topY: 0.1,
      bottomY: 0.5,
      visibilityWindowEnabled: true,
      visibilityWindows: [{ id: 'w1', startSec: 2, endSec: 4.5 }],
      visibilitySyncMode: 'sync_with_main',
      layerOrder: 'above_overlays',
    };

    await renderClipVideo({
      originalPath: rawMain,
      outClipPath: outPipBdr,
      assPath: path.join(workDir, 'none.ass'),
      startTime: 0,
      endTime: 5,
      srcWidth: 1920,
      srcHeight: 1080,
      hasAudio: false,
      aspectRatio: '16:9',
      cropOffsetX: 0.5,
      framingMode: 'center',
      subtitleEnabled: false,
      subtitlePosition: 'bottom',
      enhancements,
      pipOverlay: pipConfig,
      pipVideoPath: rawPip,
      pipSrcWidth: 1280,
      pipSrcHeight: 720,
      pipOverlayCacheDir: cacheDir,
      srcFps: 24,
    });

    // t = 1.0s: outside visibilityWindow -> background is blue at PiP rim (840, 350)
    const fp1 = await sampleFrameRgbAtTime(outPipBdr, 1.0, 1920, 1080);
    const [rB1, gB1, bB1] = getRgbAt(fp1, 1920, 840, 350);
    assert.ok(bB1 > 150 && rB1 < 80, `expected blue bg before PiP window at t=1s, got ${rB1},${gB1},${bB1}`);

    // t = 3.2s: inside visibilityWindow -> PiP center (~1248, 450) is RED, outset moldura rim (840, 450) is YELLOW!
    const fp3 = await sampleFrameRgbAtTime(outPipBdr, 3.2, 1920, 1080);
    const [rPip, gPip, bPip] = getRgbAt(fp3, 1920, 1248, 450);
    assert.ok(rPip > 170 && gPip < 90 && bPip < 90, `expected red PiP interior at t=3.2s, got ${rPip},${gPip},${bPip}`);
    const [rRim, gRim, bRim] = getRgbAt(fp3, 1920, 840, 450);
    assert.ok(
      rRim > 180 && gRim > 180 && bRim < 80,
      `expected yellow custom PNG moldura border outside PiP at t=3.2s, got ${rRim},${gRim},${bRim}`
    );

    // 2) Static fullscreen mainTransform with custom moldura PNG at t=1.5s (must NOT vanish after frame 0)
    await renderClipVideo({
      originalPath: rawMain,
      outClipPath: outMainBdr,
      assPath: path.join(workDir, 'none.ass'),
      startTime: 0,
      endTime: 2.5,
      srcWidth: 1920,
      srcHeight: 1080,
      hasAudio: false,
      aspectRatio: '16:9',
      cropOffsetX: 0.5,
      framingMode: 'center',
      subtitleEnabled: false,
      subtitlePosition: 'bottom',
      enhancements,
      mainTransform: {
        scale: 1,
        x: 0,
        y: 0,
        fitMode: 'cover',
        borderRadius: 0,
        borderImageRelativePath: relBorderPath,
        borderImageFilename: 'moldura.png',
        borderImageTransform: { x: 0, y: 0, width: 1, height: 1, opacity: 1 },
      },
      pipOverlayCacheDir: cacheDir,
      srcFps: 24,
    });

    const fm = await sampleFrameRgbAtTime(outMainBdr, 1.5, 1920, 1080);
    // Edge rim pixel (20, 540) must be yellow; center pixel (960, 540) must be blue main video!
    const [rmRim, gmRim, bmRim] = getRgbAt(fm, 1920, 20, 540);
    assert.ok(
      rmRim > 180 && gmRim > 180 && bmRim < 80,
      `expected yellow mainTransform PNG border at t=1.5s edge, got ${rmRim},${gmRim},${bmRim}`
    );
    const [rmCtr, gmCtr, bmCtr] = getRgbAt(fm, 1920, 960, 540);
    assert.ok(bmCtr > 150 && rmCtr < 80, `expected blue main center at t=1.5s, got ${rmCtr},${gmCtr},${bmCtr}`);
  } finally {
    storage.deleteFile(relBorderPath);
    await fs.promises.rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
});

