import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpDown,
  CheckCircle2,
  Clock,
  Film,
  FolderOpen,
  LayoutGrid,
  List,
  Loader2,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { formatTimecode, getThumbnailUrl } from '../../lib/api';
import type { EnrichedProject } from '../../types/studio';

interface ProjectsViewProps {
  projects: EnrichedProject[];
  loading: boolean;
  onOpenProject: (projectId: string) => void;
  onNewProject: () => void;
  onDeleteProject: (projectId: string) => Promise<void>;
}

type StatusFilter = 'all' | 'completed' | 'processing' | 'pending';
type SortOrder = 'recent' | 'clips' | 'name';
type LayoutMode = 'grid' | 'list';

function getProjectStatusLabel(project: EnrichedProject): {
  label: string;
  tone: 'neutral' | 'active' | 'success' | 'error';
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
  return { label: `Processando (${job.progress}%)`, tone: 'active' };
}

function formatShortDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

export function ProjectsView({
  projects,
  loading,
  onOpenProject,
  onNewProject,
  onDeleteProject,
}: ProjectsViewProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [sortOrder, setSortOrder] = useState<SortOrder>('recent');
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('grid');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = projects.filter((p) => {
      if (
        q &&
        !p.name.toLowerCase().includes(q) &&
        !p.description.toLowerCase().includes(q)
      ) {
        return false;
      }
      if (filter === 'completed') {
        return p.latestJob?.status === 'completed';
      }
      if (filter === 'processing') {
        return Boolean(
          p.latestJob &&
            !['completed', 'failed', 'cancelled'].includes(p.latestJob.status)
        );
      }
      if (filter === 'pending') {
        return !p.media || !p.latestJob;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortOrder === 'name') {
        return a.name.localeCompare(b.name, 'pt-BR');
      }
      if (sortOrder === 'clips') {
        return b.clipsCount - a.clipsCount;
      }
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
  }, [projects, search, filter, sortOrder]);

  const handleDelete = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setDeletingId(id);
    try {
      await onDeleteProject(id);
    } finally {
      setDeletingId(null);
    }
  };

  const resetFilters = () => {
    setSearch('');
    setFilter('all');
  };

  return (
    <div className="mx-auto max-w-6xl px-6 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-100">
            Projetos
          </h1>
          <p className="mt-1 text-sm text-zinc-400 tabular-nums">
            {projects.length}{' '}
            {projects.length === 1 ? 'projeto cadastrado' : 'projetos cadastrados'}{' '}
            no seu estúdio.
          </p>
        </div>

        <button
          type="button"
          onClick={onNewProject}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          Novo Projeto
        </button>
      </div>

      {/* Controls Bar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center flex-1">
          <div className="relative flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nome ou descrição..."
              className="w-full rounded-lg border border-zinc-800 bg-[#111114] py-2 pl-9 pr-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-[#111114] p-1 self-start overflow-x-auto max-w-full">
            {(
              [
                { id: 'all', label: 'Todos' },
                { id: 'completed', label: 'Concluídos' },
                { id: 'processing', label: 'Em processamento' },
                { id: 'pending', label: 'Aguardando' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === item.id
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 self-start lg:self-auto">
          <label className="relative flex items-center">
            <ArrowUpDown className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-zinc-500" />
            <select
              aria-label="Ordenar projetos"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as SortOrder)}
              className="rounded-lg border border-zinc-800 bg-[#111114] py-2 pl-8 pr-3 text-xs font-medium text-zinc-200 focus:border-indigo-500 focus:outline-none cursor-pointer"
            >
              <option value="recent">Mais recentes</option>
              <option value="clips">Mais cortes</option>
              <option value="name">Nome (A–Z)</option>
            </select>
          </label>

          <div className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-[#111114] p-1">
            <button
              type="button"
              onClick={() => setLayoutMode('grid')}
              aria-label="Visualização em grade"
              className={`rounded-md p-1.5 transition-colors cursor-pointer ${
                layoutMode === 'grid'
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('list')}
              aria-label="Visualização em lista"
              className={`rounded-md p-1.5 transition-colors cursor-pointer ${
                layoutMode === 'list'
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <List className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((idx) => (
            <div
              key={idx}
              className="h-64 rounded-xl border border-zinc-800 bg-[#111114] animate-pulse"
            />
          ))}
        </div>
      ) : filteredAndSorted.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-zinc-800 bg-[#111114]/60 px-6 py-16 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-zinc-400">
            <Film className="h-5 w-5" />
          </div>
          <h3 className="mt-4 text-base font-medium text-zinc-100">
            {projects.length === 0
              ? 'Nenhum projeto criado ainda'
              : 'Nenhum projeto encontrado'}
          </h3>
          <p className="mt-1 max-w-sm text-sm text-zinc-400">
            {projects.length === 0
              ? 'Crie seu primeiro projeto para enviar um vídeo longo e gerar cortes verticais.'
              : 'Nenhum projeto corresponde aos filtros atuais.'}
          </p>
          {projects.length === 0 ? (
            <button
              type="button"
              onClick={onNewProject}
              className="mt-5 inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Criar Primeiro Projeto
            </button>
          ) : (
            <button
              type="button"
              onClick={resetFilters}
              className="mt-5 inline-flex items-center gap-2 rounded-lg border border-zinc-800 px-4 py-2 text-sm font-medium text-zinc-200 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Limpar filtros
            </button>
          )}
        </div>
      ) : layoutMode === 'grid' ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredAndSorted.map((project) => {
            const thumb = getThumbnailUrl(project.media?.thumbnailRelativePath);
            const status = getProjectStatusLabel(project);
            const createdLabel = formatShortDate(project.createdAt);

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
                className="group flex flex-col overflow-hidden rounded-xl border border-zinc-800 bg-[#111114] hover:border-zinc-700 hover:bg-[#141418] transition-colors cursor-pointer"
              >
                <div className="relative aspect-video w-full overflow-hidden bg-zinc-950 border-b border-zinc-800/80 flex items-center justify-center">
                  {thumb ? (
                    <img
                      src={thumb}
                      alt={project.name}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-2 text-zinc-600">
                      <Film className="h-7 w-7" />
                      <span className="text-xs">Sem mídia</span>
                    </div>
                  )}

                  {project.media && (
                    <span className="absolute bottom-2 right-2 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[11px] font-medium text-zinc-100 tabular-nums">
                      {formatTimecode(project.media.durationSec)}
                    </span>
                  )}
                </div>

                <div className="flex flex-1 flex-col justify-between p-4 space-y-4">
                  <div className="space-y-1.5 min-w-0">
                    <h3 className="truncate text-sm font-semibold text-zinc-100">
                      {project.name}
                    </h3>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-400 tabular-nums">
                      <span>{project.language}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {project.clipsCount}{' '}
                        {project.clipsCount === 1 ? 'corte' : 'cortes'}
                      </span>
                      {project.media && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">
                            {project.media.width}×{project.media.height}
                          </span>
                        </>
                      )}
                      {createdLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{createdLabel}</span>
                        </>
                      )}
                    </div>
                    {project.description && (
                      <p className="truncate text-xs text-zinc-500 pt-0.5">
                        {project.description}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-3 border-t border-zinc-800/80 pt-3">
                    <div className="flex items-center gap-1.5 text-xs font-medium min-w-0">
                      {status.tone === 'success' && (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                      )}
                      {status.tone === 'error' && (
                        <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-500" />
                      )}
                      {status.tone === 'active' && (
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-indigo-400" />
                      )}
                      {status.tone === 'neutral' && (
                        <Clock className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                      )}
                      <span
                        className={`truncate ${
                          status.tone === 'success'
                            ? 'text-emerald-400'
                            : status.tone === 'error'
                              ? 'text-red-400'
                              : status.tone === 'active'
                                ? 'text-indigo-400'
                                : 'text-zinc-400'
                        }`}
                      >
                        {status.label}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenProject(project.id);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                        Abrir
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === project.id}
                        onClick={(e) => handleDelete(e, project.id)}
                        aria-label={`Excluir projeto ${project.name}`}
                        className="rounded-lg p-1.5 text-zinc-500 hover:bg-red-950/50 hover:text-red-400 disabled:opacity-50 transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="divide-y divide-zinc-800/80 overflow-hidden rounded-xl border border-zinc-800 bg-[#111114]">
          {filteredAndSorted.map((project) => {
            const thumb = getThumbnailUrl(project.media?.thumbnailRelativePath);
            const status = getProjectStatusLabel(project);
            const createdLabel = formatShortDate(project.createdAt);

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
                className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between hover:bg-zinc-900/60 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div className="relative h-16 w-28 shrink-0 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950 flex items-center justify-center">
                    {thumb ? (
                      <img
                        src={thumb}
                        alt={project.name}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <Film className="h-5 w-5 text-zinc-600" />
                    )}
                  </div>

                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold text-zinc-100">
                      {project.name}
                    </h3>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-400 tabular-nums">
                      <span>{project.language}</span>
                      {project.media && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">
                            {formatTimecode(project.media.durationSec)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">
                            {project.media.width}×{project.media.height}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>
                        {project.clipsCount}{' '}
                        {project.clipsCount === 1 ? 'corte' : 'cortes'}
                      </span>
                      {createdLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{createdLabel}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-5 shrink-0">
                  <div className="flex items-center gap-1.5 text-xs font-medium">
                    {status.tone === 'success' && (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                    )}
                    {status.tone === 'error' && (
                      <AlertCircle className="h-3.5 w-3.5 text-red-500" />
                    )}
                    {status.tone === 'active' && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
                    )}
                    {status.tone === 'neutral' && (
                      <Clock className="h-3.5 w-3.5 text-zinc-500" />
                    )}
                    <span
                      className={
                        status.tone === 'success'
                          ? 'text-emerald-400'
                          : status.tone === 'error'
                            ? 'text-red-400'
                            : status.tone === 'active'
                              ? 'text-indigo-400'
                              : 'text-zinc-400'
                      }
                    >
                      {status.label}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenProject(project.id);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      Abrir
                    </button>
                    <button
                      type="button"
                      disabled={deletingId === project.id}
                      onClick={(e) => handleDelete(e, project.id)}
                      aria-label={`Excluir projeto ${project.name}`}
                      className="rounded-lg p-1.5 text-zinc-500 hover:bg-red-950/50 hover:text-red-400 disabled:opacity-50 transition-colors cursor-pointer"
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
    </div>
  );
}
