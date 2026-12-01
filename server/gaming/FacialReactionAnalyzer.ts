import type { FacecamDetectionResult } from './FacecamDetector.ts';
import type { VisualScanSummary } from './VisualStreamAnalyzer.ts';

export interface SecondFacialReaction {
  t: number;
  reactionScore: number; // 0..100 inside facecam region
  headMovementBurst: boolean;
}

export function analyzeFacialReactions(
  visualScan: VisualScanSummary,
  facecam: FacecamDetectionResult,
  durationSec: number
): SecondFacialReaction[] {
  const safeDur = Math.max(1, Math.ceil(durationSec));
  if (!facecam.detected || facecam.zoneIndex < 0 || !visualScan.samples.length) {
    return Array.from({ length: safeDur }, (_, t) => ({
      t,
      reactionScore: 0,
      headMovementBurst: false,
    }));
  }

  const zoneIdx = facecam.zoneIndex;
  const rawMotions = visualScan.samples.map((s) => s.zoneStats[zoneIdx]?.motion ?? 0);
  const sorted = [...rawMotions].sort((a, b) => a - b);
  const baseline = sorted[Math.floor(sorted.length * 0.5)] || 2;

  const perSecond: SecondFacialReaction[] = [];
  for (let sec = 0; sec < safeDur; sec++) {
    // Map integer second to nearest sample (supports 0.5 fps or 1 fps scans)
    const sampleIdx = Math.min(
      visualScan.samples.length - 1,
      Math.max(0, Math.round(sec * visualScan.sampleFps))
    );
    const motion = rawMotions[sampleIdx] ?? 0;
    const delta = Math.max(0, motion - baseline);
    const reactionScore = Math.round(
      Math.max(0, Math.min(100, (motion * 3.5) + delta * 6.5))
    );

    perSecond.push({
      t: sec,
      reactionScore,
      headMovementBurst: delta >= Math.max(2.5, baseline * 0.85) && motion >= 4.5,
    });
  }

  return perSecond;
}
