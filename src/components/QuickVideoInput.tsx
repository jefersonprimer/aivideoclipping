import React, { useState } from 'react';
import { VideoSourceDropzone } from './VideoSourceDropzone';

interface QuickVideoInputProps {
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

export function QuickVideoInput({
  onQuickImportFile,
  onQuickImportUrl,
  onQuickCreateDemo,
  onQuickManualFile,
  onQuickManualUrl,
}: QuickVideoInputProps) {
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [importingUrl, setImportingUrl] = useState(false);
  const [creatingDemo, setCreatingDemo] = useState(false);
  const [manualBusy, setManualBusy] = useState(false);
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

  const handleManualFile = async (file: File) => {
    if (!onQuickManualFile) return;
    setManualBusy(true);
    setUploading(true);
    setUploadProgress(0);
    setError(null);
    try {
      await onQuickManualFile(file, setUploadProgress);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Erro ao enviar vídeo para o editor manual.'
      );
    } finally {
      setUploading(false);
      setManualBusy(false);
    }
  };

  const handleManualUrl = async (url: string) => {
    if (!onQuickManualUrl) return;
    setManualBusy(true);
    setImportingUrl(true);
    setError(null);
    try {
      await onQuickManualUrl(url);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Erro ao importar link para o editor manual.'
      );
    } finally {
      setImportingUrl(false);
      setManualBusy(false);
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
    <VideoSourceDropzone
      compact
      uploading={uploading}
      uploadProgress={uploadProgress}
      importingUrl={importingUrl}
      creatingDemo={creatingDemo}
      manualBusy={manualBusy}
      error={error}
      onSelectFile={(file) => void handleFile(file)}
      onImportUrl={(url) => void handleUrl(url)}
      onCreateDemo={() => void handleDemo()}
      onSelectFileManual={
        onQuickManualFile ? (file) => void handleManualFile(file) : undefined
      }
      onImportUrlManual={
        onQuickManualUrl ? (url) => void handleManualUrl(url) : undefined
      }
    />
  );
}
