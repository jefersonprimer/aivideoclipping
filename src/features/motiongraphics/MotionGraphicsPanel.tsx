import React from 'react';
import {
  Copy,
  Layers,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  MotionAnimationType,
  MotionElementCategory,
  MotionGraphicsConfig,
  MotionGraphicsElement,
  MotionHighlightShape,
  MotionIconId,
  MotionInfographicType,
  MotionIntensity,
  MotionTemplateId,
} from '../../types/studio';
import {
  applyClientTemplateToElements,
  CLIENT_MOTION_TEMPLATES,
  createManualMotionElement,
  MOTION_ANIMATION_LABELS,
  MOTION_CATEGORY_LABELS,
  MOTION_HIGHLIGHT_LABELS,
  MOTION_ICON_LABELS,
  MOTION_INFOGRAPHIC_LABELS,
} from './motionGraphicsPresets';

interface MotionGraphicsPanelProps {
  value: MotionGraphicsConfig;
  clipDuration: number;
  relPlayheadSec: number;
  selectedElementId: string | null;
  analyzing?: boolean;
  onChange: (next: MotionGraphicsConfig) => void;
  onSelectElement: (id: string | null) => void;
  onSeekTo?: (relSec: number) => void;
  onAnalyzeWithAI?: () => void;
}

