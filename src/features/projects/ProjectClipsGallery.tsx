import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  Box,
  Check,
  CheckCircle2,
  Download,
  Film,
  Filter,
  LayoutGrid,
  List,
  Loader2,
  MoreHorizontal,
  Play,
  RefreshCw,
  Save,
  Scissors,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { downloadFileFromApi, formatTimecode, getThumbnailUrl } from '../../lib/api';
import type {
  Clip,
  FramingMode,
  GamingMomentCategory,
  LongVideoMomentCategory,
  MediaFile,
  Project,
  TranscriptSegment,
} from '../../types/studio';

export interface CategoryOption {
  id: GamingMomentCategory | LongVideoMomentCategory;
  label: string;
}

interface ProjectClipsGalleryProps {
  project: Project;
  media: MediaFile | null;
  clips: Clip[];
  filteredAndSortedClips: Clip[];
  activeTab: 'clips' | 'transcript';
  onChangeTab: (tab: 'clips' | 'transcript') => void;
  clipCategoryFilter: 'all' | GamingMomentCategory | LongVideoMomentCategory;
  onChangeCategoryFilter: (
    cat: 'all' | GamingMomentCategory | LongVideoMomentCategory
  ) => void;
  clipSortBy: 'virality' | 'shortest' | 'longest' | 'chronological';
  onChangeSortBy: (
    sort: 'virality' | 'shortest' | 'longest' | 'chronological'
  ) => void;
  categoryCounts: Record<string, number>;
  hasGamingClips: boolean;
  hasLongVideoClips: boolean;
  gamingCategories: Array<{ id: GamingMomentCategory; label: string }>;
  longVideoCategories: Array<{ id: LongVideoMomentCategory; label: string }>;
  framingLabels: Record<FramingMode, string>;
  selectedClipIds: string[];
  onToggleSelectClip: (clipId: string) => void;
  onSelectAllReady: (clipIds: string[]) => void;
  onClearSelection: () => void;
  batchExporting: boolean;
  onBatchExport: () => void;
  selectedRecipeName: string;
  activeFeatureCount: number;
  searchQuery: string;
  onChangeSearchQuery: (q: string) => void;
  clipAspectFilter: 'all' | '9:16' | '1:1' | '4:5' | '16:9';
  onChangeAspectFilter: (aspect: 'all' | '9:16' | '1:1' | '4:5' | '16:9') => void;
  onBack: () => void;
  onOpenEditor: (clipId: string) => void;
  onPreviewClip: (clip: Clip) => void;
  onDeleteClip: (clipId: string) => void;
  onOpenConfigure: () => void;
  onOpenOriginalModal: () => void;
  onReplaceVideo: () => void;
  uploading: boolean;
  isJobRunning: boolean;
  // Transcript props
  editableSegments: TranscriptSegment[];
  filteredSegments: TranscriptSegment[];
  transcriptSearch: string;
  onChangeTranscriptSearch: (q: string) => void;
  onUpdateSegmentText: (id: string, text: string) => void;
  onSaveTranscript: () => void;
  savingTranscript: boolean;
  transcriptSaved: boolean;
  onSeekOriginalInModal: (seconds: number) => void;
}

