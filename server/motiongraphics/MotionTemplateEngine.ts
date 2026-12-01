import type {
  MotionAnimationType,
  MotionElementCategory,
  MotionGraphicsConfig,
  MotionGraphicsElement,
  MotionIntensity,
  MotionTemplateId,
} from '../types.ts';

export interface MotionTemplateSpec {
  id: MotionTemplateId;
  name: string;
  description: string;
  bestFor: string[];
  primaryColor: string;
  accentColor: string;
  bgColor: string;
  bgOpacity: number;
  borderRadius: number;
  cardVariant: 'pill' | 'underline' | 'bracket' | 'glass' | 'heavy_block' | 'editorial_bar' | 'neon_grid';
  borderAccentWidth: number;
  fontSizeScale: number;
  uppercaseText: boolean;
  defaultEntry: MotionAnimationType;
  defaultExit: MotionAnimationType;
  defaultSpeed: 'slow' | 'normal' | 'fast';
}

export const MOTION_TEMPLATES: Record<MotionTemplateId, MotionTemplateSpec> = {
  minimal: {
    id: 'minimal',
    name: 'Minimal',
    description: 'Linha editorial fina, tipografia limpa e fundo discreto sem excessos.',
    bestFor: ['educativo', 'podcast', 'entrevista'],
    primaryColor: '#F8FAFC',
    accentColor: '#94A3B8',
    bgColor: '#09090B',
    bgOpacity: 0.56,
    borderRadius: 6,
    cardVariant: 'underline',
    borderAccentWidth: 2,
    fontSizeScale: 0.92,
    uppercaseText: false,
    defaultEntry: 'smooth_reveal',
    defaultExit: 'fade_out',
    defaultSpeed: 'normal',
  },
  modern: {
    id: 'modern',
    name: 'Modern',
    description: 'Cartão translúcido equilibrado com destaque esmeralda e animação fluida.',
    bestFor: ['negócios', 'saas', 'finanças'],
    primaryColor: '#FFFFFF',
    accentColor: '#10B981',
    bgColor: '#111827',
    bgOpacity: 0.78,
    borderRadius: 12,
    cardVariant: 'glass',
    borderAccentWidth: 3,
    fontSizeScale: 1,
    uppercaseText: false,
    defaultEntry: 'slide_up',
    defaultExit: 'fade_out',
    defaultSpeed: 'normal',
  },
  bold: {
    id: 'bold',
    name: 'Bold',
    description: 'Blocos de alto contraste e impacto instantâneo para afirmações e números.',
    bestFor: ['retenção', 'opinião', 'alta energia'],
    primaryColor: '#09090B',
    accentColor: '#FACC15',
    bgColor: '#FACC15',
    bgOpacity: 0.95,
    borderRadius: 8,
    cardVariant: 'heavy_block',
    borderAccentWidth: 4,
    fontSizeScale: 1.12,
    uppercaseText: true,
    defaultEntry: 'scale_pop',
    defaultExit: 'zoom_out',
    defaultSpeed: 'fast',
  },
  cinematic: {
    id: 'cinematic',
    name: 'Cinematic',
    description: 'Estética dramática com barras sutis, brilho dourado e transições suaves.',
    bestFor: ['documentário', 'história', 'storytelling'],
    primaryColor: '#F5F5F4',
    accentColor: '#F59E0B',
    bgColor: '#0C0A09',
    bgOpacity: 0.72,
    borderRadius: 4,
    cardVariant: 'editorial_bar',
    borderAccentWidth: 2,
    fontSizeScale: 0.96,
    uppercaseText: true,
    defaultEntry: 'fade_in',
    defaultExit: 'fade_out',
    defaultSpeed: 'slow',
  },
  podcast: {
    id: 'podcast',
    name: 'Podcast',
    description: 'Tags conversacionais limpas com foco em tópicos, citações e comparações.',
    bestFor: ['podcast', 'entrevista', 'debate'],
    primaryColor: '#F8FAFC',
    accentColor: '#38BDF8',
    bgColor: '#0F172A',
    bgOpacity: 0.84,
    borderRadius: 14,
    cardVariant: 'pill',
    borderAccentWidth: 3,
    fontSizeScale: 0.98,
    uppercaseText: false,
    defaultEntry: 'slide_down',
    defaultExit: 'fade_out',
    defaultSpeed: 'normal',
  },
  tech: {
    id: 'tech',
    name: 'Tech',
    description: 'Colchetes geométricos, grade digital ciano e destaque técnico de precisão.',
    bestFor: ['ia', 'tecnologia', 'gaming'],
    primaryColor: '#ECFEFF',
    accentColor: '#06B6D4',
    bgColor: '#082F49',
    bgOpacity: 0.82,
    borderRadius: 4,
    cardVariant: 'neon_grid',
    borderAccentWidth: 2,
    fontSizeScale: 0.98,
    uppercaseText: true,
    defaultEntry: 'glitch',
    defaultExit: 'fade_out',
    defaultSpeed: 'fast',
  },
  social_media: {
    id: 'social_media',
    name: 'Social Media',
    description: 'Elementos dinâmicos vibrantes otimizados para feed vertical e retenção.',
    bestFor: ['reels', 'shorts', 'tiktok'],
    primaryColor: '#FFFFFF',
    accentColor: '#EC4899',
    bgColor: '#1E1B4B',
    bgOpacity: 0.88,
    borderRadius: 16,
    cardVariant: 'bracket',
    borderAccentWidth: 3,
    fontSizeScale: 1.06,
    uppercaseText: true,
    defaultEntry: 'bounce',
    defaultExit: 'zoom_out',
    defaultSpeed: 'fast',
  },
};

