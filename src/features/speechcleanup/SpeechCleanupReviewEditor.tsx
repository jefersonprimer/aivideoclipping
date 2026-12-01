import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCheck,
  EyeOff,
  Play,
  RotateCcw,
  RotateCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type {
  SpeechCleanupChange,
  SpeechCleanupChangeType,
  SpeechCleanupConfig,
} from '../../types/studio';

export type SpeechCleanupAction =
  | 'approve'
  | 'reject'
  | 'restore'
  | 'accept_all'
  | 'reject_all'
  | 'accept_selected'
  | 'restore_original'
  | 'undo'
  | 'redo';

interface SpeechCleanupReviewEditorProps {
  config: SpeechCleanupConfig;
  originalText: string;
  cleanedText: string;
  loadingAction?: boolean;
  onPerformAction: (action: SpeechCleanupAction, changeIds?: string[]) => void;
  onPlayOriginalAt: (relSec: number) => void;
  onPlayCleanedAt: (relSec: number) => void;
}

const TYPE_LABELS: Record<SpeechCleanupChangeType, string> = {
  pause: 'Pausa',
  filler: 'Vício de fala',
  bad_take: 'Tentativa ruim',
};

function renderStatusLabel(change: SpeechCleanupChange): {
  label: string;
  toneClass: string;
  icon: React.ReactNode;
} {
  if (change.status === 'approved') {
    return {
      label: 'Removido',
      toneClass: 'border-red-500/40 bg-red-950/25 text-red-200',
      icon: <Trash2 className="h-3 w-3 text-red-400" />,
    };
  }
  if (change.status === 'pending') {
    return {
      label: 'Aguardando aprovação',
      toneClass: 'border-amber-500/40 bg-amber-950/25 text-amber-200',
      icon: <AlertTriangle className="h-3 w-3 text-amber-400" />,
    };
  }
  if (change.status === 'restored') {
    return {
      label: 'Restaurado',
      toneClass: 'border-sky-500/40 bg-sky-950/25 text-sky-200',
      icon: <RotateCcw className="h-3 w-3 text-sky-400" />,
    };
  }
  return {
    label: change.protectedReason ? 'Protegido' : 'Preservado',
    toneClass: 'border-emerald-500/35 bg-emerald-950/20 text-emerald-200',
    icon: <ShieldCheck className="h-3 w-3 text-emerald-400" />,
  };
}

