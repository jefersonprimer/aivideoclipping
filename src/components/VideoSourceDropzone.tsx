import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  FileVideo,
  Link2,
  Loader2,
  PlusCircle,
  SlidersHorizontal,
  Upload,
  Wand2,
} from 'lucide-react';

interface VideoSourceDropzoneProps {
  compact?: boolean;
  uploading: boolean;
  uploadProgress: number;
  importingUrl: boolean;
  creatingDemo: boolean;
  manualBusy?: boolean;
  error?: string | null;
  onSelectFile: (file: File) => void;
  onImportUrl: (url: string) => void;
  onCreateDemo: () => void;
  onSelectFileManual?: (file: File) => void;
  onImportUrlManual?: (url: string) => void;
}

export function VideoSourceDropzone({
  compact = false,
  uploading,
  uploadProgress,
  importingUrl,
  creatingDemo,
  manualBusy = false,
  error,
  onSelectFile,
  onImportUrl,
  onCreateDemo,
  onSelectFileManual,
  onImportUrlManual,
}: VideoSourceDropzoneProps) {
  const [urlInput, setUrlInput] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const fileActionRef = useRef<'ai' | 'manual'>('ai');

  const busy = uploading || importingUrl || creatingDemo || manualBusy;
  const hasManualFlow = Boolean(onSelectFileManual && onImportUrlManual);

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const action = fileActionRef.current;
    fileActionRef.current = 'ai';
    const file = e.target.files?.[0];
    if (file) {
      if (action === 'manual' && onSelectFileManual) {
        onSelectFileManual(file);
      } else {
        onSelectFile(file);
      }
    }
    e.target.value = '';
  };

  const openFilePicker = (mode: 'ai' | 'manual') => {
    if (busy) return;
    fileActionRef.current = mode;
    fileInputRef.current?.click();
  };

  const handleUrlSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (urlInput.trim()) {
      onImportUrl(urlInput.trim());
    } else {
      openFilePicker('ai');
    }
  };

  const handleManualAction = () => {
    if (busy) return;
    if (urlInput.trim() && onImportUrlManual) {
      onImportUrlManual(urlInput.trim());
    } else if (onSelectFileManual) {
      openFilePicker('manual');
    }
  };

  if (compact) {
    const aiUploadOrImportBusy = (uploading || importingUrl) && !manualBusy;
    const manualUploadOrImportBusy = manualBusy;

    return (
      <div className="w-full space-y-3">
        <input
          ref={fileInputRef}
          type="file"
          accept="video/mp4,video/quicktime,video/webm,video/x-matroska,.mp4,.mov,.webm,.mkv"
          className="hidden"
          onChange={handleFileInputChange}
        />

        <div className="mx-auto flex w-full max-w-2xl flex-col items-center justify-center gap-3 sm:flex-row">
          <form
            onSubmit={handleUrlSubmit}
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
              if (file) onSelectFile(file);
            }}
            className={`flex w-full flex-1 items-center rounded-full border p-1.5 pl-4 transition-all duration-150 shadow-[0_18px_45px_rgba(0,0,0,0.65)] ${
              dragActive
                ? 'border-white/40 bg-white/[0.08]'
                : 'border-white/[0.12] bg-[#161619] hover:border-white/20 focus-within:border-white/30'
            }`}
          >
            <button
              type="button"
              disabled={busy}
              onClick={() => openFilePicker('ai')}
              aria-label="Selecionar arquivo de vídeo"
              title="Selecionar arquivo de vídeo do computador"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:text-white disabled:opacity-50 transition-colors cursor-pointer"
            >
              {uploading ? (
                <Loader2 className="h-5 w-5 animate-spin text-zinc-200" />
              ) : (
                <PlusCircle className="h-5 w-5" />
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
              className="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-400 focus:outline-none disabled:opacity-60"
            />

            <button
              type="submit"
              disabled={busy}
              className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-full bg-white px-5 py-2 text-sm font-semibold text-zinc-950 hover:bg-zinc-200 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {aiUploadOrImportBusy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>{uploading ? `${uploadProgress}%` : 'Importando...'}</span>
                </>
              ) : (
                <span>Gerar cortes</span>
              )}
            </button>
          </form>

          <span className="text-sm text-zinc-500 shrink-0">ou</span>

          {hasManualFlow ? (
            <button
              type="button"
              disabled={busy}
              onClick={handleManualAction}
              title="Enviar vídeo ou usar link para editar manualmente no editor sem usar IA"
              className="inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center gap-2 rounded-full border border-white/[0.14] bg-[#0E0E11] px-6 py-2.5 text-sm font-semibold text-zinc-100 hover:bg-zinc-900 hover:border-white/25 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {manualUploadOrImportBusy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>
                    {uploading ? `${uploadProgress}%` : 'Abrindo editor...'}
                  </span>
                </>
              ) : (
                <>
                  <SlidersHorizontal className="h-4 w-4 text-zinc-300" />
                  <span>Auto editar</span>
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={onCreateDemo}
              className="inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center gap-2 rounded-full border border-white/[0.12] bg-[#0E0E11] px-6 py-2.5 text-sm font-semibold text-zinc-100 hover:bg-zinc-900 hover:border-white/25 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {creatingDemo ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Gerando demo...</span>
                </>
              ) : (
                <span>Auto-editar demo</span>
              )}
            </button>
          )}
        </div>

        {hasManualFlow && (
          <div className="flex items-center justify-center">
            <button
              type="button"
              disabled={busy}
              onClick={onCreateDemo}
              className="text-xs text-zinc-500 hover:text-zinc-300 disabled:opacity-50 transition-colors cursor-pointer"
            >
              {creatingDemo
                ? 'Gerando vídeo de demonstração...'
                : 'Sem vídeo agora? Testar com vídeo demo'}
            </button>
          </div>
        )}

        {uploading && (
          <div className="mx-auto w-full max-w-md overflow-hidden rounded-full bg-zinc-800 h-1.5">
            <div
              className="h-full bg-white transition-all duration-150"
              style={{ width: `${uploadProgress}%` }}
            />
          </div>
        )}

        {error && (
          <div
            className="mx-auto flex max-w-3xl items-start gap-2 rounded-xl border border-red-900/60 bg-red-950/30 px-4 py-2.5 text-xs text-red-300"
            role="alert"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
            <span>{error}</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={`rounded-xl border border-zinc-800 bg-[#111114] ${
        compact ? 'p-5' : 'p-6 sm:p-8'
      } space-y-5`}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="video/mp4,video/quicktime,video/webm,video/x-matroska,.mp4,.mov,.webm,.mkv"
        className="hidden"
        onChange={handleFileInputChange}
      />

      <div className="space-y-1">
        <h2 className="text-base font-semibold text-zinc-100">
          Cole o link de um vídeo ou envie um arquivo
        </h2>
        <p className="text-xs text-zinc-400">
          Links diretos (.mp4, .mov, .webm, Google Drive/Dropbox público) ou upload local de até 500 MB. Links do YouTube/TikTok/Instagram exigem execução local com yt-dlp.
        </p>
      </div>

      {/* Link input bar */}
      <form
        onSubmit={handleUrlSubmit}
        className="flex flex-col gap-2.5 sm:flex-row sm:items-center"
      >
        <div className="relative flex-1">
          <Link2 className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <input
            type="url"
            value={urlInput}
            disabled={busy}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="https://exemplo.com/meu-podcast.mp4"
            className="w-full rounded-lg border border-zinc-800 bg-[#09090B] py-2.5 pl-10 pr-3.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
          />
        </div>
        <button
          type="submit"
          disabled={busy || !urlInput.trim()}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {importingUrl && !manualBusy ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Importando...
            </>
          ) : (
            'Importar Link'
          )}
        </button>
        {onImportUrlManual && (
          <button
            type="button"
            disabled={busy || !urlInput.trim()}
            onClick={() => onImportUrlManual(urlInput.trim())}
            title="Importar link e abrir direto no editor manual (sem IA)"
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2.5 text-sm font-medium text-zinc-100 hover:bg-zinc-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {manualBusy && importingUrl ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Abrindo...
              </>
            ) : (
              <>
                <SlidersHorizontal className="h-4 w-4 text-zinc-300" />
                Auto editar
              </>
            )}
          </button>
        )}
      </form>

      {/* Hairline divider with "ou" */}
      <div className="relative flex items-center justify-center">
        <div className="absolute inset-x-0 h-px bg-zinc-800/80" />
        <span className="relative bg-[#111114] px-3 text-xs text-zinc-500">
          ou envie do computador
        </span>
      </div>

      {/* File Dropzone */}
      <div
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
          if (file) onSelectFile(file);
        }}
        className={`flex flex-col items-center justify-center rounded-xl border border-dashed px-6 ${
          compact ? 'py-7' : 'py-10'
        } text-center transition-colors ${
          dragActive
            ? 'border-indigo-500 bg-indigo-950/20'
            : 'border-zinc-800 bg-[#09090B]/60'
        }`}
      >
        <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-indigo-400">
          {uploading || creatingDemo || importingUrl || manualBusy ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : (
            <Upload className="h-5 w-5" />
          )}
        </div>

        <p className="mt-3 text-sm font-medium text-zinc-200">
          {uploading
            ? `Enviando vídeo (${uploadProgress}%)...`
            : importingUrl
              ? 'Baixando e validando vídeo do link...'
              : creatingDemo
                ? 'Gerando vídeo de demonstração com IA...'
                : manualBusy
                  ? 'Abrindo vídeo no editor manual...'
                  : 'Arraste e solte o vídeo aqui'}
        </p>

        {uploading && (
          <div className="mt-3 w-full max-w-xs overflow-hidden rounded-full bg-zinc-800 h-2">
            <div
              className="h-full bg-indigo-500 transition-all duration-150"
              style={{ width: `${uploadProgress}%` }}
            />
          </div>
        )}

        {!busy && (
          <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => openFilePicker('ai')}
              className="inline-flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-100 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileVideo className="h-3.5 w-3.5" />
              Selecionar Arquivo
            </button>
            {onSelectFileManual && (
              <button
                type="button"
                onClick={() => openFilePicker('manual')}
                title="Enviar vídeo do computador e abrir direto no editor manual (sem IA)"
                className="inline-flex items-center gap-2 rounded-lg border border-zinc-700 bg-[#18181D] px-4 py-2 text-xs font-medium text-zinc-100 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-zinc-300" />
                Auto editar
              </button>
            )}
            <button
              type="button"
              onClick={onCreateDemo}
              className="inline-flex items-center gap-2 rounded-lg border border-zinc-800 bg-[#111114] px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Wand2 className="h-3.5 w-3.5 text-indigo-400" />
              Gerar Vídeo de Demonstração
            </button>
          </div>
        )}
      </div>

      {error && (
        <div
          className="flex items-start gap-2 rounded-lg border border-red-900/60 bg-red-950/30 px-3.5 py-2.5 text-xs text-red-300"
          role="alert"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