export const ALL_MOTION_TEMPLATE_IDS: MotionTemplateId[] = [
  'minimal',
  'modern',
  'bold',
  'cinematic',
  'podcast',
  'tech',
  'social_media',
];

export const DEFAULT_ENABLED_CATEGORIES: Record<MotionElementCategory, boolean> = {
  animated_text: true,
  dynamic_number: true,
  animated_icon: true,
  highlight: true,
  infographic: true,
};

export function getMotionTemplate(id?: string): MotionTemplateSpec {
  if (id && id in MOTION_TEMPLATES) {
    return MOTION_TEMPLATES[id as MotionTemplateId];
  }
  return MOTION_TEMPLATES.modern;
}

export function recommendMotionTemplate(params: {
  contentType?: string;
  topics?: string[];
  aspectRatio?: string;
}): MotionTemplateId {
  const ct = (params.contentType || '').toLowerCase();
  const joinedTopics = (params.topics || []).join(' ').toLowerCase();
  const corpus = `${ct} ${joinedTopics}`;

  if (/\b(ia|ai|tech|tecnologia|código|software|chip|neural|gaming|fps|kill|clutch)\b/.test(corpus)) {
    return 'tech';
  }
  if (/\b(podcast|entrevista|interview|conversa|debate|bate-papo)\b/.test(corpus)) {
    return 'podcast';
  }
  if (/\b(história|documentário|cinema|drama|revelação|storytelling)\b/.test(corpus)) {
    return 'cinematic';
  }
  if (/\b(finanças|dinheiro|investimento|lucro|mercado|negócios|economia|estatística)\b/.test(corpus)) {
    return 'modern';
  }
  if (/\b(educativo|aula|tutorial|passo|dica|explicação)\b/.test(corpus)) {
    return 'minimal';
  }
  if (params.aspectRatio === '9:16') {
    return 'social_media';
  }
  return 'modern';
}

export function buildDefaultMotionGraphicsConfig(
  overrides?: Partial<MotionGraphicsConfig>
): MotionGraphicsConfig {
  const templateId: MotionTemplateId =
    overrides?.templateId && overrides.templateId in MOTION_TEMPLATES
      ? overrides.templateId
      : 'modern';
  const intensity: MotionIntensity =
    overrides?.intensity === 'low' || overrides?.intensity === 'high'
      ? overrides.intensity
      : 'medium';

  return {
    enabled: overrides?.enabled ?? false,
    templateId,
    autoSelectTemplate: overrides?.autoSelectTemplate ?? true,
    intensity,
    enabledCategories: {
      ...DEFAULT_ENABLED_CATEGORIES,
      ...(overrides?.enabledCategories || {}),
    },
    smartTiming: {
      avoidOverlap: overrides?.smartTiming?.avoidOverlap ?? true,
      maxConcurrent: Math.max(
        1,
        Math.min(3, Number(overrides?.smartTiming?.maxConcurrent ?? (intensity === 'high' ? 3 : 2)))
      ),
    },
    smartPlacement: {
      avoidFaces: overrides?.smartPlacement?.avoidFaces ?? true,
      avoidSubtitles: overrides?.smartPlacement?.avoidSubtitles ?? true,
      preferredZone: overrides?.smartPlacement?.preferredZone ?? 'auto',
    },
    elements: Array.isArray(overrides?.elements) ? overrides.elements : [],
    analysisSummary: overrides?.analysisSummary,
  };
}

