import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Film,
  FolderOpen,
  Loader2,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { VideoSourceDropzone } from '../../components/VideoSourceDropzone';
import { formatTimecode, getThumbnailUrl } from '../../lib/api';
import type { EnrichedProject } from '../../types/studio';

interface DashboardViewProps {
  projects: EnrichedProject[];
  loading: boolean;
  onOpenProject: (projectId: string) => void;
  onNewProject: () => void;
  onDeleteProject: (projectId: string) => Promise<void>;
  onQuickImportFile: (file: File, onProgress: (pct: number) => void) => Promise<void>;
  onQuickImportUrl: (url: string) => Promise<void>;
  onQuickCreateDemo: () => Promise<void>;
}

type StatusFilter = 'all' | 'completed' | 'processing';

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

export function DashboardView({
  projects,
  loading,
  onOpenProject,
  onNewProject,
  onDeleteProject,
  onQuickImportFile,
  onQuickImportUrl,
  onQuickCreateDemo,
}: DashboardViewProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [quickUploading, setQuickUploading] = useState(false);
  const [quickProgress, setQuickProgress] = useState(0);
  const [quickImportingUrl, setQuickImportingUrl] = useState(false);
  const [quickCreatingDemo, setQuickCreatingDemo] = useState(false);
  const [quickError, setQuickError] = useState<string | null>(null);

  const stats = useMemo(() => {
    const totalProjects = projects.length;
    const processedVideos = projects.filter((p) => Boolean(p.media)).length;
    const generatedClips = projects.reduce((acc, p) => acc + p.clipsCount, 0);
    return { totalProjects, processedVideos, generatedClips };
  }, [projects]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects.filter((p) => {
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
        return (
          p.latestJob &&
          !['completed', 'failed', 'cancelled'].includes(p.latestJob.status)
        );
      }
      return true;
    });
  }, [projects, search, filter]);

  const handleDelete = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setDeletingId(id);
    try {
      await onDeleteProject(id);
    } finally {
      setDeletingId(null);
    }
  };

  const handleQuickFile = async (file: File) => {
    setQuickUploading(true);
    setQuickProgress(0);
    setQuickError(null);
    try {
      await onQuickImportFile(file, setQuickProgress);
    } catch (err) {
      setQuickError(err instanceof Error ? err.message : 'Erro ao enviar vídeo.');
    } finally {
      setQuickUploading(false);
    }
  };

  const handleQuickUrl = async (url: string) => {
    setQuickImportingUrl(true);
    setQuickError(null);
    try {
      await onQuickImportUrl(url);
    } catch (err) {
      setQuickError(
        err instanceof Error ? err.message : 'Erro ao importar vídeo pelo link.'
      );
    } finally {
      setQuickImportingUrl(false);
    }
  };

  const handleQuickDemo = async () => {
    setQuickCreatingDemo(true);
    setQuickError(null);
    try {
      await onQuickCreateDemo();
    } catch (err) {
      setQuickError(
        err instanceof Error
          ? err.message
          : 'Erro ao gerar vídeo de demonstração.'
      );
    } finally {
      setQuickCreatingDemo(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-6 py-8 space-y-8">
      {/* Header summary */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-100">
            Projetos de Cortes
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Cole um link ou envie um vídeo longo para gerar cortes com legendas automaticamente.
          </p>
        </div>
      </div>

      {/* Quick Start: Drop a video link or upload a file */}
      <VideoSourceDropzone
        compact
        uploading={quickUploading}
        uploadProgress={quickProgress}
        importingUrl={quickImportingUrl}
        creatingDemo={quickCreatingDemo}
        error={quickError}
        onSelectFile={(file) => void handleQuickFile(file)}
        onImportUrl={(url) => void handleQuickUrl(url)}
        onCreateDemo={() => void handleQuickDemo()}
      />

      {/* Metrics row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-zinc-800 bg-[#111114] p-5">
          <p className="text-xs font-medium text-zinc-400">Projetos ativos</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-100 tabular-nums">
            {stats.totalProjects}
          </p>
        </div>
        <div className="rounded-xl border border-zinc-800 bg-[#111114] p-5">
          <p className="text-xs font-medium text-zinc-400">Vídeos enviados</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-100 tabular-nums">
            {stats.processedVideos}
          </p>
        </div>
        <div className="rounded-xl border border-zinc-800 bg-[#111114] p-5">
          <p className="text-xs font-medium text-zinc-400">Cortes gerados</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-100 tabular-nums">
            {stats.generatedClips}
          </p>
        </div>
      </div>

      {/* Search & Filter bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar projeto..."
            className="w-full rounded-lg border border-zinc-800 bg-[#111114] py-2 pl-9 pr-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-[#111114] p-1 self-start">
          {(
            [
              { id: 'all', label: 'Todos' },
              { id: 'completed', label: 'Concluídos' },
              { id: 'processing', label: 'Em processamento' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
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

      {/* Content states */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((row) => (
            <div
              key={row}
              className="h-20 rounded-xl border border-zinc-800 bg-[#111114] animate-pulse"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-zinc-800 bg-[#111114]/60 px-6 py-16 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-zinc-400">
            <Film className="h-5 w-5" />
          </div>
          <h3 className="mt-4 text-base font-medium text-zinc-100">
            {projects.length === 0
              ? 'Nenhum projeto criado ainda'
              : 'Nenhum projeto corresponde ao filtro'}
          </h3>
          <p className="mt-1 max-w-sm text-sm text-zinc-400">
            {projects.length === 0
              ? 'Crie seu primeiro projeto para enviar um vídeo longo ou testar com nosso episódio de demonstração.'
              : 'Tente limpar a busca ou selecionar outra categoria acima.'}
          </p>
          {projects.length === 0 && (
            <button
              type="button"
              onClick={onNewProject}
              className="mt-5 inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              Criar Primeiro Projeto
            </button>
          )}
        </div>
      ) : (
        <div className="divide-y divide-zinc-800/80 overflow-hidden rounded-xl border border-zinc-800 bg-[#111114]">
          {filtered.map((project) => {
            const thumb = getThumbnailUrl(project.media?.thumbnailRelativePath);
            const status = getProjectStatusLabel(project);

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
                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      Abrir
                    </button>
                    <button
                      type="button"
                      disabled={deletingId === project.id}
                      onClick={(e) => handleDelete(e, project.id)}
                      aria-label={`Excluir projeto ${project.name}`}
                      className="rounded-lg p-1.5 text-zinc-500 hover:bg-red-950/50 hover:text-red-400 disabled:opacity-50 transition-colors"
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
