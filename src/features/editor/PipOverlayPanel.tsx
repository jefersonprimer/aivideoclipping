import React, { useRef } from 'react';
import {
  ArrowDownUp,
  Film,
  Loader2,
  Move,
  PictureInPicture2,
  Repeat,
  Save,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  AspectRatio,
  MediaFile,
  PipOverlayAspectRatio,
  PipOverlayConfig,
} from '../../types/studio';
import { computePipBoxLayout } from './pipOverlayUtils';

interface PipOverlayPanelProps {
  value: PipOverlayConfig;
  aspectRatio: AspectRatio;
  projectMedia: MediaFile | null;
  uploading: boolean;
  uploadProgress?: number;
  saving?: boolean;
  onChange: (next: PipOverlayConfig) => void;
  onUploadFile: (file: File) => void;
  onRemoveVideo: () => void;
  onSaveNow: () => void;
}

const PIP_CYCLE_PRESETS = [5, 10, 20, 30] as const;

const PIP_ASPECT_OPTIONS: Array<{ id: PipOverlayAspectRatio; label: string }> = [
  { id: 'original', label: 'Original' },
  { id: '16:9', label: '16:9' },
  { id: '9:16', label: '9:16' },
  { id: '1:1', label: '1:1' },
  { id: '4:5', label: '4:5' },
];

const BORDER_COLOR_SWATCHES = [
  '#FFFFFF',
  '#09090B',
  '#6366F1',
  '#10B981',
  '#F59E0B',
];

