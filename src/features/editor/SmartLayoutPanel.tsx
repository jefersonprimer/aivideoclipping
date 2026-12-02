import React, { useState } from 'react';
import {
  Crosshair,
  Loader2,
  RotateCcw,
  Sliders,
  Sparkles,
  Users,
  Video,
} from 'lucide-react';
import type {
  SmartLayoutConfig,
  SmartLayoutIntervalMode,
  SmartLayoutPreset,
  SmartLayoutPrimaryFocus,
  SmartLayoutRegionAdjustment,
} from '../../types/studio';

interface SmartLayoutPanelProps {
  smartLayout: SmartLayoutConfig;
  setSmartLayout: React.Dispatch<React.SetStateAction<SmartLayoutConfig>>;
  clipDuration: number;
  currentRelTime: number;
  selectingCamera: boolean;
  onToggleSelectCamera: () => void;
  detecting: boolean;
  onAnalyzeAndGenerate: (
    overrides?: Partial<SmartLayoutConfig> & { respectUserCameraBox?: boolean }
  ) => void;
}

const PRESET_OPTIONS: Array<{
  id: SmartLayoutPreset;
  label: string;
  desc: string;
}> = [
  { id: 'auto', label: 'Automático (IA)', desc: 'Escolhe o melhor layout por cena e fala' },
  { id: 'webcam_gameplay', label: 'Webcam + Gameplay', desc: 'Webcam 100% no topo + jogo embaixo' },
  { id: 'smart_gaming_switch', label: 'Smart Gaming Switch', desc: 'Alterna cam, foco e gameplay com histerese' },
  { id: 'single_speaker', label: 'Single Speaker', desc: '1 pessoa em tela cheia com foco facial' },
  { id: 'two_speakers', label: 'Two Speakers', desc: '2 pessoas lado a lado no topo' },
  { id: 'speaker_content', label: 'Speaker + Conteúdo', desc: 'Falante no topo + tela/objeto embaixo' },
  { id: 'two_speakers_content', label: '2 Falantes + Conteúdo', desc: '2 pessoas no topo + conteúdo embaixo' },
];

const INTERVAL_MODE_LABELS: Array<{ id: SmartLayoutIntervalMode; label: string }> = [
  { id: 'webcam_gameplay', label: 'Webcam + Gameplay' },
  { id: 'camera_full', label: 'Webcam / Cam Tela Cheia' },
  { id: 'gameplay_full', label: 'Gameplay / Conteúdo Cheio' },
  { id: 'single_speaker', label: 'Falante Único Cheio' },
  { id: 'two_speakers', label: 'Dois Falantes (Lado a Lado)' },
  { id: 'speaker_content', label: 'Falante + Conteúdo' },
  { id: 'two_speakers_content', label: '2 Falantes + Conteúdo' },
];

