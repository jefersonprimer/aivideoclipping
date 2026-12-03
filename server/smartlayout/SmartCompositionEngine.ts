import { clamp } from '../../src/lib/smartLayoutGeometry.ts';
import type {
  AiAvailableLayoutId,
  AspectRatio,
  FitLayoutCropRatio,
  SmartLayoutConfig,
  SmartLayoutDetectedParticipant,
  SmartLayoutInterval,
  SmartLayoutIntervalMode,
  SmartLayoutPreset,
  SmartLayoutPrimaryFocus,
  SmartLayoutRegionAdjustment,
  SmartLayoutSceneClass,
  SmartLayoutScoreBreakdown,
  SmartLayoutVisualElement,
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

interface ScoredModeCandidate {
  mode: SmartLayoutIntervalMode;
  score: number;
  breakdown: SmartLayoutScoreBreakdown;
  reason: string;
  eliminatorySafe: boolean;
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

/**
 * 5-criterion weighted layout evaluation:
 *   - 30% Content Preservation
 *   - 25% Participant Visibility
 *   - 20% Scene Context Alignment
 *   - 15% Framing Quality
 *   - 10% Visual Stability
 */
function buildWeightedBreakdown(params: {
  mode: SmartLayoutIntervalMode;
  activeMode: SmartLayoutIntervalMode | null;
  contentPreservation: number;
  participantVisibility: number;
  sceneContext: number;
  framingQuality: number;
}): SmartLayoutScoreBreakdown {
  const c = clamp(params.contentPreservation, 0, 1);
  const p = clamp(params.participantVisibility, 0, 1);
  const s = clamp(params.sceneContext, 0, 1);
  const f = clamp(params.framingQuality, 0, 1);
  const st = params.activeMode && params.mode === params.activeMode ? 1 : 0.45;
  const total = clamp(c * 0.3 + p * 0.25 + s * 0.2 + f * 0.15 + st * 0.1, 0, 1);
  return {
    contentPreservation: Number(c.toFixed(2)),
    participantVisibility: Number(p.toFixed(2)),
    sceneContext: Number(s.toFixed(2)),
    framingQuality: Number(f.toFixed(2)),
    visualStability: Number(st.toFixed(2)),
    total: Number(total.toFixed(3)),
  };
}

function buildFallbackCandidatesForAllowed(params: {
  allowed: AiAvailableLayoutId[];
  win: SmartLayoutAnalysisWindow;
  analysis: SmartLayoutAnalysisTimeline;
  visibleFacesInWin: number;
  activeMode: SmartLayoutIntervalMode | null;
}): ScoredModeCandidate[] {
  const { allowed, win, analysis, visibleFacesInWin, activeMode } = params;
  const out: ScoredModeCandidate[] = [];

  const pushCandidate = (
    mode: SmartLayoutIntervalMode,
    reason: string,
    eliminatorySafe: boolean,
    c: number,
    p: number,
    s: number,
    f: number
  ) => {
    const breakdown = buildWeightedBreakdown({
      mode,
      activeMode,
      contentPreservation: c,
      participantVisibility: p,
      sceneContext: s,
      framingQuality: f,
    });
    out.push({ mode, score: breakdown.total, breakdown, reason, eliminatorySafe });
  };

  if (allowed.includes('fit')) {
    pushCandidate(
      'fit',
      win.requiresWideFit ? 'Texto ou objeto largo -> Fit 16:9 seguro' : 'Enquadramento Fit permitido',
      true,
      1.0,
      0.85,
      win.requiresWideFit ? 1.0 : 0.65,
      0.82
    );
  }
  if (allowed.includes('fill') && visibleFacesInWin >= 1) {
    pushCandidate(
      'single_speaker',
      'Falante em tela cheia (Fill)',
      !win.requiresWideFit,
      win.requiresWideFit ? 0.2 : 0.9,
      visibleFacesInWin <= 1 ? 1.0 : 0.72,
      visibleFacesInWin <= 1 ? 0.95 : 0.65,
      0.94
    );
  }
  if (allowed.includes('screenshare') && (visibleFacesInWin >= 1 || analysis.hasWebcam)) {
    const scMode: SmartLayoutIntervalMode =
      visibleFacesInWin >= 2 && !analysis.hasWebcam ? 'two_speakers_content' : 'speaker_content';
    pushCandidate(
      scMode,
      visibleFacesInWin >= 2 && !analysis.hasWebcam ? 'Split + Screenshare' : 'Webcam / Falante + Screenshare',
      !win.requiresWideFit || Boolean(win.hasWideScreenshare || win.contentFitContain),
      0.94,
      0.94,
      win.hasDemonstration || win.hasWideScreenshare ? 0.96 : 0.55,
      0.88
    );
  }
  if (allowed.includes('split') && visibleFacesInWin >= 2) {
    pushCandidate('two_speakers', 'Divisão entre 2 falantes (Split)', !win.requiresWideFit, 0.88, 0.92, 0.85, 0.88);
  }
  if (allowed.includes('three') && visibleFacesInWin >= 3) {
    pushCandidate('three_speakers', 'Layout 3 pessoas (1+2)', !win.requiresWideFit, 0.88, 0.95, 0.86, 0.86);
  }
  if (allowed.includes('four') && visibleFacesInWin >= 4) {
    pushCandidate('four_speakers', 'Grade 4 pessoas (2×2)', !win.requiresWideFit, 0.88, 0.96, 0.88, 0.86);
  }
  if (allowed.includes('gameplay')) {
    pushCandidate(
      analysis.hasWebcam ? 'webcam_gameplay' : 'gameplay_full',
      analysis.hasWebcam ? 'Webcam + Gameplay' : 'Gameplay / Conteúdo cheio',
      analysis.hasWebcam || !win.requiresWideFit,
      0.92,
      analysis.hasWebcam ? 0.9 : 0.7,
      analysis.hasWebcam ? 0.88 : 0.6,
      0.82
    );
  }

  if (!out.length) {
    if (allowed.includes('fill')) {
      pushCandidate('single_speaker', 'Fill permitido', true, 0.75, 0.8, 0.7, 0.8);
    } else if (allowed.includes('fit')) {
      pushCandidate('fit', 'Fit permitido', true, 0.95, 0.75, 0.7, 0.75);
    } else if (allowed.includes('gameplay')) {
      pushCandidate(
        analysis.hasWebcam ? 'webcam_gameplay' : 'gameplay_full',
        'Gameplay permitido',
        true,
        0.85,
        0.7,
        0.7,
        0.75
      );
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
  activeMode: SmartLayoutIntervalMode | null;
}): ScoredModeCandidate[] {
  const {
    win,
    effectivePreset,
    requestedPreset,
    analysis,
    primaryFocus,
    allowedAiLayouts,
    activeMode,
  } = params;
  const nonCornerFaces = analysis.faces.filter((f) => !f.isCornerOverlay);
  const visibleFacesInWin = countDistinctRoisInWindow(win, analysis.hasWebcam);
  const activeFacesInWin =
    requestedPreset === 'auto' && !analysis.hasWebcam && typeof win.activeRelevantCount === 'number'
      ? Math.min(visibleFacesInWin, Math.max(0, win.activeRelevantCount))
      : visibleFacesInWin;

  const makeCandidate = (
    mode: SmartLayoutIntervalMode,
    reason: string,
    c: number,
    p: number,
    s: number,
    f: number,
    eliminatorySafe?: boolean
  ): ScoredModeCandidate => {
    const breakdown = buildWeightedBreakdown({
      mode,
      activeMode,
      contentPreservation: c,
      participantVisibility: p,
      sceneContext: s,
      framingQuality: f,
    });
    return {
      mode,
      score: breakdown.total,
      breakdown,
      reason,
      eliminatorySafe:
        eliminatorySafe !== undefined
          ? eliminatorySafe
          : requestedPreset !== 'auto' ||
            (visibleFacesInWin >= requiredFacesForMode(mode) &&
              (!win.requiresWideFit || mode === 'fit')),
    };
  };

  const finalize = (raw: ScoredModeCandidate[]): ScoredModeCandidate[] => {
    const filtered = raw.filter((c) => isIntervalModeAllowed(c.mode, allowedAiLayouts));
    if (filtered.length > 0) {
      return filtered.sort((a, b) => b.score - a.score);
    }
    if (allowedAiLayouts && allowedAiLayouts.length > 0) {
      return buildFallbackCandidatesForAllowed({
        allowed: allowedAiLayouts,
        win,
        analysis,
        visibleFacesInWin,
        activeMode,
      });
    }
    return raw.sort((a, b) => b.score - a.score);
  };

  // Explicit fixed layout presets when user overrides auto mode in the editor.
  if (requestedPreset === 'single_speaker') {
    return finalize([makeCandidate('single_speaker', 'Modo Falante Único (Fill)', 0.95, 1, 1, 0.95, true)]);
  }
  if (requestedPreset === 'fit') {
    return finalize([makeCandidate('fit', 'Modo Fit (quadro inteiro)', 1, 0.95, 1, 0.92, true)]);
  }
  if (requestedPreset === 'two_speakers') {
    return finalize([makeCandidate('two_speakers', 'Modo Dois Falantes (Split)', 0.95, 1, 1, 0.92, true)]);
  }
  if (requestedPreset === 'three_speakers') {
    return finalize([makeCandidate('three_speakers', 'Modo Três Falantes (1+2)', 0.95, 1, 1, 0.9, true)]);
  }
  if (requestedPreset === 'four_speakers') {
    return finalize([makeCandidate('four_speakers', 'Modo Quatro Falantes (2×2)', 0.95, 1, 1, 0.9, true)]);
  }
  if (requestedPreset === 'speaker_content') {
    return finalize([makeCandidate('speaker_content', 'Modo Falante + Tela', 0.95, 1, 1, 0.92, true)]);
  }
  if (requestedPreset === 'two_speakers_content') {
    return finalize([makeCandidate('two_speakers_content', 'Modo 2 Falantes + Tela', 0.95, 1, 1, 0.9, true)]);
  }
  if (requestedPreset === 'webcam_gameplay') {
    if (!analysis.hasWebcam) {
      return finalize([makeCandidate('gameplay_full', 'Gameplay sem webcam', 0.95, 0.85, 0.95, 0.9, true)]);
    }
    return finalize([makeCandidate('webcam_gameplay', 'Webcam + Gameplay', 0.95, 1, 1, 0.92, true)]);
  }

  const isPipWideScreenshare = Boolean(
    win.hasWideScreenshare ||
      win.contentFitContain ||
      (analysis.hasWebcam &&
        (win.sceneClass === 'E_speaker_screenshare' || analysis.hasWideScreenshare))
  );

  // PIP Webcam over Wide Screenshare (article, webpage, slide, code) -> always stack Webcam Top + Full-Width Screenshare Bottom!
  if (requestedPreset === 'auto' && isPipWideScreenshare) {
    return finalize([
      makeCandidate(
        'speaker_content',
        win.geminiReason || 'Webcam no topo + compartilhamento de tela embaixo (Fit)',
        0.98,
        1.0,
        0.98,
        0.94,
        true
      ),
      makeCandidate(
        'webcam_gameplay',
        'Webcam + tela compartilhada',
        0.95,
        0.94,
        0.84,
        0.88,
        true
      ),
      makeCandidate(
        'fit',
        'Quadro completo (Fit 16:9)',
        1.0,
        0.55,
        0.45,
        0.72,
        true
      ),
    ]);
  }

  // Smart Gaming Switch (also active in auto mode when genuine corner PIP webcam over active gameplay is confirmed).
  if (
    (effectivePreset === 'smart_gaming_switch' ||
      (requestedPreset === 'auto' && analysis.hasWebcam)) &&
    !isPipWideScreenshare
  ) {
    if (!analysis.hasWebcam) {
      return finalize([makeCandidate('gameplay_full', 'Gameplay em destaque', 0.95, 0.85, 0.95, 0.9, true)]);
    }

    const gameplayPausedSpeaking = win.gameplayMotion < 22 && win.speechActive;
    const intenseCamReaction = win.streamerReactionScore >= 60 && win.gameplayMotion < 36;
    const prolongedSilenceOrAction =
      win.silenceStreakSec >= 2.8 ||
      (!win.speechActive && win.gameplayMotion >= 52 && win.streamerReactionScore < 48) ||
      (win.gameplayMotion >= 78 && win.streamerReactionScore < 32);

    const focusCamBoost = primaryFocus === 'speaker' ? 0.14 : primaryFocus === 'content' ? -0.1 : 0;
    const focusGpBoost = primaryFocus === 'content' ? 0.14 : primaryFocus === 'speaker' ? -0.1 : 0;

    const stacked = makeCandidate(
      'webcam_gameplay',
      'Streamer falando com gameplay ativa',
      prolongedSilenceOrAction
        ? 0.8
        : gameplayPausedSpeaking || intenseCamReaction
          ? 0.52
          : 0.94,
      !win.speechActive ? 0.48 : gameplayPausedSpeaking ? 0.78 : 0.95,
      gameplayPausedSpeaking || intenseCamReaction || prolongedSilenceOrAction ? 0.32 : 0.95,
      0.88,
      true
    );

    const camFull = makeCandidate(
      'camera_full',
      gameplayPausedSpeaking
        ? 'Gameplay pausada -> streamer falando em tela cheia'
        : 'Reação ou fala direta na webcam',
      gameplayPausedSpeaking ? 0.94 : intenseCamReaction ? 0.88 : 0.55,
      1.0,
      clamp((intenseCamReaction ? 0.98 : gameplayPausedSpeaking ? 0.98 : 0.32) + focusCamBoost, 0, 1),
      0.95,
      true
    );

    const gpFull = makeCandidate(
      'gameplay_full',
      win.silenceStreakSec >= 2.8
        ? 'Silêncio prolongado -> foco na gameplay'
        : 'Ação intensa na gameplay',
      0.98,
      prolongedSilenceOrAction ? 0.92 : 0.4,
      clamp((prolongedSilenceOrAction ? 0.98 : 0.32) + focusGpBoost, 0, 1),
      0.92,
      true
    );

    return finalize([stacked, camFull, gpFull]);
  }

  // AI Dynamic Layout Engine (requestedPreset === 'auto'):
  if (requestedPreset === 'auto') {
    const demo = win.hasDemonstration;
    const wideFitNeeded = Boolean(
      win.requiresWideFit ||
        win.sceneClass === 'H_presentation_text' ||
        win.sceneClass === 'G_object_demo'
    );
    const soloMonologueExtended =
      (visibleFacesInWin === 2 || visibleFacesInWin === 3) &&
      win.speechActive &&
      win.activeSpeakerIds.length === 1 &&
      (win.soloSpeakerStreakSec ?? 0) > 3.0 &&
      !demo;

    const candidates: ScoredModeCandidate[] = [];

    // Wide content / horizontal text / article / slide / person showing object -> strictly prefer 16:9 Fit!
    if (wideFitNeeded) {
      const wideReason =
        win.geminiReason ||
        (win.sceneClass === 'G_object_demo' || win.isObjectDemo
          ? 'Pessoa mostrando objeto — Fit preserva mãos e objeto'
          : 'Artigo, texto ou tela larga — Fit 16:9 preserva legibilidade');
      candidates.push(makeCandidate('fit', wideReason, 1.0, 0.95, 1.0, 0.95, true));
      if (visibleFacesInWin === 1 && demo) {
        candidates.push(
          makeCandidate('speaker_content', 'Falante + conteúdo apresentado (Screenshare)', 0.5, 0.8, 0.55, 0.72, false)
        );
      }
      if (visibleFacesInWin >= 1) {
        candidates.push(makeCandidate('single_speaker', 'Falante único (Fill)', 0.15, 0.7, 0.25, 0.65, false));
      }
      return finalize(candidates);
    }

    // Standard Fit safety baseline
    const genuineGameplayNoFace =
      visibleFacesInWin === 0 &&
      win.gameplayMotion >= 42 &&
      (win.wideTextScore ?? 0) < 0.35 &&
      !win.requiresWideFit;
    candidates.push(
      makeCandidate(
        'fit',
        visibleFacesInWin === 0
          ? win.geminiReason || 'Conteúdo visual sem rosto -> quadro completo (Fit)'
          : 'Quadro completo (Fit)',
        0.96,
        visibleFacesInWin === 0 ? (genuineGameplayNoFace ? 0.78 : 0.95) : 0.65,
        visibleFacesInWin === 0 ? (genuineGameplayNoFace ? 0.52 : 0.95) : 0.3,
        visibleFacesInWin === 0 ? (genuineGameplayNoFace ? 0.78 : 0.92) : 0.58,
        true
      )
    );

    const effectiveCount = soloMonologueExtended ? 1 : activeFacesInWin;

    // 4 active participants -> 2x2 Grid
    if (visibleFacesInWin >= 4) {
      const isFourActive = effectiveCount >= 4 || win.sceneClass === 'D_four_grid';
      candidates.push(
        makeCandidate(
          'four_speakers',
          win.geminiReason || '4 participantes distintos ativos (Grid 2×2)',
          0.92,
          isFourActive ? 1.0 : 0.75,
          isFourActive ? 0.98 : 0.52,
          0.9,
          true
        )
      );
    }

    // 3 participants -> 1+2 (or Split 2 if only 2 actively converse, or Fill if solo monologue)
    if (visibleFacesInWin >= 3) {
      const isThreeActive = effectiveCount === 3 || win.sceneClass === 'C_three_dialogue';
      candidates.push(
        makeCandidate(
          'three_speakers',
          win.geminiReason || '3 participantes em conversa (1 no topo + 2 na base)',
          0.9,
          isThreeActive ? 1.0 : 0.72,
          isThreeActive ? 0.98 : 0.52,
          0.9,
          true
        )
      );
    }

    // 2 participants (or 2 active speakers out of 3 visible!)
    if (visibleFacesInWin >= 2) {
      if (demo) {
        const isTwoDemo = effectiveCount >= 2;
        candidates.push(
          makeCandidate(
            'two_speakers_content',
            win.geminiReason || '2 falantes + compartilhamento de tela',
            0.96,
            isTwoDemo ? 1.0 : 0.78,
            (isTwoDemo ? 0.98 : 0.62) + (primaryFocus === 'content' ? 0.02 : 0),
            0.92,
            true
          )
        );
      }

      const isTwoActive =
        !demo &&
        (effectiveCount === 2 || win.sceneClass === 'B_two_dialogue') &&
        !(primaryFocus === 'speaker' && win.activeSpeakerIds.length === 1);

      candidates.push(
        makeCandidate(
          'two_speakers',
          effectiveCount === 2 && visibleFacesInWin >= 3
            ? '2 falantes ativos de 3 visíveis -> Split 2'
            : win.geminiReason || 'Diálogo ativo entre 2 participantes (Split)',
          demo ? 0.45 : 0.92,
          isTwoActive ? 1.0 : 0.62,
          isTwoActive ? 0.98 : 0.3,
          isTwoActive ? 0.92 : 0.72,
          true
        )
      );
    }

    // 1 participant (or 1 active speaker out of 2-3 visible listeners -> Fill or Speaker+Content!)
    if (visibleFacesInWin >= 1) {
      if (demo) {
        const isSoloDemo = effectiveCount <= 1;
        candidates.push(
          makeCandidate(
            'speaker_content',
            win.geminiReason || 'Falante no topo + tela compartilhada embaixo',
            0.95,
            isSoloDemo ? 1.0 : 0.72,
            (isSoloDemo ? 0.98 : 0.56) + (primaryFocus === 'content' ? 0.02 : 0),
            isSoloDemo ? 0.92 : 0.84,
            true
          )
        );
      }
      const isSoloActive =
        !demo &&
        (visibleFacesInWin === 1 ||
          effectiveCount === 1 ||
          soloMonologueExtended ||
          win.sceneClass === 'A_solo_speaker' ||
          (primaryFocus === 'speaker' && win.activeSpeakerIds.length === 1));

      candidates.push(
        makeCandidate(
          'single_speaker',
          soloMonologueExtended
            ? '1 falante ativo por >3s -> foco Fill em quem fala'
            : visibleFacesInWin > 1 && effectiveCount === 1
              ? 'Apenas 1 pessoa falando -> Fill no falante ativo'
              : win.geminiReason || '1 pessoa falando -> Fill 9:16 centralizado',
          demo ? 0.42 : 0.92,
          isSoloActive ? 1.0 : 0.58,
          isSoloActive ? 0.98 : 0.3,
          isSoloActive ? 0.96 : 0.78,
          true
        )
      );
    }

    // 0 faces -> gameplay_full only if genuine high-motion gameplay without readable wide text
    if (visibleFacesInWin === 0) {
      candidates.push(
        makeCandidate(
          'gameplay_full',
          win.geminiReason || 'Ação intensa / gameplay sem texto largo',
          genuineGameplayNoFace ? 0.96 : 0.45,
          genuineGameplayNoFace ? 0.95 : 0.6,
          genuineGameplayNoFace ? 0.98 : 0.3,
          genuineGameplayNoFace ? 0.94 : 0.72,
          genuineGameplayNoFace
        )
      );
    }

    return finalize(candidates);
  }

  // Fallback for composite presets outside 'auto'
  if (effectivePreset === 'two_speakers_content') {
    const hasDemo = win.hasDemonstration || win.contentActivityScore >= 22;
    return finalize([
      makeCandidate(
        'two_speakers_content',
        '2 falantes + conteúdo demonstrado',
        0.92,
        0.94,
        hasDemo ? 0.95 : 0.55,
        0.88
      ),
      makeCandidate(
        'two_speakers',
        'Diálogo entre 2 falantes',
        hasDemo ? 0.6 : 0.9,
        0.92,
        !hasDemo && win.speechActive ? 0.9 : 0.5,
        0.9
      ),
    ]);
  }

  if (effectivePreset === 'speaker_content') {
    const hasDemo = win.hasDemonstration || win.contentActivityScore >= 18;
    return finalize([
      makeCandidate(
        'speaker_content',
        'Falante + conteúdo apresentado',
        0.94,
        0.95,
        hasDemo ? 0.95 : 0.52,
        0.9
      ),
      makeCandidate(
        'single_speaker',
        'Falante em tela cheia',
        hasDemo ? 0.52 : 0.92,
        0.92,
        !hasDemo && win.speechActive ? 0.92 : 0.48,
        0.95
      ),
    ]);
  }

  if (nonCornerFaces.length === 0 && analysis.hasContentRegion) {
    return finalize([makeCandidate('fit', 'Conteúdo visual completo (Fit 16:9)', 1, 0.9, 0.92, 0.9)]);
  }

  return finalize([makeCandidate('single_speaker', 'Falante principal em tela cheia', 0.92, 1, 0.95, 0.95)]);
}

export function composeSmartLayout(
  analysis: SmartLayoutAnalysisTimeline,
  options: SmartCompositionOptions = {}
): SmartLayoutConfig {
  const requestedPreset: SmartLayoutPreset = options.preset ?? 'auto';
  const effectivePreset = getEffectivePreset(requestedPreset, analysis);
  const webcamRatio = clamp(options.webcamRatio ?? 0.4, 0.2, 0.7);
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
    0.2,
    effectivePreset === 'two_speakers' || requestedPreset === 'auto' ? 1.0 : 0.72
  );
  const transitionDurationSec = clamp(options.transitionDurationSec ?? 0.35, 0, 1.2);
  const minDwellSec = clamp(options.minDwellSec ?? 2.0, 1.2, 10.0);
  const hysteresisMargin = clamp(options.hysteresisMargin ?? 0.14, 0.03, 0.45);
  const primaryFocus: SmartLayoutPrimaryFocus = options.primaryFocus ?? 'auto';

  const windows = analysis.windows;
  const durationSec = Math.max(0.5, analysis.durationSec);

  // 1. Per-window weighted mode selection with 2-confirmation hysteresis + eliminatory safety bypass.
  const chosenPerWindow: Array<{
    win: SmartLayoutAnalysisWindow;
    mode: SmartLayoutIntervalMode;
    score: number;
    breakdown: SmartLayoutScoreBreakdown;
    reason: string;
  }> = [];

  let activeMode: SmartLayoutIntervalMode | null = null;
  let pendingMode: SmartLayoutIntervalMode | null = null;
  let pendingCount = 0;

  for (const win of windows) {
    const scored = scoreWindowModes({
      win,
      effectivePreset,
      requestedPreset,
      analysis,
      primaryFocus,
      allowedAiLayouts: options.allowedAiLayouts,
      activeMode,
    });
    const best = scored[0];
    if (!activeMode) {
      activeMode = best.mode;
      pendingMode = null;
      pendingCount = 0;
      chosenPerWindow.push({
        win,
        mode: best.mode,
        score: best.score,
        breakdown: best.breakdown,
        reason: best.reason,
      });
      continue;
    }

    const currentCandidate = scored.find((c) => c.mode === activeMode);
    if (!currentCandidate || !currentCandidate.eliminatorySafe) {
      // Eliminatory violation (e.g. shot cut from 2 faces -> 1 face or wide text): switch immediately!
      activeMode = best.mode;
      pendingMode = null;
      pendingCount = 0;
      chosenPerWindow.push({
        win,
        mode: best.mode,
        score: best.score,
        breakdown: best.breakdown,
        reason: best.reason,
      });
      continue;
    }

    if (best.mode !== activeMode) {
      const beatsMargin = best.score >= currentCandidate.score + hysteresisMargin;
      if (win.isSceneCut && beatsMargin) {
        activeMode = best.mode;
        pendingMode = null;
        pendingCount = 0;
        chosenPerWindow.push({
          win,
          mode: best.mode,
          score: best.score,
          breakdown: best.breakdown,
          reason: best.reason,
        });
        continue;
      }

      if (beatsMargin) {
        if (pendingMode === best.mode) {
          pendingCount++;
        } else {
          pendingMode = best.mode;
          pendingCount = 1;
        }
        // Require 2 consecutive confirmations before switching without a hard scene cut
        if (pendingCount >= 2 || windows.length <= 2) {
          activeMode = best.mode;
          pendingMode = null;
          pendingCount = 0;
          chosenPerWindow.push({
            win,
            mode: best.mode,
            score: best.score,
            breakdown: best.breakdown,
            reason: best.reason,
          });
          continue;
        }
      } else {
        pendingMode = null;
        pendingCount = 0;
      }
    } else {
      pendingMode = null;
      pendingCount = 0;
    }

    chosenPerWindow.push({
      win,
      mode: activeMode,
      score: currentCandidate.score,
      breakdown: currentCandidate.breakdown,
      reason: currentCandidate.reason,
    });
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
    breakdown: SmartLayoutScoreBreakdown;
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
      if (entry.score > last.confidence) {
        last.confidence = entry.score;
        last.breakdown = entry.breakdown;
      }
      last.windows.push(entry.win);
      last.anchorCxSum += anchor.cx;
      last.anchorCount += 1;
    } else {
      grouped.push({
        start: entry.win.start,
        end: entry.win.end,
        mode: entry.mode,
        confidence: entry.score,
        breakdown: entry.breakdown,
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
    if (
      a.mode !== b.mode &&
      a.windows.some((w) => w.hasWideScreenshare || w.contentFitContain) !==
        b.windows.some((w) => w.hasWideScreenshare || w.contentFitContain)
    ) {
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
      breakdown: buildWeightedBreakdown({
        mode: analysis.hasWebcam ? 'webcam_gameplay' : 'single_speaker',
        activeMode: null,
        contentPreservation: 0.85,
        participantVisibility: 0.85,
        sceneContext: 0.8,
        framingQuality: 0.85,
      }),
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

  // 4. Materialize normalized composition regions + adaptive ratios + rich context metadata per interval.
  const rawIntervals: SmartLayoutInterval[] = merged.map((seg) => {
    const p1 = averageRoi(
      seg.windows.map((w) => w.person1),
      defaultP1
    );
    const p2 = averageOptionalRoi(
      seg.windows.map((w) => w.person2),
      explicitMultiPreset ? defaultP2 : undefined
    );
    const p3 = averageOptionalRoi(
      seg.windows.map((w) => w.person3),
      explicitMultiPreset ? defaultP3 : undefined
    );
    const p4 = averageOptionalRoi(
      seg.windows.map((w) => w.person4),
      explicitMultiPreset ? defaultP4 : undefined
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

    let activePersonForSingle = p1;
    if (
      (seg.mode === 'single_speaker' || seg.mode === 'speaker_content') &&
      dominantSpeakerId
    ) {
      // Resolve by participant coordinates when available so window-level ROI promotion never mismatches IDs
      const domPt = seg.windows
        .flatMap((w) => w.detectedParticipants ?? [])
        .find((pt) => pt.id === dominantSpeakerId);
      const candidates = [p1, p2, p3, p4].filter(
        (r): r is SmartLayoutRegionAdjustment => Boolean(r)
      );
      if (domPt && candidates.length > 0) {
        activePersonForSingle = candidates.reduce((best, r) => {
          const bestCx = best.faceCx ?? best.x + best.width * 0.5;
          const bestCy = best.faceCy ?? best.y + best.height * 0.42;
          const rCx = r.faceCx ?? r.x + r.width * 0.5;
          const rCy = r.faceCy ?? r.y + r.height * 0.42;
          return Math.hypot(rCx - domPt.cx, rCy - domPt.cy) <
            Math.hypot(bestCx - domPt.cx, bestCy - domPt.cy)
            ? r
            : best;
        }, p1);
      } else if (dominantSpeakerId === 'person-2' && p2) activePersonForSingle = p2;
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

    // Adaptive panel proportions: 20/80, 30/70, 35/65, 40/60 based on scene role & content density
    const avgWideScore =
      seg.windows.reduce((s, w) => s + (w.wideTextScore ?? 0), 0) / Math.max(1, seg.windows.length);
    const avgContentActivity =
      seg.windows.reduce((s, w) => s + w.contentActivityScore, 0) / Math.max(1, seg.windows.length);
    const avgGameplayMotion =
      seg.windows.reduce((s, w) => s + w.gameplayMotion, 0) / Math.max(1, seg.windows.length);

    const usesWebcamRatio = seg.mode === 'webcam_gameplay' || seg.mode === 'stacked';
    const adaptiveWebcamTop =
      options.webcamRatio ??
      (primaryFocus === 'content'
        ? avgGameplayMotion >= 52
          ? 0.2
          : 0.3
        : primaryFocus === 'speaker'
          ? 0.42
          : webcamRatio);

    const hasWidePipScreenshare = seg.windows.some((w) =>
      Boolean(w.hasWideScreenshare || w.contentFitContain)
    );
    const adaptiveScreenshareTop =
      options.speakerTopRatio ??
      (hasWidePipScreenshare
        ? 0.34
        : avgWideScore >= 0.45 || avgContentActivity >= 45
          ? 0.3
          : primaryFocus === 'speaker'
            ? 0.4
            : primaryFocus === 'content'
              ? 0.25
              : 0.35);

    const topRatio =
      seg.mode === 'single_speaker' || seg.mode === 'camera_full' || seg.mode === 'fit'
        ? 1
        : seg.mode === 'gameplay_full'
          ? 0
          : usesWebcamRatio
            ? clamp(adaptiveWebcamTop, 0.2, 0.65)
            : seg.mode === 'speaker_content' || seg.mode === 'two_speakers_content'
              ? clamp(adaptiveScreenshareTop, 0.2, 0.46)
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
    const contentFitContain =
      (seg.mode === 'speaker_content' ||
        seg.mode === 'two_speakers_content' ||
        seg.mode === 'webcam_gameplay') &&
      seg.windows.some((w) => Boolean(w.contentFitContain));

    // Aggregate detected participants & visual elements for interval explanation
    const partMap = new Map<string, SmartLayoutDetectedParticipant>();
    const elemSet = new Set<SmartLayoutVisualElement>();
    for (const w of seg.windows) {
      for (const el of w.visualElements ?? []) elemSet.add(el);
      for (const pt of w.detectedParticipants ?? []) {
        const prevPt = partMap.get(pt.id);
        if (!prevPt) {
          partMap.set(pt.id, { ...pt });
        } else {
          partMap.set(pt.id, {
            ...prevPt,
            isSpeaking: prevPt.isSpeaking || pt.isSpeaking,
            confidence: Math.max(prevPt.confidence, pt.confidence),
          });
        }
      }
    }
    const detectedParticipants = [...partMap.values()];
    const activeSpeakerCount = detectedParticipants.filter((p) => p.isSpeaking).length || activeIds.length;
    const renderedPerson1 =
      seg.mode === 'single_speaker' || seg.mode === 'speaker_content'
        ? activePersonForSingle
        : seg.mode === 'three_speakers'
          ? threeTop
          : p1;
    const renderedPerson2 = seg.mode === 'three_speakers' ? threeBotLeft : p2;
    const renderedPerson3 = seg.mode === 'three_speakers' ? threeBotRight : p3;
    const renderedPerson4 = p4;
    const renderedSlotCount = Math.max(1, requiredFacesForMode(seg.mode));
    const renderedSlots = [renderedPerson1, renderedPerson2, renderedPerson3, renderedPerson4]
      .slice(0, renderedSlotCount)
      .filter((r): r is SmartLayoutRegionAdjustment => Boolean(r));
    const includedParticipantIds = [
      ...new Set(
        renderedSlots
          .map((slot) => {
            const scx = slot.faceCx ?? slot.x + slot.width * 0.5;
            const scy = slot.faceCy ?? slot.y + slot.height * 0.42;
            const nearest = detectedParticipants.reduce<SmartLayoutDetectedParticipant | null>(
              (best, pt) => {
                if (!best) return pt;
                return Math.hypot(pt.cx - scx, pt.cy - scy) <
                  Math.hypot(best.cx - scx, best.cy - scy)
                  ? pt
                  : best;
              },
              null
            );
            return nearest?.id;
          })
          .filter((id): id is string => Boolean(id))
      ),
    ];

    return {
      start: Number(seg.start.toFixed(2)),
      end: Number(seg.end.toFixed(2)),
      mode: seg.mode,
      sceneClass: segSceneClass,
      visibleFaceCount: segVisibleFaces,
      activeSpeakerCount,
      fitsVerticalSafe,
      ...(contentFitContain ? { contentFitContain: true } : {}),
      decisionStatus: 'suggested',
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
        person1: renderedPerson1,
        ...(renderedPerson2 ? { person2: renderedPerson2 } : {}),
        ...(renderedPerson3 ? { person3: renderedPerson3 } : {}),
        ...(renderedPerson4 ? { person4: renderedPerson4 } : {}),
        contentRegion: content,
        splitRatioTop: Number(topRatio.toFixed(3)),
      },
      activeSpeakerIds: activeIds,
      ...(detectedParticipants.length > 0 ? { detectedParticipants } : {}),
      ...(includedParticipantIds.length > 0 ? { includedParticipantIds } : {}),
      ...(elemSet.size > 0 ? { visualElements: [...elemSet] } : {}),
      scoreBreakdown: seg.breakdown,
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
      duplicateIdentitySuppressedCount: analysis.duplicateIdentitySuppressedCount ?? 0,
    },
  };

  // 5. Post-Composition Pre-Render Validation Engine (prevent duplicates, empty panels, & text clipping)
  return validateAndRepairSmartLayout({
    config: composedConfig,
    srcWidth: analysis.srcWidth,
    srcHeight: analysis.srcHeight,
  });
}
