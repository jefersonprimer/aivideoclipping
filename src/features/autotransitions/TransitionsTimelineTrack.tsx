import React, { useMemo, useRef, useState } from 'react';
import {
  Film,
  Play,
  Plus,
  Redo2,
  Trash2,
  Undo2,
  Volume2,
} from 'lucide-react';
import type {
  AutoSfxConfig,
  AutoTransitionCategory,
  AutoTransitionConfig,
  AutoTransitionDirection,
  AutoTransitionEvent,
  AutoTransitionIntensity,
  AutoTransitionType,
} from '../../types/studio';
import {
  AUTO_TRANSITION_CATEGORY_LABELS,
  AUTO_TRANSITION_DIRECTION_LABELS,
  AUTO_TRANSITION_INTENSITY_OPTIONS,
  AUTO_TRANSITION_LIBRARY,
  AUTO_TRANSITION_MOMENT_LABELS,
  getClientTransitionMeta,
} from './autoTransitionsPresets';

interface TransitionsTimelineTrackProps {
  config: AutoTransitionConfig;
  autoSfx?: AutoSfxConfig;
  clipDuration: number;
  relPlayheadSec: number;
  selectedEventId: string | null;
  onSelectEvent: (eventId: string | null) => void;
  onSeekTo: (relSec: number) => void;
  onPreviewEvent: (ev: AutoTransitionEvent) => void;
  onUpdateEvent: (eventId: string, patch: Partial<AutoTransitionEvent>) => void;
  onDeleteEvent: (eventId: string) => void;
  onAddManualEvent: (startSec: number) => void;
  onUndo: () => void;
  onRedo: () => void;
  onOpenTransitionsTab: () => void;
  onSuggestSfxForTransition?: (startSec: number, type: AutoTransitionType) => void;
}

const CATEGORIES: AutoTransitionCategory[] = ['basic', 'motion', 'dynamic', 'cinematic'];

