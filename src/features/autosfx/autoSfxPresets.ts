import type {
  AutoSfxConfig,
  AutoSfxStyle,
  SfxCategory,
} from '../../types/studio';

export const SFX_CATEGORY_OPTIONS: Array<{
  id: SfxCategory;
  label: string;
  accentClass: string;
  trackBgClass: string;
}> = [
  {
    id: 'comedy',
    label: 'Comédia / Memes',
    accentClass: 'text-amber-300',
    trackBgClass: 'bg-amber-500/75 border-amber-300/60',
  },
  {
    id: 'transitions',
    label: 'Transições',
    accentClass: 'text-sky-300',
    trackBgClass: 'bg-sky-500/75 border-sky-300/60',
  },
  {
    id: 'impact',
    label: 'Impactos',
    accentClass: 'text-rose-300',
    trackBgClass: 'bg-rose-500/75 border-rose-300/60',
  },
  {
    id: 'suspense',
    label: 'Suspense',
    accentClass: 'text-purple-300',
    trackBgClass: 'bg-purple-500/75 border-purple-300/60',
  },
  {
    id: 'gaming',
    label: 'Gaming',
    accentClass: 'text-emerald-300',
    trackBgClass: 'bg-emerald-500/75 border-emerald-300/60',
  },
  {
    id: 'ambient',
    label: 'Ambiente',
    accentClass: 'text-teal-300',
    trackBgClass: 'bg-teal-500/70 border-teal-300/60',
  },
];

export const SFX_CATEGORY_LABELS: Record<SfxCategory, string> = {
  comedy: 'Comédia / Memes',
  transitions: 'Transições',
  impact: 'Impactos',
  suspense: 'Suspense',
  gaming: 'Gaming',
  ambient: 'Ambiente',
};

export const AUTO_SFX_STYLE_OPTIONS: Array<{
  id: AutoSfxStyle;
  label: string;
  description: string;
}> = [
  {
    id: 'balanced',
    label: 'Equilibrado',
    description: 'Mistura sutil de transições, impactos e reações contextuais.',
  },
  {
    id: 'comedy',
    label: 'Comédia',
    description: 'Prioriza punchlines, memetic drops e reações cômicas.',
  },
  {
    id: 'cinematic',
    label: 'Cinematográfico',
    description: 'Sub-impacts graves, risers de tensão e cortes limpos.',
  },
  {
    id: 'gaming',
    label: 'Gaming',
    description: 'Alertas HUD, explosões arcade, colisões e destaques de ação.',
  },
];

export function createDefaultClientAutoSfxConfig(
  overrides: Partial<AutoSfxConfig> = {}
): AutoSfxConfig {
  return {
    enabled: Boolean(overrides.enabled),
    style: overrides.style ?? 'balanced',
    intensity:
      typeof overrides.intensity === 'number' && Number.isFinite(overrides.intensity)
        ? Math.max(0, Math.min(100, Math.round(overrides.intensity)))
        : 60,
    masterVolume:
      typeof overrides.masterVolume === 'number' && Number.isFinite(overrides.masterVolume)
        ? Math.max(0.1, Math.min(1.5, Number(overrides.masterVolume.toFixed(2))))
        : 0.85,
    duckDuringSpeech: overrides.duckDuringSpeech !== false,
    events: Array.isArray(overrides.events) ? overrides.events : [],
    draftEvents: Array.isArray(overrides.draftEvents) ? overrides.draftEvents : undefined,
    hasPendingDraft: Boolean(overrides.hasPendingDraft),
    undoStack: Array.isArray(overrides.undoStack) ? overrides.undoStack : [],
    redoStack: Array.isArray(overrides.redoStack) ? overrides.redoStack : [],
    analysisCache: overrides.analysisCache,
    previewCacheHash: overrides.previewCacheHash,
    previewRelativePath: overrides.previewRelativePath,
    status: overrides.status ?? 'idle',
    progressPct: overrides.progressPct,
    progressStage: overrides.progressStage,
    progressMessage: overrides.progressMessage,
    lastGeneratedAt: overrides.lastGeneratedAt,
    error: overrides.error,
  };
}
