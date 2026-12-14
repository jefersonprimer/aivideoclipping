import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'util';
import {
  DEFAULT_DYNAMIC_LAYOUT_ANIMATION,
  applyEasing,
  buildSplitScreenBaseAndSpecs,
  evaluateDynamicAnimationState,
  evaluateDynamicLayoutFrame,
  sanitizeDynamicLayoutAnimationConfig,
} from '../../src/lib/dynamicLayoutAnimation.ts';
import {
  buildPipSwapPresetStates,
  buildPipVisibilityEnableExpr,
  evaluatePipSwapFrame,
  isPipVisibleAtTime,
  materializePipSwapCustomStates,
  resizeSwapBoxProportionally,
  resolvePipPlaybackTimeSec,
  sanitizePipVisibilityWindows,
} from '../../src/lib/pipSwapLayout.ts';
import { resolveIntervalCompositionWithSpecs } from '../../src/lib/smartLayoutGeometry.ts';
import {
  execFfmpegWithProgress,
  ExportCancelledError,
  isExportCancelledError,
  probeVideo,
  renderClipVideo,
} from '../ffmpeg.ts';
import { sanitizePipOverlayPatch } from '../pipOverlay.ts';
import { storage } from '../storage.ts';
import { applyTimelineMediaComposition } from '../timelineMedia.ts';
import type {
  Clip,
  DynamicLayoutAnimationConfig,
  PipOverlayConfig,
  SmartLayoutConfig,
  SplitScreenConfig,
  TimelineMediaOverlayItem,
  TranscriptSegment,
} from '../types.ts';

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

test('dynamicLayoutAnimation: defaults, easings, finite vs infinite loops, pulse mode, and multi-panel aspect integrity', () => {
  assert.equal(DEFAULT_DYNAMIC_LAYOUT_ANIMATION.transitionDurationSec, 1.5);
  assert.equal(DEFAULT_DYNAMIC_LAYOUT_ANIMATION.holdDurationSec, 2.0);
  assert.equal(DEFAULT_DYNAMIC_LAYOUT_ANIMATION.zoomIntensity, 0.15);
  assert.equal(DEFAULT_DYNAMIC_LAYOUT_ANIMATION.easing, 'ease-in-out');
  assert.equal(DEFAULT_DYNAMIC_LAYOUT_ANIMATION.loopInfinite, true);

  assert.equal(applyEasing(0, 'ease-in-out'), 0);
  assert.equal(applyEasing(1, 'ease-in-out'), 1);
  assert.ok(applyEasing(0.25, 'ease-in') < applyEasing(0.25, 'ease-out'));

  const baseCfg: SmartLayoutConfig = {
    enabled: true,
    autoDetected: true,
    preset: 'webcam_gameplay',
    targetAspectRatio: '9:16',
    camera: { x: 0.05, y: 0.1, width: 0.3, height: 0.45 },
    webcamRatio: 0.4,
    intervals: [
      {
        start: 0,
        end: 12,
        mode: 'webcam_gameplay',
        regions: {
          person1: { x: 0.05, y: 0.1, width: 0.3, height: 0.45, faceCx: 0.2, faceCy: 0.3, faceHeight: 0.2 },
          contentRegion: { x: 0.4, y: 0.05, width: 0.55, height: 0.9 },
        },
      },
    ],
  };

  const resolved = resolveIntervalCompositionWithSpecs({
    config: baseCfg,
    interval: baseCfg.intervals[0],
    srcWidth: 1920,
    srcHeight: 1080,
    roundToEven: false,
  });

  // 1. Alternating mode with content_first vs creator_first
  const altCfg: DynamicLayoutAnimationConfig = {
    ...DEFAULT_DYNAMIC_LAYOUT_ANIMATION,
    enabled: true,
    mode: 'alternating',
    transitionDurationSec: 1.0,
    holdDurationSec: 1.0,
    initialDirection: 'content_first',
    arrangement: 'split_swap',
    loopInfinite: false,
    repeatCount: 1,
  };

  const fHoldA = evaluateDynamicLayoutFrame({
    config: altCfg,
    baseFrame: resolved.frame,
    cellSpecs: resolved.cellSpecs,
    tSec: 0.4,
    durationSec: 12,
    srcWidth: 1920,
    srcHeight: 1080,
  });
  const fTrans = evaluateDynamicLayoutFrame({
    config: altCfg,
    baseFrame: resolved.frame,
    cellSpecs: resolved.cellSpecs,
    tSec: 1.5,
    durationSec: 12,
    srcWidth: 1920,
    srcHeight: 1080,
  });
  const fHoldB = evaluateDynamicLayoutFrame({
    config: altCfg,
    baseFrame: resolved.frame,
    cellSpecs: resolved.cellSpecs,
    tSec: 2.5,
    durationSec: 12,
    srcWidth: 1920,
    srcHeight: 1080,
  });
  // After 1 complete cycle (4s), finite loop holds cleanly at end state without further transitions
  const fAfterEnd = evaluateDynamicLayoutFrame({
    config: altCfg,
    baseFrame: resolved.frame,
    cellSpecs: resolved.cellSpecs,
    tSec: 10.0,
    durationSec: 12,
    srcWidth: 1920,
    srcHeight: 1080,
  });

  assert.equal(fHoldA.state.phase, 'hold');
  assert.equal(fHoldA.state.activeFocusIndex, 1);
  assert.equal(fTrans.state.phase, 'transition');
  assert.equal(fHoldB.state.phase, 'hold');
  assert.equal(fHoldB.state.activeFocusIndex, 0);
  assert.ok(fHoldA.cells[0].outH < fTrans.cells[0].outH && fTrans.cells[0].outH < fHoldB.cells[0].outH);
  assert.ok(fHoldA.cells[1].outH > fTrans.cells[1].outH && fTrans.cells[1].outH > fHoldB.cells[1].outH);
  assert.equal(fAfterEnd.state.phase, 'hold');

  // Aspect ratio preservation (cover crop aspect matches outW/outH)
  for (const fr of [fHoldA, fTrans, fHoldB]) {
    for (const c of fr.cells) {
      assert.ok(c.outX >= 0 && c.outY >= 0);
      assert.ok(c.outX + c.outW <= fr.canvasWidth + 0.5);
      assert.ok(c.outY + c.outH <= fr.canvasHeight + 0.5);
      const cellRatio = c.outW / c.outH;
      const cropRatio = c.crop.cropW / c.crop.cropH;
      assert.ok(Math.abs(cellRatio - cropRatio) / cellRatio < 0.03);
    }
  }

  // 2. Pulse mode keeps containers fixed and scales zoom smoothly; fixed override stays 1
  const pulseCfg: DynamicLayoutAnimationConfig = {
    ...DEFAULT_DYNAMIC_LAYOUT_ANIMATION,
    enabled: true,
    mode: 'pulse',
    zoomIntensity: 0.2,
    elements: { content: { enabled: false } },
  };
  const pStart = evaluateDynamicLayoutFrame({
    config: pulseCfg,
    baseFrame: resolved.frame,
    cellSpecs: resolved.cellSpecs,
    tSec: 0,
    durationSec: 10,
    srcWidth: 1920,
    srcHeight: 1080,
  });
  const pPeak = evaluateDynamicLayoutFrame({
    config: pulseCfg,
    baseFrame: resolved.frame,
    cellSpecs: resolved.cellSpecs,
    tSec: 1.75,
    durationSec: 10,
    srcWidth: 1920,
    srcHeight: 1080,
  });
  assert.equal(pStart.cells[0].outW, pPeak.cells[0].outW);
  assert.equal(pStart.cells[0].outH, pPeak.cells[0].outH);
  assert.ok(pPeak.cells[0].zoomMul > 1.15);
  assert.equal(pPeak.cells[1].zoomMul, 1);

  // 3. Smart mode with transcript cooldown + fallback when no speech data
  const noSpeechState = evaluateDynamicAnimationState({
    tSec: 1.0,
    durationSec: 10,
    config: { ...DEFAULT_DYNAMIC_LAYOUT_ANIMATION, enabled: true, mode: 'smart' },
    cellsCount: 2,
    cellIds: ['webcam', 'content'],
    transcriptSegments: [],
    intervals: [],
  });
  assert.equal(noSpeechState.usedSpeechFallback, true);
  assert.equal(noSpeechState.activeMode, 'alternating');

  const segments: TranscriptSegment[] = [
    { id: 's1', start: 0.1, end: 3.2, text: 'Criador falando agora', speaker: 'Host', words: [] },
    // Rapid tiny 0.4s silence shouldn't oscillate because minSwitchIntervalSec = 2.5s
    { id: 's2', start: 3.6, end: 5.0, text: 'Continua falando', speaker: 'Host', words: [] },
    { id: 's3', start: 8.5, end: 9.8, text: 'Outro momento', speaker: 'Host', words: [] },
  ];
  const smartStateStart = evaluateDynamicAnimationState({
    tSec: 0.5,
    durationSec: 10,
    config: { ...DEFAULT_DYNAMIC_LAYOUT_ANIMATION, enabled: true, mode: 'smart', minSwitchIntervalSec: 2.5 },
    cellsCount: 2,
    cellIds: ['webcam', 'content'],
    transcriptSegments: segments,
    intervals: baseCfg.intervals,
    clipStartSec: 0,
  });
  assert.equal(smartStateStart.usedSpeechFallback, false);
  assert.equal(smartStateStart.activeMode, 'smart');
  assert.equal(smartStateStart.activeFocusIndex, 0); // creator highlighted when speaking
  const smartStateContent = evaluateDynamicAnimationState({
    tSec: 7.5,
    durationSec: 10,
    config: { ...DEFAULT_DYNAMIC_LAYOUT_ANIMATION, enabled: true, mode: 'smart', minSwitchIntervalSec: 2.5 },
    cellsCount: 2,
    cellIds: ['webcam', 'content'],
    transcriptSegments: segments,
    intervals: baseCfg.intervals,
    clipStartSec: 0,
  });
  assert.equal(smartStateContent.activeFocusIndex, 1); // content highlighted during extended non-speech

  // Delayed speech starting at 1.2s (after silent intro) should switch cleanly on first speech
  const delayedSegs: TranscriptSegment[] = [
    { id: 'd1', start: 1.2, end: 4.5, text: 'Agora começou a falar', speaker: 'Host', words: [] },
  ];
  const delayedBefore = evaluateDynamicAnimationState({
    tSec: 0.4,
    durationSec: 6,
    config: { ...DEFAULT_DYNAMIC_LAYOUT_ANIMATION, enabled: true, mode: 'smart', minSwitchIntervalSec: 2.5 },
    cellsCount: 2,
    cellIds: ['webcam', 'content'],
    transcriptSegments: delayedSegs,
    intervals: baseCfg.intervals,
    clipStartSec: 0,
  });
  const delayedDuring = evaluateDynamicAnimationState({
    tSec: 2.0,
    durationSec: 6,
    config: { ...DEFAULT_DYNAMIC_LAYOUT_ANIMATION, enabled: true, mode: 'smart', minSwitchIntervalSec: 2.5 },
    cellsCount: 2,
    cellIds: ['webcam', 'content'],
    transcriptSegments: delayedSegs,
    intervals: baseCfg.intervals,
    clipStartSec: 0,
  });
  assert.equal(delayedBefore.activeFocusIndex, 1);
  assert.equal(delayedDuring.activeFocusIndex, 0);

  // 4. Sanitization clamps out-of-range fields cleanly and preserves custom element overrides
  const sanitized = sanitizeDynamicLayoutAnimationConfig({
    enabled: true,
    transitionDurationSec: 99,
    holdDurationSec: 0.01,
    zoomIntensity: 2.0,
    repeatCount: 100,
    borderRadius: 999,
    arrangement: 'floating_focus',
    cardGapPx: 120,
    minSwitchIntervalSec: 0.1,
    elements: {
      webcam: { stateBScale: 1.35, highlightShare: 0.72 },
    },
  });
  assert.equal(sanitized.transitionDurationSec, 5);
  assert.equal(sanitized.holdDurationSec, 0.2);
  assert.equal(sanitized.zoomIntensity, 0.45);
  assert.equal(sanitized.repeatCount, 30);
  assert.equal(sanitized.borderRadius, 48);
  assert.equal(sanitized.arrangement, 'floating_focus');
  assert.equal(sanitized.cardGapPx, 36);
  assert.equal(sanitized.minSwitchIntervalSec, 0.8);
  assert.equal(sanitized.elements?.webcam?.stateBScale, 1.35);
});

