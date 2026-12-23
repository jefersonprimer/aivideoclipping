import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowDownUp,
  ArrowLeftRight,
  ArrowUp,
  Clock,
  Copy,
  Crop,
  Eye,
  Film,
  FlipHorizontal2,
  FlipVertical2,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Minus,
  Move,
  Palette,
  PictureInPicture2,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { getMediaLibraryAssetUrl } from '../../lib/api';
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
  PipVisibilitySyncMode,
  PipVisibilityWindow,
  TimelineMainBackgroundConfig,
} from '../../types/studio';
import {
  type PipSwapPresetId,
  buildDefaultPipSwapCustomStates,
  buildPipSwapPresetStates,
  fitBoxToAspectRatio,
  isPipVisibleAtTime,
  materializePipSwapCustomStates,
  resizeSwapBoxProportionally,
  sanitizePipSwapBoxConfig,
  sanitizePipVisibilityWindows,
} from '../../lib/pipSwapLayout';
import {
  computePipBoxLayout,
  normalizePipHexColor,
  parsePipHexColor,
} from './pipOverlayUtils';
import { BorderTransformControls } from './BorderTransformControls';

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
  imageLibraryItems?: MediaLibraryItem[];
  mainBackground?: TimelineMainBackgroundConfig | null;
  uploadingBgImage?: boolean;
  onChangeMainBackground?: (next: TimelineMainBackgroundConfig | null) => void;
  onUploadBgImage?: (file: File) => void;
  uploadingBorderImage?: boolean;
  onUploadBorderImage?: (file: File) => void;
  editingBorderOnStage?: boolean;
  onToggleEditBorderOnStage?: () => void;
  uploading: boolean;
  uploadProgress?: number;
  clipDurationSec?: number;
  currentRelTimeSec?: number;
  onSeekToRelTime?: (relSec: number) => void;
  selectedTarget?: 'main' | 'pip' | null;
  editSwapState?: 'auto' | 'A' | 'B';
  onChangeEditSwapState?: (next: 'auto' | 'A' | 'B') => void;
  onChange: (next: PipOverlayConfig) => void;
  onUploadFile: (file: File) => void;
  onRemoveVideo: () => void;
  onSelectMainVideo?: (choice: PipVideoChoice) => void;
  onSwapMainAndPip?: () => void;
  onOpenCropPip?: () => void;
  onClearCropPip?: () => void;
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

const SWAP_PRESET_CARDS: Array<{
  id: PipSwapPresetId;
  label: string;
  desc: string;
}> = [
  {
    id: 'webcam_1x1_react_above',
    label: 'Vídeo 1 (1:1) + Vídeo 2 (16:9 acima)',
    desc: 'Vídeo 1 quadrado (1:1) com Vídeo 2 em 16:9 posicionado acima',
  },
  {
    id: 'react_16x9_webcam_above',
    label: 'Vídeo 2 (1:1 acima) + Vídeo 1 (16:9)',
    desc: 'Vídeo 1 em 16:9 com Vídeo 2 em 1:1 posicionado acima',
  },
  {
    id: 'fullscreen_pip',
    label: 'Tela Cheia + Janela PiP 1:1',
    desc: 'Um vídeo preenche tudo e o outro flutua por cima no canto',
  },
  {
    id: 'cards_stacked',
    label: 'Cartões Dinâmicos (1:1 ↔ 16:9)',
    desc: 'Os dois cartões lado a lado/empilhados alternando tamanho',
  },
];

