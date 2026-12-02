import { clamp } from '../../src/lib/smartLayoutGeometry.ts';
import type {
  AiAvailableLayoutId,
  AspectRatio,
  FitLayoutCropRatio,
  SmartLayoutConfig,
  SmartLayoutInterval,
  SmartLayoutIntervalMode,
  SmartLayoutPreset,
  SmartLayoutPrimaryFocus,
  SmartLayoutRegionAdjustment,
  SmartLayoutSceneClass,
} from '../types.ts';
import { validateAndRepairSmartLayout } from './LayoutValidator.ts';
import { describeSceneClassPtBr } from './SceneUnderstandingService.ts';
import type {
  SmartLayoutAnalysisTimeline,
  SmartLayoutAnalysisWindow,
} from './SmartLayoutAnalysisEngine.ts';

export interface SmartCompositionOptions {
  preset?: SmartLayoutPreset;
  targetAspectRatio?: AspectRatio;
  allowedAiLayouts?: AiAvailableLayoutId[];
  fitCropRatio?: FitLayoutCropRatio;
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

function isIntervalModeAllowed(
  mode: SmartLayoutIntervalMode,
  allowed?: AiAvailableLayoutId[]
): boolean {
  if (!allowed || allowed.length === 0) return true;
  switch (mode) {
    case 'single_speaker':
      return allowed.includes('fill');
    case 'fit':
      return allowed.includes('fit');
    case 'two_speakers':
      return allowed.includes('split');
    case 'three_speakers':
      return allowed.includes('three');
    case 'four_speakers':
      return allowed.includes('four');
    case 'speaker_content':
    case 'two_speakers_content':
      return allowed.includes('screenshare');
    case 'webcam_gameplay':
    case 'camera_full':
    case 'gameplay_full':
    case 'stacked':
      return allowed.includes('gameplay');
    default:
      return true;
  }
}

function countDistinctRoisInWindow(
  win: SmartLayoutAnalysisWindow,
  hasWebcam: boolean
): number {
  if (typeof win.visibleFaceCount === 'number') {
    return win.visibleFaceCount;
  }
  const rois = [win.person1, win.person2, win.person3, win.person4].filter(
    (r): r is SmartLayoutRegionAdjustment => Boolean(r)
  );
  if (!rois.length) return hasWebcam ? 1 : 0;
  const unique: SmartLayoutRegionAdjustment[] = [];
  for (const r of rois) {
    const cx = r.faceCx ?? r.x + r.width * 0.5;
    const cy = r.faceCy ?? r.y + r.height * 0.42;
    const close = unique.some((u) => {
      const ux = u.faceCx ?? u.x + u.width * 0.5;
      const uy = u.faceCy ?? u.y + u.height * 0.42;
      return Math.hypot(ux - cx, uy - cy) < 0.16;
    });
    if (!close) unique.push(r);
  }
  return unique.length;
}

function requiredFacesForMode(mode: SmartLayoutIntervalMode): number {
  switch (mode) {
    case 'four_speakers':
      return 4;
    case 'three_speakers':
      return 3;
    case 'two_speakers':
    case 'two_speakers_content':
      return 2;
    case 'single_speaker':
    case 'speaker_content':
    case 'camera_full':
    case 'webcam_gameplay':
    case 'stacked':
      return 1;
    default:
      return 0;
  }
}

function buildFallbackCandidatesForAllowed(params: {
  allowed: AiAvailableLayoutId[];
  win: SmartLayoutAnalysisWindow;
  analysis: SmartLayoutAnalysisTimeline;
  facesInWin: number;
}): Array<{ mode: SmartLayoutIntervalMode; score: number; reason: string; eliminatorySafe: boolean }> {
  const { allowed, win, analysis, facesInWin } = params;
  const out: Array<{
    mode: SmartLayoutIntervalMode;
    score: number;
    reason: string;
    eliminatorySafe: boolean;
  }> = [];

  if (allowed.includes('fit')) {
    out.push({
      mode: 'fit',
      score: win.requiresWideFit ? 0.96 : 0.76,
      reason: win.requiresWideFit ? 'Texto ou objeto largo -> Fit 16:9 seguro' : 'Enquadramento Fit permitido',
      eliminatorySafe: true,
    });
  }
  if (allowed.includes('fill') && facesInWin >= 1) {
    out.push({
      mode: 'single_speaker',
      score: facesInWin <= 1 ? 0.88 : 0.72,
      reason: 'Falante em tela cheia (Fill)',
      eliminatorySafe: !win.requiresWideFit,
    });
  }
  if (allowed.includes('screenshare') && facesInWin >= 1) {
    const scMode: SmartLayoutIntervalMode =
      facesInWin >= 2 ? 'two_speakers_content' : 'speaker_content';
    out.push({
      mode: scMode,
      score: win.hasDemonstration ? 0.85 : 0.62,
      reason: facesInWin >= 2 ? 'Split + Screenshare' : 'Falante + Screenshare',
      eliminatorySafe: !win.requiresWideFit,
    });
  }
  if (allowed.includes('split') && facesInWin >= 2) {
    out.push({
      mode: 'two_speakers',
      score: 0.82,
      reason: 'Divisão entre 2 falantes (Split)',
      eliminatorySafe: !win.requiresWideFit,
    });
  }
  if (allowed.includes('three') && facesInWin >= 3) {
    out.push({
      mode: 'three_speakers',
      score: 0.84,
      reason: 'Layout 3 pessoas (1+2)',
      eliminatorySafe: !win.requiresWideFit,
    });
  }
  if (allowed.includes('four') && facesInWin >= 4) {
    out.push({
      mode: 'four_speakers',
      score: 0.86,
      reason: 'Grade 4 pessoas (Four)',
      eliminatorySafe: !win.requiresWideFit,
    });
  }
  if (allowed.includes('gameplay')) {
    out.push({
      mode: analysis.hasWebcam ? 'webcam_gameplay' : 'gameplay_full',
      score: analysis.hasWebcam ? 0.82 : win.requiresWideFit ? 0.4 : 0.6,
      reason: analysis.hasWebcam ? 'Webcam + Gameplay' : 'Gameplay / Conteúdo cheio',
      eliminatorySafe: analysis.hasWebcam || !win.requiresWideFit,
    });
  }
  if (!out.length) {
    // User restricted allowedAiLayouts tightly; pick best available layout cleanly.
    if (allowed.includes('fill')) {
      out.push({ mode: 'single_speaker', score: 0.7, reason: 'Fill permitido', eliminatorySafe: true });
    } else if (allowed.includes('fit')) {
      out.push({ mode: 'fit', score: 0.7, reason: 'Fit permitido', eliminatorySafe: true });
    } else if (allowed.includes('gameplay')) {
      out.push({
        mode: analysis.hasWebcam ? 'webcam_gameplay' : 'gameplay_full',
        score: 0.7,
        reason: 'Gameplay permitido',
        eliminatorySafe: true,
      });
    }
  }
  return out.sort((a, b) => b.score - a.score);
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

function averageOptionalRoi(
  items: Array<SmartLayoutRegionAdjustment | undefined>,
  fallback?: SmartLayoutRegionAdjustment
): SmartLayoutRegionAdjustment | undefined {
  const valid = items.filter((item): item is SmartLayoutRegionAdjustment => Boolean(item));
  if (!valid.length) return fallback;
  return averageRoi(valid, valid[0]);
}

function scoreWindowModes(params: {
  win: SmartLayoutAnalysisWindow;
  effectivePreset: SmartLayoutPreset;
  requestedPreset: SmartLayoutPreset;
  analysis: SmartLayoutAnalysisTimeline;
  primaryFocus: SmartLayoutPrimaryFocus;
  allowedAiLayouts?: AiAvailableLayoutId[];
}): Array<{
  mode: SmartLayoutIntervalMode;
  score: number;
  reason: string;
  eliminatorySafe: boolean;
}> {
  const { win, effectivePreset, requestedPreset, analysis, primaryFocus, allowedAiLayouts } = params;
  const nonCornerFaces = analysis.faces.filter((f) => !f.isCornerOverlay);
  const facesInWin = countDistinctRoisInWindow(win, analysis.hasWebcam);

  const finalize = (
    raw: Array<{ mode: SmartLayoutIntervalMode; score: number; reason: string; eliminatorySafe?: boolean }>
  ) => {
    const withSafety = raw.map((c) => ({
      ...c,
      eliminatorySafe:
        c.eliminatorySafe !== undefined
          ? c.eliminatorySafe
          : requestedPreset !== 'auto' ||
            (facesInWin >= requiredFacesForMode(c.mode) &&
              (!win.requiresWideFit || c.mode === 'fit')),
    }));
    const filtered = withSafety.filter((c) => isIntervalModeAllowed(c.mode, allowedAiLayouts));
    if (filtered.length > 0) {
      return filtered.sort((a, b) => b.score - a.score);
    }
    if (allowedAiLayouts && allowedAiLayouts.length > 0) {
      return buildFallbackCandidatesForAllowed({
        allowed: allowedAiLayouts,
        win,
        analysis,
        facesInWin,
      });
    }
    return withSafety.sort((a, b) => b.score - a.score);
  };

  // Explicit fixed layout presets when user explicitly overrides auto mode in the editor.
  if (requestedPreset === 'single_speaker') {
    return finalize([{ mode: 'single_speaker', score: 1, reason: 'Modo Falante Único (Fill)' }]);
  }
  if (requestedPreset === 'fit') {
    return finalize([{ mode: 'fit', score: 1, reason: 'Modo Fit (quadro inteiro)' }]);
  }
  if (requestedPreset === 'two_speakers') {
    return finalize([{ mode: 'two_speakers', score: 1, reason: 'Modo Dois Falantes (Split)' }]);
  }
  if (requestedPreset === 'three_speakers') {
    return finalize([{ mode: 'three_speakers', score: 1, reason: 'Modo Três Falantes (1+2)' }]);
  }
  if (requestedPreset === 'four_speakers') {
    return finalize([{ mode: 'four_speakers', score: 1, reason: 'Modo Quatro Falantes (2×2)' }]);
  }
  if (requestedPreset === 'speaker_content') {
    return finalize([{ mode: 'speaker_content', score: 1, reason: 'Modo Falante + Tela' }]);
  }
  if (requestedPreset === 'two_speakers_content') {
    return finalize([{ mode: 'two_speakers_content', score: 1, reason: 'Modo 2 Falantes + Tela' }]);
  }
  if (requestedPreset === 'webcam_gameplay') {
    if (!analysis.hasWebcam) {
      return finalize([{ mode: 'gameplay_full', score: 1, reason: 'Gameplay sem webcam' }]);
    }
    return finalize([{ mode: 'webcam_gameplay', score: 1, reason: 'Webcam + Gameplay' }]);
  }

  // Smart Gaming Switch (also active in auto mode when genuine corner PIP webcam is confirmed).
  if (
    effectivePreset === 'smart_gaming_switch' ||
    (requestedPreset === 'auto' && analysis.hasWebcam)
  ) {
    if (!analysis.hasWebcam) {
      return finalize([{ mode: 'gameplay_full', score: 0.95, reason: 'Gameplay em destaque' }]);
    }

    const focusBiasCam = primaryFocus === 'speaker' ? 0.14 : primaryFocus === 'content' ? -0.1 : 0;
    const focusBiasGp = primaryFocus === 'content' ? 0.14 : primaryFocus === 'speaker' ? -0.1 : 0;

    const stackedScore =
      0.6 +
      (win.speechActive ? 0.16 : 0) +
      (win.gameplayMotion >= 18 ? 0.14 : 0) +
      (primaryFocus === 'balanced' ? 0.1 : 0);

    const camFullScore =
      0.28 +
      (win.streamerReactionScore >= 60 ? 0.42 : win.streamerReactionScore >= 42 ? 0.18 : 0) +
      (win.gameplayMotion < 24 && win.speechActive ? 0.34 : 0) +
      focusBiasCam;

    const gpFullScore =
      0.26 +
      (win.gameplayMotion >= 52 && win.streamerReactionScore < 48 ? 0.46 : 0) +
      (win.silenceStreakSec >= 3.2 ? 0.44 : 0) +
      focusBiasGp;

    return finalize([
      { mode: 'webcam_gameplay', score: stackedScore, reason: 'Streamer falando com gameplay ativa' },
      { mode: 'camera_full', score: camFullScore, reason: 'Reação ou fala direta na webcam' },
      {
        mode: 'gameplay_full',
        score: gpFullScore,
        reason:
          win.silenceStreakSec >= 3.2
            ? 'Silêncio prolongado -> foco na gameplay'
            : 'Ação intensa na gameplay',
      },
    ]);
  }

  // AI Dynamic Layout Engine (requestedPreset === 'auto'):
  // Step 1: Scene-Understanding & Eliminatory Framing Fit Gate.
  if (requestedPreset === 'auto') {
    const demo = win.hasDemonstration;
    const wideFitNeeded = Boolean(
      win.requiresWideFit ||
        win.sceneClass === 'H_presentation_text' ||
        win.sceneClass === 'G_object_demo'
    );
    const soloMonologueExtended =
      (facesInWin === 2 || facesInWin === 3) &&
      win.speechActive &&
      win.activeSpeakerIds.length === 1 &&
      (win.soloSpeakerStreakSec ?? 0) > 4.0 &&
      !demo;

    const candidates: Array<{
      mode: SmartLayoutIntervalMode;
      score: number;
      reason: string;
      eliminatorySafe: boolean;
    }> = [];

    // Wide content / horizontal text / article / slide / person showing object -> strictly prefer 16:9 Fit!
    if (wideFitNeeded) {
      const wideReason =
        win.geminiReason ||
        (win.sceneClass === 'G_object_demo' || win.isObjectDemo
          ? 'Pessoa mostrando objeto — Fit preserva mãos e objeto'
          : 'Artigo, texto ou tela larga — Fit 16:9 preserva legibilidade');
      candidates.push({
        mode: 'fit',
        score: 0.97,
        reason: wideReason,
        eliminatorySafe: true,
      });
      if (facesInWin === 1 && demo) {
        candidates.push({
          mode: 'speaker_content',
          score: 0.7,
          reason: 'Falante + conteúdo apresentado (Screenshare)',
          eliminatorySafe: false,
        });
      }
      if (facesInWin >= 1) {
        candidates.push({
          mode: 'single_speaker',
          score: 0.45,
          reason: 'Falante único (Fill)',
          eliminatorySafe: false,
        });
      }
      return finalize(candidates);
    }

    // Standard Fit baseline candidate
    candidates.push({
      mode: 'fit',
      score: facesInWin === 0 ? 0.92 : 0.4,
      reason:
        facesInWin === 0
          ? win.geminiReason || 'Conteúdo visual sem rosto -> quadro completo (Fit)'
          : 'Quadro completo (Fit)',
      eliminatorySafe: true,
    });

    // Eliminatory gating: NEVER offer 4-panel if <4 faces, 3-panel if <3 faces, Split if <2 faces!
    if (facesInWin >= 4) {
      candidates.push(
        {
          mode: 'four_speakers',
          score: 0.95,
          reason: win.geminiReason || '4 participantes distintos ativos (Grid 2×2)',
          eliminatorySafe: true,
        },
        {
          mode: 'three_speakers',
          score: 0.72,
          reason: '3 participantes em destaque (1+2)',
          eliminatorySafe: true,
        },
        {
          mode: 'two_speakers',
          score: 0.6,
          reason: '2 participantes principais (Split)',
          eliminatorySafe: true,
        },
        {
          mode: 'single_speaker',
          score: 0.48,
          reason: 'Foco no falante ativo (Fill)',
          eliminatorySafe: true,
        }
      );
    } else if (facesInWin === 3) {
      candidates.push(
        {
          mode: 'three_speakers',
          score: soloMonologueExtended ? 0.68 : 0.93,
          reason: win.geminiReason || '3 participantes em conversa (1 no topo + 2 na base)',
          eliminatorySafe: true,
        },
        {
          mode: 'two_speakers',
          score: 0.64,
          reason: '2 participantes principais (Split)',
          eliminatorySafe: true,
        },
        {
          mode: 'single_speaker',
          score: soloMonologueExtended ? 0.94 : 0.5,
          reason: soloMonologueExtended
            ? '1 falante ativo por >4s -> foco Fill em quem fala'
            : 'Foco no falante ativo (Fill)',
          eliminatorySafe: true,
        }
      );
    } else if (facesInWin === 2) {
      if (demo) {
        candidates.push(
          {
            mode: 'two_speakers_content',
            score: 0.91 + (primaryFocus === 'content' ? 0.05 : 0),
            reason: win.geminiReason || '2 falantes + compartilhamento de tela',
            eliminatorySafe: true,
          },
          {
            mode: 'speaker_content',
            score: 0.7,
            reason: 'Falante ativo + compartilhamento de tela',
            eliminatorySafe: true,
          },
          {
            mode: 'two_speakers',
            score: 0.64,
            reason: 'Conversa entre 2 pessoas (Split)',
            eliminatorySafe: true,
          },
          {
            mode: 'single_speaker',
            score: 0.5,
            reason: 'Falante ativo em tela cheia (Fill)',
            eliminatorySafe: true,
          }
        );
      } else {
        const focusSolo =
          soloMonologueExtended || (primaryFocus === 'speaker' && win.activeSpeakerIds.length === 1);
        candidates.push(
          {
            mode: 'two_speakers',
            score: (focusSolo ? 0.68 : 0.91) + (primaryFocus === 'balanced' ? 0.05 : 0),
            reason: win.geminiReason || 'Diálogo ativo entre 2 participantes (Split)',
            eliminatorySafe: true,
          },
          {
            mode: 'single_speaker',
            score: (focusSolo ? 0.94 : 0.62) + (primaryFocus === 'speaker' ? 0.12 : 0),
            reason: soloMonologueExtended
              ? '1 falante ativo por >4s -> foco Fill em quem fala'
              : 'Falante ativo em tela cheia (Fill)',
            eliminatorySafe: true,
          }
        );
      }
    } else if (facesInWin === 1) {
      if (demo) {
        candidates.push(
          {
            mode: 'speaker_content',
            score: 0.91 + (primaryFocus === 'content' ? 0.05 : 0),
            reason: win.geminiReason || 'Falante no topo + tela compartilhada embaixo',
            eliminatorySafe: true,
          },
          {
            mode: 'single_speaker',
            score: 0.66 + (primaryFocus === 'speaker' ? 0.16 : 0),
            reason: 'Falante em tela cheia (Fill)',
            eliminatorySafe: true,
          }
        );
      } else {
        candidates.push({
          mode: 'single_speaker',
          score: 0.95,
          reason: win.geminiReason || '1 pessoa falando -> Fill 9:16 centralizado',
          eliminatorySafe: true,
        });
      }
    } else {
      // 0 faces: only use gameplay_full if genuine high-motion gameplay without readable wide text!
      const genuineGameplayNoFace =
        win.gameplayMotion >= 42 && (win.wideTextScore ?? 0) < 0.35 && !win.requiresWideFit;
      candidates.push({
        mode: 'gameplay_full',
        score: genuineGameplayNoFace ? 0.93 : 0.56,
        reason: win.geminiReason || 'Ação intensa / gameplay sem texto largo',
        eliminatorySafe: genuineGameplayNoFace,
      });
    }

    return finalize(candidates);
  }

  // Fallback for composite presets outside 'auto'
  if (effectivePreset === 'two_speakers_content') {
    const contentBoost = win.hasDemonstration || win.contentActivityScore >= 22 ? 0.25 : -0.12;
    return finalize([
      {
        mode: 'two_speakers_content',
        score: 0.65 + contentBoost + (primaryFocus === 'content' ? 0.1 : 0),
        reason: '2 falantes + conteúdo demonstrado',
      },
      {
        mode: 'two_speakers',
        score:
          0.56 +
          (win.speechActive && !win.hasDemonstration ? 0.2 : 0) +
          (primaryFocus === 'speaker' ? 0.1 : 0),
        reason: 'Diálogo entre 2 falantes',
      },
    ]);
  }

  if (effectivePreset === 'speaker_content') {
    return finalize([
      {
        mode: 'speaker_content',
        score:
          0.64 +
          (win.hasDemonstration || win.contentActivityScore >= 18 ? 0.24 : 0) +
          (primaryFocus === 'content' ? 0.1 : 0),
        reason: 'Falante + conteúdo apresentado',
      },
      {
        mode: 'single_speaker',
        score:
          0.5 +
          (!win.hasDemonstration && win.speechActive ? 0.22 : 0) +
          (primaryFocus === 'speaker' ? 0.14 : 0),
        reason: 'Falante em tela cheia',
      },
    ]);
  }

  if (nonCornerFaces.length === 0 && analysis.hasContentRegion) {
    return finalize([{ mode: 'fit', score: 0.9, reason: 'Conteúdo visual completo (Fit 16:9)' }]);
  }

  return finalize([{ mode: 'single_speaker', score: 0.95, reason: 'Falante principal em tela cheia' }]);
}

export function composeSmartLayout(
  analysis: SmartLayoutAnalysisTimeline,
  options: SmartCompositionOptions = {}
): SmartLayoutConfig {
  const requestedPreset: SmartLayoutPreset = options.preset ?? 'auto';
  const effectivePreset = getEffectivePreset(requestedPreset, analysis);
  const webcamRatio = clamp(options.webcamRatio ?? 0.4, 0.25, 0.7);
  const defaultSpeakerTopRatio =
    requestedPreset === 'two_speakers'
      ? 0.55
      : requestedPreset === 'auto'
        ? 0.5
        : effectivePreset === 'two_speakers'
          ? 0.5
          : 0.42;
  const speakerTopRatio = clamp(
    options.speakerTopRatio ?? defaultSpeakerTopRatio,
    0.3,
    effectivePreset === 'two_speakers' || requestedPreset === 'auto' ? 1.0 : 0.72
  );
  const transitionDurationSec = clamp(options.transitionDurationSec ?? 0.35, 0, 1.2);
  const minDwellSec = clamp(options.minDwellSec ?? 2.0, 1.2, 10.0);
  const hysteresisMargin = clamp(options.hysteresisMargin ?? 0.15, 0.03, 0.45);
  const primaryFocus: SmartLayoutPrimaryFocus = options.primaryFocus ?? 'auto';

  const windows = analysis.windows;
  const durationSec = Math.max(0.5, analysis.durationSec);

  // 1. Per-window mode selection with eliminatory safety bypass + hysteresis damping.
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
      allowedAiLayouts: options.allowedAiLayouts,
    });
    const best = scored[0];
    if (!activeMode) {
      activeMode = best.mode;
      chosenPerWindow.push({ win, mode: best.mode, score: best.score, reason: best.reason });
      continue;
    }

