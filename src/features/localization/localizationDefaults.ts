import type {
  CaptionTranslationConfig,
  VoiceDubbingConfig,
} from '../../types/studio';
import type {
  LocalizationLanguageOption,
  LocalizationVoiceProfileOption,
} from '../../lib/api';

export const DEFAULT_LOCALIZATION_LANGUAGES: LocalizationLanguageOption[] = [
  { code: 'pt-BR', shortCode: 'pt', label: 'Português (Brasil)', nativeName: 'Português brasileiro', isDefaultTen: true },
  { code: 'en-US', shortCode: 'en', label: 'Inglês', nativeName: 'English', isDefaultTen: true },
  { code: 'es-ES', shortCode: 'es', label: 'Espanhol', nativeName: 'Español', isDefaultTen: true },
  { code: 'fr-FR', shortCode: 'fr', label: 'Francês', nativeName: 'Français', isDefaultTen: true },
  { code: 'de-DE', shortCode: 'de', label: 'Alemão', nativeName: 'Deutsch', isDefaultTen: true },
  { code: 'it-IT', shortCode: 'it', label: 'Italiano', nativeName: 'Italiano', isDefaultTen: true },
  { code: 'ja-JP', shortCode: 'ja', label: 'Japonês', nativeName: '日本語', isDefaultTen: true },
  { code: 'ko-KR', shortCode: 'ko', label: 'Coreano', nativeName: '한국어', isDefaultTen: true },
  { code: 'zh-CN', shortCode: 'zh', label: 'Chinês Mandarim', nativeName: '中文 (普通话)', isDefaultTen: true },
  { code: 'hi-IN', shortCode: 'hi', label: 'Hindi', nativeName: 'हिन्दी', isDefaultTen: true },
];

export const DEFAULT_VOICE_PROFILES: LocalizationVoiceProfileOption[] = [
  {
    id: 'cloned_authorized',
    label: 'Voz Original Clonada (Autorizada)',
    description: 'Reproduz o timbre, entonação e ritmo originais do locutor com consentimento explícito.',
    pitchScale: 1.0,
    timbrePreset: 'neutral',
    requiresConsent: true,
  },
  {
    id: 'creator_studio',
    label: 'Criador Estúdio (Equilibrada)',
    description: 'Presença vocal clara e natural para vídeos curtos, podcasts e tutoriais.',
    pitchScale: 1.02,
    timbrePreset: 'bright',
    requiresConsent: false,
  },
  {
    id: 'warm_narrator',
    label: 'Narrador Acolhedor',
    description: 'Timbre encorpado e suave ideal para storytelling e documentários.',
    pitchScale: 0.95,
    timbrePreset: 'warm',
    requiresConsent: false,
  },
  {
    id: 'deep_host',
    label: 'Host Grave',
    description: 'Voz firme e profunda para entrevistas, análises e comentários.',
    pitchScale: 0.88,
    timbrePreset: 'deep',
    requiresConsent: false,
  },
  {
    id: 'crisp_presenter',
    label: 'Apresentador Dinâmico',
    description: 'Dicção articulada e ritmo ágil para conteúdo educativo e react.',
    pitchScale: 1.08,
    timbrePreset: 'bright',
    requiresConsent: false,
  },
  {
    id: 'soft_conversational',
    label: 'Conversacional Leve',
    description: 'Tom próximo, espontâneo e moderado para conversas cotidianas.',
    pitchScale: 1.04,
    timbrePreset: 'warm',
    requiresConsent: false,
  },
];

