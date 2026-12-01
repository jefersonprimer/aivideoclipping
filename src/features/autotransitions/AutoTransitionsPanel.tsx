import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  Film,
  Layers,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Shuffle,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type {
  AutoSfxConfig,
  AutoTransitionCategory,
  AutoTransitionConfig,
  AutoTransitionIntensity,
  AutoTransitionStyle,
  AutoTransitionType,
} from '../../types/studio';
import {
  AUTO_TRANSITION_CATEGORY_LABELS,
  AUTO_TRANSITION_INTENSITY_OPTIONS,
  AUTO_TRANSITION_LIBRARY,
  AUTO_TRANSITION_MOMENT_LABELS,
  AUTO_TRANSITION_STYLE_OPTIONS,
  getClientTransitionMeta,
} from './autoTransitionsPresets';

interface AutoTransitionsPanelProps {
  value: AutoTransitionConfig;
  autoSfx?: AutoSfxConfig;
  clipDuration: number;
  relPlayheadSec: number;
  selectedEventId: string | null;
  generating: boolean;
  applyingAll: boolean;
  progressPct: number;
  progressMessage: string;
  applyAllMessage?: string | null;
  onChange: (next: AutoTransitionConfig) => void;
  onGenerate: (options?: {
    reuseAnalysis?: boolean;
    applyImmediately?: boolean;
    randomize?: boolean;
  }) => void;
  onCancel: () => void;
  onPreview: () => void;
  onApplyDraft: () => void;
  onDiscardDraft: () => void;
  onApplyToAllClips: () => void;
  onRemoveAll: () => void;
  onSelectEvent: (eventId: string | null) => void;
  onSeekTo: (relSec: number) => void;
  onToggleEventEnabled: (eventId: string, enabled: boolean) => void;
  onDeleteEvent: (eventId: string) => void;
  onAddManualEvent: (type: AutoTransitionType, startSec: number) => void;
  onSuggestSfxForTransition?: (startSec: number, type: AutoTransitionType) => void;
}

const CATEGORIES: AutoTransitionCategory[] = ['basic', 'motion', 'dynamic', 'cinematic'];

