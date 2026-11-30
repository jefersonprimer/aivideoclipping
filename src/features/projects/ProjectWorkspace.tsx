import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Download,
  Loader2,
  Play,
  RefreshCw,
  Save,
  Scissors,
  Search,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import { VideoSourceDropzone } from '../../components/VideoSourceDropzone';
import {
  api,
  formatBytes,
  formatTimecode,
  getThumbnailUrl,
} from '../../lib/api';
import {
  SUBTITLE_PRESETS,
  type AppSettings,
  type AspectRatio,
  type Clip,
  type FramingMode,
  type MediaFile,
  type ProcessingJob,
  type Project,
  type SubtitlePresetId,
  type Transcript,
  type TranscriptSegment,
} from '../../types/studio';

interface ProjectWorkspaceProps {
  projectId: string;
  settings: AppSettings;
  onBack: () => void;
  onOpenEditor: (clipId: string) => void;
  onProjectsChanged: () => void;
}

const JOB_PHASE_LABELS: Record<string, string> = {
  pending: 'Na fila',
  validating: 'Validando mídia',
  transcribing: 'Transcrevendo áudio',
  analyzing: 'Selecionando momentos',
  generating: 'Preparando cortes',
  rendering: 'Renderizando vídeos',
  completed: 'Concluído',
  failed: 'Falhou',
  cancelled: 'Cancelado',
};

