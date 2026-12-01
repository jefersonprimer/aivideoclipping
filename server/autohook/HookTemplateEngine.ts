import type {
  AutoHookAnimationType,
  AutoHookBackgroundType,
  AutoHookCategory,
  AutoHookConfig,
  AutoHookPlacement,
  AutoHookStyleId,
} from '../types.ts';

export interface AutoHookTemplateDefinition {
  id: AutoHookStyleId;
  name: string;
  category: Exclude<AutoHookCategory, 'all'>;
  description: string;
  badgeText: string;
  defaultPlacement: AutoHookPlacement;
  timing: {
    durationSec: number;
    startOffsetSec: number;
    preset: '2' | '3' | '5' | '7' | 'custom';
  };
  animation: {
    type: AutoHookAnimationType;
    speed: 'slow' | 'normal' | 'fast';
    introMs: number;
    outroMs: number;
    direction: 'up' | 'down' | 'center';
    intensity: number;
  };
  typography: {
    fontFamily: string;
    fontSize: number;
    fontWeight: 'medium' | 'bold' | 'extrabold';
    color: string;
    accentColor: string;
    align: 'left' | 'center' | 'right';
    letterSpacing: number;
    uppercase: boolean;
    outlineWidth: number;
    outlineColor: string;
    shadowDepth: number;
    italicAccent?: boolean;
  };
  background: {
    type: AutoHookBackgroundType;
    color: string;
    secondaryColor?: string;
    opacity: number;
    borderColor?: string;
    borderWidth: number;
    borderRadius: number;
    paddingX: number;
    paddingY: number;
    shadow: boolean;
  };
  graphicElement: 'none' | 'accent_bar_left' | 'top_rule' | 'highlight_pill' | 'podcast_mic_dot' | 'cinema_frame';
}