const TransitionVisualPreviewBox: React.FC<{
  type: AutoTransitionType;
}> = ({ type }) => {
  const [phase, setPhase] = useState(0);
  const meta = getClientTransitionMeta(type);

  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const elapsed = ((now - start) % 1800) / 1800; // 0..1 loop every 1.8s
      setPhase(elapsed);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [type]);

  // Transition happens around phase 0.25..0.75 (normalized t in 0..1)
  const inTr = phase >= 0.2 && phase <= 0.8;
  const p = inTr ? (phase - 0.2) / 0.6 : phase < 0.2 ? 0 : 1;
  const isSceneB = phase >= 0.5;
  const bell = Math.sin(Math.PI * p);

  let sceneAStyle: React.CSSProperties = {
    opacity: isSceneB ? 0 : 1,
  };
  let sceneBStyle: React.CSSProperties = {
    opacity: isSceneB ? 1 : 0,
  };
  let overlayBg = 'transparent';
  let overlayOp = 0;

  switch (type) {
    case 'cross_dissolve':
    case 'film_dissolve':
      sceneAStyle = {
        opacity: 1 - p,
        filter: type === 'film_dissolve' ? `contrast(${1 + 0.15 * bell})` : undefined,
      };
      sceneBStyle = {
        opacity: p,
        filter: type === 'film_dissolve' ? `contrast(${1 + 0.15 * bell})` : undefined,
      };
      break;
    case 'fade_in':
      sceneAStyle = { opacity: 0 };
      sceneBStyle = { opacity: 1 };
      overlayBg = '#000000';
      overlayOp = Math.max(0, 1 - phase * 1.4);
      break;
    case 'fade_out':
      sceneAStyle = { opacity: 1 };
      sceneBStyle = { opacity: 0 };
      overlayBg = '#000000';
      overlayOp = Math.min(1, Math.max(0, (phase - 0.25) * 1.4));
      break;
    case 'dip_to_black':
      overlayBg = '#000000';
      overlayOp = inTr ? bell : 0;
      break;
    case 'dip_to_white':
      overlayBg = '#ffffff';
      overlayOp = inTr ? bell : 0;
      break;
    case 'smooth_zoom_in':
      sceneAStyle = {
        opacity: isSceneB ? 0 : 1,
        transform: `scale(${1 + (inTr && !isSceneB ? p * 0.45 : 0)})`,
      };
      sceneBStyle = {
        opacity: isSceneB ? 1 : 0,
        transform: `scale(${1 + (inTr && isSceneB ? (1 - p) * 0.28 : 0)})`,
      };
      break;
    case 'smooth_zoom_out':
      sceneAStyle = {
        opacity: isSceneB ? 0 : 1,
        transform: `scale(${1.28 - (inTr && !isSceneB ? p * 0.28 : 0)})`,
      };
      sceneBStyle = {
        opacity: isSceneB ? 1 : 0,
        transform: `scale(${1 + (inTr && isSceneB ? (1 - p) * 0.22 : 0)})`,
      };
      break;
    case 'zoom_blur':
      sceneAStyle = {
        opacity: isSceneB ? 0 : 1,
        transform: `scale(${1 + (inTr ? bell * 0.32 : 0)})`,
        filter: inTr ? `blur(${(bell * 4).toFixed(1)}px)` : undefined,
      };
      sceneBStyle = {
        opacity: isSceneB ? 1 : 0,
        transform: `scale(${1 + (inTr ? bell * 0.26 : 0)})`,
        filter: inTr ? `blur(${(bell * 4).toFixed(1)}px)` : undefined,
      };
      break;
    case 'motion_blur':
      sceneAStyle = {
        opacity: 1 - p,
        filter: inTr ? `blur(${(bell * 5).toFixed(1)}px)` : undefined,
      };
      sceneBStyle = {
        opacity: p,
        filter: inTr ? `blur(${(bell * 5).toFixed(1)}px)` : undefined,
      };
      break;
    case 'swipe_left':
    case 'push_transition':
    case 'whip_pan':
      sceneAStyle = {
        opacity: 1,
        transform: `translateX(${inTr ? -p * 100 : phase < 0.2 ? 0 : -100}%)`,
        filter:
          type === 'whip_pan' && inTr ? `blur(${(bell * 4.5).toFixed(1)}px)` : undefined,
      };
      sceneBStyle = {
        opacity: 1,
        transform: `translateX(${inTr ? (1 - p) * 100 : phase < 0.2 ? 100 : 0}%)`,
        filter:
          type === 'whip_pan' && inTr ? `blur(${(bell * 4.5).toFixed(1)}px)` : undefined,
      };
      break;
    case 'swipe_right':
      sceneAStyle = {
        opacity: 1,
        transform: `translateX(${inTr ? p * 100 : phase < 0.2 ? 0 : 100}%)`,
      };
      sceneBStyle = {
        opacity: 1,
        transform: `translateX(${inTr ? -(1 - p) * 100 : phase < 0.2 ? -100 : 0}%)`,
      };
      break;
    case 'slide_up':
      sceneAStyle = {
        opacity: 1,
        transform: `translateY(${inTr ? -p * 100 : phase < 0.2 ? 0 : -100}%)`,
      };
      sceneBStyle = {
        opacity: 1,
        transform: `translateY(${inTr ? (1 - p) * 100 : phase < 0.2 ? 100 : 0}%)`,
      };
      break;
    case 'slide_down':
      sceneAStyle = {
        opacity: 1,
        transform: `translateY(${inTr ? p * 100 : phase < 0.2 ? 0 : 100}%)`,
      };
      sceneBStyle = {
        opacity: 1,
        transform: `translateY(${inTr ? -(1 - p) * 100 : phase < 0.2 ? -100 : 0}%)`,
      };
      break;
    case 'soft_blur':
      sceneAStyle = {
        opacity: 1 - p,
        filter: inTr ? `blur(${(bell * 6).toFixed(1)}px)` : undefined,
      };
      sceneBStyle = {
        opacity: p,
        filter: inTr ? `blur(${(bell * 6).toFixed(1)}px)` : undefined,
      };
      break;
    case 'light_leak':
      sceneAStyle = { opacity: isSceneB ? 0 : 1 };
      sceneBStyle = { opacity: isSceneB ? 1 : 0 };
      overlayBg =
        'radial-gradient(circle at 70% 35%, rgba(251,191,36,0.92), rgba(249,115,22,0.55) 45%, transparent 78%)';
      overlayOp = inTr ? bell : 0;
      break;
  }

  return (
    <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-2.5 space-y-2">
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-semibold text-zinc-100">{meta.label}</span>
        <span className="font-mono text-[10px] text-zinc-400">
          Prévia visual ({meta.defaultDurationSec.toFixed(2)}s)
        </span>
      </div>
      <div className="relative h-20 w-full overflow-hidden rounded-md border border-zinc-800 bg-zinc-950">
        {/* Cena A */}
        <div
          style={sceneAStyle}
          className="absolute inset-0 flex items-center justify-between bg-gradient-to-br from-indigo-900/90 via-slate-900 to-zinc-900 px-3"
        >
          <div className="space-y-0.5">
            <span className="inline-block rounded bg-indigo-500/25 px-1.5 py-0.5 font-mono text-[9px] text-indigo-200">
              CENA A
            </span>
            <p className="text-[11px] font-medium text-zinc-200">Plano inicial</p>
          </div>
          <div className="h-9 w-9 rounded-full border border-indigo-400/40 bg-indigo-500/25" />
        </div>

        {/* Cena B */}
        <div
          style={sceneBStyle}
          className="absolute inset-0 flex items-center justify-between bg-gradient-to-br from-emerald-900/85 via-teal-950 to-zinc-900 px-3"
        >
          <div className="space-y-0.5">
            <span className="inline-block rounded bg-emerald-500/25 px-1.5 py-0.5 font-mono text-[9px] text-emerald-200">
              CENA B
            </span>
            <p className="text-[11px] font-medium text-zinc-100">Novo corte</p>
          </div>
          <div className="h-9 w-9 rounded-md border border-emerald-400/40 bg-emerald-500/25" />
        </div>

        {/* Overlay (Dip / Fade / Light Leak) */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background: overlayBg,
            opacity: overlayOp,
          }}
        />
      </div>
      <p className="text-[10px] text-zinc-400 leading-relaxed">{meta.description}</p>
    </div>
  );
};

