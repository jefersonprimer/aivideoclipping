import React from 'react';
import {
  Copy,
  Crosshair,
  Plus,
  ShieldCheck,
  Trash2,
  Volume2,
  VolumeOff,
  VolumeX,
} from 'lucide-react';
import { formatTimecode } from '../../lib/api';
import type {
  TimelineAudioMuteZone,
  TimelineAudioMuteZoneMode,
} from '../../types/studio';

interface AudioMuteZonesPanelProps {
  zones: TimelineAudioMuteZone[];
  selectedZoneId: string | null;
  composedTimeSec: number;
  totalDurationSec: number;
  hasMainAudio: boolean;
  onSelectZone: (id: string | null) => void;
  onAddZoneAtCursor: (mode?: TimelineAudioMuteZoneMode) => void;
  onUpdateZone: (id: string, patch: Partial<TimelineAudioMuteZone>) => void;
  onDuplicateZone: (id: string) => void;
  onDeleteZone: (id: string) => void;
  onClearAllZones: () => void;
  onSeekTo: (composedSec: number) => void;
}

export const AudioMuteZonesPanel: React.FC<AudioMuteZonesPanelProps> = ({
  zones,
  selectedZoneId,
  composedTimeSec,
  totalDurationSec,
  hasMainAudio,
  onSelectZone,
  onAddZoneAtCursor,
  onUpdateZone,
  onDuplicateZone,
  onDeleteZone,
  onClearAllZones,
  onSeekTo,
}) => {
  const maxDur = Math.max(0.5, totalDurationSec || 10);
  const sortedZones = [...zones].sort((a, b) => a.startSec - b.startSec);
  const selectedZone =
    sortedZones.find((z) => z.id === selectedZoneId) ?? null;

  const setSelectedStart = (zone: TimelineAudioMuteZone, nextStartRaw: number) => {
    const safeStart = Math.max(0, Math.min(zone.endSec - 0.15, nextStartRaw));
    const roundedStart = Number(safeStart.toFixed(2));
    const span = zone.endSec - roundedStart;
    const nextFade = Number(Math.min(zone.fadeSec ?? 0.2, span / 2).toFixed(2));
    onUpdateZone(zone.id, { startSec: roundedStart, fadeSec: nextFade });
  };

  const setSelectedEnd = (zone: TimelineAudioMuteZone, nextEndRaw: number) => {
    const safeEnd = Math.min(maxDur, Math.max(zone.startSec + 0.15, nextEndRaw));
    const roundedEnd = Number(safeEnd.toFixed(2));
    const span = roundedEnd - zone.startSec;
    const nextFade = Number(Math.min(zone.fadeSec ?? 0.2, span / 2).toFixed(2));
    onUpdateZone(zone.id, { endSec: roundedEnd, fadeSec: nextFade });
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Header & Quick Actions */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-3">
        <div className="flex items-start gap-2.5">
          <div
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md border ${
              zones.length > 0
                ? 'border-red-500/50 bg-red-500/15 text-red-300'
                : 'border-zinc-800 bg-zinc-900 text-zinc-400'
            }`}
          >
            <VolumeX className="h-3.5 w-3.5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-zinc-100">
              Silenciar / Abafar Trechos
            </p>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              Escolha manualmente de X a Y para mutar ou abafar músicas com direitos autorais; o som volta ao normal depois.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            disabled={!hasMainAudio}
            onClick={() => onAddZoneAtCursor('mute')}
            className="flex items-center justify-center gap-1.5 rounded-lg bg-white px-2.5 py-2 text-[11px] font-semibold text-zinc-950 hover:bg-zinc-200 disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            Mutar aqui (X→Y)
          </button>
          <button
            type="button"
            disabled={!hasMainAudio}
            onClick={() => onAddZoneAtCursor('muffle')}
            className="flex items-center justify-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/20 disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
          >
            <VolumeOff className="h-3.5 w-3.5 shrink-0" />
            Abafar aqui
          </button>
        </div>

        <div className="flex items-start gap-1.5 rounded-md border border-zinc-800/80 bg-[#141418] px-2.5 py-2 text-[10px] text-zinc-400">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400 mt-0.5" />
          <span>
            Mutar (0%) evita detecção automática de copyright. Áudios adicionados por você na aba Mídia continuam tocando normalmente.
          </span>
        </div>
      </div>

      {/* Selected Zone Detailed Editor */}
      {selectedZone && (
        <div className="rounded-lg border border-white/15 bg-[#141418] p-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-zinc-100">
              Trecho selecionado
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onSeekTo(selectedZone.startSec)}
                title="Ir para o início (X)"
                className="rounded border border-zinc-700 bg-[#09090B] px-2 py-0.5 text-[10px] text-zinc-200 hover:bg-zinc-800 cursor-pointer"
              >
                Ir para X
              </button>
              <button
                type="button"
                onClick={() => onDuplicateZone(selectedZone.id)}
                title="Duplicar trecho"
                className="flex h-6 w-6 items-center justify-center rounded border border-zinc-700 bg-[#09090B] text-zinc-300 hover:bg-zinc-800 cursor-pointer"
              >
                <Copy className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => onDeleteZone(selectedZone.id)}
                title="Remover trecho"
                className="flex h-6 w-6 items-center justify-center rounded border border-zinc-700 bg-[#09090B] text-zinc-400 hover:text-red-400 hover:border-red-500/40 cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          </div>

          {/* Mode Toggle */}
          <div className="space-y-1">
            <span className="block text-[11px] font-medium text-zinc-400">
              Tipo de ação no trecho
            </span>
            <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-[#09090B] p-1">
              <button
                type="button"
                onClick={() => onUpdateZone(selectedZone.id, { mode: 'mute' })}
                className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                  selectedZone.mode === 'mute'
                    ? 'bg-red-500/20 text-red-200 ring-1 ring-red-400/50'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <VolumeX className="h-3.5 w-3.5" />
                Mutar (0%)
              </button>
              <button
                type="button"
                onClick={() => onUpdateZone(selectedZone.id, { mode: 'muffle' })}
                className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                  selectedZone.mode === 'muffle'
                    ? 'bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/50'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <VolumeOff className="h-3.5 w-3.5" />
                Abafar
              </button>
            </div>
          </div>

          {/* Start (X) and End (Y) Controls */}
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label className="block text-[11px] text-zinc-400">
                Início X (seg)
              </label>
              <input
                type="number"
                min={0}
                max={Number(Math.max(0, selectedZone.endSec - 0.15).toFixed(2))}
                step={0.1}
                value={selectedZone.startSec}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (Number.isFinite(val)) setSelectedStart(selectedZone, val);
                }}
                className="w-full rounded-md border border-zinc-800 bg-[#09090B] px-2 py-1.5 font-mono text-xs text-zinc-100 focus:border-white/40 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setSelectedStart(selectedZone, composedTimeSec)}
                className="flex w-full items-center justify-center gap-1 rounded border border-zinc-800 bg-[#09090B] py-1 text-[10px] text-zinc-300 hover:bg-zinc-800 hover:text-white cursor-pointer"
              >
                <Crosshair className="h-2.5 w-2.5" />
                Usar cursor ({formatTimecode(composedTimeSec)})
              </button>
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] text-zinc-400">
                Fim Y (seg)
              </label>
              <input
                type="number"
                min={Number((selectedZone.startSec + 0.15).toFixed(2))}
                max={Number(maxDur.toFixed(2))}
                step={0.1}
                value={selectedZone.endSec}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (Number.isFinite(val)) setSelectedEnd(selectedZone, val);
                }}
                className="w-full rounded-md border border-zinc-800 bg-[#09090B] px-2 py-1.5 font-mono text-xs text-zinc-100 focus:border-white/40 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setSelectedEnd(selectedZone, composedTimeSec)}
                className="flex w-full items-center justify-center gap-1 rounded border border-zinc-800 bg-[#09090B] py-1 text-[10px] text-zinc-300 hover:bg-zinc-800 hover:text-white cursor-pointer"
              >
                <Crosshair className="h-2.5 w-2.5" />
                Usar cursor ({formatTimecode(composedTimeSec)})
              </button>
            </div>
          </div>

          {/* Fade Smoothness */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] text-zinc-400">
              <span>Suavização (Fade X e Y)</span>
              <span className="font-mono text-zinc-200 tabular-nums">
                {(selectedZone.fadeSec ?? 0.2).toFixed(2)}s
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={Number(
                Math.min(1, Math.max(0.05, (selectedZone.endSec - selectedZone.startSec) / 2)).toFixed(2)
              )}
              step={0.05}
              value={selectedZone.fadeSec ?? 0.2}
              onChange={(e) =>
                onUpdateZone(selectedZone.id, {
                  fadeSec: Number(Number(e.target.value).toFixed(2)),
                })
              }
              className="w-full accent-white cursor-pointer"
            />
          </div>

          {/* Extra Muffle Controls */}
          {selectedZone.mode === 'muffle' && (
            <div className="space-y-2.5 rounded-md border border-amber-500/20 bg-[#09090B] p-2.5">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-zinc-400">
                  <span>Volume residual</span>
                  <span className="font-mono text-amber-200 tabular-nums">
                    {Math.round((selectedZone.attenuateVolume ?? 0.14) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.02}
                  max={0.5}
                  step={0.02}
                  value={selectedZone.attenuateVolume ?? 0.14}
                  onChange={(e) =>
                    onUpdateZone(selectedZone.id, {
                      attenuateVolume: Number(Number(e.target.value).toFixed(2)),
                    })
                  }
                  className="w-full accent-amber-400 cursor-pointer"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-zinc-400">
                  <span>Abafamento (corte agudos)</span>
                  <span className="font-mono text-amber-200 tabular-nums">
                    {selectedZone.muffleCutoffHz ?? 380} Hz
                  </span>
                </div>
                <input
                  type="range"
                  min={180}
                  max={1000}
                  step={20}
                  value={selectedZone.muffleCutoffHz ?? 380}
                  onChange={(e) =>
                    onUpdateZone(selectedZone.id, {
                      muffleCutoffHz: Number(e.target.value),
                    })
                  }
                  className="w-full accent-amber-400 cursor-pointer"
                />
              </div>
            </div>
          )}

          {/* Optional Label */}
          <div className="space-y-1">
            <label className="block text-[11px] text-zinc-400">
              Nota (opcional)
            </label>
            <input
              type="text"
              maxLength={40}
              placeholder="Ex: Música com copyright"
              value={selectedZone.label ?? ''}
              onChange={(e) =>
                onUpdateZone(selectedZone.id, { label: e.target.value })
              }
              className="w-full rounded-md border border-zinc-800 bg-[#09090B] px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-white/40 focus:outline-none"
            />
          </div>
        </div>
      )}

      {/* List of Marked Zones */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-zinc-400">
            Trechos marcados ({sortedZones.length})
          </span>
          {sortedZones.length > 0 && (
            <button
              type="button"
              onClick={onClearAllZones}
              className="text-[11px] text-zinc-500 hover:text-red-400 cursor-pointer"
            >
              Limpar tudo
            </button>
          )}
        </div>

        {sortedZones.length === 0 ? (
          <div className="rounded-lg border border-dashed border-zinc-800 bg-[#09090B]/60 p-4 text-center space-y-1.5">
            <Volume2 className="mx-auto h-4 w-4 text-zinc-600" />
            <p className="text-[11px] text-zinc-400">
              Nenhum trecho marcado ainda.
            </p>
            <p className="text-[10px] text-zinc-500">
              Posicione o cursor onde a música começa e clique em &ldquo;Mutar aqui (X→Y)&rdquo;. Depois arraste as bordas na timeline.
            </p>
          </div>
        ) : (
          <div className="space-y-1.5">
            {sortedZones.map((zone) => {
              const isSelected = zone.id === selectedZoneId;
              const isMuffle = zone.mode === 'muffle';
              const span = Math.max(0.15, zone.endSec - zone.startSec);
              return (
                <div
                  key={zone.id}
                  onClick={() => {
                    onSelectZone(zone.id);
                    onSeekTo(zone.startSec);
                  }}
                  className={`group flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-white/40 bg-[#18181D]'
                      : 'border-zinc-800/90 bg-[#09090B] hover:border-zinc-700 hover:bg-[#121216]'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${
                          isMuffle
                            ? 'bg-amber-500/15 text-amber-300'
                            : 'bg-red-500/15 text-red-300'
                        }`}
                      >
                        {isMuffle ? 'Abafado' : 'Mudo'}
                      </span>
                      <span className="font-mono text-[11px] text-zinc-100 tabular-nums">
                        {zone.startSec.toFixed(1)}s → {zone.endSec.toFixed(1)}s
                      </span>
                      <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
                        ({span.toFixed(1)}s)
                      </span>
                    </div>
                    {zone.label && (
                      <p className="truncate text-[10px] text-zinc-400">
                        {zone.label}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteZone(zone.id);
                    }}
                    title="Remover trecho"
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-zinc-500 hover:bg-white/[0.06] hover:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