    const currentCandidate = scored.find((c) => c.mode === activeMode);
    if (!currentCandidate || !currentCandidate.eliminatorySafe) {
      // Bypass hysteresis immediately if activeMode violates an eliminatory rule (e.g. shot cut from 2 faces -> 1 face or wide text)!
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

  // 2. Group contiguous equal modes, splitting whenever a single-focus shot cuts or pans to a distant subject.
  const isSingleFocusMode = (mode: SmartLayoutIntervalMode): boolean =>
    mode === 'single_speaker' ||
    mode === 'speaker_content' ||
    mode === 'camera_full' ||
    mode === 'gameplay_full';

  const getWindowAnchor = (
    win: SmartLayoutAnalysisWindow,
    mode: SmartLayoutIntervalMode
  ): { speakerId?: string; cx: number } => {
    if (mode === 'gameplay_full' || mode === 'fit') {
      const cr = win.contentRegion;
      return { cx: cr ? cr.x + cr.width * 0.5 : 0.5 };
    }
    const primaryId = win.activeSpeakerIds[0];
    const roi =
      primaryId === 'person-2' && win.person2
        ? win.person2
        : primaryId === 'person-3' && win.person3
          ? win.person3
          : primaryId === 'person-4' && win.person4
            ? win.person4
            : win.person1;
    const cx = roi ? roi.faceCx ?? roi.x + roi.width * 0.5 : 0.5;
    return { speakerId: primaryId, cx };
  };

  interface SegmentGroup {
    start: number;
    end: number;
    mode: SmartLayoutIntervalMode;
    confidence: number;
    reason: string;
    windows: SmartLayoutAnalysisWindow[];
    anchorCxSum: number;
    anchorCount: number;
    anchorSpeakerId?: string;
  }

  const groupAnchorCx = (seg: SegmentGroup): number =>
    seg.anchorCount > 0 ? seg.anchorCxSum / seg.anchorCount : 0.5;

  const grouped: SegmentGroup[] = [];
  for (const entry of chosenPerWindow) {
    const last = grouped[grouped.length - 1];
    const anchor = getWindowAnchor(entry.win, entry.mode);
    let canExtendLast = Boolean(last && last.mode === entry.mode);

    if (canExtendLast && last && isSingleFocusMode(entry.mode)) {
      const meanCx = groupAnchorCx(last);
      const dx = Math.abs(anchor.cx - meanCx);
      const speakerSwitched = Boolean(
        anchor.speakerId &&
          last.anchorSpeakerId &&
          anchor.speakerId !== last.anchorSpeakerId &&
          dx >= 0.08
      );
      const sceneCutJump = entry.win.isSceneCut && dx >= 0.09;
      const sustainedPan = dx >= 0.12 && entry.win.start - last.start >= 1.4;
      if (speakerSwitched || sceneCutJump || sustainedPan) {
        canExtendLast = false;
      }
    }

    if (canExtendLast && last) {
      last.end = entry.win.end;
      last.confidence = Math.max(last.confidence, entry.score);
      last.windows.push(entry.win);
      last.anchorCxSum += anchor.cx;
      last.anchorCount += 1;
    } else {
      grouped.push({
        start: entry.win.start,
        end: entry.win.end,
        mode: entry.mode,
        confidence: entry.score,
        reason: entry.reason,
        windows: [entry.win],
        anchorCxSum: anchor.cx,
        anchorCount: 1,
        anchorSpeakerId: anchor.speakerId,
      });
    }
  }

  // 3. Enforce minimum dwell time on aesthetic layout switches, while preserving hard scene-cut & wide-fit transitions.
  const canMergeSegments = (a: SegmentGroup, b: SegmentGroup): boolean => {
    if (requestedPreset !== 'auto') return true;
    const reqFaces = requiredFacesForMode(a.mode);
    if (reqFaces >= 2) {
      const bMinFaces = Math.min(...b.windows.map((w) => countDistinctRoisInWindow(w, analysis.hasWebcam)));
      if (bMinFaces < reqFaces) return false;
    }
    if (a.mode !== 'fit' && b.windows.some((w) => w.requiresWideFit)) {
      return false;
    }
    return true;
  };

  const smoothed: SegmentGroup[] = [];
  for (const seg of grouped) {
    const prev = smoothed[smoothed.length - 1];
    const segDur = seg.end - seg.start;
    const isDistinctSpatialCut =
      prev &&
      isSingleFocusMode(prev.mode) &&
      isSingleFocusMode(seg.mode) &&
      Math.abs(groupAnchorCx(prev) - groupAnchorCx(seg)) >= 0.13 &&
      segDur >= 0.9;

    if (
      prev &&
      segDur < minDwellSec &&
      grouped.length > 1 &&
      !isDistinctSpatialCut &&
      canMergeSegments(prev, seg)
    ) {
      prev.end = seg.end;
      prev.windows.push(...seg.windows);
      prev.anchorCxSum += seg.anchorCxSum;
      prev.anchorCount += seg.anchorCount;
    } else {
      smoothed.push({ ...seg, windows: [...seg.windows] });
    }
  }
  if (smoothed.length > 1 && smoothed[0].end - smoothed[0].start < minDwellSec) {
    const first = smoothed[0];
    const second = smoothed[1];
    const isDistinctFirstCut =
      isSingleFocusMode(first.mode) &&
      isSingleFocusMode(second.mode) &&
      Math.abs(groupAnchorCx(first) - groupAnchorCx(second)) >= 0.13 &&
      first.end - first.start >= 0.9;
    if (!isDistinctFirstCut && canMergeSegments(second, first)) {
      second.start = first.start;
      second.windows = [...first.windows, ...second.windows];
      second.anchorCxSum += first.anchorCxSum;
      second.anchorCount += first.anchorCount;
      smoothed.shift();
    }
  }
  const merged: SegmentGroup[] = [];
  for (const seg of smoothed) {
    const prev = merged[merged.length - 1];
    const sameAnchor =
      !isSingleFocusMode(seg.mode) ||
      (prev && Math.abs(groupAnchorCx(prev) - groupAnchorCx(seg)) < 0.09);
    if (prev && prev.mode === seg.mode && sameAnchor) {
      prev.end = seg.end;
      prev.windows.push(...seg.windows);
      prev.anchorCxSum += seg.anchorCxSum;
      prev.anchorCount += seg.anchorCount;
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
      anchorCxSum: 0.5,
      anchorCount: 1,
    });
  } else {
    merged[0].start = 0;
    merged[merged.length - 1].end = Number(durationSec.toFixed(2));
  }

