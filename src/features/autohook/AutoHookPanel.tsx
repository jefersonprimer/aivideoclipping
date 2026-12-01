import React, { useState } from 'react';
import {
  Bookmark,
  Loader2,
  RefreshCw,
  ScanFace,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  AutoHookAnimationType,
  AutoHookBackgroundType,
  AutoHookCategory,
  AutoHookConfig,
  AutoHookPlacement,
  AutoHookStyleId,
} from '../../types/studio';
import {
  AUTO_HOOK_ANIMATIONS,
  AUTO_HOOK_BACKGROUNDS,
  AUTO_HOOK_CATEGORIES,
  AUTO_HOOK_PLACEMENTS,
  buildClientAutoHookConfig,
  CLIENT_AUTO_HOOK_TEMPLATES,
  getClientAutoHookTemplate,
} from './autoHookPresets';

interface AutoHookPanelProps {
  value: AutoHookConfig;
  onChange: (next: AutoHookConfig) => void;
  disabled?: boolean;
  compact?: boolean;
  favoriteHeadlines?: string[];
  onToggleFavoriteHeadline?: (headline: string) => void;
  onGenerateSuggestions?: () => Promise<void>;
  generatingSuggestions?: boolean;
  onAnalyzeFacePosition?: () => Promise<void>;
  analyzingPosition?: boolean;
  fallbackHeadline?: string;
}

