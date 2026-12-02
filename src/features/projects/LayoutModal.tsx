import React, { useEffect, useState } from 'react';
import { Check, Info, X } from 'lucide-react';
import type {
  AiAvailableLayoutId,
  AspectRatio,
  FitLayoutCropRatio,
} from '../../types/studio';

export const DEFAULT_AI_LAYOUTS: AiAvailableLayoutId[] = [
  'fill',
  'fit',
  'split',
  'three',
  'four',
  'screenshare',
  'gameplay',
];

interface LayoutModalProps {
  open: boolean;
  aspectRatio: AspectRatio;
  aiLayouts: AiAvailableLayoutId[];
  fitCropRatio: FitLayoutCropRatio;
  onSelectAspectRatio: (ratio: AspectRatio) => void;
  onToggleAiLayout: (layoutId: AiAvailableLayoutId) => void;
  onSelectAllAiLayouts: () => void;
  onChangeFitCropRatio: (ratio: FitLayoutCropRatio) => void;
  onClose: () => void;
}

const RATIO_OPTIONS: Array<{
  id: AspectRatio;
  label: string;
  boxClass: string;
}> = [
  { id: '9:16', label: '9:16', boxClass: 'h-20 w-11' },
  { id: '16:9', label: '16:9', boxClass: 'h-11 w-20' },
  { id: '1:1', label: '1:1', boxClass: 'h-14 w-14' },
  { id: '4:5', label: '4:5', boxClass: 'h-16 w-[52px]' },
];

export const AI_LAYOUT_CARDS: Array<{
  id: AiAvailableLayoutId;
  label: string;
  hint: string;
}> = [
  {
    id: 'fill',
    label: 'Fill',
    hint: 'Preenche toda a tela centralizando o falante.',
  },
  {
    id: 'fit',
    label: 'Fit',
    hint: 'Encaixa o quadro inteiro com fundo desfocado.',
  },
  {
    id: 'split',
    label: 'Split',
    hint: 'Divide a tela verticalmente entre 2 pessoas.',
  },
  {
    id: 'three',
    label: 'Three',
    hint: 'Organiza 3 participantes em grade equilibrada.',
  },
  {
    id: 'four',
    label: 'Four',
    hint: 'Exibe 4 participantes em grade 2×2.',
  },
  {
    id: 'screenshare',
    label: 'Screenshare',
    hint: 'Apresentador no topo e tela/slides em destaque.',
  },
  {
    id: 'gameplay',
    label: 'Gameplay',
    hint: 'Webcam no topo e gameplay na área principal.',
  },
];

const FIT_CROP_RATIO_OPTIONS: Array<{
  id: FitLayoutCropRatio;
  label: string;
}> = [
  { id: 'original', label: 'Original' },
  { id: '16:9', label: '16:9' },
  { id: '4:3', label: '4:3' },
  { id: '1:1', label: '1:1' },
];