test('dynamicLayoutAnimation FFmpeg E2E: renders floating_focus rounded cards, 16:9 horizontal reaction, pulse, split_screen, and 4-speaker grid with 1:1 preview-to-export spatial parity', async () => {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'dyn-layout-e2e-'));

  try {
    // Source 1280x720 with distinct left (amber #F59E0B) creator cam and right (sky blue #38BDF8) content
    const srcPath = path.join(tmpDir, 'reaction_src.mp4');
    await runFfmpeg([
      '-y',
      '-f', 'lavfi', '-i', 'color=c=0x111827:s=1280x720:d=5:r=25',
      '-f', 'lavfi', '-i', 'sine=frequency=320:duration=5',
      '-vf', 'drawbox=x=0:y=20:w=560:h=680:color=0xf59e0b:t=fill,drawbox=x=600:y=20:w=680:h=680:color=0x38bdf8:t=fill',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest', srcPath,
    ]);

    // Case 1: 9:16 Vertical floating_focus + fitContain + rounded corners (borderRadius: 18)
    const dynFloatingCfg: DynamicLayoutAnimationConfig = {
      ...DEFAULT_DYNAMIC_LAYOUT_ANIMATION,
      enabled: true,
      mode: 'alternating',
      speed: 'normal',
      transitionDurationSec: 1.0,
      holdDurationSec: 1.0,
      easing: 'ease-in-out',
      initialDirection: 'content_first',
      arrangement: 'floating_focus',
      borderRadius: 18,
      cardGapPx: 16,
      stateACreatorShare: 0.3,
      stateBCreatorShare: 0.65,
    };

    const smartVertical: SmartLayoutConfig = {
      enabled: true,
      autoDetected: true,
      preset: 'speaker_content',
      targetAspectRatio: '9:16',
      camera: { x: 0.02, y: 0.06, width: 0.4, height: 0.86 },
      webcamRatio: 0.4,
      speakerTopRatio: 0.4,
      intervals: [
        {
          start: 0,
          end: 5,
          mode: 'speaker_content',
          contentFitContain: true,
          regions: {
            person1: { x: 0.02, y: 0.06, width: 0.4, height: 0.86, faceCx: 0.21, faceCy: 0.48, faceHeight: 0.28 },
            contentRegion: { x: 0.49, y: 0.06, width: 0.49, height: 0.88 },
          },
        },
      ],
      dynamicAnimation: dynFloatingCfg,
    };

    const outVertical = path.join(tmpDir, 'vertical_floating.mp4');
    await renderClipVideo({
      originalPath: srcPath,
      outClipPath: outVertical,
      startTime: 0,
      endTime: 5,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '9:16',
      framingMode: 'smart_layout',
      cropOffsetX: 0.5,
      smartLayout: smartVertical,
      subtitleEnabled: false,
    });

    const probeV = await probeVideo(outVertical);
    assert.equal(probeV.width, 1080);
    assert.equal(probeV.height, 1920);
    assert.equal(probeV.hasAudio, true);
    assert.ok(Math.abs(probeV.durationSec - 5) < 0.35);

    // Preview-to-Export 1:1 Spatial Parity Check at State A (t=0.4s) & State B (t=2.5s)
    const resolvedV = resolveIntervalCompositionWithSpecs({
      config: smartVertical,
      interval: smartVertical.intervals[0],
      srcWidth: 1280,
      srcHeight: 720,
      roundToEven: true,
    });
    const predA = evaluateDynamicLayoutFrame({
      config: dynFloatingCfg,
      baseFrame: resolvedV.frame,
      cellSpecs: resolvedV.cellSpecs,
      tSec: 0.4,
      durationSec: 5,
      srcWidth: 1280,
      srcHeight: 720,
      roundToEven: true,
    });
    const predB = evaluateDynamicLayoutFrame({
      config: dynFloatingCfg,
      baseFrame: resolvedV.frame,
      cellSpecs: resolvedV.cellSpecs,
      tSec: 2.5,
      durationSec: 5,
      srcWidth: 1280,
      srcHeight: 720,
      roundToEven: true,
    });

    const rgbA = await sampleFrameRgbAtTime(outVertical, 0.4, 1080, 1920);
    const rgbB = await sampleFrameRgbAtTime(outVertical, 2.5, 1080, 1920);

    // At State A: creator cell center should be warm amber (R > B + 60), outer rounded corner should be dark #09090B
    const creatorCenterA = getRgbAt(
      rgbA,
      1080,
      predA.cells[0].outX + predA.cells[0].outW / 2,
      predA.cells[0].outY + predA.cells[0].outH / 2
    );
    assert.ok(creatorCenterA[0] > creatorCenterA[2] + 60, `Expected amber creator in State A, got RGB=${creatorCenterA}`);
    const outerCornerA = getRgbAt(rgbA, 1080, predA.cells[0].outX + 1, predA.cells[0].outY + 1);
    assert.ok(outerCornerA[0] < 30 && outerCornerA[1] < 30 && outerCornerA[2] < 30, `Expected rounded dark corner in State A, got RGB=${outerCornerA}`);

    // At State B: creator expanded lower down (at y = predB.cells[0].outY + predB.cells[0].outH * 0.8) must STILL be amber (whereas at State A that y was in the gap/content region!)
    const testY = predB.cells[0].outY + predB.cells[0].outH * 0.8;
    assert.ok(testY > predA.cells[0].outY + predA.cells[0].outH + 40);
    const expandedCreatorB = getRgbAt(rgbB, 1080, 540, testY);
    assert.ok(expandedCreatorB[0] > expandedCreatorB[2] + 60, `Expected expanded amber creator in State B at y=${testY}, got RGB=${expandedCreatorB}`);

    // Case 2: 16:9 Horizontal Reaction Cards (left/right swapping widths)
    const smartHoriz: SmartLayoutConfig = {
      ...smartVertical,
      targetAspectRatio: '16:9',
      intervals: [
        {
          ...smartVertical.intervals[0],
          contentFitContain: false,
        },
      ],
    };
    const outHoriz = path.join(tmpDir, 'horiz_floating.mp4');
    await renderClipVideo({
      originalPath: srcPath,
      outClipPath: outHoriz,
      startTime: 0,
      endTime: 5,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '16:9',
      framingMode: 'smart_layout',
      cropOffsetX: 0.5,
      smartLayout: smartHoriz,
      subtitleEnabled: false,
    });
    const probeH = await probeVideo(outHoriz);
    assert.equal(probeH.width, 1920);
    assert.equal(probeH.height, 1080);

    // Mid-screen X=960 is inside right Content (sky-blue) in State A, and inside expanded left Creator (amber) in State B!
    const rgbHA = await sampleFrameRgbAtTime(outHoriz, 0.4, 1920, 1080);
    const rgbHB = await sampleFrameRgbAtTime(outHoriz, 2.5, 1920, 1080);
    const midA = getRgbAt(rgbHA, 1920, 960, 540);
    const midB = getRgbAt(rgbHB, 1920, 960, 540);
    assert.ok(midA[2] > midA[0] + 40, `Expected sky-blue content at center in 16:9 State A, got RGB=${midA}`);
    assert.ok(midB[0] > midB[2] + 40, `Expected amber creator at center in 16:9 State B, got RGB=${midB}`);

    // Case 3: Split Screen mode with Dynamic Layout Animation enabled
    const splitCfg: SplitScreenConfig = {
      top: { offsetX: 0, offsetY: 0, zoom: 1, keyframes: [{ t: 0, x: 0.18, y: 0.45, faceHeight: 0.28 }] },
      bottom: { offsetX: 0, offsetY: 0, zoom: 1, keyframes: [{ t: 0, x: 0.68, y: 0.45, faceHeight: 0.28 }] },
      swapPositions: false,
      autoDetected: true,
      dynamicAnimation: {
        ...DEFAULT_DYNAMIC_LAYOUT_ANIMATION,
        enabled: true,
        mode: 'pulse',
        zoomIntensity: 0.18,
      },
    };
    const outSplit = path.join(tmpDir, 'split_pulse.mp4');
    await renderClipVideo({
      originalPath: srcPath,
      outClipPath: outSplit,
      startTime: 0,
      endTime: 4,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '9:16',
      framingMode: 'split_screen',
      cropOffsetX: 0.5,
      splitScreen: splitCfg,
      subtitleEnabled: false,
    });
    const probeS = await probeVideo(outSplit);
    assert.equal(probeS.width, 1080);
    assert.equal(probeS.height, 1920);
    assert.ok(Math.abs(probeS.durationSec - 4) < 0.35);

    // Case 4: 4-Speaker 2x2 grid with Smart Animation + Transcript
    const smartFour: SmartLayoutConfig = {
      enabled: true,
      autoDetected: true,
      preset: 'four_speakers',
      targetAspectRatio: '9:16',
      camera: { x: 0.05, y: 0.05, width: 0.4, height: 0.4 },
      intervals: [
        {
          start: 0,
          end: 4,
          mode: 'four_speakers',
          regions: {
            person1: { x: 0.05, y: 0.05, width: 0.4, height: 0.4, faceCx: 0.25, faceCy: 0.25, faceHeight: 0.2 },
            person2: { x: 0.55, y: 0.05, width: 0.4, height: 0.4, faceCx: 0.75, faceCy: 0.25, faceHeight: 0.2 },
            person3: { x: 0.05, y: 0.55, width: 0.4, height: 0.4, faceCx: 0.25, faceCy: 0.75, faceHeight: 0.2 },
            person4: { x: 0.55, y: 0.55, width: 0.4, height: 0.4, faceCx: 0.75, faceCy: 0.75, faceHeight: 0.2 },
          },
        },
      ],
      dynamicAnimation: {
        ...DEFAULT_DYNAMIC_LAYOUT_ANIMATION,
        enabled: true,
        mode: 'smart',
        transitionDurationSec: 0.8,
        minSwitchIntervalSec: 1.5,
        borderRadius: 12,
        cardGapPx: 10,
      },
    };
    const outFour = path.join(tmpDir, 'four_smart.mp4');
    await renderClipVideo({
      originalPath: srcPath,
      outClipPath: outFour,
      startTime: 0,
      endTime: 4,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '9:16',
      framingMode: 'smart_layout',
      cropOffsetX: 0.5,
      smartLayout: smartFour,
      subtitleEnabled: false,
      transcriptSegments: [
        { id: 'f1', start: 0.1, end: 1.8, text: 'Falante um', speaker: 'S1', words: [] },
        { id: 'f2', start: 2.0, end: 3.8, text: 'Falante dois', speaker: 'S2', words: [] },
      ],
    });
    const probeF = await probeVideo(outFour);
    assert.equal(probeF.width, 1080);
    assert.equal(probeF.height, 1920);
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
});

