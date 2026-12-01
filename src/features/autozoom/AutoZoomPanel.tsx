import React, { useMemo } from 'react';
import {
  Check,
  Crosshair,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  RefreshCw,
  ScanFace,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react';
import type {
  AutoZoomConfig,
  AutoZoomIntensity,
  AutoZoomStyle,
} from '../../types/studio';
import {
  AUTO_ZOOM_INTENSITY_OPTIONS,
  AUTO_ZOOM_MOMENT_LABELS,
  AUTO_ZOOM_MOVEMENT_LABELS,
  AUTO_ZOOM_STYLE_OPTIONS,
} from './autoZoomPresets';

interface AutoZoomPanelProps {
  value: AutoZoomConfig;
  clipDuration: number;
  relPlayheadSec: number;
  selectedKeyframeId: string | null;
  generating: boolean;
  progressPct: number;
  progressMessage: string;
  onChange: (next: AutoZoomConfig) => void;
  onGenerate: (options?: { reuseAnalysis?: boolean; applyImmediately?: boolean }) => void;
  onCancel: () => void;
  onApplyDraft: () => void;
  onDiscardDraft: () => void;
  onRemoveAll: () => void;
  onSelectKeyframe: (keyframeId: string | null) => void;
  onSeekTo: (relSec: number) => void;
  onToggleKeyframeEnabled: (keyframeId: string, enabled: boolean) => void;
  onDeleteKeyframe: (keyframeId: string) => void;
  onAddManualKeyframe: (startSec: number) => void;
}

export const AutoZoomPanel: React.FC<AutoZoomPanelProps> = ({
  value,
  clipDuration,
  relPlayheadSec,
  selectedKeyframeId,
  generating,
  progressPct,
  progressMessage,
  onChange,
  onGenerate,
  onCancel,
  onApplyDraft,
  onDiscardDraft,
  onRemoveAll,
  onSelectKeyframe,
  onSeekTo,
  onToggleKeyframeEnabled,
  onDeleteKeyframe,
  onAddManualKeyframe,
}) => {
  const pct = Math.max(0, Math.min(100, Math.round(progressPct)));
  const isDraftMode = Boolean(
    value.hasPendingDraft && Array.isArray(value.draftKeyframes)
  );
  const activeKeyframes = useMemo(
    () => (isDraftMode ? value.draftKeyframes ?? [] : value.keyframes ?? []),
    [isDraftMode, value.draftKeyframes, value.keyframes]
  );
  const canRegenerate = Boolean(value.analysisCache);

  return (
    <div className="space-y-4 text-xs">
      {/* Header + Master Toggle */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md border ${
                value.enabled
                  ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-300'
                  : 'border-zinc-800 bg-zinc-900 text-zinc-400'
              }`}
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-zinc-100">Auto Zoom</p>
              <p className="text-[11px] text-zinc-400 truncate">
                {activeKeyframes.length} zoom{activeKeyframes.length === 1 ? '' : 's'}
                {value.analysisCache
                  ? ` · ${value.analysisCache.facesDetectedCount} ${
                      value.analysisCache.facesDetectedCount === 1 ? 'rosto' : 'rostos'
                    } detectado${value.analysisCache.facesDetectedCount === 1 ? '' : 's'}`
                  : ' · Ease-In-Out com rastreamento facial'}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={generating}
            onClick={() =>
              onChange({
                ...value,
                enabled: !value.enabled,
              })
            }
            aria-label="Ativar Auto Zoom"
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors disabled:opacity-40 ${
              value.enabled
                ? 'border-indigo-500 bg-indigo-500'
                : 'border-zinc-700 bg-zinc-800'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                value.enabled ? 'translate-x-4' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Pending Draft Review Banner */}
      {isDraftMode && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-amber-200">
              Prévia pronta ({activeKeyframes.length} zooms)
            </span>
            <span className="font-mono text-[10px] text-amber-300 tabular-nums">
              Não aplicado
            </span>
          </div>
          <p className="text-[11px] text-amber-100/80 leading-relaxed">
            Reproduza o vídeo para conferir as aproximações ou clique em um keyframe para ajustar o ponto focal antes de aplicar.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onApplyDraft}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-md bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500 whitespace-nowrap"
            >
              <Check className="h-3.5 w-3.5" />
              Aplicar ao corte
            </button>
            <button
              type="button"
              onClick={onDiscardDraft}
              className="inline-flex items-center justify-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 hover:bg-zinc-800 whitespace-nowrap"
            >
              <X className="h-3.5 w-3.5" />
              Descartar
            </button>
          </div>
        </div>
      )}

      {/* Intensity Presets */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="font-medium text-zinc-200">Intensidade</span>
          <span className="font-mono text-[10px] text-zinc-400">
            {AUTO_ZOOM_INTENSITY_OPTIONS.find((o) => o.id === value.intensity)?.rangeLabel}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {AUTO_ZOOM_INTENSITY_OPTIONS.map((opt) => {
            const active = value.intensity === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={generating}
                onClick={() =>
                  onChange({
                    ...value,
                    intensity: opt.id as AutoZoomIntensity,
                  })
                }
                className={`rounded-md border px-2 py-2 text-center transition-colors disabled:opacity-40 ${
                  active
                    ? 'border-indigo-500 bg-indigo-500/15 text-indigo-200 font-semibold'
                    : 'border-zinc-800 bg-[#111114] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                }`}
              >
                <span className="block text-[11px]">{opt.label}</span>
                <span className="block font-mono text-[9px] text-zinc-500">
                  {opt.rangeLabel}
                </span>
              </button>
            );
          })}
        </div>
        <p className="text-[11px] text-zinc-500">
          {AUTO_ZOOM_INTENSITY_OPTIONS.find((o) => o.id === value.intensity)?.description}
        </p>
      </div>

      {/* Style Presets */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="font-medium text-zinc-200">Estilo de movimento</span>
          <span className="text-[11px] text-zinc-400">
            {AUTO_ZOOM_STYLE_OPTIONS.find((s) => s.id === value.style)?.label}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {AUTO_ZOOM_STYLE_OPTIONS.map((opt) => {
            const active = value.style === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={generating}
                onClick={() =>
                  onChange({
                    ...value,
                    style: opt.id as AutoZoomStyle,
                  })
                }
                className={`rounded-md border px-2.5 py-2 text-left transition-colors disabled:opacity-40 whitespace-nowrap ${
                  active
                    ? 'border-indigo-500 bg-indigo-500/15 text-indigo-200 font-semibold'
                    : 'border-zinc-800 bg-[#111114] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
        <p className="text-[11px] text-zinc-500">
          {AUTO_ZOOM_STYLE_OPTIONS.find((s) => s.id === value.style)?.description}
        </p>
      </div>

      {/* Tracking, Timing & Min Gap */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-3">
        <label className="flex items-center justify-between gap-2 cursor-pointer">
          <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-200">
            <ScanFace className="h-3.5 w-3.5 text-zinc-400" />
            Rastreamento facial e proteção de cabeça
          </span>
          <input
            type="checkbox"
            checked={value.faceTracking}
            disabled={generating}
            onChange={(e) =>
              onChange({
                ...value,
                faceTracking: e.target.checked,
              })
            }
            className="h-4 w-4 accent-indigo-500"
          />
        </label>

        <label className="flex items-center justify-between gap-2 border-t border-zinc-800/80 pt-2.5 cursor-pointer">
          <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-200">
            <Crosshair className="h-3.5 w-3.5 text-zinc-400" />
            Foco inteligente no falante ativo
          </span>
          <input
            type="checkbox"
            checked={value.smartSpeakerFocus}
            disabled={generating}
            onChange={(e) =>
              onChange({
                ...value,
                smartSpeakerFocus: e.target.checked,
              })
            }
            className="h-4 w-4 accent-indigo-500"
          />
        </label>

        <label className="flex items-center justify-between gap-2 border-t border-zinc-800/80 pt-2.5 cursor-pointer">
          <span className="text-[11px] text-zinc-300">
            Incluir Zoom Out de respiro / contexto
          </span>
          <input
            type="checkbox"
            checked={value.includeZoomOut}
            disabled={generating}
            onChange={(e) =>
              onChange({
                ...value,
                includeZoomOut: e.target.checked,
              })
            }
            className="h-4 w-4 accent-indigo-500"
          />
        </label>

        <div className="border-t border-zinc-800/80 pt-2.5 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-zinc-300">
              Intervalo mínimo entre zooms
            </span>
            <span className="font-mono text-[11px] text-zinc-200 tabular-nums">
              {value.minTimeBetweenZoomsSec.toFixed(1)}s
            </span>
          </div>
          <input
            type="range"
            min={1.5}
            max={8.0}
            step={0.1}
            disabled={generating}
            value={value.minTimeBetweenZoomsSec}
            onChange={(e) =>
              onChange({
                ...value,
                minTimeBetweenZoomsSec: Number(e.target.value),
              })
            }
            className="w-full accent-indigo-500 cursor-pointer disabled:opacity-40"
          />
        </div>

        <div className="grid grid-cols-3 gap-2 border-t border-zinc-800/80 pt-2.5">
          <div>
            <label className="block text-[10px] text-zinc-500 mb-1">
              Entrada (s)
            </label>
            <input
              type="number"
              min={0.15}
              max={2.0}
              step={0.05}
              disabled={generating}
              value={value.defaultRampInSec}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) {
                  onChange({ ...value, defaultRampInSec: Math.max(0.15, Math.min(2.0, v)) });
                }
              }}
              className="w-full rounded border border-zinc-800 bg-[#111114] px-2 py-1 font-mono text-[11px] text-zinc-100 tabular-nums focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[10px] text-zinc-500 mb-1">
              Sustentar (s)
            </label>
            <input
              type="number"
              min={0.2}
              max={4.5}
              step={0.1}
              disabled={generating}
              value={value.defaultHoldSec}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) {
                  onChange({ ...value, defaultHoldSec: Math.max(0.2, Math.min(4.5, v)) });
                }
              }}
              className="w-full rounded border border-zinc-800 bg-[#111114] px-2 py-1 font-mono text-[11px] text-zinc-100 tabular-nums focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[10px] text-zinc-500 mb-1">
              Retorno (s)
            </label>
            <input
              type="number"
              min={0.15}
              max={2.5}
              step={0.05}
              disabled={generating}
              value={value.defaultRampOutSec}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) {
                  onChange({ ...value, defaultRampOutSec: Math.max(0.15, Math.min(2.5, v)) });
                }
              }}
              className="w-full rounded border border-zinc-800 bg-[#111114] px-2 py-1 font-mono text-[11px] text-zinc-100 tabular-nums focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Live SSE Progress & Cancel */}
      {generating && (
        <div className="rounded-lg border border-indigo-500/30 bg-indigo-500/10 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium text-indigo-200 min-w-0">
              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
              <span className="truncate">{progressMessage || 'Analisando rostos e momentos...'}</span>
            </span>
            <span className="font-mono text-[11px] text-indigo-200 tabular-nums shrink-0">
              {pct}%
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-900">
            <div
              className="h-full bg-indigo-500 transition-all duration-200"
              style={{ width: `${pct}%` }}
            />
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800 whitespace-nowrap"
            >
              <X className="h-3 w-3" />
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Primary Action Buttons */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={generating}
            onClick={() => onGenerate({ reuseAnalysis: false })}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-500 transition-colors disabled:opacity-40 whitespace-nowrap"
          >
            {generating ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Analisando...
              </>
            ) : (
              <>
                <ZoomIn className="h-3.5 w-3.5" />
                Gerar Prévia IA
              </>
            )}
          </button>

          {canRegenerate && !generating && (
            <button
              type="button"
              onClick={() => onGenerate({ reuseAnalysis: true })}
              title="Reutilizar rastreamento e análise com novas configurações"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-[#09090B] px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-900 transition-colors whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Re-gerar
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={generating}
            onClick={() =>
              isDraftMode
                ? onApplyDraft()
                : onGenerate({ reuseAnalysis: canRegenerate, applyImmediately: true })
            }
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/20 transition-colors disabled:opacity-40 whitespace-nowrap"
          >
            <Check className="h-3.5 w-3.5" />
            Aplicar tudo
          </button>

          <button
            type="button"
            disabled={generating || clipDuration < 0.6}
            onClick={() => onAddManualKeyframe(relPlayheadSec)}
            title={`Inserir zoom manual em ${relPlayheadSec.toFixed(1)}s`}
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-zinc-700 bg-[#09090B] px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-900 transition-colors disabled:opacity-40 whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{relPlayheadSec.toFixed(1)}s</span>
          </button>

          {activeKeyframes.length > 0 && !generating && (
            <button
              type="button"
              onClick={onRemoveAll}
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-red-900/50 bg-[#09090B] px-2.5 py-1.5 text-xs font-medium text-red-300 hover:bg-red-950/30 transition-colors whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Limpar
            </button>
          )}
        </div>
      </div>

      {/* Keyframes List */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-zinc-200">
            Keyframes ({activeKeyframes.length})
          </span>
          {value.analysisCache && (
            <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
              {value.analysisCache.moments.length} momentos analisados
            </span>
          )}
        </div>

        {activeKeyframes.length === 0 ? (
          <p className="py-3 text-center text-[11px] text-zinc-500">
            Nenhum keyframe ainda. Gere com IA ou adicione um zoom manual no playhead.
          </p>
        ) : (
          <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
            {activeKeyframes.map((kf) => {
              const isSelected = selectedKeyframeId === kf.id;
              return (
                <div
                  key={kf.id}
                  onClick={() => {
                    onSelectKeyframe(kf.id);
                    onSeekTo(kf.startSec);
                  }}
                  className={`cursor-pointer rounded-md border px-2.5 py-2 transition-colors ${
                    isSelected
                      ? 'border-indigo-500 bg-indigo-500/10'
                      : 'border-zinc-800/80 bg-[#111114] hover:border-zinc-700'
                  } ${!kf.enabled ? 'opacity-50' : ''}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold text-zinc-100">
                          {AUTO_ZOOM_MOVEMENT_LABELS[kf.movementType]}
                        </span>
                        <span className="font-mono text-[10px] text-indigo-300 tabular-nums">
                          {kf.peakZoom.toFixed(2)}×
                        </span>
                        <span className="font-mono text-[10px] text-zinc-400 tabular-nums">
                          {kf.startSec.toFixed(1)}s–{kf.endSec.toFixed(1)}s
                        </span>
                      </div>
                      <p className="text-[10px] text-zinc-400 truncate" title={kf.reason}>
                        {AUTO_ZOOM_MOMENT_LABELS[kf.momentKind]}
                        {kf.speaker ? ` · ${kf.speaker}` : ''} · {kf.reason}
                      </p>
                    </div>

                    <div
                      className="flex items-center gap-1 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => onToggleKeyframeEnabled(kf.id, !kf.enabled)}
                        title={kf.enabled ? 'Desativar keyframe' : 'Ativar keyframe'}
                        className="rounded border border-zinc-700 p-1 text-zinc-300 hover:bg-zinc-800"
                      >
                        {kf.enabled ? (
                          <Eye className="h-3 w-3" />
                        ) : (
                          <EyeOff className="h-3 w-3 text-zinc-500" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteKeyframe(kf.id)}
                        title="Excluir keyframe"
                        className="rounded border border-red-900/50 p-1 text-red-300 hover:bg-red-950/30"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
