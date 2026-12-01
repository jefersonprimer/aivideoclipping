import React, { useMemo, useRef, useState } from 'react';
import {
  Pause,
  Play,
  Redo2,
  Trash2,
  Undo2,
  Volume2,
  Wand2,
} from 'lucide-react';
import type { SfxLibraryClientItem } from '../../lib/api';
import type { AutoSfxConfig, AutoSfxEvent } from '../../types/studio';
import { SFX_CATEGORY_LABELS, SFX_CATEGORY_OPTIONS } from './autoSfxPresets';

interface SfxTimelineTrackProps {
  config: AutoSfxConfig;
  clipDuration: number;
  relPlayheadSec: number;
  library: SfxLibraryClientItem[];
  selectedEventId: string | null;
  playingSoloSfxId: string | null;
  onSelectEvent: (eventId: string | null) => void;
  onSeekTo: (relSec: number) => void;
  onUpdateEvent: (eventId: string, patch: Partial<AutoSfxEvent>) => void;
  onDeleteEvent: (eventId: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  onPlaySoloSfx: (item: SfxLibraryClientItem) => void;
  onOpenSfxTab: () => void;
}

export const SfxTimelineTrack: React.FC<SfxTimelineTrackProps> = ({
  config,
  clipDuration,
  relPlayheadSec,
  library,
  selectedEventId,
  playingSoloSfxId,
  onSelectEvent,
  onSeekTo,
  onUpdateEvent,
  onDeleteEvent,
  onUndo,
  onRedo,
  onPlaySoloSfx,
  onOpenSfxTab,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragState, setDragState] = useState<{
    eventId: string;
    startClientX: number;
    originStartSec: number;
    currentStartSec: number;
    durationSec: number;
  } | null>(null);

  const safeDur = Math.max(1, clipDuration);
  const playheadPct = Math.max(0, Math.min(100, (relPlayheadSec / safeDur) * 100));
  const isDraftMode = Boolean(
    config.hasPendingDraft && Array.isArray(config.draftEvents)
  );
  const events = useMemo(
    () => (isDraftMode ? config.draftEvents ?? [] : config.events ?? []),
    [isDraftMode, config.draftEvents, config.events]
  );

  const selectedEvent = useMemo(
    () => events.find((ev) => ev.id === selectedEventId) ?? null,
    [events, selectedEventId]
  );
  const selectedLibraryItem = useMemo(
    () =>
      selectedEvent
        ? library.find((item) => item.id === selectedEvent.sfxId) ?? null
        : null,
    [library, selectedEvent]
  );

  const categoryStyleByCat = useMemo(() => {
    const map = new Map<string, string>();
    for (const opt of SFX_CATEGORY_OPTIONS) {
      map.set(opt.id, opt.trackBgClass);
    }
    return map;
  }, []);

  if (!config.enabled && events.length === 0) {
    return null;
  }

  return (
    <div className="space-y-2 border-t border-zinc-800/80 pt-3">
      <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onOpenSfxTab}
            className="inline-flex items-center gap-1.5 font-medium text-zinc-300 hover:text-white whitespace-nowrap"
          >
            <Wand2 className="h-3.5 w-3.5 text-indigo-400" />
            <span>SFX</span>
          </button>
          <span className="font-mono text-[10px] text-zinc-500 tabular-nums whitespace-nowrap">
            {events.length} {events.length === 1 ? 'efeito' : 'efeitos'}
          </span>
          {isDraftMode && (
            <span className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-300 whitespace-nowrap">
              Prévia pendente
            </span>
          )}
        </div>

        {!isDraftMode && (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={(config.undoStack?.length ?? 0) === 0}
              onClick={onUndo}
              title="Desfazer edição de SFX"
              className="inline-flex items-center gap-1 rounded border border-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:bg-zinc-800 disabled:opacity-35 whitespace-nowrap"
            >
              <Undo2 className="h-3 w-3" />
              Desfazer
            </button>
            <button
              type="button"
              disabled={(config.redoStack?.length ?? 0) === 0}
              onClick={onRedo}
              title="Refazer edição de SFX"
              className="inline-flex items-center gap-1 rounded border border-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:bg-zinc-800 disabled:opacity-35 whitespace-nowrap"
            >
              <Redo2 className="h-3 w-3" />
              Refazer
            </button>
          </div>
        )}
      </div>

      {/* Interactive SFX Track Bar */}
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
          const displayStart =
            dragState?.eventId === ev.id ? dragState.currentStartSec : ev.startSec;
          const leftPct = Math.max(0, Math.min(99, (displayStart / safeDur) * 100));
          const widthPct = Math.max(1.8, (ev.durationSec / safeDur) * 100);
          const isSelected = selectedEventId === ev.id;
          const tone =
            categoryStyleByCat.get(ev.category) ??
            'bg-indigo-500/75 border-indigo-300/60';

          return (
            <button
              key={ev.id}
              type="button"
              title={`${ev.name} (${displayStart.toFixed(2)}s · ${Math.round(ev.volume * 100)}%) — Arraste para mover`}
              onPointerDown={(e) => {
                e.stopPropagation();
                onSelectEvent(ev.id);
                onSeekTo(ev.startSec);
                const el = e.currentTarget;
                el.setPointerCapture(e.pointerId);
                const startX = e.clientX;
                const originStart = ev.startSec;
                setDragState({
                  eventId: ev.id,
                  startClientX: startX,
                  originStartSec: originStart,
                  currentStartSec: originStart,
                  durationSec: ev.durationSec,
                });

                const onMove = (moveEvt: PointerEvent) => {
                  if (!trackRef.current) return;
                  const rect = trackRef.current.getBoundingClientRect();
                  const deltaSec =
                    ((moveEvt.clientX - startX) / Math.max(1, rect.width)) * safeDur;
                  const clamped = Math.max(
                    0,
                    Math.min(Math.max(0, safeDur - 0.15), originStart + deltaSec)
                  );
                  setDragState((prev) =>
                    prev && prev.eventId === ev.id
                      ? { ...prev, currentStartSec: Number(clamped.toFixed(2)) }
                      : prev
                  );
                };

                const onUp = (upEvt: PointerEvent) => {
                  window.removeEventListener('pointermove', onMove);
                  window.removeEventListener('pointerup', onUp);
                  window.removeEventListener('pointercancel', onUp);
                  try {
                    if (el.hasPointerCapture(upEvt.pointerId)) {
                      el.releasePointerCapture(upEvt.pointerId);
                    }
                  } catch {
                    // ignore
                  }
                  if (trackRef.current) {
                    const rect = trackRef.current.getBoundingClientRect();
                    const deltaSec =
                      ((upEvt.clientX - startX) / Math.max(1, rect.width)) * safeDur;
                    const nextStart = Number(
                      Math.max(
                        0,
                        Math.min(Math.max(0, safeDur - 0.15), originStart + deltaSec)
                      ).toFixed(2)
                    );
                    if (Math.abs(nextStart - originStart) >= 0.03) {
                      onUpdateEvent(ev.id, { startSec: nextStart });
                      onSeekTo(nextStart);
                    }
                  }
                  setDragState(null);
                };

                window.addEventListener('pointermove', onMove);
                window.addEventListener('pointerup', onUp);
                window.addEventListener('pointercancel', onUp);
              }}
              onClick={(e) => {
                e.stopPropagation();
                onSelectEvent(ev.id);
                onSeekTo(ev.startSec);
              }}
              style={{
                left: `${leftPct}%`,
                width: `${Math.min(100 - leftPct, widthPct)}%`,
              }}
              className={`absolute top-1 bottom-1 rounded-sm border px-1 text-left transition-colors overflow-hidden ${tone} ${
                isSelected ? 'ring-2 ring-white z-10' : 'opacity-90 hover:opacity-100'
              }`}
            >
              <span className="block truncate text-[9px] font-semibold text-white leading-none">
                {ev.name}
              </span>
            </button>
          );
        })}

        {/* Playhead */}
        <div
          className="pointer-events-none absolute top-0 bottom-0 z-20 w-0.5 bg-white"
          style={{ left: `${playheadPct}%` }}
        />
      </div>

      {/* Quick Inline Event Inspector */}
      {selectedEvent && (
        <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-2.5 text-[11px] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex items-center gap-2">
              {selectedLibraryItem && (
                <button
                  type="button"
                  onClick={() => onPlaySoloSfx(selectedLibraryItem)}
                  className="rounded border border-zinc-700 p-1 text-zinc-200 hover:bg-zinc-800 shrink-0"
                  title="Ouvir efeito isolado"
                >
                  {playingSoloSfxId === selectedLibraryItem.id ? (
                    <Pause className="h-3 w-3" />
                  ) : (
                    <Play className="h-3 w-3" />
                  )}
                </button>
              )}
              <div className="min-w-0">
                <p className="truncate font-semibold text-zinc-100">
                  {selectedEvent.name}
                </p>
                <p className="truncate text-[10px] text-zinc-400">
                  {SFX_CATEGORY_LABELS[selectedEvent.category]} · {selectedEvent.reason}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onDeleteEvent(selectedEvent.id)}
              className="inline-flex items-center gap-1 rounded border border-red-900/50 px-2 py-1 text-[10px] font-medium text-red-300 hover:bg-red-950/30 shrink-0 whitespace-nowrap"
            >
              <Trash2 className="h-3 w-3" />
              Remover
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
            <div>
              <label className="block text-[10px] text-zinc-500 mb-1">
                Substituir SFX
              </label>
              <select
                value={selectedEvent.sfxId}
                onChange={(e) => {
                  const chosen = library.find((item) => item.id === e.target.value);
                  if (!chosen) return;
                  onUpdateEvent(selectedEvent.id, {
                    sfxId: chosen.id,
                    name: chosen.name,
                    category: chosen.category,
                    durationSec: Number(
                      Math.min(chosen.durationSec, Math.max(0.25, safeDur - selectedEvent.startSec)).toFixed(2)
                    ),
                  });
                }}
                className="w-full rounded border border-zinc-800 bg-[#111114] px-2 py-1 text-[11px] text-zinc-200 focus:outline-none"
              >
                {library.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} ({SFX_CATEGORY_LABELS[item.category]})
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
                  max={Math.max(0, Number((safeDur - 0.1).toFixed(2)))}
                  value={selectedEvent.startSec}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (Number.isFinite(val)) {
                      onUpdateEvent(selectedEvent.id, {
                        startSec: Math.max(0, Math.min(safeDur - 0.1, val)),
                      });
                    }
                  }}
                  className="w-full rounded border border-zinc-800 bg-[#111114] px-2 py-1 font-mono text-[11px] text-zinc-100 tabular-nums focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] text-zinc-500 mb-1">
                  Duração (s)
                </label>
                <input
                  type="number"
                  step={0.1}
                  min={0.15}
                  max={8}
                  value={selectedEvent.durationSec}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (Number.isFinite(val)) {
                      onUpdateEvent(selectedEvent.id, {
                        durationSec: Math.max(0.15, Math.min(8, val)),
                      });
                    }
                  }}
                  className="w-full rounded border border-zinc-800 bg-[#111114] px-2 py-1 font-mono text-[11px] text-zinc-100 tabular-nums focus:outline-none"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-[10px] text-zinc-500 mb-1">
                <span className="inline-flex items-center gap-1">
                  <Volume2 className="h-3 w-3" />
                  Volume
                </span>
                <span className="font-mono text-zinc-300 tabular-nums">
                  {Math.round(selectedEvent.volume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1.5}
                step={0.05}
                value={selectedEvent.volume}
                onChange={(e) =>
                  onUpdateEvent(selectedEvent.id, { volume: Number(e.target.value) })
                }
                className="w-full accent-indigo-500 cursor-pointer"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