test('pipOverlay swap_focus: alternates PiP (webcam) and Main video big <-> small on 5s/10s loop in preview math and FFmpeg export (floating_cards & pip_corner)', async () => {
  const pipCfg: PipOverlayConfig = {
    enabled: true,
    videoRelativePath: 'pip_assets/proj/webcam.mp4',
    srcWidth: 1280,
    srcHeight: 720,
    x: 0.6,
    y: 0.06,
    width: 0.34,
    aspectRatio: '9:16',
    borderRadius: 18,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    opacity: 1,
    loopVideo: true,
    muted: true,
    volume: 0.8,
    animationEnabled: true,
    animationMode: 'swap_focus',
    cycleDurationSec: 10,
    topY: 0.06,
    bottomY: 0.68,
    swapIntervalSec: 5,
    swapTransitionSec: 1.0,
    swapStyle: 'floating_cards',
    swapInitialFocus: 'pip_first',
    swapBigShare: 0.68,
    swapEasing: 'ease-in-out',
  };

  // Unit timing checks on 5s loop
  const fStart = evaluatePipSwapFrame({
    pip: pipCfg,
    outW: 1080,
    outH: 1920,
    mainSrcW: 1920,
    mainSrcH: 1080,
    pipSrcW: 1280,
    pipSrcH: 720,
    tSec: 1.0,
    durationSec: 20,
  });
  const fMidSwap = evaluatePipSwapFrame({
    pip: pipCfg,
    outW: 1080,
    outH: 1920,
    mainSrcW: 1920,
    mainSrcH: 1080,
    pipSrcW: 1280,
    pipSrcH: 720,
    tSec: 5.5,
    durationSec: 20,
  });
  const fSwapped = evaluatePipSwapFrame({
    pip: pipCfg,
    outW: 1080,
    outH: 1920,
    mainSrcW: 1920,
    mainSrcH: 1080,
    pipSrcW: 1280,
    pipSrcH: 720,
    tSec: 7.5,
    durationSec: 20,
  });
  const fLoopedBack = evaluatePipSwapFrame({
    pip: pipCfg,
    outW: 1080,
    outH: 1920,
    mainSrcW: 1920,
    mainSrcH: 1080,
    pipSrcW: 1280,
    pipSrcH: 720,
    tSec: 13.0,
    durationSec: 20,
  });

  assert.equal(fStart.pip.isBig, true);
  assert.equal(fStart.main.isBig, false);
  assert.ok(fStart.pip.outH > fStart.main.outH * 1.8);
  assert.ok(fMidSwap.pip.outH < fStart.pip.outH && fMidSwap.main.outH > fStart.main.outH);
  assert.equal(fSwapped.pip.isBig, false);
  assert.equal(fSwapped.main.isBig, true);
  assert.ok(fSwapped.main.outH > fSwapped.pip.outH * 1.8);
  assert.equal(fLoopedBack.pip.isBig, true);

  // Real FFmpeg E2E with 2 distinct videos (Main = sky-blue, PiP/Webcam = amber)
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'pip-swap-e2e-'));
  try {
    const mainPath = path.join(tmpDir, 'main_blue.mp4');
    const pipPath = path.join(tmpDir, 'pip_amber.mp4');

    await runFfmpeg([
      '-y',
      '-f', 'lavfi', '-i', 'color=c=0x38bdf8:s=1280x720:d=5:r=25',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=5',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest', mainPath,
    ]);
    await runFfmpeg([
      '-y',
      '-f', 'lavfi', '-i', 'color=c=0xf59e0b:s=1280x720:d=5:r=25',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      pipPath,
    ]);

    const shortSwapCfg: PipOverlayConfig = {
      ...pipCfg,
      videoRelativePath: pipPath,
      swapIntervalSec: 1.8,
      swapTransitionSec: 0.6,
    };

    // Case A: floating_cards (2s hold -> 0.6s swap -> 2s hold)
    const outCards = path.join(tmpDir, 'pip_swap_cards.mp4');
    await renderClipVideo({
      originalPath: mainPath,
      outClipPath: outCards,
      startTime: 0,
      endTime: 4.5,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '9:16',
      framingMode: 'center',
      cropOffsetX: 0.5,
      subtitleEnabled: false,
      pipOverlay: shortSwapCfg,
      pipVideoPath: pipPath,
      pipSrcWidth: 1280,
      pipSrcHeight: 720,
      pipHasAudio: false,
      pipOverlayCacheDir: path.join(tmpDir, 'cache'),
    });
    const probeC = await probeVideo(outCards);
    assert.equal(probeC.width, 1080);
    assert.equal(probeC.height, 1920);

    // At t=0.5s: PiP (amber) is top big card (covers y=960 -> midpoint is inside PiP!)
    // At t=3.2s: Main (sky-blue) expanded from bottom (covers y=960 -> midpoint is inside Main!)
    const rgbC_A = await sampleFrameRgbAtTime(outCards, 0.5, 1080, 1920);
    const rgbC_B = await sampleFrameRgbAtTime(outCards, 3.2, 1080, 1920);
    const midC_A = getRgbAt(rgbC_A, 1080, 540, 960);
    const midC_B = getRgbAt(rgbC_B, 1080, 540, 960);
    assert.ok(midC_A[0] > midC_A[2] + 60, `Expected amber PiP at y=960 in State A, got RGB=${midC_A}`);
    assert.ok(midC_B[2] > midC_B[0] + 60, `Expected sky-blue Main at y=960 in State B, got RGB=${midC_B}`);

    // Case B: pip_corner (fullscreen <-> corner PiP swap)
    const outCorner = path.join(tmpDir, 'pip_swap_corner.mp4');
    await renderClipVideo({
      originalPath: mainPath,
      outClipPath: outCorner,
      startTime: 0,
      endTime: 4.5,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '9:16',
      framingMode: 'center',
      cropOffsetX: 0.5,
      subtitleEnabled: false,
      pipOverlay: {
        ...shortSwapCfg,
        swapStyle: 'pip_corner',
      },
      pipVideoPath: pipPath,
      pipSrcWidth: 1280,
      pipSrcHeight: 720,
      pipHasAudio: false,
      pipOverlayCacheDir: path.join(tmpDir, 'cache'),
    });
    const probeP = await probeVideo(outCorner);
    assert.equal(probeP.width, 1080);
    assert.equal(probeP.height, 1920);

    // At t=0.5s: PiP (amber) is fullscreen, Main (blue) is corner (top-right). Bottom-left (100, 1750) is amber!
    // At t=3.2s: Main (blue) is fullscreen, PiP (amber) is corner (top-right). Bottom-left (100, 1750) is blue!
    const rgbP_A = await sampleFrameRgbAtTime(outCorner, 0.5, 1080, 1920);
    const rgbP_B = await sampleFrameRgbAtTime(outCorner, 3.2, 1080, 1920);
    const cornerFullA = getRgbAt(rgbP_A, 1080, 100, 1750);
    const cornerSmallA = getRgbAt(rgbP_A, 1080, 820, 260);
    const cornerFullB = getRgbAt(rgbP_B, 1080, 100, 1750);
    const cornerSmallB = getRgbAt(rgbP_B, 1080, 820, 260);
    assert.ok(cornerFullA[0] > cornerFullA[2] + 60, `Expected amber fullscreen in State A, got RGB=${cornerFullA}`);
    assert.ok(cornerSmallA[2] > cornerSmallA[0] + 60, `Expected blue corner window in State A, got RGB=${cornerSmallA}`);
    assert.ok(cornerFullB[2] > cornerFullB[0] + 60, `Expected blue fullscreen in State B, got RGB=${cornerFullB}`);
    assert.ok(cornerSmallB[0] > cornerSmallB[2] + 60, `Expected amber corner window in State B, got RGB=${cornerSmallB}`);
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
});

