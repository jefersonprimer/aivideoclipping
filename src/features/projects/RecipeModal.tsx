import React, { useState } from 'react';
import { Check, Gamepad2, Plus, Trash2, X } from 'lucide-react';
import {
  SUBTITLE_PRESETS,
  type AspectRatio,
  type FramingMode,
  type GamingConfig,
  type LongVideoConfig,
  type SubtitlePosition,
  type SubtitlePresetId,
  type TalkingEditConfig,
} from '../../types/studio';
import { buildTalkingEditPreset } from './talkingPresets';

export interface RecipeConfig {
  targetClips: number;
  minDurationSec: number;
  maxDurationSec: number;
  aspectRatio: AspectRatio;
  framingMode: FramingMode;
  captionsEnabled: boolean;
  presetId: SubtitlePresetId;
  captionPosition: SubtitlePosition;
  wordHighlight: boolean;
  uppercaseCaptions: boolean;
}

export interface RecipeTemplate {
  id: string;
  name: string;
  description: string;
  tag: string;
  builtin?: boolean;
  gaming?: Partial<GamingConfig>;
  longVideo?: Partial<LongVideoConfig>;
  talkingEdit?: TalkingEditConfig;
  config: RecipeConfig;
}

export const BUILTIN_RECIPES: RecipeTemplate[] = [
  {
    id: 'clip-long',
    name: 'Cortar vídeo longo',
    description:
      'IA multimodal encontra hooks, melhores momentos, enquadramento dinâmico e 3 sugestões de título.',
    tag: 'Clip Long Video',
    builtin: true,
    longVideo: {
      enabled: true,
      autoMode: true,
      durationPreset: 'auto',
      intensity: 'medium',
      categories: [
        'interesting',
        'funny',
        'controversial',
        'emotional',
        'educational',
        'storytelling',
        'epic',
      ],
      smartCropMode: 'smart_dynamic',
      generateTitles: true,
    },
    config: {
      targetClips: 5,
      minDurationSec: 20,
      maxDurationSec: 60,
      aspectRatio: '9:16',
      framingMode: 'smart_layout',
      captionsEnabled: true,
      presetId: 'viral-bold',
      captionPosition: 'bottom',
      wordHighlight: true,
      uppercaseCaptions: true,
    },
  },
  {
    id: 'gaming-streams',
    name: 'Clipes de gameplay e streams',
    description:
      'IA multimodal detecta clutch, rage, funny e reactions com Smart Layout 9:16 automático.',
    tag: 'Gaming Clipper',
    builtin: true,
    gaming: {
      enabled: true,
      durationPreset: '15-30',
      verticalLayout: 'smart_dynamic',
      intensity: 'medium',
      categories: ['clutch', 'funny', 'rage', 'reaction', 'epic', 'interesting'],
      useFacecam: 'auto',
      autoDynamicLayout: true,
    },
    config: {
      targetClips: 5,
      minDurationSec: 15,
      maxDurationSec: 30,
      aspectRatio: '9:16',
      framingMode: 'smart_layout',
      captionsEnabled: true,
      presetId: 'viral-bold',
      captionPosition: 'bottom',
      wordHighlight: true,
      uppercaseCaptions: true,
    },
  },
  {
    id: 'talking-videos',
    name: 'Auto-editar vídeos falados',
    description:
      'Cortes inteligentes de silêncio e vícios, zoom facial, B-Roll, música com ducking, áudio de estúdio e hooks.',
    tag: 'Auto-Edit',
    builtin: true,
    talkingEdit: buildTalkingEditPreset('dynamic'),
    config: {
      targetClips: 3,
      minDurationSec: 20,
      maxDurationSec: 60,
      aspectRatio: '9:16',
      framingMode: 'smart_layout',
      captionsEnabled: true,
      presetId: 'karaoke-pro',
      captionPosition: 'bottom',
      wordHighlight: true,
      uppercaseCaptions: true,
    },
  },
  {
    id: 'captions-only',
    name: 'Apenas legendar (16:9)',
    description:
      'Mantém o formato horizontal original com legendas limpas e legíveis.',
    tag: 'Legendas',
    builtin: true,
    config: {
      targetClips: 3,
      minDurationSec: 30,
      maxDurationSec: 90,
      aspectRatio: '16:9',
      framingMode: 'center',
      captionsEnabled: true,
      presetId: 'minimal-clean',
      captionPosition: 'bottom',
      wordHighlight: true,
      uppercaseCaptions: false,
    },
  },
  {
    id: 'reframe',
    name: 'Reenquadrar para redes',
    description:
      'Adapta vídeos horizontais para Reels, Shorts e TikTok em 9:16 automático.',
    tag: 'Enquadramento',
    builtin: true,
    config: {
      targetClips: 3,
      minDurationSec: 15,
      maxDurationSec: 60,
      aspectRatio: '9:16',
      framingMode: 'split_screen',
      captionsEnabled: true,
      presetId: 'minimal-clean',
      captionPosition: 'bottom',
      wordHighlight: true,
      uppercaseCaptions: false,
    },
  },
  {
    id: 'social-shorts',
    name: 'Clipes curtos dinâmicos',
    description:
      'Cortes rápidos de 5s a 25s com caixa de destaque e texto em caixa alta.',
    tag: 'Edição social',
    builtin: true,
    config: {
      targetClips: 5,
      minDurationSec: 5,
      maxDurationSec: 25,
      aspectRatio: '9:16',
      framingMode: 'center',
      captionsEnabled: true,
      presetId: 'dark-box',
      captionPosition: 'middle',
      wordHighlight: true,
      uppercaseCaptions: true,
    },
  },
];

