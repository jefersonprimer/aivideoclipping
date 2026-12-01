import type {
  EnhanceAudioConfig,
  EnhanceAudioEngine,
  EnhanceAudioNoiseIntensity,
} from '../../types/studio';

export const NOISE_INTENSITY_OPTIONS: Array<{
  id: EnhanceAudioNoiseIntensity;
  label: string;
  description: string;
}> = [
  {
    id: 'low',
    label: 'Baixa',
    description: 'Preserva máximo timbre natural',
  },
  {
    id: 'medium',
    label: 'Média',
    description: 'Equilíbrio entre clareza e voz natural',
  },
  {
    id: 'high',
    label: 'Alta',
    description: 'Remove ventilador, trânsito e chiado forte',
  },
];

export const AUDIO_ENGINE_OPTIONS: Array<{
  id: EnhanceAudioEngine;
  label: string;
}> = [
  { id: 'auto', label: 'Automático (melhor local)' },
  { id: 'ffmpeg_adaptive', label: 'Adaptativo CPU (FFmpeg DSP)' },
  { id: 'rnnoise', label: 'RNNoise Neural' },
  { id: 'deepfilternet', label: 'DeepFilterNet' },
];

export function createDefaultClientEnhanceAudioConfig(
  overrides?: Partial<EnhanceAudioConfig>
): EnhanceAudioConfig {
  return {
    enabled: false,
    noiseIntensity: 'medium',
    voiceIntensity: 70,
    volumeDb: 0,
    engine: 'auto',
    status: 'idle',
    progressPct: 0,
    progressStage: 'idle',
    progressMessage: '',
    ...overrides,
  };
}
