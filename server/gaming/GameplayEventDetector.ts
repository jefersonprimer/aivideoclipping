import type { FacecamDetectionResult } from './FacecamDetector.ts';
import type { VisualScanSummary } from './VisualStreamAnalyzer.ts';

export interface SecondGameplayEvent {
  t: number;
  motionScore: number; // 0..100 gameplay motion excluding facecam
  flashBurst: boolean; // sudden scene/explosion/banner flash
  sceneCutScore: number; // 0..100
  focusX: number; // 0..1 horizontal center of gameplay action
  focusY: number; // 0..1 vertical center of gameplay action
  isStatic: boolean;
}

export interface GameplayEventTimeline {
  durationSec: number;
  avgMotionScore: number;
  staticRatio: number;
  events: SecondGameplayEvent[];
}

export function detectGameplayEvents(
  visualScan: VisualScanSummary,
  facecam: FacecamDetectionResult,
  durationSec: number
): GameplayEventTimeline {
  const safeDur = Math.max(1, Math.ceil(durationSec));
  if (!visualScan.samples.length) {
    return {
      durationSec,
      avgMotionScore: 30,
      staticRatio: 0,
      events: Array.from({ length: safeDur }, (_, t) => ({
        t,
        motionScore: 30,
        flashBurst: false,
        sceneCutScore: 0,
        focusX: 0.5,
        focusY: 0.5,
        isStatic: false,
      })),
    };
  }

  // Identify 4x3 grid cells overlapped by detected facecam so gameplay tracker ignores facecam motion
  const camCells = new Set<number>();
  if (facecam.detected) {
    const x0 = Math.floor(facecam.box.x * 4);
    const x1 = Math.min(3, Math.floor((facecam.box.x + facecam.box.width) * 4));
    const y0 = Math.floor(facecam.box.y * 3);
    const y1 = Math.min(2, Math.floor((facecam.box.y + facecam.box.height) * 3));
    for (let gy = y0; gy <= y1; gy++) {
      for (let gx = x0; gx <= x1; gx++) {
        camCells.add(gy * 4 + gx);
      }
    }
  }

  const events: SecondGameplayEvent[] = [];
  let motionTotal = 0;
  let staticCount = 0;

  for (let sec = 0; sec < safeDur; sec++) {
    const sampleIdx = Math.min(
      visualScan.samples.length - 1,
      Math.max(0, Math.round(sec * visualScan.sampleFps))
    );
    const sample = visualScan.samples[sampleIdx];

    let weightedX = 0;
    let weightedY = 0;
    let totalWeight = 0;
    let activeMotionSum = 0;
    let activeCellCount = 0;

    for (let gy = 0; gy < 3; gy++) {
      for (let gx = 0; gx < 4; gx++) {
        const cell = gy * 4 + gx;
        if (camCells.has(cell) && camCells.size < 10) continue;
        const m = sample.gridMotion[cell] ?? 0;
        activeMotionSum += m;
        activeCellCount++;
        const cx = (gx + 0.5) / 4;
        const cy = (gy + 0.5) / 3;
        weightedX += cx * (m + 0.2);
        weightedY += cy * (m + 0.2);
        totalWeight += m + 0.2;
      }
    }

    const avgCellMotion = activeCellCount > 0 ? activeMotionSum / activeCellCount : 0;
    const motionScore = Math.round(Math.max(0, Math.min(100, avgCellMotion * 4.2)));
    const focusX = totalWeight > 0 ? Number((weightedX / totalWeight).toFixed(3)) : 0.5;
    const focusY = totalWeight > 0 ? Number((weightedY / totalWeight).toFixed(3)) : 0.5;
    const isStatic = avgCellMotion < 2.2;
    const flashBurst = sample.avgLumaDelta >= 14 || sample.sceneCutScore >= 42;

    if (isStatic) staticCount++;
    motionTotal += motionScore;

    events.push({
      t: sec,
      motionScore,
      flashBurst,
      sceneCutScore: sample.sceneCutScore,
      focusX,
      focusY,
      isStatic,
    });
  }

  return {
    durationSec,
    avgMotionScore: Math.round(motionTotal / Math.max(1, events.length)),
    staticRatio: Number((staticCount / Math.max(1, events.length)).toFixed(3)),
    events,
  };
}