test('pipOverlay custom swap_focus: independent Estado A & B sizing (1:1 webcam + 16:9 video) and overlapping z-order parity in FFmpeg export', async () => {
  const customCfg: PipOverlayConfig = {
    enabled: true,
    videoRelativePath: 'pip_assets/proj/webcam.mp4',
    srcWidth: 1280,
    srcHeight: 720,
    x: 0.05,
    y: 0.1,
    width: 0.34,
    aspectRatio: '1:1',
    borderRadius: 16,
    borderWidth: 0,
    borderColor: '#FFFFFF',
    opacity: 1,
    loopVideo: true,
    muted: true,
    volume: 0.8,
    animationEnabled: true,
    animationMode: 'swap_focus',
    cycleDurationSec: 10,
    topY: 0.06,
    bottomY: 0.68,
    swapIntervalSec: 1.8,
    swapTransitionSec: 0.6,
    swapStyle: 'custom',
    swapInitialFocus: 'pip_first',
    swapBigShare: 0.68,
    swapEasing: 'ease-in-out',
    // On 1920x1080 (16:9):
    // Estado A: PiP (amber) 1:1 on left, Main (blue) 16:9 on right, PiP in front (zIndex 2 vs 1)
    swapStateA: {
      pip: { x: 0.04, y: 0.15, width: 0.394, height: 0.7, aspectRatio: '1:1', borderRadius: 16, zIndex: 2 },
      main: { x: 0.46, y: 0.25, width: 0.5, height: 0.5, aspectRatio: '16:9', borderRadius: 12, zIndex: 1 },
    },
    // Estado B: Main (blue) big overlapping center-left IN FRONT (zIndex 2), PiP (amber) 1:1 corner overlap on right (zIndex 1)
    swapStateB: {
      pip: { x: 0.65, y: 0.2, width: 0.3, height: 0.533, aspectRatio: '1:1', borderRadius: 16, zIndex: 1 },
      main: { x: 0.06, y: 0.1, width: 0.72, height: 0.72, aspectRatio: '16:9', borderRadius: 12, zIndex: 2 },
    },
  };

  // Unit check: State A vs State B aspect ratios & zIndex swap
  const evalA = evaluatePipSwapFrame({
    pip: customCfg,
    outW: 1920,
    outH: 1080,
    mainSrcW: 1280,
    mainSrcH: 720,
    pipSrcW: 1280,
    pipSrcH: 720,
    tSec: 0.4,
    durationSec: 4.5,
  });
  const evalB = evaluatePipSwapFrame({
    pip: customCfg,
    outW: 1920,
    outH: 1080,
    mainSrcW: 1280,
    mainSrcH: 720,
    pipSrcW: 1280,
    pipSrcH: 720,
    tSec: 3.1,
    durationSec: 4.5,
  });

  // Webcam 1:1 box in pixels (~756x756), Main 16:9 box (~960x540)
  assert.ok(Math.abs(evalA.pip.outW / evalA.pip.outH - 1) < 0.02);
  assert.ok(Math.abs(evalA.main.outW / evalA.main.outH - 16 / 9) < 0.02);
  assert.equal(evalA.pip.zIndex, 2);
  assert.equal(evalA.main.zIndex, 1);
  assert.equal(evalB.main.zIndex, 2);
  assert.equal(evalB.pip.zIndex, 1);

  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'pip-custom-e2e-'));
  try {
    const mainPath = path.join(tmpDir, 'main_blue.mp4');
    const pipPath = path.join(tmpDir, 'pip_amber.mp4');
    await runFfmpeg([
      '-y',
      '-f', 'lavfi', '-i', 'color=c=0x38bdf8:s=1280x720:d=4.5:r=25',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4.5',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest', mainPath,
    ]);
    await runFfmpeg([
      '-y',
      '-f', 'lavfi', '-i', 'color=c=0xf59e0b:s=1280x720:d=4.5:r=25',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      pipPath,
    ]);

    const outCustom = path.join(tmpDir, 'pip_custom.mp4');
    await renderClipVideo({
      originalPath: mainPath,
      outClipPath: outCustom,
      startTime: 0,
      endTime: 4.5,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '16:9',
      framingMode: 'center',
      cropOffsetX: 0.5,
      subtitleEnabled: false,
      pipOverlay: { ...customCfg, videoRelativePath: pipPath },
      pipVideoPath: pipPath,
      pipSrcWidth: 1280,
      pipSrcHeight: 720,
      pipHasAudio: false,
      pipOverlayCacheDir: path.join(tmpDir, 'cache'),
    });
    const probeCustom = await probeVideo(outCustom);
    assert.equal(probeCustom.width, 1920);
    assert.equal(probeCustom.height, 1080);

    // State A (t=0.5s):
    // - Top dark margin (960, 40) stays #09090B canvas backdrop (not stretched full height!)
    // - Left PiP (420, 540) is amber
    // - Right Main (1400, 540) is blue
    const rgbA = await sampleFrameRgbAtTime(outCustom, 0.5, 1920, 1080);
    const marginTopA = getRgbAt(rgbA, 1920, 960, 40);
    const leftPipA = getRgbAt(rgbA, 1920, 420, 540);
    const rightMainA = getRgbAt(rgbA, 1920, 1400, 540);
    assert.ok(marginTopA[0] < 30 && marginTopA[1] < 30 && marginTopA[2] < 30, `Expected dark backdrop in top margin, got RGB=${marginTopA}`);
    assert.ok(leftPipA[0] > leftPipA[2] + 60, `Expected amber PiP left in State A, got RGB=${leftPipA}`);
    assert.ok(rightMainA[2] > rightMainA[0] + 60, `Expected blue Main right in State A, got RGB=${rightMainA}`);

    // State B (t=3.2s):
    // - Overlap region x=0.70 (1344, 540): BOTH Main (0.06..0.78) and PiP (0.65..0.95) cover this pixel,
    //   and Main has zIndex 2 > PiP zIndex 1 -> MUST be blue Main on top!
    // - Far-right PiP non-overlapped region x=0.88 (1690, 540): MUST be amber PiP!
    const rgbB = await sampleFrameRgbAtTime(outCustom, 3.2, 1920, 1080);
    const overlapB = getRgbAt(rgbB, 1920, 1344, 540);
    const rightPipB = getRgbAt(rgbB, 1920, 1690, 540);
    assert.ok(overlapB[2] > overlapB[0] + 60, `Expected blue Main on top in overlap at State B, got RGB=${overlapB}`);
    assert.ok(rightPipB[0] > rightPipB[2] + 60, `Expected amber PiP exposed on right in State B, got RGB=${rightPipB}`);
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
});

test('pipOverlay custom swap helpers: materializePipSwapCustomStates, proportional resize, and webcam_1x1_react_above preset', () => {
  const floatingPip: PipOverlayConfig = {
    enabled: true,
    videoRelativePath: 'pip_assets/proj/webcam.mp4',
    srcWidth: 1280,
    srcHeight: 720,
    x: 0.6,
    y: 0.06,
    width: 0.34,
    aspectRatio: '16:9',
    borderRadius: 16,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    opacity: 1,
    loopVideo: true,
    muted: true,
    volume: 0.8,
    animationEnabled: true,
    animationMode: 'swap_focus',
    cycleDurationSec: 10,
    topY: 0.06,
    bottomY: 0.68,
    swapIntervalSec: 5,
    swapTransitionSec: 0.85,
    swapStyle: 'floating_cards',
    swapInitialFocus: 'pip_first',
    swapBigShare: 0.68,
    swapEasing: 'ease-in-out',
  };

  // Materializing floating_cards produces matching geometry to evaluatePipSwapFrame
  const mat = materializePipSwapCustomStates({
    pip: floatingPip,
    outW: 1080,
    outH: 1920,
    mainSrcW: 1920,
    mainSrcH: 1080,
    pipSrcW: 1280,
    pipSrcH: 720,
    durationSec: 20,
  });
  const evalFloatingA = evaluatePipSwapFrame({
    pip: floatingPip,
    outW: 1080,
    outH: 1920,
    mainSrcW: 1920,
    mainSrcH: 1080,
    pipSrcW: 1280,
    pipSrcH: 720,
    tSec: 0,
    durationSec: 20,
  });
  assert.ok(Math.abs(mat.stateA.pip.height - evalFloatingA.pip.outH / 1920) < 0.01);
  assert.ok(Math.abs(mat.stateA.main.height - evalFloatingA.main.outH / 1920) < 0.01);
  assert.ok(mat.stateB.main.height > mat.stateB.pip.height);

  // Proportional resize maintains locked 1:1 aspect ratio on 1080x1920 canvas
  const preset = buildPipSwapPresetStates({
    presetId: 'webcam_1x1_react_above',
    outW: 1080,
    outH: 1920,
    mainSrcW: 1280,
    mainSrcH: 720,
    pipSrcW: 1280,
    pipSrcH: 720,
    borderRadius: 16,
  });
  assert.equal(preset.stateA.main.aspectRatio, '1:1');
  assert.equal(preset.stateA.pip.aspectRatio, '16:9');
  assert.ok(preset.stateA.pip.y < preset.stateA.main.y); // react positioned above webcam
  assert.ok((preset.stateA.pip.zIndex ?? 0) > (preset.stateA.main.zIndex ?? 0)); // react on top in state A

  const shrunkMain = resizeSwapBoxProportionally({
    box: preset.stateA.main,
    nextWidth: 0.5,
    canvasWidth: 1080,
    canvasHeight: 1920,
    srcWidth: 1280,
    srcHeight: 720,
  });
  const shrunkRatio = (shrunkMain.width * 1080) / (shrunkMain.height * 1920);
  assert.ok(Math.abs(shrunkRatio - 1) < 0.03, `Expected 1:1 ratio after resize, got ${shrunkRatio}`);
});

test('ffmpeg swap_focus renders optional mainBackground color and image with transparent rounded corners', async () => {
  const customBgPip: PipOverlayConfig = {
    enabled: true,
    videoRelativePath: 'pip.mp4',
    srcWidth: 1280,
    srcHeight: 720,
    x: 0.62,
    y: 0.06,
    width: 0.34,
    aspectRatio: '16:9',
    borderRadius: 28,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    opacity: 1,
    loopVideo: true,
    muted: true,
    volume: 0.8,
    animationEnabled: true,
    animationMode: 'swap_focus',
    cycleDurationSec: 10,
    topY: 0.06,
    bottomY: 0.68,
    swapIntervalSec: 1.5,
    swapTransitionSec: 0.5,
    swapStyle: 'custom',
    swapInitialFocus: 'pip_first',
    swapBigShare: 0.68,
    swapEasing: 'linear',
    swapStateA: {
      main: { x: 0.55, y: 0.25, width: 0.36, height: 0.36, aspectRatio: '1:1', zIndex: 1, borderRadius: 28 },
      pip: { x: 0.08, y: 0.15, width: 0.42, height: 0.42, aspectRatio: '16:9', zIndex: 2, borderRadius: 28 },
    },
    swapStateB: {
      main: { x: 0.08, y: 0.20, width: 0.50, height: 0.50, aspectRatio: '16:9', zIndex: 2, borderRadius: 28 },
      pip: { x: 0.50, y: 0.28, width: 0.40, height: 0.40, aspectRatio: '1:1', zIndex: 1, borderRadius: 28 },
    },
  };

  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'pip-swap-bg-e2e-'));
  const relBgImg = `media_library/test_swap_bg_${Date.now()}.png`;
  try {
    const mainPath = path.join(tmpDir, 'main_blue.mp4');
    const pipPath = path.join(tmpDir, 'pip_amber.mp4');
    const tmpBgImg = path.join(tmpDir, 'bg_green.png');
    await runFfmpeg([
      '-y',
      '-f', 'lavfi', '-i', 'color=c=0x2563EB:s=640x360:d=3.0:r=25',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3.0',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest', mainPath,
    ]);
    await runFfmpeg([
      '-y',
      '-f', 'lavfi', '-i', 'color=c=0xF59E0B:s=640x360:d=3.0:r=25',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      pipPath,
    ]);
    await runFfmpeg([
      '-y',
      '-f', 'lavfi', '-i', 'color=c=0x10B981:s=640x360:d=1',
      '-frames:v', '1',
      tmpBgImg,
    ]);
    await storage.saveBuffer(relBgImg, await fs.promises.readFile(tmpBgImg));

    // 1) Custom solid color background (#EF4444 red)
    const outColorPath = path.join(tmpDir, 'swap_bg_color.mp4');
    await renderClipVideo({
      originalPath: mainPath,
      outClipPath: outColorPath,
      startTime: 0,
      endTime: 3.0,
      srcWidth: 640,
      srcHeight: 360,
      hasAudio: true,
      aspectRatio: '16:9',
      framingMode: 'center',
      cropOffsetX: 0.5,
      subtitleEnabled: false,
      mainBackground: { type: 'color', color: '#EF4444' },
      pipOverlay: { ...customBgPip, videoRelativePath: pipPath },
      pipVideoPath: pipPath,
      pipSrcWidth: 640,
      pipSrcHeight: 360,
      pipHasAudio: false,
      pipOverlayCacheDir: path.join(tmpDir, 'cache_color'),
    });

    const evalA = evaluatePipSwapFrame({
      pip: customBgPip,
      outW: 1920,
      outH: 1080,
      mainSrcW: 640,
      mainSrcH: 360,
      pipSrcW: 640,
      pipSrcH: 360,
      tSec: 0.4,
      durationSec: 3.0,
      roundToEven: true,
    });
    const rgbColor = await sampleFrameRgbAtTime(outColorPath, 0.4, 1920, 1080);
    const marginPx = getRgbAt(rgbColor, 1920, 40, 40);
    const cornerCutoutPx = getRgbAt(rgbColor, 1920, evalA.main.outX + 1, evalA.main.outY + 1);
    const mainCenterPx = getRgbAt(
      rgbColor,
      1920,
      Math.round(evalA.main.outX + evalA.main.outW / 2),
      Math.round(evalA.main.outY + evalA.main.outH / 2)
    );
    const pipCenterPx = getRgbAt(
      rgbColor,
      1920,
      Math.round(evalA.pip.outX + evalA.pip.outW / 2),
      Math.round(evalA.pip.outY + evalA.pip.outH / 2)
    );

    assert.ok(marginPx[0] > 180 && marginPx[1] < 100 && marginPx[2] < 100, `Expected red scene bg in margin, got RGB=${marginPx}`);
    assert.ok(cornerCutoutPx[0] > 180 && cornerCutoutPx[1] < 100, `Expected red bg at transparent rounded corner cutout (not #09090B spandrel), got RGB=${cornerCutoutPx}`);
    assert.ok(mainCenterPx[2] > mainCenterPx[0] + 80, `Expected blue Main center, got RGB=${mainCenterPx}`);
    assert.ok(pipCenterPx[0] > pipCenterPx[2] + 80, `Expected amber PiP center, got RGB=${pipCenterPx}`);

    // 2) Custom image background (emerald green #10B981)
    const outImgPath = path.join(tmpDir, 'swap_bg_image.mp4');
    await renderClipVideo({
      originalPath: mainPath,
      outClipPath: outImgPath,
      startTime: 0,
      endTime: 3.0,
      srcWidth: 640,
      srcHeight: 360,
      hasAudio: true,
      aspectRatio: '16:9',
      framingMode: 'center',
      cropOffsetX: 0.5,
      subtitleEnabled: false,
      mainBackground: { type: 'image', imageRelativePath: relBgImg, fitMode: 'cover', blur: 0 },
      pipOverlay: { ...customBgPip, videoRelativePath: pipPath },
      pipVideoPath: pipPath,
      pipSrcWidth: 640,
      pipSrcHeight: 360,
      pipHasAudio: false,
      pipOverlayCacheDir: path.join(tmpDir, 'cache_img'),
    });

    const rgbImg = await sampleFrameRgbAtTime(outImgPath, 0.4, 1920, 1080);
    const imgMarginPx = getRgbAt(rgbImg, 1920, 40, 40);
    const imgCornerPx = getRgbAt(rgbImg, 1920, evalA.pip.outX + 1, evalA.pip.outY + 1);
    assert.ok(imgMarginPx[1] > imgMarginPx[0] + 60, `Expected green image bg in margin, got RGB=${imgMarginPx}`);
    assert.ok(imgCornerPx[1] > imgCornerPx[0] + 60, `Expected green image bg at PiP rounded corner cutout, got RGB=${imgCornerPx}`);
  } finally {
    storage.deleteFile(relBgImg);
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
});

