import { clamp } from '../../src/lib/smartLayoutGeometry.ts';
import type {
  SmartLayoutConfig,
  SmartLayoutInterval,
  SmartLayoutIntervalMode,
  SmartLayoutPreset,
  SmartLayoutPrimaryFocus,
  SmartLayoutRegionAdjustment,
} from '../types.ts';
import type {
  SmartLayoutAnalysisTimeline,
  SmartLayoutAnalysisWindow,
} from './SmartLayoutAnalysisEngine.ts';

export interface SmartCompositionOptions {
  preset?: SmartLayoutPreset;
  webcamRatio?: number;
  speakerTopRatio?: number;
  transitionDurationSec?: number;
  minDwellSec?: number;
  hysteresisMargin?: number;
  primaryFocus?: SmartLayoutPrimaryFocus;
  manualOverrides?: SmartLayoutConfig['manualOverrides'];
}

function getEffectivePreset(
  requested: SmartLayoutPreset | undefined,
  analysis: SmartLayoutAnalysisTimeline
): SmartLayoutPreset {
  if (!requested || requested === 'auto') {
    return analysis.recommendedScenario;
  }
  return requested;
}

function averageRoi(
  items: Array<SmartLayoutRegionAdjustment | undefined>,
  fallback: SmartLayoutRegionAdjustment
): SmartLayoutRegionAdjustment {
  const valid = items.filter((item): item is SmartLayoutRegionAdjustment => Boolean(item));
  if (!valid.length) return fallback;
  const n = valid.length;
  const avg = {
    x: Number((valid.reduce((s, r) => s + r.x, 0) / n).toFixed(3)),
    y: Number((valid.reduce((s, r) => s + r.y, 0) / n).toFixed(3)),
    width: Number((valid.reduce((s, r) => s + r.width, 0) / n).toFixed(3)),
    height: Number((valid.reduce((s, r) => s + r.height, 0) / n).toFixed(3)),
  } as SmartLayoutRegionAdjustment;

  const faceCxs = valid.map((r) => r.faceCx).filter((v): v is number => typeof v === 'number');
  const faceCys = valid.map((r) => r.faceCy).filter((v): v is number => typeof v === 'number');
  const faceHs = valid.map((r) => r.faceHeight).filter((v): v is number => typeof v === 'number');
  if (faceCxs.length) {
    avg.faceCx = Number((faceCxs.reduce((a, b) => a + b, 0) / faceCxs.length).toFixed(3));
  }
  if (faceCys.length) {
    avg.faceCy = Number((faceCys.reduce((a, b) => a + b, 0) / faceCys.length).toFixed(3));
  }
  if (faceHs.length) {
    avg.faceHeight = Number((faceHs.reduce((a, b) => a + b, 0) / faceHs.length).toFixed(3));
  }
  return avg;
}