export const MotionGraphicsPanel: React.FC<MotionGraphicsPanelProps> = ({
  value,
  clipDuration,
  relPlayheadSec,
  selectedElementId,
  analyzing = false,
  onChange,
  onSelectElement,
  onSeekTo,
  onAnalyzeWithAI,
}) => {
  const selectedEl = value.elements.find((e) => e.id === selectedElementId) ?? null;

  const updateElement = (
    id: string,
    updater: (el: MotionGraphicsElement) => MotionGraphicsElement
  ) => {
    onChange({
      ...value,
      elements: value.elements.map((el) => (el.id === id ? updater(el) : el)),
    });
  };

  const handleTemplateSelect = (templateId: MotionTemplateId) => {
    onChange({
      ...value,
      templateId,
      autoSelectTemplate: false,
      elements: applyClientTemplateToElements(value.elements, templateId),
    });
  };

  const handleAddElement = (category: MotionElementCategory) => {
    const created = createManualMotionElement({
      category,
      templateId: value.templateId,
      startSec: relPlayheadSec,
      clipDuration,
    });
    onChange({
      ...value,
      enabled: true,
      elements: [...value.elements, created].sort((a, b) => a.startSec - b.startSec),
    });
    onSelectElement(created.id);
  };

  const handleDuplicate = (el: MotionGraphicsElement) => {
    const dur = Math.max(0.6, el.endSec - el.startSec);
    const startSec = Math.min(Math.max(0, clipDuration - dur), el.endSec + 0.2);
    const copy: MotionGraphicsElement = {
      ...el,
      id: `mg_copy_${Date.now().toString(36)}`,
      startSec: Number(startSec.toFixed(2)),
      endSec: Number(Math.min(clipDuration, startSec + dur).toFixed(2)),
      layer: el.layer < 3 ? el.layer + 1 : 1,
      content: { ...el.content },
      position: { ...el.position },
      animation: { ...el.animation },
      style: { ...el.style },
    };
    onChange({
      ...value,
      elements: [...value.elements, copy],
    });
    onSelectElement(copy.id);
  };

  const handleDelete = (id: string) => {
    onChange({
      ...value,
      elements: value.elements.filter((e) => e.id !== id),
    });
    if (selectedElementId === id) {
      onSelectElement(null);
    }
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Master Toggle + AI Analyze Action */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-zinc-100">AI Motion Graphics</p>
            <p className="text-[11px] text-zinc-500">
              Elementos visuais sincronizados com o contexto da fala
            </p>
          </div>
          <input
            type="checkbox"
            checked={value.enabled}
            onChange={(e) => onChange({ ...value, enabled: e.target.checked })}
            className="h-4 w-4 accent-indigo-500"
          />
        </div>

        <button
          type="button"
          disabled={analyzing}
          onClick={onAnalyzeWithAI}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600/20 border border-indigo-500/40 px-3 py-2 text-xs font-medium text-indigo-200 hover:bg-indigo-600/30 disabled:opacity-50 whitespace-nowrap"
        >
          {analyzing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          {analyzing ? 'Analisando transcrição...' : 'Analisar vídeo e gerar Motion Graphics'}
        </button>

        {value.analysisSummary && (
          <div className="grid grid-cols-3 gap-2 border-t border-zinc-800 pt-2 text-[10px] text-zinc-400 tabular-nums">
            <div>
              <span className="block text-zinc-500">Contexto</span>
              <span className="font-medium text-zinc-200 uppercase">
                {value.analysisSummary.contentType}
              </span>
            </div>
            <div>
              <span className="block text-zinc-500">Números</span>
              <span className="font-medium text-zinc-200">
                {value.analysisSummary.detectedNumbersCount}
              </span>
            </div>
            <div>
              <span className="block text-zinc-500">Elementos</span>
              <span className="font-medium text-zinc-200">{value.elements.length}</span>
            </div>
          </div>
        )}
      </div>

      {/* Templates (7 Distinct Styles) */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-zinc-200">Template Visual</span>
          <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(value.autoSelectTemplate)}
              onChange={(e) =>
                onChange({ ...value, autoSelectTemplate: e.target.checked })
              }
              className="h-3.5 w-3.5 accent-indigo-500"
            />
            Auto por tema
          </label>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {Object.values(CLIENT_MOTION_TEMPLATES).map((tpl) => {
            const active = value.templateId === tpl.id;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => handleTemplateSelect(tpl.id)}
                className={`flex items-center gap-2 rounded-md border px-2.5 py-2 text-left transition-colors ${
                  active
                    ? 'border-indigo-400 bg-indigo-500/15 text-zinc-100'
                    : 'border-zinc-800 bg-[#141416] text-zinc-300 hover:border-zinc-700'
                }`}
              >
                <span
                  className="h-3 w-3 shrink-0 rounded-sm border border-white/20"
                  style={{ backgroundColor: tpl.accentColor }}
                />
                <span className="truncate text-[11px] font-medium">{tpl.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Intensity & Smart Placement */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-3">
        <div>
          <span className="block font-semibold text-zinc-200 mb-1.5">
            Intensidade de Motion Graphics
          </span>
          <div className="grid grid-cols-3 gap-1 rounded-md border border-zinc-800 bg-[#141416] p-1">
            {(['low', 'medium', 'high'] as MotionIntensity[]).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() =>
                  onChange({
                    ...value,
                    intensity: lvl,
                    smartTiming: {
                      ...value.smartTiming,
                      maxConcurrent: lvl === 'high' ? 3 : 2,
                    },
                  })
                }
                className={`rounded py-1 text-[11px] font-medium whitespace-nowrap ${
                  value.intensity === lvl
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {lvl === 'low' ? 'Baixa' : lvl === 'high' ? 'Alta' : 'Média'}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <span className="block font-semibold text-zinc-200">Categorias ativas</span>
          <div className="grid grid-cols-2 gap-1.5">
            {(Object.keys(MOTION_CATEGORY_LABELS) as MotionElementCategory[]).map((cat) => (
              <label
                key={cat}
                className="flex items-center gap-1.5 rounded border border-zinc-800/80 bg-[#141416] px-2 py-1.5 text-[11px] text-zinc-300 cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={value.enabledCategories[cat]}
                  onChange={(e) =>
                    onChange({
                      ...value,
                      enabledCategories: {
                        ...value.enabledCategories,
                        [cat]: e.target.checked,
                      },
                    })
                  }
                  className="h-3.5 w-3.5 accent-indigo-500"
                />
                <span className="truncate">{MOTION_CATEGORY_LABELS[cat]}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap gap-3 border-t border-zinc-800 pt-2 text-[11px] text-zinc-300">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={value.smartPlacement.avoidFaces}
              onChange={(e) =>
                onChange({
                  ...value,
                  smartPlacement: { ...value.smartPlacement, avoidFaces: e.target.checked },
                })
              }
              className="h-3.5 w-3.5 accent-indigo-500"
            />
            Evitar rostos
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={value.smartPlacement.avoidSubtitles}
              onChange={(e) =>
                onChange({
                  ...value,
                  smartPlacement: {
                    ...value.smartPlacement,
                    avoidSubtitles: e.target.checked,
                  },
                })
              }
              className="h-3.5 w-3.5 accent-indigo-500"
            />
            Evitar legendas
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={value.smartTiming.avoidOverlap}
              onChange={(e) =>
                onChange({
                  ...value,
                  smartTiming: { ...value.smartTiming, avoidOverlap: e.target.checked },
                })
              }
              className="h-3.5 w-3.5 accent-indigo-500"
            />
            Anti-sobreposição
          </label>
        </div>
      </div>

      {/* Add Manual Element */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-2">
        <span className="block font-semibold text-zinc-200">
          Adicionar no ponto atual ({relPlayheadSec.toFixed(1)}s)
        </span>
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(MOTION_CATEGORY_LABELS) as MotionElementCategory[]).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => handleAddElement(cat)}
              className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-[#141416] px-2 py-1 text-[11px] text-zinc-200 hover:border-indigo-500/60 hover:text-white whitespace-nowrap"
            >
              <Plus className="h-3 w-3" />
              {MOTION_CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>
      </div>

      {/* Active Elements List */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-200">
            <Layers className="h-3.5 w-3.5 text-zinc-400" />
            Elementos na Timeline ({value.elements.length})
          </span>
        </div>

        {value.elements.length === 0 ? (
          <p className="text-[11px] text-zinc-500">
            Clique em "Analisar vídeo" ou adicione um elemento manualmente acima.
          </p>
        ) : (
          <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
            {value.elements.map((el) => {
              const isSelected = el.id === selectedElementId;
              return (
                <div
                  key={el.id}
                  onClick={() => {
                    onSelectElement(el.id);
                    onSeekTo?.(el.startSec);
                  }}
                  className={`flex items-center justify-between gap-2 rounded-md border p-2 cursor-pointer transition-colors ${
                    isSelected
                      ? 'border-indigo-500 bg-indigo-500/10'
                      : 'border-zinc-800/80 bg-[#141416] hover:border-zinc-700'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[10px] text-indigo-300 tabular-nums">
                        L{el.layer} · {el.startSec.toFixed(1)}s–{el.endSec.toFixed(1)}s
                      </span>
                      <span className="rounded bg-zinc-800 px-1 py-0.5 text-[9px] text-zinc-300">
                        {MOTION_CATEGORY_LABELS[el.category]}
                      </span>
                    </div>
                    <p className="truncate text-[11px] font-medium text-zinc-100 mt-0.5">
                      {el.content.text}
                    </p>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <input
                      type="checkbox"
                      checked={el.enabled}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) =>
                        updateElement(el.id, (curr) => ({
                          ...curr,
                          enabled: e.target.checked,
                        }))
                      }
                      className="h-3.5 w-3.5 accent-indigo-500"
                    />
                    <button
                      type="button"
                      title="Duplicar elemento"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDuplicate(el);
                      }}
                      className="p-1 text-zinc-400 hover:text-zinc-100"
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      title="Remover elemento"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDelete(el.id);
                      }}
                      className="p-1 text-zinc-400 hover:text-red-400"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Selected Element Property Inspector */}
      {selectedEl && (
        <div className="rounded-lg border border-indigo-500/40 bg-[#09090B] p-3 space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-zinc-100">Editar Elemento</span>
            <span className="font-mono text-[10px] text-zinc-400">
              {selectedEl.reason}
            </span>
          </div>

          <div className="space-y-2">
            <label className="block">
              <span className="block text-[11px] text-zinc-400 mb-1">Texto principal</span>
              <input
                type="text"
                value={selectedEl.content.text}
                onChange={(e) =>
                  updateElement(selectedEl.id, (c) => ({
                    ...c,
                    content: { ...c.content, text: e.target.value },
                  }))
                }
                className="w-full rounded border border-zinc-800 bg-[#141416] px-2.5 py-1.5 text-xs text-zinc-100 focus:border-indigo-500 focus:outline-none"
              />
            </label>

            {selectedEl.category === 'dynamic_number' && (
              <div className="grid grid-cols-3 gap-2">
                <label className="block">
                  <span className="block text-[10px] text-zinc-400 mb-1">Prefixo</span>
                  <input
                    type="text"
                    value={selectedEl.content.numericPrefix || ''}
                    onChange={(e) =>
                      updateElement(selectedEl.id, (c) => ({
                        ...c,
                        content: { ...c.content, numericPrefix: e.target.value },
                      }))
                    }
                    className="w-full rounded border border-zinc-800 bg-[#141416] px-2 py-1 text-xs text-zinc-100"
                  />
                </label>
                <label className="block">
                  <span className="block text-[10px] text-zinc-400 mb-1">Valor alvo</span>
                  <input
                    type="number"
                    value={selectedEl.content.numericTarget ?? 0}
                    onChange={(e) =>
                      updateElement(selectedEl.id, (c) => ({
                        ...c,
                        content: {
                          ...c.content,
                          numericTarget: Number(e.target.value) || 0,
                        },
                      }))
                    }
                    className="w-full rounded border border-zinc-800 bg-[#141416] px-2 py-1 text-xs text-zinc-100 tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="block text-[10px] text-zinc-400 mb-1">Sufixo</span>
                  <input
                    type="text"
                    value={selectedEl.content.numericSuffix || ''}
                    onChange={(e) =>
                      updateElement(selectedEl.id, (c) => ({
                        ...c,
                        content: { ...c.content, numericSuffix: e.target.value },
                      }))
                    }
                    className="w-full rounded border border-zinc-800 bg-[#141416] px-2 py-1 text-xs text-zinc-100"
                  />
                </label>
              </div>
            )}

            {selectedEl.category === 'animated_icon' && (
              <label className="block">
                <span className="block text-[11px] text-zinc-400 mb-1">Ícone</span>
                <select
                  value={selectedEl.content.iconId || 'ai'}
                  onChange={(e) =>
                    updateElement(selectedEl.id, (c) => ({
                      ...c,
                      content: { ...c.content, iconId: e.target.value as MotionIconId },
                    }))
                  }
                  className="w-full rounded border border-zinc-800 bg-[#141416] px-2 py-1.5 text-xs text-zinc-100"
                >
                  {(Object.keys(MOTION_ICON_LABELS) as MotionIconId[]).map((id) => (
                    <option key={id} value={id}>
                      {MOTION_ICON_LABELS[id]}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {selectedEl.category === 'highlight' && (
              <label className="block">
                <span className="block text-[11px] text-zinc-400 mb-1">Forma visual</span>
                <select
                  value={selectedEl.content.highlightShape || 'highlight_box'}
                  onChange={(e) =>
                    updateElement(selectedEl.id, (c) => ({
                      ...c,
                      content: {
                        ...c.content,
                        highlightShape: e.target.value as MotionHighlightShape,
                      },
                    }))
                  }
                  className="w-full rounded border border-zinc-800 bg-[#141416] px-2 py-1.5 text-xs text-zinc-100"
                >
                  {(Object.keys(MOTION_HIGHLIGHT_LABELS) as MotionHighlightShape[]).map((s) => (
                    <option key={s} value={s}>
                      {MOTION_HIGHLIGHT_LABELS[s]}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {selectedEl.category === 'infographic' && (
              <label className="block">
                <span className="block text-[11px] text-zinc-400 mb-1">Tipo de Infográfico</span>
                <select
                  value={selectedEl.content.infographicType || 'comparison'}
                  onChange={(e) =>
                    updateElement(selectedEl.id, (c) => ({
                      ...c,
                      content: {
                        ...c.content,
                        infographicType: e.target.value as MotionInfographicType,
                      },
                    }))
                  }
                  className="w-full rounded border border-zinc-800 bg-[#141416] px-2 py-1.5 text-xs text-zinc-100"
                >
                  {(Object.keys(MOTION_INFOGRAPHIC_LABELS) as MotionInfographicType[]).map((t) => (
                    <option key={t} value={t}>
                      {MOTION_INFOGRAPHIC_LABELS[t]}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="block text-[10px] text-zinc-400 mb-1">Animação de entrada</span>
                <select
                  value={selectedEl.animation.entry}
                  onChange={(e) =>
                    updateElement(selectedEl.id, (c) => ({
                      ...c,
                      animation: {
                        ...c.animation,
                        entry: e.target.value as MotionAnimationType,
                      },
                    }))
                  }
                  className="w-full rounded border border-zinc-800 bg-[#141416] px-2 py-1 text-xs text-zinc-100"
                >
                  {(Object.keys(MOTION_ANIMATION_LABELS) as MotionAnimationType[]).map((a) => (
                    <option key={a} value={a}>
                      {MOTION_ANIMATION_LABELS[a]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="block text-[10px] text-zinc-400 mb-1">Velocidade</span>
                <select
                  value={selectedEl.animation.speed}
                  onChange={(e) =>
                    updateElement(selectedEl.id, (c) => ({
                      ...c,
                      animation: {
                        ...c.animation,
                        speed: e.target.value as 'slow' | 'normal' | 'fast',
                      },
                    }))
                  }
                  className="w-full rounded border border-zinc-800 bg-[#141416] px-2 py-1 text-xs text-zinc-100"
                >
                  <option value="slow">Lenta</option>
                  <option value="normal">Normal</option>
                  <option value="fast">Rápida</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <label className="block">
                <span className="block text-[10px] text-zinc-400 mb-1">Início (s)</span>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  max={Math.max(0.1, selectedEl.endSec - 0.4)}
                  value={selectedEl.startSec}
                  onChange={(e) =>
                    updateElement(selectedEl.id, (c) => ({
                      ...c,
                      startSec: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="w-full rounded border border-zinc-800 bg-[#141416] px-2 py-1 text-xs text-zinc-100 tabular-nums"
                />
              </label>
              <label className="block">
                <span className="block text-[10px] text-zinc-400 mb-1">Fim (s)</span>
                <input
                  type="number"
                  step="0.1"
                  min={selectedEl.startSec + 0.4}
                  max={clipDuration}
                  value={selectedEl.endSec}
                  onChange={(e) =>
                    updateElement(selectedEl.id, (c) => ({
                      ...c,
                      endSec: Math.min(clipDuration, Math.max(c.startSec + 0.4, Number(e.target.value) || c.startSec + 1)),
                    }))
                  }
                  className="w-full rounded border border-zinc-800 bg-[#141416] px-2 py-1 text-xs text-zinc-100 tabular-nums"
                />
              </label>
              <label className="block">
                <span className="block text-[10px] text-zinc-400 mb-1">Camada</span>
                <select
                  value={selectedEl.layer}
                  onChange={(e) =>
                    updateElement(selectedEl.id, (c) => ({
                      ...c,
                      layer: Number(e.target.value) || 1,
                    }))
                  }
                  className="w-full rounded border border-zinc-800 bg-[#141416] px-2 py-1 text-xs text-zinc-100"
                >
                  <option value={1}>Layer 1</option>
                  <option value={2}>Layer 2</option>
                  <option value={3}>Layer 3</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="flex justify-between text-[10px] text-zinc-400 mb-1">
                  <span>Escala</span>
                  <span className="tabular-nums">{Math.round(selectedEl.position.scale * 100)}%</span>
                </span>
                <input
                  type="range"
                  min={0.6}
                  max={1.7}
                  step={0.05}
                  value={selectedEl.position.scale}
                  onChange={(e) =>
                    updateElement(selectedEl.id, (c) => ({
                      ...c,
                      position: {
                        ...c.position,
                        scale: Number(e.target.value),
                        manualOverride: true,
                      },
                    }))
                  }
                  className="w-full accent-indigo-500"
                />
              </label>
              <label className="block">
                <span className="flex justify-between text-[10px] text-zinc-400 mb-1">
                  <span>Cor de destaque</span>
                  <span className="font-mono">{selectedEl.style.accentColor}</span>
                </span>
                <input
                  type="color"
                  value={selectedEl.style.accentColor}
                  onChange={(e) =>
                    updateElement(selectedEl.id, (c) => ({
                      ...c,
                      style: { ...c.style, accentColor: e.target.value },
                    }))
                  }
                  className="h-7 w-full cursor-pointer rounded border border-zinc-800 bg-[#141416]"
                />
              </label>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
