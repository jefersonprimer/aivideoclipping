import { execFile } from 'child_process';
import crypto from 'crypto';
import { EventEmitter } from 'events';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { promisify } from 'util';
import {
  analyzeAudioEnergyForClips,
  analyzeTranscriptForClips,
} from './ai.ts';
import {
  createDefaultCaptionTranslationConfig,
  generateCaptionTranslationForClip,
  resolveClipExportTranscriptSegments,
} from './localization/CaptionTranslationService.ts';
import { normalizeLanguageCode } from './localization/LanguageCatalog.ts';
import {
  createDefaultVoiceDubbingConfig,
  generateVoiceDubbingForClip,
  remixExistingDubbingMaster,
} from './localization/VoiceDubbingService.ts';
import {
  execFfmpegWithProgress,
  ExportCancelledError,
  extractAudio,
  extractThumbnail,
  generateAssContent,
  isExportCancelledError,
  probeVideo,
  renderClipVideo,
} from './ffmpeg.ts';
import {
  applyTimelineMediaComposition,
  clipHasTimelineMedia,
  probeMediaLibraryAsset,
} from './timelineMedia.ts';
import { isPipSwapActive } from '../src/lib/pipSwapLayout.ts';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';
import { detectSplitScreenTracks } from './splitScreen.ts';
import { analyzeAdaptiveFraming, type AdaptiveFramingPlan } from './adaptiveFraming.ts';
import { localSpeakerProvider } from './providers.ts';
import { createDefaultSmartLayout, suggestSmartLayout } from './smartLayout.ts';
import {
  applySpeakerLabelsToSegments,
  transcribeMediaRangeWithCache,
} from './core/AudioTranscriptionService.ts';
import { analyzeGamingContent } from './gaming/GamingContentAnalyzer.ts';
import { rankGamingMoments } from './gaming/GamingMomentRanker.ts';
import { generateGamingClipBoundaries } from './gaming/GamingClipGenerator.ts';
import { generateGamingMetadata } from './gaming/GamingMetadataGenerator.ts';
import { buildSmartGamingLayout } from './gaming/SmartGamingLayout.ts';
import { generateLongVideoCandidates } from './longvideo/ClipGenerationService.ts';
import { generateTalkingEditCandidates } from './talking/TalkingEditPipelineService.ts';
import { getKeptIntervals, remapSegmentsAfterCuts } from './talking/SmartCutEngine.ts';
import { buildTalkingEditAssContent } from './talking/CaptionEngine.ts';
import { renderTalkingEditVideo, resolveExportDimensions } from './talking/TalkingVideoRenderer.ts';
import { prepareAutoHookForClip } from './autohook/AutoHookCompositionService.ts';
import { sanitizeAutoHookConfig } from './autohook/HookTemplateEngine.ts';
import { prepareMotionGraphicsForClip } from './motiongraphics/MotionGraphicsRenderer.ts';
import { sanitizeMotionGraphicsConfig } from './motiongraphics/MotionTemplateEngine.ts';
import { analyzeSpeechCleanupForClip } from './speechcleanup/SpeechCleanupAnalyzer.ts';
import { remapTranscriptWithSpeechCleanup } from './speechcleanup/SpeechEditTimeline.ts';
import {
  createDefaultSpeechCleanupConfig,
  syncTalkingEditFromSpeechCleanup,
} from './speechcleanup/TranscriptChangeTracker.ts';
import { analyzeTranscriptForAiEmojis } from './aiemoji/AiEmojiAnalyzer.ts';
import { createDefaultAiEmojiConfig } from './aiemoji/EmojiCategoryCatalog.ts';
import type { EmojiOverlayPlacement } from './aiemoji/EmojiOverlayPlanner.ts';
import { createDefaultEnhanceAudioConfig } from './audioenhance/AudioAnalyzer.ts';
import { ensureEnhancedAudioForClip } from './audioenhance/EnhanceAudioService.ts';
import { analyzeVideoForAutoSfx } from './autosfx/AutoSfxAnalyzer.ts';
import {
  createDefaultAutoSfxConfig,
  selectAutoSfxEvents,
} from './autosfx/AutoSfxSelectionService.ts';
import { listSfxLibrary } from './autosfx/SfxLibraryService.ts';
import { analyzeClipForAutoZoom } from './autozoom/AutoZoomAnalyzer.ts';
import {
  createDefaultAutoZoomConfig,
  generateAutoZoomKeyframes,
} from './autozoom/AutoZoomKeyframeService.ts';
import {
  buildAdaptiveFramingFromUnifiedTracking,
  type UnifiedTrackingResult,
} from './autozoom/UnifiedTrackingService.ts';
import { analyzeClipForAutoTransitions } from './autotransitions/AutoTransitionsAnalyzer.ts';
import {
  createDefaultAutoTransitionConfig,
  selectAutoTransitions,
} from './autotransitions/AutoTransitionsSelectionService.ts';
import { analyzeClipForAutoColor } from './autocolor/AutoColorAnalyzer.ts';
import { createDefaultAutoColorConfig } from './autocolor/AutoColorSelectionService.ts';
import { generateTitlesForClip } from './titles/TitleGeneratorService.ts';
import { db, storage } from './storage.ts';
import type {
  AiAvailableLayoutId,
  AiEmojiConfig,
  AspectRatio,
  AutoSfxConfig,
  AutoTransitionConfig,
  AutoZoomConfig,
  Clip,
  ClipExportCodec,
  ClipExportFormat,
  ClipExportFrameRate,
  ClipExportOptions,
  ClipExportQuality,
  ClipTitleGeneratorState,
  EnhanceAudioConfig,
  FramingMode,
  GamingClipMetadata,
  LongVideoClipMetadata,
  MediaFile,
  ProcessOptions,
  ProcessingJob,
  Project,
  SmartCropMode,
  SmartLayoutConfig,
  SpeechCleanupConfig,
  SplitScreenConfig,
  TalkingEditClipMetadata,
  TalkingExportResolution,
  Transcript,
  TranscriptSegment,
} from './types.ts';

const jobEmitter = new EventEmitter();
jobEmitter.setMaxListeners(100);

const cancelledJobIds = new Set<string>();

function systemCpuTimes(): Array<{ busy: number; total: number }> {
  return os.cpus().map(({ times }) => ({
    busy: Object.values(times).reduce((sum, value) => sum + value, 0) - times.idle,
    total: Object.values(times).reduce((sum, value) => sum + value, 0),
  }));
}

async function withStageMetrics<T>(jobId: string, stage: string, action: () => Promise<T>): Promise<T> {
  const startedAt = Date.now();
  const cpuStarted = process.cpuUsage();
  const systemCpuStarted = systemCpuTimes();
  try {
    return await action();
  } finally {
    const elapsedMs = Date.now() - startedAt;
    const cpu = process.cpuUsage(cpuStarted);
    const cpuPercent = elapsedMs > 0 ? ((cpu.user + cpu.system) / (elapsedMs * 1000)) * 100 : 0;
    const systemCpuEnded = systemCpuTimes();
    const systemCpuPercent = systemCpuStarted.reduce((sum, before, index) => {
      const after = systemCpuEnded[index] ?? before;
      const totalDelta = after.total - before.total;
      const busyDelta = after.busy - before.busy;
      return sum + (totalDelta > 0 ? (busyDelta / totalDelta) * 100 : 0);
    }, 0) / Math.max(1, systemCpuStarted.length);
    const memory = process.memoryUsage();
    console.info(
      `[recursos] job=${jobId} etapa="${stage}" tempo=${(elapsedMs / 1000).toFixed(2)}s ` +
      `cpu_app=${cpuPercent.toFixed(1)}% cpu_sistema=${systemCpuPercent.toFixed(1)}% rss_app=${(memory.rss / 1024 / 1024).toFixed(0)}MB ` +
      `heap_app=${(memory.heapUsed / 1024 / 1024).toFixed(0)}MB ram_disponivel=${(os.freemem() / 1024 / 1024).toFixed(0)}MB`,
    );
  }
}

function applySpeakerLabels(
  segments: TranscriptSegment[],
  turns: Array<{ start: number; end: number; speaker: string }>
): void {
  for (const segment of segments) {
    const overlaps = turns.map((turn) => ({
      speaker: turn.speaker,
      overlap: Math.max(0, Math.min(segment.end, turn.end) - Math.max(segment.start, turn.start)),
    })).filter((match) => match.overlap >= Math.min(0.12, (segment.end - segment.start) * 0.2))
      .sort((a, b) => b.overlap - a.overlap);
    if (!overlaps.length) continue;
    segment.speakers = [...new Set(overlaps.map((match) => match.speaker))];
    if (segment.speakers.length === 1) segment.speaker = segment.speakers[0];
    else delete segment.speaker;
  }
}

export function subscribeToJob(
  jobId: string,
  listener: (job: ProcessingJob) => void
): () => void {
  const eventName = `job:${jobId}`;
  jobEmitter.on(eventName, listener);
  return () => {
    jobEmitter.off(eventName, listener);
  };
}

export function subscribeToAllJobs(
  listener: (job: ProcessingJob) => void
): () => void {
  jobEmitter.on('job:any', listener);
  return () => {
    jobEmitter.off('job:any', listener);
  };
}

function estimateInitialJobDurationSec(
  media: MediaFile,
  options: ProcessOptions
): number {
  const sourceStart = Math.max(0, options.sourceStartTime ?? 0);
  const sourceEnd = Math.max(sourceStart + 2, options.sourceEndTime ?? media.durationSec);
  const sourceDuration = Math.max(2, sourceEnd - sourceStart);
  const targetClips = Math.max(1, options.targetClips ?? 5);

  const txCost = media.hasAudio
    ? Math.min(240, Math.max(6, sourceDuration * 0.14))
    : 0;
  const analysisCost =
    8 +
    Math.min(60, sourceDuration * 0.04) +
    (options.framingMode === 'smart_layout' ? targetClips * 3.5 : targetClips * 1.2);
  const perClipRenderCost =
    (options.framingMode === 'smart_layout' ? 9 : 5) +
    (options.enhancements?.enhanceAudio ? 2 : 0) +
    (options.enhancements?.autoZoom ? 2 : 0) +
    (options.enhancements?.speechCleanup ? 2 : 0) +
    (options.enhancements?.voiceDubbing ? 4 : 0);

  return Math.max(12, Math.round(4 + txCost + analysisCost + targetClips * perClipRenderCost));
}

function computeJobEtaSeconds(job: ProcessingJob): number | null {
  if (
    job.status === 'completed' ||
    job.status === 'failed' ||
    job.status === 'cancelled'
  ) {
    return 0;
  }

  const baselineTotal = Math.max(12, job.estimatedTotalSeconds ?? 90);
  const startMs = Date.parse(job.startedAt ?? job.createdAt);
  const elapsedSec = Number.isFinite(startMs)
    ? Math.max(0.5, (Date.now() - startMs) / 1000)
    : 1;

  if (job.progress <= 5) {
    return Math.max(4, Math.round(baselineTotal - elapsedSec));
  }
  if (job.progress >= 99) {
    return 2;
  }

  const observedTotal = elapsedSec / (job.progress / 100);
  const alpha = Math.min(0.85, Math.max(0, (job.progress - 6) / 55));
  const blendedTotal = baselineTotal * (1 - alpha) + observedTotal * alpha;
  return Math.max(2, Math.round(blendedTotal - elapsedSec));
}

function updateJob(
  job: ProcessingJob,
  patch: Partial<ProcessingJob>
): ProcessingJob {
  Object.assign(job, patch);
  job.etaSeconds = computeJobEtaSeconds(job);
  const projectStillExists = db.get().projects.some((p) => p.id === job.projectId);
  db.commit();
  const snapshot = { ...job };
  jobEmitter.emit(`job:${job.id}`, snapshot);
  jobEmitter.emit('job:any', snapshot);
  if (projectStillExists) {
    const cpRel = path.join('job_checkpoints', job.projectId, `${job.id}.json`);
    void storage
      .saveBuffer(
        cpRel,
        Buffer.from(
          JSON.stringify({
            jobId: job.id,
            projectId: job.projectId,
            status: job.status,
            progress: job.progress,
            message: job.message,
            etaSeconds: job.etaSeconds,
            updatedAt: new Date().toISOString(),
          }),
          'utf-8'
        )
      )
      .catch(() => undefined);
  }
  return job;
}

function checkCancelled(jobId: string): void {
  if (cancelledJobIds.has(jobId)) {
    throw new Error('__JOB_CANCELLED__');
  }
}