export function createDefaultClientVoiceDubbingConfig(
  overrides?: Partial<VoiceDubbingConfig>
): VoiceDubbingConfig {
  return {
    enabled: Boolean(overrides?.enabled),
    originalLanguage: overrides?.originalLanguage ?? 'auto',
    detectedLanguage: overrides?.detectedLanguage,
    targetLanguage: overrides?.targetLanguage ?? 'en-US',
    voiceProfile: overrides?.voiceProfile ?? (overrides?.voiceCloning ? 'cloned_authorized' : 'creator_studio'),
    voiceCloning: typeof overrides?.voiceCloning === 'boolean' ? overrides.voiceCloning : true,
    ownerConsentGranted: Boolean(overrides?.ownerConsentGranted),
    ownerConsentAttestation:
      overrides?.ownerConsentAttestation ??
      'Confirmo que sou o proprietário da voz ou possuo autorização explícita para síntese vocal.',
    ownerConsentGrantedAt: overrides?.ownerConsentGrantedAt,
    translationStyle: overrides?.translationStyle ?? 'natural',
    preserveBackgroundMusic: overrides?.preserveBackgroundMusic ?? true,
    preserveOriginalAudio: Boolean(overrides?.preserveOriginalAudio),
    originalAudioMixLevel:
      typeof overrides?.originalAudioMixLevel === 'number'
        ? Math.max(0, Math.min(0.6, overrides.originalAudioMixLevel))
        : 0.14,
    autoDuckMusic: overrides?.autoDuckMusic ?? true,
    providerId: overrides?.providerId ?? 'auto',
    resolvedProvider: overrides?.resolvedProvider,
    speakers: Array.isArray(overrides?.speakers) ? overrides.speakers : [],
    segments: Array.isArray(overrides?.segments) ? overrides.segments : [],
    draftSegments: Array.isArray(overrides?.draftSegments) ? overrides.draftSegments : undefined,
    hasPendingDraft: Boolean(overrides?.hasPendingDraft),
    undoStack: Array.isArray(overrides?.undoStack) ? overrides.undoStack : [],
    redoStack: Array.isArray(overrides?.redoStack) ? overrides.redoStack : [],
    previewAudioRelPath: overrides?.previewAudioRelPath,
    previewMusicBedRelPath: overrides?.previewMusicBedRelPath,
    cacheHash: overrides?.cacheHash,
    status: overrides?.status ?? 'idle',
    progressPct: overrides?.progressPct ?? 0,
    progressStage: overrides?.progressStage ?? 'idle',
    progressMessage: overrides?.progressMessage,
    lastGeneratedAt: overrides?.lastGeneratedAt,
    error: overrides?.error,
  };
}

export function createDefaultClientCaptionTranslationConfig(
  overrides?: Partial<CaptionTranslationConfig>
): CaptionTranslationConfig {
  return {
    enabled: Boolean(overrides?.enabled),
    originalLanguage: overrides?.originalLanguage ?? 'auto',
    detectedLanguage: overrides?.detectedLanguage,
    autoDetectLanguage: overrides?.autoDetectLanguage ?? true,
    targetLanguage: overrides?.targetLanguage ?? 'en-US',
    translationStyle: overrides?.translationStyle ?? 'natural',
    preserveCaptionStyle: overrides?.preserveCaptionStyle ?? true,
    sideBySideView: overrides?.sideBySideView ?? true,
    providerId: overrides?.providerId ?? 'auto',
    resolvedProvider: overrides?.resolvedProvider,
    segments: Array.isArray(overrides?.segments) ? overrides.segments : [],
    draftSegments: Array.isArray(overrides?.draftSegments) ? overrides.draftSegments : undefined,
    hasPendingDraft: Boolean(overrides?.hasPendingDraft),
    originalSegmentsSnapshot: Array.isArray(overrides?.originalSegmentsSnapshot)
      ? overrides.originalSegmentsSnapshot
      : [],
    undoStack: Array.isArray(overrides?.undoStack) ? overrides.undoStack : [],
    redoStack: Array.isArray(overrides?.redoStack) ? overrides.redoStack : [],
    status: overrides?.status ?? 'idle',
    progressPct: overrides?.progressPct ?? 0,
    progressStage: overrides?.progressStage ?? 'idle',
    progressMessage: overrides?.progressMessage,
    lastGeneratedAt: overrides?.lastGeneratedAt,
    error: overrides?.error,
  };
}

export function getLanguageShortTag(code?: string): string {
  if (!code || code === 'auto') return 'AUTO';
  return code.split('-')[0].toUpperCase();
}