export const TransitionsTimelineTrack: React.FC<TransitionsTimelineTrackProps> = ({
  config,
  autoSfx,
  clipDuration,
  relPlayheadSec,
  selectedEventId,
  onSelectEvent,
  onSeekTo,
  onPreviewEvent,
  onUpdateEvent,
  onDeleteEvent,
  onAddManualEvent,
  onUndo,
  onRedo,
  onOpenTransitionsTab,
  onSuggestSfxForTransition,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragState, setDragState] = useState<{
    eventId: string;
    startSec: number;
  } | null>(null);

  const safeDur = Math.max(1, clipDuration);
  const playheadPct = Math.max(0, Math.min(100, (relPlayheadSec / safeDur) * 100));
  const isDraftMode = Boolean(config.hasPendingDraft && Array.isArray(config.draftEvents));
  const events = useMemo(
    () => (isDraftMode ? config.draftEvents ?? [] : config.events ?? []),
    [isDraftMode, config.draftEvents, config.events]
  );

  const selectedEvent = useMemo(
    () => events.find((e) => e.id === selectedEventId) ?? null,
    [events, selectedEventId]
  );

  const sfxEvents = useMemo(() => {
    if (!autoSfx) return [];
    return autoSfx.hasPendingDraft && autoSfx.draftEvents ? autoSfx.draftEvents : autoSfx.events;
  }, [autoSfx]);

  const isCoveredByAutoSfx = (t: number) =>
    sfxEvents.some((ev) => Math.abs(ev.startSec - t) <= 0.48);

  if (!config.enabled && events.length === 0) {
    return null;
  }

  return (
    <div className="space-y-2 border-t border-zinc-800/80 pt-3">
      <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onOpenTransitionsTab}
            className="inline-flex items-center gap-1.5 font-medium text-zinc-300 hover:text-white whitespace-nowrap"
          >
            <Film className="h-3.5 w-3.5 text-sky-400" />
            <span>Auto Transitions</span>
          </button>
          <span className="font-mono text-[10px] text-zinc-500 tabular-nums whitespace-nowrap">
            {events.length} {events.length === 1 ? 'transição' : 'transições'}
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
            onClick={() => onAddManualEvent(relPlayheadSec)}
            title={`Adicionar transição em ${relPlayheadSec.toFixed(1)}s`}
            className="inline-flex items-center gap-1 rounded border border-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-200 hover:bg-zinc-800 whitespace-nowrap"
          >
            <Plus className="h-3 w-3" />
            Transição aqui
          </button>
          {!isDraftMode && (
            <>
              <button
                type="button"
                disabled={(config.undoStack?.length ?? 0) === 0}
                onClick={onUndo}
                title="Desfazer edição de Auto Transitions"
                className="inline-flex items-center gap-1 rounded border border-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:bg-zinc-800 disabled:opacity-35 whitespace-nowrap"
              >
                <Undo2 className="h-3 w-3" />
                Desfazer
              </button>
              <button
                type="button"
                disabled={(config.redoStack?.length ?? 0) === 0}
                onClick={onRedo}
                title="Refazer edição de Auto Transitions"
                className="inline-flex items-center gap-1 rounded border border-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:bg-zinc-800 disabled:opacity-35 whitespace-nowrap"
              >
                <Redo2 className="h-3 w-3" />
                Refazer
              </button>
            </>
          )}
        </div>
      </div>

      {/* Interactive Transitions Track */}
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
        {events.map((ev) => {
          const meta = getClientTransitionMeta(ev.type);
          const isDragging = dragState?.eventId === ev.id;
          const dispCenter = isDragging ? dragState.startSec : ev.startSec;
          const dur = Math.max(0.15, Math.min(1.5, ev.durationSec));
          const winStart =
            ev.type === 'fade_in'
              ? 0
              : ev.type === 'fade_out'
                ? Math.max(0, safeDur - dur)
                : Math.max(0, dispCenter - dur / 2);
          const leftPct = Math.max(0, Math.min(98, (winStart / safeDur) * 100));
          const widthPct = Math.max(2.4, (dur / safeDur) * 100);
          const isSelected = selectedEventId === ev.id;
          const isBoundary = ev.type === 'fade_in' || ev.type === 'fade_out';

          const beginDrag = (e: React.PointerEvent<HTMLElement>) => {
            e.stopPropagation();
            onSelectEvent(ev.id);
            if (isBoundary) {
              onSeekTo(ev.type === 'fade_in' ? 0 : Math.max(0, safeDur - dur - 0.25));
              return;
            }
            const targetEl = e.currentTarget;
            targetEl.setPointerCapture(e.pointerId);
            const originX = e.clientX;
            const origStart = ev.startSec;

            setDragState({ eventId: ev.id, startSec: origStart });

            const computeNextCenter = (clientX: number) => {
              if (!trackRef.current) return origStart;
              const rect = trackRef.current.getBoundingClientRect();
              const deltaSec = ((clientX - originX) / Math.max(1, rect.width)) * safeDur;
              return Number(
                Math.max(0.2, Math.min(safeDur - 0.2, origStart + deltaSec)).toFixed(2)
              );
            };

            const onMove = (moveEvt: PointerEvent) => {
              const nextStart = computeNextCenter(moveEvt.clientX);
              setDragState((prev) =>
                prev && prev.eventId === ev.id ? { ...prev, startSec: nextStart } : prev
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
              const nextStart = computeNextCenter(upEvt.clientX);
              if (Math.abs(nextStart - origStart) >= 0.04) {
                onUpdateEvent(ev.id, { startSec: nextStart });
                onSeekTo(Math.max(0, nextStart - dur * 0.65));
              }
              setDragState(null);
            };

            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp);
            window.addEventListener('pointercancel', onUp);
          };

          return (
            <div
              key={ev.id}
              title={`${meta.label} (${dur.toFixed(2)}s em ${dispCenter.toFixed(1)}s)${isBoundary ? '' : ' — Arraste para mover'}`}
              onPointerDown={beginDrag}
              onClick={(e) => {
                e.stopPropagation();
                onSelectEvent(ev.id);
                onSeekTo(
                  ev.type === 'fade_out'
                    ? Math.max(0, safeDur - dur - 0.25)
                    : Math.max(0, ev.startSec - dur * 0.65)
                );
              }}
              style={{
                left: `${leftPct}%`,
                width: `${Math.min(100 - leftPct, widthPct)}%`,
              }}
              className={`absolute top-1 bottom-1 flex items-center rounded-sm border px-1.5 text-left transition-colors overflow-hidden ${
                isBoundary ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'
              } ${meta.trackBgClass} ${
                isSelected ? 'ring-2 ring-white z-10' : 'opacity-90 hover:opacity-100'
              } ${!ev.enabled ? 'opacity-35 grayscale' : ''}`}
            >
              <span className="block truncate text-[9px] font-semibold text-white leading-none pointer-events-none">
                {meta.label}
              </span>
            </div>
          );
        })}

        {/* Playhead */}
        <div
          className="pointer-events-none absolute top-0 bottom-0 z-20 w-0.5 bg-white"
          style={{ left: `${playheadPct}%` }}
        />
      </div>

      {/* Inline Selected Transition Inspector */}
      {selectedEvent && (
        <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-2.5 text-[11px] space-y-2.5">
          {(() => {
            const meta = getClientTransitionMeta(selectedEvent.type);
            const showSfxSuggest =
              meta.isMotionSfxCandidate &&
              onSuggestSfxForTransition &&
              !isCoveredByAutoSfx(selectedEvent.startSec);

            return (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-zinc-100">
                      {meta.label} ·{' '}
                      {AUTO_TRANSITION_MOMENT_LABELS[selectedEvent.momentKind]}
                    </p>
                    <p className="truncate text-[10px] text-zinc-400">
                      {selectedEvent.reason}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onPreviewEvent(selectedEvent)}
                      className="inline-flex items-center gap-1 rounded border border-indigo-500/40 bg-indigo-500/15 px-2 py-1 text-[10px] font-medium text-indigo-200 hover:bg-indigo-500/25 whitespace-nowrap"
                    >
                      <Play className="h-3 w-3" />
                      Pré-visualizar
                    </button>
                    {showSfxSuggest && (
                      <button
                        type="button"
                        onClick={() =>
                          onSuggestSfxForTransition(selectedEvent.startSec, selectedEvent.type)
                        }
                        title="Adicionar som de transição correspondente sem duplicar"
                        className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-[10px] font-medium text-sky-300 hover:bg-sky-500/20 whitespace-nowrap"
                      >
                        <Volume2 className="h-3 w-3" />
                        Sugerir SFX
                      </button>
                    )}
                    <label className="inline-flex items-center gap-1 text-[10px] text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedEvent.enabled}
                        onChange={(e) =>
                          onUpdateEvent(selectedEvent.id, { enabled: e.target.checked })
                        }
                        className="h-3.5 w-3.5 accent-indigo-500"
                      />
                      Ativo
                    </label>
                    <button
                      type="button"
                      onClick={() => onDeleteEvent(selectedEvent.id)}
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
                      Efeito
                    </label>
                    <select
                      value={selectedEvent.type}
                      onChange={(e) => {
                        const nextType = e.target.value as AutoTransitionType;
                        const nextMeta = getClientTransitionMeta(nextType);
                        const nextStart =
                          nextType === 'fade_in'
                            ? 0
                            : nextType === 'fade_out'
                              ? safeDur
                              : selectedEvent.type === 'fade_in' ||
                                  selectedEvent.type === 'fade_out'
                                ? Math.min(safeDur - 0.4, Math.max(0.4, relPlayheadSec))
                                : selectedEvent.startSec;
                        onUpdateEvent(selectedEvent.id, {
                          type: nextType,
                          category: nextMeta.category,
                          direction: nextMeta.supportedDirections.includes(
                            selectedEvent.direction
                          )
                            ? selectedEvent.direction
                            : nextMeta.defaultDirection,
                          startSec: nextStart,
                        });
                      }}
                      className="w-full rounded border border-zinc-800 bg-[#111114] px-2 py-1 text-[11px] text-zinc-200 focus:outline-none"
                    >
                      {CATEGORIES.map((cat) => (
                        <optgroup key={cat} label={AUTO_TRANSITION_CATEGORY_LABELS[cat]}>
                          {AUTO_TRANSITION_LIBRARY.filter((i) => i.category === cat).map(
                            (opt) => (
                              <option key={opt.type} value={opt.type}>
                                {opt.label}
                              </option>
                            )
                          )}
                        </optgroup>
                      ))}
                    </select>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-[10px] text-zinc-500 mb-1">
                      <span>Duração</span>
                      <span className="font-mono text-zinc-300 tabular-nums">
                        {selectedEvent.durationSec.toFixed(2)}s
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.15}
                      max={1.5}
                      step={0.05}
                      value={selectedEvent.durationSec}
                      onChange={(e) =>
                        onUpdateEvent(selectedEvent.id, {
                          durationSec: Number(e.target.value),
                        })
                      }
                      className="w-full accent-indigo-500 cursor-pointer"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] text-zinc-500 mb-1">
                      Direção
                    </label>
                    <select
                      value={selectedEvent.direction}
                      disabled={meta.supportedDirections.length <= 1}
                      onChange={(e) =>
                        onUpdateEvent(selectedEvent.id, {
                          direction: e.target.value as AutoTransitionDirection,
                        })
                      }
                      className="w-full rounded border border-zinc-800 bg-[#111114] px-2 py-1 text-[11px] text-zinc-200 focus:outline-none disabled:opacity-50"
                    >
                      {meta.supportedDirections.map((dir) => (
                        <option key={dir} value={dir}>
                          {AUTO_TRANSITION_DIRECTION_LABELS[dir]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <div>
                      <label className="block text-[10px] text-zinc-500 mb-1">
                        Intensidade
                      </label>
                      <select
                        value={selectedEvent.intensity}
                        onChange={(e) =>
                          onUpdateEvent(selectedEvent.id, {
                            intensity: e.target.value as AutoTransitionIntensity,
                          })
                        }
                        className="w-full rounded border border-zinc-800 bg-[#111114] px-1.5 py-1 text-[11px] text-zinc-200 focus:outline-none"
                      >
                        {AUTO_TRANSITION_INTENSITY_OPTIONS.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] text-zinc-500 mb-1">
                        Tempo (s)
                      </label>
                      <input
                        type="number"
                        step={0.1}
                        min={selectedEvent.type === 'fade_in' ? 0 : 0.2}
                        max={
                          selectedEvent.type === 'fade_out'
                            ? Number(safeDur.toFixed(2))
                            : Number(Math.max(0.2, safeDur - 0.2).toFixed(2))
                        }
                        disabled={
                          selectedEvent.type === 'fade_in' ||
                          selectedEvent.type === 'fade_out'
                        }
                        value={selectedEvent.startSec}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v)) {
                            onUpdateEvent(selectedEvent.id, {
                              startSec: Math.max(0.2, Math.min(safeDur - 0.2, v)),
                            });
                          }
                        }}
                        className="w-full rounded border border-zinc-800 bg-[#111114] px-2 py-1 font-mono text-[11px] text-zinc-100 tabular-nums focus:outline-none disabled:opacity-50"
                      />
                    </div>
                  </div>
                </div>
              </>
            );
          })()}
        </div>
      )}
    </div>
  );
};