export function sanitizeMotionGraphicsConfig(
  input: unknown,
  fallback?: MotionGraphicsConfig
): MotionGraphicsConfig {
  const base = buildDefaultMotionGraphicsConfig(fallback);
  if (!input || typeof input !== 'object') {
    return base;
  }
  const obj = input as Partial<MotionGraphicsConfig>;
  const templateId: MotionTemplateId =
    obj.templateId && obj.templateId in MOTION_TEMPLATES
      ? obj.templateId
      : base.templateId;
  const intensity: MotionIntensity =
    obj.intensity === 'low' || obj.intensity === 'medium' || obj.intensity === 'high'
      ? obj.intensity
      : base.intensity;

  const elements: MotionGraphicsElement[] = Array.isArray(obj.elements)
    ? obj.elements
        .filter((el): el is MotionGraphicsElement => Boolean(el && typeof el === 'object' && el.id))
        .map((el) => {
          const tpl = getMotionTemplate(el.style?.templateId || templateId);
          const startSec = Math.max(0, Number(el.startSec ?? 0));
          const endSec = Math.max(startSec + 0.4, Number(el.endSec ?? startSec + 2.2));
          return {
            ...el,
            startSec: Number(startSec.toFixed(2)),
            endSec: Number(endSec.toFixed(2)),
            layer: Math.max(1, Math.min(3, Math.round(Number(el.layer ?? 1)))),
            enabled: el.enabled !== false,
            position: {
              x: Math.max(0.08, Math.min(0.92, Number(el.position?.x ?? 0.5))),
              y: Math.max(0.08, Math.min(0.92, Number(el.position?.y ?? 0.22))),
              widthPct: Math.max(16, Math.min(90, Number(el.position?.widthPct ?? 48))),
              scale: Math.max(0.6, Math.min(1.8, Number(el.position?.scale ?? 1))),
              anchor: el.position?.anchor ?? 'center',
              manualOverride: Boolean(el.position?.manualOverride),
              zoneReason: el.position?.zoneReason,
            },
            animation: {
              entry: el.animation?.entry ?? tpl.defaultEntry,
              exit: el.animation?.exit ?? tpl.defaultExit,
              speed: el.animation?.speed ?? tpl.defaultSpeed,
              intensity: Math.max(0.5, Math.min(1.6, Number(el.animation?.intensity ?? 1))),
              entryMs: Math.max(120, Math.min(1200, Math.round(Number(el.animation?.entryMs ?? 320)))),
              exitMs: Math.max(100, Math.min(1000, Math.round(Number(el.animation?.exitMs ?? 240)))),
            },
            style: {
              templateId: (el.style?.templateId && el.style.templateId in MOTION_TEMPLATES
                ? el.style.templateId
                : templateId) as MotionTemplateId,
              primaryColor: el.style?.primaryColor || tpl.primaryColor,
              accentColor: el.style?.accentColor || tpl.accentColor,
              bgColor: el.style?.bgColor || tpl.bgColor,
              bgOpacity: Math.max(0, Math.min(1, Number(el.style?.bgOpacity ?? tpl.bgOpacity))),
              borderRadius: Math.max(0, Math.min(32, Number(el.style?.borderRadius ?? tpl.borderRadius))),
              fontSize: Math.max(14, Math.min(84, Math.round(Number(el.style?.fontSize ?? 32)))),
            },
          };
        })
    : base.elements;

  return {
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : base.enabled,
    templateId,
    autoSelectTemplate:
      typeof obj.autoSelectTemplate === 'boolean' ? obj.autoSelectTemplate : base.autoSelectTemplate,
    intensity,
    enabledCategories: {
      animated_text: obj.enabledCategories?.animated_text ?? base.enabledCategories.animated_text,
      dynamic_number: obj.enabledCategories?.dynamic_number ?? base.enabledCategories.dynamic_number,
      animated_icon: obj.enabledCategories?.animated_icon ?? base.enabledCategories.animated_icon,
      highlight: obj.enabledCategories?.highlight ?? base.enabledCategories.highlight,
      infographic: obj.enabledCategories?.infographic ?? base.enabledCategories.infographic,
    },
    smartTiming: {
      avoidOverlap: obj.smartTiming?.avoidOverlap ?? base.smartTiming.avoidOverlap,
      maxConcurrent: Math.max(
        1,
        Math.min(3, Math.round(Number(obj.smartTiming?.maxConcurrent ?? base.smartTiming.maxConcurrent)))
      ),
    },
    smartPlacement: {
      avoidFaces: obj.smartPlacement?.avoidFaces ?? base.smartPlacement.avoidFaces,
      avoidSubtitles: obj.smartPlacement?.avoidSubtitles ?? base.smartPlacement.avoidSubtitles,
      preferredZone: obj.smartPlacement?.preferredZone ?? base.smartPlacement.preferredZone,
    },
    elements,
    analysisSummary: obj.analysisSummary ?? base.analysisSummary,
  };
}

export function applyTemplateToMotionElements(
  elements: MotionGraphicsElement[],
  templateId: MotionTemplateId
): MotionGraphicsElement[] {
  const tpl = getMotionTemplate(templateId);
  return elements.map((el) => ({
    ...el,
    animation: {
      ...el.animation,
      entry: tpl.defaultEntry,
      exit: tpl.defaultExit,
      speed: tpl.defaultSpeed,
    },
    style: {
      ...el.style,
      templateId: tpl.id,
      primaryColor: tpl.primaryColor,
      accentColor: tpl.accentColor,
      bgColor: tpl.bgColor,
      bgOpacity: tpl.bgOpacity,
      borderRadius: tpl.borderRadius,
    },
  }));
}