export function PipOverlayPanel({
  value,
  aspectRatio,
  projectMedia,
  mainVideoInfo,
  libraryVideos = [],
  imageLibraryItems = [],
  mainBackground = null,
  uploadingBgImage = false,
  onChangeMainBackground,
  onUploadBgImage,
  uploadingBorderImage = false,
  onUploadBorderImage,
  editingBorderOnStage = false,
  onToggleEditBorderOnStage,
  uploading,
  uploadProgress = 0,
  clipDurationSec,
  currentRelTimeSec = 0,
  onSeekToRelTime,
  selectedTarget = null,
  editSwapState = 'A',
  onChangeEditSwapState,
  onChange,
  onUploadFile,
  onRemoveVideo,
  onSelectMainVideo,
  onSwapMainAndPip,
  onOpenCropPip,
  onClearCropPip,
}: PipOverlayPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const bgFileInputRef = useRef<HTMLInputElement | null>(null);
  const borderFileInputRef = useRef<HTMLInputElement | null>(null);
  const normalizedBorderColor = normalizePipHexColor(value.borderColor, '#FFFFFF');
  const [borderColorInput, setBorderColorInput] = useState(normalizedBorderColor);
  const [borderMode, setBorderMode] = useState<'color' | 'png'>(
    value.borderImageRelativePath ? 'png' : 'color'
  );

  useEffect(() => {
    setBorderColorInput(normalizePipHexColor(value.borderColor, '#FFFFFF'));
  }, [value.borderColor]);

  useEffect(() => {
    if (value.borderImageRelativePath) {
      setBorderMode('png');
    }
  }, [value.borderImageRelativePath]);

  const pipBorderImageUrl = value.borderImageRelativePath
    ? getMediaLibraryAssetUrl(value.borderImageRelativePath, projectMedia?.id)
    : undefined;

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
  const rawPipSrcW = value.srcWidth ?? projectMedia?.width ?? 1280;
  const rawPipSrcH = value.srcHeight ?? projectMedia?.height ?? 720;
  const pipSrcW = value.crop
    ? Math.max(16, Math.round(rawPipSrcW * value.crop.width))
    : rawPipSrcW;
  const pipSrcH = value.crop
    ? Math.max(16, Math.round(rawPipSrcH * value.crop.height))
    : rawPipSrcH;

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

  const enterCustomFromCurrentStyle = () => {
    const durationSec =
      clipDurationSec ??
      mainVideoInfo?.durationSec ??
      projectMedia?.durationSec ??
      15;
    const { stateA, stateB } = materializePipSwapCustomStates({
      pip: value,
      outW: canvasDims.w,
      outH: canvasDims.h,
      mainSrcW,
      mainSrcH,
      pipSrcW,
      pipSrcH,
      durationSec,
    });
    patch({
      swapStyle: 'custom',
      swapStateA: stateA,
      swapStateB: stateB,
    });
    if (editSwapState === 'auto') {
      onChangeEditSwapState?.('A');
    }
  };

  const applySwapPreset = (presetId: PipSwapPresetId) => {
    const { stateA, stateB } = buildPipSwapPresetStates({
      presetId,
      outW: canvasDims.w,
      outH: canvasDims.h,
      mainSrcW,
      mainSrcH,
      pipSrcW,
      pipSrcH,
      borderRadius: value.borderRadius ?? 16,
    });
    patch({
      enabled: true,
      animationEnabled: true,
      animationMode: 'swap_focus',
      swapStyle: 'custom',
      swapStateA: stateA,
      swapStateB: stateB,
    });
    if (editSwapState === 'auto') {
      onChangeEditSwapState?.('A');
    }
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
    const isSameVideo = choice.relativePath === value.videoRelativePath;
    patch({
      enabled: true,
      videoRelativePath: choice.relativePath,
      originalFilename: choice.originalFilename,
      srcWidth: choice.width,
      srcHeight: choice.height,
      durationSec: choice.durationSec,
      hasAudio: choice.hasAudio,
      ...(isSameVideo ? {} : { crop: null }),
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

              {onOpenCropPip && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onOpenCropPip}
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                      value.crop
                        ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-200 hover:bg-indigo-500/25'
                        : 'border-zinc-800 bg-[#141418] text-zinc-200 hover:bg-zinc-800'
                    }`}
                  >
                    <Crop className="h-3.5 w-3.5" />
                    <span>
                      {value.crop ? 'Editar recorte (Crop)' : 'Recortar vídeo (Crop)'}
                    </span>
                  </button>
                  {value.crop && (
                    <button
                      type="button"
                      title="Remover recorte do vídeo PiP"
                      onClick={() =>
                        onClearCropPip ? onClearCropPip() : patch({ crop: null })
                      }
                      className="inline-flex items-center justify-center rounded-lg border border-zinc-800 bg-[#141418] px-2.5 py-1.5 text-xs font-medium text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              )}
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

      {/* Optional PiP Visibility Windows Section (Intro/Gaps Main-Only Mode) */}
      {(() => {
        const effClipDur = Math.max(
          1,
          clipDurationSec ?? mainVideoInfo?.durationSec ?? projectMedia?.durationSec ?? 15
        );
        const playheadClamped = Math.max(0, Math.min(effClipDur, currentRelTimeSec));
        const visEnabled = Boolean(value.visibilityWindowEnabled);
        const visWindows = value.visibilityWindows ?? [];
        const visibleNow = isPipVisibleAtTime(value, playheadClamped, effClipDur);
        const syncMode: PipVisibilitySyncMode =
          value.visibilitySyncMode === 'from_window_start'
            ? 'from_window_start'
            : 'sync_with_main';

        const makeDefaultWindow = (): PipVisibilityWindow => {
          const suggestedStart =
            playheadClamped > 0.25 && playheadClamped < effClipDur - 0.35
              ? Number(playheadClamped.toFixed(1))
              : Number(Math.min(2, effClipDur * 0.2).toFixed(1));
          const suggestedEnd = Number(effClipDur.toFixed(1));
          return {
            id: `pip-win-${Date.now()}`,
            startSec: suggestedStart,
            endSec: Math.max(Number((suggestedStart + 0.5).toFixed(1)), suggestedEnd),
          };
        };

        const addWindowFromPlayhead = () => {
          const start =
            playheadClamped < effClipDur - 0.3
              ? Number(playheadClamped.toFixed(1))
              : Number(Math.max(0, effClipDur - 2).toFixed(1));
          const end = Number(effClipDur.toFixed(1));
          const nextWin: PipVisibilityWindow = {
            id: `pip-win-${Date.now()}-${visWindows.length + 1}`,
            startSec: start,
            endSec: Math.max(Number((start + 0.5).toFixed(1)), end),
          };
          const nextList = sanitizePipVisibilityWindows([...visWindows, nextWin], effClipDur);
          patch({
            visibilityWindowEnabled: true,
            visibilityWindows: nextList.length > 0 ? nextList : [...visWindows, nextWin],
          });
        };

        const updateWindowAt = (
          idx: number,
          field: 'startSec' | 'endSec',
          rawVal: number
        ) => {
          const safeVal = Number.isFinite(rawVal) ? Math.max(0, Math.min(effClipDur, rawVal)) : 0;
          const next = visWindows.map((w, i) => {
            if (i !== idx) return w;
            if (field === 'startSec') {
              const s = Math.min(safeVal, Math.max(0, w.endSec - 0.1));
              return { ...w, startSec: Number(s.toFixed(2)) };
            }
            const e = Math.max(safeVal, Math.min(effClipDur, w.startSec + 0.1));
            return { ...w, endSec: Number(e.toFixed(2)) };
          });
          patch({ visibilityWindows: next });
        };

        const removeWindowAt = (idx: number) => {
          patch({ visibilityWindows: visWindows.filter((_, i) => i !== idx) });
        };

        return (
          <div className="rounded-xl border border-white/[0.08] bg-[#09090B] p-3.5 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                  <Eye className="h-3.5 w-3.5 text-indigo-400" />
                  <span>Quando mostrar o PiP (Opcional)</span>
                </div>
                <p className="text-[11px] leading-snug text-zinc-400">
                  Mostre só o vídeo principal na tela e revele o PiP apenas nos trechos escolhidos (ex: após a fala inicial).
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={visEnabled}
                onClick={() => {
                  if (!visEnabled) {
                    const seeded =
                      visWindows.length > 0
                        ? sanitizePipVisibilityWindows(visWindows, effClipDur)
                        : [makeDefaultWindow()];
                    patch({
                      visibilityWindowEnabled: true,
                      visibilityWindows: seeded,
                    });
                  } else {
                    patch({ visibilityWindowEnabled: false });
                  }
                }}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  visEnabled ? 'bg-indigo-600' : 'bg-zinc-700'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                    visEnabled ? 'translate-x-4.5' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {visEnabled && (
              <div className="space-y-3 border-t border-white/[0.06] pt-3">
                <div className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#121216] px-2.5 py-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Clock className="h-3 w-3 text-zinc-400 shrink-0" />
                    <span className="font-mono text-[10px] text-zinc-300 tabular-nums">
                      Agulha: {playheadClamped.toFixed(1)}s
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[9px] font-semibold shrink-0 ${
                        visibleNow
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {visibleNow ? 'PiP Visível' : 'Só Principal'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={addWindowFromPlayhead}
                    className="inline-flex items-center gap-1 rounded border border-indigo-500/40 bg-indigo-500/15 px-2 py-0.5 text-[10px] font-medium text-indigo-200 hover:bg-indigo-500/25 transition-colors cursor-pointer shrink-0"
                  >
                    <Plus className="h-2.5 w-2.5" />
                    <span>Trecho da agulha</span>
                  </button>
                </div>

                {visWindows.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-zinc-800 bg-[#121216]/70 px-3 py-2.5 text-center space-y-1.5">
                    <p className="text-[11px] text-zinc-400">
                      Nenhum trecho adicionado — só o vídeo principal será exibido.
                    </p>
                    <button
                      type="button"
                      onClick={addWindowFromPlayhead}
                      className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-indigo-500 cursor-pointer"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Mostrar PiP a partir de {playheadClamped.toFixed(1)}s</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {visWindows.map((win, idx) => (
                      <div
                        key={win.id || `win-${idx}`}
                        className="rounded-lg border border-zinc-800 bg-[#121216] p-2 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-semibold text-zinc-300">
                            Trecho #{idx + 1}{' '}
                            <span className="font-mono font-normal text-zinc-500">
                              ({Math.max(0, win.endSec - win.startSec).toFixed(1)}s)
                            </span>
                          </span>
                          <div className="flex items-center gap-1">
                            {onSeekToRelTime && (
                              <button
                                type="button"
                                onClick={() => onSeekToRelTime(win.startSec)}
                                title="Mover agulha para o início deste trecho"
                                className="rounded border border-zinc-700 bg-[#09090B] px-1.5 py-0.5 text-[9px] font-medium text-zinc-300 hover:border-indigo-500/50 hover:text-white cursor-pointer"
                              >
                                Ir ({win.startSec.toFixed(1)}s)
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => removeWindowAt(idx)}
                              title="Remover trecho"
                              className="rounded p-1 text-zinc-500 hover:bg-red-950/40 hover:text-red-300 transition-colors cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] text-zinc-400">Início (s)</span>
                              <button
                                type="button"
                                onClick={() => updateWindowAt(idx, 'startSec', playheadClamped)}
                                className="text-[9px] font-medium text-indigo-300 hover:text-indigo-200 cursor-pointer"
                              >
                                Usar agulha
                              </button>
                            </div>
                            <input
                              type="number"
                              min={0}
                              max={Math.max(0.1, effClipDur - 0.1)}
                              step={0.1}
                              value={Number(win.startSec.toFixed(2))}
                              onChange={(e) =>
                                updateWindowAt(idx, 'startSec', parseFloat(e.target.value))
                              }
                              className="w-full rounded border border-zinc-700 bg-[#09090B] px-2 py-1 font-mono text-[11px] text-zinc-100 focus:border-indigo-500 focus:outline-none"
                            />
                          </div>
                          <div className="space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] text-zinc-400">Fim (s)</span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => updateWindowAt(idx, 'endSec', playheadClamped)}
                                  className="text-[9px] font-medium text-indigo-300 hover:text-indigo-200 cursor-pointer"
                                >
                                  Agulha
                                </button>
                                <button
                                  type="button"
                                  onClick={() => updateWindowAt(idx, 'endSec', effClipDur)}
                                  className="text-[9px] font-medium text-zinc-400 hover:text-zinc-200 cursor-pointer"
                                >
                                  Fim
                                </button>
                              </div>
                            </div>
                            <input
                              type="number"
                              min={0.1}
                              max={effClipDur}
                              step={0.1}
                              value={Number(win.endSec.toFixed(2))}
                              onChange={(e) =>
                                updateWindowAt(idx, 'endSec', parseFloat(e.target.value))
                              }
                              className="w-full rounded border border-zinc-700 bg-[#09090B] px-2 py-1 font-mono text-[11px] text-zinc-100 focus:border-indigo-500 focus:outline-none"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-1">
                  <span className="block text-[10px] font-medium text-zinc-300">
                    Reprodução do vídeo PiP ao aparecer
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => patch({ visibilitySyncMode: 'sync_with_main' })}
                      className={`rounded-md border py-1.5 px-2 text-[10px] font-medium transition-colors cursor-pointer ${
                        syncMode === 'sync_with_main'
                          ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                          : 'border-zinc-800 bg-[#121216] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Sincronizado c/ clipe
                    </button>
                    <button
                      type="button"
                      onClick={() => patch({ visibilitySyncMode: 'from_window_start' })}
                      className={`rounded-md border py-1.5 px-2 text-[10px] font-medium transition-colors cursor-pointer ${
                        syncMode === 'from_window_start'
                          ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                          : 'border-zinc-800 bg-[#121216] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Começar do zero (0s)
                    </button>
                  </div>
                  <p className="text-[10px] text-zinc-500">
                    {syncMode === 'from_window_start'
                      ? 'O vídeo PiP aguarda no início (0s) até chegar no momento do primeiro trecho.'
                      : 'O vídeo PiP segue o tempo do clipe e aparece já no ponto sincronizado.'}
                  </p>
                </div>
              </div>
            )}
          </div>
        );
      })()}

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
                animationMode: value.animationMode ?? 'vertical_bounce',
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
                            enterCustomFromCurrentStyle();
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

                {/* Quick Layout Presets (works from any mode -> opens Layout Livre ready to fine-tune) */}
                <div className="space-y-1.5 rounded-lg border border-white/[0.07] bg-[#121216] p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-zinc-200">
                      <Sparkles className="h-3 w-3 text-indigo-400" />
                      <span>Modelos Prontos (1:1 / 16:9 / Sobrepôr)</span>
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {SWAP_PRESET_CARDS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        title={preset.desc}
                        onClick={() => applySwapPreset(preset.id)}
                        className="rounded-md border border-zinc-800 bg-[#09090B] px-2 py-1.5 text-left text-[10px] leading-tight font-medium text-zinc-200 hover:border-indigo-500/60 hover:bg-indigo-500/10 transition-colors cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                {(value.swapStyle ?? 'floating_cards') !== 'custom' && (
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      onClick={enterCustomFromCurrentStyle}
                      className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3 py-2 text-[11px] font-semibold text-indigo-200 hover:bg-indigo-500/25 transition-colors cursor-pointer"
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                      <span>
                        {selectedTarget === 'main'
                          ? 'Ajustar Vídeo 1 (Tamanho, 1:1 / 16:9 e Camadas)'
                          : selectedTarget === 'pip'
                            ? 'Ajustar Vídeo 2 (Tamanho, 1:1 / 16:9 e Camadas)'
                            : 'Ajustar Tamanhos, 1:1 / 16:9 e Camadas (Vídeo 1 e 2)'}
                      </span>
                    </button>

                    {/* Initial Big Focus */}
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
                    <div className="grid grid-cols-3 gap-1">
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
                          {activeCustomStateKey === 'swapStateA' ? 'Copiar A→B' : 'Copiar B→A'}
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
                        <span>Inverter A↔B</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const { stateA, stateB } = ensureCustomStates(value);
                          const st = activeCustomStateKey === 'swapStateB' ? stateB : stateA;
                          const swapped: PipSwapCustomState = {
                            main: { ...st.pip },
                            pip: { ...st.main },
                          };
                          patch({
                            swapStateA: activeCustomStateKey === 'swapStateA' ? swapped : stateA,
                            swapStateB: activeCustomStateKey === 'swapStateB' ? swapped : stateB,
                          });
                        }}
                        title="Trocar posições e tamanhos entre Vídeo 1 e Vídeo 2 neste estado"
                        className="inline-flex items-center justify-center gap-1 rounded border border-indigo-500/35 bg-indigo-500/10 py-1 text-[10px] text-indigo-200 hover:bg-indigo-500/20 cursor-pointer"
                      >
                        <ArrowLeftRight className="h-2.5 w-2.5" />
                        <span>Trocar 1↔2</span>
                      </button>
                    </div>

                    <p className="text-[10px] leading-snug text-indigo-200/80">
                      Clique e arraste Vídeo 1 ou Vídeo 2 na prévia ao lado para montar o{' '}
                      <strong>{activeCustomStateKey === 'swapStateB' ? 'Estado B' : 'Estado A'}</strong>.
                    </p>

                    {/* Per-video box controls for the active edited state */}
                    {(
                      [
                        {
                          key: 'main' as const,
                          title: 'Vídeo 1 (Principal)',
                          badgeClass: 'text-emerald-300',
                          selectedBorderClass: 'border-emerald-500/60 ring-1 ring-emerald-500/35',
                          selectedPillClass: 'bg-emerald-500/15 text-emerald-300',
                          srcW: mainSrcW,
                          srcH: mainSrcH,
                          box: currentEditingCustomState.main,
                          otherBox: currentEditingCustomState.pip,
                        },
                        {
                          key: 'pip' as const,
                          title: 'Vídeo 2 (PiP / Webcam)',
                          badgeClass: 'text-indigo-300',
                          selectedBorderClass: 'border-indigo-500/60 ring-1 ring-indigo-500/35',
                          selectedPillClass: 'bg-indigo-500/15 text-indigo-300',
                          srcW: pipSrcW,
                          srcH: pipSrcH,
                          box: currentEditingCustomState.pip,
                          otherBox: currentEditingCustomState.main,
                        },
                      ] as const
                    )
                      .slice()
                      .sort((a, b) => {
                        if (!selectedTarget) return 0;
                        if (a.key === selectedTarget && b.key !== selectedTarget) return -1;
                        if (b.key === selectedTarget && a.key !== selectedTarget) return 1;
                        return 0;
                      })
                      .map((entry) => {
                      const entryZ = entry.box.zIndex ?? (entry.key === 'pip' ? 2 : 1);
                      const otherZ = entry.otherBox.zIndex ?? (entry.key === 'pip' ? 1 : 2);
                      const isFront = entryZ > otherZ || (entry.key === 'pip' && entryZ === otherZ);
                      const maxX = Math.max(0, 1 - entry.box.width);
                      const maxY = Math.max(0, 1 - entry.box.height);
                      const isCardSelected = selectedTarget === entry.key;

                      return (
                        <div
                          key={entry.key}
                          className={`space-y-2 rounded-md border bg-[#0B0B0F] p-2.5 transition-colors ${
                            isCardSelected
                              ? entry.selectedBorderClass
                              : 'border-white/[0.08]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className={`text-[10px] font-semibold uppercase tracking-wide truncate ${entry.badgeClass}`}>
                                {entry.title}
                              </span>
                              {isCardSelected && (
                                <span className={`rounded px-1.5 py-0.5 text-[9px] font-medium shrink-0 ${entry.selectedPillClass}`}>
                                  Selecionado
                                </span>
                              )}
                            </div>
                            <div className="inline-flex items-center rounded border border-zinc-800 bg-[#121216] p-0.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => setFrontLayer(entry.key)}
                                title="Trazer este vídeo para cima (na frente do outro)"
                                className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[9px] font-medium cursor-pointer ${
                                  isFront
                                    ? 'bg-indigo-600 text-white'
                                    : 'text-zinc-400 hover:text-zinc-200'
                                }`}
                              >
                                <ArrowUp className="h-2.5 w-2.5" />
                                <span>Por cima</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setFrontLayer(entry.key === 'main' ? 'pip' : 'main')}
                                title="Enviar este vídeo para baixo (atrás do outro)"
                                className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[9px] font-medium cursor-pointer ${
                                  !isFront
                                    ? 'bg-indigo-600 text-white'
                                    : 'text-zinc-400 hover:text-zinc-200'
                                }`}
                              >
                                <ArrowDown className="h-2.5 w-2.5" />
                                <span>Por baixo</span>
                              </button>
                            </div>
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

                          {/* Proportional Scale (- / slider / +) preserving selected aspect ratio */}
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[10px] text-zinc-400">
                              <span>Tamanho proporcional (Diminuir ↔ Aumentar)</span>
                              <span className="font-mono text-zinc-200 tabular-nums">
                                {Math.round(entry.box.width * 100)}%
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                title="Diminuir"
                                onClick={() =>
                                  updateCustomBox(entry.key, (b) =>
                                    resizeSwapBoxProportionally({
                                      box: b,
                                      nextWidth: Math.max(0.08, b.width - 0.06),
                                      canvasWidth: canvasDims.w,
                                      canvasHeight: canvasDims.h,
                                      srcWidth: entry.srcW,
                                      srcHeight: entry.srcH,
                                    })
                                  )
                                }
                                className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-zinc-800 bg-[#121216] text-zinc-300 hover:bg-zinc-800 cursor-pointer"
                              >
                                <Minus className="h-3 w-3" />
                              </button>
                              <input
                                type="range"
                                min={0.08}
                                max={1}
                                step={0.01}
                                value={entry.box.width}
                                onChange={(e) => {
                                  const nextW = Number(e.target.value);
                                  updateCustomBox(entry.key, (b) =>
                                    resizeSwapBoxProportionally({
                                      box: b,
                                      nextWidth: nextW,
                                      canvasWidth: canvasDims.w,
                                      canvasHeight: canvasDims.h,
                                      srcWidth: entry.srcW,
                                      srcHeight: entry.srcH,
                                    })
                                  );
                                }}
                                className="flex-1 accent-indigo-500"
                              />
                              <button
                                type="button"
                                title="Aumentar"
                                onClick={() =>
                                  updateCustomBox(entry.key, (b) =>
                                    resizeSwapBoxProportionally({
                                      box: b,
                                      nextWidth: Math.min(1, b.width + 0.06),
                                      canvasWidth: canvasDims.w,
                                      canvasHeight: canvasDims.h,
                                      srcWidth: entry.srcW,
                                      srcHeight: entry.srcH,
                                    })
                                  )
                                }
                                className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-zinc-800 bg-[#121216] text-zinc-300 hover:bg-zinc-800 cursor-pointer"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                            </div>
                          </div>

                          {/* Quick vertical & fullscreen positioning */}
                          <div className="grid grid-cols-4 gap-1">
                            {(
                              [
                                { id: 'top', label: 'Acima' },
                                { id: 'middle', label: 'Centro' },
                                { id: 'bottom', label: 'Abaixo' },
                                { id: 'full', label: 'Cheia' },
                              ] as const
                            ).map((posOpt) => (
                              <button
                                key={`${entry.key}-pos-${posOpt.id}`}
                                type="button"
                                onClick={() => {
                                  updateCustomBox(entry.key, (b) => {
                                    if (posOpt.id === 'full') {
                                      return {
                                        ...b,
                                        x: 0,
                                        y: 0,
                                        width: 1,
                                        height: 1,
                                        aspectRatio: 'free',
                                      };
                                    }
                                    const boxMaxX = Math.max(0, 1 - b.width);
                                    const boxMaxY = Math.max(0, 1 - b.height);
                                    const nextY =
                                      posOpt.id === 'top'
                                        ? Math.min(0.04, boxMaxY)
                                        : posOpt.id === 'bottom'
                                          ? Math.max(0, boxMaxY - Math.min(0.04, boxMaxY))
                                          : boxMaxY / 2;
                                    const nextX = posOpt.id === 'middle' ? boxMaxX / 2 : b.x;
                                    return {
                                      ...b,
                                      x: Number(nextX.toFixed(3)),
                                      y: Number(nextY.toFixed(3)),
                                    };
                                  });
                                }}
                                className="rounded border border-zinc-800 bg-[#121216] py-1 text-[9px] font-medium text-zinc-300 hover:bg-zinc-800 cursor-pointer"
                              >
                                {posOpt.label}
                              </button>
                            ))}
                          </div>

                          {/* Width & Height sliders */}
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
                                min={0.08}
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
                                min={0.08}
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

                          {/* Position X & Y sliders */}
                          <div className="grid grid-cols-2 gap-2">
                            <label className="block text-[10px] text-zinc-400">
                              <span className="flex justify-between">
                                <span>Posição X</span>
                                <span className="font-mono text-zinc-200 tabular-nums">
                                  {Math.round(entry.box.x * 100)}%
                                </span>
                              </span>
                              <input
                                type="range"
                                min={0}
                                max={Number(Math.max(0.01, maxX).toFixed(3))}
                                step={0.01}
                                value={Math.min(maxX, entry.box.x)}
                                disabled={maxX <= 0.005}
                                onChange={(e) => {
                                  const nextX = Number(e.target.value);
                                  updateCustomBox(entry.key, (b) => ({
                                    ...b,
                                    x: Math.min(Math.max(0, 1 - b.width), nextX),
                                  }));
                                }}
                                className="w-full accent-indigo-500 disabled:opacity-40"
                              />
                            </label>

                            <label className="block text-[10px] text-zinc-400">
                              <span className="flex justify-between">
                                <span>Posição Y</span>
                                <span className="font-mono text-zinc-200 tabular-nums">
                                  {Math.round(entry.box.y * 100)}%
                                </span>
                              </span>
                              <input
                                type="range"
                                min={0}
                                max={Number(Math.max(0.01, maxY).toFixed(3))}
                                step={0.01}
                                value={Math.min(maxY, entry.box.y)}
                                disabled={maxY <= 0.005}
                                onChange={(e) => {
                                  const nextY = Number(e.target.value);
                                  updateCustomBox(entry.key, (b) => ({
                                    ...b,
                                    y: Math.min(Math.max(0, 1 - b.height), nextY),
                                  }));
                                }}
                                className="w-full accent-indigo-500 disabled:opacity-40"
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

                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(value.swapBorderBySize)}
                  onClick={() => {
                    const nextEnabled = !value.swapBorderBySize;
                    patch({
                      swapBorderBySize: nextEnabled,
                      ...(nextEnabled && value.borderWidth === 0 ? { borderWidth: 4 } : {}),
                    });
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                    value.swapBorderBySize
                      ? 'border-indigo-500/60 bg-indigo-500/10 text-zinc-100'
                      : 'border-zinc-800 bg-[#121216] text-zinc-300 hover:border-zinc-700'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium">
                      Borda por tamanho (opcional)
                    </div>
                    <div className="text-[10px] text-zinc-400">
                      Moldura PNG quando pequeno · Borda com cor quando grande
                    </div>
                  </div>
                  <span
                    className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                      value.swapBorderBySize ? 'bg-indigo-500' : 'bg-zinc-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-3 w-3 rounded-full bg-white transition-transform ${
                        value.swapBorderBySize ? 'translate-x-3.5' : 'translate-x-0.5'
                      }`}
                    />
                  </span>
                </button>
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

                  {onOpenCropPip && value.videoRelativePath && (
                    <div className="flex items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={onOpenCropPip}
                        className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                          value.crop
                            ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-200 hover:bg-indigo-500/25'
                            : 'border-zinc-800 bg-[#121216] text-zinc-200 hover:bg-zinc-800'
                        }`}
                      >
                        <Crop className="h-3.5 w-3.5" />
                        <span>
                          {value.crop
                            ? 'Ajustar recorte do PiP (Crop)'
                            : 'Recortar vídeo do PiP (Crop)'}
                        </span>
                      </button>
                      {value.crop && (
                        <button
                          type="button"
                          title="Remover recorte do PiP"
                          onClick={() =>
                            onClearCropPip ? onClearCropPip() : patch({ crop: null })
                          }
                          className="inline-flex items-center justify-center rounded-lg border border-zinc-800 bg-[#121216] px-2.5 py-1.5 text-[11px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors cursor-pointer"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Optional Scene Background (renders behind Video 1 & Video 2 without altering Video 1) */}
      {onChangeMainBackground && (
        <div className="rounded-xl border border-white/[0.08] bg-[#09090B] p-3.5 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                <Palette className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
                <span>Fundo da Cena (Opcional)</span>
              </div>
              <p className="text-[11px] leading-snug text-zinc-400">
                Preencha o fundo atrás dos 2 vídeos com cor ou imagem sem alterar o Vídeo 1.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#121216] p-1 text-[11px]">
            <button
              type="button"
              onClick={() => onChangeMainBackground(null)}
              className={`rounded-md py-1.5 font-medium transition-colors cursor-pointer ${
                !mainBackground || mainBackground.type === 'none'
                  ? 'bg-white text-zinc-950'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Padrão
            </button>
            <button
              type="button"
              onClick={() =>
                onChangeMainBackground({
                  type: 'color',
                  color:
                    mainBackground?.type === 'color' && mainBackground.color
                      ? mainBackground.color
                      : '#18181B',
                })
              }
              className={`rounded-md py-1.5 font-medium transition-colors cursor-pointer ${
                mainBackground?.type === 'color'
                  ? 'bg-white text-zinc-950'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Cor
            </button>
            <button
              type="button"
              onClick={() => {
                if (mainBackground?.type === 'image') return;
                const firstImg = imageLibraryItems[0];
                if (firstImg) {
                  onChangeMainBackground({
                    type: 'image',
                    imageRelativePath: firstImg.relativePath,
                    imageLibraryItemId: firstImg.id,
                    originalFilename: firstImg.originalFilename,
                    fitMode: 'cover',
                    blur: 0,
                  });
                } else {
                  onChangeMainBackground({
                    type: 'image',
                    fitMode: 'cover',
                    blur: 0,
                  });
                }
              }}
              className={`rounded-md py-1.5 font-medium transition-colors cursor-pointer ${
                mainBackground?.type === 'image'
                  ? 'bg-white text-zinc-950'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Imagem
            </button>
          </div>

          {mainBackground?.type === 'color' && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label="Escolher cor de fundo da cena"
                  value={mainBackground.color || '#18181B'}
                  onChange={(e) =>
                    onChangeMainBackground({
                      type: 'color',
                      color: e.target.value.toUpperCase(),
                    })
                  }
                  className="h-8 w-10 cursor-pointer rounded border border-zinc-700 bg-[#121216] p-0.5"
                />
                <input
                  type="text"
                  value={mainBackground.color || '#18181B'}
                  maxLength={7}
                  onChange={(e) =>
                    onChangeMainBackground({
                      type: 'color',
                      color: e.target.value.trim(),
                    })
                  }
                  onBlur={(e) => {
                    const clean = /^#[0-9a-fA-F]{6}$/.test(e.target.value.trim())
                      ? e.target.value.trim().toUpperCase()
                      : '#18181B';
                    onChangeMainBackground({ type: 'color', color: clean });
                  }}
                  className="flex-1 rounded-lg border border-zinc-800 bg-[#121216] px-2.5 py-1.5 font-mono text-xs text-zinc-100 uppercase focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-8 gap-1.5">
                {[
                  '#09090B',
                  '#18181B',
                  '#FFFFFF',
                  '#1E1B4B',
                  '#0F172A',
                  '#3B0764',
                  '#064E3B',
                  '#7F1D1D',
                ].map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    title={swatch}
                    onClick={() =>
                      onChangeMainBackground({ type: 'color', color: swatch })
                    }
                    style={{ backgroundColor: swatch }}
                    className={`h-6 w-full rounded border transition-transform hover:scale-105 cursor-pointer ${
                      mainBackground.color?.toUpperCase() === swatch
                        ? 'border-white ring-1 ring-white'
                        : 'border-white/20'
                    }`}
                  />
                ))}
              </div>
            </div>
          )}

          {mainBackground?.type === 'image' && (
            <div className="space-y-2.5">
              {onUploadBgImage && (
                <>
                  <input
                    ref={bgFileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) onUploadBgImage(file);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    disabled={uploadingBgImage}
                    onClick={() => bgFileInputRef.current?.click()}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-zinc-700 bg-[#121216] px-3 py-2 text-xs font-medium text-zinc-200 hover:border-zinc-500 hover:bg-zinc-900 transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {uploadingBgImage ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Enviando imagem...</span>
                      </>
                    ) : (
                      <>
                        <Upload className="h-3.5 w-3.5" />
                        <span>Enviar imagem de fundo</span>
                      </>
                    )}
                  </button>
                </>
              )}

              {imageLibraryItems.length > 0 ? (
                <div className="grid grid-cols-4 gap-1.5 max-h-32 overflow-y-auto pr-0.5">
                  {imageLibraryItems.map((imgItem) => {
                    const thumbUrl = getMediaLibraryAssetUrl(
                      imgItem.thumbnailRelativePath || imgItem.relativePath,
                      projectMedia?.id
                    );
                    const isActiveImg =
                      mainBackground.imageRelativePath === imgItem.relativePath;
                    return (
                      <button
                        key={imgItem.id}
                        type="button"
                        title={imgItem.originalFilename}
                        onClick={() =>
                          onChangeMainBackground({
                            type: 'image',
                            imageRelativePath: imgItem.relativePath,
                            imageLibraryItemId: imgItem.id,
                            originalFilename: imgItem.originalFilename,
                            fitMode: mainBackground.fitMode ?? 'cover',
                            blur: mainBackground.blur ?? 0,
                          })
                        }
                        className={`relative aspect-square overflow-hidden rounded-md border bg-[#121216] cursor-pointer ${
                          isActiveImg
                            ? 'border-white ring-1 ring-white'
                            : 'border-zinc-800 hover:border-zinc-600'
                        }`}
                      >
                        {thumbUrl ? (
                          <img
                            src={thumbUrl}
                            alt={imgItem.originalFilename}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <ImageIcon className="m-auto h-4 w-4 text-zinc-500" />
                        )}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[11px] text-zinc-500">
                  Nenhuma imagem na biblioteca ainda. Envie uma imagem acima para usar como fundo.
                </p>
              )}

              {mainBackground.imageRelativePath && (
                <div className="space-y-2 border-t border-white/[0.06] pt-2.5">
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onChangeMainBackground({
                          ...mainBackground,
                          fitMode: 'cover',
                        })
                      }
                      className={`rounded-md border py-1 text-[11px] font-medium cursor-pointer ${
                        (mainBackground.fitMode ?? 'cover') === 'cover'
                          ? 'border-indigo-500 bg-indigo-500/15 text-indigo-300'
                          : 'border-zinc-800 bg-[#121216] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Preencher
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onChangeMainBackground({
                          ...mainBackground,
                          fitMode: 'contain',
                        })
                      }
                      className={`rounded-md border py-1 text-[11px] font-medium cursor-pointer ${
                        mainBackground.fitMode === 'contain'
                          ? 'border-indigo-500 bg-indigo-500/15 text-indigo-300'
                          : 'border-zinc-800 bg-[#121216] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Ajustar
                    </button>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-zinc-400">
                      <span>Desfoque do fundo</span>
                      <span className="font-mono text-zinc-200 tabular-nums">
                        {mainBackground.blur ?? 0}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={20}
                      step={1}
                      value={mainBackground.blur ?? 0}
                      onChange={(e) =>
                        onChangeMainBackground({
                          ...mainBackground,
                          blur: Number(e.target.value),
                        })
                      }
                      className="w-full accent-indigo-500 cursor-pointer"
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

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

          {!(value.animationEnabled && value.animationMode === 'swap_focus') && (
            <div className="space-y-1.5 border-t border-white/[0.06] pt-2.5">
              <span className="block text-[11px] font-medium text-zinc-300">
                Ordem da camada (PiP vs Mídia / Chat)
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => patch({ layerOrder: 'above_overlays' })}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg border py-1.5 px-2 text-[11px] font-medium transition-colors cursor-pointer ${
                    (value.layerOrder ?? 'above_overlays') !== 'below_overlays'
                      ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                      : 'border-zinc-800 bg-[#121216] text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <ArrowUp className="h-3 w-3 shrink-0" />
                  <span>Por cima</span>
                </button>
                <button
                  type="button"
                  onClick={() => patch({ layerOrder: 'below_overlays' })}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg border py-1.5 px-2 text-[11px] font-medium transition-colors cursor-pointer ${
                    value.layerOrder === 'below_overlays'
                      ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                      : 'border-zinc-800 bg-[#121216] text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <ArrowDown className="h-3 w-3 shrink-0" />
                  <span>Por baixo</span>
                </button>
              </div>
              <p className="text-[10px] leading-snug text-zinc-500">
                {(value.layerOrder ?? 'above_overlays') !== 'below_overlays'
                  ? 'Na prévia e no vídeo final, o PiP fica por cima de overlays como o chat.'
                  : 'Na prévia e no vídeo final, overlays como o chat ficam por cima do PiP.'}
              </p>
            </div>
          )}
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
          </>
        )}

        <div className="space-y-2">
          {(() => {
            const isDualBorderBySize = Boolean(
              value.animationEnabled &&
                value.animationMode === 'swap_focus' &&
                value.swapBorderBySize
            );
            const showPngPanel =
              isDualBorderBySize ||
              borderMode === 'png' ||
              Boolean(value.borderImageRelativePath);
            const showColorPanel = isDualBorderBySize || !showPngPanel;

            const pngSection = (
              <div className="space-y-2 rounded-lg border border-zinc-800/80 bg-[#121216] p-2.5">
                {isDualBorderBySize && (
                  <div className="flex items-center justify-between text-[10px] font-medium text-indigo-300">
                    <span>Moldura PNG (quando o PiP estiver pequeno)</span>
                  </div>
                )}
                <input
                  ref={borderFileInputRef}
                  type="file"
                  accept="image/png,image/webp,image/gif,image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file && onUploadBorderImage) {
                      onUploadBorderImage(file);
                    }
                    e.target.value = '';
                  }}
                />
                {value.borderImageRelativePath ? (
                  <div className="flex items-center gap-2 rounded-md border border-indigo-500/35 bg-[#09090B] p-1.5">
                    <div className="h-9 w-9 shrink-0 overflow-hidden rounded border border-zinc-800 bg-zinc-900">
                      {pipBorderImageUrl ? (
                        <img
                          src={pipBorderImageUrl}
                          alt={value.borderImageFilename || 'Moldura PNG'}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <ImageIcon className="m-auto h-4 w-4 text-zinc-500" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[11px] font-medium text-zinc-100">
                        {value.borderImageFilename || 'Moldura PNG'}
                      </p>
                      <p className="text-[10px] text-zinc-500">
                        {isDualBorderBySize
                          ? 'Aplicada quando o PiP estiver pequeno'
                          : 'Aplicada sobre a borda do PiP'}
                      </p>
                    </div>
                    <button
                      type="button"
                      title="Remover moldura PNG"
                      onClick={() => {
                        patch({
                          borderImageRelativePath: '',
                          borderImageFilename: '',
                          borderImageTransform: undefined,
                        });
                        if (!isDualBorderBySize) {
                          setBorderMode('color');
                        }
                      }}
                      className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-red-300 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : null}

                <button
                  type="button"
                  disabled={uploadingBorderImage || !onUploadBorderImage}
                  onClick={() => borderFileInputRef.current?.click()}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-zinc-700 bg-[#09090B] px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 hover:border-indigo-400 hover:text-white transition-colors cursor-pointer disabled:opacity-60"
                >
                  {uploadingBorderImage ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Enviando PNG...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="h-3.5 w-3.5" />
                      <span>
                        {value.borderImageRelativePath ? 'Trocar PNG da borda' : 'Enviar PNG de borda'}
                      </span>
                    </>
                  )}
                </button>

                {imageLibraryItems.length > 0 && (
                  <div className="space-y-1">
                    <span className="block text-[10px] text-zinc-500">
                      Ou escolha da biblioteca de imagens:
                    </span>
                    <div className="grid grid-cols-4 gap-1.5 max-h-28 overflow-y-auto pr-0.5">
                      {imageLibraryItems.map((imgItem) => {
                        const thumbUrl = getMediaLibraryAssetUrl(
                          imgItem.thumbnailRelativePath || imgItem.relativePath,
                          projectMedia?.id
                        );
                        const isActiveBorder =
                          value.borderImageRelativePath === imgItem.relativePath;
                        return (
                          <button
                            key={imgItem.id}
                            type="button"
                            title={imgItem.originalFilename}
                            onClick={() =>
                              patch({
                                borderImageRelativePath: imgItem.relativePath,
                                borderImageFilename: imgItem.originalFilename,
                                ...(value.videoRelativePath ? { enabled: true } : {}),
                              })
                            }
                            className={`relative aspect-square overflow-hidden rounded-md border bg-[#09090B] cursor-pointer ${
                              isActiveBorder
                                ? 'border-indigo-400 ring-1 ring-indigo-400'
                                : 'border-zinc-800 hover:border-zinc-600'
                            }`}
                          >
                            {thumbUrl ? (
                              <img
                                src={thumbUrl}
                                alt={imgItem.originalFilename}
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-contain"
                              />
                            ) : (
                              <ImageIcon className="m-auto h-4 w-4 text-zinc-500" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {value.borderImageRelativePath && (
                  <BorderTransformControls
                    value={value.borderImageTransform}
                    accent="indigo"
                    editingOnStage={editingBorderOnStage}
                    onToggleStageEdit={onToggleEditBorderOnStage}
                    onChange={(nextTx) => patch({ borderImageTransform: nextTx })}
                  />
                )}
              </div>
            );

            const colorSection = (
              <div className={isDualBorderBySize ? 'space-y-2 rounded-lg border border-zinc-800/80 bg-[#121216] p-2.5' : 'space-y-2'}>
                {isDualBorderBySize && (
                  <div className="flex items-center justify-between text-[10px] font-medium text-indigo-300">
                    <span>Borda com Cor (quando o PiP estiver grande)</span>
                  </div>
                )}
                <div className="flex items-center justify-between text-[11px] text-zinc-400">
                  <span>Espessura</span>
                  <span className="font-mono text-zinc-200 tabular-nums">
                    {value.borderWidth}px
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={24}
                  step={1}
                  value={value.borderWidth}
                  onChange={(e) => patch({ borderWidth: Number(e.target.value) })}
                  className="w-full accent-indigo-500"
                />
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Escolher cor hexadecimal da borda do PiP"
                    value={normalizedBorderColor}
                    onChange={(e) => {
                      const nextHex = e.target.value.toUpperCase();
                      setBorderColorInput(nextHex);
                      patch({
                        borderColor: nextHex,
                        borderWidth: value.borderWidth === 0 ? 4 : value.borderWidth,
                      });
                    }}
                    className="h-7 w-9 shrink-0 cursor-pointer rounded border border-zinc-700 bg-[#121216] p-0.5"
                  />
                  <input
                    type="text"
                    aria-label="Código hexadecimal da borda do PiP"
                    placeholder="#FFFFFF"
                    maxLength={7}
                    value={borderColorInput}
                    onChange={(e) => {
                      const raw = e.target.value.toUpperCase();
                      setBorderColorInput(raw);
                      const fullHex = parsePipHexColor(raw, false);
                      if (fullHex) {
                        patch({
                          borderColor: fullHex,
                          borderWidth: value.borderWidth === 0 ? 4 : value.borderWidth,
                        });
                      }
                    }}
                    onBlur={() => {
                      const resolved = parsePipHexColor(borderColorInput, true);
                      if (resolved) {
                        setBorderColorInput(resolved);
                        if (resolved !== normalizedBorderColor) {
                          patch({
                            borderColor: resolved,
                            borderWidth: value.borderWidth === 0 ? 4 : value.borderWidth,
                          });
                        }
                      } else {
                        setBorderColorInput(normalizedBorderColor);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.currentTarget.blur();
                      }
                    }}
                    className="w-24 rounded-md border border-zinc-800 bg-[#121216] px-2 py-1 font-mono text-[11px] text-zinc-100 uppercase focus:border-indigo-500 focus:outline-none"
                  />
                  <div className="flex flex-1 items-center justify-end gap-1">
                    {BORDER_COLOR_SWATCHES.map((swatch) => (
                      <button
                        key={swatch}
                        type="button"
                        title={swatch}
                        aria-label={`Cor da borda ${swatch}`}
                        onClick={() => {
                          setBorderColorInput(swatch);
                          patch({
                            borderColor: swatch,
                            borderWidth: value.borderWidth === 0 ? 4 : value.borderWidth,
                          });
                        }}
                        style={{ backgroundColor: swatch }}
                        className={`h-4 w-4 rounded-full border transition-transform cursor-pointer ${
                          normalizedBorderColor === swatch
                            ? 'scale-110 border-indigo-400 ring-1 ring-indigo-400'
                            : 'border-zinc-600'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              </div>
            );

            return (
              <>
                <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
                  <span>Borda</span>
                  {isDualBorderBySize ? (
                    <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-medium text-indigo-300">
                      PNG pequeno · Cor grande
                    </span>
                  ) : (
                    <div className="grid grid-cols-2 gap-1 rounded-md bg-[#121216] p-0.5 text-[10px]">
                      <button
                        type="button"
                        onClick={() => {
                          setBorderMode('color');
                          if (value.borderImageRelativePath) {
                            patch({
                              borderImageRelativePath: '',
                              borderImageFilename: '',
                              borderImageTransform: undefined,
                            });
                          }
                        }}
                        className={`rounded px-2 py-0.5 font-medium transition-colors cursor-pointer ${
                          !showPngPanel
                            ? 'bg-indigo-500 text-white'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        Cor (Hex)
                      </button>
                      <button
                        type="button"
                        onClick={() => setBorderMode('png')}
                        className={`rounded px-2 py-0.5 font-medium transition-colors cursor-pointer ${
                          showPngPanel
                            ? 'bg-indigo-500 text-white'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        Moldura PNG
                      </button>
                    </div>
                  )}
                </div>

                {!value.videoRelativePath ? (
                  <p className="rounded-md border border-amber-500/25 bg-amber-500/10 px-2 py-1.5 text-[10px] leading-snug text-amber-200">
                    Selecione ou envie o Vídeo 2 (PiP) acima para que a borda ou moldura apareça sobre ele.
                  </p>
                ) : !value.enabled && showPngPanel ? (
                  <p className="rounded-md border border-indigo-500/25 bg-indigo-500/10 px-2 py-1.5 text-[10px] leading-snug text-indigo-200">
                    O PiP está desativado no topo — ao escolher uma moldura ele será ativado automaticamente.
                  </p>
                ) : null}

                {showPngPanel && pngSection}
                {showColorPanel && colorSection}
              </>
            );
          })()}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-zinc-400">
            <span>Espelhamento (PiP)</span>
            {(value.flipX || value.flipY) && (
              <span className="font-mono text-[10px] text-indigo-300">
                {[value.flipX ? 'H' : '', value.flipY ? 'V' : '']
                  .filter(Boolean)
                  .join(' + ')}
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => patch({ flipX: !value.flipX })}
              aria-pressed={Boolean(value.flipX)}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg border py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                value.flipX
                  ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                  : 'border-zinc-800 bg-[#121216] text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <FlipHorizontal2 className="h-3.5 w-3.5" />
              <span>Horizontal</span>
            </button>
            <button
              type="button"
              onClick={() => patch({ flipY: !value.flipY })}
              aria-pressed={Boolean(value.flipY)}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg border py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                value.flipY
                  ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                  : 'border-zinc-800 bg-[#121216] text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <FlipVertical2 className="h-3.5 w-3.5" />
              <span>Vertical</span>
            </button>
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
    </div>
  );
}
