import type {
  ColorEnhancementPreset,
  TalkingVideoEnhancementConfig,
} from '../types.ts';

export function resolveColorPresetConfig(
  preset: ColorEnhancementPreset,
  enabled: boolean = true
): TalkingVideoEnhancementConfig {
  switch (preset) {
    case 'cinematic':
      return {
        enabled,
        preset,
        exposure: -0.02,
        contrast: 1.1,
        saturation: 1.06,
        temperature: 0.15,
        sharpness: 0.35,
        whiteBalance: true,
      };
    case 'warm':
      return {
        enabled,
        preset,
        exposure: 0.02,
        contrast: 1.05,
        saturation: 1.12,
        temperature: 0.45,
        sharpness: 0.25,
        whiteBalance: true,
      };
    case 'cool':
      return {
        enabled,
        preset,
        exposure: 0.01,
        contrast: 1.06,
        saturation: 1.04,
        temperature: -0.4,
        sharpness: 0.25,
        whiteBalance: true,
      };
    case 'studio':
      return {
        enabled,
        preset,
        exposure: 0.04,
        contrast: 1.08,
        saturation: 1.08,
        temperature: 0.05,
        sharpness: 0.45,
        whiteBalance: true,
      };
    case 'natural':
    default:
      return {
        enabled,
        preset: 'natural',
        exposure: 0.01,
        contrast: 1.04,
        saturation: 1.05,
        temperature: 0,
        sharpness: 0.2,
        whiteBalance: false,
      };
  }
}

/**
 * Adapts automatic lighting adjustments safely when low light, overexposure, or low contrast is detected.
 */
export function adaptVideoEnhancementForDiagnostics(
  base: TalkingVideoEnhancementConfig,
  diagnostics: { lowLight: boolean; overExposed: boolean; lowContrast: boolean }
): TalkingVideoEnhancementConfig {
  if (!base.enabled) return base;
  const next = { ...base };
  if (diagnostics.lowLight) {
    next.exposure = Math.min(0.14, Math.max(next.exposure, 0.06));
    next.contrast = Math.max(next.contrast, 1.07);
  } else if (diagnostics.overExposed) {
    next.exposure = Math.max(-0.14, Math.min(next.exposure, -0.05));
    next.contrast = Math.max(next.contrast, 1.04);
  }
  if (diagnostics.lowContrast) {
    next.contrast = Math.min(1.18, Math.max(next.contrast, 1.1));
    next.whiteBalance = true;
  }
  return next;
}

/**
 * Builds FFmpeg color, lighting, temperature, and sharpening filters.
 */
export function buildVideoEnhancementFilters(
  config: TalkingVideoEnhancementConfig
): string[] {
  if (!config.enabled) return [];

  const filters: string[] = [];
  const brightness = Math.max(-0.2, Math.min(0.2, config.exposure || 0));
  const contrast = Math.max(0.85, Math.min(1.25, config.contrast || 1));
  const saturation = Math.max(0.8, Math.min(1.3, config.saturation || 1));

  if (
    Math.abs(brightness) >= 0.005 ||
    Math.abs(contrast - 1) >= 0.005 ||
    Math.abs(saturation - 1) >= 0.005
  ) {
    filters.push(
      `eq=brightness=${brightness.toFixed(3)}:contrast=${contrast.toFixed(3)}:saturation=${saturation.toFixed(3)}`
    );
  }

  if (config.whiteBalance) {
    filters.push(
      'colorlevels=rimin=0.02:gimin=0.02:bimin=0.02:rimax=0.98:gimax=0.98:bimax=0.98'
    );
  }

  if (Math.abs(config.temperature || 0) >= 0.05) {
    // Map -1..1 -> 8800K (cool) .. 4500K (warm) centered around 6500K neutral
    const tempVal = Math.max(-1, Math.min(1, config.temperature));
    const kelvin = Math.round(6500 - tempVal * 2000);
    filters.push(`colortemperature=temperature=${kelvin}`);
  }

  if ((config.sharpness || 0) >= 0.08) {
    const amount = Math.max(0.1, Math.min(0.9, config.sharpness));
    filters.push(`unsharp=5:5:${amount.toFixed(2)}:5:5:0.0`);
  }

  return filters;
}
