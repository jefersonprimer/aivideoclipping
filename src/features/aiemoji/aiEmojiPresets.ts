import type {
  AiEmojiCategory,
  AiEmojiConfig,
  AiEmojiIntensity,
} from '../../types/studio';

export interface AiEmojiCategoryOption {
  id: AiEmojiCategory;
  label: string;
  emojis: string[];
  extended: string[];
}

export const AI_EMOJI_CATEGORIES: AiEmojiCategoryOption[] = [
  { id: 'humor', label: 'Risadas / Humor', emojis: ['😂', '🤣', '💀'], extended: ['😆', '😜'] },
  { id: 'surprise', label: 'Surpresa', emojis: ['😱', '😳', '🤯'], extended: ['😮', '👀'] },
  { id: 'excitement', label: 'Empolgação', emojis: ['🔥', '🚀', '⚡'], extended: ['🎉', '💥'] },
  { id: 'sadness', label: 'Tristeza', emojis: ['😢', '😭', '💔'], extended: ['😔', '😞'] },
  { id: 'anger', label: 'Raiva / Indignação', emojis: ['😡', '🤬'], extended: ['😤', '💢'] },
  { id: 'love', label: 'Amor / Carinho', emojis: ['❤️', '🥰'], extended: ['😍', '💖'] },
  { id: 'confusion', label: 'Confusão', emojis: ['🤔', '😵‍💫'], extended: ['😕', '🤨'] },
  { id: 'fear', label: 'Medo / Terror', emojis: ['😨', '👻'], extended: ['😰', '😱'] },
  { id: 'money', label: 'Dinheiro', emojis: ['💸', '💰'], extended: ['🤑', '📈'] },
  { id: 'approval', label: 'Aprovação', emojis: ['👏', '🙌'], extended: ['💯', '🏆'] },
  { id: 'embarrassment', label: 'Vergonha', emojis: ['😬', '🫣'], extended: ['😅', '🙈'] },
  { id: 'shock', label: 'Choque', emojis: ['💀', '🤯'], extended: ['😱', '⚡'] },
];

export const AI_EMOJI_QUICK_PALETTE: string[] = [
  '😂', '🤣', '💀', '😱', '😳', '🤯',
  '🔥', '🚀', '⚡', '😢', '😭', '💔',
  '😡', '🤬', '❤️', '🥰', '🤔', '😵‍💫',
  '😨', '👻', '💸', '💰', '👏', '🙌',
  '😬', '🫣',
];

export const AI_EMOJI_INTENSITY_OPTIONS: Array<{
  id: AiEmojiIntensity;
  label: string;
  description: string;
}> = [
  {
    id: 'discrete',
    label: 'Discreta',
    description: 'Apenas momentos de maior impacto emocional',
  },
  {
    id: 'balanced',
    label: 'Equilibrada',
    description: 'Uso natural acompanhando o ritmo da fala',
  },
  {
    id: 'expressive',
    label: 'Expressiva',
    description: 'Reações mais frequentes mantendo naturalidade',
  },
];

export function createDefaultClientAllowedCategories(
  defaultEnabled = true
): Record<AiEmojiCategory, boolean> {
  return {
    humor: defaultEnabled,
    surprise: defaultEnabled,
    excitement: defaultEnabled,
    sadness: defaultEnabled,
    anger: defaultEnabled,
    love: defaultEnabled,
    confusion: defaultEnabled,
    fear: defaultEnabled,
    money: defaultEnabled,
    approval: defaultEnabled,
    embarrassment: defaultEnabled,
    shock: defaultEnabled,
  };
}

export function createDefaultClientAiEmojiConfig(
  overrides?: Partial<AiEmojiConfig>
): AiEmojiConfig {
  const allowedCategories = {
    ...createDefaultClientAllowedCategories(true),
    ...(overrides?.allowedCategories ?? {}),
  };
  const intensity: AiEmojiIntensity =
    overrides?.intensity === 'discrete' ||
    overrides?.intensity === 'balanced' ||
    overrides?.intensity === 'expressive'
      ? overrides.intensity
      : 'balanced';

  return {
    enabled: Boolean(overrides?.enabled),
    intensity,
    allowedCategories,
    lastGeneratedAt: overrides?.lastGeneratedAt,
    stats: overrides?.stats,
  };
}

export function sanitizeClientAiEmojiConfig(
  incoming?: Partial<AiEmojiConfig> | null,
  fallback?: AiEmojiConfig | null
): AiEmojiConfig {
  const base = fallback
    ? createDefaultClientAiEmojiConfig(fallback)
    : createDefaultClientAiEmojiConfig();
  if (!incoming || typeof incoming !== 'object') return base;
  return createDefaultClientAiEmojiConfig({
    ...base,
    ...incoming,
    allowedCategories: {
      ...base.allowedCategories,
      ...(incoming.allowedCategories ?? {}),
    },
  });
}