export const AUTO_HOOK_TEMPLATES: AutoHookTemplateDefinition[] = [
  {
    id: 'editorial',
    name: 'Editorial',
    category: 'editorial',
    description: 'Serif editorial com contraste refinado e destaque em itálico.',
    badgeText: 'Revista / Opinião',
    defaultPlacement: 'top',
    timing: { durationSec: 3.5, startOffsetSec: 0, preset: '3' },
    animation: {
      type: 'smooth_reveal',
      speed: 'normal',
      introMs: 360,
      outroMs: 260,
      direction: 'up',
      intensity: 1,
    },
    typography: {
      fontFamily: 'DejaVu Serif',
      fontSize: 56,
      fontWeight: 'bold',
      color: '#FAFAF9',
      accentColor: '#D9F99D',
      align: 'left',
      letterSpacing: 0.5,
      uppercase: false,
      outlineWidth: 2,
      outlineColor: '#09090B',
      shadowDepth: 3,
      italicAccent: true,
    },
    background: {
      type: 'gradient',
      color: '#09090B',
      secondaryColor: '#292524',
      opacity: 0.72,
      borderColor: '#D9F99D',
      borderWidth: 0,
      borderRadius: 12,
      paddingX: 28,
      paddingY: 18,
      shadow: true,
    },
    graphicElement: 'accent_bar_left',
  },
  {
    id: 'statement',
    name: 'Statement',
    category: 'impact',
    description: 'Afirmação direta de alto contraste sobre faixa translúcida escura.',
    badgeText: 'Alto Impacto',
    defaultPlacement: 'headline',
    timing: { durationSec: 3.0, startOffsetSec: 0, preset: '3' },
    animation: {
      type: 'slide_up',
      speed: 'fast',
      introMs: 240,
      outroMs: 200,
      direction: 'up',
      intensity: 1.15,
    },
    typography: {
      fontFamily: 'DejaVu Sans',
      fontSize: 54,
      fontWeight: 'extrabold',
      color: '#FFFFFF',
      accentColor: '#38BDF8',
      align: 'center',
      letterSpacing: 0.5,
      uppercase: false,
      outlineWidth: 3,
      outlineColor: '#020617',
      shadowDepth: 2,
    },
    background: {
      type: 'translucent',
      color: '#09090B',
      opacity: 0.78,
      borderColor: '#38BDF8',
      borderWidth: 2,
      borderRadius: 14,
      paddingX: 30,
      paddingY: 16,
      shadow: true,
    },
    graphicElement: 'top_rule',
  },
  {
    id: 'sunset',
    name: 'Sunset',
    category: 'entertainment',
    description: 'Tarja vibrante quente ideal para entretenimento, react e viralização.',
    badgeText: 'Viral / React',
    defaultPlacement: 'headline',
    timing: { durationSec: 3.0, startOffsetSec: 0, preset: '3' },
    animation: {
      type: 'scale_pop',
      speed: 'fast',
      introMs: 220,
      outroMs: 180,
      direction: 'center',
      intensity: 1.2,
    },
    typography: {
      fontFamily: 'DejaVu Sans',
      fontSize: 50,
      fontWeight: 'extrabold',
      color: '#FFFFFF',
      accentColor: '#FDE047',
      align: 'center',
      letterSpacing: 1,
      uppercase: true,
      outlineWidth: 0,
      outlineColor: '#831843',
      shadowDepth: 0,
    },
    background: {
      type: 'gradient',
      color: '#EC4899',
      secondaryColor: '#F97316',
      opacity: 0.94,
      borderWidth: 0,
      borderRadius: 12,
      paddingX: 28,
      paddingY: 14,
      shadow: true,
    },
    graphicElement: 'highlight_pill',
  },
  {
    id: 'classic',
    name: 'Classic',
    category: 'impact',
    description: 'Placa branca limpa com tipografia preta estilo OpusClip tradicional.',
    badgeText: 'Clássico',
    defaultPlacement: 'headline',
    timing: { durationSec: 3.0, startOffsetSec: 0, preset: '3' },
    animation: {
      type: 'slide_down',
      speed: 'normal',
      introMs: 260,
      outroMs: 200,
      direction: 'down',
      intensity: 1,
    },
    typography: {
      fontFamily: 'DejaVu Sans',
      fontSize: 48,
      fontWeight: 'extrabold',
      color: '#09090B',
      accentColor: '#4F46E5',
      align: 'center',
      letterSpacing: 0.5,
      uppercase: true,
      outlineWidth: 0,
      outlineColor: '#FFFFFF',
      shadowDepth: 0,
    },
    background: {
      type: 'solid',
      color: '#FFFFFF',
      opacity: 0.98,
      borderColor: '#E4E4E7',
      borderWidth: 2,
      borderRadius: 10,
      paddingX: 26,
      paddingY: 14,
      shadow: true,
    },
    graphicElement: 'none',
  },
  {
    id: 'minimal',
    name: 'Minimal',
    category: 'editorial',
    description: 'Tipografia leve e direta sem caixa opaca, preservando todo o quadro.',
    badgeText: 'Limpo',
    defaultPlacement: 'smart_face',
    timing: { durationSec: 3.0, startOffsetSec: 0, preset: '3' },
    animation: {
      type: 'fade_in',
      speed: 'normal',
      introMs: 320,
      outroMs: 240,
      direction: 'center',
      intensity: 0.85,
    },
    typography: {
      fontFamily: 'DejaVu Sans',
      fontSize: 52,
      fontWeight: 'medium',
      color: '#F4F4F5',
      accentColor: '#A5B4FC',
      align: 'center',
      letterSpacing: 0.5,
      uppercase: false,
      outlineWidth: 3,
      outlineColor: '#000000',
      shadowDepth: 3,
    },
    background: {
      type: 'transparent',
      color: '#000000',
      opacity: 0,
      borderWidth: 0,
      borderRadius: 8,
      paddingX: 16,
      paddingY: 8,
      shadow: false,
    },
    graphicElement: 'none',
  },
  {
    id: 'bold',
    name: 'Bold',
    category: 'entertainment',
    description: 'Caixa amarela marcante com letras pesadas para máxima retenção.',
    badgeText: 'Energia Alta',
    defaultPlacement: 'headline',
    timing: { durationSec: 3.0, startOffsetSec: 0, preset: '3' },
    animation: {
      type: 'word_by_word',
      speed: 'fast',
      introMs: 220,
      outroMs: 180,
      direction: 'up',
      intensity: 1.3,
    },
    typography: {
      fontFamily: 'DejaVu Sans',
      fontSize: 54,
      fontWeight: 'extrabold',
      color: '#09090B',
      accentColor: '#DC2626',
      align: 'center',
      letterSpacing: 1,
      uppercase: true,
      outlineWidth: 0,
      outlineColor: '#FACC15',
      shadowDepth: 0,
    },
    background: {
      type: 'ribbon',
      color: '#FACC15',
      secondaryColor: '#F59E0B',
      opacity: 0.96,
      borderColor: '#09090B',
      borderWidth: 2,
      borderRadius: 6,
      paddingX: 28,
      paddingY: 14,
      shadow: true,
    },
    graphicElement: 'highlight_pill',
  },
  {
    id: 'cinematic',
    name: 'Cinematic',
    category: 'editorial',
    description: 'Fundo glassmorphism desfocado com borda sutil e entrada cinematográfica.',
    badgeText: 'Documentário',
    defaultPlacement: 'center',
    timing: { durationSec: 5.0, startOffsetSec: 0, preset: '5' },
    animation: {
      type: 'zoom_in',
      speed: 'slow',
      introMs: 420,
      outroMs: 320,
      direction: 'center',
      intensity: 1.0,
    },
    typography: {
      fontFamily: 'DejaVu Serif',
      fontSize: 52,
      fontWeight: 'bold',
      color: '#F8FAFC',
      accentColor: '#FBBF24',
      align: 'center',
      letterSpacing: 2,
      uppercase: false,
      outlineWidth: 2,
      outlineColor: '#09090B',
      shadowDepth: 3,
    },
    background: {
      type: 'blur',
      color: '#0F172A',
      opacity: 0.58,
      borderColor: '#94A3B8',
      borderWidth: 1,
      borderRadius: 16,
      paddingX: 34,
      paddingY: 22,
      shadow: true,
    },
    graphicElement: 'cinema_frame',
  },
  {
    id: 'podcast',
    name: 'Podcast',
    category: 'podcast',
    description: 'Card escuro estilo estúdio com indicador ao vivo para cortes de mesa redonda.',
    badgeText: 'Podcast / Entrevista',
    defaultPlacement: 'top',
    timing: { durationSec: 3.5, startOffsetSec: 0, preset: '3' },
    animation: {
      type: 'typewriter',
      speed: 'normal',
      introMs: 280,
      outroMs: 220,
      direction: 'up',
      intensity: 1.0,
    },
    typography: {
      fontFamily: 'DejaVu Sans',
      fontSize: 48,
      fontWeight: 'bold',
      color: '#F4F4F5',
      accentColor: '#34D399',
      align: 'left',
      letterSpacing: 0.5,
      uppercase: false,
      outlineWidth: 1,
      outlineColor: '#09090B',
      shadowDepth: 2,
    },
    background: {
      type: 'box',
      color: '#18181B',
      secondaryColor: '#27272A',
      opacity: 0.9,
      borderColor: '#34D399',
      borderWidth: 2,
      borderRadius: 14,
      paddingX: 28,
      paddingY: 18,
      shadow: true,
    },
    graphicElement: 'podcast_mic_dot',
  },
];

