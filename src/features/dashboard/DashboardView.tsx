import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Film,
  Loader2,
  Plus,
  Trash2,
  Wand2,
} from 'lucide-react';
import { formatJobProgressWithEta, formatTimecode, getThumbnailUrl } from '../../lib/api';
import type { EnrichedProject } from '../../types/studio';
import {
  BUILTIN_RECIPES,
  CUSTOM_RECIPES_STORAGE_KEY,
  RecipeModal,
  RecipeThumbnailPreview,
  SELECTED_RECIPE_STORAGE_KEY,
  type RecipeConfig,
  type RecipeTemplate,
} from '../projects/RecipeModal';

interface DashboardViewProps {
  projects: EnrichedProject[];
  loading: boolean;
  onOpenProject: (projectId: string) => void;
  onNewProject: () => void;
  onViewAllProjects: () => void;
  onDeleteProject: (projectId: string) => Promise<void>;
  onQuickImportFile: (
    file: File,
    onProgress: (pct: number) => void
  ) => Promise<void>;
  onQuickImportUrl: (url: string) => Promise<void>;
  onQuickCreateDemo: () => Promise<void>;
}

function getRecentStatus(project: EnrichedProject): {
  label: string;
  tone: 'neutral' | 'active' | 'success' | 'error';
  progress?: number;
} {
  const job = project.latestJob;
  if (!project.media) {
    return { label: 'Aguardando vídeo', tone: 'neutral' };
  }
  if (!job) {
    return { label: 'Pronto para análise', tone: 'neutral' };
  }
  if (job.status === 'completed') {
    return { label: 'Concluído', tone: 'success' };
  }
  if (job.status === 'failed') {
    return { label: 'Falhou', tone: 'error' };
  }
  if (job.status === 'cancelled') {
    return { label: 'Cancelado', tone: 'neutral' };
  }
  return {
    label: `Processando ${formatJobProgressWithEta(job)}`,
    tone: 'active',
    progress: Math.max(2, Math.min(100, job.progress ?? 0)),
  };
}

