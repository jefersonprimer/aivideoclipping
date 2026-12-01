import { mapSourceTimeToEditedTime } from '../talking/SmartCutEngine.ts';
import type {
  AutoTransitionConfig,
  AutoTransitionEvent,
  SpeechKeptInterval,
} from '../types.ts';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function resolveEffectiveAutoTransitionEvents(
  config?: AutoTransitionConfig,
  options?: { includeDraft?: boolean }
): AutoTransitionEvent[] {
  if (!config) return [];
  const source =
    options?.includeDraft && config.hasPendingDraft && config.draftEvents
      ? config.draftEvents
      : config.enabled
        ? config.events
        : [];
  return source
    .filter((ev) => ev.enabled && ev.durationSec >= 0.1)
    .sort((a, b) => a.startSec - b.startSec);
}

/**
 * Remaps source-timeline Auto Transitions onto edited Speech Cleanup / Smart Cut timelines
 * and guarantees zero overlapping windows or out-of-bounds timestamps.
 */
export function remapAutoTransitionEventsForCuts(
  events: AutoTransitionEvent[],
  keptIntervals: SpeechKeptInterval[] | undefined,
  editedDurationSec: number
): AutoTransitionEvent[] {
  if (!events.length || editedDurationSec <= 0.4) return [];
  const hasCuts = Boolean(keptIntervals && keptIntervals.length > 1);
  const mapped: AutoTransitionEvent[] = [];

  for (const ev of events) {
    if (!ev.enabled) continue;
    const dur = Number(clamp(ev.durationSec, 0.15, Math.min(1.5, editedDurationSec * 0.35)).toFixed(3));

    if (ev.type === 'fade_in') {
      mapped.push({ ...ev, startSec: 0, durationSec: dur });
      continue;
    }
    if (ev.type === 'fade_out') {
      mapped.push({ ...ev, startSec: Number(editedDurationSec.toFixed(3)), durationSec: dur });
      continue;
    }

    if (hasCuts && keptIntervals) {
      // Preserve transitions anchored at cut seams or inside kept intervals
      const nearKept = keptIntervals.some(
        (iv) =>
          (ev.startSec >= iv.sourceStart - 0.35 && ev.startSec <= iv.sourceEnd + 0.35)
      );
      if (!nearKept) continue;
      const mappedT = clamp(
        mapSourceTimeToEditedTime(ev.startSec, keptIntervals),
        0.2,
        Math.max(0.25, editedDurationSec - 0.2)
      );
      mapped.push({
        ...ev,
        startSec: Number(mappedT.toFixed(3)),
        durationSec: dur,
      });
    } else {
      if (ev.startSec < 0.15 || ev.startSec > editedDurationSec - 0.15) continue;
      mapped.push({
        ...ev,
        startSec: Number(clamp(ev.startSec, 0.2, Math.max(0.25, editedDurationSec - 0.2)).toFixed(3)),
        durationSec: dur,
      });
    }
  }

  return mapped.sort((a, b) => a.startSec - b.startSec);
}

function intensityStrength(intensity: AutoTransitionEvent['intensity']): {
  zoomAmp: number;
  blurSigma: number;
  motionSize: number;
  glowBright: number;
} {
  switch (intensity) {
    case 'subtle':
      return { zoomAmp: 0.1, blurSigma: 4.5, motionSize: 10, glowBright: 0.16 };
    case 'dynamic':
      return { zoomAmp: 0.24, blurSigma: 11, motionSize: 24, glowBright: 0.3 };
    case 'balanced':
    default:
      return { zoomAmp: 0.16, blurSigma: 7.5, motionSize: 16, glowBright: 0.22 };
  }
}

function resolveXfadeName(ev: AutoTransitionEvent): string | null {
  switch (ev.type) {
    case 'cross_dissolve':
      return 'fade';
    case 'film_dissolve':
      return 'dissolve';
    case 'dip_to_black':
      return 'fadeblack';
    case 'dip_to_white':
      return 'fadewhite';
    case 'swipe_left':
      return 'smoothleft';
    case 'swipe_right':
      return 'smoothright';
    case 'slide_up':
      return 'slideup';
    case 'slide_down':
      return 'slidedown';
    case 'soft_blur':
      return 'hblur';
    case 'push_transition':
      if (ev.direction === 'right') return 'slideright';
      if (ev.direction === 'up') return 'slideup';
      if (ev.direction === 'down') return 'slidedown';
      return 'slideleft';
    case 'whip_pan':
      return ev.direction === 'right' ? 'slideright' : 'slideleft';
    default:
      return null;
  }
}

