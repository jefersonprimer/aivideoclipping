import React, { useMemo, useState } from 'react';
import { Loader2, Plus, Smile, Sparkles, Trash2 } from 'lucide-react';
import { formatTimecode } from '../../lib/api';
import type {
  AiEmojiCategory,
  AiEmojiConfig,
  SubtitleEmojiItem,
  SubtitleEmojiPosition,
  TranscriptSegment,
} from '../../types/studio';
import {
  AI_EMOJI_CATEGORIES,
  AI_EMOJI_INTENSITY_OPTIONS,
  AI_EMOJI_QUICK_PALETTE,
  createDefaultClientAllowedCategories,
} from './aiEmojiPresets';

interface AiEmojiPanelProps {
  value: AiEmojiConfig;
  segments: TranscriptSegment[];
  subtitlesEnabled: boolean;
  hasAudio?: boolean;
  generating?: boolean;
  clearing?: boolean;
  onChange: (next: AiEmojiConfig) => void;
  onGenerate: () => void;
  onClearAll: () => void;
  onUpdateSegmentEmojis: (
    segmentId: string,
    nextEmojis: SubtitleEmojiItem[] | undefined
  ) => void;
  onSeekTo?: (seconds: number) => void;
}

function getFallbackWords(seg: TranscriptSegment) {
  if (seg.words && seg.words.length > 0) return seg.words;
  const tokens = seg.text.trim().split(/\s+/).filter(Boolean);
  const span = Math.max(0.1, seg.end - seg.start) / Math.max(1, tokens.length);
  return tokens.map((word, idx) => ({
    word,
    start: Number((seg.start + idx * span).toFixed(3)),
    end: Number((seg.start + (idx + 1) * span).toFixed(3)),
  }));
}