export const AutoTransitionsPanel: React.FC<AutoTransitionsPanelProps> = ({
  value,
  autoSfx,
  clipDuration,
  relPlayheadSec,
  selectedEventId,
  generating,
  applyingAll,
  progressPct,
  progressMessage,
  applyAllMessage,
  onChange,
  onGenerate,
  onCancel,
  onPreview,
  onApplyDraft,
  onDiscardDraft,
  onApplyToAllClips,
  onRemoveAll,
  onSelectEvent,
  onSeekTo,
  onToggleEventEnabled,
  onDeleteEvent,
  onAddManualEvent,
  onSuggestSfxForTransition,
}) => {
  const [activeCategory, setActiveCategory] = useState<AutoTransitionCategory>('basic');
  const [previewEffectType, setPreviewEffectType] = useState<AutoTransitionType>('cross_dissolve');

  const pct = Math.max(0, Math.min(100, Math.round(progressPct)));
  const isDraftMode = Boolean(value.hasPendingDraft && Array.isArray(value.draftEvents));
  const activeEvents = useMemo(
    () => (isDraftMode ? value.draftEvents ?? [] : value.events ?? []),
    [isDraftMode, value.draftEvents, value.events]
  );
  const canRegenerate = Boolean(value.analysisCache);

  const categoryEffects = useMemo(
    () => AUTO_TRANSITION_LIBRARY.filter((item) => item.category === activeCategory),
    [activeCategory]
  );

  const sfxEvents = useMemo(() => {
    if (!autoSfx) return [];
    return autoSfx.hasPendingDraft && autoSfx.draftEvents ? autoSfx.draftEvents : autoSfx.events;
  }, [autoSfx]);

  const isCoveredByAutoSfx = (t: number) =>
    sfxEvents.some((ev) => Math.abs(ev.startSec - t) <= 0.48);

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
              <Film className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-zinc-100">Auto Transitions</p>
              <p className="text-[11px] text-zinc-400 truncate">
                {activeEvents.length} transiç{activeEvents.length === 1 ? 'ão' : 'ões'}
                {value.analysisCache
                  ? ` · ${value.analysisCache.dryCutsPreservedCount} cortes secos preservados`
                  : ' · Seleção inteligente de cenas e cortes'}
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
            aria-label="Ativar Auto Transitions"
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

        {value.analysisCache && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[10px] text-zinc-400">
            <span className="rounded border border-zinc-800 bg-zinc-900/70 px-1.5 py-0.5 font-mono">
              {value.analysisCache.detectedChangesCount} mudanças detectadas
            </span>
            <span className="rounded border border-zinc-800 bg-zinc-900/70 px-1.5 py-0.5 font-mono">
              {value.analysisCache.sceneCutRatePerMin.toFixed(1)} cortes/min
            </span>
            {value.analysisCache.isFastPaced && (
              <span className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 font-mono text-amber-300">
                Ritmo rápido (corte seco preservado)
              </span>
            )}
          </div>
        )}
      </div>

      {/* Pending Draft Banner */}
      {isDraftMode && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-amber-200">
              Prévia pronta ({activeEvents.length} transições)
            </span>
            <span className="font-mono text-[10px] text-amber-300 tabular-nums">
              Não aplicado
            </span>
          </div>
          <p className="text-[11px] text-amber-100/80 leading-relaxed">
            Use Pré-visualizar para assistir às transições no player ou ajuste efeito, duração e direção na timeline antes de aplicar.
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onPreview}
              className="inline-flex items-center justify-center gap-1 rounded-md border border-amber-400/50 bg-amber-500/20 px-2.5 py-1.5 text-[11px] font-medium text-amber-100 hover:bg-amber-500/30 whitespace-nowrap"
            >
              <Play className="h-3 w-3" />
              Pré-visualizar
            </button>
            <button
              type="button"
              onClick={onApplyDraft}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-md bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500 whitespace-nowrap"
            >
              <Check className="h-3.5 w-3.5" />
              Aplicar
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

      {/* Transition Style */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-2">
        <span className="block font-medium text-zinc-200">Transition Style</span>
        <div className="grid grid-cols-2 gap-1.5">
          {AUTO_TRANSITION_STYLE_OPTIONS.map((opt) => {
            const active = value.style === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={generating}
                onClick={() =>
                  onChange({
                    ...value,
                    style: opt.id as AutoTransitionStyle,
                  })
                }
                title={opt.description}
                className={`rounded-md border px-2.5 py-1.5 text-left transition-colors disabled:opacity-40 ${
                  active
                    ? 'border-indigo-500 bg-indigo-500/15 text-zinc-100'
                    : 'border-zinc-800 bg-[#111114] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                }`}
              >
                <div className="font-semibold text-[11px]">{opt.label}</div>
                <div className="text-[10px] text-zinc-500 truncate">{opt.description}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Duration + Intensity */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-3">
        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="font-medium text-zinc-200">Transition Duration</span>
            <span className="font-mono text-[11px] text-indigo-300 tabular-nums">
              {value.defaultDurationSec.toFixed(2)}s
            </span>
          </div>
          <input
            type="range"
            min={0.15}
            max={1.5}
            step={0.05}
            disabled={generating}
            value={value.defaultDurationSec}
            onChange={(e) =>
              onChange({
                ...value,
                defaultDurationSec: Number(e.target.value),
              })
            }
            className="w-full accent-indigo-500 cursor-pointer"
          />
          <div className="flex justify-between text-[10px] font-mono text-zinc-500">
            <span>0.15s</span>
            <span>0.80s</span>
            <span>1.50s</span>
          </div>
        </div>

        <div className="space-y-1.5 pt-1 border-t border-zinc-800/80">
          <span className="block font-medium text-zinc-200">Transition Intensity</span>
          <div className="grid grid-cols-3 gap-1.5">
            {AUTO_TRANSITION_INTENSITY_OPTIONS.map((opt) => {
              const active = value.intensity === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={generating}
                  onClick={() =>
                    onChange({
                      ...value,
                      intensity: opt.id as AutoTransitionIntensity,
                    })
                  }
                  title={opt.description}
                  className={`rounded-md border px-2 py-1.5 text-center font-medium transition-colors disabled:opacity-40 ${
                    active
                      ? 'border-indigo-500 bg-indigo-500/15 text-indigo-200'
                      : 'border-zinc-800 bg-[#111114] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* AI & Coordination Toggles */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-2">
        <label className="flex items-center justify-between gap-2 cursor-pointer">
          <div>
            <span className="font-medium text-zinc-200">Smart Selection (IA)</span>
            <p className="text-[10px] text-zinc-500">
              Escolhe efeitos por cena, assunto, gameplay e passagem de tempo
            </p>
          </div>
          <input
            type="checkbox"
            checked={value.smartSelection}
            disabled={generating}
            onChange={(e) => onChange({ ...value, smartSelection: e.target.checked })}
            className="h-4 w-4 accent-indigo-500"
          />
        </label>

        <label className="flex items-center justify-between gap-2 cursor-pointer pt-1.5 border-t border-zinc-800/70">
          <span className="text-zinc-300">Preservar cortes secos em ritmo rápido</span>
          <input
            type="checkbox"
            checked={value.preserveDryCutsOnFastPace}
            disabled={generating}
            onChange={(e) =>
              onChange({ ...value, preserveDryCutsOnFastPace: e.target.checked })
            }
            className="h-4 w-4 accent-indigo-500"
          />
        </label>

        <label className="flex items-center justify-between gap-2 cursor-pointer pt-1.5 border-t border-zinc-800/70">
          <span className="text-zinc-300">Evitar conflito com Auto Zoom</span>
          <input
            type="checkbox"
            checked={value.avoidZoomConflict}
            disabled={generating}
            onChange={(e) =>
              onChange({ ...value, avoidZoomConflict: e.target.checked })
            }
            className="h-4 w-4 accent-indigo-500"
          />
        </label>
      </div>

      {/* Primary Action Controls */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-2.5">
        {generating ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="inline-flex items-center gap-1.5 font-medium text-indigo-300">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {progressMessage || 'Analisando cenas e transições...'}
              </span>
              <span className="font-mono text-zinc-400 tabular-nums">{pct}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full bg-indigo-500 transition-all duration-200"
                style={{ width: `${pct}%` }}
              />
            </div>
            <button
              type="button"
              onClick={onCancel}
              className="w-full rounded-md border border-zinc-700 bg-zinc-900 py-1.5 text-[11px] font-medium text-zinc-300 hover:bg-zinc-800"
            >
              Cancelar análise
            </button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onGenerate({ reuseAnalysis: false, applyImmediately: false })}
                className="inline-flex items-center justify-center gap-1.5 rounded-md bg-indigo-600 px-2.5 py-2 text-[11px] font-semibold text-white hover:bg-indigo-500 whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Preview IA
              </button>
              <button
                type="button"
                onClick={() =>
                  isDraftMode
                    ? onApplyDraft()
                    : onGenerate({ reuseAnalysis: canRegenerate, applyImmediately: true })
                }
                className="inline-flex items-center justify-center gap-1.5 rounded-md bg-emerald-600 px-2.5 py-2 text-[11px] font-semibold text-white hover:bg-emerald-500 whitespace-nowrap"
              >
                <Check className="h-3.5 w-3.5" />
                Apply
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() =>
                  onGenerate({
                    reuseAnalysis: canRegenerate,
                    applyImmediately: false,
                  })
                }
                className="inline-flex items-center justify-center gap-1 rounded-md border border-zinc-800 bg-[#111114] px-2 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800 whitespace-nowrap"
              >
                <RefreshCw className="h-3 w-3" />
                Regenerate
              </button>
              <button
                type="button"
                onClick={() =>
                  onGenerate({
                    reuseAnalysis: canRegenerate,
                    applyImmediately: false,
                    randomize: true,
                  })
                }
                className="inline-flex items-center justify-center gap-1 rounded-md border border-zinc-800 bg-[#111114] px-2 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800 whitespace-nowrap"
              >
                <Shuffle className="h-3 w-3" />
                Randomize
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={onPreview}
                disabled={activeEvents.length === 0}
                className="inline-flex items-center justify-center gap-1 rounded-md border border-zinc-800 bg-[#111114] px-2 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40 whitespace-nowrap"
              >
                <Play className="h-3 w-3" />
                Preview
              </button>
              <button
                type="button"
                onClick={onRemoveAll}
                disabled={activeEvents.length === 0}
                className="inline-flex items-center justify-center gap-1 rounded-md border border-red-900/50 bg-red-950/20 px-2 py-1.5 text-[11px] font-medium text-red-300 hover:bg-red-950/40 disabled:opacity-40 whitespace-nowrap"
              >
                <Trash2 className="h-3 w-3" />
                Remove All
              </button>
            </div>

            <button
              type="button"
              disabled={applyingAll}
              onClick={onApplyToAllClips}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
            >
              {applyingAll ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Layers className="h-3.5 w-3.5 text-indigo-300" />
              )}
              Apply to All Compatible Cuts
            </button>
            {applyAllMessage && (
              <p className="text-[10px] text-emerald-300 text-center">{applyAllMessage}</p>
            )}
          </>
        )}
      </div>

      {/* Transition Library + Visual Preview */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium text-zinc-200">Biblioteca de Transições</span>
          <span className="font-mono text-[10px] text-zinc-500">
            Playhead: {relPlayheadSec.toFixed(1)}s
          </span>
        </div>

        <div className="grid grid-cols-4 gap-1 rounded-md border border-zinc-800 bg-[#111114] p-1">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setActiveCategory(cat);
                const first = AUTO_TRANSITION_LIBRARY.find((i) => i.category === cat);
                if (first) setPreviewEffectType(first.type);
              }}
              className={`rounded px-1.5 py-1 text-[10px] font-medium transition-colors ${
                activeCategory === cat
                  ? 'bg-zinc-800 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {AUTO_TRANSITION_CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>

        <TransitionVisualPreviewBox type={previewEffectType} />

        <div className="space-y-1 max-h-48 overflow-y-auto pr-0.5">
          {categoryEffects.map((item) => {
            const isPreviewed = previewEffectType === item.type;
            const insertAt =
              item.isBoundaryOnly === 'start'
                ? 0
                : item.isBoundaryOnly === 'end'
                  ? clipDuration
                  : relPlayheadSec;
            return (
              <div
                key={item.type}
                onMouseEnter={() => setPreviewEffectType(item.type)}
                onClick={() => setPreviewEffectType(item.type)}
                className={`flex items-center justify-between gap-2 rounded-md border px-2 py-1.5 cursor-pointer transition-colors ${
                  isPreviewed
                    ? 'border-indigo-500/60 bg-indigo-500/10'
                    : 'border-zinc-800/80 bg-[#111114] hover:border-zinc-700'
                }`}
              >
                <div className="min-w-0">
                  <p className="font-medium text-zinc-100 truncate">{item.label}</p>
                  <p className="text-[10px] text-zinc-500 truncate">{item.description}</p>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPreviewEffectType(item.type);
                    onAddManualEvent(item.type, insertAt);
                  }}
                  title={`Inserir ${item.label}`}
                  className="shrink-0 inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[10px] font-medium text-zinc-200 hover:bg-zinc-800 whitespace-nowrap"
                >
                  <Plus className="h-3 w-3" />
                  Inserir
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Detected / Active Transitions List */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-medium text-zinc-200">
            Transições no clipe ({activeEvents.length})
          </span>
          <span className="font-mono text-[10px] text-zinc-500">
            Clique para editar na timeline
          </span>
        </div>

        {activeEvents.length === 0 ? (
          <p className="text-[11px] text-zinc-500 py-2 text-center">
            Nenhuma transição aplicada. Use Preview IA ou insira da biblioteca acima.
          </p>
        ) : (
          <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
            {activeEvents.map((ev) => {
              const meta = getClientTransitionMeta(ev.type);
              const isSelected = selectedEventId === ev.id;
              const sfxSuggested =
                meta.isMotionSfxCandidate &&
                onSuggestSfxForTransition &&
                !isCoveredByAutoSfx(ev.startSec);

              return (
                <div
                  key={ev.id}
                  onClick={() => {
                    onSelectEvent(ev.id);
                    setPreviewEffectType(ev.type);
                    const targetSeek =
                      ev.type === 'fade_out'
                        ? Math.max(0, clipDuration - ev.durationSec - 0.3)
                        : Math.max(0, ev.startSec - ev.durationSec * 0.65);
                    onSeekTo(targetSeek);
                  }}
                  className={`rounded-md border p-2 cursor-pointer transition-colors ${
                    isSelected
                      ? 'border-indigo-500 bg-indigo-500/10'
                      : 'border-zinc-800 bg-[#111114] hover:border-zinc-700'
                  } ${!ev.enabled ? 'opacity-50' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[10px] text-indigo-300 tabular-nums">
                          {ev.startSec.toFixed(1)}s
                        </span>
                        <span className="font-semibold text-zinc-100 truncate">
                          {meta.label}
                        </span>
                        <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
                          {ev.durationSec.toFixed(2)}s
                        </span>
                      </div>
                      <p className="text-[10px] text-zinc-400 truncate">
                        {AUTO_TRANSITION_MOMENT_LABELS[ev.momentKind]} · {ev.reason}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {sfxSuggested && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSuggestSfxForTransition(ev.startSec, ev.type);
                          }}
                          title="Sugerir efeito sonoro correspondente no Auto SFX"
                          className="inline-flex items-center gap-0.5 rounded border border-sky-500/40 bg-sky-500/10 px-1.5 py-0.5 text-[9px] font-medium text-sky-300 hover:bg-sky-500/20"
                        >
                          <Volume2 className="h-2.5 w-2.5" />
                          +SFX
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleEventEnabled(ev.id, !ev.enabled);
                        }}
                        title={ev.enabled ? 'Desativar transição' : 'Ativar transição'}
                        className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                      >
                        {ev.enabled ? (
                          <Eye className="h-3.5 w-3.5" />
                        ) : (
                          <EyeOff className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteEvent(ev.id);
                        }}
                        title="Remover transição"
                        className="rounded p-1 text-zinc-500 hover:bg-red-950/40 hover:text-red-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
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