export function cancelJob(jobId: string): ProcessingJob | undefined {
  const job = db.get().jobs.find((j) => j.id === jobId);
  if (!job) return undefined;

  if (
    job.status === 'completed' ||
    job.status === 'failed' ||
    job.status === 'cancelled'
  ) {
    return job;
  }

  cancelledJobIds.add(jobId);
  return updateJob(job, {
    status: 'cancelled',
    message: 'Cancelado pelo usuário.',
    completedAt: new Date().toISOString(),
  });
}

export function startProcessingJob(
  project: Project,
  media: MediaFile,
  options: ProcessOptions
): ProcessingJob {
  const state = db.get();
  const existingRunning = state.jobs.find(
    (j) =>
      j.projectId === project.id &&
      !['completed', 'failed', 'cancelled'].includes(j.status)
  );
  if (existingRunning) {
    return existingRunning;
  }

  const estimatedTotalSeconds = estimateInitialJobDurationSec(media, options);
  const job: ProcessingJob = {
    id: `job-${crypto.randomUUID().slice(0, 8)}`,
    projectId: project.id,
    mediaId: media.id,
    status: 'pending',
    progress: 0,
    message: 'Na fila de processamento...',
    etaSeconds: estimatedTotalSeconds,
    estimatedTotalSeconds,
    createdAt: new Date().toISOString(),
  };

  state.jobs.unshift(job);
  project.activeJobId = job.id;
  project.updatedAt = new Date().toISOString();
  db.commit();
  jobEmitter.emit('job:any', { ...job });

  // Execute asynchronously without blocking HTTP request
  void runPipeline(job, project, media, options);
  return job;
}

