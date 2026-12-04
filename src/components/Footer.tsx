import React from 'react';
import {
  ChevronDown,
  FolderKanban,
  Globe,
  LayoutDashboard,
  Scissors,
  Settings,
} from 'lucide-react';

interface FooterProps {
  defaultLanguage: string;
  onChangeDefaultLanguage: (language: string) => void;
  onGoHome: () => void;
  onGoDashboard: () => void;
  onGoProjects: () => void;
  onGoSettings: () => void;
  onNewProject: () => void;
  onCreateDemo: () => void;
  onScrollToSection: (sectionId: string) => void;
}

const STUDIO_LANGUAGE_OPTIONS = [
  { code: 'pt-BR', label: 'Português (BR)' },
  { code: 'en-US', label: 'English (US)' },
  { code: 'es-ES', label: 'Español' },
  { code: 'fr-FR', label: 'Français' },
  { code: 'de-DE', label: 'Deutsch' },
];

export function Footer({
  defaultLanguage,
  onChangeDefaultLanguage,
  onGoHome,
  onGoDashboard,
  onGoProjects,
  onGoSettings,
  onNewProject,
  onCreateDemo,
  onScrollToSection,
}: FooterProps) {
  const columns = [
    {
      title: 'Plataforma',
      links: [
        { label: 'Início', onClick: onGoHome },
        { label: 'Meu Dashboard', onClick: onGoDashboard },
        { label: 'Meus Projetos', onClick: onGoProjects },
        { label: 'Novo Projeto', onClick: onNewProject },
        { label: 'Configurações', onClick: onGoSettings },
      ],
    },
    {
      title: 'Recursos',
      links: [
        { label: 'Cortes Automáticos', onClick: () => onScrollToSection('recursos') },
        { label: 'Enquadramento 9:16 e 1:1', onClick: () => onScrollToSection('recursos') },
        { label: 'Voice Dubbing com IA', onClick: () => onScrollToSection('localizacao') },
        { label: 'Tradução de Legendas', onClick: () => onScrollToSection('localizacao') },
        { label: 'Testar Vídeo Demo', onClick: onCreateDemo },
      ],
    },
    {
      title: 'Idiomas',
      links: [
        { label: 'Português brasileiro', onClick: () => onScrollToSection('localizacao') },
        { label: 'Inglês e Espanhol', onClick: () => onScrollToSection('localizacao') },
        { label: 'Francês, Alemão e Italiano', onClick: () => onScrollToSection('localizacao') },
        { label: 'Japonês, Coreano e Chinês', onClick: () => onScrollToSection('localizacao') },
        { label: 'Hindi e tags BCP-47', onClick: () => onScrollToSection('localizacao') },
      ],
    },
    {
      title: 'Fluxo de Edição',
      links: [
        { label: 'Envio ou importação via link', onClick: () => onScrollToSection('fluxo') },
        { label: 'Transcrição por locutor', onClick: () => onScrollToSection('fluxo') },
        { label: 'Editor lado a lado', onClick: () => onScrollToSection('localizacao') },
        { label: 'Exportação MP4, SRT e VTT', onClick: () => onScrollToSection('fluxo') },
      ],
    },
    {
      title: 'Armazenamento e Controle',
      links: [
        { label: 'Processamento local FFmpeg', onClick: () => onScrollToSection('recursos') },
        { label: 'Autorização explícita de voz', onClick: () => onScrollToSection('localizacao') },
        { label: 'Provedores intercambiáveis', onClick: onGoSettings },
        { label: 'Preferências padrão', onClick: onGoSettings },
      ],
    },
  ];

  const currentLang = STUDIO_LANGUAGE_OPTIONS.some((o) => o.code === defaultLanguage)
    ? defaultLanguage
    : 'pt-BR';

  return (
    <footer className="bg-[#050507] px-4 pb-10 pt-6 sm:px-12">
      <div className="mx-auto max-w-7xl rounded-2xl border border-white/[0.08] bg-[#161618] px-7 py-12 sm:px-12 sm:py-14">
        {/* 5-Column Directory */}
        <div className="grid grid-cols-2 gap-x-8 gap-y-10 md:grid-cols-3 lg:grid-cols-5">
          {columns.map((column) => (
            <div key={column.title} className="space-y-4">
              <h3 className="font-display text-sm font-semibold text-white">
                {column.title}
              </h3>
              <ul className="space-y-3">
                {column.links.map((item) => (
                  <li key={item.label}>
                    <button
                      type="button"
                      onClick={item.onClick}
                      className="text-left text-sm leading-snug text-zinc-400 hover:text-white transition-colors cursor-pointer"
                    >
                      {item.label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        {/* Brand Note & Studio Default Language Control */}
        <div className="mt-14 flex flex-col items-start justify-between gap-5 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3 text-xs text-zinc-400">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-white text-zinc-950 shrink-0">
              <Scissors className="h-3.5 w-3.5" />
            </span>
            <span className="font-display text-sm font-semibold text-zinc-100">
              AI Video Clipper
            </span>
            <span aria-hidden="true" className="text-zinc-600">
              ·
            </span>
            <span>Processamento local com FFmpeg</span>
          </div>

          <div className="relative inline-flex items-center">
            <Globe className="pointer-events-none absolute left-3.5 h-4 w-4 text-zinc-400" />
            <label htmlFor="footer-default-language" className="sr-only">
              Idioma padrão do estúdio
            </label>
            <select
              id="footer-default-language"
              value={currentLang}
              onChange={(e) => onChangeDefaultLanguage(e.target.value)}
              className="appearance-none rounded-xl border border-white/[0.12] bg-[#1C1C1F] py-2 pl-10 pr-9 text-xs font-medium text-zinc-200 hover:border-white/25 focus:border-white/40 focus:outline-none transition-colors cursor-pointer"
            >
              {STUDIO_LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code} className="bg-[#161618] text-zinc-100">
                  {opt.label}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 h-3.5 w-3.5 text-zinc-400" />
          </div>
        </div>

        {/* Hairline Divider & Bottom Row */}
        <div className="mt-8 flex flex-col items-start justify-between gap-4 border-t border-white/[0.08] pt-7 text-xs text-zinc-500 sm:flex-row sm:items-center">
          <p>© 2026 AI Video Clipper. Todos os direitos reservados.</p>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onGoDashboard}
              aria-label="Abrir Dashboard"
              title="Dashboard"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer"
            >
              <LayoutDashboard className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onGoProjects}
              aria-label="Abrir Projetos"
              title="Projetos"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer"
            >
              <FolderKanban className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onGoSettings}
              aria-label="Abrir Configurações"
              title="Configurações"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}