test('execFfmpegWithProgress and renderClipVideo emit live progress ratios without stalling', async () => {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ffmpeg-progress-test-'));
  try {
    const outTestMp4 = path.join(tmpDir, 'prog.mp4');
    const directRatios: number[] = [];
    await execFfmpegWithProgress(
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'color=c=#1D4ED8:s=320x180:r=25:d=3',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-pix_fmt',
        'yuv420p',
        outTestMp4,
      ],
      {
        durationSec: 3,
        onProgress: (ratio) => directRatios.push(ratio),
      }
    );
    assert.ok(fs.existsSync(outTestMp4));
    assert.ok(directRatios.length >= 1, `Expected at least 1 progress callback, got ${directRatios.length}`);
    assert.equal(directRatios[directRatios.length - 1], 1);
    for (let i = 1; i < directRatios.length; i++) {
      assert.ok(directRatios[i] >= directRatios[i - 1], 'Progress ratios should be non-decreasing');
    }

    const srcMain = path.join(tmpDir, 'main.mp4');
    const srcPip = path.join(tmpDir, 'pip.mp4');
    await runFfmpeg([
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=#2563EB:s=640x360:r=25:d=3',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      srcMain,
    ]);
    await runFfmpeg([
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=#F59E0B:s=640x360:r=25:d=3',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      srcPip,
    ]);

    const outSwap = path.join(tmpDir, 'swap_prog.mp4');
    const clipRatios: number[] = [];
    await renderClipVideo({
      originalPath: srcMain,
      outClipPath: outSwap,
      startTime: 0,
      endTime: 3,
      srcWidth: 640,
      srcHeight: 360,
      hasAudio: false,
      aspectRatio: '16:9',
      framingMode: 'center',
      cropOffsetX: 0.5,
      subtitleEnabled: false,
      mainBackground: { type: 'color', color: '#111827' },
      pipOverlay: {
        enabled: true,
        x: 0.65,
        y: 0.6,
        width: 0.25,
        aspectRatio: '16:9',
        borderRadius: 12,
        borderWidth: 2,
        borderColor: '#FFFFFF',
        opacity: 1,
        loopVideo: true,
        muted: true,
        volume: 0.8,
        animationEnabled: true,
        animationMode: 'swap_focus',
        swapStyle: 'floating_cards',
        cycleDurationSec: 4,
        swapTransitionSec: 0.6,
        topY: 0.08,
        bottomY: 0.6,
        videoRelativePath: srcPip,
      },
      pipVideoPath: srcPip,
      pipSrcWidth: 640,
      pipSrcHeight: 360,
      pipHasAudio: false,
      pipOverlayCacheDir: path.join(tmpDir, 'cache'),
      onProgress: (ratio) => clipRatios.push(ratio),
    });

    assert.ok(fs.existsSync(outSwap));
    assert.ok(clipRatios.length >= 1);
    assert.equal(clipRatios[clipRatios.length - 1], 1);
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
});

