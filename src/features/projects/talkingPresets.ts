import type {
  AudioEnhancementPreset,
  ColorEnhancementPreset,
  TalkingAudioEnhancementConfig,
  TalkingEditConfig,
  TalkingEditPreset,
  TalkingVideoEnhancementConfig,
  TalkingVideoType,
} from '../../types/studio';

export const TALKING_TYPE_LABELS: Record<TalkingVideoType, string> = {
  talking_head: 'Talking Head',
  podcast: 'Podcast',
  interview: 'Entrevista',
  educational: 'Educativo',
  commentary: 'Opinião / Comentário',
  reaction: 'Reaction',
};

export const AUDIO_PRESET_LABELS: Record<AudioEnhancementPreset, string> = {
  voice_clean: 'Voice Clean',
  podcast: 'Podcast',
  studio_voice: 'Studio Voice',
  natural: 'Natural',
  strong_noise_reduction: 'Redução Forte de Ruído',
};

export const COLOR_PRESET_LABELS: Record<ColorEnhancementPreset, string> = {
  natural: 'Natural',
  cinematic: 'Cinematic',
  warm: 'Quente',
  cool: 'Frio',
  studio: 'Estúdio',
};

export function resolveClientAudioPreset(
  preset: AudioEnhancementPreset,
  enabled: boolean = true
): TalkingAudioEnhancementConfig {
  switch (preset) {
    case 'podcast':
      return {
        enabled,
        preset,
        noiseReduction: true,
        hissReduction: true,
        humReduction: true,
        normalize: true,
        compression: true,
        voiceEq: true,
        peakLimiter: true,
        clarityBoost: true,
        outputGainDb: 0,
      };
    case 'studio_voice':
      return {
        enabled,
        preset,
        noiseReduction: true,
        hissReduction: true,
        humReduction: true,
        normalize: true,
        compression: true,
        voiceEq: true,
        peakLimiter: true,
        clarityBoost: true,
        outputGainDb: 1.5,
      };
    case 'strong_noise_reduction':
      return {
        enabled,
        preset,
        noiseReduction: true,
        hissReduction: true,
        humReduction: true,
        normalize: true,
        compression: true,
        voiceEq: true,
        peakLimiter: true,
        clarityBoost: false,
        outputGainDb: 1,
      };
    case 'natural':
      return {
        enabled,
        preset,
        noiseReduction: false,
        hissReduction: false,
        humReduction: true,
        normalize: true,
        compression: false,
        voiceEq: false,
        peakLimiter: true,
        clarityBoost: false,
        outputGainDb: 0,
      };
    case 'voice_clean':
    default:
      return {
        enabled,
        preset: 'voice_clean',
        noiseReduction: true,
        hissReduction: true,
        humReduction: true,
        normalize: true,
        compression: true,
        voiceEq: true,
        peakLimiter: true,
        clarityBoost: false,
        outputGainDb: 0,
      };
  }
}

export function resolveClientColorPreset(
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

export function buildTalkingEditPreset(preset: TalkingEditPreset): TalkingEditConfig {
  if (preset === 'clean') {
    return {
      enabled: true,
      preset: 'clean',
      smartCuts: {
        enabled: true,
        mode: 'light',
        minSilenceSec: 0.75,
        softTransitions: true,
      },
      fillerRemoval: {
        enabled: true,
        autoApproveSafe: false,
      },
      smartZoom: {
        enabled: true,
        intensity: 'light',
      },
      broll: {
        mode: 'suggested',
      },
      audioEnhancement: resolveClientAudioPreset('voice_clean', true),
      videoEnhancement: resolveClientColorPreset('natural', true),
      backgroundMusic: {
        enabled: false,
        trackId: 'ambient-focus',
        volume: 0.1,
        fadeInSec: 1.0,
        fadeOutSec: 1.5,
        autoDucking: true,
      },
      smartGraphics: { enabled: false },
      hookGenerator: { enabled: false, animatedIntro: false },
      smartLayoutMode: 'single_speaker',
      exportSettings: { codec: 'h264', resolution: '1080p' },
    };
  }

  if (preset === 'viral') {
    return {
      enabled: true,
      preset: 'viral',
      smartCuts: {
        enabled: true,
        mode: 'aggressive',
        minSilenceSec: 0.35,
        softTransitions: true,
      },
      fillerRemoval: {
        enabled: true,
        autoApproveSafe: true,
      },
      smartZoom: {
        enabled: true,
        intensity: 'dynamic',
      },
      broll: {
        mode: 'auto',
      },
      audioEnhancement: resolveClientAudioPreset('studio_voice', true),
      videoEnhancement: resolveClientColorPreset('studio', true),
      backgroundMusic: {
        enabled: true,
        trackId: 'corporate-tech',
        volume: 0.14,
        fadeInSec: 0.8,
        fadeOutSec: 1.2,
        autoDucking: true,
      },
      smartGraphics: { enabled: true },
      hookGenerator: { enabled: true, animatedIntro: true },
      smartLayoutMode: 'smart_dynamic',
      exportSettings: { codec: 'h264', resolution: '1080p' },
    };
  }

  // dynamic (recommended balanced default)
  return {
    enabled: true,
    preset: 'dynamic',
    smartCuts: {
      enabled: true,
      mode: 'balanced',
      minSilenceSec: 0.55,
      softTransitions: true,
    },
    fillerRemoval: {
      enabled: true,
      autoApproveSafe: true,
    },
    smartZoom: {
      enabled: true,
      intensity: 'medium',
    },
    broll: {
      mode: 'suggested',
    },
    audioEnhancement: resolveClientAudioPreset('podcast', true),
    videoEnhancement: resolveClientColorPreset('natural', true),
    backgroundMusic: {
      enabled: true,
      trackId: 'lofi-chill',
      volume: 0.12,
      fadeInSec: 0.8,
      fadeOutSec: 1.2,
      autoDucking: true,
    },
    smartGraphics: { enabled: true },
    hookGenerator: { enabled: true, animatedIntro: true },
    smartLayoutMode: 'smart_dynamic',
    exportSettings: { codec: 'h264', resolution: '1080p' },
  };
}
