import React, { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Loader2,
  Lock,
  Maximize2,
  RefreshCw,
  RotateCcw,
  Sliders,
  Sparkles,
  Unlock,
  Users,
  Video,
} from 'lucide-react';
import type {
  SmartLayoutConfig,
  SmartLayoutInterval,
  SmartLayoutIntervalMode,
  SmartLayoutPreset,
  SmartLayoutPrimaryFocus,
  SmartLayoutRegionAdjustment,
  SmartLayoutSceneClass,
  SmartLayoutVisualElement,
} from '../../types/studio';
import {
  DynamicLayoutAnimationPanel,
  type DynamicElementSlot,
} from './DynamicLayoutAnimationPanel';

interface SmartLayoutPanelProps {
  smartLayout: SmartLayoutConfig;
  setSmartLayout: React.Dispatch<React.SetStateAction<SmartLayoutConfig>>;
  clipDuration: number;
  currentRelTime: number;
  selectingCamera: boolean;
  onToggleSelectCamera: () => void;
  detecting: boolean;
  onAnalyzeAndGenerate: (
    overrides?: Partial<SmartLayoutConfig> & {
      respectUserCameraBox?: boolean;
      segmentRange?: { start: number; end: number };
    }
  ) => void;
  dynamicElementSlots?: DynamicElementSlot[];
  dynamicPhaseLabel?: string;
  dynamicSpeechFallback?: boolean;
}

const PRESET_OPTIONS: Array<{
  id: SmartLayoutPreset;
  label: string;
  desc: string;
}> = [
  { id: 'auto', label: 'Automático (IA)', desc: 'Classifica a cena (A–H) e escolhe o layout ideal' },
  { id: 'single_speaker', label: 'Fill (1 Falante Cheio)', desc: '1 pessoa em tela cheia com foco facial' },
  { id: 'fit', label: 'Fit (Quadro Inteiro 16:9)', desc: 'Preserva texto, artigos, objetos e tela inteira' },
  { id: 'two_speakers', label: 'Split (2 Pessoas)', desc: '2 pessoas em diálogo dividindo o enquadramento' },
  { id: 'three_speakers', label: 'Three (1 Topo + 2 Base)', desc: '1 falante em destaque no topo e 2 na base' },
  { id: 'four_speakers', label: 'Four (Grid 2×2)', desc: 'Grade 2×2 apenas com 4 participantes ativos' },
  { id: 'speaker_content', label: 'Screenshare (1 + Tela)', desc: 'Falante no topo + tela compartilhada embaixo' },
  { id: 'two_speakers_content', label: 'Split + Screenshare', desc: '2 falantes no topo + conteúdo/tela embaixo' },
  { id: 'webcam_gameplay', label: 'Gameplay (Cam + Jogo)', desc: 'Webcam no topo + jogo embaixo' },
  { id: 'smart_gaming_switch', label: 'Smart Gaming Switch', desc: 'Alterna cam, foco e gameplay com histerese' },
];

const INTERVAL_MODE_LABELS: Array<{ id: SmartLayoutIntervalMode; label: string }> = [
  { id: 'single_speaker', label: 'Fill (Falante Único Cheio)' },
  { id: 'fit', label: 'Fit (Quadro Completo 16:9)' },
  { id: 'two_speakers', label: 'Split (2 Falantes)' },
  { id: 'three_speakers', label: 'Three (1 Topo + 2 Base)' },
  { id: 'four_speakers', label: 'Four (Grid 2×2)' },
  { id: 'speaker_content', label: 'Screenshare (Falante + Tela)' },
  { id: 'two_speakers_content', label: 'Split + Screenshare (2 + Tela)' },
  { id: 'webcam_gameplay', label: 'Gameplay (Webcam + Jogo)' },
  { id: 'camera_full', label: 'Webcam Tela Cheia' },
  { id: 'gameplay_full', label: 'Gameplay / Conteúdo Cheio' },
];

