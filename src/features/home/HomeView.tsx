import React from 'react';
import {
  ArrowRight,
  Captions,
  Languages,
  Plus,
  Scissors,
  SlidersHorizontal,
} from 'lucide-react';
import { FaqSection } from '../../components/FaqSection';
import { Footer } from '../../components/Footer';
import { GetStartedSection } from '../../components/GetStartedSection';
import { QuickVideoInput } from '../../components/QuickVideoInput';

interface HomeViewProps {
  projectsCount: number;
  defaultLanguage: string;
  onChangeDefaultLanguage: (language: string) => void;
  onGoHome: () => void;
  onGoToDashboard: () => void;
  onGoToProjects: () => void;
  onGoToSettings: () => void;
  onNewProject: () => void;
  onScrollToSection: (sectionId: string) => void;
  onQuickImportFile: (
    file: File,
    onProgress: (pct: number) => void
  ) => Promise<void>;
  onQuickImportUrl: (url: string) => Promise<void>;
  onQuickCreateDemo: () => Promise<void>;
  onQuickManualFile?: (
    file: File,
    onProgress: (pct: number) => void
  ) => Promise<void>;
  onQuickManualUrl?: (url: string) => Promise<void>;
}

const SUPPORTED_LANGUAGES = [
  'PT-BR',
  'EN-US',
  'ES-ES',
  'FR-FR',
  'DE-DE',
  'IT-IT',
  'JA-JP',
  'KO-KR',
  'ZH-CN',
  'HI-IN',
];

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'Envie o vídeo ou cole o link',
    description:
      'Importe arquivos MP4, MOV, WebM ou MKV do computador ou informe o endereço de vídeo para iniciar o projeto.',
  },
  {
    step: '02',
    title: 'Ajuste cortes, legendas e idioma',
    description:
      'Revise os trechos detectados na timeline, personalize o enquadramento vertical e ative dublagem ou tradução de legendas.',
  },
  {
    step: '03',
    title: 'Exporte pronto para publicar',
    description:
      'Baixe os cortes finais em MP4 com áudio original ou dublado, além de arquivos SRT e VTT sincronizados.',
  },
];