test('pipOverlay optional swapBorderBySize: PNG moldura when small and colored border when big', async () => {
  const relBorderPath = `pip_assets/test-swap-border-${Date.now()}/frame.png`;
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'pip-swap-bdr-size-'));
  try {
    // 1. Unit assertions across floating_cards, pip_corner, and custom (default false vs true)
    const baseCfg: PipOverlayConfig = {
      enabled: true,
      videoRelativePath: 'pip_assets/proj/webcam.mp4',
      srcWidth: 1280,
      srcHeight: 720,
      x: 0.6,
      y: 0.06,
      width: 0.34,
      aspectRatio: '16:9',
      borderRadius: 12,
      borderWidth: 10,
      borderColor: '#00FF00',
      borderImageRelativePath: relBorderPath,
      opacity: 1,
      loopVideo: true,
      muted: true,
      volume: 0.8,
      animationEnabled: true,
      animationMode: 'swap_focus',
      cycleDurationSec: 10,
      topY: 0.06,
      bottomY: 0.68,
      swapIntervalSec: 1.8,
      swapTransitionSec: 0.6,
      swapStyle: 'floating_cards',
      swapInitialFocus: 'pip_first',
      swapBigShare: 0.68,
      swapEasing: 'ease-in-out',
    };

    // Default (swapBorderBySize omitted/false): floating_cards suppresses colored borderWidth when PNG exists
    const defaultBig = evaluatePipSwapFrame({
      pip: baseCfg,
      outW: 1080,
      outH: 1920,
      mainSrcW: 1280,
      mainSrcH: 720,
      pipSrcW: 1280,
      pipSrcH: 720,
      tSec: 0.5,
      durationSec: 4.5,
    });
    assert.equal(defaultBig.pip.isBig, true);
    assert.equal(defaultBig.pip.borderWidth, 0);

    // Optional swapBorderBySize: true -> big has colored borderWidth, small has 0 (uses PNG)
    const dualCfg: PipOverlayConfig = { ...baseCfg, swapBorderBySize: true };
    const dualCardsBig = evaluatePipSwapFrame({
      pip: dualCfg,
      outW: 1080,
      outH: 1920,
      mainSrcW: 1280,
      mainSrcH: 720,
      pipSrcW: 1280,
      pipSrcH: 720,
      tSec: 0.5,
      durationSec: 4.5,
    });
    const dualCardsSmall = evaluatePipSwapFrame({
      pip: dualCfg,
      outW: 1080,
      outH: 1920,
      mainSrcW: 1280,
      mainSrcH: 720,
      pipSrcW: 1280,
      pipSrcH: 720,
      tSec: 3.2,
      durationSec: 4.5,
    });
    assert.equal(dualCardsBig.pip.isBig, true);
    assert.equal(dualCardsBig.pip.borderWidth, 10);
    assert.equal(dualCardsSmall.pip.isBig, false);
    assert.equal(dualCardsSmall.pip.borderWidth, 0);

    const dualCornerBig = evaluatePipSwapFrame({
      pip: { ...dualCfg, swapStyle: 'pip_corner' },
      outW: 1080,
      outH: 1920,
      mainSrcW: 1280,
      mainSrcH: 720,
      pipSrcW: 1280,
      pipSrcH: 720,
      tSec: 0.5,
      durationSec: 4.5,
    });
    const dualCornerSmall = evaluatePipSwapFrame({
      pip: { ...dualCfg, swapStyle: 'pip_corner' },
      outW: 1080,
      outH: 1920,
      mainSrcW: 1280,
      mainSrcH: 720,
      pipSrcW: 1280,
      pipSrcH: 720,
      tSec: 3.2,
      durationSec: 4.5,
    });
    assert.equal(dualCornerBig.pip.isBig, true);
    assert.equal(dualCornerBig.pip.borderWidth, 10);
    assert.equal(dualCornerSmall.pip.isBig, false);
    assert.equal(dualCornerSmall.pip.borderWidth, 0);

    const dualCustomCfg: PipOverlayConfig = {
      ...dualCfg,
      swapStyle: 'custom',
      swapStateA: {
        main: { x: 0.05, y: 0.05, width: 0.3, height: 0.25, zIndex: 2 },
        pip: { x: 0.1, y: 0.35, width: 0.8, height: 0.55, zIndex: 1 },
      },
      swapStateB: {
        main: { x: 0.1, y: 0.35, width: 0.8, height: 0.55, zIndex: 1 },
        pip: { x: 0.05, y: 0.05, width: 0.3, height: 0.25, zIndex: 2 },
      },
    };
    const dualCustomBig = evaluatePipSwapFrame({
      pip: dualCustomCfg,
      outW: 1080,
      outH: 1920,
      mainSrcW: 1280,
      mainSrcH: 720,
      pipSrcW: 1280,
      pipSrcH: 720,
      tSec: 0.5,
      durationSec: 4.5,
    });
    const dualCustomSmall = evaluatePipSwapFrame({
      pip: dualCustomCfg,
      outW: 1080,
      outH: 1920,
      mainSrcW: 1280,
      mainSrcH: 720,
      pipSrcW: 1280,
      pipSrcH: 720,
      tSec: 3.2,
      durationSec: 4.5,
    });
    assert.equal(dualCustomBig.pip.isBig, true);
    assert.equal(dualCustomBig.pip.borderWidth, 10);
    assert.equal(dualCustomSmall.pip.isBig, false);
    assert.equal(dualCustomSmall.pip.borderWidth, 0);

    // 2. Create real transparent-center magenta (#FF00FF) PNG frame & two solid test videos
    const pngTmpPath = path.join(tmpDir, 'frame.png');
    await runFfmpeg([
      '-y',
      '-f',
      'lavfi',
      '-i',
      "color=c=0xFF00FF:s=400x400:d=1,format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lt(X,24)+gte(X,376)+lt(Y,24)+gte(Y,376),255,0)'",
      '-frames:v',
      '1',
      pngTmpPath,
    ]);
    const pngBuf = await fs.promises.readFile(pngTmpPath);
    await storage.saveBuffer(relBorderPath, pngBuf);

    const mainPath = path.join(tmpDir, 'main_blue.mp4');
    const pipPath = path.join(tmpDir, 'pip_amber.mp4');
    await runFfmpeg([
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=0x38bdf8:s=1280x720:d=5:r=25',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      mainPath,
    ]);
    await runFfmpeg([
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=0xf59e0b:s=1280x720:d=5:r=25',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      pipPath,
    ]);

    // 3. E2E floating_cards with swapBorderBySize: true
    const outCards = path.join(tmpDir, 'dual_cards.mp4');
    await renderClipVideo({
      originalPath: mainPath,
      outClipPath: outCards,
      startTime: 0,
      endTime: 4.5,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: false,
      aspectRatio: '9:16',
      framingMode: 'center',
      cropOffsetX: 0.5,
      subtitleEnabled: false,
      pipOverlay: {
        ...dualCfg,
        videoRelativePath: pipPath,
        borderRadius: 0,
        borderWidth: 14,
        borderColor: '#00FF00',
      },
      pipVideoPath: pipPath,
      pipSrcWidth: 1280,
      pipSrcHeight: 720,
      pipHasAudio: false,
      pipOverlayCacheDir: path.join(tmpDir, 'cache'),
    });

    const evalCardsA = evaluatePipSwapFrame({
      pip: { ...dualCfg, borderRadius: 0, borderWidth: 14, borderColor: '#00FF00' },
      outW: 1080,
      outH: 1920,
      mainSrcW: 1280,
      mainSrcH: 720,
      pipSrcW: 1280,
      pipSrcH: 720,
      tSec: 0.5,
      durationSec: 4.5,
      roundToEven: true,
    });
    const evalCardsB = evaluatePipSwapFrame({
      pip: { ...dualCfg, borderRadius: 0, borderWidth: 14, borderColor: '#00FF00' },
      outW: 1080,
      outH: 1920,
      mainSrcW: 1280,
      mainSrcH: 720,
      pipSrcW: 1280,
      pipSrcH: 720,
      tSec: 3.2,
      durationSec: 4.5,
      roundToEven: true,
    });

    const rgbCardsA = await sampleFrameRgbAtTime(outCards, 0.5, 1080, 1920);
    const rgbCardsB = await sampleFrameRgbAtTime(outCards, 3.2, 1080, 1920);
    // Top border midpoint of PiP in State A (big -> green #00FF00) and State B (small -> magenta #FF00FF)
    const edgeA = getRgbAt(
      rgbCardsA,
      1080,
      Math.round(evalCardsA.pip.outX + evalCardsA.pip.outW / 2),
      Math.round(evalCardsA.pip.outY + 4)
    );
    const edgeB = getRgbAt(
      rgbCardsB,
      1080,
      Math.round(evalCardsB.pip.outX + evalCardsB.pip.outW / 2),
      Math.round(evalCardsB.pip.outY + 4)
    );
    assert.ok(
      edgeA[1] > edgeA[0] + 80 && edgeA[1] > edgeA[2] + 80,
      `Expected green colored border on big PiP (floating_cards), got RGB=${edgeA}`
    );
    assert.ok(
      edgeB[0] > edgeB[1] + 80 && edgeB[2] > edgeB[1] + 80,
      `Expected magenta PNG border on small PiP (floating_cards), got RGB=${edgeB}`
    );

    // 4. E2E pip_corner with swapBorderBySize: true
    const outCorner = path.join(tmpDir, 'dual_corner.mp4');
    await renderClipVideo({
      originalPath: mainPath,
      outClipPath: outCorner,
      startTime: 0,
      endTime: 4.5,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: false,
      aspectRatio: '9:16',
      framingMode: 'center',
      cropOffsetX: 0.5,
      subtitleEnabled: false,
      pipOverlay: {
        ...dualCfg,
        swapStyle: 'pip_corner',
        videoRelativePath: pipPath,
        borderRadius: 0,
        borderWidth: 14,
        borderColor: '#00FF00',
      },
      pipVideoPath: pipPath,
      pipSrcWidth: 1280,
      pipSrcHeight: 720,
      pipHasAudio: false,
      pipOverlayCacheDir: path.join(tmpDir, 'cache'),
    });

    const evalCornerB = evaluatePipSwapFrame({
      pip: { ...dualCfg, swapStyle: 'pip_corner', borderRadius: 0, borderWidth: 14, borderColor: '#00FF00' },
      outW: 1080,
      outH: 1920,
      mainSrcW: 1280,
      mainSrcH: 720,
      pipSrcW: 1280,
      pipSrcH: 720,
      tSec: 3.2,
      durationSec: 4.5,
      roundToEven: true,
    });
    const rgbCornerA = await sampleFrameRgbAtTime(outCorner, 0.5, 1080, 1920);
    const rgbCornerB = await sampleFrameRgbAtTime(outCorner, 3.2, 1080, 1920);
    // At t=0.5s: PiP is fullscreen -> bottom edge (540, 1915) has green border; Main corner top edge does NOT have magenta PNG
    const fullEdgeA = getRgbAt(rgbCornerA, 1080, 540, 1915);
    const mainCornerEdgeA = getRgbAt(
      rgbCornerA,
      1080,
      Math.round(evalCornerB.pip.outX + evalCornerB.pip.outW / 2),
      Math.round(evalCornerB.pip.outY + 4)
    );
    const pipCornerEdgeB = getRgbAt(
      rgbCornerB,
      1080,
      Math.round(evalCornerB.pip.outX + evalCornerB.pip.outW / 2),
      Math.round(evalCornerB.pip.outY + 4)
    );
    assert.ok(
      fullEdgeA[1] > fullEdgeA[0] + 80 && fullEdgeA[1] > fullEdgeA[2] + 80,
      `Expected green colored border on big fullscreen PiP (pip_corner), got RGB=${fullEdgeA}`
    );
    assert.ok(
      mainCornerEdgeA[2] > mainCornerEdgeA[0] + 60,
      `Expected clean Main corner without PiP PNG border at t=0.5s, got RGB=${mainCornerEdgeA}`
    );
    assert.ok(
      pipCornerEdgeB[0] > pipCornerEdgeB[1] + 80 && pipCornerEdgeB[2] > pipCornerEdgeB[1] + 80,
      `Expected magenta PNG border on small corner PiP (pip_corner), got RGB=${pipCornerEdgeB}`
    );
  } finally {
    storage.deleteFile(relBorderPath);
    const parentDir = path.dirname(storage.getFilePath(relBorderPath));
    await fs.promises.rm(parentDir, { recursive: true, force: true }).catch(() => undefined);
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
});

