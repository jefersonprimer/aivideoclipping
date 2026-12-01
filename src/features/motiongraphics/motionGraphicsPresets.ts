import type {
  MotionAnimationType,
  MotionElementCategory,
  MotionGraphicsConfig,
  MotionGraphicsElement,
  MotionHighlightShape,
  MotionIconId,
  MotionInfographicType,
  MotionIntensity,
  MotionTemplateId,
} from '../../types/studio';

export interface ClientMotionTemplate {
  id: MotionTemplateId;
  name: string;
  description: string;
  primaryColor: string;
  accentColor: string;
  bgColor: string;
  bgOpacity: number;
  borderRadius: number;
  cardVariant: 'pill' | 'underline' | 'bracket' | 'glass' | 'heavy_block' | 'editorial_bar' | 'neon_grid';
  uppercaseText: boolean;
  defaultEntry: MotionAnimationType;
  defaultExit: MotionAnimationType;
  defaultSpeed: 'slow' | 'normal' | 'fast';
}

export const CLIENT_MOTION_TEMPLATES: Record<MotionTemplateId, ClientMotionTemplate> = {
  minimal: {
    id: 'minimal',
    name: 'Minimal',
    description: 'Tipografia limpa e discreta com linha editorial.',
    primaryColor: '#F8FAFC',
    accentColor: '#94A3B8',
    bgColor: '#09090B',
    bgOpacity: 0.56,
    borderRadius: 6,
    cardVariant: 'underline',
    uppercaseText: false,
    defaultEntry: 'smooth_reveal',
    defaultExit: 'fade_out',
    defaultSpeed: 'normal',
  },
  modern: {
    id: 'modern',
    name: 'Modern',
    description: 'Cartão translúcido equilibrado com destaque esmeralda.',
    primaryColor: '#FFFFFF',
    accentColor: '#10B981',
    bgColor: '#111827',
    bgOpacity: 0.78,
    borderRadius: 12,
    cardVariant: 'glass',
    uppercaseText: false,
    defaultEntry: 'slide_up',
    defaultExit: 'fade_out',
    defaultSpeed: 'normal',
  },
  bold: {
    id: 'bold',
    name: 'Bold',
    description: 'Alto contraste e impacto imediato para retenção.',
    primaryColor: '#09090B',
    accentColor: '#FACC15',
    bgColor: '#FACC15',
    bgOpacity: 0.95,
    borderRadius: 8,
    cardVariant: 'heavy_block',
    uppercaseText: true,
    defaultEntry: 'scale_pop',
    defaultExit: 'zoom_out',
    defaultSpeed: 'fast',
  },
  cinematic: {
    id: 'cinematic',
    name: 'Cinematic',
    description: 'Barras editoriais sutis com destaque âmbar.',
    primaryColor: '#F5F5F4',
    accentColor: '#F59E0B',
    bgColor: '#0C0A09',
    bgOpacity: 0.72,
    borderRadius: 4,
    cardVariant: 'editorial_bar',
    uppercaseText: true,
    defaultEntry: 'fade_in',
    defaultExit: 'fade_out',
    defaultSpeed: 'slow',
  },
  podcast: {
    id: 'podcast',
    name: 'Podcast',
    description: 'Cartões conversacionais limpos para entrevistas e debates.',
    primaryColor: '#F8FAFC',
    accentColor: '#38BDF8',
    bgColor: '#0F172A',
    bgOpacity: 0.84,
    borderRadius: 14,
    cardVariant: 'pill',
    uppercaseText: false,
    defaultEntry: 'slide_down',
    defaultExit: 'fade_out',
    defaultSpeed: 'normal',
  },
  tech: {
    id: 'tech',
    name: 'Tech',
    description: 'Colchetes geométricos ciano para IA, código e gameplay.',
    primaryColor: '#ECFEFF',
    accentColor: '#06B6D4',
    bgColor: '#082F49',
    bgOpacity: 0.82,
    borderRadius: 4,
    cardVariant: 'neon_grid',
    uppercaseText: true,
    defaultEntry: 'glitch',
    defaultExit: 'fade_out',
    defaultSpeed: 'fast',
  },
  social_media: {
    id: 'social_media',
    name: 'Social Media',
    description: 'Visual vibrante otimizado para feed vertical.',
    primaryColor: '#FFFFFF',
    accentColor: '#EC4899',
    bgColor: '#1E1B4B',
    bgOpacity: 0.88,
    borderRadius: 16,
    cardVariant: 'bracket',
    uppercaseText: true,
    defaultEntry: 'bounce',
    defaultExit: 'zoom_out',
    defaultSpeed: 'fast',
  },
};

export const MOTION_CATEGORY_LABELS: Record<MotionElementCategory, string> = {
  animated_text: 'Textos Animados',
  dynamic_number: 'Números Dinâmicos',
  animated_icon: 'Ícones Animados',
  highlight: 'Destaques & Setas',
  infographic: 'Infográficos',
};

export const MOTION_ANIMATION_LABELS: Record<MotionAnimationType, string> = {
  fade_in: 'Fade In',
  fade_out: 'Fade Out',
  slide_up: 'Slide Up',
  slide_down: 'Slide Down',
  zoom_in: 'Zoom In',
  zoom_out: 'Zoom Out',
  scale_pop: 'Scale Pop',
  bounce: 'Bounce',
  typewriter: 'Typewriter',
  word_reveal: 'Word Reveal',
  smooth_reveal: 'Smooth Reveal',
  glitch: 'Glitch',
};

