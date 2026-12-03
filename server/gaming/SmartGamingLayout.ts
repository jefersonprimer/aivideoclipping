import type {
  GamingConfig,
  GamingVerticalLayout,
  SmartLayoutConfig,
  SmartLayoutFocusRegion,
  SmartLayoutInterval,
  TranscriptSegment,
} from '../types.ts';
import type { MultimodalGamingAnalysis } from './GamingContentAnalyzer.ts';

function computeFocusWindow(
  analysis: MultimodalGamingAnalysis,
  absStart: number,
  absEnd: number
): SmartLayoutFocusRegion {
  const s0 = Math.max(0, Math.floor(absStart - analysis.startTime));
  const s1 = Math.min(
    analysis.gameplay.events.length - 1,
    Math.ceil(absEnd - analysis.startTime)
  );
  const slice = analysis.gameplay.events.slice(s0, s1 + 1);
  if (!slice.length) {
    return { x: 0.5, y: 0.5, width: 0.56, height: 1 };
  }
  const avgX = slice.reduce((sum, e) => sum + e.focusX, 0) / slice.length;
  const avgY = slice.reduce((sum, e) => sum + e.focusY, 0) / slice.length;
  return {
    x: Number(Math.max(0.15, Math.min(0.85, avgX)).toFixed(3)),
    y: Number(Math.max(0.15, Math.min(0.85, avgY)).toFixed(3)),
    width: 0.5625,
    height: 1,
  };
}

function buildFocusTrackedIntervals(
  analysis: MultimodalGamingAnalysis,
  clipStart: number,
  clipEnd: number,
  mode: 'stacked' | 'gameplay_full',
  confidence: number
): SmartLayoutInterval[] {
  const duration = Math.max(0.5, clipEnd - clipStart);
  const stepSec = Math.min(6, Math.max(3, duration / 4));
  const raw: SmartLayoutInterval[] = [];

  for (let rel = 0; rel < duration - 0.1; rel += stepSec) {
    const endRel = Math.min(duration, rel + stepSec);
    const focus = computeFocusWindow(analysis, clipStart + rel, clipStart + endRel);
    const prev = raw[raw.length - 1];
    if (
      prev &&
      prev.focus &&
      Math.abs(prev.focus.x - focus.x) < 0.11 &&
      endRel - prev.start <= 18
    ) {
      prev.end = Number(endRel.toFixed(2));
      prev.focus = computeFocusWindow(analysis, clipStart + prev.start, clipStart + prev.end);
    } else {
      raw.push({
        start: Number(rel.toFixed(2)),
        end: Number(endRel.toFixed(2)),
        mode,
        confidence,
        focus,
      });
    }
  }

  if (!raw.length) {
    raw.push({
      start: 0,
      end: Number(duration.toFixed(2)),
      mode,
      confidence,
      focus: computeFocusWindow(analysis, clipStart, clipEnd),
    });
  } else {
    raw[raw.length - 1].end = Number(duration.toFixed(2));
  }

  return raw;
}