const TEMPLATE_MAP = new Map<AutoHookStyleId, AutoHookTemplateDefinition>(
  AUTO_HOOK_TEMPLATES.map((t) => [t.id, t])
);

export function getAutoHookTemplate(styleId?: string): AutoHookTemplateDefinition {
  if (styleId && TEMPLATE_MAP.has(styleId as AutoHookStyleId)) {
    return TEMPLATE_MAP.get(styleId as AutoHookStyleId)!;
  }
  return TEMPLATE_MAP.get('classic')!;
}

export function recommendAutoHookTemplate(params: {
  contentType?: string;
  tone?: string;
  hookType?: string;
  moduleHint?: 'clip_long_video' | 'gaming' | 'talking_edit' | 'standard';
  speakerCount?: number;
}): AutoHookStyleId {
  const { contentType = '', tone = '', hookType = '', moduleHint, speakerCount = 1 } = params;
  const ct = contentType.toLowerCase();
  const tn = tone.toLowerCase();
  const hk = hookType.toLowerCase();

  if (moduleHint === 'gaming') {
    if (/rage|humor|funny|engraçad/.test(tn) || /humor|reação/.test(hk)) return 'bold';
    return 'sunset';
  }
  if (ct.includes('podcast') || ct.includes('interview') || speakerCount >= 2) {
    return 'podcast';
  }
  if (ct.includes('documentary') || ct.includes('visual') || ct.includes('cinema')) {
    return 'cinematic';
  }
  if (ct.includes('educational') || ct.includes('lecture') || /educat|didátic/.test(tn)) {
    return 'statement';
  }
  if (/polêmic|opini|forte|impact/.test(tn) || /impacto|revelação/.test(hk)) {
    return moduleHint === 'talking_edit' ? 'statement' : 'editorial';
  }
  if (/curios|história/.test(hk)) {
    return 'editorial';
  }
  if (/react|entertainment|entreten/.test(ct)) {
    return 'sunset';
  }
  return 'classic';
}