function scoreWindowModes(params: {
  win: SmartLayoutAnalysisWindow;
  effectivePreset: SmartLayoutPreset;
  requestedPreset: SmartLayoutPreset;
  analysis: SmartLayoutAnalysisTimeline;
  primaryFocus: SmartLayoutPrimaryFocus;
}): Array<{ mode: SmartLayoutIntervalMode; score: number; reason: string }> {
  const { win, effectivePreset, requestedPreset, analysis, primaryFocus } = params;
  const nonCornerFaces = analysis.faces.filter((f) => !f.isCornerOverlay);

  // Explicit single fixed layout modes.
  if (requestedPreset === 'single_speaker') {
    return [{ mode: 'single_speaker', score: 1, reason: 'Modo Falante Único' }];
  }
  if (requestedPreset === 'two_speakers') {
    return [{ mode: 'two_speakers', score: 1, reason: 'Modo Dois Falantes' }];
  }
  if (requestedPreset === 'speaker_content') {
    return [{ mode: 'speaker_content', score: 1, reason: 'Modo Falante + Conteúdo' }];
  }
  if (requestedPreset === 'two_speakers_content') {
    return [{ mode: 'two_speakers_content', score: 1, reason: 'Modo 2 Falantes + Conteúdo' }];
  }
  if (requestedPreset === 'webcam_gameplay') {
    if (!analysis.hasWebcam && requestedPreset !== 'webcam_gameplay') {
      return [{ mode: 'gameplay_full', score: 1, reason: 'Gameplay sem webcam' }];
    }
    return [{ mode: 'webcam_gameplay', score: 1, reason: 'Webcam + Gameplay (cover)' }];
  }

  // Smart Gaming Switch (also used by 'auto' when corner webcam detected).
  if (effectivePreset === 'smart_gaming_switch' || (effectivePreset === 'webcam_gameplay' && analysis.hasWebcam)) {
    if (!analysis.hasWebcam) {
      return [{ mode: 'gameplay_full', score: 0.95, reason: 'Gameplay em destaque' }];
    }

    const focusBiasCam = primaryFocus === 'speaker' ? 0.14 : primaryFocus === 'content' ? -0.1 : 0;
    const focusBiasGp = primaryFocus === 'content' ? 0.14 : primaryFocus === 'speaker' ? -0.1 : 0;

    const stackedScore =
      0.58 +
      (win.speechActive ? 0.16 : 0) +
      (win.gameplayMotion >= 18 ? 0.14 : 0) +
      (primaryFocus === 'balanced' ? 0.1 : 0);

    const camFullScore =
      0.28 +
      (win.streamerReactionScore >= 60 ? 0.4 : win.streamerReactionScore >= 42 ? 0.18 : 0) +
      (win.gameplayMotion < 24 && win.speechActive ? 0.34 : 0) +
      focusBiasCam;

    const gpFullScore =
      0.26 +
      (win.gameplayMotion >= 52 && win.streamerReactionScore < 48 ? 0.46 : 0) +
      (win.silenceStreakSec >= 3.2 ? 0.44 : 0) +
      focusBiasGp;

    const candidates: Array<{ mode: SmartLayoutIntervalMode; score: number; reason: string }> = [
      { mode: 'webcam_gameplay', score: stackedScore, reason: 'Streamer falando com gameplay ativa' },
      { mode: 'camera_full', score: camFullScore, reason: 'Reação ou destaque na webcam' },
      { mode: 'gameplay_full', score: gpFullScore, reason: win.silenceStreakSec >= 3.2 ? 'Silêncio prolongado -> foco na gameplay' : 'Ação intensa na gameplay' },
    ];
    return candidates.sort((a, b) => b.score - a.score);
  }

  // Auto podcast / interview / presentation combinations.
  if (effectivePreset === 'two_speakers_content') {
    const contentBoost = win.hasDemonstration || win.contentActivityScore >= 22 ? 0.25 : -0.12;
    const twoContentScore = 0.65 + contentBoost + (primaryFocus === 'content' ? 0.1 : 0);
    const twoOnlyScore = 0.56 + (win.speechActive && !win.hasDemonstration ? 0.2 : 0) + (primaryFocus === 'speaker' ? 0.1 : 0);
    const candidates: Array<{ mode: SmartLayoutIntervalMode; score: number; reason: string }> = [
      { mode: 'two_speakers_content', score: twoContentScore, reason: '2 falantes + conteúdo demonstrado' },
      { mode: 'two_speakers', score: twoOnlyScore, reason: 'Diálogo entre 2 falantes' },
    ];
    return candidates.sort((a, b) => b.score - a.score);
  }

  if (effectivePreset === 'two_speakers') {
    const soloActive = win.activeSpeakerIds.length === 1 && nonCornerFaces.length >= 2;
    const twoScore =
      0.66 +
      (win.activeSpeakerIds.length >= 2 ? 0.22 : 0) +
      (primaryFocus === 'balanced' ? 0.1 : 0);
    const singleScore =
      0.42 +
      (soloActive ? 0.26 : 0) +
      (primaryFocus === 'speaker' ? 0.14 : 0);
    const candidates: Array<{ mode: SmartLayoutIntervalMode; score: number; reason: string }> = [
      { mode: 'two_speakers', score: twoScore, reason: 'Conversa entre 2 participantes' },
      { mode: 'single_speaker', score: singleScore, reason: 'Foco no falante ativo' },
    ];
    return candidates.sort((a, b) => b.score - a.score);
  }

  if (effectivePreset === 'speaker_content') {
    const speakerContentScore =
      0.64 +
      (win.hasDemonstration || win.contentActivityScore >= 18 ? 0.24 : 0) +
      (primaryFocus === 'content' ? 0.1 : 0);
    const soloScore =
      0.5 +
      (!win.hasDemonstration && win.speechActive ? 0.22 : 0) +
      (primaryFocus === 'speaker' ? 0.14 : 0);
    const candidates: Array<{ mode: SmartLayoutIntervalMode; score: number; reason: string }> = [
      { mode: 'speaker_content', score: speakerContentScore, reason: 'Falante + conteúdo apresentado' },
      { mode: 'single_speaker', score: soloScore, reason: 'Falante em tela cheia' },
    ];
    return candidates.sort((a, b) => b.score - a.score);
  }

  if (nonCornerFaces.length === 0 && analysis.hasContentRegion) {
    return [{ mode: 'gameplay_full', score: 0.9, reason: 'Conteúdo visual sem rosto' }];
  }

  return [{ mode: 'single_speaker', score: 0.95, reason: 'Falante principal em tela cheia' }];
}