export const MOTION_ICON_LABELS: Record<MotionIconId, string> = {
  money: 'Dinheiro',
  tech: 'Tecnologia',
  ai: 'Inteligência Artificial',
  speed: 'Velocidade',
  location: 'Localização',
  time: 'Tempo',
  health: 'Saúde',
  education: 'Educação',
  security: 'Segurança',
  internet: 'Internet',
  energy: 'Energia',
  transport: 'Transporte',
  growth: 'Crescimento',
  decline: 'Queda',
  question: 'Pergunta',
  alert: 'Alerta',
  trophy: 'Conquista',
  star: 'Destaque',
  check: 'Check',
};

export const MOTION_HIGHLIGHT_LABELS: Record<MotionHighlightShape, string> = {
  arrow: 'Seta',
  circle: 'Círculo',
  rectangle: 'Retângulo',
  line: 'Linha',
  marker: 'Marcador',
  underline: 'Sublinhado',
  highlight_box: 'Caixa de destaque',
  frame: 'Moldura',
  pointer: 'Ponteiro',
  glow: 'Brilho',
};

export const MOTION_INFOGRAPHIC_LABELS: Record<MotionInfographicType, string> = {
  bar_chart: 'Gráfico de Barras',
  percentage_chart: 'Percentual',
  comparison: 'Comparação 2 Colunas',
  numeric_kpi: 'KPI Numérico',
  progress_bar: 'Barra de Progresso',
  timeline: 'Linha do Tempo',
  ranking: 'Ranking',
  numbered_list: 'Lista Numerada',
  flow_diagram: 'Fluxo / Etapas',
};

export function buildClientMotionGraphicsConfig(
  overrides?: Partial<MotionGraphicsConfig>
): MotionGraphicsConfig {
  const templateId: MotionTemplateId =
    overrides?.templateId && overrides.templateId in CLIENT_MOTION_TEMPLATES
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
      animated_text: overrides?.enabledCategories?.animated_text ?? true,
      dynamic_number: overrides?.enabledCategories?.dynamic_number ?? true,
      animated_icon: overrides?.enabledCategories?.animated_icon ?? true,
      highlight: overrides?.enabledCategories?.highlight ?? true,
      infographic: overrides?.enabledCategories?.infographic ?? true,
    },
    smartTiming: {
      avoidOverlap: overrides?.smartTiming?.avoidOverlap ?? true,
      maxConcurrent: overrides?.smartTiming?.maxConcurrent ?? (intensity === 'high' ? 3 : 2),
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

export function applyClientTemplateToElements(
  elements: MotionGraphicsElement[],
  templateId: MotionTemplateId
): MotionGraphicsElement[] {
  const tpl = CLIENT_MOTION_TEMPLATES[templateId];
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

export function createManualMotionElement(params: {
  category: MotionElementCategory;
  templateId: MotionTemplateId;
  startSec: number;
  clipDuration: number;
  layer?: number;
}): MotionGraphicsElement {
  const { category, templateId, startSec, clipDuration, layer = 1 } = params;
  const tpl = CLIENT_MOTION_TEMPLATES[templateId];
  const safeStart = Math.max(0, Math.min(Math.max(0, clipDuration - 1), startSec));
  const safeEnd = Math.min(clipDuration, safeStart + 2.4);

  const baseContent = (() => {
    switch (category) {
      case 'dynamic_number':
        return {
          text: '100%',
          secondaryText: 'Meta alcançada',
          numericStart: 0,
          numericTarget: 100,
          numericSuffix: '%',
          progressPct: 100,
        };
      case 'animated_icon':
        return {
          text: 'DESTAQUE',
          iconId: 'ai' as MotionIconId,
        };
      case 'highlight':
        return {
          text: 'PONTO CHAVE',
          highlightShape: 'highlight_box' as MotionHighlightShape,
        };
      case 'infographic':
        return {
          text: 'COMPARATIVO',
          infographicType: 'comparison' as MotionInfographicType,
          comparisonLeft: { label: 'ANTES', value: '1x' },
          comparisonRight: { label: 'AGORA', value: '3x' },
        };
      default:
        return {
          text: 'INFORMAÇÃO CHAVE',
        };
    }
  })();

  return {
    id: `mg_man_${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`,
    category,
    subType: 'manual',
    contextTopic: 'manual',
    reason: 'Adicionado manualmente na timeline',
    startSec: Number(safeStart.toFixed(2)),
    endSec: Number(safeEnd.toFixed(2)),
    layer,
    enabled: true,
    content: baseContent,
    position: {
      x: 0.5,
      y: category === 'animated_icon' ? 0.24 : 0.21,
      widthPct: category === 'animated_icon' ? 28 : 60,
      scale: 1,
      anchor: 'center',
      manualOverride: true,
      zoneReason: 'Posicionamento manual no editor',
    },
    animation: {
      entry: tpl.defaultEntry,
      exit: tpl.defaultExit,
      speed: tpl.defaultSpeed,
      intensity: 1,
      entryMs: 300,
      exitMs: 220,
    },
    style: {
      templateId: tpl.id,
      primaryColor: tpl.primaryColor,
      accentColor: tpl.accentColor,
      bgColor: tpl.bgColor,
      bgOpacity: tpl.bgOpacity,
      borderRadius: tpl.borderRadius,
      fontSize: 32,
    },
  };
}
