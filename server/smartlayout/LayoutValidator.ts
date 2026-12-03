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
      if (Math.hypot(exCx - cx, exCy - cy) < 0.14) return true;
      return computeRectIoU(roi, ex) >= 0.58;
    });

    if (!overlapsExisting) {
      distinct.push({
        ...roi,
        faceCx: Number(clamp(cx, 0.05, 0.95).toFixed(3)),
        faceCy: Number(clamp(cy, 0.14, 0.84).toFixed(3)),
      });
    }
  }
  return distinct;
}

/**
 * Pre-render Post-Composition Safety Validator:
 * 1. Prevents duplicate-person Split / Three / Four renders (crop IoU >= 0.35 or face dist < 0.14).
 * 2. Prevents empty/background/mic/lamp panels when distinct face count < layout panel count.
 * 3. Prevents destructive 9:16 vertical cropping on wide readable text, articles, slides, or objects/hands.
 * 4. Verifies screenshare / gameplay panel legibility (min height >= 45% when shared).
 * 5. Honors user-selected includedParticipantIds and enforces safe head/chin clearance.
 */
export function validateAndRepairSmartLayout(params: {
  config: SmartLayoutConfig;
  srcWidth: number;
  srcHeight: number;
}): SmartLayoutConfig {
  const { config, srcWidth, srcHeight } = params;
  const isAuto = !config.preset || config.preset === 'auto';
  const allowed = config.allowedAiLayouts;
  const identitySuppressed = (config.analysisSummary?.duplicateIdentitySuppressedCount ?? 0) > 0;
  let repairsCount = 0;

  const validatedIntervals = config.intervals.map((interval) => {
    const issues: string[] = [];
    let current: SmartLayoutInterval = { ...interval };
    let repairedFromMode: SmartLayoutIntervalMode | undefined;
    let duplicatePrevented = false;
    const identityDuplicatePrevented = identitySuppressed;
    let textClippingPrevented = false;
    let objectClippingPrevented = false;
    let emptyPanelPrevented = false;
    let screenshareLegibilityChecked = false;

    const distinctRois = extractDistinctValidatedRois(current);
    const needed = requiredPersonCount(current.mode);

    // 1. Wide text / article / slide / object-hand preservation guard
    const wideUnsafe =
      !current.contentFitContain &&
      (current.fitsVerticalSafe === false ||
        current.sceneClass === 'H_presentation_text' ||
        current.sceneClass === 'G_object_demo');

    if (
      wideUnsafe &&
      current.mode !== 'fit' &&
      !current.locked &&
      isAuto &&
      isAllowedMode('fit', allowed)
    ) {
      repairedFromMode = current.mode;
      issues.push('Conteúdo largo ou objeto cortado em 9:16 -> ajustado para Fit 16:9');
      if (current.sceneClass === 'G_object_demo') {
        objectClippingPrevented = true;
      } else {
        textClippingPrevented = true;
      }
      current = {
        ...current,
        mode: 'fit',
        decisionStatus: 'repaired',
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
      const hasEmptyOrMissingPanel =
        declaredFaces < needed || personCells.some((c) => c.outW < 64 || c.outH < 64);

      if (hasCropDuplicate || hasEmptyOrMissingPanel) {
        if (hasCropDuplicate) {
          issues.push('Rosto duplicado entre painéis detectado');
          duplicatePrevented = true;
        }
        if (hasEmptyOrMissingPanel) {
          issues.push(
            `Layout ${current.mode} exige ${needed} pessoas, mas apenas ${declaredFaces} confirmada(s)`
          );
          emptyPanelPrevented = true;
        }

        if (!current.locked && isAuto) {
          repairedFromMode = repairedFromMode ?? current.mode;
          const hasScreen =
            current.mode === 'two_speakers_content' ||
            current.sceneClass === 'E_speaker_screenshare' ||
            Boolean(current.visualElements?.includes('screenshare'));

          let targetMode: SmartLayoutIntervalMode = 'fit';
          if (declaredFaces >= 4 && !hasCropDuplicate && isAllowedMode('four_speakers', allowed)) {
            targetMode = 'four_speakers';
          } else if (declaredFaces >= 3 && isAllowedMode('three_speakers', allowed)) {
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
              : targetMode === 'speaker_content' || targetMode === 'two_speakers_content'
                ? 0.35
                : targetMode === 'three_speakers'
                  ? 0.44
                  : 0.5;

          current = {
            ...current,
            mode: targetMode,
            decisionStatus: 'repaired',
            sceneClass:
              targetMode === 'single_speaker'
                ? 'A_solo_speaker'
                : targetMode === 'two_speakers'
                  ? 'B_two_dialogue'
                  : targetMode === 'three_speakers'
                    ? 'C_three_dialogue'
                    : targetMode === 'four_speakers'
                      ? 'D_four_grid'
                      : targetMode === 'speaker_content' || targetMode === 'two_speakers_content'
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

    // 3. Screenshare / gameplay panel legibility & validity check
    if (
      current.mode === 'speaker_content' ||
      current.mode === 'two_speakers_content' ||
      current.mode === 'webcam_gameplay' ||
      current.mode === 'stacked'
    ) {
      screenshareLegibilityChecked = true;
      const cr = current.regions?.contentRegion;
      const engulfsFullFrameSpeakers =
        (current.mode === 'speaker_content' || current.mode === 'two_speakers_content') &&
        !config.facecamDetected &&
        !current.contentFitContain &&
        Boolean(cr && cr.width >= 0.85 && cr.height >= 0.85) &&
        distinctRois.some((r) => {
          const cx = r.faceCx ?? r.x + r.width * 0.5;
          const cy = r.faceCy ?? r.y + r.height * 0.42;
          return cr ? cx >= cr.x + 0.04 && cx <= cr.x + cr.width - 0.04 && cy >= cr.y + 0.04 && cy <= cr.y + cr.height - 0.04 : false;
        });

      if (engulfsFullFrameSpeakers && !current.locked && isAuto) {
        repairedFromMode = repairedFromMode ?? current.mode;
        issues.push('Região de tela inválida cobrindo os próprios participantes -> ajustado para enquadramento de falantes');
        const activeCount = current.activeSpeakerCount ?? distinctRois.length;
        const targetMode: SmartLayoutIntervalMode =
          current.mode === 'two_speakers_content' &&
          distinctRois.length >= 2 &&
          activeCount >= 2 &&
          isAllowedMode('two_speakers', allowed)
            ? 'two_speakers'
            : distinctRois.length >= 1 && isAllowedMode('single_speaker', allowed)
              ? 'single_speaker'
              : 'fit';
        const topRatio = targetMode === 'two_speakers' ? 0.5 : 1;
        current = {
          ...current,
          mode: targetMode,
          decisionStatus: 'repaired',
          sceneClass:
            targetMode === 'two_speakers'
              ? 'B_two_dialogue'
              : targetMode === 'single_speaker'
                ? 'A_solo_speaker'
                : 'H_presentation_text',
          regions: {
            ...current.regions,
            topRegion: { y: 0, height: topRatio },
            bottomRegion: { y: topRatio, height: Number((1 - topRatio).toFixed(3)) },
            splitRatioTop: topRatio,
          },
          reason:
            targetMode === 'single_speaker'
              ? '1 falante ativo em destaque — Fill 9:16'
              : targetMode === 'two_speakers'
                ? 'Diálogo entre 2 participantes — Split'
                : 'Quadro completo (Fit 16:9)',
        };
      } else {
        const curTop =
          current.regions?.splitRatioTop ??
          current.regions?.topRegion?.height ??
          (current.mode === 'webcam_gameplay' ? config.webcamRatio ?? 0.4 : 0.35);
        if (curTop > 0.54 && !current.locked && isAuto) {
          const clampedTop = 0.45;
          issues.push('Área de conteúdo muito estreita -> ajustada para preservar legibilidade');
          current = {
            ...current,
            decisionStatus: current.decisionStatus === 'accepted' ? 'accepted' : 'repaired',
            regions: {
              ...current.regions,
              topRegion: { y: 0, height: clampedTop },
              bottomRegion: { y: clampedTop, height: Number((1 - clampedTop).toFixed(3)) },
              splitRatioTop: clampedTop,
            },
          };
        }
      }
    }

    // 4. Head/chin safety check on all person ROIs
    if (current.regions && current.mode !== 'fit' && current.mode !== 'gameplay_full') {
      const clampPersonRoi = (roi: SmartLayoutRegionAdjustment | undefined): SmartLayoutRegionAdjustment | undefined => {
        if (!roi) return undefined;
        const safeFaceCy = Number(clamp(roi.faceCy ?? roi.y + roi.height * 0.4, 0.14, 0.84).toFixed(3));
        const safeFaceCx = Number(clamp(roi.faceCx ?? roi.x + roi.width * 0.5, 0.06, 0.94).toFixed(3));
        if (safeFaceCy === roi.faceCy && safeFaceCx === roi.faceCx) return roi;
        return { ...roi, faceCx: safeFaceCx, faceCy: safeFaceCy };
      };
      current = {
        ...current,
        regions: {
          ...current.regions,
          person1: clampPersonRoi(current.regions.person1),
          person2: clampPersonRoi(current.regions.person2),
          person3: clampPersonRoi(current.regions.person3),
          person4: clampPersonRoi(current.regions.person4),
        },
      };
    }

    if (repairedFromMode) repairsCount++;
    const report: SmartLayoutValidationReport = {
      passed: issues.length === 0 || Boolean(repairedFromMode),
      issues,
      ...(repairedFromMode ? { repairedFromMode } : {}),
      ...(duplicatePrevented ? { duplicatePrevented } : {}),
      ...(identityDuplicatePrevented ? { identityDuplicatePrevented } : {}),
      ...(textClippingPrevented ? { textClippingPrevented } : {}),
      ...(objectClippingPrevented ? { objectClippingPrevented } : {}),
      ...(emptyPanelPrevented ? { emptyPanelPrevented } : {}),
      ...(screenshareLegibilityChecked ? { screenshareLegibilityChecked } : {}),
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
