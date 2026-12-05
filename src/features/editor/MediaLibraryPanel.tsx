import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  Copy,
  Crop,
  Film,
  Image as ImageIcon,
  Layers,
  Loader2,
  Maximize2,
  Minimize2,
  Music,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { formatTimecode, getMediaLibraryAssetUrl, getThumbnailUrl } from '../../lib/api';
import type {
  AspectRatio,
  MediaLibraryItem,
  MediaLibraryKind,
  PipOverlayAspectRatio,
  TimelineAudioOverlayItem,
  TimelineMediaOverlayFit,
  TimelineMediaOverlayItem,
  TimelineMediaOverlayMode,
  TimelineSequenceItem,
} from '../../types/studio';
import { MEDIA_DND_MIME } from './timelineMediaUtils';

export type SelectedTimelineMediaLayer =
  | { kind: 'overlay'; id: string }
  | { kind: 'sequence_before'; id: string }
  | { kind: 'sequence_after'; id: string }
  | { kind: 'audio'; id: string };

interface MediaLibraryPanelProps {
  projectId: string;
  primaryMediaId?: string;
  items: MediaLibraryItem[];
  loading: boolean;
  uploading: boolean;
  uploadProgress?: number;
  aspectRatio: AspectRatio;
  totalDurationSec: number;
  selectedLayer: SelectedTimelineMediaLayer | null;
  selectedOverlay: TimelineMediaOverlayItem | null;
  selectedSequenceItem: {
    edge: 'before' | 'after';
    index: number;
    totalInEdge: number;
    item: TimelineSequenceItem;
  } | null;
  selectedAudioOverlay: TimelineAudioOverlayItem | null;
  pendingSequenceEdge: 'before' | 'after' | null;
  replacingOverlayId: string | null;
  onCancelTargetMode: () => void;
  onUploadFiles: (files: FileList | File[]) => void;
  onDeleteLibraryItem: (item: MediaLibraryItem) => void;
  onAddOverlay: (item: MediaLibraryItem, mode?: TimelineMediaOverlayMode) => void;
  onReplaceOverlay: (overlayId: string, item: MediaLibraryItem) => void;
  onAddSequenceItem: (item: MediaLibraryItem, edge: 'before' | 'after') => void;
  onAddAudioOverlay: (item: MediaLibraryItem) => void;
  onUpdateOverlay: (id: string, patch: Partial<TimelineMediaOverlayItem>) => void;
  onDeleteOverlay: (id: string) => void;
  onUpdateSequenceItem: (
    edge: 'before' | 'after',
    id: string,
    patch: Partial<TimelineSequenceItem>
  ) => void;
  onMoveSequenceItem: (
    edge: 'before' | 'after',
    id: string,
    direction: -1 | 1
  ) => void;
  onDeleteSequenceItem: (edge: 'before' | 'after', id: string) => void;
  onUpdateAudioOverlay: (id: string, patch: Partial<TimelineAudioOverlayItem>) => void;
  onDeleteAudioOverlay: (id: string) => void;
  onClearSelection: () => void;
  selectedOverlayLayerInfo?: { index: number; total: number } | null;
  onMoveOverlayLayer?: (id: string, direction: 'up' | 'down') => void;
  onDuplicateOverlay?: (id: string) => void;
  onMakeOverlayMain?: (overlayId: string) => void;
  onUseItemAsMain?: (item: MediaLibraryItem) => void;
  hasActiveSwappedMain?: boolean;
  onRestoreOriginalMain?: () => void;
  onOpenCropLayer?: (
    target:
      | { kind: 'overlay'; id: string }
      | { kind: 'sequence'; edge: 'before' | 'after'; id: string }
  ) => void;
}

type FilterTab = 'all' | MediaLibraryKind;

const FILTER_TABS: Array<{ id: FilterTab; label: string }> = [
  { id: 'all', label: 'Todos' },
  { id: 'image', label: 'Imagens' },
  { id: 'video', label: 'Vídeos' },
  { id: 'audio', label: 'Áudio' },
];

const OVERLAY_ASPECT_OPTIONS: Array<{ id: PipOverlayAspectRatio; label: string }> = [
  { id: 'original', label: 'Orig.' },
  { id: '16:9', label: '16:9' },
  { id: '9:16', label: '9:16' },
  { id: '1:1', label: '1:1' },
  { id: '4:5', label: '4:5' },
];

