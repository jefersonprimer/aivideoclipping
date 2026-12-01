import crypto from 'crypto';
import type {
  AiEmojiCategory,
  AiEmojiConfig,
  AiEmojiIntensity,
  SubtitleEmojiItem,
  SubtitleEmojiPosition,
  TranscriptWord,
} from '../types.ts';

export interface EmojiCategoryDefinition {
  id: AiEmojiCategory;
  label: string;
  description: string;
  primaryEmojis: string[];
  extendedEmojis: string[];
}

export const AI_EMOJI_CATEGORY_ORDER: AiEmojiCategory[] = [
  'humor',
  'surprise',
  'excitement',
  'sadness',
  'anger',
  'love',
  'confusion',
  'fear',
  'money',
  'approval',
  'embarrassment',
  'shock',
];

export const EMOJI_CATEGORY_CATALOG: Record<AiEmojiCategory, EmojiCategoryDefinition> = {
  humor: {
    id: 'humor',
    label: 'Risadas / Humor',
    description: 'Piadas, situações engraçadas, ironias leves e gargalhadas',
    primaryEmojis: ['😂', '🤣', '💀'],
    extendedEmojis: ['😆', '😜'],
  },
  surprise: {
    id: 'surprise',
    label: 'Surpresa',
    description: 'Espanto, revelações inesperadas e incredulidade',
    primaryEmojis: ['😱', '😳', '🤯'],
    extendedEmojis: ['😮', '👀'],
  },
  excitement: {
    id: 'excitement',
    label: 'Empolgação',
    description: 'Energia alta, conquistas, viradas e intensidade',
    primaryEmojis: ['🔥', '🚀', '⚡'],
    extendedEmojis: ['🎉', '💥'],
  },
  sadness: {
    id: 'sadness',
    label: 'Tristeza',
    description: 'Frustração, perda, desabafo ou decepção emocional',
    primaryEmojis: ['😢', '😭', '💔'],
    extendedEmojis: ['😔', '😞'],
  },
  anger: {
    id: 'anger',
    label: 'Raiva / Indignação',
    description: 'Revolta, injustiça, irritação ou bronca forte',
    primaryEmojis: ['😡', '🤬'],
    extendedEmojis: ['😤', '💢'],
  },
  love: {
    id: 'love',
    label: 'Amor / Carinho',
    description: 'Afeto, gratidão sincera, carinho e admiração',
    primaryEmojis: ['❤️', '🥰'],
    extendedEmojis: ['😍', '💖'],
  },
  confusion: {
    id: 'confusion',
    label: 'Confusão',
    description: 'Dúvida genuína, paradoxo ou algo difícil de entender',
    primaryEmojis: ['🤔', '😵‍💫'],
    extendedEmojis: ['😕', '🤨'],
  },
  fear: {
    id: 'fear',
    label: 'Medo / Terror',
    description: 'Susto, tensão, risco real ou suspense intenso',
    primaryEmojis: ['😨', '👻'],
    extendedEmojis: ['😰', '😱'],
  },
  money: {
    id: 'money',
    label: 'Dinheiro',
    description: 'Lucro, faturamento, investimento, preço alto ou prejuízo',
    primaryEmojis: ['💸', '💰'],
    extendedEmojis: ['🤑', '📈'],
  },
  approval: {
    id: 'approval',
    label: 'Aprovação',
    description: 'Reconhecimento, aplauso, acerto e comemoração',
    primaryEmojis: ['👏', '🙌'],
    extendedEmojis: ['💯', '🏆'],
  },
  embarrassment: {
    id: 'embarrassment',
    label: 'Vergonha',
    description: 'Constrangimento, gafe, mico ou desconforto social',
    primaryEmojis: ['😬', '🫣'],
    extendedEmojis: ['😅', '🙈'],
  },
  shock: {
    id: 'shock',
    label: 'Choque',
    description: 'Impacto extremo, plot twist ou algo inacreditável',
    primaryEmojis: ['💀', '🤯'],
    extendedEmojis: ['😱', '⚡'],
  },
};

