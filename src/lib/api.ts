import type {
  AiEmojiCategory,
  AiEmojiConfig,
  AppSettings,
  AspectRatio,
  AutoColorAdjustments,
  AutoColorConfig,
  AutoColorMode,
  AutoColorProgressEvent,
  AutoColorSegment,
  AutoHookConfig,
  AutoHookPlacement,
  AutoHookStyleId,
  AutoHookSuggestion,
  AutoSfxConfig,
  AutoSfxEvent,
  AutoSfxProgressEvent,
  AutoTransitionConfig,
  AutoTransitionEvent,
  AutoTransitionProgressEvent,
  AutoTransitionType,
  AutoZoomConfig,
  AutoZoomKeyframe,
  AutoZoomMovementType,
  AutoZoomProgressEvent,
  CaptionTranslationConfig,
  CaptionTranslationProgressEvent,
  Clip,
  ClipLocalizedVersion,
  DubbedDialogueSegment,
  DubbedSpeakerProfile,
  EnhanceAudioConfig,
  EnhanceAudioProgressEvent,
  EnhancementOptions,
  EnrichedProject,
  FramingMode,
  GamingConfig,
  LongVideoConfig,
  MediaFile,
  MotionGraphicsConfig,
  MotionTemplateId,
  MusicLibraryTrack,
  ProcessingJob,
  Project,
  SfxCategory,
  SfxLibraryItem,
  SmartCropMode,
  SplitScreenConfig,
  SmartLayoutConfig,
  SpeechCleanupConfig,
  SubtitleStyle,
  TalkingEditClipMetadata,
  TalkingEditConfig,
  Transcript,
  TranscriptSegment,
  TranslatedCaptionSegment,
  VoiceDubbingConfig,
  VoiceDubbingProfileId,
  VoiceDubbingProgressEvent,
} from '../types/studio';

export interface LocalizationLanguageOption {
  code: string;
  shortCode: string;
  label: string;
  nativeName: string;
  isDefaultTen: boolean;
}

export interface LocalizationVoiceProfileOption {
  id: VoiceDubbingProfileId;
  label: string;
  description: string;
  pitchScale: number;
  timbrePreset: 'neutral' | 'warm' | 'bright' | 'deep';
  requiresConsent: boolean;
}

export interface LocalizationProviderOption {
  id: string;
  label: string;
  available: boolean;
  localOnly: boolean;
  supportsCloning?: boolean;
  note?: string;
}