  const nonCornerFaces = analysis.faces.filter((f) => !f.isCornerOverlay);
  const makeFaceFallback = (idx: number, defaultCx: number): SmartLayoutRegionAdjustment => {
    const f = nonCornerFaces[idx];
    if (f) {
      return {
        x: clamp(f.cx - 0.2, 0, 0.6),
        y: clamp(f.cy - 0.32, 0, 0.4),
        width: 0.4,
        height: 0.85,
        faceCx: f.cx,
        faceCy: f.cy,
        faceHeight: f.height,
      };
    }
    return {
      x: clamp(defaultCx - 0.2, 0, 0.6),
      y: 0.08,
      width: 0.4,
      height: 0.84,
      faceCx: defaultCx,
      faceCy: 0.4,
      faceHeight: 0.24,
    };
  };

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

  // NEVER synthesize phantom face boxes in 'auto' mode — only synthesize fallbacks when user explicitly picks a multi-panel fixed preset!
  const explicitMultiPreset = requestedPreset !== 'auto';
  const defaultP2: SmartLayoutRegionAdjustment | undefined = nonCornerFaces[1]
    ? makeFaceFallback(1, 0.74)
    : explicitMultiPreset &&
        (requestedPreset === 'two_speakers' ||
          requestedPreset === 'two_speakers_content' ||
          requestedPreset === 'three_speakers' ||
          requestedPreset === 'four_speakers')
      ? makeFaceFallback(1, 0.74)
      : undefined;
  const defaultP3: SmartLayoutRegionAdjustment | undefined = nonCornerFaces[2]
    ? makeFaceFallback(2, 0.35)
    : explicitMultiPreset &&
        (requestedPreset === 'three_speakers' || requestedPreset === 'four_speakers')
      ? makeFaceFallback(2, 0.35)
      : undefined;
  const defaultP4: SmartLayoutRegionAdjustment | undefined = nonCornerFaces[3]
    ? makeFaceFallback(3, 0.72)
    : explicitMultiPreset && requestedPreset === 'four_speakers'
      ? makeFaceFallback(3, 0.72)
      : undefined;

