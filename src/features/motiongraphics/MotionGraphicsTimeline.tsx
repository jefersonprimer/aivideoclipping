import React, { useRef, useState } from 'react';
import { Clipboard, Copy, Layers, Plus, Trash2 } from 'lucide-react';
import type {
  MotionElementCategory,
  MotionGraphicsConfig,
  MotionGraphicsElement,
} from '../../types/studio';
import { createManualMotionElement } from './motionGraphicsPresets';

interface MotionGraphicsTimelineProps {
  config: MotionGraphicsConfig;
  clipDuration: number;
  relPlayheadSec: number;
  selectedElementId: string | null;
  onChange: (next: MotionGraphicsConfig) => void;
  onSelectElement: (id: string | null) => void;
  onSeekTo: (relSec: number) => void;
}

const CATEGORY_BLOCK_COLORS: Record<MotionElementCategory, string> = {
  animated_text: 'bg-indigo-500/80 border-indigo-400',
  dynamic_number: 'bg-emerald-500/85 border-emerald-300',
  animated_icon: 'bg-sky-500/80 border-sky-300',
  highlight: 'bg-amber-500/85 border-amber-300',
  infographic: 'bg-fuchsia-500/80 border-fuchsia-300',
};

export const MotionGraphicsTimeline: React.FC<MotionGraphicsTimelineProps> = ({
  config,
  clipDuration,
  relPlayheadSec,
  selectedElementId,
  onChange,
  onSelectElement,
  onSeekTo,
}) => {
  const trackRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const [clipboardEl, setClipboardEl] = useState<MotionGraphicsElement | null>(null);
  const dragRef = useRef<{
    id: string;
    mode: 'move' | 'left' | 'right';
    startClientX: number;
    origStart: number;
    origEnd: number;
    layer: number;
  } | null>(null);

  const safeDur = Math.max(1, clipDuration);
  const playheadPct = Math.max(0, Math.min(100, (relPlayheadSec / safeDur) * 100));
  const selectedEl = config.elements.find((e) => e.id === selectedElementId) ?? null;

  const beginDrag = (
    e: React.PointerEvent,
    el: MotionGraphicsElement,
    mode: 'move' | 'left' | 'right'
  ) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    onSelectElement(el.id);
    dragRef.current = {
      id: el.id,
      mode,
      startClientX: e.clientX,
      origStart: el.startSec,
      origEnd: el.endSec,
      layer: el.layer,
    };
  };

  const handlePointerMove = (e: React.PointerEvent, layerNum: number) => {
    const d = dragRef.current;
    const track = trackRefs.current[layerNum];
    if (!d || !track) return;
    const rect = track.getBoundingClientRect();
    const dxSec = ((e.clientX - d.startClientX) / Math.max(1, rect.width)) * safeDur;

    onChange({
      ...config,
      elements: config.elements.map((el) => {
        if (el.id !== d.id) return el;
        if (d.mode === 'move') {
          const span = Math.max(0.5, d.origEnd - d.origStart);
          const startSec = Number(
            Math.max(0, Math.min(safeDur - span, d.origStart + dxSec)).toFixed(2)
          );
          return {
            ...el,
            startSec,
            endSec: Number(Math.min(safeDur, startSec + span).toFixed(2)),
          };
        }
        if (d.mode === 'left') {
          const startSec = Number(
            Math.max(0, Math.min(d.origEnd - 0.4, d.origStart + dxSec)).toFixed(2)
          );
          return { ...el, startSec };
        }
        const endSec = Number(
          Math.min(safeDur, Math.max(d.origStart + 0.4, d.origEnd + dxSec)).toFixed(2)
        );
        return { ...el, endSec };
      }),
    });
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (dragRef.current && e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragRef.current = null;
  };

  const handleQuickAdd = (layer: number) => {
    const created = createManualMotionElement({
      category: 'animated_text',
      templateId: config.templateId,
      startSec: relPlayheadSec,
      clipDuration: safeDur,
      layer,
    });
    onChange({
      ...config,
      enabled: true,
      elements: [...config.elements, created],
    });
    onSelectElement(created.id);
  };

  const handlePaste = () => {
    if (!clipboardEl) return;
    const dur = Math.max(0.5, clipboardEl.endSec - clipboardEl.startSec);
    const startSec = Number(
      Math.max(0, Math.min(Math.max(0, safeDur - dur), relPlayheadSec)).toFixed(2)
    );
    const pasted: MotionGraphicsElement = {
      ...clipboardEl,
      id: `mg_paste_${Date.now().toString(36)}`,
      startSec,
      endSec: Number(Math.min(safeDur, startSec + dur).toFixed(2)),
      content: { ...clipboardEl.content },
      position: { ...clipboardEl.position },
      animation: { ...clipboardEl.animation },
      style: { ...clipboardEl.style },
    };
    onChange({
      ...config,
      enabled: true,
      elements: [...config.elements, pasted],
    });
    onSelectElement(pasted.id);
  };

  if (!config.enabled && config.elements.length === 0) {
    return null;
  }

  return (
    <div className="space-y-2 border-t border-zinc-800/80 pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-2">
          <Layers className="h-3.5 w-3.5 text-indigo-400" />
          <span className="font-semibold text-zinc-200">
            Timeline Motion Graphics
          </span>
          <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
            {config.elements.filter((e) => e.enabled).length} ativos
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {selectedEl && (
            <>
              <button
                type="button"
                onClick={() => setClipboardEl(selectedEl)}
                className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-[#09090B] px-2 py-0.5 text-[10px] text-zinc-300 hover:border-zinc-700 whitespace-nowrap"
              >
                <Copy className="h-3 w-3" />
                Copiar
              </button>
              <button
                type="button"
                onClick={() => {
                  onChange({
                    ...config,
                    elements: config.elements.filter((e) => e.id !== selectedEl.id),
                  });
                  onSelectElement(null);
                }}
                className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-[#09090B] px-2 py-0.5 text-[10px] text-red-300 hover:border-red-500/40 whitespace-nowrap"
              >
                <Trash2 className="h-3 w-3" />
                Excluir
              </button>
            </>
          )}
          {clipboardEl && (
            <button
              type="button"
              onClick={handlePaste}
              className="inline-flex items-center gap-1 rounded border border-indigo-500/40 bg-indigo-500/15 px-2 py-0.5 text-[10px] text-indigo-200 whitespace-nowrap"
            >
              <Clipboard className="h-3 w-3" />
              Colar em {relPlayheadSec.toFixed(1)}s
            </button>
          )}
          <button
            type="button"
            onClick={() => handleQuickAdd(1)}
            className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-[#09090B] px-2 py-0.5 text-[10px] text-zinc-200 hover:border-indigo-500/50 whitespace-nowrap"
          >
            <Plus className="h-3 w-3" />
            Adicionar gráfico
          </button>
        </div>
      </div>

      <div className="space-y-1.5">
        {[1, 2, 3].map((layerNum) => {
          const layerElements = config.elements.filter((el) => el.layer === layerNum);
          return (
            <div key={layerNum} className="flex items-center gap-2 text-[10px]">
              <span className="w-24 shrink-0 font-mono text-zinc-500 tabular-nums">
                Camada {layerNum}
              </span>
              <div
                ref={(node) => {
                  trackRefs.current[layerNum] = node;
                }}
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                  onSeekTo(pct * safeDur);
                }}
                onPointerMove={(e) => handlePointerMove(e, layerNum)}
                onPointerUp={handlePointerUp}
                className="relative h-6 flex-1 overflow-hidden rounded border border-zinc-800/80 bg-[#09090B] cursor-pointer"
              >
                {layerElements.map((el) => {
                  const leftPct = (el.startSec / safeDur) * 100;
                  const widthPct = Math.max(2, ((el.endSec - el.startSec) / safeDur) * 100);
                  const selected = el.id === selectedElementId;
                  return (
                    <div
                      key={el.id}
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      onPointerDown={(e) => beginDrag(e, el, 'move')}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectElement(el.id);
                        onSeekTo(el.startSec);
                      }}
                      title={`${el.content.text} (${el.startSec.toFixed(1)}s–${el.endSec.toFixed(1)}s)`}
                      className={`group absolute top-0.5 bottom-0.5 flex items-center justify-between rounded-sm border px-1.5 text-[9px] font-medium text-white cursor-grab active:cursor-grabbing ${
                        CATEGORY_BLOCK_COLORS[el.category]
                      } ${!el.enabled ? 'opacity-40' : ''} ${
                        selected ? 'ring-2 ring-white' : ''
                      }`}
                    >
                      <span
                        onPointerDown={(e) => beginDrag(e, el, 'left')}
                        className="absolute left-0 top-0 bottom-0 w-1.5 cursor-ew-resize bg-white/30 opacity-0 group-hover:opacity-100"
                      />
                      <span className="truncate pointer-events-none select-none">
                        {el.content.text}
                      </span>
                      <span
                        onPointerDown={(e) => beginDrag(e, el, 'right')}
                        className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize bg-white/30 opacity-0 group-hover:opacity-100"
                      />
                    </div>
                  );
                })}
                <div
                  className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-white"
                  style={{ left: `${playheadPct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