export function ProjectWorkspace({
  projectId,
  settings,
  onBack,
  onOpenEditor,
  onProjectsChanged,
}: ProjectWorkspaceProps) {
  const [project, setProject] = useState<Project | null>(null);
  const [media, setMedia] = useState<MediaFile | null>(null);
  const [transcript, setTranscript] = useState<Transcript | null>(null);
  const [clips, setClips] = useState<Clip[]>([]);
  const [activeJob, setActiveJob] = useState<ProcessingJob | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Upload & URL import states
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [importingUrl, setImportingUrl] = useState(false);
  const [creatingDemo, setCreatingDemo] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Processing options
  const [targetClips, setTargetClips] = useState(3);
  const [minDurationSec, setMinDurationSec] = useState(15);
  const [maxDurationSec, setMaxDurationSec] = useState(60);
  const [sourceStartTime, setSourceStartTime] = useState(0);
  const [sourceEndTime, setSourceEndTime] = useState(0);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>(
    settings.defaultFramingMode === 'split_screen' || settings.defaultFramingMode === 'smart_layout'
      ? '9:16'
      : settings.defaultAspectRatio
  );
  const [framingMode, setFramingMode] = useState<FramingMode>(
    settings.defaultFramingMode
  );
  const [presetId, setPresetId] = useState<SubtitlePresetId>(
    settings.defaultSubtitleStyle.presetId
  );

  // Workspace sub-tab
  const [activeTab, setActiveTab] = useState<'clips' | 'transcript'>('clips');
  const [transcriptSearch, setTranscriptSearch] = useState('');
  const [editableSegments, setEditableSegments] = useState<TranscriptSegment[]>([]);
  const [savingTranscript, setSavingTranscript] = useState(false);
  const [transcriptSaved, setTranscriptSaved] = useState(false);

  // Preview clip modal
  const [previewClip, setPreviewClip] = useState<Clip | null>(null);
  const originalVideoRef = useRef<HTMLVideoElement | null>(null);

  const loadProject = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.projects.get(projectId);
      setProject(data.project);
      setMedia(data.media);
      setTranscript(data.transcript);
      setEditableSegments(data.transcript?.segments ?? []);
      setClips(data.clips);
      setActiveJob(data.jobs[0] ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar projeto.');
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void loadProject();
  }, [loadProject]);

  useEffect(() => {
    if (!media) return;
    setSourceStartTime(0);
    setSourceEndTime(media.durationSec);
  }, [media?.id, media?.durationSec]);

  // Subscribe to SSE if active job is running
  useEffect(() => {
    if (
      !activeJob ||
      ['completed', 'failed', 'cancelled'].includes(activeJob.status)
    ) {
      return;
    }

    const unsubscribe = api.jobs.subscribe(
      activeJob.id,
      (updated) => {
        setActiveJob(updated);
        if (updated.status === 'completed') {
          void loadProject();
          onProjectsChanged();
        }
      },
      () => {
        // Fallback refresh on SSE close
        void loadProject();
      }
    );

    return unsubscribe;
  }, [activeJob?.id, activeJob?.status, loadProject, onProjectsChanged]);

  const handleFileUpload = async (file: File) => {
    setUploading(true);
    setUploadProgress(0);
    setError(null);
    try {
      const { media: uploaded } = await api.projects.uploadVideo(
        projectId,
        file,
        setUploadProgress
      );
      setMedia(uploaded);
      setClips([]);
      setTranscript(null);
      setEditableSegments([]);
      setActiveJob(null);
      onProjectsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar vídeo.');
    } finally {
      setUploading(false);
    }
  };

  const handleImportUrl = async (url: string) => {
    setImportingUrl(true);
    setError(null);
    try {
      const { media: imported } = await api.projects.importUrl(projectId, url);
      setMedia(imported);
      setClips([]);
      setTranscript(null);
      setEditableSegments([]);
      setActiveJob(null);
      onProjectsChanged();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao importar vídeo pelo link.'
      );
    } finally {
      setImportingUrl(false);
    }
  };

  const handleCreateDemoVideo = async () => {
    setCreatingDemo(true);
    setError(null);
    try {
      const { media: demoMedia } = await api.projects.createDemoVideo(projectId);
      setMedia(demoMedia);
      setClips([]);
      setTranscript(null);
      setEditableSegments([]);
      setActiveJob(null);
      onProjectsChanged();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível gerar o vídeo de demonstração.'
      );
    } finally {
      setCreatingDemo(false);
    }
  };

  const handleStartProcessing = async () => {
    setError(null);
    const preset =
      SUBTITLE_PRESETS.find((p) => p.id === presetId) ?? SUBTITLE_PRESETS[0];
    try {
      const { job } = await api.projects.process(projectId, {
        targetClips,
        minDurationSec,
        maxDurationSec,
        sourceStartTime,
        sourceEndTime,
        aspectRatio: framingMode === 'split_screen' || framingMode === 'smart_layout' ? '9:16' : aspectRatio,
        framingMode,
        subtitleStyle: preset.style,
      });
      setActiveJob(job);
      onProjectsChanged();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Falha ao iniciar processamento.'
      );
    }
  };

  const handleCancelJob = async () => {
    if (!activeJob) return;
    try {
      const { job } = await api.jobs.cancel(activeJob.id);
      setActiveJob(job);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao cancelar tarefa.');
    }
  };

  const handleDeleteClip = async (clipId: string) => {
    try {
      await api.clips.delete(clipId);
      setClips((prev) => prev.filter((c) => c.id !== clipId));
      onProjectsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao excluir corte.');
    }
  };

  const handleSaveTranscript = async () => {
    setSavingTranscript(true);
    setTranscriptSaved(false);
    try {
      const { transcript: updated } = await api.projects.updateTranscript(
        projectId,
        editableSegments
      );
      setTranscript(updated);
      setEditableSegments(updated.segments);
      setTranscriptSaved(true);
      setTimeout(() => setTranscriptSaved(false), 2500);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao salvar transcrição.'
      );
    } finally {
      setSavingTranscript(false);
    }
  };

  const handleSeekOriginal = (seconds: number) => {
    if (originalVideoRef.current) {
      originalVideoRef.current.currentTime = seconds;
      void originalVideoRef.current.play().catch(() => undefined);
    }
  };

  const filteredSegments = useMemo(() => {
    const q = transcriptSearch.trim().toLowerCase();
    if (!q) return editableSegments;
    return editableSegments.filter((s) => s.text.toLowerCase().includes(q));
  }, [editableSegments, transcriptSearch]);

  const isJobRunning =
    activeJob !== null &&
    !['completed', 'failed', 'cancelled'].includes(activeJob.status);

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-6 py-10 space-y-6">
        <div className="h-8 w-56 rounded-lg bg-zinc-900 animate-pulse" />
        <div className="h-72 rounded-xl border border-zinc-800 bg-[#111114] animate-pulse" />
      </div>
    );
  }

  if (!project) {
    return (
      <div className="mx-auto max-w-6xl px-6 py-12 text-center">
        <p className="text-sm text-red-400">
          {error || 'Projeto não encontrado.'}
        </p>
        <button
          type="button"
          onClick={onBack}
          className="mt-4 rounded-lg border border-zinc-800 px-4 py-2 text-sm text-zinc-200 hover:bg-zinc-900"
        >
          Voltar para Projetos
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-6 py-8 space-y-8">
      {/* Top project header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="mt-0.5 rounded-lg border border-zinc-800 p-2 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100 transition-colors shrink-0"
            aria-label="Voltar para dashboard"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-semibold tracking-tight text-zinc-100">
              {project.name}
            </h1>
            <p className="mt-1 text-sm text-zinc-400">
              {project.description || `Idioma configurado: ${project.language}`}
            </p>
          </div>
        </div>

        {media && (
          <div className="flex items-center gap-3 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept="video/mp4,video/quicktime,video/webm,video/x-matroska,.mp4,.mov,.webm,.mkv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFileUpload(file);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              disabled={uploading || isJobRunning}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg border border-zinc-800 px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-900 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Substituir vídeo
            </button>
          </div>
        )}
      </div>

      {error && (
        <div
          className="flex items-center justify-between gap-3 rounded-xl border border-red-900/60 bg-red-950/30 px-4 py-3 text-sm text-red-300"
          role="alert"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-red-400 hover:text-red-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Stage 1: Link or Upload Zone if no media yet */}
      {!media ? (
        <VideoSourceDropzone
          uploading={uploading}
          uploadProgress={uploadProgress}
          importingUrl={importingUrl}
          creatingDemo={creatingDemo}
          onSelectFile={(file) => void handleFileUpload(file)}
          onImportUrl={(url) => void handleImportUrl(url)}
          onCreateDemo={() => void handleCreateDemoVideo()}
        />
      ) : (
        /* Stage 2: Video Preview + Pipeline Controls / SSE Progress */
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
          {/* Left: Original Video Player & FFprobe metadata */}
          <div className="lg:col-span-7 flex flex-col rounded-xl border border-zinc-800 bg-[#111114] overflow-hidden">
            <div className="relative aspect-video bg-black flex items-center justify-center">
              <video
                ref={originalVideoRef}
                src={`/api/v1/media/${media.id}/stream`}
                controls
                className="h-full w-full object-contain"
              />
            </div>

            <div className="p-4 border-t border-zinc-800/80 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-zinc-100">
                  {media.originalFilename}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-400 font-mono tabular-nums">
                  <span>{formatTimecode(media.durationSec)}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {media.width}×{media.height}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{media.fps} fps</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {media.videoCodec}/{media.audioCodec}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{formatBytes(media.sizeBytes)}</span>
                </div>
                {!media.hasAudio && (
                  <p className="mt-2.5 text-xs text-amber-400">
                    Este arquivo não possui faixa de áudio (áudio: none). Sem áudio, a transcrição e legendas automáticas ficam desativadas e serão gerados cortes visuais — ou clique em “Substituir vídeo” para enviar um MP4 com áudio.
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Right: Pipeline Configuration OR Live SSE Progress */}
          <div className="lg:col-span-5 flex flex-col justify-between rounded-xl border border-zinc-800 bg-[#111114] p-5">
            {isJobRunning || activeJob?.status === 'failed' ? (
              <div className="flex flex-1 flex-col justify-between space-y-5">
                <div>
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-semibold text-zinc-100">
                      Processamento com IA
                    </h2>
                    <span className="font-mono text-sm font-medium text-indigo-400 tabular-nums">
                      {activeJob.progress}%
                    </span>
                  </div>

                  <p className="mt-2 text-sm text-zinc-300">
                    {activeJob.message}
                  </p>

                  <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                    <div
                      className={`h-full transition-all duration-300 ${
                        activeJob.status === 'failed'
                          ? 'bg-red-500'
                          : 'bg-indigo-500'
                      }`}
                      style={{ width: `${activeJob.progress}%` }}
                    />
                  </div>

                  <div className="mt-6 space-y-2.5">
                    {(
                      [
                        'validating',
                        'transcribing',
                        'analyzing',
                        'generating',
                        'rendering',
                      ] as const
                    ).map((step, idx) => {
                      const order = [
                        'pending',
                        'validating',
                        'transcribing',
                        'analyzing',
                        'generating',
                        'rendering',
                        'completed',
                      ];
                      const currentIdx = order.indexOf(activeJob.status);
                      const stepIdx = idx + 1;
                      const isDone = currentIdx > stepIdx;
                      const isCurrent = currentIdx === stepIdx;

                      return (
                        <div
                          key={step}
                          className="flex items-center justify-between text-xs"
                        >
                          <div className="flex items-center gap-2.5">
                            {isDone ? (
                              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                            ) : isCurrent ? (
                              <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
                            ) : (
                              <span className="h-4 w-4 rounded-full border border-zinc-700 inline-block" />
                            )}
                            <span
                              className={
                                isDone
                                  ? 'text-zinc-200'
                                  : isCurrent
                                    ? 'font-medium text-indigo-300'
                                    : 'text-zinc-500'
                              }
                            >
                              {JOB_PHASE_LABELS[step]}
                            </span>
                          </div>
                          <span className="font-mono text-zinc-500 tabular-nums">
                            {isDone ? 'OK' : isCurrent ? 'Ativo' : '—'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {activeJob.status === 'failed' ? (
                  <div className="space-y-3 pt-4 border-t border-zinc-800">
                    <p className="text-xs text-red-400">{activeJob.error}</p>
                    <button
                      type="button"
                      onClick={handleStartProcessing}
                      className="w-full rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 transition-colors"
                    >
                      Tentar Novamente
                    </button>
                  </div>
                ) : (
                  <div className="pt-4 border-t border-zinc-800">
                    <button
                      type="button"
                      onClick={handleCancelJob}
                      className="w-full rounded-lg border border-zinc-800 px-4 py-2.5 text-sm font-medium text-zinc-300 hover:bg-zinc-900 transition-colors"
                    >
                      Cancelar Processamento
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-1 flex-col justify-between space-y-5">
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-semibold text-zinc-100">
                      Configurar Análise
                    </h2>
                    <Sliders className="h-4 w-4 text-zinc-500" />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                        Quantidade de cortes
                      </label>
                      <select
                        value={targetClips}
                        onChange={(e) => setTargetClips(Number(e.target.value))}
                        className="w-full rounded-lg border border-zinc-800 bg-[#09090B] px-3 py-2 text-sm text-zinc-100 focus:border-indigo-500 focus:outline-none"
                      >
                        {[1, 2, 3, 5, 8].map((n) => (
                          <option key={n} value={n}>
                            Até {n} {n === 1 ? 'corte' : 'cortes'}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                        Proporção final
                      </label>
                      <select
                        value={aspectRatio}
                        onChange={(e) =>
                          setAspectRatio(e.target.value as AspectRatio)
                        }
                        className="w-full rounded-lg border border-zinc-800 bg-[#09090B] px-3 py-2 text-sm text-zinc-100 focus:border-indigo-500 focus:outline-none"
                      >
                        <option value="9:16">9:16 Vertical</option>
                        <option value="1:1">1:1 Quadrado</option>
                        <option value="16:9">16:9 Horizontal</option>
                      </select>
                    </div>
                  </div>

                  <div className="space-y-2 rounded-lg border border-zinc-800 bg-[#09090B] p-3">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-medium text-zinc-300">Trecho do vídeo para analisar</label>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] text-zinc-500">
                          {formatTimecode(sourceStartTime)} – {formatTimecode(sourceEndTime)}
                        </span>
                        <button type="button" onClick={() => { setSourceStartTime(0); setSourceEndTime(media?.durationSec ?? 0); }}
                          className="text-[10px] text-indigo-300 hover:text-indigo-200">Vídeo inteiro</button>
                      </div>
                    </div>
                    <label className="flex items-center gap-2 text-[11px] text-zinc-400">
                      <span className="w-12 shrink-0">Início</span>
                      <input type="range" min={0} max={Math.max(1, media?.durationSec ?? 1)} step={1}
                        value={sourceStartTime} onChange={(event) => setSourceStartTime(Math.min(Number(event.target.value), Math.max(0, sourceEndTime - 2)))}
                        className="min-w-0 flex-1 accent-indigo-500" />
                      <input type="number" min={0} max={Math.max(0, sourceEndTime - 2)} step={1} value={Math.round(sourceStartTime)}
                        onChange={(event) => setSourceStartTime(Math.max(0, Math.min(Number(event.target.value) || 0, sourceEndTime - 2)))}
                        className="w-16 rounded border border-zinc-800 bg-zinc-950 px-1.5 py-1 font-mono text-right text-zinc-200" />
                    </label>
                    <label className="flex items-center gap-2 text-[11px] text-zinc-400">
                      <span className="w-12 shrink-0">Fim</span>
                      <input type="range" min={Math.min(sourceStartTime + 2, media?.durationSec ?? 2)} max={Math.max(2, media?.durationSec ?? 2)} step={1}
                        value={sourceEndTime} onChange={(event) => setSourceEndTime(Math.max(sourceStartTime + 2, Number(event.target.value)))}
                        className="min-w-0 flex-1 accent-indigo-500" />
                      <input type="number" min={sourceStartTime + 2} max={media?.durationSec ?? 2} step={1} value={Math.round(sourceEndTime)}
                        onChange={(event) => setSourceEndTime(Math.min(media?.durationSec ?? sourceEndTime, Math.max(sourceStartTime + 2, Number(event.target.value) || 0)))}
                        className="w-16 rounded border border-zinc-800 bg-zinc-950 px-1.5 py-1 font-mono text-right text-zinc-200" />
                    </label>
                    <p className="text-[10px] text-zinc-500">A transcrição e a busca de cortes ficam limitadas a esse intervalo. Informe os tempos em segundos.</p>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                        Duração mín. (s)
                      </label>
                      <input
                        type="number"
                        min={5}
                        max={60}
                        value={minDurationSec}
                        onChange={(e) =>
                          setMinDurationSec(Number(e.target.value))
                        }
                        className="w-full rounded-lg border border-zinc-800 bg-[#09090B] px-3 py-2 font-mono text-sm text-zinc-100 tabular-nums focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                        Duração máx. (s)
                      </label>
                      <input
                        type="number"
                        min={15}
                        max={180}
                        value={maxDurationSec}
                        onChange={(e) =>
                          setMaxDurationSec(Number(e.target.value))
                        }
                        className="w-full rounded-lg border border-zinc-800 bg-[#09090B] px-3 py-2 font-mono text-sm text-zinc-100 tabular-nums focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                      Enquadramento
                    </label>
                    <select
                      value={framingMode}
                      onChange={(e) => {
                        const mode = e.target.value as FramingMode;
                        setFramingMode(mode);
                        if (mode === 'split_screen' || mode === 'smart_layout') {
                          setAspectRatio('9:16');
                        }
                      }}
                      className="w-full rounded-lg border border-zinc-800 bg-[#09090B] px-3 py-2 text-sm text-zinc-100 focus:border-indigo-500 focus:outline-none"
                    >
                      <option value="center">Centralizado</option>
                      <option value="manual">Posição Manual</option>
                      <option value="split_screen">
                        Foco inteligente por fala (1 ou mais pessoas · 9:16)
                      </option>
                      <option value="smart_layout">Smart Layout · webcam + conteúdo (9:16)</option>
                    </select>
                    {framingMode === 'split_screen' && (
                      <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-500">
                        O render final alterna entre foco e tela empilhada. Para identificar as vozes, habilite a diarização Pyannote no worker.
                      </p>
                    )}
                    {framingMode === 'smart_layout' && (
                      <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-500">
                        Detecta trechos com fala e pouca atividade visual para ampliar a webcam. Ajuste a região e revise os cortes no editor.
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                      Modelo de legendas automáticas
                    </label>
                    <select
                      value={presetId}
                      onChange={(e) =>
                        setPresetId(e.target.value as SubtitlePresetId)
                      }
                      className="w-full rounded-lg border border-zinc-800 bg-[#09090B] px-3 py-2 text-sm text-zinc-100 focus:border-indigo-500 focus:outline-none"
                    >
                      {SUBTITLE_PRESETS.map((preset) => (
                        <option key={preset.id} value={preset.id}>
                          {preset.name} — {preset.description}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="pt-4 border-t border-zinc-800">
                  <button
                    type="button"
                    onClick={handleStartProcessing}
                    disabled={sourceEndTime - sourceStartTime < 2}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 transition-colors whitespace-nowrap shrink-0 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Scissors className="h-4 w-4" />
                    {clips.length > 0
                      ? 'Reprocessar Cortes com IA'
                      : 'Gerar Cortes com IA'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Stage 3: Results & Transcript */}
      {(clips.length > 0 || transcript) && (
        <div className="space-y-6 pt-2">
          <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
            <div className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-[#111114] p-1">
              <button
                type="button"
                onClick={() => setActiveTab('clips')}
                className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'clips'
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Cortes Gerados ({clips.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('transcript')}
                className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'transcript'
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Transcrição ({editableSegments.length})
              </button>
            </div>
          </div>

          {activeTab === 'clips' ? (
            clips.length === 0 ? (
              <div className="rounded-xl border border-zinc-800 bg-[#111114] p-10 text-center text-sm text-zinc-400">
                Nenhum corte gerado ainda. Clique em "Gerar Cortes com IA" acima.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                {clips.map((clip) => {
                  const thumb = getThumbnailUrl(clip.relativeThumbnailPath);
                  const duration = Math.max(0, clip.endTime - clip.startTime);

                  return (
                    <div
                      key={clip.id}
                      className="flex flex-col justify-between overflow-hidden rounded-xl border border-zinc-800 bg-[#111114]"
                    >
                      <div>
                        <div className="relative aspect-[9/16] max-h-72 w-full bg-zinc-950 overflow-hidden flex items-center justify-center">
                          {thumb ? (
                            <img
                              src={thumb}
                              alt={clip.title}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <Scissors className="h-6 w-6 text-zinc-700" />
                          )}

                          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-transparent" />

                          {clip.renderStatus === 'ready' && (
                            <button
                              type="button"
                              onClick={() => setPreviewClip(clip)}
                              aria-label={`Visualizar ${clip.title}`}
                              className="absolute inset-0 flex items-center justify-center group"
                            >
                              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/70 border border-white/20 text-white group-hover:scale-105 group-hover:bg-indigo-600 transition-all">
                                <Play className="h-5 w-5 ml-0.5" />
                              </span>
                            </button>
                          )}

                          <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between text-xs text-zinc-200 font-mono tabular-nums">
                            <span>
                              {formatTimecode(duration)} · {clip.aspectRatio}
                            </span>
                            <span>Score {clip.score}</span>
                          </div>
                        </div>

                        <div className="p-4">
                          <h3 className="text-sm font-semibold text-zinc-100 leading-snug">
                            {clip.title}
                          </h3>
                          <p className="mt-1.5 text-xs text-zinc-400 leading-relaxed line-clamp-3">
                            {clip.reason}
                          </p>
                          <p className="mt-2.5 text-xs font-mono text-zinc-500 tabular-nums">
                            {formatTimecode(clip.startTime)} —{' '}
                            {formatTimecode(clip.endTime)}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 border-t border-zinc-800/80 px-4 py-3">
                        <button
                          type="button"
                          onClick={() => onOpenEditor(clip.id)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-medium text-white hover:bg-indigo-500 transition-colors whitespace-nowrap shrink-0"
                        >
                          <Sliders className="h-3.5 w-3.5" />
                          Editar Corte
                        </button>

                        {clip.renderStatus === 'ready' && (
                          <a
                            href={`/api/v1/clips/${clip.id}/download`}
                            className="inline-flex items-center justify-center rounded-lg border border-zinc-800 p-2 text-zinc-300 hover:bg-zinc-800 hover:text-white transition-colors"
                            aria-label={`Baixar ${clip.title}`}
                            title="Baixar MP4"
                          >
                            <Download className="h-4 w-4" />
                          </a>
                        )}

                        <button
                          type="button"
                          onClick={() => handleDeleteClip(clip.id)}
                          className="inline-flex items-center justify-center rounded-lg border border-zinc-800 p-2 text-zinc-400 hover:bg-red-950/50 hover:text-red-400 transition-colors"
                          aria-label={`Excluir ${clip.title}`}
                          title="Excluir corte"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            /* Transcript Editor */
            <div className="rounded-xl border border-zinc-800 bg-[#111114] p-5 space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="relative flex-1 max-w-sm">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                  <input
                    type="text"
                    value={transcriptSearch}
                    onChange={(e) => setTranscriptSearch(e.target.value)}
                    placeholder="Filtrar falas na transcrição..."
                    className="w-full rounded-lg border border-zinc-800 bg-[#09090B] py-2 pl-9 pr-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <button
                  type="button"
                  disabled={savingTranscript}
                  onClick={handleSaveTranscript}
                  className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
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

              <div className="divide-y divide-zinc-800/80 max-h-[480px] overflow-y-auto pr-1">
                {filteredSegments.map((seg) => (
                  <div
                    key={seg.id}
                    className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:gap-4"
                  >
                    <button
                      type="button"
                      onClick={() => handleSeekOriginal(seg.start)}
                      className="font-mono text-xs text-indigo-400 hover:text-indigo-300 tabular-nums shrink-0 pt-2 text-left"
                      title="Ir para este momento no vídeo"
                    >
                      {formatTimecode(seg.start)} – {formatTimecode(seg.end)}
                    </button>
                    <input
                      type="text"
                      value={seg.text}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEditableSegments((prev) =>
                          prev.map((item) =>
                            item.id === seg.id ? { ...item, text: val } : item
                          )
                        );
                      }}
                      className="flex-1 rounded-lg border border-transparent bg-transparent px-2.5 py-1.5 text-sm text-zinc-200 hover:border-zinc-800 focus:border-indigo-500 focus:bg-[#09090B] focus:outline-none"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Quick Clip Video Preview Modal */}
      {previewClip && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-zinc-800 bg-[#111114] overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-800">
              <h3 className="truncate text-sm font-semibold text-zinc-100">
                {previewClip.title}
              </h3>
              <button
                type="button"
                onClick={() => setPreviewClip(null)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="bg-black flex items-center justify-center">
              <video
                src={`/api/v1/clips/${previewClip.id}/stream?t=${previewClip.renderedAt || ''}`}
                controls
                autoPlay
                className="max-h-[70vh] w-full object-contain"
              />
            </div>
            <div className="flex items-center justify-between gap-3 p-4 border-t border-zinc-800">
              <button
                type="button"
                onClick={() => {
                  const id = previewClip.id;
                  setPreviewClip(null);
                  onOpenEditor(id);
                }}
                className="flex-1 rounded-lg border border-zinc-800 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors"
              >
                Abrir no Editor
              </button>
              <a
                href={`/api/v1/clips/${previewClip.id}/download`}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-medium text-white hover:bg-indigo-500 transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                Exportar MP4
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