export function composeSmartLayout(
  analysis: SmartLayoutAnalysisTimeline,
  options: SmartCompositionOptions = {}
): SmartLayoutConfig {
  const requestedPreset: SmartLayoutPreset = options.preset ?? 'auto';
  const effectivePreset = getEffectivePreset(requestedPreset, analysis);
  const webcamRatio = clamp(options.webcamRatio ?? 0.4, 0.25, 0.7);
  const defaultSpeakerTopRatio =
    effectivePreset === 'two_speakers' ? 0.55 : 0.42;
  const speakerTopRatio = clamp(
    options.speakerTopRatio ?? defaultSpeakerTopRatio,
    0.3,
    effectivePreset === 'two_speakers' ? 1.0 : 0.72
  );
  const transitionDurationSec = clamp(options.transitionDurationSec ?? 0.35, 0, 1.2);
  const minDwellSec = clamp(options.minDwellSec ?? 3.0, 1.2, 10.0);
  const hysteresisMargin = clamp(options.hysteresisMargin ?? 0.15, 0.03, 0.45);
  const primaryFocus: SmartLayoutPrimaryFocus = options.primaryFocus ?? 'auto';

  const windows = analysis.windows;
  const durationSec = Math.max(0.5, analysis.durationSec);

  // 1. Per-window mode selection with hysteresis to avoid rapid oscillation.
  const chosenPerWindow: Array<{
    win: SmartLayoutAnalysisWindow;
    mode: SmartLayoutIntervalMode;
    score: number;
    reason: string;
  }> = [];

  let activeMode: SmartLayoutIntervalMode | null = null;
  for (const win of windows) {
    const scored = scoreWindowModes({
      win,
      effectivePreset,
      requestedPreset,
      analysis,
      primaryFocus,
    });
    const best = scored[0];
    if (!activeMode) {
      activeMode = best.mode;
      chosenPerWindow.push({ win, mode: best.mode, score: best.score, reason: best.reason });
      continue;
    }

    const currentCandidate = scored.find((c) => c.mode === activeMode);
    if (!currentCandidate) {
      activeMode = best.mode;
      chosenPerWindow.push({ win, mode: best.mode, score: best.score, reason: best.reason });
      continue;
    }

    if (best.mode !== activeMode && best.score >= currentCandidate.score + hysteresisMargin) {
      activeMode = best.mode;
      chosenPerWindow.push({ win, mode: best.mode, score: best.score, reason: best.reason });
    } else {
      chosenPerWindow.push({
        win,
        mode: activeMode,
        score: currentCandidate.score,
        reason: currentCandidate.reason,
      });
    }
  }

  // 2. Group contiguous equal modes (while splitting if content focus shifts dramatically > 0.16).
  interface SegmentGroup {
    start: number;
    end: number;
    mode: SmartLayoutIntervalMode;
    confidence: number;
    reason: string;
    windows: SmartLayoutAnalysisWindow[];
  }

  const grouped: SegmentGroup[] = [];
  for (const entry of chosenPerWindow) {
    const last = grouped[grouped.length - 1];
    if (last && last.mode === entry.mode) {
      last.end = entry.win.end;
      last.confidence = Math.max(last.confidence, entry.score);
      last.windows.push(entry.win);
    } else {
      grouped.push({
        start: entry.win.start,
        end: entry.win.end,
        mode: entry.mode,
        confidence: entry.score,
        reason: entry.reason,
        windows: [entry.win],
      });
    }
  }

  // 3. Enforce minimum dwell time to guarantee smooth viewer experience.
  const smoothed: SegmentGroup[] = [];
  for (const seg of grouped) {
    const prev = smoothed[smoothed.length - 1];
    const segDur = seg.end - seg.start;
    if (prev && segDur < minDwellSec && grouped.length > 1) {
      prev.end = seg.end;
      prev.windows.push(...seg.windows);
    } else {
      smoothed.push({ ...seg, windows: [...seg.windows] });
    }
  }
  if (smoothed.length > 1 && smoothed[0].end - smoothed[0].start < minDwellSec) {
    smoothed[1].start = smoothed[0].start;
    smoothed[1].windows = [...smoothed[0].windows, ...smoothed[1].windows];
    smoothed.shift();
  }
  // Merge adjacent segments if dwell merging left identical neighbors.
  const merged: SegmentGroup[] = [];
  for (const seg of smoothed) {
    const prev = merged[merged.length - 1];
    if (prev && prev.mode === seg.mode) {
      prev.end = seg.end;
      prev.windows.push(...seg.windows);
    } else {
      merged.push(seg);
    }
  }

  if (!merged.length) {
    merged.push({
      start: 0,
      end: durationSec,
      mode: analysis.hasWebcam ? 'webcam_gameplay' : 'single_speaker',
      confidence: 0.75,
      reason: 'Composição padrão',
      windows,
    });
  } else {
    merged[0].start = 0;
    merged[merged.length - 1].end = Number(durationSec.toFixed(2));
  }

  const nonCornerFaces = analysis.faces.filter((f) => !f.isCornerOverlay);
  const defaultP1: SmartLayoutRegionAdjustment = analysis.hasWebcam
    ? analysis.webcamBox
    : nonCornerFaces[0]
      ? {
          x: clamp(nonCornerFaces[0].cx - 0.2, 0, 0.6),
          y: clamp(nonCornerFaces[0].cy - 0.32, 0, 0.4),
          width: 0.4,
          height: 0.85,
          faceCx: nonCornerFaces[0].cx,
          faceCy: nonCornerFaces[0].cy,
          faceHeight: nonCornerFaces[0].height,
        }
      : {
          x: 0.2,
          y: 0.08,
          width: 0.6,
          height: 0.84,
          faceCx: 0.5,
          faceCy: 0.42,
          faceHeight: 0.24,
        };

  const requiresTwoSpeakers =
    effectivePreset === 'two_speakers' ||
    effectivePreset === 'two_speakers_content' ||
    requestedPreset === 'two_speakers' ||
    requestedPreset === 'two_speakers_content';

  const defaultP2: SmartLayoutRegionAdjustment | undefined = nonCornerFaces[1]
    ? {
        x: clamp(nonCornerFaces[1].cx - 0.2, 0, 0.6),
        y: clamp(nonCornerFaces[1].cy - 0.32, 0, 0.4),
        width: 0.4,
        height: 0.85,
        faceCx: nonCornerFaces[1].cx,
        faceCy: nonCornerFaces[1].cy,
        faceHeight: nonCornerFaces[1].height,
      }
    : requiresTwoSpeakers
      ? {
          x: 0.54,
          y: 0.08,
          width: 0.4,
          height: 0.84,
          faceCx: 0.74,
          faceCy: 0.4,
          faceHeight: 0.24,
        }
      : undefined;

  // 4. Materialize normalized composition regions per interval.
  const intervals: SmartLayoutInterval[] = merged.map((seg) => {
    const p1 = averageRoi(
      seg.windows.map((w) => w.person1),
      defaultP1
    );
    const p2 = defaultP2
      ? averageRoi(
          seg.windows.map((w) => w.person2),
          defaultP2
        )
      : undefined;
    const content = averageRoi(
      seg.windows.map((w) => w.contentRegion),
      analysis.contentRegion
    );

    const activeIds = [
      ...new Set(seg.windows.flatMap((w) => w.activeSpeakerIds)),
    ];

    // When a single_speaker segment falls inside a 2-speaker conversation, pick whichever speaker spoke most!
    let activePersonForSingle = p1;
    if (seg.mode === 'single_speaker' && p2 && activeIds.length === 1 && activeIds[0] === 'person-2') {
      activePersonForSingle = p2;
    }

    const usesWebcamRatio = seg.mode === 'webcam_gameplay' || seg.mode === 'stacked';
    const topRatio =
      seg.mode === 'single_speaker' || seg.mode === 'camera_full'
        ? 1
        : seg.mode === 'gameplay_full'
          ? 0
          : usesWebcamRatio
            ? webcamRatio
            : speakerTopRatio;

    const focusCx =
      seg.mode === 'gameplay_full' || seg.mode === 'webcam_gameplay' || seg.mode === 'speaker_content' || seg.mode === 'two_speakers_content'
        ? content.x + content.width * 0.5
        : activePersonForSingle.faceCx ?? activePersonForSingle.x + activePersonForSingle.width * 0.5;
    const focusCy =
      seg.mode === 'gameplay_full' || seg.mode === 'webcam_gameplay' || seg.mode === 'speaker_content' || seg.mode === 'two_speakers_content'
        ? content.y + content.height * 0.5
        : activePersonForSingle.faceCy ?? activePersonForSingle.y + activePersonForSingle.height * 0.45;

    return {
      start: Number(seg.start.toFixed(2)),
      end: Number(seg.end.toFixed(2)),
      mode: seg.mode,
      confidence: Number(clamp(seg.confidence, 0.5, 0.99).toFixed(2)),
      focus: {
        x: Number(clamp(focusCx, 0.08, 0.92).toFixed(3)),
        y: Number(clamp(focusCy, 0.08, 0.92).toFixed(3)),
        width: Number(clamp(content.width, 0.32, 1).toFixed(3)),
        height: Number(clamp(content.height, 0.35, 1).toFixed(3)),
      },
      regions: {
        topRegion: { y: 0, height: Number(topRatio.toFixed(3)) },
        bottomRegion: { y: Number(topRatio.toFixed(3)), height: Number((1 - topRatio).toFixed(3)) },
        person1: seg.mode === 'single_speaker' ? activePersonForSingle : p1,
        ...(p2 ? { person2: p2 } : {}),
        contentRegion: content,
        splitRatioTop: Number(topRatio.toFixed(3)),
      },
      activeSpeakerIds: activeIds,
      reason: seg.reason,
    };
  });

  return {
    enabled: true,
    preset: requestedPreset,
    camera: {
      x: Number(analysis.webcamBox.x.toFixed(4)),
      y: Number(analysis.webcamBox.y.toFixed(4)),
      width: Number(analysis.webcamBox.width.toFixed(4)),
      height: Number(analysis.webcamBox.height.toFixed(4)),
    },
    webcamRatio,
    speakerTopRatio,
    transitionDurationSec,
    minDwellSec,
    hysteresisMargin,
    primaryFocus,
    manualOverrides: options.manualOverrides,
    intervals,
    autoDetected: true,
    facecamDetected: analysis.hasWebcam,
    facecamConfidence: analysis.webcamConfidence,
    analysisSummary: {
      detectedScenario: analysis.recommendedScenario,
      speakerCount: analysis.speakerCount,
      faceCount: analysis.faces.length,
      hasWebcam: analysis.hasWebcam,
      hasContentRegion: analysis.hasContentRegion,
      usedVisionWorker: analysis.usedVisionWorker,
    },
  };
}
