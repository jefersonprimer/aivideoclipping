import React, { useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  Plus,
  Redo2,
  Trash2,
  Undo2,
  ZoomIn,
} from 'lucide-react';
import type {
  AutoZoomConfig,
  AutoZoomKeyframe,
  AutoZoomMovementType,
} from '../../types/studio';
import {
  AUTO_ZOOM_MOMENT_LABELS,
  AUTO_ZOOM_MOVEMENT_LABELS,
  AUTO_ZOOM_MOVEMENT_OPTIONS,
} from './autoZoomPresets';

interface ZoomTimelineTrackProps {
  config: AutoZoomConfig;
  clipDuration: number;
  relPlayheadSec: number;
  selectedKeyframeId: string | null;
  onSelectKeyframe: (keyframeId: string | null) => void;
  onSeekTo: (relSec: number) => void;
  onUpdateKeyframe: (keyframeId: string, patch: Partial<AutoZoomKeyframe>) => void;
  onDeleteKeyframe: (keyframeId: string) => void;
  onAddManualKeyframe: (startSec: number) => void;
  onUndo: () => void;
  onRedo: () => void;
  onOpenZoomTab: () => void;
}

export const ZoomTimelineTrack: React.FC<ZoomTimelineTrackProps> = ({
  config,
  clipDuration,
  relPlayheadSec,
  selectedKeyframeId,
  onSelectKeyframe,
  onSeekTo,
  onUpdateKeyframe,
  onDeleteKeyframe,
  onAddManualKeyframe,
  onUndo,
  onRedo,
  onOpenZoomTab,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragState, setDragState] = useState<{
    keyframeId: string;
    mode: 'move' | 'start' | 'end';
    startSec: number;
    endSec: number;
  } | null>(null);

  const safeDur = Math.max(1, clipDuration);
  const playheadPct = Math.max(0, Math.min(100, (relPlayheadSec / safeDur) * 100));
  const isDraftMode = Boolean(
    config.hasPendingDraft && Array.isArray(config.draftKeyframes)
  );
  const keyframes = useMemo(
    () => (isDraftMode ? config.draftKeyframes ?? [] : config.keyframes ?? []),
    [isDraftMode, config.draftKeyframes, config.keyframes]
  );

  const selectedKeyframe = useMemo(
    () => keyframes.find((k) => k.id === selectedKeyframeId) ?? null,
    [keyframes, selectedKeyframeId]
  );

  const styleByMovement = useMemo(() => {
    const map = new Map<AutoZoomMovementType, string>();
    for (const opt of AUTO_ZOOM_MOVEMENT_OPTIONS) {
      map.set(opt.id, opt.trackBgClass);
    }
    return map;
  }, []);

  if (!config.enabled && keyframes.length === 0) {
    return null;
  }

  return (
    <div className="space-y-2 border-t border-zinc-800/80 pt-3">
      <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onOpenZoomTab}
            className="inline-flex items-center gap-1.5 font-medium text-zinc-300 hover:text-white whitespace-nowrap"
          >
            <ZoomIn className="h-3.5 w-3.5 text-indigo-400" />
            <span>Auto Zoom</span>
          </button>
          <span className="font-mono text-[10px] text-zinc-500 tabular-nums whitespace-nowrap">
            {keyframes.length} {keyframes.length === 1 ? 'keyframe' : 'keyframes'}
          </span>
          {isDraftMode && (
            <span className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-300 whitespace-nowrap">
              Prévia pendente
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onAddManualKeyframe(relPlayheadSec)}
            title={`Adicionar zoom em ${relPlayheadSec.toFixed(1)}s`}
            className="inline-flex items-center gap-1 rounded border border-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-200 hover:bg-zinc-800 whitespace-nowrap"
          >
            <Plus className="h-3 w-3" />
            Zoom aqui
          </button>
          {!isDraftMode && (
            <>
              <button
                type="button"
                disabled={(config.undoStack?.length ?? 0) === 0}
                onClick={onUndo}
                title="Desfazer edição de Auto Zoom"
                className="inline-flex items-center gap-1 rounded border border-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:bg-zinc-800 disabled:opacity-35 whitespace-nowrap"
              >
                <Undo2 className="h-3 w-3" />
                Desfazer
              </button>
              <button
                type="button"
                disabled={(config.redoStack?.length ?? 0) === 0}
                onClick={onRedo}
                title="Refazer edição de Auto Zoom"
                className="inline-flex items-center gap-1 rounded border border-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:bg-zinc-800 disabled:opacity-35 whitespace-nowrap"
              >
                <Redo2 className="h-3 w-3" />
                Refazer
              </button>
            </>
          )}
        </div>
      </div>

      {/* Interactive Auto Zoom Keyframe Track */}
      <div
        ref={trackRef}
        onClick={(e) => {
          if (dragState || !trackRef.current) return;
          const rect = trackRef.current.getBoundingClientRect();
          const ratio = Math.max(
            0,
            Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))
          );
          onSeekTo(ratio * safeDur);
        }}
        className={`relative h-7 w-full cursor-pointer select-none overflow-hidden rounded border bg-[#09090B] ${
          isDraftMode ? 'border-amber-500/40 border-dashed' : 'border-zinc-800/80'
        }`}
      >
        {keyframes.map((kf) => {
          const isDragging = dragState?.keyframeId === kf.id;
          const dispStart = isDragging ? dragState.startSec : kf.startSec;
          const dispEnd = isDragging ? dragState.endSec : kf.endSec;
          const leftPct = Math.max(0, Math.min(99, (dispStart / safeDur) * 100));
          const widthPct = Math.max(
            2.2,
            ((dispEnd - dispStart) / safeDur) * 100
          );
          const isSelected = selectedKeyframeId === kf.id;
          const tone =
            styleByMovement.get(kf.movementType) ??
            'bg-indigo-500/80 border-indigo-300/60';

          const beginDrag = (
            e: React.PointerEvent<HTMLElement>,
            mode: 'move' | 'start' | 'end'
          ) => {
            e.stopPropagation();
            onSelectKeyframe(kf.id);
            onSeekTo(kf.startSec);
            const targetEl = e.currentTarget;
            targetEl.setPointerCapture(e.pointerId);
            const originX = e.clientX;
            const origStart = kf.startSec;
            const origEnd = kf.endSec;
            const span = Math.max(0.5, origEnd - origStart);

            setDragState({
              keyframeId: kf.id,
              mode,
              startSec: origStart,
              endSec: origEnd,
            });

            const computeNextRange = (clientX: number) => {
              if (!trackRef.current) return { nextStart: origStart, nextEnd: origEnd };
              const rect = trackRef.current.getBoundingClientRect();
              const deltaSec =
                ((clientX - originX) / Math.max(1, rect.width)) * safeDur;
              if (mode === 'move') {
                const ns = Number(
                  Math.max(0, Math.min(safeDur - span, origStart + deltaSec)).toFixed(2)
                );
                return { nextStart: ns, nextEnd: Number((ns + span).toFixed(2)) };
              }
              if (mode === 'start') {
                const ns = Number(
                  Math.max(0, Math.min(origEnd - 0.5, origStart + deltaSec)).toFixed(2)
                );
                return { nextStart: ns, nextEnd: origEnd };
              }
              const ne = Number(
                Math.max(origStart + 0.5, Math.min(safeDur, origEnd + deltaSec)).toFixed(2)
              );
              return { nextStart: origStart, nextEnd: ne };
            };

            const onMove = (moveEvt: PointerEvent) => {
              const { nextStart, nextEnd } = computeNextRange(moveEvt.clientX);
              setDragState((prev) =>
                prev && prev.keyframeId === kf.id
                  ? { ...prev, startSec: nextStart, endSec: nextEnd }
                  : prev
              );
            };

            const onUp = (upEvt: PointerEvent) => {
              window.removeEventListener('pointermove', onMove);
              window.removeEventListener('pointerup', onUp);
              window.removeEventListener('pointercancel', onUp);
              try {
                if (targetEl.hasPointerCapture(upEvt.pointerId)) {
                  targetEl.releasePointerCapture(upEvt.pointerId);
                }
              } catch {
                // ignore
              }
              const { nextStart, nextEnd } = computeNextRange(upEvt.clientX);
              if (
                Math.abs(nextStart - origStart) >= 0.03 ||
                Math.abs(nextEnd - origEnd) >= 0.03
              ) {
                onUpdateKeyframe(kf.id, { startSec: nextStart, endSec: nextEnd });
                onSeekTo(nextStart);
              }
              setDragState(null);
            };

            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp);
            window.addEventListener('pointercancel', onUp);
          };

          return (
            <div
              key={kf.id}
              title={`${AUTO_ZOOM_MOVEMENT_LABELS[kf.movementType]} (${kf.peakZoom.toFixed(2)}× · ${dispStart.toFixed(1)}s–${dispEnd.toFixed(1)}s) — Arraste para mover ou redimensionar`}
              onPointerDown={(e) => beginDrag(e, 'move')}
              onClick={(e) => {
                e.stopPropagation();
                onSelectKeyframe(kf.id);
                onSeekTo(kf.startSec);
              }}
              style={{
                left: `${leftPct}%`,
                width: `${Math.min(100 - leftPct, widthPct)}%`,
              }}
              className={`group absolute top-1 bottom-1 flex items-center rounded-sm border px-1.5 text-left transition-colors overflow-hidden cursor-grab active:cursor-grabbing ${tone} ${
                isSelected ? 'ring-2 ring-white z-10' : 'opacity-90 hover:opacity-100'
              } ${!kf.enabled ? 'opacity-35 grayscale' : ''}`}
            >
              <div
                onPointerDown={(e) => beginDrag(e, 'start')}
                title="Ajustar início"
                className="absolute left-0 top-0 bottom-0 w-1.5 cursor-ew-resize bg-white/0 group-hover:bg-white/40"
              />
              <span className="block truncate text-[9px] font-semibold text-white leading-none pointer-events-none">
                {kf.peakZoom.toFixed(2)}× · {AUTO_ZOOM_MOVEMENT_LABELS[kf.movementType].split(' ')[0]}
              </span>
              <div
                onPointerDown={(e) => beginDrag(e, 'end')}
                title="Ajustar fim"
                className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize bg-white/0 group-hover:bg-white/40"
              />
            </div>
          );
        })}

        {/* Playhead */}
        <div
          className="pointer-events-none absolute top-0 bottom-0 z-20 w-0.5 bg-white"
          style={{ left: `${playheadPct}%` }}
        />
      </div>

      {/* Inline Selected Keyframe Inspector */}
      {selectedKeyframe && (
        <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-2.5 text-[11px] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate font-semibold text-zinc-100">
                {AUTO_ZOOM_MOVEMENT_LABELS[selectedKeyframe.movementType]} ·{' '}
                {AUTO_ZOOM_MOMENT_LABELS[selectedKeyframe.momentKind]}
              </p>
              <p className="truncate text-[10px] text-zinc-400">
                {selectedKeyframe.reason}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <label className="inline-flex items-center gap-1 text-[10px] text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedKeyframe.enabled}
                  onChange={(e) =>
                    onUpdateKeyframe(selectedKeyframe.id, { enabled: e.target.checked })
                  }
                  className="h-3.5 w-3.5 accent-indigo-500"
                />
                Ativo
              </label>
              <button
                type="button"
                onClick={() => onDeleteKeyframe(selectedKeyframe.id)}
                className="inline-flex items-center gap-1 rounded border border-red-900/50 px-2 py-1 text-[10px] font-medium text-red-300 hover:bg-red-950/30 whitespace-nowrap"
              >
                <Trash2 className="h-3 w-3" />
                Excluir
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-0.5">
            <div>
              <label className="block text-[10px] text-zinc-500 mb-1">
                Tipo de movimento
              </label>
              <select
                value={selectedKeyframe.movementType}
                onChange={(e) =>
                  onUpdateKeyframe(selectedKeyframe.id, {
                    movementType: e.target.value as AutoZoomMovementType,
                  })
                }
                className="w-full rounded border border-zinc-800 bg-[#111114] px-2 py-1 text-[11px] text-zinc-200 focus:outline-none"
              >
                {AUTO_ZOOM_MOVEMENT_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <label className="block text-[10px] text-zinc-500 mb-1">
                  Início (s)
                </label>
                <input
                  type="number"
                  step={0.1}
                  min={0}
                  max={Math.max(0, Number((selectedKeyframe.endSec - 0.5).toFixed(2)))}
                  value={selectedKeyframe.startSec}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v)) {
                      onUpdateKeyframe(selectedKeyframe.id, {
                        startSec: Math.max(0, Math.min(selectedKeyframe.endSec - 0.5, v)),
                      });
                    }
                  }}
                  className="w-full rounded border border-zinc-800 bg-[#111114] px-2 py-1 font-mono text-[11px] text-zinc-100 tabular-nums focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] text-zinc-500 mb-1">
                  Fim (s)
                </label>
                <input
                  type="number"
                  step={0.1}
                  min={Number((selectedKeyframe.startSec + 0.5).toFixed(2))}
                  max={Number(safeDur.toFixed(2))}
                  value={selectedKeyframe.endSec}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v)) {
                      onUpdateKeyframe(selectedKeyframe.id, {
                        endSec: Math.max(
                          selectedKeyframe.startSec + 0.5,
                          Math.min(safeDur, v)
                        ),
                      });
                    }
                  }}
                  className="w-full rounded border border-zinc-800 bg-[#111114] px-2 py-1 font-mono text-[11px] text-zinc-100 tabular-nums focus:outline-none"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-[10px] text-zinc-500 mb-1">
                <span>Pico do Zoom</span>
                <span className="font-mono text-zinc-300 tabular-nums">
                  {selectedKeyframe.peakZoom.toFixed(2)}×
                </span>
              </div>
              <input
                type="range"
                min={1.03}
                max={1.45}
                step={0.01}
                value={selectedKeyframe.peakZoom}
                onChange={(e) =>
                  onUpdateKeyframe(selectedKeyframe.id, {
                    peakZoom: Number(e.target.value),
                  })
                }
                className="w-full accent-indigo-500 cursor-pointer"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-[10px] text-zinc-500 mb-1">
                <span className="inline-flex items-center gap-1">
                  <Crosshair className="h-3 w-3 text-indigo-400" />
                  Foco (X / Y)
                </span>
                <span className="font-mono text-zinc-300 tabular-nums">
                  {Math.round(selectedKeyframe.focusX * 100)}% ·{' '}
                  {Math.round(selectedKeyframe.focusY * 100)}%
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="range"
                  min={0.05}
                  max={0.95}
                  step={0.01}
                  aria-label="Foco horizontal"
                  value={selectedKeyframe.focusX}
                  onChange={(e) =>
                    onUpdateKeyframe(selectedKeyframe.id, {
                      focusX: Number(e.target.value),
                    })
                  }
                  className="w-full accent-indigo-500 cursor-pointer"
                />
                <input
                  type="range"
                  min={0.05}
                  max={0.92}
                  step={0.01}
                  aria-label="Foco vertical"
                  value={selectedKeyframe.focusY}
                  onChange={(e) =>
                    onUpdateKeyframe(selectedKeyframe.id, {
                      focusY: Number(e.target.value),
                    })
                  }
                  className="w-full accent-indigo-500 cursor-pointer"
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
