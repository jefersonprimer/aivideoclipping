import crypto from 'crypto';
import { EventEmitter } from 'events';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { analyzeTranscriptForClips, transcribeAudioWithTimestamps } from './ai.ts';
import {
  extractAudio,
  extractThumbnail,
  generateAssContent,
  probeVideo,
  renderClipVideo,
} from './ffmpeg.ts';
import { detectSplitScreenTracks } from './splitScreen.ts';
import { analyzeAdaptiveFraming, type AdaptiveFramingPlan } from './adaptiveFraming.ts';
import { localSpeakerProvider } from './providers.ts';
import { db, storage } from './storage.ts';
import type {
  Clip,
  MediaFile,
  ProcessOptions,
  ProcessingJob,
  Project,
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

function updateJob(
  job: ProcessingJob,
  patch: Partial<ProcessingJob>
): ProcessingJob {
  Object.assign(job, patch);
  db.commit();
  jobEmitter.emit(`job:${job.id}`, { ...job });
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

  const job: ProcessingJob = {
    id: `job-${crypto.randomUUID().slice(0, 8)}`,
    projectId: project.id,
    mediaId: media.id,
    status: 'pending',
    progress: 0,
    message: 'Na fila de processamento...',
    createdAt: new Date().toISOString(),
  };

  state.jobs.unshift(job);
  project.activeJobId = job.id;
  project.updatedAt = new Date().toISOString();
  db.commit();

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

    let transcript: Transcript | undefined;
    let candidates: Array<{
      start: number;
      end: number;
      title: string;
      reason: string;
      score: number;
    }> = [];

    if (!media.hasAudio) {
      updateJob(job, {
        status: 'analyzing',
        progress: 45,
        message: 'Vídeo sem faixa de áudio. Selecionando trechos visuais...',
      });

      const total = Math.max(4, media.durationSec);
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
        const start = Number(Math.max(0, windowStart + Math.max(0, (step - targetLen) / 2)).toFixed(2));
        const end = Number(Math.min(total, start + Math.min(targetLen, step)).toFixed(2));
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
          start: 0,
          end: Number(Math.min(total, options.maxDurationSec).toFixed(2)),
          title: 'Corte Visual Principal',
          reason: 'Arquivo sem faixa de áudio; trecho inicial selecionado automaticamente.',
          score: 70,
        });
      }
    } else {
      // Check if we already have a transcript for this media file
      transcript = state.transcripts.find(
        (t) => t.projectId === project.id && t.mediaId === media.id
      );

      if (!transcript) {
        updateJob(job, {
          status: 'transcribing',
          progress: 22,
          message: 'Extraindo faixa de áudio para transcrição...',
        });

        const audioRelPath = path.join('audio', project.id, `${media.id}.mp3`);
        const audioAbsPath = storage.getFilePath(audioRelPath);
        await withStageMetrics(job.id, 'extrair áudio / ffmpeg', () => extractAudio(originalPath, audioAbsPath));
        media.audioRelativePath = audioRelPath;
        db.commit();

        checkCancelled(job.id);

        updateJob(job, {
          status: 'transcribing',
          progress: 38,
          message: 'Transcrevendo falas e timestamps com IA...',
        });

        const segments = await withStageMetrics(job.id, 'transcrever áudio / faster-whisper', () =>
          transcribeAudioWithTimestamps(audioAbsPath, project.language || 'pt-BR', media.durationSec)
        );

        if (process.env.SPEAKER_DIARIZATION_ENABLED === 'true') {
          try {
            const speakers = await withStageMetrics(job.id, 'diarização / pyannote', () => localSpeakerProvider.diarize(audioAbsPath));
            applySpeakerLabels(segments, speakers);
          } catch (error) {
            console.warn('Diarização local ignorada:', error instanceof Error ? error.message : error);
          }
        }

        transcript = {
          id: `tr-${crypto.randomUUID().slice(0, 8)}`,
          projectId: project.id,
          mediaId: media.id,
          language: project.language || 'pt-BR',
          segments,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };

        const transcriptRelPath = path.join(
          'transcripts',
          project.id,
          'transcript.json'
        );
        await storage.saveBuffer(
          transcriptRelPath,
          Buffer.from(JSON.stringify(transcript, null, 2), 'utf-8')
        );

        state.transcripts.push(transcript);
        db.commit();
      } else {
        updateJob(job, {
          status: 'transcribing',
          progress: 45,
          message: 'Reutilizando transcrição existente do vídeo...',
        });
      }

      checkCancelled(job.id);

      updateJob(job, {
        status: 'analyzing',
        progress: 56,
        message: 'Identificando os melhores momentos com gancho e conclusão...',
      });

      candidates = await withStageMetrics(job.id, 'selecionar momentos', () => analyzeTranscriptForClips(
        transcript.segments,
        media.durationSec,
        {
          targetClips: options.targetClips,
          minDurationSec: options.minDurationSec,
          maxDurationSec: options.maxDurationSec,
          language: project.language || 'pt-BR',
        }
      ));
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

    const createdClips: Clip[] = candidates.map((cand) => {
      const id = `clip-${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      return {
        id,
        projectId: project.id,
        mediaId: media.id,
        title: cand.title,
        reason: cand.reason,
        score: cand.score,
        startTime: cand.start,
        endTime: cand.end,
        aspectRatio:
          options.framingMode === 'split_screen' ? '9:16' : options.aspectRatio,
        framingMode: options.framingMode,
        cropOffsetX: 0.5,
        subtitleStyle: { ...options.subtitleStyle },
        renderStatus: 'rendering',
        createdAt: now,
        updatedAt: now,
      };
    });

    state.clips.push(...createdClips);
    db.commit();

    // Render each clip with FFmpeg
    const total = Math.max(1, createdClips.length);
    for (let i = 0; i < createdClips.length; i++) {
      checkCancelled(job.id);
      const clip = createdClips[i];
      const pct = 70 + Math.round(((i + 0.5) / total) * 26);

      updateJob(job, {
        status: 'rendering',
        progress: Math.min(96, pct),
        message: `Renderizando corte ${i + 1} de ${total}: "${clip.title}"`,
      });

      await withStageMetrics(job.id, `renderizar corte ${i + 1}/${total} / ffmpeg`, () => renderClipAsset(clip, media, transcript));
    }

    checkCancelled(job.id);

    project.updatedAt = new Date().toISOString();
    updateJob(job, {
      status: 'completed',
      progress: 100,
      completedAt: new Date().toISOString(),
      message: `Processamento concluído: ${createdClips.length} cortes prontos.`,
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

export async function renderClipAsset(
  clip: Clip,
  media: MediaFile,
  transcript?: Transcript
): Promise<Clip> {
  clip.renderStatus = 'rendering';
  clip.renderError = undefined;
  db.commit();

  try {
    storage.ensureProjectDirs(clip.projectId);
    const originalPath = storage.getFilePath(media.relativePath);
    let adaptiveFraming: AdaptiveFramingPlan | undefined;
    let speakerTurns: Array<{ start: number; end: number; speaker: string }> | undefined;

    if (
      process.env.SPEAKER_DIARIZATION_ENABLED === 'true' &&
      transcript
    ) {
      try {
        const audioRelPath = media.audioRelativePath || path.join('audio', media.projectId, `${media.id}.mp3`);
        const audioAbsPath = storage.getFilePath(audioRelPath);
        if (!fs.existsSync(audioAbsPath)) await extractAudio(originalPath, audioAbsPath);
        speakerTurns = await localSpeakerProvider.diarize(audioAbsPath);
        if (!transcript.segments.some((segment) => segment.speaker || segment.speakers?.length)) {
          applySpeakerLabels(transcript.segments, speakerTurns);
        }
        transcript.updatedAt = new Date().toISOString();
        media.audioRelativePath = audioRelPath;
        db.commit();
      } catch (error) {
        console.warn('Diarização do transcript existente ignorada:', error instanceof Error ? error.message : error);
      }
    }

    if (clip.framingMode === 'split_screen') {
      clip.aspectRatio = '9:16';
      if (transcript?.segments.some((segment) => segment.speaker || segment.speakers?.length)) {
        try {
          adaptiveFraming = await analyzeAdaptiveFraming(
            originalPath,
            clip.startTime,
            clip.endTime,
            transcript.segments,
            speakerTurns
          );
        } catch (error) {
          console.warn('Enquadramento por falante ignorado:', error instanceof Error ? error.message : error);
        }
      }
      if (!adaptiveFraming && (!clip.splitScreen || !clip.splitScreen.autoDetected)) {
        clip.splitScreen = await detectSplitScreenTracks(
          originalPath,
          clip.startTime,
          clip.endTime,
          clip.splitScreen
        );
        db.commit();
      }
    }

    const subRelPath = path.join('subtitles', clip.projectId, `${clip.id}.ass`);
    const subAbsPath = storage.getFilePath(subRelPath);

    const segments = transcript?.segments ?? [];
    const assContent = generateAssContent(
      segments,
      clip.subtitleStyle,
      clip.aspectRatio,
      clip.startTime,
      clip.endTime
    );
    await storage.saveBuffer(subRelPath, Buffer.from(assContent, 'utf-8'));

    const clipRelPath = path.join('clips', clip.projectId, `${clip.id}.mp4`);
    const clipAbsPath = storage.getFilePath(clipRelPath);

    await renderClipVideo({
      originalPath,
      outClipPath: clipAbsPath,
      assPath: subAbsPath,
      startTime: clip.startTime,
      endTime: clip.endTime,
      srcWidth: media.width,
      srcHeight: media.height,
      hasAudio: media.hasAudio,
      aspectRatio: clip.aspectRatio,
      cropOffsetX: clip.cropOffsetX,
      framingMode: clip.framingMode,
      splitScreen: clip.splitScreen,
      adaptiveFraming,
      subtitleEnabled: clip.subtitleStyle.enabled,
    });

    const thumbRelPath = path.join('thumbnails', clip.projectId, `${clip.id}.jpg`);
    const thumbAbsPath = storage.getFilePath(thumbRelPath);
    const midPoint = Math.max(0.2, (clip.endTime - clip.startTime) * 0.25);
    await extractThumbnail(clipAbsPath, thumbAbsPath, midPoint).catch(() => undefined);

    clip.relativeSubtitlePath = subRelPath;
    clip.relativeVideoPath = clipRelPath;
    if (fs.existsSync(thumbAbsPath)) {
      clip.relativeThumbnailPath = thumbRelPath;
    }
    clip.renderStatus = 'ready';
    clip.renderedAt = new Date().toISOString();
    clip.updatedAt = new Date().toISOString();
    db.commit();
    return clip;
  } catch (err) {
    clip.renderStatus = 'error';
    clip.renderError = err instanceof Error ? err.message : 'Falha na renderização';
    clip.updatedAt = new Date().toISOString();
    db.commit();
    throw err;
  }
}
