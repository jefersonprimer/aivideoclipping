import React, { useMemo, useState } from 'react';
import {
  Check,
  Download,
  Film,
  Languages,
  Loader2,
  Play,
  Pause,
  Redo2,
  RefreshCw,
  RotateCcw,
  Undo2,
  Wand2,
  X,
} from 'lucide-react';
import type {
  CaptionTranslationConfig,
  CaptionTranslationStyle,
  TranslatedCaptionSegment,
} from '../../types/studio';
import type {
  LocalizationLanguageOption,
  LocalizationProviderOption,
} from '../../lib/api';
import { api, downloadFileFromApi, formatTimecode } from '../../lib/api';

interface CaptionTranslationPanelProps {
  clipId: string;
  value: CaptionTranslationConfig;
  processing: boolean;
  progressPct: number;
  progressMessage: string;
  bilingualPreview: boolean;
  isPlaying: boolean;
  languages: LocalizationLanguageOption[];
  translationProviders: LocalizationProviderOption[];
  onChange: (next: CaptionTranslationConfig) => void;
  onToggleBilingualPreview: (next: boolean) => void;
  onGenerate: () => void;
  onCancel: () => void;
  onAction: (payload: {
    action:
      | 'apply_draft'
      | 'discard_draft'
      | 'restore_original'
      | 'update_segment'
      | 'update_settings'
      | 'undo'
      | 'redo';
    segmentId?: string;
    patch?: Partial<Pick<TranslatedCaptionSegment, 'translatedText' | 'start' | 'end' | 'speaker'>>;
    settings?: Partial<CaptionTranslationConfig>;
  }) => void;
  onRegenerateSegment: (segmentId: string) => void;
  onTogglePreviewPlay: () => void;
  onSeekTo: (absTimeSec: number) => void;
}

const CAPTION_STYLE_OPTIONS: Array<{
  id: CaptionTranslationStyle;
  label: string;
}> = [
  { id: 'natural', label: 'Natural' },
  { id: 'casual', label: 'Casual' },
  { id: 'professional', label: 'Professional' },
];

