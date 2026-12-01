import type {
  MotionElementCategory,
  MotionGraphicsElement,
  MotionIntensity,
} from '../types.ts';

const CATEGORY_PRIORITY: Record<MotionElementCategory, number> = {
  dynamic_number: 5,
  infographic: 4,
  animated_icon: 3,
  highlight: 2,
  animated_text: 1,
};

function maxTotalElementsForClip(durationSec: number, intensity: MotionIntensity): number {
  const per15Sec = intensity === 'low' ? 2.2 : intensity === 'high' ? 6.5 : 4;
  return Math.max(2, Math.min(18, Math.round((Math.max(5, durationSec) / 15) * per15Sec)));
}

/**
 * Selects the highest-value contextual elements for the chosen intensity, prevents ugly visual
 * overlap at identical positions, and distributes concurrent items across layers 1..3.
 */
export function scheduleMotionTimeline(params: {
  candidates: MotionGraphicsElement[];
  clipDurationSec: number;
  intensity: MotionIntensity;
  avoidOverlap: boolean;
  maxConcurrent: number;
  keepManualOverrides?: boolean;
}): MotionGraphicsElement[] {
  const {
    candidates,
    clipDurationSec,
    intensity,
    avoidOverlap,
    maxConcurrent,
    keepManualOverrides = true,
  } = params;

  const limit = maxTotalElementsForClip(clipDurationSec, intensity);
  const clampedCap = Math.max(1, Math.min(3, maxConcurrent));

  const manualFixed = keepManualOverrides
    ? candidates.filter((c) => c.position.manualOverride)
    : [];
  const autoPool = candidates.filter((c) => !keepManualOverrides || !c.position.manualOverride);

  // Rank by semantic richness + spread across clip timeline
  const sorted = [...autoPool].sort((a, b) => {
    const pDiff = CATEGORY_PRIORITY[b.category] - CATEGORY_PRIORITY[a.category];
    if (pDiff !== 0) return pDiff;
    return a.startSec - b.startSec;
  });

  const accepted: MotionGraphicsElement[] = [...manualFixed];
  const minGapSameCategory = intensity === 'high' ? 0.6 : intensity === 'medium' ? 1.4 : 2.8;

  for (const cand of sorted) {
    if (accepted.length >= limit) break;
    const startSec = Number(Math.max(0, Math.min(clipDurationSec - 0.6, cand.startSec)).toFixed(2));
    const endSec = Number(Math.min(clipDurationSec, Math.max(startSec + 1.1, cand.endSec)).toFixed(2));
    if (endSec - startSec < 0.7) continue;

    // Avoid near-duplicate same-category spam right next to each other
    const sameCategoryTooClose = accepted.some(
      (ex) =>
        ex.category === cand.category &&
        Math.abs(ex.startSec - startSec) < minGapSameCategory &&
        ex.content.text === cand.content.text
    );
    if (sameCategoryTooClose) continue;

    const overlapping = accepted.filter(
      (ex) => startSec < ex.endSec - 0.08 && endSec > ex.startSec + 0.08
    );

    if (avoidOverlap && overlapping.length >= clampedCap) {
      continue;
    }

    // Assign first free layer 1..3 so concurrent items never collide in same track
    const usedLayers = new Set(overlapping.map((o) => o.layer));
    let layer = cand.layer || 1;
    if (usedLayers.has(layer)) {
      const freeLayer = [1, 2, 3].find((l) => !usedLayers.has(l));
      if (freeLayer) {
        layer = freeLayer;
      } else if (avoidOverlap) {
        continue;
      }
    }

    // Also offset vertical band slightly if two overlapping elements share the same center zone
    let adjustedPos = { ...cand.position };
    const sameSpot = overlapping.some(
      (o) => Math.abs(o.position.x - adjustedPos.x) < 0.22 && Math.abs(o.position.y - adjustedPos.y) < 0.1
    );
    if (sameSpot) {
      if (cand.category === 'animated_icon') {
        adjustedPos.x = adjustedPos.x > 0.5 ? 0.22 : 0.78;
      } else {
        adjustedPos.y = adjustedPos.y < 0.3 ? Number(Math.min(0.7, adjustedPos.y + 0.13).toFixed(3)) : Number(Math.max(0.14, adjustedPos.y - 0.13).toFixed(3));
      }
    }

    accepted.push({
      ...cand,
      startSec,
      endSec,
      layer,
      position: adjustedPos,
    });
  }

  return accepted.sort((a, b) => a.startSec - b.startSec || a.layer - b.layer);
}

export function moveMotionElement(
  elements: MotionGraphicsElement[],
  id: string,
  newStartSec: number,
  clipDuration: number,
  newLayer?: number
): MotionGraphicsElement[] {
  return elements.map((el) => {
    if (el.id !== id) return el;
    const dur = Math.max(0.5, el.endSec - el.startSec);
    const startSec = Number(Math.max(0, Math.min(Math.max(0, clipDuration - dur), newStartSec)).toFixed(2));
    const endSec = Number(Math.min(clipDuration, startSec + dur).toFixed(2));
    return {
      ...el,
      startSec,
      endSec,
      layer: newLayer ? Math.max(1, Math.min(3, newLayer)) : el.layer,
    };
  });
}

export function trimMotionElement(
  elements: MotionGraphicsElement[],
  id: string,
  newStartSec: number,
  newEndSec: number,
  clipDuration: number
): MotionGraphicsElement[] {
  return elements.map((el) => {
    if (el.id !== id) return el;
    const startSec = Number(Math.max(0, Math.min(clipDuration - 0.4, newStartSec)).toFixed(2));
    const endSec = Number(Math.max(startSec + 0.4, Math.min(clipDuration, newEndSec)).toFixed(2));
    return { ...el, startSec, endSec };
  });
}

export function duplicateMotionElement(
  elements: MotionGraphicsElement[],
  id: string,
  clipDuration: number
): { elements: MotionGraphicsElement[]; createdId: string | null } {
  const src = elements.find((e) => e.id === id);
  if (!src) return { elements, createdId: null };
  const dur = Math.max(0.6, src.endSec - src.startSec);
  const nextStart = Math.min(Math.max(0, clipDuration - dur), src.endSec + 0.25);
  const createdId = `mg_copy_${Date.now().toString(36)}_${Math.floor(Math.random() * 1000)}`;
  const copy: MotionGraphicsElement = {
    ...src,
    id: createdId,
    startSec: Number(nextStart.toFixed(2)),
    endSec: Number(Math.min(clipDuration, nextStart + dur).toFixed(2)),
    layer: src.layer < 3 ? src.layer + 1 : 1,
    content: { ...src.content },
    position: { ...src.position },
    animation: { ...src.animation },
    style: { ...src.style },
  };
  return { elements: [...elements, copy], createdId };
}
