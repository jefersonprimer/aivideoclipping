import type {
  AiAvailableLayoutId,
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
  ClipExportCodec,
  ClipExportFormat,
  ClipExportFrameRate,
  ClipExportQuality,
  ClipLocalizedVersion,
  ClipTitleGeneratorState,
  DubbedDialogueSegment,
  DubbedSpeakerProfile,
  EnhanceAudioConfig,
  EnhanceAudioProgressEvent,
  EnhancementOptions,
  EnrichedProject,
  FitLayoutCropRatio,
  FramingMode,
  GamingConfig,
  LongVideoConfig,
  MediaCropRect,
  MediaFile,
  MediaLibraryItem,
  MotionGraphicsConfig,
  MotionTemplateId,
  MusicLibraryTrack,
  PipOverlayConfig,
  TimelineAudioOverlayItem,
  TimelineMainSourceConfig,
  TimelineMediaOverlayItem,
  TimelineMediaSequenceConfig,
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
  TalkingExportResolution,
  TitleToneMode,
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

const responseCache = new Map<string, { expiresAt: number; value: unknown }>();
const inFlightGets = new Map<string, Promise<unknown>>();
const MAX_CONCURRENT_REQUESTS = 3;
let activeRequestCount = 0;
const requestWaiters: Array<() => void> = [];
let rateLimitCooldownUntil = 0;

function parseRetryAfterMs(res: Response): number | null {
  const header = res.headers.get('retry-after');
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(65000, Math.max(500, seconds * 1000));
  }
  const dateMs = Date.parse(header);
  if (Number.isFinite(dateMs)) {
    return Math.min(65000, Math.max(500, dateMs - Date.now()));
  }
  return null;
}

export class ExportCancelledError extends Error {
  constructor(message = 'Exportação cancelada pelo usuário.') {
    super(message);
    this.name = 'ExportCancelledError';
  }
}

export function isExportCancelledError(err: unknown): boolean {
  return (
    err instanceof ExportCancelledError ||
    (err instanceof Error &&
      (err.name === 'ExportCancelledError' || err.name === 'AbortError')) ||
    (typeof DOMException !== 'undefined' &&
      err instanceof DOMException &&
      err.name === 'AbortError')
  );
}

function sleepMs(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new ExportCancelledError());
  }
  return new Promise((resolve, reject) => {
    let timer = 0;
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new ExportCancelledError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
  });
}

async function acquireRequestSlot(): Promise<void> {
  if (activeRequestCount >= MAX_CONCURRENT_REQUESTS) {
    await new Promise<void>((resolve) => {
      requestWaiters.push(resolve);
    });
  }
  activeRequestCount++;
}

function releaseRequestSlot(): void {
  activeRequestCount = Math.max(0, activeRequestCount - 1);
  const next = requestWaiters.shift();
  if (next) next();
}

async function fetchWithRetry(
  url: string,
  init?: RequestInit,
  maxRetries = 5,
  onRetry?: (info: {
    attempt: number;
    maxRetries: number;
    waitMs: number;
    status: number;
  }) => void
): Promise<Response> {
  const method = (init?.method ?? 'GET').toUpperCase();
  const retryableRead = method === 'GET' || method === 'HEAD';
  const retryableGateway = retryableRead || method === 'DELETE';
  const signal = init?.signal ?? undefined;

  await acquireRequestSlot();
  try {
    for (let attempt = 0; ; attempt++) {
      if (signal?.aborted) {
        throw new ExportCancelledError();
      }
      const cooldownRemaining = rateLimitCooldownUntil - Date.now();
      if (cooldownRemaining > 0) {
        const staggered =
          Math.min(65000, cooldownRemaining) + Math.floor(Math.random() * 250);
        await sleepMs(staggered, signal);
      }

      let res: Response;
      try {
        res = await fetch(url, init);
      } catch (err) {
        if (attempt < maxRetries && retryableRead && !(err instanceof ExportCancelledError)) {
          const waitMs = Math.min(8000, 800 * Math.pow(2, attempt));
          await sleepMs(waitMs, signal);
          continue;
        }
        throw err;
      }

      const isGatewayTransient = res.status === 502 || res.status === 503 || res.status === 504;
      const shouldRetry =
        attempt < maxRetries &&
        (res.status === 429 ||
          (retryableRead && isGatewayTransient) ||
          (retryableGateway && res.status === 502 && attempt < 2));
      if (!shouldRetry) {
        return res;
      }

      const retryAfter = parseRetryAfterMs(res);
      const backoff =
        res.status === 502
          ? 900 * (attempt + 1)
          : Math.min(25000, 1500 * Math.pow(2, attempt)) +
            Math.floor(Math.random() * 500);
      const waitMs = retryAfter ?? backoff;
      if (res.status === 429) {
        rateLimitCooldownUntil = Math.max(
          rateLimitCooldownUntil,
          Date.now() + waitMs
        );
      }
      onRetry?.({ attempt, maxRetries, waitMs, status: res.status });
      await res.body?.cancel().catch(() => undefined);
      await sleepMs(waitMs, signal);
    }
  } finally {
    releaseRequestSlot();
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const method = (init?.method ?? 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    invalidateCachePrefix('/api/v1/projects');
    invalidateCachePrefix('/api/v1/clips');
    invalidateCachePrefix('/api/v1/jobs');
  }
  const res = await fetchWithRetry(url, init);
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    if (res.status === 429 && !data.error) {
      throw new Error(
        'Limite temporário de requisições atingido (429). Aguarde alguns segundos e tente novamente.'
      );
    }
    throw new Error(data.error || `Erro na requisição (${res.status})`);
  }
  return data;
}