export function buildSmartGamingLayout(params: {
  analysis: MultimodalGamingAnalysis;
  clipStart: number;
  clipEnd: number;
  gamingConfig: GamingConfig;
  segments: TranscriptSegment[];
}): {
  smartLayout: SmartLayoutConfig;
  effectiveLayoutMode: GamingVerticalLayout;
} {
  const { analysis, clipStart, clipEnd, gamingConfig, segments } = params;
  const duration = Math.max(0.5, clipEnd - clipStart);
  const hasFacecam =
    gamingConfig.useFacecam !== 'off' && analysis.facecam.detected;

  const requestedMode: GamingVerticalLayout =
    gamingConfig.autoDynamicLayout && gamingConfig.verticalLayout === 'facecam_gameplay'
      ? 'smart_dynamic'
      : gamingConfig.verticalLayout;

  const baseCamera = analysis.facecam.box;
  const anchor = analysis.facecam.faceAnchor;
  const validAnchor =
    anchor &&
    anchor.cx >= baseCamera.x &&
    anchor.cx <= baseCamera.x + baseCamera.width &&
    anchor.cy >= baseCamera.y &&
    anchor.cy <= baseCamera.y + baseCamera.height
      ? anchor
      : null;

  const defaultWebcamRatio = 0.4;
  const makeRegions = (
    mode: SmartLayoutInterval['mode'],
    focus?: SmartLayoutFocusRegion
  ): SmartLayoutInterval['regions'] => {
    const ratioTop = mode === 'camera_full' ? 1 : mode === 'gameplay_full' ? 0 : defaultWebcamRatio;
    const fx = focus?.x ?? 0.5;
    const fy = focus?.y ?? 0.5;
    return {
      topRegion: { y: 0, height: ratioTop },
      bottomRegion: { y: ratioTop, height: Number((1 - ratioTop).toFixed(3)) },
      person1: {
        ...baseCamera,
        faceCx: validAnchor ? validAnchor.cx : baseCamera.x + baseCamera.width * 0.5,
        faceCy: validAnchor ? validAnchor.cy : baseCamera.y + baseCamera.height * 0.42,
        faceHeight: validAnchor ? validAnchor.height : baseCamera.height * 0.44,
      },
      contentRegion: {
        x: Number(Math.max(0, Math.min(0.38, fx - 0.31)).toFixed(3)),
        y: Number(Math.max(0, Math.min(0.12, fy - 0.44)).toFixed(3)),
        width: 0.62,
        height: 0.88,
      },
      splitRatioTop: ratioTop,
    };
  };

  // No facecam detected (e.g. pure gameplay without cam or facecam turned off) -> cleanly render gameplay fullscreen
  if (!hasFacecam) {
    const rawIntervals = buildFocusTrackedIntervals(
      analysis,
      clipStart,
      clipEnd,
      'gameplay_full',
      0.9
    ).map((iv) => ({ ...iv, regions: makeRegions(iv.mode, iv.focus) }));
    return {
      effectiveLayoutMode: 'gameplay_full',
      smartLayout: {
        enabled: true,
        preset: 'smart_gaming_switch',
        webcamRatio: defaultWebcamRatio,
        transitionDurationSec: 0.35,
        minDwellSec: 3.0,
        hysteresisMargin: 0.15,
        primaryFocus: 'content',
        camera: baseCamera,
        intervals: rawIntervals,
        autoDetected: true,
        facecamDetected: false,
        facecamConfidence: analysis.facecam.confidence,
        contentType: analysis.contentType,
      },
    };
  }

  if (requestedMode === 'gameplay_full') {
    const rawIntervals = buildFocusTrackedIntervals(
      analysis,
      clipStart,
      clipEnd,
      'gameplay_full',
      0.92
    ).map((iv) => ({ ...iv, regions: makeRegions(iv.mode, iv.focus) }));
    return {
      effectiveLayoutMode: 'gameplay_full',
      smartLayout: {
        enabled: true,
        preset: 'smart_gaming_switch',
        webcamRatio: defaultWebcamRatio,
        transitionDurationSec: 0.35,
        minDwellSec: 3.0,
        hysteresisMargin: 0.15,
        primaryFocus: 'content',
        camera: baseCamera,
        intervals: rawIntervals,
        autoDetected: true,
        facecamDetected: true,
        facecamConfidence: analysis.facecam.confidence,
        contentType: analysis.contentType,
      },
    };
  }

  if (requestedMode === 'facecam_full') {
    return {
      effectiveLayoutMode: 'facecam_full',
      smartLayout: {
        enabled: true,
        preset: 'smart_gaming_switch',
        webcamRatio: defaultWebcamRatio,
        transitionDurationSec: 0.35,
        minDwellSec: 3.0,
        hysteresisMargin: 0.15,
        primaryFocus: 'speaker',
        camera: baseCamera,
        intervals: [
          {
            start: 0,
            end: Number(duration.toFixed(2)),
            mode: 'camera_full',
            confidence: Math.max(0.65, analysis.facecam.confidence),
            regions: makeRegions('camera_full'),
          },
        ],
        autoDetected: true,
        facecamDetected: true,
        facecamConfidence: analysis.facecam.confidence,
        contentType: analysis.contentType,
      },
    };
  }

  if (requestedMode === 'facecam_gameplay' && !gamingConfig.autoDynamicLayout) {
    const rawIntervals = buildFocusTrackedIntervals(
      analysis,
      clipStart,
      clipEnd,
      'stacked',
      Math.max(0.7, analysis.facecam.confidence)
    ).map((iv) => ({
      ...iv,
      mode: 'webcam_gameplay' as const,
      regions: makeRegions('webcam_gameplay', iv.focus),
    }));
    return {
      effectiveLayoutMode: 'facecam_gameplay',
      smartLayout: {
        enabled: true,
        preset: 'webcam_gameplay',
        webcamRatio: defaultWebcamRatio,
        transitionDurationSec: 0.35,
        minDwellSec: 3.0,
        hysteresisMargin: 0.15,
        primaryFocus: 'balanced',
        camera: baseCamera,
        intervals: rawIntervals,
        autoDetected: true,
        facecamDetected: true,
        facecamConfidence: analysis.facecam.confidence,
        contentType: analysis.contentType,
      },
    };
  }

  // Smart Dynamic Layout: switch smoothly among webcam_gameplay, gameplay_full, and camera_full with hysteresis
  const secCount = Math.max(1, Math.ceil(duration));
  const perSecModes: Array<'webcam_gameplay' | 'camera_full' | 'gameplay_full'> = [];
  let silentStreak = 0;

  for (let rel = 0; rel < secCount; rel++) {
    const absSec = Math.floor(clipStart + rel);
    const relIdx = Math.max(
      0,
      Math.min(
        analysis.gameplay.events.length - 1,
        absSec - Math.floor(analysis.startTime)
      )
    );
    const gp = analysis.gameplay.events[relIdx];
    const au = analysis.audio.events[relIdx];
    const fc = analysis.facialReactions[relIdx];

    const motion = gp?.motionScore ?? 25;
    const flash = gp?.flashBurst ?? false;
    const faceReact = fc?.reactionScore ?? 0;
    const audioEnergy = au?.energyScore ?? 0;
    const hasSpeech = segments.some(
      (s) => s.end > absSec && s.start < absSec + 1
    );

    if (!hasSpeech && faceReact < 28) silentStreak++;
    else silentStreak = 0;

    if (
      motion < 26 &&
      !flash &&
      (faceReact >= 34 || hasSpeech || audioEnergy >= 44)
    ) {
      perSecModes.push('camera_full');
    } else if (((motion >= 56 || flash) && faceReact < 42) || silentStreak >= 4) {
      perSecModes.push('gameplay_full');
    } else {
      perSecModes.push('webcam_gameplay');
    }
  }

  const grouped: Array<{
    start: number;
    end: number;
    mode: 'webcam_gameplay' | 'camera_full' | 'gameplay_full';
  }> = [];

  for (let i = 0; i < perSecModes.length; i++) {
    const s = i;
    const e = Math.min(duration, i + 1);
    if (e <= s) continue;
    const last = grouped[grouped.length - 1];
    if (last && last.mode === perSecModes[i]) {
      last.end = e;
    } else {
      grouped.push({ start: s, end: e, mode: perSecModes[i] });
    }
  }

  const smoothed: typeof grouped = [];
  for (const item of grouped) {
    const prev = smoothed[smoothed.length - 1];
    if (prev && item.end - item.start < 3.0) {
      prev.end = item.end;
    } else {
      smoothed.push({ ...item });
    }
  }

  if (smoothed.length > 1 && smoothed[0].end - smoothed[0].start < 3.0) {
    smoothed[1].start = smoothed[0].start;
    smoothed.shift();
  }

  if (!smoothed.length) {
    smoothed.push({ start: 0, end: duration, mode: 'webcam_gameplay' });
  } else {
    smoothed[0].start = 0;
    smoothed[smoothed.length - 1].end = Number(duration.toFixed(2));
  }

  const intervals: SmartLayoutInterval[] = smoothed.map((seg) => {
    const focus =
      seg.mode === 'camera_full'
        ? undefined
        : computeFocusWindow(analysis, clipStart + seg.start, clipStart + seg.end);
    return {
      start: Number(seg.start.toFixed(2)),
      end: Number(seg.end.toFixed(2)),
      mode: seg.mode,
      confidence: Number(Math.max(0.72, analysis.facecam.confidence).toFixed(2)),
      focus,
      regions: makeRegions(seg.mode, focus),
    };
  });

  return {
    effectiveLayoutMode: 'smart_dynamic',
    smartLayout: {
      enabled: true,
      preset: 'smart_gaming_switch',
      webcamRatio: defaultWebcamRatio,
      transitionDurationSec: 0.35,
      minDwellSec: 3.0,
      hysteresisMargin: 0.15,
      primaryFocus: 'auto',
      camera: baseCamera,
      intervals,
      autoDetected: true,
      facecamDetected: true,
      facecamConfidence: analysis.facecam.confidence,
      contentType: analysis.contentType,
    },
  };
}