  // 4. Materialize normalized composition regions + adaptive ratios + scene classification per interval.
  const rawIntervals: SmartLayoutInterval[] = merged.map((seg) => {
    const p1 = averageRoi(
      seg.windows.map((w) => w.person1),
      defaultP1
    );
    const p2 = averageOptionalRoi(
      seg.windows.map((w) => w.person2),
      defaultP2
    );
    const p3 = averageOptionalRoi(
      seg.windows.map((w) => w.person3),
      defaultP3
    );
    const p4 = averageOptionalRoi(
      seg.windows.map((w) => w.person4),
      defaultP4
    );
    const content = averageRoi(
      seg.windows.map((w) => w.contentRegion),
      analysis.contentRegion
    );

    const activeCounts = new Map<string, number>();
    for (const w of seg.windows) {
      for (const spId of w.activeSpeakerIds) {
        activeCounts.set(spId, (activeCounts.get(spId) ?? 0) + 1);
      }
    }
    const activeIds = [...activeCounts.keys()];
    const dominantSpeakerId = [...activeCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];

    // When a single-focus segment falls inside a multi-speaker conversation, center on whichever speaker spoke most!
    let activePersonForSingle = p1;
    if (
      (seg.mode === 'single_speaker' || seg.mode === 'speaker_content') &&
      dominantSpeakerId
    ) {
      if (dominantSpeakerId === 'person-2' && p2) activePersonForSingle = p2;
      else if (dominantSpeakerId === 'person-3' && p3) activePersonForSingle = p3;
      else if (dominantSpeakerId === 'person-4' && p4) activePersonForSingle = p4;
    }

    // For 3-person 1+2 layout, promote the dominant speaker to person1 (top full-width panel) and place the other 2 on bottom!
    let threeTop = p1;
    let threeBotLeft = p2;
    let threeBotRight = p3;
    if (seg.mode === 'three_speakers' && p2 && p3) {
      if (dominantSpeakerId === 'person-2') {
        threeTop = p2;
        threeBotLeft = p1;
        threeBotRight = p3;
      } else if (dominantSpeakerId === 'person-3') {
        threeTop = p3;
        threeBotLeft = p1;
        threeBotRight = p2;
      }
    }

    // Adaptive space allocation based on content & scene role
    const avgWideScore =
      seg.windows.reduce((s, w) => s + (w.wideTextScore ?? 0), 0) / Math.max(1, seg.windows.length);
    const usesWebcamRatio = seg.mode === 'webcam_gameplay' || seg.mode === 'stacked';
    const adaptiveScreenshareTop =
      options.speakerTopRatio ??
      (avgWideScore >= 0.45 ? 0.3 : primaryFocus === 'speaker' ? 0.4 : 0.35);

    const topRatio =
      seg.mode === 'single_speaker' || seg.mode === 'camera_full' || seg.mode === 'fit'
        ? 1
        : seg.mode === 'gameplay_full'
          ? 0
          : usesWebcamRatio
            ? webcamRatio
            : seg.mode === 'speaker_content' || seg.mode === 'two_speakers_content'
              ? clamp(adaptiveScreenshareTop, 0.28, 0.46)
              : seg.mode === 'three_speakers'
                ? clamp(options.speakerTopRatio ?? 0.44, 0.36, 0.54)
                : seg.mode === 'four_speakers'
                  ? 0.5
                  : speakerTopRatio;

    const focusCx =
      seg.mode === 'fit'
        ? 0.5
        : seg.mode === 'gameplay_full' ||
            seg.mode === 'webcam_gameplay' ||
            seg.mode === 'speaker_content' ||
            seg.mode === 'two_speakers_content'
          ? content.x + content.width * 0.5
          : activePersonForSingle.faceCx ?? activePersonForSingle.x + activePersonForSingle.width * 0.5;
    const focusCy =
      seg.mode === 'fit'
        ? 0.5
        : seg.mode === 'gameplay_full' ||
            seg.mode === 'webcam_gameplay' ||
            seg.mode === 'speaker_content' ||
            seg.mode === 'two_speakers_content'
          ? content.y + content.height * 0.5
          : activePersonForSingle.faceCy ?? activePersonForSingle.y + activePersonForSingle.height * 0.45;

    const sceneClassCounts = new Map<SmartLayoutSceneClass, number>();
    for (const w of seg.windows) {
      if (w.sceneClass) {
        sceneClassCounts.set(w.sceneClass, (sceneClassCounts.get(w.sceneClass) ?? 0) + 1);
      }
    }
    const segSceneClass =
      [...sceneClassCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'A_solo_speaker';
    const segVisibleFaces = Math.round(
      seg.windows.reduce((s, w) => s + countDistinctRoisInWindow(w, analysis.hasWebcam), 0) /
        Math.max(1, seg.windows.length)
    );
    const fitsVerticalSafe = !seg.windows.some((w) => w.requiresWideFit);

    return {
      start: Number(seg.start.toFixed(2)),
      end: Number(seg.end.toFixed(2)),
      mode: seg.mode,
      sceneClass: segSceneClass,
      visibleFaceCount: segVisibleFaces,
      fitsVerticalSafe,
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
        person1:
          seg.mode === 'single_speaker' || seg.mode === 'speaker_content'
            ? activePersonForSingle
            : seg.mode === 'three_speakers'
              ? threeTop
              : p1,
        ...(seg.mode === 'three_speakers'
          ? {
              ...(threeBotLeft ? { person2: threeBotLeft } : {}),
              ...(threeBotRight ? { person3: threeBotRight } : {}),
            }
          : {
              ...(p2 ? { person2: p2 } : {}),
              ...(p3 ? { person3: p3 } : {}),
            }),
        ...(p4 ? { person4: p4 } : {}),
        contentRegion: content,
        splitRatioTop: Number(topRatio.toFixed(3)),
      },
      activeSpeakerIds: activeIds,
      reason: seg.reason || describeSceneClassPtBr(segSceneClass),
    };
  });

