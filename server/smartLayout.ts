import { analyzeForSmartLayout } from './smartlayout/SmartLayoutAnalysisEngine.ts';
import {
  composeSmartLayout,
  type SmartCompositionOptions,
} from './smartlayout/SmartCompositionEngine.ts';
import type { SmartLayoutConfig, TranscriptSegment } from './types.ts';

export function createDefaultSmartLayout(duration: number): SmartLayoutConfig {
  const safeDur = Math.max(1, Number(duration.toFixed(2)));
  const camera = { x: 0.68, y: 0.58, width: 0.29, height: 0.39 };
  return {
    enabled: true,
    preset: 'auto',
    camera,
    webcamRatio: 0.4,
    speakerTopRatio: 0.45,
    transitionDurationSec: 0.35,
    minDwellSec: 3.0,
    hysteresisMargin: 0.15,
    primaryFocus: 'auto',
    intervals: [
      {
        start: 0,
        end: safeDur,
        mode: 'webcam_gameplay',
        confidence: 0.7,
        focus: { x: 0.5, y: 0.5, width: 0.62, height: 0.88 },
        regions: {
          topRegion: { y: 0, height: 0.4 },
          bottomRegion: { y: 0.4, height: 0.6 },
          person1: {
            ...camera,
            faceCx: camera.x + camera.width * 0.5,
            faceCy: camera.y + camera.height * 0.42,
            faceHeight: camera.height * 0.44,
          },
          contentRegion: { x: 0.19, y: 0.06, width: 0.62, height: 0.88 },
          splitRatioTop: 0.4,
        },
        reason: 'Composição padrão webcam + conteúdo (40% / 60%)',
      },
    ],
    autoDetected: false,
  };
}

export interface SuggestSmartLayoutOptions extends SmartCompositionOptions {
  hasAudio?: boolean;
  srcWidth?: number;
  srcHeight?: number;
  respectUserCameraBox?: boolean;
}

/**
 * Runs full multimodal AI Smart Layout analysis (VAD, faces, corner webcam + face centroid,
 * content/screen ROI, scene changes) and composes hysteresis-stabilized 9:16 intervals.
 */
export async function suggestSmartLayout(
  filePath: string,
  startTime: number,
  endTime: number,
  segments: TranscriptSegment[],
  camera?: SmartLayoutConfig['camera'],
  options: SuggestSmartLayoutOptions = {}
): Promise<SmartLayoutConfig> {
  const analysis = await analyzeForSmartLayout({
    mediaPath: filePath,
    startTime,
    endTime,
    hasAudio: options.hasAudio ?? true,
    srcWidth: options.srcWidth ?? 1920,
    srcHeight: options.srcHeight ?? 1080,
    segments,
    userCameraBox: camera,
    respectUserCameraBox: Boolean(options.respectUserCameraBox),
  });

  return composeSmartLayout(analysis, {
    preset: options.preset ?? 'auto',
    targetAspectRatio: options.targetAspectRatio,
    allowedAiLayouts: options.allowedAiLayouts,
    fitCropRatio: options.fitCropRatio,
    webcamRatio: options.webcamRatio ?? 0.4,
    speakerTopRatio: options.speakerTopRatio,
    transitionDurationSec: options.transitionDurationSec ?? 0.35,
    minDwellSec: options.minDwellSec ?? 2.0,
    hysteresisMargin: options.hysteresisMargin ?? 0.15,
    primaryFocus: options.primaryFocus ?? 'auto',
    manualOverrides: options.manualOverrides,
  });
}