function AiLayoutIllustration({ mode }: { mode: AiAvailableLayoutId }) {
  if (mode === 'fill') {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-b from-emerald-600/30 via-zinc-800 to-zinc-900 p-1.5">
        <div className="h-4 w-4 rounded-full bg-zinc-200/85" />
        <div className="mt-1 h-3.5 w-7 rounded-t-lg bg-zinc-300/70" />
      </div>
    );
  }

  if (mode === 'fit') {
    return (
      <div className="flex h-full w-full items-center justify-center bg-gradient-to-b from-zinc-800/80 via-zinc-900 to-zinc-800/80 p-1">
        <div className="flex h-7 w-full items-center justify-center rounded-sm border border-zinc-600/70 bg-gradient-to-br from-sky-500/35 to-indigo-600/35">
          <div className="h-2.5 w-2.5 rounded-full bg-zinc-200/85" />
        </div>
      </div>
    );
  }

  if (mode === 'split') {
    return (
      <div className="flex h-full w-full flex-col gap-1 bg-zinc-900 p-1">
        <div className="flex flex-1 items-center justify-center rounded-sm bg-gradient-to-br from-sky-500/40 to-indigo-600/30">
          <div className="h-2.5 w-2.5 rounded-full bg-zinc-200/85" />
        </div>
        <div className="flex flex-1 items-center justify-center rounded-sm bg-gradient-to-br from-rose-400/35 to-amber-500/25">
          <div className="h-2.5 w-2.5 rounded-full bg-zinc-200/85" />
        </div>
      </div>
    );
  }

  if (mode === 'three') {
    return (
      <div className="flex h-full w-full flex-col gap-1 bg-zinc-900 p-1">
        <div className="grid flex-1 grid-cols-2 gap-1">
          <div className="flex items-center justify-center rounded-sm bg-sky-500/35">
            <div className="h-2 w-2 rounded-full bg-zinc-200/85" />
          </div>
          <div className="flex items-center justify-center rounded-sm bg-indigo-500/35">
            <div className="h-2 w-2 rounded-full bg-zinc-200/85" />
          </div>
        </div>
        <div className="flex flex-1 items-center justify-center rounded-sm bg-amber-500/30">
          <div className="h-2.5 w-2.5 rounded-full bg-zinc-200/85" />
        </div>
      </div>
    );
  }

  if (mode === 'four') {
    return (
      <div className="grid h-full w-full grid-cols-2 grid-rows-2 gap-1 bg-zinc-900 p-1">
        <div className="flex items-center justify-center rounded-sm bg-sky-500/35">
          <div className="h-2 w-2 rounded-full bg-zinc-200/85" />
        </div>
        <div className="flex items-center justify-center rounded-sm bg-emerald-500/35">
          <div className="h-2 w-2 rounded-full bg-zinc-200/85" />
        </div>
        <div className="flex items-center justify-center rounded-sm bg-amber-500/35">
          <div className="h-2 w-2 rounded-full bg-zinc-200/85" />
        </div>
        <div className="flex items-center justify-center rounded-sm bg-rose-500/35">
          <div className="h-2 w-2 rounded-full bg-zinc-200/85" />
        </div>
      </div>
    );
  }

  if (mode === 'screenshare') {
    return (
      <div className="flex h-full w-full flex-col gap-1 bg-zinc-900 p-1">
        <div className="flex h-5 items-center justify-center rounded-sm bg-gradient-to-br from-purple-500/45 to-indigo-600/30">
          <div className="h-2.5 w-2.5 rounded-full bg-zinc-200/85" />
        </div>
        <div className="flex flex-1 flex-col justify-between rounded-sm border border-zinc-700/70 bg-zinc-800/90 p-1">
          <div className="h-1 w-6 rounded-full bg-zinc-500/75" />
          <div className="space-y-0.5">
            <div className="h-1.5 w-full rounded-sm bg-sky-500/35" />
            <div className="h-1.5 w-3/4 rounded-sm bg-zinc-600/60" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full flex-col gap-1 bg-zinc-900 p-1">
      <div className="flex h-5 items-center justify-center rounded-sm bg-gradient-to-br from-fuchsia-500/45 to-indigo-600/35">
        <div className="h-2.5 w-2.5 rounded-full bg-zinc-200/85" />
      </div>
      <div className="flex flex-1 flex-col justify-between rounded-sm border border-emerald-500/30 bg-gradient-to-br from-emerald-600/30 to-zinc-800 p-1">
        <div className="flex justify-between">
          <div className="h-1 w-2.5 rounded-full bg-emerald-400/70" />
          <div className="h-1 w-2 rounded-full bg-rose-400/70" />
        </div>
        <div className="grid grid-cols-2 gap-0.5">
          <div className="h-2.5 rounded-sm bg-emerald-500/35" />
          <div className="h-2.5 rounded-sm bg-cyan-500/35" />
        </div>
      </div>
    </div>
  );
}