function formatTimecode(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function SmartLayoutPanel({
  smartLayout,
  setSmartLayout,
  clipDuration,
  currentRelTime,
  selectingCamera,
  onToggleSelectCamera,
  detecting,
  onAnalyzeAndGenerate,
}: SmartLayoutPanelProps) {
  const [regionTab, setRegionTab] = useState<'webcam' | 'person1' | 'person2' | 'content'>('webcam');

  const enabled = smartLayout.enabled !== false;
  const preset = smartLayout.preset ?? 'auto';
  const isGamingPreset = preset === 'webcam_gameplay' || preset === 'smart_gaming_switch';
  const ratioValue = isGamingPreset
    ? smartLayout.webcamRatio ?? 0.4
    : smartLayout.speakerTopRatio ?? 0.45;
  const transitionDur = smartLayout.transitionDurationSec ?? 0.35;
  const minDwell = smartLayout.minDwellSec ?? 3.0;
  const hysteresis = smartLayout.hysteresisMargin ?? 0.15;
  const primaryFocus = smartLayout.primaryFocus ?? 'auto';

  const activeOverride: Partial<SmartLayoutRegionAdjustment> =
    smartLayout.manualOverrides?.[regionTab] ?? {};

  const updateOverride = (
    target: 'webcam' | 'person1' | 'person2' | 'content',
    patch: Partial<SmartLayoutRegionAdjustment>
  ) => {
    setSmartLayout((prev) => ({
      ...prev,
      manualOverrides: {
        ...prev.manualOverrides,
        [target]: {
          ...(prev.manualOverrides?.[target] ?? {}),
          ...patch,
        },
      },
    }));
  };

  const applyInstantPresetMode = (nextPreset: SmartLayoutPreset) => {
    const modeMap: Record<SmartLayoutPreset, SmartLayoutIntervalMode> = {
      auto: smartLayout.facecamDetected ? 'webcam_gameplay' : 'single_speaker',
      single_speaker: 'single_speaker',
      two_speakers: 'two_speakers',
      speaker_content: 'speaker_content',
      two_speakers_content: 'two_speakers_content',
      webcam_gameplay: 'webcam_gameplay',
      smart_gaming_switch: 'webcam_gameplay',
    };

    const nextMode = modeMap[nextPreset];
    const nextSpeakerTop = nextPreset === 'two_speakers' ? 0.55 : 0.42;

    setSmartLayout((prev) => ({
      ...prev,
      enabled: true,
      preset: nextPreset,
      speakerTopRatio: prev.speakerTopRatio ?? nextSpeakerTop,
      intervals:
        nextPreset === 'auto' || nextPreset === 'smart_gaming_switch'
          ? prev.intervals
          : prev.intervals.map((iv) => ({
              ...iv,
              mode: nextMode,
            })),
    }));
  };

  return (
    <div className="mt-3 space-y-3 rounded-lg border border-zinc-800 bg-[#09090B] p-3">
      {/* Header + Master Toggle */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-xs font-medium text-zinc-100">AI Smart Layout 9:16</p>
          <p className="text-[11px] text-zinc-500">
            Composição inteligente sem cortes errados ou barras pretas
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          onClick={() =>
            setSmartLayout((prev) => ({ ...prev, enabled: !(prev.enabled !== false) }))
          }
          className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
            enabled
              ? 'border-indigo-500 bg-indigo-600'
              : 'border-zinc-700 bg-zinc-800'
          }`}
        >
          <span
            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
              enabled ? 'translate-x-4' : 'translate-x-0.5'
            }`}
          />
        </button>
      </div>

      {smartLayout.analysisSummary && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-zinc-800/90 bg-zinc-950 px-2.5 py-1.5 text-[10px] text-zinc-400">
          <Users className="h-3 w-3 text-indigo-400" />
          <span>{smartLayout.analysisSummary.faceCount} rosto(s)</span>
          <span>·</span>
          <span>{smartLayout.analysisSummary.speakerCount} falante(s)</span>
          {smartLayout.analysisSummary.hasWebcam && (
            <>
              <span>·</span>
              <span className="text-emerald-400">Webcam detectada</span>
            </>
          )}
          {smartLayout.analysisSummary.hasContentRegion && (
            <>
              <span>·</span>
              <span className="text-sky-400">Conteúdo detectado</span>
            </>
          )}
        </div>
      )}

      {/* Mode Selector */}
      <div className="space-y-1.5">
        <label className="block text-[11px] font-medium text-zinc-300">
          Modo de Composição
        </label>
        <select
          value={preset}
          onChange={(e) => applyInstantPresetMode(e.target.value as SmartLayoutPreset)}
          className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-indigo-500 focus:outline-none"
        >
          {PRESET_OPTIONS.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {opt.label}
            </option>
          ))}
        </select>
        <p className="text-[10px] text-zinc-500">
          {PRESET_OPTIONS.find((p) => p.id === preset)?.desc}
        </p>
      </div>

      {/* Primary Analyze & Webcam Draw Actions */}
      <div className="grid grid-cols-1 gap-1.5">
        <button
          type="button"
          disabled={detecting}
          onClick={() => onAnalyzeAndGenerate()}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-600/20 px-3 py-2 text-xs font-medium text-indigo-200 hover:bg-indigo-600/30 disabled:opacity-50 transition-colors"
        >
          {detecting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          {detecting
            ? 'Analisando áudio, rostos e cena...'
            : smartLayout.autoDetected
              ? 'Reanalisar com IA'
              : 'Analisar e gerar composição'}
        </button>

        <button
          type="button"
          onClick={onToggleSelectCamera}
          className={`inline-flex w-full items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
            selectingCamera
              ? 'border-fuchsia-400 bg-fuchsia-500/15 text-fuchsia-200'
              : 'border-zinc-700 text-zinc-200 hover:bg-zinc-900'
          }`}
        >
          <Crosshair className="h-3.5 w-3.5" />
          {selectingCamera ? 'Concluir seleção da webcam' : 'Desenhar área da webcam no vídeo'}
        </button>

        {selectingCamera && (
          <p className="text-[11px] leading-relaxed text-fuchsia-200/80">
            Arraste sobre a webcam no vídeo ao lado. Depois clique em Reanalisar com IA para ajustar o foco automaticamente.
          </p>
        )}

        <button
          type="button"
          onClick={() => {
            setSmartLayout((prev) => ({
              ...prev,
              enabled: true,
              preset: 'webcam_gameplay',
              webcamRatio: prev.webcamRatio ?? 0.4,
              autoDetected: false,
              intervals: [
                {
                  start: 0,
                  end: Math.max(0.2, clipDuration),
                  mode: 'webcam_gameplay',
                  confidence: 0.9,
                  focus: prev.intervals[0]?.focus ?? { x: 0.5, y: 0.5, width: 0.62, height: 0.88 },
                  reason: 'Webcam 100% topo + gameplay base',
                },
              ],
            }));
          }}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-700/60 bg-emerald-950/30 px-3 py-1.5 text-[11px] font-medium text-emerald-200 hover:bg-emerald-900/40 transition-colors"
        >
          <Video className="h-3.5 w-3.5" />
          Webcam + Gameplay no corte inteiro ({Math.round((smartLayout.webcamRatio ?? 0.4) * 100)}%/{Math.round((1 - (smartLayout.webcamRatio ?? 0.4)) * 100)}%)
        </button>
      </div>

      {/* Proportions & Primary Focus */}
      <div className="space-y-2.5 border-t border-zinc-800/80 pt-2.5">
        <label className="block text-[11px] text-zinc-300">
          <span className="mb-1 flex items-center justify-between">
            <span>{isGamingPreset ? 'Proporção Webcam / Gameplay' : 'Altura da Região Superior'}</span>
            <span className="font-mono tabular-nums text-indigo-300">
              {Math.round(ratioValue * 100)}% / {Math.round((1 - ratioValue) * 100)}%
            </span>
          </span>
          <input
            type="range"
            min={0.25}
            max={preset === 'two_speakers' ? 1.0 : 0.7}
            step={0.01}
            value={ratioValue}
            onChange={(e) => {
              const v = Number(e.target.value);
              setSmartLayout((prev) => ({
                ...prev,
                ...(isGamingPreset ? { webcamRatio: v } : { speakerTopRatio: v }),
              }));
            }}
            className="w-full accent-indigo-500"
          />
        </label>

        <div>
          <span className="mb-1 block text-[11px] text-zinc-400">Foco Principal</span>
          <div className="grid grid-cols-4 gap-1">
            {(
              [
                ['auto', 'Auto'],
                ['speaker', 'Falante'],
                ['content', 'Conteúdo'],
                ['balanced', 'Misto'],
              ] as Array<[SmartLayoutPrimaryFocus, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setSmartLayout((prev) => ({ ...prev, primaryFocus: id }))}
                className={`rounded border py-1 text-[10px] font-medium transition-colors ${
                  primaryFocus === id
                    ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                    : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Manual Region Tuning (Zoom / Pan / Crop per Region) */}
      <div className="space-y-2 border-t border-zinc-800/80 pt-2.5">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-300">
            <Sliders className="h-3 w-3 text-zinc-400" />
            Ajuste Manual de Regiões
          </span>
          <button
            type="button"
            onClick={() => updateOverride(regionTab, { zoom: 1, offsetX: 0, offsetY: 0 })}
            className="inline-flex items-center gap-1 text-[10px] text-zinc-500 hover:text-zinc-200"
          >
            <RotateCcw className="h-2.5 w-2.5" />
            Resetar
          </button>
        </div>

        <div className="grid grid-cols-4 gap-1">
          {(
            [
              ['webcam', 'Webcam'],
              ['person1', 'Pessoa 1'],
              ['person2', 'Pessoa 2'],
              ['content', 'Conteúdo'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setRegionTab(id)}
              className={`rounded border py-1 text-[10px] font-medium transition-colors ${
                regionTab === id
                  ? 'border-indigo-500 bg-indigo-500/15 text-indigo-200'
                  : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="space-y-1.5 rounded-md border border-zinc-800/80 bg-zinc-950 p-2">
          <label className="block text-[11px] text-zinc-400">
            <span className="flex justify-between">
              <span>Zoom da região</span>
              <span className="font-mono tabular-nums">{(activeOverride.zoom ?? 1).toFixed(2)}×</span>
            </span>
            <input
              type="range"
              min={0.85}
              max={2.2}
              step={0.05}
              value={activeOverride.zoom ?? 1}
              onChange={(e) => updateOverride(regionTab, { zoom: Number(e.target.value) })}
              className="w-full accent-indigo-500"
            />
          </label>

          <label className="block text-[11px] text-zinc-400">
            <span className="flex justify-between">
              <span>Enquadramento X</span>
              <span className="font-mono tabular-nums">{Math.round((activeOverride.offsetX ?? 0) * 100)}%</span>
            </span>
            <input
              type="range"
              min={-0.4}
              max={0.4}
              step={0.01}
              value={activeOverride.offsetX ?? 0}
              onChange={(e) => updateOverride(regionTab, { offsetX: Number(e.target.value) })}
              className="w-full accent-indigo-500"
            />
          </label>

          <label className="block text-[11px] text-zinc-400">
            <span className="flex justify-between">
              <span>Enquadramento Y</span>
              <span className="font-mono tabular-nums">{Math.round((activeOverride.offsetY ?? 0) * 100)}%</span>
            </span>
            <input
              type="range"
              min={-0.4}
              max={0.4}
              step={0.01}
              value={activeOverride.offsetY ?? 0}
              onChange={(e) => updateOverride(regionTab, { offsetY: Number(e.target.value) })}
              className="w-full accent-indigo-500"
            />
          </label>

          {regionTab === 'webcam' && (
            <div className="grid grid-cols-2 gap-2 border-t border-zinc-800/70 pt-2">
              {(
                [
                  ['x', 'Cam X'],
                  ['y', 'Cam Y'],
                  ['width', 'Cam Larg.'],
                  ['height', 'Cam Alt.'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="block text-[10px] text-zinc-400">
                  <span className="flex justify-between">
                    <span>{label}</span>
                    <span className="font-mono tabular-nums">{Math.round(smartLayout.camera[key] * 100)}%</span>
                  </span>
                  <input
                    type="range"
                    min={0.02}
                    max={0.98}
                    step={0.01}
                    value={smartLayout.camera[key]}
                    onChange={(event) =>
                      setSmartLayout((prev) => ({
                        ...prev,
                        autoDetected: false,
                        camera: { ...prev.camera, [key]: Number(event.target.value) },
                      }))
                    }
                    className="w-full accent-indigo-500"
                  />
                </label>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Transition & Hysteresis */}
      <div className="space-y-2 border-t border-zinc-800/80 pt-2.5">
        <span className="block text-[11px] font-medium text-zinc-300">
          Transições & Estabilidade
        </span>
        <label className="block text-[11px] text-zinc-400">
          <span className="flex justify-between">
            <span>Duração da transição</span>
            <span className="font-mono tabular-nums">{transitionDur.toFixed(2)}s</span>
          </span>
          <input
            type="range"
            min={0}
            max={1.0}
            step={0.05}
            value={transitionDur}
            onChange={(e) =>
              setSmartLayout((prev) => ({
                ...prev,
                transitionDurationSec: Number(e.target.value),
              }))
            }
            className="w-full accent-indigo-500"
          />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-[10px] text-zinc-400">
            <span className="flex justify-between">
              <span>Tempo mínimo</span>
              <span className="font-mono tabular-nums">{minDwell.toFixed(1)}s</span>
            </span>
            <input
              type="range"
              min={1.5}
              max={6.0}
              step={0.5}
              value={minDwell}
              onChange={(e) =>
                setSmartLayout((prev) => ({ ...prev, minDwellSec: Number(e.target.value) }))
              }
              className="w-full accent-indigo-500"
            />
          </label>
          <label className="block text-[10px] text-zinc-400">
            <span className="flex justify-between">
              <span>Histerese</span>
              <span className="font-mono tabular-nums">{Math.round(hysteresis * 100)}%</span>
            </span>
            <input
              type="range"
              min={0.05}
              max={0.35}
              step={0.01}
              value={hysteresis}
              onChange={(e) =>
                setSmartLayout((prev) => ({
                  ...prev,
                  hysteresisMargin: Number(e.target.value),
                }))
              }
              className="w-full accent-indigo-500"
            />
          </label>
        </div>
      </div>

      {/* Interval Timeline */}
      <div className="space-y-1.5 border-t border-zinc-800/80 pt-2.5">
        <p className="text-[11px] font-medium text-zinc-400">
          Timeline de Composições ({smartLayout.intervals.length})
        </p>
        <div className="max-h-44 space-y-1 overflow-y-auto pr-0.5">
          {smartLayout.intervals.map((interval, index) => {
            const isActive =
              currentRelTime >= interval.start && currentRelTime < interval.end;
            return (
              <div
                key={`${interval.start}-${index}`}
                className={`rounded border p-1.5 text-[10px] ${
                  isActive
                    ? 'border-indigo-500/70 bg-indigo-500/10'
                    : 'border-zinc-800 bg-zinc-950'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <span className="w-16 shrink-0 font-mono text-zinc-400 tabular-nums">
                    {formatTimecode(interval.start)}–{formatTimecode(interval.end)}
                  </span>
                  <select
                    value={interval.mode === 'stacked' ? 'webcam_gameplay' : interval.mode}
                    onChange={(event) =>
                      setSmartLayout((prev) => ({
                        ...prev,
                        autoDetected: false,
                        intervals: prev.intervals.map((item, i) =>
                          i === index
                            ? {
                                ...item,
                                mode: event.target.value as SmartLayoutIntervalMode,
                              }
                            : item
                        ),
                      }))
                    }
                    className="min-w-0 flex-1 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-zinc-200"
                  >
                    {INTERVAL_MODE_LABELS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
                {interval.reason && (
                  <p className="mt-1 truncate text-[9px] text-zinc-500">{interval.reason}</p>
                )}
              </div>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => {
            const at = Math.max(0.2, Math.min(clipDuration - 0.2, currentRelTime));
            const nextIntervals = smartLayout.intervals.flatMap((item) =>
              item.end <= at
                ? [item]
                : item.start < at
                  ? [{ ...item, end: Number(at.toFixed(2)) }]
                  : []
            );
            nextIntervals.push({
              start: Number(at.toFixed(2)),
              end: Number(Math.max(at + 0.2, clipDuration).toFixed(2)),
              mode: 'camera_full',
              reason: 'Troca manual no ponto atual',
            });
            setSmartLayout((prev) => ({
              ...prev,
              intervals: nextIntervals,
              autoDetected: false,
            }));
          }}
          className="text-[11px] text-indigo-300 hover:text-indigo-200"
        >
          + Inserir corte de layout no tempo atual ({formatTimecode(currentRelTime)})
        </button>
      </div>
    </div>
  );
}
