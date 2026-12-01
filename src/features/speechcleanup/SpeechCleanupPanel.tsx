import React from 'react';
import { Loader2, Sparkles, Volume2 } from 'lucide-react';
import type {
  SpeechCleanupConfig,
  SpeechCleanupFillerCategories,
  SpeechCleanupPauseMode,
} from '../../types/studio';
import {
  FILLER_CATEGORY_OPTIONS,
  PAUSE_MODE_OPTIONS,
} from './speechCleanupPresets';

interface SpeechCleanupPanelProps {
  value: SpeechCleanupConfig;
  hasAudio?: boolean;
  applying?: boolean;
  progressPct?: number;
  progressMessage?: string;
  onChange: (next: SpeechCleanupConfig) => void;
  onApplyCleanup: () => void;
}

export function SpeechCleanupPanel({
  value,
  hasAudio = true,
  applying = false,
  progressPct = 0,
  progressMessage = '',
  onChange,
  onApplyCleanup,
}: SpeechCleanupPanelProps) {
  const toggleCategory = (key: keyof SpeechCleanupFillerCategories) => {
    onChange({
      ...value,
      fillerCategories: {
        ...value.fillerCategories,
        [key]: !value.fillerCategories[key],
      },
    });
  };

  return (
    <div className="space-y-4">
      {/* 1. Shorten Pauses */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-zinc-100">Shorten Pauses</p>
            <p className="text-[11px] text-zinc-400">
              Reduz silêncios longos preservando respirações e pausas dramáticas
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={value.shortenPauses}
            aria-label="Ativar Shorten Pauses"
            onClick={() =>
              onChange({
                ...value,
                shortenPauses: !value.shortenPauses,
                pauseMode:
                  !value.shortenPauses && value.pauseMode === 'off'
                    ? 'balanced'
                    : value.pauseMode,
              })
            }
            className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
              value.shortenPauses ? 'bg-indigo-600' : 'bg-zinc-700'
            }`}
          >
            <span
              className={`block h-4 w-4 rounded-full bg-white transition-transform ${
                value.shortenPauses ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {value.shortenPauses && (
          <div className="space-y-3 border-t border-zinc-800/80 pt-3">
            <div className="grid grid-cols-2 gap-1.5">
              {PAUSE_MODE_OPTIONS.map((opt) => {
                const active = value.pauseMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      onChange({
                        ...value,
                        pauseMode: opt.id as SpeechCleanupPauseMode,
                        shortenPauses: opt.id !== 'off',
                      })
                    }
                    className={`rounded-md border px-2.5 py-2 text-left transition-colors ${
                      active
                        ? 'border-indigo-500 bg-indigo-500/15 text-indigo-100'
                        : 'border-zinc-800 bg-[#141416] text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    <span className="block text-xs font-medium">{opt.label}</span>
                    <span className="block text-[10px] text-zinc-400">{opt.hint}</span>
                  </button>
                );
              })}
            </div>

            {value.pauseMode !== 'off' && (
              <div>
                <div className="flex items-center justify-between text-[11px] text-zinc-400 mb-1">
                  <span>Silêncio mínimo para corte</span>
                  <span className="font-mono text-zinc-200 tabular-nums">
                    {value.minSilenceSec.toFixed(2)}s
                  </span>
                </div>
                <input
                  type="range"
                  min={0.25}
                  max={2.0}
                  step={0.05}
                  value={value.minSilenceSec}
                  onChange={(e) =>
                    onChange({
                      ...value,
                      minSilenceSec: Number(e.target.value),
                    })
                  }
                  className="w-full accent-indigo-500"
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* 2. Clean Up Filler Words */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-zinc-100">Clean Up Filler Words</p>
            <p className="text-[11px] text-zinc-400">
              Remove vícios e hesitações sem cortar palavras essenciais da frase
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={value.cleanFillerWords}
            aria-label="Ativar Clean Up Filler Words"
            onClick={() =>
              onChange({ ...value, cleanFillerWords: !value.cleanFillerWords })
            }
            className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
              value.cleanFillerWords ? 'bg-indigo-600' : 'bg-zinc-700'
            }`}
          >
            <span
              className={`block h-4 w-4 rounded-full bg-white transition-transform ${
                value.cleanFillerWords ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {value.cleanFillerWords && (
          <div className="space-y-2 border-t border-zinc-800/80 pt-3">
            {FILLER_CATEGORY_OPTIONS.map((cat) => (
              <label
                key={cat.key}
                className="flex items-start justify-between gap-2 rounded-md border border-zinc-800/70 bg-[#141416] px-2.5 py-2 cursor-pointer hover:border-zinc-700"
              >
                <div className="min-w-0">
                  <span className="block text-xs font-medium text-zinc-200">
                    {cat.label}
                  </span>
                  <span className="block text-[10px] text-zinc-400 truncate">
                    {cat.examples}
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={value.fillerCategories[cat.key]}
                  onChange={() => toggleCategory(cat.key)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-indigo-500"
                />
              </label>
            ))}
          </div>
        )}
      </div>

      {/* 3. Remove Bad Takes + Audio Noise + Transcript Toggle */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3.5 space-y-3">
        <label className="flex items-center justify-between gap-2 cursor-pointer">
          <div>
            <span className="block text-xs font-semibold text-zinc-100">
              Remove Bad Takes
            </span>
            <span className="block text-[11px] text-zinc-400">
              Detecta reinícios (&quot;espera, errei&quot;) e mantém apenas o take final
            </span>
          </div>
          <input
            type="checkbox"
            checked={value.removeBadTakes}
            onChange={(e) =>
              onChange({ ...value, removeBadTakes: e.target.checked })
            }
            className="h-4 w-4 shrink-0 accent-indigo-500"
          />
        </label>

        <label className="flex items-center justify-between gap-2 border-t border-zinc-800/70 pt-3 cursor-pointer">
          <div className="flex items-center gap-2">
            <Volume2 className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
            <div>
              <span className="block text-xs font-medium text-zinc-200">
                Limpeza de ruído e transições suaves
              </span>
              <span className="block text-[10px] text-zinc-400">
                Reduz chiado de fundo e aplica micro-fades nos cortes
              </span>
            </div>
          </div>
          <input
            type="checkbox"
            checked={value.audioNoiseCleanup && hasAudio}
            disabled={!hasAudio}
            onChange={(e) =>
              onChange({
                ...value,
                audioNoiseCleanup: e.target.checked,
                softTransitions: e.target.checked ? true : value.softTransitions,
              })
            }
            className="h-4 w-4 shrink-0 accent-indigo-500"
          />
        </label>

        <label className="flex items-center justify-between gap-2 border-t border-zinc-800/70 pt-3 cursor-pointer">
          <div>
            <span className="block text-xs font-medium text-zinc-200">
              Hide Changes in Transcript After Cleanup
            </span>
            <span className="block text-[10px] text-zinc-400">
              Oculta marcações visuais na transcrição mantendo o histórico completo
            </span>
          </div>
          <input
            type="checkbox"
            checked={value.hideChangesInTranscript}
            onChange={(e) =>
              onChange({ ...value, hideChangesInTranscript: e.target.checked })
            }
            className="h-4 w-4 shrink-0 accent-indigo-500"
          />
        </label>
      </div>

      {/* Primary Action + Real Processing Progress */}
      <div className="space-y-2.5">
        <button
          type="button"
          disabled={applying || !hasAudio}
          onClick={onApplyCleanup}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors whitespace-nowrap"
        >
          {applying ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          {applying ? 'Analisando e limpando fala...' : 'Apply Cleanup'}
        </button>

        {!hasAudio && (
          <p className="text-[11px] text-amber-300">
            Este vídeo não possui faixa de áudio para limpeza de fala.
          </p>
        )}

        {(applying || (progressPct > 0 && progressPct < 100)) && (
          <div className="rounded-lg border border-indigo-500/30 bg-indigo-950/20 p-3 space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-indigo-200 font-medium truncate">
                {progressMessage || 'Processando Speech Cleanup...'}
              </span>
              <span className="font-mono text-indigo-300 tabular-nums shrink-0">
                {Math.round(progressPct)}%
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full bg-indigo-500 transition-all duration-300"
                style={{ width: `${Math.max(4, Math.min(100, progressPct))}%` }}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