export function MediaLibraryPanel({
  primaryMediaId,
  items,
  loading,
  uploading,
  uploadProgress = 0,
  totalDurationSec,
  selectedLayer,
  selectedOverlay,
  selectedSequenceItem,
  selectedAudioOverlay,
  pendingSequenceEdge,
  replacingOverlayId,
  onCancelTargetMode,
  onUploadFiles,
  onDeleteLibraryItem,
  onAddOverlay,
  onReplaceOverlay,
  onAddSequenceItem,
  onAddAudioOverlay,
  onUpdateOverlay,
  onDeleteOverlay,
  onUpdateSequenceItem,
  onMoveSequenceItem,
  onDeleteSequenceItem,
  onUpdateAudioOverlay,
  onDeleteAudioOverlay,
  onClearSelection,
  selectedOverlayLayerInfo,
  onMoveOverlayLayer,
  onDuplicateOverlay,
  onMakeOverlayMain,
  onUseItemAsMain,
  hasActiveSwappedMain,
  onRestoreOriginalMain,
  onOpenCropLayer,
}: MediaLibraryPanelProps) {
  const [filter, setFilter] = useState<FilterTab>('all');
  const [dropActive, setDropActive] = useState(false);
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({});
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filteredItems = useMemo(() => {
    if (filter === 'all') return items;
    return items.filter((item) => item.kind === filter);
  }, [items, filter]);

  const handleCardPrimaryAction = (item: MediaLibraryItem) => {
    if (item.kind === 'audio') {
      onAddAudioOverlay(item);
      return;
    }
    if (replacingOverlayId) {
      onReplaceOverlay(replacingOverlayId, item);
      return;
    }
    if (pendingSequenceEdge) {
      onAddSequenceItem(item, pendingSequenceEdge);
      return;
    }
    onAddOverlay(item, 'overlay');
  };

  return (
    <div className="space-y-4">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".jpg,.jpeg,.png,.webp,.gif,.mp4,.mov,.webm,.mkv,.mp3,.wav,.m4a,.aac,.ogg,image/*,video/*,audio/*"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onUploadFiles(e.target.files);
          }
          e.currentTarget.value = '';
        }}
        className="hidden"
      />

      {/* Contextual Target Mode Banner (+ Início / + Fim / Substituir) */}
      {(pendingSequenceEdge || replacingOverlayId) && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.12] bg-[#18181C] px-3 py-2 text-xs">
          <span className="text-zinc-200 font-medium">
            {replacingOverlayId
              ? 'Selecione uma imagem ou vídeo abaixo para substituir.'
              : pendingSequenceEdge === 'before'
                ? 'Escolha uma mídia para inserir no início.'
                : 'Escolha uma mídia para inserir no final.'}
          </span>
          <button
            type="button"
            onClick={onCancelTargetMode}
            className="rounded p-1 text-zinc-400 hover:bg-white/[0.08] hover:text-white cursor-pointer shrink-0"
            aria-label="Cancelar seleção"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Selected Timeline Media Overlay Inspector */}
      {selectedLayer?.kind === 'overlay' && selectedOverlay && (
        <div className="rounded-xl border border-white/[0.1] bg-[#161619] p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Layers className="h-3.5 w-3.5 text-zinc-300 shrink-0" />
              <span className="truncate text-xs font-medium text-zinc-100">
                {selectedOverlay.originalFilename}
              </span>
              {selectedOverlayLayerInfo && (
                <span className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] text-zinc-300 shrink-0 tabular-nums">
                  C{selectedOverlayLayerInfo.index + 1}/{selectedOverlayLayerInfo.total}
                </span>
              )}
            </div>
            <div className="flex items-center gap-0.5 shrink-0">
              {onMoveOverlayLayer && selectedOverlayLayerInfo && (
                <>
                  <button
                    type="button"
                    disabled={
                      selectedOverlayLayerInfo.index >=
                      selectedOverlayLayerInfo.total - 1
                    }
                    onClick={() => onMoveOverlayLayer(selectedOverlay.id, 'up')}
                    title="Subir camada (renderizar na frente)"
                    className="rounded-md p-1 text-zinc-400 hover:bg-white/[0.08] hover:text-white disabled:opacity-30 transition-colors cursor-pointer"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={selectedOverlayLayerInfo.index <= 0 && !onMakeOverlayMain}
                    onClick={() => {
                      if (selectedOverlayLayerInfo.index <= 0 && onMakeOverlayMain) {
                        onMakeOverlayMain(selectedOverlay.id);
                      } else {
                        onMoveOverlayLayer(selectedOverlay.id, 'down');
                      }
                    }}
                    title={
                      selectedOverlayLayerInfo.index <= 0 && onMakeOverlayMain
                        ? 'Descer para Principal (trocar com Main)'
                        : 'Descer camada (renderizar atrás)'
                    }
                    className="rounded-md p-1 text-zinc-400 hover:bg-white/[0.08] hover:text-white disabled:opacity-30 transition-colors cursor-pointer"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
              {onDuplicateOverlay && (
                <button
                  type="button"
                  onClick={() => onDuplicateOverlay(selectedOverlay.id)}
                  title="Duplicar camada acima (Ctrl+C / Ctrl+V)"
                  className="rounded-md p-1 text-zinc-400 hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => onDeleteOverlay(selectedOverlay.id)}
                title="Remover camada (Delete)"
                className="rounded-md p-1 text-zinc-400 hover:bg-red-500/15 hover:text-red-400 transition-colors cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onClearSelection}
                title="Fechar edição da camada"
                className="rounded-md p-1 text-zinc-400 hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Mode: Window Overlay vs Fullscreen B-Roll */}
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#0F0F12] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => onUpdateOverlay(selectedOverlay.id, { mode: 'overlay' })}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 font-medium transition-colors whitespace-nowrap cursor-pointer ${
                selectedOverlay.mode === 'overlay'
                  ? 'bg-white text-zinc-950'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Minimize2 className="h-3 w-3" />
              Janela
            </button>
            <button
              type="button"
              onClick={() => onUpdateOverlay(selectedOverlay.id, { mode: 'fullscreen' })}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 font-medium transition-colors whitespace-nowrap cursor-pointer ${
                selectedOverlay.mode === 'fullscreen'
                  ? 'bg-white text-zinc-950'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Maximize2 className="h-3 w-3" />
              Tela Cheia
            </button>
          </div>

          {/* Fit mode: Cover (Center / Manual) vs Contain */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-zinc-400">Enquadramento</span>
              <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#0F0F12] p-0.5">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateOverlay(selectedOverlay.id, {
                      fitMode: 'cover',
                      framingMode: 'center',
                      cropOffsetX: 0.5,
                      cropOffsetY: 0.5,
                      crop: undefined,
                    })
                  }
                  className={`rounded px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                    selectedOverlay.fitMode === 'cover' &&
                    selectedOverlay.framingMode !== 'manual' &&
                    !selectedOverlay.crop
                      ? 'bg-zinc-800 text-white'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Centro
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateOverlay(selectedOverlay.id, {
                      fitMode: 'cover',
                      framingMode: 'manual',
                      crop: undefined,
                    })
                  }
                  className={`rounded px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                    selectedOverlay.fitMode === 'cover' &&
                    selectedOverlay.framingMode === 'manual' &&
                    !selectedOverlay.crop
                      ? 'bg-zinc-800 text-white'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Manual
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateOverlay(selectedOverlay.id, { fitMode: 'contain' })
                  }
                  className={`rounded px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                    selectedOverlay.fitMode === 'contain'
                      ? 'bg-zinc-800 text-white'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Ajustar
                </button>
              </div>
            </div>

            {selectedOverlay.fitMode === 'cover' &&
              selectedOverlay.framingMode === 'manual' &&
              !selectedOverlay.crop && (
                <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-white/[0.06] bg-[#0F0F12] p-2.5">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px] text-zinc-400">
                      <span>Posição X</span>
                      <span className="font-mono text-zinc-200 tabular-nums">
                        {Math.round((selectedOverlay.cropOffsetX ?? 0.5) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={selectedOverlay.cropOffsetX ?? 0.5}
                      onChange={(e) =>
                        onUpdateOverlay(selectedOverlay.id, {
                          cropOffsetX: Number(e.target.value),
                        })
                      }
                      className="w-full accent-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px] text-zinc-400">
                      <span>Posição Y</span>
                      <span className="font-mono text-zinc-200 tabular-nums">
                        {Math.round((selectedOverlay.cropOffsetY ?? 0.5) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={selectedOverlay.cropOffsetY ?? 0.5}
                      onChange={(e) =>
                        onUpdateOverlay(selectedOverlay.id, {
                          cropOffsetY: Number(e.target.value),
                        })
                      }
                      className="w-full accent-white"
                    />
                  </div>
                </div>
              )}
          </div>

          {onOpenCropLayer && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  onOpenCropLayer({ kind: 'overlay', id: selectedOverlay.id })
                }
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#0F0F12] px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-[#1E1E24] hover:text-white transition-colors cursor-pointer"
              >
                <Crop className="h-3.5 w-3.5" />
                {selectedOverlay.crop ? 'Editar recorte (Crop)' : 'Recortar área (Crop)'}
              </button>
              {selectedOverlay.crop && (
                <button
                  type="button"
                  onClick={() =>
                    onUpdateOverlay(selectedOverlay.id, { crop: undefined })
                  }
                  title="Remover recorte"
                  className="rounded-lg border border-white/[0.08] bg-[#0F0F12] px-2 py-1.5 text-[11px] text-zinc-400 hover:text-white transition-colors cursor-pointer"
                >
                  Limpar
                </button>
              )}
            </div>
          )}

          {/* Timing Start / End */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] text-zinc-400 mb-1">Início (s)</label>
              <input
                type="number"
                step="0.2"
                min={0}
                max={Math.max(0, selectedOverlay.endSec - 0.4)}
                value={selectedOverlay.startSec}
                onChange={(e) => {
                  const next = Math.max(
                    0,
                    Math.min(selectedOverlay.endSec - 0.4, Number(e.target.value) || 0)
                  );
                  onUpdateOverlay(selectedOverlay.id, {
                    startSec: Number(next.toFixed(2)),
                  });
                }}
                className="w-full rounded-lg border border-white/[0.08] bg-[#0F0F12] px-2.5 py-1.5 font-mono text-xs text-zinc-100 tabular-nums focus:border-white/30 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[10px] text-zinc-400 mb-1">Fim (s)</label>
              <input
                type="number"
                step="0.2"
                min={selectedOverlay.startSec + 0.4}
                max={Math.max(selectedOverlay.startSec + 0.5, totalDurationSec)}
                value={selectedOverlay.endSec}
                onChange={(e) => {
                  const next = Math.max(
                    selectedOverlay.startSec + 0.4,
                    Math.min(totalDurationSec, Number(e.target.value) || selectedOverlay.startSec + 1)
                  );
                  onUpdateOverlay(selectedOverlay.id, {
                    endSec: Number(next.toFixed(2)),
                  });
                }}
                className="w-full rounded-lg border border-white/[0.08] bg-[#0F0F12] px-2.5 py-1.5 font-mono text-xs text-zinc-100 tabular-nums focus:border-white/30 focus:outline-none"
              />
            </div>
          </div>

          {selectedOverlay.mode === 'overlay' && (
            <>
              <div className="space-y-1">
                <span className="block text-[11px] text-zinc-400">Proporção</span>
                <div className="grid grid-cols-5 gap-1">
                  {OVERLAY_ASPECT_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        onUpdateOverlay(selectedOverlay.id, { aspectRatio: opt.id })
                      }
                      className={`rounded-md py-1 font-mono text-[10px] font-medium transition-colors cursor-pointer ${
                        selectedOverlay.aspectRatio === opt.id
                          ? 'bg-white text-zinc-950'
                          : 'bg-[#0F0F12] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-zinc-400">
                  <span>Largura</span>
                  <span className="font-mono text-zinc-200 tabular-nums">
                    {Math.round(selectedOverlay.width * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.14}
                  max={0.94}
                  step={0.02}
                  value={selectedOverlay.width}
                  onChange={(e) =>
                    onUpdateOverlay(selectedOverlay.id, { width: Number(e.target.value) })
                  }
                  className="w-full accent-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-zinc-400">
                    <span>Cantos</span>
                    <span className="font-mono text-zinc-200 tabular-nums">
                      {selectedOverlay.borderRadius}px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={48}
                    step={2}
                    value={selectedOverlay.borderRadius}
                    onChange={(e) =>
                      onUpdateOverlay(selectedOverlay.id, {
                        borderRadius: Number(e.target.value),
                      })
                    }
                    className="w-full accent-white"
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-zinc-400">
                    <span>Opacidade</span>
                    <span className="font-mono text-zinc-200 tabular-nums">
                      {Math.round(selectedOverlay.opacity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={1}
                    step={0.05}
                    value={selectedOverlay.opacity}
                    onChange={(e) =>
                      onUpdateOverlay(selectedOverlay.id, { opacity: Number(e.target.value) })
                    }
                    className="w-full accent-white"
                  />
                </div>
              </div>
            </>
          )}

          {selectedOverlay.kind === 'video' && (
            <div className="space-y-2 border-t border-white/[0.06] pt-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-zinc-300">Repetir em loop</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={selectedOverlay.loopVideo}
                  onClick={() =>
                    onUpdateOverlay(selectedOverlay.id, {
                      loopVideo: !selectedOverlay.loopVideo,
                    })
                  }
                  className={`relative inline-flex h-4.5 w-8 items-center rounded-full transition-colors cursor-pointer ${
                    selectedOverlay.loopVideo ? 'bg-white' : 'bg-zinc-700'
                  }`}
                >
                  <span
                    className={`inline-block h-3 w-3 rounded-full transition-transform ${
                      selectedOverlay.loopVideo
                        ? 'translate-x-4 bg-zinc-950'
                        : 'translate-x-1 bg-white'
                    }`}
                  />
                </button>
              </div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="inline-flex items-center gap-1.5 text-zinc-300">
                  {selectedOverlay.muted ? (
                    <VolumeX className="h-3.5 w-3.5 text-zinc-400" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5 text-zinc-200" />
                  )}
                  Silenciar áudio da camada
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={selectedOverlay.muted}
                  onClick={() =>
                    onUpdateOverlay(selectedOverlay.id, {
                      muted: !selectedOverlay.muted,
                    })
                  }
                  className={`relative inline-flex h-4.5 w-8 items-center rounded-full transition-colors cursor-pointer ${
                    selectedOverlay.muted ? 'bg-white' : 'bg-zinc-700'
                  }`}
                >
                  <span
                    className={`inline-block h-3 w-3 rounded-full transition-transform ${
                      selectedOverlay.muted
                        ? 'translate-x-4 bg-zinc-950'
                        : 'translate-x-1 bg-white'
                    }`}
                  />
                </button>
              </div>
              {!selectedOverlay.muted && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-zinc-400">
                    <span>Volume</span>
                    <span className="font-mono text-zinc-200 tabular-nums">
                      {Math.round(selectedOverlay.volume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={selectedOverlay.volume}
                    onChange={(e) =>
                      onUpdateOverlay(selectedOverlay.id, {
                        volume: Number(e.target.value),
                      })
                    }
                    className="w-full accent-white"
                  />
                </div>
              )}
            </div>
          )}

          {onMakeOverlayMain && (
            <div className="border-t border-white/[0.06] pt-2.5">
              <button
                type="button"
                onClick={() => onMakeOverlayMain(selectedOverlay.id)}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#0F0F12] px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 hover:border-white/25 hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer"
              >
                <ArrowLeftRight className="h-3 w-3" />
                Trocar com Principal (Main)
              </button>
            </div>
          )}
        </div>
      )}

      {hasActiveSwappedMain && onRestoreOriginalMain && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-400/25 bg-amber-500/[0.08] px-3 py-2 text-[11px] text-amber-100">
          <span className="truncate font-medium">Fundo Principal trocado</span>
          <button
            type="button"
            onClick={onRestoreOriginalMain}
            className="inline-flex items-center gap-1 rounded-md bg-amber-500/20 px-2 py-0.5 text-[11px] font-medium text-amber-100 hover:bg-amber-500/30 transition-colors shrink-0 cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
            Restaurar original
          </button>
        </div>
      )}

      {/* Selected Sequence Segment Inspector (Before / After main clip) */}
      {(selectedLayer?.kind === 'sequence_before' ||
        selectedLayer?.kind === 'sequence_after') &&
        selectedSequenceItem && (
          <div className="rounded-xl border border-white/[0.1] bg-[#161619] p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-zinc-400">
                  {selectedSequenceItem.edge === 'before'
                    ? 'Abertura · Antes do corte'
                    : 'Encerramento · Depois do corte'}
                </div>
                <div className="truncate text-xs font-medium text-zinc-100">
                  {selectedSequenceItem.item.originalFilename}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={selectedSequenceItem.index <= 0}
                  onClick={() =>
                    onMoveSequenceItem(
                      selectedSequenceItem.edge,
                      selectedSequenceItem.item.id,
                      -1
                    )
                  }
                  title="Mover para esquerda"
                  className="rounded-md p-1 text-zinc-400 hover:bg-white/[0.08] hover:text-white disabled:opacity-30 cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={
                    selectedSequenceItem.index >= selectedSequenceItem.totalInEdge - 1
                  }
                  onClick={() =>
                    onMoveSequenceItem(
                      selectedSequenceItem.edge,
                      selectedSequenceItem.item.id,
                      1
                    )
                  }
                  title="Mover para direita"
                  className="rounded-md p-1 text-zinc-400 hover:bg-white/[0.08] hover:text-white disabled:opacity-30 cursor-pointer"
                >
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onDeleteSequenceItem(
                      selectedSequenceItem.edge,
                      selectedSequenceItem.item.id
                    )
                  }
                  title="Remover da sequência"
                  className="rounded-md p-1 text-zinc-400 hover:bg-red-500/15 hover:text-red-400 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onClearSelection}
                  className="rounded-md p-1 text-zinc-400 hover:bg-white/[0.08] hover:text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                <span>Duração na sequência</span>
                <span className="font-mono text-zinc-200 tabular-nums">
                  {selectedSequenceItem.item.durationSec.toFixed(1)}s
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={0.5}
                  max={30}
                  step={0.5}
                  value={Math.min(30, selectedSequenceItem.item.durationSec)}
                  onChange={(e) =>
                    onUpdateSequenceItem(
                      selectedSequenceItem.edge,
                      selectedSequenceItem.item.id,
                      { durationSec: Number(e.target.value) }
                    )
                  }
                  className="flex-1 accent-white"
                />
                <input
                  type="number"
                  min={0.5}
                  max={120}
                  step={0.5}
                  value={selectedSequenceItem.item.durationSec}
                  onChange={(e) =>
                    onUpdateSequenceItem(
                      selectedSequenceItem.edge,
                      selectedSequenceItem.item.id,
                      {
                        durationSec: Math.max(
                          0.5,
                          Math.min(120, Number(e.target.value) || 3)
                        ),
                      }
                    )
                  }
                  className="w-16 rounded-md border border-white/[0.08] bg-[#0F0F12] px-2 py-1 text-center font-mono text-xs text-zinc-100 tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-zinc-400">Enquadramento</span>
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#0F0F12] p-0.5">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSequenceItem(
                        selectedSequenceItem.edge,
                        selectedSequenceItem.item.id,
                        {
                          fitMode: 'cover',
                          framingMode: 'center',
                          cropOffsetX: 0.5,
                          cropOffsetY: 0.5,
                          crop: undefined,
                        }
                      )
                    }
                    className={`rounded px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                      selectedSequenceItem.item.fitMode === 'cover' &&
                      selectedSequenceItem.item.framingMode !== 'manual' &&
                      !selectedSequenceItem.item.crop
                        ? 'bg-zinc-800 text-white'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Centro
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSequenceItem(
                        selectedSequenceItem.edge,
                        selectedSequenceItem.item.id,
                        {
                          fitMode: 'cover',
                          framingMode: 'manual',
                          crop: undefined,
                        }
                      )
                    }
                    className={`rounded px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                      selectedSequenceItem.item.fitMode === 'cover' &&
                      selectedSequenceItem.item.framingMode === 'manual' &&
                      !selectedSequenceItem.item.crop
                        ? 'bg-zinc-800 text-white'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Manual
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSequenceItem(
                        selectedSequenceItem.edge,
                        selectedSequenceItem.item.id,
                        { fitMode: 'contain' }
                      )
                    }
                    className={`rounded px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                      selectedSequenceItem.item.fitMode === 'contain'
                        ? 'bg-zinc-800 text-white'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Ajustar
                  </button>
                </div>
              </div>

              {selectedSequenceItem.item.fitMode === 'cover' &&
                selectedSequenceItem.item.framingMode === 'manual' &&
                !selectedSequenceItem.item.crop && (
                  <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-white/[0.06] bg-[#0F0F12] p-2.5">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10px] text-zinc-400">
                        <span>Posição X</span>
                        <span className="font-mono text-zinc-200 tabular-nums">
                          {Math.round((selectedSequenceItem.item.cropOffsetX ?? 0.5) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.02}
                        value={selectedSequenceItem.item.cropOffsetX ?? 0.5}
                        onChange={(e) =>
                          onUpdateSequenceItem(
                            selectedSequenceItem.edge,
                            selectedSequenceItem.item.id,
                            { cropOffsetX: Number(e.target.value) }
                          )
                        }
                        className="w-full accent-white"
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10px] text-zinc-400">
                        <span>Posição Y</span>
                        <span className="font-mono text-zinc-200 tabular-nums">
                          {Math.round((selectedSequenceItem.item.cropOffsetY ?? 0.5) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.02}
                        value={selectedSequenceItem.item.cropOffsetY ?? 0.5}
                        onChange={(e) =>
                          onUpdateSequenceItem(
                            selectedSequenceItem.edge,
                            selectedSequenceItem.item.id,
                            { cropOffsetY: Number(e.target.value) }
                          )
                        }
                        className="w-full accent-white"
                      />
                    </div>
                  </div>
                )}
            </div>

            {onOpenCropLayer && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    onOpenCropLayer({
                      kind: 'sequence',
                      edge: selectedSequenceItem.edge,
                      id: selectedSequenceItem.item.id,
                    })
                  }
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#0F0F12] px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-[#1E1E24] hover:text-white transition-colors cursor-pointer"
                >
                  <Crop className="h-3.5 w-3.5" />
                  {selectedSequenceItem.item.crop
                    ? 'Editar recorte (Crop)'
                    : 'Recortar área (Crop)'}
                </button>
                {selectedSequenceItem.item.crop && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSequenceItem(
                        selectedSequenceItem.edge,
                        selectedSequenceItem.item.id,
                        { crop: undefined }
                      )
                    }
                    title="Remover recorte"
                    className="rounded-lg border border-white/[0.08] bg-[#0F0F12] px-2 py-1.5 text-[11px] text-zinc-400 hover:text-white transition-colors cursor-pointer"
                  >
                    Limpar
                  </button>
                )}
              </div>
            )}

            {selectedSequenceItem.item.kind === 'video' && (
              <div className="space-y-2 border-t border-white/[0.06] pt-2.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-zinc-300">Silenciar áudio</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={selectedSequenceItem.item.muted}
                    onClick={() =>
                      onUpdateSequenceItem(
                        selectedSequenceItem.edge,
                        selectedSequenceItem.item.id,
                        { muted: !selectedSequenceItem.item.muted }
                      )
                    }
                    className={`relative inline-flex h-4.5 w-8 items-center rounded-full transition-colors cursor-pointer ${
                      selectedSequenceItem.item.muted ? 'bg-white' : 'bg-zinc-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-3 w-3 rounded-full transition-transform ${
                        selectedSequenceItem.item.muted
                          ? 'translate-x-4 bg-zinc-950'
                          : 'translate-x-1 bg-white'
                      }`}
                    />
                  </button>
                </div>
                {!selectedSequenceItem.item.muted && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-zinc-400">
                      <span>Volume</span>
                      <span className="font-mono text-zinc-200 tabular-nums">
                        {Math.round(selectedSequenceItem.item.volume * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={selectedSequenceItem.item.volume}
                      onChange={(e) =>
                        onUpdateSequenceItem(
                          selectedSequenceItem.edge,
                          selectedSequenceItem.item.id,
                          { volume: Number(e.target.value) }
                        )
                      }
                      className="w-full accent-white"
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}

      {/* Selected Audio Overlay Inspector */}
      {selectedLayer?.kind === 'audio' && selectedAudioOverlay && (
        <div className="rounded-xl border border-white/[0.1] bg-[#161619] p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Music className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              <span className="truncate text-xs font-medium text-zinc-100">
                {selectedAudioOverlay.originalFilename}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => onDeleteAudioOverlay(selectedAudioOverlay.id)}
                className="rounded-md p-1 text-zinc-400 hover:bg-red-500/15 hover:text-red-400 cursor-pointer"
                title="Remover áudio"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onClearSelection}
                className="rounded-md p-1 text-zinc-400 hover:bg-white/[0.08] hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] text-zinc-400 mb-1">Início (s)</label>
              <input
                type="number"
                step="0.2"
                min={0}
                max={Math.max(0, selectedAudioOverlay.endSec - 0.4)}
                value={selectedAudioOverlay.startSec}
                onChange={(e) =>
                  onUpdateAudioOverlay(selectedAudioOverlay.id, {
                    startSec: Math.max(
                      0,
                      Math.min(
                        selectedAudioOverlay.endSec - 0.4,
                        Number(e.target.value) || 0
                      )
                    ),
                  })
                }
                className="w-full rounded-lg border border-white/[0.08] bg-[#0F0F12] px-2.5 py-1.5 font-mono text-xs text-zinc-100 tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[10px] text-zinc-400 mb-1">Fim (s)</label>
              <input
                type="number"
                step="0.2"
                min={selectedAudioOverlay.startSec + 0.4}
                max={Math.max(selectedAudioOverlay.startSec + 0.5, totalDurationSec)}
                value={selectedAudioOverlay.endSec}
                onChange={(e) =>
                  onUpdateAudioOverlay(selectedAudioOverlay.id, {
                    endSec: Math.max(
                      selectedAudioOverlay.startSec + 0.4,
                      Math.min(
                        totalDurationSec,
                        Number(e.target.value) || selectedAudioOverlay.startSec + 1
                      )
                    ),
                  })
                }
                className="w-full rounded-lg border border-white/[0.08] bg-[#0F0F12] px-2.5 py-1.5 font-mono text-xs text-zinc-100 tabular-nums"
              />
            </div>
          </div>

          <div className="space-y-2 border-t border-white/[0.06] pt-2.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="inline-flex items-center gap-1.5 text-zinc-300">
                {selectedAudioOverlay.muted ? (
                  <VolumeX className="h-3.5 w-3.5 text-zinc-400" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5 text-emerald-300" />
                )}
                Silenciar faixa de áudio
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(selectedAudioOverlay.muted)}
                onClick={() =>
                  onUpdateAudioOverlay(selectedAudioOverlay.id, {
                    muted: !selectedAudioOverlay.muted,
                  })
                }
                className={`relative inline-flex h-4.5 w-8 items-center rounded-full transition-colors cursor-pointer ${
                  selectedAudioOverlay.muted ? 'bg-white' : 'bg-zinc-700'
                }`}
              >
                <span
                  className={`inline-block h-3 w-3 rounded-full transition-transform ${
                    selectedAudioOverlay.muted
                      ? 'translate-x-4 bg-zinc-950'
                      : 'translate-x-1 bg-white'
                  }`}
                />
              </button>
            </div>
            {!selectedAudioOverlay.muted && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-zinc-400">
                  <span>Volume do áudio</span>
                  <span className="font-mono text-zinc-200 tabular-nums">
                    {Math.round(selectedAudioOverlay.volume * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={selectedAudioOverlay.volume}
                  onChange={(e) =>
                    onUpdateAudioOverlay(selectedAudioOverlay.id, {
                      volume: Number(e.target.value),
                    })
                  }
                  className="w-full accent-white"
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Category Filter Tabs (Todos | Imagens | Vídeos | Áudio) */}
      <div className="grid grid-cols-4 border-b border-white/[0.08]">
        {FILTER_TABS.map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`relative pb-2.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                active ? 'text-white' : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              {tab.label}
              {active && (
                <span className="absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-white" />
              )}
            </button>
          );
        })}
      </div>

      {/* Assets Grid: Clean Matte Upload Tile + Borderless Thumbnails */}
      <div
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault();
            setDropActive(true);
          }
        }}
        onDragLeave={() => setDropActive(false)}
        onDrop={(e) => {
          setDropActive(false);
          if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            e.preventDefault();
            onUploadFiles(e.dataTransfer.files);
          }
        }}
        className={`grid grid-cols-2 gap-3 rounded-lg transition-colors ${
          dropActive ? 'ring-1 ring-white/40 bg-white/[0.03] p-1' : ''
        }`}
      >
        {/* Clean Matte Upload Tile */}
        <div>
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="group flex aspect-video w-full flex-col items-center justify-center gap-1.5 rounded-lg bg-[#1C1C20] p-2 text-center hover:bg-[#242429] disabled:opacity-60 transition-colors cursor-pointer"
          >
            {uploading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin text-zinc-200" />
                <span className="font-mono text-[11px] font-medium text-zinc-200 tabular-nums">
                  {uploadProgress > 0 ? `${uploadProgress}%` : 'Enviando...'}
                </span>
              </>
            ) : (
              <>
                <Upload className="h-4 w-4 text-zinc-400 group-hover:text-white transition-colors" />
                <span className="text-[11px] font-medium text-zinc-400 group-hover:text-zinc-200 transition-colors">
                  Enviar arquivos
                </span>
              </>
            )}
          </button>
        </div>

        {loading && items.length === 0 ? (
          <div className="aspect-video flex items-center justify-center rounded-lg bg-[#161619]">
            <Loader2 className="h-4 w-4 animate-spin text-zinc-500" />
          </div>
        ) : (
          filteredItems.map((item) => {
            const thumbUrl =
              item.kind === 'image'
                ? getMediaLibraryAssetUrl(item.relativePath, primaryMediaId)
                : getThumbnailUrl(item.thumbnailRelativePath);
            const showThumb = Boolean(thumbUrl && !brokenThumbs[item.id]);

            return (
              <div
                key={item.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(MEDIA_DND_MIME, JSON.stringify(item));
                  e.dataTransfer.setData('text/plain', item.originalFilename);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                className="group relative flex flex-col"
              >
                {/* Borderless Thumbnail Frame */}
                <div
                  onClick={() => handleCardPrimaryAction(item)}
                  title={
                    replacingOverlayId
                      ? 'Clique para substituir camada selecionada'
                      : pendingSequenceEdge
                        ? `Adicionar ao ${pendingSequenceEdge === 'before' ? 'início' : 'final'}`
                        : item.kind === 'audio'
                          ? 'Clique para adicionar à faixa de áudio'
                          : 'Clique ou arraste para a timeline'
                  }
                  className="relative aspect-video w-full cursor-pointer overflow-hidden rounded-lg bg-[#18181C] flex items-center justify-center ring-1 ring-white/[0.06] group-hover:ring-white/30 transition-all"
                >
                  {showThumb ? (
                    <img
                      src={thumbUrl}
                      alt={item.originalFilename}
                      referrerPolicy="no-referrer"
                      draggable={false}
                      onError={() =>
                        setBrokenThumbs((prev) => ({ ...prev, [item.id]: true }))
                      }
                      className="h-full w-full object-cover"
                    />
                  ) : item.kind === 'audio' ? (
                    <Music className="h-6 w-6 text-emerald-400/80" />
                  ) : item.kind === 'video' ? (
                    <Film className="h-6 w-6 text-zinc-400" />
                  ) : (
                    <ImageIcon className="h-6 w-6 text-zinc-500" />
                  )}

                  {/* Duration Pill (video / audio) */}
                  {typeof item.durationSec === 'number' && item.durationSec > 0 && (
                    <span className="absolute top-1.5 left-1.5 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-medium text-zinc-100 tabular-nums">
                      {formatTimecode(item.durationSec)}
                    </span>
                  )}

                  {/* Delete Library Asset Button */}
                  {!item.isPrimaryMedia && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteLibraryItem(item);
                      }}
                      title="Excluir da biblioteca"
                      aria-label={`Excluir ${item.originalFilename}`}
                      className="absolute top-1.5 right-1.5 rounded bg-black/75 p-1 text-zinc-400 opacity-0 group-hover:opacity-100 hover:bg-red-600 hover:text-white transition-all cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}

                  {/* Subtle Hover Action Strip */}
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/50 to-transparent p-1.5 pt-4 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1">
                    {item.kind === 'audio' ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddAudioOverlay(item);
                        }}
                        className="pointer-events-auto inline-flex items-center gap-1 rounded bg-white px-2 py-0.5 text-[10px] font-semibold text-zinc-950 hover:bg-zinc-200 cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="h-2.5 w-2.5" />
                        Áudio
                      </button>
                    ) : replacingOverlayId ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onReplaceOverlay(replacingOverlayId, item);
                        }}
                        className="pointer-events-auto inline-flex items-center gap-1 rounded bg-white px-2 py-0.5 text-[10px] font-semibold text-zinc-950 hover:bg-zinc-200 cursor-pointer whitespace-nowrap"
                      >
                        <RefreshCw className="h-2.5 w-2.5" />
                        Substituir
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onAddOverlay(item, 'overlay');
                          }}
                          title="Adicionar como camada sobreposta"
                          className="pointer-events-auto rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-zinc-950 hover:bg-zinc-200 cursor-pointer whitespace-nowrap"
                        >
                          Sobrepor
                        </button>
                        {onUseItemAsMain && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onUseItemAsMain(item);
                            }}
                            title="Definir como timeline Principal (Main)"
                            className="pointer-events-auto rounded bg-indigo-500/90 px-1.5 py-0.5 text-[10px] font-semibold text-white hover:bg-indigo-400 cursor-pointer whitespace-nowrap"
                          >
                            Main
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onAddSequenceItem(item, 'before');
                          }}
                          title="Adicionar no início da sequência"
                          className="pointer-events-auto rounded bg-zinc-900/90 px-1.5 py-0.5 text-[10px] font-medium text-zinc-200 hover:bg-zinc-800 cursor-pointer whitespace-nowrap"
                        >
                          +Início
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onAddSequenceItem(item, 'after');
                          }}
                          title="Adicionar no fim da sequência"
                          className="pointer-events-auto rounded bg-zinc-900/90 px-1.5 py-0.5 text-[10px] font-medium text-zinc-200 hover:bg-zinc-800 cursor-pointer whitespace-nowrap"
                        >
                          +Fim
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Quiet Filename Caption */}
                <div className="mt-1.5 truncate text-[11px] text-zinc-400">
                  {item.originalFilename}
                </div>
              </div>
            );
          })
        )}
      </div>

      {!loading && filteredItems.length === 0 && (
        <p className="text-center text-xs text-zinc-500 py-2">
          {filter === 'all'
            ? 'Envie imagens, vídeos ou áudios para usar na timeline.'
            : 'Nenhum arquivo nesta categoria ainda.'}
        </p>
      )}
    </div>
  );
}
