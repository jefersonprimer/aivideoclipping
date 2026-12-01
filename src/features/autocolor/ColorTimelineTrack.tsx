import React from 'react';
import { Palette, RotateCcw, Scissors, Undo2, Redo2 } from 'lucide-react';
import type { AutoColorConfig } from '../../types/studio';
import { resolveEffectiveClientColorState } from './autoColorPresets';

interface ColorTimelineTrackProps {
  config: AutoColorConfig;
  clipDuration: number;
  relPlayheadSec: number;
  selectedSegmentId: string | null;
  onSelectSegment: (id: string | null) => void;
  onSeekTo: (relSec: number) => void;
  onSplitAtPlayhead: () => void;
  onReset: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onOpenColorTab: () => void;
}

export const ColorTimelineTrack: React.FC<ColorTimelineTrackProps> = ({
  config,
  clipDuration,
  relPlayheadSec,
  selectedSegmentId,
  onSelectSegment,
  onSeekTo,
  onSplitAtPlayhead,
  onReset,
  onUndo,
  onRedo,
  onOpenColorTab,
}) => {
  const safeDur = Math.max(0.5, clipDuration);
  const effective = resolveEffectiveClientColorState(config, relPlayheadSec);
  const playheadPct = Math.max(0, Math.min(100, (relPlayheadSec / safeDur) * 100));

  const segmentsToRender =
    config.smartScene && effective.segments.length > 0
      ? effective.segments
      : [
          {
            id: 'global',
            startSec: 0,
            endSec: safeDur,
            label: config.enabled ? `Color (${config.mode})` : 'Original',
            enabled: config.enabled,
            adjustments: effective.adjustments,
          },
        ];

  return (
    <div className="space-y-1.5 border-t border-zinc-800/80 pt-2.5">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onOpenColorTab}
          className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-300 hover:text-zinc-100"
        >
          <Palette className="h-3.5 w-3.5 text-amber-300" />
          <span>Auto Color</span>
          <span className="font-mono text-[10px] text-zinc-500">
            {config.enabled
              ? config.smartScene && effective.segments.length > 1
                ? `${effective.segments.length} cenas · ${config.mode}`
                : config.mode
              : 'Desativado'}
          </span>
        </button>

        <div className="flex items-center gap-1">
          <button
            type="button"
            title="Dividir cena de cor no playhead"
            onClick={onSplitAtPlayhead}
            className="inline-flex items-center gap-1 rounded border border-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400 hover:text-zinc-100"
          >
            <Scissors className="h-3 w-3" />
            Dividir
          </button>
          <button
            type="button"
            title="Desfazer cor"
            disabled={!(config.undoStack?.length > 0)}
            onClick={onUndo}
            className="rounded border border-zinc-800 p-1 text-zinc-400 hover:text-zinc-100 disabled:opacity-35"
          >
            <Undo2 className="h-3 w-3" />
          </button>
          <button
            type="button"
            title="Refazer cor"
            disabled={!(config.redoStack?.length > 0)}
            onClick={onRedo}
            className="rounded border border-zinc-800 p-1 text-zinc-400 hover:text-zinc-100 disabled:opacity-35"
          >
            <Redo2 className="h-3 w-3" />
          </button>
          <button
            type="button"
            title="Resetar cores"
            onClick={onReset}
            className="rounded border border-zinc-800 p-1 text-zinc-400 hover:text-zinc-100"
          >
            <RotateCcw className="h-3 w-3" />
          </button>
        </div>
      </div>

      <div
        className="relative h-7 w-full overflow-hidden rounded-md border border-zinc-800 bg-[#09090B] cursor-pointer"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
          onSeekTo(frac * safeDur);
        }}
      >
        {segmentsToRender.map((seg) => {
          const leftPct = Math.max(0, Math.min(100, (seg.startSec / safeDur) * 100));
          const widthPct = Math.max(2, Math.min(100 - leftPct, ((seg.endSec - seg.startSec) / safeDur) * 100));
          const isSelected = selectedSegmentId === seg.id;
          return (
            <button
              key={seg.id}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelectSegment(seg.id === 'global' ? null : seg.id);
                onOpenColorTab();
                onSeekTo(seg.startSec + 0.05);
              }}
              style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
              className={`absolute top-0.5 bottom-0.5 flex items-center overflow-hidden rounded px-1.5 text-[10px] font-medium transition-colors border ${
                !config.enabled || !seg.enabled
                  ? 'border-zinc-800 bg-zinc-900/60 text-zinc-500'
                  : isSelected
                    ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                    : 'border-amber-500/35 bg-amber-500/10 text-amber-200/90 hover:bg-amber-500/20'
              }`}
            >
              <span className="truncate">{seg.label}</span>
            </button>
          );
        })}

        <div
          className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-white/80"
          style={{ left: `${playheadPct}%` }}
        />
      </div>
    </div>
  );
};
