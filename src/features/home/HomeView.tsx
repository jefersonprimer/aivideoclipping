import React, { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { VideoSourceDropzone } from '../../components/VideoSourceDropzone';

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
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [importingUrl, setImportingUrl] = useState(false);
  const [creatingDemo, setCreatingDemo] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFile = async (file: File) => {
    setUploading(true);
    setUploadProgress(0);
    setError(null);
    try {
      await onQuickImportFile(file, setUploadProgress);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar vídeo.');
    } finally {
      setUploading(false);
    }
  };

  const handleUrl = async (url: string) => {
    setImportingUrl(true);
    setError(null);
    try {
      await onQuickImportUrl(url);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao importar vídeo pelo link.'
      );
    } finally {
      setImportingUrl(false);
    }
  };

  const handleDemo = async () => {
    setCreatingDemo(true);
    setError(null);
    try {
      await onQuickCreateDemo();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Erro ao gerar vídeo de demonstração.'
      );
    } finally {
      setCreatingDemo(false);
    }
  };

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

        <VideoSourceDropzone
          compact
          uploading={uploading}
          uploadProgress={uploadProgress}
          importingUrl={importingUrl}
          creatingDemo={creatingDemo}
          error={error}
          onSelectFile={(file) => void handleFile(file)}
          onImportUrl={(url) => void handleUrl(url)}
          onCreateDemo={() => void handleDemo()}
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
