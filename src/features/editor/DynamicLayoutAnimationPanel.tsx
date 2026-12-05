import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Sliders,
  Sparkles,
  Waves,
} from 'lucide-react';
import type {
  DynamicLayoutAnimationConfig,
  DynamicLayoutAnimationMode,
  DynamicLayoutAnimationSpeed,
  DynamicLayoutArrangement,
  DynamicLayoutEasing,
  DynamicLayoutElementAnimOverride,
  DynamicLayoutInitialDirection,
} from '../../types/studio';
import {
  DEFAULT_DYNAMIC_LAYOUT_ANIMATION,
  sanitizeDynamicLayoutAnimationConfig,
} from '../../lib/dynamicLayoutAnimation';

export interface DynamicElementSlot {
  id: string;
  label: string;
}

interface DynamicLayoutAnimationPanelProps {
  value?: DynamicLayoutAnimationConfig;
  onChange: (next: DynamicLayoutAnimationConfig) => void;
  elementSlots: DynamicElementSlot[];
  usedSpeechFallback?: boolean;
  activePhaseLabel?: string;
}

const MODE_OPTIONS: Array<{
  id: DynamicLayoutAnimationMode;
  label: string;
  desc: string;
}> = [
  {
    id: 'alternating',
    label: 'Alternado',
    desc: 'Alterna suavemente o destaque entre conteúdo e câmera em loop.',
  },
  {
    id: 'pulse',
    label: 'Pulso',
    desc: 'Mantém os quadros fixos com escala contínua de pulso suave.',
  },
  {
    id: 'smart',
    label: 'Automático (Fala)',
    desc: 'Destaca quem está falando com cooldown mínimo; fallback alternado.',
  },
];

const SPEED_OPTIONS: Array<{ id: DynamicLayoutAnimationSpeed; label: string }> = [
  { id: 'slow', label: 'Lenta' },
  { id: 'normal', label: 'Normal' },
  { id: 'fast', label: 'Rápida' },
];

const EASING_OPTIONS: Array<{ id: DynamicLayoutEasing; label: string }> = [
  { id: 'ease-in-out', label: 'Ease-in-out (Suave)' },
  { id: 'ease-in', label: 'Ease-in (Aceleração)' },
  { id: 'ease-out', label: 'Ease-out (Desaceleração)' },
  { id: 'linear', label: 'Linear (Constante)' },
];

const ARRANGEMENT_OPTIONS: Array<{
  id: DynamicLayoutArrangement;
  label: string;
  desc: string;
}> = [
  {
    id: 'split_swap',
    label: 'Divisão Dinâmica',
    desc: 'Quadros ocupam todo o canvas sem espaços vazios',
  },
  {
    id: 'floating_focus',
    label: 'Cartões Flutuantes',
    desc: 'Molduras independentes com respiro e cantos arredondados',
  },
];

const DIRECTION_OPTIONS: Array<{
  id: DynamicLayoutInitialDirection;
  label: string;
}> = [
  { id: 'content_first', label: 'Conteúdo em destaque primeiro' },
  { id: 'creator_first', label: 'Criador / Câmera primeiro' },
];

