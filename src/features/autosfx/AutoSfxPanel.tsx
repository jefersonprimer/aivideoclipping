import React, { useMemo, useState } from 'react';
import {
  Check,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import type { SfxLibraryClientItem } from '../../lib/api';
import type {
  AutoSfxConfig,
  AutoSfxStyle,
  SfxCategory,
} from '../../types/studio';
import {
  AUTO_SFX_STYLE_OPTIONS,
  SFX_CATEGORY_LABELS,
  SFX_CATEGORY_OPTIONS,
} from './autoSfxPresets';

interface AutoSfxPanelProps {
  value: AutoSfxConfig;
  hasAudio: boolean;
  clipDuration: number;
  relPlayheadSec: number;
  library: SfxLibraryClientItem[];
  generating: boolean;
  progressPct: number;
  progressMessage: string;
  renderingPreview: boolean;
  previewActive: boolean;
  playingSoloSfxId: string | null;
  uploadingSfx: boolean;
  onChange: (next: AutoSfxConfig) => void;
  onGenerate: (options?: { reuseAnalysis?: boolean }) => void;
  onCancel: () => void;
  onToggleMixPreview: () => void;
  onApplyDraft: () => void;
  onDiscardDraft: () => void;
  onRemoveAll: () => void;
  onAddManualSfx: (sfxId: string, startSec: number) => void;
  onPlaySoloSfx: (item: SfxLibraryClientItem) => void;
  onUploadSfx: (file: File, category: SfxCategory) => void;
}

export const AutoSfxPanel: React.FC<AutoSfxPanelProps> = ({
  value,
  library,
  generating,
  progressPct,
  progressMessage,
  renderingPreview,
  previewActive,
  playingSoloSfxId,
  uploadingSfx,
  relPlayheadSec,
  onChange,
  onGenerate,
  onCancel,
  onToggleMixPreview,
  onApplyDraft,
  onDiscardDraft,
  onRemoveAll,
  onAddManualSfx,
  onPlaySoloSfx,
  onUploadSfx,
}) => {
  const [libraryFilter, setLibraryFilter] = useState<'all' | SfxCategory>('all');
  const [uploadCategory, setUploadCategory] = useState<SfxCategory>('comedy');

  const pct = Math.max(0, Math.min(100, Math.round(progressPct)));
  const activeEvents = useMemo(
    () =>
      value.hasPendingDraft && Array.isArray(value.draftEvents)
        ? value.draftEvents
        : value.events,
    [value.hasPendingDraft, value.draftEvents, value.events]
  );
  const canRegenerate = Boolean(value.analysisCache);

  const filteredLibrary = useMemo(
    () =>
      libraryFilter === 'all'
        ? library
        : library.filter((item) => item.category === libraryFilter),
    [library, libraryFilter]
  );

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
              <Wand2 className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-zinc-100">Auto SFX</p>
              <p className="text-[11px] text-zinc-400 truncate">
                Efeitos sonoros sincronizados por contexto e ação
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
            aria-label="Ativar Auto SFX"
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
      {value.hasPendingDraft && Array.isArray(value.draftEvents) && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-amber-200">
              Prévia pronta ({value.draftEvents.length} efeitos)
            </span>
            <span className="font-mono text-[10px] text-amber-300 tabular-nums">
              Não aplicado
            </span>
          </div>
          <p className="text-[11px] text-amber-100/80 leading-relaxed">
            Ouça a prévia com o vídeo antes de aplicar na timeline ou ajustar manualmente.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onApplyDraft}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-md bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500 whitespace-nowrap"
            >
              <Check className="h-3.5 w-3.5" />
              Aplicar SFX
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

      {/* Style Presets */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="font-medium text-zinc-200">Estilo sonoro</span>
          <span className="text-[11px] text-zinc-400">
            {AUTO_SFX_STYLE_OPTIONS.find((s) => s.id === value.style)?.label}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {AUTO_SFX_STYLE_OPTIONS.map((opt) => {
            const active = value.style === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={generating}
                onClick={() =>
                  onChange({
                    ...value,
                    style: opt.id as AutoSfxStyle,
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
          {AUTO_SFX_STYLE_OPTIONS.find((s) => s.id === value.style)?.description}
        </p>
      </div>

      {/* Intensity, Volume & Speech Ducking */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-3.5">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-medium text-zinc-200">Intensidade e densidade</span>
            <span className="font-mono text-[11px] text-zinc-300 tabular-nums">
              {value.intensity}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            disabled={generating}
            value={value.intensity}
            onChange={(e) =>
              onChange({
                ...value,
                intensity: Number(e.target.value),
              })
            }
            className="w-full accent-indigo-500 cursor-pointer disabled:opacity-40"
          />
          <div className="flex justify-between text-[10px] text-zinc-500">
            <span>Sutil</span>
            <span>Dinâmico</span>
          </div>
        </div>

        <div className="border-t border-zinc-800/80 pt-3 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-medium text-zinc-200">
              <Volume2 className="h-3.5 w-3.5 text-zinc-400" />
              Volume geral dos SFX
            </span>
            <span className="font-mono text-[11px] text-zinc-300 tabular-nums">
              {Math.round(value.masterVolume * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0.1}
            max={1.5}
            step={0.05}
            disabled={generating}
            value={value.masterVolume}
            onChange={(e) =>
              onChange({
                ...value,
                masterVolume: Number(e.target.value),
              })
            }
            className="w-full accent-indigo-500 cursor-pointer disabled:opacity-40"
          />
        </div>

        <label className="flex items-center justify-between gap-2 border-t border-zinc-800/80 pt-3 cursor-pointer">
          <span className="text-[11px] text-zinc-300">
            Reduzir volume automaticamente durante a fala
          </span>
          <input
            type="checkbox"
            checked={value.duckDuringSpeech}
            disabled={generating}
            onChange={(e) =>
              onChange({
                ...value,
                duckDuringSpeech: e.target.checked,
              })
            }
            className="h-4 w-4 accent-indigo-500"
          />
        </label>
      </div>

      {/* Live Progress & Cancel */}
      {generating && (
        <div className="rounded-lg border border-indigo-500/30 bg-indigo-500/10 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium text-indigo-200">
              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
              <span className="truncate">{progressMessage || 'Analisando vídeo...'}</span>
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
                <Wand2 className="h-3.5 w-3.5" />
                Gerar Auto SFX
              </>
            )}
          </button>

          {canRegenerate && !generating && (
            <button
              type="button"
              onClick={() => onGenerate({ reuseAnalysis: true })}
              title="Reutilizar análise do vídeo com nova seleção"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-[#09090B] px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-900 transition-colors whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Regenerar
            </button>
          )}
        </div>

        {activeEvents.length > 0 && !generating && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={renderingPreview}
              onClick={onToggleMixPreview}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                previewActive
                  ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-200'
                  : 'border-zinc-700 bg-[#09090B] text-zinc-200 hover:bg-zinc-900'
              }`}
            >
              {renderingPreview ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Mixando prévia...
                </>
              ) : previewActive ? (
                <>
                  <Pause className="h-3.5 w-3.5" />
                  Prévia ativa
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" />
                  Pré-ouvir Mix ({activeEvents.length})
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onRemoveAll}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-900/50 bg-[#09090B] px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-950/30 transition-colors whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Remover todos
            </button>
          </div>
        )}
      </div>

      {/* Analysis diagnostics */}
      {value.analysisCache && (
        <div className="rounded-lg border border-zinc-800 bg-[#09090B] px-3 py-2 text-[11px] text-zinc-400 flex items-center justify-between gap-2">
          <span>
            {value.analysisCache.moments.length} momentos detectados (
            {[
              value.analysisCache.usedVisualScan && 'visual',
              value.analysisCache.usedAudioScan && 'áudio',
              'transcrição',
            ]
              .filter(Boolean)
              .join(' + ')}
            )
          </span>
          <span className="font-mono text-[10px] text-zinc-500 tabular-nums shrink-0">
            {activeEvents.length} na faixa
          </span>
        </div>
      )}

      {/* Local SFX Library (WAV / MP3) */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-zinc-200">
            Biblioteca Local (WAV / MP3)
          </span>
          <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
            {library.length} sons
          </span>
        </div>

        <div className="flex items-center gap-1 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setLibraryFilter('all')}
            className={`rounded px-2 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
              libraryFilter === 'all'
                ? 'bg-zinc-800 text-zinc-100'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Todos
          </button>
          {SFX_CATEGORY_OPTIONS.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setLibraryFilter(cat.id)}
              className={`rounded px-2 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                libraryFilter === cat.id
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
          {filteredLibrary.map((item) => {
            const playing = playingSoloSfxId === item.id;
            return (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-md border border-zinc-800/80 bg-[#111114] px-2.5 py-1.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate font-medium text-zinc-200">
                      {item.name}
                    </span>
                    <span className="font-mono text-[10px] text-zinc-500 uppercase shrink-0">
                      {item.format}
                    </span>
                  </div>
                  <p className="truncate text-[10px] text-zinc-500">
                    {SFX_CATEGORY_LABELS[item.category]} · {item.durationSec.toFixed(2)}s ·{' '}
                    {item.license}
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onPlaySoloSfx(item)}
                    title={playing ? 'Parar áudio' : 'Ouvir efeito'}
                    className={`rounded border p-1.5 transition-colors ${
                      playing
                        ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                        : 'border-zinc-700 text-zinc-300 hover:bg-zinc-800'
                    }`}
                  >
                    {playing ? (
                      <Pause className="h-3 w-3" />
                    ) : (
                      <Play className="h-3 w-3" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onAddManualSfx(item.id, relPlayheadSec)}
                    title={`Inserir em ${relPlayheadSec.toFixed(1)}s`}
                    className="inline-flex items-center gap-1 rounded border border-zinc-700 px-2 py-1 text-[10px] font-medium text-zinc-200 hover:bg-zinc-800 whitespace-nowrap"
                  >
                    <Plus className="h-3 w-3" />
                    <span>{relPlayheadSec.toFixed(1)}s</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Upload custom WAV / MP3 */}
        <div className="flex items-center gap-2 border-t border-zinc-800/80 pt-2.5">
          <select
            value={uploadCategory}
            onChange={(e) => setUploadCategory(e.target.value as SfxCategory)}
            aria-label="Categoria para envio de SFX"
            className="rounded border border-zinc-800 bg-[#111114] px-2 py-1.5 text-[11px] text-zinc-200 focus:outline-none"
          >
            {SFX_CATEGORY_OPTIONS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          <label className="flex-1 inline-flex items-center justify-center gap-1.5 rounded border border-zinc-700 bg-[#111114] px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800 cursor-pointer whitespace-nowrap">
            {uploadingSfx ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Upload className="h-3 w-3" />
            )}
            <span>{uploadingSfx ? 'Enviando...' : 'Importar WAV / MP3'}</span>
            <input
              type="file"
              accept=".wav,.mp3,audio/wav,audio/mpeg"
              disabled={uploadingSfx}
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onUploadSfx(file, uploadCategory);
                e.target.value = '';
              }}
            />
          </label>
        </div>
      </div>
    </div>
  );
};
