import React, { useRef } from 'react';
import {
  ArrowDownUp,
  ArrowLeftRight,
  Copy,
  Film,
  Layers,
  Loader2,
  Move,
  PictureInPicture2,
  Play,
  Repeat,
  RotateCcw,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  AspectRatio,
  DynamicLayoutEasing,
  MediaFile,
  MediaLibraryItem,
  PipOverlayAspectRatio,
  PipOverlayConfig,
  PipSwapBoxAspectRatio,
  PipSwapBoxConfig,
  PipSwapCustomState,
  PipSwapInitialFocus,
  PipSwapStyle,
} from '../../types/studio';
import {
  buildDefaultPipSwapCustomStates,
  fitBoxToAspectRatio,
  sanitizePipSwapBoxConfig,
} from '../../lib/pipSwapLayout';
import { computePipBoxLayout } from './pipOverlayUtils';

export interface PipVideoChoice {
  relativePath: string;
  originalFilename: string;
  libraryItemId?: string;
  width?: number;
  height?: number;
  durationSec?: number;
  hasAudio?: boolean;
  badge?: string;
}

interface PipOverlayPanelProps {
  value: PipOverlayConfig;
  aspectRatio: AspectRatio;
  projectMedia: MediaFile | null;
  mainVideoInfo?: PipVideoChoice | null;
  libraryVideos?: MediaLibraryItem[];
  uploading: boolean;
  uploadProgress?: number;
  editSwapState?: 'auto' | 'A' | 'B';
  onChangeEditSwapState?: (next: 'auto' | 'A' | 'B') => void;
  onChange: (next: PipOverlayConfig) => void;
  onUploadFile: (file: File) => void;
  onRemoveVideo: () => void;
  onSelectMainVideo?: (choice: PipVideoChoice) => void;
  onSwapMainAndPip?: () => void;
}

const PIP_CYCLE_PRESETS = [5, 10, 20, 30] as const;
const PIP_SWAP_HOLD_PRESETS = [3, 5, 10, 15] as const;

const SWAP_STYLE_OPTIONS: Array<{ id: PipSwapStyle; label: string; desc: string }> = [
  {
    id: 'floating_cards',
    label: 'Cartões Dinâmicos',
    desc: 'Os dois vídeos ficam sempre visíveis em cartões arredondados trocando de tamanho.',
  },
  {
    id: 'split_swap',
    label: 'Divisão Cheia',
    desc: 'Tela dividida de ponta a ponta alternando quem ocupa a maior parte.',
  },
  {
    id: 'pip_corner',
    label: 'Tela Cheia + PiP',
    desc: 'Um vídeo preenche 100% da tela e o outro fica na janela PiP do canto.',
  },
  {
    id: 'custom',
    label: 'Layout Livre',
    desc: 'Arraste e redimensione os 2 vídeos livremente para o Estado A e B (ex: webcam 1:1 e vídeo 16:9).',
  },
];

const SWAP_BOX_ASPECT_OPTIONS: Array<{ id: PipSwapBoxAspectRatio; label: string }> = [
  { id: 'free', label: 'Livre' },
  { id: '1:1', label: '1:1' },
  { id: '16:9', label: '16:9' },
  { id: '9:16', label: '9:16' },
  { id: '4:5', label: '4:5' },
  { id: 'original', label: 'Orig' },
];