interface MidTransitionWindow {
  ev: AutoTransitionEvent;
  winStart: number;
  winEnd: number;
  cutSec: number;
  dur: number;
}

function computeNonOverlappingMidWindows(
  midEvents: AutoTransitionEvent[],
  durationSec: number
): MidTransitionWindow[] {
  const result: MidTransitionWindow[] = [];
  let cursor = 0.08;

  for (const ev of midEvents) {
    const maxAllowedDur = Math.min(1.5, durationSec * 0.28);
    let dur = clamp(ev.durationSec, 0.15, maxAllowedDur);
    let winStart = ev.startSec - dur / 2;
    let winEnd = ev.startSec + dur / 2;

    if (winStart < cursor) {
      winStart = cursor;
      winEnd = winStart + dur;
    }
    if (winEnd > durationSec - 0.08) {
      winEnd = durationSec - 0.08;
      winStart = Math.max(cursor, winEnd - dur);
    }

    dur = winEnd - winStart;
    if (dur < 0.15) continue;

    const cutSec = Number(((winStart + winEnd) / 2).toFixed(3));
    result.push({
      ev,
      winStart: Number(winStart.toFixed(3)),
      winEnd: Number(winEnd.toFixed(3)),
      cutSec,
      dur: Number(dur.toFixed(3)),
    });
    cursor = winEnd + 0.08;
  }

  return result;
}

/**
 * Generates an FFmpeg filtergraph implementing all 18 Auto Transition effects
 * while preserving exact output timeline length (`durationSec`) so audio, subtitles,
 * emojis, and Auto Hook layers stay 100% synchronized with zero black/frozen frames.
 */