  const composedConfig: SmartLayoutConfig = {
    enabled: true,
    preset: requestedPreset,
    ...(options.targetAspectRatio ? { targetAspectRatio: options.targetAspectRatio } : {}),
    ...(options.allowedAiLayouts?.length ? { allowedAiLayouts: options.allowedAiLayouts } : {}),
    ...(options.fitCropRatio ? { fitCropRatio: options.fitCropRatio } : {}),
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
    intervals: rawIntervals,
    autoDetected: true,
    facecamDetected: analysis.hasWebcam,
    facecamConfidence: analysis.webcamConfidence,
    analysisSummary: {
      detectedScenario: analysis.recommendedScenario,
      dominantSceneClass: analysis.dominantSceneClass,
      speakerCount: analysis.speakerCount,
      faceCount: analysis.faces.length,
      hasWebcam: analysis.hasWebcam,
      hasContentRegion: analysis.hasContentRegion,
      usedVisionWorker: analysis.usedVisionWorker,
      geminiVisionUsed: Boolean(analysis.geminiVisionUsed),
      textOrWideContentDetected: Boolean(analysis.textOrWideContentDetected),
      objectDemoDetected: Boolean(analysis.objectDemoDetected),
    },
  };

  // 5. Post-Composition Pre-Render Validation Engine (prevent duplicates, empty panels, & text clipping)
  return validateAndRepairSmartLayout({
    config: composedConfig,
    srcWidth: analysis.srcWidth,
    srcHeight: analysis.srcHeight,
  });
}