export function AiEmojiPanel({
  value,
  segments,
  subtitlesEnabled,
  hasAudio = true,
  generating = false,
  clearing = false,
  onChange,
  onGenerate,
  onClearAll,
  onUpdateSegmentEmojis,
  onSeekTo,
}: AiEmojiPanelProps) {
  const [editingPickerKey, setEditingPickerKey] = useState<string | null>(null);
  const [showAllSegments, setShowAllSegments] = useState(false);

  const emojiSummary = useMemo(() => {
    let total = 0;
    let segmentsWithEmojis = 0;
    for (const seg of segments) {
      const count = seg.emojis?.length ?? 0;
      if (count > 0) {
        total += count;
        segmentsWithEmojis++;
      }
    }
    return { total, segmentsWithEmojis };
  }, [segments]);

  const enabledCategoryCount = useMemo(
    () =>
      AI_EMOJI_CATEGORIES.filter((cat) => value.allowedCategories[cat.id]).length,
    [value.allowedCategories]
  );

  const toggleCategory = (catId: AiEmojiCategory) => {
    onChange({
      ...value,
      allowedCategories: {
        ...value.allowedCategories,
        [catId]: !value.allowedCategories[catId],
      },
    });
  };

  const setAllCategories = (enabled: boolean) => {
    onChange({
      ...value,
      allowedCategories: createDefaultClientAllowedCategories(enabled),
    });
  };

  const handleAddManualEmoji = (seg: TranscriptSegment) => {
    const words = getFallbackWords(seg);
    const firstAllowedCat = AI_EMOJI_CATEGORIES.find(
      (cat) => value.allowedCategories[cat.id]
    );
    const defaultEmoji = firstAllowedCat?.emojis[0] ?? '🔥';
    const lastIdx = Math.max(0, words.length - 1);
    const existing = seg.emojis ?? [];
    const nextItem: SubtitleEmojiItem = {
      id: `emo-manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      emoji: defaultEmoji,
      position: 'end',
      wordIndex: lastIdx,
      timestamp: words[lastIdx]?.end ?? seg.end,
      category: firstAllowedCat?.id,
      reason: 'Adicionado manualmente',
      source: 'manual',
    };
    onUpdateSegmentEmojis(seg.id, [...existing, nextItem]);
  };

  const handleUpdateItem = (
    seg: TranscriptSegment,
    itemId: string,
    patch: Partial<SubtitleEmojiItem>
  ) => {
    const words = getFallbackWords(seg);
    const updated = (seg.emojis ?? []).map((item) => {
      if (item.id !== itemId) return item;
      const position: SubtitleEmojiPosition = patch.position ?? item.position;
      let wordIndex =
        patch.wordIndex !== undefined ? patch.wordIndex : item.wordIndex;
      let timestamp = item.timestamp;

      if (words.length > 0) {
        if (position === 'start') {
          wordIndex = 0;
          timestamp = words[0].start;
        } else if (position === 'after_word') {
          const safeIdx = Math.max(
            0,
            Math.min(words.length - 1, wordIndex ?? Math.max(0, words.length - 1))
          );
          wordIndex = safeIdx;
          timestamp = words[safeIdx].end;
        } else {
          wordIndex = words.length - 1;
          timestamp = words[words.length - 1].end;
        }
      } else {
        timestamp = position === 'start' ? seg.start : seg.end;
      }

      return {
        ...item,
        ...patch,
        position,
        wordIndex,
        timestamp: Number(timestamp.toFixed(3)),
        source: 'manual' as const,
      };
    });
    onUpdateSegmentEmojis(seg.id, updated.length > 0 ? updated : undefined);
  };

  const handleRemoveItem = (seg: TranscriptSegment, itemId: string) => {
    const filtered = (seg.emojis ?? []).filter((item) => item.id !== itemId);
    onUpdateSegmentEmojis(seg.id, filtered.length > 0 ? filtered : undefined);
  };

  const visibleSegments = showAllSegments ? segments : segments.slice(0, 8);

  return (
    <div className="border-t border-zinc-800 pt-4 space-y-4">
      {/* Header + Master Toggle */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Smile className="h-4 w-4 text-indigo-400 shrink-0" />
            <span className="text-sm font-medium text-zinc-100">AI Emoji</span>
          </div>
          <p className="text-[11px] text-zinc-400 mt-0.5">
            Emojis contextuais sincronizados com a fala e emoção do trecho
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={value.enabled}
          aria-label="Ativar AI Emoji"
          disabled={!hasAudio}
          onClick={() => onChange({ ...value, enabled: !value.enabled })}
          className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
            value.enabled ? 'bg-indigo-600' : 'bg-zinc-700'
          }`}
        >
          <span
            className={`block h-4 w-4 rounded-full bg-white transition-transform ${
              value.enabled ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      </div>

      {!subtitlesEnabled && (
        <p className="text-[11px] text-amber-300/90">
          Ative &ldquo;Exibir legendas no vídeo&rdquo; acima para visualizar e renderizar os emojis sobre o vídeo.
        </p>
      )}

      {/* Intensity Selector */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <label className="text-xs font-medium text-zinc-400">
            Intensidade dos emojis
          </label>
          <span className="text-[11px] text-zinc-500 tabular-nums">
            {emojiSummary.total} {emojiSummary.total === 1 ? 'emoji' : 'emojis'} ·{' '}
            {emojiSummary.segmentsWithEmojis}/{segments.length} legendas
          </span>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {AI_EMOJI_INTENSITY_OPTIONS.map((opt) => {
            const active = value.intensity === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChange({ ...value, intensity: opt.id })}
                title={opt.description}
                className={`rounded-lg border px-2.5 py-2 text-center transition-colors whitespace-nowrap ${
                  active
                    ? 'border-indigo-500 bg-indigo-500/15 text-indigo-200'
                    : 'border-zinc-800 bg-[#09090B] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                }`}
              >
                <span className="block text-xs font-medium">{opt.label}</span>
              </button>
            );
          })}
        </div>
        <p className="text-[11px] text-zinc-500">
          {AI_EMOJI_INTENSITY_OPTIONS.find((o) => o.id === value.intensity)?.description}
        </p>
      </div>

      {/* Category Filter */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-zinc-400">
            Categorias permitidas ({enabledCategoryCount}/12)
          </span>
          <div className="flex items-center gap-2 text-[11px]">
            <button
              type="button"
              onClick={() => setAllCategories(true)}
              className="text-indigo-400 hover:text-indigo-300 whitespace-nowrap"
            >
              Todas
            </button>
            <span className="text-zinc-700">/</span>
            <button
              type="button"
              onClick={() => setAllCategories(false)}
              className="text-zinc-400 hover:text-zinc-200 whitespace-nowrap"
            >
              Limpar
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {AI_EMOJI_CATEGORIES.map((cat) => {
            const checked = Boolean(value.allowedCategories[cat.id]);
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => toggleCategory(cat.id)}
                className={`flex items-center justify-between gap-1.5 rounded-md border px-2 py-1.5 text-left text-[11px] transition-colors ${
                  checked
                    ? 'border-indigo-500/45 bg-indigo-500/10 text-zinc-100'
                    : 'border-zinc-800 bg-[#09090B] text-zinc-500 hover:border-zinc-700'
                }`}
              >
                <span className="truncate">{cat.label}</span>
                <span className="shrink-0 tracking-tight">{cat.emojis.slice(0, 2).join('')}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Auto-Generate & Clear Actions */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={!hasAudio || generating || clearing || segments.length === 0 || enabledCategoryCount === 0}
          onClick={onGenerate}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-medium text-white hover:bg-indigo-500 transition-colors disabled:opacity-50 whitespace-nowrap"
        >
          {generating ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          <span>{generating ? 'Gerando...' : 'Gerar emojis'}</span>
        </button>

        <button
          type="button"
          disabled={generating || clearing || emojiSummary.total === 0}
          onClick={onClearAll}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-[#09090B] px-3 py-2 text-xs font-medium text-zinc-300 hover:border-zinc-700 hover:text-white transition-colors disabled:opacity-50 whitespace-nowrap"
        >
          {clearing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Trash2 className="h-3.5 w-3.5" />
          )}
          <span>Remover todos</span>
        </button>
      </div>

      {/* Per-Segment Manual Emoji Editor */}
      <div className="space-y-2 pt-1">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-zinc-400">
            Edição manual por legenda
          </span>
          {segments.length > 8 && (
            <button
              type="button"
              onClick={() => setShowAllSegments((prev) => !prev)}
              className="text-[11px] text-indigo-400 hover:text-indigo-300"
            >
              {showAllSegments ? 'Mostrar menos' : `Ver todas (${segments.length})`}
            </button>
          )}
        </div>

        {segments.length === 0 ? (
          <p className="text-[11px] text-zinc-500 py-2">
            Nenhum segmento de legenda neste corte.
          </p>
        ) : (
          <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
            {visibleSegments.map((seg) => {
              const words = getFallbackWords(seg);
              const emojis = seg.emojis ?? [];
              return (
                <div
                  key={seg.id}
                  className="rounded-lg border border-zinc-800 bg-[#09090B] p-2.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onSeekTo?.(seg.start)}
                      className="font-mono text-[11px] text-indigo-400 hover:text-indigo-300 tabular-nums"
                    >
                      {formatTimecode(seg.start)}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddManualEmoji(seg)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-300 hover:text-white whitespace-nowrap"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Adicionar</span>
                    </button>
                  </div>

                  <p className="text-[11px] text-zinc-300 leading-snug line-clamp-2">
                    {seg.text}
                  </p>

                  {emojis.length > 0 && (
                    <div className="space-y-1.5 border-t border-zinc-800/80 pt-2">
                      {emojis.map((item) => {
                        const pickerKey = `${seg.id}:${item.id}`;
                        const pickerOpen = editingPickerKey === pickerKey;
                        return (
                          <div key={item.id} className="space-y-1.5">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingPickerKey(pickerOpen ? null : pickerKey)
                                }
                                title="Trocar emoji"
                                className="flex h-7 w-9 shrink-0 items-center justify-center rounded border border-zinc-700 bg-[#141416] text-sm hover:border-indigo-500"
                              >
                                {item.emoji}
                              </button>

                              <select
                                aria-label="Posição do emoji na legenda"
                                value={item.position}
                                onChange={(e) =>
                                  handleUpdateItem(seg, item.id, {
                                    position: e.target.value as SubtitleEmojiPosition,
                                  })
                                }
                                className="h-7 rounded border border-zinc-800 bg-[#141416] px-1.5 text-[11px] text-zinc-200 focus:outline-none"
                              >
                                <option value="start">Início</option>
                                <option value="after_word">Após palavra</option>
                                <option value="end">Final</option>
                              </select>

                              {item.position === 'after_word' && words.length > 0 && (
                                <select
                                  aria-label="Palavra âncora"
                                  value={Math.min(
                                    words.length - 1,
                                    item.wordIndex ?? Math.max(0, words.length - 1)
                                  )}
                                  onChange={(e) =>
                                    handleUpdateItem(seg, item.id, {
                                      wordIndex: Number(e.target.value),
                                    })
                                  }
                                  className="h-7 min-w-0 flex-1 rounded border border-zinc-800 bg-[#141416] px-1.5 text-[11px] text-zinc-200 focus:outline-none"
                                >
                                  {words.map((w, wIdx) => (
                                    <option key={`${w.word}-${wIdx}`} value={wIdx}>
                                      {wIdx + 1}. {w.word}
                                    </option>
                                  ))}
                                </select>
                              )}

                              {item.position !== 'after_word' && (
                                <span className="flex-1 truncate text-[10px] text-zinc-500">
                                  {item.source === 'manual' ? 'Manual' : item.reason || 'IA'}
                                </span>
                              )}

                              <button
                                type="button"
                                aria-label="Remover emoji"
                                onClick={() => handleRemoveItem(seg, item.id)}
                                className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-zinc-800 bg-[#141416] text-zinc-400 hover:border-red-500/50 hover:text-red-300"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>

                            {pickerOpen && (
                              <div className="rounded border border-zinc-800 bg-[#141416] p-2 space-y-1.5">
                                <div className="flex flex-wrap gap-1">
                                  {AI_EMOJI_QUICK_PALETTE.map((glyph) => (
                                    <button
                                      key={glyph}
                                      type="button"
                                      onClick={() => {
                                        handleUpdateItem(seg, item.id, {
                                          emoji: glyph,
                                        });
                                        setEditingPickerKey(null);
                                      }}
                                      className={`flex h-7 w-7 items-center justify-center rounded text-sm transition-colors ${
                                        item.emoji === glyph
                                          ? 'bg-indigo-600/30 ring-1 ring-indigo-500'
                                          : 'hover:bg-zinc-800'
                                      }`}
                                    >
                                      {glyph}
                                    </button>
                                  ))}
                                </div>
                                <input
                                  type="text"
                                  maxLength={8}
                                  placeholder="Ou cole outro emoji..."
                                  defaultValue={item.emoji}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      const val = e.currentTarget.value.trim();
                                      if (val) {
                                        handleUpdateItem(seg, item.id, { emoji: val });
                                      }
                                      setEditingPickerKey(null);
                                    }
                                  }}
                                  onBlur={(e) => {
                                    const val = e.currentTarget.value.trim();
                                    if (val && val !== item.emoji) {
                                      handleUpdateItem(seg, item.id, { emoji: val });
                                    }
                                  }}
                                  className="w-full rounded border border-zinc-800 bg-[#09090B] px-2 py-1 text-xs text-zinc-100 focus:border-indigo-500 focus:outline-none"
                                />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