async function runPipeline(
  job: ProcessingJob,
  project: Project,
  media: MediaFile,
  options: ProcessOptions
): Promise<void> {
  const jobStartedAt = Date.now();
  const state = db.get();
  try {
    storage.ensureProjectDirs(project.id);
    updateJob(job, {
      status: 'validating',
      progress: 8,
      startedAt: new Date().toISOString(),
      message: 'Validando arquivo de vídeo com FFprobe...',
    });

    const originalPath = storage.getFilePath(media.relativePath);
    if (!fs.existsSync(originalPath)) {
      throw new Error('Arquivo de vídeo original não encontrado no disco.');
    }

    const probe = await withStageMetrics(job.id, 'validar mídia / ffprobe', () => probeVideo(originalPath));
    media.durationSec = probe.durationSec;
    media.width = probe.width;
    media.height = probe.height;
    media.fps = probe.fps;
    media.videoCodec = probe.videoCodec;
    media.audioCodec = probe.audioCodec;
    media.hasAudio = probe.hasAudio;
    db.commit();

    checkCancelled(job.id);
    const sourceStartTime = Math.max(0, Math.min(media.durationSec, options.sourceStartTime ?? 0));
    const sourceEndTime = Math.max(sourceStartTime + 2, Math.min(media.durationSec, options.sourceEndTime ?? media.durationSec));
    const sourceDuration = Math.max(2, sourceEndTime - sourceStartTime);

    let transcript: Transcript | undefined = state.transcripts.find(
      (t) => t.projectId === project.id && t.mediaId === media.id
    );
    let usedAudioEnergyFallback = false;
    let candidates: Array<{
      start: number;
      end: number;
      title: string;
      reason: string;
      score: number;
      aspectRatio?: AspectRatio;
      framingMode?: FramingMode;
      cropOffsetX?: number;
      smartCropMode?: SmartCropMode;
      splitScreen?: SplitScreenConfig;
      smartLayout?: SmartLayoutConfig;
      gaming?: GamingClipMetadata;
      longVideo?: LongVideoClipMetadata;
      talkingEdit?: TalkingEditClipMetadata;
      titleGenerator?: ClipTitleGeneratorState;
    }> = [];

    const isGamingMode = Boolean(options.gaming?.enabled);
    const isLongVideoMode = !isGamingMode && Boolean(options.longVideo?.enabled);
    const isTalkingEditMode =
      !isGamingMode && !isLongVideoMode && Boolean(options.talkingEdit?.enabled);

    if (media.hasAudio) {
      const txResult = await withStageMetrics(job.id, 'transcrição / cache compartilhado', () =>
        transcribeMediaRangeWithCache({
          projectId: project.id,
          mediaId: media.id,
          mediaPath: originalPath,
          hasAudio: media.hasAudio,
          language: project.language || 'pt-BR',
          startTime: sourceStartTime,
          endTime: sourceEndTime,
          onStatus: (progress, message) => {
            updateJob(job, { status: 'transcribing', progress, message });
          },
        })
      );
      transcript = txResult.transcript;

      if (txResult.workerOffline) {
        if (isGamingMode || isLongVideoMode || isTalkingEditMode) {
          console.warn(
            `[${isGamingMode ? 'gaming' : isLongVideoMode ? 'longvideo' : 'talking'}] Worker de transcrição offline; prosseguindo com análise multimodal audiovisual.`
          );
        } else {
          usedAudioEnergyFallback = true;
          updateJob(job, {
            status: 'analyzing',
            progress: 56,
            message: 'Worker de transcrição offline. Analisando picos de energia do áudio...',
          });
          const fallbackAudioPath = storage.getFilePath(
            path.join('audio', project.id, `.fallback-${crypto.randomUUID()}.mp3`)
          );
          try {
            await extractAudio(originalPath, fallbackAudioPath, sourceStartTime, sourceDuration);
            const energyCandidates = await withStageMetrics(job.id, 'analisar energia do áudio / ffmpeg', () =>
              analyzeAudioEnergyForClips(fallbackAudioPath, sourceDuration, {
                targetClips: options.targetClips,
                minDurationSec: options.minDurationSec,
                maxDurationSec: options.maxDurationSec,
              })
            );
            candidates = energyCandidates
              .map((item) => ({
                ...item,
                start: Number((item.start + sourceStartTime).toFixed(2)),
                end: Number((item.end + sourceStartTime).toFixed(2)),
              }))
              .filter(
                (item) =>
                  item.start >= sourceStartTime &&
                  item.end <= sourceEndTime &&
                  item.end > item.start
              );
          } finally {
            await fs.promises.unlink(fallbackAudioPath).catch(() => undefined);
          }
        }
      }
    }

    checkCancelled(job.id);

    const selectedSegments = (transcript?.segments ?? [])
      .filter((segment) => segment.end > sourceStartTime && segment.start < sourceEndTime)
      .map((segment) => {
        const start = Math.max(sourceStartTime, segment.start);
        const end = Math.min(sourceEndTime, segment.end);
        return {
          ...segment,
          start: start - sourceStartTime,
          end: end - sourceStartTime,
          words: segment.words
            .filter((word) => word.end > sourceStartTime && word.start < sourceEndTime)
            .map((word) => ({
              ...word,
              start: Math.max(sourceStartTime, word.start) - sourceStartTime,
              end: Math.min(sourceEndTime, word.end) - sourceStartTime,
            })),
        };
      });

    if (isGamingMode && options.gaming) {
      updateJob(job, {
        status: 'analyzing',
        progress: 52,
        message: 'Executando análise multimodal Gaming (áudio, facecam e gameplay)...',
      });

      const gamingConfig = options.gaming;
      const gamingAnalysis = await withStageMetrics(job.id, 'analisar conteúdo gaming multimodal', () =>
        analyzeGamingContent({
          projectId: project.id,
          mediaId: media.id,
          mediaPath: originalPath,
          hasAudio: media.hasAudio,
          startTime: sourceStartTime,
          endTime: sourceEndTime,
          segments: selectedSegments,
          useFacecamMode: gamingConfig.useFacecam,
          srcWidth: media.width,
          srcHeight: media.height,
        })
      );

      checkCancelled(job.id);

      const ranked = rankGamingMoments(gamingAnalysis, selectedSegments, {
        categories: gamingConfig.categories,
        intensity: gamingConfig.intensity,
        momentsPrompt: options.momentsPrompt,
      });

      const selectedGaming = generateGamingClipBoundaries(
        gamingAnalysis,
        ranked,
        selectedSegments,
        {
          targetClips: options.targetClips,
          durationPreset: gamingConfig.durationPreset,
          minDurationSec: options.minDurationSec,
          maxDurationSec: options.maxDurationSec,
          intensity: gamingConfig.intensity,
        }
      );

      for (let i = 0; i < selectedGaming.length; i++) {
        const sel = selectedGaming[i];
        const absStart = Number((sel.start + sourceStartTime).toFixed(2));
        const absEnd = Number((sel.end + sourceStartTime).toFixed(2));
        const meta = await generateGamingMetadata(sel, i, gamingAnalysis.contentType, {
          media,
          project,
          mediaPath: originalPath,
          allTranscriptSegments: transcript?.segments ?? [],
          absStart,
          absEnd,
        });
        const layout = buildSmartGamingLayout({
          analysis: gamingAnalysis,
          clipStart: absStart,
          clipEnd: absEnd,
          gamingConfig,
          segments: transcript?.segments ?? [],
        });

        candidates.push({
          start: absStart,
          end: absEnd,
          title: meta.title,
          reason: meta.reason,
          score: sel.viralityScore,
          titleGenerator: meta.titleGenerator,
          gaming: {
            category: sel.category,
            viralityScore: sel.viralityScore,
            viralityTier: sel.viralityTier,
            description: meta.description,
            hashtags: meta.hashtags,
            contentType: gamingAnalysis.contentType,
            layoutMode: layout.effectiveLayoutMode,
            audioPeakDb: sel.audioPeakDb,
            visualMotionScore: sel.visualMotionScore,
            facecamReactionScore: sel.facecamReactionScore,
          },
          smartLayout: layout.smartLayout,
        });
      }
    } else if (isLongVideoMode && options.longVideo) {
      updateJob(job, {
        status: 'analyzing',
        progress: 54,
        message: 'Analisando ganchos, contexto, áudio e cenas em todo o vídeo...',
      });

      const result = await withStageMetrics(job.id, 'analisar e gerar cortes Clip Long Video', () =>
        generateLongVideoCandidates({
          projectId: project.id,
          mediaId: media.id,
          mediaPath: originalPath,
          mediaWidth: media.width,
          mediaHeight: media.height,
          hasAudio: media.hasAudio,
          sourceStartTime,
          sourceEndTime,
          segments: selectedSegments,
          allTranscriptSegments: transcript?.segments ?? [],
          targetClips: options.targetClips,
          minDurationSec: options.minDurationSec,
          maxDurationSec: options.maxDurationSec,
          fallbackAspectRatio: options.aspectRatio,
          aiLayouts: options.aiLayouts,
          fitCropRatio: options.fitCropRatio,
          momentsPrompt: options.momentsPrompt,
          media,
          project,
          config: options.longVideo!,
        })
      );

      candidates = result.candidates;
    } else if (isTalkingEditMode && options.talkingEdit) {
      updateJob(job, {
        status: 'analyzing',
        progress: 54,
        message: 'Executando Auto-Edit (silêncios, vícios de fala, zoom, áudio e B-Roll)...',
      });

      const result = await withStageMetrics(job.id, 'analisar e editar Auto-Edit Talking Videos', () =>
        generateTalkingEditCandidates({
          projectId: project.id,
          mediaId: media.id,
          mediaPath: originalPath,
          mediaWidth: media.width,
          mediaHeight: media.height,
          hasAudio: media.hasAudio,
          language: project.language || 'pt-BR',
          sourceStartTime,
          sourceEndTime,
          targetClips: options.targetClips,
          minDurationSec: options.minDurationSec,
          maxDurationSec: options.maxDurationSec,
          aspectRatio: options.aspectRatio,
          framingMode: options.framingMode,
          aiLayouts: options.aiLayouts,
          fitCropRatio: options.fitCropRatio,
          momentsPrompt: options.momentsPrompt,
          segments: selectedSegments,
          allTranscriptSegments: transcript?.segments ?? [],
          config: options.talkingEdit!,
        })
      );

      candidates = result.candidates;
    } else if (!media.hasAudio) {
      updateJob(job, {
        status: 'analyzing',
        progress: 45,
        message: 'Vídeo sem faixa de áudio. Selecionando trechos visuais...',
      });

      const total = sourceDuration;
      const count = Math.max(
        1,
        Math.min(options.targetClips, Math.floor(total / Math.max(5, options.minDurationSec)))
      );
      const targetLen = Math.min(
        options.maxDurationSec,
        Math.max(options.minDurationSec, Math.floor((options.minDurationSec + options.maxDurationSec) / 2))
      );
      const step = total / count;

      for (let i = 0; i < count; i++) {
        const windowStart = i * step;
        const start = Number((sourceStartTime + Math.max(0, windowStart + Math.max(0, (step - targetLen) / 2))).toFixed(2));
        const end = Number(Math.min(sourceEndTime, start + Math.min(targetLen, step)).toFixed(2));
        if (end - start >= 2) {
          candidates.push({
            start,
            end,
            title: `Corte Visual ${i + 1}`,
            reason: 'Arquivo sem faixa de áudio; trecho visual selecionado automaticamente para ajuste manual.',
            score: 70,
          });
        }
      }

      if (candidates.length === 0) {
        candidates.push({
          start: sourceStartTime,
          end: Number(Math.min(sourceEndTime, sourceStartTime + options.maxDurationSec).toFixed(2)),
          title: 'Corte Visual Principal',
          reason: 'Arquivo sem faixa de áudio; trecho inicial selecionado automaticamente.',
          score: 70,
        });
      }
    } else if (!usedAudioEnergyFallback) {
      updateJob(job, {
        status: 'analyzing',
        progress: 56,
        message: 'Identificando os melhores momentos com gancho e conclusão...',
      });

      if (!transcript) {
        throw new Error('Transcrição indisponível para o trecho selecionado.');
      }

      const selectedCandidates = await withStageMetrics(job.id, 'selecionar momentos no trecho', () => analyzeTranscriptForClips(
        selectedSegments,
        sourceDuration,
        {
          targetClips: options.targetClips,
          minDurationSec: options.minDurationSec,
          maxDurationSec: options.maxDurationSec,
          language: project.language || 'pt-BR',
          prompt: options.momentsPrompt,
        }
      ));
      candidates = selectedCandidates.map((item) => ({
        ...item,
        start: Number((item.start + sourceStartTime).toFixed(2)),
        end: Number((item.end + sourceStartTime).toFixed(2)),
      })).filter((item) => item.start >= sourceStartTime && item.end <= sourceEndTime && item.end > item.start);
    }

    checkCancelled(job.id);

    updateJob(job, {
      status: 'generating',
      progress: 68,
      message: `${candidates.length} cortes selecionados. Preparando arquivos...`,
    });

    // Clear previous auto-generated clips for this project before saving new batch
    const oldClips = state.clips.filter((c) => c.projectId === project.id);
    for (const old of oldClips) {
      if (old.relativeVideoPath) storage.deleteFile(old.relativeVideoPath);
      if (old.relativeSubtitlePath) storage.deleteFile(old.relativeSubtitlePath);
      if (old.relativeThumbnailPath) storage.deleteFile(old.relativeThumbnailPath);
    }
    state.clips = state.clips.filter((c) => c.projectId !== project.id);

    const defaultFramingMode: FramingMode = isGamingMode ? 'smart_layout' : options.framingMode;
    const defaultAspectRatio: AspectRatio =
      defaultFramingMode === 'split_screen'
        ? '9:16'
        : options.aspectRatio;

    const shouldPrepareAutoHook = Boolean(
      options.autoHook?.enabled || options.talkingEdit?.hookGenerator?.enabled
    );
    const baseAutoHook = shouldPrepareAutoHook
      ? sanitizeAutoHookConfig({
          ...(options.autoHook ?? {}),
          enabled: options.autoHook?.enabled ?? Boolean(options.talkingEdit?.hookGenerator?.enabled),
        })
      : options.autoHook
        ? sanitizeAutoHookConfig(options.autoHook)
        : undefined;

    const moduleHint: 'clip_long_video' | 'gaming' | 'talking_edit' | 'standard' = isGamingMode
      ? 'gaming'
      : isTalkingEditMode
        ? 'talking_edit'
        : isLongVideoMode
          ? 'clip_long_video'
          : 'standard';

    const createdClips: Clip[] = [];
    const allowedAiLayouts = options.aiLayouts?.length ? options.aiLayouts : undefined;
    const totalCandidates = Math.max(1, candidates.length);
    for (let idx = 0; idx < candidates.length; idx++) {
      checkCancelled(job.id);
      const cand = candidates[idx];
      if (candidates.length > 1) {
        const prepPct = Math.min(69, 64 + Math.round(((idx + 0.5) / totalCandidates) * 5));
        updateJob(job, {
          status: 'generating',
          progress: prepPct,
          message: `Preparando composição e layout do corte ${idx + 1} de ${totalCandidates}...`,
        });
      }
      const id = `clip-${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      const framingMode = cand.framingMode ?? defaultFramingMode;
      const aspectRatio: AspectRatio =
        framingMode === 'split_screen'
          ? '9:16'
          : cand.aspectRatio ?? defaultAspectRatio;

      if (framingMode === 'smart_layout' && !cand.smartLayout) {
        try {
          cand.smartLayout = await suggestSmartLayout(
            originalPath,
            cand.start,
            cand.end,
            transcript?.segments ?? [],
            undefined,
            {
              preset: 'auto',
              targetAspectRatio: aspectRatio,
              allowedAiLayouts,
              fitCropRatio: options.fitCropRatio,
              hasAudio: media.hasAudio,
              srcWidth: media.width,
              srcHeight: media.height,
            }
          );
          cand.cropOffsetX = cand.smartLayout.intervals[0]?.focus?.x ?? cand.cropOffsetX ?? 0.5;
        } catch (slErr) {
          console.warn(
            'Análise automática Smart Layout ignorada:',
            slErr instanceof Error ? slErr.message : slErr
          );
        }
      }

      const selectedAiLayout: AiAvailableLayoutId | undefined = (() => {
        if (!allowedAiLayouts) return undefined;
        if (framingMode === 'center' || framingMode === 'manual') {
          if (allowedAiLayouts.includes('fit') && !allowedAiLayouts.includes('fill')) {
            return 'fit';
          }
          return allowedAiLayouts.includes('fill') ? 'fill' : allowedAiLayouts[0];
        }
        if (framingMode === 'split_screen') {
          if (allowedAiLayouts.includes('split')) return 'split';
          if (allowedAiLayouts.includes('three')) return 'three';
          if (allowedAiLayouts.includes('four')) return 'four';
        }
        const primaryMode = cand.smartLayout?.intervals?.[0]?.mode;
        if (
          (primaryMode === 'webcam_gameplay' || primaryMode === 'camera_full' || primaryMode === 'gameplay_full' || primaryMode === 'stacked') &&
          allowedAiLayouts.includes('gameplay')
        ) {
          return 'gameplay';
        }
        if (
          (primaryMode === 'speaker_content' || primaryMode === 'two_speakers_content') &&
          allowedAiLayouts.includes('screenshare')
        ) {
          return 'screenshare';
        }
        if (primaryMode === 'four_speakers' && allowedAiLayouts.includes('four')) {
          return 'four';
        }
        if (primaryMode === 'three_speakers' && allowedAiLayouts.includes('three')) {
          return 'three';
        }
        if (primaryMode === 'two_speakers' && allowedAiLayouts.includes('split')) {
          return 'split';
        }
        if (primaryMode === 'fit' && allowedAiLayouts.includes('fit')) {
          return 'fit';
        }
        if (primaryMode === 'single_speaker' && allowedAiLayouts.includes('fill')) {
          return 'fill';
        }
        return allowedAiLayouts[0];
      })();

      let preparedAutoHook = baseAutoHook ? { ...baseAutoHook } : undefined;
      if (shouldPrepareAutoHook && baseAutoHook) {
        try {
          preparedAutoHook = await prepareAutoHookForClip({
            mediaPath: originalPath,
            hasAudio: media.hasAudio,
            startTime: cand.start,
            endTime: cand.end,
            segments: transcript?.segments ?? [],
            aspectRatio,
            framingMode,
            subtitlePosition: options.subtitleStyle.position,
            subtitlesEnabled: options.subtitleStyle.enabled,
            moduleHint,
            baseConfig: baseAutoHook,
            seed: idx,
          });
        } catch (hookErr) {
          console.warn(
            'Preparação automática do Auto Hook ignorada:',
            hookErr instanceof Error ? hookErr.message : hookErr
          );
        }
      }

      const shouldPrepareMotion = Boolean(
        options.motionGraphics?.enabled || options.enhancements?.motionGraphics
      );
      let preparedMotion = options.motionGraphics
        ? sanitizeMotionGraphicsConfig(options.motionGraphics)
        : undefined;
      if (shouldPrepareMotion) {
        try {
          preparedMotion = prepareMotionGraphicsForClip({
            clipStart: cand.start,
            clipEnd: cand.end,
            segments: transcript?.segments ?? [],
            aspectRatio,
            framingMode,
            subtitleStyle: options.subtitleStyle,
            autoHook: preparedAutoHook,
            gamingMetadata: cand.gaming,
            longVideoMetadata: cand.longVideo,
            talkingMetadata: cand.talkingEdit,
            baseConfig: {
              ...(preparedMotion ?? {}),
              enabled: true,
            },
          });
        } catch (mgErr) {
          console.warn(
            'Preparação automática de Motion Graphics ignorada:',
            mgErr instanceof Error ? mgErr.message : mgErr
          );
        }
      }

      let preparedSpeechCleanup: SpeechCleanupConfig | undefined = options.speechCleanup
        ? createDefaultSpeechCleanupConfig(Math.max(0.5, cand.end - cand.start), options.speechCleanup)
        : undefined;
      const shouldPrepareSpeechCleanup = Boolean(
        options.speechCleanup?.enabled || options.enhancements?.speechCleanup
      );
      if (shouldPrepareSpeechCleanup) {
        try {
          preparedSpeechCleanup = await analyzeSpeechCleanupForClip({
            mediaPath: originalPath,
            hasAudio: media.hasAudio,
            clipStart: cand.start,
            clipEnd: cand.end,
            language: project.language || 'pt-BR',
            segments: transcript?.segments ?? [],
            config: {
              ...(preparedSpeechCleanup ?? {}),
              enabled: true,
              shortenPauses:
                options.speechCleanup?.shortenPauses ??
                options.enhancements?.speechCleanupMode !== 'noise_only',
              audioNoiseCleanup:
                options.speechCleanup?.audioNoiseCleanup ??
                Boolean(options.enhancements?.speechCleanup),
              audioNoiseMode:
                options.speechCleanup?.audioNoiseMode ??
                options.enhancements?.speechCleanupMode ??
                'pauses_and_noise',
            },
          });
        } catch (scErr) {
          console.warn(
            'Preparação automática do Speech Cleanup ignorada:',
            scErr instanceof Error ? scErr.message : scErr
          );
        }
      }

      const shouldPrepareAiEmojis = Boolean(
        options.enhancements?.aiEmojis || options.aiEmojiConfig?.enabled
      );
      let preparedAiEmojiConfig: AiEmojiConfig | undefined = options.aiEmojiConfig
        ? createDefaultAiEmojiConfig({
            ...options.aiEmojiConfig,
            enabled: shouldPrepareAiEmojis,
          })
        : shouldPrepareAiEmojis
          ? createDefaultAiEmojiConfig({ enabled: true })
          : undefined;

      if (shouldPrepareAiEmojis && transcript && transcript.segments.length > 0) {
        try {
          const emoResult = await analyzeTranscriptForAiEmojis({
            segments: transcript.segments,
            language: transcript.language || project.language || 'pt-BR',
            config: preparedAiEmojiConfig,
            clipStart: cand.start,
            clipEnd: cand.end,
          });
          transcript.segments = emoResult.segments;
          transcript.updatedAt = new Date().toISOString();
          preparedAiEmojiConfig = emoResult.config;
        } catch (emoErr) {
          console.warn(
            'Preparação automática de AI Emoji ignorada:',
            emoErr instanceof Error ? emoErr.message : emoErr
          );
        }
      }

      const shouldEnableEnhanceAudio = Boolean(
        (options.enhanceAudio?.enabled || options.enhancements?.enhanceAudio) && media.hasAudio
      );
      const preparedEnhanceAudio: EnhanceAudioConfig | undefined =
        options.enhanceAudio || shouldEnableEnhanceAudio
          ? createDefaultEnhanceAudioConfig({
              ...(options.enhanceAudio ?? {}),
              enabled: shouldEnableEnhanceAudio,
            })
          : undefined;

      const shouldEnableAutoSfx = Boolean(
        options.autoSfx?.enabled || options.enhancements?.autoSfx
      );
      const baseAutoSfx: AutoSfxConfig | undefined =
        options.autoSfx || shouldEnableAutoSfx
          ? createDefaultAutoSfxConfig({
              ...(options.autoSfx ?? {}),
              enabled: shouldEnableAutoSfx,
              style:
                options.autoSfx?.style ??
                (options.gaming?.enabled ? 'gaming' : 'balanced'),
            })
          : undefined;

      const shouldEnableAutoZoom = Boolean(
        options.autoZoom?.enabled || options.enhancements?.autoZoom
      );
      const baseAutoZoom: AutoZoomConfig | undefined =
        options.autoZoom || shouldEnableAutoZoom
          ? createDefaultAutoZoomConfig({
              ...(options.autoZoom ?? {}),
              enabled: shouldEnableAutoZoom,
            })
          : undefined;

      const shouldEnableAutoTransitions = Boolean(
        options.autoTransitions?.enabled || options.enhancements?.autoTransitions
      );
      const baseAutoTransitions: AutoTransitionConfig | undefined =
        options.autoTransitions || shouldEnableAutoTransitions
          ? createDefaultAutoTransitionConfig({
              ...(options.autoTransitions ?? {}),
              enabled: shouldEnableAutoTransitions,
            })
          : undefined;

      const shouldEnableAutoColor = Boolean(
        options.autoColor?.enabled || options.enhancements?.autoColorCorrection
      );
      const baseAutoColor =
        options.autoColor || shouldEnableAutoColor
          ? createDefaultAutoColorConfig({
              ...(options.autoColor ?? {}),
              enabled: shouldEnableAutoColor,
            })
          : undefined;

      const preparedCaptionTranslation =
        options.enhancements?.captionTranslation &&
        options.enhancements.captionTranslationLanguage
          ? createDefaultCaptionTranslationConfig({
              enabled: true,
              targetLanguage: normalizeLanguageCode(
                options.enhancements.captionTranslationLanguage,
                'en-US'
              ),
            })
          : undefined;

      const preparedVoiceDubbing =
        options.enhancements?.voiceDubbing &&
        options.enhancements.voiceDubbingLanguage &&
        media.hasAudio
          ? createDefaultVoiceDubbingConfig({
              enabled: true,
              targetLanguage: normalizeLanguageCode(
                options.enhancements.voiceDubbingLanguage,
                'en-US'
              ),
              voiceCloning: false,
              voiceProfile: 'creator_studio',
            })
          : undefined;

      const nextClip: Clip = {
        id,
        projectId: project.id,
        mediaId: media.id,
        title: cand.title,
        reason: cand.reason,
        score: cand.score,
        startTime: cand.start,
        endTime: cand.end,
        aspectRatio,
        framingMode,
        cropOffsetX: cand.cropOffsetX ?? 0.5,
        aiLayouts: allowedAiLayouts,
        selectedAiLayout,
        fitCropRatio: options.fitCropRatio ?? 'original',
        splitScreen: cand.splitScreen,
        smartLayout: cand.smartLayout,
        smartCropMode: cand.smartCropMode,
        gaming: cand.gaming,
        longVideo: cand.longVideo,
        talkingEdit: cand.talkingEdit,
        titleGenerator: cand.titleGenerator,
        autoHook: preparedAutoHook,
        motionGraphics: preparedMotion,
        speechCleanup: preparedSpeechCleanup,
        aiEmojiConfig: preparedAiEmojiConfig,
        enhanceAudio: preparedEnhanceAudio,
        autoSfx: baseAutoSfx,
        autoZoom: baseAutoZoom,
        autoTransitions: baseAutoTransitions,
        autoColor: baseAutoColor,
        voiceDubbing: preparedVoiceDubbing,
        captionTranslation: preparedCaptionTranslation,
        enhancements: options.enhancements ? { ...options.enhancements } : undefined,
        subtitleStyle: { ...options.subtitleStyle },
        renderStatus: 'rendering',
        createdAt: now,
        updatedAt: now,
      };
      if (!nextClip.titleGenerator) {
        try {
          nextClip.titleGenerator = await generateTitlesForClip({
            clip: nextClip,
            segments: transcript?.segments ?? [],
            media,
            project,
            mediaPath: originalPath,
            hasAudio: media.hasAudio,
            mode: 'balanced',
            count: 7,
            attemptSeed: idx,
          });
          const bestGeneratedTitle =
            nextClip.titleGenerator.selectedTitle ||
            nextClip.titleGenerator.suggestions[0]?.title;
          if (bestGeneratedTitle) {
            nextClip.title = bestGeneratedTitle;
          }
        } catch {
          // Non-fatal; user can generate titles anytime in editor
        }
      }
      if (nextClip.talkingEdit && nextClip.speechCleanup) {
        syncTalkingEditFromSpeechCleanup(nextClip);
      }
      if (shouldEnableAutoZoom && nextClip.autoZoom) {
        try {
          const { analysis } = await analyzeClipForAutoZoom({
            clip: nextClip,
            mediaPath: originalPath,
            srcWidth: media.width,
            srcHeight: media.height,
            hasAudio: media.hasAudio,
            segments: transcript?.segments ?? [],
          });
          const zoomKeyframes = generateAutoZoomKeyframes({
            analysis,
            clipDuration: Math.max(0.5, nextClip.endTime - nextClip.startTime),
            aspectRatio: nextClip.aspectRatio,
            framingMode: nextClip.framingMode,
            config: nextClip.autoZoom,
            seed: idx,
          });
          nextClip.autoZoom = {
            ...nextClip.autoZoom,
            enabled: zoomKeyframes.length > 0,
            analysisCache: analysis,
            keyframes: zoomKeyframes,
            status: 'ready',
            progressStage: 'done',
            progressPct: 100,
            progressMessage: `${zoomKeyframes.length} zooms inteligentes aplicados.`,
            lastGeneratedAt: new Date().toISOString(),
          };
          if (nextClip.talkingEdit) {
            nextClip.talkingEdit.zoom = {
              ...nextClip.talkingEdit.zoom,
              enabled: zoomKeyframes.length > 0,
              keyframes: zoomKeyframes.map((kf) => ({
                id: kf.id,
                start: kf.startSec,
                end: kf.endSec,
                peakZoom: kf.peakZoom,
                focusX: kf.focusX,
                focusY: kf.focusY,
                label: kf.label,
                reason: kf.reason,
                enabled: kf.enabled,
              })),
            };
          }
        } catch (zoomErr) {
          console.warn(
            'Preparação automática do Auto Zoom ignorada:',
            zoomErr instanceof Error ? zoomErr.message : zoomErr
          );
        }
      }
      if (shouldEnableAutoTransitions && nextClip.autoTransitions) {
        try {
          const analysisCache = await analyzeClipForAutoTransitions({
            clip: nextClip,
            mediaPath: originalPath,
            transcriptSegments: transcript?.segments ?? [],
          });
          const selection = selectAutoTransitions({
            clipId: nextClip.id,
            durationSec: Math.max(0.5, nextClip.endTime - nextClip.startTime),
            analysis: analysisCache,
            config: nextClip.autoTransitions,
            activeZoomKeyframes: nextClip.autoZoom?.enabled ? nextClip.autoZoom.keyframes : undefined,
          });
          nextClip.autoTransitions = {
            ...nextClip.autoTransitions,
            enabled: selection.events.length > 0,
            analysisCache: selection.analysisCache,
            events: selection.events,
            status: 'ready',
            progressStage: 'completed',
            progressPct: 100,
            progressMessage: `${selection.events.length} transições inteligentes aplicadas.`,
            lastGeneratedAt: new Date().toISOString(),
          };
        } catch (trErr) {
          console.warn(
            'Preparação automática do Auto Transitions ignorada:',
            trErr instanceof Error ? trErr.message : trErr
          );
        }
      }
      if (shouldEnableAutoColor && nextClip.autoColor) {
        try {
          const colorCache = await analyzeClipForAutoColor({
            clip: nextClip,
            mediaPath: originalPath,
            mode: nextClip.autoColor.mode,
            smartScene: nextClip.autoColor.smartScene,
          });
          nextClip.autoColor = {
            ...nextClip.autoColor,
            enabled: true,
            adjustments: colorCache.suggestedAdjustments,
            segments: colorCache.suggestedSegments,
            analysisCache: colorCache,
            status: 'ready',
            progressStage: 'completed',
            progressPct: 100,
            progressMessage: `${colorCache.frameCount} frames analisados (${nextClip.autoColor.mode}).`,
            lastGeneratedAt: new Date().toISOString(),
          };
        } catch (colorErr) {
          console.warn(
            'Preparação automática do Auto Color ignorada:',
            colorErr instanceof Error ? colorErr.message : colorErr
          );
        }
      }
      if (shouldEnableAutoSfx && nextClip.autoSfx) {
        try {
          const sfxLibrary = await listSfxLibrary();
          const analysisCache = await analyzeVideoForAutoSfx({
            clip: nextClip,
            mediaPath: originalPath,
            hasAudio: media.hasAudio,
            segments: transcript?.segments ?? [],
          });
          const selectedEvents = selectAutoSfxEvents({
            analysis: analysisCache,
            library: sfxLibrary,
            clipDuration: Math.max(0.5, nextClip.endTime - nextClip.startTime),
            style: nextClip.autoSfx.style,
            intensity: nextClip.autoSfx.intensity,
            duckDuringSpeech: nextClip.autoSfx.duckDuringSpeech,
          });
          nextClip.autoSfx = {
            ...nextClip.autoSfx,
            enabled: true,
            analysisCache,
            events: selectedEvents,
            status: 'ready',
            progressStage: 'done',
            progressPct: 100,
            progressMessage: `${selectedEvents.length} efeitos sonoros sincronizados.`,
            lastGeneratedAt: new Date().toISOString(),
          };
        } catch (sfxErr) {
          console.warn(
            'Preparação automática do Auto SFX ignorada:',
            sfxErr instanceof Error ? sfxErr.message : sfxErr
          );
        }
      }
      createdClips.push(nextClip);
    }

    if (transcript) {
      await storage.saveBuffer(
        path.join('transcripts', project.id, 'transcript.json'),
        Buffer.from(JSON.stringify(transcript, null, 2), 'utf-8')
      );
    }
    state.clips.push(...createdClips);
    db.commit();

    // Render each clip with FFmpeg
    const total = Math.max(1, createdClips.length);
    for (let i = 0; i < createdClips.length; i++) {
      checkCancelled(job.id);
      const clip = createdClips[i];
      const pct = 70 + Math.round(((i + 0.25) / total) * 26);

      updateJob(job, {
        status: 'rendering',
        progress: Math.min(96, pct),
        message: `Renderizando corte ${i + 1} de ${total}: "${clip.title}"`,
      });

      await withStageMetrics(job.id, `renderizar corte ${i + 1}/${total} / ffmpeg`, () => renderClipAsset(clip, media, transcript));

      const donePct = 70 + Math.round(((i + 1) / total) * 26);
      updateJob(job, {
        status: 'rendering',
        progress: Math.min(97, donePct),
        message:
          i + 1 < total
            ? `Corte ${i + 1} de ${total} pronto. Avançando para o próximo...`
            : `Finalizando ${total} ${total === 1 ? 'corte' : 'cortes'}...`,
      });
    }

    checkCancelled(job.id);

    project.updatedAt = new Date().toISOString();
    updateJob(job, {
      status: 'completed',
      progress: 100,
      completedAt: new Date().toISOString(),
      message: isGamingMode
        ? `Processamento Gaming concluído: ${createdClips.length} cortes virais prontos.`
        : isLongVideoMode
          ? `Clip Long Video concluído: ${createdClips.length} cortes preparados.`
          : isTalkingEditMode
            ? `Auto-Edit concluído: ${createdClips.length} vídeos falados editados.`
            : usedAudioEnergyFallback
              ? `Processamento concluído: ${createdClips.length} cortes gerados por energia de áudio.`
              : `Processamento concluído: ${createdClips.length} cortes prontos.`,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro desconhecido';
    if (message === '__JOB_CANCELLED__') {
      updateJob(job, {
        status: 'cancelled',
        completedAt: new Date().toISOString(),
        message: 'Processamento cancelado pelo usuário.',
      });
      return;
    }

    console.error(`Falha no job ${job.id}:`, err);
    updateJob(job, {
      status: 'failed',
      completedAt: new Date().toISOString(),
      error: message,
      message: `Erro: ${message}`,
    });
  } finally {
    console.info(`[recursos] job=${job.id} etapa="pipeline total" tempo=${((Date.now() - jobStartedAt) / 1000).toFixed(2)}s`);
    cancelledJobIds.delete(job.id);
  }
}

async function resolveEffectiveClipMainMedia(
  clip: Clip,
  media: MediaFile
): Promise<{
  mediaPath: string;
  startTime: number;
  endTime: number;
  width: number;
  height: number;
  hasAudio: boolean;
  isSwapped: boolean;
  selectedAiLayoutOverride?: AiAvailableLayoutId;
}> {
  const originalPath = storage.getFilePath(media.relativePath);
  const swapped = clip.mainSource;
  if (!swapped || !storage.fileExists(swapped.relativePath) || swapped.relativePath === media.relativePath) {
    return {
      mediaPath: originalPath,
      startTime: clip.startTime,
      endTime: clip.endTime,
      width: media.width,
      height: media.height,
      hasAudio: swapped?.muted ? false : media.hasAudio,
      isSwapped: false,
      selectedAiLayoutOverride: clip.selectedAiLayout,
    };
  }

  const assetPath = storage.getFilePath(swapped.relativePath);
  const selectedAiLayoutOverride =
    swapped.fitMode === 'contain' && !clip.manualCrop
      ? 'fit'
      : clip.selectedAiLayout;

  if (swapped.kind === 'image') {
    const probed = await probeMediaLibraryAsset(assetPath, 'image').catch(() => undefined);
    const rawW = probed?.width ?? swapped.srcWidth ?? media.width;
    const rawH = probed?.height ?? swapped.srcHeight ?? media.height;
    const width = Math.max(16, rawW - (rawW % 2));
    const height = Math.max(16, rawH - (rawH % 2));
    const dur = Math.max(0.5, clip.endTime - clip.startTime);

    const cacheDir = storage.getFilePath(path.join('media_library', clip.projectId, '.cache'));
    await fs.promises.mkdir(cacheDir, { recursive: true });
    const hash = crypto
      .createHash('sha1')
      .update(`${assetPath}|${dur.toFixed(2)}`)
      .digest('hex')
      .slice(0, 14);
    const cachedMp4 = path.join(cacheDir, `main-img-${hash}.mp4`);
    const exists =
      fs.existsSync(cachedMp4) &&
      (await fs.promises.stat(cachedMp4).then((s) => s.size > 1024).catch(() => false));
    if (!exists) {
      const tmpMp4 = `${cachedMp4}.tmp.mp4`;
      await execFileAsync(
        FFMPEG_PATH,
        [
          '-y',
          '-loop',
          '1',
          '-i',
          assetPath,
          '-t',
          dur.toFixed(3),
          '-vf',
          'scale=trunc(iw/2)*2:trunc(ih/2)*2,fps=30,format=yuv420p',
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          '20',
          '-pix_fmt',
          'yuv420p',
          tmpMp4,
        ],
        { maxBuffer: 20 * 1024 * 1024 }
      );
      await fs.promises.rename(tmpMp4, cachedMp4);
    }

    return {
      mediaPath: cachedMp4,
      startTime: 0,
      endTime: dur,
      width,
      height,
      hasAudio: false,
      isSwapped: true,
      selectedAiLayoutOverride,
    };
  }

  const probed = await probeMediaLibraryAsset(assetPath, 'video').catch(() => undefined);
  const durCap = Math.max(0.5, probed?.durationSec ?? swapped.durationSec ?? clip.endTime);
  const startTime = Math.max(0, Math.min(Math.max(0, durCap - 0.5), clip.startTime));
  const endTime = Math.max(startTime + 0.4, Math.min(durCap, clip.endTime));
  const width = probed?.width ?? swapped.srcWidth ?? media.width;
  const height = probed?.height ?? swapped.srcHeight ?? media.height;
  const hasAudio = swapped.muted ? false : Boolean(probed?.hasAudio ?? swapped.hasAudio);

  return {
    mediaPath: assetPath,
    startTime,
    endTime,
    width,
    height,
    hasAudio,
    isSwapped: true,
    selectedAiLayoutOverride,
  };
}

function resolveClipPipTimelinePassPlan(
  clip: Clip,
  pipVideoPath?: string,
  pipOverlayCacheDir?: string
) {
  const validBefore = (clip.mediaSequence?.before ?? []).some((item) =>
    storage.fileExists(item.relativePath)
  );
  const validAfter = (clip.mediaSequence?.after ?? []).some((item) =>
    storage.fileExists(item.relativePath)
  );
  const hasSequence = validBefore || validAfter;
  const hasOverlayMedia = (clip.mediaOverlays ?? []).some((item) =>
    storage.fileExists(item.relativePath)
  );
  const hasAudioOverlaysOrMuteZones = Boolean(
    (clip.audioOverlays ?? []).some((item) => storage.fileExists(item.relativePath)) ||
      (clip.audioMuteZones?.length ?? 0) > 0
  );
  const pipActiveNonSwap = Boolean(
    clip.pipOverlay?.enabled &&
      pipVideoPath &&
      fs.existsSync(pipVideoPath) &&
      !isPipSwapActive(clip.pipOverlay)
  );
  const pipAboveOverlays = Boolean(
    pipActiveNonSwap && clip.pipOverlay?.layerOrder !== 'below_overlays'
  );

  // Case A: no sequence -> bake overlays before PiP in Pass 1 so PiP stays above chat/overlays
  const bakeOverlaysInPass1 = Boolean(!hasSequence && pipAboveOverlays && hasOverlayMedia);
  // Case B: has sequence -> defer PiP to Pass 2 so PiP composites after sequence + overlays
  const deferPipToPass2 = Boolean(hasSequence && pipAboveOverlays && hasOverlayMedia);

  const needsPass2 =
    hasSequence ||
    hasAudioOverlaysOrMuteZones ||
    deferPipToPass2 ||
    (hasOverlayMedia && !bakeOverlaysInPass1);

  return {
    prePipMediaOverlays: bakeOverlaysInPass1 ? clip.mediaOverlays : undefined,
    skipPipOverlay: deferPipToPass2,
    needsPass2,
    skipMediaOverlaysInPass2: bakeOverlaysInPass1,
    deferredPip:
      deferPipToPass2 && clip.pipOverlay && pipVideoPath
        ? {
            pip: clip.pipOverlay,
            pipVideoAbsPath: pipVideoPath,
            cacheDir: pipOverlayCacheDir,
            srcWidth: clip.pipOverlay.srcWidth,
            srcHeight: clip.pipOverlay.srcHeight,
            hasAudio: clip.pipOverlay.hasAudio,
          }
        : undefined,
  };
}

export type RenderProgressCallback = (progressPct: number, message?: string) => void;

const inFlightClipRenders = new Map<
  string,
  {
    promise: Promise<Clip>;
    listeners: Set<RenderProgressCallback>;
    abortController: AbortController;
  }
>();

export function cancelInFlightClipRender(clipId: string): boolean {
  const active = inFlightClipRenders.get(clipId);
  if (!active) return false;
  if (!active.abortController.signal.aborted) {
    active.abortController.abort();
  }
  return true;
}

export async function renderClipAsset(
  clip: Clip,
  media: MediaFile,
  transcript?: Transcript,
  options?: { onProgress?: RenderProgressCallback; signal?: AbortSignal }
): Promise<Clip> {
  if (options?.signal?.aborted) {
    throw new ExportCancelledError();
  }

  const existingInFlight = inFlightClipRenders.get(clip.id);
  if (existingInFlight) {
    if (options?.onProgress) {
      existingInFlight.listeners.add(options.onProgress);
    }
    if (!options?.signal) {
      return existingInFlight.promise;
    }
    return new Promise<Clip>((resolve, reject) => {
      const onSignalAbort = () => {
        reject(new ExportCancelledError());
      };
      options.signal!.addEventListener('abort', onSignalAbort, { once: true });
      existingInFlight.promise.then(
        (res) => {
          options.signal?.removeEventListener('abort', onSignalAbort);
          resolve(res);
        },
        (err) => {
          options.signal?.removeEventListener('abort', onSignalAbort);
          reject(err);
        }
      );
    });
  }

  const listeners = new Set<RenderProgressCallback>();
  if (options?.onProgress) {
    listeners.add(options.onProgress);
  }
  const internalController = new AbortController();
  const onOuterAbort = () => {
    internalController.abort();
  };
  options?.signal?.addEventListener('abort', onOuterAbort, { once: true });

  const emitProgress: RenderProgressCallback = (progressPct, message) => {
    if (internalController.signal.aborted) return;
    for (const listener of listeners) {
      try {
        listener(progressPct, message);
      } catch {
        // Ignore listener errors
      }
    }
  };

  clip.renderStatus = 'rendering';
  clip.renderError = undefined;
  db.commit();
  emitProgress(12, 'Preparando renderização do vídeo...');

  const runRender = (async (): Promise<Clip> => {
    try {
      if (internalController.signal.aborted) {
        throw new ExportCancelledError();
      }
    storage.ensureProjectDirs(clip.projectId);
    const effMain = await resolveEffectiveClipMainMedia(clip, media);
    const originalPath = effMain.mediaPath;
    const effStart = effMain.startTime;
    const effEnd = effMain.endTime;
    const effWidth = effMain.width;
    const effHeight = effMain.height;
    const effHasAudio = effMain.hasAudio;
    let adaptiveFraming: AdaptiveFramingPlan | undefined;
    let speakerTurns: Array<{ start: number; end: number; speaker: string }> | undefined;

    const effectiveTranscript = effMain.isSwapped ? undefined : transcript;
    const clipTranscript = effectiveTranscript?.segments.filter((segment) => segment.end > effStart && segment.start < effEnd) ?? [];
    if (process.env.SPEAKER_DIARIZATION_ENABLED === 'true' && effectiveTranscript &&
        !clipTranscript.some((segment) => segment.speaker || segment.speakers?.length)) {
      const rangeAudioPath = storage.getFilePath(path.join('audio', clip.projectId, `.diarize-${crypto.randomUUID()}.mp3`));
      try {
        await extractAudio(originalPath, rangeAudioPath, effStart, effEnd - effStart);
        const localTurns = await localSpeakerProvider.diarize(rangeAudioPath);
        speakerTurns = localTurns.map((turn) => ({ ...turn, start: turn.start + effStart, end: turn.end + effStart }));
        applySpeakerLabelsToSegments(effectiveTranscript.segments, speakerTurns);
        effectiveTranscript.updatedAt = new Date().toISOString();
        db.commit();
      } catch (error) {
        console.warn('Diarização do transcript existente ignorada:', error instanceof Error ? error.message : error);
      } finally {
        await fs.promises.unlink(rangeAudioPath).catch(() => undefined);
      }
    }

    if (clip.framingMode === 'smart_layout' && !clip.smartLayout) {
      try {
        const defaults = createDefaultSmartLayout(effEnd - effStart);
        clip.smartLayout = await suggestSmartLayout(
          originalPath,
          effStart,
          effEnd,
          effectiveTranscript?.segments ?? [],
          defaults.camera,
          {
            hasAudio: effHasAudio,
            srcWidth: effWidth,
            srcHeight: effHeight,
            targetAspectRatio: clip.aspectRatio,
            allowedAiLayouts: clip.aiLayouts,
            fitCropRatio: clip.fitCropRatio,
          }
        );
        db.commit();
      } catch (error) {
        console.warn('Sugestão automática do Smart Layout ignorada:', error instanceof Error ? error.message : error);
        clip.smartLayout = createDefaultSmartLayout(effEnd - effStart);
      }
    }

    let sharedTracking: UnifiedTrackingResult | undefined;
    if ((clip.autoZoom?.enabled || clip.enhancements?.autoZoom) && !clip.autoZoom?.analysisCache) {
      try {
        const res = await analyzeClipForAutoZoom({
          clip,
          mediaPath: originalPath,
          srcWidth: effWidth,
          srcHeight: effHeight,
          hasAudio: effHasAudio,
          segments: effectiveTranscript?.segments ?? [],
          speakerTurns,
        });
        sharedTracking = res.tracking;
        const baseCfg = clip.autoZoom ?? createDefaultAutoZoomConfig({ enabled: true });
        const generated =
          baseCfg.keyframes.length > 0
            ? baseCfg.keyframes
            : generateAutoZoomKeyframes({
                analysis: res.analysis,
                clipDuration: Math.max(0.5, effEnd - effStart),
                aspectRatio: clip.aspectRatio,
                framingMode: clip.framingMode,
                config: baseCfg,
              });
        clip.autoZoom = {
          ...baseCfg,
          analysisCache: res.analysis,
          keyframes: generated,
          status: 'ready',
          progressStage: 'done',
          progressPct: 100,
          lastGeneratedAt: new Date().toISOString(),
        };
        db.commit();
      } catch (zoomErr) {
        console.warn('Auto Zoom sob demanda ignorado:', zoomErr instanceof Error ? zoomErr.message : zoomErr);
      }
    }

    if (clip.framingMode === 'split_screen') {
      clip.aspectRatio = '9:16';
      if (sharedTracking) {
        adaptiveFraming = buildAdaptiveFramingFromUnifiedTracking(sharedTracking);
      }
      if (!adaptiveFraming && effectiveTranscript?.segments.some((segment) => segment.speaker || segment.speakers?.length)) {
        try {
          adaptiveFraming = await analyzeAdaptiveFraming(
            originalPath,
            effStart,
            effEnd,
            effectiveTranscript.segments,
            speakerTurns
          );
        } catch (error) {
          console.warn('Enquadramento por falante ignorado:', error instanceof Error ? error.message : error);
        }
      }
      if (!adaptiveFraming && (!clip.splitScreen || !clip.splitScreen.autoDetected)) {
        clip.splitScreen = await detectSplitScreenTracks(
          originalPath,
          effStart,
          effEnd,
          clip.splitScreen
        );
        db.commit();
      }
    }

    const subRelPath = path.join('subtitles', clip.projectId, `${clip.id}.ass`);
    const subAbsPath = storage.getFilePath(subRelPath);

    let activeTranscript = effectiveTranscript;
    let renderSegments = activeTranscript?.segments ?? [];

    const wantsCaptionTranslation = Boolean(
      !effMain.isSwapped &&
      (clip.captionTranslation?.enabled ||
        (clip.enhancements?.captionTranslation && clip.enhancements.captionTranslationLanguage))
    );
    if (wantsCaptionTranslation) {
      if (!clip.captionTranslation || clip.captionTranslation.segments.length === 0) {
        try {
          const capRes = await generateCaptionTranslationForClip({
            clip,
            media,
            mediaPath: originalPath,
            transcript: activeTranscript,
            configOverride: clip.captionTranslation ?? {
              enabled: true,
              targetLanguage: clip.enhancements?.captionTranslationLanguage || 'en-US',
            },
            applyImmediately: true,
          });
          clip.captionTranslation = capRes.config;
          if (!activeTranscript && capRes.transcriptUsed) {
            activeTranscript = capRes.transcriptUsed;
          }
          db.commit();
        } catch (capErr) {
          console.warn(
            'Tradução automática de legendas ignorada na renderização:',
            capErr instanceof Error ? capErr.message : capErr
          );
        }
      }
      if (clip.captionTranslation?.enabled && clip.captionTranslation.segments.length > 0) {
        renderSegments = resolveClipExportTranscriptSegments({
          clip,
          baseSegments: activeTranscript?.segments ?? [],
          source: 'auto',
        });
      }
    }

    let dubAudioPath: string | undefined;
    let dubIsPreMixed = false;
    const wantsVoiceDubbing = Boolean(
      !effMain.isSwapped &&
      effHasAudio &&
        (clip.voiceDubbing?.enabled ||
          (clip.enhancements?.voiceDubbing && clip.enhancements.voiceDubbingLanguage))
    );
    if (wantsVoiceDubbing) {
      try {
        let dubConfig = clip.voiceDubbing;
        if (!dubConfig) {
          dubConfig = createDefaultVoiceDubbingConfig({
            enabled: true,
            targetLanguage: normalizeLanguageCode(
              clip.enhancements?.voiceDubbingLanguage || 'en-US',
              'en-US'
            ),
            voiceCloning: false,
            voiceProfile: 'creator_studio',
          });
        }
        if (
          dubConfig.segments.length > 0 &&
          dubConfig.previewAudioRelPath &&
          storage.fileExists(dubConfig.previewAudioRelPath)
        ) {
          dubAudioPath = storage.getFilePath(dubConfig.previewAudioRelPath);
          dubIsPreMixed = true;
        } else if (dubConfig.segments.length > 0) {
          const remixed = await remixExistingDubbingMaster({
            clip,
            config: dubConfig,
            mediaPath: originalPath,
          });
          clip.voiceDubbing = remixed;
          db.commit();
          if (remixed.previewAudioRelPath && storage.fileExists(remixed.previewAudioRelPath)) {
            dubAudioPath = storage.getFilePath(remixed.previewAudioRelPath);
            dubIsPreMixed = true;
          }
        } else {
          const dubRes = await generateVoiceDubbingForClip({
            clip,
            media,
            mediaPath: originalPath,
            transcript: activeTranscript,
            configOverride: { ...dubConfig, enabled: true },
            applyImmediately: true,
          });
          clip.voiceDubbing = dubRes.config;
          if (!activeTranscript && dubRes.transcriptUsed) {
            activeTranscript = dubRes.transcriptUsed;
          }
          db.commit();
          if (
            dubRes.config.previewAudioRelPath &&
            storage.fileExists(dubRes.config.previewAudioRelPath)
          ) {
            dubAudioPath = storage.getFilePath(dubRes.config.previewAudioRelPath);
            dubIsPreMixed = true;
          }
        }
      } catch (dubErr) {
        console.warn(
          'Dublagem automática ignorada na renderização:',
          dubErr instanceof Error ? dubErr.message : dubErr
        );
      }
    }

    let enhancedAudioPath: string | undefined;
    if (
      !dubAudioPath &&
      effHasAudio &&
      (clip.enhanceAudio?.enabled || clip.enhancements?.enhanceAudio)
    ) {
      try {
        const enhancedRes = await ensureEnhancedAudioForClip({
          clip,
          mediaPath: originalPath,
          hasAudio: effHasAudio,
        });
        if (enhancedRes) {
          enhancedAudioPath = enhancedRes.wavPath;
          db.commit();
        }
      } catch (eaErr) {
        console.warn(
          'Melhoria de áudio IA ignorada na renderização:',
          eaErr instanceof Error ? eaErr.message : eaErr
        );
      }
    }

    if (clip.talkingEdit) {
      const clipDuration = Math.max(0.5, effEnd - effStart);
      const keptIntervals = clip.talkingEdit.smartCuts.enabled
        ? getKeptIntervals(clip.talkingEdit.smartCuts.segments, clipDuration)
        : [{ sourceStart: 0, sourceEnd: clipDuration, editedStart: 0, editedEnd: clipDuration }];

      const { segments: remappedSegs, editedDuration } = remapSegmentsAfterCuts(
        renderSegments,
        effStart,
        effEnd,
        keptIntervals
      );

      const selectedHook =
        clip.talkingEdit.hooks.enabled && !clip.talkingEdit.hooks.keepOriginal
          ? clip.talkingEdit.hooks.suggestions[clip.talkingEdit.hooks.selectedIndex]?.text
          : undefined;
      const hookTextForRender =
        clip.autoHook?.headlineText?.trim() ||
        selectedHook ||
        (clip.autoHook?.enabled ? clip.title : undefined);
      const hookConfigForRender =
        clip.autoHook?.enabled
          ? {
              ...clip.autoHook,
              headlineText: hookTextForRender,
            }
          : clip.talkingEdit.hooks.enabled && !clip.talkingEdit.hooks.keepOriginal && selectedHook
            ? sanitizeAutoHookConfig({
                enabled: true,
                styleId: clip.autoHook?.styleId ?? 'classic',
                placement: clip.autoHook?.placement ?? 'headline',
                headlineText: selectedHook,
              })
            : clip.autoHook;

      const exportDims = resolveExportDimensions(
        clip.aspectRatio,
        clip.talkingEdit.exportSettings?.resolution ?? '1080p'
      );

      const emojiOverlays: EmojiOverlayPlacement[] = [];
      const talkingAss = buildTalkingEditAssContent({
        remappedSegments: remappedSegs,
        editedDuration,
        subtitleStyle: clip.subtitleStyle,
        aspectRatio: clip.aspectRatio,
        autoHook: hookConfigForRender,
        hookText: hookTextForRender,
        graphics: clip.talkingEdit.graphics.items,
        keptIntervals,
        aiEmojis: clip.aiEmojiConfig ? clip.aiEmojiConfig.enabled : clip.enhancements?.aiEmojis,
        aiEmojiConfig: clip.aiEmojiConfig,
        emojiOverlayMode: 'png_overlay',
        collectEmojiOverlays: emojiOverlays,
        motionGraphics: clip.motionGraphics,
        widthOverride: exportDims.width,
        heightOverride: exportDims.height,
      });
      await storage.saveBuffer(subRelPath, Buffer.from(talkingAss, 'utf-8'));

      const clipRelPath = path.join('clips', clip.projectId, `${clip.id}.mp4`);
      const clipAbsPath = storage.getFilePath(clipRelPath);

      const renderRes = await renderTalkingEditVideo({
        projectId: clip.projectId,
        originalPath,
        outClipPath: clipAbsPath,
        assPath: subAbsPath,
        startTime: effStart,
        endTime: effEnd,
        srcWidth: effWidth,
        srcHeight: effHeight,
        hasAudio: effHasAudio,
        aspectRatio: clip.aspectRatio,
        framingMode: clip.framingMode,
        cropOffsetX: clip.cropOffsetX,
        splitScreen: clip.splitScreen,
        smartLayout: clip.smartLayout
          ? {
              ...clip.smartLayout,
              targetAspectRatio: clip.aspectRatio,
              fitCropRatio: clip.smartLayout.fitCropRatio ?? clip.fitCropRatio,
            }
          : undefined,
        subtitleEnabled:
          (!effMain.isSwapped && clip.subtitleStyle.enabled) ||
          Boolean(hookConfigForRender?.enabled) ||
          Boolean(clip.motionGraphics?.enabled),
        subtitlePosition: clip.subtitleStyle.position,
        autoHook: hookConfigForRender,
        hookTitle: hookTextForRender,
        motionGraphics: clip.motionGraphics,
        talkingEdit: clip.talkingEdit,
        autoSfx: clip.autoSfx,
        autoZoom: clip.autoZoom,
        autoTransitions: clip.autoTransitions,
        autoColor: clip.autoColor,
        dubAudioPath,
        dubIsPreMixed,
        enhancedAudioPath,
        emojiOverlays,
        manualCrop: clip.manualCrop,
        mainTransform: clip.mainTransform,
        mainBackground: clip.mainBackground,
        srcFps: media.fps,
        transcriptSegments: activeTranscript?.segments ?? renderSegments,
        signal: internalController.signal,
        onProgress: (ratio) => {
          const hasTimeline = clipHasTimelineMedia(clip);
          const ceiling = hasTimeline ? 80 : 94;
          const pct = Math.round(20 + Math.max(0, Math.min(1, ratio)) * (ceiling - 20));
          emitProgress(pct, `Renderizando vídeo (${Math.round(ratio * 100)}%)...`);
        },
      });

      let finalDurationSec = renderRes.editedDurationSec;
      if (clipHasTimelineMedia(clip)) {
        emitProgress(80, 'Aplicando camadas da timeline...');
        await applyTimelineMediaComposition({
          clip,
          mainClipAbsPath: clipAbsPath,
          outClipAbsPath: clipAbsPath,
          signal: internalController.signal,
          onProgress: (ratio) => {
            const pct = Math.round(80 + Math.max(0, Math.min(1, ratio)) * 15);
            emitProgress(pct, `Aplicando camadas da timeline (${Math.round(ratio * 100)}%)...`);
          },
        });
        const composedProbe = await probeVideo(clipAbsPath).catch(() => undefined);
        if (composedProbe?.durationSec) {
          finalDurationSec = composedProbe.durationSec;
        }
      }

      const thumbRelPath = path.join('thumbnails', clip.projectId, `${clip.id}.jpg`);
      const thumbAbsPath = storage.getFilePath(thumbRelPath);
      const midPoint = Math.max(0.2, finalDurationSec * 0.25);
      await extractThumbnail(clipAbsPath, thumbAbsPath, midPoint).catch(() => undefined);

      clip.relativeSubtitlePath = subRelPath;
      clip.relativeVideoPath = clipRelPath;
      if (fs.existsSync(thumbAbsPath)) {
        clip.relativeThumbnailPath = thumbRelPath;
      }
      const finishedAt = new Date().toISOString();
      clip.renderStatus = 'ready';
      clip.renderedAt = finishedAt;
      clip.updatedAt = finishedAt;
      db.commit();
      return clip;
    }

    const effectiveHookTitle = clip.autoHook?.headlineText?.trim() || clip.title;
    const scRemap = remapTranscriptWithSpeechCleanup({
      segments: renderSegments,
      clipStart: effStart,
      clipEnd: effEnd,
      speechCleanup: clip.speechCleanup,
    });
    const effectiveEndTimeForAss = effStart + scRemap.editedDuration;

    const emojiOverlays: EmojiOverlayPlacement[] = [];
    const assContent = generateAssContent(
      scRemap.segments,
      clip.subtitleStyle,
      clip.aspectRatio,
      effStart,
      effectiveEndTimeForAss,
      clip.autoHook,
      effectiveHookTitle,
      clip.aiEmojiConfig ? clip.aiEmojiConfig.enabled : clip.enhancements?.aiEmojis,
      {
        motionGraphics: clip.motionGraphics,
        motionKeptIntervals:
          clip.speechCleanup?.enabled &&
          clip.speechCleanup.changes.some((c) => c.status === 'approved')
            ? scRemap.keptIntervals
            : undefined,
        aiEmojiConfig: clip.aiEmojiConfig,
        emojiOverlayMode: 'png_overlay',
        collectEmojiOverlays: emojiOverlays,
      }
    );
    await storage.saveBuffer(subRelPath, Buffer.from(assContent, 'utf-8'));

    const clipRelPath = path.join('clips', clip.projectId, `${clip.id}.mp4`);
    const clipAbsPath = storage.getFilePath(clipRelPath);

    const pipVideoPath =
      clip.pipOverlay?.enabled &&
      clip.pipOverlay.videoRelativePath &&
      storage.fileExists(clip.pipOverlay.videoRelativePath)
        ? storage.getFilePath(clip.pipOverlay.videoRelativePath)
        : undefined;
    const pipOverlayCacheDir = storage.getFilePath(path.join('pip_assets', clip.projectId, '.cache'));
    const pipTimelinePlan = resolveClipPipTimelinePassPlan(
      clip,
      pipVideoPath,
      pipOverlayCacheDir
    );

    await renderClipVideo({
      originalPath,
      outClipPath: clipAbsPath,
      assPath: subAbsPath,
      startTime: effStart,
      endTime: effEnd,
      srcWidth: effWidth,
      srcHeight: effHeight,
      hasAudio: effHasAudio,
      aspectRatio: clip.aspectRatio,
      cropOffsetX: clip.cropOffsetX,
      framingMode: clip.framingMode,
      selectedAiLayout: effMain.selectedAiLayoutOverride,
      fitCropRatio: clip.fitCropRatio,
      splitScreen: clip.splitScreen,
      smartLayout: clip.smartLayout,
      adaptiveFraming,
      subtitleEnabled:
        (!effMain.isSwapped && clip.subtitleStyle.enabled) ||
        Boolean(clip.autoHook?.enabled) ||
        Boolean(clip.motionGraphics?.enabled),
      subtitlePosition: clip.subtitleStyle.position,
      autoHook: clip.autoHook,
      hookTitle: effectiveHookTitle,
      motionGraphics: clip.motionGraphics,
      speechCleanup: clip.speechCleanup,
      speechKeptIntervals: scRemap.keptIntervals,
      enhancements: clip.enhancements,
      autoSfx: clip.autoSfx,
      autoZoom: clip.autoZoom,
      autoTransitions: clip.autoTransitions,
      autoColor: clip.autoColor,
      dubAudioPath,
      dubIsPreMixed,
      enhancedAudioPath,
      emojiOverlays,
      pipOverlay: clip.pipOverlay,
      manualCrop: clip.manualCrop,
      mainTransform: clip.mainTransform,
      mainBackground: clip.mainBackground,
      pipVideoPath,
      pipOverlayCacheDir,
      projectId: clip.projectId,
      prePipMediaOverlays: pipTimelinePlan.prePipMediaOverlays,
      skipPipOverlay: pipTimelinePlan.skipPipOverlay,
      srcFps: media.fps,
      transcriptSegments: activeTranscript?.segments ?? renderSegments,
      signal: internalController.signal,
      onProgress: (ratio) => {
        const ceiling = pipTimelinePlan.needsPass2 ? 80 : 94;
        const pct = Math.round(20 + Math.max(0, Math.min(1, ratio)) * (ceiling - 20));
        emitProgress(pct, `Renderizando vídeo (${Math.round(ratio * 100)}%)...`);
      },
    });

    let finalDurationSec = scRemap.editedDuration;
    if (pipTimelinePlan.needsPass2) {
      emitProgress(80, 'Aplicando camadas da timeline...');
      await applyTimelineMediaComposition({
        clip,
        mainClipAbsPath: clipAbsPath,
        outClipAbsPath: clipAbsPath,
        skipMediaOverlays: pipTimelinePlan.skipMediaOverlaysInPass2,
        deferredPip: pipTimelinePlan.deferredPip,
        signal: internalController.signal,
        onProgress: (ratio) => {
          const pct = Math.round(80 + Math.max(0, Math.min(1, ratio)) * 15);
          emitProgress(pct, `Aplicando camadas da timeline (${Math.round(ratio * 100)}%)...`);
        },
      });
      const composedProbe = await probeVideo(clipAbsPath).catch(() => undefined);
      if (composedProbe?.durationSec) {
        finalDurationSec = composedProbe.durationSec;
      }
    }

    if (internalController.signal.aborted) {
      throw new ExportCancelledError();
    }

    const thumbRelPath = path.join('thumbnails', clip.projectId, `${clip.id}.jpg`);
    const thumbAbsPath = storage.getFilePath(thumbRelPath);
    const midPoint = Math.max(0.2, finalDurationSec * 0.25);
    await extractThumbnail(clipAbsPath, thumbAbsPath, midPoint).catch(() => undefined);

    clip.relativeSubtitlePath = subRelPath;
    clip.relativeVideoPath = clipRelPath;
    if (fs.existsSync(thumbAbsPath)) {
      clip.relativeThumbnailPath = thumbRelPath;
    }
    const finishedAt = new Date().toISOString();
    clip.renderStatus = 'ready';
    clip.renderedAt = finishedAt;
    clip.updatedAt = finishedAt;
    db.commit();
    return clip;
  } catch (err) {
    if (isExportCancelledError(err) || internalController.signal.aborted) {
      const clipAbsPath = storage.getFilePath(
        path.join('clips', clip.projectId, `${clip.id}.mp4`)
      );
      await fs.promises.rm(clipAbsPath, { force: true }).catch(() => undefined);
      clip.renderStatus = 'idle';
      clip.renderError = undefined;
      clip.relativeVideoPath = undefined;
      clip.renderedAt = undefined;
      clip.updatedAt = new Date().toISOString();
      db.commit();
      throw isExportCancelledError(err) ? err : new ExportCancelledError();
    }
    clip.renderStatus = 'error';
    clip.renderError = err instanceof Error ? err.message : 'Falha na renderização';
    clip.updatedAt = new Date().toISOString();
    db.commit();
    throw err;
  }
  })();

  inFlightClipRenders.set(clip.id, {
    promise: runRender,
    listeners,
    abortController: internalController,
  });
  try {
    return await runRender;
  } finally {
    options?.signal?.removeEventListener('abort', onOuterAbort);
    const cur = inFlightClipRenders.get(clip.id);
    if (cur?.promise === runRender) {
      inFlightClipRenders.delete(clip.id);
    }
  }
}

export async function renderLocalizedClipVariant(params: {
  clip: Clip;
  media: MediaFile;
  transcript?: Transcript;
  subtitleSource?: 'auto' | 'original' | 'translated' | 'bilingual';
  audioMode?: 'auto' | 'original' | 'dubbed';
  language?: string;
  onProgress?: RenderProgressCallback;
  signal?: AbortSignal;
}): Promise<string> {
  const {
    clip,
    media,
    transcript,
    subtitleSource = 'auto',
    audioMode = 'auto',
    language,
    onProgress,
    signal,
  } = params;

  if (signal?.aborted) {
    throw new ExportCancelledError();
  }

  storage.ensureProjectDirs(clip.projectId);
  const effMain = await resolveEffectiveClipMainMedia(clip, media);
  const originalPath = effMain.mediaPath;
  const effStart = effMain.startTime;
  const effEnd = effMain.endTime;
  const effWidth = effMain.width;
  const effHeight = effMain.height;
  const effHasAudio = effMain.hasAudio;
  const safeLang = (language || 'active').replace(/[^a-zA-Z0-9_-]/g, '');
  const variantTag = `${subtitleSource}-${audioMode}-${safeLang}`;
  const outRelPath = path.join('clips', clip.projectId, `${clip.id}-${variantTag}.mp4`);
  const outAbsPath = storage.getFilePath(outRelPath);
  const subRelPath = path.join('subtitles', clip.projectId, `${clip.id}-${variantTag}.ass`);
  const subAbsPath = storage.getFilePath(subRelPath);

  if (fs.existsSync(outAbsPath)) {
    try {
      const stat = fs.statSync(outAbsPath);
      const clipUpdatedMs = Date.parse(clip.updatedAt || clip.renderedAt || '');
      if (
        stat.size > 1024 &&
        (!Number.isFinite(clipUpdatedMs) || stat.mtimeMs >= clipUpdatedMs)
      ) {
        return outAbsPath;
      }
    } catch {
      // Proceed to render if stat fails
    }
  }

  const renderSegments = effMain.isSwapped
    ? []
    : resolveClipExportTranscriptSegments({
        clip,
        baseSegments: transcript?.segments ?? [],
        source: subtitleSource,
        language,
      });

  const targetVersionDub = language
    ? clip.localizedVersions?.[language]?.voiceDubbing
    : undefined;
  const effectiveDubCfg = targetVersionDub ?? clip.voiceDubbing;

  let dubAudioPath: string | undefined;
  let dubIsPreMixed = false;
  if (
    !effMain.isSwapped &&
    effHasAudio &&
    audioMode !== 'original' &&
    (audioMode === 'dubbed' || effectiveDubCfg?.enabled) &&
    effectiveDubCfg
  ) {
    if (
      effectiveDubCfg.previewAudioRelPath &&
      storage.fileExists(effectiveDubCfg.previewAudioRelPath)
    ) {
      dubAudioPath = storage.getFilePath(effectiveDubCfg.previewAudioRelPath);
      dubIsPreMixed = true;
    } else if (effectiveDubCfg.segments.length > 0) {
      const remixed = await remixExistingDubbingMaster({
        clip,
        config: effectiveDubCfg,
        mediaPath: originalPath,
      });
      if (remixed.previewAudioRelPath && storage.fileExists(remixed.previewAudioRelPath)) {
        dubAudioPath = storage.getFilePath(remixed.previewAudioRelPath);
        dubIsPreMixed = true;
      }
    }
  }

  const enhancedAudioPath =
    !dubAudioPath && effHasAudio && (clip.enhanceAudio?.enabled || clip.enhancements?.enhanceAudio)
      ? (
          await ensureEnhancedAudioForClip({
            clip,
            mediaPath: originalPath,
            hasAudio: effHasAudio,
          }).catch(() => undefined)
        )?.wavPath
      : undefined;

  if (clip.talkingEdit) {
    const clipDuration = Math.max(0.5, effEnd - effStart);
    const keptIntervals = clip.talkingEdit.smartCuts.enabled
      ? getKeptIntervals(clip.talkingEdit.smartCuts.segments, clipDuration)
      : [{ sourceStart: 0, sourceEnd: clipDuration, editedStart: 0, editedEnd: clipDuration }];

    const { segments: remappedSegs, editedDuration } = remapSegmentsAfterCuts(
      renderSegments,
      effStart,
      effEnd,
      keptIntervals
    );

    const hookTextForRender =
      clip.autoHook?.headlineText?.trim() || (clip.autoHook?.enabled ? clip.title : undefined);
    const exportDims = resolveExportDimensions(
      clip.aspectRatio,
      clip.talkingEdit.exportSettings?.resolution ?? '1080p'
    );
    const emojiOverlays: EmojiOverlayPlacement[] = [];
    const talkingAss = buildTalkingEditAssContent({
      remappedSegments: remappedSegs,
      editedDuration,
      subtitleStyle: clip.subtitleStyle,
      aspectRatio: clip.aspectRatio,
      autoHook: clip.autoHook,
      hookText: hookTextForRender,
      graphics: clip.talkingEdit.graphics.items,
      keptIntervals,
      aiEmojis: clip.aiEmojiConfig ? clip.aiEmojiConfig.enabled : clip.enhancements?.aiEmojis,
      aiEmojiConfig: clip.aiEmojiConfig,
      emojiOverlayMode: 'png_overlay',
      collectEmojiOverlays: emojiOverlays,
      motionGraphics: clip.motionGraphics,
      widthOverride: exportDims.width,
      heightOverride: exportDims.height,
    });
    await storage.saveBuffer(subRelPath, Buffer.from(talkingAss, 'utf-8'));

    await renderTalkingEditVideo({
      projectId: clip.projectId,
      originalPath,
      outClipPath: outAbsPath,
      assPath: subAbsPath,
      startTime: effStart,
      endTime: effEnd,
      srcWidth: effWidth,
      srcHeight: effHeight,
      hasAudio: effHasAudio,
      aspectRatio: clip.aspectRatio,
      framingMode: clip.framingMode,
      cropOffsetX: clip.cropOffsetX,
      splitScreen: clip.splitScreen,
      smartLayout: clip.smartLayout,
      subtitleEnabled:
        (!effMain.isSwapped &&
          (clip.subtitleStyle.enabled ||
            subtitleSource === 'translated' ||
            subtitleSource === 'bilingual')) ||
        Boolean(clip.autoHook?.enabled) ||
        Boolean(clip.motionGraphics?.enabled),
      subtitlePosition: clip.subtitleStyle.position,
      autoHook: clip.autoHook,
      hookTitle: hookTextForRender,
      motionGraphics: clip.motionGraphics,
      talkingEdit: clip.talkingEdit,
      autoSfx: clip.autoSfx,
      autoZoom: clip.autoZoom,
      autoTransitions: clip.autoTransitions,
      autoColor: clip.autoColor,
      dubAudioPath,
      dubIsPreMixed,
      enhancedAudioPath,
      emojiOverlays,
      manualCrop: clip.manualCrop,
      mainTransform: clip.mainTransform,
      mainBackground: clip.mainBackground,
      srcFps: media.fps,
      transcriptSegments: transcript?.segments ?? renderSegments,
      signal,
      onProgress: (ratio) => {
        const hasTimeline = clipHasTimelineMedia(clip);
        const ceiling = hasTimeline ? 80 : 94;
        const pct = Math.round(20 + Math.max(0, Math.min(1, ratio)) * (ceiling - 20));
        onProgress?.(pct, `Renderizando versão localizada (${Math.round(ratio * 100)}%)...`);
      },
    });
    return outAbsPath;
  }

  const effectiveHookTitle = clip.autoHook?.headlineText?.trim() || clip.title;
  const scRemap = remapTranscriptWithSpeechCleanup({
    segments: renderSegments,
    clipStart: effStart,
    clipEnd: effEnd,
    speechCleanup: clip.speechCleanup,
  });
  const effectiveEndTimeForAss = effStart + scRemap.editedDuration;
  const emojiOverlays: EmojiOverlayPlacement[] = [];
  const assContent = generateAssContent(
    scRemap.segments,
    clip.subtitleStyle,
    clip.aspectRatio,
    effStart,
    effectiveEndTimeForAss,
    clip.autoHook,
    effectiveHookTitle,
    clip.aiEmojiConfig ? clip.aiEmojiConfig.enabled : clip.enhancements?.aiEmojis,
    {
      motionGraphics: clip.motionGraphics,
      motionKeptIntervals:
        clip.speechCleanup?.enabled &&
        clip.speechCleanup.changes.some((c) => c.status === 'approved')
          ? scRemap.keptIntervals
          : undefined,
      aiEmojiConfig: clip.aiEmojiConfig,
      emojiOverlayMode: 'png_overlay',
      collectEmojiOverlays: emojiOverlays,
    }
  );
  await storage.saveBuffer(subRelPath, Buffer.from(assContent, 'utf-8'));

  const pipVideoPath =
    clip.pipOverlay?.enabled &&
    clip.pipOverlay.videoRelativePath &&
    storage.fileExists(clip.pipOverlay.videoRelativePath)
      ? storage.getFilePath(clip.pipOverlay.videoRelativePath)
      : undefined;
  const pipOverlayCacheDir = storage.getFilePath(path.join('pip_assets', clip.projectId, '.cache'));
  const pipTimelinePlan = resolveClipPipTimelinePassPlan(
    clip,
    pipVideoPath,
    pipOverlayCacheDir
  );

  try {
    await renderClipVideo({
      originalPath,
      outClipPath: outAbsPath,
      assPath: subAbsPath,
      startTime: effStart,
      endTime: effEnd,
      srcWidth: effWidth,
      srcHeight: effHeight,
      hasAudio: effHasAudio,
      aspectRatio: clip.aspectRatio,
      cropOffsetX: clip.cropOffsetX,
      framingMode: clip.framingMode,
      selectedAiLayout: effMain.selectedAiLayoutOverride,
      fitCropRatio: clip.fitCropRatio,
      splitScreen: clip.splitScreen,
      smartLayout: clip.smartLayout,
      subtitleEnabled:
        (!effMain.isSwapped &&
          (clip.subtitleStyle.enabled ||
            subtitleSource === 'translated' ||
            subtitleSource === 'bilingual')) ||
        Boolean(clip.autoHook?.enabled) ||
        Boolean(clip.motionGraphics?.enabled),
      subtitlePosition: clip.subtitleStyle.position,
      autoHook: clip.autoHook,
      hookTitle: effectiveHookTitle,
      motionGraphics: clip.motionGraphics,
      speechCleanup: clip.speechCleanup,
      speechKeptIntervals: scRemap.keptIntervals,
      enhancements: clip.enhancements,
      autoSfx: clip.autoSfx,
      autoZoom: clip.autoZoom,
      autoTransitions: clip.autoTransitions,
      autoColor: clip.autoColor,
      dubAudioPath,
      dubIsPreMixed,
      enhancedAudioPath,
      emojiOverlays,
      pipOverlay: clip.pipOverlay,
      manualCrop: clip.manualCrop,
      mainTransform: clip.mainTransform,
      mainBackground: clip.mainBackground,
      pipVideoPath,
      pipOverlayCacheDir,
      projectId: clip.projectId,
      prePipMediaOverlays: pipTimelinePlan.prePipMediaOverlays,
      skipPipOverlay: pipTimelinePlan.skipPipOverlay,
      srcFps: media.fps,
      transcriptSegments: transcript?.segments ?? renderSegments,
      signal,
      onProgress: (ratio) => {
        const ceiling = pipTimelinePlan.needsPass2 ? 80 : 94;
        const pct = Math.round(20 + Math.max(0, Math.min(1, ratio)) * (ceiling - 20));
        onProgress?.(pct, `Renderizando versão localizada (${Math.round(ratio * 100)}%)...`);
      },
    });

    if (pipTimelinePlan.needsPass2) {
      onProgress?.(80, 'Aplicando camadas da timeline...');
      await applyTimelineMediaComposition({
        clip,
        mainClipAbsPath: outAbsPath,
        outClipAbsPath: outAbsPath,
        skipMediaOverlays: pipTimelinePlan.skipMediaOverlaysInPass2,
        deferredPip: pipTimelinePlan.deferredPip,
        signal,
        onProgress: (ratio) => {
          const pct = Math.round(80 + Math.max(0, Math.min(1, ratio)) * 15);
          onProgress?.(pct, `Aplicando camadas da timeline (${Math.round(ratio * 100)}%)...`);
        },
      });
    }
    return outAbsPath;
  } catch (err) {
    if (isExportCancelledError(err) || signal?.aborted) {
      await fs.promises.rm(outAbsPath, { force: true }).catch(() => undefined);
    }
    throw err;
  }
}

export interface NormalizedClipExportOptions {
  resolution: TalkingExportResolution;
  fps: ClipExportFrameRate;
  format: ClipExportFormat;
  codec: ClipExportCodec;
  quality: ClipExportQuality;
}

export function normalizeClipExportOptions(
  raw?: ClipExportOptions,
  clip?: Clip
): NormalizedClipExportOptions {
  const defaultRes: TalkingExportResolution =
    clip?.talkingEdit?.exportSettings?.resolution ?? '1080p';
  const defaultCodec: ClipExportCodec =
    clip?.talkingEdit?.exportSettings?.codec ?? 'h264';

  const resolution: TalkingExportResolution =
    raw?.resolution === '720p' || raw?.resolution === '1080p' || raw?.resolution === '4k'
      ? raw.resolution
      : defaultRes;

  const fps: ClipExportFrameRate =
    raw?.fps === '24' || raw?.fps === '30' || raw?.fps === '60' || raw?.fps === 'original'
      ? raw.fps
      : 'original';

  const format: ClipExportFormat =
    raw?.format === 'mov' || raw?.format === 'webm' || raw?.format === 'mp4'
      ? raw.format
      : 'mp4';

  let codec: ClipExportCodec =
    raw?.codec === 'h265' || raw?.codec === 'vp9' || raw?.codec === 'h264'
      ? raw.codec
      : defaultCodec;

  if (format === 'webm') {
    codec = 'vp9';
  } else if (codec === 'vp9') {
    codec = 'h264';
  }

  const quality: ClipExportQuality =
    raw?.quality === 'high' || raw?.quality === 'compact' || raw?.quality === 'balanced'
      ? raw.quality
      : 'balanced';

  return { resolution, fps, format, codec, quality };
}

export function isDefaultMasterExport(
  opts: NormalizedClipExportOptions,
  clip?: Clip
): boolean {
  const masterRes = clip?.talkingEdit?.exportSettings?.resolution ?? '1080p';
  const masterCodec = clip?.talkingEdit?.exportSettings?.codec ?? 'h264';
  return (
    opts.format === 'mp4' &&
    opts.fps === 'original' &&
    opts.quality === 'balanced' &&
    opts.resolution === masterRes &&
    opts.codec === masterCodec
  );
}

export async function exportRenderedVideoVariant(params: {
  clip: Clip;
  sourceAbsPath: string;
  options?: ClipExportOptions;
  onProgress?: RenderProgressCallback;
  signal?: AbortSignal;
}): Promise<{ filePath: string; format: ClipExportFormat; options: NormalizedClipExportOptions }> {
  const { clip, sourceAbsPath, signal } = params;
  if (signal?.aborted) {
    throw new ExportCancelledError();
  }
  const opts = normalizeClipExportOptions(params.options, clip);

  if (isDefaultMasterExport(opts, clip)) {
    return { filePath: sourceAbsPath, format: 'mp4', options: opts };
  }

  const masterDims = resolveExportDimensions(
    clip.aspectRatio,
    clip.talkingEdit?.exportSettings?.resolution ?? '1080p'
  );
  const targetDims = resolveExportDimensions(clip.aspectRatio, opts.resolution);
  const probed = await probeVideo(sourceAbsPath).catch(() => undefined);
  const currentW = probed?.width ?? masterDims.width;
  const currentH = probed?.height ?? masterDims.height;

  const sourceStat = fs.statSync(sourceAbsPath);
  const sig = crypto
    .createHash('sha1')
    .update(
      JSON.stringify({
        sourceAbsPath,
        mtimeMs: Math.round(sourceStat.mtimeMs),
        size: sourceStat.size,
        opts,
      })
    )
    .digest('hex')
    .slice(0, 12);

  const outRelPath = path.join(
    'clips',
    clip.projectId,
    `${clip.id}-exp-${sig}.${opts.format}`
  );
  const outAbsPath = storage.getFilePath(outRelPath);

  if (fs.existsSync(outAbsPath)) {
    try {
      const outStat = fs.statSync(outAbsPath);
      if (outStat.size > 1024 && outStat.mtimeMs >= sourceStat.mtimeMs) {
        return { filePath: outAbsPath, format: opts.format, options: opts };
      }
    } catch {
      // Proceed to encode
    }
  }

  await fs.promises.mkdir(path.dirname(outAbsPath), { recursive: true });

  const args: string[] = ['-y', '-i', sourceAbsPath];

  const vfParts: string[] = [];
  if (currentW !== targetDims.width || currentH !== targetDims.height) {
    vfParts.push(`scale=${targetDims.width}:${targetDims.height}:flags=lanczos,setsar=1`);
  }
  if (vfParts.length > 0) {
    args.push('-vf', vfParts.join(','));
  }

  if (opts.fps !== 'original') {
    args.push('-r', opts.fps);
  }

  const hasAudio = probed ? probed.hasAudio : true;

  if (opts.format === 'webm') {
    const vp9Crf = opts.quality === 'high' ? '24' : opts.quality === 'compact' ? '37' : '31';
    args.push(
      '-c:v',
      'libvpx-vp9',
      '-b:v',
      '0',
      '-crf',
      vp9Crf,
      '-deadline',
      'realtime',
      '-cpu-used',
      '4',
      '-row-mt',
      '1',
      '-pix_fmt',
      'yuv420p'
    );
    if (hasAudio) {
      args.push('-c:a', 'libopus', '-b:a', '128k');
    } else {
      args.push('-an');
    }
  } else {
    if (opts.codec === 'h265') {
      const crf = opts.quality === 'high' ? '20' : opts.quality === 'compact' ? '28' : '24';
      args.push(
        '-c:v',
        'libx265',
        '-preset',
        'veryfast',
        '-crf',
        crf,
        '-tag:v',
        'hvc1',
        '-pix_fmt',
        'yuv420p'
      );
    } else {
      const crf = opts.quality === 'high' ? '18' : opts.quality === 'compact' ? '27' : '22';
      args.push(
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        crf,
        '-pix_fmt',
        'yuv420p'
      );
    }
    if (hasAudio) {
      args.push('-c:a', 'aac', '-b:a', '192k');
    } else {
      args.push('-an');
    }
    args.push('-movflags', '+faststart');
  }

  args.push(outAbsPath);

  try {
    await execFfmpegWithProgress(args, {
      durationSec: probed?.durationSec,
      signal,
      onProgress: (ratio) => {
        const pct = Math.round(74 + Math.max(0, Math.min(1, ratio)) * 24);
        params.onProgress?.(
          pct,
          `Convertendo para ${opts.resolution.toUpperCase()} · ${opts.format.toUpperCase()}${opts.fps !== 'original' ? ` · ${opts.fps}fps` : ''} (${Math.round(ratio * 100)}%)...`
        );
      },
    });
    if (signal?.aborted) {
      throw new ExportCancelledError();
    }
  } catch (err) {
    await fs.promises.rm(outAbsPath, { force: true }).catch(() => undefined);
    throw err;
  }

  return { filePath: outAbsPath, format: opts.format, options: opts };
}