export function ProjectClipsGallery({
  project,
  media,
  clips,
  filteredAndSortedClips,
  activeTab,
  onChangeTab,
  clipCategoryFilter,
  onChangeCategoryFilter,
  clipSortBy,
  onChangeSortBy,
  categoryCounts,
  hasGamingClips,
  hasLongVideoClips,
  gamingCategories,
  longVideoCategories,
  framingLabels,
  selectedClipIds,
  onToggleSelectClip,
  onSelectAllReady,
  onClearSelection,
  batchExporting,
  onBatchExport,
  selectedRecipeName,
  activeFeatureCount,
  searchQuery,
  onChangeSearchQuery,
  clipAspectFilter,
  onChangeAspectFilter,
  onBack,
  onOpenEditor,
  onPreviewClip,
  onDeleteClip,
  onOpenConfigure,
  onOpenOriginalModal,
  onReplaceVideo,
  uploading,
  isJobRunning,
  editableSegments,
  filteredSegments,
  transcriptSearch,
  onChangeTranscriptSearch,
  onUpdateSegmentText,
  onSaveTranscript,
  savingTranscript,
  transcriptSaved,
  onSeekOriginalInModal,
}: ProjectClipsGalleryProps) {
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [selectMode, setSelectMode] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const sortMenuRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'Escape') {
        setSortMenuOpen(false);
        setMoreMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (sortMenuRef.current && !sortMenuRef.current.contains(target)) {
        setSortMenuOpen(false);
      }
      if (moreMenuRef.current && !moreMenuRef.current.contains(target)) {
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  const readyVisibleIds = useMemo(
    () =>
      filteredAndSortedClips
        .filter((c) => c.renderStatus === 'ready')
        .map((c) => c.id),
    [filteredAndSortedClips]
  );

  const allReadySelected =
    readyVisibleIds.length > 0 &&
    readyVisibleIds.every((id) => selectedClipIds.includes(id));

  const activeFilterCount =
    (clipCategoryFilter !== 'all' ? 1 : 0) +
    (clipAspectFilter !== 'all' ? 1 : 0);

  const sortLabels: Record<typeof clipSortBy, string> = {
    virality: 'Maior pontuação',
    shortest: 'Menor duração',
    longest: 'Maior duração',
    chronological: 'Ordem cronológica',
  };

  const categoriesForFilter = hasGamingClips
    ? gamingCategories
    : longVideoCategories;

  return (
    <div className="mx-auto max-w-[1440px] px-5 sm:px-6 py-4 space-y-4">
      {/* Top Contextual Bar matching screenshot */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between border-b border-zinc-800/70 pb-4">
        <div className="flex flex-wrap items-center gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100 transition-colors shrink-0 cursor-pointer"
            aria-label="Voltar para projetos"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>

          <div className="flex items-center gap-2 min-w-0 max-w-[260px] sm:max-w-[320px]">
            <Film className="h-4 w-4 shrink-0 text-zinc-400" />
            <h1 className="truncate text-sm font-medium text-zinc-100">
              {project.name}
            </h1>
          </div>

          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => {
                onChangeSearchQuery(e.target.value);
                if (activeTab !== 'clips') onChangeTab('clips');
              }}
              placeholder="Buscar palavras-chave ou momentos..."
              aria-label="Buscar palavras-chave ou momentos"
              className="w-full rounded-lg border border-zinc-800 bg-[#141416] py-1.5 pl-8 pr-16 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-zinc-600 focus:outline-none"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => onChangeSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-zinc-400 hover:text-zinc-100 cursor-pointer"
                aria-label="Limpar busca"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : (
              <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 hidden sm:inline-flex items-center rounded border border-zinc-700/80 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                ⌘K
              </kbd>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {media && (
            <button
              type="button"
              onClick={onOpenConfigure}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#141416] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-zinc-700 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-zinc-400" />
              Configurar / Reprocessar
            </button>
          )}
        </div>
      </div>

      {/* Sub-toolbar Row 1: View mode + Tabs on left, Select / Filter / Sort / Export / Overflow on right */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {/* Grid / List View Switcher */}
          <div className="inline-flex items-center rounded-lg border border-zinc-800 bg-[#111114] p-0.5">
            <button
              type="button"
              onClick={() => {
                setViewMode('grid');
                if (activeTab !== 'clips') onChangeTab('clips');
              }}
              aria-label="Visualização em grade"
              title="Visualização em grade"
              className={`rounded-md p-1.5 transition-colors cursor-pointer ${
                activeTab === 'clips' && viewMode === 'grid'
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('list');
                if (activeTab !== 'clips') onChangeTab('clips');
              }}
              aria-label="Visualização em lista"
              title="Visualização em lista"
              className={`rounded-md p-1.5 transition-colors cursor-pointer ${
                activeTab === 'clips' && viewMode === 'list'
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <List className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Unboxed Tab Switch */}
          <div className="flex items-center gap-4 text-xs">
            <button
              type="button"
              onClick={() => onChangeTab('clips')}
              className={`font-medium transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'clips'
                  ? 'text-zinc-100'
                  : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              Cortes originais
            </button>
            {editableSegments.length > 0 && (
              <button
                type="button"
                onClick={() => onChangeTab('transcript')}
                className={`font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'transcript'
                    ? 'text-zinc-100'
                    : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                Transcrição ({editableSegments.length})
              </button>
            )}
          </div>
        </div>

        {/* Right Controls matching screenshot */}
        {activeTab === 'clips' && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (selectMode) {
                  setSelectMode(false);
                  onClearSelection();
                } else {
                  setSelectMode(true);
                }
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectMode || selectedClipIds.length > 0
                  ? 'border-zinc-500 bg-zinc-800 text-white'
                  : 'border-zinc-800 bg-[#111114] text-zinc-200 hover:border-zinc-700 hover:bg-zinc-900'
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>
                {selectedClipIds.length > 0
                  ? `Selecionados (${selectedClipIds.length})`
                  : 'Selecionar'}
              </span>
            </button>

            {(selectMode || selectedClipIds.length > 0) && (
              <button
                type="button"
                onClick={() => {
                  if (allReadySelected) {
                    onClearSelection();
                  } else {
                    onSelectAllReady(readyVisibleIds);
                  }
                }}
                className="rounded-lg border border-zinc-800 bg-[#111114] px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-900 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {allReadySelected ? 'Limpar' : 'Todos'}
              </button>
            )}

            <button
              type="button"
              onClick={() => setFilterOpen((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filterOpen || activeFilterCount > 0
                  ? 'border-zinc-600 bg-zinc-800/90 text-white'
                  : 'border-zinc-800 bg-[#111114] text-zinc-200 hover:border-zinc-700 hover:bg-zinc-900'
              }`}
            >
              <Filter className="h-3.5 w-3.5" />
              <span>
                Filtrar{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
              </span>
            </button>

            {/* Sort Dropdown */}
            <div className="relative" ref={sortMenuRef}>
              <button
                type="button"
                onClick={() => setSortMenuOpen((prev) => !prev)}
                aria-label="Ordenar cortes"
                title={`Ordenar: ${sortLabels[clipSortBy]}`}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-[#111114] text-zinc-300 hover:border-zinc-700 hover:bg-zinc-900 hover:text-white transition-colors cursor-pointer"
              >
                <ArrowUpDown className="h-3.5 w-3.5" />
              </button>

              {sortMenuOpen && (
                <div className="absolute right-0 z-30 mt-1.5 w-48 rounded-xl border border-zinc-800 bg-[#141416] p-1 shadow-xl">
                  {(
                    [
                      { id: 'virality', label: 'Maior pontuação' },
                      { id: 'shortest', label: 'Menor duração' },
                      { id: 'longest', label: 'Maior duração' },
                      { id: 'chronological', label: 'Ordem cronológica' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        onChangeSortBy(opt.id);
                        setSortMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition-colors cursor-pointer ${
                        clipSortBy === opt.id
                          ? 'bg-zinc-800 font-medium text-white'
                          : 'text-zinc-300 hover:bg-zinc-800/60'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {clipSortBy === opt.id && (
                        <Check className="h-3.5 w-3.5 text-lime-400" />
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Batch Export */}
            <button
              type="button"
              disabled={
                batchExporting || !clips.some((c) => c.renderStatus === 'ready')
              }
              onClick={onBatchExport}
              aria-label={
                selectedClipIds.length > 0
                  ? `Exportar ${selectedClipIds.length} cortes selecionados (.zip)`
                  : 'Exportar todos os cortes (.zip)'
              }
              title={
                selectedClipIds.length > 0
                  ? `Exportar ${selectedClipIds.length} selecionados (.zip)`
                  : 'Exportar todos (.zip)'
              }
              className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer ${
                selectedClipIds.length > 0
                  ? 'border-white bg-white text-zinc-950 hover:bg-zinc-200'
                  : 'border-zinc-800 bg-[#111114] text-zinc-300 hover:border-zinc-700 hover:bg-zinc-900 hover:text-white'
              }`}
            >
              {batchExporting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Upload className="h-3.5 w-3.5" />
              )}
              {selectedClipIds.length > 0 && (
                <span className="tabular-nums">
                  Exportar ({selectedClipIds.length})
                </span>
              )}
            </button>

            {/* Overflow Menu */}
            <div className="relative" ref={moreMenuRef}>
              <button
                type="button"
                onClick={() => setMoreMenuOpen((prev) => !prev)}
                aria-label="Mais opções do projeto"
                title="Mais opções"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-[#111114] text-zinc-300 hover:border-zinc-700 hover:bg-zinc-900 hover:text-white transition-colors cursor-pointer"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>

              {moreMenuOpen && (
                <div className="absolute right-0 z-30 mt-1.5 w-52 rounded-xl border border-zinc-800 bg-[#141416] p-1 shadow-xl text-xs">
                  {media && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          onOpenConfigure();
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-zinc-200 hover:bg-zinc-800/70 transition-colors cursor-pointer"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5 text-zinc-400" />
                        Configurar novos cortes
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          onOpenOriginalModal();
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-zinc-200 hover:bg-zinc-800/70 transition-colors cursor-pointer"
                      >
                        <Play className="h-3.5 w-3.5 text-zinc-400" />
                        Assistir vídeo original
                      </button>
                      <button
                        type="button"
                        disabled={uploading || isJobRunning}
                        onClick={() => {
                          setMoreMenuOpen(false);
                          onReplaceVideo();
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-zinc-200 hover:bg-zinc-800/70 disabled:opacity-50 transition-colors cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5 text-zinc-400" />
                        Substituir vídeo
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Expandable Filter Panel */}
      {activeTab === 'clips' && filterOpen && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-800/90 bg-[#111114] px-4 py-3 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-zinc-400 font-medium">Categoria:</span>
            <button
              type="button"
              onClick={() => onChangeCategoryFilter('all')}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                clipCategoryFilter === 'all'
                  ? 'bg-zinc-800 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Todos ({categoryCounts.all ?? clips.length})
            </button>
            {(hasGamingClips || hasLongVideoClips) &&
              categoriesForFilter.map((cat) => {
                const count = categoryCounts[cat.id] ?? 0;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => onChangeCategoryFilter(cat.id)}
                    className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                      clipCategoryFilter === cat.id
                        ? 'bg-zinc-800 text-white'
                        : count === 0
                          ? 'text-zinc-600 hover:text-zinc-400'
                          : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {cat.label} ({count})
                  </button>
                );
              })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-zinc-400 font-medium">Proporção:</span>
            {(['all', '9:16', '1:1', '4:5', '16:9'] as const).map((ratio) => (
              <button
                key={ratio}
                type="button"
                onClick={() => onChangeAspectFilter(ratio)}
                className={`rounded-md px-2.5 py-1 font-mono font-medium transition-colors cursor-pointer ${
                  clipAspectFilter === ratio
                    ? 'bg-zinc-800 text-white'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {ratio === 'all' ? 'Todas' : ratio}
              </button>
            ))}

            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  onChangeCategoryFilter('all');
                  onChangeAspectFilter('all');
                }}
                className="ml-2 text-zinc-400 hover:text-white underline-offset-2 hover:underline cursor-pointer"
              >
                Resetar
              </button>
            )}
          </div>
        </div>
      )}

      {activeTab === 'clips' ? (
        <>
          {/* Heading + Recipe Summary Line matching "Original clips (31)  Clip long video (2 features)" */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5">
            <h2 className="text-sm font-semibold text-zinc-100 tabular-nums">
              Cortes originais{' '}
              <span className="font-normal text-zinc-400">
                ({filteredAndSortedClips.length}
                {filteredAndSortedClips.length !== clips.length
                  ? `/${clips.length}`
                  : ''}
                )
              </span>
            </h2>

            <button
              type="button"
              onClick={onOpenConfigure}
              className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
              title="Alterar receita ou gerar novos cortes"
            >
              <LayoutGrid className="h-3.5 w-3.5 text-zinc-500" />
              <span>
                {selectedRecipeName}
                {activeFeatureCount > 0
                  ? ` · ${activeFeatureCount} ${activeFeatureCount === 1 ? 'recurso' : 'recursos'}`
                  : ''}
              </span>
            </button>

            <span className="hidden sm:inline text-xs text-zinc-500">
              Ordenação: {sortLabels[clipSortBy]}
            </span>
          </div>

          {filteredAndSortedClips.length === 0 ? (
            <div className="rounded-xl border border-zinc-800 bg-[#111114] p-10 text-center space-y-3">
              <p className="text-sm text-zinc-400">
                Nenhum corte corresponde aos filtros ou busca atuais.
              </p>
              {(searchQuery || activeFilterCount > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    onChangeSearchQuery('');
                    onChangeCategoryFilter('all');
                    onChangeAspectFilter('all');
                  }}
                  className="rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 cursor-pointer"
                >
                  Limpar busca e filtros
                </button>
              )}
            </div>
          ) : viewMode === 'grid' ? (
            /* 5-Column Compact Grid matching the screenshot design */
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-x-4 gap-y-6">
              {filteredAndSortedClips.map((clip) => {
                const thumb = getThumbnailUrl(clip.relativeThumbnailPath);
                const duration = Math.max(0, clip.endTime - clip.startTime);
                const isSelected = selectedClipIds.includes(clip.id);
                const scoreValue =
                  clip.longVideo?.viralityScore ??
                  clip.gaming?.viralityScore ??
                  clip.score;
                const scoreColorClass =
                  scoreValue >= 90
                    ? 'text-[#84CC16]'
                    : scoreValue >= 75
                      ? 'text-emerald-400'
                      : scoreValue >= 55
                        ? 'text-amber-400'
                        : 'text-zinc-300';

                return (
                  <article
                    key={clip.id}
                    className="group/card flex flex-col min-w-0"
                  >
                    {/* Thumbnail Frame */}
                    <div
                      onClick={() => {
                        if (selectMode) {
                          if (clip.renderStatus === 'ready') {
                            onToggleSelectClip(clip.id);
                          }
                        } else if (clip.renderStatus === 'ready') {
                          onPreviewClip(clip);
                        } else {
                          onOpenEditor(clip.id);
                        }
                      }}
                      className={`relative aspect-[3/4] w-full overflow-hidden rounded-xl bg-[#16161A] border transition-all cursor-pointer ${
                        isSelected
                          ? 'border-white ring-1 ring-white/50'
                          : 'border-zinc-800/80 group-hover/card:border-zinc-600'
                      }`}
                    >
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={clip.title}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center">
                          <Scissors className="h-6 w-6 text-zinc-700" />
                        </div>
                      )}

                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/80 via-black/25 to-transparent" />

                      {/* Selection Checkbox */}
                      {clip.renderStatus === 'ready' && (
                        <label
                          onClick={(e) => e.stopPropagation()}
                          className={`absolute top-2.5 left-2.5 z-10 flex h-5 w-5 cursor-pointer items-center justify-center rounded border transition-opacity ${
                            isSelected
                              ? 'border-white bg-white text-zinc-950 opacity-100'
                              : selectMode
                                ? 'border-white/50 bg-black/70 text-white opacity-100 hover:border-white'
                                : 'border-white/40 bg-black/70 text-white opacity-0 group-hover/card:opacity-100 hover:border-white'
                          }`}
                          title="Selecionar corte"
                        >
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => onToggleSelectClip(clip.id)}
                            aria-label={`Selecionar ${clip.title}`}
                            className="sr-only"
                          />
                          {isSelected && <Check className="h-3.5 w-3.5 stroke-[2.5]" />}
                        </label>
                      )}

                      {/* Hover Play Trigger */}
                      {clip.renderStatus === 'ready' && !selectMode && (
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 group-hover/card:opacity-100 transition-opacity">
                          <span className="flex h-10 w-10 items-center justify-center rounded-full border border-white/25 bg-black/70 text-white backdrop-blur-sm">
                            <Play className="h-4 w-4 ml-0.5" />
                          </span>
                        </div>
                      )}

                      {/* Bottom-left Aspect/Framing Icon */}
                      <span
                        title={`${clip.aspectRatio} · ${framingLabels[clip.framingMode]}`}
                        className="absolute bottom-2 left-2.5 flex h-5 w-5 items-center justify-center rounded text-zinc-200/85"
                      >
                        <Box className="h-3.5 w-3.5" />
                      </span>

                      {/* Bottom-right Timecode Badge (00:00 MM:SS) */}
                      <span
                        title={`Trecho original: ${formatTimecode(clip.startTime)} – ${formatTimecode(clip.endTime)}`}
                        className="absolute bottom-2 right-2 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[11px] leading-none tabular-nums"
                      >
                        <span className="text-zinc-100">00:00</span>{' '}
                        <span className="text-zinc-400">
                          {formatTimecode(duration)}
                        </span>
                      </span>
                    </div>

                    {/* Score + Action Icons Row */}
                    <div className="mt-2.5 flex items-center justify-between gap-2 px-0.5">
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`text-lg font-bold leading-none tabular-nums ${scoreColorClass}`}
                          title={`Pontuação estimada: ${scoreValue}/100`}
                        >
                          {scoreValue}
                        </span>

                        <div className="flex items-center gap-1 text-zinc-400">
                          {clip.renderStatus === 'ready' && (
                            <button
                              type="button"
                              onClick={() => onPreviewClip(clip)}
                              aria-label={`Visualizar ${clip.title}`}
                              title="Pré-visualizar corte"
                              className="rounded p-1 hover:bg-zinc-800 hover:text-zinc-100 transition-colors cursor-pointer"
                            >
                              <Play className="h-3.5 w-3.5" />
                            </button>
                          )}

                          {clip.renderStatus === 'ready' && (
                            <a
                              href={`/api/v1/clips/${clip.id}/download`}
                              onClick={(e) => {
                                e.preventDefault();
                                void downloadFileFromApi(
                                  `/api/v1/clips/${clip.id}/download`,
                                  `${clip.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || clip.id}.mp4`
                                );
                              }}
                              aria-label={`Baixar ${clip.title}`}
                              title="Baixar MP4"
                              className="rounded p-1 hover:bg-zinc-800 hover:text-zinc-100 transition-colors"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </a>
                          )}

                          <button
                            type="button"
                            onClick={() => onOpenEditor(clip.id)}
                            aria-label={`Editar ${clip.title}`}
                            title="Editar corte"
                            className="rounded p-1 hover:bg-zinc-800 hover:text-zinc-100 transition-colors cursor-pointer"
                          >
                            <Scissors className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => onDeleteClip(clip.id)}
                        aria-label={`Excluir ${clip.title}`}
                        title="Excluir corte"
                        className="rounded p-1 text-zinc-500 opacity-0 group-hover/card:opacity-100 focus:opacity-100 hover:bg-red-950/50 hover:text-red-400 transition-all cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {/* 2-Line Clamped Title */}
                    <button
                      type="button"
                      onClick={() => onOpenEditor(clip.id)}
                      className="mt-1.5 px-0.5 text-left text-[13px] font-medium leading-snug text-zinc-100 hover:text-white line-clamp-2 transition-colors cursor-pointer"
                      title={clip.title}
                    >
                      {clip.title}
                    </button>
                  </article>
                );
              })}
            </div>
          ) : (
            /* High-Density List View */
            <div className="overflow-hidden rounded-xl border border-zinc-800/80 bg-[#111114] divide-y divide-zinc-800/80">
              {filteredAndSortedClips.map((clip) => {
                const thumb = getThumbnailUrl(clip.relativeThumbnailPath);
                const duration = Math.max(0, clip.endTime - clip.startTime);
                const isSelected = selectedClipIds.includes(clip.id);
                const scoreValue =
                  clip.longVideo?.viralityScore ??
                  clip.gaming?.viralityScore ??
                  clip.score;
                const categoryLabel = clip.gaming
                  ? gamingCategories.find((c) => c.id === clip.gaming?.category)
                      ?.label ?? clip.gaming.category
                  : clip.longVideo
                    ? longVideoCategories.find(
                        (c) => c.id === clip.longVideo?.category
                      )?.label ?? clip.longVideo.category
                    : null;

                return (
                  <div
                    key={clip.id}
                    className={`flex items-center justify-between gap-4 px-4 py-3 transition-colors hover:bg-zinc-900/50 ${
                      isSelected ? 'bg-zinc-900/80' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3.5 min-w-0 flex-1">
                      {clip.renderStatus === 'ready' && (
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => onToggleSelectClip(clip.id)}
                          aria-label={`Selecionar ${clip.title}`}
                          className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 accent-white shrink-0 cursor-pointer"
                        />
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          clip.renderStatus === 'ready'
                            ? onPreviewClip(clip)
                            : onOpenEditor(clip.id)
                        }
                        className="relative h-14 w-11 shrink-0 overflow-hidden rounded-lg border border-zinc-800 bg-[#16161A] cursor-pointer"
                      >
                        {thumb ? (
                          <img
                            src={thumb}
                            alt={clip.title}
                            className="h-full w-full object-contain"
                          />
                        ) : (
                          <Scissors className="m-auto h-4 w-4 text-zinc-600" />
                        )}
                      </button>

                      <div className="min-w-0 flex-1 space-y-0.5">
                        <button
                          type="button"
                          onClick={() => onOpenEditor(clip.id)}
                          className="block max-w-full truncate text-left text-sm font-medium text-zinc-100 hover:text-white cursor-pointer"
                        >
                          {clip.title}
                        </button>
                        <p className="truncate text-xs text-zinc-400">
                          {clip.reason}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-zinc-500 tabular-nums">
                          <span>
                            {formatTimecode(clip.startTime)} –{' '}
                            {formatTimecode(clip.endTime)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{formatTimecode(duration)}</span>
                          <span aria-hidden="true">·</span>
                          <span>{clip.aspectRatio}</span>
                          {categoryLabel && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-sans text-zinc-400">
                                {categoryLabel}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className={`w-8 text-right text-base font-bold tabular-nums ${
                          scoreValue >= 90
                            ? 'text-[#84CC16]'
                            : scoreValue >= 75
                              ? 'text-emerald-400'
                              : 'text-amber-400'
                        }`}
                      >
                        {scoreValue}
                      </span>

                      <div className="flex items-center gap-1">
                        {clip.renderStatus === 'ready' && (
                          <button
                            type="button"
                            onClick={() => onPreviewClip(clip)}
                            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 transition-colors cursor-pointer"
                            title="Pré-visualizar"
                          >
                            <Play className="h-4 w-4" />
                          </button>
                        )}
                        {clip.renderStatus === 'ready' && (
                          <a
                            href={`/api/v1/clips/${clip.id}/download`}
                            onClick={(e) => {
                              e.preventDefault();
                              void downloadFileFromApi(
                                `/api/v1/clips/${clip.id}/download`,
                                `${clip.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || clip.id}.mp4`
                              );
                            }}
                            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 transition-colors"
                            title="Baixar MP4"
                          >
                            <Download className="h-4 w-4" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenEditor(clip.id)}
                          className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 transition-colors cursor-pointer"
                          title="Editar corte"
                        >
                          <Scissors className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteClip(clip.id)}
                          className="rounded-lg p-1.5 text-zinc-500 hover:bg-red-950/50 hover:text-red-400 transition-colors cursor-pointer"
                          title="Excluir corte"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : (
        /* Transcript Tab inside Project View */
        <div className="rounded-xl border border-zinc-800 bg-[#111114] p-5 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={transcriptSearch}
                onChange={(e) => onChangeTranscriptSearch(e.target.value)}
                placeholder="Filtrar falas na transcrição..."
                className="w-full rounded-lg border border-zinc-800 bg-[#09090B] py-2 pl-9 pr-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <button
              type="button"
              disabled={savingTranscript}
              onClick={onSaveTranscript}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {transcriptSaved ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  Transcrição Salva
                </>
              ) : (
                <>
                  <Save className="h-3.5 w-3.5" />
                  {savingTranscript ? 'Salvando...' : 'Salvar Correções'}
                </>
              )}
            </button>
          </div>

          <div className="divide-y divide-zinc-800/80 max-h-[540px] overflow-y-auto pr-1">
            {filteredSegments.map((seg) => (
              <div
                key={seg.id}
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:gap-4"
              >
                <button
                  type="button"
                  onClick={() => onSeekOriginalInModal(seg.start)}
                  className="font-mono text-xs text-indigo-400 hover:text-indigo-300 tabular-nums shrink-0 pt-2 text-left cursor-pointer"
                  title="Assistir este momento no vídeo original"
                >
                  {formatTimecode(seg.start)} – {formatTimecode(seg.end)}
                </button>
                <input
                  type="text"
                  value={seg.text}
                  onChange={(e) => onUpdateSegmentText(seg.id, e.target.value)}
                  className="flex-1 rounded-lg border border-transparent bg-transparent px-2.5 py-1.5 text-sm text-zinc-200 hover:border-zinc-800 focus:border-indigo-500 focus:bg-[#09090B] focus:outline-none"
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
