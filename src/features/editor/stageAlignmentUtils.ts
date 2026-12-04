export interface StageAlignBox {
  id: string;
  left: number; // 0..1
  top: number; // 0..1
  width: number; // 0..1
  height: number; // 0..1
}

export type StageAlignmentGuideState = 'aligned' | 'approaching';

export type StageAlignmentGuide =
  | {
      id: string;
      orientation: 'vertical';
      scope: 'stage_center' | 'sibling';
      state: StageAlignmentGuideState;
      x: number; // 0..1
      y1: number; // 0..1
      y2: number; // 0..1
      gapY1?: number;
      gapY2?: number;
    }
  | {
      id: string;
      orientation: 'horizontal';
      scope: 'stage_center' | 'sibling';
      state: StageAlignmentGuideState;
      y: number; // 0..1
      x1: number; // 0..1
      x2: number; // 0..1
      gapX1?: number;
      gapX2?: number;
    };

export interface ComputeStageAlignmentParams {
  rawLeft: number;
  rawTop: number;
  width: number;
  height: number;
  minLeft?: number;
  maxLeft?: number;
  minTop?: number;
  maxTop?: number;
  siblings: StageAlignBox[];
  thresholdX?: number;
  thresholdY?: number;
  previewThresholdX?: number;
  previewThresholdY?: number;
  disableSnap?: boolean;
  lockX?: boolean;
  lockY?: boolean;
}