export const CUSTOM_RECIPES_STORAGE_KEY = 'aivideoclipper.customRecipes.v1';
export const SELECTED_RECIPE_STORAGE_KEY = 'aivideoclipper.selectedRecipeId.v1';

export function RecipeThumbnailPreview({
  recipe,
  size = 'md',
}: {
  recipe: RecipeTemplate;
  size?: 'sm' | 'md';
}) {
  const { aspectRatio, framingMode, presetId, captionsEnabled } = recipe.config;
  const preset =
    SUBTITLE_PRESETS.find((p) => p.id === presetId) ?? SUBTITLE_PRESETS[0];

  const boxSize = size === 'sm' ? 'h-20 w-20' : 'h-24 w-24';
  const verticalWidth = size === 'sm' ? 'w-10' : 'w-12';

  return (
    <div
      className={`relative flex ${boxSize} shrink-0 items-center justify-center overflow-hidden rounded-xl border border-zinc-800 bg-gradient-to-br from-zinc-900 via-[#18181D] to-zinc-950 p-2`}
    >
      {framingMode === 'smart_layout' || framingMode === 'split_screen' ? (
        <div
          className={`flex h-full ${verticalWidth} flex-col gap-1 overflow-hidden rounded-md border border-zinc-700/80 bg-zinc-900 p-1`}
        >
          <div
            className={`flex-1 rounded-sm flex items-center justify-center ${
              recipe.gaming?.enabled || recipe.id === 'gaming-streams'
                ? 'bg-gradient-to-br from-emerald-500/40 to-teal-600/25'
                : 'bg-gradient-to-br from-indigo-500/35 to-blue-600/20'
            }`}
          >
            {(recipe.gaming?.enabled || recipe.id === 'gaming-streams') && (
              <Gamepad2 className="h-3.5 w-3.5 text-emerald-200" />
            )}
          </div>
          <div className="flex-1 rounded-sm bg-gradient-to-br from-zinc-700/60 to-zinc-800/80" />
        </div>
      ) : aspectRatio === '16:9' ? (
        <div className="flex h-12 w-full flex-col justify-end rounded-md border border-zinc-700/80 bg-gradient-to-br from-zinc-800 to-zinc-900 p-1.5">
          {captionsEnabled && (
            <div className="mx-auto rounded px-1 py-0.5 text-[7px] font-bold tracking-tight text-white bg-black/70">
              LEGENDA
            </div>
          )}
        </div>
      ) : (
        <div
          className={`flex h-full ${verticalWidth} flex-col items-center justify-end rounded-md border border-zinc-700/80 bg-gradient-to-b from-zinc-700/40 to-zinc-900 p-1.5`}
        >
          {captionsEnabled && (
            <span
              className="rounded px-1 py-0.5 text-[7px] font-bold leading-none"
              style={{
                color: preset.style.highlightColor,
                backgroundColor: preset.style.backgroundBox
                  ? preset.style.backgroundColor
                  : 'rgba(0,0,0,0.65)',
              }}
            >
              VIRAL
            </span>
          )}
        </div>
      )}
      <span className="absolute top-1.5 left-1.5 rounded bg-black/70 px-1 py-0.5 font-mono text-[9px] text-zinc-300">
        {aspectRatio}
      </span>
    </div>
  );
}

interface RecipeModalProps {
  open: boolean;
  activeRecipeId: string;
  customRecipes: RecipeTemplate[];
  currentConfig: RecipeConfig;
  onClose: () => void;
  onSelectRecipe: (recipe: RecipeTemplate) => void;
  onSaveCustomRecipe: (name: string, config: RecipeConfig) => void;
  onDeleteCustomRecipe: (id: string) => void;
}

