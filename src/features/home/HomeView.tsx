import React from 'react';
import { ArrowRight } from 'lucide-react';
import { QuickVideoInput } from '../../components/QuickVideoInput';

interface HomeViewProps {
  projectsCount: number;
  onGoToDashboard: () => void;
  onQuickImportFile: (
    file: File,
    onProgress: (pct: number) => void
  ) => Promise<void>;
  onQuickImportUrl: (url: string) => Promise<void>;
  onQuickCreateDemo: () => Promise<void>;
}

export function HomeView({
  projectsCount,
  onGoToDashboard,
  onQuickImportFile,
  onQuickImportUrl,
  onQuickCreateDemo,
}: HomeViewProps) {
  return (
    <div className="mx-auto flex min-h-[calc(100vh-3.5rem)] max-w-4xl flex-col items-center justify-center px-6 py-12 text-center">
      <div className="w-full space-y-8">
        <div className="mx-auto max-w-2xl space-y-3">
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-zinc-100">
            Transforme vídeos longos em cortes prontos
          </h1>
          <p className="mx-auto max-w-xl text-sm sm:text-base text-zinc-400 leading-relaxed [text-wrap:balance]">
            Envie um arquivo do computador ou cole o link de um vídeo para iniciar um novo projeto de edição automática.
          </p>
        </div>

        <QuickVideoInput
          onQuickImportFile={onQuickImportFile}
          onQuickImportUrl={onQuickImportUrl}
          onQuickCreateDemo={onQuickCreateDemo}
        />

        {projectsCount > 0 && (
          <div className="pt-2">
            <button
              type="button"
              onClick={onGoToDashboard}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer"
            >
              <span>
                Acessar dashboard ({projectsCount}{' '}
                {projectsCount === 1 ? 'projeto' : 'projetos'})
              </span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