export interface ComputeStageAlignmentResult {
  snappedLeft: number;
  snappedTop: number;
  snappedCenterX: number;
  snappedCenterY: number;
  guides: StageAlignmentGuide[];
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function collectStageAlignBoxesFromContainer(
  container: HTMLElement | null,
  excludeId?: string
): StageAlignBox[] {
  if (!container) return [];
  const rootRect = container.getBoundingClientRect();
  if (rootRect.width <= 1 || rootRect.height <= 1) return [];

  const nodes = container.querySelectorAll<HTMLElement>('[data-stage-align-id]');
  const result: StageAlignBox[] = [];
  nodes.forEach((node) => {
    const id = node.dataset.stageAlignId;
    if (!id || id === excludeId) return;
    const r = node.getBoundingClientRect();
    if (r.width <= 1 || r.height <= 1) return;
    const left = (r.left - rootRect.left) / rootRect.width;
    const top = (r.top - rootRect.top) / rootRect.height;
    const width = r.width / rootRect.width;
    const height = r.height / rootRect.height;
    result.push({
      id,
      left,
      top,
      width,
      height,
    });
  });
  return result;
}

interface AxisCandidate {
  diff: number;
  snappedValue: number; // snapped left (for X) or top (for Y)
  linePos: number; // snapped x (for vertical line) or y (for horizontal line)
  priority: number; // higher wins ties (stage center & center-to-center > edge-to-edge)
  scope: 'stage_center' | 'sibling';
  sibling?: StageAlignBox;
}

export function computeStageAlignment(
  params: ComputeStageAlignmentParams
): ComputeStageAlignmentResult {
  const {
    rawLeft,
    rawTop,
    width,
    height,
    minLeft = 0,
    maxLeft = Math.max(0, 1 - width),
    minTop = 0,
    maxTop = Math.max(0, 1 - height),
    siblings,
    thresholdX = 0.02,
    thresholdY = 0.018,
    previewThresholdX = 0.14,
    previewThresholdY = 0.12,
    disableSnap = false,
    lockX = false,
    lockY = false,
  } = params;

  const stageCenterPreviewX = Math.max(previewThresholdX, 0.25);
  const stageCenterPreviewY = Math.max(previewThresholdY, 0.22);

  const clampedRawLeft = clamp(rawLeft, minLeft, maxLeft);
  const clampedRawTop = clamp(rawTop, minTop, maxTop);

  const rawCx = clampedRawLeft + width / 2;
  const rawRight = clampedRawLeft + width;
  const rawCy = clampedRawTop + height / 2;
  const rawBottom = clampedRawTop + height;

  let snappedLeft = clampedRawLeft;
  let snappedTop = clampedRawTop;

  if (!disableSnap && !lockX) {
    const xCandidates: AxisCandidate[] = [];

    // 1) Stage horizontal center (renders vertical line at x = 0.5)
    const stageCenterTargetLeft = 0.5 - width / 2;
    if (
      stageCenterTargetLeft >= minLeft - 0.001 &&
      stageCenterTargetLeft <= maxLeft + 0.001
    ) {
      const d = Math.abs(rawCx - 0.5);
      if (d <= thresholdX) {
        xCandidates.push({
          diff: d,
          snappedValue: clamp(stageCenterTargetLeft, minLeft, maxLeft),
          linePos: 0.5,
          priority: 4,
          scope: 'stage_center',
        });
      }
    }

    // 2) Sibling vertical alignments (center-x, left, right)
    for (const sib of siblings) {
      const sibCx = sib.left + sib.width / 2;
      const sibRight = sib.left + sib.width;

      const checks: Array<{
        anchor: number;
        sibEdge: number;
        targetLeft: number;
        prio: number;
      }> = [
        { anchor: rawCx, sibEdge: sibCx, targetLeft: sibCx - width / 2, prio: 3 },
        { anchor: clampedRawLeft, sibEdge: sib.left, targetLeft: sib.left, prio: 2 },
        { anchor: rawRight, sibEdge: sibRight, targetLeft: sibRight - width, prio: 2 },
      ];

      for (const c of checks) {
        if (c.targetLeft < minLeft - 0.001 || c.targetLeft > maxLeft + 0.001) continue;
        const d = Math.abs(c.anchor - c.sibEdge);
        if (d <= thresholdX) {
          xCandidates.push({
            diff: d,
            snappedValue: clamp(c.targetLeft, minLeft, maxLeft),
            linePos: c.sibEdge,
            priority: c.prio,
            scope: 'sibling',
            sibling: sib,
          });
        }
      }
    }

    if (xCandidates.length > 0) {
      xCandidates.sort((a, b) => {
        const diffDelta = a.diff - b.diff;
        if (Math.abs(diffDelta) > 0.0035) return diffDelta;
        return b.priority - a.priority;
      });
      snappedLeft = xCandidates[0].snappedValue;
    }
  }

  if (!disableSnap && !lockY) {
    const yCandidates: AxisCandidate[] = [];

    // 1) Stage vertical center (renders horizontal line at y = 0.5)
    const stageCenterTargetTop = 0.5 - height / 2;
    if (
      stageCenterTargetTop >= minTop - 0.001 &&
      stageCenterTargetTop <= maxTop + 0.001
    ) {
      const d = Math.abs(rawCy - 0.5);
      if (d <= thresholdY) {
        yCandidates.push({
          diff: d,
          snappedValue: clamp(stageCenterTargetTop, minTop, maxTop),
          linePos: 0.5,
          priority: 4,
          scope: 'stage_center',
        });
      }
    }

    // 2) Sibling horizontal alignments (center-y, top, bottom)
    for (const sib of siblings) {
      const sibCy = sib.top + sib.height / 2;
      const sibBottom = sib.top + sib.height;

      const checks: Array<{
        anchor: number;
        sibEdge: number;
        targetTop: number;
        prio: number;
      }> = [
        { anchor: rawCy, sibEdge: sibCy, targetTop: sibCy - height / 2, prio: 3 },
        { anchor: clampedRawTop, sibEdge: sib.top, targetTop: sib.top, prio: 2 },
        { anchor: rawBottom, sibEdge: sibBottom, targetTop: sibBottom - height, prio: 2 },
      ];

      for (const c of checks) {
        if (c.targetTop < minTop - 0.001 || c.targetTop > maxTop + 0.001) continue;
        const d = Math.abs(c.anchor - c.sibEdge);
        if (d <= thresholdY) {
          yCandidates.push({
            diff: d,
            snappedValue: clamp(c.targetTop, minTop, maxTop),
            linePos: c.sibEdge,
            priority: c.prio,
            scope: 'sibling',
            sibling: sib,
          });
        }
      }
    }

    if (yCandidates.length > 0) {
      yCandidates.sort((a, b) => {
        const diffDelta = a.diff - b.diff;
        if (Math.abs(diffDelta) > 0.0035) return diffDelta;
        return b.priority - a.priority;
      });
      snappedTop = yCandidates[0].snappedValue;
    }
  }

  // Compute exact (solid) AND approaching (dashed, before crossing) guides
  const finalCx = snappedLeft + width / 2;
  const finalRight = snappedLeft + width;
  const finalCy = snappedTop + height / 2;
  const finalBottom = snappedTop + height;

  const guides: StageAlignmentGuide[] = [];
  const exactTol = 0.0035;

  // Stage center vertical guide (shows before crossing 50%, solid when aligned)
  if (!lockX) {
    const centerDistX = Math.abs(finalCx - 0.5);
    if (centerDistX <= exactTol) {
      guides.push({
        id: 'stage-center-v',
        orientation: 'vertical',
        scope: 'stage_center',
        state: 'aligned',
        x: 0.5,
        y1: 0,
        y2: 1,
      });
    } else if (centerDistX <= stageCenterPreviewX) {
      guides.push({
        id: 'stage-center-v',
        orientation: 'vertical',
        scope: 'stage_center',
        state: 'approaching',
        x: 0.5,
        y1: 0,
        y2: 1,
      });
    }
  }

  // Stage center horizontal guide (shows before crossing 50%, solid when aligned)
  if (!lockY) {
    const centerDistY = Math.abs(finalCy - 0.5);
    if (centerDistY <= exactTol) {
      guides.push({
        id: 'stage-center-h',
        orientation: 'horizontal',
        scope: 'stage_center',
        state: 'aligned',
        y: 0.5,
        x1: 0,
        x2: 1,
      });
    } else if (centerDistY <= stageCenterPreviewY) {
      guides.push({
        id: 'stage-center-h',
        orientation: 'horizontal',
        scope: 'stage_center',
        state: 'approaching',
        y: 0.5,
        x1: 0,
        x2: 1,
      });
    }
  }

  // Sibling vertical lines (column alignment)
  if (!lockX) {
    const alignedSibV: StageAlignmentGuide[] = [];
    let bestApproachingSibV: { dist: number; guide: StageAlignmentGuide } | null = null;

    for (const sib of siblings) {
      const sibCx = sib.left + sib.width / 2;
      const sibRight = sib.left + sib.width;
      const sibBottom = sib.top + sib.height;

      const y1 = Math.min(snappedTop, sib.top);
      const y2 = Math.max(finalBottom, sibBottom);
      const lowerTop = Math.max(snappedTop, sib.top);
      const upperBottom = Math.min(finalBottom, sibBottom);
      const hasGap = lowerTop > upperBottom + 0.002;
      const gapFields = hasGap ? { gapY1: upperBottom, gapY2: lowerTop } : {};

      const dCx = Math.abs(finalCx - sibCx);
      const dLeft = Math.abs(snappedLeft - sib.left);
      const dRight = Math.abs(finalRight - sibRight);

      if (dCx <= exactTol) {
        alignedSibV.push({
          id: `sib-v-cx-${sib.id}`,
          orientation: 'vertical',
          scope: 'sibling',
          state: 'aligned',
          x: sibCx,
          y1,
          y2,
          ...gapFields,
        });
      } else {
        if (dLeft <= exactTol) {
          alignedSibV.push({
            id: `sib-v-l-${sib.id}`,
            orientation: 'vertical',
            scope: 'sibling',
            state: 'aligned',
            x: sib.left,
            y1,
            y2,
            ...gapFields,
          });
        }
        if (dRight <= exactTol) {
          alignedSibV.push({
            id: `sib-v-r-${sib.id}`,
            orientation: 'vertical',
            scope: 'sibling',
            state: 'aligned',
            x: sibRight,
            y1,
            y2,
            ...gapFields,
          });
        }
      }

      if (dCx > exactTol && dLeft > exactTol && dRight > exactTol) {
        const candidates = [
          { dist: dCx, x: sibCx, key: 'cx' },
          { dist: dLeft, x: sib.left, key: 'l' },
          { dist: dRight, x: sibRight, key: 'r' },
        ].sort((a, b) => a.dist - b.dist);
        const closest = candidates[0];
        if (
          closest.dist <= previewThresholdX &&
          (!bestApproachingSibV || closest.dist < bestApproachingSibV.dist)
        ) {
          bestApproachingSibV = {
            dist: closest.dist,
            guide: {
              id: `sib-v-app-${closest.key}-${sib.id}`,
              orientation: 'vertical',
              scope: 'sibling',
              state: 'approaching',
              x: closest.x,
              y1,
              y2,
              ...gapFields,
            },
          };
        }
      }
    }

    if (alignedSibV.length > 0) {
      guides.push(...alignedSibV);
    } else if (bestApproachingSibV) {
      guides.push(bestApproachingSibV.guide);
    }
  }

  // Sibling horizontal lines (side-by-side alignment)
  if (!lockY) {
    const alignedSibH: StageAlignmentGuide[] = [];
    let bestApproachingSibH: { dist: number; guide: StageAlignmentGuide } | null = null;

    for (const sib of siblings) {
      const sibCy = sib.top + sib.height / 2;
      const sibRight = sib.left + sib.width;
      const sibBottom = sib.top + sib.height;

      const x1 = Math.min(snappedLeft, sib.left);
      const x2 = Math.max(finalRight, sibRight);
      const rightStart = Math.max(snappedLeft, sib.left);
      const leftEnd = Math.min(finalRight, sibRight);
      const hasGap = rightStart > leftEnd + 0.002;
      const gapFields = hasGap ? { gapX1: leftEnd, gapX2: rightStart } : {};

      const dCy = Math.abs(finalCy - sibCy);
      const dTop = Math.abs(snappedTop - sib.top);
      const dBottom = Math.abs(finalBottom - sibBottom);

      if (dCy <= exactTol) {
        alignedSibH.push({
          id: `sib-h-cy-${sib.id}`,
          orientation: 'horizontal',
          scope: 'sibling',
          state: 'aligned',
          y: sibCy,
          x1,
          x2,
          ...gapFields,
        });
      } else {
        if (dTop <= exactTol) {
          alignedSibH.push({
            id: `sib-h-t-${sib.id}`,
            orientation: 'horizontal',
            scope: 'sibling',
            state: 'aligned',
            y: sib.top,
            x1,
            x2,
            ...gapFields,
          });
        }
        if (dBottom <= exactTol) {
          alignedSibH.push({
            id: `sib-h-b-${sib.id}`,
            orientation: 'horizontal',
            scope: 'sibling',
            state: 'aligned',
            y: sibBottom,
            x1,
            x2,
            ...gapFields,
          });
        }
      }

      if (dCy > exactTol && dTop > exactTol && dBottom > exactTol) {
        const candidates = [
          { dist: dCy, y: sibCy, key: 'cy' },
          { dist: dTop, y: sib.top, key: 't' },
          { dist: dBottom, y: sibBottom, key: 'b' },
        ].sort((a, b) => a.dist - b.dist);
        const closest = candidates[0];
        if (
          closest.dist <= previewThresholdY &&
          (!bestApproachingSibH || closest.dist < bestApproachingSibH.dist)
        ) {
          bestApproachingSibH = {
            dist: closest.dist,
            guide: {
              id: `sib-h-app-${closest.key}-${sib.id}`,
              orientation: 'horizontal',
              scope: 'sibling',
              state: 'approaching',
              y: closest.y,
              x1,
              x2,
              ...gapFields,
            },
          };
        }
      }
    }

    if (alignedSibH.length > 0) {
      guides.push(...alignedSibH);
    } else if (bestApproachingSibH) {
      guides.push(bestApproachingSibH.guide);
    }
  }

  return {
    snappedLeft: Number(snappedLeft.toFixed(4)),
    snappedTop: Number(snappedTop.toFixed(4)),
    snappedCenterX: Number(finalCx.toFixed(4)),
    snappedCenterY: Number(finalCy.toFixed(4)),
    guides,
  };
}