test('pipOverlay optional visibility windows: helpers, swap pipHidden, and FFmpeg E2E render', async () => {
  const basePip: PipOverlayConfig = {
    enabled: true,
    videoRelativePath: 'pip_assets/proj/react.mp4',
    srcWidth: 1280,
    srcHeight: 720,
    x: 0.62,
    y: 0.08,
    width: 0.34,
    aspectRatio: '16:9',
    borderRadius: 0,
    borderWidth: 0,
    borderColor: '#FFFFFF',
    opacity: 1,
    loopVideo: true,
    muted: false,
    volume: 0.8,
    animationEnabled: false,
    animationMode: 'vertical_bounce',
    cycleDurationSec: 10,
    topY: 0.06,
    bottomY: 0.68,
    swapIntervalSec: 1.5,
    swapTransitionSec: 0.5,
    swapStyle: 'floating_cards',
    swapInitialFocus: 'pip_first',
    swapBigShare: 0.68,
    swapEasing: 'linear',
    visibilityWindowEnabled: false,
    visibilityWindows: [{ id: 'w1', startSec: 2, endSec: 4.5 }],
    visibilitySyncMode: 'from_window_start',
  };

  // 1. Optional off -> existing behavior unchanged (always visible)
  assert.equal(isPipVisibleAtTime(basePip, 0.5, 4.5), true);
  assert.equal(buildPipVisibilityEnableExpr(basePip, 4.5), undefined);

  // 2. Optional on -> visible only inside [2..4.5]
  const winPip: PipOverlayConfig = { ...basePip, visibilityWindowEnabled: true };
  assert.equal(isPipVisibleAtTime(winPip, 0.5, 4.5), false);
  assert.equal(isPipVisibleAtTime(winPip, 2.0, 4.5), true);
  assert.equal(isPipVisibleAtTime(winPip, 3.2, 4.5), true);
  assert.equal(sanitizePipVisibilityWindows(winPip.visibilityWindows, 4.5).length, 1);
  assert.equal(
    buildPipVisibilityEnableExpr(winPip, 4.5),
    'between(t,2.000,4.500)'
  );
  assert.equal(
    resolvePipPlaybackTimeSec({
      pip: winPip,
      relTimeSec: 3.25,
      pipDurationSec: 10,
      clipDurationSec: 4.5,
    }),
    1.25
  );

  // 3. Swap evaluation with visibilityWindowEnabled
  const swapWinPip: PipOverlayConfig = {
    ...winPip,
    animationEnabled: true,
    animationMode: 'swap_focus',
  };
  const hiddenEval = evaluatePipSwapFrame({
    pip: swapWinPip,
    outW: 1080,
    outH: 1920,
    mainSrcW: 1280,
    mainSrcH: 720,
    pipSrcW: 1280,
    pipSrcH: 720,
    tSec: 0.8,
    durationSec: 4.5,
    roundToEven: true,
  });
  assert.equal(hiddenEval.pipHidden, true);
  assert.equal(hiddenEval.main.outW, 1080);
  assert.equal(hiddenEval.main.outH, 1920);
  assert.equal(hiddenEval.pip.opacity, 0);

  const visibleEval = evaluatePipSwapFrame({
    pip: swapWinPip,
    outW: 1080,
    outH: 1920,
    mainSrcW: 1280,
    mainSrcH: 720,
    pipSrcW: 1280,
    pipSrcH: 720,
    tSec: 2.3, // 0.3s into window [2..4.5] -> still hold_a (PiP big)
    durationSec: 4.5,
    roundToEven: true,
  });
  assert.equal(Boolean(visibleEval.pipHidden), false);
  assert.equal(visibleEval.state.phase, 'hold_a');
  assert.ok(visibleEval.pip.isBig);

  // 4. Real FFmpeg E2E tests (standard PiP w/ audio + swap_focus floating_cards + pip_corner)
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'pip-vis-win-e2e-'));
  try {
    const mainPath = path.join(tmpDir, 'main_blue.mp4');
    const pipPath = path.join(tmpDir, 'pip_amber.mp4');
    await runFfmpeg([
      '-y',
      '-f', 'lavfi', '-i', 'color=c=0x2563EB:s=640x360:d=4.5:r=25',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4.5',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest', mainPath,
    ]);
    await runFfmpeg([
      '-y',
      '-f', 'lavfi', '-i', 'color=c=0xF59E0B:s=640x360:d=4.5:r=25',
      '-f', 'lavfi', '-i', 'sine=frequency=880:duration=4.5',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest', pipPath,
    ]);

    // Standard corner PiP visible [2.0, 4.5] with audio unmuted + from_window_start
    const outStd = path.join(tmpDir, 'std_vis_win.mp4');
    await renderClipVideo({
      originalPath: mainPath,
      outClipPath: outStd,
      startTime: 0,
      endTime: 4.5,
      srcWidth: 640,
      srcHeight: 360,
      hasAudio: true,
      aspectRatio: '9:16',
      framingMode: 'center',
      cropOffsetX: 0.5,
      subtitleEnabled: false,
      pipOverlay: { ...winPip, videoRelativePath: pipPath },
      pipVideoPath: pipPath,
      pipSrcWidth: 640,
      pipSrcHeight: 360,
      pipHasAudio: true,
      pipOverlayCacheDir: path.join(tmpDir, 'cache_std'),
    });

    const probeStd = await probeVideo(outStd);
    assert.equal(probeStd.width, 1080);
    assert.equal(probeStd.height, 1920);
    assert.equal(probeStd.hasAudio, true);

    // At t=0.8s (hidden): PiP box top-right (820, 220) is blue Main video
    const rgbStdHidden = await sampleFrameRgbAtTime(outStd, 0.8, 1080, 1920);
    const stdHiddenPx = getRgbAt(rgbStdHidden, 1080, 820, 220);
    assert.ok(
      stdHiddenPx[2] > stdHiddenPx[0] + 60,
      `Expected blue Main before window at t=0.8s, got RGB=${stdHiddenPx}`
    );

    // At t=3.2s (visible): PiP box top-right (820, 220) is amber PiP
    const rgbStdShown = await sampleFrameRgbAtTime(outStd, 3.2, 1080, 1920);
    const stdShownPx = getRgbAt(rgbStdShown, 1080, 820, 220);
    assert.ok(
      stdShownPx[0] > stdShownPx[2] + 60,
      `Expected amber PiP inside window at t=3.2s, got RGB=${stdShownPx}`
    );

    // Swap focus floating_cards visible [2.0, 4.5]
    const outSwapCards = path.join(tmpDir, 'swap_cards_vis_win.mp4');
    await renderClipVideo({
      originalPath: mainPath,
      outClipPath: outSwapCards,
      startTime: 0,
      endTime: 4.5,
      srcWidth: 640,
      srcHeight: 360,
      hasAudio: true,
      aspectRatio: '9:16',
      framingMode: 'center',
      cropOffsetX: 0.5,
      subtitleEnabled: false,
      pipOverlay: { ...swapWinPip, swapStyle: 'floating_cards', videoRelativePath: pipPath },
      pipVideoPath: pipPath,
      pipSrcWidth: 640,
      pipSrcHeight: 360,
      pipHasAudio: true,
      pipOverlayCacheDir: path.join(tmpDir, 'cache_cards'),
    });

    // At t=0.8s (hidden): Main is fullscreen (540, 400 is blue AND margin/top edge 540, 20 is blue, not dark canvas backdrop)
    const rgbCardsHidden = await sampleFrameRgbAtTime(outSwapCards, 0.8, 1080, 1920);
    const cardsHiddenTop = getRgbAt(rgbCardsHidden, 1080, 540, 20);
    const cardsHiddenMid = getRgbAt(rgbCardsHidden, 1080, 540, 960);
    assert.ok(cardsHiddenTop[2] > cardsHiddenTop[0] + 60, `Expected fullscreen blue top at t=0.8s, got RGB=${cardsHiddenTop}`);
    assert.ok(cardsHiddenMid[2] > cardsHiddenMid[0] + 60, `Expected fullscreen blue center at t=0.8s, got RGB=${cardsHiddenMid}`);

    // At t=2.6s (0.6s into window -> hold_a, PiP big on top, Main small below)
    const rgbCardsShown = await sampleFrameRgbAtTime(outSwapCards, 2.6, 1080, 1920);
    const cardsTopPip = getRgbAt(rgbCardsShown, 1080, 540, 500);
    const cardsBotMain = getRgbAt(rgbCardsShown, 1080, 540, 1600);
    assert.ok(cardsTopPip[0] > cardsTopPip[2] + 60, `Expected amber big PiP on top at t=2.6s, got RGB=${cardsTopPip}`);
    assert.ok(cardsBotMain[2] > cardsBotMain[0] + 60, `Expected blue small Main on bottom at t=2.6s, got RGB=${cardsBotMain}`);

    // Swap focus pip_corner visible [2.0, 4.5]
    const outSwapCorner = path.join(tmpDir, 'swap_corner_vis_win.mp4');
    await renderClipVideo({
      originalPath: mainPath,
      outClipPath: outSwapCorner,
      startTime: 0,
      endTime: 4.5,
      srcWidth: 640,
      srcHeight: 360,
      hasAudio: false,
      aspectRatio: '9:16',
      framingMode: 'center',
      cropOffsetX: 0.5,
      subtitleEnabled: false,
      pipOverlay: { ...swapWinPip, swapStyle: 'pip_corner', videoRelativePath: pipPath },
      pipVideoPath: pipPath,
      pipSrcWidth: 640,
      pipSrcHeight: 360,
      pipHasAudio: false,
      pipOverlayCacheDir: path.join(tmpDir, 'cache_corner'),
    });
    const rgbCornerHidden = await sampleFrameRgbAtTime(outSwapCorner, 0.8, 1080, 1920);
    const rgbCornerShown = await sampleFrameRgbAtTime(outSwapCorner, 2.6, 1080, 1920);
    const cornerHiddenPx = getRgbAt(rgbCornerHidden, 1080, 540, 960);
    const cornerShownMainPx = getRgbAt(rgbCornerShown, 1080, 540, 960); // at hold_a in pip_corner with pip_first, PiP is fullscreen so 540,960 is amber!
    assert.ok(cornerHiddenPx[2] > cornerHiddenPx[0] + 60, `Expected blue fullscreen Main in pip_corner hidden intro, got RGB=${cornerHiddenPx}`);
    assert.ok(cornerShownMainPx[0] > cornerShownMainPx[2] + 60, `Expected amber fullscreen PiP at hold_a inside window in pip_corner, got RGB=${cornerShownMainPx}`);
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
});

