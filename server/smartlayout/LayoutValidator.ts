import {
  clamp,
  resolveIntervalCompositionGeometry,
} from '../../src/lib/smartLayoutGeometry.ts';
import type {
  AiAvailableLayoutId,
  SmartLayoutConfig,
  SmartLayoutInterval,
  SmartLayoutIntervalMode,
  SmartLayoutRegionAdjustment,
  SmartLayoutValidationReport,
} from '../types.ts';
import { computeRectIoU } from './SceneUnderstandingService.ts';

function isAllowedMode(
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

function requiredPersonCount(mode: SmartLayoutIntervalMode): number {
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

function getPersonRois(interval: SmartLayoutInterval): Array<{
  key: 'person1' | 'person2' | 'person3' | 'person4';
  roi: SmartLayoutRegionAdjustment;
}> {
  const reg = interval.regions;
  if (!reg) return [];
  const out: Array<{
    key: 'person1' | 'person2' | 'person3' | 'person4';
    roi: SmartLayoutRegionAdjustment;
  }> = [];
  if (reg.person1) out.push({ key: 'person1', roi: reg.person1 });
  if (reg.person2) out.push({ key: 'person2', roi: reg.person2 });
  if (reg.person3) out.push({ key: 'person3', roi: reg.person3 });
  if (reg.person4) out.push({ key: 'person4', roi: reg.person4 });
  return out;
}

/**
 * Keeps only spatially distinct face ROIs (deduplicating any overlapping or identical face clusters)
 * and ensures safe head/chin clearance inside normalized bounds.
 */
function extractDistinctValidatedRois(
  interval: SmartLayoutInterval
): SmartLayoutRegionAdjustment[] {
  const raw = getPersonRois(interval).map((p) => p.roi);
  const distinct: SmartLayoutRegionAdjustment[] = [];

  for (const roi of raw) {
    const cx = roi.faceCx ?? roi.x + roi.width * 0.5;
    const cy = roi.faceCy ?? roi.y + roi.height * 0.42;
    const fh = roi.faceHeight ?? 0.2;
    if (fh < 0.05) continue;

    const overlapsExisting = distinct.some((ex) => {
      const exCx = ex.faceCx ?? ex.x + ex.width * 0.5;
      const exCy = ex.faceCy ?? ex.y + ex.height * 0.42;
      if (Math.hypot(exCx - cx, exCy - cy) < 0.15) return true;
      return computeRectIoU(roi, ex) >= 0.55;
    });

    if (!overlapsExisting) {
      distinct.push({
        ...roi,
        faceCx: Number(clamp(cx, 0.05, 0.95).toFixed(3)),
        faceCy: Number(clamp(cy, 0.16, 0.82).toFixed(3)),
      });
    }
  }
  return distinct;
}

/**
 * Pre-render Post-Composition Safety Validator:
 * 1. Prevents duplicate-person Split / Three / Four renders (crop IoU >= 0.35 or face dist < 0.14).
 * 2. Prevents empty/background/mic/lamp panels when distinct face count < layout panel count.
 * 3. Prevents destructive 9:16 vertical cropping on wide readable text, articles, slides, or objects.
 * 4. Guarantees safe head/chin framing margins.
 */
export function validateAndRepairSmartLayout(params: {
  config: SmartLayoutConfig;
  srcWidth: number;
  srcHeight: number;
}): SmartLayoutConfig {
  const { config, srcWidth, srcHeight } = params;
  const isAuto = !config.preset || config.preset === 'auto';
  const allowed = config.allowedAiLayouts;
  let repairsCount = 0;

  const validatedIntervals = config.intervals.map((interval) => {
    const issues: string[] = [];
    let current = { ...interval };
    let repairedFromMode: SmartLayoutIntervalMode | undefined;
    let duplicatePrevented = false;
    let textClippingPrevented = false;

    const distinctRois = extractDistinctValidatedRois(current);
    const needed = requiredPersonCount(current.mode);

    // 1. Wide text / article / object preservation guard
    const wideUnsafe =
      current.fitsVerticalSafe === false ||
      current.sceneClass === 'H_presentation_text' ||
      current.sceneClass === 'G_object_demo';

    if (
      wideUnsafe &&
      current.mode !== 'fit' &&
      !current.locked &&
      isAuto &&
      isAllowedMode('fit', allowed)
    ) {
      repairedFromMode = current.mode;
      issues.push('Conteúdo largo ou objeto cortado em 9:16 -> ajustado para Fit 16:9');
      textClippingPrevented = true;
      current = {
        ...current,
        mode: 'fit',
        focus: { x: 0.5, y: 0.5, width: 1, height: 1 },
        regions: {
          ...current.regions,
          topRegion: { y: 0, height: 1 },
          bottomRegion: { y: 1, height: 0 },
          splitRatioTop: 1,
        },
        reason:
          current.sceneClass === 'G_object_demo'
            ? 'Pessoa mostrando objeto — Fit preserva mãos e objeto'
            : 'Texto ou tela larga — Fit 16:9 preserva legibilidade',
      };
    }

    // 2. Duplicate-person & phantom-panel guard on actual rendered crop geometry
    if (needed >= 2 && current.mode !== 'fit') {
      const geom = resolveIntervalCompositionGeometry({
        config,
        interval: current,
        srcWidth,
        srcHeight,
        roundToEven: true,
      });

      const personCells = geom.cells.filter((c) => c.id.startsWith('person'));
      let hasCropDuplicate = false;
      for (let i = 0; i < personCells.length; i++) {
        for (let j = i + 1; j < personCells.length; j++) {
          const ci = personCells[i].crop;
          const cj = personCells[j].crop;
          const iou = computeRectIoU(
            { x: ci.normX, y: ci.normY, width: ci.normW, height: ci.normH },
            { x: cj.normX, y: cj.normY, width: cj.normW, height: cj.normH }
          );
          if (iou >= 0.35) {
            hasCropDuplicate = true;
          }
        }
      }

      const declaredFaces =
        typeof current.visibleFaceCount === 'number'
          ? Math.min(current.visibleFaceCount, distinctRois.length)
          : distinctRois.length;

      if (hasCropDuplicate || declaredFaces < needed) {
        if (hasCropDuplicate) {
          issues.push('Rosto duplicado entre painéis detectado');
          duplicatePrevented = true;
        }
        if (declaredFaces < needed) {
          issues.push(
            `Layout ${current.mode} exige ${needed} pessoas, mas apenas ${declaredFaces} confirmada(s)`
          );
        }

        if (!current.locked && isAuto) {
          repairedFromMode = repairedFromMode ?? current.mode;
          const hasScreen =
            current.mode === 'two_speakers_content' || current.sceneClass === 'E_speaker_screenshare';

          let targetMode: SmartLayoutIntervalMode = 'fit';
          if (declaredFaces >= 3 && isAllowedMode('three_speakers', allowed)) {
            targetMode = 'three_speakers';
          } else if (declaredFaces === 2 && hasScreen && isAllowedMode('two_speakers_content', allowed)) {
            targetMode = 'two_speakers_content';
          } else if (declaredFaces === 2 && isAllowedMode('two_speakers', allowed)) {
            targetMode = 'two_speakers';
          } else if (declaredFaces >= 1 && hasScreen && isAllowedMode('speaker_content', allowed)) {
            targetMode = 'speaker_content';
          } else if (declaredFaces >= 1 && isAllowedMode('single_speaker', allowed)) {
            targetMode = 'single_speaker';
          } else if (isAllowedMode('fit', allowed)) {
            targetMode = 'fit';
          }

          const primaryRoi = distinctRois[0] ?? current.regions?.person1;
          const topRatio =
            targetMode === 'single_speaker' || targetMode === 'fit'
              ? 1
              : targetMode === 'speaker_content'
                ? 0.36
                : targetMode === 'three_speakers'
                  ? 0.44
                  : 0.5;

          current = {
            ...current,
            mode: targetMode,
            sceneClass:
              targetMode === 'single_speaker'
                ? 'A_solo_speaker'
                : targetMode === 'two_speakers'
                  ? 'B_two_dialogue'
                  : targetMode === 'three_speakers'
                    ? 'C_three_dialogue'
                    : targetMode === 'speaker_content'
                      ? 'E_speaker_screenshare'
                      : 'H_presentation_text',
            regions: {
              ...current.regions,
              topRegion: { y: 0, height: topRatio },
              bottomRegion: { y: topRatio, height: Number((1 - topRatio).toFixed(3)) },
              splitRatioTop: topRatio,
              person1: primaryRoi,
              person2: declaredFaces >= 2 ? distinctRois[1] : undefined,
              person3: declaredFaces >= 3 ? distinctRois[2] : undefined,
              person4: declaredFaces >= 4 ? distinctRois[3] : undefined,
            },
            reason:
              targetMode === 'single_speaker'
                ? 'Validação anti-duplicação — foco em falante único (Fill)'
                : targetMode === 'fit'
                  ? 'Validação segura — quadro completo (Fit 16:9)'
                  : `Validação ajustada para ${declaredFaces} participante(s) real(is)`,
          };
        }
      }
    }

    // 3. Head/chin safety check on remaining person ROIs
    if (current.regions?.person1 && current.mode !== 'fit' && current.mode !== 'gameplay_full') {
      const p1 = current.regions.person1;
      const safeFaceCy = Number(clamp(p1.faceCy ?? p1.y + p1.height * 0.4, 0.16, 0.82).toFixed(3));
      const safeFaceCx = Number(clamp(p1.faceCx ?? p1.x + p1.width * 0.5, 0.08, 0.92).toFixed(3));
      if (safeFaceCy !== p1.faceCy || safeFaceCx !== p1.faceCx) {
        current = {
          ...current,
          regions: {
            ...current.regions,
            person1: {
              ...p1,
              faceCx: safeFaceCx,
              faceCy: safeFaceCy,
            },
          },
        };
      }
    }

    if (repairedFromMode) repairsCount++;
    const report: SmartLayoutValidationReport = {
      passed: issues.length === 0 || Boolean(repairedFromMode),
      issues,
      ...(repairedFromMode ? { repairedFromMode } : {}),
      ...(duplicatePrevented ? { duplicatePrevented } : {}),
      ...(textClippingPrevented ? { textClippingPrevented } : {}),
    };

    return {
      ...current,
      validation: report,
    };
  });

  return {
    ...config,
    intervals: validatedIntervals,
    ...(config.analysisSummary
      ? {
          analysisSummary: {
            ...config.analysisSummary,
            validationRepairsCount: repairsCount,
          },
        }
      : {}),
  };
}
