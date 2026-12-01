import type {
  VoiceDubbingProfileId,
  VoiceDubbingTranslationStyle,
  CaptionTranslationStyle,
} from '../types.ts';

export interface SupportedLanguageDefinition {
  code: string;
  shortCode: string;
  label: string;
  nativeName: string;
  isDefaultTen: boolean;
}

export const SUPPORTED_LOCALIZATION_LANGUAGES: SupportedLanguageDefinition[] = [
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

export interface VoiceProfileDefinition {
  id: VoiceDubbingProfileId;
  label: string;
  description: string;
  pitchScale: number;
  timbrePreset: 'neutral' | 'warm' | 'bright' | 'deep';
  requiresConsent: boolean;
}

export const VOICE_DUBBING_PROFILES: VoiceProfileDefinition[] = [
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

export function isValidLanguageCode(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed === 'auto') return true;
  return /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})?$/.test(trimmed);
}

export function normalizeLanguageCode(raw?: string, fallback = 'pt-BR'): string {
  const val = String(raw ?? '').trim();
  if (!val) return fallback;
  if (val.toLowerCase() === 'auto') return 'auto';
  const matched = SUPPORTED_LOCALIZATION_LANGUAGES.find(
    (l) =>
      l.code.toLowerCase() === val.toLowerCase() ||
      l.shortCode.toLowerCase() === val.toLowerCase()
  );
  if (matched) return matched.code;
  if (isValidLanguageCode(val)) return val;
  return fallback;
}

export function getLanguageDisplayName(code: string): string {
  const normalized = normalizeLanguageCode(code, code);
  const found = SUPPORTED_LOCALIZATION_LANGUAGES.find(
    (l) => l.code.toLowerCase() === normalized.toLowerCase()
  );
  if (found) return found.label;
  return normalized || code;
}

export function sanitizeVoiceStyle(raw?: string): VoiceDubbingTranslationStyle {
  if (raw === 'conversational' || raw === 'professional' || raw === 'natural') return raw;
  return 'natural';
}

export function sanitizeCaptionStyle(raw?: string): CaptionTranslationStyle {
  if (raw === 'casual' || raw === 'professional' || raw === 'natural') return raw;
  return 'natural';
}

export function sanitizeVoiceProfileId(raw?: string): VoiceDubbingProfileId {
  const found = VOICE_DUBBING_PROFILES.find((p) => p.id === raw);
  return found ? found.id : 'creator_studio';
}

/**
 * Lightweight offline multi-script & stopword language detector covering all 10 supported languages.
 */
export function detectTextLanguage(texts: string[], fallback = 'pt-BR'): string {
  const joined = texts.join(' ').trim();
  if (!joined) return normalizeLanguageCode(fallback, 'pt-BR');

  // Non-Latin scripts have decisive Unicode blocks
  if (/[\u3040-\u309F\u30A0-\u30FF]/.test(joined)) return 'ja-JP';
  if (/[\uAC00-\uD7AF\u1100-\u11FF]/.test(joined)) return 'ko-KR';
  if (/[\u4E00-\u9FFF]/.test(joined)) return 'zh-CN';
  if (/[\u0900-\u097F]/.test(joined)) return 'hi-IN';

  const lower = joined.toLowerCase();
  const tokens = lower.split(/[^a-zà-öø-ÿ]+/i).filter(Boolean);
  if (!tokens.length) return normalizeLanguageCode(fallback, 'pt-BR');

  const stopwords: Record<string, Set<string>> = {
    'pt-BR': new Set(['o', 'a', 'os', 'as', 'de', 'do', 'da', 'em', 'para', 'com', 'que', 'não', 'nao', 'você', 'voce', 'isso', 'aqui', 'agora', 'muito', 'como', 'porque', 'mais', 'um', 'uma']),
    'en-US': new Set(['the', 'and', 'you', 'that', 'this', 'for', 'with', 'are', 'not', 'but', 'have', 'from', 'what', 'when', 'how', 'why', 'your', 'just', 'like', 'know']),
    'es-ES': new Set(['el', 'la', 'los', 'las', 'de', 'del', 'en', 'para', 'con', 'que', 'pero', 'muy', 'como', 'porque', 'ahora', 'aquí', 'esto', 'usted', 'tú', 'más']),
    'fr-FR': new Set(['le', 'la', 'les', 'de', 'du', 'des', 'et', 'pour', 'avec', 'que', 'qui', 'dans', 'mais', 'vous', 'nous', 'est', 'cest', 'pas', 'plus', 'très']),
    'de-DE': new Set(['der', 'die', 'das', 'und', 'ist', 'für', 'mit', 'nicht', 'ein', 'eine', 'sie', 'wir', 'wie', 'aber', 'auch', 'hier', 'jetzt', 'sehr', 'was']),
    'it-IT': new Set(['il', 'lo', 'la', 'gli', 'le', 'di', 'del', 'della', 'per', 'con', 'che', 'non', 'una', 'come', 'perché', 'molto', 'qui', 'adesso', 'questo', 'più']),
  };

  const diacriticBoost: Record<string, RegExp> = {
    'pt-BR': /[ãõçê]/,
    'es-ES': /[ñ¿¡]/,
    'fr-FR': /[çœæèêëîïùû]/,
    'de-DE': /[äöüß]/,
    'it-IT': /[àèéìòù]/,
  };

  let bestLang = normalizeLanguageCode(fallback, 'pt-BR');
  let bestScore = -1;

  for (const [lang, words] of Object.entries(stopwords)) {
    let score = 0;
    for (const tok of tokens) {
      if (words.has(tok)) score += 2;
    }
    const regex = diacriticBoost[lang];
    if (regex && regex.test(lower)) score += 3;
    if (score > bestScore) {
      bestScore = score;
      bestLang = lang;
    }
  }

  return bestScore > 0 ? bestLang : normalizeLanguageCode(fallback, 'pt-BR');
}
