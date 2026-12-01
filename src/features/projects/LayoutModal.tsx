import React from 'react';
import { Check, Info, X } from 'lucide-react';
import type { AspectRatio, FramingMode } from '../../types/studio';

interface LayoutModalProps {
  open: boolean;
  aspectRatio: AspectRatio;
  framingMode: FramingMode;
  onSelectAspectRatio: (ratio: AspectRatio) => void;
  onSelectFramingMode: (mode: FramingMode) => void;
  onClose: () => void;
}

const RATIO_OPTIONS: Array<{
  id: AspectRatio;
  label: string;
  boxClass: string;
}> = [
  { id: '9:16', label: '9:16', boxClass: 'h-20 w-12' },
  { id: '16:9', label: '16:9', boxClass: 'h-12 w-20' },
  { id: '1:1', label: '1:1', boxClass: 'h-14 w-14' },
];

const FRAMING_CARDS: Array<{
  id: FramingMode;
  label: string;
  hint: string;
  requiresVertical?: boolean;
}> = [
  {
    id: 'center',
    label: 'Preencher',
    hint: 'Centraliza e preenche toda a tela na proporção escolhida.',
  },
  {
    id: 'manual',
    label: 'Manual',
    hint: 'Permite ajustar manualmente o ponto focal horizontal no editor.',
  },
  {
    id: 'split_screen',
    label: 'Dividido',
    hint: 'Empilha dois participantes ou alterna o foco de fala em 9:16.',
    requiresVertical: true,
  },
  {
    id: 'smart_layout',
    label: 'Tela + Cam',
    hint: 'Detecta webcam e conteúdo da tela para montar layout vertical 9:16.',
    requiresVertical: true,
  },
];

function FramingIllustration({ mode }: { mode: FramingMode }) {
  if (mode === 'split_screen') {
    return (
      <div className="flex h-full w-full flex-col gap-1 bg-zinc-900 p-1.5">
        <div className="flex-1 rounded-sm bg-gradient-to-br from-sky-500/40 to-indigo-600/30 flex items-center justify-center">
          <div className="h-4 w-4 rounded-full bg-zinc-200/80" />
        </div>
        <div className="flex-1 rounded-sm bg-gradient-to-br from-rose-400/35 to-amber-500/25 flex items-center justify-center">
          <div className="h-4 w-4 rounded-full bg-zinc-200/80" />
        </div>
      </div>
    );
  }

  if (mode === 'smart_layout') {
    return (
      <div className="flex h-full w-full flex-col gap-1 bg-zinc-900 p-1.5">
        <div className="h-7 rounded-sm bg-gradient-to-br from-purple-500/45 to-indigo-600/30 flex items-center justify-center">
          <div className="h-3.5 w-3.5 rounded-full bg-zinc-200/85" />
        </div>
        <div className="flex-1 rounded-sm border border-zinc-700/70 bg-gradient-to-br from-zinc-700/60 to-zinc-800/90 p-1 flex flex-col justify-between">
          <div className="h-1.5 w-8 rounded-full bg-zinc-500/70" />
          <div className="grid grid-cols-2 gap-1">
            <div className="h-3 rounded-sm bg-emerald-500/35" />
            <div className="h-3 rounded-sm bg-blue-500/35" />
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'manual') {
    return (
      <div className="relative flex h-full w-full items-center justify-center bg-gradient-to-br from-zinc-800 to-zinc-900 p-2">
        <div className="h-full w-8 rounded-sm border border-dashed border-amber-400/90 bg-zinc-700/40 flex items-center justify-center">
          <div className="h-5 w-5 rounded-full bg-zinc-200/75" />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-b from-emerald-600/30 via-zinc-800 to-zinc-900 p-2">
      <div className="h-6 w-6 rounded-full bg-zinc-200/85" />
      <div className="mt-1.5 h-4 w-9 rounded-t-lg bg-zinc-300/65" />
    </div>
  );
}

export function LayoutModal({
  open,
  aspectRatio,
  framingMode,
  onSelectAspectRatio,
  onSelectFramingMode,
  onClose,
}: LayoutModalProps) {
  if (!open) return null;

  const activeFraming =
    FRAMING_CARDS.find((item) => item.id === framingMode) ?? FRAMING_CARDS[0];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Opções de layout e proporção"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-[#1B1B1F] p-6 shadow-2xl space-y-6"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Row: Select Ratio */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-zinc-100">
              Selecionar proporção
            </h3>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar opções de layout"
              className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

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

        {/* Framing / Layouts Section */}
        <div className="space-y-3 border-t border-zinc-800/80 pt-5">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-zinc-100">
              Layouts disponíveis
            </h3>
            <span
              title="Escolha como a câmera e o conteúdo são enquadrados no corte"
              className="text-zinc-500"
            >
              <Info className="h-3.5 w-3.5" />
            </span>
          </div>

          <div className="grid grid-cols-4 gap-3">
            {FRAMING_CARDS.map((card) => {
              const selected = framingMode === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => onSelectFramingMode(card.id)}
                  className="group flex flex-col items-center gap-2 focus:outline-none cursor-pointer"
                >
                  <div
                    className={`relative aspect-[9/14] w-full overflow-hidden rounded-xl transition-all ${
                      selected
                        ? 'border-2 border-white ring-1 ring-white/25'
                        : 'border border-zinc-800 group-hover:border-zinc-600'
                    }`}
                  >
                    <FramingIllustration mode={card.id} />
                    {selected && (
                      <span className="absolute top-1.5 right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-white text-zinc-950 shadow">
                        <Check className="h-2.5 w-2.5 stroke-[3]" />
                      </span>
                    )}
                  </div>
                  <span
                    className={`text-xs truncate max-w-full ${
                      selected ? 'font-medium text-white' : 'text-zinc-400'
                    }`}
                  >
                    {card.label}
                  </span>
                </button>
              );
            })}
          </div>

          <p className="text-xs leading-relaxed text-zinc-400">
            {activeFraming.hint}
            {activeFraming.requiresVertical
              ? ' Esse layout utiliza automaticamente a proporção 9:16.'
              : ''}
          </p>
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-white px-5 py-2 text-xs font-semibold text-zinc-950 hover:bg-zinc-200 transition-colors cursor-pointer"
          >
            Concluído
          </button>
        </div>
      </div>
    </div>
  );
}
