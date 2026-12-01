import React from 'react';
import {
  Check,
  Columns2,
  Loader2,
  RotateCcw,
  Scissors,
  Sparkles,
  SunMedium,
  Undo2,
  Redo2,
  X,
} from 'lucide-react';
import type {
  AutoColorAdjustments,
  AutoColorConfig,
  AutoColorMode,
  AutoColorSegment,
} from '../../types/studio';
import {
  AUTO_COLOR_ISSUE_LABELS,
  AUTO_COLOR_MODE_OPTIONS,
  ZERO_CLIENT_COLOR_ADJUSTMENTS,
  resolveEffectiveClientColorState,
} from './autoColorPresets';

export type ColorCompareMode = 'before' | 'split' | 'after';

interface AutoColorPanelProps {
  value: AutoColorConfig;
  clipDuration: number;
  relPlayheadSec: number;
  selectedSegmentId: string | null;
  compareMode: ColorCompareMode;
  analyzing: boolean;
  applyingAll: boolean;
  progressPct: number;
  progressMessage: string;
  applyAllMessage: string | null;
  onChange: (next: AutoColorConfig) => void;
  onChangeCompareMode: (mode: ColorCompareMode) => void;
  onAnalyze: (opts?: { mode?: AutoColorMode; smartScene?: boolean; reuseAnalysis?: boolean }) => void;
  onCancelAnalyze: () => void;
  onApply: () => void;
  onReset: () => void;
  onSelectMode: (mode: AutoColorMode) => void;
  onUpdateAdjustments: (patch: Partial<AutoColorAdjustments>, targetSegmentId?: string | null) => void;
  onToggleSegmentEnabled: (segmentId: string, enabled: boolean) => void;
  onSplitSegmentAtPlayhead: () => void;
  onSeekTo: (relSec: number) => void;
  onSelectSegment: (id: string | null) => void;
  onUndo: () => void;
  onRedo: () => void;
  onApplyToAllClips: () => void;
}

const SLIDER_FIELDS: Array<{
  key: keyof AutoColorAdjustments;
  label: string;
  min: number;
  max: number;
}> = [
  { key: 'brightness', label: 'Brightness', min: -100, max: 100 },
  { key: 'exposure', label: 'Exposure', min: -100, max: 100 },
  { key: 'contrast', label: 'Contrast', min: -100, max: 100 },
  { key: 'saturation', label: 'Saturation', min: -100, max: 100 },
  { key: 'temperature', label: 'Temperature', min: -100, max: 100 },
  { key: 'tint', label: 'Tint', min: -100, max: 100 },
  { key: 'highlights', label: 'Highlights', min: -100, max: 100 },
  { key: 'shadows', label: 'Shadows', min: -100, max: 100 },
];