export type SfxLibraryClientItem = SfxLibraryItem & { url: string };

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Erro na requisição (${res.status})`);
  }
  return data;
}

export const api = {
  projects: {
    list: () => request<{ projects: EnrichedProject[] }>('/api/v1/projects'),
    create: (payload: { name: string; description?: string; language?: string }) =>
      request<{ project: Project }>('/api/v1/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
    get: (id: string) =>
      request<{
        project: Project;
        media: MediaFile | null;
        transcript: Transcript | null;
        clips: Clip[];
        jobs: ProcessingJob[];
      }>(`/api/v1/projects/${id}`),
    update: (id: string, payload: Partial<Project>) =>
      request<{ project: Project }>(`/api/v1/projects/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
    delete: (id: string) =>
      request<{ deleted: boolean }>(`/api/v1/projects/${id}`, {
        method: 'DELETE',
      }),
    uploadVideo: async (
      projectId: string,
      file: File,
      onProgress?: (percent: number) => void
    ): Promise<{ media: MediaFile }> => {
      const CHUNK_SIZE = 4 * 1024 * 1024; // 4 MB chunks stay well under proxy body limits
      const { uploadId } = await request<{ uploadId: string }>(
        `/api/v1/projects/${projectId}/upload/init`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            filename: file.name,
            mimeType: file.type || 'video/mp4',
            sizeBytes: file.size,
          }),
        }
      );

      let offset = 0;
      while (offset < file.size) {
        const end = Math.min(file.size, offset + CHUNK_SIZE);
        const blob = file.slice(offset, end);

        const res = await fetch(
          `/api/v1/projects/${projectId}/upload/chunk?uploadId=${encodeURIComponent(uploadId)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/octet-stream' },
            body: blob,
          }
        );

        if (!res.ok) {
          const errData = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(
            errData.error || `Erro ao enviar bloco do vídeo (HTTP ${res.status}).`
          );
        }

        offset = end;
        if (onProgress) {
          onProgress(Math.min(96, Math.round((offset / file.size) * 96)));
        }
      }

      const result = await request<{ media: MediaFile }>(
        `/api/v1/projects/${projectId}/upload/complete`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ uploadId }),
        }
      );

      if (onProgress) onProgress(100);
      return result;
    },
    importUrl: (projectId: string, url: string) =>
      request<{ media: MediaFile }>(`/api/v1/projects/${projectId}/import-url`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      }),
    createDemoVideo: (projectId: string) =>
      request<{ media: MediaFile }>(`/api/v1/projects/${projectId}/demo-video`, {
        method: 'POST',
      }),
    process: (
      projectId: string,
      payload: {
        targetClips: number;
        minDurationSec: number;
        maxDurationSec: number;
        sourceStartTime: number;
        sourceEndTime: number;
        momentsPrompt?: string;
        gaming?: GamingConfig;
        longVideo?: LongVideoConfig;
        talkingEdit?: TalkingEditConfig;
        autoHook?: AutoHookConfig;
        motionGraphics?: MotionGraphicsConfig;
        speechCleanup?: SpeechCleanupConfig;
        aiEmojiConfig?: Partial<AiEmojiConfig>;
        enhanceAudio?: Partial<EnhanceAudioConfig>;
        autoSfx?: Partial<AutoSfxConfig>;
        autoZoom?: Partial<AutoZoomConfig>;
        autoTransitions?: Partial<AutoTransitionConfig>;
        autoColor?: Partial<AutoColorConfig>;
        enhancements?: EnhancementOptions;
        aspectRatio: AspectRatio;
        framingMode: FramingMode;
        subtitleStyle: SubtitleStyle;
      }
    ) =>
      request<{ job: ProcessingJob }>(`/api/v1/projects/${projectId}/process`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
    uploadMusic: async (
      projectId: string,
      file: File
    ): Promise<{ relativePath: string; filename: string; url: string }> => {
      const formData = new FormData();
      formData.append('audio', file);
      const res = await fetch(`/api/v1/projects/${projectId}/music/upload`, {
        method: 'POST',
        body: formData,
      });
      const data = (await res.json().catch(() => ({}))) as {
        relativePath?: string;
        filename?: string;
        url?: string;
        error?: string;
      };
      if (!res.ok || !data.relativePath) {
        throw new Error(data.error || `Erro ao enviar música (${res.status})`);
      }
      return {
        relativePath: data.relativePath,
        filename: data.filename || file.name,
        url: data.url || '',
      };
    },
    batchExportClips: async (projectId: string, clipIds?: string[]): Promise<void> => {
      const res = await fetch(`/api/v1/projects/${projectId}/clips/batch-export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clipIds }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || `Erro ao exportar pacote ZIP (${res.status})`);
      }
      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') || '';
      const match = disposition.match(/filename="([^"]+)"/i);
      const filename = match?.[1] || `clips-${projectId}.zip`;
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    },
    updateTranscript: (projectId: string, segments: TranscriptSegment[]) =>
      request<{ transcript: Transcript }>(`/api/v1/projects/${projectId}/transcript`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ segments }),
      }),
  },

  jobs: {
    cancel: (jobId: string) =>
      request<{ job: ProcessingJob }>(`/api/v1/jobs/${jobId}/cancel`, {
        method: 'POST',
      }),
    subscribe: (
      jobId: string,
      onUpdate: (job: ProcessingJob) => void,
      onError?: () => void
    ): (() => void) => {
      const source = new EventSource(`/api/v1/jobs/${jobId}/events`);
      source.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data) as ProcessingJob;
          onUpdate(parsed);
          if (['completed', 'failed', 'cancelled'].includes(parsed.status)) {
            source.close();
          }
        } catch {
          // Ignore malformed event
        }
      };
      source.onerror = () => {
        source.close();
        onError?.();
      };
      return () => source.close();
    },
  },

  clips: {
    get: (id: string) =>
      request<{
        clip: Clip;
        media: MediaFile | null;
        transcript: Transcript | null;
      }>(`/api/v1/clips/${id}`),
    update: (
      id: string,
      payload: {
        title?: string;
        selectedTitleIndex?: number;
        titleSuggestions?: string[];
        smartCropMode?: SmartCropMode;
        startTime?: number;
        endTime?: number;
        aspectRatio?: AspectRatio;
        framingMode?: FramingMode;
        cropOffsetX?: number;
        splitScreen?: SplitScreenConfig;
        smartLayout?: SmartLayoutConfig;
        subtitleStyle?: Partial<SubtitleStyle>;
        autoHook?: Partial<AutoHookConfig>;
        motionGraphics?: Partial<MotionGraphicsConfig>;
        speechCleanup?: Partial<SpeechCleanupConfig>;
        aiEmojiConfig?: Partial<AiEmojiConfig>;
        enhanceAudio?: Partial<EnhanceAudioConfig>;
        autoSfx?: Partial<AutoSfxConfig>;
        autoZoom?: Partial<AutoZoomConfig>;
        autoTransitions?: Partial<AutoTransitionConfig>;
        autoColor?: Partial<AutoColorConfig>;
        voiceDubbing?: Partial<VoiceDubbingConfig>;
        captionTranslation?: Partial<CaptionTranslationConfig>;
        talkingEdit?: Partial<TalkingEditClipMetadata>;
      }
    ) =>
      request<{ clip: Clip }>(`/api/v1/clips/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
    getDownloadUrl: (
      id: string,
      opts?: {
        subtitleSource?: 'auto' | 'original' | 'translated' | 'bilingual';
        audioMode?: 'original' | 'dubbed';
        language?: string;
      }
    ) => {
      const params = new URLSearchParams();
      if (opts?.subtitleSource) params.set('subtitleSource', opts.subtitleSource);
      if (opts?.audioMode) params.set('audioMode', opts.audioMode);
      if (opts?.language) params.set('language', opts.language);
      const qs = params.toString();
      return `/api/v1/clips/${id}/download${qs ? `?${qs}` : ''}`;
    },
    uploadBroll: async (
      clipId: string,
      file: File
    ): Promise<{
      relativePath: string;
      filename: string;
      assetType: 'custom_image' | 'custom_video';
      url: string;
    }> => {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch(`/api/v1/clips/${clipId}/broll/upload`, {
        method: 'POST',
        body: formData,
      });
      const data = (await res.json().catch(() => ({}))) as {
        relativePath?: string;
        filename?: string;
        assetType?: 'custom_image' | 'custom_video';
        url?: string;
        error?: string;
      };
      if (!res.ok || !data.relativePath) {
        throw new Error(data.error || `Erro ao enviar B-Roll (${res.status})`);
      }
      return {
        relativePath: data.relativePath,
        filename: data.filename || file.name,
        assetType: data.assetType || 'custom_image',
        url: data.url || '',
      };
    },
    regenerateTitles: (id: string) =>
      request<{ clip: Clip }>(`/api/v1/clips/${id}/regenerate-titles`, {
        method: 'POST',
      }),
    applySmartCrop: (id: string, smartCropMode: SmartCropMode) =>
      request<{ clip: Clip }>(`/api/v1/clips/${id}/smart-crop`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ smartCropMode }),
      }),
    detectSplitScreen: (
      id: string,
      payload?: { startTime?: number; endTime?: number }
    ) =>
      request<{ clip: Clip }>(`/api/v1/clips/${id}/detect-split-screen`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload ?? {}),
      }),
    suggestSmartLayout: (id: string, camera: SmartLayoutConfig['camera']) =>
      request<{ clip: Clip }>(`/api/v1/clips/${id}/suggest-smart-layout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ camera }),
      }),
    delete: (id: string) =>
      request<{ deleted: boolean }>(`/api/v1/clips/${id}`, {
        method: 'DELETE',
      }),
    render: (id: string) =>
      request<{ clip: Clip }>(`/api/v1/clips/${id}/render`, {
        method: 'POST',
      }),
  },

  media: {
    getFilmstrip: (id: string) =>
      request<{ frames: string[] }>(`/api/v1/media/${id}/filmstrip`),
  },

  music: {
    listLibrary: () => request<{ tracks: MusicLibraryTrack[] }>('/api/v1/music/library'),
  },

  settings: {
    get: () => request<{ settings: AppSettings }>('/api/v1/settings'),
    update: (payload: Partial<AppSettings>) =>
      request<{ settings: AppSettings }>('/api/v1/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
  },

  autoHook: {
    listTemplates: () =>
      request<{ templates: Array<{ id: AutoHookStyleId; name: string; category: string; description: string }> }>(
        '/api/v1/autohook/templates'
      ),
    suggestForProject: (
      projectId: string,
      payload: {
        sourceStartTime?: number;
        sourceEndTime?: number;
        aspectRatio?: AspectRatio;
        framingMode?: FramingMode;
        subtitlePosition?: 'top' | 'middle' | 'bottom';
        subtitlesEnabled?: boolean;
        moduleHint?: 'clip_long_video' | 'gaming' | 'talking_edit' | 'standard';
        baseConfig?: Partial<AutoHookConfig>;
        seed?: number;
      }
    ) =>
      request<{
        autoHook: AutoHookConfig;
        suggestions: AutoHookSuggestion[];
        recommendedStyleId: AutoHookStyleId;
      }>(`/api/v1/projects/${projectId}/autohook/suggest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
    regenerateForClip: (clipId: string, payload?: { seed?: number; keepHeadline?: boolean }) =>
      request<{ clip: Clip; suggestions: AutoHookSuggestion[] }>(
        `/api/v1/clips/${clipId}/autohook/regenerate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload ?? {}),
        }
      ),
    analyzeClip: (
      clipId: string,
      payload?: { placement?: AutoHookPlacement; autoSelectTemplate?: boolean }
    ) =>
      request<{ clip: Clip; autoHook: AutoHookConfig }>(
        `/api/v1/clips/${clipId}/autohook/analyze`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload ?? {}),
        }
      ),
    previewClip: (clipId: string, payload?: { autoHook?: Partial<AutoHookConfig> }) =>
      request<{
        plan: {
          headlineText: string;
          templateName: string;
          mode: 'overlay' | 'visual_intro';
          startOffsetSec: number;
          durationSec: number;
          endSec: number;
          aspectRatio: AspectRatio;
          position: { x: number; y: number; maxWidthPct: number; zoneReason: string };
          cssTransformHint: string;
        };
        introFrameUrl?: string;
      }>(`/api/v1/clips/${clipId}/autohook/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload ?? {}),
      }),
  },

  motionGraphics: {
    listTemplates: () =>
      request<{
        templates: Array<{
          id: MotionTemplateId;
          name: string;
          description: string;
          primaryColor: string;
          accentColor: string;
        }>;
      }>('/api/v1/motiongraphics/templates'),
    analyzeClip: (
      clipId: string,
      payload?: { motionGraphics?: Partial<MotionGraphicsConfig>; preserveManual?: boolean }
    ) =>
      request<{ clip: Clip; motionGraphics: MotionGraphicsConfig }>(
        `/api/v1/clips/${clipId}/motiongraphics/analyze`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload ?? {}),
        }
      ),
    previewClip: (clipId: string, payload?: { motionGraphics?: Partial<MotionGraphicsConfig> }) =>
      request<{
        plan: {
          enabled: boolean;
          templateId: MotionTemplateId;
          aspectRatio: AspectRatio;
          activeCount: number;
          elements: MotionGraphicsConfig['elements'];
        };
      }>(`/api/v1/clips/${clipId}/motiongraphics/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload ?? {}),
      }),
  },

  speechCleanup: {
    subscribeProgress: (
      clipId: string,
      onProgress: (ev: {
        progressPct: number;
        stage: string;
        message: string;
        clipId: string;
      }) => void
    ): (() => void) => {
      const source = new EventSource(`/api/v1/clips/${clipId}/speechcleanup/events`);
      source.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data) as {
            progressPct: number;
            stage: string;
            message: string;
            clipId: string;
          };
          onProgress(parsed);
        } catch {
          // Ignore malformed event
        }
      };
      return () => source.close();
    },
    apply: (
      clipId: string,
      payload?: { speechCleanup?: Partial<SpeechCleanupConfig> }
    ) =>
      request<{
        clip: Clip;
        speechCleanup: SpeechCleanupConfig;
        transcriptText: { originalText: string; cleanedText: string };
      }>(`/api/v1/clips/${clipId}/speechcleanup/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload ?? {}),
      }),
    performAction: (
      clipId: string,
      payload: {
        action:
          | 'approve'
          | 'reject'
          | 'restore'
          | 'accept_all'
          | 'reject_all'
          | 'accept_selected'
          | 'restore_original'
          | 'undo'
          | 'redo';
        changeIds?: string[];
      }
    ) =>
      request<{
        clip: Clip;
        speechCleanup: SpeechCleanupConfig;
        transcriptText: { originalText: string; cleanedText: string };
      }>(`/api/v1/clips/${clipId}/speechcleanup/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
  },

  aiEmojis: {
    generate: (
      clipId: string,
      payload?: { aiEmojiConfig?: Partial<AiEmojiConfig> }
    ) =>
      request<{
        clip: Clip;
        transcript: Transcript;
        segments: TranscriptSegment[];
        aiEmojiConfig: AiEmojiConfig;
        summary: {
          totalEmojis: number;
          analyzedSegments: number;
          categoriesUsed: AiEmojiCategory[];
        };
      }>(`/api/v1/clips/${clipId}/ai-emojis/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload ?? {}),
      }),
    clear: (clipId: string) =>
      request<{
        clip: Clip;
        transcript: Transcript | null;
        segments: TranscriptSegment[];
        aiEmojiConfig: AiEmojiConfig;
      }>(`/api/v1/clips/${clipId}/ai-emojis/clear`, {
        method: 'POST',
      }),
  },

  enhanceAudio: {
    listBackends: () =>
      request<{
        backends: {
          ffmpeg_adaptive: boolean;
          rnnoise: boolean;
          deepfilternet: boolean;
        };
      }>('/api/v1/enhance-audio/backends'),
    subscribeProgress: (
      clipId: string,
      onUpdate: (event: EnhanceAudioProgressEvent) => void,
      onError?: () => void
    ): (() => void) => {
      const source = new EventSource(`/api/v1/clips/${clipId}/enhance-audio/events`);
      source.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data) as EnhanceAudioProgressEvent;
          onUpdate(parsed);
        } catch {
          // Ignore malformed event
        }
      };
      source.onerror = () => {
        source.close();
        onError?.();
      };
      return () => source.close();
    },
    process: (
      clipId: string,
      payload?: { enhanceAudio?: Partial<EnhanceAudioConfig>; force?: boolean }
    ) =>
      request<{
        clip: Clip;
        enhanceAudio: EnhanceAudioConfig;
        streamUrl?: string;
        cancelled?: boolean;
        backends?: {
          ffmpeg_adaptive: boolean;
          rnnoise: boolean;
          deepfilternet: boolean;
        };
      }>(`/api/v1/clips/${clipId}/enhance-audio/process`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload ?? {}),
      }),
    cancel: (clipId: string) =>
      request<{
        cancelled: boolean;
        clip: Clip;
        enhanceAudio: EnhanceAudioConfig;
      }>(`/api/v1/clips/${clipId}/enhance-audio/cancel`, {
        method: 'POST',
      }),
    restore: (clipId: string) =>
      request<{
        clip: Clip;
        enhanceAudio: EnhanceAudioConfig;
      }>(`/api/v1/clips/${clipId}/enhance-audio/restore`, {
        method: 'POST',
      }),
    getStreamUrl: (clipId: string, cacheHash?: string) =>
      `/api/v1/clips/${clipId}/enhance-audio/stream${cacheHash ? `?v=${encodeURIComponent(cacheHash)}` : ''}`,
  },

  sfx: {
    listLibrary: (category?: SfxCategory) =>
      request<{ items: SfxLibraryClientItem[] }>(
        `/api/v1/sfx/library${category ? `?category=${encodeURIComponent(category)}` : ''}`
      ),
    upload: async (
      file: File,
      category: SfxCategory
    ): Promise<{ item: SfxLibraryClientItem | null }> => {
      const formData = new FormData();
      formData.append('audio', file);
      const res = await fetch(
        `/api/v1/sfx/upload?category=${encodeURIComponent(category)}`,
        {
          method: 'POST',
          body: formData,
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        item?: SfxLibraryClientItem | null;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || `Erro ao enviar efeito sonoro (${res.status})`);
      }
      return { item: data.item ?? null };
    },
  },

  autoSfx: {
    subscribeProgress: (
      clipId: string,
      onUpdate: (event: AutoSfxProgressEvent) => void,
      onError?: () => void
    ): (() => void) => {
      const source = new EventSource(`/api/v1/clips/${clipId}/auto-sfx/events`);
      source.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data) as AutoSfxProgressEvent;
          onUpdate(parsed);
        } catch {
          // Ignore malformed event
        }
      };
      source.onerror = () => {
        source.close();
        onError?.();
      };
      return () => source.close();
    },
    generate: (
      clipId: string,
      payload?: {
        autoSfx?: Partial<AutoSfxConfig>;
        reuseAnalysis?: boolean;
        applyImmediately?: boolean;
        seed?: number;
      }
    ) =>
      request<{
        clip: Clip;
        autoSfx: AutoSfxConfig;
        reusedAnalysis?: boolean;
        cancelled?: boolean;
      }>(`/api/v1/clips/${clipId}/auto-sfx/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload ?? {}),
      }),
    cancel: (clipId: string) =>
      request<{
        cancelled: boolean;
        clip: Clip;
        autoSfx: AutoSfxConfig;
      }>(`/api/v1/clips/${clipId}/auto-sfx/cancel`, {
        method: 'POST',
      }),
    preview: (
      clipId: string,
      payload?: {
        autoSfx?: Partial<AutoSfxConfig>;
        events?: AutoSfxEvent[];
      }
    ) =>
      request<{
        cacheHash: string;
        previewUrl: string;
        eventCount: number;
      }>(`/api/v1/clips/${clipId}/auto-sfx/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload ?? {}),
      }),
    performAction: (
      clipId: string,
      payload: {
        action:
          | 'apply_draft'
          | 'discard_draft'
          | 'update_event'
          | 'delete_event'
          | 'add_manual_event'
          | 'remove_all'
          | 'undo'
          | 'redo';
        eventId?: string;
        eventPatch?: Partial<AutoSfxEvent>;
        manualEvent?: {
          sfxId: string;
          startSec: number;
          volume?: number;
          durationSec?: number;
        };
      }
    ) =>
      request<{
        clip: Clip;
        autoSfx: AutoSfxConfig;
      }>(`/api/v1/clips/${clipId}/auto-sfx/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
  },

  autoZoom: {
    subscribeProgress: (
      clipId: string,
      onUpdate: (event: AutoZoomProgressEvent) => void,
      onError?: () => void
    ): (() => void) => {
      const source = new EventSource(`/api/v1/clips/${clipId}/auto-zoom/events`);
      source.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data) as AutoZoomProgressEvent;
          onUpdate(parsed);
        } catch {
          // Ignore malformed event
        }
      };
      source.onerror = () => {
        source.close();
        onError?.();
      };
      return () => source.close();
    },
    generate: (
      clipId: string,
      payload?: {
        autoZoom?: Partial<AutoZoomConfig>;
        reuseAnalysis?: boolean;
        applyImmediately?: boolean;
        seed?: number;
      }
    ) =>
      request<{
        clip: Clip;
        autoZoom: AutoZoomConfig;
        reusedAnalysis?: boolean;
        cancelled?: boolean;
      }>(`/api/v1/clips/${clipId}/auto-zoom/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload ?? {}),
      }),
    cancel: (clipId: string) =>
      request<{
        cancelled: boolean;
        clip: Clip;
        autoZoom: AutoZoomConfig;
      }>(`/api/v1/clips/${clipId}/auto-zoom/cancel`, {
        method: 'POST',
      }),
    performAction: (
      clipId: string,
      payload: {
        action:
          | 'apply_draft'
          | 'discard_draft'
          | 'update_keyframe'
          | 'delete_keyframe'
          | 'add_manual_keyframe'
          | 'remove_all'
          | 'undo'
          | 'redo';
        keyframeId?: string;
        keyframePatch?: Partial<AutoZoomKeyframe>;
        manualKeyframe?: {
          startSec: number;
          endSec?: number;
          peakZoom?: number;
          focusX?: number;
          focusY?: number;
          movementType?: AutoZoomMovementType;
          label?: string;
        };
      }
    ) =>
      request<{
        clip: Clip;
        autoZoom: AutoZoomConfig;
      }>(`/api/v1/clips/${clipId}/auto-zoom/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
  },

  autoTransitions: {
    subscribeProgress: (
      clipId: string,
      onProgress: (ev: AutoTransitionProgressEvent) => void
    ): (() => void) => {
      const source = new EventSource(`/api/v1/clips/${clipId}/auto-transitions/events`);
      source.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data) as AutoTransitionProgressEvent;
          onProgress(parsed);
        } catch {
          // Ignore malformed event
        }
      };
      return () => source.close();
    },
    generate: (
      clipId: string,
      payload?: {
        autoTransitions?: Partial<AutoTransitionConfig>;
        reuseAnalysis?: boolean;
        applyImmediately?: boolean;
        randomize?: boolean;
        seed?: number;
      }
    ) =>
      request<{
        cancelled?: boolean;
        clip: Clip;
        autoTransitions: AutoTransitionConfig;
        reusedAnalysis?: boolean;
      }>(`/api/v1/clips/${clipId}/auto-transitions/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload ?? {}),
      }),
    cancel: (clipId: string) =>
      request<{
        cancelled: boolean;
        clip: Clip;
        autoTransitions: AutoTransitionConfig;
      }>(`/api/v1/clips/${clipId}/auto-transitions/cancel`, {
        method: 'POST',
      }),
    performAction: (
      clipId: string,
      payload: {
        action:
          | 'apply_draft'
          | 'discard_draft'
          | 'update_event'
          | 'delete_event'
          | 'add_manual_event'
          | 'remove_all'
          | 'undo'
          | 'redo';
        eventId?: string;
        patch?: Partial<AutoTransitionEvent>;
        event?: Partial<AutoTransitionEvent> & { startSec: number; type: AutoTransitionType };
      }
    ) =>
      request<{
        clip: Clip;
        autoTransitions: AutoTransitionConfig;
      }>(`/api/v1/clips/${clipId}/auto-transitions/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
    applyToAllClips: (
      projectId: string,
      payload?: {
        sourceClipId?: string;
        autoTransitions?: Partial<AutoTransitionConfig>;
        regenerate?: boolean;
      }
    ) =>
      request<{
        updatedCount: number;
        clips: Clip[];
      }>(`/api/v1/projects/${projectId}/auto-transitions/apply-all`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload ?? {}),
      }),
  },

  autoColor: {
    subscribeProgress: (
      clipId: string,
      onProgress: (ev: AutoColorProgressEvent) => void
    ): (() => void) => {
      const source = new EventSource(`/api/v1/clips/${clipId}/auto-color/events`);
      source.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data) as AutoColorProgressEvent;
          onProgress(parsed);
        } catch {
          // Ignore malformed event
        }
      };
      return () => source.close();
    },
    generate: (
      clipId: string,
      payload?: {
        autoColor?: Partial<AutoColorConfig>;
        reuseAnalysis?: boolean;
        applyImmediately?: boolean;
      }
    ) =>
      request<{
        cancelled?: boolean;
        clip: Clip;
        autoColor: AutoColorConfig;
        reusedAnalysis?: boolean;
      }>(`/api/v1/clips/${clipId}/auto-color/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload ?? {}),
      }),
    cancel: (clipId: string) =>
      request<{
        cancelled: boolean;
        clip: Clip;
        autoColor: AutoColorConfig;
      }>(`/api/v1/clips/${clipId}/auto-color/cancel`, {
        method: 'POST',
      }),
    performAction: (
      clipId: string,
      payload: {
        action:
          | 'apply_draft'
          | 'discard_draft'
          | 'set_mode'
          | 'update_global'
          | 'update_segment'
          | 'split_segment'
          | 'delete_segment'
          | 'reset'
          | 'undo'
          | 'redo';
        mode?: AutoColorMode;
        adjustments?: Partial<AutoColorAdjustments>;
        label?: string;
        segmentId?: string;
        patch?: Partial<AutoColorSegment>;
        atSec?: number;
        clipDurationSec?: number;
      }
    ) =>
      request<{
        clip: Clip;
        autoColor: AutoColorConfig;
      }>(`/api/v1/clips/${clipId}/auto-color/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
    applyToAllClips: (
      projectId: string,
      payload?: {
        sourceClipId?: string;
        autoColor?: Partial<AutoColorConfig>;
        regenerate?: boolean;
      }
    ) =>
      request<{
        updatedCount: number;
        clips: Clip[];
      }>(`/api/v1/projects/${projectId}/auto-color/apply-all`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload ?? {}),
      }),
  },

  localization: {
    getCatalog: () =>
      request<{
        languages: LocalizationLanguageOption[];
        voiceProfiles: LocalizationVoiceProfileOption[];
        translationProviders: LocalizationProviderOption[];
        voiceProviders: LocalizationProviderOption[];
      }>('/api/v1/localization/catalog'),
  },

  voiceDubbing: {
    subscribeProgress: (
      clipId: string,
      onUpdate: (event: VoiceDubbingProgressEvent) => void,
      onError?: () => void
    ): (() => void) => {
      const source = new EventSource(`/api/v1/clips/${clipId}/voice-dubbing/events`);
      source.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data) as VoiceDubbingProgressEvent;
          onUpdate(parsed);
        } catch {
          // Ignore malformed event
        }
      };
      source.onerror = () => {
        source.close();
        onError?.();
      };
      return () => source.close();
    },
    generate: (
      clipId: string,
      payload?: {
        voiceDubbing?: Partial<VoiceDubbingConfig>;
        applyImmediately?: boolean;
        forceRegenerate?: boolean;
      }
    ) =>
      request<{
        clip: Clip;
        voiceDubbing: VoiceDubbingConfig;
        previewUrl?: string;
        cancelled?: boolean;
      }>(`/api/v1/clips/${clipId}/voice-dubbing/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload ?? {}),
      }),
    cancel: (clipId: string) =>
      request<{
        cancelled: boolean;
        clip: Clip;
        voiceDubbing: VoiceDubbingConfig;
      }>(`/api/v1/clips/${clipId}/voice-dubbing/cancel`, {
        method: 'POST',
      }),
    performAction: (
      clipId: string,
      payload: {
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
      }
    ) =>
      request<{
        clip: Clip;
        voiceDubbing: VoiceDubbingConfig;
        previewUrl?: string;
      }>(`/api/v1/clips/${clipId}/voice-dubbing/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
    regenerateSegment: (
      clipId: string,
      payload: {
        segmentId: string;
        customTranslatedText?: string;
        retranslate?: boolean;
      }
    ) =>
      request<{
        clip: Clip;
        voiceDubbing: VoiceDubbingConfig;
        previewUrl?: string;
      }>(`/api/v1/clips/${clipId}/voice-dubbing/regenerate-segment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
    getPreviewStreamUrl: (clipId: string, cacheHash?: string) =>
      `/api/v1/clips/${clipId}/voice-dubbing/preview-stream${cacheHash ? `?v=${encodeURIComponent(cacheHash)}` : ''}`,
    getOriginalStreamUrl: (clipId: string) =>
      `/api/v1/clips/${clipId}/voice-dubbing/original-stream`,
  },

  captionTranslation: {
    subscribeProgress: (
      clipId: string,
      onUpdate: (event: CaptionTranslationProgressEvent) => void,
      onError?: () => void
    ): (() => void) => {
      const source = new EventSource(`/api/v1/clips/${clipId}/caption-translation/events`);
      source.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data) as CaptionTranslationProgressEvent;
          onUpdate(parsed);
        } catch {
          // Ignore malformed event
        }
      };
      source.onerror = () => {
        source.close();
        onError?.();
      };
      return () => source.close();
    },
    generate: (
      clipId: string,
      payload?: {
        captionTranslation?: Partial<CaptionTranslationConfig>;
        applyImmediately?: boolean;
      }
    ) =>
      request<{
        clip: Clip;
        captionTranslation: CaptionTranslationConfig;
        cancelled?: boolean;
      }>(`/api/v1/clips/${clipId}/caption-translation/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload ?? {}),
      }),
    cancel: (clipId: string) =>
      request<{
        cancelled: boolean;
        clip: Clip;
        captionTranslation: CaptionTranslationConfig;
      }>(`/api/v1/clips/${clipId}/caption-translation/cancel`, {
        method: 'POST',
      }),
    performAction: (
      clipId: string,
      payload: {
        action:
          | 'apply_draft'
          | 'discard_draft'
          | 'restore_original'
          | 'update_segment'
          | 'update_settings'
          | 'undo'
          | 'redo';
        segmentId?: string;
        patch?: Partial<Pick<TranslatedCaptionSegment, 'translatedText' | 'start' | 'end' | 'speaker'>>;
        settings?: Partial<CaptionTranslationConfig>;
      }
    ) =>
      request<{
        clip: Clip;
        captionTranslation: CaptionTranslationConfig;
      }>(`/api/v1/clips/${clipId}/caption-translation/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
    regenerateSegment: (clipId: string, payload: { segmentId: string }) =>
      request<{
        clip: Clip;
        captionTranslation: CaptionTranslationConfig;
      }>(`/api/v1/clips/${clipId}/caption-translation/regenerate-segment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
    getExportSubtitlesUrl: (
      clipId: string,
      opts: {
        format: 'srt' | 'vtt';
        source?: 'auto' | 'translated' | 'original' | 'bilingual';
        language?: string;
      }
    ) => {
      const params = new URLSearchParams({
        format: opts.format,
        source: opts.source ?? 'auto',
      });
      if (opts.language) params.set('language', opts.language);
      return `/api/v1/clips/${clipId}/subtitles/export?${params.toString()}`;
    },
  },

  localizedVersions: {
    save: (clipId: string, language?: string) =>
      request<{ clip: Clip; version: ClipLocalizedVersion }>(
        `/api/v1/clips/${clipId}/localized-versions/save`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ language }),
        }
      ),
    activate: (clipId: string, language: string) =>
      request<{ clip: Clip }>(`/api/v1/clips/${clipId}/localized-versions/activate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language }),
      }),
    remove: (clipId: string, language: string) =>
      request<{ clip: Clip }>(
        `/api/v1/clips/${clipId}/localized-versions/${encodeURIComponent(language)}`,
        {
          method: 'DELETE',
        }
      ),
  },
};

export function formatTimecode(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function getThumbnailUrl(relativePath?: string): string | undefined {
  if (!relativePath) return undefined;
  const parts = relativePath.split('/');
  if (parts.length >= 3 && parts[0] === 'thumbnails') {
    return `/api/v1/thumbnails/${parts[1]}/${parts[2]}`;
  }
  return undefined;
}
