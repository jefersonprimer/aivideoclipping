import React, { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Loader2,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import type {
  ClipTitleGeneratorState,
  GeneratedTitleSuggestion,
  TitleStyle,
  TitleToneMode,
} from '../../types/studio';

const STYLE_LABELS: Record<TitleStyle, string> = {
  curiosity: 'Curiosidade',
  humor: 'Humor',
  surprise: 'Surpresa',
  reaction: 'Reação',
  controversial: 'Polêmica',
  direct: 'Direto',
  storytelling: 'Storytelling',
};

const TONE_OPTIONS: Array<{ id: TitleToneMode; label: string }> = [
  { id: 'balanced', label: 'Equilibrado' },
  { id: 'shorter', label: 'Mais curtos' },
  { id: 'creative', label: 'Mais criativos' },
  { id: 'direct', label: 'Mais diretos' },
];

interface AiTitleGeneratorPanelProps {
  title: string;
  titleGenerator: ClipTitleGeneratorState | null;
  generating: boolean;
  savingTitle: boolean;
  onChangeTitle: (nextTitle: string) => void;
  onGenerate: (mode: TitleToneMode) => void;
  onSelectSuggestion: (suggestion: GeneratedTitleSuggestion) => void;
  onSaveTitle: () => void;
}

export const AiTitleGeneratorPanel: React.FC<AiTitleGeneratorPanelProps> = ({
  title,
  titleGenerator,
  generating,
  savingTitle,
  onChangeTitle,
  onGenerate,
  onSelectSuggestion,
  onSaveTitle,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedBreakdownId, setExpandedBreakdownId] = useState<string | null>(null);

  const activeMode: TitleToneMode = titleGenerator?.mode ?? 'balanced';
  const suggestions = titleGenerator?.suggestions ?? [];
  const analysis = titleGenerator?.analysis;

  const handleCopy = async (item: GeneratedTitleSuggestion) => {
    try {
      await navigator.clipboard.writeText(item.title);
      setCopiedId(item.id);
      window.setTimeout(() => {
        setCopiedId((curr) => (curr === item.id ? null : curr));
      }, 1800);
    } catch {
      // Clipboard blocked in non-secure context; ignore gracefully
    }
  };

  return (
    <section
      aria-label="AI Title Generator"
      className="space-y-3 border-b border-white/[0.08] pb-4"
    >
      {/* Header & primary Generate Titles CTA */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-xs font-semibold text-zinc-100 tracking-wide">
            AI Title Generator
          </h3>
          <p className="text-[11px] text-zinc-400">
            Títulos baseados no contexto real do corte
          </p>
        </div>
        <button
          type="button"
          disabled={generating}
          onClick={() => onGenerate(activeMode)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {generating ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : suggestions.length > 0 ? (
            <RefreshCw className="h-3.5 w-3.5" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          {generating
            ? 'Analisando...'
            : suggestions.length > 0
              ? 'Gerar novas sugestões'
              : 'Generate Titles'}
        </button>
      </div>

      {/* Manual title editor + quick save */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="ai-title-manual-input"
            className="text-[11px] font-medium text-zinc-400"
          >
            Título selecionado do clipe
          </label>
          <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
            {title.trim().length}/120
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <input
            id="ai-title-manual-input"
            type="text"
            value={title}
            maxLength={120}
            onChange={(e) => onChangeTitle(e.target.value)}
            placeholder="Digite ou selecione uma sugestão abaixo..."
            className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-[#09090B] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="button"
            disabled={savingTitle || !title.trim()}
            onClick={onSaveTitle}
            className="rounded-lg border border-white/[0.1] bg-zinc-900 px-3 py-2 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {savingTitle ? 'Salvando...' : 'Salvar'}
          </button>
        </div>
      </div>

      {/* Tone adjustment controls */}
      <div className="space-y-1.5">
        <span className="block text-[11px] font-medium text-zinc-400">
          Ajustar estilo das sugestões
        </span>
        <div className="grid grid-cols-2 gap-1.5">
          {TONE_OPTIONS.map((opt) => {
            const isActive = activeMode === opt.id && suggestions.length > 0;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={generating}
                onClick={() => onGenerate(opt.id)}
                className={`rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                  isActive
                    ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-100'
                    : 'border-zinc-800 bg-[#09090B] text-zinc-300 hover:border-zinc-700 hover:text-zinc-100'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Context analysis summary (unboxed metadata) */}
      {analysis && (
        <div className="rounded-lg border border-white/[0.06] bg-[#09090B] px-3 py-2 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-zinc-400">
            <span className="text-zinc-200 font-medium">{analysis.mainSubject}</span>
            <span aria-hidden="true">·</span>
            <span>{analysis.emotions.join(', ')}</span>
            <span aria-hidden="true">·</span>
            <span>
              {analysis.hasTranscript ? 'Transcrição analisada' : 'Sinais audiovisuais'}
            </span>
            {analysis.usedBeforeAfterContext && (
              <>
                <span aria-hidden="true">·</span>
                <span>Contexto antes/depois</span>
              </>
            )}
          </div>
          {analysis.memorableQuotes.length > 0 && (
            <p className="text-[11px] text-zinc-400 line-clamp-2">
              Fala-chave: “{analysis.memorableQuotes[0]}”
            </p>
          )}
        </div>
      )}

      {/* Suggestions list (5 to 10 items) */}
      {generating && suggestions.length === 0 ? (
        <div className="space-y-2">
          {[0, 1, 2, 3, 4].map((idx) => (
            <div
              key={idx}
              className="h-16 rounded-lg border border-white/[0.06] bg-[#09090B] animate-pulse"
            />
          ))}
        </div>
      ) : suggestions.length === 0 ? (
        <div className="rounded-lg border border-dashed border-zinc-800 bg-[#09090B] px-3 py-4 text-center space-y-2">
          <p className="text-xs text-zinc-300">
            Clique em Generate Titles para analisar as falas, emoções e contexto deste corte.
          </p>
          <button
            type="button"
            disabled={generating}
            onClick={() => onGenerate('balanced')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-100 hover:bg-zinc-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Generate Titles
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px] text-zinc-400">
            <span>{suggestions.length} sugestões ranqueadas</span>
            <span className="font-mono tabular-nums text-zinc-500">
              Escala 0–100
            </span>
          </div>

          <div className="space-y-2">
            {suggestions.map((item, idx) => {
              const isSelected =
                titleGenerator?.selectedTitleId === item.id ||
                title.trim().toLowerCase() === item.title.trim().toLowerCase();
              const isExpanded =
                expandedBreakdownId === item.id ||
                (expandedBreakdownId === null && idx === 0);

              return (
                <div
                  key={item.id}
                  className={`rounded-lg border transition-colors ${
                    isSelected
                      ? 'border-indigo-500/60 bg-indigo-500/[0.09]'
                      : item.recommended
                        ? 'border-white/[0.14] bg-[#0E0E13]'
                        : 'border-white/[0.07] bg-[#09090B]'
                  }`}
                >
                  <div className="p-2.5 space-y-2">
                    {/* Unboxed metadata row */}
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-1.5 min-w-0 text-zinc-400">
                        <span className="font-mono text-zinc-500 tabular-nums">
                          #{idx + 1}
                        </span>
                        {item.recommended && (
                          <>
                            <span className="font-medium text-emerald-400">
                              Recomendado
                            </span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <span className="text-zinc-300 truncate">
                          {STYLE_LABELS[item.style]}
                        </span>
                      </div>
                      <span className="font-mono text-xs font-semibold text-zinc-100 tabular-nums shrink-0">
                        {item.score}/100
                      </span>
                    </div>

                    {/* Title text */}
                    <p className="text-xs font-medium text-zinc-100 leading-snug">
                      {item.title}
                    </p>

                    {/* Actions row */}
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedBreakdownId((curr) =>
                            curr === item.id ? '__none__' : item.id
                          )
                        }
                        className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {isExpanded ? (
                          <ChevronUp className="h-3 w-3" />
                        ) : (
                          <ChevronDown className="h-3 w-3" />
                        )}
                        Title Intelligence
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleCopy(item)}
                          className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900/80 px-2 py-1 text-[11px] text-zinc-300 hover:border-zinc-700 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          aria-label={`Copiar título ${item.title}`}
                        >
                          {copiedId === item.id ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-400" />
                              Copiado
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              Copiar
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onSelectSuggestion(item)}
                          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            isSelected
                              ? 'bg-indigo-600 text-white'
                              : 'bg-zinc-800 text-zinc-100 hover:bg-zinc-700'
                          }`}
                        >
                          {isSelected ? 'Selecionado' : 'Selecionar'}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Title Intelligence 5-criteria breakdown */}
                  {isExpanded && (
                    <div className="border-t border-white/[0.06] px-2.5 py-2 space-y-2 bg-black/20">
                      <p className="text-[11px] text-zinc-300 leading-relaxed">
                        {item.rationale}
                      </p>
                      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[10px]">
                        {[
                          { label: 'Relevância', val: item.breakdown.relevance, max: 30 },
                          { label: 'Curiosidade', val: item.breakdown.curiosity, max: 25 },
                          { label: 'Clareza', val: item.breakdown.clarity, max: 20 },
                          { label: 'Originalidade', val: item.breakdown.originality, max: 15 },
                          { label: 'Engajamento', val: item.breakdown.engagement, max: 10 },
                        ].map((metric) => {
                          const pct = Math.max(0, Math.min(100, Math.round((metric.val / metric.max) * 100)));
                          return (
                            <div key={metric.label} className="space-y-0.5">
                              <div className="flex items-center justify-between text-zinc-400">
                                <span>{metric.label}</span>
                                <span className="font-mono tabular-nums text-zinc-200">
                                  {metric.val}/{metric.max}
                                </span>
                              </div>
                              <div className="h-1 w-full rounded-full bg-zinc-800 overflow-hidden">
                                <div
                                  className="h-full bg-indigo-500"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <p className="text-[10px] text-zinc-500 leading-relaxed">
            A pontuação ordena as opções por relevância, curiosidade, clareza, originalidade e engajamento editorial; não prevê visualizações reais.
          </p>
        </div>
      )}
    </section>
  );
};
