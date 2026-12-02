import React, { useState } from 'react';
import { Check, HardDrive, Save } from 'lucide-react';
import { api } from '../../lib/api';
import {
  SUBTITLE_PRESETS,
  type AppSettings,
  type AspectRatio,
  type FramingMode,
  type SubtitlePresetId,
} from '../../types/studio';

interface SettingsViewProps {
  settings: AppSettings;
  onUpdated: (settings: AppSettings) => void;
}

export function SettingsView({ settings, onUpdated }: SettingsViewProps) {
  const [defaultLanguage, setDefaultLanguage] = useState(
    settings.defaultLanguage
  );
  const [defaultAspectRatio, setDefaultAspectRatio] = useState<AspectRatio>(
    settings.defaultAspectRatio
  );
  const [defaultFramingMode, setDefaultFramingMode] = useState<FramingMode>(
    settings.defaultFramingMode
  );
  const [presetId, setPresetId] = useState<SubtitlePresetId>(
    settings.defaultSubtitleStyle.presetId
  );
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaved(false);
    try {
      const preset =
        SUBTITLE_PRESETS.find((p) => p.id === presetId) ?? SUBTITLE_PRESETS[0];
      const { settings: updated } = await api.settings.update({
        defaultLanguage,
        defaultAspectRatio,
        defaultFramingMode,
        defaultSubtitleStyle: preset.style,
      });
      onUpdated(updated);
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-6 py-8 space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-100">
          Configurações
        </h1>
        <p className="mt-1 text-sm text-zinc-400">
          Padrões aplicados automaticamente a novos projetos e cortes gerados.
        </p>
      </div>

      <form
        onSubmit={handleSave}
        className="rounded-xl border border-zinc-800 bg-[#111114] p-6 space-y-6"
      >
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-1.5">
              Idioma padrão
            </label>
            <select
              value={defaultLanguage}
              onChange={(e) => setDefaultLanguage(e.target.value)}
              className="w-full rounded-lg border border-zinc-800 bg-[#09090B] px-3.5 py-2.5 text-sm text-zinc-100 focus:border-indigo-500 focus:outline-none"
            >
              <option value="pt-BR">Português (Brasil)</option>
              <option value="en-US">Inglês</option>
              <option value="es-ES">Espanhol</option>
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-1.5">
              Proporção padrão
            </label>
            <select
              value={defaultAspectRatio}
              onChange={(e) =>
                setDefaultAspectRatio(e.target.value as AspectRatio)
              }
              className="w-full rounded-lg border border-zinc-800 bg-[#09090B] px-3.5 py-2.5 text-sm text-zinc-100 focus:border-indigo-500 focus:outline-none"
            >
              <option value="9:16">9:16 Vertical (Shorts / Reels / TikTok)</option>
              <option value="4:5">4:5 Retrato (Feed Instagram / LinkedIn)</option>
              <option value="1:1">1:1 Quadrado</option>
              <option value="16:9">16:9 Horizontal</option>
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-1.5">
              Enquadramento padrão
            </label>
            <select
              value={defaultFramingMode}
              onChange={(e) =>
                setDefaultFramingMode(e.target.value as FramingMode)
              }
              className="w-full rounded-lg border border-zinc-800 bg-[#09090B] px-3.5 py-2.5 text-sm text-zinc-100 focus:border-indigo-500 focus:outline-none"
            >
              <option value="center">Centralizado</option>
              <option value="manual">Posição Manual</option>
              <option value="split_screen">Foco inteligente por fala (1+ pessoas)</option>
              <option value="smart_layout">Smart Layout (webcam + conteúdo)</option>
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-1.5">
              Estilo de legenda padrão
            </label>
            <select
              value={presetId}
              onChange={(e) => setPresetId(e.target.value as SubtitlePresetId)}
              className="w-full rounded-lg border border-zinc-800 bg-[#09090B] px-3.5 py-2.5 text-sm text-zinc-100 focus:border-indigo-500 focus:outline-none"
            >
              {SUBTITLE_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="border-t border-zinc-800 pt-5">
          <div className="flex items-start gap-3 rounded-lg border border-zinc-800 bg-[#09090B] p-4">
            <HardDrive className="mt-0.5 h-4 w-4 text-zinc-400 shrink-0" />
            <div className="text-xs text-zinc-400 space-y-1">
              <p className="font-medium text-zinc-200">
                Armazenamento local ativo
              </p>
              <p className="font-mono text-zinc-400">
                Driver: {settings.storageDriver} · Diretório: {settings.storagePath}
              </p>
              <p>
                Vídeos originais, transcrições, legendas ASS e cortes renderizados ficam salvos localmente sem perda de qualidade nas edições.
              </p>
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            {saved ? (
              <>
                <Check className="h-4 w-4" />
                Configurações Salvas
              </>
            ) : (
              <>
                <Save className="h-4 w-4" />
                {saving ? 'Salvando...' : 'Salvar Padrões'}
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