export function DynamicLayoutAnimationPanel({
  value,
  onChange,
  elementSlots,
  usedSpeechFallback = false,
  activePhaseLabel,
}: DynamicLayoutAnimationPanelProps) {
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showElements, setShowElements] = useState(false);

  const cfg = sanitizeDynamicLayoutAnimationConfig(value);

  const patchConfig = (patch: Partial<DynamicLayoutAnimationConfig>) => {
    onChange(sanitizeDynamicLayoutAnimationConfig({ ...cfg, ...patch }));
  };

  const patchElement = (
    elementId: string,
    patch: Partial<DynamicLayoutElementAnimOverride>
  ) => {
    const prevEl = cfg.elements?.[elementId] ?? { enabled: true };
    onChange(
      sanitizeDynamicLayoutAnimationConfig({
        ...cfg,
        elements: {
          ...(cfg.elements ?? {}),
          [elementId]: {
            ...prevEl,
            ...patch,
          },
        },
      })
    );
  };

  const handleResetDefaults = () => {
    onChange(
      sanitizeDynamicLayoutAnimationConfig({
        ...DEFAULT_DYNAMIC_LAYOUT_ANIMATION,
        enabled: cfg.enabled,
      })
    );
  };

  return (
    <div className="space-y-3 border-t border-zinc-800/80 pt-3">
      {/* Header + Master Switch */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <Waves className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
            <span className="text-[11px] font-semibold text-zinc-100">
              Animação Dinâmica de Layout
            </span>
          </div>
          <p className="text-[10px] text-zinc-500">
            Alterna tamanho e posição dos quadros no preview e no MP4
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={cfg.enabled}
          onClick={() => patchConfig({ enabled: !cfg.enabled })}
          className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
            cfg.enabled
              ? 'border-indigo-500 bg-indigo-600'
              : 'border-zinc-700 bg-zinc-800'
          }`}
        >
          <span
            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
              cfg.enabled ? 'translate-x-4' : 'translate-x-0.5'
            }`}
          />
        </button>
      </div>

      {cfg.enabled && (
        <div className="space-y-3 rounded-lg border border-zinc-800/90 bg-zinc-950/80 p-2.5">
          {/* Live state line */}
          {activePhaseLabel && (
            <div className="flex items-center justify-between border-b border-zinc-800/80 pb-1.5 text-[10px] text-zinc-400">
              <span className="inline-flex items-center gap-1 text-indigo-300">
                <Sparkles className="h-3 w-3" />
                {activePhaseLabel}
              </span>
              {cfg.mode === 'smart' && usedSpeechFallback && (
                <span className="text-amber-300/90">
                  Sem dados de fala · fallback alternado
                </span>
              )}
            </div>
          )}

          {/* Mode Selector */}
          <div className="space-y-1">
            <span className="block text-[10px] font-medium text-zinc-300">
              Modo de Animação
            </span>
            <div className="grid grid-cols-3 gap-1">
              {MODE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => patchConfig({ mode: opt.id })}
                  className={`rounded-md border px-2 py-1.5 text-[10px] font-medium transition-colors whitespace-nowrap ${
                    cfg.mode === opt.id
                      ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                      : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="text-[10px] leading-snug text-zinc-500">
              {MODE_OPTIONS.find((m) => m.id === cfg.mode)?.desc}
            </p>
          </div>

          {/* Arrangement (only applies cleanly for Alternating / Smart) */}
          {cfg.mode !== 'pulse' && (
            <div className="space-y-1">
              <span className="block text-[10px] font-medium text-zinc-300">
                Estilo dos Containers
              </span>
              <div className="grid grid-cols-2 gap-1">
                {ARRANGEMENT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      if (opt.id === 'floating_focus') {
                        patchConfig({
                          arrangement: opt.id,
                          borderRadius: cfg.borderRadius || 18,
                          cardGapPx: cfg.cardGapPx || 18,
                        });
                      } else {
                        const wasFloatingDefault =
                          cfg.borderRadius === 18 && cfg.cardGapPx === 18;
                        patchConfig({
                          arrangement: opt.id,
                          ...(wasFloatingDefault
                            ? { borderRadius: 0, cardGapPx: 0 }
                            : {}),
                        });
                      }
                    }}
                    title={opt.desc}
                    className={`rounded-md border px-2 py-1 text-[10px] font-medium transition-colors whitespace-nowrap ${
                      cfg.arrangement === opt.id
                        ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Speed Selector */}
          <div className="space-y-1">
            <span className="block text-[10px] font-medium text-zinc-300">
              Velocidade
            </span>
            <div className="grid grid-cols-3 gap-1">
              {SPEED_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => patchConfig({ speed: opt.id })}
                  className={`rounded-md border py-1 text-[10px] font-medium transition-colors whitespace-nowrap ${
                    cfg.speed === opt.id
                      ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                      : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Core Timing & Zoom Sliders */}
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-[10px] text-zinc-400">
              <span className="mb-0.5 flex justify-between">
                <span>Transição</span>
                <span className="font-mono tabular-nums text-zinc-200">
                  {cfg.transitionDurationSec.toFixed(1)}s
                </span>
              </span>
              <input
                type="range"
                min={0.2}
                max={4.0}
                step={0.1}
                value={cfg.transitionDurationSec}
                onChange={(e) =>
                  patchConfig({ transitionDurationSec: Number(e.target.value) })
                }
                className="w-full accent-indigo-500"
              />
            </label>

            <label className="block text-[10px] text-zinc-400">
              <span className="mb-0.5 flex justify-between">
                <span>Permanência</span>
                <span className="font-mono tabular-nums text-zinc-200">
                  {cfg.holdDurationSec.toFixed(1)}s
                </span>
              </span>
              <input
                type="range"
                min={0.5}
                max={30.0}
                step={0.5}
                value={cfg.holdDurationSec}
                onChange={(e) =>
                  patchConfig({ holdDurationSec: Number(e.target.value) })
                }
                className="w-full accent-indigo-500"
              />
            </label>
          </div>

          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10px] text-zinc-500">Trocar a cada:</span>
            <div className="grid grid-cols-4 gap-1">
              {[2, 5, 10, 15].map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => patchConfig({ holdDurationSec: sec })}
                  className={`rounded border px-2 py-0.5 font-mono text-[10px] font-medium transition-colors cursor-pointer ${
                    Math.abs(cfg.holdDurationSec - sec) < 0.2
                      ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                      : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {sec}s
                </button>
              ))}
            </div>
          </div>

          <label className="block text-[10px] text-zinc-400">
            <span className="mb-0.5 flex justify-between">
              <span>Intensidade do Zoom no Destaque</span>
              <span className="font-mono tabular-nums text-indigo-300">
                {Math.round(cfg.zoomIntensity * 100)}%
              </span>
            </span>
            <input
              type="range"
              min={0}
              max={0.4}
              step={0.01}
              value={cfg.zoomIntensity}
              onChange={(e) =>
                patchConfig({ zoomIntensity: Number(e.target.value) })
              }
              className="w-full accent-indigo-500"
            />
          </label>

          {/* Easing & Initial Direction */}
          <div className="grid grid-cols-1 gap-2">
            <label className="block text-[10px] text-zinc-400">
              <span className="mb-1 block font-medium text-zinc-300">
                Curva de Animação (Easing)
              </span>
              <select
                value={cfg.easing}
                onChange={(e) =>
                  patchConfig({ easing: e.target.value as DynamicLayoutEasing })
                }
                className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-100 focus:border-indigo-500 focus:outline-none"
              >
                {EASING_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            {cfg.mode !== 'pulse' && (
              <label className="block text-[10px] text-zinc-400">
                <span className="mb-1 block font-medium text-zinc-300">
                  Direção Inicial
                </span>
                <select
                  value={cfg.initialDirection}
                  onChange={(e) =>
                    patchConfig({
                      initialDirection: e.target
                        .value as DynamicLayoutInitialDirection,
                    })
                  }
                  className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-100 focus:border-indigo-500 focus:outline-none"
                >
                  {DIRECTION_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          {/* Loop Mode */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-medium text-zinc-300">
                Repetição
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => patchConfig({ loopInfinite: true })}
                  className={`rounded border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                    cfg.loopInfinite
                      ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                      : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Infinita
                </button>
                <button
                  type="button"
                  onClick={() => patchConfig({ loopInfinite: false })}
                  className={`rounded border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                    !cfg.loopInfinite
                      ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                      : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Definida
                </button>
              </div>
            </div>
            {!cfg.loopInfinite && (
              <label className="block text-[10px] text-zinc-400">
                <span className="mb-0.5 flex justify-between">
                  <span>Quantidade de ciclos completos</span>
                  <span className="font-mono tabular-nums text-zinc-200">
                    {cfg.repeatCount}×
                  </span>
                </span>
                <input
                  type="range"
                  min={1}
                  max={15}
                  step={1}
                  value={cfg.repeatCount}
                  onChange={(e) =>
                    patchConfig({ repeatCount: Number(e.target.value) })
                  }
                  className="w-full accent-indigo-500"
                />
              </label>
            )}
          </div>

          {/* Smart switch interval when in smart mode */}
          {cfg.mode === 'smart' && (
            <label className="block text-[10px] text-zinc-400">
              <span className="mb-0.5 flex justify-between">
                <span>Intervalo mínimo entre trocas (IA)</span>
                <span className="font-mono tabular-nums text-zinc-200">
                  {(cfg.minSwitchIntervalSec ?? 2.5).toFixed(1)}s
                </span>
              </span>
              <input
                type="range"
                min={0.8}
                max={8.0}
                step={0.2}
                value={cfg.minSwitchIntervalSec ?? 2.5}
                onChange={(e) =>
                  patchConfig({ minSwitchIntervalSec: Number(e.target.value) })
                }
                className="w-full accent-indigo-500"
              />
            </label>
          )}

          {/* Advanced Proportions, Radius & Gap */}
          <div className="border-t border-zinc-800/80 pt-2">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="flex w-full items-center justify-between text-[10px] font-medium text-zinc-300 hover:text-white"
            >
              <span className="inline-flex items-center gap-1">
                <Sliders className="h-3 w-3 text-zinc-400" />
                Proporções dos Estados & Bordas
              </span>
              {showAdvanced ? (
                <ChevronUp className="h-3 w-3" />
              ) : (
                <ChevronDown className="h-3 w-3" />
              )}
            </button>

            {showAdvanced && (
              <div className="mt-2 space-y-2">
                {cfg.mode !== 'pulse' && (
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block text-[10px] text-zinc-400">
                      <span className="mb-0.5 flex justify-between">
                        <span>Estado A (Criador)</span>
                        <span className="font-mono tabular-nums text-zinc-200">
                          {Math.round((cfg.stateACreatorShare ?? 0.3) * 100)}%
                        </span>
                      </span>
                      <input
                        type="range"
                        min={0.2}
                        max={0.55}
                        step={0.01}
                        value={cfg.stateACreatorShare ?? 0.3}
                        onChange={(e) =>
                          patchConfig({
                            stateACreatorShare: Number(e.target.value),
                          })
                        }
                        className="w-full accent-indigo-500"
                      />
                    </label>
                    <label className="block text-[10px] text-zinc-400">
                      <span className="mb-0.5 flex justify-between">
                        <span>Estado B (Criador)</span>
                        <span className="font-mono tabular-nums text-zinc-200">
                          {Math.round((cfg.stateBCreatorShare ?? 0.65) * 100)}%
                        </span>
                      </span>
                      <input
                        type="range"
                        min={0.45}
                        max={0.8}
                        step={0.01}
                        value={cfg.stateBCreatorShare ?? 0.65}
                        onChange={(e) =>
                          patchConfig({
                            stateBCreatorShare: Number(e.target.value),
                          })
                        }
                        className="w-full accent-indigo-500"
                      />
                    </label>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <label className="block text-[10px] text-zinc-400">
                    <span className="mb-0.5 flex justify-between">
                      <span>Arredondamento</span>
                      <span className="font-mono tabular-nums text-zinc-200">
                        {cfg.borderRadius ?? 0}px
                      </span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={36}
                      step={2}
                      value={cfg.borderRadius ?? 0}
                      onChange={(e) =>
                        patchConfig({ borderRadius: Number(e.target.value) })
                      }
                      className="w-full accent-indigo-500"
                    />
                  </label>
                  <label className="block text-[10px] text-zinc-400">
                    <span className="mb-0.5 flex justify-between">
                      <span>Espaçamento</span>
                      <span className="font-mono tabular-nums text-zinc-200">
                        {cfg.cardGapPx ?? 0}px
                      </span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={28}
                      step={2}
                      value={cfg.cardGapPx ?? 0}
                      onChange={(e) =>
                        patchConfig({ cardGapPx: Number(e.target.value) })
                      }
                      className="w-full accent-indigo-500"
                    />
                  </label>
                </div>
              </div>
            )}
          </div>

          {/* Per-Element Overrides */}
          {elementSlots.length > 0 && (
            <div className="border-t border-zinc-800/80 pt-2">
              <button
                type="button"
                onClick={() => setShowElements((v) => !v)}
                className="flex w-full items-center justify-between text-[10px] font-medium text-zinc-300 hover:text-white"
              >
                <span>Propriedades por Quadro ({elementSlots.length})</span>
                {showElements ? (
                  <ChevronUp className="h-3 w-3" />
                ) : (
                  <ChevronDown className="h-3 w-3" />
                )}
              </button>

              {showElements && (
                <div className="mt-2 space-y-2">
                  {elementSlots.map((slot) => {
                    const el = cfg.elements?.[slot.id];
                    const elEnabled = el?.enabled !== false;
                    return (
                      <div
                        key={slot.id}
                        className="space-y-1.5 rounded border border-zinc-800/80 bg-zinc-900/50 p-2"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-medium text-zinc-200">
                            {slot.label}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              patchElement(slot.id, { enabled: !elEnabled })
                            }
                            className={`rounded border px-1.5 py-0.5 text-[9px] font-medium ${
                              elEnabled
                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                                : 'border-zinc-700 bg-zinc-900 text-zinc-500'
                            }`}
                          >
                            {elEnabled ? 'Animar' : 'Fixo'}
                          </button>
                        </div>

                        {elEnabled && (
                          <div className="grid grid-cols-2 gap-2">
                            <label className="block text-[9px] text-zinc-400">
                              <span className="flex justify-between">
                                <span>Escala Destaque</span>
                                <span className="font-mono tabular-nums">
                                  {(el?.stateBScale ?? 1 + cfg.zoomIntensity).toFixed(2)}×
                                </span>
                              </span>
                              <input
                                type="range"
                                min={0.9}
                                max={1.5}
                                step={0.02}
                                value={el?.stateBScale ?? 1 + cfg.zoomIntensity}
                                onChange={(e) =>
                                  patchElement(slot.id, {
                                    stateBScale: Number(e.target.value),
                                  })
                                }
                                className="w-full accent-indigo-500"
                              />
                            </label>
                            <label className="block text-[9px] text-zinc-400">
                              <span className="flex justify-between">
                                <span>Raio (px)</span>
                                <span className="font-mono tabular-nums">
                                  {el?.borderRadius ?? cfg.borderRadius ?? 0}px
                                </span>
                              </span>
                              <input
                                type="range"
                                min={0}
                                max={36}
                                step={2}
                                value={el?.borderRadius ?? cfg.borderRadius ?? 0}
                                onChange={(e) =>
                                  patchElement(slot.id, {
                                    borderRadius: Number(e.target.value),
                                  })
                                }
                                className="w-full accent-indigo-500"
                              />
                            </label>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Reset Defaults */}
          <div className="flex justify-end border-t border-zinc-800/80 pt-2">
            <button
              type="button"
              onClick={handleResetDefaults}
              className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-[10px] font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:text-white"
            >
              <RotateCcw className="h-3 w-3" />
              Restaurar configurações padrão
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
