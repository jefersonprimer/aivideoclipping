import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Download,
  FileText,
  Film,
  Loader2,
  X,
} from 'lucide-react';
import type {
  AspectRatio,
  Clip,
  ClipExportCodec,
  ClipExportFormat,
  ClipExportFrameRate,
  ClipExportQuality,
  FramingMode,
  TalkingExportResolution,
} from '../../types/studio';

export interface ExportSidebarPayload {
  filename: string;
  resolution: TalkingExportResolution;
  fps: ClipExportFrameRate;
  format: ClipExportFormat;
  codec: ClipExportCodec;
  quality: ClipExportQuality;
  subtitleSource: 'auto' | 'original' | 'translated' | 'bilingual';
  audioMode: 'auto' | 'original' | 'dubbed';
}

interface ExportSidebarProps {
  clip: Clip;
  clipTitle: string;
  aspectRatio: AspectRatio;
  framingMode: FramingMode;
  clipDurationSec: number;
  hasTranslatedCaptions: boolean;
  translatedLanguageTag?: string;
  hasDubbedAudio: boolean;
  dubbedLanguageTag?: string;
  exporting: boolean;
  cancellingExport?: boolean;
  exportProgressPct: number;
  exportProgressMsg: string;
  exportSuccessMsg: string | null;
  exportCancelledMsg?: string | null;
  exportError: string | null;
  onClose: () => void;
  onStartExport: (payload: ExportSidebarPayload) => void;
  onCancelExport?: () => void;
  onDownloadSubtitles: (format: 'srt' | 'vtt') => void;
}

function getBaseDimensionsForAspect(
  aspectRatio: AspectRatio,
  framingMode: FramingMode
): { width: number; height: number } {
  const effectiveRatio: AspectRatio =
    framingMode === 'split_screen' ? '9:16' : aspectRatio;
  switch (effectiveRatio) {
    case '9:16':
      return { width: 1080, height: 1920 };
    case '4:5':
      return { width: 1080, height: 1350 };
    case '1:1':
      return { width: 1080, height: 1080 };
    case '16:9':
    default:
      return { width: 1920, height: 1080 };
  }
}

function getScaledDimensions(
  aspectRatio: AspectRatio,
  framingMode: FramingMode,
  resolution: TalkingExportResolution
): { width: number; height: number } {
  const base = getBaseDimensionsForAspect(aspectRatio, framingMode);
  const scale = resolution === '720p' ? 2 / 3 : resolution === '4k' ? 2 : 1;
  return {
    width: Math.max(360, Math.round((base.width * scale) / 2) * 2),
    height: Math.max(360, Math.round((base.height * scale) / 2) * 2),
  };
}

function slugifyFilenameBase(raw: string, fallback: string): string {
  const clean = (raw || '')
    .replace(/\.(mp4|mov|webm|mkv)$/i, '')
    .trim();
  return clean || fallback;
}