test('execFfmpegWithProgress and renderClipVideo abort mid-encode via AbortSignal and clean up partial outputs', async () => {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ffmpeg-abort-test-'));
  try {
    // 1. Pre-aborted signal rejects immediately with ExportCancelledError without creating output
    const preAborted = new AbortController();
    preAborted.abort();
    const preOut = path.join(tmpDir, 'pre-aborted.mp4');
    await assert.rejects(
      () =>
        execFfmpegWithProgress(
          ['-y', '-f', 'lavfi', '-i', 'color=c=blue:s=320x180:d=1', preOut],
          { durationSec: 1, signal: preAborted.signal }
        ),
      (err) => isExportCancelledError(err) && err instanceof ExportCancelledError
    );
    assert.equal(fs.existsSync(preOut), false);

    // 2. Mid-encode abort terminates spawned FFmpeg promptly and removes partial file via renderClipVideo
    const srcMain = path.join(tmpDir, 'long_main.mp4');
    await runFfmpeg([
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=s=1280x720:r=30:d=12',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      srcMain,
    ]);

    const midController = new AbortController();
    const outAborted = path.join(tmpDir, 'mid-aborted.mp4');
    setTimeout(() => midController.abort(), 120);

    const startedAt = Date.now();
    await assert.rejects(
      () =>
        renderClipVideo({
          originalPath: srcMain,
          outClipPath: outAborted,
          startTime: 0,
          endTime: 12,
          srcWidth: 1280,
          srcHeight: 720,
          hasAudio: false,
          aspectRatio: '9:16',
          framingMode: 'center',
          cropOffsetX: 0.5,
          subtitleEnabled: false,
          pipOverlayCacheDir: path.join(tmpDir, 'cache'),
          signal: midController.signal,
        }),
      (err) => isExportCancelledError(err)
    );
    const elapsedMs = Date.now() - startedAt;
    assert.ok(elapsedMs < 8000, `Expected FFmpeg abort to settle promptly, took ${elapsedMs}ms`);
    assert.equal(
      fs.existsSync(outAborted),
      false,
      'Expected partial outClipPath to be removed after mid-encode cancellation'
    );
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
});

test('pipOverlay layerOrder (above_overlays vs below_overlays): bouncing PiP stays above chat/media overlays in renderClipVideo and deferredPip sequence', async () => {
  // 1. Unit check: sanitizePipOverlayPatch defaults to above_overlays and preserves below_overlays
  const defaulted = sanitizePipOverlayPatch({ enabled: true });
  assert.equal(defaulted.layerOrder, 'above_overlays');
  const setBelow = sanitizePipOverlayPatch({ layerOrder: 'below_overlays' }, defaulted);
  assert.equal(setBelow.layerOrder, 'below_overlays');
  const setAbove = sanitizePipOverlayPatch({ layerOrder: 'above_overlays' }, setBelow);
  assert.equal(setAbove.layerOrder, 'above_overlays');

  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'pip-layer-order-e2e-'));
  const projId = `test-pip-layer-${Date.now()}`;
  const relChatPng = `media_library/${projId}/chat.png`;
  const relIntroMp4 = `media_library/${projId}/intro.mp4`;

  try {
    const mainPath = path.join(tmpDir, 'main_blue.mp4');
    const pipPath = path.join(tmpDir, 'pip_amber.mp4');
    const chatPngTmp = path.join(tmpDir, 'chat_green.png');
    const introMp4Tmp = path.join(tmpDir, 'intro_purple.mp4');

    // Main = blue (#2563EB), PiP = amber (#F59E0B), Chat overlay = green (#22C55E), Intro = purple (#A855F7)
    await runFfmpeg([
      '-y',
      '-f', 'lavfi', '-i', 'color=c=0x2563EB:s=640x360:d=4.0:r=25',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4.0',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest', mainPath,
    ]);
    await runFfmpeg([
      '-y',
      '-f', 'lavfi', '-i', 'color=c=0xF59E0B:s=320x320:d=4.0:r=25',
      '-f', 'lavfi', '-i', 'sine=frequency=880:duration=4.0',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest', pipPath,
    ]);
    await runFfmpeg([
      '-y',
      '-f', 'lavfi', '-i', 'color=c=0x22C55E:s=320x320:d=1',
      '-frames:v', '1',
      chatPngTmp,
    ]);
    await runFfmpeg([
      '-y',
      '-f', 'lavfi', '-i', 'color=c=0xA855F7:s=640x360:d=2.0:r=25',
      '-f', 'lavfi', '-i', 'sine=frequency=330:duration=2.0',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest', introMp4Tmp,
    ]);

    await storage.saveBuffer(relChatPng, await fs.promises.readFile(chatPngTmp));
    await storage.saveBuffer(relIntroMp4, await fs.promises.readFile(introMp4Tmp));

    const bouncePip: PipOverlayConfig = {
      ...defaulted,
      enabled: true,
      videoRelativePath: pipPath,
      srcWidth: 320,
      srcHeight: 320,
      x: 0.58,
      y: 0.08,
      width: 0.36,
      aspectRatio: '1:1',
      borderRadius: 0,
      borderWidth: 0,
      opacity: 1,
      loopVideo: true,
      muted: false,
      volume: 0.5,
      animationEnabled: true,
      animationMode: 'vertical_bounce',
      cycleDurationSec: 4,
      topY: 0.08,
      bottomY: 0.65,
      layerOrder: 'above_overlays',
    };

    const makeOverlay = (startSec: number, endSec: number): TimelineMediaOverlayItem => ({
      id: 'chat-ov-1',
      kind: 'image',
      relativePath: relChatPng,
      originalFilename: 'chat.png',
      startSec,
      endSec,
      mode: 'overlay',
      fitMode: 'cover',
      x: 0.55,
      y: 0.25,
      width: 0.4,
      aspectRatio: '1:1',
      borderRadius: 0,
      opacity: 1,
      muted: true,
      volume: 0.8,
      loopVideo: true,
      srcWidth: 320,
      srcHeight: 320,
    });

    // Case A1: above_overlays -> prePipMediaOverlays baked BEFORE bouncing PiP in renderClipVideo
    const outAbove = path.join(tmpDir, 'out_above.mp4');
    await renderClipVideo({
      originalPath: mainPath,
      outClipPath: outAbove,
      startTime: 0,
      endTime: 4.0,
      srcWidth: 640,
      srcHeight: 360,
      hasAudio: true,
      aspectRatio: '9:16',
      framingMode: 'center',
      cropOffsetX: 0.5,
      subtitleEnabled: false,
      projectId: projId,
      prePipMediaOverlays: [makeOverlay(0, 4.0)],
      pipOverlay: bouncePip,
      pipVideoPath: pipPath,
      pipSrcWidth: 320,
      pipSrcHeight: 320,
      pipHasAudio: true,
      pipOverlayCacheDir: path.join(tmpDir, 'cache_a'),
    });

    const probeAbove = await probeVideo(outAbove);
    assert.equal(probeAbove.width, 1080);
    assert.equal(probeAbove.height, 1920);
    assert.equal(probeAbove.hasAudio, true);

    // At t=0.1s: PiP is near topY (y ~ 154..542); (780, 750) is inside chat overlay ONLY -> green
    const rgbAboveTop = await sampleFrameRgbAtTime(outAbove, 0.1, 1080, 1920);
    const chatOnlyAtTop = getRgbAt(rgbAboveTop, 1080, 780, 750);
    assert.ok(
      chatOnlyAtTop[1] > chatOnlyAtTop[0] + 60,
      `Expected green chat overlay at (780,750) when PiP is at top, got RGB=${chatOnlyAtTop}`
    );

    // At t=1.0s: PiP is at mid bounce (y ~ 700..1088); (780, 800) overlaps chat (480..912) -> MUST be amber PiP on top!
    const rgbAboveMid = await sampleFrameRgbAtTime(outAbove, 1.0, 1080, 1920);
    const overlapAbove = getRgbAt(rgbAboveMid, 1080, 780, 800);
    assert.ok(
      overlapAbove[0] > overlapAbove[1] + 40 && overlapAbove[0] > overlapAbove[2] + 80,
      `Expected amber PiP on top of chat overlay at t=1.0s (780,800), got RGB=${overlapAbove}`
    );

    // Case A2: below_overlays -> PiP baked in Pass 1, chat overlay composited in Pass 2 on top
    const pass1Below = path.join(tmpDir, 'pass1_below.mp4');
    const outBelow = path.join(tmpDir, 'out_below.mp4');
    await renderClipVideo({
      originalPath: mainPath,
      outClipPath: pass1Below,
      startTime: 0,
      endTime: 4.0,
      srcWidth: 640,
      srcHeight: 360,
      hasAudio: true,
      aspectRatio: '9:16',
      framingMode: 'center',
      cropOffsetX: 0.5,
      subtitleEnabled: false,
      projectId: projId,
      pipOverlay: { ...bouncePip, layerOrder: 'below_overlays' },
      pipVideoPath: pipPath,
      pipSrcWidth: 320,
      pipSrcHeight: 320,
      pipHasAudio: true,
      pipOverlayCacheDir: path.join(tmpDir, 'cache_b'),
    });
    const baseTestSubtitleStyle = {
      enabled: false,
      presetId: 'minimal-clean' as const,
      fontFamily: 'DejaVu Sans',
      fontSize: 48,
      primaryColor: '#FFFFFF',
      highlightColor: '#FACC15',
      outlineColor: '#000000',
      backgroundBox: false,
      backgroundColor: '#000000',
      position: 'bottom' as const,
      wordHighlight: false,
      uppercase: false,
    };
    const nowIso = new Date().toISOString();
    const belowClip: Clip = {
      id: 'clip-below',
      projectId: projId,
      mediaId: 'media-test',
      title: 'Below test',
      reason: 'test',
      score: 90,
      startTime: 0,
      endTime: 4.0,
      aspectRatio: '9:16',
      framingMode: 'center',
      cropOffsetX: 0.5,
      subtitleStyle: baseTestSubtitleStyle,
      renderStatus: 'rendering',
      createdAt: nowIso,
      updatedAt: nowIso,
      mediaOverlays: [makeOverlay(0, 4.0)],
      pipOverlay: { ...bouncePip, layerOrder: 'below_overlays' },
    };
    await applyTimelineMediaComposition({
      clip: belowClip,
      mainClipAbsPath: pass1Below,
      outClipAbsPath: outBelow,
    });

    const rgbBelowMid = await sampleFrameRgbAtTime(outBelow, 1.0, 1080, 1920);
    const overlapBelow = getRgbAt(rgbBelowMid, 1080, 780, 800);
    const pipExposedBelow = getRgbAt(rgbBelowMid, 1080, 780, 980);
    assert.ok(
      overlapBelow[1] > overlapBelow[0] + 60,
      `Expected green chat overlay on top of PiP when layerOrder=below_overlays, got RGB=${overlapBelow}`
    );
    assert.ok(
      pipExposedBelow[0] > pipExposedBelow[1] + 40,
      `Expected amber PiP visible below chat overlay at (780,980), got RGB=${pipExposedBelow}`
    );

    // Case B: mediaSequence.before (2s) + mediaOverlays + deferredPip (above_overlays, bouncing)
    const pass1Seq = path.join(tmpDir, 'pass1_seq.mp4');
    const outSeq = path.join(tmpDir, 'out_seq.mp4');
    await renderClipVideo({
      originalPath: mainPath,
      outClipPath: pass1Seq,
      startTime: 0,
      endTime: 3.0,
      srcWidth: 640,
      srcHeight: 360,
      hasAudio: true,
      aspectRatio: '9:16',
      framingMode: 'center',
      cropOffsetX: 0.5,
      subtitleEnabled: false,
      projectId: projId,
      skipPipOverlay: true,
      pipOverlay: bouncePip,
      pipVideoPath: pipPath,
      pipSrcWidth: 320,
      pipSrcHeight: 320,
      pipHasAudio: true,
      pipOverlayCacheDir: path.join(tmpDir, 'cache_seq1'),
    });
    const seqClip: Clip = {
      id: 'clip-seq',
      projectId: projId,
      mediaId: 'media-test',
      title: 'Seq deferred PiP test',
      reason: 'test',
      score: 90,
      startTime: 0,
      endTime: 3.0,
      aspectRatio: '9:16',
      framingMode: 'center',
      cropOffsetX: 0.5,
      subtitleStyle: baseTestSubtitleStyle,
      renderStatus: 'rendering',
      createdAt: nowIso,
      updatedAt: nowIso,
      mediaSequence: {
        before: [
          {
            id: 'seq-b1',
            kind: 'video',
            relativePath: relIntroMp4,
            originalFilename: 'intro.mp4',
            durationSec: 2.0,
            fitMode: 'cover',
            muted: false,
            volume: 1,
            srcWidth: 640,
            srcHeight: 360,
            hasAudio: true,
          },
        ],
        after: [],
      },
      mediaOverlays: [makeOverlay(2.0, 5.0)],
      pipOverlay: bouncePip,
    };
    await applyTimelineMediaComposition({
      clip: seqClip,
      mainClipAbsPath: pass1Seq,
      outClipAbsPath: outSeq,
      deferredPip: {
        pip: bouncePip,
        pipVideoAbsPath: pipPath,
        cacheDir: path.join(tmpDir, 'cache_seq2'),
        srcWidth: 320,
        srcHeight: 320,
        hasAudio: true,
      },
    });

    const probeSeq = await probeVideo(outSeq);
    assert.equal(probeSeq.width, 1080);
    assert.equal(probeSeq.height, 1920);
    assert.equal(probeSeq.hasAudio, true);
    assert.ok(Math.abs(probeSeq.durationSec - 5.0) < 0.4);

    // During intro (t=0.8s): purple intro fills screen, no PiP or chat overlay
    const rgbIntro = await sampleFrameRgbAtTime(outSeq, 0.8, 1080, 1920);
    const introOverlapSpot = getRgbAt(rgbIntro, 1080, 780, 800);
    assert.ok(
      introOverlapSpot[2] > introOverlapSpot[1] + 80 && introOverlapSpot[0] > introOverlapSpot[1] + 40,
      `Expected purple intro without PiP at t=0.8s, got RGB=${introOverlapSpot}`
    );

    // During main clip (t=3.0s -> 1.0s after 2.0s intro): PiP bounced to mid (y ~ 700..1088) ON TOP of chat overlay
    const rgbMain = await sampleFrameRgbAtTime(outSeq, 3.0, 1080, 1920);
    const seqChatAbovePip = getRgbAt(rgbMain, 1080, 780, 560);
    const seqPipOverChat = getRgbAt(rgbMain, 1080, 780, 800);
    assert.ok(
      seqChatAbovePip[1] > seqChatAbovePip[0] + 60,
      `Expected green chat overlay exposed above PiP at t=3.0s (780,560), got RGB=${seqChatAbovePip}`
    );
    assert.ok(
      seqPipOverChat[0] > seqPipOverChat[1] + 40 && seqPipOverChat[0] > seqPipOverChat[2] + 80,
      `Expected amber deferred bouncing PiP on top of chat overlay at t=3.0s (780,800), got RGB=${seqPipOverChat}`
    );
  } finally {
    storage.deleteFile(relChatPng);
    storage.deleteFile(relIntroMp4);
    await fs.promises.rm(path.dirname(storage.getFilePath(relChatPng)), { recursive: true, force: true }).catch(() => undefined);
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
});