const SCENE_CLASS_LABELS: Record<SmartLayoutSceneClass, string> = {
  A_solo_speaker: '1 pessoa falando',
  B_two_dialogue: '2 pessoas conversando',
  C_three_dialogue: '3 pessoas falando',
  D_four_grid: '4 participantes ativos',
  E_speaker_screenshare: 'Falante + tela',
  F_gameplay_facecam: 'Gameplay + webcam',
  G_object_demo: 'Mostrando objeto',
  H_presentation_text: 'Texto / tela larga',
};

const QUICK_RATIO_PRESETS: Array<{ label: string; topRatio: number }> = [
  { label: '50/50', topRatio: 0.5 },
  { label: '35/65', topRatio: 0.35 },
  { label: '30/70', topRatio: 0.3 },
  { label: '20/80', topRatio: 0.2 },
];

function formatTimecode(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function getShortModeLabel(mode: SmartLayoutIntervalMode): string {
  switch (mode) {
    case 'single_speaker':
      return 'Fill';
    case 'fit':
      return 'Fit 16:9';
    case 'two_speakers':
      return 'Split 2';
    case 'three_speakers':
      return '1+2';
    case 'four_speakers':
      return '2×2';
    case 'speaker_content':
      return 'Screenshare';
    case 'two_speakers_content':
      return 'Split + Tela';
    case 'webcam_gameplay':
    case 'stacked':
      return 'Gameplay + Cam';
    case 'camera_full':
      return 'Cam Cheia';
    case 'gameplay_full':
      return 'Gameplay';
  }
}

const VISUAL_ELEMENT_LABELS: Record<SmartLayoutVisualElement, string> = {
  speaker: 'Falante',
  screenshare: 'Tela compartilhada',
  gameplay: 'Gameplay',
  presentation: 'Apresentação',
  object_hand: 'Objeto/Mãos',
  wide_text: 'Texto largo',
};

export function SmartLayoutPanel({
  smartLayout,
  setSmartLayout,
  clipDuration,
  currentRelTime,
  selectingCamera,
  onToggleSelectCamera,
  detecting,
  onAnalyzeAndGenerate,
  dynamicElementSlots,
  dynamicPhaseLabel,
  dynamicSpeechFallback,
}: SmartLayoutPanelProps) {
  const [regionTab, setRegionTab] = useState<
    'webcam' | 'person1' | 'person2' | 'person3' | 'person4' | 'content'
  >('webcam');
  const [expandedIntervalIdx, setExpandedIntervalIdx] = useState<number | null>(null);

  const enabled = smartLayout.enabled !== false;
  const preset = smartLayout.preset ?? 'auto';
  const isGamingPreset = preset === 'webcam_gameplay' || preset === 'smart_gaming_switch';
  const ratioValue = isGamingPreset
    ? smartLayout.webcamRatio ?? 0.4
    : smartLayout.speakerTopRatio ?? 0.45;
  const transitionDur = smartLayout.transitionDurationSec ?? 0.35;
  const minDwell = smartLayout.minDwellSec ?? 2.0;
  const hysteresis = smartLayout.hysteresisMargin ?? 0.14;
  const primaryFocus = smartLayout.primaryFocus ?? 'auto';

  const activeOverride: Partial<SmartLayoutRegionAdjustment> =
    smartLayout.manualOverrides?.[regionTab] ?? {};

  const updateOverride = (
    target: 'webcam' | 'person1' | 'person2' | 'person3' | 'person4' | 'content',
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
      auto: smartLayout.facecamDetected
        ? smartLayout.analysisSummary?.textOrWideContentDetected
          ? 'speaker_content'
          : 'webcam_gameplay'
        : 'single_speaker',
      single_speaker: 'single_speaker',
      fit: 'fit',
      two_speakers: 'two_speakers',
      three_speakers: 'three_speakers',
      four_speakers: 'four_speakers',
      speaker_content: 'speaker_content',
      two_speakers_content: 'two_speakers_content',
      webcam_gameplay: 'webcam_gameplay',
      smart_gaming_switch: 'webcam_gameplay',
    };

    const nextMode = modeMap[nextPreset];
    const nextSpeakerTop =
      nextPreset === 'two_speakers' ? 0.5 : nextPreset === 'three_speakers' ? 0.44 : 0.42;

    setSmartLayout((prev) => ({
      ...prev,
      enabled: true,
      preset: nextPreset,
      speakerTopRatio: prev.speakerTopRatio ?? nextSpeakerTop,
      intervals:
        nextPreset === 'auto' || nextPreset === 'smart_gaming_switch'
          ? prev.intervals
          : prev.intervals.map((iv) => (iv.locked ? iv : { ...iv, mode: nextMode })),
    }));
  };

  const updateIntervalAt = (
    index: number,
    updater: (item: SmartLayoutInterval) => SmartLayoutInterval
  ) => {
    setSmartLayout((prev) => ({
      ...prev,
      autoDetected: false,
      intervals: prev.intervals.map((item, i) => (i === index ? updater(item) : item)),
    }));
  };

  const handleConvertToFit = (index: number) => {
    updateIntervalAt(index, (item) => ({
      ...item,
      mode: 'fit',
      sceneClass: 'H_presentation_text',
      fitsVerticalSafe: false,
      locked: true,
      focus: { x: 0.5, y: 0.5, width: 1, height: 1 },
      regions: {
        ...item.regions,
        topRegion: { y: 0, height: 1 },
        bottomRegion: { y: 1, height: 0 },
        splitRatioTop: 1,
      },
      reason: 'Ajustado manualmente para Fit 16:9 sem corte lateral',
    }));
  };

  const handleFixDuplicateSplit = (index: number) => {
    updateIntervalAt(index, (item) => {
      const targetMode: SmartLayoutIntervalMode =
        item.mode === 'two_speakers_content' ? 'speaker_content' : 'single_speaker';
      const topRatio = targetMode === 'speaker_content' ? 0.35 : 1;
      const p1 = item.regions?.person1;
      return {
        ...item,
        mode: targetMode,
        sceneClass: targetMode === 'speaker_content' ? 'E_speaker_screenshare' : 'A_solo_speaker',
        visibleFaceCount: 1,
        locked: true,
        regions: {
          ...item.regions,
          topRegion: { y: 0, height: topRatio },
          bottomRegion: { y: topRatio, height: Number((1 - topRatio).toFixed(3)) },
          splitRatioTop: topRatio,
          person1: p1,
          person2: undefined,
          person3: undefined,
          person4: undefined,
        },
        reason: 'Duplicação corrigida — foco único no falante ativo',
      };
    });
  };

  const handleIntervalRatioChange = (index: number, topRatio: number) => {
    updateIntervalAt(index, (item) => ({
      ...item,
      locked: true,
      regions: {
        ...item.regions,
        topRegion: { y: 0, height: topRatio },
        bottomRegion: { y: topRatio, height: Number((1 - topRatio).toFixed(3)) },
        splitRatioTop: topRatio,
      },
    }));
  };

  const handleToggleParticipant = (index: number, participantId: string) => {
    updateIntervalAt(index, (item) => {
      const participants = item.detectedParticipants ?? [];
      if (participants.length === 0) return item;
      const baseIncluded =
        item.includedParticipantIds && item.includedParticipantIds.length > 0
          ? item.includedParticipantIds
          : participants.map((p) => p.id);
      const exists = baseIncluded.includes(participantId);
      let nextIds = exists
        ? baseIncluded.filter((id) => id !== participantId)
        : [...baseIncluded, participantId];
      if (nextIds.length === 0) {
        nextIds = [participantId];
      }

      const roisPool = [
        item.regions?.person1,
        item.regions?.person2,
        item.regions?.person3,
        item.regions?.person4,
      ];
      const selectedRois = participants
        .map((p, idx) => ({ p, roi: roisPool[idx] }))
        .filter((entry) => nextIds.includes(entry.p.id) && entry.roi)
        .map((entry) => entry.roi!);

      const count = selectedRois.length || nextIds.length;
      const hasScreen =
        item.mode === 'speaker_content' ||
        item.mode === 'two_speakers_content' ||
        Boolean(item.visualElements?.includes('screenshare'));

      const adaptedMode: SmartLayoutIntervalMode =
        item.mode === 'fit'
          ? 'fit'
          : count >= 4
            ? 'four_speakers'
            : count === 3
              ? 'three_speakers'
              : count === 2
                ? hasScreen
                  ? 'two_speakers_content'
                  : 'two_speakers'
                : hasScreen
                  ? 'speaker_content'
                  : 'single_speaker';

      const topRatio =
        adaptedMode === 'single_speaker' || adaptedMode === 'fit'
          ? 1
          : adaptedMode === 'speaker_content' || adaptedMode === 'two_speakers_content'
            ? 0.35
            : adaptedMode === 'three_speakers'
              ? 0.44
              : 0.5;

      return {
        ...item,
        mode: adaptedMode,
        decisionStatus: 'modified',
        locked: true,
        includedParticipantIds: nextIds,
        regions: {
          ...item.regions,
          topRegion: { y: 0, height: topRatio },
          bottomRegion: { y: topRatio, height: Number((1 - topRatio).toFixed(3)) },
          splitRatioTop: topRatio,
          person1: selectedRois[0] ?? item.regions?.person1,
          person2: selectedRois[1],
          person3: selectedRois[2],
          person4: selectedRois[3],
        },
        reason: `Participantes selecionados manualmente (${nextIds.length})`,
      };
    });
  };

  const handleAcceptSuggestion = (index: number) => {
    updateIntervalAt(index, (item) => ({
      ...item,
      decisionStatus: 'accepted',
      locked: true,
    }));
  };

  const toggleIntervalLock = (index: number) => {
    updateIntervalAt(index, (item) => ({
      ...item,
      locked: !item.locked,
    }));
  };

  return (
    <div className="mt-3 space-y-3 rounded-lg border border-zinc-800 bg-[#09090B] p-3">
      {/* Header + Master Toggle */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-xs font-medium text-zinc-100">AI Dynamic Layout</p>
          <p className="text-[11px] text-zinc-500">
            Entendimento de cena (A–H), validação e foco dinâmico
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
            enabled ? 'border-indigo-500 bg-indigo-600' : 'border-zinc-700 bg-zinc-800'
          }`}
        >
          <span
            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
              enabled ? 'translate-x-4' : 'translate-x-0.5'
            }`}
          />
        </button>
      </div>

      {/* Clean unboxed metadata line (no static pills) */}
      {smartLayout.analysisSummary && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-y border-zinc-800/80 py-2 text-[11px] text-zinc-400">
          <Users className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
          <span className="tabular-nums">{smartLayout.analysisSummary.faceCount} rosto(s)</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{smartLayout.analysisSummary.speakerCount} falante(s)</span>
          {smartLayout.analysisSummary.hasWebcam && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-emerald-400">Webcam ativa</span>
            </>
          )}
          {smartLayout.analysisSummary.textOrWideContentDetected && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-sky-400">Texto / quadro largo</span>
            </>
          )}
          {smartLayout.analysisSummary.objectDemoDetected && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-amber-300">Objeto em cena</span>
            </>
          )}
          {smartLayout.analysisSummary.geminiVisionUsed && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-indigo-300">Visão IA multimodal</span>
            </>
          )}
          {(smartLayout.analysisSummary.duplicateIdentitySuppressedCount ?? 0) > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-amber-300 tabular-nums">
                {smartLayout.analysisSummary.duplicateIdentitySuppressedCount} duplicação(ões) evitada(s)
              </span>
            </>
          )}
          {(smartLayout.analysisSummary.validationRepairsCount ?? 0) > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-emerald-300 tabular-nums">
                {smartLayout.analysisSummary.validationRepairsCount} correção(ões) seguras
              </span>
            </>
          )}
        </div>
      )}

      {/* Mode Selector */}
      <div className="space-y-1.5">
        <label className="block text-[11px] font-medium text-zinc-300">Modo de Composição</label>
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
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-600/20 px-3 py-2 text-xs font-medium text-indigo-200 transition-colors hover:bg-indigo-600/30 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          {detecting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          {detecting
            ? 'Analisando cena, falantes e texto...'
            : smartLayout.autoDetected
              ? 'Reanalisar com IA'
              : 'Analisar e gerar composição'}
        </button>

        <button
          type="button"
          onClick={onToggleSelectCamera}
          className={`inline-flex w-full items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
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
                  sceneClass: 'F_gameplay_facecam',
                  confidence: 0.9,
                  focus: prev.intervals[0]?.focus ?? {
                    x: 0.5,
                    y: 0.5,
                    width: 0.62,
                    height: 0.88,
                  },
                  reason: 'Webcam 100% topo + gameplay base',
                },
              ],
            }));
          }}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-700/60 bg-emerald-950/30 px-3 py-1.5 text-[11px] font-medium text-emerald-200 transition-colors hover:bg-emerald-900/40 whitespace-nowrap shrink-0"
        >
          <Video className="h-3.5 w-3.5" />
          Webcam + Gameplay no corte inteiro ({Math.round((smartLayout.webcamRatio ?? 0.4) * 100)}%/{Math.round((1 - (smartLayout.webcamRatio ?? 0.4)) * 100)}%)
        </button>
      </div>

      {/* Proportions & Primary Focus */}
      <div className="space-y-2.5 border-t border-zinc-800/80 pt-2.5">
        <label className="block text-[11px] text-zinc-300">
          <span className="mb-1 flex items-center justify-between">
            <span>
              {isGamingPreset ? 'Proporção Webcam / Gameplay' : 'Altura da Região Superior'}
            </span>
            <span className="font-mono tabular-nums text-indigo-300">
              {Math.round(ratioValue * 100)}% / {Math.round((1 - ratioValue) * 100)}%
            </span>
          </span>
          <input
            type="range"
            min={0.2}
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
                className={`rounded border py-1 text-[10px] font-medium transition-colors whitespace-nowrap shrink-0 ${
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

      {/* Dynamic Layout Animation Controls */}
      <DynamicLayoutAnimationPanel
        value={smartLayout.dynamicAnimation}
        onChange={(nextDyn) =>
          setSmartLayout((prev) => ({
            ...prev,
            dynamicAnimation: nextDyn,
          }))
        }
        elementSlots={
          dynamicElementSlots && dynamicElementSlots.length > 0
            ? dynamicElementSlots
            : [
                { id: 'webcam', label: 'Criador / Câmera' },
                { id: 'content', label: 'Conteúdo Principal' },
              ]
        }
        activePhaseLabel={dynamicPhaseLabel}
        usedSpeechFallback={dynamicSpeechFallback}
      />

      {/* AI Layout Decisions Console (Inspection + 1-click Repair) */}
      <div className="space-y-2 border-t border-zinc-800/80 pt-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-semibold text-zinc-200">AI Layout Decisions</p>
          <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
            {smartLayout.intervals.length} bloco(s)
          </span>
        </div>

        {detecting ? (
          <div className="space-y-1.5" aria-busy="true">
            {[0, 1].map((sk) => (
              <div
                key={sk}
                className="h-16 animate-pulse rounded-md border border-zinc-800 bg-zinc-950/80"
              />
            ))}
          </div>
        ) : smartLayout.intervals.length === 0 ? (
          <div className="rounded-md border border-zinc-800 bg-zinc-950 p-3 text-center">
            <p className="text-[11px] text-zinc-400">
              Nenhuma decisão gerada ainda para este corte.
            </p>
            <button
              type="button"
              onClick={() => onAnalyzeAndGenerate()}
              className="mt-2 inline-flex items-center gap-1 rounded border border-indigo-500/40 bg-indigo-600/20 px-2.5 py-1 text-[11px] font-medium text-indigo-200 hover:bg-indigo-600/30 whitespace-nowrap shrink-0"
            >
              Analisar cena agora
            </button>
          </div>
        ) : (
          <div className="max-h-64 space-y-2 overflow-y-auto pr-0.5">
            {smartLayout.intervals.map((interval, index) => {
              const isActive =
                currentRelTime >= interval.start && currentRelTime < interval.end;
              const normalizedMode =
                interval.mode === 'stacked' ? 'webcam_gameplay' : interval.mode;
              const isMultiSpeakerMode =
                normalizedMode === 'two_speakers' ||
                normalizedMode === 'three_speakers' ||
                normalizedMode === 'four_speakers' ||
                normalizedMode === 'two_speakers_content';
              const supportsRatioPreset =
                normalizedMode === 'speaker_content' ||
                normalizedMode === 'two_speakers_content' ||
                normalizedMode === 'webcam_gameplay' ||
                normalizedMode === 'three_speakers' ||
                normalizedMode === 'two_speakers';
              const currentSplitPct = Math.round(
                (interval.regions?.splitRatioTop ?? 0.5) * 100
              );

              return (
                <div
                  key={`${interval.start}-${index}`}
                  className={`space-y-1.5 rounded-md border p-2 text-[10px] transition-colors ${
                    isActive
                      ? 'border-indigo-500/80 bg-[#131422]'
                      : 'border-zinc-800 bg-zinc-950'
                  }`}
                >
                  {/* Timecode + Mode Selector + Lock */}
                  <div className="flex items-center gap-1.5">
                    <span className="w-[74px] shrink-0 font-mono text-[10px] text-zinc-300 tabular-nums">
                      {formatTimecode(interval.start)}–{formatTimecode(interval.end)}
                    </span>
                    <select
                      value={normalizedMode}
                      onChange={(event) =>
                        updateIntervalAt(index, (item) => ({
                          ...item,
                          mode: event.target.value as SmartLayoutIntervalMode,
                          locked: true,
                        }))
                      }
                      className="min-w-0 flex-1 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-1 text-[10px] text-zinc-100 focus:border-indigo-500 focus:outline-none"
                    >
                      {INTERVAL_MODE_LABELS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => toggleIntervalLock(index)}
                      title={
                        interval.locked
                          ? 'Intervalo travado (preservado ao trocar preset)'
                          : 'Travar este intervalo'
                      }
                      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border transition-colors ${
                        interval.locked
                          ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                          : 'border-zinc-800 bg-zinc-900 text-zinc-500 hover:text-zinc-200'
                      }`}
                    >
                      {interval.locked ? (
                        <Lock className="h-3 w-3" />
                      ) : (
                        <Unlock className="h-3 w-3" />
                      )}
                    </button>
                  </div>

                  {/* Unboxed Typographic Metadata Row */}
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-zinc-400">
                    <span className="font-medium text-zinc-300">
                      {interval.sceneClass
                        ? SCENE_CLASS_LABELS[interval.sceneClass]
                        : getShortModeLabel(normalizedMode)}
                    </span>
                    {typeof interval.visibleFaceCount === 'number' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          {interval.visibleFaceCount} rosto(s)
                        </span>
                      </>
                    )}
                    {typeof interval.confidence === 'number' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-zinc-300">
                          {Math.round(interval.confidence * 100)}% conf.
                        </span>
                      </>
                    )}
                    {supportsRatioPreset && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-indigo-300">
                          {currentSplitPct}%/{100 - currentSplitPct}%
                        </span>
                      </>
                    )}
                    {interval.contentFitContain && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-sky-300">Tela Fit</span>
                      </>
                    )}
                  </div>

                  {/* Decision Reason & Auto-Validation Repair Notice */}
                  {interval.reason && (
                    <p className="text-[10px] leading-snug text-zinc-400">{interval.reason}</p>
                  )}
                  {interval.validation?.repairedFromMode && (
                    <p className="text-[10px] text-emerald-400">
                      Validação corrigiu {getShortModeLabel(interval.validation.repairedFromMode)} →{' '}
                      {getShortModeLabel(normalizedMode)}
                    </p>
                  )}

                  {/* Quick 1-Click Actions Row */}
                  <div className="flex flex-wrap items-center gap-1 pt-0.5">
                    <button
                      type="button"
                      onClick={() => handleAcceptSuggestion(index)}
                      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                        interval.decisionStatus === 'accepted'
                          ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                          : 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-emerald-500/60 hover:text-emerald-200'
                      }`}
                    >
                      <Check className="h-2.5 w-2.5" />
                      {interval.decisionStatus === 'accepted' ? 'Aceito' : 'Aceitar'}
                    </button>

                    {normalizedMode !== 'fit' && (
                      <button
                        type="button"
                        onClick={() => handleConvertToFit(index)}
                        className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[10px] font-medium text-zinc-200 hover:border-sky-500/60 hover:text-sky-200 whitespace-nowrap shrink-0"
                      >
                        <Maximize2 className="h-2.5 w-2.5" />
                        Fit 16:9
                      </button>
                    )}

                    {(normalizedMode === 'speaker_content' ||
                      normalizedMode === 'two_speakers_content' ||
                      normalizedMode === 'webcam_gameplay') && (
                      <button
                        type="button"
                        onClick={() =>
                          updateIntervalAt(index, (item) => ({
                            ...item,
                            contentFitContain: !item.contentFitContain,
                            locked: true,
                          }))
                        }
                        title="Alterna entre exibir a tela inteira (Fit) ou preencher na parte inferior"
                        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                          interval.contentFitContain
                            ? 'border-sky-500/60 bg-sky-500/15 text-sky-200'
                            : 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-sky-500/60 hover:text-sky-200'
                        }`}
                      >
                        {interval.contentFitContain ? 'Tela Fit 16:9' : 'Tela Preencher'}
                      </button>
                    )}

                    {isMultiSpeakerMode && (
                      <button
                        type="button"
                        onClick={() => handleFixDuplicateSplit(index)}
                        className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[10px] font-medium text-zinc-200 hover:border-amber-500/60 hover:text-amber-200 whitespace-nowrap shrink-0"
                      >
                        Corrigir duplicação
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={detecting}
                      onClick={() =>
                        onAnalyzeAndGenerate({
                          segmentRange: { start: interval.start, end: interval.end },
                        })
                      }
                      title="Reanalisar apenas este trecho com IA"
                      className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[10px] font-medium text-zinc-200 hover:border-indigo-500/60 hover:text-indigo-200 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className="h-2.5 w-2.5" />
                      Reanalisar
                    </button>

                    {supportsRatioPreset &&
                      QUICK_RATIO_PRESETS.map((presetBtn) => {
                        const activeBtn =
                          Math.abs((interval.regions?.splitRatioTop ?? 0.5) - presetBtn.topRatio) <
                          0.03;
                        return (
                          <button
                            key={presetBtn.label}
                            type="button"
                            onClick={() => handleIntervalRatioChange(index, presetBtn.topRatio)}
                            className={`rounded border px-1.5 py-0.5 font-mono text-[10px] tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                              activeBtn
                                ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                                : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            {presetBtn.label}
                          </button>
                        );
                      })}
                  </div>

                  {/* Participant Visibility Selector + Expandable Score Details */}
                  {(interval.detectedParticipants?.length ?? 0) >= 2 && (
                    <div className="flex flex-wrap items-center gap-1 border-t border-zinc-800/70 pt-1">
                      <span className="text-[9px] text-zinc-500">Participantes:</span>
                      {interval.detectedParticipants!.map((pt) => {
                        const activeIds =
                          interval.includedParticipantIds &&
                          interval.includedParticipantIds.length > 0
                            ? interval.includedParticipantIds
                            : interval.detectedParticipants!.map((x) => x.id);
                        const checked = activeIds.includes(pt.id);
                        return (
                          <button
                            key={pt.id}
                            type="button"
                            onClick={() => handleToggleParticipant(index, pt.id)}
                            className={`rounded border px-1.5 py-0.5 text-[9px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                              checked
                                ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-200'
                                : 'border-zinc-800 bg-zinc-900 text-zinc-500 hover:text-zinc-300'
                            }`}
                          >
                            {pt.label}
                            {pt.isSpeaking ? ' · falando' : ''}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {(interval.scoreBreakdown || (interval.visualElements?.length ?? 0) > 0) && (
                    <div className="pt-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedIntervalIdx((prev) => (prev === index ? null : index))
                        }
                        className="inline-flex items-center gap-1 text-[9px] text-zinc-500 hover:text-zinc-300"
                      >
                        {expandedIntervalIdx === index ? (
                          <ChevronUp className="h-2.5 w-2.5" />
                        ) : (
                          <ChevronDown className="h-2.5 w-2.5" />
                        )}
                        Detalhes da pontuação e cena
                      </button>

                      {expandedIntervalIdx === index && (
                        <div className="mt-1 space-y-1 rounded border border-zinc-800/80 bg-zinc-900/60 p-1.5 text-[9px] text-zinc-400">
                          {interval.visualElements && interval.visualElements.length > 0 && (
                            <p className="text-zinc-300">
                              Elementos:{' '}
                              {interval.visualElements
                                .map((el) => VISUAL_ELEMENT_LABELS[el] ?? el)
                                .join(', ')}
                            </p>
                          )}
                          {interval.scoreBreakdown && (
                            <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 font-mono tabular-nums">
                              <span>
                                Conteúdo (30%): {Math.round(interval.scoreBreakdown.contentPreservation * 100)}
                              </span>
                              <span>
                                Participantes (25%): {Math.round(interval.scoreBreakdown.participantVisibility * 100)}
                              </span>
                              <span>
                                Contexto (20%): {Math.round(interval.scoreBreakdown.sceneContext * 100)}
                              </span>
                              <span>
                                Enquadr. (15%): {Math.round(interval.scoreBreakdown.framingQuality * 100)}
                              </span>
                              <span>
                                Estabil. (10%): {Math.round(interval.scoreBreakdown.visualStability * 100)}
                              </span>
                              <span className="text-indigo-300">
                                Total: {Math.round(interval.scoreBreakdown.total * 100)}%
                              </span>
                            </div>
                          )}
                          {interval.validation?.issues && interval.validation.issues.length > 0 && (
                            <p className="text-amber-300">
                              Validação: {interval.validation.issues.join(' · ')}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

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
              locked: true,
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

        <div className="grid grid-cols-3 gap-1">
          {(
            [
              ['webcam', 'Webcam'],
              ['person1', 'Pessoa 1'],
              ['person2', 'Pessoa 2'],
              ['person3', 'Pessoa 3'],
              ['person4', 'Pessoa 4'],
              ['content', 'Conteúdo'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setRegionTab(id)}
              className={`rounded border py-1 text-[10px] font-medium transition-colors whitespace-nowrap shrink-0 ${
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
              <span className="font-mono tabular-nums">
                {(activeOverride.zoom ?? 1).toFixed(2)}×
              </span>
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
              <span className="font-mono tabular-nums">
                {Math.round((activeOverride.offsetX ?? 0) * 100)}%
              </span>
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
              <span className="font-mono tabular-nums">
                {Math.round((activeOverride.offsetY ?? 0) * 100)}%
              </span>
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
                    <span className="font-mono tabular-nums">
                      {Math.round(smartLayout.camera[key] * 100)}%
                    </span>
                  </span>
                  <input
                    type="range"
                    min={0.02}
                    max={0.98}
                    step={0.01}
                    value={smartLayout.camera[key]}
                    onChange={(event) => {
                      const nextVal = Number(event.target.value);
                      setSmartLayout((prev) => {
                        const nextCam = { ...prev.camera, [key]: nextVal };
                        return {
                          ...prev,
                          autoDetected: false,
                          facecamDetected: true,
                          camera: nextCam,
                          intervals: prev.intervals.map((iv) =>
                            iv.mode === 'webcam_gameplay' || iv.mode === 'camera_full'
                              ? {
                                  ...iv,
                                  regions: iv.regions
                                    ? { ...iv.regions, person1: { ...nextCam } }
                                    : undefined,
                                }
                              : iv
                          ),
                        };
                      });
                    }}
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
              min={1.2}
              max={6.0}
              step={0.2}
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
    </div>
  );
}