export function buildDefaultAutoHookConfig(
  styleId: AutoHookStyleId = 'classic',
  overrides?: Partial<AutoHookConfig>
): AutoHookConfig {
  const tpl = getAutoHookTemplate(styleId);
  return {
    enabled: overrides?.enabled ?? true,
    autoSelectTemplate: overrides?.autoSelectTemplate ?? false,
    styleId: tpl.id,
    placement: overrides?.placement ?? tpl.defaultPlacement,
    mode: overrides?.mode ?? 'overlay',
    headlineText: overrides?.headlineText ?? '',
    suggestions: overrides?.suggestions ?? [],
    selectedSuggestionIndex: overrides?.selectedSuggestionIndex ?? 0,
    timing: {
      durationSec: overrides?.timing?.durationSec ?? tpl.timing.durationSec,
      startOffsetSec: overrides?.timing?.startOffsetSec ?? tpl.timing.startOffsetSec,
      preset: overrides?.timing?.preset ?? tpl.timing.preset,
    },
    animation: {
      type: overrides?.animation?.type ?? tpl.animation.type,
      speed: overrides?.animation?.speed ?? tpl.animation.speed,
      introMs: overrides?.animation?.introMs ?? tpl.animation.introMs,
      outroMs: overrides?.animation?.outroMs ?? tpl.animation.outroMs,
      direction: overrides?.animation?.direction ?? tpl.animation.direction,
      intensity: overrides?.animation?.intensity ?? tpl.animation.intensity,
    },
    typography: {
      fontFamily: overrides?.typography?.fontFamily ?? tpl.typography.fontFamily,
      fontSize: overrides?.typography?.fontSize ?? tpl.typography.fontSize,
      fontWeight: overrides?.typography?.fontWeight ?? tpl.typography.fontWeight,
      color: overrides?.typography?.color ?? tpl.typography.color,
      accentColor: overrides?.typography?.accentColor ?? tpl.typography.accentColor,
      align: overrides?.typography?.align ?? tpl.typography.align,
      letterSpacing: overrides?.typography?.letterSpacing ?? tpl.typography.letterSpacing,
      uppercase: overrides?.typography?.uppercase ?? tpl.typography.uppercase,
      outlineWidth: overrides?.typography?.outlineWidth ?? tpl.typography.outlineWidth,
      outlineColor: overrides?.typography?.outlineColor ?? tpl.typography.outlineColor,
      shadowDepth: overrides?.typography?.shadowDepth ?? tpl.typography.shadowDepth,
    },
    background: {
      type: overrides?.background?.type ?? tpl.background.type,
      color: overrides?.background?.color ?? tpl.background.color,
      secondaryColor: overrides?.background?.secondaryColor ?? tpl.background.secondaryColor,
      opacity: overrides?.background?.opacity ?? tpl.background.opacity,
      borderColor: overrides?.background?.borderColor ?? tpl.background.borderColor,
      borderWidth: overrides?.background?.borderWidth ?? tpl.background.borderWidth,
      borderRadius: overrides?.background?.borderRadius ?? tpl.background.borderRadius,
      paddingX: overrides?.background?.paddingX ?? tpl.background.paddingX,
      paddingY: overrides?.background?.paddingY ?? tpl.background.paddingY,
      shadow: overrides?.background?.shadow ?? tpl.background.shadow,
    },
    position: {
      x: overrides?.position?.x ?? 0.5,
      y: overrides?.position?.y ?? 0.16,
      maxWidthPct: overrides?.position?.maxWidthPct ?? 86,
      autoFaceAvoidance: overrides?.position?.autoFaceAvoidance ?? true,
      detectedFaceBox: overrides?.position?.detectedFaceBox ?? null,
      zoneReason: overrides?.position?.zoneReason,
    },
    introVisual: {
      frameTimestampSec: overrides?.introVisual?.frameTimestampSec ?? 0.5,
      transitionType: overrides?.introVisual?.transitionType ?? 'fade',
      transitionDurationSec: overrides?.introVisual?.transitionDurationSec ?? 0.45,
    },
    analysisSummary: overrides?.analysisSummary,
  };
}

const VALID_STYLE_IDS = new Set<AutoHookStyleId>([
  'editorial',
  'statement',
  'sunset',
  'classic',
  'minimal',
  'bold',
  'cinematic',
  'podcast',
]);

const VALID_PLACEMENTS = new Set<AutoHookPlacement>([
  'headline',
  'center',
  'top',
  'bottom',
  'smart_face',
  'custom',
]);

