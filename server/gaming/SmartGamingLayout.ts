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

  // No facecam detected (e.g. pure gameplay without cam or facecam turned off) -> cleanly render gameplay fullscreen
  if (!hasFacecam) {
    return {
      effectiveLayoutMode: 'gameplay_full',
      smartLayout: {
        camera: baseCamera,
        intervals: buildFocusTrackedIntervals(
          analysis,
          clipStart,
          clipEnd,
          'gameplay_full',
          0.9
        ),
        autoDetected: true,
        facecamDetected: false,
        facecamConfidence: analysis.facecam.confidence,
        contentType: analysis.contentType,
      },
    };
  }

  if (requestedMode === 'gameplay_full') {
    return {
      effectiveLayoutMode: 'gameplay_full',
      smartLayout: {
        camera: baseCamera,
        intervals: buildFocusTrackedIntervals(
          analysis,
          clipStart,
          clipEnd,
          'gameplay_full',
          0.92
        ),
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
        camera: baseCamera,
        intervals: [
          {
            start: 0,
            end: Number(duration.toFixed(2)),
            mode: 'camera_full',
            confidence: Math.max(0.65, analysis.facecam.confidence),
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
    return {
      effectiveLayoutMode: 'facecam_gameplay',
      smartLayout: {
        camera: baseCamera,
        intervals: buildFocusTrackedIntervals(
          analysis,
          clipStart,
          clipEnd,
          'stacked',
          Math.max(0.7, analysis.facecam.confidence)
        ),
        autoDetected: true,
        facecamDetected: true,
        facecamConfidence: analysis.facecam.confidence,
        contentType: analysis.contentType,
      },
    };
  }

  // Smart Dynamic Layout: switch smoothly among stacked, gameplay_full, and camera_full per second context
  const secCount = Math.max(1, Math.ceil(duration));
  const perSecModes: Array<'stacked' | 'camera_full' | 'gameplay_full'> = [];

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

    // Pure streamer reaction / speech moment (low gameplay activity + strong reaction or speech) -> Facecam fullscreen
    if (
      motion < 26 &&
      !flash &&
      (faceReact >= 34 || hasSpeech || audioEnergy >= 44)
    ) {
      perSecModes.push('camera_full');
    } else if ((motion >= 58 || flash) && faceReact < 42) {
      // Intense gameplay action without dominant facecam explosion -> Gameplay fullscreen
      perSecModes.push('gameplay_full');
    } else {
      // Gameplay + streamer reaction simultaneously -> Stacked Facecam + Gameplay
      perSecModes.push('stacked');
    }
  }

  // Merge contiguous equal modes and enforce minimum dwell time (>= 2.5s) to prevent jarring rapid cuts
  const grouped: Array<{
    start: number;
    end: number;
    mode: 'stacked' | 'camera_full' | 'gameplay_full';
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
    if (prev && item.end - item.start < 2.5) {
      prev.end = item.end;
    } else {
      smoothed.push({ ...item });
    }
  }

  if (smoothed.length > 1 && smoothed[0].end - smoothed[0].start < 2.5) {
    smoothed[1].start = smoothed[0].start;
    smoothed.shift();
  }

  if (!smoothed.length) {
    smoothed.push({ start: 0, end: duration, mode: 'stacked' });
  } else {
    smoothed[0].start = 0;
    smoothed[smoothed.length - 1].end = Number(duration.toFixed(2));
  }

  const intervals: SmartLayoutInterval[] = smoothed.map((seg) => ({
    start: Number(seg.start.toFixed(2)),
    end: Number(seg.end.toFixed(2)),
    mode: seg.mode,
    confidence: Number(Math.max(0.7, analysis.facecam.confidence).toFixed(2)),
    focus:
      seg.mode === 'camera_full'
        ? undefined
        : computeFocusWindow(analysis, clipStart + seg.start, clipStart + seg.end),
  }));

  return {
    effectiveLayoutMode: 'smart_dynamic',
    smartLayout: {
      camera: baseCamera,
      intervals,
      autoDetected: true,
      facecamDetected: true,
      facecamConfidence: analysis.facecam.confidence,
      contentType: analysis.contentType,
    },
  };
}