export function ExportSidebar({
  clip,
  clipTitle,
  aspectRatio,
  framingMode,
  clipDurationSec,
  hasTranslatedCaptions,
  translatedLanguageTag,
  hasDubbedAudio,
  dubbedLanguageTag,
  exporting,
  cancellingExport = false,
  exportProgressPct,
  exportProgressMsg,
  exportSuccessMsg,
  exportCancelledMsg,
  exportError,
  onClose,
  onStartExport,
  onCancelExport,
  onDownloadSubtitles,
}: ExportSidebarProps) {
  const [filename, setFilename] = useState(() =>
    slugifyFilenameBase(clipTitle || clip.title, clip.id)
  );
  const [filenameDirty, setFilenameDirty] = useState(false);

  const [resolution, setResolution] = useState<TalkingExportResolution>(
    clip.talkingEdit?.exportSettings?.resolution ?? '1080p'
  );
  const [fps, setFps] = useState<ClipExportFrameRate>('original');
  const [format, setFormat] = useState<ClipExportFormat>('mp4');
  const [codec, setCodec] = useState<ClipExportCodec>(
    clip.talkingEdit?.exportSettings?.codec ?? 'h264'
  );
  const [quality, setQuality] = useState<ClipExportQuality>('balanced');
  const [subtitleSource, setSubtitleSource] = useState<
    'auto' | 'original' | 'translated' | 'bilingual'
  >('auto');
  const [audioMode, setAudioMode] = useState<'auto' | 'original' | 'dubbed'>('auto');

  useEffect(() => {
    if (!filenameDirty) {
      setFilename(slugifyFilenameBase(clipTitle || clip.title, clip.id));
    }
  }, [clipTitle, clip.title, clip.id, filenameDirty]);

  useEffect(() => {
    if (format === 'webm') {
      setCodec('vp9');
    } else if (codec === 'vp9') {
      setCodec('h264');
    }
  }, [format, codec]);

  const dims = useMemo(
    () => getScaledDimensions(aspectRatio, framingMode, resolution),
    [aspectRatio, framingMode, resolution]
  );

  const resolvedFileSlug = useMemo(() => {
    const clean = slugifyFilenameBase(filename, clip.id)
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return `${clean || clip.id}.${format}`;
  }, [filename, clip.id, format]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (exporting) return;
    onStartExport({
      filename: filename.trim() || clipTitle || clip.id,
      resolution,
      fps,
      format,
      codec,
      quality,
      subtitleSource,
      audioMode,
    });
  };

  return (
    <div
      aria-label="Configurações de exportação"
      className="flex w-full flex-col border-r border-white/[0.08] bg-[#0E0E11] lg:w-[360px] min-h-0"
    >
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-2.5 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Film className="h-4 w-4 text-indigo-400 shrink-0" />
          <h2 className="font-display text-xs font-semibold tracking-wide text-zinc-100 truncate">
            Exportar Vídeo
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Fechar painel de exportação"
          aria-label="Fechar painel de exportação"
          className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-1 flex-col min-h-0">
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Nome do arquivo */}
          <div className="space-y-1.5">
            <label
              htmlFor="export-filename-input"
              className="block text-[11px] font-medium uppercase tracking-wider text-zinc-400"
            >
              Nome do arquivo
            </label>
            <div className="flex items-center rounded-lg border border-white/[0.1] bg-[#09090B] focus-within:border-indigo-500/70 transition-colors">
              <input
                id="export-filename-input"
                type="text"
                value={filename}
                disabled={exporting}
                onChange={(e) => {
                  setFilenameDirty(true);
                  setFilename(e.target.value);
                }}
                placeholder="nome-do-corte"
                className="w-full bg-transparent px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none disabled:opacity-60"
              />
              <span className="border-l border-white/[0.08] px-2.5 py-2 font-mono text-[11px] font-medium uppercase text-zinc-400 shrink-0">
                .{format}
              </span>
            </div>
            <p className="text-[10px] text-zinc-500 truncate">
              Arquivo final: <span className="font-mono text-zinc-400">{resolvedFileSlug}</span> ·{' '}
              <span className="tabular-nums">{clipDurationSec.toFixed(1)}s</span>
            </p>
          </div>

          {/* Resolução */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                Resolução
              </span>
              <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
                {dims.width} × {dims.height}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: '720p', label: '720p', sub: 'HD' },
                  { id: '1080p', label: '1080p', sub: 'Full HD' },
                  { id: '4k', label: '4K', sub: 'Ultra HD' },
                ] as const
              ).map((opt) => {
                const active = resolution === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={exporting}
                    onClick={() => setResolution(opt.id)}
                    className={`flex flex-col items-center justify-center rounded-lg border px-2 py-2 text-center transition-colors cursor-pointer disabled:opacity-50 ${
                      active
                        ? 'border-indigo-500/80 bg-indigo-500/15 text-white'
                        : 'border-white/[0.08] bg-[#141418] text-zinc-300 hover:border-white/20 hover:text-white'
                    }`}
                  >
                    <span className="text-xs font-semibold">{opt.label}</span>
                    <span className="text-[10px] text-zinc-400">{opt.sub}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Frame rate */}
          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium uppercase tracking-wider text-zinc-400">
              Frame rate (FPS)
            </span>
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'original', label: 'Original' },
                  { id: '24', label: '24 fps' },
                  { id: '30', label: '30 fps' },
                  { id: '60', label: '60 fps' },
                ] as const
              ).map((opt) => {
                const active = fps === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={exporting}
                    onClick={() => setFps(opt.id)}
                    className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                      active
                        ? 'border-indigo-500/80 bg-indigo-500/15 text-white'
                        : 'border-white/[0.08] bg-[#141418] text-zinc-300 hover:border-white/20 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Formato */}
          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium uppercase tracking-wider text-zinc-400">
              Formato
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'mp4', label: 'MP4', sub: 'Universal' },
                  { id: 'mov', label: 'MOV', sub: 'QuickTime' },
                  { id: 'webm', label: 'WebM', sub: 'Web / Leve' },
                ] as const
              ).map((opt) => {
                const active = format === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={exporting}
                    onClick={() => setFormat(opt.id)}
                    className={`flex flex-col items-center justify-center rounded-lg border px-2 py-2 text-center transition-colors cursor-pointer disabled:opacity-50 ${
                      active
                        ? 'border-indigo-500/80 bg-indigo-500/15 text-white'
                        : 'border-white/[0.08] bg-[#141418] text-zinc-300 hover:border-white/20 hover:text-white'
                    }`}
                  >
                    <span className="text-xs font-semibold">{opt.label}</span>
                    <span className="text-[10px] text-zinc-400">{opt.sub}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Codec e Qualidade */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1.5">
              <label
                htmlFor="export-codec-select"
                className="block text-[11px] font-medium uppercase tracking-wider text-zinc-400"
              >
                Codec
              </label>
              <select
                id="export-codec-select"
                value={codec}
                disabled={exporting || format === 'webm'}
                onChange={(e) => setCodec(e.target.value as ClipExportCodec)}
                className="w-full rounded-lg border border-white/[0.1] bg-[#141418] px-2.5 py-2 text-xs text-zinc-100 focus:border-indigo-500/70 focus:outline-none disabled:opacity-60"
              >
                {format === 'webm' ? (
                  <option value="vp9">VP9 (WebM)</option>
                ) : (
                  <>
                    <option value="h264">H.264 (AVC)</option>
                    <option value="h265">H.265 (HEVC)</option>
                  </>
                )}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="export-quality-select"
                className="block text-[11px] font-medium uppercase tracking-wider text-zinc-400"
              >
                Qualidade
              </label>
              <select
                id="export-quality-select"
                value={quality}
                disabled={exporting}
                onChange={(e) => setQuality(e.target.value as ClipExportQuality)}
                className="w-full rounded-lg border border-white/[0.1] bg-[#141418] px-2.5 py-2 text-xs text-zinc-100 focus:border-indigo-500/70 focus:outline-none disabled:opacity-60"
              >
                <option value="high">Alta (Maior arquivo)</option>
                <option value="balanced">Padrão (Recomendado)</option>
                <option value="compact">Compacta (Menor arquivo)</option>
              </select>
            </div>
          </div>

          {/* Idioma de Legendas & Áudio */}
          {(hasTranslatedCaptions || hasDubbedAudio) && (
            <div className="space-y-2.5 rounded-xl border border-white/[0.07] bg-[#121216] p-3">
              <span className="block text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                Áudio e Legendas
              </span>
              {hasTranslatedCaptions && (
                <div className="space-y-1">
                  <label
                    htmlFor="export-subtitles-select"
                    className="block text-[11px] text-zinc-400"
                  >
                    Legendas no vídeo
                  </label>
                  <select
                    id="export-subtitles-select"
                    value={subtitleSource}
                    disabled={exporting}
                    onChange={(e) =>
                      setSubtitleSource(
                        e.target.value as 'auto' | 'original' | 'translated' | 'bilingual'
                      )
                    }
                    className="w-full rounded-lg border border-white/[0.08] bg-[#09090B] px-2.5 py-1.5 text-xs text-zinc-100 focus:border-indigo-500/70 focus:outline-none"
                  >
                    <option value="auto">Automático (Ativo no editor)</option>
                    <option value="original">Original</option>
                    <option value="translated">
                      Traduzida {translatedLanguageTag ? `(${translatedLanguageTag})` : ''}
                    </option>
                    <option value="bilingual">Bilíngue</option>
                  </select>
                </div>
              )}

              {hasDubbedAudio && (
                <div className="space-y-1">
                  <label
                    htmlFor="export-audio-select"
                    className="block text-[11px] text-zinc-400"
                  >
                    Faixa de áudio
                  </label>
                  <select
                    id="export-audio-select"
                    value={audioMode}
                    disabled={exporting}
                    onChange={(e) =>
                      setAudioMode(e.target.value as 'auto' | 'original' | 'dubbed')
                    }
                    className="w-full rounded-lg border border-white/[0.08] bg-[#09090B] px-2.5 py-1.5 text-xs text-zinc-100 focus:border-indigo-500/70 focus:outline-none"
                  >
                    <option value="auto">Automático (Ativo no editor)</option>
                    <option value="original">Áudio Original</option>
                    <option value="dubbed">
                      Áudio Dublado {dubbedLanguageTag ? `(${dubbedLanguageTag})` : ''}
                    </option>
                  </select>
                </div>
              )}
            </div>
          )}

          {/* Exportar apenas legendas */}
          <div className="space-y-1.5 border-t border-white/[0.07] pt-3">
            <span className="block text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Apenas legendas
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={exporting}
                onClick={() => onDownloadSubtitles('srt')}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#141418] px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white disabled:opacity-50 transition-colors cursor-pointer"
              >
                <FileText className="h-3.5 w-3.5 text-zinc-400" />
                Baixar .SRT
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={() => onDownloadSubtitles('vtt')}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#141418] px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white disabled:opacity-50 transition-colors cursor-pointer"
              >
                <FileText className="h-3.5 w-3.5 text-zinc-400" />
                Baixar .VTT
              </button>
            </div>
          </div>
        </div>

        {/* Rodapé fixo com progresso e botão Exportar */}
        <div className="border-t border-white/[0.08] bg-[#0B0B0D] p-4 space-y-3 shrink-0">
          {exporting && (
            <div className="space-y-1.5 rounded-lg border border-indigo-500/30 bg-indigo-500/10 p-2.5">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-indigo-200 truncate">
                  {exportProgressMsg || 'Renderizando e preparando exportação...'}
                </span>
                <span className="font-mono text-indigo-300 tabular-nums shrink-0">
                  {Math.max(5, Math.min(100, Math.round(exportProgressPct)))}%
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full rounded-full bg-indigo-500 transition-all duration-300"
                  style={{
                    width: `${Math.max(6, Math.min(100, Math.round(exportProgressPct)))}%`,
                  }}
                />
              </div>
            </div>
          )}

          {!exporting && exportSuccessMsg && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-2 text-[11px] text-emerald-300">
              <Check className="h-3.5 w-3.5 shrink-0" />
              <span>{exportSuccessMsg}</span>
            </div>
          )}

          {!exporting && exportCancelledMsg && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-200">
              <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
              <span>{exportCancelledMsg}</span>
            </div>
          )}

          {!exporting && exportError && (
            <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-2 text-[11px] text-red-300">
              <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
              <span>{exportError}</span>
            </div>
          )}

          {exporting && onCancelExport ? (
            <div className="grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={onCancelExport}
                disabled={cancellingExport}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-red-500/40 bg-red-500/15 px-4 py-2.5 text-xs font-semibold text-red-200 hover:bg-red-500/25 disabled:opacity-60 transition-colors cursor-pointer"
              >
                {cancellingExport ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Cancelando exportação...</span>
                  </>
                ) : (
                  <>
                    <X className="h-4 w-4" />
                    <span>Cancelar Exportação</span>
                  </>
                )}
              </button>
            </div>
          ) : (
            <button
              type="submit"
              disabled={exporting}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-white px-4 py-2.5 text-xs font-semibold text-zinc-950 hover:bg-zinc-200 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {exporting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Renderizando e exportando...</span>
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" />
                  <span>Exportar {format.toUpperCase()}</span>
                </>
              )}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