const SWAP_EASING_OPTIONS: Array<{ id: DynamicLayoutEasing; label: string }> = [
  { id: 'ease-in-out', label: 'Suave (Ease-in-out)' },
  { id: 'ease-out', label: 'Desaceleração (Ease-out)' },
  { id: 'ease-in', label: 'Aceleração (Ease-in)' },
  { id: 'linear', label: 'Linear (Constante)' },
];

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
  mainVideoInfo,
  libraryVideos = [],
  uploading,
  uploadProgress = 0,
  editSwapState = 'A',
  onChangeEditSwapState,
  onChange,
  onUploadFile,
  onRemoveVideo,
  onSelectMainVideo,
  onSwapMainAndPip,
}: PipOverlayPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const canvasDims =
    aspectRatio === '9:16'
      ? { w: 1080, h: 1920 }
      : aspectRatio === '4:5'
        ? { w: 1080, h: 1350 }
        : aspectRatio === '1:1'
          ? { w: 1080, h: 1080 }
          : { w: 1920, h: 1080 };

  const mainSrcW = mainVideoInfo?.width ?? projectMedia?.width ?? 1920;
  const mainSrcH = mainVideoInfo?.height ?? projectMedia?.height ?? 1080;
  const pipSrcW = value.srcWidth ?? projectMedia?.width ?? 1280;
  const pipSrcH = value.srcHeight ?? projectMedia?.height ?? 720;

  const ensureCustomStates = (cfg: PipOverlayConfig): {
    stateA: PipSwapCustomState;
    stateB: PipSwapCustomState;
  } => {
    const defaults = buildDefaultPipSwapCustomStates({
      outW: canvasDims.w,
      outH: canvasDims.h,
      mainSrcW,
      mainSrcH,
      pipSrcW,
      pipSrcH,
      initialFocus: cfg.swapInitialFocus ?? 'pip_first',
      borderRadius: cfg.borderRadius ?? 16,
    });
    return {
      stateA: cfg.swapStateA
        ? {
            main: sanitizePipSwapBoxConfig(cfg.swapStateA.main, defaults.stateA.main),
            pip: sanitizePipSwapBoxConfig(cfg.swapStateA.pip, defaults.stateA.pip),
          }
        : defaults.stateA,
      stateB: cfg.swapStateB
        ? {
            main: sanitizePipSwapBoxConfig(cfg.swapStateB.main, defaults.stateB.main),
            pip: sanitizePipSwapBoxConfig(cfg.swapStateB.pip, defaults.stateB.pip),
          }
        : defaults.stateB,
    };
  };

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

  const activeCustomStateKey: 'swapStateA' | 'swapStateB' =
    editSwapState === 'B' ? 'swapStateB' : 'swapStateA';
  const ensuredCustom = ensureCustomStates(value);
  const currentEditingCustomState =
    activeCustomStateKey === 'swapStateB' ? ensuredCustom.stateB : ensuredCustom.stateA;

  const updateCustomBox = (
    target: 'main' | 'pip',
    updater: (box: PipSwapBoxConfig) => PipSwapBoxConfig
  ) => {
    const { stateA, stateB } = ensureCustomStates(value);
    const targetState = activeCustomStateKey === 'swapStateB' ? stateB : stateA;
    const nextBox = sanitizePipSwapBoxConfig(updater(targetState[target]), targetState[target]);
    const nextState: PipSwapCustomState = {
      ...targetState,
      [target]: nextBox,
    };
    patch({
      swapStyle: 'custom',
      swapStateA: activeCustomStateKey === 'swapStateA' ? nextState : stateA,
      swapStateB: activeCustomStateKey === 'swapStateB' ? nextState : stateB,
    });
  };

  const setFrontLayer = (frontTarget: 'main' | 'pip') => {
    const { stateA, stateB } = ensureCustomStates(value);
    const targetState = activeCustomStateKey === 'swapStateB' ? stateB : stateA;
    const nextState: PipSwapCustomState = {
      main: { ...targetState.main, zIndex: frontTarget === 'main' ? 2 : 1 },
      pip: { ...targetState.pip, zIndex: frontTarget === 'pip' ? 2 : 1 },
    };
    patch({
      swapStyle: 'custom',
      swapStateA: activeCustomStateKey === 'swapStateA' ? nextState : stateA,
      swapStateB: activeCustomStateKey === 'swapStateB' ? nextState : stateB,
    });
  };

  const isSwapFocusCustom =
    value.animationEnabled &&
    value.animationMode === 'swap_focus' &&
    (value.swapStyle ?? 'floating_cards') === 'custom';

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

  const availableVideoChoices: PipVideoChoice[] = [];
  const seenPaths = new Set<string>();
  const addChoice = (c: PipVideoChoice) => {
    if (!c.relativePath || seenPaths.has(c.relativePath)) return;
    seenPaths.add(c.relativePath);
    availableVideoChoices.push(c);
  };
  if (projectMedia) {
    addChoice({
      relativePath: projectMedia.relativePath,
      originalFilename: projectMedia.originalFilename,
      width: projectMedia.width,
      height: projectMedia.height,
      durationSec: projectMedia.durationSec,
      hasAudio: projectMedia.hasAudio,
      badge: 'Original',
    });
  }
  for (const item of libraryVideos) {
    if (item.kind !== 'video') continue;
    addChoice({
      relativePath: item.relativePath,
      originalFilename: item.originalFilename,
      libraryItemId: item.id,
      width: item.width,
      height: item.height,
      durationSec: item.durationSec,
      hasAudio: item.hasAudio,
      badge: 'Mídia',
    });
  }
  if (mainVideoInfo?.relativePath) {
    addChoice(mainVideoInfo);
  }
  if (value.videoRelativePath) {
    addChoice({
      relativePath: value.videoRelativePath,
      originalFilename: value.originalFilename || 'Vídeo PiP',
      width: value.srcWidth,
      height: value.srcHeight,
      durationSec: value.durationSec,
      hasAudio: value.hasAudio,
      badge: 'PiP',
    });
  }

  const selectPipChoice = (choice: PipVideoChoice) => {
    patch({
      enabled: true,
      videoRelativePath: choice.relativePath,
      originalFilename: choice.originalFilename,
      srcWidth: choice.width,
      srcHeight: choice.height,
      durationSec: choice.durationSec,
      hasAudio: choice.hasAudio,
    });
  };

  const currentMainPath = mainVideoInfo?.relativePath ?? projectMedia?.relativePath ?? '';
  const currentMainName =
    mainVideoInfo?.originalFilename ?? projectMedia?.originalFilename ?? 'Vídeo principal';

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
              Coloque um segundo vídeo (ex: webcam ou reação) e alterne em loop quem fica grande e pequeno ou anime no canto.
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

      {/* Dual Video Source Selection (Video 1 Main + Video 2 PiP) */}
      <div className="rounded-xl border border-white/[0.08] bg-[#09090B] p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-zinc-200">
            Os 2 Vídeos da Composição
          </span>
          {onSwapMainAndPip && value.videoRelativePath && (
            <button
              type="button"
              disabled={uploading}
              onClick={onSwapMainAndPip}
              title="Inverter quem é o Vídeo 1 (Principal) e o Vídeo 2 (PiP)"
              className="inline-flex items-center gap-1 rounded-md border border-indigo-500/40 bg-indigo-500/15 px-2 py-1 text-[10px] font-medium text-indigo-200 hover:bg-indigo-500/25 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <ArrowLeftRight className="h-3 w-3" />
              <span>Inverter 1 ↔ 2</span>
            </button>
          )}
        </div>

        {/* Video 1 (Principal) */}
        <div className="space-y-1.5 rounded-lg border border-zinc-800/80 bg-[#121216] p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
              Vídeo 1 (Principal)
            </span>
            {mainVideoInfo?.width && mainVideoInfo?.height && (
              <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
                {mainVideoInfo.width}×{mainVideoInfo.height}
                {mainVideoInfo.durationSec ? ` · ${mainVideoInfo.durationSec.toFixed(1)}s` : ''}
              </span>
            )}
          </div>
          {onSelectMainVideo && availableVideoChoices.length > 1 ? (
            <select
              value={currentMainPath}
              onChange={(e) => {
                const chosen = availableVideoChoices.find(
                  (c) => c.relativePath === e.target.value
                );
                if (chosen) onSelectMainVideo(chosen);
              }}
              className="w-full rounded-md border border-zinc-700 bg-[#09090B] px-2 py-1.5 text-xs text-zinc-100 focus:border-indigo-500 focus:outline-none"
            >
              {availableVideoChoices.map((c) => (
                <option key={`main-${c.relativePath}`} value={c.relativePath}>
                  {c.originalFilename}
                  {c.badge ? ` (${c.badge})` : ''}
                </option>
              ))}
            </select>
          ) : (
            <div className="flex items-center gap-2 text-xs font-medium text-zinc-200">
              <Film className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
              <span className="truncate">{currentMainName}</span>
            </div>
          )}
        </div>

        {/* Video 2 (PiP / Webcam) */}
        <div className="space-y-2 rounded-lg border border-zinc-800/80 bg-[#121216] p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-indigo-300">
              Vídeo 2 (PiP / Webcam)
            </span>
            {value.videoRelativePath && value.srcWidth && value.srcHeight && (
              <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
                {value.srcWidth}×{value.srcHeight}
                {value.durationSec ? ` · ${value.durationSec.toFixed(1)}s` : ''}
              </span>
            )}
          </div>

          {value.videoRelativePath ? (
            <div className="space-y-2">
              {availableVideoChoices.length > 1 ? (
                <select
                  value={value.videoRelativePath}
                  onChange={(e) => {
                    const chosen = availableVideoChoices.find(
                      (c) => c.relativePath === e.target.value
                    );
                    if (chosen) selectPipChoice(chosen);
                  }}
                  className="w-full rounded-md border border-zinc-700 bg-[#09090B] px-2 py-1.5 text-xs text-zinc-100 focus:border-indigo-500 focus:outline-none"
                >
                  {availableVideoChoices.map((c) => (
                    <option key={`pip-${c.relativePath}`} value={c.relativePath}>
                      {c.originalFilename}
                      {c.badge ? ` (${c.badge})` : ''}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="flex items-center justify-between gap-2 rounded-md border border-zinc-800 bg-[#09090B] px-2.5 py-1.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <Film className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
                    <span className="truncate text-xs font-medium text-zinc-200">
                      {value.originalFilename || 'Vídeo carregado'}
                    </span>
                  </div>
                  <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300 shrink-0">
                    Ativo
                  </span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-[#141418] px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50 transition-colors cursor-pointer"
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
                      : 'Enviar outro do PC'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={uploading}
                  onClick={onRemoveVideo}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-900/40 bg-red-950/20 px-2.5 py-1.5 text-xs font-medium text-red-300 hover:bg-red-950/40 disabled:opacity-50 transition-colors cursor-pointer"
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
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors cursor-pointer"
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
                    : 'Enviar 2º vídeo do computador'}
                </span>
              </button>
              {availableVideoChoices.length > 0 && (
                <select
                  defaultValue=""
                  onChange={(e) => {
                    const chosen = availableVideoChoices.find(
                      (c) => c.relativePath === e.target.value
                    );
                    if (chosen) selectPipChoice(chosen);
                  }}
                  className="w-full rounded-md border border-zinc-700 bg-[#09090B] px-2 py-1.5 text-xs text-zinc-200 focus:border-indigo-500 focus:outline-none"
                >
                  <option value="" disabled>
                    Ou escolher um vídeo já enviado no projeto...
                  </option>
                  {availableVideoChoices.map((c) => (
                    <option key={`pick-pip-${c.relativePath}`} value={c.relativePath}>
                      {c.originalFilename}
                      {c.badge ? ` (${c.badge})` : ''}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
        </div>

        <p className="text-[10px] leading-snug text-zinc-500">
          Dica: você também pode enviar mais vídeos pela aba Mídia e escolhê-los aqui para alternar entre si.
        </p>
      </div>

      {/* Loop Animation Section (Swap Big/Small OR Bounce) */}
      <div className="rounded-xl border border-indigo-500/25 bg-[#09090B] p-3.5 space-y-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
              {(value.animationMode ?? 'vertical_bounce') === 'swap_focus' ? (
                <ArrowLeftRight className="h-3.5 w-3.5 text-indigo-400" />
              ) : (
                <ArrowDownUp className="h-3.5 w-3.5 text-indigo-400" />
              )}
              <span>Animação em Loop (PiP ↔ Principal)</span>
            </div>
            <p className="text-[11px] text-zinc-400">
              Troque em loop quem fica grande e quem fica pequeno (ex: a cada 5s ou 10s), ou mova o PiP na tela.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={value.animationEnabled}
            onClick={() =>
              patch({
                animationEnabled: !value.animationEnabled,
                animationMode: value.animationMode ?? 'swap_focus',
              })
            }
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
            {/* Animation Mode Selector */}
            <div className="space-y-1">
              <span className="block text-[10px] font-medium text-zinc-300">
                Tipo de Animação em Loop
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => patch({ animationMode: 'swap_focus' })}
                  className={`flex items-center justify-center gap-1 rounded-lg border py-1.5 px-2 text-[11px] font-medium transition-colors cursor-pointer ${
                    value.animationMode === 'swap_focus'
                      ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                      : 'border-zinc-800 bg-[#121216] text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <ArrowLeftRight className="h-3 w-3 shrink-0" />
                  <span>Trocar Grande ↔ Pequeno</span>
                </button>
                <button
                  type="button"
                  onClick={() => patch({ animationMode: 'vertical_bounce' })}
                  className={`flex items-center justify-center gap-1 rounded-lg border py-1.5 px-2 text-[11px] font-medium transition-colors cursor-pointer ${
                    value.animationMode !== 'swap_focus'
                      ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                      : 'border-zinc-800 bg-[#121216] text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <ArrowDownUp className="h-3 w-3 shrink-0" />
                  <span>Descer e Subir</span>
                </button>
              </div>
            </div>

            {value.animationMode === 'swap_focus' ? (
              <div className="space-y-3">
                {/* Visual Style of Swap */}
                <div className="space-y-1.5">
                  <span className="block text-[10px] font-medium text-zinc-300">
                    Estilo da Alternância
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {SWAP_STYLE_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        title={opt.desc}
                        onClick={() => {
                          if (opt.id === 'custom') {
                            const { stateA, stateB } = ensureCustomStates(value);
                            patch({
                              swapStyle: 'custom',
                              swapStateA: stateA,
                              swapStateB: stateB,
                            });
                            if (editSwapState === 'auto') {
                              onChangeEditSwapState?.('A');
                            }
                          } else {
                            patch({ swapStyle: opt.id });
                          }
                        }}
                        className={`rounded-md border py-1.5 px-2 text-[11px] font-medium transition-colors cursor-pointer ${
                          (value.swapStyle ?? 'floating_cards') === opt.id
                            ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                            : 'border-zinc-800 bg-[#121216] text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <p className="text-[10px] text-zinc-500">
                    {
                      SWAP_STYLE_OPTIONS.find(
                        (s) => s.id === (value.swapStyle ?? 'floating_cards')
                      )?.desc
                    }
                  </p>
                </div>

                {(value.swapStyle ?? 'floating_cards') !== 'custom' && (
                  /* Initial Big Focus */
                  <div className="space-y-1">
                    <span className="block text-[10px] font-medium text-zinc-300">
                      Quem começa grande primeiro
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          { id: 'pip_first', label: 'Vídeo PiP (Webcam)' },
                          { id: 'main_first', label: 'Vídeo Principal' },
                        ] as Array<{ id: PipSwapInitialFocus; label: string }>
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => patch({ swapInitialFocus: opt.id })}
                          className={`rounded-lg border py-1.5 px-2 text-[11px] font-medium transition-colors cursor-pointer ${
                            (value.swapInitialFocus ?? 'pip_first') === opt.id
                              ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                              : 'border-zinc-800 bg-[#121216] text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Custom Layout Editor: State A <-> State B */}
                {(value.swapStyle ?? 'floating_cards') === 'custom' && (
                  <div className="space-y-2.5 rounded-lg border border-indigo-500/30 bg-indigo-950/15 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-indigo-200">
                        Editar Layout dos 2 Estados
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const fresh = buildDefaultPipSwapCustomStates({
                            outW: canvasDims.w,
                            outH: canvasDims.h,
                            mainSrcW,
                            mainSrcH,
                            pipSrcW,
                            pipSrcH,
                            initialFocus: value.swapInitialFocus ?? 'pip_first',
                            borderRadius: value.borderRadius ?? 16,
                          });
                          patch({
                            swapStateA: fresh.stateA,
                            swapStateB: fresh.stateB,
                          });
                        }}
                        title="Restaurar posições e proporções padrão"
                        className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-[#121216] px-1.5 py-0.5 text-[10px] text-zinc-300 hover:text-white cursor-pointer"
                      >
                        <RotateCcw className="h-2.5 w-2.5" />
                        <span>Padrão</span>
                      </button>
                    </div>

                    {/* State A / State B / Loop switcher */}
                    <div className="grid grid-cols-3 gap-1">
                      <button
                        type="button"
                        onClick={() => onChangeEditSwapState?.('A')}
                        className={`rounded-md border py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                          editSwapState === 'A'
                            ? 'border-indigo-500 bg-indigo-600 text-white'
                            : 'border-zinc-800 bg-[#121216] text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        Estado A
                      </button>
                      <button
                        type="button"
                        onClick={() => onChangeEditSwapState?.('B')}
                        className={`rounded-md border py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                          editSwapState === 'B'
                            ? 'border-indigo-500 bg-indigo-600 text-white'
                            : 'border-zinc-800 bg-[#121216] text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        Estado B
                      </button>
                      <button
                        type="button"
                        onClick={() => onChangeEditSwapState?.('auto')}
                        className={`inline-flex items-center justify-center gap-1 rounded-md border py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                          editSwapState === 'auto'
                            ? 'border-emerald-500 bg-emerald-500/20 text-emerald-200'
                            : 'border-zinc-800 bg-[#121216] text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <Play className="h-2.5 w-2.5" />
                        <span>Loop</span>
                      </button>
                    </div>

                    {/* Quick state utilities */}
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const { stateA, stateB } = ensureCustomStates(value);
                          if (activeCustomStateKey === 'swapStateA') {
                            patch({
                              swapStateB: {
                                main: { ...stateA.main },
                                pip: { ...stateA.pip },
                              },
                            });
                            onChangeEditSwapState?.('B');
                          } else {
                            patch({
                              swapStateA: {
                                main: { ...stateB.main },
                                pip: { ...stateB.pip },
                              },
                            });
                            onChangeEditSwapState?.('A');
                          }
                        }}
                        className="inline-flex items-center justify-center gap-1 rounded border border-zinc-800 bg-[#121216] py-1 text-[10px] text-zinc-300 hover:bg-zinc-800 cursor-pointer"
                      >
                        <Copy className="h-2.5 w-2.5" />
                        <span>
                          {activeCustomStateKey === 'swapStateA' ? 'Copiar A → B' : 'Copiar B → A'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const { stateA, stateB } = ensureCustomStates(value);
                          patch({
                            swapStateA: stateB,
                            swapStateB: stateA,
                          });
                        }}
                        className="inline-flex items-center justify-center gap-1 rounded border border-zinc-800 bg-[#121216] py-1 text-[10px] text-zinc-300 hover:bg-zinc-800 cursor-pointer"
                      >
                        <ArrowLeftRight className="h-2.5 w-2.5" />
                        <span>Inverter A ↔ B</span>
                      </button>
                    </div>

                    <p className="text-[10px] leading-snug text-indigo-200/80">
                      Arraste e puxe os cantos dos 2 vídeos direto na prévia ao lado para montar o{' '}
                      <strong>{activeCustomStateKey === 'swapStateB' ? 'Estado B' : 'Estado A'}</strong>.
                    </p>

                    {/* Per-video box controls for the active edited state */}
                    {(
                      [
                        {
                          key: 'main' as const,
                          title: 'Vídeo 1 (Principal)',
                          badgeClass: 'text-emerald-300',
                          srcW: mainSrcW,
                          srcH: mainSrcH,
                          box: currentEditingCustomState.main,
                          otherBox: currentEditingCustomState.pip,
                        },
                        {
                          key: 'pip' as const,
                          title: 'Vídeo 2 (PiP / Webcam)',
                          badgeClass: 'text-indigo-300',
                          srcW: pipSrcW,
                          srcH: pipSrcH,
                          box: currentEditingCustomState.pip,
                          otherBox: currentEditingCustomState.main,
                        },
                      ] as const
                    ).map((entry) => {
                      const entryZ = entry.box.zIndex ?? (entry.key === 'pip' ? 2 : 1);
                      const otherZ = entry.otherBox.zIndex ?? (entry.key === 'pip' ? 1 : 2);
                      const isFront = entryZ > otherZ || (entry.key === 'pip' && entryZ === otherZ);
                      return (
                        <div
                          key={entry.key}
                          className="space-y-2 rounded-md border border-white/[0.08] bg-[#0B0B0F] p-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className={`text-[10px] font-semibold uppercase tracking-wide ${entry.badgeClass}`}>
                              {entry.title}
                            </span>
                            <button
                              type="button"
                              onClick={() => setFrontLayer(isFront ? (entry.key === 'main' ? 'pip' : 'main') : entry.key)}
                              title="Definir qual vídeo fica por cima caso eles se sobreponham"
                              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9px] font-medium cursor-pointer ${
                                isFront
                                  ? 'border-indigo-500/50 bg-indigo-500/20 text-indigo-200'
                                  : 'border-zinc-700 bg-[#141418] text-zinc-400 hover:text-zinc-200'
                              }`}
                            >
                              <Layers className="h-2.5 w-2.5" />
                              <span>{isFront ? 'Na frente' : 'Atrás'}</span>
                            </button>
                          </div>

                          {/* Aspect ratio pills */}
                          <div className="grid grid-cols-6 gap-1">
                            {SWAP_BOX_ASPECT_OPTIONS.map((ratioOpt) => (
                              <button
                                key={`${entry.key}-${ratioOpt.id}`}
                                type="button"
                                onClick={() =>
                                  updateCustomBox(entry.key, (b) =>
                                    fitBoxToAspectRatio({
                                      box: b,
                                      targetAspect: ratioOpt.id,
                                      canvasWidth: canvasDims.w,
                                      canvasHeight: canvasDims.h,
                                      srcWidth: entry.srcW,
                                      srcHeight: entry.srcH,
                                    })
                                  )
                                }
                                className={`rounded border py-1 text-[9px] font-mono font-medium transition-colors cursor-pointer ${
                                  (entry.box.aspectRatio ?? 'free') === ratioOpt.id
                                    ? 'border-indigo-500 bg-indigo-500/25 text-indigo-200'
                                    : 'border-zinc-800 bg-[#121216] text-zinc-400 hover:text-zinc-200'
                                }`}
                              >
                                {ratioOpt.label}
                              </button>
                            ))}
                          </div>

                          {/* Width, Height & Border Radius sliders */}
                          <div className="grid grid-cols-2 gap-2">
                            <label className="block text-[10px] text-zinc-400">
                              <span className="flex justify-between">
                                <span>Largura</span>
                                <span className="font-mono text-zinc-200 tabular-nums">
                                  {Math.round(entry.box.width * 100)}%
                                </span>
                              </span>
                              <input
                                type="range"
                                min={0.12}
                                max={1}
                                step={0.01}
                                value={entry.box.width}
                                onChange={(e) => {
                                  const nextW = Number(e.target.value);
                                  updateCustomBox(entry.key, (b) => {
                                    const updated = {
                                      ...b,
                                      width: nextW,
                                      x: Math.min(b.x, Math.max(0, 1 - nextW)),
                                    };
                                    return (b.aspectRatio ?? 'free') !== 'free'
                                      ? fitBoxToAspectRatio({
                                          box: updated,
                                          targetAspect: b.aspectRatio ?? 'free',
                                          canvasWidth: canvasDims.w,
                                          canvasHeight: canvasDims.h,
                                          srcWidth: entry.srcW,
                                          srcHeight: entry.srcH,
                                        })
                                      : updated;
                                  });
                                }}
                                className="w-full accent-indigo-500"
                              />
                            </label>

                            <label className="block text-[10px] text-zinc-400">
                              <span className="flex justify-between">
                                <span>Altura</span>
                                <span className="font-mono text-zinc-200 tabular-nums">
                                  {Math.round(entry.box.height * 100)}%
                                </span>
                              </span>
                              <input
                                type="range"
                                min={0.12}
                                max={1}
                                step={0.01}
                                value={entry.box.height}
                                onChange={(e) => {
                                  const nextH = Number(e.target.value);
                                  updateCustomBox(entry.key, (b) => ({
                                    ...b,
                                    aspectRatio: 'free',
                                    height: nextH,
                                    y: Math.min(b.y, Math.max(0, 1 - nextH)),
                                  }));
                                }}
                                className="w-full accent-indigo-500"
                              />
                            </label>
                          </div>

                          <label className="block text-[10px] text-zinc-400">
                            <span className="flex justify-between">
                              <span>Cantos arredondados</span>
                              <span className="font-mono text-zinc-200 tabular-nums">
                                {entry.box.borderRadius ?? 16}px
                              </span>
                            </span>
                            <input
                              type="range"
                              min={0}
                              max={48}
                              step={2}
                              value={entry.box.borderRadius ?? 16}
                              onChange={(e) => {
                                const nextR = Number(e.target.value);
                                updateCustomBox(entry.key, (b) => ({
                                  ...b,
                                  borderRadius: nextR,
                                }));
                              }}
                              className="w-full accent-indigo-500"
                            />
                          </label>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Interval Hold Presets + Slider */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-zinc-300">
                      Trocar a cada (Permanência)
                    </span>
                    <span className="font-mono text-indigo-300 tabular-nums">
                      {value.swapIntervalSec ?? 5}s
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {PIP_SWAP_HOLD_PRESETS.map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => patch({ swapIntervalSec: sec })}
                        className={`rounded-lg border py-1.5 font-mono text-xs font-semibold transition-colors cursor-pointer ${
                          Math.abs((value.swapIntervalSec ?? 5) - sec) < 0.25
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
                      min={1}
                      max={30}
                      step={0.5}
                      value={Math.min(30, Math.max(1, value.swapIntervalSec ?? 5))}
                      onChange={(e) =>
                        patch({ swapIntervalSec: Number(e.target.value) })
                      }
                      className="flex-1 accent-indigo-500"
                    />
                    <input
                      type="number"
                      min={1}
                      max={60}
                      step={1}
                      value={value.swapIntervalSec ?? 5}
                      onChange={(e) => {
                        const next = Math.max(1, Math.min(60, Number(e.target.value) || 5));
                        patch({ swapIntervalSec: next });
                      }}
                      aria-label="Intervalo de troca em segundos"
                      className="w-14 rounded-md border border-zinc-800 bg-[#121216] px-2 py-1 text-center font-mono text-xs text-zinc-200 tabular-nums focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <p className="text-[10px] text-zinc-500">
                    Fica em cada estado por {value.swapIntervalSec ?? 5}s, faz a transição suave e alterna em loop contínuo.
                  </p>
                </div>

                {/* Transition Speed, Big Share & Easing */}
                <div className="grid grid-cols-2 gap-2">
                  <label className="block text-[10px] text-zinc-400">
                    <span className="mb-0.5 flex justify-between">
                      <span>Transição</span>
                      <span className="font-mono text-zinc-200 tabular-nums">
                        {(value.swapTransitionSec ?? 0.85).toFixed(2)}s
                      </span>
                    </span>
                    <input
                      type="range"
                      min={0.2}
                      max={2.5}
                      step={0.05}
                      value={value.swapTransitionSec ?? 0.85}
                      onChange={(e) =>
                        patch({ swapTransitionSec: Number(e.target.value) })
                      }
                      className="w-full accent-indigo-500"
                    />
                  </label>

                  {(value.swapStyle ?? 'floating_cards') !== 'pip_corner' &&
                    (value.swapStyle ?? 'floating_cards') !== 'custom' && (
                      <label className="block text-[10px] text-zinc-400">
                        <span className="mb-0.5 flex justify-between">
                          <span>Tamanho do Grande</span>
                          <span className="font-mono text-zinc-200 tabular-nums">
                            {Math.round((value.swapBigShare ?? 0.68) * 100)}%
                          </span>
                        </span>
                        <input
                          type="range"
                          min={0.55}
                          max={0.8}
                          step={0.01}
                          value={value.swapBigShare ?? 0.68}
                          onChange={(e) =>
                            patch({ swapBigShare: Number(e.target.value) })
                          }
                          className="w-full accent-indigo-500"
                        />
                      </label>
                    )}
                </div>

                <label className="block text-[10px] text-zinc-400">
                  <span className="mb-1 block font-medium text-zinc-300">
                    Suavidade (Easing)
                  </span>
                  <select
                    value={value.swapEasing ?? 'ease-in-out'}
                    onChange={(e) =>
                      patch({ swapEasing: e.target.value as DynamicLayoutEasing })
                    }
                    className="w-full rounded border border-zinc-800 bg-[#121216] px-2 py-1 text-[11px] text-zinc-100 focus:border-indigo-500 focus:outline-none"
                  >
                    {SWAP_EASING_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            ) : (
              <>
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
                    Desce até a base e sobe de volta ao topo na mesma velocidade a cada {value.cycleDurationSec}s.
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
              </>
            )}
          </div>
        )}
      </div>

      {/* Position & Size (hidden in Layout Livre custom mode where Estado A & B define exact positions) */}
      {!isSwapFocusCustom && (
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
      )}

      {/* Format & Visual Style */}
      <div className="rounded-xl border border-white/[0.08] bg-[#09090B] p-3.5 space-y-3">
        {!isSwapFocusCustom && (
          <>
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
          </>
        )}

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
    </div>
  );
}
