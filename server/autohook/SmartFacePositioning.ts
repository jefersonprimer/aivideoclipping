import type {
  AspectRatio,
  AutoHookPlacement,
  AutoHookPositionConfig,
  FramingMode,
  SubtitlePosition,
} from '../types.ts';
import type { TrackedFaceCluster } from '../core/SpeakerDetectionService.ts';

export interface SmartHookPositionResult {
  x: number;
  y: number;
  maxWidthPct: number;
  fontScale: number;
  detectedFaceBox: { cx: number; cy: number; width: number; height: number } | null;
  zoneReason: string;
}

interface CandidateZone {
  id: string;
  x: number;
  y: number;
  maxWidthPct: number;
  label: string;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function faceOverlapPenalty(
  zone: CandidateZone,
  faces: Array<{ cx: number; cy: number; width: number; height: number }>
): number {
  let penalty = 0;
  const bandHalfH = 0.085;
  const bandHalfW = (zone.maxWidthPct / 100) * 0.46;

  for (const f of faces) {
    const faceLeft = f.cx - f.width * 0.6;
    const faceRight = f.cx + f.width * 0.6;
    const faceTop = f.cy - f.height * 0.68;
    const faceBottom = f.cy + f.height * 0.65;

    const zoneLeft = zone.x - bandHalfW;
    const zoneRight = zone.x + bandHalfW;
    const zoneTop = zone.y - bandHalfH;
    const zoneBottom = zone.y + bandHalfH;

    const overlapX = Math.max(0, Math.min(faceRight, zoneRight) - Math.max(faceLeft, zoneLeft));
    const overlapY = Math.max(0, Math.min(faceBottom, zoneBottom) - Math.max(faceTop, zoneTop));
    if (overlapX > 0 && overlapY > 0) {
      penalty += (overlapX * overlapY) * 1400 + 25;
    }

    // Distance bonus when comfortably clear of face top/bottom
    const distY = Math.abs(zone.y - f.cy);
    if (distY < 0.16) {
      penalty += (0.16 - distY) * 90;
    }
  }
  return penalty;
}

function subtitleOverlapPenalty(
  zoneY: number,
  subtitlesEnabled: boolean,
  subtitlePosition: SubtitlePosition
): number {
  if (!subtitlesEnabled) return 0;
  const subY =
    subtitlePosition === 'top'
      ? 0.15
      : subtitlePosition === 'middle'
        ? 0.5
        : 0.84;
  const dist = Math.abs(zoneY - subY);
  if (dist < 0.14) return 65;
  if (dist < 0.22) return 20;
  return 0;
}

/**
 * Computes optimal hook headline position avoiding detected faces, split-screen seam,
 * and active caption zones across 9:16, 16:9 and 1:1 compositions.
 */
export function computeSmartHookPosition(params: {
  faces?: Array<Pick<TrackedFaceCluster, 'cx' | 'cy' | 'width' | 'height'>>;
  aspectRatio: AspectRatio;
  framingMode?: FramingMode;
  subtitlePosition?: SubtitlePosition;
  subtitlesEnabled?: boolean;
  placement?: AutoHookPlacement;
  customPosition?: Partial<AutoHookPositionConfig>;
}): SmartHookPositionResult {
  const {
    faces = [],
    aspectRatio,
    framingMode = 'center',
    subtitlePosition = 'bottom',
    subtitlesEnabled = true,
    placement = 'headline',
    customPosition,
  } = params;

  const primaryFace = faces[0] ?? null;
  const detectedFaceBox = primaryFace
    ? {
        cx: Number(primaryFace.cx.toFixed(3)),
        cy: Number(primaryFace.cy.toFixed(3)),
        width: Number(primaryFace.width.toFixed(3)),
        height: Number(primaryFace.height.toFixed(3)),
      }
    : null;

  const fontScale =
    aspectRatio === '9:16'
      ? 1
      : aspectRatio === '4:5'
        ? 0.94
        : aspectRatio === '1:1'
          ? 0.9
          : 0.86;
  const defaultWidthPct =
    aspectRatio === '9:16'
      ? 86
      : aspectRatio === '4:5'
        ? 84
        : aspectRatio === '1:1'
          ? 80
          : 68;

  // Respect explicit manual placement when autoFaceAvoidance is off or placement is custom
  if (placement === 'custom' && customPosition && customPosition.autoFaceAvoidance === false) {
    return {
      x: clamp(customPosition.x ?? 0.5, 0.12, 0.88),
      y: clamp(customPosition.y ?? 0.16, 0.08, 0.9),
      maxWidthPct: clamp(customPosition.maxWidthPct ?? defaultWidthPct, 44, 94),
      fontScale,
      detectedFaceBox,
      zoneReason: 'Posicionamento manual personalizado preservado.',
    };
  }

  // Split-screen or multiple faces: seam or top edge is safest so neither speaker face is covered
  if (framingMode === 'split_screen' && aspectRatio === '9:16') {
    const seamClearOfSubs = !subtitlesEnabled || subtitlePosition !== 'middle';
    const y =
      placement === 'top' || placement === 'headline'
        ? subtitlePosition === 'top' && subtitlesEnabled
          ? 0.48
          : 0.11
        : placement === 'center' && seamClearOfSubs
          ? 0.49
          : 0.49;
    return {
      x: 0.5,
      y,
      maxWidthPct: 86,
      fontScale,
      detectedFaceBox,
      zoneReason:
        y > 0.4
          ? 'Divisão central segura entre os dois falantes (split-screen).'
          : 'Margem superior segura acima da câmera superior (split-screen).',
    };
  }

  // Explicit center/top/bottom presets with caption awareness
  if (placement === 'center') {
    const y = subtitlesEnabled && subtitlePosition === 'middle' ? 0.22 : 0.48;
    return {
      x: 0.5,
      y,
      maxWidthPct: defaultWidthPct,
      fontScale,
      detectedFaceBox,
      zoneReason:
        y === 0.48
          ? 'Centralizado no quadro conforme estilo selecionado.'
          : 'Deslocado acima do centro para não sobrepor legendas centrais.',
    };
  }

  if (placement === 'bottom') {
    const y = subtitlesEnabled && subtitlePosition === 'bottom' ? 0.68 : 0.82;
    return {
      x: 0.5,
      y,
      maxWidthPct: defaultWidthPct,
      fontScale,
      detectedFaceBox,
      zoneReason:
        y === 0.82
          ? 'Terço inferior livre de obstruções.'
          : 'Posicionado acima das legendas inferiores para manter legibilidade.',
    };
  }

  // Build candidate zones adapted to aspect ratio & side-face composition
  const candidates: CandidateZone[] =
    aspectRatio === '16:9'
      ? [
          { id: 'top_center', x: 0.5, y: 0.14, maxWidthPct: 68, label: 'Faixa superior central livre' },
          { id: 'top_left', x: 0.3, y: 0.18, maxWidthPct: 52, label: 'Canto superior esquerdo livre (rosto à direita)' },
          { id: 'top_right', x: 0.7, y: 0.18, maxWidthPct: 52, label: 'Canto superior direito livre (rosto à esquerda)' },
          { id: 'lower_third', x: 0.5, y: 0.74, maxWidthPct: 64, label: 'Terço inferior livre acima da legenda' },
        ]
      : [
          { id: 'upper_head', x: 0.5, y: 0.14, maxWidthPct: 86, label: 'Margem superior segura acima do rosto' },
          { id: 'mid_high', x: 0.5, y: 0.23, maxWidthPct: 84, label: 'Terço superior equilibrado' },
          { id: 'mid_low', x: 0.5, y: 0.68, maxWidthPct: 84, label: 'Terço inferior livre acima das legendas' },
        ];

  // For horizontal or square videos with a clear single side face, score lateral zones favorably
  const singleSideFace =
    faces.length === 1 && (faces[0].cx < 0.38 || faces[0].cx > 0.62);

  let bestZone = candidates[0];
  let bestScore = Infinity;

  for (const z of candidates) {
    let score = faceOverlapPenalty(z, faces) + subtitleOverlapPenalty(z.y, subtitlesEnabled, subtitlePosition);
    if (placement === 'top' || placement === 'headline') {
      if (z.y > 0.5) score += 16;
    }
    if (singleSideFace && aspectRatio === '16:9') {
      const oppositeSide =
        (faces[0].cx > 0.62 && z.x < 0.4) || (faces[0].cx < 0.38 && z.x > 0.6);
      if (oppositeSide) score -= 12;
    }
    if (faces.length >= 2 && z.y > 0.3 && z.y < 0.6) {
      score += 35; // Keep clear of multi-person eye line
    }
    if (score < bestScore) {
      bestScore = score;
      bestZone = z;
    }
  }

  return {
    x: Number(bestZone.x.toFixed(3)),
    y: Number(bestZone.y.toFixed(3)),
    maxWidthPct: bestZone.maxWidthPct,
    fontScale,
    detectedFaceBox,
    zoneReason: faces.length > 0 ? bestZone.label : `${bestZone.label} (enquadramento padrão)`,
  };
}