export function PipOverlayPanel({
  value,
  aspectRatio,
  projectMedia,
  uploading,
  uploadProgress = 0,
  saving = false,
  onChange,
  onUploadFile,
  onRemoveVideo,
  onSaveNow,
}: PipOverlayPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const layout = computePipBoxLayout({
    pip: value,
    aspectRatio,
    fallbackSrcWidth: projectMedia?.width,
    fallbackSrcHeight: projectMedia?.height,
    relTimeSec: 0,
  });

  const patch = (partial: Partial<PipOverlayConfig>) => {
    onChange({ ...value, ...partial });
  };

  const applyCornerPreset = (
    corner: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'center'
  ) => {
    const marginX = Math.min(0.05, layout.maxX / 2);
    const marginY = Math.min(0.05, layout.maxY / 2);
    if (corner === 'top-left') {
      patch({ x: marginX, y: marginY });
    } else if (corner === 'top-right') {
      patch({ x: Math.max(0, layout.maxX - marginX), y: marginY });
    } else if (corner === 'bottom-left') {
      patch({ x: marginX, y: Math.max(0, layout.maxY - marginY) });
    } else if (corner === 'bottom-right') {
      patch({
        x: Math.max(0, layout.maxX - marginX),
        y: Math.max(0, layout.maxY - marginY),
      });
    } else {
      patch({ x: layout.maxX / 2, y: layout.maxY / 2 });
    }
  };

  const useCurrentProjectVideo = () => {
    if (!projectMedia) return;
    patch({
      enabled: true,
      videoRelativePath: projectMedia.relativePath,
      originalFilename: projectMedia.originalFilename,
      srcWidth: projectMedia.width,
      srcHeight: projectMedia.height,
      durationSec: projectMedia.durationSec,
      hasAudio: projectMedia.hasAudio,
    });
  };

  return (
    <div className="space-y-4">
      <input
        ref={fileInputRef}
        type="file"
        accept=".mp4,.mov,.webm,.mkv,video/mp4,video/quicktime,video/webm,video/x-matroska"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            onUploadFile(file);
          }
          e.currentTarget.value = '';
        }}
        className="hidden"
      />

      {/* Master Enable Switch */}
      <div className="rounded-xl border border-white/[0.08] bg-[#09090B] p-3.5 space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
              <PictureInPicture2 className="h-3.5 w-3.5 text-indigo-400" />
              <span>Vídeo PiP (Sobreposto)</span>
            </div>
            <p className="text-[11px] leading-relaxed text-zinc-400">
              Coloque um segundo vídeo menor sobre o vídeo principal com movimento opcional de descer e subir.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={value.enabled}
            onClick={() => patch({ enabled: !value.enabled })}
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
              value.enabled ? 'bg-indigo-600' : 'bg-zinc-700'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                value.enabled ? 'translate-x-4.5' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Video Source Upload */}
      <div className="rounded-xl border border-white/[0.08] bg-[#09090B] p-3.5 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-zinc-200">Vídeo do PiP</span>
          {value.videoRelativePath && value.srcWidth && value.srcHeight && (
            <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
              {value.srcWidth}×{value.srcHeight}
              {value.durationSec ? ` · ${value.durationSec.toFixed(1)}s` : ''}
            </span>
          )}
        </div>

        {value.videoRelativePath ? (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-[#121216] px-3 py-2">
              <div className="flex items-center gap-2 min-w-0">
                <Film className="h-4 w-4 text-indigo-400 shrink-0" />
                <span className="truncate text-xs font-medium text-zinc-200">
                  {value.originalFilename || 'Vídeo carregado'}
                </span>
              </div>
              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300 shrink-0">
                Ativo
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-[#141418] px-2.5 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50 transition-colors cursor-pointer"
              >
                {uploading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="h-3.5 w-3.5" />
                )}
                <span>
                  {uploading
                    ? uploadProgress > 0
                      ? `Enviando (${uploadProgress}%)...`
                      : 'Enviando...'
                    : 'Trocar vídeo'}
                </span>
              </button>
              <button
                type="button"
                disabled={uploading}
                onClick={onRemoveVideo}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-900/40 bg-red-950/20 px-2.5 py-2 text-xs font-medium text-red-300 hover:bg-red-950/40 disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Remover</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors cursor-pointer"
            >
              {uploading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Upload className="h-3.5 w-3.5" />
              )}
              <span>
                {uploading
                  ? uploadProgress > 0
                    ? `Enviando vídeo do PC (${uploadProgress}%)...`
                    : 'Enviando vídeo do PC...'
                  : 'Enviar vídeo do computador'}
              </span>
            </button>
            {projectMedia && (
              <button
                type="button"
                disabled={uploading}
                onClick={useCurrentProjectVideo}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-[#141418] px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Film className="h-3.5 w-3.5 text-zinc-400" />
                <span>Usar vídeo atual como PiP</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Loop Up-and-Down Animation Section */}
      <div className="rounded-xl border border-indigo-500/25 bg-[#09090B] p-3.5 space-y-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
              <ArrowDownUp className="h-3.5 w-3.5 text-indigo-400" />
              <span>Animação em loop (Descer e Subir)</span>
            </div>
            <p className="text-[11px] text-zinc-400">
              Opcional: faz o vídeo PiP descer e subir continuamente em loop suave.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={value.animationEnabled}
            onClick={() => patch({ animationEnabled: !value.animationEnabled })}
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
              value.animationEnabled ? 'bg-indigo-600' : 'bg-zinc-700'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                value.animationEnabled ? 'translate-x-4.5' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {value.animationEnabled && (
          <div className="space-y-3 border-t border-white/[0.06] pt-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-zinc-300">
                  Velocidade (tempo de 1 ciclo completo)
                </span>
                <span className="font-mono text-indigo-300 tabular-nums">
                  {value.cycleDurationSec}s
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {PIP_CYCLE_PRESETS.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => patch({ cycleDurationSec: sec })}
                    className={`rounded-lg border py-1.5 font-mono text-xs font-semibold transition-colors cursor-pointer ${
                      Math.round(value.cycleDurationSec) === sec
                        ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                        : 'border-zinc-800 bg-[#121216] text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
              <div className="pt-1 flex items-center gap-2">
                <input
                  type="range"
                  min={2}
                  max={60}
                  step={1}
                  value={Math.min(60, Math.max(2, value.cycleDurationSec))}
                  onChange={(e) => patch({ cycleDurationSec: Number(e.target.value) })}
                  className="flex-1 accent-indigo-500"
                />
                <input
                  type="number"
                  min={2}
                  max={120}
                  value={value.cycleDurationSec}
                  onChange={(e) => {
                    const next = Math.max(2, Math.min(120, Number(e.target.value) || 10));
                    patch({ cycleDurationSec: next });
                  }}
                  aria-label="Duração personalizada em segundos"
                  className="w-14 rounded-md border border-zinc-800 bg-[#121216] px-2 py-1 text-center font-mono text-xs text-zinc-200 tabular-nums focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <p className="text-[10px] text-zinc-500">
                Desce do topo até a base e retorna ao topo a cada {value.cycleDurationSec}s.
              </p>
            </div>

            <div className="space-y-2 border-t border-white/[0.06] pt-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-zinc-400">Limite superior (Topo)</span>
                <span className="font-mono text-zinc-300 tabular-nums">
                  {Math.round(layout.effectiveTopY * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={Number(Math.max(0.01, layout.maxY).toFixed(2))}
                step={0.01}
                value={Number(layout.effectiveTopY.toFixed(2))}
                onChange={(e) => {
                  const nextTop = Number(e.target.value);
                  patch({
                    topY: nextTop,
                    bottomY: Math.max(nextTop, value.bottomY),
                  });
                }}
                className="w-full accent-indigo-500"
              />

              <div className="flex items-center justify-between text-[11px]">
                <span className="text-zinc-400">Limite inferior (Base)</span>
                <span className="font-mono text-zinc-300 tabular-nums">
                  {Math.round(layout.effectiveBottomY * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={Number(Math.max(0.01, layout.maxY).toFixed(2))}
                step={0.01}
                value={Number(layout.effectiveBottomY.toFixed(2))}
                onChange={(e) => {
                  const nextBottom = Number(e.target.value);
                  patch({
                    topY: Math.min(value.topY, nextBottom),
                    bottomY: nextBottom,
                  });
                }}
                className="w-full accent-indigo-500"
              />
            </div>
          </div>
        )}
      </div>

      {/* Position & Size */}
      <div className="rounded-xl border border-white/[0.08] bg-[#09090B] p-3.5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-200">
            <Move className="h-3.5 w-3.5 text-zinc-400" />
            <span>Posição e Tamanho</span>
          </div>
          <span className="font-mono text-[10px] text-zinc-500">
            Arraste na prévia
          </span>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() => applyCornerPreset('top-left')}
            className="rounded-md border border-zinc-800 bg-[#121216] py-1.5 text-[11px] font-medium text-zinc-300 hover:bg-zinc-800 cursor-pointer"
          >
            Topo Esq
          </button>
          <button
            type="button"
            onClick={() => applyCornerPreset('center')}
            className="rounded-md border border-zinc-800 bg-[#121216] py-1.5 text-[11px] font-medium text-zinc-300 hover:bg-zinc-800 cursor-pointer"
          >
            Centro
          </button>
          <button
            type="button"
            onClick={() => applyCornerPreset('top-right')}
            className="rounded-md border border-zinc-800 bg-[#121216] py-1.5 text-[11px] font-medium text-zinc-300 hover:bg-zinc-800 cursor-pointer"
          >
            Topo Dir
          </button>
          <button
            type="button"
            onClick={() => applyCornerPreset('bottom-left')}
            className="rounded-md border border-zinc-800 bg-[#121216] py-1.5 text-[11px] font-medium text-zinc-300 hover:bg-zinc-800 cursor-pointer"
          >
            Base Esq
          </button>
          <button
            type="button"
            onClick={() => applyCornerPreset('bottom-right')}
            className="col-span-2 rounded-md border border-zinc-800 bg-[#121216] py-1.5 text-[11px] font-medium text-zinc-300 hover:bg-zinc-800 cursor-pointer"
          >
            Base Direita
          </button>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-zinc-400">
            <span>Tamanho do PiP (largura)</span>
            <span className="font-mono text-zinc-200 tabular-nums">
              {Math.round(value.width * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0.14}
            max={0.85}
            step={0.01}
            value={value.width}
            onChange={(e) => patch({ width: Number(e.target.value) })}
            className="w-full accent-indigo-500"
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-zinc-400">
            <span>Posição horizontal (X)</span>
            <span className="font-mono text-zinc-200 tabular-nums">
              {Math.round(layout.clampedX * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={Number(Math.max(0.01, layout.maxX).toFixed(2))}
            step={0.01}
            value={Number(layout.clampedX.toFixed(2))}
            onChange={(e) => patch({ x: Number(e.target.value) })}
            className="w-full accent-indigo-500"
          />
        </div>

        <div className={`space-y-1.5 ${value.animationEnabled ? 'opacity-50' : ''}`}>
          <div className="flex items-center justify-between text-[11px] text-zinc-400">
            <span>
              Posição vertical (Y){' '}
              {value.animationEnabled ? '(loop ativo)' : ''}
            </span>
            <span className="font-mono text-zinc-200 tabular-nums">
              {Math.round(layout.clampedY * 100)}%
            </span>
          </div>
          <input
            type="range"
            disabled={value.animationEnabled}
            min={0}
            max={Number(Math.max(0.01, layout.maxY).toFixed(2))}
            step={0.01}
            value={Number(layout.clampedY.toFixed(2))}
            onChange={(e) => patch({ y: Number(e.target.value) })}
            className="w-full accent-indigo-500 disabled:cursor-not-allowed"
          />
        </div>
      </div>

      {/* Format & Visual Style */}
      <div className="rounded-xl border border-white/[0.08] bg-[#09090B] p-3.5 space-y-3">
        <div className="space-y-1.5">
          <span className="block text-xs font-medium text-zinc-200">
            Proporção da janela PiP
          </span>
          <div className="grid grid-cols-5 gap-1">
            {PIP_ASPECT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => patch({ aspectRatio: opt.id })}
                className={`rounded-md border py-1.5 text-[10px] font-mono font-medium transition-colors cursor-pointer ${
                  value.aspectRatio === opt.id
                    ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                    : 'border-zinc-800 bg-[#121216] text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-zinc-400">
            <span>Cantos arredondados</span>
            <span className="font-mono text-zinc-200 tabular-nums">
              {value.borderRadius}px
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={48}
            step={2}
            value={value.borderRadius}
            onChange={(e) => patch({ borderRadius: Number(e.target.value) })}
            className="w-full accent-indigo-500"
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-zinc-400">
            <span>Borda</span>
            <span className="font-mono text-zinc-200 tabular-nums">
              {value.borderWidth}px
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <input
              type="range"
              min={0}
              max={10}
              step={1}
              value={value.borderWidth}
              onChange={(e) => patch({ borderWidth: Number(e.target.value) })}
              className="flex-1 accent-indigo-500"
            />
            <div className="flex items-center gap-1">
              {BORDER_COLOR_SWATCHES.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  aria-label={`Cor da borda ${swatch}`}
                  onClick={() => patch({ borderColor: swatch })}
                  style={{ backgroundColor: swatch }}
                  className={`h-4 w-4 rounded-full border transition-transform cursor-pointer ${
                    value.borderColor.toUpperCase() === swatch
                      ? 'scale-110 border-indigo-400 ring-1 ring-indigo-400'
                      : 'border-zinc-600'
                  }`}
                />
              ))}
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-zinc-400">
            <span>Opacidade</span>
            <span className="font-mono text-zinc-200 tabular-nums">
              {Math.round(value.opacity * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0.25}
            max={1}
            step={0.05}
            value={value.opacity}
            onChange={(e) => patch({ opacity: Number(e.target.value) })}
            className="w-full accent-indigo-500"
          />
        </div>
      </div>

      {/* Audio & Loop Playback */}
      <div className="rounded-xl border border-white/[0.08] bg-[#09090B] p-3.5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs text-zinc-200">
            <Repeat className="h-3.5 w-3.5 text-zinc-400" />
            <span>Repetir vídeo PiP em loop</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={value.loopVideo}
            onClick={() => patch({ loopVideo: !value.loopVideo })}
            className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer ${
              value.loopVideo ? 'bg-indigo-600' : 'bg-zinc-700'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                value.loopVideo ? 'translate-x-4.5' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs text-zinc-200">
            {value.muted ? (
              <VolumeX className="h-3.5 w-3.5 text-zinc-400" />
            ) : (
              <Volume2 className="h-3.5 w-3.5 text-indigo-400" />
            )}
            <span>Silenciar áudio do PiP</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={value.muted}
            onClick={() => patch({ muted: !value.muted })}
            className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer ${
              value.muted ? 'bg-indigo-600' : 'bg-zinc-700'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                value.muted ? 'translate-x-4.5' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {!value.muted && (
          <div className="space-y-1 pt-1">
            <div className="flex items-center justify-between text-[11px] text-zinc-400">
              <span>Volume do PiP</span>
              <span className="font-mono text-zinc-200 tabular-nums">
                {Math.round(value.volume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={value.volume}
              onChange={(e) => patch({ volume: Number(e.target.value) })}
              className="w-full accent-indigo-500"
            />
          </div>
        )}
      </div>

      <button
        type="button"
        disabled={saving}
        onClick={onSaveNow}
        className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/[0.1] bg-[#16161A] px-3.5 py-2.5 text-xs font-semibold text-zinc-100 hover:bg-zinc-800 disabled:opacity-50 transition-colors cursor-pointer"
      >
        {saving ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Save className="h-3.5 w-3.5 text-indigo-400" />
        )}
        <span>{saving ? 'Salvando PiP...' : 'Salvar ajustes de PiP'}</span>
      </button>
    </div>
  );
}