export function buildAutoTransitionsVideoFilters(params: {
  inLabel: string;
  outLabel: string;
  outW: number;
  outH: number;
  durationSec: number;
  autoTransitions?: AutoTransitionConfig;
  keptIntervals?: SpeechKeptInterval[];
  legacyFallbackEnabled?: boolean;
  includeDraft?: boolean;
}): {
  applied: boolean;
  filters: string[];
  activeCount: number;
} {
  const {
    inLabel,
    outLabel,
    outW,
    outH,
    durationSec,
    autoTransitions,
    keptIntervals,
    legacyFallbackEnabled,
    includeDraft,
  } = params;

  const resolved = resolveEffectiveAutoTransitionEvents(autoTransitions, { includeDraft });
  let effectiveEvents = remapAutoTransitionEventsForCuts(resolved, keptIntervals, durationSec);

  if (!effectiveEvents.length && !autoTransitions && legacyFallbackEnabled && durationSec >= 1.2) {
    effectiveEvents = [
      {
        id: 'legacy_fade_in',
        clipId: '',
        startSec: 0,
        durationSec: 0.35,
        type: 'fade_in',
        category: 'basic',
        direction: 'in',
        intensity: 'balanced',
        momentKind: 'clip_start',
        reason: 'Fade in padrão',
        confidence: 1,
        enabled: true,
      },
      {
        id: 'legacy_fade_out',
        clipId: '',
        startSec: durationSec,
        durationSec: 0.35,
        type: 'fade_out',
        category: 'basic',
        direction: 'out',
        intensity: 'balanced',
        momentKind: 'clip_end',
        reason: 'Fade out padrão',
        confidence: 1,
        enabled: true,
      },
    ];
  }

  if (!effectiveEvents.length) {
    return { applied: false, filters: [], activeCount: 0 };
  }

  const fadeInEv = effectiveEvents.find((e) => e.type === 'fade_in');
  const fadeOutEv = effectiveEvents.find((e) => e.type === 'fade_out');
  const midRaw = effectiveEvents.filter((e) => e.type !== 'fade_in' && e.type !== 'fade_out');
  const midWindows = computeNonOverlappingMidWindows(midRaw, durationSec);

  const boundaryFadeFilters: string[] = [];
  if (fadeInEv && durationSec >= 0.8) {
    const d = clamp(fadeInEv.durationSec, 0.15, Math.min(1.5, durationSec * 0.3));
    boundaryFadeFilters.push(`fade=t=in:st=0:d=${d.toFixed(3)}`);
  }
  if (fadeOutEv && durationSec >= 0.9) {
    const d = clamp(fadeOutEv.durationSec, 0.15, Math.min(1.5, durationSec * 0.3));
    const st = Math.max(0.2, durationSec - d);
    boundaryFadeFilters.push(`fade=t=out:st=${st.toFixed(3)}:d=${d.toFixed(3)}`);
  }

  if (!midWindows.length) {
    if (!boundaryFadeFilters.length) {
      return { applied: false, filters: [], activeCount: 0 };
    }
    return {
      applied: true,
      filters: [`${inLabel}${boundaryFadeFilters.join(',')}${outLabel}`],
      activeCount: boundaryFadeFilters.length,
    };
  }

  // Build exact partition of [0..durationSec] across untouched slices and transition windows
  const filters: string[] = [];
  const splitDefs: Array<{ tag: string; build: (splitIn: string) => string[] }> = [];
  const concatInputs: string[] = [];
  let cursor = 0;

  midWindows.forEach((win, idx) => {
    // 1. Untouched slice before this transition window
    if (win.winStart - cursor >= 0.04) {
      const sliceOut = `[tr_keep_${idx}]`;
      const sStart = cursor;
      const sEnd = win.winStart;
      splitDefs.push({
        tag: `[tr_ks_${idx}]`,
        build: (splitIn) => [
          `${splitIn}trim=start=${sStart.toFixed(3)}:end=${sEnd.toFixed(3)},setpts=PTS-STARTPTS,setsar=1${sliceOut}`,
        ],
      });
      concatInputs.push(sliceOut);
    }

    // 2. Transition window [winStart..winEnd] with exact length win.dur
    const trOut = `[tr_fx_${idx}]`;
    const xfadeName = resolveXfadeName(win.ev);
    const strength = intensityStrength(win.ev.intensity);

    if (xfadeName) {
      // Pre-cut half stretched cleanly to win.dur, post-cut half stretched cleanly to win.dur, joined via xfade
      const aSpan = Math.max(0.06, win.cutSec - win.winStart);
      const bSpan = Math.max(0.06, win.winEnd - win.cutSec);
      const aRatio = (win.dur / aSpan).toFixed(5);
      const bRatio = (win.dur / bSpan).toFixed(5);
      const taLabel = `[tr_xa_${idx}]`;
      const tbLabel = `[tr_xb_${idx}]`;

      splitDefs.push({
        tag: `[tr_sa_${idx}]`,
        build: (splitIn) => {
          const blurSuffix =
            win.ev.type === 'whip_pan'
              ? `,avgblur=sizeX=${Math.round(strength.motionSize * 0.9)}:sizeY=1`
              : '';
          return [
            `${splitIn}trim=start=${win.winStart.toFixed(3)}:end=${win.cutSec.toFixed(3)},setpts=(PTS-STARTPTS)*${aRatio}${blurSuffix},tpad=stop_mode=clone:stop_duration=0.25,format=yuv420p${taLabel}`,
          ];
        },
      });
      splitDefs.push({
        tag: `[tr_sb_${idx}]`,
        build: (splitIn) => {
          const filmGrade =
            win.ev.type === 'film_dissolve' ? ',eq=contrast=1.06:saturation=1.08' : '';
          const blurSuffix =
            win.ev.type === 'whip_pan'
              ? `,avgblur=sizeX=${Math.round(strength.motionSize * 0.9)}:sizeY=1`
              : '';
          return [
            `${splitIn}trim=start=${win.cutSec.toFixed(3)}:end=${win.winEnd.toFixed(3)},setpts=(PTS-STARTPTS)*${bRatio}${filmGrade}${blurSuffix},tpad=stop_mode=clone:stop_duration=0.25,format=yuv420p${tbLabel}`,
          ];
        },
      });

      filters.push(
        `${taLabel}${tbLabel}xfade=transition=${xfadeName}:duration=${win.dur.toFixed(3)}:offset=0,trim=duration=${win.dur.toFixed(3)},setpts=PTS-STARTPTS,format=yuv420p,setsar=1${trOut}`
      );
      concatInputs.push(trOut);
    } else if (win.ev.type === 'light_leak') {
      const half = (win.dur * 0.5).toFixed(3);
      splitDefs.push({
        tag: `[tr_ll_${idx}]`,
        build: (splitIn) => [
          `${splitIn}trim=start=${win.winStart.toFixed(3)}:end=${win.winEnd.toFixed(3)},setpts=PTS-STARTPTS,split=2[tr_llb_${idx}][tr_llg_src_${idx}]`,
          `[tr_llg_src_${idx}]eq=brightness=${strength.glowBright.toFixed(2)}:saturation=1.42:gamma_r=1.32:gamma_g=1.10:gamma_b=0.72,gblur=sigma=12,format=yuva420p,fade=t=in:st=0:d=${half}:alpha=1,fade=t=out:st=${half}:d=${half}:alpha=1[tr_llg_${idx}]`,
          `[tr_llb_${idx}][tr_llg_${idx}]overlay=0:0,format=yuv420p,setsar=1${trOut}`,
        ],
      });
      concatInputs.push(trOut);
    } else if (win.ev.type === 'motion_blur') {
      const d = win.dur;
      const b0 = (d * 0.15).toFixed(3);
      const b1 = (d * 0.85).toFixed(3);
      const isVert = win.ev.direction === 'up' || win.ev.direction === 'down';
      const sx = isVert ? 1 : strength.motionSize;
      const sy = isVert ? strength.motionSize : 1;
      splitDefs.push({
        tag: `[tr_mb_${idx}]`,
        build: (splitIn) => [
          `${splitIn}trim=start=${win.winStart.toFixed(3)}:end=${win.winEnd.toFixed(3)},setpts=PTS-STARTPTS,avgblur=sizeX=${sx}:sizeY=${sy}:enable='between(t,${b0},${b1})',format=yuv420p,setsar=1${trOut}`,
        ],
      });
      concatInputs.push(trOut);
    } else {
      // smooth_zoom_in, smooth_zoom_out, zoom_blur
      const d = win.dur;
      const amp = strength.zoomAmp;
      const zoomExpr =
        win.ev.type === 'smooth_zoom_out'
          ? `1+${amp.toFixed(3)}*(1-0.5*(1-cos(PI*min(1,t/${d.toFixed(3)}))))`
          : `1+${amp.toFixed(3)}*0.5*(1-cos(2*PI*min(1,t/${d.toFixed(3)})))`;
      const blurPart =
        win.ev.type === 'zoom_blur'
          ? `,gblur=sigma=${strength.blurSigma.toFixed(1)}:enable='between(t,${(d * 0.18).toFixed(3)},${(d * 0.82).toFixed(3)})'`
          : '';
      splitDefs.push({
        tag: `[tr_zm_${idx}]`,
        build: (splitIn) => [
          `${splitIn}trim=start=${win.winStart.toFixed(3)}:end=${win.winEnd.toFixed(3)},setpts=PTS-STARTPTS,scale=w='trunc(iw*(${zoomExpr})/2)*2':h='trunc(ih*(${zoomExpr})/2)*2':eval=frame:flags=bilinear,crop=${outW}:${outH}:x='(iw-${outW})/2':y='(ih-${outH})/2'${blurPart},format=yuv420p,setsar=1${trOut}`,
        ],
      });
      concatInputs.push(trOut);
    }

    cursor = win.winEnd;
  });

  // Trailing slice after last transition window
  if (durationSec - cursor >= 0.04) {
    const tailOut = `[tr_keep_tail]`;
    const sStart = cursor;
    splitDefs.push({
      tag: `[tr_ks_tail]`,
      build: (splitIn) => [
        `${splitIn}trim=start=${sStart.toFixed(3)}:end=${durationSec.toFixed(3)},setpts=PTS-STARTPTS,setsar=1${tailOut}`,
      ],
    });
    concatInputs.push(tailOut);
  }

  if (!splitDefs.length || !concatInputs.length) {
    return { applied: false, filters: [], activeCount: 0 };
  }

  const splitHeader =
    splitDefs.length === 1
      ? `${inLabel}null${splitDefs[0].tag}`
      : `${inLabel}split=${splitDefs.length}${splitDefs.map((s) => s.tag).join('')}`;

  const builtBranchFilters: string[] = [splitHeader];
  for (const def of splitDefs) {
    builtBranchFilters.push(...def.build(def.tag));
  }
  builtBranchFilters.push(...filters);

  const postConcatLabel = boundaryFadeFilters.length ? '[tr_merged]' : outLabel;
  if (concatInputs.length === 1) {
    builtBranchFilters.push(`${concatInputs[0]}null${postConcatLabel}`);
  } else {
    builtBranchFilters.push(
      `${concatInputs.join('')}concat=n=${concatInputs.length}:v=1:a=0${postConcatLabel}`
    );
  }

  if (boundaryFadeFilters.length) {
    builtBranchFilters.push(`${postConcatLabel}${boundaryFadeFilters.join(',')}${outLabel}`);
  }

  return {
    applied: true,
    filters: builtBranchFilters,
    activeCount: midWindows.length + boundaryFadeFilters.length,
  };
}