const VALID_ANIMATIONS = new Set<AutoHookAnimationType>([
  'fade_in',
  'slide_up',
  'slide_down',
  'zoom_in',
  'scale_pop',
  'typewriter',
  'smooth_reveal',
  'word_by_word',
]);

const VALID_BACKGROUNDS = new Set<AutoHookBackgroundType>([
  'transparent',
  'solid',
  'translucent',
  'gradient',
  'box',
  'ribbon',
  'blur',
]);

function clampNum(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function cleanHex(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : fallback;
}

export function sanitizeAutoHookConfig(
  raw: Partial<AutoHookConfig> | undefined,
  existing?: AutoHookConfig
): AutoHookConfig {
  const styleId: AutoHookStyleId = VALID_STYLE_IDS.has(raw?.styleId as AutoHookStyleId)
    ? (raw!.styleId as AutoHookStyleId)
    : existing?.styleId && VALID_STYLE_IDS.has(existing.styleId)
      ? existing.styleId
      : 'classic';

  const base = buildDefaultAutoHookConfig(styleId, existing);
  const tpl = getAutoHookTemplate(styleId);

  const placement: AutoHookPlacement = VALID_PLACEMENTS.has(raw?.placement as AutoHookPlacement)
    ? (raw!.placement as AutoHookPlacement)
    : base.placement;

  const mode = raw?.mode === 'visual_intro' ? 'visual_intro' : raw?.mode === 'overlay' ? 'overlay' : base.mode ?? 'overlay';

  const animType: AutoHookAnimationType = VALID_ANIMATIONS.has(raw?.animation?.type as AutoHookAnimationType)
    ? (raw!.animation!.type as AutoHookAnimationType)
    : base.animation!.type;

  const bgType: AutoHookBackgroundType = VALID_BACKGROUNDS.has(raw?.background?.type as AutoHookBackgroundType)
    ? (raw!.background!.type as AutoHookBackgroundType)
    : base.background!.type;

  const suggestions = Array.isArray(raw?.suggestions)
    ? raw!.suggestions.slice(0, 5).map((item, idx) => ({
        id: String(item.id || `hk-${idx + 1}`).slice(0, 40),
        text: String(item.text || '').trim().slice(0, 120),
        angle: (item.angle === 'curiosity' || item.angle === 'summary' ? item.angle : 'impact') as
          | 'impact'
          | 'curiosity'
          | 'summary',
        reason: String(item.reason || '').slice(0, 180),
        score: clampNum(item.score, 0, 100, 80),
        isVerbatim: Boolean(item.isVerbatim),
      })).filter((s) => s.text.length > 0)
    : base.suggestions ?? [];

  return {
    enabled: typeof raw?.enabled === 'boolean' ? raw.enabled : base.enabled,
    autoSelectTemplate:
      typeof raw?.autoSelectTemplate === 'boolean'
        ? raw.autoSelectTemplate
        : base.autoSelectTemplate,
    styleId,
    placement,
    mode,
    headlineText:
      typeof raw?.headlineText === 'string'
        ? raw.headlineText.trim().slice(0, 120)
        : base.headlineText,
    suggestions,
    selectedSuggestionIndex: Math.max(
      0,
      Math.min(Math.max(0, suggestions.length - 1), Number(raw?.selectedSuggestionIndex ?? base.selectedSuggestionIndex ?? 0) || 0)
    ),
    timing: {
      durationSec: clampNum(raw?.timing?.durationSec, 1, 15, base.timing!.durationSec),
      startOffsetSec: clampNum(raw?.timing?.startOffsetSec, 0, 30, base.timing!.startOffsetSec),
      preset: (['2', '3', '5', '7', 'custom'].includes(String(raw?.timing?.preset))
        ? raw!.timing!.preset
        : base.timing!.preset) as '2' | '3' | '5' | '7' | 'custom',
    },
    animation: {
      type: animType,
      speed: (['slow', 'normal', 'fast'].includes(String(raw?.animation?.speed))
        ? raw!.animation!.speed
        : base.animation!.speed) as 'slow' | 'normal' | 'fast',
      introMs: Math.round(clampNum(raw?.animation?.introMs, 80, 1500, base.animation!.introMs)),
      outroMs: Math.round(clampNum(raw?.animation?.outroMs, 60, 1200, base.animation!.outroMs)),
      direction: (['up', 'down', 'center'].includes(String(raw?.animation?.direction))
        ? raw!.animation!.direction
        : base.animation!.direction) as 'up' | 'down' | 'center',
      intensity: clampNum(raw?.animation?.intensity, 0.4, 1.8, base.animation!.intensity),
    },
    typography: {
      fontFamily:
        typeof raw?.typography?.fontFamily === 'string' && raw.typography.fontFamily.trim()
          ? raw.typography.fontFamily.trim().slice(0, 60)
          : base.typography!.fontFamily,
      fontSize: Math.round(clampNum(raw?.typography?.fontSize, 26, 92, base.typography!.fontSize)),
      fontWeight: (['medium', 'bold', 'extrabold'].includes(String(raw?.typography?.fontWeight))
        ? raw!.typography!.fontWeight
        : base.typography!.fontWeight) as 'medium' | 'bold' | 'extrabold',
      color: cleanHex(raw?.typography?.color, base.typography!.color),
      accentColor: cleanHex(raw?.typography?.accentColor, base.typography!.accentColor),
      align: (['left', 'center', 'right'].includes(String(raw?.typography?.align))
        ? raw!.typography!.align
        : base.typography!.align) as 'left' | 'center' | 'right',
      letterSpacing: clampNum(raw?.typography?.letterSpacing, -2, 10, base.typography!.letterSpacing),
      uppercase:
        typeof raw?.typography?.uppercase === 'boolean'
          ? raw.typography.uppercase
          : base.typography!.uppercase,
      outlineWidth: clampNum(raw?.typography?.outlineWidth, 0, 10, base.typography!.outlineWidth),
      outlineColor: cleanHex(raw?.typography?.outlineColor, base.typography!.outlineColor),
      shadowDepth: clampNum(raw?.typography?.shadowDepth, 0, 8, base.typography!.shadowDepth),
    },
    background: {
      type: bgType,
      color: cleanHex(raw?.background?.color, base.background!.color),
      secondaryColor: raw?.background?.secondaryColor
        ? cleanHex(raw.background.secondaryColor, tpl.background.secondaryColor || '#18181B')
        : base.background!.secondaryColor,
      opacity: clampNum(raw?.background?.opacity, 0, 1, base.background!.opacity),
      borderColor: raw?.background?.borderColor
        ? cleanHex(raw.background.borderColor, tpl.background.borderColor || '#FFFFFF')
        : base.background!.borderColor,
      borderWidth: Math.round(clampNum(raw?.background?.borderWidth, 0, 8, base.background!.borderWidth)),
      borderRadius: Math.round(clampNum(raw?.background?.borderRadius, 0, 32, base.background!.borderRadius)),
      paddingX: Math.round(clampNum(raw?.background?.paddingX, 4, 72, base.background!.paddingX)),
      paddingY: Math.round(clampNum(raw?.background?.paddingY, 4, 48, base.background!.paddingY)),
      shadow:
        typeof raw?.background?.shadow === 'boolean'
          ? raw.background.shadow
          : base.background!.shadow,
    },
    position: {
      x: clampNum(raw?.position?.x, 0.1, 0.9, base.position!.x),
      y: clampNum(raw?.position?.y, 0.08, 0.9, base.position!.y),
      maxWidthPct: Math.round(clampNum(raw?.position?.maxWidthPct, 42, 94, base.position!.maxWidthPct)),
      autoFaceAvoidance:
        typeof raw?.position?.autoFaceAvoidance === 'boolean'
          ? raw.position.autoFaceAvoidance
          : base.position!.autoFaceAvoidance,
      detectedFaceBox:
        raw?.position?.detectedFaceBox !== undefined
          ? raw.position.detectedFaceBox
          : base.position!.detectedFaceBox ?? null,
      zoneReason:
        typeof raw?.position?.zoneReason === 'string'
          ? raw.position.zoneReason.slice(0, 160)
          : base.position!.zoneReason,
    },
    introVisual: {
      frameTimestampSec: clampNum(raw?.introVisual?.frameTimestampSec, 0, 36000, base.introVisual!.frameTimestampSec),
      transitionType: (['fade', 'slide', 'zoom'].includes(String(raw?.introVisual?.transitionType))
        ? raw!.introVisual!.transitionType
        : base.introVisual!.transitionType) as 'fade' | 'slide' | 'zoom',
      transitionDurationSec: clampNum(
        raw?.introVisual?.transitionDurationSec,
        0.15,
        1.2,
        base.introVisual!.transitionDurationSec
      ),
    },
    analysisSummary: raw?.analysisSummary ?? base.analysisSummary,
  };
}
