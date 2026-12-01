import type {
  AutoHookAnimationType,
  AutoHookBackgroundType,
  AutoHookCategory,
  AutoHookConfig,
  AutoHookPlacement,
  AutoHookStyleId,
} from '../../types/studio';

export interface ClientAutoHookTemplate {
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
  graphicElement:
    | 'none'
    | 'accent_bar_left'
    | 'top_rule'
    | 'highlight_pill'
    | 'podcast_mic_dot'
    | 'cinema_frame';
}

export const AUTO_HOOK_CATEGORIES: Array<{ id: AutoHookCategory; label: string }> = [
  { id: 'all', label: 'Todos' },
  { id: 'editorial', label: 'Editorial' },
  { id: 'impact', label: 'Impacto' },
  { id: 'entertainment', label: 'Entretenimento' },
  { id: 'podcast', label: 'Podcast' },
];

export const AUTO_HOOK_ANIMATIONS: Array<{ id: AutoHookAnimationType; label: string }> = [
  { id: 'fade_in', label: 'Fade In' },
  { id: 'slide_up', label: 'Slide Up' },
  { id: 'slide_down', label: 'Slide Down' },
  { id: 'zoom_in', label: 'Zoom In' },
  { id: 'scale_pop', label: 'Scale Pop' },
  { id: 'typewriter', label: 'Typewriter' },
  { id: 'smooth_reveal', label: 'Smooth Reveal' },
  { id: 'word_by_word', label: 'Palavra por palavra' },
];

export const AUTO_HOOK_BACKGROUNDS: Array<{ id: AutoHookBackgroundType; label: string }> = [
  { id: 'transparent', label: 'Transparente' },
  { id: 'solid', label: 'Sólido' },
  { id: 'translucent', label: 'Translúcido' },
  { id: 'gradient', label: 'Gradiente' },
  { id: 'box', label: 'Caixa' },
  { id: 'ribbon', label: 'Faixa' },
  { id: 'blur', label: 'Blur' },
];

export const AUTO_HOOK_PLACEMENTS: Array<{ id: AutoHookPlacement; label: string }> = [
  { id: 'headline', label: 'Headline (Topo)' },
  { id: 'smart_face', label: 'Evitar rosto (IA)' },
  { id: 'top', label: 'Topo seguro' },
  { id: 'center', label: 'Centralizado' },
  { id: 'bottom', label: 'Inferior' },
  { id: 'custom', label: 'Manual / Arrastar' },
];

export const CLIENT_AUTO_HOOK_TEMPLATES: ClientAutoHookTemplate[] = [
  {
    id: 'editorial',
    name: 'Editorial',
    category: 'editorial',
    description: 'Serif editorial com contraste refinado e destaque em itálico.',
    badgeText: 'Revista',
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
    description: 'Afirmação direta de alto contraste sobre faixa translúcida.',
    badgeText: 'Impacto',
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
    description: 'Tarja vibrante quente ideal para react e retenção.',
    badgeText: 'Viral',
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
    description: 'Placa branca limpa com tipografia preta clássica.',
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
    description: 'Tipografia leve sem caixa opaca preservando o quadro.',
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
    description: 'Faixa amarela marcante com letras pesadas.',
    badgeText: 'Energia',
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
    description: 'Fundo desfocado estilo documentário com entrada suave.',
    badgeText: 'Cinema',
    defaultPlacement: 'center',
    timing: { durationSec: 5.0, startOffsetSec: 0, preset: '5' },
    animation: {
      type: 'zoom_in',
      speed: 'slow',
      introMs: 420,
      outroMs: 320,
      direction: 'center',
      intensity: 1,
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
    description: 'Card escuro de estúdio com indicador ao vivo.',
    badgeText: 'Estúdio',
    defaultPlacement: 'top',
    timing: { durationSec: 3.5, startOffsetSec: 0, preset: '3' },
    animation: {
      type: 'typewriter',
      speed: 'normal',
      introMs: 280,
      outroMs: 220,
      direction: 'up',
      intensity: 1,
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

export function getClientAutoHookTemplate(styleId?: string): ClientAutoHookTemplate {
  return (
    CLIENT_AUTO_HOOK_TEMPLATES.find((t) => t.id === styleId) ??
    CLIENT_AUTO_HOOK_TEMPLATES[3]
  );
}

export function buildClientAutoHookConfig(
  styleId: AutoHookStyleId = 'classic',
  overrides?: Partial<AutoHookConfig>
): AutoHookConfig {
  const tpl = getClientAutoHookTemplate(styleId);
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