export const CaptionTranslationPanel: React.FC<CaptionTranslationPanelProps> = ({
  clipId,
  value,
  processing,
  progressPct,
  progressMessage,
  bilingualPreview,
  isPlaying,
  languages,
  translationProviders,
  onChange,
  onToggleBilingualPreview,
  onGenerate,
  onCancel,
  onAction,
  onRegenerateSegment,
  onTogglePreviewPlay,
  onSeekTo,
}) => {
  const [customTargetCode, setCustomTargetCode] = useState('');
  const [showCustomLang, setShowCustomLang] = useState(false);
  const [regeneratingSegId, setRegeneratingSegId] = useState<string | null>(null);

  const activeSegments = useMemo(() => {
    if (value.hasPendingDraft && Array.isArray(value.draftSegments)) {
      return value.draftSegments;
    }
    return value.segments ?? [];
  }, [value.hasPendingDraft, value.draftSegments, value.segments]);

  const hasTranslated = activeSegments.length > 0;
  const pct = Math.max(0, Math.min(100, Math.round(progressPct)));
  const isKnownTarget = languages.some(
    (l) => l.code.toLowerCase() === value.targetLanguage.toLowerCase()
  );

  const handleApplyCustomLang = () => {
    const cleaned = customTargetCode.trim();
    if (!/^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})?$/.test(cleaned)) return;
    onChange({ ...value, targetLanguage: cleaned });
    setShowCustomLang(false);
    setCustomTargetCode('');
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Header + Master Toggle */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md border ${
                value.enabled
                  ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-300'
                  : 'border-zinc-800 bg-zinc-900 text-zinc-400'
              }`}
            >
              <Languages className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-zinc-100 truncate">Caption Translation</p>
              <p className="text-[11px] text-zinc-400 truncate">
                Tradução automática das legendas sem alterar o áudio original
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={processing}
            onClick={() => {
              const nextEnabled = !value.enabled;
              onChange({ ...value, enabled: nextEnabled });
              if (hasTranslated) {
                onAction({
                  action: 'update_settings',
                  settings: { enabled: nextEnabled },
                });
              }
            }}
            aria-label="Ativar Caption Translation"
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

        {(value.detectedLanguage || value.resolvedProvider) && (
          <div className="flex items-center justify-between text-[11px] text-zinc-400 pt-1 border-t border-zinc-800/70">
            <span>
              {value.resolvedProvider
                ? `Provedor: ${value.resolvedProvider}`
                : 'Pronto para traduzir'}
            </span>
            {value.detectedLanguage && (
              <span className="font-mono tabular-nums text-zinc-300">
                Original: {value.detectedLanguage}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Language & Style Settings */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-3">
        <label className="flex items-center justify-between gap-2 text-zinc-300">
          <span>Auto-detectar idioma original</span>
          <input
            type="checkbox"
            checked={value.autoDetectLanguage}
            disabled={processing}
            onChange={(e) =>
              onChange({
                ...value,
                autoDetectLanguage: e.target.checked,
                originalLanguage: e.target.checked ? 'auto' : value.originalLanguage,
              })
            }
            className="h-4 w-4 accent-indigo-500"
          />
        </label>

        <div className="grid grid-cols-2 gap-2.5">
          <label className="space-y-1">
            <span className="block text-[11px] font-medium text-zinc-400">
              Original Language
            </span>
            <select
              value={value.autoDetectLanguage ? 'auto' : value.originalLanguage}
              disabled={processing || value.autoDetectLanguage}
              onChange={(e) =>
                onChange({ ...value, originalLanguage: e.target.value })
              }
              className="w-full rounded-md border border-zinc-800 bg-[#141416] px-2 py-1.5 text-xs text-zinc-100 disabled:opacity-60 focus:border-indigo-500 focus:outline-none"
            >
              <option value="auto">Automático</option>
              {languages.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="block text-[11px] font-medium text-zinc-400">
              Target Language
            </span>
            <select
              value={isKnownTarget ? value.targetLanguage : '__custom__'}
              disabled={processing}
              onChange={(e) => {
                if (e.target.value === '__custom__') {
                  setShowCustomLang(true);
                  return;
                }
                setShowCustomLang(false);
                onChange({ ...value, targetLanguage: e.target.value });
              }}
              className="w-full rounded-md border border-zinc-800 bg-[#141416] px-2 py-1.5 text-xs text-zinc-100 focus:border-indigo-500 focus:outline-none"
            >
              {languages.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label}
                </option>
              ))}
              {!isKnownTarget && (
                <option value="__custom__">{value.targetLanguage}</option>
              )}
              <option value="__custom__">Outro código BCP-47...</option>
            </select>
          </label>
        </div>

        {showCustomLang && (
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              placeholder="Ex: nl-NL, pl-PL, ar-SA"
              value={customTargetCode}
              onChange={(e) => setCustomTargetCode(e.target.value)}
              className="flex-1 rounded-md border border-zinc-800 bg-[#141416] px-2.5 py-1.5 text-xs text-zinc-100 focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleApplyCustomLang}
              className="rounded-md bg-zinc-800 px-2.5 py-1.5 text-[11px] font-medium text-zinc-100 hover:bg-zinc-700 whitespace-nowrap"
            >
              Definir
            </button>
          </div>
        )}

        <div className="space-y-1.5">
          <span className="block text-[11px] font-medium text-zinc-400">
            Translation Style
          </span>
          <div className="grid grid-cols-3 gap-1 rounded-md border border-zinc-800 bg-[#141416] p-1">
            {CAPTION_STYLE_OPTIONS.map((style) => (
              <button
                key={style.id}
                type="button"
                disabled={processing}
                onClick={() =>
                  onChange({ ...value, translationStyle: style.id })
                }
                className={`rounded px-2 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  value.translationStyle === style.id
                    ? 'bg-indigo-600 text-white'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {style.label}
              </button>
            ))}
          </div>
        </div>

        {translationProviders.length > 0 && (
          <label className="block space-y-1">
            <span className="block text-[11px] font-medium text-zinc-400">
              Provedor de Tradução
            </span>
            <select
              value={value.providerId ?? 'auto'}
              disabled={processing}
              onChange={(e) => onChange({ ...value, providerId: e.target.value })}
              className="w-full rounded-md border border-zinc-800 bg-[#141416] px-2.5 py-1.5 text-xs text-zinc-100 focus:border-indigo-500 focus:outline-none"
            >
              <option value="auto">Automático (Worker → Ollama → Offline)</option>
              {translationProviders.map((prov) => (
                <option key={prov.id} value={prov.id} disabled={!prov.available}>
                  {prov.label}
                  {prov.available ? '' : ' (Indisponível)'}
                </option>
              ))}
            </select>
          </label>
        )}

        <div className="space-y-2 border-t border-zinc-800/80 pt-2">
          <label className="flex items-center justify-between gap-2 text-zinc-300">
            <span>Preservar estilo, cores e animações das legendas</span>
            <input
              type="checkbox"
              checked={value.preserveCaptionStyle}
              disabled={processing}
              onChange={(e) =>
                onChange({ ...value, preserveCaptionStyle: e.target.checked })
              }
              className="h-4 w-4 accent-indigo-500"
            />
          </label>

          <label className="flex items-center justify-between gap-2 text-zinc-300">
            <span>Visualização lado a lado (Original vs Traduzida)</span>
            <input
              type="checkbox"
              checked={value.sideBySideView}
              onChange={(e) =>
                onChange({ ...value, sideBySideView: e.target.checked })
              }
              className="h-4 w-4 accent-indigo-500"
            />
          </label>

          {hasTranslated && (
            <label className="flex items-center justify-between gap-2 text-zinc-300">
              <span>Prévia bilíngue no player</span>
              <input
                type="checkbox"
                checked={bilingualPreview}
                onChange={(e) => onToggleBilingualPreview(e.target.checked)}
                className="h-4 w-4 accent-indigo-500"
              />
            </label>
          )}
        </div>
      </div>

      {/* Generate / Apply / Restore */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-2.5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={processing}
            onClick={onGenerate}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            {processing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Wand2 className="h-3.5 w-3.5" />
            )}
            {processing
              ? 'Traduzindo...'
              : hasTranslated
                ? 'Regenerar Tradução'
                : 'Traduzir Legendas'}
          </button>

          {processing && (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center gap-1 rounded-lg border border-red-900/60 bg-red-950/30 px-2.5 py-2 text-xs font-medium text-red-200 hover:bg-red-950/60 whitespace-nowrap"
            >
              <X className="h-3.5 w-3.5" />
              Cancelar
            </button>
          )}
        </div>

        {(processing || (value.status === 'processing' && pct > 0)) && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] text-zinc-400">
              <span className="truncate">{progressMessage || 'Traduzindo...'}</span>
              <span className="font-mono tabular-nums text-zinc-200">{pct}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full bg-indigo-500 transition-all duration-200"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        )}

        {value.error && value.status === 'error' && (
          <p className="rounded-md border border-red-500/30 bg-red-500/10 px-2.5 py-2 text-[11px] text-red-200">
            {value.error}
          </p>
        )}

        {hasTranslated && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-zinc-800/80 pt-2.5">
            <button
              type="button"
              onClick={onTogglePreviewPlay}
              className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-zinc-100 hover:bg-zinc-800 whitespace-nowrap"
            >
              {isPlaying ? (
                <>
                  <Pause className="h-3 w-3" />
                  Pausar
                </>
              ) : (
                <>
                  <Play className="h-3 w-3" />
                  Preview
                </>
              )}
            </button>

            {value.hasPendingDraft && (
              <>
                <button
                  type="button"
                  onClick={() => onAction({ action: 'apply_draft' })}
                  className="flex-1 inline-flex items-center justify-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-emerald-500 whitespace-nowrap"
                >
                  <Check className="h-3.5 w-3.5" />
                  Apply
                </button>
                <button
                  type="button"
                  onClick={() => onAction({ action: 'discard_draft' })}
                  className="inline-flex items-center gap-1 rounded-md border border-zinc-800 px-2 py-1.5 text-[11px] text-zinc-300 hover:bg-zinc-800 whitespace-nowrap"
                >
                  Descartar
                </button>
              </>
            )}

            {!value.hasPendingDraft && !value.enabled && (
              <button
                type="button"
                onClick={() =>
                  onAction({
                    action: 'update_settings',
                    settings: { enabled: true },
                  })
                }
                className="flex-1 inline-flex items-center justify-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-emerald-500 whitespace-nowrap"
              >
                <Check className="h-3.5 w-3.5" />
                Apply
              </button>
            )}

            <button
              type="button"
              disabled={(value.undoStack?.length ?? 0) === 0}
              onClick={() => onAction({ action: 'undo' })}
              title="Desfazer"
              className="rounded-md border border-zinc-800 p-1.5 text-zinc-300 hover:bg-zinc-800 disabled:opacity-35"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={(value.redoStack?.length ?? 0) === 0}
              onClick={() => onAction({ action: 'redo' })}
              title="Refazer"
              className="rounded-md border border-zinc-800 p-1.5 text-zinc-300 hover:bg-zinc-800 disabled:opacity-35"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onAction({ action: 'restore_original' })}
              title="Restaurar legendas originais"
              className="inline-flex items-center gap-1 rounded-md border border-zinc-800 px-2 py-1.5 text-[11px] text-zinc-300 hover:bg-zinc-800 whitespace-nowrap"
            >
              <RotateCcw className="h-3 w-3" />
              Restaurar Original
            </button>
          </div>
        )}
      </div>

      {/* Side-by-Side / Editable Subtitle Segments */}
      {hasTranslated && (
        <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-2.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-zinc-200">
              Editor de Legendas Traduzidas ({activeSegments.length})
            </span>
            <span className="text-zinc-500">Edite texto e tempos</span>
          </div>

          <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
            {activeSegments.map((seg) => {
              const duration = Math.max(0.1, seg.end - seg.start);
              const isSegLoading = regeneratingSegId === seg.id;
              return (
                <div
                  key={seg.id}
                  className="rounded-md border border-zinc-800/80 bg-[#141416] p-2.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 text-[10px] text-zinc-400">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSeekTo(seg.start)}
                        className="font-mono tabular-nums text-indigo-300 hover:underline"
                      >
                        {formatTimecode(seg.start)} – {formatTimecode(seg.end)}
                      </button>
                      <span className="font-mono tabular-nums text-zinc-500">
                        · {duration.toFixed(1)}s
                      </span>
                      {seg.editedManually && (
                        <span className="text-emerald-400">· editado</span>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={isSegLoading}
                      onClick={async () => {
                        setRegeneratingSegId(seg.id);
                        try {
                          await Promise.resolve(onRegenerateSegment(seg.id));
                        } finally {
                          setRegeneratingSegId(null);
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded border border-zinc-700 px-1.5 py-0.5 text-[10px] text-zinc-200 hover:bg-zinc-800 disabled:opacity-40 whitespace-nowrap"
                    >
                      {isSegLoading ? (
                        <Loader2 className="h-2.5 w-2.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-2.5 w-2.5" />
                      )}
                      Regenerar
                    </button>
                  </div>

                  <div
                    className={
                      value.sideBySideView
                        ? 'grid grid-cols-2 gap-2 items-start'
                        : 'space-y-1.5'
                    }
                  >
                    <div className="rounded border border-zinc-800/80 bg-[#09090B] p-1.5 text-[11px] leading-snug text-zinc-400">
                      <span className="block text-[9px] font-medium text-zinc-500 mb-0.5">
                        Original
                      </span>
                      {seg.originalText}
                    </div>
                    <div>
                      <span className="block text-[9px] font-medium text-zinc-500 mb-0.5">
                        Traduzida ({value.targetLanguage})
                      </span>
                      <textarea
                        rows={2}
                        value={seg.translatedText}
                        onChange={(e) => {
                          const nextText = e.target.value;
                          const updater = (list: TranslatedCaptionSegment[]) =>
                            list.map((item) =>
                              item.id === seg.id
                                ? { ...item, translatedText: nextText, editedManually: true }
                                : item
                            );
                          onChange(
                            value.hasPendingDraft && value.draftSegments
                              ? { ...value, draftSegments: updater(value.draftSegments) }
                              : { ...value, segments: updater(value.segments) }
                          );
                        }}
                        onBlur={(e) =>
                          onAction({
                            action: 'update_segment',
                            segmentId: seg.id,
                            patch: { translatedText: e.target.value },
                          })
                        }
                        className="w-full rounded border border-zinc-800 bg-[#09090B] p-1.5 text-[11px] leading-snug text-zinc-100 focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-0.5 text-[10px]">
                    <label className="flex items-center justify-between gap-1.5 text-zinc-400">
                      <span>Início (s)</span>
                      <input
                        type="number"
                        step="0.1"
                        min={0}
                        value={Number(seg.start.toFixed(2))}
                        onChange={(e) => {
                          const nextStart = Math.max(0, Number(e.target.value) || 0);
                          onAction({
                            action: 'update_segment',
                            segmentId: seg.id,
                            patch: {
                              start: nextStart,
                              end: Math.max(nextStart + 0.1, seg.end),
                            },
                          });
                        }}
                        className="w-20 rounded border border-zinc-800 bg-[#09090B] px-1.5 py-0.5 font-mono tabular-nums text-zinc-200"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-1.5 text-zinc-400">
                      <span>Fim (s)</span>
                      <input
                        type="number"
                        step="0.1"
                        min={Number((seg.start + 0.1).toFixed(2))}
                        value={Number(seg.end.toFixed(2))}
                        onChange={(e) => {
                          const nextEnd = Math.max(
                            seg.start + 0.1,
                            Number(e.target.value) || seg.start + 0.1
                          );
                          onAction({
                            action: 'update_segment',
                            segmentId: seg.id,
                            patch: { end: nextEnd },
                          });
                        }}
                        className="w-20 rounded border border-zinc-800 bg-[#09090B] px-1.5 py-0.5 font-mono tabular-nums text-zinc-200"
                      />
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Export SRT, VTT & MP4 Variants */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-2.5">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-200">
          <Download className="h-3.5 w-3.5 text-indigo-400" />
          <span>Exportar Legendas &amp; Vídeo (Áudio Original Intacto)</span>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {(['translated', 'original', 'bilingual'] as const).map((src) => (
            <div
              key={src}
              className="rounded border border-zinc-800 bg-[#141416] p-1.5 space-y-1 text-center"
            >
              <span className="block text-[10px] font-medium text-zinc-300">
                {src === 'translated'
                  ? 'Traduzida'
                  : src === 'original'
                    ? 'Original'
                    : 'Bilíngue'}
              </span>
              <div className="flex items-center justify-center gap-1">
                <a
                  href={api.captionTranslation.getExportSubtitlesUrl(clipId, {
                    format: 'srt',
                    source: src,
                  })}
                  download
                  onClick={(e) => {
                    e.preventDefault();
                    void downloadFileFromApi(
                      api.captionTranslation.getExportSubtitlesUrl(clipId, {
                        format: 'srt',
                        source: src,
                      }),
                      `${clipId}-${src}.srt`
                    );
                  }}
                  className="rounded border border-zinc-700 px-1.5 py-0.5 font-mono text-[10px] text-zinc-200 hover:bg-zinc-800"
                >
                  SRT
                </a>
                <a
                  href={api.captionTranslation.getExportSubtitlesUrl(clipId, {
                    format: 'vtt',
                    source: src,
                  })}
                  download
                  onClick={(e) => {
                    e.preventDefault();
                    void downloadFileFromApi(
                      api.captionTranslation.getExportSubtitlesUrl(clipId, {
                        format: 'vtt',
                        source: src,
                      }),
                      `${clipId}-${src}.vtt`
                    );
                  }}
                  className="rounded border border-zinc-700 px-1.5 py-0.5 font-mono text-[10px] text-zinc-200 hover:bg-zinc-800"
                >
                  VTT
                </a>
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-1.5 pt-1">
          <a
            href={api.clips.getDownloadUrl(clipId, {
              subtitleSource: 'translated',
              audioMode: 'original',
            })}
            download
            onClick={(e) => {
              e.preventDefault();
              void downloadFileFromApi(
                api.clips.getDownloadUrl(clipId, {
                  subtitleSource: 'translated',
                  audioMode: 'original',
                }),
                `${clipId}-traduzida.mp4`
              );
            }}
            className="inline-flex items-center justify-center gap-1 rounded-md border border-zinc-700 bg-[#141416] px-2 py-1.5 text-[11px] font-medium text-zinc-100 hover:bg-zinc-800 whitespace-nowrap"
          >
            <Film className="h-3 w-3" />
            MP4 Leg. Traduzida
          </a>
          <a
            href={api.clips.getDownloadUrl(clipId, {
              subtitleSource: 'original',
              audioMode: 'original',
            })}
            download
            onClick={(e) => {
              e.preventDefault();
              void downloadFileFromApi(
                api.clips.getDownloadUrl(clipId, {
                  subtitleSource: 'original',
                  audioMode: 'original',
                }),
                `${clipId}-original.mp4`
              );
            }}
            className="inline-flex items-center justify-center gap-1 rounded-md border border-zinc-700 bg-[#141416] px-2 py-1.5 text-[11px] font-medium text-zinc-100 hover:bg-zinc-800 whitespace-nowrap"
          >
            <Film className="h-3 w-3" />
            MP4 Leg. Original
          </a>
        </div>
      </div>
    </div>
  );
};
