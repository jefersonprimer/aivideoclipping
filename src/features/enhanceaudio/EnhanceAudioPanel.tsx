import React from 'react';
import {
  AudioLines,
  Loader2,
  RotateCcw,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import type { EnhanceAudioConfig, EnhanceAudioEngine } from '../../types/studio';
import {
  AUDIO_ENGINE_OPTIONS,
  NOISE_INTENSITY_OPTIONS,
} from './enhanceAudioPresets';

interface EnhanceAudioPanelProps {
  value: EnhanceAudioConfig;
  hasAudio: boolean;
  processing: boolean;
  progressPct: number;
  progressMessage: string;
  abMode: 'original' | 'enhanced';
  hasCachedEnhancedAudio: boolean;
  backends?: {
    ffmpeg_adaptive: boolean;
    rnnoise: boolean;
    deepfilternet: boolean;
  };
  onChange: (next: EnhanceAudioConfig) => void;
  onProcess: () => void;
  onCancel: () => void;
  onRestoreOriginal: () => void;
  onChangeAbMode: (mode: 'original' | 'enhanced') => void;
}

export const EnhanceAudioPanel: React.FC<EnhanceAudioPanelProps> = ({
  value,
  hasAudio,
  processing,
  progressPct,
  progressMessage,
  abMode,
  hasCachedEnhancedAudio,
  backends,
  onChange,
  onProcess,
  onCancel,
  onRestoreOriginal,
  onChangeAbMode,
}) => {
  const pct = Math.max(0, Math.min(100, Math.round(progressPct)));

  return (
    <div className="space-y-4 text-xs">
      {/* Header + Master Toggle */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md border ${
                value.enabled && hasAudio
                  ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-300'
                  : 'border-zinc-800 bg-zinc-900 text-zinc-400'
              }`}
            >
              <AudioLines className="h-3.5 w-3.5" />
            </div>
            <div>
              <p className="font-semibold text-zinc-100">Enhance Audio</p>
              <p className="text-[11px] text-zinc-400">
                Redução de ruído e clareza vocal por IA local
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={!hasAudio || processing}
            onClick={() =>
              onChange({
                ...value,
                enabled: !value.enabled,
              })
            }
            aria-label="Ativar Enhance Audio"
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors disabled:opacity-40 ${
              value.enabled && hasAudio
                ? 'border-indigo-500 bg-indigo-500'
                : 'border-zinc-700 bg-zinc-800'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                value.enabled && hasAudio ? 'translate-x-4' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {!hasAudio && (
          <p className="rounded-md border border-amber-500/20 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-200">
            Este vídeo não possui faixa de áudio para aprimoramento.
          </p>
        )}
      </div>

      {/* Live A/B Audio Switcher */}
      {hasAudio && hasCachedEnhancedAudio && value.enabled && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-emerald-300">
              Comparação instantânea (sem reiniciar o vídeo)
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1 rounded-md border border-zinc-800 bg-[#09090B] p-1">
            <button
              type="button"
              onClick={() => onChangeAbMode('original')}
              className={`rounded px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                abMode === 'original'
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Áudio Original
            </button>
            <button
              type="button"
              onClick={() => onChangeAbMode('enhanced')}
              className={`rounded px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                abMode === 'enhanced'
                  ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/40'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Áudio Aprimorado
            </button>
          </div>
        </div>
      )}

      {/* Noise Reduction Intensity */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="font-medium text-zinc-200">Redução de ruído</span>
          <span className="text-[11px] text-zinc-400">
            {NOISE_INTENSITY_OPTIONS.find((o) => o.id === value.noiseIntensity)?.label}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {NOISE_INTENSITY_OPTIONS.map((opt) => {
            const active = value.noiseIntensity === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={!hasAudio || processing}
                onClick={() =>
                  onChange({
                    ...value,
                    enabled: true,
                    noiseIntensity: opt.id,
                  })
                }
                className={`rounded-md border px-2 py-2 text-center transition-colors disabled:opacity-40 whitespace-nowrap ${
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
          {NOISE_INTENSITY_OPTIONS.find((o) => o.id === value.noiseIntensity)?.description}
        </p>
      </div>

      {/* Voice Enhancement & Output Volume */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-3.5">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-medium text-zinc-200">Aprimoramento vocal</span>
            <span className="font-mono text-[11px] text-zinc-300 tabular-nums">
              {value.voiceIntensity}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            disabled={!hasAudio || processing}
            value={value.voiceIntensity}
            onChange={(e) =>
              onChange({
                ...value,
                enabled: true,
                voiceIntensity: Number(e.target.value),
              })
            }
            className="w-full accent-indigo-500 cursor-pointer disabled:opacity-40"
          />
          <div className="flex justify-between text-[10px] text-zinc-500">
            <span>Natural</span>
            <span>Clareza &amp; Presença</span>
          </div>
        </div>

        <div className="border-t border-zinc-800/80 pt-3 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-medium text-zinc-200">
              <Volume2 className="h-3.5 w-3.5 text-zinc-400" />
              Volume de saída
            </span>
            <div className="flex items-center gap-2">
              <span className="font-mono text-[11px] text-zinc-300 tabular-nums">
                {value.volumeDb > 0 ? `+${value.volumeDb.toFixed(1)}` : value.volumeDb.toFixed(1)} dB
              </span>
              {Math.abs(value.volumeDb) >= 0.5 && (
                <button
                  type="button"
                  disabled={processing}
                  onClick={() => onChange({ ...value, volumeDb: 0 })}
                  className="text-[10px] text-zinc-400 hover:text-zinc-200 underline"
                >
                  Zerar
                </button>
              )}
            </div>
          </div>
          <input
            type="range"
            min={-12}
            max={12}
            step={0.5}
            disabled={!hasAudio || processing}
            value={value.volumeDb}
            onChange={(e) =>
              onChange({
                ...value,
                enabled: true,
                volumeDb: Number(e.target.value),
              })
            }
            className="w-full accent-indigo-500 cursor-pointer disabled:opacity-40"
          />
          <div className="flex justify-between text-[10px] text-zinc-500 font-mono tabular-nums">
            <span>-12 dB</span>
            <span>0 dB</span>
            <span>+12 dB</span>
          </div>
        </div>

        <div className="border-t border-zinc-800/80 pt-3 space-y-1.5">
          <label className="block font-medium text-zinc-200">
            Motor local de processamento
          </label>
          <select
            disabled={!hasAudio || processing}
            value={value.engine}
            onChange={(e) =>
              onChange({
                ...value,
                engine: e.target.value as EnhanceAudioEngine,
              })
            }
            className="w-full rounded-md border border-zinc-800 bg-[#111114] px-2.5 py-2 text-xs text-zinc-100 focus:border-indigo-500 focus:outline-none disabled:opacity-40"
          >
            {AUDIO_ENGINE_OPTIONS.map((opt) => {
              const unavailable =
                (opt.id === 'rnnoise' && backends && !backends.rnnoise) ||
                (opt.id === 'deepfilternet' && backends && !backends.deepfilternet);
              return (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                  {unavailable ? ' (fallback adaptativo CPU)' : ''}
                </option>
              );
            })}
          </select>
        </div>
      </div>

      {/* Background Progress + Cancel */}
      {processing && (
        <div className="rounded-lg border border-indigo-500/30 bg-indigo-500/10 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium text-indigo-200">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {progressMessage || 'Processando áudio...'}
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
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={!hasAudio || processing}
          onClick={onProcess}
          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-500 transition-colors disabled:opacity-40 whitespace-nowrap"
        >
          {processing ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Processando áudio...
            </>
          ) : (
            <>
              <Sparkles className="h-3.5 w-3.5" />
              {hasCachedEnhancedAudio ? 'Reprocessar áudio' : 'Processar áudio'}
            </>
          )}
        </button>

        {(value.enabled || hasCachedEnhancedAudio) && !processing && (
          <button
            type="button"
            disabled={!hasAudio}
            onClick={onRestoreOriginal}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-[#09090B] px-3 py-2 text-xs font-medium text-zinc-300 hover:border-zinc-700 hover:bg-zinc-900 transition-colors whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Restaurar original
          </button>
        )}
      </div>

      {/* Measured Acoustic Analysis */}
      {value.analysis && (
        <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-zinc-200">Diagnóstico acústico</span>
            {value.resolvedEngine && (
              <span className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                {value.resolvedEngine}
              </span>
            )}
          </div>
          <p className="text-[11px] text-zinc-300">{value.analysis.noiseTypeLabel}</p>
          <div className="grid grid-cols-3 gap-2 pt-1 font-mono text-[10px] tabular-nums">
            <div className="rounded border border-zinc-800/80 bg-[#111114] px-2 py-1.5">
              <span className="block text-zinc-500">Ruído</span>
              <span className="text-zinc-200">{value.analysis.noiseFloorDb} dB</span>
            </div>
            <div className="rounded border border-zinc-800/80 bg-[#111114] px-2 py-1.5">
              <span className="block text-zinc-500">Voz RMS</span>
              <span className="text-zinc-200">{value.analysis.speechRmsDb} dB</span>
            </div>
            <div className="rounded border border-zinc-800/80 bg-[#111114] px-2 py-1.5">
              <span className="block text-zinc-500">SNR est.</span>
              <span className="text-emerald-300">{value.analysis.estimatedSnrDb} dB</span>
            </div>
          </div>
          {value.appliedParams && (
            <p className="text-[10px] font-mono text-zinc-500 tabular-nums">
              HPF {value.appliedParams.highpassHz}Hz · Denoise -{value.appliedParams.denoiseNrDb}dB ·
              Presença +{value.appliedParams.presenceBoostDb}dB · Alvo {value.appliedParams.targetLufs} LUFS
            </p>
          )}
        </div>
      )}
    </div>
  );
};