export function DashboardView({
  projects,
  loading,
  onOpenProject,
  onNewProject,
  onViewAllProjects,
  onDeleteProject,
  onQuickImportFile,
  onQuickImportUrl,
  onQuickCreateDemo,
}: DashboardViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const carouselRef = useRef<HTMLDivElement | null>(null);

  const [urlInput, setUrlInput] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [importingUrl, setImportingUrl] = useState(false);
  const [creatingDemo, setCreatingDemo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [customRecipes, setCustomRecipes] = useState<RecipeTemplate[]>(() => {
    try {
      const raw = localStorage.getItem(CUSTOM_RECIPES_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as RecipeTemplate[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const [selectedRecipeId, setSelectedRecipeId] = useState<string>(() => {
    try {
      return (
        localStorage.getItem(SELECTED_RECIPE_STORAGE_KEY) || BUILTIN_RECIPES[0].id
      );
    } catch {
      return BUILTIN_RECIPES[0].id;
    }
  });

  const [recipeModalOpen, setRecipeModalOpen] = useState(false);

  const allRecipes = useMemo(
    () => [...BUILTIN_RECIPES, ...customRecipes],
    [customRecipes]
  );

  const selectedRecipe = useMemo(
    () =>
      allRecipes.find((r) => r.id === selectedRecipeId) ?? BUILTIN_RECIPES[0],
    [allRecipes, selectedRecipeId]
  );

  const recentProjects = useMemo(
    () =>
      [...projects]
        .sort(
          (a, b) =>
            new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
        )
        .slice(0, 8),
    [projects]
  );

  const busy = uploading || importingUrl || creatingDemo;

  const selectRecipe = (recipe: RecipeTemplate) => {
    setSelectedRecipeId(recipe.id);
    try {
      localStorage.setItem(SELECTED_RECIPE_STORAGE_KEY, recipe.id);
    } catch {
      // Ignore storage error
    }
  };

  const handleSaveCustomRecipe = (name: string, config: RecipeConfig) => {
    const newRecipe: RecipeTemplate = {
      id: `custom-${Date.now()}`,
      name,
      description: `${config.aspectRatio} · ${config.minDurationSec}–${config.maxDurationSec}s`,
      tag: 'Personalizada',
      builtin: false,
      config,
    };
    setCustomRecipes((prev) => {
      const next = [newRecipe, ...prev];
      try {
        localStorage.setItem(CUSTOM_RECIPES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage error
      }
      return next;
    });
    selectRecipe(newRecipe);
  };

  const handleDeleteCustomRecipe = (id: string) => {
    setCustomRecipes((prev) => {
      const next = prev.filter((r) => r.id !== id);
      try {
        localStorage.setItem(CUSTOM_RECIPES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage error
      }
      return next;
    });
    if (selectedRecipeId === id) {
      selectRecipe(BUILTIN_RECIPES[0]);
    }
  };

  const handleFile = async (file: File) => {
    setUploading(true);
    setUploadProgress(0);
    setError(null);
    try {
      await onQuickImportFile(file, setUploadProgress);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar vídeo.');
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const trimmed = urlInput.trim();
    if (!trimmed) {
      fileInputRef.current?.click();
      return;
    }
    setImportingUrl(true);
    setError(null);
    try {
      await onQuickImportUrl(trimmed);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao importar vídeo pelo link.'
      );
    } finally {
      setImportingUrl(false);
    }
  };

  const handleDemo = async () => {
    if (busy) return;
    setCreatingDemo(true);
    setError(null);
    try {
      await onQuickCreateDemo();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Erro ao gerar vídeo de demonstração.'
      );
    } finally {
      setCreatingDemo(false);
    }
  };

  const handleDelete = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setDeletingId(id);
    try {
      await onDeleteProject(id);
    } finally {
      setDeletingId(null);
    }
  };

  const scrollRecipesNext = () => {
    const el = carouselRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    if (el.scrollLeft >= maxScroll - 8) {
      el.scrollTo({ left: 0, behavior: 'smooth' });
    } else {
      el.scrollBy({ left: 320, behavior: 'smooth' });
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-6 py-8 space-y-9">
      {/* Main Hero Recipe & Quick Upload Container */}
      <section className="rounded-[28px] border border-zinc-800/80 bg-[#121215] px-5 py-7 sm:px-9 sm:py-9">
        <input
          ref={fileInputRef}
          type="file"
          accept="video/mp4,video/quicktime,video/webm,video/x-matroska,.mp4,.mov,.webm,.mkv"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(file);
            e.target.value = '';
          }}
        />

        {/* Centered Link / Upload Pill + Recipe Dropdown */}
        <div className="mx-auto max-w-2xl space-y-3">
          <form
            onSubmit={(e) => void handleSubmit(e)}
            onDragOver={(e) => {
              e.preventDefault();
              if (!busy) setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              if (busy) return;
              const file = e.dataTransfer.files?.[0];
              if (file) void handleFile(file);
            }}
            className={`flex items-center gap-2 rounded-2xl border p-1.5 pl-3.5 transition-colors ${
              dragActive
                ? 'border-indigo-500 bg-indigo-950/30'
                : 'border-zinc-800/90 bg-[#232327] focus-within:border-zinc-600'
            }`}
          >
            <button
              type="button"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
              aria-label="Selecionar arquivo de vídeo"
              title="Enviar vídeo do computador"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-zinc-300 hover:bg-zinc-800 hover:text-white disabled:opacity-50 transition-colors cursor-pointer"
            >
              {uploading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
            </button>

            <input
              type="text"
              inputMode="url"
              value={urlInput}
              disabled={busy}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder={
                dragActive
                  ? 'Solte o arquivo de vídeo aqui...'
                  : uploading
                    ? `Enviando vídeo (${uploadProgress}%)...`
                    : importingUrl
                      ? 'Importando vídeo do link...'
                      : 'Cole um link de vídeo ou envie um arquivo'
              }
              className="min-w-0 flex-1 bg-transparent py-2 text-sm text-zinc-100 placeholder:text-zinc-400 focus:outline-none disabled:opacity-60"
            />

            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-zinc-200 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {importingUrl || uploading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>{uploading ? `${uploadProgress}%` : 'Importando...'}</span>
                </>
              ) : (
                <span>Começar a criar</span>
              )}
            </button>
          </form>

          {uploading && (
            <div className="w-full overflow-hidden rounded-full bg-zinc-800 h-1.5">
              <div
                className="h-full bg-white transition-all duration-150"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          )}

          {error && (
            <div
              className="flex items-start gap-2 rounded-xl border border-red-900/60 bg-red-950/30 px-3.5 py-2.5 text-xs text-red-300"
              role="alert"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => setRecipeModalOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl border border-zinc-800 bg-[#1B1B1F] px-3.5 py-1.5 text-xs text-zinc-400 hover:border-zinc-700 hover:text-zinc-200 transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>Receita</span>
              <span className="font-semibold text-zinc-100">
                {selectedRecipe.name}
              </span>
              <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDemo()}
              className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
            >
              {creatingDemo ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Gerando demo...</span>
                </>
              ) : (
                <>
                  <Wand2 className="h-3.5 w-3.5 text-indigo-400" />
                  <span>Auto-editar demo</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Start with a Recipe Carousel */}
        <div className="mt-8 space-y-3">
          <h2 className="text-sm font-medium text-zinc-300">
            Começar com uma receita
          </h2>

          <div className="relative">
            <div
              ref={carouselRef}
              className="flex gap-3.5 overflow-x-auto pb-1 pr-12 scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {allRecipes.map((recipe) => {
                const isSelected = recipe.id === selectedRecipe.id;
                return (
                  <button
                    key={recipe.id}
                    type="button"
                    onClick={() => selectRecipe(recipe)}
                    className={`flex w-[275px] sm:w-[295px] shrink-0 items-center gap-3.5 rounded-2xl border p-3 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-zinc-400 bg-[#1D1D23]'
                        : 'border-zinc-800/90 bg-[#18181C] hover:border-zinc-700 hover:bg-[#1C1C21]'
                    }`}
                  >
                    <RecipeThumbnailPreview recipe={recipe} size="sm" />
                    <div className="min-w-0 flex-1 space-y-1">
                      <h3 className="truncate text-sm font-semibold text-zinc-100">
                        {recipe.name}
                      </h3>
                      <p className="line-clamp-2 text-xs leading-relaxed text-zinc-400">
                        {recipe.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={scrollRecipesNext}
              aria-label="Ver mais receitas"
              className="absolute right-0 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-full bg-white text-zinc-950 shadow-lg hover:bg-zinc-200 transition-colors cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </section>

      {/* Recent Projects Section */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <h2 className="text-base font-semibold text-zinc-100">
              Projetos recentes
            </h2>
            <button
              type="button"
              onClick={onViewAllProjects}
              className="inline-flex items-center gap-1 text-xs font-medium text-zinc-400 hover:text-zinc-100 transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>Ver todos</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={onNewProject}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-[#18181C] px-3.5 py-2 text-xs font-medium text-zinc-100 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Novo projeto
          </button>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="aspect-video rounded-xl border border-zinc-800 bg-[#111114] animate-pulse"
              />
            ))}
          </div>
        ) : recentProjects.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-[#111114]/60 px-6 py-12 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-zinc-400">
              <Film className="h-5 w-5" />
            </div>
            <h3 className="mt-3 text-sm font-medium text-zinc-100">
              Nenhum projeto criado ainda
            </h3>
            <p className="mt-1 max-w-sm text-xs text-zinc-400">
              Cole um link acima, envie um vídeo ou teste com nosso episódio de demonstração.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {recentProjects.map((project) => {
              const thumb = getThumbnailUrl(project.media?.thumbnailRelativePath);
              const status = getRecentStatus(project);

              return (
                <div
                  key={project.id}
                  onClick={() => onOpenProject(project.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onOpenProject(project.id);
                    }
                  }}
                  className="group relative aspect-video overflow-hidden rounded-xl border border-zinc-800 bg-[#111114] hover:border-zinc-600 transition-colors cursor-pointer"
                >
                  {thumb ? (
                    <img
                      src={thumb}
                      alt={project.name}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-zinc-950 text-zinc-700">
                      <Film className="h-7 w-7" />
                    </div>
                  )}

                  {/* Top-right duration & delete */}
                  <div className="absolute top-2 right-2 flex items-center gap-1.5">
                    {project.media && (
                      <span className="rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-medium text-zinc-200 tabular-nums">
                        {formatTimecode(project.media.durationSec)}
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={deletingId === project.id}
                      onClick={(e) => void handleDelete(e, project.id)}
                      aria-label={`Excluir projeto ${project.name}`}
                      className="rounded-md bg-black/75 p-1 text-zinc-400 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-red-950/90 hover:text-red-300 disabled:opacity-50 transition-opacity cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {/* Measured Contrast Scrim Bottom Overlay */}
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/70 to-transparent px-3.5 pt-8 pb-3">
                    <h3 className="truncate text-sm font-semibold text-white">
                      {project.name}
                    </h3>
                    <div className="mt-1 flex items-center gap-1.5 text-[11px] tabular-nums">
                      {status.tone === 'success' && (
                        <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-400" />
                      )}
                      {status.tone === 'error' && (
                        <AlertCircle className="h-3 w-3 shrink-0 text-red-400" />
                      )}
                      {status.tone === 'active' && (
                        <Loader2 className="h-3 w-3 shrink-0 animate-spin text-indigo-400" />
                      )}
                      {status.tone === 'neutral' && (
                        <Clock className="h-3 w-3 shrink-0 text-amber-400" />
                      )}
                      <span
                        className={
                          status.tone === 'success'
                            ? 'text-emerald-300'
                            : status.tone === 'error'
                              ? 'text-red-300'
                              : status.tone === 'active'
                                ? 'text-indigo-300'
                                : 'text-amber-300'
                        }
                      >
                        {status.label}
                      </span>
                      <span className="text-zinc-500" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-zinc-300">
                        {project.clipsCount}{' '}
                        {project.clipsCount === 1 ? 'corte' : 'cortes'}
                      </span>
                    </div>
                  </div>

                  {status.tone === 'active' && typeof status.progress === 'number' && (
                    <div className="absolute inset-x-0 bottom-0 h-1 bg-zinc-900">
                      <div
                        className="h-full bg-indigo-500 transition-all duration-300"
                        style={{ width: `${status.progress}%` }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <RecipeModal
        open={recipeModalOpen}
        activeRecipeId={selectedRecipe.id}
        customRecipes={customRecipes}
        currentConfig={selectedRecipe.config}
        onClose={() => setRecipeModalOpen(false)}
        onSelectRecipe={selectRecipe}
        onSaveCustomRecipe={handleSaveCustomRecipe}
        onDeleteCustomRecipe={handleDeleteCustomRecipe}
      />
    </div>
  );
}