export const AutoColorPanel: React.FC<AutoColorPanelProps> = ({
  value,
  clipDuration,
  relPlayheadSec,
  selectedSegmentId,
  compareMode,
  analyzing,
  applyingAll,
  progressPct,
  progressMessage,
  applyAllMessage,
  onChange,
  onChangeCompareMode,
  onAnalyze,
  onCancelAnalyze,
  onApply,
  onReset,
  onSelectMode,
  onUpdateAdjustments,
  onToggleSegmentEnabled,
  onSplitSegmentAtPlayhead,
  onSeekTo,
  onSelectSegment,
  onUndo,
  onRedo,
  onApplyToAllClips,
}) => {
  const effective = resolveEffectiveClientColorState(value, relPlayheadSec);
  const targetSegment =
    value.smartScene && effective.segments.length > 0
      ? effective.segments.find((s) => s.id === selectedSegmentId) ?? effective.activeSegment
      : null;

  const displayedAdjustments: AutoColorAdjustments = targetSegment
    ? targetSegment.adjustments
    : value.enabled
      ? effective.adjustments
      : ZERO_CLIENT_COLOR_ADJUSTMENTS;

  const metrics = value.analysisCache?.globalMetrics;
  const issues = value.analysisCache?.summaryIssues ?? [];

  return (
    <div className="space-y-4 text-xs">
      {/* Enable Auto Color Correction */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <SunMedium className="h-4 w-4 text-amber-300 shrink-0" />
            <div className="min-w-0">
              <p className="font-semibold text-zinc-100 truncate">
                Auto Color Correction
              </p>
              <p className="text-[11px] text-zinc-400 truncate">
                Equilíbrio natural de luz, cor e tons de pele
              </p>
            </div>
          </div>
          <label className="inline-flex items-center gap-2 cursor-pointer shrink-0">
            <span className="text-[11px] text-zinc-400">
              {value.enabled ? 'Ativo' : 'Off'}
            </span>
            <input
              type="checkbox"
              aria-label="Enable Auto Color Correction"
              checked={value.enabled}
              onChange={(e) => {
                const enabled = e.target.checked;
                onChange({ ...value, enabled });
                if (enabled && !value.analysisCache) {
                  onAnalyze({ mode: value.mode === 'reset' ? 'auto' : value.mode });
                }
              }}
              className="h-4 w-4 accent-indigo-500"
            />
          </label>
        </div>

        {/* Before / After Preview Mode */}
        <div className="space-y-1.5 border-t border-zinc-800/80 pt-2.5">
          <div className="flex items-center justify-between text-[11px] text-zinc-400">
            <span>Before / After Preview</span>
            <span className="font-mono tabular-nums text-zinc-500">
              {compareMode === 'split'
                ? 'Divisor interativo'
                : compareMode === 'before'
                  ? 'Original'
                  : 'Corrigido'}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-zinc-800 bg-[#111114] p-1">
            {(
              [
                { id: 'before', label: 'Antes' },
                { id: 'split', label: 'Antes / Depois' },
                { id: 'after', label: 'Depois' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeCompareMode(opt.id)}
                className={`inline-flex items-center justify-center gap-1 rounded px-2 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  compareMode === opt.id
                    ? 'bg-indigo-600 text-white'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {opt.id === 'split' && <Columns2 className="h-3 w-3 shrink-0" />}
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Analyze / Apply / Reset Buttons */}
        <div className="flex items-center gap-2">
          {analyzing ? (
            <button
              type="button"
              onClick={onCancelAnalyze}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-500/40 bg-red-950/30 px-3 py-2 text-xs font-medium text-red-200 hover:bg-red-900/40 whitespace-nowrap shrink-0"
            >
              <X className="h-3.5 w-3.5" />
              Cancelar ({progressPct}%)
            </button>
          ) : (
            <button
              type="button"
              onClick={() =>
                onAnalyze({
                  mode: value.mode === 'reset' ? 'auto' : value.mode,
                  smartScene: value.smartScene,
                  reuseAnalysis: false,
                })
              }
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-500 whitespace-nowrap shrink-0"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {value.analysisCache ? 'Reanalisar IA' : 'Auto Analyze'}
            </button>
          )}
          <button
            type="button"
            onClick={onApply}
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-950/30 px-3 py-2 text-xs font-medium text-emerald-200 hover:bg-emerald-900/40 whitespace-nowrap shrink-0"
          >
            <Check className="h-3.5 w-3.5" />
            Apply
          </button>
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-zinc-800 px-2.5 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-900 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
        </div>

        {analyzing && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] text-indigo-300">
              <span className="inline-flex items-center gap-1.5 truncate">
                <Loader2 className="h-3 w-3 animate-spin shrink-0" />
                <span className="truncate">{progressMessage || 'Analisando frames...'}</span>
              </span>
              <span className="font-mono tabular-nums">{progressPct}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full bg-indigo-500 transition-all duration-200"
                style={{ width: `${Math.max(4, Math.min(100, progressPct))}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Diagnostics Summary (clean tabular typography, no pill clutter) */}
      {metrics && (
        <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-zinc-300">
            <span>Diagnóstico ({value.analysisCache?.frameCount ?? 0} frames)</span>
            <span className="font-mono tabular-nums text-zinc-400">
              {value.analysisCache?.skinToneDetected ? 'Pele protegida' : 'Sem pele dominante'}
            </span>
          </div>
          <p className="font-mono text-[11px] text-zinc-400 tabular-nums">
            Luma {Math.round(metrics.meanLuma)} · Contraste {Math.round(metrics.contrastSpread)} · Sat{' '}
            {Math.round(metrics.meanSaturation * 100)}%
          </p>
          <p className="text-[11px] text-zinc-300">
            {issues.map((iss) => AUTO_COLOR_ISSUE_LABELS[iss] ?? iss).join(' · ')}
          </p>
        </div>
      )}

      {/* Correction Mode */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-zinc-200">Correction Mode</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              title="Desfazer ajuste de cor"
              disabled={!(value.undoStack?.length > 0)}
              onClick={onUndo}
              className="rounded border border-zinc-800 p-1 text-zinc-400 hover:text-zinc-100 disabled:opacity-35"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Refazer ajuste de cor"
              disabled={!(value.redoStack?.length > 0)}
              onClick={onRedo}
              className="rounded border border-zinc-800 p-1 text-zinc-400 hover:text-zinc-100 disabled:opacity-35"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {AUTO_COLOR_MODE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              title={opt.description}
              onClick={() => onSelectMode(opt.id)}
              className={`rounded-md border px-2.5 py-1.5 text-left text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                value.mode === opt.id
                  ? 'border-indigo-500 bg-indigo-500/15 text-indigo-200'
                  : 'border-zinc-800 bg-[#111114] text-zinc-300 hover:border-zinc-700'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {/* Smart Scene Level Toggle */}
        <label className="flex items-center justify-between gap-2 border-t border-zinc-800/80 pt-2.5 cursor-pointer">
          <div>
            <span className="block font-medium text-zinc-200">Smart Scene Correction</span>
            <span className="block text-[10px] text-zinc-400">
              Ajusta por cena com suavização temporal entre cortes
            </span>
          </div>
          <input
            type="checkbox"
            checked={value.smartScene}
            onChange={(e) => {
              const smartScene = e.target.checked;
              onChange({ ...value, smartScene, enabled: true });
            }}
            className="h-4 w-4 accent-indigo-500"
          />
        </label>
      </div>

      {/* 8 Manual Sliders */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-zinc-200">
            {targetSegment ? `Ajuste · ${targetSegment.label}` : 'Ajustes Manuais'}
          </span>
          {targetSegment && (
            <button
              type="button"
              onClick={() => onSelectSegment(null)}
              className="text-[11px] text-indigo-300 hover:text-indigo-200"
            >
              Editar global
            </button>
          )}
        </div>

        <div className="space-y-2.5">
          {SLIDER_FIELDS.map(({ key, label, min, max }) => {
            const val = displayedAdjustments[key] ?? 0;
            return (
              <label key={key} className="block space-y-1 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="text-zinc-300">{label}</span>
                  <span className="font-mono tabular-nums text-zinc-400">
                    {val > 0 ? `+${val}` : val}
                  </span>
                </div>
                <input
                  type="range"
                  aria-label={label}
                  min={min}
                  max={max}
                  step={1}
                  value={val}
                  onChange={(e) =>
                    onUpdateAdjustments(
                      { [key]: Number(e.target.value) },
                      targetSegment?.id ?? null
                    )
                  }
                  className="w-full accent-indigo-500"
                />
              </label>
            );
          })}
        </div>
      </div>

      {/* Smart Scene Segments List */}
      {value.smartScene && (
        <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-zinc-200">
              Cenas ({effective.segments.length})
            </span>
            <button
              type="button"
              disabled={clipDuration < 1}
              onClick={onSplitSegmentAtPlayhead}
              className="inline-flex items-center gap-1 rounded border border-zinc-800 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-900 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Scissors className="h-3 w-3" />
              Dividir no playhead
            </button>
          </div>
          {effective.segments.length === 0 ? (
            <p className="text-[11px] text-zinc-500">
              Clique em Auto Analyze para mapear cenas e variações de luz.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {effective.segments.map((seg: AutoColorSegment) => {
                const isSelected = targetSegment?.id === seg.id;
                return (
                  <div
                    key={seg.id}
                    className={`flex items-center justify-between gap-2 rounded border px-2.5 py-1.5 transition-colors ${
                      isSelected
                        ? 'border-indigo-500 bg-indigo-500/10'
                        : 'border-zinc-800 bg-[#111114] hover:border-zinc-700'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectSegment(seg.id);
                        onSeekTo(seg.startSec + 0.05);
                      }}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="truncate font-medium text-zinc-200">{seg.label}</p>
                      <p className="font-mono text-[10px] text-zinc-400 tabular-nums">
                        {seg.startSec.toFixed(1)}s – {seg.endSec.toFixed(1)}s
                      </p>
                    </button>
                    <input
                      type="checkbox"
                      checked={seg.enabled}
                      onChange={(e) => onToggleSegmentEnabled(seg.id, e.target.checked)}
                      className="h-3.5 w-3.5 accent-indigo-500 shrink-0"
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Batch Apply */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-2">
        <button
          type="button"
          disabled={applyingAll}
          onClick={onApplyToAllClips}
          className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          {applyingAll && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {applyingAll ? 'Aplicando em todos os clipes...' : 'Apply to All Clips'}
        </button>
        {applyAllMessage && (
          <p className="text-[11px] text-emerald-300 text-center">{applyAllMessage}</p>
        )}
      </div>
    </div>
  );
};