export function HomeView({
  projectsCount,
  defaultLanguage,
  onChangeDefaultLanguage,
  onGoHome,
  onGoToDashboard,
  onGoToProjects,
  onGoToSettings,
  onNewProject,
  onScrollToSection,
  onQuickImportFile,
  onQuickImportUrl,
  onQuickCreateDemo,
  onQuickManualFile,
  onQuickManualUrl,
}: HomeViewProps) {
  return (
    <div className="min-h-full bg-[#050507] text-zinc-100">
      {/* Subtle Top Studio Announcement Strip (matching editorial dark layout) */}
      <div className="border-b border-white/[0.06] bg-gradient-to-r from-[#0B0B0E] via-[#13141A] to-[#0B0B0E] px-4 py-2 text-center text-xs text-zinc-300">
        <button
          type="button"
          onClick={() => {
            const el = document.getElementById('localizacao');
            el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
          className="inline-flex items-center gap-2 hover:text-white transition-colors cursor-pointer"
        >
          <span>
            Voice Dubbing com autorização de voz e Tradução de Legendas em 10 idiomas disponíveis no editor
          </span>
          <ArrowRight className="h-3.5 w-3.5 text-zinc-400" />
        </button>
      </div>

      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-white/[0.06]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[440px] bg-[radial-gradient(ellipse_70%_55%_at_50%_0%,rgba(255,255,255,0.075),transparent_72%)]"
        />

        <div className="relative mx-auto flex min-h-[calc(100vh-8.5rem)] max-w-5xl flex-col items-center justify-center px-6 py-16 text-center">
          <p className="text-xs sm:text-sm font-medium tracking-wide text-zinc-400">
            Editor e gerador automático de cortes com inteligência artificial
          </p>

          <h1 className="mt-5 max-w-4xl font-display text-[clamp(2.35rem,5.2vw,4.25rem)] font-semibold leading-[1.12] tracking-tight text-white [text-wrap:balance]">
            Transforme qualquer vídeo em{' '}
            <span className="mt-2 inline-flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
              <span className="inline-flex items-center rounded-full border border-white/15 bg-[radial-gradient(115%_140%_at_50%_45%,rgba(230,196,174,0.44)_0%,rgba(130,158,176,0.34)_52%,rgba(40,50,62,0.68)_100%)] px-6 py-1 text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.28),0_14px_38px_rgba(0,0,0,0.65)]">
                10 cortes virais
              </span>
              <span>10x mais rápido</span>
            </span>
          </h1>

          <p className="mt-6 max-w-2xl text-base sm:text-lg leading-relaxed text-zinc-400 [text-wrap:balance]">
            Cole um link ou envie uma gravação bruta. O AI Video Clipper identifica os melhores momentos, cria legendas dinâmicas, dubla vozes e ajusta o formato em um clique.
          </p>

          <div className="mt-10 w-full">
            <QuickVideoInput
              onQuickImportFile={onQuickImportFile}
              onQuickImportUrl={onQuickImportUrl}
              onQuickCreateDemo={onQuickCreateDemo}
              onQuickManualFile={onQuickManualFile}
              onQuickManualUrl={onQuickManualUrl}
            />
          </div>

          {/* Secondary workspace links — unboxed typography */}
          <div className="mt-7 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs font-medium text-zinc-400">
         
            {projectsCount > 0 && (
              <>
                <span aria-hidden="true" className="text-zinc-700">
                  ·
                </span>
                <button
                  type="button"
                  onClick={onGoToDashboard}
                  className="inline-flex items-center gap-1.5 hover:text-white transition-colors cursor-pointer"
                >
                  <span>
                    Abrir dashboard ({projectsCount}{' '}
                    {projectsCount === 1 ? 'projeto' : 'projetos'})
                  </span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Capabilities Asymmetric Bento Grid */}
      <section
        id="recursos"
        className="mx-auto max-w-6xl px-6 py-20 sm:py-24"
      >
        <div className="max-w-2xl space-y-3">
          <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white [text-wrap:balance]">
            Tudo o que você precisa para editar, localizar e exportar
          </h2>
          <p className="text-sm sm:text-base leading-relaxed text-zinc-400">
            Pipeline integrado com transcrição palavra por palavra, enquadramento automático, dublagem com voz autorizada e exportação em múltiplos formatos.
          </p>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-12">
          {/* Card 1: Span 7 */}
          <article className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#0B0B0E] p-7 md:col-span-7">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-4">
                <h3 className="font-display text-lg font-semibold text-white">
                  01. Cortes Automáticos e Enquadramento Inteligente
                </h3>
                <Scissors className="h-4 w-4 shrink-0 text-zinc-400" />
              </div>
              <p className="max-w-xl text-sm leading-relaxed text-zinc-400">
                Detecte ganchos de retenção, separe locutores e adapte gravações horizontais para 9:16, 1:1 ou 16:9 com foco automático no rosto ou tela dividida.
              </p>
            </div>

            {/* Clean Aspect-Ratio Studio Preview Graphic */}
            <div className="mt-8 grid grid-cols-3 gap-3 border-t border-white/[0.06] pt-6">
              <div className="flex flex-col justify-between rounded-lg border border-white/[0.08] bg-[#070709] p-3.5">
                <div className="mx-auto my-2 h-14 w-8 rounded border border-white/25 bg-white/[0.05]" />
                <div className="text-center text-xs text-zinc-400 tabular-nums">
                  <span className="font-medium text-zinc-200">9:16</span> · Shorts & Reels
                </div>
              </div>
              <div className="flex flex-col justify-between rounded-lg border border-white/[0.08] bg-[#070709] p-3.5">
                <div className="mx-auto my-2 h-12 w-12 rounded border border-white/25 bg-white/[0.05]" />
                <div className="text-center text-xs text-zinc-400 tabular-nums">
                  <span className="font-medium text-zinc-200">1:1</span> · Feed Quadrado
                </div>
              </div>
              <div className="flex flex-col justify-between rounded-lg border border-white/[0.08] bg-[#070709] p-3.5">
                <div className="mx-auto my-2 h-10 w-16 rounded border border-white/25 bg-white/[0.05]" />
                <div className="text-center text-xs text-zinc-400 tabular-nums">
                  <span className="font-medium text-zinc-200">16:9</span> · Widescreen
                </div>
              </div>
            </div>
          </article>

          {/* Card 2: Span 5 */}
          <article
            id="localizacao"
            className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#0B0B0E] p-7 md:col-span-5"
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-4">
                <h3 className="font-display text-lg font-semibold text-white">
                  02. Voice Dubbing em 10 Idiomas
                </h3>
                <Languages className="h-4 w-4 shrink-0 text-zinc-400" />
              </div>
              <p className="text-sm leading-relaxed text-zinc-400">
                Traduza e duble suas falas preservando música de fundo, alternância entre locutores, ritmo natural e autorização explícita do criador para clonagem de voz.
              </p>
            </div>

            <div className="mt-8 border-t border-white/[0.06] pt-5">
              <p className="text-xs font-medium text-zinc-300">
                Idiomas nativos suportados
              </p>
              <p className="mt-2 font-mono text-xs leading-relaxed text-zinc-400 tabular-nums">
                {SUPPORTED_LANGUAGES.join(' · ')}
              </p>
            </div>
          </article>

          {/* Card 3: Span 5 */}
          <article className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#0B0B0E] p-7 md:col-span-5">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-4">
                <h3 className="font-display text-lg font-semibold text-white">
                  03. Tradução de Legendas
                </h3>
                <Captions className="h-4 w-4 shrink-0 text-zinc-400" />
              </div>
              <p className="text-sm leading-relaxed text-zinc-400">
                Traduza legendas mantendo o áudio original intacto. Edite texto e timestamps lado a lado, visualize no modo bilíngue e exporte em SRT, VTT ou MP4.
              </p>
            </div>

            <div className="mt-8 flex items-center justify-between border-t border-white/[0.06] pt-5 text-xs text-zinc-400">
              <span>Exportação direta: MP4 · SRT · VTT</span>
              <button
                type="button"
                onClick={onQuickCreateDemo}
                className="inline-flex items-center gap-1 font-medium text-zinc-200 hover:text-white transition-colors cursor-pointer"
              >
                <span>Testar no demo</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </article>

          {/* Card 4: Span 7 */}
          <article className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#0B0B0E] p-7 md:col-span-7">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-4">
                <h3 className="font-display text-lg font-semibold text-white">
                  04. Processamento Local e Provedores Flexíveis
                </h3>
                <SlidersHorizontal className="h-4 w-4 shrink-0 text-zinc-400" />
              </div>
              <p className="max-w-xl text-sm leading-relaxed text-zinc-400">
                Funciona localmente com FFmpeg, transcrição integrada e provedores intercambiáveis de tradução e síntese vocal — sem depender obrigatoriamente de APIs pagas.
              </p>
            </div>

            <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-white/[0.06] pt-5">
              <div className="flex items-center gap-4 text-xs text-zinc-400">
                <span>Renderização local</span>
                <span aria-hidden="true">·</span>
                <span>Múltiplas versões por idioma</span>
              </div>
              <div className="flex items-center gap-4 text-xs font-medium">
                <button
                  type="button"
                  onClick={onGoToSettings}
                  className="text-zinc-300 hover:text-white transition-colors cursor-pointer"
                >
                  Configurações
                </button>
                <button
                  type="button"
                  onClick={onGoToProjects}
                  className="inline-flex items-center gap-1 text-white hover:text-zinc-200 transition-colors cursor-pointer"
                >
                  <span>Ver projetos</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </article>
        </div>
      </section>

      {/* Workflow Section */}
      <section
        id="fluxo"
        className="border-t border-white/[0.06] bg-[#070709]"
      >
        <div className="mx-auto max-w-6xl px-6 py-20">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div className="space-y-2">
              <h2 className="font-display text-2xl font-semibold tracking-tight text-white">
                Do arquivo bruto ao clipe publicado em três passos
              </h2>
              <p className="text-sm text-zinc-400">
                Fluxo direto para podcasts, entrevistas, aulas e gameplays.
              </p>
            </div>

            <button
              type="button"
              onClick={onGoToDashboard}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-zinc-200 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Ir para o Dashboard</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-8 border-t border-white/[0.08] pt-8 md:grid-cols-3">
            {WORKFLOW_STEPS.map((item) => (
              <div key={item.step} className="space-y-2.5">
                <p className="font-mono text-xs text-zinc-500 tabular-nums">
                  {item.step}.
                </p>
                <h3 className="font-display text-base font-semibold text-white">
                  {item.title}
                </h3>
                <p className="text-sm leading-relaxed text-zinc-400">
                  {item.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <FaqSection />

      <GetStartedSection
        onQuickImportFile={onQuickImportFile}
        onQuickImportUrl={onQuickImportUrl}
        onQuickCreateDemo={onQuickCreateDemo}
        onQuickManualFile={onQuickManualFile}
        onQuickManualUrl={onQuickManualUrl}
      />

      <Footer
        defaultLanguage={defaultLanguage}
        onChangeDefaultLanguage={onChangeDefaultLanguage}
        onGoHome={onGoHome}
        onGoDashboard={onGoToDashboard}
        onGoProjects={onGoToProjects}
        onGoSettings={onGoToSettings}
        onNewProject={onNewProject}
        onCreateDemo={() => void onQuickCreateDemo()}
        onScrollToSection={onScrollToSection}
      />
    </div>
  );
}
