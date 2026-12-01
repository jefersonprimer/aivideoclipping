import type { TrackedFaceCluster } from '../core/SpeakerDetectionService.ts';
import type {
  AspectRatio,
  AutoHookConfig,
  FramingMode,
  MotionGraphicsConfig,
  MotionGraphicsElement,
  SubtitlePosition,
} from '../types.ts';

interface PlacementCandidate {
  id: string;
  x: number;
  y: number;
  reason: string;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function computeZonePenalty(params: {
  cx: number;
  cy: number;
  halfW: number;
  halfH: number;
  faces: Array<Pick<TrackedFaceCluster, 'cx' | 'cy' | 'width' | 'height'>>;
  avoidFaces: boolean;
  avoidSubtitles: boolean;
  subtitlesEnabled: boolean;
  subtitlePosition: SubtitlePosition;
  activeHookBox: { x: number; y: number; halfW: number; halfH: number } | null;
  framingMode: FramingMode;
  aspectRatio: AspectRatio;
}): number {
  const {
    cx,
    cy,
    halfW,
    halfH,
    faces,
    avoidFaces,
    avoidSubtitles,
    subtitlesEnabled,
    subtitlePosition,
    activeHookBox,
    framingMode,
    aspectRatio,
  } = params;

  let penalty = 0;

  if (avoidFaces) {
    for (const f of faces) {
      const fLeft = f.cx - f.width * 0.65;
      const fRight = f.cx + f.width * 0.65;
      const fTop = f.cy - f.height * 0.72;
      const fBottom = f.cy + f.height * 0.72;

      const ox = Math.max(0, Math.min(fRight, cx + halfW) - Math.max(fLeft, cx - halfW));
      const oy = Math.max(0, Math.min(fBottom, cy + halfH) - Math.max(fTop, cy - halfH));
      if (ox > 0 && oy > 0) {
        penalty += ox * oy * 2400 + 80;
      }
      if (Math.abs(cy - f.cy) < 0.14 && Math.abs(cx - f.cx) < 0.25) {
        penalty += 30;
      }
    }
  }

  if (avoidSubtitles && subtitlesEnabled) {
    const subY =
      subtitlePosition === 'top' ? 0.14 : subtitlePosition === 'middle' ? 0.5 : 0.84;
    const distSub = Math.abs(cy - subY);
    if (distSub < 0.14) penalty += 140;
    else if (distSub < 0.22) penalty += 35;
  }

  if (activeHookBox) {
    const ox = Math.max(
      0,
      Math.min(activeHookBox.x + activeHookBox.halfW, cx + halfW) -
        Math.max(activeHookBox.x - activeHookBox.halfW, cx - halfW)
    );
    const oy = Math.max(
      0,
      Math.min(activeHookBox.y + activeHookBox.halfH, cy + halfH) -
        Math.max(activeHookBox.y - activeHookBox.halfH, cy - halfH)
    );
    if (ox > 0 && oy > 0) {
      penalty += 180;
    }
  }

  if (framingMode === 'split_screen' && aspectRatio === '9:16') {
    // Keep away from center-frame faces in upper/lower halves; prefer top edge or seam
    if (Math.abs(cy - 0.28) < 0.08 || Math.abs(cy - 0.72) < 0.08) {
      penalty += 70;
    }
  }

  return penalty;
}

function getCandidateZones(params: {
  aspectRatio: AspectRatio;
  framingMode: FramingMode;
  preferredZone: MotionGraphicsConfig['smartPlacement']['preferredZone'];
  layer: number;
  category: MotionGraphicsElement['category'];
}): PlacementCandidate[] {
  const { aspectRatio, framingMode, preferredZone, layer, category } = params;

  if (preferredZone === 'top') {
    return [
      { id: 'top_center', x: 0.5, y: 0.17, reason: 'Zona superior solicitada livre de falantes' },
      { id: 'top_right', x: 0.74, y: 0.18, reason: 'Canto superior direito (zona superior)' },
      { id: 'top_left', x: 0.26, y: 0.18, reason: 'Canto superior esquerdo (zona superior)' },
    ];
  }
  if (preferredZone === 'bottom') {
    return [
      { id: 'bottom_safe', x: 0.5, y: 0.69, reason: 'Terço inferior seguro acima das legendas' },
      { id: 'bottom_right', x: 0.76, y: 0.68, reason: 'Canto inferior direito seguro' },
    ];
  }
  if (preferredZone === 'sides') {
    return aspectRatio === '16:9'
      ? [
          { id: 'side_left', x: 0.22, y: 0.34, reason: 'Lateral esquerda em composição widescreen' },
          { id: 'side_right', x: 0.78, y: 0.34, reason: 'Lateral direita em composição widescreen' },
          { id: 'side_left_low', x: 0.22, y: 0.68, reason: 'Lateral inferior esquerda' },
        ]
      : [
          { id: 'corner_tr', x: 0.76, y: 0.22, reason: 'Canto superior direito evitando rosto central' },
          { id: 'corner_tl', x: 0.24, y: 0.22, reason: 'Canto superior esquerdo evitando rosto central' },
          { id: 'corner_mr', x: 0.78, y: 0.48, reason: 'Lateral direita média' },
        ];
  }
  if (preferredZone === 'middle') {
    return [
      { id: 'mid_center', x: 0.5, y: 0.46, reason: 'Centro visual seguro' },
      { id: 'mid_right', x: 0.76, y: 0.44, reason: 'Centro lateral direito' },
    ];
  }

  // Auto mode tailored by aspect ratio, framing mode & category
  if (framingMode === 'split_screen' && aspectRatio === '9:16') {
    return [
      { id: 'split_seam', x: 0.5, y: 0.49, reason: 'Divisão central segura do split-screen entre os dois rostos' },
      { id: 'split_top', x: 0.5, y: 0.12, reason: 'Margem superior acima da câmera de cima' },
      { id: 'split_corner_r', x: 0.78, y: 0.49, reason: 'Lateral direita na faixa de divisão' },
    ];
  }

  if (aspectRatio === '16:9') {
    if (category === 'animated_icon') {
      return [
        { id: 'wide_tr', x: 0.82, y: 0.24, reason: 'Canto superior direito widescreen livre' },
        { id: 'wide_tl', x: 0.18, y: 0.24, reason: 'Canto superior esquerdo widescreen livre' },
        { id: 'wide_br', x: 0.82, y: 0.68, reason: 'Terço inferior direito widescreen' },
      ];
    }
    return [
      { id: 'wide_left', x: 0.25, y: 0.28, reason: 'Terço esquerdo widescreen evitando rosto e legendas' },
      { id: 'wide_right', x: 0.75, y: 0.28, reason: 'Terço direito widescreen evitando rosto e legendas' },
      { id: 'wide_top', x: 0.5, y: 0.18, reason: 'Margem superior horizontal segura' },
      { id: 'wide_low_r', x: 0.76, y: 0.64, reason: 'Lateral inferior direita acima da legenda' },
    ];
  }

  // 9:16 or 1:1
  if (category === 'animated_icon' || layer >= 2) {
    return [
      { id: 'v_tr', x: 0.78, y: 0.22, reason: 'Canto superior direito evitando área facial' },
      { id: 'v_tl', x: 0.22, y: 0.22, reason: 'Canto superior esquerdo evitando área facial' },
      { id: 'v_upper', x: 0.5, y: 0.16, reason: 'Terço superior livre de legendas' },
      { id: 'v_low_r', x: 0.76, y: 0.66, reason: 'Canto inferior direito acima da legenda' },
    ];
  }

  return [
    { id: 'v_upper_band', x: 0.5, y: 0.2, reason: 'Terço superior seguro acima do rosto e longe da legenda' },
    { id: 'v_upper_edge', x: 0.5, y: 0.13, reason: 'Topo seguro livre de rosto e Auto Hook' },
    { id: 'v_mid_band', x: 0.5, y: 0.66, reason: 'Faixa inferior segura acima da legenda' },
    { id: 'v_right_side', x: 0.75, y: 0.26, reason: 'Lateral superior direita livre de rosto' },
  ];
}

export function applySmartPlacementToElements(params: {
  elements: MotionGraphicsElement[];
  faces?: Array<Pick<TrackedFaceCluster, 'cx' | 'cy' | 'width' | 'height'>>;
  aspectRatio: AspectRatio;
  framingMode?: FramingMode;
  subtitlesEnabled?: boolean;
  subtitlePosition?: SubtitlePosition;
  autoHook?: AutoHookConfig;
  smartPlacement: MotionGraphicsConfig['smartPlacement'];
}): MotionGraphicsElement[] {
  const {
    elements,
    faces = [],
    aspectRatio,
    framingMode = 'center',
    subtitlesEnabled = true,
    subtitlePosition = 'bottom',
    autoHook,
    smartPlacement,
  } = params;

  return elements.map((el) => {
    if (el.position.manualOverride) {
      return el;
    }

    const hookStart = autoHook?.timing?.startOffsetSec ?? 0;
    const hookEnd = hookStart + (autoHook?.timing?.durationSec ?? 3.5);
    const hookOverlaps =
      Boolean(autoHook?.enabled) &&
      el.startSec < hookEnd &&
      el.endSec > hookStart;

    const activeHookBox = hookOverlaps
      ? {
          x: autoHook?.position?.x ?? 0.5,
          y: autoHook?.position?.y ?? 0.15,
          halfW: ((autoHook?.position?.maxWidthPct ?? 82) / 100) * 0.45,
          halfH: 0.09,
        }
      : null;

    const candidates = getCandidateZones({
      aspectRatio,
      framingMode,
      preferredZone: smartPlacement.preferredZone,
      layer: el.layer,
      category: el.category,
    });

    const halfW = (el.position.widthPct / 100) * 0.46;
    const halfH = el.category === 'infographic' ? 0.1 : 0.065;

    let best = candidates[0];
    let bestScore = Number.POSITIVE_INFINITY;

    for (const c of candidates) {
      const score = computeZonePenalty({
        cx: c.x,
        cy: c.y,
        halfW,
        halfH,
        faces,
        avoidFaces: smartPlacement.avoidFaces,
        avoidSubtitles: smartPlacement.avoidSubtitles,
        subtitlesEnabled,
        subtitlePosition,
        activeHookBox,
        framingMode,
        aspectRatio,
      });
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }

    const adaptedWidthPct =
      aspectRatio === '16:9'
        ? clamp(Math.min(el.position.widthPct, 44), 20, 48)
        : clamp(el.position.widthPct, 22, 84);

    return {
      ...el,
      position: {
        ...el.position,
        x: Number(clamp(best.x, 0.14, 0.86).toFixed(3)),
        y: Number(clamp(best.y, 0.11, 0.86).toFixed(3)),
        widthPct: Math.round(adaptedWidthPct),
        zoneReason: best.reason,
      },
    };
  });
}