export function createDefaultAllowedCategories(
  defaultEnabled: boolean = true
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

export function createDefaultAiEmojiConfig(
  overrides?: Partial<AiEmojiConfig>
): AiEmojiConfig {
  const baseCategories = createDefaultAllowedCategories(true);
  const allowedCategories: Record<AiEmojiCategory, boolean> = {
    ...baseCategories,
  };
  if (overrides?.allowedCategories && typeof overrides.allowedCategories === 'object') {
    for (const cat of AI_EMOJI_CATEGORY_ORDER) {
      if (typeof overrides.allowedCategories[cat] === 'boolean') {
        allowedCategories[cat] = overrides.allowedCategories[cat];
      }
    }
  }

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

export function sanitizeAiEmojiConfig(
  incoming?: Partial<AiEmojiConfig> | null,
  fallback?: AiEmojiConfig | null
): AiEmojiConfig {
  const base = fallback ? createDefaultAiEmojiConfig(fallback) : createDefaultAiEmojiConfig();
  if (!incoming || typeof incoming !== 'object') {
    return base;
  }

  const allowedCategories: Record<AiEmojiCategory, boolean> = {
    ...base.allowedCategories,
  };
  if (incoming.allowedCategories && typeof incoming.allowedCategories === 'object') {
    for (const cat of AI_EMOJI_CATEGORY_ORDER) {
      if (typeof incoming.allowedCategories[cat] === 'boolean') {
        allowedCategories[cat] = incoming.allowedCategories[cat];
      }
    }
  }

  const intensity: AiEmojiIntensity =
    incoming.intensity === 'discrete' ||
    incoming.intensity === 'balanced' ||
    incoming.intensity === 'expressive'
      ? incoming.intensity
      : base.intensity;

  return {
    enabled: typeof incoming.enabled === 'boolean' ? incoming.enabled : base.enabled,
    intensity,
    allowedCategories,
    lastGeneratedAt:
      typeof incoming.lastGeneratedAt === 'string'
        ? incoming.lastGeneratedAt
        : base.lastGeneratedAt,
    stats: incoming.stats ?? base.stats,
  };
}

export function sanitizeSubtitleEmojis(
  emojis: SubtitleEmojiItem[] | undefined,
  words: TranscriptWord[],
  segStart: number,
  segEnd: number
): SubtitleEmojiItem[] | undefined {
  if (!Array.isArray(emojis) || emojis.length === 0) return undefined;

  const validPositions = new Set<SubtitleEmojiPosition>(['start', 'end', 'after_word']);
  const validCategories = new Set<AiEmojiCategory>(AI_EMOJI_CATEGORY_ORDER);
  const cleaned: SubtitleEmojiItem[] = [];

  for (const item of emojis.slice(0, 6)) {
    if (!item || typeof item !== 'object') continue;
    const emoji = String(item.emoji ?? '').trim().slice(0, 16);
    if (!emoji) continue;

    const position: SubtitleEmojiPosition = validPositions.has(item.position)
      ? item.position
      : 'end';

    let wordIndex: number | undefined;
    let timestamp = Number(item.timestamp);

    if (words.length > 0) {
      if (position === 'after_word') {
        const rawIdx = Number.isInteger(item.wordIndex)
          ? Number(item.wordIndex)
          : Math.max(0, words.length - 1);
        wordIndex = Math.max(0, Math.min(words.length - 1, rawIdx));
        timestamp = words[wordIndex].end;
      } else if (position === 'start') {
        wordIndex = 0;
        timestamp = words[0].start;
      } else {
        wordIndex = words.length - 1;
        timestamp = words[words.length - 1].end;
      }
    } else if (!Number.isFinite(timestamp)) {
      timestamp = position === 'start' ? segStart : segEnd;
    }

    timestamp = Number(
      Math.max(segStart, Math.min(Math.max(segStart, segEnd), timestamp)).toFixed(3)
    );

    cleaned.push({
      id: String(item.id || `emo-${crypto.randomUUID().slice(0, 8)}`),
      emoji,
      position,
      wordIndex,
      timestamp,
      category: item.category && validCategories.has(item.category) ? item.category : undefined,
      reason: item.reason ? String(item.reason).slice(0, 140) : undefined,
      source: item.source === 'manual' ? 'manual' : 'ai',
    });
  }

  return cleaned.length > 0 ? cleaned : undefined;
}