export function RecipeModal({
  open,
  activeRecipeId,
  customRecipes,
  currentConfig,
  onClose,
  onSelectRecipe,
  onSaveCustomRecipe,
  onDeleteCustomRecipe,
}: RecipeModalProps) {
  const [tab, setTab] = useState<'builtin' | 'custom'>('builtin');
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');

  if (!open) return null;

  const list = tab === 'builtin' ? BUILTIN_RECIPES : customRecipes;

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    onSaveCustomRecipe(trimmed, currentConfig);
    setNewName('');
    setCreating(false);
    setTab('custom');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Explorar receitas"
      onClick={onClose}
    >
      <div
        className="flex max-h-[86vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-[#141416]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 pt-6 pb-4">
          <h2 className="font-display text-lg font-semibold text-zinc-100">
            Explorar receitas. Reutilize a qualquer momento.
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modelos"
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Sub-toolbar: Filter tabs + Create recipe */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 pb-4">
          <div className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-[#0D0D10] p-1">
            <button
              type="button"
              onClick={() => setTab('builtin')}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                tab === 'builtin'
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Modelos prontos
            </button>
            <button
              type="button"
              onClick={() => setTab('custom')}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                tab === 'custom'
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Minhas receitas ({customRecipes.length})
            </button>
          </div>

          <button
            type="button"
            onClick={() => setCreating((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-[#1C1C1F] px-3.5 py-2 text-xs font-medium text-zinc-100 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            Criar nova receita
          </button>
        </div>

        {/* Inline Create Custom Recipe Form */}
        {creating && (
          <form
            onSubmit={handleCreateSubmit}
            className="mx-6 mb-4 flex flex-col gap-2 rounded-xl border border-zinc-800 bg-[#0D0D10] p-3.5 sm:flex-row sm:items-center"
          >
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Nome da receita (salva sua configuração atual)..."
              autoFocus
              className="flex-1 rounded-lg border border-zinc-800 bg-[#141416] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-zinc-600 focus:outline-none"
            />
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="submit"
                disabled={!newName.trim()}
                className="rounded-lg bg-white px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-zinc-200 disabled:opacity-50"
              >
                Salvar receita
              </button>
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="rounded-lg border border-zinc-800 px-3 py-2 text-xs text-zinc-400 hover:text-zinc-200"
              >
                Cancelar
              </button>
            </div>
          </form>
        )}

        {/* Recipe Cards Grid */}
        <div className="flex-1 overflow-y-auto px-6 pb-6">
          {list.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-800 bg-[#0D0D10] p-10 text-center space-y-2">
              <p className="text-sm font-medium text-zinc-200">
                Nenhuma receita personalizada salva ainda
              </p>
              <p className="text-xs text-zinc-500">
                Clique em &ldquo;Criar nova receita&rdquo; para salvar suas configurações atuais e reutilizá-las em qualquer vídeo.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              {list.map((recipe) => {
                const selected = recipe.id === activeRecipeId;
                return (
                  <div
                    key={recipe.id}
                    onClick={() => {
                      onSelectRecipe(recipe);
                      onClose();
                    }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectRecipe(recipe);
                        onClose();
                      }
                    }}
                    className={`group relative flex items-start gap-3.5 rounded-2xl border p-3.5 text-left transition-colors cursor-pointer ${
                      selected
                        ? 'border-white bg-[#1F1F24]'
                        : 'border-zinc-800 bg-[#1B1B1F] hover:border-zinc-700 hover:bg-[#202025]'
                    }`}
                  >
                    <RecipeThumbnailPreview recipe={recipe} />

                    <div className="flex min-w-0 flex-1 flex-col justify-between self-stretch py-0.5">
                      <div className="space-y-1 pr-6">
                        <h3 className="truncate text-sm font-semibold text-zinc-100">
                          {recipe.name}
                        </h3>
                        <p className="line-clamp-2 text-xs leading-relaxed text-zinc-400">
                          {recipe.description}
                        </p>
                      </div>

                      <div className="mt-2.5 flex items-center justify-between gap-2">
                        <span className="inline-flex items-center rounded-md bg-zinc-800/90 px-2 py-0.5 text-[11px] font-medium text-zinc-300">
                          {recipe.tag}
                        </span>
                        <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                          {recipe.config.minDurationSec}–{recipe.config.maxDurationSec}s
                        </span>
                      </div>
                    </div>

                    {selected && (
                      <span className="absolute top-3 right-3 flex h-5 w-5 items-center justify-center rounded-full bg-white text-zinc-950">
                        <Check className="h-3 w-3" />
                      </span>
                    )}

                    {!recipe.builtin && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteCustomRecipe(recipe.id);
                        }}
                        aria-label={`Excluir receita ${recipe.name}`}
                        title="Excluir receita"
                        className="absolute top-3 right-3 rounded-md p-1 text-zinc-500 hover:bg-red-950/50 hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
