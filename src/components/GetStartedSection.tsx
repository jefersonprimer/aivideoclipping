import React from 'react';
import { QuickVideoInput } from './QuickVideoInput';

interface GetStartedSectionProps {
  onQuickImportFile: (
    file: File,
    onProgress: (pct: number) => void
  ) => Promise<void>;
  onQuickImportUrl: (url: string) => Promise<void>;
  onQuickCreateDemo: () => Promise<void>;
}

export function GetStartedSection({
  onQuickImportFile,
  onQuickImportUrl,
  onQuickCreateDemo,
}: GetStartedSectionProps) {
  return (
    <section
      aria-labelledby="get-started-heading"
      className="relative overflow-hidden bg-[#050507] px-6 py-20 sm:py-24"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-56 bg-[radial-gradient(ellipse_60%_60%_at_50%_0%,rgba(255,255,255,0.045),transparent_75%)]"
      />

      <div className="relative mx-auto flex max-w-4xl flex-col items-center text-center">
        <h2
          id="get-started-heading"
          className="font-display text-[clamp(2rem,4vw,3.25rem)] font-semibold leading-[1.12] tracking-tight text-white [text-wrap:balance]"
        >
          Get started with AI Video Clipper
        </h2>
        <p className="mt-4 max-w-xl text-sm sm:text-base leading-relaxed text-zinc-400 [text-wrap:balance]">
          Cole um link de vídeo ou envie seu arquivo para gerar cortes automáticos com legendas e dublagem.
        </p>

        <div className="mt-9 w-full">
          <QuickVideoInput
            onQuickImportFile={onQuickImportFile}
            onQuickImportUrl={onQuickImportUrl}
            onQuickCreateDemo={onQuickCreateDemo}
          />
        </div>
      </div>
    </section>
  );
}