export function SpeechCleanupReviewEditor({
  config,
  originalText,
  cleanedText,
  loadingAction = false,
  onPerformAction,
  onPlayOriginalAt,
  onPlayCleanedAt,
}: SpeechCleanupReviewEditorProps) {
  const [filter, setFilter] = useState<'all' | SpeechCleanupChangeType | 'pending'>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [textViewMode, setTextViewMode] = useState<'compare' | 'cleaned' | 'original'>('compare');

  const filteredChanges = useMemo(() => {
    return config.changes.filter((c) => {
      if (filter === 'all') return true;
      if (filter === 'pending') return c.status === 'pending';
      return c.type === filter;
    });
  }, [config.changes, filter]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  if (config.changes.length === 0 && config.status !== 'ready') {
    return (
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-4 text-xs text-zinc-400">
        Configure as opções acima e clique em <strong className="text-zinc-200">Apply Cleanup</strong> para analisar pausas, vícios de linguagem e tentativas ruins.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Metrics Summary */}
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-2.5">
          <span className="block text-[10px] text-zinc-400">Duração Original</span>
          <span className="font-mono text-xs font-semibold text-zinc-100 tabular-nums">
            {config.stats.totalOriginalSec.toFixed(1)}s
          </span>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-2.5">
          <span className="block text-[10px] text-zinc-400">Resultado Limpo</span>
          <span className="font-mono text-xs font-semibold text-emerald-300 tabular-nums">
            {config.stats.totalCleanedSec.toFixed(1)}s
          </span>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-2.5">
          <span className="block text-[10px] text-zinc-400">Tempo Economizado</span>
          <span className="font-mono text-xs font-semibold text-indigo-300 tabular-nums">
            -{config.stats.savedSec.toFixed(1)}s
          </span>
        </div>
      </div>

      {/* Context diagnostics notice */}
      {(config.stats.noisyAudioDetected || config.stats.overlapProtectedCount > 0) && (
        <div className="rounded-lg border border-zinc-800 bg-[#09090B] px-3 py-2 text-[11px] text-zinc-300 space-y-1">
          {config.stats.noisyAudioDetected && (
            <p className="flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-sky-400 shrink-0" />
              <span>
                Áudio com ruído ambiente detectado ({config.stats.audioBaselineDb ?? -24} dB) — filtro de voz aplicado.
              </span>
            </p>
          )}
          {config.stats.overlapProtectedCount > 0 && (
            <p className="flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              <span>
                {config.stats.overlapProtectedCount} trecho(s) com fala simultânea foram protegidos automaticamente.
              </span>
            </p>
          )}
        </div>
      )}

      {/* Playback Comparison */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => onPlayOriginalAt(0)}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-[#09090B] px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-900 whitespace-nowrap"
        >
          <Play className="h-3 w-3" />
          Play Original
        </button>
        <button
          type="button"
          onClick={() => onPlayCleanedAt(0)}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3 py-2 text-xs font-medium text-indigo-100 hover:bg-indigo-500/25 whitespace-nowrap"
        >
          <Play className="h-3 w-3" />
          Play Cleaned Result
        </button>
      </div>

      {/* Original vs Cleaned Text Comparison */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-zinc-200">Texto Original vs Limpo</span>
          <div className="flex items-center gap-1 rounded border border-zinc-800 bg-[#141416] p-0.5 text-[10px]">
            {(
              [
                { id: 'compare', label: 'Comparar' },
                { id: 'cleaned', label: 'Limpo' },
                { id: 'original', label: 'Original' },
              ] as const
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => setTextViewMode(mode.id)}
                className={`rounded px-2 py-0.5 whitespace-nowrap ${
                  textViewMode === mode.id
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>
        </div>

        {config.hideChangesInTranscript ? (
          <div className="flex items-center gap-2 rounded border border-zinc-800/80 bg-[#141416] p-2.5 text-[11px] text-zinc-300">
            <EyeOff className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
            <span>
              Marcações ocultadas na transcrição. O histórico e os cortes continuam preservados e reversíveis abaixo.
            </span>
          </div>
        ) : (
          <div className="space-y-2 text-[11px] leading-relaxed">
            {(textViewMode === 'compare' || textViewMode === 'original') && (
              <div className="rounded border border-zinc-800/80 bg-[#141416] p-2.5">
                <span className="block text-[10px] font-medium text-zinc-400 mb-1">
                  Texto original
                </span>
                <p className="text-zinc-300">{originalText || 'Sem texto transcrito no trecho.'}</p>
              </div>
            )}
            {(textViewMode === 'compare' || textViewMode === 'cleaned') && (
              <div className="rounded border border-emerald-500/30 bg-emerald-950/15 p-2.5">
                <span className="block text-[10px] font-medium text-emerald-300 mb-1">
                  Texto após limpeza
                </span>
                <p className="text-zinc-100">{cleanedText || 'Sem texto restante.'}</p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bulk Review Controls & Undo / Redo / Restore Original */}
      <div className="space-y-2 rounded-lg border border-zinc-800 bg-[#09090B] p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={loadingAction || config.changes.length === 0}
            onClick={() => onPerformAction('accept_all')}
            className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40 whitespace-nowrap"
          >
            <CheckCheck className="h-3 w-3" />
            Accept All
          </button>
          <button
            type="button"
            disabled={loadingAction || config.changes.length === 0}
            onClick={() => onPerformAction('reject_all')}
            className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-[#141416] px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40 whitespace-nowrap"
          >
            <X className="h-3 w-3" />
            Reject All
          </button>
          <button
            type="button"
            disabled={loadingAction || selectedIds.size === 0}
            onClick={() => {
              onPerformAction('accept_selected', [...selectedIds]);
              setSelectedIds(new Set());
            }}
            className="inline-flex items-center gap-1 rounded border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-1 text-[11px] font-medium text-indigo-200 hover:bg-indigo-500/25 disabled:opacity-40 whitespace-nowrap"
          >
            <Check className="h-3 w-3" />
            Accept Selected ({selectedIds.size})
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/80 pt-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={loadingAction || config.undoStack.length === 0}
              onClick={() => onPerformAction('undo')}
              className="inline-flex items-center gap-1 rounded border border-zinc-800 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800 disabled:opacity-40 whitespace-nowrap"
            >
              <RotateCcw className="h-3 w-3" />
              Undo
            </button>
            <button
              type="button"
              disabled={loadingAction || config.redoStack.length === 0}
              onClick={() => onPerformAction('redo')}
              className="inline-flex items-center gap-1 rounded border border-zinc-800 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800 disabled:opacity-40 whitespace-nowrap"
            >
              <RotateCw className="h-3 w-3" />
              Redo
            </button>
          </div>
          <button
            type="button"
            disabled={loadingAction || config.changes.length === 0}
            onClick={() => onPerformAction('restore_original')}
            className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-950/20 px-2.5 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-900/30 disabled:opacity-40 whitespace-nowrap"
          >
            <RotateCcw className="h-3 w-3" />
            Restore Original
          </button>
        </div>
      </div>

      {/* Category Filter Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto rounded-lg border border-zinc-800 bg-[#09090B] p-1 text-[11px]">
        {(
          [
            { id: 'all', label: `Todas (${config.changes.length})` },
            {
              id: 'pending',
              label: `Pendentes (${config.stats.pendingApprovalCount})`,
            },
            { id: 'pause', label: 'Pausas' },
            { id: 'filler', label: 'Vícios' },
            { id: 'bad_take', label: 'Tentativas' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`rounded px-2 py-1 font-medium whitespace-nowrap shrink-0 transition-colors ${
              filter === tab.id
                ? 'bg-zinc-800 text-zinc-100'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Change Cards */}
      <div className="space-y-2">
        {filteredChanges.length === 0 ? (
          <p className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 text-xs text-zinc-500">
            Nenhuma alteração nesta categoria.
          </p>
        ) : (
          filteredChanges.map((change) => {
            const statusMeta = renderStatusLabel(change);
            const isChecked = selectedIds.has(change.id);
            return (
              <div
                key={change.id}
                className={`rounded-lg border p-3 space-y-2 ${statusMeta.toneClass}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      aria-label={`Selecionar alteração ${change.originalText}`}
                      onChange={() => toggleSelect(change.id)}
                      className="h-3.5 w-3.5 shrink-0 accent-indigo-500"
                    />
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold">
                      {statusMeta.icon}
                      {statusMeta.label}
                    </span>
                    <span className="text-[10px] text-zinc-400">
                      · {TYPE_LABELS[change.type]}
                    </span>
                  </div>
                  <span className="font-mono text-[10px] text-zinc-300 tabular-nums shrink-0">
                    {change.originalStartSec.toFixed(2)}s–{change.originalEndSec.toFixed(2)}s
                  </span>
                </div>

                <div className="text-xs space-y-1">
                  <p className="font-medium text-zinc-100">
                    <span className={change.status === 'approved' ? 'line-through opacity-75' : ''}>
                      {change.originalText}
                    </span>
                    {change.resultingText && change.status === 'approved' && (
                      <span className="ml-2 text-[11px] text-emerald-300">
                        → {change.resultingText}
                      </span>
                    )}
                  </p>
                  <p className="text-[11px] text-zinc-300/90">{change.reason}</p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/10">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onPlayOriginalAt(Math.max(0, change.originalStartSec - 0.3))}
                      className="inline-flex items-center gap-1 rounded border border-white/15 bg-black/25 px-2 py-0.5 text-[10px] text-zinc-200 hover:bg-black/45 whitespace-nowrap"
                    >
                      <Play className="h-2.5 w-2.5" />
                      Original
                    </button>
                    <button
                      type="button"
                      onClick={() => onPlayCleanedAt(Math.max(0, change.originalStartSec - 0.3))}
                      className="inline-flex items-center gap-1 rounded border border-white/15 bg-black/25 px-2 py-0.5 text-[10px] text-zinc-200 hover:bg-black/45 whitespace-nowrap"
                    >
                      <Play className="h-2.5 w-2.5" />
                      Limpo
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    {change.status !== 'approved' && (
                      <button
                        type="button"
                        disabled={loadingAction}
                        onClick={() => onPerformAction('approve', [change.id])}
                        className="rounded border border-emerald-500/40 bg-emerald-500/20 px-2 py-0.5 text-[10px] font-medium text-emerald-100 hover:bg-emerald-500/30 whitespace-nowrap"
                      >
                        Aprovar corte
                      </button>
                    )}
                    {change.status === 'approved' && (
                      <button
                        type="button"
                        disabled={loadingAction}
                        onClick={() => onPerformAction('restore', [change.id])}
                        className="rounded border border-sky-500/40 bg-sky-500/20 px-2 py-0.5 text-[10px] font-medium text-sky-100 hover:bg-sky-500/30 whitespace-nowrap"
                      >
                        Restaurar trecho
                      </button>
                    )}
                    {change.status === 'pending' && (
                      <button
                        type="button"
                        disabled={loadingAction}
                        onClick={() => onPerformAction('reject', [change.id])}
                        className="rounded border border-zinc-600 bg-zinc-800/70 px-2 py-0.5 text-[10px] font-medium text-zinc-200 hover:bg-zinc-700 whitespace-nowrap"
                      >
                        Preservar
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