export function LayoutModal({
  open,
  aspectRatio,
  aiLayouts,
  fitCropRatio,
  onSelectAspectRatio,
  onToggleAiLayout,
  onSelectAllAiLayouts,
  onChangeFitCropRatio,
  onClose,
}: LayoutModalProps) {
  const [minLayoutWarning, setMinLayoutWarning] = useState(false);

  useEffect(() => {
    if (!open) {
      setMinLayoutWarning(false);
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const isFitEnabled = aiLayouts.includes('fit');

  const handleCardClick = (layoutId: AiAvailableLayoutId) => {
    const isSelected = aiLayouts.includes(layoutId);
    if (isSelected && aiLayouts.length <= 1) {
      setMinLayoutWarning(true);
      return;
    }
    setMinLayoutWarning(false);
    onToggleAiLayout(layoutId);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Opções de layout e proporção"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl border border-zinc-800 bg-[#1B1B1F] p-6 shadow-2xl space-y-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-zinc-100">
            Configurações de layout
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar configurações de layout"
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Top Row: Select Ratio */}
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-zinc-100">
            Selecionar proporção
          </h3>

          <div className="flex flex-wrap items-end gap-5 pt-1">
            {RATIO_OPTIONS.map((item) => {
              const selected = aspectRatio === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectAspectRatio(item.id)}
                  className="group flex flex-col items-center gap-2 focus:outline-none cursor-pointer"
                >
                  <div
                    className={`relative rounded-xl transition-colors ${item.boxClass} ${
                      selected
                        ? 'border-2 border-white bg-zinc-700/70'
                        : 'border border-zinc-700/60 bg-zinc-800/70 group-hover:border-zinc-500'
                    }`}
                  >
                    {selected && (
                      <span className="absolute top-1.5 right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-white text-zinc-950">
                        <Check className="h-2.5 w-2.5 stroke-[3]" />
                      </span>
                    )}
                  </div>
                  <span
                    className={`font-mono text-xs tabular-nums ${
                      selected ? 'font-semibold text-white' : 'text-zinc-400'
                    }`}
                  >
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Middle Row: Layouts disponíveis (Layouts AI can use) */}
        <div className="space-y-3 border-t border-zinc-800/80 pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-zinc-100">
                Layouts disponíveis
              </h3>
              <span className="rounded-md border border-zinc-700/80 bg-zinc-800/70 px-1.5 py-0.5 text-[11px] font-medium text-zinc-300">
                Layouts AI can use
              </span>
              <span
                title="Todos os layouts ficam ativos por padrão para a IA escolher o melhor enquadramento. Clique para desselecionar os que não deseja usar."
                className="text-zinc-500"
              >
                <Info className="h-3.5 w-3.5" />
              </span>
            </div>

            {aiLayouts.length < AI_LAYOUT_CARDS.length && (
              <button
                type="button"
                onClick={() => {
                  setMinLayoutWarning(false);
                  onSelectAllAiLayouts();
                }}
                className="text-xs font-medium text-indigo-400 hover:text-indigo-300 transition-colors cursor-pointer"
              >
                Selecionar todos
              </button>
            )}
          </div>

          <div className="grid grid-cols-4 sm:grid-cols-7 gap-3 pt-1">
            {AI_LAYOUT_CARDS.map((card) => {
              const selected = aiLayouts.includes(card.id);
              return (
                <button
                  key={card.id}
                  type="button"
                  title={card.hint}
                  aria-pressed={selected}
                  onClick={() => handleCardClick(card.id)}
                  className="group flex flex-col items-center gap-2 focus:outline-none cursor-pointer"
                >
                  <div
                    className={`relative h-20 w-13 overflow-hidden rounded-xl transition-all ${
                      selected
                        ? 'border-2 border-white ring-1 ring-white/25'
                        : 'border border-zinc-800 opacity-50 group-hover:opacity-85 group-hover:border-zinc-600'
                    }`}
                  >
                    <AiLayoutIllustration mode={card.id} />
                    {selected && (
                      <span className="absolute top-1.5 right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-white text-zinc-950 shadow">
                        <Check className="h-2.5 w-2.5 stroke-[3]" />
                      </span>
                    )}
                  </div>
                  <span
                    className={`text-xs whitespace-nowrap ${
                      selected ? 'font-medium text-white' : 'text-zinc-500'
                    }`}
                  >
                    {card.label}
                  </span>
                </button>
              );
            })}
          </div>

          <p className="text-xs leading-relaxed text-zinc-400">
            {minLayoutWarning
              ? 'Mantenha pelo menos 1 layout selecionado para a IA aplicar nos cortes.'
              : `${aiLayouts.length} de ${AI_LAYOUT_CARDS.length} layouts selecionados para a IA usar automaticamente. Clique em qualquer card para desselecionar.`}
          </p>
        </div>

        {/* Bottom Row: Fit layout: Crop ratio */}
        <div
          className={`space-y-3 border-t border-zinc-800/80 pt-5 transition-opacity ${
            isFitEnabled ? 'opacity-100' : 'opacity-50'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-zinc-100">
                Fit layout: Crop ratio
              </h3>
              <span
                title="Define a proporção interna de recorte do vídeo antes de encaixá-lo no modo Fit."
                className="text-zinc-500"
              >
                <Info className="h-3.5 w-3.5" />
              </span>
            </div>
            {!isFitEnabled && (
              <span className="text-[11px] text-zinc-400">
                Ative o layout Fit acima para aplicar
              </span>
            )}
          </div>

          <div className="grid grid-cols-4 gap-2">
            {FIT_CROP_RATIO_OPTIONS.map((opt) => {
              const active = fitCropRatio === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={!isFitEnabled}
                  onClick={() => onChangeFitCropRatio(opt.id)}
                  className={`rounded-lg border px-3 py-2 font-mono text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed ${
                    active
                      ? 'border-white bg-white text-zinc-950'
                      : 'border-zinc-800 bg-[#09090B] text-zinc-300 hover:border-zinc-700 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