function dedupedGet<T>(url: string, ttlMs = 0, force = false): Promise<T> {
  if (!force && ttlMs > 0) {
    const cached = responseCache.get(url);
    if (cached && cached.expiresAt > Date.now()) {
      return Promise.resolve(cached.value as T);
    }
  }
  const existing = !force ? inFlightGets.get(url) : undefined;
  if (existing) {
    return existing as Promise<T>;
  }
  const promise = request<T>(url)
    .then((data) => {
      if (ttlMs > 0) {
        responseCache.set(url, { expiresAt: Date.now() + ttlMs, value: data });
      }
      return data;
    })
    .finally(() => {
      inFlightGets.delete(url);
    });
  inFlightGets.set(url, promise);
  return promise;
}

function invalidateCachePrefix(prefix: string): void {
  for (const key of responseCache.keys()) {
    if (key.startsWith(prefix)) {
      responseCache.delete(key);
    }
  }
}

export const api = {
  projects: {
    list: (force = false) =>
      dedupedGet<{ projects: EnrichedProject[] }>('/api/v1/projects', 1500, force),
    create: (payload: { name: string; description?: string; language?: string }) => {
      invalidateCachePrefix('/api/v1/projects');
      return request<{ project: Project }>('/api/v1/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    },
    get: (id: string, force = false) =>
      dedupedGet<{
        project: Project;
        media: MediaFile | null;
        transcript: Transcript | null;
        clips: Clip[];
        jobs: ProcessingJob[];
      }>(`/api/v1/projects/${id}`, 1500, force),
    update: (id: string, payload: Partial<Project>) => {
      invalidateCachePrefix('/api/v1/projects');
      return request<{ project: Project }>(`/api/v1/projects/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    },
    delete: async (id: string) => {
      invalidateCachePrefix('/api/v1/projects');
      try {
        return await request<{ deleted: boolean }>(`/api/v1/projects/${id}`, {
          method: 'DELETE',
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        // If a transient gateway error interrupted an already-completed deletion, confirm via list/get or retry once
        if (msg.includes('(502)') || msg.includes('(503)') || msg.includes('(504)')) {
          await sleepMs(900);
          const check = await fetchWithRetry(`/api/v1/projects/${id}`, undefined, 1).catch(
            () => null
          );
          if (check && check.status === 404) {
            return { deleted: true };
          }
          return request<{ deleted: boolean }>(`/api/v1/projects/${id}`, {
            method: 'DELETE',
          });
        }
        throw err;
      }
    },
    uploadVideo: async (
      projectId: string,
      file: File,
      onProgress?: (percent: number) => void
    ): Promise<{ media: MediaFile }> => {
      const CHUNK_SIZE = 8 * 1024 * 1024; // 8 MB chunks stay under 10 MB server limit while halving request bursts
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

        const res = await fetchWithRetry(
          `/api/v1/projects/${projectId}/upload/chunk?uploadId=${encodeURIComponent(uploadId)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/octet-stream' },
            body: blob,
          },
          5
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

      invalidateCachePrefix('/api/v1/projects');
      if (onProgress) onProgress(100);
      return result;
    },
    importUrl: (projectId: string, url: string) => {
      invalidateCachePrefix('/api/v1/projects');
      return request<{ media: MediaFile }>(`/api/v1/projects/${projectId}/import-url`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
    },
    createDemoVideo: (projectId: string) => {
      invalidateCachePrefix('/api/v1/projects');
      return request<{ media: MediaFile }>(`/api/v1/projects/${projectId}/demo-video`, {
        method: 'POST',
      });
    },
    createManualClip: (
      projectId: string,
      payload?: {
        startTime?: number;
        endTime?: number;
        aspectRatio?: AspectRatio;
        framingMode?: FramingMode;
        title?: string;
      }
    ) => {
      invalidateCachePrefix('/api/v1/projects');
      return request<{ clip: Clip }>(`/api/v1/projects/${projectId}/manual-clip`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload ?? {}),
      });
    },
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
        aiLayouts?: AiAvailableLayoutId[];
        fitCropRatio?: FitLayoutCropRatio;
        subtitleStyle: SubtitleStyle;
      }
    ) => {
      invalidateCachePrefix('/api/v1/projects');
      return request<{ job: ProcessingJob }>(`/api/v1/projects/${projectId}/process`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    },
    uploadMusic: async (
      projectId: string,
      file: File
    ): Promise<{ relativePath: string; filename: string; url: string }> => {
      const formData = new FormData();
      formData.append('audio', file);
      const res = await fetchWithRetry(`/api/v1/projects/${projectId}/music/upload`, {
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
      const res = await fetchWithRetry(
        `/api/v1/projects/${projectId}/clips/batch-export`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clipIds }),
        },
        7
      );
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
    get: (jobId: string) =>
      dedupedGet<{ job: ProcessingJob }>(`/api/v1/jobs/${jobId}`, 1000),
    cancel: (jobId: string) => {
      invalidateCachePrefix('/api/v1/projects');
      invalidateCachePrefix('/api/v1/jobs');
      return request<{ job: ProcessingJob }>(`/api/v1/jobs/${jobId}/cancel`, {
        method: 'POST',
      });
    },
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
    subscribeAll: (
      onSnapshot: (jobs: ProcessingJob[]) => void,
      onJobUpdate: (job: ProcessingJob) => void,
      onError?: () => void
    ): (() => void) => {
      const source = new EventSource('/api/v1/jobs/events');
      source.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data) as
            | { type: 'snapshot'; jobs: ProcessingJob[] }
            | { type: 'job'; job: ProcessingJob };
          if (parsed.type === 'snapshot' && Array.isArray(parsed.jobs)) {
            onSnapshot(parsed.jobs);
          } else if (parsed.type === 'job' && parsed.job) {
            onJobUpdate(parsed.job);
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
    get: (id: string, force = false) =>
      dedupedGet<{
        clip: Clip;
        media: MediaFile | null;
        transcript: Transcript | null;
      }>(`/api/v1/clips/${id}`, 1500, force),
    update: (
      id: string,
      payload: {
        title?: string;
        selectedTitleIndex?: number;
        selectedTitleId?: string;
        titleSuggestions?: string[];
        titleGenerator?: ClipTitleGeneratorState;
        smartCropMode?: SmartCropMode;
        startTime?: number;
        endTime?: number;
        aspectRatio?: AspectRatio;
        framingMode?: FramingMode;
        selectedAiLayout?: AiAvailableLayoutId;
        fitCropRatio?: FitLayoutCropRatio;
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
        pipOverlay?: Partial<PipOverlayConfig> | null;
        manualCrop?: MediaCropRect | null;
        mainSource?: TimelineMainSourceConfig | null;
        mainTransform?: Clip['mainTransform'];
        mainBackground?: Clip['mainBackground'];
        mediaOverlays?: TimelineMediaOverlayItem[];
        audioOverlays?: TimelineAudioOverlayItem[];
        audioMuteZones?: import('../types/studio').TimelineAudioMuteZone[];
        mediaSequence?: TimelineMediaSequenceConfig;
      }
    ) =>
      request<{ clip: Clip }>(`/api/v1/clips/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
    uploadPipVideo: async (
      clipId: string,
      file: File,
      onProgress?: (percent: number) => void
    ): Promise<{ clip: Clip; pipOverlay: PipOverlayConfig; url: string }> => {
      const CHUNK_SIZE = 4 * 1024 * 1024;
      const { uploadId } = await request<{ uploadId: string }>(
        `/api/v1/clips/${clipId}/pip/upload/init`,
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

        const res = await fetchWithRetry(
          `/api/v1/clips/${clipId}/pip/upload/chunk?uploadId=${encodeURIComponent(uploadId)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/octet-stream' },
            body: blob,
          },
          5
        );

        if (!res.ok) {
          const errData = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(
            errData.error || `Erro ao enviar bloco do vídeo PiP (HTTP ${res.status}).`
          );
        }

        offset = end;
        if (onProgress) {
          onProgress(Math.min(96, Math.round((offset / Math.max(1, file.size)) * 96)));
        }
      }

      const result = await request<{
        clip: Clip;
        pipOverlay: PipOverlayConfig;
        url: string;
      }>(`/api/v1/clips/${clipId}/pip/upload/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uploadId }),
      });

      invalidateCachePrefix('/api/v1/projects');
      invalidateCachePrefix('/api/v1/clips');
      if (onProgress) onProgress(100);
      return result;
    },
    getDownloadUrl: (
      id: string,
      opts?: {
        subtitleSource?: 'auto' | 'original' | 'translated' | 'bilingual';
        audioMode?: 'auto' | 'original' | 'dubbed';
        language?: string;
        resolution?: TalkingExportResolution;
        fps?: ClipExportFrameRate;
        format?: ClipExportFormat;
        codec?: ClipExportCodec;
        quality?: ClipExportQuality;
        filename?: string;
      }
    ) => {
      const params = new URLSearchParams();
      if (opts?.subtitleSource) params.set('subtitleSource', opts.subtitleSource);
      if (opts?.audioMode) params.set('audioMode', opts.audioMode);
      if (opts?.language) params.set('language', opts.language);
      if (opts?.resolution) params.set('resolution', opts.resolution);
      if (opts?.fps) params.set('fps', opts.fps);
      if (opts?.format) params.set('format', opts.format);
      if (opts?.codec) params.set('codec', opts.codec);
      if (opts?.quality) params.set('quality', opts.quality);
      if (opts?.filename) params.set('filename', opts.filename);
      const qs = params.toString();
      return `/api/v1/clips/${id}/download${qs ? `?${qs}` : ''}`;
    },
    cancelExport: (clipId: string, taskKey?: string) =>
      request<{ cancelled: boolean; cancelledTaskKeys: string[] }>(
        `/api/v1/clips/${encodeURIComponent(clipId)}/export/cancel`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(taskKey ? { taskKey } : {}),
        }
      ),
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
      const res = await fetchWithRetry(`/api/v1/clips/${clipId}/broll/upload`, {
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
    regenerateTitles: (id: string, payload?: { mode?: TitleToneMode; count?: number }) =>
      request<{ clip: Clip; titleGenerator: ClipTitleGeneratorState }>(`/api/v1/clips/${id}/regenerate-titles`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload ?? {}),
      }),
    generateTitles: (
      id: string,
      payload?: {
        mode?: TitleToneMode;
        count?: number;
        currentTitle?: string;
        attemptSeed?: number;
        applyRecommended?: boolean;
      }
    ) =>
      request<{ clip: Clip; titleGenerator: ClipTitleGeneratorState }>(`/api/v1/clips/${id}/titles/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload ?? {}),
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
    suggestSmartLayout: (
      id: string,
      payload:
        | SmartLayoutConfig['camera']
        | {
            camera?: SmartLayoutConfig['camera'];
            respectUserCameraBox?: boolean;
            preset?: SmartLayoutConfig['preset'];
            targetAspectRatio?: AspectRatio;
            allowedAiLayouts?: AiAvailableLayoutId[];
            fitCropRatio?: FitLayoutCropRatio;
            webcamRatio?: number;
            speakerTopRatio?: number;
            transitionDurationSec?: number;
            minDwellSec?: number;
            hysteresisMargin?: number;
            primaryFocus?: SmartLayoutConfig['primaryFocus'];
            manualOverrides?: SmartLayoutConfig['manualOverrides'];
            segmentRange?: { start: number; end: number };
          }
    ) => {
      const body =
        payload && 'x' in payload && 'width' in payload
          ? { camera: payload }
          : payload;
      return request<{ clip: Clip }>(`/api/v1/clips/${id}/suggest-smart-layout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    },
    delete: (id: string) =>
      request<{ deleted: boolean }>(`/api/v1/clips/${id}`, {
        method: 'DELETE',
      }),
    render: async (id: string): Promise<{ clip: Clip }> => {
      invalidateCachePrefix('/api/v1/projects');
      invalidateCachePrefix('/api/v1/clips');
      await prepareClipExportAndWait(id, { forceRender: true });
      const data = await dedupedGet<{
        clip: Clip;
        media: MediaFile | null;
        transcript: Transcript | null;
      }>(`/api/v1/clips/${id}`, 0, true);
      return { clip: data.clip };
    },
  },

  media: {
    getFilmstrip: (
      id: string,
      options?: { start?: number; end?: number; count?: number; relativePath?: string }
    ) => {
      const params = new URLSearchParams();
      if (typeof options?.start === 'number' && Number.isFinite(options.start)) {
        params.set('start', options.start.toFixed(1));
      }
      if (typeof options?.end === 'number' && Number.isFinite(options.end)) {
        params.set('end', options.end.toFixed(1));
      }
      if (typeof options?.count === 'number' && Number.isFinite(options.count)) {
        params.set('count', String(Math.round(options.count)));
      }
      if (typeof options?.relativePath === 'string' && options.relativePath.trim().length > 0) {
        params.set('relativePath', options.relativePath.trim());
      }
      const qs = params.toString();
      return dedupedGet<{ frames: string[] }>(
        `/api/v1/media/${id}/filmstrip${qs ? `?${qs}` : ''}`,
        5 * 60 * 1000
      );
    },
  },

  music: {
    listLibrary: () =>
      dedupedGet<{ tracks: MusicLibraryTrack[] }>('/api/v1/music/library', 5 * 60 * 1000),
  },

  settings: {
    get: () => dedupedGet<{ settings: AppSettings }>('/api/v1/settings', 60 * 1000),
    update: (payload: Partial<AppSettings>) => {
      invalidateCachePrefix('/api/v1/settings');
      return request<{ settings: AppSettings }>('/api/v1/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    },
  },

  autoHook: {
    listTemplates: () =>
      dedupedGet<{ templates: Array<{ id: AutoHookStyleId; name: string; category: string; description: string }> }>(
        '/api/v1/autohook/templates',
        5 * 60 * 1000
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
      dedupedGet<{
        backends: {
          ffmpeg_adaptive: boolean;
          rnnoise: boolean;
          deepfilternet: boolean;
        };
      }>('/api/v1/enhance-audio/backends', 5 * 60 * 1000),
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
      dedupedGet<{ items: SfxLibraryClientItem[] }>(
        `/api/v1/sfx/library${category ? `?category=${encodeURIComponent(category)}` : ''}`,
        5 * 60 * 1000
      ),
    upload: async (
      file: File,
      category: SfxCategory
    ): Promise<{ item: SfxLibraryClientItem | null }> => {
      const formData = new FormData();
      formData.append('audio', file);
      const res = await fetchWithRetry(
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
      invalidateCachePrefix('/api/v1/sfx/library');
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
      dedupedGet<{
        languages: LocalizationLanguageOption[];
        voiceProfiles: LocalizationVoiceProfileOption[];
        translationProviders: LocalizationProviderOption[];
        voiceProviders: LocalizationProviderOption[];
      }>('/api/v1/localization/catalog', 5 * 60 * 1000),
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

  downloadFile: (url: string, fallbackFilename: string) =>
    downloadFileFromApi(url, fallbackFilename),
};

const EXPORT_CHUNK_BYTES = 16 * 1024 * 1024;

async function extractResponseErrorMessage(
  res: Response,
  fallback: string
): Promise<string> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('application/json')) {
    const data = (await res.json().catch(() => null)) as { error?: string } | null;
    if (data?.error) return data.error;
  } else if (!contentType.includes('text/html')) {
    const text = (await res.text().catch(() => '')).trim();
    if (text && text.length <= 240 && !text.startsWith('<')) {
      return text;
    }
  }
  if (res.status === 429) {
    return 'Muitas requisições em sequência no servidor (HTTP 429). Aguarde cerca de 1 minuto e tente exportar novamente.';
  }
  return fallback;
}

function parseDownloadFilename(
  disposition: string | null,
  fallbackFilename: string
): string {
  if (!disposition) return fallbackFilename;
  const utfMatch = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  const asciiMatch =
    disposition.match(/filename="([^"]+)"/i) ||
    disposition.match(/filename=([^;]+)/i);
  const rawName = utfMatch?.[1] || asciiMatch?.[1];
  if (!rawName) return fallbackFilename;
  try {
    return decodeURIComponent(rawName.trim()) || fallbackFilename;
  } catch {
    return rawName.trim() || fallbackFilename;
  }
}

function waitForExportViaSse(
  clipId: string,
  taskKey: string,
  inactivityTimeoutMs: number,
  onProgress?: (ev: { message?: string; progressPct?: number; updatedAt?: number }) => void,
  signal?: AbortSignal
): Promise<'ready' | 'fallback'> {
  if (signal?.aborted) {
    return Promise.reject(new ExportCancelledError());
  }
  if (typeof EventSource === 'undefined') {
    return Promise.resolve('fallback');
  }
  return new Promise((resolve, reject) => {
    const qs = taskKey ? `?taskKey=${encodeURIComponent(taskKey)}` : '';
    const source = new EventSource(
      `/api/v1/clips/${encodeURIComponent(clipId)}/export/events${qs}`
    );
    let settled = false;
    let timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      source.close();
      resolve('fallback');
    }, inactivityTimeoutMs);

    const onAbort = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      source.close();
      reject(new ExportCancelledError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    const resetInactivityTimer = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        source.close();
        resolve('fallback');
      }, inactivityTimeoutMs);
    };

    source.onmessage = (event) => {
      if (settled) return;
      resetInactivityTimer();
      try {
        const parsed = JSON.parse(event.data) as {
          status?: 'pending' | 'ready' | 'error' | 'cancelled';
          message?: string;
          progressPct?: number;
          error?: string;
          updatedAt?: number;
        };
        if (parsed.message || typeof parsed.progressPct === 'number' || typeof parsed.updatedAt === 'number') {
          onProgress?.({
            message: parsed.message,
            progressPct: parsed.progressPct,
            updatedAt: parsed.updatedAt,
          });
        }
        if (parsed.status === 'ready') {
          settled = true;
          window.clearTimeout(timer);
          signal?.removeEventListener('abort', onAbort);
          source.close();
          resolve('ready');
        } else if (parsed.status === 'cancelled') {
          settled = true;
          window.clearTimeout(timer);
          signal?.removeEventListener('abort', onAbort);
          source.close();
          reject(
            new ExportCancelledError(
              parsed.message || 'Exportação cancelada pelo usuário.'
            )
          );
        } else if (parsed.status === 'error') {
          settled = true;
          window.clearTimeout(timer);
          signal?.removeEventListener('abort', onAbort);
          source.close();
          reject(
            new Error(parsed.error || 'Falha ao preparar vídeo para exportação.')
          );
        }
      } catch {
        // Ignore malformed SSE event
      }
    };

    source.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      source.close();
      if (signal?.aborted) {
        reject(new ExportCancelledError());
        return;
      }
      resolve('fallback');
    };
  });
}

async function prepareClipExportAndWait(
  clipId: string,
  options?: {
    subtitleSource?: string;
    audioMode?: string;
    language?: string;
    resolution?: string;
    fps?: string;
    format?: string;
    codec?: string;
    quality?: string;
    forceRender?: boolean;
    onProgress?: (ev: { message?: string; progressPct?: number }) => void;
    onTaskKey?: (taskKey: string) => void;
    signal?: AbortSignal;
  }
): Promise<void> {
  const signal = options?.signal;
  if (signal?.aborted) {
    throw new ExportCancelledError();
  }
  options?.onProgress?.({
    message: 'Verificando alterações e iniciando renderização...',
    progressPct: 12,
  });
  const prepRes = await fetchWithRetry(
    `/api/v1/clips/${encodeURIComponent(clipId)}/export/prepare`,
    {
      method: 'POST',
      credentials: 'same-origin',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subtitleSource: options?.subtitleSource || undefined,
        audioMode: options?.audioMode || undefined,
        language: options?.language || undefined,
        resolution: options?.resolution || undefined,
        fps: options?.fps || undefined,
        format: options?.format || undefined,
        codec: options?.codec || undefined,
        quality: options?.quality || undefined,
        forceRender: options?.forceRender ? true : undefined,
      }),
    },
    8,
    ({ waitMs, status }) => {
      if (status === 429) {
        const secs = Math.max(1, Math.ceil(waitMs / 1000));
        options?.onProgress?.({
          message: `Limite temporário do servidor (429). Tentando novamente em ${secs}s...`,
          progressPct: 12,
        });
      }
    }
  );

  if (signal?.aborted) {
    throw new ExportCancelledError();
  }

  if (!prepRes.ok) {
    throw new Error(
      await extractResponseErrorMessage(
        prepRes,
        `Falha ao preparar exportação (HTTP ${prepRes.status}).`
      )
    );
  }

  const prepData = (await prepRes.json().catch(() => ({}))) as {
    status?: 'ready' | 'pending' | 'error' | 'cancelled';
    taskKey?: string;
    message?: string;
    progressPct?: number;
    error?: string;
    updatedAt?: number;
  };

  if (prepData.taskKey) {
    options?.onTaskKey?.(prepData.taskKey);
  }

  const startedAt = Date.now();
  let lastActivityAt = startedAt;
  let lastActivitySig = '';
  const recordActivityAndNotify = (ev: {
    message?: string;
    progressPct?: number;
    updatedAt?: number;
  }) => {
    if (signal?.aborted) return;
    const sig = `${ev.progressPct ?? ''}|${ev.message ?? ''}|${ev.updatedAt ?? ''}`;
    if (sig !== lastActivitySig) {
      lastActivitySig = sig;
      lastActivityAt = Date.now();
    }
    if (ev.message || typeof ev.progressPct === 'number') {
      options?.onProgress?.({
        message: ev.message,
        progressPct: ev.progressPct,
      });
    }
  };

  recordActivityAndNotify(prepData);

  if (prepData.status === 'ready') return;
  if (prepData.status === 'cancelled') {
    throw new ExportCancelledError(
      prepData.message || 'Exportação cancelada pelo usuário.'
    );
  }
  if (prepData.status === 'error') {
    throw new Error(prepData.error || 'Falha ao preparar vídeo para exportação.');
  }

  const taskKey = prepData.taskKey || '';
  const stallTimeoutMs = 8 * 60 * 1000;
  const hardCeilingMs = 45 * 60 * 1000;

  // Prefer single persistent SSE stream to avoid tripping proxy HTTP 429 rate limits
  const sseOutcome = await waitForExportViaSse(
    clipId,
    taskKey,
    stallTimeoutMs,
    recordActivityAndNotify,
    signal
  );
  if (sseOutcome === 'ready') {
    return;
  }

  // Calm fallback polling (every 5s) with built-in 429/5xx backoff
  let consecutive429 = 0;
  while (
    Date.now() - lastActivityAt < stallTimeoutMs &&
    Date.now() - startedAt < hardCeilingMs
  ) {
    if (signal?.aborted) {
      throw new ExportCancelledError();
    }
    const cooldownRemaining = rateLimitCooldownUntil - Date.now();
    await sleepMs(
      Math.max(5000, cooldownRemaining > 0 ? cooldownRemaining : 0),
      signal
    );

    const qs = taskKey ? `?taskKey=${encodeURIComponent(taskKey)}` : '';
    let statusRes: Response;
    await acquireRequestSlot();
    try {
      statusRes = await fetch(
        `/api/v1/clips/${encodeURIComponent(clipId)}/export/status${qs}`,
        { credentials: 'same-origin', signal }
      );
    } catch (err) {
      if (isExportCancelledError(err) || signal?.aborted) {
        throw new ExportCancelledError();
      }
      await sleepMs(4000, signal);
      continue;
    } finally {
      releaseRequestSlot();
    }

    if (
      statusRes.status === 429 ||
      statusRes.status === 502 ||
      statusRes.status === 503 ||
      statusRes.status === 504
    ) {
      consecutive429++;
      const retryAfter = parseRetryAfterMs(statusRes);
      const waitMs =
        retryAfter ?? Math.min(30000, 6000 * Math.pow(1.5, Math.min(4, consecutive429)));
      if (statusRes.status === 429) {
        rateLimitCooldownUntil = Math.max(
          rateLimitCooldownUntil,
          Date.now() + waitMs
        );
      }
      await statusRes.body?.cancel().catch(() => undefined);
      await sleepMs(waitMs, signal);
      continue;
    }
    consecutive429 = 0;

    if (!statusRes.ok) {
      throw new Error(
        await extractResponseErrorMessage(
          statusRes,
          `Falha ao verificar status da exportação (HTTP ${statusRes.status}).`
        )
      );
    }

    const statusData = (await statusRes.json().catch(() => ({}))) as {
      status?: 'ready' | 'pending' | 'error' | 'cancelled';
      message?: string;
      progressPct?: number;
      error?: string;
      updatedAt?: number;
    };

    recordActivityAndNotify(statusData);

    if (statusData.status === 'ready') {
      return;
    }
    if (statusData.status === 'cancelled') {
      throw new ExportCancelledError(
        statusData.message || 'Exportação cancelada pelo usuário.'
      );
    }
    if (statusData.status === 'error') {
      throw new Error(
        statusData.error || 'Falha ao preparar vídeo para exportação.'
      );
    }
  }

  throw new Error('Tempo limite excedido ao preparar vídeo para exportação.');
}

async function fetchBinaryChunkWithRetry(
  url: string,
  rangeHeader?: string,
  maxRetries = 6,
  signal?: AbortSignal
): Promise<Response> {
  const headers = rangeHeader ? { Range: rangeHeader } : undefined;
  for (let attempt = 0; ; attempt++) {
    if (signal?.aborted) {
      throw new ExportCancelledError();
    }
    const res = await fetchWithRetry(
      url,
      {
        credentials: 'same-origin',
        headers,
        signal,
      },
      6
    );
    const isTransient =
      res.status === 429 ||
      res.status === 500 ||
      res.status === 502 ||
      res.status === 503 ||
      res.status === 504;
    if (isTransient && attempt < maxRetries) {
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (res.status === 429 || !contentType.includes('application/json')) {
        const retryAfter = parseRetryAfterMs(res);
        const waitMs =
          retryAfter ?? Math.min(25000, 1500 * Math.pow(2, attempt));
        if (res.status === 429) {
          rateLimitCooldownUntil = Math.max(
            rateLimitCooldownUntil,
            Date.now() + waitMs
          );
        }
        await res.body?.cancel().catch(() => undefined);
        await sleepMs(waitMs, signal);
        continue;
      }
    }
    return res;
  }
}

export interface DownloadFileOptions {
  onProgress?: (ev: { message?: string; progressPct?: number }) => void;
  signal?: AbortSignal;
  onTaskKey?: (taskKey: string) => void;
}

export async function downloadFileFromApi(
  url: string,
  fallbackFilename: string,
  onProgressOrOptions?:
    | ((ev: { message?: string; progressPct?: number }) => void)
    | DownloadFileOptions
): Promise<void> {
  const opts: DownloadFileOptions =
    typeof onProgressOrOptions === 'function'
      ? { onProgress: onProgressOrOptions }
      : (onProgressOrOptions ?? {});
  const { onProgress, signal, onTaskKey } = opts;

  if (signal?.aborted) {
    throw new ExportCancelledError();
  }

  const downloadMatch = url.match(
    /^\/api\/v1\/clips\/([^/?]+)\/download(?:\?(.*))?$/
  );
  if (downloadMatch) {
    const clipId = decodeURIComponent(downloadMatch[1]);
    const params = new URLSearchParams(downloadMatch[2] || '');
    await prepareClipExportAndWait(clipId, {
      subtitleSource: params.get('subtitleSource') || undefined,
      audioMode: params.get('audioMode') || undefined,
      language: params.get('language') || undefined,
      resolution: params.get('resolution') || undefined,
      fps: params.get('fps') || undefined,
      format: params.get('format') || undefined,
      codec: params.get('codec') || undefined,
      quality: params.get('quality') || undefined,
      onProgress,
      onTaskKey,
      signal,
    });
  }

  if (signal?.aborted) {
    throw new ExportCancelledError();
  }

  onProgress?.({ message: 'Baixando arquivo final...', progressPct: 86 });

  const supportsRangeChunks = /^\/api\/v1\/clips\/[^/?]+\/(?:download|stream)(?:\?|$)/.test(
    url
  );

  const firstRes = await fetchBinaryChunkWithRetry(
    url,
    supportsRangeChunks ? `bytes=0-${EXPORT_CHUNK_BYTES - 1}` : undefined,
    6,
    signal
  );
  const firstContentType = (firstRes.headers.get('content-type') || '').toLowerCase();

  if (!firstRes.ok) {
    throw new Error(
      await extractResponseErrorMessage(
        firstRes,
        `Falha ao exportar arquivo (HTTP ${firstRes.status}).`
      )
    );
  }

  if (firstContentType.includes('text/html')) {
    throw new Error(
      'O servidor retornou HTML em vez do vídeo. Tente exportar novamente.'
    );
  }

  const filename = parseDownloadFilename(
    firstRes.headers.get('content-disposition'),
    fallbackFilename
  );

  let blob: Blob;
  const contentRange = firstRes.headers.get('content-range');
  const rangeMatch =
    firstRes.status === 206 && contentRange
      ? contentRange.match(/^bytes\s+(\d+)-(\d+)\/(\d+)$/i)
      : null;

  if (rangeMatch) {
    const chunkEnd = Number(rangeMatch[2]);
    const totalBytes = Number(rangeMatch[3]);
    const mimeType =
      firstRes.headers.get('content-type')?.split(';')[0]?.trim() || 'video/mp4';
    const chunks: Blob[] = [await firstRes.blob()];

    let offset = chunkEnd + 1;
    while (offset < totalBytes) {
      if (signal?.aborted) {
        throw new ExportCancelledError();
      }
      const pct = Math.min(98, 86 + Math.round((offset / Math.max(1, totalBytes)) * 12));
      onProgress?.({ message: 'Baixando arquivo final...', progressPct: pct });
      await sleepMs(120, signal);
      const nextEnd = Math.min(totalBytes - 1, offset + EXPORT_CHUNK_BYTES - 1);
      const chunkRes = await fetchBinaryChunkWithRetry(
        url,
        `bytes=${offset}-${nextEnd}`,
        6,
        signal
      );
      if (!chunkRes.ok) {
        throw new Error(
          await extractResponseErrorMessage(
            chunkRes,
            `Falha ao baixar parte do arquivo (HTTP ${chunkRes.status}).`
          )
        );
      }
      const chunkContentType = (chunkRes.headers.get('content-type') || '').toLowerCase();
      if (chunkContentType.includes('text/html')) {
        throw new Error(
          'O servidor interrompeu a transferência do vídeo. Tente exportar novamente.'
        );
      }

      const nextRange = chunkRes.headers.get('content-range');
      const nextMatch =
        chunkRes.status === 206 && nextRange
          ? nextRange.match(/^bytes\s+(\d+)-(\d+)\/(\d+)$/i)
          : null;
      const chunkBlob = await chunkRes.blob();
      if (chunkBlob.size === 0) {
        throw new Error('Transferência interrompida: bloco vazio recebido do servidor.');
      }
      chunks.push(chunkBlob);
      offset = nextMatch ? Number(nextMatch[2]) + 1 : offset + chunkBlob.size;
    }

    blob = new Blob(chunks, { type: mimeType });
  } else {
    blob = await firstRes.blob();
  }

  if (signal?.aborted) {
    throw new ExportCancelledError();
  }

  if (blob.size === 0) {
    throw new Error('O arquivo exportado está vazio.');
  }
  onProgress?.({ message: 'Exportação concluída!', progressPct: 100 });
  const blobUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);
  }
}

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

export function formatEtaLabel(etaSeconds?: number | null): string {
  if (typeof etaSeconds !== 'number' || !Number.isFinite(etaSeconds) || etaSeconds <= 0) {
    return '';
  }
  if (etaSeconds < 60) {
    return 'ETA < 1 min';
  }
  const mins = Math.ceil(etaSeconds / 60);
  return `ETA ~${mins} min`;
}

export function formatJobProgressWithEta(job: Pick<ProcessingJob, 'progress' | 'etaSeconds' | 'status'>): string {
  const pct = Math.max(0, Math.min(100, Math.round(job.progress ?? 0)));
  if (job.status === 'completed') return '100%';
  const eta = formatEtaLabel(job.etaSeconds);
  return eta ? `${pct}% (${eta})` : `${pct}%`;
}

export function getThumbnailUrl(relativePath?: string): string | undefined {
  if (!relativePath) return undefined;
  const parts = relativePath.replace(/\\/g, '/').split('/');
  if (parts.length >= 3 && parts[0] === 'thumbnails') {
    return `/api/v1/thumbnails/${parts[1]}/${parts[2]}`;
  }
  return undefined;
}

export function getMediaLibraryAssetUrl(
  relativePath?: string,
  primaryMediaId?: string
): string | undefined {
  if (!relativePath) return undefined;
  const normalized = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  const parts = normalized.split('/');
  if (parts.length >= 3 && parts[0] === 'media_library') {
    return `/api/v1/media-library/${parts[1]}/${parts[2]}`;
  }
  if (parts.length >= 3 && parts[0] === 'broll_assets') {
    return `/api/v1/broll/${parts[1]}/${parts[2]}`;
  }
  if (parts.length >= 3 && parts[0] === 'pip_assets') {
    return `/api/v1/pip/${parts[1]}/${parts[2]}`;
  }
  if (parts.length >= 3 && parts[0] === 'originals' && primaryMediaId) {
    return `/api/v1/media/${primaryMediaId}/stream`;
  }
  return undefined;
}

export const mediaLibraryApi = {
  list: (projectId: string, force = false) =>
    dedupedGet<{ items: MediaLibraryItem[] }>(
      `/api/v1/projects/${projectId}/media-library`,
      15000,
      force
    ),
  upload: async (
    projectId: string,
    file: File,
    onProgress?: (percent: number) => void
  ): Promise<{ item: MediaLibraryItem }> => {
    const CHUNK_SIZE = 4 * 1024 * 1024;
    const { uploadId } = await request<{ uploadId: string }>(
      `/api/v1/projects/${projectId}/media-library/upload/init`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: file.name,
          mimeType: file.type,
          sizeBytes: file.size,
        }),
      }
    );

    let offset = 0;
    while (offset < file.size) {
      const end = Math.min(file.size, offset + CHUNK_SIZE);
      const blob = file.slice(offset, end);
      const res = await fetchWithRetry(
        `/api/v1/projects/${projectId}/media-library/upload/chunk?uploadId=${encodeURIComponent(uploadId)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: blob,
        },
        5
      );
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(
          errData.error || `Erro ao enviar bloco de mídia (HTTP ${res.status}).`
        );
      }
      offset = end;
      if (onProgress) {
        onProgress(Math.min(96, Math.round((offset / Math.max(1, file.size)) * 96)));
      }
    }

    const result = await request<{ item: MediaLibraryItem }>(
      `/api/v1/projects/${projectId}/media-library/upload/complete`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uploadId }),
      }
    );
    invalidateCachePrefix(`/api/v1/projects/${projectId}/media-library`);
    if (onProgress) onProgress(100);
    return result;
  },
  delete: (projectId: string, itemId: string) => {
    invalidateCachePrefix(`/api/v1/projects/${projectId}/media-library`);
    return request<{ deleted: boolean }>(
      `/api/v1/projects/${projectId}/media-library/${itemId}`,
      { method: 'DELETE' }
    );
  },
};
