import React, { useEffect, useState } from 'react';
import { ArrowRight, Menu, Scissors, X } from 'lucide-react';

interface HeaderProps {
  onGoHome: () => void;
  onGoDashboard: () => void;
  onGoProjects: () => void;
  onGoSettings: () => void;
  onScrollToSection: (sectionId: string) => void;
}

export function Header({
  onGoHome,
  onGoDashboard,
  onGoProjects,
  onGoSettings,
  onScrollToSection,
}: HeaderProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const navLinks = [
    { label: 'Recursos', onClick: () => onScrollToSection('recursos') },
    { label: 'Dublagem e Legendas', onClick: () => onScrollToSection('localizacao') },
    { label: 'Fluxo', onClick: () => onScrollToSection('fluxo') },
    { label: 'Projetos', onClick: onGoProjects },
    { label: 'Configurações', onClick: onGoSettings },
  ];

  return (
    <header
      className={`sticky top-0 z-30 transition-colors duration-200 ${
        scrolled || mobileOpen ? 'bg-[#050507]/95 backdrop-blur-md' : 'bg-transparent'
      }`}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-8 px-4 lg:px-0">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={onGoHome}
          className="inline-flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded-md"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white text-zinc-950 shrink-0">
            <Scissors className="h-4 w-4" />
          </span>
          <span className="font-display text-base font-semibold tracking-tight text-white whitespace-nowrap shrink-0">
            AI Video Clipper
          </span>
        </button>

        {/* Zone 2: Clean single-line navigation links */}
        <nav
          aria-label="Navegação principal"
          className="hidden md:flex items-center gap-7 text-sm font-medium text-zinc-400"
        >
          {navLinks.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={item.onClick}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded"
            >
              {item.label}
            </button>
          ))}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onGoDashboard}
            className="hidden sm:inline-flex items-center gap-1.5 text-sm font-medium text-zinc-200 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer px-3 py-2 rounded-lg hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
          >
            <span>Meu Dashboard</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-white/10 text-zinc-300 hover:bg-white/[0.06] hover:text-white md:hidden cursor-pointer"
            aria-label={mobileOpen ? 'Fechar menu' : 'Abrir menu'}
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="bg-[#050507] px-6 py-4 md:hidden">
          <nav className="flex flex-col gap-1">
            {navLinks.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => {
                  item.onClick();
                  setMobileOpen(false);
                }}
                className="flex min-h-[44px] items-center rounded-lg px-3 text-left text-sm font-medium text-zinc-300 hover:bg-white/[0.06] hover:text-white transition-colors"
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                onGoDashboard();
                setMobileOpen(false);
              }}
              className="mt-2 flex min-h-[44px] items-center justify-between rounded-lg bg-white px-4 text-sm font-semibold text-zinc-950 hover:bg-zinc-200 transition-colors"
            >
              <span>Meu Dashboard</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </nav>
        </div>
      )}
    </header>
  );
}