export function AutoHookPanel({
  value,
  onChange,
  disabled = false,
  compact = false,
  favoriteHeadlines = [],
  onToggleFavoriteHeadline,
  onGenerateSuggestions,
  generatingSuggestions = false,
  onAnalyzeFacePosition,
  analyzingPosition = false,
  fallbackHeadline = '',
}: AutoHookPanelProps) {
  const [category, setCategory] = useState<AutoHookCategory>('all');
  const [subTab, setSubTab] = useState<'headline' | 'motion' | 'style'>('headline');

  const tpl = getClientAutoHookTemplate(value.styleId);
  const timing = value.timing ?? tpl.timing;
  const anim = value.animation ?? tpl.animation;
  const typo = value.typography ?? tpl.typography;
  const bg = value.background ?? tpl.background;
  const pos = value.position ?? {
    x: 0.5,
    y: 0.16,
    maxWidthPct: 86,
    autoFaceAvoidance: true,
    detectedFaceBox: null,
  };
  const introVisual = value.introVisual ?? {
    frameTimestampSec: 0.5,
    transitionType: 'fade' as const,
    transitionDurationSec: 0.45,
  };

  const activeHeadline = (
    value.headlineText ||
    value.suggestions?.[value.selectedSuggestionIndex ?? 0]?.text ||
    fallbackHeadline
  ).trim();
  const isFavorited = Boolean(
    activeHeadline && favoriteHeadlines.includes(activeHeadline)
  );

  const visibleTemplates =
    category === 'all'
      ? CLIENT_AUTO_HOOK_TEMPLATES
      : CLIENT_AUTO_HOOK_TEMPLATES.filter((t) => t.category === category);

  const applyTemplate = (styleId: AutoHookStyleId) => {
    const nextTpl = buildClientAutoHookConfig(styleId, {
      enabled: value.enabled,
      autoSelectTemplate: false,
      mode: value.mode,
      headlineText: value.headlineText,
      suggestions: value.suggestions,
      selectedSuggestionIndex: value.selectedSuggestionIndex,
      timing: value.timing,
      position: value.position,
      introVisual: value.introVisual,
      analysisSummary: value.analysisSummary,
    });
    onChange(nextTpl);
  };

  const updateTimingPreset = (preset: '2' | '3' | '5' | '7' | 'custom') => {
    const presetSeconds: Record<'2' | '3' | '5' | '7', number> = {
      '2': 2,
      '3': 3,
      '5': 5,
      '7': 7,
    };
    onChange({
      ...value,
      timing: {
        ...timing,
        preset,
        durationSec: preset === 'custom' ? timing.durationSec : presetSeconds[preset],
      },
    });
  };

  const applyPlacement = (placement: AutoHookPlacement) => {
    const presetY: Record<AutoHookPlacement, number> = {
      headline: 0.15,
      top: 0.13,
      center: 0.48,
      bottom: 0.72,
      smart_face: pos.y ?? 0.15,
      custom: pos.y ?? 0.18,
    };
    onChange({
      ...value,
      placement,
      position: {
        ...pos,
        x: placement === 'custom' ? pos.x : 0.5,
        y: presetY[placement],
        autoFaceAvoidance: placement !== 'custom',
      },
    });
  };

  return (
    <div className="space-y-4">
      {/* Header Row */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition-colors ${
              value.enabled
                ? 'border-white bg-white text-zinc-950'
                : 'border-zinc-800 bg-zinc-900 text-zinc-300'
            }`}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-4 w-4"
              aria-hidden="true"
            >
              <circle cx="15" cy="6" r="2.2" />
              <path d="M15 8.2V15a5 5 0 0 1-10 0v-2.2" />
              <path d="M5 12.8 3.2 14.6" />
            </svg>
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-zinc-100 whitespace-nowrap">
                Auto hook
              </span>
              <span className="rounded-md bg-zinc-800 px-1.5 py-0.5 text-[10px] font-medium text-zinc-400">
                Beta
              </span>
            </div>
            {!compact && (
              <p className="text-xs text-zinc-500 truncate">
                Abertura com headline gerada pela IA e posicionamento inteligente
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={value.enabled}
          aria-label="Ativar Auto hook"
          disabled={disabled}
          onClick={() => onChange({ ...value, enabled: !value.enabled })}
          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
            value.enabled
              ? 'border-white bg-white'
              : 'border-zinc-700 bg-zinc-800'
          }`}
        >
          <span
            className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
              value.enabled
                ? 'translate-x-5.5 bg-zinc-950'
                : 'translate-x-1 bg-zinc-400'
            }`}
          />
        </button>
      </div>

      {value.enabled && (
        <div className={`space-y-4 ${compact ? '' : 'sm:pl-11'}`}>
          {/* Mode + AI Auto Select Bar */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="grid grid-cols-2 gap-1 rounded-lg border border-zinc-800 bg-[#09090B] p-1">
              <button
                type="button"
                disabled={disabled}
                onClick={() => onChange({ ...value, mode: 'overlay' })}
                className={`rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  (value.mode ?? 'overlay') === 'overlay'
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Overlay sobre vídeo
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onChange({ ...value, mode: 'visual_intro' })}
                className={`rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  value.mode === 'visual_intro'
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Intro visual dedicada
              </button>
            </div>

            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                onChange({
                  ...value,
                  autoSelectTemplate: !value.autoSelectTemplate,
                })
              }
              className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                value.autoSelectTemplate
                  ? 'border-indigo-500/60 bg-indigo-500/10 text-indigo-200'
                  : 'border-zinc-800 bg-[#09090B] text-zinc-300 hover:border-zinc-700'
              }`}
            >
              <span className="flex items-center gap-1.5 whitespace-nowrap">
                <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
                Template automático por IA
              </span>
              <span className="font-mono text-[10px] uppercase">
                {value.autoSelectTemplate ? 'Ativo' : 'Manual'}
              </span>
            </button>
          </div>

          {/* Template Categories & Cards */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-zinc-400">
                Biblioteca de templates ({visibleTemplates.length})
              </span>
              <div className="flex flex-wrap items-center gap-1">
                {AUTO_HOOK_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategory(cat.id)}
                    className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                      category === cat.id
                        ? 'bg-zinc-800 text-zinc-100'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>

            <div
              className={`grid gap-2.5 ${
                compact ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-4'
              }`}
            >
              {visibleTemplates.map((card) => {
                const selected = value.styleId === card.id;
                return (
                  <button
                    key={card.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => applyTemplate(card.id)}
                    className="group text-left space-y-1.5 focus:outline-none cursor-pointer"
                  >
                    <div
                      className={`relative flex h-24 w-full flex-col overflow-hidden rounded-xl p-2.5 transition-all ${
                        selected
                          ? 'border-2 border-white ring-1 ring-white/25'
                          : 'border border-zinc-800 group-hover:border-zinc-700'
                      } ${
                        card.id === 'editorial'
                          ? 'justify-end bg-gradient-to-b from-stone-700/40 via-stone-800/75 to-stone-950'
                          : card.id === 'statement'
                            ? 'justify-end bg-gradient-to-br from-sky-900/40 via-zinc-900 to-black'
                            : card.id === 'sunset'
                              ? 'items-center justify-center bg-gradient-to-b from-fuchsia-950/50 via-zinc-900 to-amber-950/60'
                              : card.id === 'cinematic'
                                ? 'items-center justify-center bg-gradient-to-b from-slate-800/60 via-zinc-900 to-black'
                                : card.id === 'podcast'
                                  ? 'justify-end bg-gradient-to-b from-emerald-950/35 via-zinc-900 to-zinc-950'
                                  : 'items-center justify-center bg-gradient-to-b from-zinc-800/50 via-zinc-900 to-zinc-950'
                      }`}
                    >
                      {card.id === 'editorial' && (
                        <div className="border-l-2 border-lime-200 pl-2 leading-tight">
                          <span className="block text-[9px] text-zinc-300">
                            O poder
                          </span>
                          <span className="block font-serif text-xs italic font-bold text-lime-200">
                            silencioso
                          </span>
                        </div>
                      )}

                      {card.id === 'statement' && (
                        <div className="border-t-2 border-sky-400 bg-zinc-950/80 px-2 py-1 rounded text-center">
                          <span className="block text-[10px] font-bold leading-tight text-white">
                            Pare de esperar.
                          </span>
                        </div>
                      )}

                      {card.id === 'sunset' && (
                        <div className="rounded-md bg-gradient-to-r from-pink-500 to-orange-500 px-2 py-1 text-center text-[9px] font-extrabold text-white shadow">
                          ISSO MUDOU TUDO
                        </div>
                      )}

                      {card.id === 'classic' && (
                        <div className="rounded-md bg-white px-2 py-1 text-center text-[9px] font-extrabold text-zinc-950 shadow">
                          GANCHO DIRETO
                        </div>
                      )}

                      {card.id === 'minimal' && (
                        <span className="text-[11px] font-semibold text-zinc-100 drop-shadow">
                          Texto direto limpo
                        </span>
                      )}

                      {card.id === 'bold' && (
                        <div className="rounded bg-yellow-400 px-2 py-1 text-center text-[9px] font-extrabold text-zinc-950 shadow">
                          ATENÇÃO TOTAL
                        </div>
                      )}

                      {card.id === 'cinematic' && (
                        <div className="rounded-lg border border-slate-400/35 bg-slate-900/65 px-2.5 py-1.5 backdrop-blur-sm">
                          <span className="block font-serif text-[10px] font-bold tracking-wider text-slate-100">
                            História Real
                          </span>
                        </div>
                      )}

                      {card.id === 'podcast' && (
                        <div className="flex items-center gap-1.5 rounded-lg border border-emerald-400/50 bg-zinc-900/90 px-2 py-1">
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                          <span className="text-[9px] font-bold text-zinc-100 truncate">
                            Corte do episódio
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between px-0.5">
                      <span
                        className={`text-xs ${
                          selected
                            ? 'font-semibold text-zinc-100'
                            : 'text-zinc-400 group-hover:text-zinc-200'
                        }`}
                      >
                        {card.name}
                      </span>
                      <span className="text-[10px] text-zinc-500">
                        {card.badgeText}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sub-section switcher: Headline & Tempo | Animação & Posição | Fundo & Texto */}
          <div className="grid grid-cols-3 gap-1 rounded-lg border border-zinc-800 bg-[#09090B] p-1">
            {(
              [
                { id: 'headline', label: 'Headline & Tempo' },
                { id: 'motion', label: 'Animação & Rosto' },
                { id: 'style', label: 'Fundo & Tipografia' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`rounded-md py-1.5 px-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  subTab === tab.id
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {subTab === 'headline' && (
            <div className="space-y-3 rounded-xl border border-zinc-800/80 bg-[#09090B]/70 p-3.5">
              {/* Headline input + Regenerate + Favorite */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-zinc-300">
                    Headline de abertura
                  </label>
                  <div className="flex items-center gap-2">
                    {onGenerateSuggestions && (
                      <button
                        type="button"
                        disabled={disabled || generatingSuggestions}
                        onClick={() => void onGenerateSuggestions()}
                        className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-indigo-300 hover:border-zinc-700 hover:text-indigo-200 disabled:opacity-50"
                      >
                        {generatingSuggestions ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3 w-3" />
                        )}
                        {value.suggestions && value.suggestions.length > 0
                          ? 'Regenerar 3'
                          : 'Gerar com IA'}
                      </button>
                    )}
                    {onToggleFavoriteHeadline && activeHeadline && (
                      <button
                        type="button"
                        onClick={() => onToggleFavoriteHeadline(activeHeadline)}
                        title={
                          isFavorited
                            ? 'Remover dos favoritos'
                            : 'Salvar nos favoritos'
                        }
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                          isFavorited
                            ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                            : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <Bookmark className="h-3 w-3" />
                        {isFavorited ? 'Salvo' : 'Favoritar'}
                      </button>
                    )}
                  </div>
                </div>

                <input
                  type="text"
                  maxLength={120}
                  value={value.headlineText ?? ''}
                  disabled={disabled}
                  placeholder={
                    fallbackHeadline ||
                    'Digite uma headline própria ou gere 3 sugestões com IA...'
                  }
                  onChange={(e) =>
                    onChange({
                      ...value,
                      headlineText: e.target.value,
                    })
                  }
                  className="w-full rounded-lg border border-zinc-800 bg-[#141416] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-zinc-600 focus:outline-none"
                />

                {value.analysisSummary && (
                  <p className="text-[11px] text-zinc-400">
                    Assunto: <span className="text-zinc-200">{value.analysisSummary.mainTopic}</span>{' '}
                    · {value.analysisSummary.hookType} · {value.analysisSummary.tone}
                  </p>
                )}
              </div>

              {/* 3 AI Suggestions */}
              {value.suggestions && value.suggestions.length > 0 && (
                <div className="space-y-1.5">
                  <span className="block text-[11px] font-medium text-zinc-400">
                    Sugestões da IA (clique para aplicar)
                  </span>
                  <div className="space-y-1.5">
                    {value.suggestions.map((sug, idx) => {
                      const active =
                        (value.headlineText || '').trim() === sug.text.trim() ||
                        (value.selectedSuggestionIndex === idx &&
                          !value.headlineText);
                      const angleLabel =
                        sug.angle === 'impact'
                          ? 'Impacto'
                          : sug.angle === 'curiosity'
                            ? 'Curiosidade'
                            : 'Contexto';
                      return (
                        <button
                          key={sug.id}
                          type="button"
                          disabled={disabled}
                          onClick={() =>
                            onChange({
                              ...value,
                              headlineText: sug.text,
                              selectedSuggestionIndex: idx,
                            })
                          }
                          className={`w-full rounded-lg border px-2.5 py-2 text-left transition-colors ${
                            active
                              ? 'border-indigo-500/70 bg-indigo-500/10'
                              : 'border-zinc-800 bg-[#141416] hover:border-zinc-700'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-zinc-100">
                              {sug.text}
                            </span>
                            <span className="shrink-0 font-mono text-[10px] text-indigo-300">
                              {angleLabel}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[10px] text-zinc-500">
                            {sug.reason}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Saved Favorite Headlines */}
              {favoriteHeadlines.length > 0 && (
                <div className="space-y-1.5 border-t border-zinc-800/80 pt-2.5">
                  <span className="block text-[11px] font-medium text-zinc-400">
                    Headlines favoritas ({favoriteHeadlines.length})
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {favoriteHeadlines.map((fav) => (
                      <div
                        key={fav}
                        className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-[#141416] px-2 py-1 text-[11px] text-zinc-300"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            onChange({ ...value, headlineText: fav })
                          }
                          className="hover:text-white truncate max-w-[200px]"
                        >
                          {fav}
                        </button>
                        {onToggleFavoriteHeadline && (
                          <button
                            type="button"
                            onClick={() => onToggleFavoriteHeadline(fav)}
                            aria-label={`Remover favorito ${fav}`}
                            className="text-zinc-500 hover:text-red-400"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Timing Presets & Offset */}
              <div className="space-y-2 border-t border-zinc-800/80 pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-zinc-300">
                    Duração de exibição
                  </span>
                  <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                    {timing.durationSec.toFixed(1)}s · início em {timing.startOffsetSec.toFixed(1)}s
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {(['2', '3', '5', '7', 'custom'] as const).map((presetKey) => (
                    <button
                      key={presetKey}
                      type="button"
                      disabled={disabled}
                      onClick={() => updateTimingPreset(presetKey)}
                      className={`rounded-lg border py-1.5 text-xs font-medium transition-colors ${
                        timing.preset === presetKey
                          ? 'border-white bg-white text-zinc-950'
                          : 'border-zinc-800 bg-[#141416] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {presetKey === 'custom' ? 'Outro' : `${presetKey}s`}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Tempo (s)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={15}
                      step={0.5}
                      value={timing.durationSec}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          timing: {
                            ...timing,
                            preset: 'custom',
                            durationSec: Math.max(
                              1,
                              Math.min(15, Number(e.target.value) || 3)
                            ),
                          },
                        })
                      }
                      className="w-full rounded-lg border border-zinc-800 bg-[#141416] px-2.5 py-1.5 font-mono text-xs text-zinc-200 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Atraso inicial (s)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={15}
                      step={0.2}
                      value={timing.startOffsetSec}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          timing: {
                            ...timing,
                            startOffsetSec: Math.max(
                              0,
                              Math.min(15, Number(e.target.value) || 0)
                            ),
                          },
                        })
                      }
                      className="w-full rounded-lg border border-zinc-800 bg-[#141416] px-2.5 py-1.5 font-mono text-xs text-zinc-200 tabular-nums"
                    />
                  </div>
                </div>

                {value.mode === 'visual_intro' && (
                  <div className="grid grid-cols-2 gap-3 border-t border-zinc-800/80 pt-2.5">
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">
                        Transição da intro
                      </label>
                      <select
                        value={introVisual.transitionType}
                        onChange={(e) =>
                          onChange({
                            ...value,
                            introVisual: {
                              ...introVisual,
                              transitionType: e.target.value as
                                | 'fade'
                                | 'slide'
                                | 'zoom',
                            },
                          })
                        }
                        className="w-full rounded-lg border border-zinc-800 bg-[#141416] px-2.5 py-1.5 text-xs text-zinc-200"
                      >
                        <option value="fade">Fade suave</option>
                        <option value="slide">Slide lateral</option>
                        <option value="zoom">Zoom circular</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">
                        Frame da intro (s)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={0.5}
                        value={introVisual.frameTimestampSec}
                        onChange={(e) =>
                          onChange({
                            ...value,
                            introVisual: {
                              ...introVisual,
                              frameTimestampSec: Math.max(
                                0,
                                Number(e.target.value) || 0
                              ),
                            },
                          })
                        }
                        className="w-full rounded-lg border border-zinc-800 bg-[#141416] px-2.5 py-1.5 font-mono text-xs text-zinc-200 tabular-nums"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {subTab === 'motion' && (
            <div className="space-y-3 rounded-xl border border-zinc-800/80 bg-[#09090B]/70 p-3.5">
              {/* Animations */}
              <div className="space-y-2">
                <span className="block text-xs font-medium text-zinc-300">
                  Animação da headline
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  {AUTO_HOOK_ANIMATIONS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      disabled={disabled}
                      onClick={() =>
                        onChange({
                          ...value,
                          animation: {
                            ...anim,
                            type: item.id as AutoHookAnimationType,
                          },
                        })
                      }
                      className={`rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors ${
                        anim.type === item.id
                          ? 'border-indigo-500 bg-indigo-500/15 text-indigo-200 font-medium'
                          : 'border-zinc-800 bg-[#141416] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-5">
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Velocidade
                    </label>
                    <select
                      value={anim.speed}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          animation: {
                            ...anim,
                            speed: e.target.value as 'slow' | 'normal' | 'fast',
                          },
                        })
                      }
                      className="w-full rounded-lg border border-zinc-800 bg-[#141416] px-2 py-1.5 text-xs text-zinc-200"
                    >
                      <option value="slow">Lenta</option>
                      <option value="normal">Normal</option>
                      <option value="fast">Rápida</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Direção
                    </label>
                    <select
                      value={anim.direction}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          animation: {
                            ...anim,
                            direction: e.target.value as 'up' | 'down' | 'center',
                          },
                        })
                      }
                      className="w-full rounded-lg border border-zinc-800 bg-[#141416] px-2 py-1.5 text-xs text-zinc-200"
                    >
                      <option value="up">Para cima</option>
                      <option value="down">Para baixo</option>
                      <option value="center">Centro</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Entrada (ms)
                    </label>
                    <input
                      type="number"
                      min={80}
                      max={1500}
                      step={20}
                      value={anim.introMs}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          animation: {
                            ...anim,
                            introMs: Math.max(80, Math.min(1500, Number(e.target.value) || 260)),
                          },
                        })
                      }
                      className="w-full rounded-lg border border-zinc-800 bg-[#141416] px-2 py-1.5 font-mono text-xs text-zinc-200 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Saída (ms)
                    </label>
                    <input
                      type="number"
                      min={60}
                      max={1200}
                      step={20}
                      value={anim.outroMs}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          animation: {
                            ...anim,
                            outroMs: Math.max(60, Math.min(1200, Number(e.target.value) || 200)),
                          },
                        })
                      }
                      className="w-full rounded-lg border border-zinc-800 bg-[#141416] px-2 py-1.5 font-mono text-xs text-zinc-200 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Intensidade
                    </label>
                    <input
                      type="number"
                      min={0.4}
                      max={1.8}
                      step={0.1}
                      value={anim.intensity}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          animation: {
                            ...anim,
                            intensity: Math.max(0.4, Math.min(1.8, Number(e.target.value) || 1)),
                          },
                        })
                      }
                      className="w-full rounded-lg border border-zinc-800 bg-[#141416] px-2 py-1.5 font-mono text-xs text-zinc-200 tabular-nums"
                    />
                  </div>
                </div>
              </div>

              {/* Smart Face Positioning */}
              <div className="space-y-2 border-t border-zinc-800/80 pt-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-zinc-300">
                    Posicionamento inteligente
                  </span>
                  {onAnalyzeFacePosition && (
                    <button
                      type="button"
                      disabled={disabled || analyzingPosition}
                      onClick={() => void onAnalyzeFacePosition()}
                      className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-emerald-300 hover:border-zinc-700 disabled:opacity-50"
                    >
                      {analyzingPosition ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <ScanFace className="h-3 w-3" />
                      )}
                      Evitar rosto com IA
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                  {AUTO_HOOK_PLACEMENTS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => applyPlacement(p.id)}
                      className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                        value.placement === p.id
                          ? 'border-white bg-white text-zinc-950'
                          : 'border-zinc-800 bg-[#141416] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-3 gap-2 pt-1">
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Posição X ({Math.round(pos.x * 100)}%)
                    </label>
                    <input
                      type="range"
                      min={15}
                      max={85}
                      value={Math.round(pos.x * 100)}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          placement: 'custom',
                          position: {
                            ...pos,
                            x: Number(e.target.value) / 100,
                            autoFaceAvoidance: false,
                          },
                        })
                      }
                      className="w-full accent-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Posição Y ({Math.round(pos.y * 100)}%)
                    </label>
                    <input
                      type="range"
                      min={10}
                      max={88}
                      value={Math.round(pos.y * 100)}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          placement: 'custom',
                          position: {
                            ...pos,
                            y: Number(e.target.value) / 100,
                            autoFaceAvoidance: false,
                          },
                        })
                      }
                      className="w-full accent-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Largura ({pos.maxWidthPct}%)
                    </label>
                    <input
                      type="range"
                      min={44}
                      max={94}
                      value={pos.maxWidthPct}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          position: {
                            ...pos,
                            maxWidthPct: Number(e.target.value),
                          },
                        })
                      }
                      className="w-full accent-indigo-500"
                    />
                  </div>
                </div>

                {pos.zoneReason && (
                  <p className="text-[11px] text-emerald-300/90">
                    {pos.zoneReason}
                  </p>
                )}
              </div>
            </div>
          )}

          {subTab === 'style' && (
            <div className="space-y-3 rounded-xl border border-zinc-800/80 bg-[#09090B]/70 p-3.5">
              {/* Smart Background */}
              <div className="space-y-2">
                <span className="block text-xs font-medium text-zinc-300">
                  Smart Background
                </span>
                <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                  {AUTO_HOOK_BACKGROUNDS.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      disabled={disabled}
                      onClick={() =>
                        onChange({
                          ...value,
                          background: {
                            ...bg,
                            type: b.id as AutoHookBackgroundType,
                            opacity:
                              b.id === 'transparent'
                                ? 0
                                : bg.opacity < 0.2
                                  ? 0.85
                                  : bg.opacity,
                          },
                        })
                      }
                      className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                        bg.type === b.id
                          ? 'border-indigo-500 bg-indigo-500/15 text-indigo-200'
                          : 'border-zinc-800 bg-[#141416] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {b.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-3 pt-1 sm:grid-cols-4">
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Fundo
                    </label>
                    <input
                      type="color"
                      value={bg.color}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          background: { ...bg, color: e.target.value },
                        })
                      }
                      className="h-8 w-full cursor-pointer rounded border border-zinc-800 bg-[#141416]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Secundária
                    </label>
                    <input
                      type="color"
                      value={bg.secondaryColor || bg.color}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          background: { ...bg, secondaryColor: e.target.value },
                        })
                      }
                      className="h-8 w-full cursor-pointer rounded border border-zinc-800 bg-[#141416]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Opacidade ({Math.round(bg.opacity * 100)}%)
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(bg.opacity * 100)}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          background: {
                            ...bg,
                            opacity: Number(e.target.value) / 100,
                          },
                        })
                      }
                      className="w-full accent-indigo-500 mt-2"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Borda ({bg.borderWidth}px)
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={6}
                      value={bg.borderWidth}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          background: {
                            ...bg,
                            borderWidth: Number(e.target.value),
                            borderColor: bg.borderColor || typo.accentColor,
                          },
                        })
                      }
                      className="w-full accent-indigo-500 mt-2"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-1 sm:grid-cols-4">
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Cor da borda
                    </label>
                    <input
                      type="color"
                      value={bg.borderColor || typo.accentColor}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          background: { ...bg, borderColor: e.target.value },
                        })
                      }
                      className="h-8 w-full cursor-pointer rounded border border-zinc-800 bg-[#141416]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Raio ({bg.borderRadius}px)
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={28}
                      value={bg.borderRadius}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          background: { ...bg, borderRadius: Number(e.target.value) },
                        })
                      }
                      className="w-full accent-indigo-500 mt-2"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Padding H ({bg.paddingX}px)
                    </label>
                    <input
                      type="range"
                      min={8}
                      max={56}
                      value={bg.paddingX}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          background: { ...bg, paddingX: Number(e.target.value) },
                        })
                      }
                      className="w-full accent-indigo-500 mt-2"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Padding V ({bg.paddingY}px)
                    </label>
                    <input
                      type="range"
                      min={4}
                      max={36}
                      value={bg.paddingY}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          background: { ...bg, paddingY: Number(e.target.value) },
                        })
                      }
                      className="w-full accent-indigo-500 mt-2"
                    />
                  </div>
                </div>
              </div>

              {/* Typography Controls */}
              <div className="space-y-2 border-t border-zinc-800/80 pt-3">
                <span className="block text-xs font-medium text-zinc-300">
                  Tipografia da headline
                </span>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Fonte
                    </label>
                    <select
                      value={typo.fontFamily}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          typography: { ...typo, fontFamily: e.target.value },
                        })
                      }
                      className="w-full rounded-lg border border-zinc-800 bg-[#141416] px-2 py-1.5 text-xs text-zinc-200"
                    >
                      <option value="DejaVu Sans">DejaVu Sans</option>
                      <option value="DejaVu Serif">DejaVu Serif</option>
                      <option value="Liberation Sans">Liberation Sans</option>
                      <option value="Liberation Serif">Liberation Serif</option>
                      <option value="Noto Sans">Noto Sans</option>
                      <option value="JetBrains Mono">JetBrains Mono</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Tamanho ({typo.fontSize}px)
                    </label>
                    <input
                      type="range"
                      min={30}
                      max={82}
                      value={typo.fontSize}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          typography: {
                            ...typo,
                            fontSize: Number(e.target.value),
                          },
                        })
                      }
                      className="w-full accent-indigo-500 mt-2"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Texto
                    </label>
                    <input
                      type="color"
                      value={typo.color}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          typography: { ...typo, color: e.target.value },
                        })
                      }
                      className="h-8 w-full cursor-pointer rounded border border-zinc-800 bg-[#141416]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Destaque
                    </label>
                    <input
                      type="color"
                      value={typo.accentColor}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          typography: { ...typo, accentColor: e.target.value },
                        })
                      }
                      className="h-8 w-full cursor-pointer rounded border border-zinc-800 bg-[#141416]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 pt-1 sm:grid-cols-5">
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Peso
                    </label>
                    <select
                      value={typo.fontWeight}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          typography: {
                            ...typo,
                            fontWeight: e.target.value as 'medium' | 'bold' | 'extrabold',
                          },
                        })
                      }
                      className="w-full rounded-lg border border-zinc-800 bg-[#141416] px-2 py-1.5 text-xs text-zinc-200"
                    >
                      <option value="medium">Médio</option>
                      <option value="bold">Negrito</option>
                      <option value="extrabold">Extra forte</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Espaçamento ({typo.letterSpacing}px)
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={6}
                      step={0.5}
                      value={typo.letterSpacing}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          typography: {
                            ...typo,
                            letterSpacing: Number(e.target.value),
                          },
                        })
                      }
                      className="w-full accent-indigo-500 mt-2"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Contorno ({typo.outlineWidth}px)
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={6}
                      step={1}
                      value={typo.outlineWidth}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          typography: {
                            ...typo,
                            outlineWidth: Number(e.target.value),
                          },
                        })
                      }
                      className="w-full accent-indigo-500 mt-2"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Cor contorno
                    </label>
                    <input
                      type="color"
                      value={typo.outlineColor}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          typography: { ...typo, outlineColor: e.target.value },
                        })
                      }
                      className="h-8 w-full cursor-pointer rounded border border-zinc-800 bg-[#141416]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      Sombra texto ({typo.shadowDepth}px)
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={6}
                      step={1}
                      value={typo.shadowDepth}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          typography: {
                            ...typo,
                            shadowDepth: Number(e.target.value),
                          },
                        })
                      }
                      className="w-full accent-indigo-500 mt-2"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="grid grid-cols-3 gap-1 rounded-lg border border-zinc-800 bg-[#141416] p-0.5">
                    {(['left', 'center', 'right'] as const).map((al) => (
                      <button
                        key={al}
                        type="button"
                        onClick={() =>
                          onChange({
                            ...value,
                            typography: { ...typo, align: al },
                          })
                        }
                        className={`rounded px-2.5 py-1 text-[11px] font-medium ${
                          typo.align === al
                            ? 'bg-zinc-800 text-white'
                            : 'text-zinc-400'
                        }`}
                      >
                        {al === 'left'
                          ? 'Esq.'
                          : al === 'center'
                            ? 'Centro'
                            : 'Dir.'}
                      </button>
                    ))}
                  </div>

                  <label className="inline-flex items-center gap-1.5 text-xs text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={typo.uppercase}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          typography: { ...typo, uppercase: e.target.checked },
                        })
                      }
                      className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-900 accent-white"
                    />
                    Caixa alta
                  </label>

                  <label className="inline-flex items-center gap-1.5 text-xs text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={bg.shadow}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          background: { ...bg, shadow: e.target.checked },
                        })
                      }
                      className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-900 accent-white"
                    />
                    Sombra no card
                  </label>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
