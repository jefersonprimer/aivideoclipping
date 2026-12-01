import React, { useMemo, useState } from 'react';
import {
  Check,
  Loader2,
  Mic,
  Play,
  Pause,
  Redo2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Trash2,
  Undo2,
  Users,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import type {
  DubbedDialogueSegment,
  DubbedSpeakerProfile,
  VoiceDubbingConfig,
  VoiceDubbingProfileId,
  VoiceDubbingTranslationStyle,
} from '../../types/studio';
import type {
  LocalizationLanguageOption,
  LocalizationProviderOption,
  LocalizationVoiceProfileOption,
} from '../../lib/api';
import { formatTimecode } from '../../lib/api';

interface VoiceDubbingPanelProps {
  value: VoiceDubbingConfig;
  hasAudio: boolean;
  processing: boolean;
  progressPct: number;
  progressMessage: string;
  abMode: 'dubbed' | 'original';
  isPlaying: boolean;
  clipStartTime: number;
  languages: LocalizationLanguageOption[];
  voiceProfiles: LocalizationVoiceProfileOption[];
  voiceProviders: LocalizationProviderOption[];
  onChange: (next: VoiceDubbingConfig) => void;
  onGenerate: (opts?: { forceRegenerate?: boolean }) => void;
  onCancel: () => void;
  onAction: (payload: {
    action:
      | 'apply_draft'
      | 'discard_draft'
      | 'remove_dubbing'
      | 'update_segment'
      | 'update_speaker'
      | 'grant_consent'
      | 'update_settings'
      | 'remix'
      | 'undo'
      | 'redo';
    segmentId?: string;
    segmentPatch?: Partial<Pick<DubbedDialogueSegment, 'translatedText' | 'speakerId'>>;
    speakerId?: string;
    speakerPatch?: Partial<DubbedSpeakerProfile>;
    consentGranted?: boolean;
    consentAttestation?: string;
    settings?: Partial<VoiceDubbingConfig>;
  }) => void;
  onRegenerateSegment: (payload: {
    segmentId: string;
    customTranslatedText?: string;
    retranslate?: boolean;
  }) => void;
  onChangeAbMode: (mode: 'dubbed' | 'original') => void;
  onTogglePreviewPlay: () => void;
  onSeekTo: (absTimeSec: number) => void;
}

const VOICE_STYLE_OPTIONS: Array<{
  id: VoiceDubbingTranslationStyle;
  label: string;
}> = [
  { id: 'natural', label: 'Natural' },
  { id: 'conversational', label: 'Conversational' },
  { id: 'professional', label: 'Professional' },
];

export const VoiceDubbingPanel: React.FC<VoiceDubbingPanelProps> = ({
  value,
  hasAudio,
  processing,
  progressPct,
  progressMessage,
  abMode,
  isPlaying,
  clipStartTime,
  languages,
  voiceProfiles,
  voiceProviders,
  onChange,
  onGenerate,
  onCancel,
  onAction,
  onRegenerateSegment,
  onChangeAbMode,
  onTogglePreviewPlay,
  onSeekTo,
}) => {
  const [customTargetCode, setCustomTargetCode] = useState('');
  const [showCustomLang, setShowCustomLang] = useState(false);
  const [regeneratingSegId, setRegeneratingSegId] = useState<string | null>(null);
  const [draftEdits, setDraftEdits] = useState<Record<string, string>>({});

  const activeSegments = useMemo(() => {
    if (value.hasPendingDraft && Array.isArray(value.draftSegments)) {
      return value.draftSegments;
    }
    return value.segments ?? [];
  }, [value.hasPendingDraft, value.draftSegments, value.segments]);

  const hasDubbedPreview = Boolean(value.previewAudioRelPath && activeSegments.length > 0);
  const cloningBlockedByConsent = value.voiceCloning && !value.ownerConsentGranted;
  const pct = Math.max(0, Math.min(100, Math.round(progressPct)));

  const handleToggleConsent = (checked: boolean) => {
    const nextConfig: VoiceDubbingConfig = {
      ...value,
      ownerConsentGranted: checked,
      ownerConsentGrantedAt: checked ? new Date().toISOString() : undefined,
    };
    onChange(nextConfig);
    onAction({
      action: 'grant_consent',
      consentGranted: checked,
      consentAttestation: value.ownerConsentAttestation,
    });
  };

  const handleApplyCustomLang = () => {
    const cleaned = customTargetCode.trim();
    if (!/^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})?$/.test(cleaned)) return;
    onChange({ ...value, targetLanguage: cleaned });
    setShowCustomLang(false);
    setCustomTargetCode('');
  };

  const isKnownTarget = languages.some(
    (l) => l.code.toLowerCase() === value.targetLanguage.toLowerCase()
  );

  return (
    <div className="space-y-4 text-xs">
      {/* Header & Master Toggle */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md border ${
                value.enabled && hasAudio
                  ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-300'
                  : 'border-zinc-800 bg-zinc-900 text-zinc-400'
              }`}
            >
              <Mic className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-zinc-100 truncate">Voice Dubbing</p>
              <p className="text-[11px] text-zinc-400 truncate">
                Dublagem multilíngue com clonagem autorizada e mixagem
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={!hasAudio || processing}
            onClick={() => {
              const nextEnabled = !value.enabled;
              onChange({ ...value, enabled: nextEnabled });
              if (activeSegments.length > 0) {
                onAction({
                  action: 'update_settings',
                  settings: { enabled: nextEnabled },
                });
              }
            }}
            aria-label="Ativar Voice Dubbing"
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
            Este vídeo não possui faixa de áudio para dublagem.
          </p>
        )}

        {value.resolvedProvider && (
          <div className="flex items-center justify-between text-[11px] text-zinc-400 pt-1 border-t border-zinc-800/70">
            <span>Provedor ativo: {value.resolvedProvider}</span>
            {value.detectedLanguage && (
              <span className="font-mono tabular-nums text-zinc-300">
                Detectado: {value.detectedLanguage}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Languages */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-3">
        <div className="grid grid-cols-2 gap-2.5">
          <label className="space-y-1">
            <span className="block text-[11px] font-medium text-zinc-400">
              Original Language
            </span>
            <select
              value={value.originalLanguage}
              disabled={processing}
              onChange={(e) =>
                onChange({ ...value, originalLanguage: e.target.value })
              }
              className="w-full rounded-md border border-zinc-800 bg-[#141416] px-2 py-1.5 text-xs text-zinc-100 focus:border-indigo-500 focus:outline-none"
            >
              <option value="auto">Detecção Automática</option>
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

        {/* Translation Style */}
        <div className="space-y-1.5">
          <span className="block text-[11px] font-medium text-zinc-400">
            Translation Style
          </span>
          <div className="grid grid-cols-3 gap-1 rounded-md border border-zinc-800 bg-[#141416] p-1">
            {VOICE_STYLE_OPTIONS.map((style) => (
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
      </div>

      {/* Voice Profile & Authorized Voice Cloning */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <span className="block font-medium text-zinc-200">Voice Cloning</span>
            <span className="block text-[11px] text-zinc-400">
              Utilizar voz original autorizada do criador
            </span>
          </div>
          <input
            type="checkbox"
            checked={value.voiceCloning}
            disabled={processing}
            onChange={(e) => {
              const cloning = e.target.checked;
              onChange({
                ...value,
                voiceCloning: cloning,
                voiceProfile: cloning
                  ? 'cloned_authorized'
                  : value.voiceProfile === 'cloned_authorized'
                    ? 'creator_studio'
                    : value.voiceProfile,
              });
            }}
            className="h-4 w-4 accent-indigo-500"
          />
        </div>

        {/* Mandatory Explicit Owner Consent */}
        <div
          className={`rounded-md border p-2.5 space-y-2 ${
            value.ownerConsentGranted
              ? 'border-emerald-500/35 bg-emerald-500/5'
              : value.voiceCloning
                ? 'border-amber-500/40 bg-amber-500/10'
                : 'border-zinc-800 bg-[#141416]'
          }`}
        >
          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={value.ownerConsentGranted}
              disabled={processing}
              onChange={(e) => handleToggleConsent(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-500"
            />
            <span className="text-[11px] leading-relaxed text-zinc-200">
              <span className="inline-flex items-center gap-1 font-semibold mr-1">
                {value.ownerConsentGranted ? (
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
                )}
                Autorização obrigatória:
              </span>
              Confirmo que sou o proprietário da voz ou tenho consentimento explícito para reproduzi-la neste vídeo.
            </span>
          </label>
          <input
            type="text"
            value={value.ownerConsentAttestation ?? ''}
            onChange={(e) =>
              onChange({ ...value, ownerConsentAttestation: e.target.value })
            }
            placeholder="Registro de autorização do locutor..."
            className="w-full rounded border border-zinc-800 bg-[#09090B] px-2 py-1 text-[11px] text-zinc-300 focus:border-indigo-500 focus:outline-none"
          />
          {cloningBlockedByConsent && (
            <p className="text-[11px] text-amber-200">
              Marque a autorização acima para habilitar Voice Cloning, ou desative Voice Cloning para usar um perfil de estúdio.
            </p>
          )}
        </div>

        <label className="block space-y-1">
          <span className="block text-[11px] font-medium text-zinc-400">
            Voice Profile
          </span>
          <select
            value={value.voiceProfile}
            disabled={processing}
            onChange={(e) => {
              const nextProfile = e.target.value as VoiceDubbingProfileId;
              onChange({
                ...value,
                voiceProfile: nextProfile,
                voiceCloning:
                  nextProfile === 'cloned_authorized' ? true : value.voiceCloning,
              });
            }}
            className="w-full rounded-md border border-zinc-800 bg-[#141416] px-2.5 py-1.5 text-xs text-zinc-100 focus:border-indigo-500 focus:outline-none"
          >
            {voiceProfiles.map((prof) => (
              <option key={prof.id} value={prof.id}>
                {prof.label}
              </option>
            ))}
          </select>
        </label>

        {voiceProviders.length > 0 && (
          <label className="block space-y-1">
            <span className="block text-[11px] font-medium text-zinc-400">
              Provedor de Síntese Vocal
            </span>
            <select
              value={value.providerId ?? 'auto'}
              disabled={processing}
              onChange={(e) =>
                onChange({ ...value, providerId: e.target.value })
              }
              className="w-full rounded-md border border-zinc-800 bg-[#141416] px-2.5 py-1.5 text-xs text-zinc-100 focus:border-indigo-500 focus:outline-none"
            >
              <option value="auto">Automático (Local XTTS → Piper → FFmpeg)</option>
              {voiceProviders.map((prov) => (
                <option key={prov.id} value={prov.id} disabled={!prov.available}>
                  {prov.label}
                  {prov.available ? '' : ' (Indisponível)'}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {/* Mixing Options */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-2.5">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-300">
          <Sliders className="h-3.5 w-3.5 text-indigo-400" />
          <span>Mixagem &amp; Áudio Ambiente</span>
        </div>

        <label className="flex items-center justify-between gap-2 text-zinc-300">
          <span>Preserve Background Music</span>
          <input
            type="checkbox"
            checked={value.preserveBackgroundMusic}
            disabled={processing}
            onChange={(e) =>
              onChange({ ...value, preserveBackgroundMusic: e.target.checked })
            }
            className="h-4 w-4 accent-indigo-500"
          />
        </label>

        {value.preserveBackgroundMusic && (
          <label className="flex items-center justify-between gap-2 text-zinc-400">
            <span>Auto-ducking durante a fala dublada</span>
            <input
              type="checkbox"
              checked={value.autoDuckMusic}
              disabled={processing}
              onChange={(e) =>
                onChange({ ...value, autoDuckMusic: e.target.checked })
              }
              className="h-4 w-4 accent-indigo-500"
            />
          </label>
        )}

        <label className="flex items-center justify-between gap-2 text-zinc-300">
          <span>Preserve Original Audio</span>
          <input
            type="checkbox"
            checked={value.preserveOriginalAudio}
            disabled={processing}
            onChange={(e) =>
              onChange({ ...value, preserveOriginalAudio: e.target.checked })
            }
            className="h-4 w-4 accent-indigo-500"
          />
        </label>

        {value.preserveOriginalAudio && (
          <label className="block space-y-1 text-[11px] text-zinc-400">
            <span className="flex justify-between">
              <span>Volume do áudio original</span>
              <span className="font-mono tabular-nums text-zinc-200">
                {Math.round((value.originalAudioMixLevel ?? 0.14) * 100)}%
              </span>
            </span>
            <input
              type="range"
              min={0.05}
              max={0.5}
              step={0.01}
              value={value.originalAudioMixLevel ?? 0.14}
              onChange={(e) =>
                onChange({
                  ...value,
                  originalAudioMixLevel: Number(e.target.value),
                })
              }
              className="w-full accent-indigo-500"
            />
          </label>
        )}

        {hasDubbedPreview && (
          <button
            type="button"
            disabled={processing}
            onClick={() =>
              onAction({
                action: 'remix',
                settings: {
                  preserveBackgroundMusic: value.preserveBackgroundMusic,
                  preserveOriginalAudio: value.preserveOriginalAudio,
                  originalAudioMixLevel: value.originalAudioMixLevel,
                  autoDuckMusic: value.autoDuckMusic,
                },
              })
            }
            className="w-full rounded-md border border-zinc-800 bg-[#141416] px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800 transition-colors whitespace-nowrap"
          >
            Atualizar Mixagem sem Redublar
          </button>
        )}
      </div>

      {/* Generate / Regenerate / Cancel / Apply */}
      <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-2.5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!hasAudio || processing || cloningBlockedByConsent}
            onClick={() => onGenerate({ forceRegenerate: false })}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            {processing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Wand2 className="h-3.5 w-3.5" />
            )}
            {processing ? 'Gerando dublagem...' : 'Generate Dubbing'}
          </button>

          {hasDubbedPreview && !processing && (
            <button
              type="button"
              disabled={cloningBlockedByConsent}
              onClick={() => onGenerate({ forceRegenerate: true })}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-[#141416] px-2.5 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40 whitespace-nowrap"
              title="Regenerar dublagem completa"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Regenerate
            </button>
          )}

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
              <span className="truncate">{progressMessage || 'Processando...'}</span>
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

        {/* A/B Preview Comparison */}
        {hasDubbedPreview && (
          <div className="space-y-2 border-t border-zinc-800/80 pt-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-zinc-300 flex items-center gap-1.5">
                <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                Preview: Original vs Dublado
              </span>
              <button
                type="button"
                onClick={onTogglePreviewPlay}
                className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-100 hover:bg-zinc-800 whitespace-nowrap"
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
            </div>

            <div className="grid grid-cols-2 gap-1 rounded-md border border-zinc-800 bg-[#141416] p-1">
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
                onClick={() => onChangeAbMode('dubbed')}
                className={`rounded px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  abMode === 'dubbed'
                    ? 'bg-emerald-600/30 text-emerald-200 border border-emerald-500/40'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Áudio Dublado
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 pt-1">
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
                onClick={() => onAction({ action: 'remove_dubbing' })}
                title="Remover dublagem"
                className="rounded-md border border-zinc-800 p-1.5 text-zinc-400 hover:border-red-900/60 hover:text-red-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Multi-Speaker Profiles */}
      {value.speakers.length > 0 && (
        <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-2.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="inline-flex items-center gap-1.5 font-medium text-zinc-200">
              <Users className="h-3.5 w-3.5 text-indigo-400" />
              Locutores Detectados ({value.speakers.length})
            </span>
            <span className="text-zinc-500">Perfil vocal independente</span>
          </div>

          <div className="space-y-2">
            {value.speakers.map((sp) => (
              <div
                key={sp.speakerId}
                className="rounded-md border border-zinc-800/80 bg-[#141416] p-2.5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-medium text-zinc-100">{sp.displayName}</span>
                  <span className="font-mono tabular-nums text-zinc-400">
                    {sp.segmentCount} falas · {Math.round(sp.estimatedPitchHz)} Hz
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-1.5">
                  <select
                    value={sp.voiceProfileId}
                    onChange={(e) =>
                      onAction({
                        action: 'update_speaker',
                        speakerId: sp.speakerId,
                        speakerPatch: {
                          voiceProfileId: e.target.value as VoiceDubbingProfileId,
                        },
                      })
                    }
                    className="w-full rounded border border-zinc-800 bg-[#09090B] px-2 py-1 text-[11px] text-zinc-200"
                  >
                    {voiceProfiles.map((prof) => (
                      <option key={prof.id} value={prof.id}>
                        {prof.label}
                      </option>
                    ))}
                  </select>
                  <label className="flex items-center justify-between text-[11px] text-zinc-400">
                    <span>Clonar voz deste locutor</span>
                    <input
                      type="checkbox"
                      checked={sp.useVoiceCloning}
                      disabled={!value.ownerConsentGranted}
                      onChange={(e) =>
                        onAction({
                          action: 'update_speaker',
                          speakerId: sp.speakerId,
                          speakerPatch: { useVoiceCloning: e.target.checked },
                        })
                      }
                      className="h-3.5 w-3.5 accent-indigo-500 disabled:opacity-40"
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Dubbed Segments List */}
      {activeSegments.length > 0 && (
        <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-2.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-zinc-200">
              Falas Dubladas ({activeSegments.length})
            </span>
            <span className="text-zinc-500">Clique no tempo para navegar</span>
          </div>

          <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {activeSegments.map((seg) => {
              const editedValue = draftEdits[seg.id] ?? seg.translatedText;
              const isDirty =
                draftEdits[seg.id] !== undefined &&
                draftEdits[seg.id].trim() !== seg.translatedText.trim();
              const isSegLoading = regeneratingSegId === seg.id;

              return (
                <div
                  key={seg.id}
                  className="rounded-md border border-zinc-800/80 bg-[#141416] p-2.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 text-[10px] text-zinc-400">
                    <div className="flex items-center gap-2 min-w-0">
                      <button
                        type="button"
                        onClick={() => onSeekTo(clipStartTime + seg.startSec)}
                        className="font-mono tabular-nums text-indigo-300 hover:underline shrink-0"
                      >
                        {formatTimecode(seg.startSec)}–{formatTimecode(seg.endSec)}
                      </button>
                      <span className="truncate text-zinc-300">{seg.speakerId}</span>
                      {typeof seg.appliedTempo === 'number' && (
                        <span className="font-mono tabular-nums text-zinc-500">
                          · {seg.appliedTempo.toFixed(2)}x
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={isSegLoading}
                      onClick={async () => {
                        setRegeneratingSegId(seg.id);
                        try {
                          await Promise.resolve(
                            onRegenerateSegment({
                              segmentId: seg.id,
                              customTranslatedText: isDirty ? editedValue : undefined,
                              retranslate: !isDirty,
                            })
                          );
                          setDraftEdits((prev) => {
                            const next = { ...prev };
                            delete next[seg.id];
                            return next;
                          });
                        } finally {
                          setRegeneratingSegId(null);
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded border border-zinc-700 px-1.5 py-0.5 text-[10px] text-zinc-200 hover:bg-zinc-800 disabled:opacity-40 whitespace-nowrap"
                      title="Regenerar voz desta fala"
                    >
                      {isSegLoading ? (
                        <Loader2 className="h-2.5 w-2.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-2.5 w-2.5" />
                      )}
                      Regenerar
                    </button>
                  </div>

                  <p className="text-[11px] text-zinc-400 leading-snug">
                    {seg.originalText}
                  </p>

                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={editedValue}
                      onChange={(e) =>
                        setDraftEdits((prev) => ({
                          ...prev,
                          [seg.id]: e.target.value,
                        }))
                      }
                      className="flex-1 rounded border border-zinc-800 bg-[#09090B] px-2 py-1 text-[11px] text-zinc-100 focus:border-indigo-500 focus:outline-none"
                    />
                    {isDirty && (
                      <button
                        type="button"
                        onClick={async () => {
                          setRegeneratingSegId(seg.id);
                          try {
                            await Promise.resolve(
                              onRegenerateSegment({
                                segmentId: seg.id,
                                customTranslatedText: editedValue,
                                retranslate: false,
                              })
                            );
                            setDraftEdits((prev) => {
                              const next = { ...prev };
                              delete next[seg.id];
                              return next;
                            });
                          } finally {
                            setRegeneratingSegId(null);
                          }
                        }}
                        className="rounded bg-indigo-600 px-2 py-1 text-[10px] font-medium text-white hover:bg-indigo-500 whitespace-nowrap"
                      >
                        Aplicar fala
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
