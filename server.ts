import crypto from 'crypto';
import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { generateDemoPortugueseSpeechWav } from './server/ai.ts';
import {
  createDemoVideoFromAudio,
  diagnoseVideoPlayback,
  ExportCancelledError,
  extractFilmstrip,
  extractThumbnail,
  isExportCancelledError,
  probeVideo,
} from './server/ffmpeg.ts';
import {
  cancelInFlightClipRender,
  cancelJob,
  exportRenderedVideoVariant,
  isDefaultMasterExport,
  normalizeClipExportOptions,
  renderClipAsset,
  renderLocalizedClipVariant,
  startProcessingJob,
  subscribeToAllJobs,
  subscribeToJob,
} from './server/jobs.ts';
import {
  createDefaultSplitScreenConfig,
  detectSplitScreenTracks,
} from './server/splitScreen.ts';
import { db, DEFAULT_SUBTITLE_STYLE, storage } from './server/storage.ts';
import type {
  AiAvailableLayoutId,
  AiEmojiConfig,
  AspectRatio,
  AudioEnhancementPreset,
  AutoBrollMode,
  AutoHookConfig,
  BRollSuggestionMode,
  Clip,
  ClipExportCodec,
  ClipExportFormat,
  ClipExportFrameRate,
  ClipExportOptions,
  ClipExportQuality,
  ClipTitleGeneratorState,
  ColorEnhancementPreset,
  EnhancementOptions,
  FitLayoutCropRatio,
  FramingMode,
  GamingConfig,
  GamingDurationPreset,
  GamingFacecamMode,
  GamingIntensity,
  GamingMomentCategory,
  GamingVerticalLayout,
  LongVideoConfig,
  LongVideoDurationPreset,
  LongVideoMomentCategory,
  MediaFile,
  MotionGraphicsConfig,
  PipOverlayConfig,
  ProcessOptions,
  Project,
  SmartCropMode,
  SmartCutIntensity,
  SmartZoomIntensity,
  SplitPersonSettings,
  SplitScreenConfig,
  SmartLayoutConfig,
  SpeechCleanupMode,
  SubtitleStyle,
  TalkingEditClipMetadata,
  TalkingEditConfig,
  TalkingEditPreset,
  TalkingExportCodec,
  TalkingExportResolution,
  TitleToneMode,
  TranscriptSegment,
} from './server/types.ts';
import { downloadVideoFromUrl } from './server/urlImporter.ts';
import { createDefaultSmartLayout, suggestSmartLayout } from './server/smartLayout.ts';
import { sanitizeDynamicLayoutAnimationConfig } from './src/lib/dynamicLayoutAnimation.ts';
import { sanitizePipOverlayPatch } from './server/pipOverlay.ts';
import {
  probeMediaLibraryAsset,
  sanitizeAllowedClipAssetPath,
  sanitizeAudioMuteZones,
  sanitizeAudioOverlays,
  sanitizeMainBackground,
  sanitizeMainSource,
  sanitizeMainTransform,
  sanitizeMediaCropRect,
  sanitizeMediaOverlays,
  sanitizeMediaSequence,
} from './server/timelineMedia.ts';
import type { MediaLibraryItem, MediaLibraryKind } from './server/types.ts';
import { resolveDurationWindow } from './server/gaming/GamingClipGenerator.ts';
import { buildZipBuffer } from './server/gaming/ZipArchive.ts';
import { resyncSegmentWords } from './server/core/CaptionGenerationService.ts';
import { resolveLongVideoDurationWindow } from './server/longvideo/ClipBoundaryDetector.ts';
import { analyzeLongVideoContent } from './server/longvideo/LongVideoAnalyzer.ts';
import { regenerateTitlesForClipData } from './server/longvideo/MetadataGenerationService.ts';
import { resolveSmartCropPlanWithAnalysis } from './server/longvideo/SmartCropService.ts';
import { generateTitlesForClip } from './server/titles/TitleGeneratorService.ts';
import {
  MUSIC_LIBRARY_TRACKS,
  ensureLibraryMusicTrack,
  resolveAudioPresetConfig,
} from './server/talking/AudioEnhancementService.ts';
import { recomputeSmartCutMetrics } from './server/talking/SmartCutEngine.ts';
import { resolveColorPresetConfig } from './server/talking/VideoEnhancementService.ts';
import {
  AUTO_HOOK_TEMPLATES,
  sanitizeAutoHookConfig,
} from './server/autohook/HookTemplateEngine.ts';
import { prepareAutoHookForClip } from './server/autohook/AutoHookCompositionService.ts';
import { analyzeClipForAutoHook } from './server/autohook/AutoHookAnalyzer.ts';
import { generateAutoHookHeadlines } from './server/autohook/HeadlineGenerator.ts';
import {
  computeHookPreviewPlan,
  extractHookIntroFrame,
} from './server/autohook/HookPreviewRenderer.ts';
import {
  MOTION_TEMPLATES,
  sanitizeMotionGraphicsConfig,
} from './server/motiongraphics/MotionTemplateEngine.ts';
import {
  computeMotionPreviewPlan,
  prepareMotionGraphicsForClip,
} from './server/motiongraphics/MotionGraphicsRenderer.ts';
import {
  analyzeSpeechCleanupForClip,
  type SpeechCleanupProgressEvent,
} from './server/speechcleanup/SpeechCleanupAnalyzer.ts';
import { analyzeTranscriptForAiEmojis } from './server/aiemoji/AiEmojiAnalyzer.ts';
import {
  createDefaultAiEmojiConfig,
  sanitizeAiEmojiConfig,
  sanitizeSubtitleEmojis,
} from './server/aiemoji/EmojiCategoryCatalog.ts';
import {
  applySpeechCleanupAction,
  buildTrackedTranscriptText,
  createDefaultSpeechCleanupConfig,
  syncTalkingEditFromSpeechCleanup,
  type SpeechCleanupActionType,
} from './server/speechcleanup/TranscriptChangeTracker.ts';
import { transcribeMediaRangeWithCache } from './server/core/AudioTranscriptionService.ts';
import type {
  AutoSfxConfig,
  AutoSfxEvent,
  EnhanceAudioConfig,
  SfxCategory,
  SpeechCleanupConfig,
} from './server/types.ts';
import {
  createDefaultEnhanceAudioConfig,
  EnhanceAudioCancelledError,
  sanitizeEnhanceAudioConfig,
} from './server/audioenhance/AudioAnalyzer.ts';
import { detectAvailableAudioBackends } from './server/audioenhance/DenoiserBackends.ts';
import {
  cancelEnhanceAudioTask,
  getLatestEnhanceAudioProgress,
  isEnhanceAudioProcessing,
  processEnhanceAudioForClip,
  resolveExistingEnhancedAudioPath,
  restoreOriginalAudioForClip,
  subscribeEnhanceAudioProgress,
} from './server/audioenhance/EnhanceAudioService.ts';
import {
  analyzeVideoForAutoSfx,
  AutoSfxCancelledError,
  cancelAutoSfxTask,
  emitAutoSfxProgress,
  finishAutoSfxTask,
  isAutoSfxProcessing,
  registerAutoSfxTask,
  subscribeAutoSfxProgress,
} from './server/autosfx/AutoSfxAnalyzer.ts';
import {
  renderAutoSfxMixPreviewAudio,
  resolveEffectiveAutoSfxEvents,
} from './server/autosfx/AutoSfxMixerService.ts';
import {
  applyAutoSfxAction,
  createDefaultAutoSfxConfig,
  sanitizeAutoSfxConfig,
  selectAutoSfxEvents,
  type AutoSfxActionType,
} from './server/autosfx/AutoSfxSelectionService.ts';
import {
  ensureBuiltinSfxLibrary,
  listSfxLibrary,
  resolveSafeSfxFileByCategoryAndName,
  sanitizeSfxCategory,
  sanitizeSfxFilename,
} from './server/autosfx/SfxLibraryService.ts';
import type { AutoZoomConfig, AutoZoomKeyframe, AutoZoomMovementType } from './server/types.ts';
import { analyzeClipForAutoZoom } from './server/autozoom/AutoZoomAnalyzer.ts';
import {
  applyAutoZoomAction,
  createDefaultAutoZoomConfig,
  generateAutoZoomKeyframes,
  sanitizeAutoZoomConfig,
  type AutoZoomActionType,
} from './server/autozoom/AutoZoomKeyframeService.ts';
import {
  AutoZoomCancelledError,
  cancelAutoZoomTask,
  emitAutoZoomProgress,
  finishAutoZoomTask,
  isAutoZoomProcessing,
  registerAutoZoomTask,
  subscribeAutoZoomProgress,
} from './server/autozoom/UnifiedTrackingService.ts';
import type { AutoTransitionConfig } from './server/types.ts';
import {
  analyzeClipForAutoTransitions,
  AutoTransitionsCancelledError,
  cancelAutoTransitionsTask,
  emitAutoTransitionsProgress,
  finishAutoTransitionsTask,
  isAutoTransitionsProcessing,
  registerAutoTransitionsTask,
  subscribeAutoTransitionsProgress,
} from './server/autotransitions/AutoTransitionsAnalyzer.ts';
import {
  applyAutoTransitionsAction,
  createDefaultAutoTransitionConfig,
  sanitizeAutoTransitionConfig,
  selectAutoTransitions,
  type AutoTransitionsActionPayload,
} from './server/autotransitions/AutoTransitionsSelectionService.ts';
import type { AutoColorConfig } from './server/types.ts';
import {
  analyzeClipForAutoColor,
  AutoColorCancelledError,
  cancelAutoColorTask,
  emitAutoColorProgress,
  finishAutoColorTask,
  isAutoColorProcessing,
  registerAutoColorTask,
  subscribeAutoColorProgress,
} from './server/autocolor/AutoColorAnalyzer.ts';
import {
  applyAutoColorAction,
  createDefaultAutoColorConfig,
  recomputeForModeFromCache,
  sanitizeAutoColorConfig,
  type AutoColorActionPayload,
} from './server/autocolor/AutoColorSelectionService.ts';
import type {
  CaptionTranslationConfig,
  ClipLocalizedVersion,
  VoiceDubbingConfig,
} from './server/types.ts';
import {
  SUPPORTED_LOCALIZATION_LANGUAGES,
  VOICE_DUBBING_PROFILES,
  normalizeLanguageCode,
} from './server/localization/LanguageCatalog.ts';
import { listAvailableTranslationProviders } from './server/localization/TranslationProviderService.ts';
import { listAvailableVoiceProviders } from './server/localization/VoiceSynthesisProvider.ts';
import {
  applyCaptionTranslationAction,
  cancelCaptionTranslationTask,
  createDefaultCaptionTranslationConfig,
  emitCaptionTranslationProgress,
  finishCaptionTranslationTask,
  formatSubtitlesSrt,
  formatSubtitlesVtt,
  generateCaptionTranslationForClip,
  regenerateSingleCaptionSegment,
  registerCaptionTranslationTask,
  sanitizeCaptionTranslationConfig,
  subscribeCaptionTranslationProgress,
  type CaptionTranslationActionPayload,
} from './server/localization/CaptionTranslationService.ts';
import {
  applyVoiceDubbingAction,
  cancelVoiceDubbingTask,
  createDefaultVoiceDubbingConfig,
  emitVoiceDubbingProgress,
  extractClipOriginalAudioWav,
  finishVoiceDubbingTask,
  generateVoiceDubbingForClip,
  regenerateSingleDubbedSegment,
  registerVoiceDubbingTask,
  sanitizeVoiceDubbingConfig,
  subscribeVoiceDubbingProgress,
  type VoiceDubbingActionPayload,
} from './server/localization/VoiceDubbingService.ts';

const PORT = Number(process.env.PORT || 3000);
const ALLOWED_VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.webm', '.mkv', '.m4v']);
const ALLOWED_AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg']);
const ALLOWED_BROLL_IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const ALLOWED_MEDIA_IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
const ALLOWED_BROLL_VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.webm', '.mkv', '.m4v']);

const MAX_STREAM_CHUNK_BYTES = 4 * 1024 * 1024;

function streamVideoWithRange(
  req: express.Request,
  res: express.Response,
  filePath: string,
  downloadName?: string,
  cacheControl = 'no-transform'
): void {
  try {
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Arquivo de vídeo não encontrado.' });
      return;
    }

    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size <= 0) {
      res.status(404).json({ error: 'Arquivo de vídeo indisponível.' });
      return;
    }
    fs.accessSync(filePath, fs.constants.R_OK);
    const fileSize = stat.size;
    const ext = path.extname(filePath).toLowerCase();
    let contentType =
      ext === '.wav'
        ? 'audio/wav'
        : ext === '.mp3'
          ? 'audio/mpeg'
          : ext === '.webm'
            ? 'video/webm'
            : ext === '.mkv'
              ? 'video/x-matroska'
              : ext === '.mov'
                ? 'video/quicktime'
                : 'video/mp4';

    if (contentType === 'video/mp4' && fileSize >= 4) {
      let fd: number | undefined;
      try {
        fd = fs.openSync(filePath, 'r');
        const magic = Buffer.alloc(4);
        fs.readSync(fd, magic, 0, 4, 0);
        if (magic[0] === 0x1a && magic[1] === 0x45 && magic[2] === 0xdf && magic[3] === 0xa3) {
          contentType = 'video/x-matroska';
        }
      } catch {
        // Keep extension-based MIME fallback
      } finally {
        if (fd !== undefined) fs.closeSync(fd);
      }
    }

    if (downloadName) {
      const safeName = downloadName.replace(/[^a-zA-Z0-9._-]/g, '_');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    }

    const attachStreamError = (stream: fs.ReadStream) => {
      stream.on('error', (streamErr) => {
        console.error('Erro ao ler stream de vídeo:', streamErr);
        if (!res.headersSent) {
          res.status(500).json({ error: 'Erro ao ler arquivo de vídeo no servidor.' });
        } else {
          res.destroy();
        }
      });
    };

    const range = req.headers.range;
    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      let start: number;
      let requestedEnd: number;

      if (!parts[0] && parts[1]) {
        const suffixLength = parseInt(parts[1], 10);
        start = Math.max(0, fileSize - suffixLength);
        requestedEnd = fileSize - 1;
      } else {
        start = parseInt(parts[0], 10);
        requestedEnd = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
      }

      if (
        Number.isNaN(start) ||
        Number.isNaN(requestedEnd) ||
        start < 0 ||
        start >= fileSize ||
        requestedEnd < start
      ) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
        return;
      }

      const boundedEnd = Math.min(fileSize - 1, requestedEnd);
      const end = downloadName
        ? boundedEnd
        : Math.min(boundedEnd, start + MAX_STREAM_CHUNK_BYTES - 1);

      const chunkSize = end - start + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': contentType,
        'Cache-Control': cacheControl,
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const stream = fs.createReadStream(filePath, { start, end });
      attachStreamError(stream);
      res.on('close', () => {
        if (!res.writableEnded && !stream.destroyed) stream.destroy();
      });
      stream.pipe(res);
    } else {
      res.writeHead(200, {
        'Content-Length': fileSize,
        'Accept-Ranges': 'bytes',
        'Content-Type': contentType,
        'Cache-Control': 'no-transform',
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const stream = fs.createReadStream(filePath);
      attachStreamError(stream);
      res.on('close', () => {
        if (!res.writableEnded && !stream.destroyed) stream.destroy();
      });
      stream.pipe(res);
    }
  } catch (err) {
    console.error('Erro em streamVideoWithRange:', err);
    if (!res.headersSent) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Falha ao enviar arquivo de vídeo.',
      });
    }
  }
}

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, _file, cb) => {
      const projectId = String(req.params.id || '');
      if (!/^[a-zA-Z0-9_-]+$/.test(projectId)) {
        cb(new Error('ID de projeto inválido.'), '');
        return;
      }
      storage.ensureProjectDirs(projectId);
      cb(null, storage.getFilePath(path.join('originals', projectId)));
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase() || '.mp4';
      const safeExt = ALLOWED_VIDEO_EXTENSIONS.has(ext) ? ext : '.mp4';
      cb(null, `source-${Date.now()}${safeExt}`);
    },
  }),
  limits: {
    fileSize: 5 * 1024 * 1024 * 1024, // 5 GB local limit
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const isVideoMime = file.mimetype.startsWith('video/');
    if (ALLOWED_VIDEO_EXTENSIONS.has(ext) || isVideoMime) {
      cb(null, true);
    } else {
      cb(new Error('Formato não suportado. Envie arquivos MP4, MOV, WebM ou MKV.'));
    }
  },
});

const musicUpload = multer({
  storage: multer.diskStorage({
    destination: (req, _file, cb) => {
      const projectId = String(req.params.id || '');
      if (!/^[a-zA-Z0-9_-]+$/.test(projectId)) {
        cb(new Error('ID de projeto inválido.'), '');
        return;
      }
      storage.ensureProjectDirs(projectId);
      cb(null, storage.getFilePath(path.join('music_library', projectId)));
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const safeExt = ALLOWED_AUDIO_EXTENSIONS.has(ext) ? ext : '.mp3';
      cb(null, `music-${Date.now()}${safeExt}`);
    },
  }),
  limits: { fileSize: 1024 * 1024 * 40 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ALLOWED_AUDIO_EXTENSIONS.has(ext) || file.mimetype.startsWith('audio/')) {
      cb(null, true);
    } else {
      cb(new Error('Envie um arquivo de áudio MP3, WAV, M4A, AAC ou OGG.'));
    }
  },
});

const brollUpload = multer({
  storage: multer.diskStorage({
    destination: (req, _file, cb) => {
      const resolvedProjectId = (
        req as express.Request & { resolvedProjectId?: string }
      ).resolvedProjectId;
      if (!resolvedProjectId || !/^[a-zA-Z0-9_-]+$/.test(resolvedProjectId)) {
        cb(new Error('Projeto do B-Roll inválido.'), '');
        return;
      }
      storage.ensureProjectDirs(resolvedProjectId);
      cb(null, storage.getFilePath(path.join('broll_assets', resolvedProjectId)));
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const safeExt =
        ALLOWED_BROLL_IMAGE_EXTENSIONS.has(ext) || ALLOWED_BROLL_VIDEO_EXTENSIONS.has(ext)
          ? ext
          : '.mp4';
      cb(null, `broll-${Date.now()}${safeExt}`);
    },
  }),
  limits: { fileSize: 1024 * 1024 * 150 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const isMedia =
      ALLOWED_BROLL_IMAGE_EXTENSIONS.has(ext) ||
      ALLOWED_BROLL_VIDEO_EXTENSIONS.has(ext) ||
      file.mimetype.startsWith('image/') ||
      file.mimetype.startsWith('video/');
    if (isMedia) {
      cb(null, true);
    } else {
      cb(new Error('Envie uma imagem (JPG, PNG, WebP) ou vídeo (MP4, MOV, WebM).'));
    }
  },
});

const pipUpload = multer({
  storage: multer.diskStorage({
    destination: (req, _file, cb) => {
      const resolvedProjectId = (
        req as express.Request & { resolvedProjectId?: string }
      ).resolvedProjectId;
      if (!resolvedProjectId || !/^[a-zA-Z0-9_-]+$/.test(resolvedProjectId)) {
        cb(new Error('Projeto do vídeo PiP inválido.'), '');
        return;
      }
      storage.ensureProjectDirs(resolvedProjectId);
      cb(null, storage.getFilePath(path.join('pip_assets', resolvedProjectId)));
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase() || '.mp4';
      const safeExt = ALLOWED_VIDEO_EXTENSIONS.has(ext) ? ext : '.mp4';
      cb(null, `pip-${Date.now()}${safeExt}`);
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024 * 1024 }, // 5 GB local limit
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const isVideoMime = file.mimetype.startsWith('video/');
    if (ALLOWED_VIDEO_EXTENSIONS.has(ext) || isVideoMime) {
      cb(null, true);
    } else {
      cb(new Error('Formato não suportado para PiP. Envie MP4, MOV, WebM ou MKV.'));
    }
  },
});

const sfxUpload = multer({
  storage: multer.diskStorage({
    destination: (req, _file, cb) => {
      const cat = sanitizeSfxCategory(
        typeof req.query.category === 'string'
          ? req.query.category
          : typeof req.body?.category === 'string'
            ? req.body.category
            : undefined
      );
      const dir = storage.resolveSafePath(path.join('sfx_library', cat));
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase() === '.mp3' ? '.mp3' : '.wav';
      const stem = sanitizeSfxFilename(path.basename(file.originalname, path.extname(file.originalname)));
      cb(null, `${stem}-${Date.now().toString(36)}${ext}`);
    },
  }),
  limits: { fileSize: 1024 * 1024 * 15 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext === '.wav' || ext === '.mp3') {
      cb(null, true);
    } else {
      cb(new Error('Envie um arquivo de efeito sonoro WAV ou MP3.'));
    }
  },
});

async function bootstrap() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  // Health check
  app.get('/api/v1/health', (_req, res) => {
    res.json({
      status: 'ok',
      storageDriver: 'local',
      aiWorkerConfigured: Boolean(process.env.AI_WORKER_URL),
      timestamp: new Date().toISOString(),
    });
  });

  // Projects CRUD
  app.get('/api/v1/projects', (_req, res) => {
    const state = db.get();
    const enriched = state.projects.map((p) => {
      const media = state.mediaFiles.find((m) => m.id === p.mediaId);
      const clipsCount = state.clips.filter((c) => c.projectId === p.id).length;
      const latestJob = state.jobs.find((j) => j.projectId === p.id);
      return {
        ...p,
        media: media ?? null,
        clipsCount,
        latestJob: latestJob ?? null,
      };
    });
    res.json({ projects: enriched });
  });

  app.post('/api/v1/projects', (req, res) => {
    const { name, description, language } = req.body as {
      name?: string;
      description?: string;
      language?: string;
    };

    const trimmedName = (name ?? '').trim();
    if (!trimmedName) {
      res.status(400).json({ error: 'O nome do projeto é obrigatório.' });
      return;
    }

    const now = new Date().toISOString();
    const project: Project = {
      id: `proj-${crypto.randomUUID().slice(0, 8)}`,
      name: trimmedName.slice(0, 120),
      description: (description ?? '').trim().slice(0, 500),
      language: (language ?? db.get().settings.defaultLanguage ?? 'pt-BR').trim(),
      createdAt: now,
      updatedAt: now,
    };

    storage.ensureProjectDirs(project.id);
    db.get().projects.unshift(project);
    db.commit();
    res.status(201).json({ project });
  });

  app.get('/api/v1/projects/:id', (req, res) => {
    const state = db.get();
    const project = state.projects.find((p) => p.id === req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Projeto não encontrado.' });
      return;
    }
    const media = state.mediaFiles.find((m) => m.id === project.mediaId) ?? null;
    const transcript =
      state.transcripts.find((t) => t.projectId === project.id) ?? null;
    const clips = state.clips.filter((c) => c.projectId === project.id);
    const jobs = state.jobs.filter((j) => j.projectId === project.id);

    res.json({ project, media, transcript, clips, jobs });
  });

  app.patch('/api/v1/projects/:id', (req, res) => {
    const project = db.get().projects.find((p) => p.id === req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Projeto não encontrado.' });
      return;
    }
    const { name, description, language } = req.body as Partial<Project>;
    if (typeof name === 'string' && name.trim()) {
      project.name = name.trim().slice(0, 120);
    }
    if (typeof description === 'string') {
      project.description = description.trim().slice(0, 500);
    }
    if (typeof language === 'string' && language.trim()) {
      project.language = language.trim();
    }
    project.updatedAt = new Date().toISOString();
    db.commit();
    res.json({ project });
  });

  app.delete('/api/v1/projects/:id', async (req, res) => {
    try {
      const state = db.get();
      const idx = state.projects.findIndex((p) => p.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'Projeto não encontrado.' });
        return;
      }

      const projectId = state.projects[idx].id;
      for (const job of state.jobs) {
        if (job.projectId === projectId) {
          cancelJob(job.id);
        }
      }
      for (const clip of state.clips) {
        if (clip.projectId === projectId) {
          cancelInFlightClipRender(clip.id);
        }
      }

      const [removed] = state.projects.splice(idx, 1);
      state.mediaFiles = state.mediaFiles.filter((m) => m.projectId !== removed.id);
      state.mediaLibrary = (state.mediaLibrary ?? []).filter((m) => m.projectId !== removed.id);
      state.transcripts = state.transcripts.filter((t) => t.projectId !== removed.id);
      state.clips = state.clips.filter((c) => c.projectId !== removed.id);
      state.jobs = state.jobs.filter((j) => j.projectId !== removed.id);
      db.commit();

      await storage.deleteProjectFilesAsync(removed.id);
      res.json({ deleted: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao excluir projeto.';
      res.status(500).json({ error: msg });
    }
  });

  // Upload video file to local storage + run FFprobe + thumbnail
  app.post('/api/v1/projects/:id/upload', (req, res) => {
    const project = db.get().projects.find((p) => p.id === req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Projeto não encontrado.' });
      return;
    }

    upload.single('video')(req, res, async (uploadErr) => {
      if (uploadErr) {
        if ((uploadErr as { code?: string }).code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({ error: 'Tamanho de arquivo inválido (limite máximo de 5 GB).' });
          return;
        }
        res.status(400).json({ error: uploadErr.message || 'Erro no upload do vídeo.' });
        return;
      }

      if (!req.file) {
        res.status(400).json({ error: 'Nenhum arquivo de vídeo enviado.' });
        return;
      }

      try {
        const mediaFile = await registerUploadedVideoFile(
          project,
          req.file.path,
          req.file.originalname,
          req.file.mimetype,
          req.file.size
        );
        res.status(201).json({ media: mediaFile });
      } catch (err) {
        fs.unlink(req.file.path, () => undefined);
        const msg =
          err instanceof Error ? err.message : 'Falha ao analisar arquivo de vídeo.';
        res.status(400).json({ error: msg });
      }
    });
  });

  // Chunked upload endpoints (4 MB chunks bypass 32 MB proxy request limits)
  const chunkSessions = new Map<
    string,
    {
      projectId: string;
      absPath: string;
      originalFilename: string;
      mimeType: string;
      expectedSize: number;
      writtenBytes: number;
    }
  >();

  async function registerUploadedVideoFile(
    project: Project,
    absPath: string,
    originalFilename: string,
    mimeType: string,
    sizeBytes: number
  ): Promise<MediaFile> {
    const probe = await probeVideo(absPath);
    const mediaId = `media-${crypto.randomUUID().slice(0, 8)}`;
    const relativePath = path.join(
      'originals',
      project.id,
      path.basename(absPath)
    );
    const thumbRelPath = path.join(
      'thumbnails',
      project.id,
      `${mediaId}.jpg`
    );
    const thumbAbsPath = storage.getFilePath(thumbRelPath);

    await extractThumbnail(
      absPath,
      thumbAbsPath,
      Math.min(2, probe.durationSec * 0.1)
    ).catch(() => undefined);

    const state = db.get();
    if (project.mediaId) {
      state.mediaFiles = state.mediaFiles.filter((m) => m.projectId !== project.id);
      state.transcripts = state.transcripts.filter((t) => t.projectId !== project.id);
      state.clips = state.clips.filter((c) => c.projectId !== project.id);
    }

    const mediaFile: MediaFile = {
      id: mediaId,
      projectId: project.id,
      originalFilename,
      mimeType: mimeType || 'video/mp4',
      relativePath,
      thumbnailRelativePath: fs.existsSync(thumbAbsPath) ? thumbRelPath : undefined,
      sizeBytes,
      durationSec: probe.durationSec,
      width: probe.width,
      height: probe.height,
      fps: probe.fps,
      videoCodec: probe.videoCodec,
      audioCodec: probe.audioCodec,
      hasAudio: probe.hasAudio,
      createdAt: new Date().toISOString(),
    };

    state.mediaFiles.push(mediaFile);
    project.mediaId = mediaFile.id;
    project.updatedAt = new Date().toISOString();
    db.commit();
    return mediaFile;
  }

  app.post('/api/v1/projects/:id/upload/init', (req, res) => {
    const project = db.get().projects.find((p) => p.id === req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Projeto não encontrado.' });
      return;
    }

    const { filename, mimeType, sizeBytes } = req.body as {
      filename?: string;
      mimeType?: string;
      sizeBytes?: number;
    };

    const originalFilename = (filename || 'video.mp4').trim();
    const ext = path.extname(originalFilename).toLowerCase();
    const isVideoMime = (mimeType || '').startsWith('video/');
    if (!ALLOWED_VIDEO_EXTENSIONS.has(ext) && !isVideoMime) {
      res.status(400).json({
        error: 'Formato não suportado. Envie arquivos MP4, MOV, WebM ou MKV.',
      });
      return;
    }

    const size = Number(sizeBytes) || 0;
    if (size <= 0 || size > 5 * 1024 * 1024 * 1024) {
      res.status(400).json({
        error: 'Tamanho de arquivo inválido (limite máximo de 5 GB).',
      });
      return;
    }

    storage.ensureProjectDirs(project.id);
    const safeExt = ALLOWED_VIDEO_EXTENSIONS.has(ext) ? ext : '.mp4';
    const uploadId = `up-${crypto.randomUUID().slice(0, 12)}`;
    const absPath = storage.getFilePath(
      path.join('originals', project.id, `source-${Date.now()}${safeExt}`)
    );

    fs.writeFileSync(absPath, Buffer.alloc(0));

    chunkSessions.set(uploadId, {
      projectId: project.id,
      absPath,
      originalFilename,
      mimeType: mimeType || 'video/mp4',
      expectedSize: size,
      writtenBytes: 0,
    });

    res.status(201).json({ uploadId });
  });

  app.post(
    '/api/v1/projects/:id/upload/chunk',
    express.raw({ type: 'application/octet-stream', limit: '10mb' }),
    async (req, res) => {
      const uploadId = String(req.query.uploadId || '');
      const session = chunkSessions.get(uploadId);
      if (!session || session.projectId !== req.params.id) {
        res.status(404).json({ error: 'Sessão de upload não encontrada.' });
        return;
      }

      if (!Buffer.isBuffer(req.body)) {
        res.status(400).json({ error: 'Bloco binário inválido.' });
        return;
      }

      if (session.writtenBytes + req.body.length > 5 * 1024 * 1024 * 1024) {
        chunkSessions.delete(uploadId);
        fs.unlink(session.absPath, () => undefined);
        res.status(413).json({ error: 'Arquivo excede o limite máximo de 5 GB.' });
        return;
      }

      try {
        await fs.promises.appendFile(session.absPath, req.body);
        session.writtenBytes += req.body.length;
        res.json({ receivedBytes: req.body.length });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao gravar bloco.';
        res.status(500).json({ error: msg });
      }
    }
  );

  app.post('/api/v1/projects/:id/upload/complete', async (req, res) => {
    const project = db.get().projects.find((p) => p.id === req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Projeto não encontrado.' });
      return;
    }

    const { uploadId } = req.body as { uploadId?: string };
    const session = uploadId ? chunkSessions.get(uploadId) : undefined;
    if (!session || session.projectId !== project.id) {
      res.status(404).json({ error: 'Sessão de upload não encontrada.' });
      return;
    }
    chunkSessions.delete(uploadId!);

    try {
      const stat = fs.statSync(session.absPath);
      const mediaFile = await registerUploadedVideoFile(
        project,
        session.absPath,
        session.originalFilename,
        session.mimeType,
        stat.size
      );
      res.status(201).json({ media: mediaFile });
    } catch (err) {
      fs.unlink(session.absPath, () => undefined);
      const msg =
        err instanceof Error ? err.message : 'Falha ao analisar arquivo de vídeo.';
      res.status(400).json({ error: msg });
    }
  });

  // Import video from a public URL (direct video file or yt-dlp if installed locally)
  app.post('/api/v1/projects/:id/import-url', async (req, res) => {
    const project = db.get().projects.find((p) => p.id === req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Projeto não encontrado.' });
      return;
    }

    const { url } = req.body as { url?: string };
    if (!url || !url.trim()) {
      res.status(400).json({ error: 'Informe a URL do vídeo.' });
      return;
    }

    let downloadedPath: string | undefined;
    try {
      storage.ensureProjectDirs(project.id);
      const destDir = storage.getFilePath(path.join('originals', project.id));
      const downloaded = await downloadVideoFromUrl(url, destDir);
      downloadedPath = downloaded.absPath;

      const mediaFile = await registerUploadedVideoFile(
        project,
        downloaded.absPath,
        downloaded.originalFilename,
        downloaded.mimeType,
        downloaded.sizeBytes
      );

      res.status(201).json({ media: mediaFile });
    } catch (err) {
      if (downloadedPath) {
        fs.unlink(downloadedPath, () => undefined);
      }
      const msg =
        err instanceof Error ? err.message : 'Falha ao importar vídeo pelo link.';
      res.status(400).json({ error: msg });
    }
  });

  // Generate a spoken Portuguese demo using the optional local Piper provider + FFmpeg
  app.post('/api/v1/projects/:id/demo-video', async (req, res) => {
    const project = db.get().projects.find((p) => p.id === req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Projeto não encontrado.' });
      return;
    }

    try {
      storage.ensureProjectDirs(project.id);
      const wavBuffer = await generateDemoPortugueseSpeechWav();
      const wavRelPath = path.join('audio', project.id, 'demo-tts.wav');
      await storage.saveBuffer(wavRelPath, wavBuffer);

      const videoRelPath = path.join('originals', project.id, `demo-${Date.now()}.mp4`);
      const videoAbsPath = storage.getFilePath(videoRelPath);
      await createDemoVideoFromAudio(storage.getFilePath(wavRelPath), videoAbsPath);

      const probe = await probeVideo(videoAbsPath);
      const stat = fs.statSync(videoAbsPath);
      const mediaId = `media-${crypto.randomUUID().slice(0, 8)}`;
      const thumbRelPath = path.join('thumbnails', project.id, `${mediaId}.jpg`);
      const thumbAbsPath = storage.getFilePath(thumbRelPath);
      await extractThumbnail(videoAbsPath, thumbAbsPath, 1).catch(() => undefined);

      const state = db.get();
      state.mediaFiles = state.mediaFiles.filter((m) => m.projectId !== project.id);
      state.transcripts = state.transcripts.filter((t) => t.projectId !== project.id);
      state.clips = state.clips.filter((c) => c.projectId !== project.id);

      const mediaFile: MediaFile = {
        id: mediaId,
        projectId: project.id,
        originalFilename: 'podcast-ia-demonstracao.mp4',
        mimeType: 'video/mp4',
        relativePath: videoRelPath,
        thumbnailRelativePath: fs.existsSync(thumbAbsPath) ? thumbRelPath : undefined,
        sizeBytes: stat.size,
        durationSec: probe.durationSec,
        width: probe.width,
        height: probe.height,
        fps: probe.fps,
        videoCodec: probe.videoCodec,
        audioCodec: probe.audioCodec,
        hasAudio: probe.hasAudio,
        createdAt: new Date().toISOString(),
      };

      state.mediaFiles.push(mediaFile);
      project.mediaId = mediaFile.id;
      project.updatedAt = new Date().toISOString();
      db.commit();

      res.status(201).json({ media: mediaFile });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Falha ao criar vídeo de demonstração.';
      res.status(500).json({ error: msg });
    }
  });

  // Media streaming & deletion
  app.get('/api/v1/media/:id', (req, res) => {
    const media = db.get().mediaFiles.find((m) => m.id === req.params.id);
    if (!media) {
      res.status(404).json({ error: 'Mídia não encontrada.' });
      return;
    }
    res.json({ media });
  });

  app.get('/api/v1/media/:id/stream', (req, res) => {
    const media = db.get().mediaFiles.find((m) => m.id === req.params.id);
    if (!media) {
      res.status(404).json({ error: 'Mídia não encontrada.' });
      return;
    }
    const filePath = storage.getFilePath(media.relativePath);
    streamVideoWithRange(req, res, filePath, undefined, 'private, max-age=3600, no-transform');
  });

  app.get('/api/v1/media/:id/diagnostics', async (req, res) => {
    const media = db.get().mediaFiles.find((m) => m.id === req.params.id);
    if (!media) {
      res.status(404).json({ error: 'Mídia não encontrada.' });
      return;
    }
    const filePath = storage.getFilePath(media.relativePath);
    const diag = await diagnoseVideoPlayback(filePath, media.sizeBytes);
    res.json(diag);
  });

  const filmstripTasks = new Map<string, Promise<string[]>>();

  app.get('/api/v1/media/:id/filmstrip', async (req, res) => {
    const media = db.get().mediaFiles.find((m) => m.id === req.params.id);
    if (!media) {
      res.status(404).json({ error: 'Mídia não encontrada.' });
      return;
    }

    const rawRel =
      typeof req.query.relativePath === 'string' && req.query.relativePath.trim()
        ? req.query.relativePath.trim()
        : undefined;
    let videoPath = storage.getFilePath(media.relativePath);
    let effectiveDuration = media.durationSec;
    let sourceKey = media.id;

    if (rawRel && rawRel !== media.relativePath) {
      const safeRel = sanitizeAllowedClipAssetPath(rawRel, media.projectId);
      if (!safeRel) {
        res.status(404).json({ error: 'Arquivo de vídeo não encontrado.' });
        return;
      }
      videoPath = storage.getFilePath(safeRel);
      sourceKey = crypto.createHash('sha1').update(safeRel).digest('hex').slice(0, 12);
      const probed = await probeMediaLibraryAsset(videoPath, 'video').catch(() => undefined);
      effectiveDuration = Math.max(1, probed?.durationSec ?? media.durationSec);
    }

    if (!fs.existsSync(videoPath)) {
      res.status(404).json({ error: 'Arquivo de vídeo não encontrado.' });
      return;
    }

    const rawCount = Number(req.query.count);
    const frameCount =
      Number.isFinite(rawCount) && rawCount >= 2
        ? Math.min(16, Math.round(rawCount))
        : 8;

    const rawStart = req.query.start !== undefined ? Number(req.query.start) : 0;
    const rawEnd = req.query.end !== undefined ? Number(req.query.end) : effectiveDuration;
    const hasCustomRange =
      (req.query.start !== undefined || req.query.end !== undefined) &&
      Number.isFinite(rawStart) &&
      Number.isFinite(rawEnd);

    const startSec = hasCustomRange
      ? Math.max(0, Math.min(Math.max(0, effectiveDuration - 0.5), rawStart))
      : 0;
    const endSec = hasCustomRange
      ? Math.max(startSec + 0.4, Math.min(effectiveDuration, rawEnd))
      : effectiveDuration;

    const isDefaultFullStrip = !hasCustomRange && frameCount === 8;
    const filePrefix = isDefaultFullStrip
      ? sourceKey
      : `${sourceKey}-r${Math.round(startSec * 10)}-${Math.round(endSec * 10)}-n${frameCount}`;

    try {
      let task = filmstripTasks.get(filePrefix);
      if (!task) {
        const thumbDir = storage.getFilePath(path.join('thumbnails', media.projectId));
        task = extractFilmstrip(
          videoPath,
          thumbDir,
          filePrefix,
          effectiveDuration,
          frameCount,
          startSec,
          endSec
        ).finally(() => {
          filmstripTasks.delete(filePrefix);
        });
        filmstripTasks.set(filePrefix, task);
      }
      const filenames = await task;
      const thumbDir = storage.getFilePath(path.join('thumbnails', media.projectId));
      const wantUrls = req.query.format === 'urls';
      const frames = await Promise.all(
        filenames.map(async (name) => {
          if (!wantUrls) {
            try {
              const buf = await fs.promises.readFile(path.join(thumbDir, name));
              if (buf.length > 0 && buf.length <= 128 * 1024) {
                return `data:image/jpeg;base64,${buf.toString('base64')}`;
              }
            } catch {
              // Fall back to URL if file read fails
            }
          }
          return `/api/v1/thumbnails/${media.projectId}/${name}`;
        })
      );
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.json({ frames });
    } catch {
      res.json({ frames: [] });
    }
  });

  app.delete('/api/v1/media/:id', (req, res) => {
    const state = db.get();
    const idx = state.mediaFiles.findIndex((m) => m.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Mídia não encontrada.' });
      return;
    }
    const [media] = state.mediaFiles.splice(idx, 1);
    storage.deleteFile(media.relativePath);
    if (media.audioRelativePath) storage.deleteFile(media.audioRelativePath);
    if (media.thumbnailRelativePath) storage.deleteFile(media.thumbnailRelativePath);

    const project = state.projects.find((p) => p.id === media.projectId);
    if (project && project.mediaId === media.id) {
      project.mediaId = undefined;
    }
    db.commit();
    res.json({ deleted: true });
  });

  // Thumbnails endpoint with strict confinement
  app.get('/api/v1/thumbnails/:projectId/:filename', (req, res) => {
    const { projectId, filename } = req.params;
    if (!/^[a-zA-Z0-9_-]+$/.test(projectId) || !/^[a-zA-Z0-9_.-]+$/.test(filename)) {
      res.status(400).json({ error: 'Parâmetros inválidos.' });
      return;
    }
    const relPath = path.join('thumbnails', projectId, filename);
    if (!storage.fileExists(relPath)) {
      res.status(404).end();
      return;
    }
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.sendFile(storage.getFilePath(relPath));
  });

  // Music Library & Custom Music / B-Roll Asset endpoints
  app.get('/api/v1/music/library', (_req, res) => {
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.json({
      tracks: MUSIC_LIBRARY_TRACKS.map((t) => ({
        id: t.id,
        name: t.name,
        mood: t.mood,
        bpm: t.bpm,
        durationSec: t.durationSec,
        license: 'Royalty-Free (Interno)',
      })),
    });
  });

  app.get('/api/v1/music/library/:trackId', async (req, res) => {
    const track = MUSIC_LIBRARY_TRACKS.find((t) => t.id === req.params.trackId);
    if (!track) {
      res.status(404).json({ error: 'Faixa não encontrada.' });
      return;
    }
    try {
      const filePath = await ensureLibraryMusicTrack(track.id);
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.sendFile(filePath);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao gerar áudio da trilha.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/v1/projects/:id/music/upload', (req, res) => {
    const project = db.get().projects.find((p) => p.id === req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Projeto não encontrado.' });
      return;
    }
    musicUpload.single('audio')(req, res, (uploadErr) => {
      if (uploadErr) {
        res.status(400).json({ error: uploadErr.message || 'Erro no upload de música.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Nenhum arquivo de áudio enviado.' });
        return;
      }
      const filename = path.basename(req.file.path);
      const relativePath = path.join('music_library', project.id, filename);
      res.status(201).json({
        relativePath,
        filename: req.file.originalname,
        url: `/api/v1/music/custom/${project.id}/${filename}`,
      });
    });
  });

  app.get('/api/v1/music/custom/:projectId/:filename', (req, res) => {
    const { projectId, filename } = req.params;
    if (!/^[a-zA-Z0-9_-]+$/.test(projectId) || !/^[a-zA-Z0-9_.-]+$/.test(filename)) {
      res.status(400).json({ error: 'Parâmetros inválidos.' });
      return;
    }
    const relPath = path.join('music_library', projectId, filename);
    if (!storage.fileExists(relPath)) {
      res.status(404).end();
      return;
    }
    res.sendFile(storage.getFilePath(relPath));
  });

  app.post('/api/v1/clips/:id/broll/upload', (req, res) => {
    const clip = db.get().clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    (req as express.Request & { resolvedProjectId?: string }).resolvedProjectId =
      clip.projectId;

    brollUpload.single('file')(req, res, (uploadErr) => {
      if (uploadErr) {
        res.status(400).json({ error: uploadErr.message || 'Erro no upload de B-Roll.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Nenhum arquivo de B-Roll enviado.' });
        return;
      }
      const filename = path.basename(req.file.path);
      const ext = path.extname(filename).toLowerCase();
      const assetType = ALLOWED_BROLL_IMAGE_EXTENSIONS.has(ext)
        ? 'custom_image'
        : 'custom_video';
      const relativePath = path.join('broll_assets', clip.projectId, filename);
      res.status(201).json({
        relativePath,
        filename: req.file.originalname,
        assetType,
        url: `/api/v1/broll/${clip.projectId}/${filename}`,
      });
    });
  });

  app.get('/api/v1/broll/:projectId/:filename', (req, res) => {
    const { projectId, filename } = req.params;
    if (!/^[a-zA-Z0-9_-]+$/.test(projectId) || !/^[a-zA-Z0-9_.-]+$/.test(filename)) {
      res.status(400).json({ error: 'Parâmetros inválidos.' });
      return;
    }
    const relPath = path.join('broll_assets', projectId, filename);
    if (!storage.fileExists(relPath)) {
      res.status(404).end();
      return;
    }
    const ext = path.extname(filename).toLowerCase();
    if (ALLOWED_BROLL_VIDEO_EXTENSIONS.has(ext)) {
      streamVideoWithRange(req, res, storage.getFilePath(relPath));
      return;
    }
    res.sendFile(storage.getFilePath(relPath));
  });

  const pipChunkSessions = new Map<
    string,
    {
      clipId: string;
      projectId: string;
      absPath: string;
      originalFilename: string;
      mimeType: string;
      expectedSize: number;
      writtenBytes: number;
    }
  >();

  async function finalizeUploadedPipVideo(
    clip: Clip,
    absPath: string,
    originalFilename: string
  ) {
    const state = db.get();
    const probe = await probeVideo(absPath);
    const filename = path.basename(absPath);
    const relativePath = path.join('pip_assets', clip.projectId, filename);
    const prevPath = clip.pipOverlay?.videoRelativePath;

    clip.pipOverlay = sanitizePipOverlayPatch(
      {
        enabled: true,
        videoRelativePath: relativePath,
        originalFilename,
        srcWidth: probe.width,
        srcHeight: probe.height,
        durationSec: probe.durationSec,
        hasAudio: probe.hasAudio,
        crop: null,
      },
      clip.pipOverlay
    );
    clip.updatedAt = new Date().toISOString();
    db.commit();

    if (
      prevPath &&
      prevPath !== relativePath &&
      prevPath.startsWith(`pip_assets${path.sep}`) &&
      !state.clips.some(
        (c) =>
          (c.id !== clip.id && c.pipOverlay?.videoRelativePath === prevPath) ||
          c.mainSource?.relativePath === prevPath
      )
    ) {
      storage.deleteFile(prevPath);
    }

    return {
      clip,
      pipOverlay: clip.pipOverlay,
      url: `/api/v1/pip/${clip.projectId}/${filename}`,
    };
  }

  app.post('/api/v1/clips/:id/pip/upload/init', (req, res) => {
    const clip = db.get().clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }

    const { filename, mimeType, sizeBytes } = req.body as {
      filename?: string;
      mimeType?: string;
      sizeBytes?: number;
    };

    const originalFilename = (filename || 'pip.mp4').trim();
    const ext = path.extname(originalFilename).toLowerCase();
    const isVideoMime = (mimeType || '').startsWith('video/');
    if (!ALLOWED_VIDEO_EXTENSIONS.has(ext) && !isVideoMime) {
      res.status(400).json({
        error: 'Formato não suportado para PiP. Envie MP4, MOV, WebM ou MKV.',
      });
      return;
    }

    const size = Number(sizeBytes) || 0;
    if (size <= 0 || size > 5 * 1024 * 1024 * 1024) {
      res.status(400).json({
        error: 'Tamanho de arquivo inválido para PiP (limite máximo de 5 GB).',
      });
      return;
    }

    storage.ensureProjectDirs(clip.projectId);
    const safeExt = ALLOWED_VIDEO_EXTENSIONS.has(ext) ? ext : '.mp4';
    const uploadId = `pipup-${crypto.randomUUID().slice(0, 12)}`;
    const absPath = storage.getFilePath(
      path.join('pip_assets', clip.projectId, `pip-${Date.now()}${safeExt}`)
    );

    fs.writeFileSync(absPath, Buffer.alloc(0));

    pipChunkSessions.set(uploadId, {
      clipId: clip.id,
      projectId: clip.projectId,
      absPath,
      originalFilename,
      mimeType: mimeType || 'video/mp4',
      expectedSize: size,
      writtenBytes: 0,
    });

    res.status(201).json({ uploadId });
  });

  app.post(
    '/api/v1/clips/:id/pip/upload/chunk',
    express.raw({ type: 'application/octet-stream', limit: '10mb' }),
    async (req, res) => {
      const uploadId = String(req.query.uploadId || '');
      const session = pipChunkSessions.get(uploadId);
      if (!session || session.clipId !== req.params.id) {
        res.status(404).json({ error: 'Sessão de upload PiP não encontrada.' });
        return;
      }

      if (!Buffer.isBuffer(req.body)) {
        res.status(400).json({ error: 'Bloco binário inválido.' });
        return;
      }

      if (session.writtenBytes + req.body.length > 5 * 1024 * 1024 * 1024) {
        pipChunkSessions.delete(uploadId);
        fs.unlink(session.absPath, () => undefined);
        res.status(413).json({ error: 'Vídeo PiP excede o limite máximo de 5 GB.' });
        return;
      }

      try {
        await fs.promises.appendFile(session.absPath, req.body);
        session.writtenBytes += req.body.length;
        res.json({ receivedBytes: req.body.length });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao gravar bloco PiP.';
        res.status(500).json({ error: msg });
      }
    }
  );

  app.post('/api/v1/clips/:id/pip/upload/complete', async (req, res) => {
    const clip = db.get().clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }

    const { uploadId } = req.body as { uploadId?: string };
    const session = uploadId ? pipChunkSessions.get(uploadId) : undefined;
    if (!session || session.clipId !== clip.id) {
      res.status(404).json({ error: 'Sessão de upload PiP não encontrada.' });
      return;
    }
    pipChunkSessions.delete(uploadId!);

    try {
      const result = await finalizeUploadedPipVideo(
        clip,
        session.absPath,
        session.originalFilename
      );
      res.status(201).json(result);
    } catch (err) {
      fs.unlink(session.absPath, () => undefined);
      const msg =
        err instanceof Error ? err.message : 'O arquivo enviado não é um vídeo válido para PiP.';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/v1/clips/:id/pip/upload', (req, res) => {
    const state = db.get();
    const clip = state.clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    (req as express.Request & { resolvedProjectId?: string }).resolvedProjectId =
      clip.projectId;

    pipUpload.single('file')(req, res, async (uploadErr) => {
      if (uploadErr) {
        if ((uploadErr as { code?: string }).code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({
            error: 'Tamanho de arquivo inválido para PiP (limite máximo de 5 GB).',
          });
          return;
        }
        res.status(400).json({ error: uploadErr.message || 'Erro no upload do vídeo PiP.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Nenhum arquivo de vídeo PiP enviado.' });
        return;
      }
      try {
        const result = await finalizeUploadedPipVideo(
          clip,
          req.file.path,
          req.file.originalname
        );
        res.status(201).json(result);
      } catch (err) {
        fs.unlink(req.file.path, () => undefined);
        const msg =
          err instanceof Error ? err.message : 'O arquivo enviado não é um vídeo válido para PiP.';
        res.status(400).json({ error: msg });
      }
    });
  });

  app.get('/api/v1/pip/:projectId/:filename', (req, res) => {
    const { projectId, filename } = req.params;
    if (!/^[a-zA-Z0-9_-]+$/.test(projectId) || !/^[a-zA-Z0-9_.-]+$/.test(filename)) {
      res.status(400).json({ error: 'Parâmetros inválidos.' });
      return;
    }
    const relPath = path.join('pip_assets', projectId, filename);
    if (!storage.fileExists(relPath)) {
      res.status(404).end();
      return;
    }
    streamVideoWithRange(
      req,
      res,
      storage.getFilePath(relPath),
      undefined,
      'private, max-age=3600, no-transform'
    );
  });

  // Project Media Library (All / Images / Videos / Audio for timeline layers & sequence)
  const mediaLibraryChunkSessions = new Map<
    string,
    {
      projectId: string;
      kind: MediaLibraryKind;
      absPath: string;
      originalFilename: string;
      mimeType: string;
      expectedSize: number;
      writtenBytes: number;
    }
  >();

  app.get('/api/v1/projects/:id/media-library', (req, res) => {
    const state = db.get();
    const project = state.projects.find((p) => p.id === req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Projeto não encontrado.' });
      return;
    }

    const uploadedItems = (state.mediaLibrary ?? [])
      .filter((item) => item.projectId === project.id && storage.fileExists(item.relativePath))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    const primaryMedia = state.mediaFiles.find((m) => m.id === project.mediaId);
    const items: MediaLibraryItem[] = [...uploadedItems];
    if (primaryMedia && storage.fileExists(primaryMedia.relativePath)) {
      items.push({
        id: `primary-${primaryMedia.id}`,
        projectId: project.id,
        kind: 'video',
        originalFilename: primaryMedia.originalFilename,
        mimeType: primaryMedia.mimeType,
        relativePath: primaryMedia.relativePath,
        thumbnailRelativePath: primaryMedia.thumbnailRelativePath,
        sizeBytes: primaryMedia.sizeBytes,
        durationSec: primaryMedia.durationSec,
        width: primaryMedia.width,
        height: primaryMedia.height,
        hasAudio: primaryMedia.hasAudio,
        isPrimaryMedia: true,
        createdAt: primaryMedia.createdAt,
      });
    }

    res.json({ items });
  });

  app.post('/api/v1/projects/:id/media-library/upload/init', (req, res) => {
    const project = db.get().projects.find((p) => p.id === req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Projeto não encontrado.' });
      return;
    }

    const { filename, mimeType, sizeBytes } = req.body as {
      filename?: string;
      mimeType?: string;
      sizeBytes?: number;
    };

    const originalFilename = (filename || 'media').trim();
    const ext = path.extname(originalFilename).toLowerCase();
    const mime = (mimeType || '').toLowerCase();

    let kind: MediaLibraryKind | null = null;
    if (ALLOWED_MEDIA_IMAGE_EXTENSIONS.has(ext) || mime.startsWith('image/')) {
      kind = 'image';
    } else if (ALLOWED_VIDEO_EXTENSIONS.has(ext) || mime.startsWith('video/')) {
      kind = 'video';
    } else if (ALLOWED_AUDIO_EXTENSIONS.has(ext) || mime.startsWith('audio/')) {
      kind = 'audio';
    }

    if (!kind) {
      res.status(400).json({
        error:
          'Formato não suportado. Envie imagens (JPG, PNG, WebP, GIF), vídeos (MP4, MOV, WebM, MKV) ou áudios (MP3, WAV, M4A, AAC, OGG).',
      });
      return;
    }

    const size = Number(sizeBytes) || 0;
    if (size <= 0 || size > 1024 * 1024 * 250) {
      res.status(400).json({
        error: 'Tamanho de arquivo inválido para biblioteca (limite máximo de 250 MB).',
      });
      return;
    }

    storage.ensureProjectDirs(project.id);
    const defaultExt = kind === 'image' ? '.png' : kind === 'audio' ? '.mp3' : '.mp4';
    const safeExt =
      ALLOWED_MEDIA_IMAGE_EXTENSIONS.has(ext) ||
      ALLOWED_VIDEO_EXTENSIONS.has(ext) ||
      ALLOWED_AUDIO_EXTENSIONS.has(ext)
        ? ext
        : defaultExt;

    const uploadId = `mlup-${crypto.randomUUID().slice(0, 12)}`;
    const absPath = storage.getFilePath(
      path.join('media_library', project.id, `asset-${Date.now()}-${crypto.randomUUID().slice(0, 6)}${safeExt}`)
    );
    fs.writeFileSync(absPath, Buffer.alloc(0));

    mediaLibraryChunkSessions.set(uploadId, {
      projectId: project.id,
      kind,
      absPath,
      originalFilename,
      mimeType: mimeType || (kind === 'image' ? 'image/png' : kind === 'audio' ? 'audio/mpeg' : 'video/mp4'),
      expectedSize: size,
      writtenBytes: 0,
    });

    res.status(201).json({ uploadId, kind });
  });

  app.post(
    '/api/v1/projects/:id/media-library/upload/chunk',
    express.raw({ type: 'application/octet-stream', limit: '10mb' }),
    async (req, res) => {
      const uploadId = String(req.query.uploadId || '');
      const session = mediaLibraryChunkSessions.get(uploadId);
      if (!session || session.projectId !== req.params.id) {
        res.status(404).json({ error: 'Sessão de upload da biblioteca não encontrada.' });
        return;
      }

      if (!Buffer.isBuffer(req.body)) {
        res.status(400).json({ error: 'Bloco binário inválido.' });
        return;
      }

      if (session.writtenBytes + req.body.length > 1024 * 1024 * 250) {
        mediaLibraryChunkSessions.delete(uploadId);
        fs.unlink(session.absPath, () => undefined);
        res.status(413).json({ error: 'Arquivo excede o limite máximo de 250 MB.' });
        return;
      }

      try {
        await fs.promises.appendFile(session.absPath, req.body);
        session.writtenBytes += req.body.length;
        res.json({ receivedBytes: req.body.length });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao gravar bloco de mídia.';
        res.status(500).json({ error: msg });
      }
    }
  );

  app.post('/api/v1/projects/:id/media-library/upload/complete', async (req, res) => {
    const state = db.get();
    const project = state.projects.find((p) => p.id === req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Projeto não encontrado.' });
      return;
    }

    const { uploadId } = req.body as { uploadId?: string };
    const session = uploadId ? mediaLibraryChunkSessions.get(uploadId) : undefined;
    if (!session || session.projectId !== project.id) {
      res.status(404).json({ error: 'Sessão de upload da biblioteca não encontrada.' });
      return;
    }
    mediaLibraryChunkSessions.delete(uploadId!);

    try {
      const probe = await probeMediaLibraryAsset(session.absPath, session.kind);
      const stat = fs.statSync(session.absPath);
      const itemId = `ml-${crypto.randomUUID().slice(0, 8)}`;
      const filename = path.basename(session.absPath);
      const relativePath = path.join('media_library', project.id, filename);

      let thumbnailRelativePath: string | undefined;
      if (session.kind === 'video') {
        const thumbRel = path.join('thumbnails', project.id, `${itemId}.jpg`);
        const thumbAbs = storage.getFilePath(thumbRel);
        const ts = Math.min(1, Math.max(0.1, (probe.durationSec ?? 1) * 0.25));
        await extractThumbnail(session.absPath, thumbAbs, ts).catch(() => undefined);
        if (fs.existsSync(thumbAbs)) {
          thumbnailRelativePath = thumbRel;
        }
      }

      const item: MediaLibraryItem = {
        id: itemId,
        projectId: project.id,
        kind: session.kind,
        originalFilename: session.originalFilename,
        mimeType: session.mimeType,
        relativePath,
        thumbnailRelativePath,
        sizeBytes: stat.size,
        durationSec: probe.durationSec,
        width: probe.width,
        height: probe.height,
        hasAudio: probe.hasAudio,
        createdAt: new Date().toISOString(),
      };

      if (!state.mediaLibrary) {
        state.mediaLibrary = [];
      }
      state.mediaLibrary.unshift(item);
      db.commit();

      res.status(201).json({ item });
    } catch (err) {
      fs.unlink(session.absPath, () => undefined);
      const msg =
        err instanceof Error ? err.message : 'O arquivo enviado não é uma mídia válida.';
      res.status(400).json({ error: msg });
    }
  });

  app.delete('/api/v1/projects/:id/media-library/:itemId', (req, res) => {
    const state = db.get();
    const list = state.mediaLibrary ?? [];
    const idx = list.findIndex(
      (item) => item.id === req.params.itemId && item.projectId === req.params.id
    );
    if (idx === -1) {
      res.status(404).json({ error: 'Item da biblioteca não encontrado.' });
      return;
    }
    const [removed] = list.splice(idx, 1);
    state.mediaLibrary = list;
    db.commit();

    const stillReferenced = state.clips.some(
      (c) =>
        (c.mediaOverlays ?? []).some((m) => m.relativePath === removed.relativePath) ||
        (c.audioOverlays ?? []).some((a) => a.relativePath === removed.relativePath) ||
        (c.mediaSequence?.before ?? []).some((s) => s.relativePath === removed.relativePath) ||
        (c.mediaSequence?.after ?? []).some((s) => s.relativePath === removed.relativePath)
    );
    if (!stillReferenced && removed.relativePath.startsWith(`media_library${path.sep}`)) {
      storage.deleteFile(removed.relativePath);
      if (removed.thumbnailRelativePath) {
        storage.deleteFile(removed.thumbnailRelativePath);
      }
    }

    res.json({ deleted: true });
  });

  app.get('/api/v1/media-library/:projectId/:filename', (req, res) => {
    const { projectId, filename } = req.params;
    if (!/^[a-zA-Z0-9_-]+$/.test(projectId) || !/^[a-zA-Z0-9_.-]+$/.test(filename)) {
      res.status(400).json({ error: 'Parâmetros inválidos.' });
      return;
    }
    const relPath = path.join('media_library', projectId, filename);
    if (!storage.fileExists(relPath)) {
      res.status(404).end();
      return;
    }
    const ext = path.extname(filename).toLowerCase();
    const absPath = storage.getFilePath(relPath);
    if (ALLOWED_MEDIA_IMAGE_EXTENSIONS.has(ext)) {
      res.sendFile(absPath);
      return;
    }
    streamVideoWithRange(req, res, absPath, undefined, 'private, max-age=3600, no-transform');
  });

  // Start processing pipeline
  app.post('/api/v1/projects/:id/process', (req, res) => {
    const state = db.get();
    const project = state.projects.find((p) => p.id === req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Projeto não encontrado.' });
      return;
    }

    const media = state.mediaFiles.find((m) => m.id === project.mediaId);
    if (!media) {
      res.status(400).json({ error: 'Envie um vídeo antes de iniciar a análise.' });
      return;
    }

    const body = (req.body ?? {}) as Partial<ProcessOptions>;
    const settings = state.settings;

    const requestedFraming = body.framingMode ?? settings.defaultFramingMode;
    const framingMode: FramingMode = ['center', 'manual', 'split_screen', 'smart_layout'].includes(
      requestedFraming
    )
      ? (requestedFraming as FramingMode)
      : 'smart_layout';

    const requestedAspect = body.aspectRatio ?? settings.defaultAspectRatio;
    const aspectRatio: AspectRatio =
      framingMode === 'split_screen'
        ? '9:16'
        : ['9:16', '16:9', '1:1', '4:5'].includes(requestedAspect)
          ? (requestedAspect as AspectRatio)
          : '9:16';

    const sourceStartTime = Math.max(0, Math.min(media.durationSec, Number(body.sourceStartTime) || 0));
    const sourceEndTime = Math.max(sourceStartTime, Math.min(
      media.durationSec,
      Number.isFinite(Number(body.sourceEndTime)) ? Number(body.sourceEndTime) : media.durationSec,
    ));
    if (sourceEndTime - sourceStartTime < 2) {
      res.status(400).json({ error: 'Selecione um trecho de pelo menos 2 segundos.' });
      return;
    }

    const momentsPrompt =
      typeof body.momentsPrompt === 'string' && body.momentsPrompt.trim()
        ? body.momentsPrompt.trim().slice(0, 300)
        : undefined;

    const rawHook = body.autoHook;
    const autoHook: AutoHookConfig | undefined = rawHook
      ? sanitizeAutoHookConfig(rawHook)
      : undefined;

    const rawEnhancements = body.enhancements;
    const rawSpeechCleanup = body.speechCleanup;
    const speechCleanup: SpeechCleanupConfig | undefined =
      rawSpeechCleanup || rawEnhancements?.speechCleanup
        ? createDefaultSpeechCleanupConfig(Math.max(1, sourceEndTime - sourceStartTime), {
            ...(rawSpeechCleanup ?? {}),
            enabled:
              typeof rawSpeechCleanup?.enabled === 'boolean'
                ? rawSpeechCleanup.enabled
                : Boolean(rawEnhancements?.speechCleanup),
            shortenPauses:
              typeof rawSpeechCleanup?.shortenPauses === 'boolean'
                ? rawSpeechCleanup.shortenPauses
                : rawEnhancements?.speechCleanupMode !== 'noise_only',
            audioNoiseCleanup:
              typeof rawSpeechCleanup?.audioNoiseCleanup === 'boolean'
                ? rawSpeechCleanup.audioNoiseCleanup
                : Boolean(rawEnhancements?.speechCleanup),
            audioNoiseMode:
              rawSpeechCleanup?.audioNoiseMode ??
              (rawEnhancements?.speechCleanupMode === 'noise_only'
                ? 'noise_only'
                : 'pauses_and_noise'),
          })
        : undefined;

    const rawMotion = body.motionGraphics;
    const motionGraphics: MotionGraphicsConfig | undefined =
      rawMotion || rawEnhancements?.motionGraphics
        ? sanitizeMotionGraphicsConfig({
            ...(rawMotion ?? {}),
            enabled:
              typeof rawMotion?.enabled === 'boolean'
                ? rawMotion.enabled
                : Boolean(rawEnhancements?.motionGraphics),
          })
        : undefined;

    const allowedTranslateLangs = new Set(
      SUPPORTED_LOCALIZATION_LANGUAGES.map((l) => l.code)
    );
    const dubLang =
      typeof rawEnhancements?.voiceDubbingLanguage === 'string' &&
      rawEnhancements.voiceDubbingLanguage.trim()
        ? allowedTranslateLangs.has(rawEnhancements.voiceDubbingLanguage)
          ? rawEnhancements.voiceDubbingLanguage
          : normalizeLanguageCode(rawEnhancements.voiceDubbingLanguage, '')
        : '';
    const capLang =
      typeof rawEnhancements?.captionTranslationLanguage === 'string' &&
      rawEnhancements.captionTranslationLanguage.trim()
        ? allowedTranslateLangs.has(rawEnhancements.captionTranslationLanguage)
          ? rawEnhancements.captionTranslationLanguage
          : normalizeLanguageCode(rawEnhancements.captionTranslationLanguage, 'en-US')
        : 'en-US';

    const rawAiEmoji = body.aiEmojiConfig;
    const aiEmojiEnabled =
      typeof rawAiEmoji?.enabled === 'boolean'
        ? rawAiEmoji.enabled
        : Boolean(rawEnhancements?.aiEmojis);
    const aiEmojiConfig: AiEmojiConfig | undefined =
      rawAiEmoji || rawEnhancements?.aiEmojis
        ? sanitizeAiEmojiConfig({
            ...(rawAiEmoji ?? {}),
            enabled: aiEmojiEnabled,
          })
        : undefined;

    const rawEnhanceAudio = body.enhanceAudio as Partial<EnhanceAudioConfig> | undefined;
    const enhanceAudioEnabled = Boolean(
      typeof rawEnhanceAudio?.enabled === 'boolean'
        ? rawEnhanceAudio.enabled
        : rawEnhancements?.enhanceAudio
    );
    const enhanceAudioConfig: EnhanceAudioConfig | undefined =
      rawEnhanceAudio || enhanceAudioEnabled
        ? createDefaultEnhanceAudioConfig({
            ...(rawEnhanceAudio ?? {}),
            enabled: enhanceAudioEnabled,
          })
        : undefined;

    const rawAutoSfx = body.autoSfx as Partial<AutoSfxConfig> | undefined;
    const autoSfxEnabled = Boolean(
      typeof rawAutoSfx?.enabled === 'boolean'
        ? rawAutoSfx.enabled
        : rawEnhancements?.autoSfx
    );
    const autoSfxConfig: AutoSfxConfig | undefined =
      rawAutoSfx || autoSfxEnabled
        ? createDefaultAutoSfxConfig({
            ...(rawAutoSfx ?? {}),
            enabled: autoSfxEnabled,
          })
        : undefined;

    const rawAutoZoom = body.autoZoom as Partial<AutoZoomConfig> | undefined;
    const autoZoomEnabled = Boolean(
      typeof rawAutoZoom?.enabled === 'boolean'
        ? rawAutoZoom.enabled
        : rawEnhancements?.autoZoom
    );
    const autoZoomConfig: AutoZoomConfig | undefined =
      rawAutoZoom || autoZoomEnabled
        ? createDefaultAutoZoomConfig({
            ...(rawAutoZoom ?? {}),
            enabled: autoZoomEnabled,
          })
        : undefined;

    const rawAutoTransitions = body.autoTransitions as Partial<AutoTransitionConfig> | undefined;
    const autoTransitionsEnabled = Boolean(
      typeof rawAutoTransitions?.enabled === 'boolean'
        ? rawAutoTransitions.enabled
        : rawEnhancements?.autoTransitions
    );
    const autoTransitionsConfig: AutoTransitionConfig | undefined =
      rawAutoTransitions || autoTransitionsEnabled
        ? createDefaultAutoTransitionConfig({
            ...(rawAutoTransitions ?? {}),
            enabled: autoTransitionsEnabled,
          })
        : undefined;

    const rawAutoColor = body.autoColor as Partial<AutoColorConfig> | undefined;
    const autoColorEnabled = Boolean(
      typeof rawAutoColor?.enabled === 'boolean'
        ? rawAutoColor.enabled
        : rawEnhancements?.autoColorCorrection
    );
    const autoColorConfig: AutoColorConfig | undefined =
      rawAutoColor || autoColorEnabled
        ? createDefaultAutoColorConfig({
            ...(rawAutoColor ?? {}),
            enabled: autoColorEnabled,
          })
        : undefined;

    const enhancements: EnhancementOptions | undefined =
      rawEnhancements ||
      motionGraphics?.enabled ||
      speechCleanup?.enabled ||
      aiEmojiConfig?.enabled ||
      enhanceAudioConfig?.enabled ||
      autoSfxConfig?.enabled ||
      autoZoomConfig?.enabled ||
      autoTransitionsConfig?.enabled ||
      autoColorConfig?.enabled
        ? {
            motionGraphics: Boolean(
              rawEnhancements?.motionGraphics || motionGraphics?.enabled
            ),
            aiEmojis: Boolean(rawEnhancements?.aiEmojis || aiEmojiConfig?.enabled),
            autoBroll: Boolean(rawEnhancements?.autoBroll),
            autoBrollMode:
              rawEnhancements?.autoBrollMode === 'ambient_frame'
                ? ('ambient_frame' as AutoBrollMode)
                : ('dynamic_cutaway' as AutoBrollMode),
            speechCleanup: Boolean(
              rawEnhancements?.speechCleanup || speechCleanup?.enabled
            ),
            speechCleanupMode:
              rawEnhancements?.speechCleanupMode === 'noise_only' ||
              speechCleanup?.audioNoiseMode === 'noise_only'
                ? ('noise_only' as SpeechCleanupMode)
                : ('pauses_and_noise' as SpeechCleanupMode),
            enhanceAudio: Boolean(
              rawEnhancements?.enhanceAudio || enhanceAudioConfig?.enabled
            ),
            autoSfx: Boolean(rawEnhancements?.autoSfx || autoSfxConfig?.enabled),
            autoZoom: Boolean(rawEnhancements?.autoZoom || autoZoomConfig?.enabled),
            autoTransitions: Boolean(
              rawEnhancements?.autoTransitions || autoTransitionsConfig?.enabled
            ),
            autoColorCorrection: Boolean(
              rawEnhancements?.autoColorCorrection || autoColorConfig?.enabled
            ),
            voiceDubbing: Boolean(rawEnhancements?.voiceDubbing && dubLang),
            voiceDubbingLanguage: dubLang,
            captionTranslation: Boolean(rawEnhancements?.captionTranslation),
            captionTranslationLanguage: capLang,
          }
        : undefined;

    const rawGaming = body.gaming;
    const allowedGamingCats = new Set<GamingMomentCategory>([
      'clutch',
      'funny',
      'rage',
      'reaction',
      'epic',
      'interesting',
    ]);
    const gaming: GamingConfig | undefined = rawGaming?.enabled
      ? {
          enabled: true,
          durationPreset: ['auto', '15-30', '30-45', '45-60', '60-90'].includes(
            String(rawGaming.durationPreset)
          )
            ? (rawGaming.durationPreset as GamingDurationPreset)
            : 'auto',
          verticalLayout: [
            'smart_dynamic',
            'facecam_gameplay',
            'gameplay_full',
            'facecam_full',
          ].includes(String(rawGaming.verticalLayout))
            ? (rawGaming.verticalLayout as GamingVerticalLayout)
            : 'smart_dynamic',
          intensity: ['low', 'medium', 'high'].includes(String(rawGaming.intensity))
            ? (rawGaming.intensity as GamingIntensity)
            : 'medium',
          categories:
            Array.isArray(rawGaming.categories) && rawGaming.categories.length
              ? rawGaming.categories.filter((c): c is GamingMomentCategory =>
                  allowedGamingCats.has(c)
                )
              : ['clutch', 'funny', 'rage', 'reaction', 'epic', 'interesting'],
          useFacecam: ['auto', 'always', 'off'].includes(String(rawGaming.useFacecam))
            ? (rawGaming.useFacecam as GamingFacecamMode)
            : 'auto',
          autoDynamicLayout: rawGaming.autoDynamicLayout !== false,
        }
      : undefined;

    const rawLongVideo = body.longVideo;
    const allowedLongCats = new Set<LongVideoMomentCategory>([
      'interesting',
      'funny',
      'controversial',
      'emotional',
      'educational',
      'storytelling',
      'epic',
    ]);
    const allowedSmartCrops = new Set<SmartCropMode>([
      'single_speaker',
      'multiple_speakers',
      'active_speaker',
      'smart_dynamic',
      'manual',
    ]);
    const longVideo: LongVideoConfig | undefined =
      !gaming?.enabled && rawLongVideo?.enabled
        ? {
            enabled: true,
            autoMode: Boolean(rawLongVideo.autoMode),
            durationPreset: [
              'auto',
              '15-30',
              '30-45',
              '45-60',
              '60-90',
              '90-180',
            ].includes(String(rawLongVideo.durationPreset))
              ? (rawLongVideo.durationPreset as LongVideoDurationPreset)
              : 'auto',
            categories:
              Array.isArray(rawLongVideo.categories) && rawLongVideo.categories.length
                ? rawLongVideo.categories.filter((c): c is LongVideoMomentCategory =>
                    allowedLongCats.has(c)
                  )
                : [
                    'interesting',
                    'funny',
                    'controversial',
                    'emotional',
                    'educational',
                    'storytelling',
                    'epic',
                  ],
            intensity: ['low', 'medium', 'high'].includes(
              String(rawLongVideo.intensity)
            )
              ? rawLongVideo.intensity
              : 'medium',
            smartCropMode: allowedSmartCrops.has(
              rawLongVideo.smartCropMode as SmartCropMode
            )
              ? (rawLongVideo.smartCropMode as SmartCropMode)
              : 'smart_dynamic',
            generateTitles: rawLongVideo.generateTitles !== false,
          }
        : undefined;

    const rawTalking = body.talkingEdit;
    const talkingEdit: TalkingEditConfig | undefined =
      !gaming?.enabled && !longVideo?.enabled && rawTalking?.enabled
        ? (() => {
            const preset: TalkingEditPreset = ['clean', 'dynamic', 'viral'].includes(
              String(rawTalking.preset)
            )
              ? (rawTalking.preset as TalkingEditPreset)
              : 'dynamic';
            const audioPreset: AudioEnhancementPreset = [
              'voice_clean',
              'podcast',
              'studio_voice',
              'natural',
              'strong_noise_reduction',
            ].includes(String(rawTalking.audioEnhancement?.preset))
              ? (rawTalking.audioEnhancement.preset as AudioEnhancementPreset)
              : 'voice_clean';
            const colorPreset: ColorEnhancementPreset = [
              'natural',
              'cinematic',
              'warm',
              'cool',
              'studio',
            ].includes(String(rawTalking.videoEnhancement?.preset))
              ? (rawTalking.videoEnhancement.preset as ColorEnhancementPreset)
              : 'natural';
            const audioBase = resolveAudioPresetConfig(
              audioPreset,
              rawTalking.audioEnhancement?.enabled !== false
            );
            const colorBase = resolveColorPresetConfig(
              colorPreset,
              rawTalking.videoEnhancement?.enabled !== false
            );
            const cutMode: SmartCutIntensity = [
              'light',
              'balanced',
              'aggressive',
              'manual',
            ].includes(String(rawTalking.smartCuts?.mode))
              ? (rawTalking.smartCuts.mode as SmartCutIntensity)
              : 'balanced';
            const zoomIntensity: SmartZoomIntensity = [
              'off',
              'light',
              'medium',
              'strong',
              'dynamic',
            ].includes(String(rawTalking.smartZoom?.intensity))
              ? (rawTalking.smartZoom.intensity as SmartZoomIntensity)
              : 'medium';
            const brollMode: BRollSuggestionMode = [
              'auto',
              'suggested',
              'manual',
              'none',
            ].includes(String(rawTalking.broll?.mode))
              ? (rawTalking.broll.mode as BRollSuggestionMode)
              : 'suggested';
            const codec: TalkingExportCodec =
              rawTalking.exportSettings?.codec === 'h265' ? 'h265' : 'h264';
            const resolution: TalkingExportResolution = ['720p', '1080p', '4k'].includes(
              String(rawTalking.exportSettings?.resolution)
            )
              ? (rawTalking.exportSettings.resolution as TalkingExportResolution)
              : '1080p';
            const customMusicRel =
              typeof rawTalking.backgroundMusic?.customRelativePath === 'string' &&
              rawTalking.backgroundMusic.customRelativePath.startsWith('music_library/') &&
              storage.fileExists(rawTalking.backgroundMusic.customRelativePath)
                ? rawTalking.backgroundMusic.customRelativePath
                : undefined;

            return {
              enabled: true,
              preset,
              smartCuts: {
                enabled: rawTalking.smartCuts?.enabled !== false,
                mode: cutMode,
                minSilenceSec: Math.max(
                  0.2,
                  Math.min(2.5, Number(rawTalking.smartCuts?.minSilenceSec) || 0.55)
                ),
                softTransitions: rawTalking.smartCuts?.softTransitions !== false,
              },
              fillerRemoval: {
                enabled: rawTalking.fillerRemoval?.enabled !== false,
                autoApproveSafe: rawTalking.fillerRemoval?.autoApproveSafe !== false,
              },
              smartZoom: {
                enabled:
                  rawTalking.smartZoom?.enabled !== false && zoomIntensity !== 'off',
                intensity: zoomIntensity,
              },
              broll: { mode: brollMode },
              audioEnhancement: {
                ...audioBase,
                ...(rawTalking.audioEnhancement ?? {}),
                preset: audioPreset,
                enabled: rawTalking.audioEnhancement?.enabled !== false,
                outputGainDb: Math.max(
                  -12,
                  Math.min(12, Number(rawTalking.audioEnhancement?.outputGainDb) || 0)
                ),
              },
              videoEnhancement: {
                ...colorBase,
                ...(rawTalking.videoEnhancement ?? {}),
                preset: colorPreset,
                enabled: rawTalking.videoEnhancement?.enabled !== false,
                exposure: Math.max(
                  -0.2,
                  Math.min(
                    0.2,
                    Number.isFinite(Number(rawTalking.videoEnhancement?.exposure))
                      ? Number(rawTalking.videoEnhancement?.exposure)
                      : colorBase.exposure
                  )
                ),
                contrast: Math.max(
                  0.85,
                  Math.min(
                    1.25,
                    Number.isFinite(Number(rawTalking.videoEnhancement?.contrast))
                      ? Number(rawTalking.videoEnhancement?.contrast)
                      : colorBase.contrast
                  )
                ),
                saturation: Math.max(
                  0.8,
                  Math.min(
                    1.3,
                    Number.isFinite(Number(rawTalking.videoEnhancement?.saturation))
                      ? Number(rawTalking.videoEnhancement?.saturation)
                      : colorBase.saturation
                  )
                ),
                temperature: Math.max(
                  -1,
                  Math.min(
                    1,
                    Number.isFinite(Number(rawTalking.videoEnhancement?.temperature))
                      ? Number(rawTalking.videoEnhancement?.temperature)
                      : colorBase.temperature
                  )
                ),
                sharpness: Math.max(
                  0,
                  Math.min(
                    1,
                    Number.isFinite(Number(rawTalking.videoEnhancement?.sharpness))
                      ? Number(rawTalking.videoEnhancement?.sharpness)
                      : colorBase.sharpness
                  )
                ),
              },
              backgroundMusic: {
                enabled: Boolean(rawTalking.backgroundMusic?.enabled),
                trackId: String(rawTalking.backgroundMusic?.trackId || 'lofi-chill'),
                customRelativePath: customMusicRel,
                customFilename: rawTalking.backgroundMusic?.customFilename
                  ? String(rawTalking.backgroundMusic.customFilename).slice(0, 120)
                  : undefined,
                volume: Math.max(
                  0.02,
                  Math.min(0.45, Number(rawTalking.backgroundMusic?.volume) || 0.14)
                ),
                fadeInSec: Math.max(
                  0,
                  Math.min(4, Number(rawTalking.backgroundMusic?.fadeInSec) || 0.8)
                ),
                fadeOutSec: Math.max(
                  0,
                  Math.min(5, Number(rawTalking.backgroundMusic?.fadeOutSec) || 1.2)
                ),
                autoDucking: rawTalking.backgroundMusic?.autoDucking !== false,
              },
              smartGraphics: {
                enabled: rawTalking.smartGraphics?.enabled !== false,
              },
              hookGenerator: {
                enabled: rawTalking.hookGenerator?.enabled !== false,
                animatedIntro: rawTalking.hookGenerator?.animatedIntro !== false,
              },
              smartLayoutMode: allowedSmartCrops.has(
                rawTalking.smartLayoutMode as SmartCropMode
              )
                ? (rawTalking.smartLayoutMode as SmartCropMode)
                : 'smart_dynamic',
              exportSettings: { codec, resolution },
            };
          })()
        : undefined;

    const ALL_AI_LAYOUTS: AiAvailableLayoutId[] = [
      'fill',
      'fit',
      'split',
      'three',
      'four',
      'screenshare',
      'gameplay',
    ];
    const allowedAiLayoutSet = new Set<AiAvailableLayoutId>(ALL_AI_LAYOUTS);
    const aiLayouts: AiAvailableLayoutId[] = Array.isArray(body.aiLayouts)
      ? Array.from(
          new Set(
            body.aiLayouts.filter((item): item is AiAvailableLayoutId =>
              allowedAiLayoutSet.has(item as AiAvailableLayoutId)
            )
          )
        )
      : ALL_AI_LAYOUTS;
    const resolvedAiLayouts = aiLayouts.length > 0 ? aiLayouts : ALL_AI_LAYOUTS;
    const allowedFitCropRatios = new Set<FitLayoutCropRatio>(['original', '16:9', '4:3', '1:1']);
    const fitCropRatio: FitLayoutCropRatio =
      body.fitCropRatio && allowedFitCropRatios.has(body.fitCropRatio)
        ? body.fitCropRatio
        : 'original';

    const effectiveFramingMode: FramingMode = gaming?.enabled
      ? 'smart_layout'
      : framingMode;
    const effectiveAspectRatio: AspectRatio =
      talkingEdit?.enabled
        ? aspectRatio
        : gaming?.enabled ||
            effectiveFramingMode === 'split_screen' ||
            effectiveFramingMode === 'smart_layout'
          ? '9:16'
          : aspectRatio;

    const rawMinDur = Math.max(5, Math.min(90, Number(body.minDurationSec) || 15));
    const rawMaxDur = Math.max(15, Math.min(180, Number(body.maxDurationSec) || 60));
    const resolvedDurationWindow = gaming?.enabled
      ? resolveDurationWindow(gaming.durationPreset, rawMinDur, rawMaxDur)
      : longVideo?.enabled
        ? resolveLongVideoDurationWindow(
            longVideo.autoMode ? 'auto' : longVideo.durationPreset,
            rawMinDur,
            rawMaxDur
          )
        : { minSec: rawMinDur, maxSec: rawMaxDur };

    const options: ProcessOptions = {
      targetClips: Math.max(1, Math.min(12, Number(body.targetClips) || 3)),
      minDurationSec: resolvedDurationWindow.minSec,
      maxDurationSec: resolvedDurationWindow.maxSec,
      aspectRatio: effectiveAspectRatio,
      framingMode: effectiveFramingMode,
      aiLayouts: resolvedAiLayouts,
      fitCropRatio,
      sourceStartTime,
      sourceEndTime,
      momentsPrompt,
      gaming,
      longVideo,
      talkingEdit,
      autoHook,
      motionGraphics,
      speechCleanup,
      aiEmojiConfig,
      enhanceAudio: enhanceAudioConfig,
      autoSfx: autoSfxConfig,
      autoZoom: autoZoomConfig,
      autoTransitions: autoTransitionsConfig,
      autoColor: autoColorConfig,
      enhancements,
      subtitleStyle: {
        ...DEFAULT_SUBTITLE_STYLE,
        ...settings.defaultSubtitleStyle,
        ...(body.subtitleStyle ?? {}),
      },
    };

    const job = startProcessingJob(project, media, options);
    res.status(202).json({ job });
  });

  // Global jobs SSE stream so /projects stays live across background jobs
  app.get('/api/v1/jobs/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const activeJobs = db
      .get()
      .jobs.filter((j) => !['completed', 'failed', 'cancelled'].includes(j.status));
    res.write(`data: ${JSON.stringify({ type: 'snapshot', jobs: activeJobs })}\n\n`);

    const unsubscribe = subscribeToAllJobs((updated) => {
      res.write(`data: ${JSON.stringify({ type: 'job', job: updated })}\n\n`);
    });

    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 15000);

    req.on('close', () => {
      clearInterval(keepAlive);
      unsubscribe();
    });
  });

  // Jobs status, SSE stream, and cancel
  app.get('/api/v1/jobs/:id', (req, res) => {
    const job = db.get().jobs.find((j) => j.id === req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Tarefa não encontrada.' });
      return;
    }
    res.json({ job });
  });

  app.post('/api/v1/jobs/:id/cancel', (req, res) => {
    const job = cancelJob(req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Tarefa não encontrada.' });
      return;
    }
    res.json({ job });
  });

  app.get('/api/v1/jobs/:id/events', (req, res) => {
    const job = db.get().jobs.find((j) => j.id === req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Tarefa não encontrada.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const sendEvent = (payload: typeof job) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    sendEvent(job);

    if (['completed', 'failed', 'cancelled'].includes(job.status)) {
      res.end();
      return;
    }

    const unsubscribe = subscribeToJob(job.id, (updated) => {
      sendEvent(updated);
      if (['completed', 'failed', 'cancelled'].includes(updated.status)) {
        unsubscribe();
        res.end();
      }
    });

    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 15000);

    req.on('close', () => {
      clearInterval(keepAlive);
      unsubscribe();
    });
  });

  // Transcript get & manual edit
  app.get('/api/v1/projects/:id/transcript', (req, res) => {
    const transcript = db
      .get()
      .transcripts.find((t) => t.projectId === req.params.id);
    if (!transcript) {
      res.status(404).json({ error: 'Transcrição não encontrada.' });
      return;
    }
    res.json({ transcript });
  });

  app.patch('/api/v1/projects/:id/transcript', async (req, res) => {
    const transcript = db
      .get()
      .transcripts.find((t) => t.projectId === req.params.id);
    if (!transcript) {
      res.status(404).json({ error: 'Transcrição não encontrada.' });
      return;
    }

    const { segments } = req.body as { segments?: TranscriptSegment[] };
    if (!Array.isArray(segments)) {
      res.status(400).json({ error: 'Segmentos inválidos.' });
      return;
    }

    transcript.segments = segments.map((seg) => {
      const cleanText = String(seg.text ?? '').trim();
      const start = Number(seg.start) || 0;
      const end = Math.max(start + 0.1, Number(seg.end) || start + 1);
      const wordsArray = cleanText.split(/\s+/).filter(Boolean);
      const rawWords =
        seg.words && seg.words.length === wordsArray.length
          ? seg.words.map((w, idx) => {
              const step = (end - start) / Math.max(1, wordsArray.length);
              return {
                word: wordsArray[idx],
                start: Number(w.start) || start + idx * step,
                end: Number(w.end) || start + (idx + 1) * step,
              };
            })
          : [];
      const baseSeg: TranscriptSegment = {
        id: String(seg.id),
        start,
        end,
        text: cleanText,
        speaker: seg.speaker,
        speakers: seg.speakers,
        words: rawWords,
        emojis: sanitizeSubtitleEmojis(seg.emojis, rawWords, start, end),
      };
      return baseSeg.words.length === wordsArray.length
        ? baseSeg
        : resyncSegmentWords(baseSeg);
    });
    transcript.updatedAt = new Date().toISOString();

    await storage.saveBuffer(
      path.join('transcripts', req.params.id, 'transcript.json'),
      Buffer.from(JSON.stringify(transcript, null, 2), 'utf-8')
    );
    db.commit();
    res.json({ transcript });
  });

  // Clips endpoints
  app.post('/api/v1/projects/:id/manual-clip', (req, res) => {
    const state = db.get();
    const project = state.projects.find((p) => p.id === req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Projeto não encontrado.' });
      return;
    }

    const media = state.mediaFiles.find((m) => m.id === project.mediaId) ??
      state.mediaFiles.find((m) => m.projectId === project.id);
    if (!media) {
      res.status(400).json({ error: 'Envie ou importe um vídeo antes de abrir no editor.' });
      return;
    }

    const body = (req.body ?? {}) as {
      startTime?: number;
      endTime?: number;
      aspectRatio?: AspectRatio;
      framingMode?: FramingMode;
      title?: string;
    };

    const maxDur = Math.max(1, media.durationSec || 60);
    const rawStart = Number(body.startTime);
    const startTime = Number.isFinite(rawStart)
      ? Math.max(0, Math.min(Math.max(0, maxDur - 0.5), rawStart))
      : 0;
    const rawEnd = Number(body.endTime);
    const endTime = Number.isFinite(rawEnd)
      ? Math.max(startTime + 0.5, Math.min(maxDur, rawEnd))
      : maxDur;

    const allowedRatios = new Set<AspectRatio>(['9:16', '16:9', '1:1', '4:5']);
    const aspectRatio: AspectRatio =
      body.aspectRatio && allowedRatios.has(body.aspectRatio)
        ? body.aspectRatio
        : '16:9';

    const allowedFraming = new Set<FramingMode>(['center', 'manual', 'split_screen', 'smart_layout']);
    const framingMode: FramingMode =
      body.framingMode && allowedFraming.has(body.framingMode)
        ? body.framingMode
        : 'center';

    const now = new Date().toISOString();
    const cleanTitle =
      typeof body.title === 'string' && body.title.trim()
        ? body.title.trim().slice(0, 120)
        : project.name?.trim() || 'Edição manual';

    const clip: Clip = {
      id: `clip-${crypto.randomUUID().slice(0, 8)}`,
      projectId: project.id,
      mediaId: media.id,
      title: cleanTitle,
      reason: 'Edição manual (sem IA)',
      score: 100,
      startTime: Number(startTime.toFixed(2)),
      endTime: Number(endTime.toFixed(2)),
      aspectRatio,
      framingMode,
      cropOffsetX: 0.5,
      smartCropMode: framingMode === 'smart_layout' ? 'smart_dynamic' : 'manual',
      ...(framingMode === 'smart_layout'
        ? { smartLayout: createDefaultSmartLayout(endTime - startTime) }
        : {}),
      mainTransform: {
        scale: 1,
        x: 0,
        y: 0,
        fitMode: 'cover',
        borderRadius: 16,
      },
      subtitleStyle: {
        ...DEFAULT_SUBTITLE_STYLE,
        ...state.settings.defaultSubtitleStyle,
        enabled: false,
      },
      renderStatus: 'idle',
      createdAt: now,
      updatedAt: now,
    };

    state.clips.unshift(clip);
    project.updatedAt = now;
    db.commit();
    res.status(201).json({ clip });
  });

  app.get('/api/v1/projects/:id/clips', (req, res) => {
    const clips = db.get().clips.filter((c) => c.projectId === req.params.id);
    res.json({ clips });
  });

  app.get('/api/v1/clips/:id', (req, res) => {
    const state = db.get();
    const clip = state.clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const media = state.mediaFiles.find((m) => m.id === clip.mediaId) ?? null;
    const transcript =
      state.transcripts.find((t) => t.projectId === clip.projectId) ?? null;
    res.json({ clip, media, transcript });
  });

  app.patch('/api/v1/clips/:id', (req, res) => {
    const state = db.get();
    const clip = state.clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }

    const media = state.mediaFiles.find((m) => m.id === clip.mediaId);

    const body = req.body as {
      title?: string;
      selectedTitleIndex?: number;
      selectedTitleId?: string;
      titleSuggestions?: string[];
      titleGenerator?: ClipTitleGeneratorState;
      smartCropMode?: SmartCropMode;
      startTime?: number;
      endTime?: number;
      aspectRatio?: AspectRatio;
      selectedAiLayout?: AiAvailableLayoutId;
      fitCropRatio?: FitLayoutCropRatio;
      framingMode?: FramingMode;
      cropOffsetX?: number;
      splitScreen?: Partial<SplitScreenConfig>;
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
      manualCrop?: unknown;
      mainSource?: unknown;
      mainTransform?: unknown;
      mainBackground?: unknown;
      mediaOverlays?: unknown;
      audioOverlays?: unknown;
      audioMuteZones?: unknown;
      mediaSequence?: unknown;
    };

    if (body.mainSource === null) {
      clip.mainSource = undefined;
    } else if (body.mainSource !== undefined) {
      const sanitizedMain = sanitizeMainSource(body.mainSource, clip.projectId);
      clip.mainSource =
        sanitizedMain &&
        media &&
        sanitizedMain.relativePath === media.relativePath &&
        !sanitizedMain.muted &&
        sanitizedMain.fitMode !== 'contain'
          ? undefined
          : sanitizedMain;
    }

    if (body.mainTransform === null) {
      clip.mainTransform = undefined;
    } else if (body.mainTransform !== undefined) {
      clip.mainTransform = sanitizeMainTransform(body.mainTransform, clip.projectId);
    }

    if (body.mainBackground === null) {
      clip.mainBackground = undefined;
    } else if (body.mainBackground !== undefined) {
      clip.mainBackground = sanitizeMainBackground(body.mainBackground, clip.projectId);
    }

    const maxDur = clip.mainSource
      ? clip.mainSource.kind === 'image'
        ? 36000
        : Math.max(0.5, clip.mainSource.durationSec ?? 36000)
      : (media?.durationSec ?? 36000);

    const prevStart = clip.startTime;
    const prevEnd = clip.endTime;

    if (
      body.titleGenerator &&
      typeof body.titleGenerator === 'object' &&
      Array.isArray(body.titleGenerator.suggestions)
    ) {
      clip.titleGenerator = {
        ...body.titleGenerator,
        suggestions: body.titleGenerator.suggestions.slice(0, 10),
        updatedAt: new Date().toISOString(),
      };
    }

    if (
      Array.isArray(body.titleSuggestions) &&
      body.titleSuggestions.length > 0 &&
      clip.longVideo
    ) {
      const cleaned = body.titleSuggestions
        .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        .map((t) => t.trim().slice(0, 120))
        .slice(0, 10);
      if (cleaned.length > 0) {
        clip.longVideo.titleSuggestions = cleaned;
      }
    }
    if (
      typeof body.selectedTitleIndex === 'number' &&
      Number.isInteger(body.selectedTitleIndex) &&
      clip.longVideo &&
      clip.longVideo.titleSuggestions.length > 0
    ) {
      const idx = Math.max(
        0,
        Math.min(clip.longVideo.titleSuggestions.length - 1, body.selectedTitleIndex)
      );
      clip.longVideo.selectedTitleIndex = idx;
      clip.title = clip.longVideo.titleSuggestions[idx];
    }
    if (typeof body.selectedTitleId === 'string' && clip.titleGenerator) {
      const found = clip.titleGenerator.suggestions.find((s) => s.id === body.selectedTitleId);
      if (found) {
        clip.titleGenerator.selectedTitleId = found.id;
        clip.titleGenerator.selectedTitle = found.title;
        clip.title = found.title;
      }
    }
    if (typeof body.title === 'string' && body.title.trim()) {
      const cleanTitle = body.title.trim().slice(0, 120);
      clip.title = cleanTitle;
      if (clip.titleGenerator) {
        clip.titleGenerator.selectedTitle = cleanTitle;
        const matched = clip.titleGenerator.suggestions.find(
          (s) => s.title.trim().toLowerCase() === cleanTitle.toLowerCase()
        );
        clip.titleGenerator.selectedTitleId = matched?.id;
      }
      if (clip.longVideo && clip.longVideo.titleSuggestions.length > 0) {
        const idx = Math.max(
          0,
          Math.min(clip.longVideo.titleSuggestions.length - 1, clip.longVideo.selectedTitleIndex || 0)
        );
        clip.longVideo.titleSuggestions[idx] = cleanTitle;
      }
    }
    if (
      body.smartCropMode &&
      ['single_speaker', 'multiple_speakers', 'active_speaker', 'smart_dynamic', 'manual'].includes(
        body.smartCropMode
      )
    ) {
      clip.smartCropMode = body.smartCropMode;
      if (clip.longVideo) {
        clip.longVideo.smartCropMode = body.smartCropMode;
      }
    }
    if (typeof body.startTime === 'number' && Number.isFinite(body.startTime)) {
      clip.startTime = Math.max(0, Math.min(Math.max(0, maxDur - 0.5), Number(body.startTime.toFixed(2))));
    }
    if (typeof body.endTime === 'number' && Number.isFinite(body.endTime)) {
      clip.endTime = Math.max(
        clip.startTime + 0.4,
        Math.min(maxDur, Number(body.endTime.toFixed(2)))
      );
    }
    if (body.aspectRatio && ['9:16', '16:9', '1:1', '4:5'].includes(body.aspectRatio)) {
      clip.aspectRatio = body.aspectRatio;
    }
    if (
      typeof body.selectedAiLayout === 'string' &&
      ['fill', 'fit', 'split', 'three', 'four', 'screenshare', 'gameplay'].includes(
        body.selectedAiLayout
      )
    ) {
      clip.selectedAiLayout = body.selectedAiLayout;
    }
    if (
      typeof body.fitCropRatio === 'string' &&
      ['original', '16:9', '4:3', '1:1'].includes(body.fitCropRatio)
    ) {
      clip.fitCropRatio = body.fitCropRatio;
    }
    if (body.framingMode && ['center', 'manual', 'split_screen', 'smart_layout'].includes(body.framingMode)) {
      clip.framingMode = body.framingMode;
      if (body.framingMode === 'center') {
        clip.cropOffsetX = 0.5;
      } else if (body.framingMode === 'split_screen') {
        clip.aspectRatio = '9:16';
        if (!clip.splitScreen) {
          clip.splitScreen = createDefaultSplitScreenConfig();
        }
      } else if (body.framingMode === 'smart_layout') {
        if (!clip.smartLayout) clip.smartLayout = createDefaultSmartLayout(clip.endTime - clip.startTime);
      }
    }
    if (clip.smartLayout) {
      clip.smartLayout.targetAspectRatio = clip.aspectRatio;
      if (clip.fitCropRatio) clip.smartLayout.fitCropRatio = clip.fitCropRatio;
    }
    if (typeof body.cropOffsetX === 'number' && Number.isFinite(body.cropOffsetX)) {
      clip.cropOffsetX = Math.max(0, Math.min(1, body.cropOffsetX));
    }
    if (body.splitScreen && typeof body.splitScreen === 'object') {
      const base = clip.splitScreen ?? createDefaultSplitScreenConfig();
      const sanitizePerson = (
        incoming: Partial<SplitPersonSettings> | undefined,
        fallback: SplitPersonSettings
      ): SplitPersonSettings => {
        const offsetX =
          typeof incoming?.offsetX === 'number' && Number.isFinite(incoming.offsetX)
            ? Math.max(-0.4, Math.min(0.4, incoming.offsetX))
            : fallback.offsetX;
        const offsetY =
          typeof incoming?.offsetY === 'number' && Number.isFinite(incoming.offsetY)
            ? Math.max(-0.4, Math.min(0.4, incoming.offsetY))
            : fallback.offsetY;
        const zoom =
          typeof incoming?.zoom === 'number' && Number.isFinite(incoming.zoom)
            ? Math.max(0.8, Math.min(2.2, incoming.zoom))
            : fallback.zoom;
        const keyframes =
          Array.isArray(incoming?.keyframes) && incoming.keyframes.length > 0
            ? incoming.keyframes.map((k) => ({
                t: Math.max(0, Number(k.t) || 0),
                x: Math.max(0, Math.min(1, Number(k.x) || 0.5)),
                y: Math.max(0, Math.min(1, Number(k.y) || 0.45)),
                faceHeight: Math.max(0.05, Math.min(0.9, Number(k.faceHeight) || 0.24)),
              }))
            : fallback.keyframes;
        return { offsetX, offsetY, zoom, keyframes };
      };

      const rangeChanged = clip.startTime !== prevStart || clip.endTime !== prevEnd;
      clip.splitScreen = {
        top: sanitizePerson(body.splitScreen.top, base.top),
        bottom: sanitizePerson(body.splitScreen.bottom, base.bottom),
        swapPositions:
          typeof body.splitScreen.swapPositions === 'boolean'
            ? body.splitScreen.swapPositions
            : base.swapPositions,
        autoDetected: rangeChanged
          ? false
          : typeof body.splitScreen.autoDetected === 'boolean'
            ? body.splitScreen.autoDetected
            : base.autoDetected,
        detectedAt: base.detectedAt,
        ...(body.splitScreen.dynamicAnimation !== undefined || base.dynamicAnimation
          ? {
              dynamicAnimation: sanitizeDynamicLayoutAnimationConfig(
                body.splitScreen.dynamicAnimation,
                base.dynamicAnimation
              ),
            }
          : {}),
      };
    } else if (
      clip.splitScreen &&
      (clip.startTime !== prevStart || clip.endTime !== prevEnd)
    ) {
      clip.splitScreen.autoDetected = false;
    }

    if (body.smartLayout && typeof body.smartLayout === 'object') {
      const incoming = body.smartLayout;
      const clamp01 = (value: number, fallback: number) =>
        Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback;
      const clampRange = (value: number, min: number, max: number, fallback: number) =>
        Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
      const base = clip.smartLayout ?? createDefaultSmartLayout(clip.endTime - clip.startTime);
      const camera = incoming.camera ?? base.camera;
      const x = clamp01(Number(camera.x), base.camera.x);
      const y = clamp01(Number(camera.y), base.camera.y);
      const width = Math.max(0.05, Math.min(1 - x, clamp01(Number(camera.width), base.camera.width)));
      const height = Math.max(0.05, Math.min(1 - y, clamp01(Number(camera.height), base.camera.height)));
      const allowedPresets = new Set([
        'auto',
        'fit',
        'single_speaker',
        'two_speakers',
        'three_speakers',
        'four_speakers',
        'speaker_content',
        'two_speakers_content',
        'webcam_gameplay',
        'smart_gaming_switch',
      ]);
      const allowedModes = new Set([
        'fit',
        'stacked',
        'camera_full',
        'gameplay_full',
        'single_speaker',
        'two_speakers',
        'three_speakers',
        'four_speakers',
        'speaker_content',
        'two_speakers_content',
        'webcam_gameplay',
      ]);
      const allowedFocus = new Set(['auto', 'speaker', 'content', 'balanced']);

      const sanitizeRegion = (
        reg?: Partial<NonNullable<NonNullable<SmartLayoutConfig['intervals'][number]['regions']>['person1']>>
      ) => {
        if (!reg || typeof reg !== 'object') return undefined;
        const rx = clamp01(Number(reg.x ?? 0), 0);
        const ry = clamp01(Number(reg.y ?? 0), 0);
        return {
          x: rx,
          y: ry,
          width: clampRange(Number(reg.width ?? 0.4), 0.04, 1 - rx, 0.4),
          height: clampRange(Number(reg.height ?? 0.5), 0.04, 1 - ry, 0.5),
          ...(typeof reg.faceCx === 'number' && Number.isFinite(reg.faceCx) ? { faceCx: clamp01(reg.faceCx, 0.5) } : {}),
          ...(typeof reg.faceCy === 'number' && Number.isFinite(reg.faceCy) ? { faceCy: clamp01(reg.faceCy, 0.45) } : {}),
          ...(typeof reg.faceHeight === 'number' && Number.isFinite(reg.faceHeight) ? { faceHeight: clampRange(reg.faceHeight, 0.04, 0.9, 0.24) } : {}),
          ...(typeof reg.zoom === 'number' && Number.isFinite(reg.zoom) ? { zoom: clampRange(reg.zoom, 0.8, 2.4, 1) } : {}),
          ...(typeof reg.offsetX === 'number' && Number.isFinite(reg.offsetX) ? { offsetX: clampRange(reg.offsetX, -0.45, 0.45, 0) } : {}),
          ...(typeof reg.offsetY === 'number' && Number.isFinite(reg.offsetY) ? { offsetY: clampRange(reg.offsetY, -0.45, 0.45, 0) } : {}),
        };
      };

      const sanitizeOverride = (
        ov?: Partial<NonNullable<NonNullable<SmartLayoutConfig['manualOverrides']>['webcam']>>
      ) => {
        if (!ov || typeof ov !== 'object') return undefined;
        return {
          ...(typeof ov.x === 'number' && Number.isFinite(ov.x) ? { x: clamp01(ov.x, 0) } : {}),
          ...(typeof ov.y === 'number' && Number.isFinite(ov.y) ? { y: clamp01(ov.y, 0) } : {}),
          ...(typeof ov.width === 'number' && Number.isFinite(ov.width) ? { width: clampRange(ov.width, 0.05, 1, 0.3) } : {}),
          ...(typeof ov.height === 'number' && Number.isFinite(ov.height) ? { height: clampRange(ov.height, 0.05, 1, 0.3) } : {}),
          ...(typeof ov.zoom === 'number' && Number.isFinite(ov.zoom) ? { zoom: clampRange(ov.zoom, 0.8, 2.4, 1) } : {}),
          ...(typeof ov.offsetX === 'number' && Number.isFinite(ov.offsetX) ? { offsetX: clampRange(ov.offsetX, -0.45, 0.45, 0) } : {}),
          ...(typeof ov.offsetY === 'number' && Number.isFinite(ov.offsetY) ? { offsetY: clampRange(ov.offsetY, -0.45, 0.45, 0) } : {}),
        };
      };

      const clipDur = Math.max(0.5, clip.endTime - clip.startTime);
      const intervals = Array.isArray(incoming.intervals)
        ? incoming.intervals
            .slice(0, 500)
            .map((item) => ({
              start: Math.max(0, Math.min(clipDur, Number(item.start) || 0)),
              end: Math.max(0, Math.min(clipDur, Number(item.end) || 0)),
              mode: (allowedModes.has(String(item.mode)) ? item.mode : 'webcam_gameplay') as SmartLayoutConfig['intervals'][number]['mode'],
              ...(typeof item.sceneClass === 'string' ? { sceneClass: item.sceneClass } : {}),
              ...(typeof item.visibleFaceCount === 'number' ? { visibleFaceCount: item.visibleFaceCount } : {}),
              ...(typeof item.activeSpeakerCount === 'number' ? { activeSpeakerCount: item.activeSpeakerCount } : {}),
              ...(typeof item.fitsVerticalSafe === 'boolean' ? { fitsVerticalSafe: item.fitsVerticalSafe } : {}),
              ...(typeof item.contentFitContain === 'boolean' ? { contentFitContain: item.contentFitContain } : {}),
              ...(typeof item.locked === 'boolean' ? { locked: item.locked } : {}),
              ...(typeof item.decisionStatus === 'string' ? { decisionStatus: item.decisionStatus } : {}),
              confidence: Number.isFinite(item.confidence) ? clamp01(Number(item.confidence), 0.7) : undefined,
              focus: item.focus
                ? {
                    x: clamp01(Number(item.focus.x), 0.5),
                    y: clamp01(Number(item.focus.y), 0.5),
                    width: clamp01(Number(item.focus.width), 0.62),
                    height: clamp01(Number(item.focus.height), 0.88),
                  }
                : undefined,
              regions: item.regions
                ? {
                    ...(item.regions.topRegion ? { topRegion: { y: clamp01(Number(item.regions.topRegion.y), 0), height: clamp01(Number(item.regions.topRegion.height), 0.4) } } : {}),
                    ...(item.regions.bottomRegion ? { bottomRegion: { y: clamp01(Number(item.regions.bottomRegion.y), 0.4), height: clamp01(Number(item.regions.bottomRegion.height), 0.6) } } : {}),
                    ...(item.regions.person1 ? { person1: sanitizeRegion(item.regions.person1) } : {}),
                    ...(item.regions.person2 ? { person2: sanitizeRegion(item.regions.person2) } : {}),
                    ...(item.regions.person3 ? { person3: sanitizeRegion(item.regions.person3) } : {}),
                    ...(item.regions.person4 ? { person4: sanitizeRegion(item.regions.person4) } : {}),
                    ...(item.regions.contentRegion ? { contentRegion: sanitizeRegion(item.regions.contentRegion) } : {}),
                    ...(typeof item.regions.splitRatioTop === 'number' && Number.isFinite(item.regions.splitRatioTop)
                      ? { splitRatioTop: clampRange(item.regions.splitRatioTop, 0, 1, 0.4) }
                      : {}),
                  }
                : undefined,
              activeSpeakerIds: Array.isArray(item.activeSpeakerIds)
                ? item.activeSpeakerIds.slice(0, 6).map(String)
                : undefined,
              ...(Array.isArray(item.detectedParticipants) ? { detectedParticipants: item.detectedParticipants.slice(0, 8) } : {}),
              ...(Array.isArray(item.includedParticipantIds) ? { includedParticipantIds: item.includedParticipantIds.slice(0, 8).map(String) } : {}),
              ...(Array.isArray(item.visualElements) ? { visualElements: item.visualElements.slice(0, 8) } : {}),
              ...(item.scoreBreakdown && typeof item.scoreBreakdown === 'object' ? { scoreBreakdown: item.scoreBreakdown } : {}),
              ...(item.validation && typeof item.validation === 'object' ? { validation: item.validation } : {}),
              reason: typeof item.reason === 'string' ? item.reason.slice(0, 140) : undefined,
            }))
            .filter((item) => item.end > item.start)
        : base.intervals;

      clip.smartLayout = {
        enabled: typeof incoming.enabled === 'boolean' ? incoming.enabled : base.enabled ?? true,
        preset: allowedPresets.has(String(incoming.preset)) ? incoming.preset : base.preset ?? 'auto',
        ...(incoming.targetAspectRatio ?? base.targetAspectRatio
          ? { targetAspectRatio: incoming.targetAspectRatio ?? base.targetAspectRatio }
          : {}),
        ...(incoming.allowedAiLayouts ?? base.allowedAiLayouts
          ? { allowedAiLayouts: incoming.allowedAiLayouts ?? base.allowedAiLayouts }
          : {}),
        ...(incoming.fitCropRatio ?? base.fitCropRatio
          ? { fitCropRatio: incoming.fitCropRatio ?? base.fitCropRatio }
          : {}),
        camera: { x, y, width, height },
        webcamRatio: clampRange(Number(incoming.webcamRatio ?? base.webcamRatio ?? 0.4), 0.2, 0.7, 0.4),
        speakerTopRatio: clampRange(Number(incoming.speakerTopRatio ?? base.speakerTopRatio ?? 0.45), 0.2, 1.0, 0.45),
        transitionDurationSec: clampRange(Number(incoming.transitionDurationSec ?? base.transitionDurationSec ?? 0.35), 0, 1.2, 0.35),
        minDwellSec: clampRange(Number(incoming.minDwellSec ?? base.minDwellSec ?? 3.0), 1.2, 10.0, 3.0),
        hysteresisMargin: clampRange(Number(incoming.hysteresisMargin ?? base.hysteresisMargin ?? 0.15), 0.03, 0.45, 0.15),
        primaryFocus: allowedFocus.has(String(incoming.primaryFocus))
          ? incoming.primaryFocus
          : base.primaryFocus ?? 'auto',
        manualOverrides: incoming.manualOverrides
          ? {
              webcam: sanitizeOverride(incoming.manualOverrides.webcam),
              person1: sanitizeOverride(incoming.manualOverrides.person1),
              person2: sanitizeOverride(incoming.manualOverrides.person2),
              person3: sanitizeOverride(incoming.manualOverrides.person3),
              person4: sanitizeOverride(incoming.manualOverrides.person4),
              content: sanitizeOverride(incoming.manualOverrides.content),
            }
          : base.manualOverrides,
        intervals,
        autoDetected: Boolean(incoming.autoDetected) && clip.startTime === prevStart && clip.endTime === prevEnd,
        facecamDetected: typeof incoming.facecamDetected === 'boolean' ? incoming.facecamDetected : base.facecamDetected,
        facecamConfidence: typeof incoming.facecamConfidence === 'number' ? clamp01(incoming.facecamConfidence, 0.5) : base.facecamConfidence,
        contentType: base.contentType,
        analysisSummary: incoming.analysisSummary ?? base.analysisSummary,
        ...(incoming.dynamicAnimation !== undefined || base.dynamicAnimation
          ? {
              dynamicAnimation: sanitizeDynamicLayoutAnimationConfig(
                incoming.dynamicAnimation,
                base.dynamicAnimation
              ),
            }
          : {}),
      };
    } else if (clip.smartLayout && (clip.startTime !== prevStart || clip.endTime !== prevEnd)) {
      clip.smartLayout.autoDetected = false;
    }

    if (clip.framingMode === 'split_screen') {
      clip.aspectRatio = '9:16';
    }
    if (clip.smartLayout) {
      clip.smartLayout.targetAspectRatio = clip.aspectRatio;
      if (clip.fitCropRatio) clip.smartLayout.fitCropRatio = clip.fitCropRatio;
    }

    if (body.subtitleStyle) {
      clip.subtitleStyle = {
        ...clip.subtitleStyle,
        ...body.subtitleStyle,
      };
    }

    if (body.pipOverlay === null) {
      const prevPath = clip.pipOverlay?.videoRelativePath;
      clip.pipOverlay = undefined;
      if (
        prevPath &&
        prevPath.startsWith(`pip_assets${path.sep}`) &&
        !state.clips.some(
          (c) =>
            (c.id !== clip.id && c.pipOverlay?.videoRelativePath === prevPath) ||
            c.mainSource?.relativePath === prevPath
        )
      ) {
        storage.deleteFile(prevPath);
      }
    } else if (body.pipOverlay && typeof body.pipOverlay === 'object') {
      const incoming = { ...body.pipOverlay };
      if (typeof incoming.videoRelativePath === 'string' && incoming.videoRelativePath.length > 0) {
        const cleanRel = sanitizeAllowedClipAssetPath(incoming.videoRelativePath, clip.projectId);
        if (!cleanRel) {
          delete incoming.videoRelativePath;
        } else {
          incoming.videoRelativePath = cleanRel;
        }
      }
      if ((incoming.borderImageRelativePath as unknown) === null || incoming.borderImageRelativePath === '') {
        incoming.borderImageRelativePath = '';
        incoming.borderImageFilename = '';
      } else if (typeof incoming.borderImageRelativePath === 'string' && incoming.borderImageRelativePath.length > 0) {
        const cleanBorderRel = sanitizeAllowedClipAssetPath(
          incoming.borderImageRelativePath,
          clip.projectId
        );
        if (!cleanBorderRel) {
          delete incoming.borderImageRelativePath;
          delete incoming.borderImageFilename;
        } else {
          incoming.borderImageRelativePath = cleanBorderRel;
        }
      }
      clip.pipOverlay = sanitizePipOverlayPatch(incoming, clip.pipOverlay);
    }

    if (body.manualCrop === null) {
      clip.manualCrop = undefined;
    } else if (body.manualCrop !== undefined) {
      clip.manualCrop = sanitizeMediaCropRect(body.manualCrop);
    }

    const baseClipDur = Math.max(1, clip.endTime - clip.startTime);
    if (body.mediaSequence !== undefined) {
      const sanitizedSeq = sanitizeMediaSequence(body.mediaSequence, clip.projectId);
      clip.mediaSequence =
        sanitizedSeq.before.length > 0 || sanitizedSeq.after.length > 0
          ? sanitizedSeq
          : undefined;
    }
    const seqDur =
      (clip.mediaSequence?.before ?? []).reduce((s, item) => s + item.durationSec, 0) +
      (clip.mediaSequence?.after ?? []).reduce((s, item) => s + item.durationSec, 0);
    const maxComposedDur = baseClipDur + seqDur;

    if (body.mediaOverlays !== undefined) {
      const sanitizedOverlays = sanitizeMediaOverlays(
        body.mediaOverlays,
        clip.projectId,
        maxComposedDur
      );
      clip.mediaOverlays = sanitizedOverlays.length > 0 ? sanitizedOverlays : undefined;
    }

    if (body.audioOverlays !== undefined) {
      const sanitizedAudios = sanitizeAudioOverlays(
        body.audioOverlays,
        clip.projectId,
        maxComposedDur
      );
      clip.audioOverlays = sanitizedAudios.length > 0 ? sanitizedAudios : undefined;
    }

    if (body.audioMuteZones !== undefined) {
      const sanitizedMuteZones = sanitizeAudioMuteZones(
        body.audioMuteZones,
        maxComposedDur
      );
      clip.audioMuteZones = sanitizedMuteZones.length > 0 ? sanitizedMuteZones : undefined;
    }

    if (body.talkingEdit && typeof body.talkingEdit === 'object' && clip.talkingEdit) {
      const te = clip.talkingEdit;
      const inc = body.talkingEdit;

      if (inc.smartCuts) {
        const nextSegs = Array.isArray(inc.smartCuts.segments)
          ? inc.smartCuts.segments.map((s) => ({
              id: String(s.id),
              start: Math.max(0, Number(s.start) || 0),
              end: Math.max(0, Number(s.end) || 0),
              kind: s.kind,
              reason: String(s.reason || ''),
              approved: Boolean(s.approved),
            }))
          : te.smartCuts.segments;
        const metrics = recomputeSmartCutMetrics(nextSegs);
        te.smartCuts = {
          enabled:
            typeof inc.smartCuts.enabled === 'boolean'
              ? inc.smartCuts.enabled
              : te.smartCuts.enabled,
          mode: inc.smartCuts.mode ?? te.smartCuts.mode,
          minSilenceSec: Math.max(
            0.2,
            Math.min(2.5, Number(inc.smartCuts.minSilenceSec) || te.smartCuts.minSilenceSec)
          ),
          softTransitions:
            typeof inc.smartCuts.softTransitions === 'boolean'
              ? inc.smartCuts.softTransitions
              : te.smartCuts.softTransitions,
          segments: nextSegs,
          cutCount: metrics.cutCount,
          savedSec: metrics.savedSec,
        };
      }

      if (Array.isArray(inc.fillers)) {
        te.fillers = inc.fillers.map((f) => ({
          id: String(f.id),
          word: String(f.word),
          start: Math.max(0, Number(f.start) || 0),
          end: Math.max(0, Number(f.end) || 0),
          language: String(f.language || 'pt-BR'),
          contextualPreserve: Boolean(f.contextualPreserve),
          approved: Boolean(f.approved),
          reason: String(f.reason || ''),
        }));
      }

      if (inc.zoom) {
        te.zoom = {
          enabled:
            typeof inc.zoom.enabled === 'boolean' ? inc.zoom.enabled : te.zoom.enabled,
          intensity: inc.zoom.intensity ?? te.zoom.intensity,
          keyframes: Array.isArray(inc.zoom.keyframes)
            ? inc.zoom.keyframes.map((k) => ({
                id: String(k.id),
                start: Math.max(0, Number(k.start) || 0),
                end: Math.max(0, Number(k.end) || 0),
                peakZoom: Math.max(1, Math.min(1.35, Number(k.peakZoom) || 1.12)),
                focusX: Math.max(0.15, Math.min(0.85, Number(k.focusX) || 0.5)),
                focusY: Math.max(0.15, Math.min(0.85, Number(k.focusY) || 0.42)),
                label: String(k.label || ''),
                reason: String(k.reason || ''),
                enabled: Boolean(k.enabled),
              }))
            : te.zoom.keyframes,
        };
      }

      if (inc.broll) {
        te.broll = {
          mode: inc.broll.mode ?? te.broll.mode,
          suggestions: Array.isArray(inc.broll.suggestions)
            ? inc.broll.suggestions.map((b) => ({
                id: String(b.id),
                start: Math.max(0, Number(b.start) || 0),
                end: Math.max(0.2, Number(b.end) || 2),
                keyword: String(b.keyword || '').slice(0, 40),
                title: String(b.title || '').slice(0, 80),
                prompt: String(b.prompt || '').slice(0, 200),
                visualTheme: b.visualTheme ?? 'abstract',
                isIllustrative: b.assetType === 'illustrative_card',
                status: b.status ?? 'suggested',
                assetType: b.assetType ?? 'illustrative_card',
                assetRelativePath:
                  b.assetRelativePath &&
                  b.assetRelativePath.startsWith('broll_assets/') &&
                  storage.fileExists(b.assetRelativePath)
                    ? b.assetRelativePath
                    : undefined,
              }))
            : te.broll.suggestions,
        };
      }

      if (inc.graphics) {
        te.graphics = {
          enabled:
            typeof inc.graphics.enabled === 'boolean'
              ? inc.graphics.enabled
              : te.graphics.enabled,
          items: Array.isArray(inc.graphics.items)
            ? inc.graphics.items.map((g) => ({
                id: String(g.id),
                start: Math.max(0, Number(g.start) || 0),
                end: Math.max(0.2, Number(g.end) || 2),
                type: g.type ?? 'keyword',
                text: String(g.text || '').slice(0, 80),
                subtext: g.subtext ? String(g.subtext).slice(0, 80) : undefined,
                x: Math.max(0.1, Math.min(0.9, Number(g.x) || 0.5)),
                y: Math.max(0.08, Math.min(0.88, Number(g.y) || 0.16)),
                enabled: Boolean(g.enabled),
              }))
            : te.graphics.items,
        };
      }

      if (inc.hooks) {
        te.hooks = {
          enabled:
            typeof inc.hooks.enabled === 'boolean' ? inc.hooks.enabled : te.hooks.enabled,
          keepOriginal:
            typeof inc.hooks.keepOriginal === 'boolean'
              ? inc.hooks.keepOriginal
              : te.hooks.keepOriginal,
          animatedIntro:
            typeof inc.hooks.animatedIntro === 'boolean'
              ? inc.hooks.animatedIntro
              : te.hooks.animatedIntro,
          selectedIndex: Math.max(
            0,
            Math.min(
              2,
              Number.isInteger(inc.hooks.selectedIndex)
                ? inc.hooks.selectedIndex
                : te.hooks.selectedIndex
            )
          ),
          suggestions: Array.isArray(inc.hooks.suggestions)
            ? inc.hooks.suggestions.slice(0, 3).map((h) => ({
                id: String(h.id),
                text: String(h.text || '').slice(0, 120),
                sourceStart:
                  typeof h.sourceStart === 'number' ? h.sourceStart : undefined,
                isAddedText: Boolean(h.isAddedText),
                reason: String(h.reason || ''),
              }))
            : te.hooks.suggestions,
        };
      }

      if (inc.audioEnhancement) {
        te.audioEnhancement = {
          ...te.audioEnhancement,
          ...inc.audioEnhancement,
          outputGainDb: Math.max(
            -12,
            Math.min(
              12,
              Number.isFinite(Number(inc.audioEnhancement.outputGainDb))
                ? Number(inc.audioEnhancement.outputGainDb)
                : te.audioEnhancement.outputGainDb
            )
          ),
        };
      }

      if (inc.videoEnhancement) {
        te.videoEnhancement = {
          ...te.videoEnhancement,
          ...inc.videoEnhancement,
          exposure: Math.max(
            -0.2,
            Math.min(
              0.2,
              Number.isFinite(Number(inc.videoEnhancement.exposure))
                ? Number(inc.videoEnhancement.exposure)
                : te.videoEnhancement.exposure
            )
          ),
          contrast: Math.max(
            0.85,
            Math.min(
              1.25,
              Number.isFinite(Number(inc.videoEnhancement.contrast))
                ? Number(inc.videoEnhancement.contrast)
                : te.videoEnhancement.contrast
            )
          ),
          saturation: Math.max(
            0.8,
            Math.min(
              1.3,
              Number.isFinite(Number(inc.videoEnhancement.saturation))
                ? Number(inc.videoEnhancement.saturation)
                : te.videoEnhancement.saturation
            )
          ),
          temperature: Math.max(
            -1,
            Math.min(
              1,
              Number.isFinite(Number(inc.videoEnhancement.temperature))
                ? Number(inc.videoEnhancement.temperature)
                : te.videoEnhancement.temperature
            )
          ),
          sharpness: Math.max(
            0,
            Math.min(
              1,
              Number.isFinite(Number(inc.videoEnhancement.sharpness))
                ? Number(inc.videoEnhancement.sharpness)
                : te.videoEnhancement.sharpness
            )
          ),
        };
      }

      if (inc.backgroundMusic) {
        te.backgroundMusic = {
          ...te.backgroundMusic,
          ...inc.backgroundMusic,
          customRelativePath:
            inc.backgroundMusic.customRelativePath &&
            inc.backgroundMusic.customRelativePath.startsWith('music_library/') &&
            storage.fileExists(inc.backgroundMusic.customRelativePath)
              ? inc.backgroundMusic.customRelativePath
              : inc.backgroundMusic.customRelativePath === undefined
                ? te.backgroundMusic.customRelativePath
                : undefined,
          volume: Math.max(
            0.02,
            Math.min(
              0.45,
              Number.isFinite(Number(inc.backgroundMusic.volume))
                ? Number(inc.backgroundMusic.volume)
                : te.backgroundMusic.volume
            )
          ),
          fadeInSec: Math.max(
            0,
            Math.min(
              4,
              Number.isFinite(Number(inc.backgroundMusic.fadeInSec))
                ? Number(inc.backgroundMusic.fadeInSec)
                : te.backgroundMusic.fadeInSec
            )
          ),
          fadeOutSec: Math.max(
            0,
            Math.min(
              5,
              Number.isFinite(Number(inc.backgroundMusic.fadeOutSec))
                ? Number(inc.backgroundMusic.fadeOutSec)
                : te.backgroundMusic.fadeOutSec
            )
          ),
        };
      }

      if (inc.exportSettings) {
        te.exportSettings = {
          codec: inc.exportSettings.codec === 'h265' ? 'h265' : 'h264',
          resolution: ['720p', '1080p', '4k'].includes(
            String(inc.exportSettings.resolution)
          )
            ? (inc.exportSettings.resolution as TalkingExportResolution)
            : te.exportSettings.resolution,
        };
      }
    }

    if (body.autoHook && typeof body.autoHook === 'object') {
      clip.autoHook = sanitizeAutoHookConfig(body.autoHook, clip.autoHook);
      if (clip.talkingEdit && clip.autoHook.headlineText) {
        const idx = clip.talkingEdit.hooks.selectedIndex ?? 0;
        if (clip.talkingEdit.hooks.suggestions[idx]) {
          clip.talkingEdit.hooks.suggestions[idx].text = clip.autoHook.headlineText;
        }
        clip.talkingEdit.hooks.enabled = clip.autoHook.enabled;
      }
    }

    if (body.motionGraphics && typeof body.motionGraphics === 'object') {
      clip.motionGraphics = sanitizeMotionGraphicsConfig(
        body.motionGraphics,
        clip.motionGraphics
      );
      if (clip.enhancements) {
        clip.enhancements.motionGraphics = clip.motionGraphics.enabled;
      }
    }

    if (body.speechCleanup && typeof body.speechCleanup === 'object') {
      const dur = Math.max(0.5, clip.endTime - clip.startTime);
      clip.speechCleanup = createDefaultSpeechCleanupConfig(dur, {
        ...(clip.speechCleanup ?? {}),
        ...body.speechCleanup,
        // Preserve existing change history if caller only updated UI toggles/settings
        changes: Array.isArray(body.speechCleanup.changes)
          ? body.speechCleanup.changes
          : clip.speechCleanup?.changes ?? [],
        undoStack: Array.isArray(body.speechCleanup.undoStack)
          ? body.speechCleanup.undoStack
          : clip.speechCleanup?.undoStack ?? [],
        redoStack: Array.isArray(body.speechCleanup.redoStack)
          ? body.speechCleanup.redoStack
          : clip.speechCleanup?.redoStack ?? [],
      });
      if (clip.talkingEdit) {
        syncTalkingEditFromSpeechCleanup(clip);
      }
    }

    if (body.aiEmojiConfig && typeof body.aiEmojiConfig === 'object') {
      clip.aiEmojiConfig = sanitizeAiEmojiConfig(
        body.aiEmojiConfig,
        clip.aiEmojiConfig ??
          createDefaultAiEmojiConfig({
            enabled: Boolean(clip.enhancements?.aiEmojis),
          })
      );
      if (clip.enhancements) {
        clip.enhancements.aiEmojis = clip.aiEmojiConfig.enabled;
      } else {
        clip.enhancements = {
          motionGraphics: Boolean(clip.motionGraphics?.enabled),
          aiEmojis: clip.aiEmojiConfig.enabled,
          autoBroll: false,
          autoBrollMode: 'dynamic_cutaway',
          speechCleanup: Boolean(clip.speechCleanup?.enabled),
          speechCleanupMode: 'pauses_and_noise',
          enhanceAudio: false,
          autoSfx: false,
          autoZoom: false,
          autoTransitions: false,
          autoColorCorrection: false,
          voiceDubbing: false,
          voiceDubbingLanguage: '',
          captionTranslation: false,
          captionTranslationLanguage: 'en-US',
        };
      }
    }

    if (body.enhanceAudio && typeof body.enhanceAudio === 'object') {
      clip.enhanceAudio = sanitizeEnhanceAudioConfig(
        body.enhanceAudio,
        clip.enhanceAudio ??
          createDefaultEnhanceAudioConfig({
            enabled: Boolean(clip.enhancements?.enhanceAudio),
          })
      );
      if (clip.enhancements) {
        clip.enhancements.enhanceAudio = clip.enhanceAudio.enabled;
      } else {
        clip.enhancements = {
          motionGraphics: Boolean(clip.motionGraphics?.enabled),
          aiEmojis: Boolean(clip.aiEmojiConfig?.enabled),
          autoBroll: false,
          autoBrollMode: 'dynamic_cutaway',
          speechCleanup: Boolean(clip.speechCleanup?.enabled),
          speechCleanupMode: 'pauses_and_noise',
          enhanceAudio: clip.enhanceAudio.enabled,
          autoSfx: false,
          autoZoom: false,
          autoTransitions: false,
          autoColorCorrection: false,
          voiceDubbing: false,
          voiceDubbingLanguage: '',
          captionTranslation: false,
          captionTranslationLanguage: 'en-US',
        };
      }
    }

    if (
      (clip.startTime !== prevStart || clip.endTime !== prevEnd) &&
      clip.enhanceAudio
    ) {
      clip.enhanceAudio = {
        ...clip.enhanceAudio,
        cacheHash: undefined,
        cachedRelativePath: undefined,
        status: clip.enhanceAudio.enabled ? 'idle' : clip.enhanceAudio.status,
      };
    }

    if (body.autoSfx && typeof body.autoSfx === 'object') {
      const clipDur = Math.max(0.5, clip.endTime - clip.startTime);
      clip.autoSfx = sanitizeAutoSfxConfig(
        body.autoSfx,
        clip.autoSfx ?? createDefaultAutoSfxConfig({ enabled: Boolean(clip.enhancements?.autoSfx) }),
        clipDur
      );
      if (clip.enhancements) {
        clip.enhancements.autoSfx = clip.autoSfx.enabled;
      } else {
        clip.enhancements = {
          motionGraphics: Boolean(clip.motionGraphics?.enabled),
          aiEmojis: Boolean(clip.aiEmojiConfig?.enabled),
          autoBroll: false,
          autoBrollMode: 'dynamic_cutaway',
          speechCleanup: Boolean(clip.speechCleanup?.enabled),
          speechCleanupMode: 'pauses_and_noise',
          enhanceAudio: Boolean(clip.enhanceAudio?.enabled),
          autoSfx: clip.autoSfx.enabled,
          autoZoom: false,
          autoTransitions: false,
          autoColorCorrection: false,
          voiceDubbing: false,
          voiceDubbingLanguage: '',
          captionTranslation: false,
          captionTranslationLanguage: 'en-US',
        };
      }
    }

    if (
      (clip.startTime !== prevStart || clip.endTime !== prevEnd) &&
      clip.autoSfx
    ) {
      clip.autoSfx = {
        ...clip.autoSfx,
        analysisCache: undefined,
        previewCacheHash: undefined,
        previewRelativePath: undefined,
      };
    }

    if (body.autoZoom && typeof body.autoZoom === 'object') {
      const clipDur = Math.max(0.5, clip.endTime - clip.startTime);
      clip.autoZoom = sanitizeAutoZoomConfig(
        body.autoZoom,
        clip.autoZoom ?? createDefaultAutoZoomConfig({ enabled: Boolean(clip.enhancements?.autoZoom) }),
        clipDur
      );
      if (clip.enhancements) {
        clip.enhancements.autoZoom = clip.autoZoom.enabled;
      } else {
        clip.enhancements = {
          motionGraphics: Boolean(clip.motionGraphics?.enabled),
          aiEmojis: Boolean(clip.aiEmojiConfig?.enabled),
          autoBroll: false,
          autoBrollMode: 'dynamic_cutaway',
          speechCleanup: Boolean(clip.speechCleanup?.enabled),
          speechCleanupMode: 'pauses_and_noise',
          enhanceAudio: Boolean(clip.enhanceAudio?.enabled),
          autoSfx: Boolean(clip.autoSfx?.enabled),
          autoZoom: clip.autoZoom.enabled,
          autoTransitions: false,
          autoColorCorrection: false,
          voiceDubbing: false,
          voiceDubbingLanguage: '',
          captionTranslation: false,
          captionTranslationLanguage: 'en-US',
        };
      }
      if (clip.talkingEdit) {
        clip.talkingEdit.zoom.enabled = clip.autoZoom.enabled;
      }
    }

    if (
      (clip.startTime !== prevStart || clip.endTime !== prevEnd) &&
      clip.autoZoom
    ) {
      clip.autoZoom = {
        ...clip.autoZoom,
        analysisCache: undefined,
      };
    }

    if (body.autoTransitions && typeof body.autoTransitions === 'object') {
      const clipDur = Math.max(0.5, clip.endTime - clip.startTime);
      clip.autoTransitions = sanitizeAutoTransitionConfig(
        {
          ...(clip.autoTransitions ?? createDefaultAutoTransitionConfig()),
          ...body.autoTransitions,
        },
        clipDur
      );
      if (clip.enhancements) {
        clip.enhancements.autoTransitions = clip.autoTransitions.enabled;
      } else {
        clip.enhancements = {
          motionGraphics: Boolean(clip.motionGraphics?.enabled),
          aiEmojis: Boolean(clip.aiEmojiConfig?.enabled),
          autoBroll: false,
          autoBrollMode: 'dynamic_cutaway',
          speechCleanup: Boolean(clip.speechCleanup?.enabled),
          speechCleanupMode: 'pauses_and_noise',
          enhanceAudio: Boolean(clip.enhanceAudio?.enabled),
          autoSfx: Boolean(clip.autoSfx?.enabled),
          autoZoom: Boolean(clip.autoZoom?.enabled),
          autoTransitions: clip.autoTransitions.enabled,
          autoColorCorrection: false,
          voiceDubbing: false,
          voiceDubbingLanguage: '',
          captionTranslation: false,
          captionTranslationLanguage: 'en-US',
        };
      }
    }

    if (
      (clip.startTime !== prevStart || clip.endTime !== prevEnd) &&
      clip.autoTransitions
    ) {
      clip.autoTransitions = {
        ...clip.autoTransitions,
        analysisCache: undefined,
      };
    }

    if (body.autoColor && typeof body.autoColor === 'object') {
      const clipDur = Math.max(0.5, clip.endTime - clip.startTime);
      clip.autoColor = sanitizeAutoColorConfig(
        {
          ...(clip.autoColor ?? createDefaultAutoColorConfig()),
          ...body.autoColor,
        },
        clipDur
      );
      if (clip.enhancements) {
        clip.enhancements.autoColorCorrection = clip.autoColor.enabled;
      } else {
        clip.enhancements = {
          motionGraphics: Boolean(clip.motionGraphics?.enabled),
          aiEmojis: Boolean(clip.aiEmojiConfig?.enabled),
          autoBroll: false,
          autoBrollMode: 'dynamic_cutaway',
          speechCleanup: Boolean(clip.speechCleanup?.enabled),
          speechCleanupMode: 'pauses_and_noise',
          enhanceAudio: Boolean(clip.enhanceAudio?.enabled),
          autoSfx: Boolean(clip.autoSfx?.enabled),
          autoZoom: Boolean(clip.autoZoom?.enabled),
          autoTransitions: Boolean(clip.autoTransitions?.enabled),
          autoColorCorrection: clip.autoColor.enabled,
          voiceDubbing: false,
          voiceDubbingLanguage: '',
          captionTranslation: false,
          captionTranslationLanguage: 'en-US',
        };
      }
    }

    if (
      (clip.startTime !== prevStart || clip.endTime !== prevEnd) &&
      clip.autoColor
    ) {
      clip.autoColor = {
        ...clip.autoColor,
        analysisCache: undefined,
      };
    }

    if (body.voiceDubbing && typeof body.voiceDubbing === 'object') {
      clip.voiceDubbing = sanitizeVoiceDubbingConfig({
        ...(clip.voiceDubbing ?? createDefaultVoiceDubbingConfig()),
        ...body.voiceDubbing,
        speakers: Array.isArray(body.voiceDubbing.speakers)
          ? body.voiceDubbing.speakers
          : clip.voiceDubbing?.speakers ?? [],
        segments: Array.isArray(body.voiceDubbing.segments)
          ? body.voiceDubbing.segments
          : clip.voiceDubbing?.segments ?? [],
        undoStack: Array.isArray(body.voiceDubbing.undoStack)
          ? body.voiceDubbing.undoStack
          : clip.voiceDubbing?.undoStack ?? [],
        redoStack: Array.isArray(body.voiceDubbing.redoStack)
          ? body.voiceDubbing.redoStack
          : clip.voiceDubbing?.redoStack ?? [],
      });
      if (clip.enhancements) {
        clip.enhancements.voiceDubbing = clip.voiceDubbing.enabled;
        clip.enhancements.voiceDubbingLanguage = clip.voiceDubbing.targetLanguage;
      }
    }

    if (
      (clip.startTime !== prevStart || clip.endTime !== prevEnd) &&
      clip.voiceDubbing
    ) {
      clip.voiceDubbing = {
        ...clip.voiceDubbing,
        cacheHash: undefined,
        previewAudioRelPath: undefined,
      };
    }

    if (body.captionTranslation && typeof body.captionTranslation === 'object') {
      clip.captionTranslation = sanitizeCaptionTranslationConfig({
        ...(clip.captionTranslation ?? createDefaultCaptionTranslationConfig()),
        ...body.captionTranslation,
        segments: Array.isArray(body.captionTranslation.segments)
          ? body.captionTranslation.segments
          : clip.captionTranslation?.segments ?? [],
        originalSegmentsSnapshot: Array.isArray(body.captionTranslation.originalSegmentsSnapshot)
          ? body.captionTranslation.originalSegmentsSnapshot
          : clip.captionTranslation?.originalSegmentsSnapshot ?? [],
        undoStack: Array.isArray(body.captionTranslation.undoStack)
          ? body.captionTranslation.undoStack
          : clip.captionTranslation?.undoStack ?? [],
        redoStack: Array.isArray(body.captionTranslation.redoStack)
          ? body.captionTranslation.redoStack
          : clip.captionTranslation?.redoStack ?? [],
      });
      if (clip.enhancements) {
        clip.enhancements.captionTranslation = clip.captionTranslation.enabled;
        clip.enhancements.captionTranslationLanguage = clip.captionTranslation.targetLanguage;
      }
    }

    clip.updatedAt = new Date().toISOString();
    db.commit();
    res.json({ clip });
  });

  // Auto Hook API: templates library, project AI headline suggestions, clip regeneration & smart face analyze
  app.get('/api/v1/autohook/templates', (_req, res) => {
    res.json({ templates: AUTO_HOOK_TEMPLATES });
  });

  app.post('/api/v1/projects/:id/autohook/suggest', async (req, res) => {
    try {
      const state = db.get();
      const project = state.projects.find((p) => p.id === req.params.id);
      if (!project) {
        res.status(404).json({ error: 'Projeto não encontrado.' });
        return;
      }
      const media = state.mediaFiles.find((m) => m.id === project.mediaId);
      if (!media) {
        res.status(404).json({ error: 'Mídia do projeto não encontrada.' });
        return;
      }
      const transcript = state.transcripts.find((t) => t.mediaId === media.id);
      const body = req.body as {
        sourceStartTime?: number;
        sourceEndTime?: number;
        aspectRatio?: AspectRatio;
        framingMode?: FramingMode;
        subtitlePosition?: 'top' | 'middle' | 'bottom';
        subtitlesEnabled?: boolean;
        moduleHint?: 'clip_long_video' | 'gaming' | 'talking_edit' | 'standard';
        baseConfig?: Partial<AutoHookConfig>;
        seed?: number;
      };

      const startTime = Math.max(0, Math.min(media.durationSec - 1, Number(body.sourceStartTime) || 0));
      const endTime = Math.max(
        startTime + 2,
        Math.min(media.durationSec, Number(body.sourceEndTime) || Math.min(media.durationSec, startTime + 35))
      );

      const prepared = await prepareAutoHookForClip({
        mediaPath: storage.getFilePath(media.relativePath),
        hasAudio: media.hasAudio,
        startTime,
        endTime: Math.min(endTime, startTime + 45),
        segments: transcript?.segments ?? [],
        aspectRatio: body.aspectRatio ?? '9:16',
        framingMode: body.framingMode ?? 'smart_layout',
        subtitlePosition: body.subtitlePosition ?? 'bottom',
        subtitlesEnabled: body.subtitlesEnabled ?? true,
        moduleHint: body.moduleHint ?? 'standard',
        baseConfig: { ...(body.baseConfig ?? {}), enabled: true },
        seed: Number(body.seed) || 0,
      });

      res.json({
        autoHook: prepared,
        suggestions: prepared.suggestions ?? [],
        recommendedStyleId: prepared.styleId,
        analysisSummary: prepared.analysisSummary,
        position: prepared.position,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Falha ao gerar sugestões de Auto Hook.',
      });
    }
  });

  app.post('/api/v1/clips/:id/autohook/regenerate', async (req, res) => {
    try {
      const state = db.get();
      const clip = state.clips.find((c) => c.id === req.params.id);
      if (!clip) {
        res.status(404).json({ error: 'Corte não encontrado.' });
        return;
      }
      const media = state.mediaFiles.find((m) => m.id === clip.mediaId);
      const transcript = state.transcripts.find((t) => t.mediaId === clip.mediaId);
      const body = req.body as { seed?: number; keepHeadline?: boolean };

      const analysis = await analyzeClipForAutoHook({
        mediaPath: media ? storage.getFilePath(media.relativePath) : undefined,
        hasAudio: media?.hasAudio ?? true,
        startTime: clip.startTime,
        endTime: clip.endTime,
        segments: transcript?.segments ?? [],
        moduleHint: clip.talkingEdit
          ? 'talking_edit'
          : clip.gaming
            ? 'gaming'
            : clip.longVideo
              ? 'clip_long_video'
              : 'standard',
      });

      const seed = Number.isFinite(Number(body.seed))
        ? Number(body.seed)
        : Math.floor(Math.random() * 6) + 1;

      const suggestions = await generateAutoHookHeadlines({
        analysis,
        segments: transcript?.segments ?? [],
        clipStart: clip.startTime,
        clipEnd: clip.endTime,
        moduleHint: clip.talkingEdit
          ? 'talking_edit'
          : clip.gaming
            ? 'gaming'
            : clip.longVideo
              ? 'clip_long_video'
              : 'standard',
        seed,
      });

      const nextConfig = sanitizeAutoHookConfig(
        {
          ...(clip.autoHook ?? {}),
          enabled: clip.autoHook?.enabled ?? true,
          suggestions,
          selectedSuggestionIndex: 0,
          headlineText: body.keepHeadline && clip.autoHook?.headlineText
            ? clip.autoHook.headlineText
            : suggestions[0]?.text ?? clip.title,
          analysisSummary: {
            mainTopic: analysis.mainTopic,
            hookType: analysis.hookType,
            tone: analysis.tone,
            contentType: analysis.contentType,
          },
        },
        clip.autoHook
      );

      clip.autoHook = nextConfig;
      clip.updatedAt = new Date().toISOString();
      db.commit();
      res.json({ clip, suggestions, analysisSummary: nextConfig.analysisSummary });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Falha ao regenerar headlines do Auto Hook.',
      });
    }
  });

  app.post('/api/v1/clips/:id/autohook/analyze', async (req, res) => {
    try {
      const state = db.get();
      const clip = state.clips.find((c) => c.id === req.params.id);
      if (!clip) {
        res.status(404).json({ error: 'Corte não encontrado.' });
        return;
      }
      const media = state.mediaFiles.find((m) => m.id === clip.mediaId);
      const transcript = state.transcripts.find((t) => t.mediaId === clip.mediaId);
      const body = req.body as {
        placement?: AutoHookConfig['placement'];
        autoSelectTemplate?: boolean;
      };

      const prepared = await prepareAutoHookForClip({
        mediaPath: media ? storage.getFilePath(media.relativePath) : undefined,
        hasAudio: media?.hasAudio ?? true,
        startTime: clip.startTime,
        endTime: clip.endTime,
        segments: transcript?.segments ?? [],
        aspectRatio: clip.aspectRatio,
        framingMode: clip.framingMode,
        subtitlePosition: clip.subtitleStyle.position,
        subtitlesEnabled: clip.subtitleStyle.enabled,
        moduleHint: clip.talkingEdit
          ? 'talking_edit'
          : clip.gaming
            ? 'gaming'
            : clip.longVideo
              ? 'clip_long_video'
              : 'standard',
        baseConfig: {
          ...(clip.autoHook ?? {}),
          enabled: true,
          placement: body.placement ?? clip.autoHook?.placement ?? 'smart_face',
          autoSelectTemplate: body.autoSelectTemplate ?? clip.autoHook?.autoSelectTemplate,
        },
      });

      // Preserve user's existing headline if they already customized one
      if (clip.autoHook?.headlineText) {
        prepared.headlineText = clip.autoHook.headlineText;
      }

      clip.autoHook = prepared;
      clip.updatedAt = new Date().toISOString();
      db.commit();
      res.json({ clip, autoHook: prepared });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Falha ao analisar posicionamento inteligente do Auto Hook.',
      });
    }
  });

  app.post('/api/v1/clips/:id/autohook/preview', async (req, res) => {
    try {
      const state = db.get();
      const clip = state.clips.find((c) => c.id === req.params.id);
      if (!clip) {
        res.status(404).json({ error: 'Corte não encontrado.' });
        return;
      }
      const media = state.mediaFiles.find((m) => m.id === clip.mediaId);
      const body = (req.body ?? {}) as { autoHook?: Partial<AutoHookConfig> };
      const effectiveAutoHook = sanitizeAutoHookConfig(
        body.autoHook ?? clip.autoHook ?? {},
        clip.autoHook
      );
      const plan = computeHookPreviewPlan({
        autoHook: effectiveAutoHook,
        fallbackTitle: clip.title,
        aspectRatio: clip.aspectRatio,
        clipDurationSec: Math.max(1, clip.endTime - clip.startTime),
      });

      let introFrameUrl: string | undefined;
      if (effectiveAutoHook.mode === 'visual_intro' && media) {
        const mediaPath = storage.getFilePath(media.relativePath);
        if (fs.existsSync(mediaPath)) {
          const ts = Math.max(
            0,
            Math.min(
              Math.max(0, media.durationSec - 0.1),
              clip.startTime + (effectiveAutoHook.introVisual?.frameTimestampSec ?? 0.5)
            )
          );
          const relThumb = await extractHookIntroFrame({
            projectId: clip.projectId,
            clipId: clip.id,
            mediaPath,
            timestampSec: ts,
          }).catch(() => undefined);
          if (relThumb) {
            const parts = relThumb.split('/');
            if (parts.length >= 3) {
              introFrameUrl = `/api/v1/thumbnails/${parts[1]}/${parts[2]}?t=${Date.now()}`;
            }
          }
        }
      }

      res.json({ plan, introFrameUrl });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Falha ao gerar pré-visualização instantânea do Auto Hook.',
      });
    }
  });

  app.get('/api/v1/motiongraphics/templates', (_req, res) => {
    res.json({ templates: Object.values(MOTION_TEMPLATES) });
  });

  app.post('/api/v1/clips/:id/motiongraphics/analyze', async (req, res) => {
    const state = db.get();
    const clip = state.clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    try {
      const transcript = state.transcripts.find(
        (t) => t.projectId === clip.projectId && t.mediaId === clip.mediaId
      );
      const body = (req.body ?? {}) as {
        motionGraphics?: Partial<MotionGraphicsConfig>;
        preserveManual?: boolean;
      };
      const existing = clip.motionGraphics;
      const mergedBase: Partial<MotionGraphicsConfig> = {
        ...(existing ?? {}),
        ...(body.motionGraphics ?? {}),
        enabled: true,
      };
      const preserveManualElements =
        body.preserveManual !== false && existing?.elements
          ? existing.elements.filter((e) => e.position.manualOverride)
          : [];

      const prepared = prepareMotionGraphicsForClip({
        clipStart: clip.startTime,
        clipEnd: clip.endTime,
        segments: transcript?.segments ?? [],
        aspectRatio: clip.aspectRatio,
        framingMode: clip.framingMode,
        subtitleStyle: clip.subtitleStyle,
        autoHook: clip.autoHook,
        gamingMetadata: clip.gaming,
        longVideoMetadata: clip.longVideo,
        talkingMetadata: clip.talkingEdit,
        baseConfig: mergedBase,
        preserveManualElements,
      });

      clip.motionGraphics = prepared;
      if (clip.enhancements) {
        clip.enhancements.motionGraphics = prepared.enabled;
      }
      clip.updatedAt = new Date().toISOString();
      db.commit();
      res.json({ clip, motionGraphics: prepared });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Falha ao analisar conteúdo para Motion Graphics.',
      });
    }
  });

  app.post('/api/v1/clips/:id/motiongraphics/preview', (req, res) => {
    const state = db.get();
    const clip = state.clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const body = (req.body ?? {}) as { motionGraphics?: Partial<MotionGraphicsConfig> };
    const effective = sanitizeMotionGraphicsConfig(
      body.motionGraphics ?? clip.motionGraphics ?? {},
      clip.motionGraphics
    );
    const plan = computeMotionPreviewPlan({
      motionGraphics: effective,
      aspectRatio: clip.aspectRatio,
      framingMode: clip.framingMode,
      subtitlePosition: clip.subtitleStyle.position,
    });
    res.json({ plan });
  });

  // Speech Cleanup API: real-time progress SSE, AI apply cleanup & review actions (Accept/Reject/Undo/Redo/Restore)
  const speechCleanupListeners = new Map<
    string,
    Set<(ev: SpeechCleanupProgressEvent & { clipId: string }) => void>
  >();
  const speechCleanupLatestProgress = new Map<
    string,
    SpeechCleanupProgressEvent & { clipId: string }
  >();

  const emitSpeechCleanupProgress = (
    clipId: string,
    ev: SpeechCleanupProgressEvent
  ) => {
    const payload = { ...ev, clipId };
    speechCleanupLatestProgress.set(clipId, payload);
    const subs = speechCleanupListeners.get(clipId);
    if (subs) {
      subs.forEach((cb) => cb(payload));
    }
  };

  app.get('/api/v1/clips/:id/speechcleanup/events', (req, res) => {
    const clipId = req.params.id;
    const clip = db.get().clips.find((c) => c.id === clipId);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const latest = speechCleanupLatestProgress.get(clipId);
    if (latest) {
      res.write(`data: ${JSON.stringify(latest)}\n\n`);
    }

    let listeners = speechCleanupListeners.get(clipId);
    if (!listeners) {
      listeners = new Set();
      speechCleanupListeners.set(clipId, listeners);
    }
    const handler = (ev: SpeechCleanupProgressEvent & { clipId: string }) => {
      res.write(`data: ${JSON.stringify(ev)}\n\n`);
    };
    listeners.add(handler);

    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 15000);

    req.on('close', () => {
      clearInterval(keepAlive);
      listeners?.delete(handler);
      if (listeners && listeners.size === 0) {
        speechCleanupListeners.delete(clipId);
      }
    });
  });

  app.post('/api/v1/clips/:id/speechcleanup/apply', async (req, res) => {
    const state = db.get();
    const clip = state.clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const media = state.mediaFiles.find((m) => m.id === clip.mediaId);
    if (!media) {
      res.status(404).json({ error: 'Mídia associada não encontrada.' });
      return;
    }
    const project = state.projects.find((p) => p.id === clip.projectId);

    try {
      const body = (req.body ?? {}) as { speechCleanup?: Partial<SpeechCleanupConfig> };
      const originalPath = storage.getFilePath(media.relativePath);
      const lang = project?.language || 'pt-BR';

      emitSpeechCleanupProgress(clip.id, {
        progressPct: 5,
        stage: 'audio',
        message: 'Verificando transcrição e preparando análise de fala...',
      });

      let transcript = state.transcripts.find(
        (t) => t.projectId === clip.projectId && t.mediaId === media.id
      );
      const hasSegmentsInRange = Boolean(
        transcript?.segments.some(
          (s) => s.end > clip.startTime && s.start < clip.endTime
        )
      );

      if (!hasSegmentsInRange && media.hasAudio && fs.existsSync(originalPath)) {
        const ensured = await transcribeMediaRangeWithCache({
          projectId: clip.projectId,
          mediaId: media.id,
          mediaPath: originalPath,
          hasAudio: media.hasAudio,
          language: lang,
          startTime: clip.startTime,
          endTime: clip.endTime,
        });
        transcript = ensured.transcript;
      }

      const mergedSettings: Partial<SpeechCleanupConfig> = {
        ...(clip.speechCleanup ?? {}),
        ...(body.speechCleanup ?? {}),
        enabled: true,
      };

      const analyzed = await analyzeSpeechCleanupForClip({
        mediaPath: originalPath,
        hasAudio: media.hasAudio,
        clipStart: clip.startTime,
        clipEnd: clip.endTime,
        language: lang,
        segments: transcript?.segments ?? [],
        config: mergedSettings,
        onProgress: (ev) => emitSpeechCleanupProgress(clip.id, ev),
      });

      clip.speechCleanup = analyzed;
      if (clip.talkingEdit) {
        syncTalkingEditFromSpeechCleanup(clip);
      }
      if (clip.enhancements) {
        clip.enhancements.speechCleanup = analyzed.enabled;
        clip.enhancements.speechCleanupMode = analyzed.audioNoiseMode;
      }
      clip.updatedAt = new Date().toISOString();
      db.commit();

      const transcriptText = buildTrackedTranscriptText({
        segments: transcript?.segments ?? [],
        clipStart: clip.startTime,
        clipEnd: clip.endTime,
        speechCleanup: analyzed,
      });

      res.json({
        clip,
        speechCleanup: analyzed,
        transcriptText,
      });
    } catch (err) {
      emitSpeechCleanupProgress(clip.id, {
        progressPct: 0,
        stage: 'done',
        message: err instanceof Error ? err.message : 'Falha ao aplicar Speech Cleanup.',
      });
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Falha ao analisar e aplicar limpeza de fala.',
      });
    }
  });

  app.post('/api/v1/clips/:id/speechcleanup/actions', (req, res) => {
    const state = db.get();
    const clip = state.clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }

    const body = (req.body ?? {}) as {
      action?: SpeechCleanupActionType;
      changeIds?: string[];
    };
    const allowedActions = new Set<SpeechCleanupActionType>([
      'approve',
      'reject',
      'restore',
      'accept_all',
      'reject_all',
      'accept_selected',
      'restore_original',
      'undo',
      'redo',
    ]);
    if (!body.action || !allowedActions.has(body.action)) {
      res.status(400).json({ error: 'Ação de limpeza de fala inválida.' });
      return;
    }

    const clipDur = Math.max(0.5, clip.endTime - clip.startTime);
    const current =
      clip.speechCleanup ?? createDefaultSpeechCleanupConfig(clipDur, { enabled: false });

    const updated = applySpeechCleanupAction({
      config: current,
      clipDurationSec: clipDur,
      action: body.action,
      changeIds: Array.isArray(body.changeIds) ? body.changeIds.map(String) : [],
    });

    clip.speechCleanup = updated;
    if (clip.talkingEdit) {
      syncTalkingEditFromSpeechCleanup(clip);
    }
    if (clip.enhancements) {
      clip.enhancements.speechCleanup = updated.enabled;
    }
    clip.updatedAt = new Date().toISOString();
    db.commit();

    const transcript = state.transcripts.find(
      (t) => t.projectId === clip.projectId && t.mediaId === clip.mediaId
    );
    const transcriptText = buildTrackedTranscriptText({
      segments: transcript?.segments ?? [],
      clipStart: clip.startTime,
      clipEnd: clip.endTime,
      speechCleanup: updated,
    });

    res.json({
      clip,
      speechCleanup: updated,
      transcriptText,
    });
  });

  // AI Emoji API: contextual emoji generation & clearing without reprocessing video
  app.post('/api/v1/clips/:id/ai-emojis/generate', async (req, res) => {
    const state = db.get();
    const clip = state.clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }

    const transcript = state.transcripts.find(
      (t) => t.projectId === clip.projectId && t.mediaId === clip.mediaId
    );
    if (!transcript) {
      res.status(404).json({ error: 'Transcrição do projeto não encontrada para gerar emojis.' });
      return;
    }

    try {
      const body = (req.body ?? {}) as { aiEmojiConfig?: Partial<AiEmojiConfig> };
      const project = state.projects.find((p) => p.id === clip.projectId);
      const baseConfig = sanitizeAiEmojiConfig(
        {
          ...(body.aiEmojiConfig ?? {}),
          enabled: true,
        },
        clip.aiEmojiConfig ??
          createDefaultAiEmojiConfig({
            enabled: true,
          })
      );

      const result = await analyzeTranscriptForAiEmojis({
        segments: transcript.segments,
        language: transcript.language || project?.language || 'pt-BR',
        config: baseConfig,
        clipStart: clip.startTime,
        clipEnd: clip.endTime,
      });

      transcript.segments = result.segments;
      transcript.updatedAt = new Date().toISOString();
      await storage.saveBuffer(
        path.join('transcripts', clip.projectId, 'transcript.json'),
        Buffer.from(JSON.stringify(transcript, null, 2), 'utf-8')
      );

      clip.aiEmojiConfig = result.config;
      if (clip.enhancements) {
        clip.enhancements.aiEmojis = true;
      } else {
        clip.enhancements = {
          motionGraphics: Boolean(clip.motionGraphics?.enabled),
          aiEmojis: true,
          autoBroll: false,
          autoBrollMode: 'dynamic_cutaway',
          speechCleanup: Boolean(clip.speechCleanup?.enabled),
          speechCleanupMode: 'pauses_and_noise',
          enhanceAudio: false,
          autoSfx: false,
          autoZoom: false,
          autoTransitions: false,
          autoColorCorrection: false,
          voiceDubbing: false,
          voiceDubbingLanguage: '',
          captionTranslation: false,
          captionTranslationLanguage: 'en-US',
        };
      }
      clip.updatedAt = new Date().toISOString();
      db.commit();

      const inRangeSegments = transcript.segments.filter(
        (s) => s.end > clip.startTime && s.start < clip.endTime
      );
      res.json({
        clip,
        transcript,
        segments: inRangeSegments,
        aiEmojiConfig: result.config,
        summary: {
          totalEmojis: result.totalEmojis,
          analyzedSegments: result.analyzedSegments,
          categoriesUsed: result.categoriesUsed,
        },
      });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Falha ao gerar emojis inteligentes nas legendas.',
      });
    }
  });

  // Enhance Audio API: local adaptive AI noise reduction, vocal DSP, SSE progress, cancel, restore & WAV stream
  app.get('/api/v1/enhance-audio/backends', async (_req, res) => {
    try {
      const backends = await detectAvailableAudioBackends();
      res.json({ backends });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Falha ao detectar motores locais de áudio.',
      });
    }
  });

  app.get('/api/v1/clips/:id/enhance-audio/events', (req, res) => {
    const clipId = req.params.id;
    const clip = db.get().clips.find((c) => c.id === clipId);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const latest = getLatestEnhanceAudioProgress(clipId);
    if (latest) {
      res.write(`data: ${JSON.stringify(latest)}\n\n`);
    }

    const unsubscribe = subscribeEnhanceAudioProgress(clipId, (ev) => {
      res.write(`data: ${JSON.stringify(ev)}\n\n`);
    });

    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 15000);

    req.on('close', () => {
      clearInterval(keepAlive);
      unsubscribe();
    });
  });

  app.post('/api/v1/clips/:id/enhance-audio/process', async (req, res) => {
    const state = db.get();
    const clip = state.clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const media = state.mediaFiles.find((m) => m.id === clip.mediaId);
    if (!media) {
      res.status(404).json({ error: 'Mídia associada não encontrada.' });
      return;
    }
    if (!media.hasAudio) {
      res.status(400).json({ error: 'O vídeo selecionado não possui faixa de áudio.' });
      return;
    }

    try {
      const body = (req.body ?? {}) as {
        enhanceAudio?: Partial<EnhanceAudioConfig>;
        force?: boolean;
      };
      const originalPath = storage.getFilePath(media.relativePath);
      const mergedConfig = sanitizeEnhanceAudioConfig(
        {
          ...(body.enhanceAudio ?? {}),
          enabled: true,
        },
        clip.enhanceAudio ?? createDefaultEnhanceAudioConfig({ enabled: true })
      );

      const result = await processEnhanceAudioForClip({
        projectId: clip.projectId,
        clipId: clip.id,
        mediaId: media.id,
        mediaPath: originalPath,
        hasAudio: media.hasAudio,
        startTime: clip.startTime,
        endTime: clip.endTime,
        config: mergedConfig,
        force: Boolean(body.force),
      });

      clip.enhanceAudio = result.config;
      if (clip.enhancements) {
        clip.enhancements.enhanceAudio = true;
      } else {
        clip.enhancements = {
          motionGraphics: Boolean(clip.motionGraphics?.enabled),
          aiEmojis: Boolean(clip.aiEmojiConfig?.enabled),
          autoBroll: false,
          autoBrollMode: 'dynamic_cutaway',
          speechCleanup: Boolean(clip.speechCleanup?.enabled),
          speechCleanupMode: 'pauses_and_noise',
          enhanceAudio: true,
          autoSfx: false,
          autoZoom: false,
          autoTransitions: false,
          autoColorCorrection: false,
          voiceDubbing: false,
          voiceDubbingLanguage: '',
          captionTranslation: false,
          captionTranslationLanguage: 'en-US',
        };
      }
      clip.updatedAt = new Date().toISOString();
      db.commit();

      const backends = await detectAvailableAudioBackends();
      res.json({
        clip,
        enhanceAudio: result.config,
        streamUrl: `/api/v1/clips/${clip.id}/enhance-audio/stream?v=${result.config.cacheHash || Date.now()}`,
        backends,
      });
    } catch (err) {
      if (err instanceof EnhanceAudioCancelledError) {
        clip.enhanceAudio = sanitizeEnhanceAudioConfig(
          {
            status: 'cancelled',
            progressStage: 'cancelled',
            progressPct: 0,
            progressMessage: 'Processamento cancelado pelo usuário.',
          },
          clip.enhanceAudio
        );
        clip.updatedAt = new Date().toISOString();
        db.commit();
        res.json({
          cancelled: true,
          clip,
          enhanceAudio: clip.enhanceAudio,
        });
        return;
      }

      const message =
        err instanceof Error ? err.message : 'Falha ao processar melhoria de áudio.';
      clip.enhanceAudio = sanitizeEnhanceAudioConfig(
        {
          status: 'error',
          progressStage: 'error',
          progressPct: 0,
          progressMessage: message,
          error: message,
        },
        clip.enhanceAudio
      );
      clip.updatedAt = new Date().toISOString();
      db.commit();
      res.status(500).json({ error: message, clip, enhanceAudio: clip.enhanceAudio });
    }
  });

  app.post('/api/v1/clips/:id/enhance-audio/cancel', (req, res) => {
    const clip = db.get().clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }

    const hadActive = isEnhanceAudioProcessing(clip.id);
    const cancelled = cancelEnhanceAudioTask(clip.id);
    clip.enhanceAudio = sanitizeEnhanceAudioConfig(
      {
        status: 'cancelled',
        progressStage: 'cancelled',
        progressPct: 0,
        progressMessage: 'Processamento cancelado pelo usuário.',
      },
      clip.enhanceAudio
    );
    clip.updatedAt = new Date().toISOString();
    db.commit();

    res.json({
      cancelled: cancelled || hadActive,
      clip,
      enhanceAudio: clip.enhanceAudio,
    });
  });

  app.post('/api/v1/clips/:id/enhance-audio/restore', (req, res) => {
    const clip = db.get().clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }

    const updated = restoreOriginalAudioForClip(clip);
    clip.updatedAt = new Date().toISOString();
    db.commit();
    res.json({
      clip,
      enhanceAudio: updated,
    });
  });

  app.get('/api/v1/clips/:id/enhance-audio/stream', (req, res) => {
    const clip = db.get().clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const wavPath = resolveExistingEnhancedAudioPath(clip);
    if (!wavPath) {
      res.status(404).json({ error: 'Áudio aprimorado ainda não foi processado para este corte.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    streamVideoWithRange(req, res, wavPath);
  });

  // Auto SFX Library & Clip Endpoints
  app.get('/api/v1/sfx/library', async (req, res) => {
    try {
      const catParam = typeof req.query.category === 'string' ? req.query.category : undefined;
      const categoryFilter = catParam ? sanitizeSfxCategory(catParam) : undefined;
      const items = await listSfxLibrary(categoryFilter);
      res.json({
        items: items.map((item) => ({
          ...item,
          url: `/api/v1/sfx/file/${item.category}/${encodeURIComponent(item.filename)}`,
        })),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Falha ao carregar biblioteca de efeitos.',
      });
    }
  });

  app.get('/api/v1/sfx/file/:category/:filename', async (req, res) => {
    await ensureBuiltinSfxLibrary().catch(() => undefined);
    const absPath = resolveSafeSfxFileByCategoryAndName(
      req.params.category,
      req.params.filename
    );
    if (!absPath) {
      res.status(404).json({ error: 'Efeito sonoro não encontrado.' });
      return;
    }
    streamVideoWithRange(req, res, absPath);
  });

  app.post('/api/v1/sfx/upload', (req, res) => {
    sfxUpload.single('audio')(req, res, async (uploadErr) => {
      if (uploadErr) {
        res.status(400).json({ error: uploadErr.message || 'Erro no upload do efeito sonoro.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Nenhum arquivo WAV ou MP3 enviado.' });
        return;
      }
      try {
        const items = await listSfxLibrary();
        const filename = path.basename(req.file.path);
        const created = items.find((i) => i.filename === filename);
        res.status(201).json({
          item: created
            ? {
                ...created,
                url: `/api/v1/sfx/file/${created.category}/${encodeURIComponent(created.filename)}`,
              }
            : null,
        });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Falha ao catalogar efeito enviado.',
        });
      }
    });
  });

  app.get('/api/v1/clips/:id/auto-sfx/events', (req, res) => {
    const clipId = req.params.id;
    const clip = db.get().clips.find((c) => c.id === clipId);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const unsubscribe = subscribeAutoSfxProgress(clipId, (ev) => {
      res.write(`data: ${JSON.stringify(ev)}\n\n`);
    });

    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 15000);

    req.on('close', () => {
      clearInterval(keepAlive);
      unsubscribe();
    });
  });

  app.post('/api/v1/clips/:id/auto-sfx/generate', async (req, res) => {
    const state = db.get();
    const clip = state.clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const media = state.mediaFiles.find((m) => m.id === clip.mediaId);
    if (!media) {
      res.status(404).json({ error: 'Mídia associada não encontrada.' });
      return;
    }
    const transcript = state.transcripts.find(
      (t) => t.projectId === clip.projectId && t.mediaId === clip.mediaId
    );

    const body = (req.body ?? {}) as {
      autoSfx?: Partial<AutoSfxConfig>;
      reuseAnalysis?: boolean;
      applyImmediately?: boolean;
      seed?: number;
    };

    const clipDur = Math.max(0.5, clip.endTime - clip.startTime);
    const mergedCfg = sanitizeAutoSfxConfig(
      {
        ...(body.autoSfx ?? {}),
        enabled: body.autoSfx?.enabled ?? clip.autoSfx?.enabled ?? true,
        status: 'processing',
        error: undefined,
      },
      clip.autoSfx ?? createDefaultAutoSfxConfig({ enabled: true }),
      clipDur
    );

    const controller = registerAutoSfxTask(clip.id);
    const emit = (stage: Parameters<typeof emitAutoSfxProgress>[0]['stage'], pct: number, msg: string) => {
      emitAutoSfxProgress({
        clipId: clip.id,
        status: stage === 'done' ? 'ready' : stage === 'cancelled' ? 'cancelled' : stage === 'error' ? 'error' : 'processing',
        stage,
        progressPct: pct,
        message: msg,
      });
    };

    try {
      const canReuse =
        Boolean(body.reuseAnalysis) &&
        Boolean(mergedCfg.analysisCache) &&
        Math.abs((mergedCfg.analysisCache?.clipStart ?? -1) - clip.startTime) < 0.05 &&
        Math.abs((mergedCfg.analysisCache?.clipEnd ?? -1) - clip.endTime) < 0.05;

      let analysisCache = canReuse ? mergedCfg.analysisCache! : undefined;
      if (!analysisCache) {
        analysisCache = await analyzeVideoForAutoSfx({
          clip,
          mediaPath: storage.getFilePath(media.relativePath),
          hasAudio: media.hasAudio,
          segments: transcript?.segments ?? [],
          signal: controller.signal,
          onProgress: (stage, pct, message) => emit(stage, pct, message),
        });
      } else {
        emit('selecting', 75, 'Reutilizando análise do vídeo para selecionar novos SFX...');
      }

      if (controller.signal.aborted) {
        throw new AutoSfxCancelledError();
      }

      emit('selecting', 88, 'Sincronizando efeitos sonoros e ajustando intensidade...');
      const library = await listSfxLibrary();
      const generated = selectAutoSfxEvents({
        analysis: analysisCache,
        library,
        clipDuration: clipDur,
        style: mergedCfg.style,
        intensity: mergedCfg.intensity,
        duckDuringSpeech: mergedCfg.duckDuringSpeech,
        seed: Number(body.seed) || 0,
      });

      const applyNow = Boolean(body.applyImmediately);
      clip.autoSfx = {
        ...mergedCfg,
        enabled: applyNow ? generated.length > 0 : mergedCfg.enabled,
        events: applyNow ? generated : mergedCfg.events,
        draftEvents: applyNow ? undefined : generated,
        hasPendingDraft: !applyNow,
        analysisCache,
        previewCacheHash: undefined,
        previewRelativePath: undefined,
        status: 'ready',
        progressStage: 'done',
        progressPct: 100,
        progressMessage: `${generated.length} efeitos sonoros sugeridos.`,
        lastGeneratedAt: new Date().toISOString(),
        error: undefined,
      };
      clip.updatedAt = new Date().toISOString();
      db.commit();

      emit('done', 100, `${generated.length} efeitos sonoros prontos.`);
      res.json({
        clip,
        autoSfx: clip.autoSfx,
        reusedAnalysis: canReuse,
      });
    } catch (err) {
      if (err instanceof AutoSfxCancelledError) {
        clip.autoSfx = {
          ...mergedCfg,
          status: 'cancelled',
          progressStage: 'cancelled',
          progressPct: 0,
          progressMessage: 'Análise de Auto SFX cancelada pelo usuário.',
        };
        clip.updatedAt = new Date().toISOString();
        db.commit();
        emit('cancelled', 0, 'Análise de Auto SFX cancelada.');
        res.json({ cancelled: true, clip, autoSfx: clip.autoSfx });
        return;
      }

      const message = err instanceof Error ? err.message : 'Falha ao gerar Auto SFX.';
      clip.autoSfx = {
        ...mergedCfg,
        status: 'error',
        progressStage: 'error',
        progressPct: 0,
        progressMessage: message,
        error: message,
      };
      clip.updatedAt = new Date().toISOString();
      db.commit();
      emit('error', 0, message);
      res.status(500).json({ error: message, clip, autoSfx: clip.autoSfx });
    } finally {
      finishAutoSfxTask(clip.id, controller);
    }
  });

  app.post('/api/v1/clips/:id/auto-sfx/cancel', (req, res) => {
    const clip = db.get().clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const hadActive = isAutoSfxProcessing(clip.id);
    const cancelled = cancelAutoSfxTask(clip.id);
    if (clip.autoSfx) {
      clip.autoSfx = {
        ...clip.autoSfx,
        status: 'cancelled',
        progressStage: 'cancelled',
        progressPct: 0,
        progressMessage: 'Cancelado pelo usuário.',
      };
      clip.updatedAt = new Date().toISOString();
      db.commit();
    }
    emitAutoSfxProgress({
      clipId: clip.id,
      status: 'cancelled',
      stage: 'cancelled',
      progressPct: 0,
      message: 'Cancelado pelo usuário.',
    });
    res.json({
      cancelled: cancelled || hadActive,
      clip,
      autoSfx: clip.autoSfx ?? createDefaultAutoSfxConfig(),
    });
  });

  app.post('/api/v1/clips/:id/auto-sfx/preview', async (req, res) => {
    const state = db.get();
    const clip = state.clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const media = state.mediaFiles.find((m) => m.id === clip.mediaId);
    if (!media) {
      res.status(404).json({ error: 'Mídia associada não encontrada.' });
      return;
    }

    try {
      const body = (req.body ?? {}) as {
        autoSfx?: Partial<AutoSfxConfig>;
        events?: AutoSfxEvent[];
      };
      const base = clip.autoSfx ?? createDefaultAutoSfxConfig({ enabled: true });
      const merged = body.autoSfx
        ? sanitizeAutoSfxConfig(body.autoSfx, base, Math.max(0.5, clip.endTime - clip.startTime))
        : base;
      const previewEvents = Array.isArray(body.events)
        ? body.events
        : resolveEffectiveAutoSfxEvents(merged, { includeDraft: true });

      const enhancedWav = resolveExistingEnhancedAudioPath(clip) ?? undefined;
      const rendered = await renderAutoSfxMixPreviewAudio({
        clip,
        mediaPath: storage.getFilePath(media.relativePath),
        hasAudio: media.hasAudio,
        events: previewEvents,
        masterVolume: merged.masterVolume,
        enhancedAudioPath: enhancedWav,
      });

      clip.autoSfx = {
        ...merged,
        previewCacheHash: rendered.cacheHash,
        previewRelativePath: rendered.relativePath,
      };
      clip.updatedAt = new Date().toISOString();
      db.commit();

      res.json({
        cacheHash: rendered.cacheHash,
        previewUrl: `/api/v1/clips/${clip.id}/auto-sfx/preview-stream?v=${rendered.cacheHash}`,
        eventCount: previewEvents.length,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Falha ao gerar prévia de Auto SFX.',
      });
    }
  });

  app.get('/api/v1/clips/:id/auto-sfx/preview-stream', (req, res) => {
    const clip = db.get().clips.find((c) => c.id === req.params.id);
    if (!clip || !clip.autoSfx?.previewRelativePath) {
      res.status(404).json({ error: 'Prévia de Auto SFX não gerada.' });
      return;
    }
    if (!storage.fileExists(clip.autoSfx.previewRelativePath)) {
      res.status(404).json({ error: 'Arquivo de prévia de Auto SFX não encontrado.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    streamVideoWithRange(req, res, storage.getFilePath(clip.autoSfx.previewRelativePath));
  });

  app.post('/api/v1/clips/:id/auto-sfx/actions', async (req, res) => {
    const clip = db.get().clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }

    const body = (req.body ?? {}) as {
      action?: AutoSfxActionType;
      eventId?: string;
      eventPatch?: Partial<AutoSfxEvent>;
      manualEvent?: { sfxId: string; startSec: number; volume?: number; durationSec?: number };
    };
    const allowedActions = new Set<AutoSfxActionType>([
      'apply_draft',
      'discard_draft',
      'update_event',
      'delete_event',
      'add_manual_event',
      'remove_all',
      'undo',
      'redo',
    ]);
    if (!body.action || !allowedActions.has(body.action)) {
      res.status(400).json({ error: 'Ação de Auto SFX inválida.' });
      return;
    }

    try {
      const library = await listSfxLibrary();
      const current = clip.autoSfx ?? createDefaultAutoSfxConfig();
      const updated = applyAutoSfxAction({
        config: current,
        action: body.action,
        clipDuration: Math.max(0.5, clip.endTime - clip.startTime),
        library,
        eventId: body.eventId,
        eventPatch: body.eventPatch,
        manualEvent: body.manualEvent,
      });

      clip.autoSfx = updated;
      if (clip.enhancements) {
        clip.enhancements.autoSfx = updated.enabled;
      }
      clip.updatedAt = new Date().toISOString();
      db.commit();
      res.json({ clip, autoSfx: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Falha ao atualizar efeitos sonoros.',
      });
    }
  });

  // Auto Zoom: Intelligent Multimodal AI Zoom API
  app.get('/api/v1/clips/:id/auto-zoom/events', (req, res) => {
    const clipId = req.params.id;
    const clip = db.get().clips.find((c) => c.id === clipId);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const unsubscribe = subscribeAutoZoomProgress(clipId, (ev) => {
      res.write(`data: ${JSON.stringify(ev)}\n\n`);
    });

    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 15000);

    req.on('close', () => {
      clearInterval(keepAlive);
      unsubscribe();
    });
  });

  app.post('/api/v1/clips/:id/auto-zoom/generate', async (req, res) => {
    const state = db.get();
    const clip = state.clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const media = state.mediaFiles.find((m) => m.id === clip.mediaId);
    if (!media) {
      res.status(404).json({ error: 'Mídia associada não encontrada.' });
      return;
    }
    const transcript = state.transcripts.find(
      (t) => t.projectId === clip.projectId && t.mediaId === clip.mediaId
    );

    const body = (req.body ?? {}) as {
      autoZoom?: Partial<AutoZoomConfig>;
      reuseAnalysis?: boolean;
      applyImmediately?: boolean;
      seed?: number;
    };

    const clipDur = Math.max(0.5, clip.endTime - clip.startTime);
    const mergedCfg = sanitizeAutoZoomConfig(
      {
        ...(body.autoZoom ?? {}),
        enabled: body.autoZoom?.enabled ?? clip.autoZoom?.enabled ?? true,
        status: 'processing',
        error: undefined,
      },
      clip.autoZoom ?? createDefaultAutoZoomConfig({ enabled: true }),
      clipDur
    );

    const controller = registerAutoZoomTask(clip.id);
    const emit = (
      stage: Parameters<typeof emitAutoZoomProgress>[0]['stage'],
      pct: number,
      msg: string
    ) => {
      emitAutoZoomProgress({
        clipId: clip.id,
        status:
          stage === 'done'
            ? 'ready'
            : stage === 'cancelled'
              ? 'cancelled'
              : stage === 'error'
                ? 'error'
                : 'processing',
        stage,
        progressPct: pct,
        message: msg,
      });
    };

    try {
      const canReuse =
        Boolean(body.reuseAnalysis) &&
        Boolean(mergedCfg.analysisCache) &&
        Math.abs((mergedCfg.analysisCache?.clipStart ?? -1) - clip.startTime) < 0.05 &&
        Math.abs((mergedCfg.analysisCache?.clipEnd ?? -1) - clip.endTime) < 0.05;

      let analysisCache = canReuse ? mergedCfg.analysisCache! : undefined;
      if (!analysisCache) {
        const analyzed = await analyzeClipForAutoZoom({
          clip,
          mediaPath: storage.getFilePath(media.relativePath),
          srcWidth: media.width,
          srcHeight: media.height,
          hasAudio: media.hasAudio,
          segments: transcript?.segments ?? [],
          signal: controller.signal,
          onProgress: (stage, pct, message) => emit(stage, pct, message),
        });
        analysisCache = analyzed.analysis;
      } else {
        emit('analyzing_moments', 74, 'Reutilizando análise multimodal para recalcular keyframes...');
      }

      if (controller.signal.aborted) {
        throw new AutoZoomCancelledError();
      }

      emit('generating_keyframes', 88, 'Calculando curvas Ease-In-Out e proteção de headroom...');
      const generated = generateAutoZoomKeyframes({
        analysis: analysisCache,
        clipDuration: clipDur,
        aspectRatio: clip.aspectRatio,
        framingMode: clip.framingMode,
        config: mergedCfg,
        seed: Number(body.seed) || 0,
      });

      const applyNow = Boolean(body.applyImmediately);
      clip.autoZoom = {
        ...mergedCfg,
        enabled: applyNow ? generated.length > 0 : mergedCfg.enabled,
        keyframes: applyNow ? generated : mergedCfg.keyframes,
        draftKeyframes: applyNow ? undefined : generated,
        hasPendingDraft: !applyNow,
        analysisCache,
        status: 'ready',
        progressStage: 'done',
        progressPct: 100,
        progressMessage: `${generated.length} zooms inteligentes sugeridos.`,
        lastGeneratedAt: new Date().toISOString(),
        error: undefined,
      };
      if (applyNow && clip.enhancements) {
        clip.enhancements.autoZoom = clip.autoZoom.enabled;
      }
      clip.updatedAt = new Date().toISOString();
      db.commit();

      emit('done', 100, `${generated.length} movimentos de Auto Zoom prontos.`);
      res.json({
        clip,
        autoZoom: clip.autoZoom,
        reusedAnalysis: canReuse,
      });
    } catch (err) {
      if (err instanceof AutoZoomCancelledError) {
        clip.autoZoom = {
          ...mergedCfg,
          status: 'cancelled',
          progressStage: 'cancelled',
          progressPct: 0,
          progressMessage: 'Análise de Auto Zoom cancelada pelo usuário.',
        };
        clip.updatedAt = new Date().toISOString();
        db.commit();
        emit('cancelled', 0, 'Análise de Auto Zoom cancelada.');
        res.json({ cancelled: true, clip, autoZoom: clip.autoZoom });
        return;
      }

      const message = err instanceof Error ? err.message : 'Falha ao gerar Auto Zoom.';
      clip.autoZoom = {
        ...mergedCfg,
        status: 'error',
        progressStage: 'error',
        progressPct: 0,
        progressMessage: message,
        error: message,
      };
      clip.updatedAt = new Date().toISOString();
      db.commit();
      emit('error', 0, message);
      res.status(500).json({ error: message, clip, autoZoom: clip.autoZoom });
    } finally {
      finishAutoZoomTask(clip.id, controller);
    }
  });

  app.post('/api/v1/clips/:id/auto-zoom/cancel', (req, res) => {
    const clip = db.get().clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const hadActive = isAutoZoomProcessing(clip.id);
    const cancelled = cancelAutoZoomTask(clip.id);
    if (clip.autoZoom) {
      clip.autoZoom = {
        ...clip.autoZoom,
        status: 'cancelled',
        progressStage: 'cancelled',
        progressPct: 0,
        progressMessage: 'Cancelado pelo usuário.',
      };
      clip.updatedAt = new Date().toISOString();
      db.commit();
    }
    emitAutoZoomProgress({
      clipId: clip.id,
      status: 'cancelled',
      stage: 'cancelled',
      progressPct: 0,
      message: 'Cancelado pelo usuário.',
    });
    res.json({
      cancelled: cancelled || hadActive,
      clip,
      autoZoom: clip.autoZoom ?? createDefaultAutoZoomConfig(),
    });
  });

  app.post('/api/v1/clips/:id/auto-zoom/actions', (req, res) => {
    const clip = db.get().clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }

    const body = (req.body ?? {}) as {
      action?: AutoZoomActionType;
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
    };

    const allowedActions = new Set<AutoZoomActionType>([
      'apply_draft',
      'discard_draft',
      'update_keyframe',
      'delete_keyframe',
      'add_manual_keyframe',
      'remove_all',
      'undo',
      'redo',
    ]);

    if (!body.action || !allowedActions.has(body.action)) {
      res.status(400).json({ error: 'Ação de Auto Zoom inválida.' });
      return;
    }

    try {
      const current = clip.autoZoom ?? createDefaultAutoZoomConfig();
      const updated = applyAutoZoomAction({
        config: current,
        action: body.action,
        clipDuration: Math.max(0.5, clip.endTime - clip.startTime),
        keyframeId: body.keyframeId,
        keyframePatch: body.keyframePatch,
        manualKeyframe: body.manualKeyframe,
      });

      clip.autoZoom = updated;
      if (clip.enhancements) {
        clip.enhancements.autoZoom = updated.enabled;
      }
      if (clip.talkingEdit) {
        clip.talkingEdit.zoom.enabled = updated.enabled;
      }
      clip.updatedAt = new Date().toISOString();
      db.commit();
      res.json({ clip, autoZoom: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Falha ao atualizar keyframes do Auto Zoom.',
      });
    }
  });

  // Auto Transitions: Intelligent Scene & Cut Transition AI API
  app.get('/api/v1/clips/:id/auto-transitions/events', (req, res) => {
    const clipId = req.params.id;
    const clip = db.get().clips.find((c) => c.id === clipId);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const unsubscribe = subscribeAutoTransitionsProgress(clipId, (ev) => {
      res.write(`data: ${JSON.stringify(ev)}\n\n`);
    });

    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 15000);

    req.on('close', () => {
      clearInterval(keepAlive);
      unsubscribe();
    });
  });

  app.post('/api/v1/clips/:id/auto-transitions/generate', async (req, res) => {
    const state = db.get();
    const clip = state.clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const media = state.mediaFiles.find((m) => m.id === clip.mediaId);
    if (!media) {
      res.status(404).json({ error: 'Mídia associada não encontrada.' });
      return;
    }
    const transcript = state.transcripts.find(
      (t) => t.projectId === clip.projectId && t.mediaId === clip.mediaId
    );

    const body = (req.body ?? {}) as {
      autoTransitions?: Partial<AutoTransitionConfig>;
      reuseAnalysis?: boolean;
      applyImmediately?: boolean;
      randomize?: boolean;
      seed?: number;
    };

    const clipDur = Math.max(0.5, clip.endTime - clip.startTime);
    const mergedCfg = sanitizeAutoTransitionConfig(
      {
        ...(clip.autoTransitions ?? createDefaultAutoTransitionConfig({ enabled: true })),
        ...(body.autoTransitions ?? {}),
        enabled: body.autoTransitions?.enabled ?? clip.autoTransitions?.enabled ?? true,
        status: 'processing',
        error: undefined,
      },
      clipDur
    );

    const controller = registerAutoTransitionsTask(clip.id);
    const emit = (
      stage: Parameters<typeof emitAutoTransitionsProgress>[0]['stage'],
      pct: number,
      msg: string
    ) => {
      emitAutoTransitionsProgress({
        clipId: clip.id,
        status:
          stage === 'completed'
            ? 'ready'
            : stage === 'cancelled'
              ? 'cancelled'
              : stage === 'error'
                ? 'error'
                : 'processing',
        stage,
        progressPct: pct,
        message: msg,
      });
    };

    try {
      const canReuse =
        Boolean(body.reuseAnalysis) &&
        Boolean(mergedCfg.analysisCache) &&
        Math.abs((mergedCfg.analysisCache?.clipStart ?? -1) - clip.startTime) < 0.05 &&
        Math.abs((mergedCfg.analysisCache?.clipEnd ?? -1) - clip.endTime) < 0.05;

      let analysisCache = canReuse ? mergedCfg.analysisCache! : undefined;
      if (!analysisCache) {
        analysisCache = await analyzeClipForAutoTransitions({
          clip,
          mediaPath: storage.getFilePath(media.relativePath),
          transcriptSegments: transcript?.segments ?? [],
          signal: controller.signal,
          onProgress: (ev) => emit(ev.stage, ev.progressPct, ev.message),
        });
      } else {
        emit(
          'selecting_transitions',
          72,
          'Reutilizando mapa de cortes para gerar nova combinação de transições...'
        );
      }

      if (controller.signal.aborted) {
        throw new AutoTransitionsCancelledError();
      }

      emit(
        'selecting_transitions',
        86,
        'Selecionando transições compatíveis e preservando cortes secos...'
      );

      const usedSeed =
        typeof body.seed === 'number' && Number.isFinite(body.seed)
          ? body.seed
          : body.randomize
            ? ((mergedCfg.lastSeed ?? 100) + Date.now()) % 100000
            : undefined;

      const selection = selectAutoTransitions({
        clipId: clip.id,
        durationSec: clipDur,
        analysis: analysisCache,
        config: mergedCfg,
        activeZoomKeyframes: clip.autoZoom?.enabled ? clip.autoZoom.keyframes : undefined,
        seed: usedSeed,
      });

      const applyNow = Boolean(body.applyImmediately);
      clip.autoTransitions = {
        ...mergedCfg,
        enabled: applyNow ? true : mergedCfg.enabled,
        events: applyNow ? selection.events : mergedCfg.events,
        draftEvents: applyNow ? undefined : selection.events,
        hasPendingDraft: !applyNow,
        analysisCache: selection.analysisCache,
        status: 'ready',
        progressStage: 'completed',
        progressPct: 100,
        progressMessage: `${selection.events.length} transições sugeridas (${selection.analysisCache.dryCutsPreservedCount} cortes secos preservados).`,
        lastGeneratedAt: new Date().toISOString(),
        lastSeed: usedSeed ?? mergedCfg.lastSeed,
        error: undefined,
      };
      if (applyNow && clip.enhancements) {
        clip.enhancements.autoTransitions = clip.autoTransitions.enabled;
      }
      clip.updatedAt = new Date().toISOString();
      db.commit();

      emit(
        'completed',
        100,
        `${selection.events.length} transições inteligentes prontas para revisão.`
      );
      res.json({
        clip,
        autoTransitions: clip.autoTransitions,
        reusedAnalysis: canReuse,
      });
    } catch (err) {
      if (err instanceof AutoTransitionsCancelledError) {
        clip.autoTransitions = {
          ...mergedCfg,
          status: 'cancelled',
          progressStage: 'cancelled',
          progressPct: 0,
          progressMessage: 'Análise de Auto Transitions cancelada pelo usuário.',
        };
        clip.updatedAt = new Date().toISOString();
        db.commit();
        emit('cancelled', 0, 'Análise cancelada.');
        res.json({ cancelled: true, clip, autoTransitions: clip.autoTransitions });
        return;
      }

      const message = err instanceof Error ? err.message : 'Falha ao gerar Auto Transitions.';
      clip.autoTransitions = {
        ...mergedCfg,
        status: 'error',
        progressStage: 'error',
        progressPct: 0,
        progressMessage: message,
        error: message,
      };
      clip.updatedAt = new Date().toISOString();
      db.commit();
      emit('error', 0, message);
      res.status(500).json({ error: message, clip, autoTransitions: clip.autoTransitions });
    } finally {
      finishAutoTransitionsTask(clip.id, controller);
    }
  });

  app.post('/api/v1/clips/:id/auto-transitions/cancel', (req, res) => {
    const clip = db.get().clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const hadActive = isAutoTransitionsProcessing(clip.id);
    const cancelled = cancelAutoTransitionsTask(clip.id);
    if (clip.autoTransitions) {
      clip.autoTransitions = {
        ...clip.autoTransitions,
        status: 'cancelled',
        progressStage: 'cancelled',
        progressPct: 0,
        progressMessage: 'Cancelado pelo usuário.',
      };
      clip.updatedAt = new Date().toISOString();
      db.commit();
    }
    emitAutoTransitionsProgress({
      clipId: clip.id,
      status: 'cancelled',
      stage: 'cancelled',
      progressPct: 0,
      message: 'Cancelado pelo usuário.',
    });
    res.json({
      cancelled: cancelled || hadActive,
      clip,
      autoTransitions: clip.autoTransitions ?? createDefaultAutoTransitionConfig(),
    });
  });

  app.post('/api/v1/clips/:id/auto-transitions/actions', (req, res) => {
    const clip = db.get().clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }

    const body = (req.body ?? {}) as AutoTransitionsActionPayload;
    const allowedActions = new Set([
      'apply_draft',
      'discard_draft',
      'update_event',
      'delete_event',
      'add_manual_event',
      'remove_all',
      'undo',
      'redo',
    ]);

    if (!body?.action || !allowedActions.has(body.action)) {
      res.status(400).json({ error: 'Ação de Auto Transitions inválida.' });
      return;
    }

    try {
      const current = clip.autoTransitions ?? createDefaultAutoTransitionConfig();
      const updated = applyAutoTransitionsAction({
        config: current,
        clipId: clip.id,
        clipDurationSec: Math.max(0.5, clip.endTime - clip.startTime),
        payload: body,
      });

      clip.autoTransitions = updated;
      if (clip.enhancements) {
        clip.enhancements.autoTransitions = updated.enabled;
      }
      clip.updatedAt = new Date().toISOString();
      db.commit();
      res.json({ clip, autoTransitions: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Falha ao atualizar transições.',
      });
    }
  });

  app.post('/api/v1/projects/:id/auto-transitions/apply-all', async (req, res) => {
    const state = db.get();
    const project = state.projects.find((p) => p.id === req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Projeto não encontrado.' });
      return;
    }
    const media = state.mediaFiles.find((m) => m.id === project.mediaId);
    const transcript = state.transcripts.find(
      (t) => t.projectId === project.id && (!media || t.mediaId === media.id)
    );
    const body = (req.body ?? {}) as {
      sourceClipId?: string;
      autoTransitions?: Partial<AutoTransitionConfig>;
      regenerate?: boolean;
    };

    const projectClips = state.clips.filter((c) => c.projectId === project.id);
    if (!projectClips.length) {
      res.status(400).json({ error: 'Nenhum clipe compatível neste projeto.' });
      return;
    }

    const sourceClip = body.sourceClipId
      ? projectClips.find((c) => c.id === body.sourceClipId)
      : undefined;
    const baseCfg = sanitizeAutoTransitionConfig({
      ...(sourceClip?.autoTransitions ?? createDefaultAutoTransitionConfig({ enabled: true })),
      ...(body.autoTransitions ?? {}),
      enabled: true,
    });

    const mediaPath = media ? storage.getFilePath(media.relativePath) : undefined;
    let updatedCount = 0;

    for (const target of projectClips) {
      const targetDur = Math.max(0.5, target.endTime - target.startTime);
      if (targetDur < 1.2) continue;

      const mergedTarget = sanitizeAutoTransitionConfig(
        {
          ...baseCfg,
          events:
            target.id === sourceClip?.id
              ? baseCfg.events
              : target.autoTransitions?.events ?? [],
          analysisCache: target.autoTransitions?.analysisCache,
          draftEvents: undefined,
          hasPendingDraft: false,
        },
        targetDur
      );

      if (body.regenerate !== false && target.id !== sourceClip?.id) {
        try {
          const analysis =
            mergedTarget.analysisCache &&
            Math.abs(mergedTarget.analysisCache.clipStart - target.startTime) < 0.05 &&
            Math.abs(mergedTarget.analysisCache.clipEnd - target.endTime) < 0.05
              ? mergedTarget.analysisCache
              : await analyzeClipForAutoTransitions({
                  clip: target,
                  mediaPath,
                  transcriptSegments: transcript?.segments ?? [],
                });

          const selected = selectAutoTransitions({
            clipId: target.id,
            durationSec: targetDur,
            analysis,
            config: mergedTarget,
            activeZoomKeyframes: target.autoZoom?.enabled ? target.autoZoom.keyframes : undefined,
          });
          mergedTarget.events = selected.events;
          mergedTarget.analysisCache = selected.analysisCache;
          mergedTarget.status = 'ready';
          mergedTarget.progressStage = 'completed';
          mergedTarget.progressPct = 100;
          mergedTarget.lastGeneratedAt = new Date().toISOString();
          mergedTarget.progressMessage = `${selected.events.length} transições aplicadas em lote.`;
        } catch {
          // Fall back to keeping config preferences cleanly
        }
      }

      target.autoTransitions = mergedTarget;
      if (target.enhancements) {
        target.enhancements.autoTransitions = mergedTarget.enabled;
      }
      target.updatedAt = new Date().toISOString();
      updatedCount++;
    }

    db.commit();
    res.json({
      updatedCount,
      clips: projectClips,
    });
  });

  // Auto Color Correction API
  app.get('/api/v1/clips/:id/auto-color/events', (req, res) => {
    const clipId = req.params.id;
    const clip = db.get().clips.find((c) => c.id === clipId);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const unsubscribe = subscribeAutoColorProgress(clipId, (ev) => {
      res.write(`data: ${JSON.stringify(ev)}\n\n`);
    });

    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 15000);

    req.on('close', () => {
      clearInterval(keepAlive);
      unsubscribe();
    });
  });

  app.post('/api/v1/clips/:id/auto-color/generate', async (req, res) => {
    const state = db.get();
    const clip = state.clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const media = state.mediaFiles.find((m) => m.id === clip.mediaId);
    if (!media) {
      res.status(404).json({ error: 'Mídia associada não encontrada.' });
      return;
    }

    const body = (req.body ?? {}) as {
      autoColor?: Partial<AutoColorConfig>;
      reuseAnalysis?: boolean;
      applyImmediately?: boolean;
    };

    const clipDur = Math.max(0.5, clip.endTime - clip.startTime);
    const mergedCfg = sanitizeAutoColorConfig(
      {
        ...(clip.autoColor ?? createDefaultAutoColorConfig({ enabled: true })),
        ...(body.autoColor ?? {}),
        enabled: body.autoColor?.enabled ?? clip.autoColor?.enabled ?? true,
        status: 'processing',
        error: undefined,
      },
      clipDur
    );

    const controller = registerAutoColorTask(clip.id);
    const emit = (
      stage: Parameters<typeof emitAutoColorProgress>[0]['stage'],
      pct: number,
      msg: string
    ) => {
      emitAutoColorProgress({
        clipId: clip.id,
        status:
          stage === 'completed'
            ? 'ready'
            : stage === 'cancelled'
              ? 'cancelled'
              : stage === 'error'
                ? 'error'
                : 'processing',
        stage,
        progressPct: pct,
        message: msg,
      });
    };

    try {
      const canReuse =
        Boolean(body.reuseAnalysis) &&
        Boolean(mergedCfg.analysisCache) &&
        Math.abs((mergedCfg.analysisCache?.clipStart ?? -1) - clip.startTime) < 0.05 &&
        Math.abs((mergedCfg.analysisCache?.clipEnd ?? -1) - clip.endTime) < 0.05;

      let analysisCache = canReuse ? mergedCfg.analysisCache! : undefined;
      if (!analysisCache) {
        analysisCache = await analyzeClipForAutoColor({
          clip,
          mediaPath: storage.getFilePath(media.relativePath),
          mode: mergedCfg.mode,
          smartScene: mergedCfg.smartScene,
          signal: controller.signal,
          onProgress: (stage, pct, msg) => emit(stage, pct, msg),
        });
      } else {
        emit('smoothing_scenes', 82, `Aplicando modo ${mergedCfg.mode} sobre análise existente...`);
      }

      if (controller.signal.aborted) {
        throw new AutoColorCancelledError();
      }

      const recomputed = recomputeForModeFromCache(analysisCache, mergedCfg.mode);
      const applyNow = body.applyImmediately !== false;
      clip.autoColor = {
        ...mergedCfg,
        enabled: applyNow ? mergedCfg.mode !== 'reset' : mergedCfg.enabled,
        adjustments: applyNow ? recomputed.adjustments : mergedCfg.adjustments,
        segments: applyNow ? recomputed.segments : mergedCfg.segments,
        draftAdjustments: applyNow ? undefined : recomputed.adjustments,
        draftSegments: applyNow ? undefined : recomputed.segments,
        hasPendingDraft: !applyNow,
        analysisCache: {
          ...analysisCache,
          suggestedAdjustments: recomputed.adjustments,
          suggestedSegments: recomputed.segments,
        },
        status: 'ready',
        progressStage: 'completed',
        progressPct: 100,
        progressMessage: `${analysisCache.frameCount} frames analisados (${mergedCfg.mode}).`,
        lastGeneratedAt: new Date().toISOString(),
        error: undefined,
      };
      if (applyNow && clip.enhancements) {
        clip.enhancements.autoColorCorrection = clip.autoColor.enabled;
      }
      clip.updatedAt = new Date().toISOString();
      db.commit();

      emit('completed', 100, 'Correção de cor inteligente concluída.');
      res.json({
        clip,
        autoColor: clip.autoColor,
        reusedAnalysis: canReuse,
      });
    } catch (err) {
      if (err instanceof AutoColorCancelledError) {
        clip.autoColor = {
          ...mergedCfg,
          status: 'cancelled',
          progressStage: 'cancelled',
          progressPct: 0,
          progressMessage: 'Análise de Auto Color cancelada pelo usuário.',
        };
        clip.updatedAt = new Date().toISOString();
        db.commit();
        emit('cancelled', 0, 'Análise cancelada.');
        res.json({ cancelled: true, clip, autoColor: clip.autoColor });
        return;
      }

      const message = err instanceof Error ? err.message : 'Falha ao analisar cores.';
      clip.autoColor = {
        ...mergedCfg,
        status: 'error',
        progressStage: 'error',
        progressPct: 0,
        progressMessage: message,
        error: message,
      };
      clip.updatedAt = new Date().toISOString();
      db.commit();
      emit('error', 0, message);
      res.status(500).json({ error: message, clip, autoColor: clip.autoColor });
    } finally {
      finishAutoColorTask(clip.id, controller);
    }
  });

  app.post('/api/v1/clips/:id/auto-color/cancel', (req, res) => {
    const clip = db.get().clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const hadActive = isAutoColorProcessing(clip.id);
    const cancelled = cancelAutoColorTask(clip.id);
    if (clip.autoColor) {
      clip.autoColor = {
        ...clip.autoColor,
        status: 'cancelled',
        progressStage: 'cancelled',
        progressPct: 0,
        progressMessage: 'Cancelado pelo usuário.',
      };
      clip.updatedAt = new Date().toISOString();
      db.commit();
    }
    emitAutoColorProgress({
      clipId: clip.id,
      status: 'cancelled',
      stage: 'cancelled',
      progressPct: 0,
      message: 'Cancelado pelo usuário.',
    });
    res.json({
      cancelled: cancelled || hadActive,
      clip,
      autoColor: clip.autoColor ?? createDefaultAutoColorConfig(),
    });
  });

  app.post('/api/v1/clips/:id/auto-color/actions', (req, res) => {
    const clip = db.get().clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }

    const body = (req.body ?? {}) as AutoColorActionPayload;
    const allowedActions = new Set([
      'apply_draft',
      'discard_draft',
      'set_mode',
      'update_global',
      'update_segment',
      'split_segment',
      'delete_segment',
      'reset',
      'undo',
      'redo',
    ]);

    if (!body?.action || !allowedActions.has(body.action)) {
      res.status(400).json({ error: 'Ação de Auto Color inválida.' });
      return;
    }

    try {
      const current = clip.autoColor ?? createDefaultAutoColorConfig();
      const clipDur = Math.max(0.5, clip.endTime - clip.startTime);
      const updated = applyAutoColorAction(current, body, clipDur);
      clip.autoColor = updated;
      if (clip.enhancements) {
        clip.enhancements.autoColorCorrection = updated.enabled;
      }
      clip.updatedAt = new Date().toISOString();
      db.commit();
      res.json({ clip, autoColor: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Falha ao atualizar correção de cor.',
      });
    }
  });

  app.post('/api/v1/projects/:id/auto-color/apply-all', async (req, res) => {
    const state = db.get();
    const project = state.projects.find((p) => p.id === req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Projeto não encontrado.' });
      return;
    }
    const media = state.mediaFiles.find((m) => m.id === project.mediaId);
    const body = (req.body ?? {}) as {
      sourceClipId?: string;
      autoColor?: Partial<AutoColorConfig>;
      regenerate?: boolean;
    };

    const projectClips = state.clips.filter((c) => c.projectId === project.id);
    if (!projectClips.length) {
      res.status(400).json({ error: 'Nenhum clipe compatível neste projeto.' });
      return;
    }

    const sourceClip = body.sourceClipId
      ? projectClips.find((c) => c.id === body.sourceClipId)
      : undefined;
    const baseCfg = sanitizeAutoColorConfig({
      ...(sourceClip?.autoColor ?? createDefaultAutoColorConfig({ enabled: true })),
      ...(body.autoColor ?? {}),
      enabled: true,
    });

    const mediaPath = media ? storage.getFilePath(media.relativePath) : undefined;
    let updatedCount = 0;

    for (const target of projectClips) {
      const targetDur = Math.max(0.5, target.endTime - target.startTime);
      const mergedTarget = sanitizeAutoColorConfig(
        {
          ...baseCfg,
          segments:
            target.id === sourceClip?.id
              ? baseCfg.segments
              : target.autoColor?.segments ?? [],
          analysisCache: target.autoColor?.analysisCache,
          draftAdjustments: undefined,
          draftSegments: undefined,
          hasPendingDraft: false,
        },
        targetDur
      );

      if (body.regenerate !== false && target.id !== sourceClip?.id && mediaPath) {
        try {
          const analysis =
            mergedTarget.analysisCache &&
            Math.abs(mergedTarget.analysisCache.clipStart - target.startTime) < 0.05 &&
            Math.abs(mergedTarget.analysisCache.clipEnd - target.endTime) < 0.05
              ? mergedTarget.analysisCache
              : await analyzeClipForAutoColor({
                  clip: target,
                  mediaPath,
                  mode: mergedTarget.mode,
                  smartScene: mergedTarget.smartScene,
                });
          const recomputed = recomputeForModeFromCache(analysis, mergedTarget.mode);
          mergedTarget.adjustments = recomputed.adjustments;
          mergedTarget.segments = recomputed.segments;
          mergedTarget.analysisCache = analysis;
          mergedTarget.status = 'ready';
          mergedTarget.progressStage = 'completed';
          mergedTarget.progressPct = 100;
          mergedTarget.lastGeneratedAt = new Date().toISOString();
          mergedTarget.progressMessage = `${analysis.frameCount} frames corrigidos em lote.`;
        } catch {
          // Keep copied global adjustments on analysis failure
        }
      }

      target.autoColor = mergedTarget;
      if (target.enhancements) {
        target.enhancements.autoColorCorrection = mergedTarget.enabled;
      }
      target.updatedAt = new Date().toISOString();
      updatedCount++;
    }

    db.commit();
    res.json({
      updatedCount,
      clips: projectClips,
    });
  });

  app.post('/api/v1/clips/:id/ai-emojis/clear', async (req, res) => {
    const state = db.get();
    const clip = state.clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }

    const transcript = state.transcripts.find(
      (t) => t.projectId === clip.projectId && t.mediaId === clip.mediaId
    );
    if (transcript) {
      transcript.segments = transcript.segments.map((seg) =>
        seg.end > clip.startTime && seg.start < clip.endTime
          ? { ...seg, emojis: undefined }
          : seg
      );
      transcript.updatedAt = new Date().toISOString();
      await storage.saveBuffer(
        path.join('transcripts', clip.projectId, 'transcript.json'),
        Buffer.from(JSON.stringify(transcript, null, 2), 'utf-8')
      );
    }

    const baseCfg = sanitizeAiEmojiConfig(
      clip.aiEmojiConfig ?? createDefaultAiEmojiConfig({ enabled: Boolean(clip.enhancements?.aiEmojis) })
    );
    clip.aiEmojiConfig = {
      ...baseCfg,
      stats: {
        totalEmojis: 0,
        analyzedSegments:
          transcript?.segments.filter((s) => s.end > clip.startTime && s.start < clip.endTime)
            .length ?? 0,
        categoriesUsed: [],
      },
    };
    clip.updatedAt = new Date().toISOString();
    db.commit();

    const inRangeSegments = (transcript?.segments ?? []).filter(
      (s) => s.end > clip.startTime && s.start < clip.endTime
    );
    res.json({
      clip,
      transcript: transcript ?? null,
      segments: inRangeSegments,
      aiEmojiConfig: clip.aiEmojiConfig,
    });
  });

  app.post('/api/v1/clips/:id/detect-split-screen', async (req, res) => {
    const state = db.get();
    const clip = state.clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const media = state.mediaFiles.find((m) => m.id === clip.mediaId);
    if (!media) {
      res.status(404).json({ error: 'Vídeo original associado não encontrado.' });
      return;
    }

    try {
      const hasSwappedVideoMain = Boolean(
        clip.mainSource?.kind === 'video' && storage.fileExists(clip.mainSource.relativePath)
      );
      const effectiveMaxDur = hasSwappedVideoMain
        ? (clip.mainSource?.durationSec ?? media.durationSec)
        : media.durationSec;
      const body = (req.body ?? {}) as {
        startTime?: number;
        endTime?: number;
      };
      if (typeof body.startTime === 'number' && Number.isFinite(body.startTime)) {
        clip.startTime = Math.max(0, Math.min(Math.max(0, effectiveMaxDur - 0.5), Number(body.startTime.toFixed(2))));
      }
      if (typeof body.endTime === 'number' && Number.isFinite(body.endTime)) {
        clip.endTime = Math.max(
          clip.startTime + 0.5,
          Math.min(effectiveMaxDur, Number(body.endTime.toFixed(2)))
        );
      }

      const originalPath = hasSwappedVideoMain
        ? storage.getFilePath(clip.mainSource!.relativePath)
        : storage.getFilePath(media.relativePath);
      const detected = await detectSplitScreenTracks(
        originalPath,
        clip.startTime,
        clip.endTime,
        clip.splitScreen
      );

      clip.splitScreen = detected;
      clip.framingMode = 'split_screen';
      clip.aspectRatio = '9:16';
      clip.updatedAt = new Date().toISOString();
      db.commit();
      res.json({ clip });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Falha ao detectar rostos para Tela Dividida.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/v1/clips/:id/suggest-smart-layout', async (req, res) => {
    const state = db.get();
    const clip = state.clips.find((item) => item.id === req.params.id);
    if (!clip) { res.status(404).json({ error: 'Corte não encontrado.' }); return; }
    const media = state.mediaFiles.find((item) => item.id === clip.mediaId);
    if (!media) { res.status(404).json({ error: 'Vídeo original associado não encontrado.' }); return; }
    try {
      const body = (req.body ?? {}) as {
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
      };
      const base = clip.smartLayout ?? createDefaultSmartLayout(clip.endTime - clip.startTime);
      const camera = body.camera ?? base.camera;
      const hasSwappedVideoMain = Boolean(
        clip.mainSource?.kind === 'video' && storage.fileExists(clip.mainSource.relativePath)
      );
      const activeMainPath = hasSwappedVideoMain
        ? storage.getFilePath(clip.mainSource!.relativePath)
        : storage.getFilePath(media.relativePath);
      const transcript = hasSwappedVideoMain
        ? undefined
        : state.transcripts.find((item) => item.projectId === clip.projectId && item.mediaId === media.id);
      const targetAspect = body.targetAspectRatio ?? clip.aspectRatio;
      const clipDur = Math.max(0.5, clip.endTime - clip.startTime);
      const requestedPreset = body.preset ?? base.preset ?? 'auto';
      const commonOptions = {
        hasAudio: hasSwappedVideoMain ? Boolean(clip.mainSource?.hasAudio && !clip.mainSource?.muted) : media.hasAudio,
        srcWidth: hasSwappedVideoMain ? (clip.mainSource?.srcWidth ?? media.width) : media.width,
        srcHeight: hasSwappedVideoMain ? (clip.mainSource?.srcHeight ?? media.height) : media.height,
        respectUserCameraBox: Boolean(body.respectUserCameraBox),
        preset: requestedPreset,
        targetAspectRatio: targetAspect,
        allowedAiLayouts: body.allowedAiLayouts ?? clip.aiLayouts,
        fitCropRatio: body.fitCropRatio ?? clip.fitCropRatio,
        webcamRatio: body.webcamRatio ?? base.webcamRatio ?? 0.4,
        speakerTopRatio:
          body.speakerTopRatio ?? (requestedPreset === 'auto' ? undefined : base.speakerTopRatio),
        transitionDurationSec: body.transitionDurationSec ?? base.transitionDurationSec ?? 0.35,
        minDwellSec: body.minDwellSec ?? base.minDwellSec ?? 2.0,
        hysteresisMargin: body.hysteresisMargin ?? base.hysteresisMargin ?? 0.14,
        primaryFocus: body.primaryFocus ?? base.primaryFocus ?? 'auto',
        manualOverrides: body.manualOverrides ?? base.manualOverrides,
      };

      if (
        body.segmentRange &&
        Number.isFinite(body.segmentRange.start) &&
        Number.isFinite(body.segmentRange.end) &&
        body.segmentRange.end - body.segmentRange.start >= 0.4
      ) {
        const segStart = Math.max(0, Math.min(clipDur - 0.4, body.segmentRange.start));
        const segEnd = Math.max(segStart + 0.4, Math.min(clipDur, body.segmentRange.end));
        const segmentLayout = await suggestSmartLayout(
          activeMainPath,
          clip.startTime + segStart,
          clip.startTime + segEnd,
          transcript?.segments ?? [],
          camera,
          commonOptions
        );

        const shifted = segmentLayout.intervals.map((iv) => ({
          ...iv,
          start: Number((segStart + iv.start).toFixed(2)),
          end: Number(Math.min(segEnd, segStart + iv.end).toFixed(2)),
          locked: false,
        }));

        const spliced: SmartLayoutConfig['intervals'] = [];
        for (const prevIv of base.intervals) {
          if (prevIv.end <= segStart + 0.02) {
            spliced.push(prevIv);
          } else if (prevIv.start < segStart) {
            spliced.push({ ...prevIv, end: Number(segStart.toFixed(2)) });
          }
        }
        spliced.push(...shifted);
        for (const prevIv of base.intervals) {
          if (prevIv.start >= segEnd - 0.02) {
            spliced.push(prevIv);
          } else if (prevIv.end > segEnd) {
            spliced.push({ ...prevIv, start: Number(segEnd.toFixed(2)) });
          }
        }

        clip.smartLayout = {
          ...base,
          ...segmentLayout,
          intervals: spliced.sort((a, b) => a.start - b.start),
        };
      } else {
        const nextLayout = await suggestSmartLayout(
          activeMainPath,
          clip.startTime,
          clip.endTime,
          transcript?.segments ?? [],
          camera,
          commonOptions
        );
        // Preserve manually locked intervals when full clip is re-analyzed unless replaced cleanly
        const lockedIntervals = base.intervals.filter((iv) => iv.locked);
        if (lockedIntervals.length > 0 && lockedIntervals.length < base.intervals.length) {
          const mergedIntervals = [...nextLayout.intervals];
          for (const locked of lockedIntervals) {
            const idx = mergedIntervals.findIndex(
              (m) => m.start < locked.end && m.end > locked.start
            );
            if (idx >= 0) {
              mergedIntervals[idx] = { ...locked };
            }
          }
          nextLayout.intervals = mergedIntervals;
        }
        clip.smartLayout = {
          ...nextLayout,
          ...(base.dynamicAnimation ? { dynamicAnimation: base.dynamicAnimation } : {}),
        };
      }

      clip.framingMode = 'smart_layout';
      clip.aspectRatio = targetAspect;
      clip.renderStatus = 'idle';
      clip.updatedAt = new Date().toISOString();
      db.commit();
      res.json({ clip });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Falha ao sugerir os layouts.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/v1/clips/:id/titles/generate', async (req, res) => {
    const state = db.get();
    const clip = state.clips.find((item) => item.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }

    const media = state.mediaFiles.find((m) => m.id === clip.mediaId) ?? null;
    const project = state.projects.find((p) => p.id === clip.projectId) ?? null;
    const transcript = state.transcripts.find(
      (t) => t.projectId === clip.projectId && t.mediaId === clip.mediaId
    );

    const body = (req.body ?? {}) as {
      mode?: TitleToneMode;
      count?: number;
      currentTitle?: string;
      attemptSeed?: number;
      applyRecommended?: boolean;
    };

    const allowedModes: TitleToneMode[] = ['balanced', 'shorter', 'creative', 'direct'];
    const mode: TitleToneMode =
      body.mode && allowedModes.includes(body.mode) ? body.mode : 'balanced';
    const count =
      typeof body.count === 'number' && Number.isFinite(body.count)
        ? Math.max(5, Math.min(10, Math.round(body.count)))
        : 7;

    const mediaPath =
      media && storage.fileExists(media.relativePath)
        ? storage.getFilePath(media.relativePath)
        : undefined;

    try {
      const titleGenerator = await generateTitlesForClip({
        clip,
        segments: transcript?.segments ?? [],
        media,
        project,
        mediaPath,
        hasAudio: media?.hasAudio,
        mode,
        count,
        attemptSeed:
          typeof body.attemptSeed === 'number' && Number.isFinite(body.attemptSeed)
            ? body.attemptSeed
            : Math.floor(Math.random() * 1000),
        currentTitle: typeof body.currentTitle === 'string' ? body.currentTitle : clip.title,
      });

      clip.titleGenerator = titleGenerator;
      const suggestionTitles = titleGenerator.suggestions.map((s) => s.title);

      if (clip.longVideo) {
        clip.longVideo.titleSuggestions = suggestionTitles;
        if (body.applyRecommended) {
          clip.longVideo.selectedTitleIndex = 0;
        }
      }

      if (body.applyRecommended && suggestionTitles[0]) {
        clip.title = suggestionTitles[0];
        clip.titleGenerator.selectedTitleId = titleGenerator.suggestions[0]?.id;
        clip.titleGenerator.selectedTitle = suggestionTitles[0];
      }

      clip.updatedAt = new Date().toISOString();
      db.commit();
      res.json({ clip, titleGenerator });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Falha ao gerar sugestões de título.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/v1/clips/:id/regenerate-titles', async (req, res) => {
    const state = db.get();
    const clip = state.clips.find((item) => item.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const media = state.mediaFiles.find((m) => m.id === clip.mediaId) ?? null;
    const project = state.projects.find((p) => p.id === clip.projectId) ?? null;
    const transcript = state.transcripts.find(
      (t) => t.projectId === clip.projectId && t.mediaId === clip.mediaId
    );
    const body = (req.body ?? {}) as { mode?: TitleToneMode; count?: number };
    const allowedModes: TitleToneMode[] = ['balanced', 'shorter', 'creative', 'direct'];
    const mode: TitleToneMode =
      body.mode && allowedModes.includes(body.mode) ? body.mode : 'balanced';

    const mediaPath =
      media && storage.fileExists(media.relativePath)
        ? storage.getFilePath(media.relativePath)
        : undefined;

    try {
      const seed = Math.floor(Math.random() * 1000);
      const titleGenerator = await regenerateTitlesForClipData({
        clip,
        segments: transcript?.segments ?? [],
        media,
        project,
        mediaPath,
        mode,
        count: typeof body.count === 'number' ? body.count : 7,
        attemptSeed: seed,
      });

      const suggestions = titleGenerator.suggestions.map((s) => s.title);
      clip.titleGenerator = titleGenerator;
      const excerpt = (transcript?.segments ?? [])
        .filter((s) => s.end > clip.startTime && s.start < clip.endTime)
        .map((s) => s.text.trim())
        .join(' ')
        .trim();

      if (clip.longVideo) {
        clip.longVideo.titleSuggestions = suggestions;
        clip.longVideo.selectedTitleIndex = 0;
      } else {
        clip.longVideo = {
          category: 'interesting',
          viralityScore: clip.score,
          viralityTier:
            clip.score >= 90
              ? 'excelente'
              : clip.score >= 75
                ? 'alto'
                : clip.score >= 60
                  ? 'bom'
                  : 'moderado',
          hookScore: clip.score,
          contentType: 'conversation',
          smartCropMode: clip.smartCropMode ?? 'smart_dynamic',
          titleSuggestions: suggestions,
          selectedTitleIndex: 0,
          summary: excerpt.slice(0, 140) || clip.reason,
          description: excerpt.slice(0, 140) || clip.reason,
          hashtags: ['#shorts', '#reels'],
          keywords: [],
        };
      }
      clip.title = suggestions[0] || clip.title;
      clip.updatedAt = new Date().toISOString();
      db.commit();
      res.json({ clip, titleGenerator });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Falha ao regenerar sugestões de título.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/v1/clips/:id/smart-crop', async (req, res) => {
    const state = db.get();
    const clip = state.clips.find((item) => item.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const media = state.mediaFiles.find((item) => item.id === clip.mediaId);
    if (!media) {
      res.status(404).json({ error: 'Vídeo original associado não encontrado.' });
      return;
    }
    const body = (req.body ?? {}) as { smartCropMode?: SmartCropMode };
    const requestedMode: SmartCropMode = [
      'single_speaker',
      'multiple_speakers',
      'active_speaker',
      'smart_dynamic',
      'manual',
    ].includes(String(body.smartCropMode))
      ? (body.smartCropMode as SmartCropMode)
      : clip.smartCropMode ?? 'smart_dynamic';

    try {
      const transcript = state.transcripts.find(
        (t) => t.projectId === clip.projectId && t.mediaId === media.id
      );
      const clipSegments = (transcript?.segments ?? [])
        .filter((s) => s.end > clip.startTime && s.start < clip.endTime)
        .map((s) => ({
          ...s,
          start: Math.max(0, s.start - clip.startTime),
          end: Math.max(0.1, s.end - clip.startTime),
        }));

      const analysis =
        requestedMode === 'manual'
          ? undefined
          : await analyzeLongVideoContent({
              projectId: clip.projectId,
              mediaId: media.id,
              mediaPath: storage.getFilePath(media.relativePath),
              hasAudio: media.hasAudio,
              startTime: clip.startTime,
              endTime: clip.endTime,
              segments: clipSegments,
            });

      const plan = await resolveSmartCropPlanWithAnalysis({
        mode: requestedMode,
        analysis,
        mediaPath: storage.getFilePath(media.relativePath),
        hasAudio: media.hasAudio,
        srcWidth: media.width,
        srcHeight: media.height,
        clipStart: clip.startTime,
        clipEnd: clip.endTime,
        segments: transcript?.segments ?? [],
        fallbackAspectRatio: clip.aspectRatio,
        manualCropOffsetX: clip.cropOffsetX,
        aiLayouts: clip.aiLayouts,
        fitCropRatio: clip.fitCropRatio,
      });

      clip.smartCropMode = plan.smartCropMode;
      clip.framingMode = plan.framingMode;
      clip.aspectRatio = plan.aspectRatio;
      clip.cropOffsetX = plan.cropOffsetX;
      if (plan.framingMode !== 'manual') {
        clip.manualCrop = undefined;
      }
      if (plan.splitScreen) {
        clip.splitScreen = {
          ...plan.splitScreen,
          ...(clip.splitScreen?.dynamicAnimation
            ? { dynamicAnimation: clip.splitScreen.dynamicAnimation }
            : {}),
        };
      }
      if (plan.smartLayout) {
        clip.smartLayout = {
          ...plan.smartLayout,
          ...(clip.smartLayout?.dynamicAnimation
            ? { dynamicAnimation: clip.smartLayout.dynamicAnimation }
            : {}),
        };
      }
      if (clip.longVideo) clip.longVideo.smartCropMode = plan.smartCropMode;
      clip.updatedAt = new Date().toISOString();
      db.commit();
      res.json({ clip });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Falha ao aplicar Smart Crop.';
      res.status(500).json({ error: message });
    }
  });

  app.delete('/api/v1/clips/:id', (req, res) => {
    const state = db.get();
    const idx = state.clips.findIndex((c) => c.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const [removed] = state.clips.splice(idx, 1);
    if (removed.relativeVideoPath) storage.deleteFile(removed.relativeVideoPath);
    if (removed.relativeSubtitlePath) storage.deleteFile(removed.relativeSubtitlePath);
    if (removed.relativeThumbnailPath) storage.deleteFile(removed.relativeThumbnailPath);
    db.commit();
    res.json({ deleted: true });
  });

  app.post('/api/v1/clips/:id/render', async (req, res) => {
    const state = db.get();
    const clip = state.clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const media = state.mediaFiles.find((m) => m.id === clip.mediaId);
    if (!media) {
      res.status(404).json({ error: 'Vídeo original associado não encontrado.' });
      return;
    }
    const transcript = state.transcripts.find((t) => t.projectId === clip.projectId);

    try {
      const updated = await renderClipAsset(clip, media, transcript);
      res.json({ clip: updated });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao renderizar corte.';
      res.status(500).json({ error: msg });
    }
  });

  app.get('/api/v1/clips/:id/stream', (req, res) => {
    const clip = db.get().clips.find((c) => c.id === req.params.id);
    if (!clip || !clip.relativeVideoPath) {
      res.status(404).json({ error: 'Vídeo renderizado não disponível.' });
      return;
    }
    streamVideoWithRange(req, res, storage.getFilePath(clip.relativeVideoPath));
  });

  // Localization: Language Catalog, Providers, Voice Dubbing, Caption Translation & Multi-Language Versions
  app.get('/api/v1/localization/catalog', async (_req, res) => {
    try {
      const [translationProviders, voiceProviders] = await Promise.all([
        listAvailableTranslationProviders(),
        listAvailableVoiceProviders(),
      ]);
      res.json({
        languages: SUPPORTED_LOCALIZATION_LANGUAGES,
        voiceProfiles: VOICE_DUBBING_PROFILES,
        translationProviders,
        voiceProviders,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Falha ao listar catálogo de idiomas.',
      });
    }
  });

  app.get('/api/v1/clips/:id/voice-dubbing/events', (req, res) => {
    const clipId = req.params.id;
    const clip = db.get().clips.find((c) => c.id === clipId);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const unsubscribe = subscribeVoiceDubbingProgress(clipId, (ev) => {
      res.write(`data: ${JSON.stringify(ev)}\n\n`);
    });
    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 15000);
    req.on('close', () => {
      clearInterval(keepAlive);
      unsubscribe();
    });
  });

  app.post('/api/v1/clips/:id/voice-dubbing/generate', async (req, res) => {
    const state = db.get();
    const clip = state.clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const media = state.mediaFiles.find((m) => m.id === clip.mediaId);
    if (!media) {
      res.status(404).json({ error: 'Mídia associada não encontrada.' });
      return;
    }
    const project = state.projects.find((p) => p.id === clip.projectId);
    const transcript = state.transcripts.find(
      (t) => t.projectId === clip.projectId && t.mediaId === clip.mediaId
    );
    const body = (req.body ?? {}) as {
      voiceDubbing?: Partial<VoiceDubbingConfig>;
      applyImmediately?: boolean;
      forceRegenerate?: boolean;
    };

    const merged = sanitizeVoiceDubbingConfig({
      ...(clip.voiceDubbing ?? createDefaultVoiceDubbingConfig()),
      ...(body.voiceDubbing ?? {}),
      status: 'processing',
      error: undefined,
    });

    if (merged.voiceCloning && !merged.ownerConsentGranted) {
      res.status(400).json({
        error:
          'Autorização explícita obrigatória: confirme que possui consentimento do proprietário da voz antes de usar Voice Cloning.',
      });
      return;
    }

    const controller = registerVoiceDubbingTask(clip.id);
    const emit = (
      stage: Parameters<typeof emitVoiceDubbingProgress>[0]['stage'],
      pct: number,
      msg: string
    ) => {
      emitVoiceDubbingProgress({
        clipId: clip.id,
        status:
          stage === 'done'
            ? 'ready'
            : stage === 'cancelled'
              ? 'cancelled'
              : stage === 'error'
                ? 'error'
                : 'processing',
        stage,
        progressPct: pct,
        message: msg,
      });
    };

    try {
      const result = await generateVoiceDubbingForClip({
        clip,
        media,
        mediaPath: storage.getFilePath(media.relativePath),
        transcript,
        projectLanguage: project?.language || 'pt-BR',
        configOverride: merged,
        applyImmediately: Boolean(body.applyImmediately),
        forceRegenerate: Boolean(body.forceRegenerate),
        signal: controller.signal,
        onProgress: emit,
      });

      if (!transcript && result.transcriptUsed) {
        state.transcripts.push(result.transcriptUsed);
        await storage.saveBuffer(
          path.join('transcripts', clip.projectId, 'transcript.json'),
          Buffer.from(JSON.stringify(result.transcriptUsed, null, 2), 'utf-8')
        );
      }

      clip.voiceDubbing = result.config;
      if (result.config.enabled && clip.enhancements) {
        clip.enhancements.voiceDubbing = true;
        clip.enhancements.voiceDubbingLanguage = result.config.targetLanguage;
      }
      clip.updatedAt = new Date().toISOString();
      db.commit();

      res.json({
        clip,
        voiceDubbing: clip.voiceDubbing,
        previewUrl: clip.voiceDubbing.cacheHash
          ? `/api/v1/clips/${clip.id}/voice-dubbing/preview-stream?v=${clip.voiceDubbing.cacheHash}`
          : undefined,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Falha ao gerar dublagem de voz.';
      if (message === '__TASK_CANCELLED__') {
        clip.voiceDubbing = {
          ...merged,
          status: 'cancelled',
          progressStage: 'cancelled',
          progressPct: 0,
          progressMessage: 'Dublagem cancelada pelo usuário.',
        };
        clip.updatedAt = new Date().toISOString();
        db.commit();
        emit('cancelled', 0, 'Dublagem cancelada pelo usuário.');
        res.json({ cancelled: true, clip, voiceDubbing: clip.voiceDubbing });
        return;
      }
      clip.voiceDubbing = {
        ...merged,
        status: 'error',
        progressStage: 'error',
        progressPct: 0,
        progressMessage: message,
        error: message,
      };
      clip.updatedAt = new Date().toISOString();
      db.commit();
      emit('error', 0, message);
      res.status(500).json({ error: message, clip, voiceDubbing: clip.voiceDubbing });
    } finally {
      finishVoiceDubbingTask(clip.id, controller);
    }
  });

  app.post('/api/v1/clips/:id/voice-dubbing/cancel', (req, res) => {
    const clip = db.get().clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const cancelled = cancelVoiceDubbingTask(clip.id);
    if (clip.voiceDubbing) {
      clip.voiceDubbing = {
        ...clip.voiceDubbing,
        status: 'cancelled',
        progressStage: 'cancelled',
        progressPct: 0,
        progressMessage: 'Cancelado pelo usuário.',
      };
      clip.updatedAt = new Date().toISOString();
      db.commit();
    }
    emitVoiceDubbingProgress({
      clipId: clip.id,
      status: 'cancelled',
      stage: 'cancelled',
      progressPct: 0,
      message: 'Cancelado pelo usuário.',
    });
    res.json({
      cancelled,
      clip,
      voiceDubbing: clip.voiceDubbing ?? createDefaultVoiceDubbingConfig(),
    });
  });

  app.post('/api/v1/clips/:id/voice-dubbing/actions', async (req, res) => {
    const state = db.get();
    const clip = state.clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const media = state.mediaFiles.find((m) => m.id === clip.mediaId);
    if (!media) {
      res.status(404).json({ error: 'Mídia associada não encontrada.' });
      return;
    }
    const body = (req.body ?? {}) as VoiceDubbingActionPayload;
    const allowed = new Set<VoiceDubbingActionPayload['action']>([
      'apply_draft',
      'discard_draft',
      'remove_dubbing',
      'update_segment',
      'update_speaker',
      'grant_consent',
      'update_settings',
      'remix',
      'undo',
      'redo',
    ]);
    if (!body.action || !allowed.has(body.action)) {
      res.status(400).json({ error: 'Ação de dublagem inválida.' });
      return;
    }

    try {
      const current = clip.voiceDubbing ?? createDefaultVoiceDubbingConfig();
      const updated = await applyVoiceDubbingAction({
        clip,
        mediaPath: storage.getFilePath(media.relativePath),
        current,
        payload: body,
      });
      clip.voiceDubbing = updated;
      if (clip.enhancements) {
        clip.enhancements.voiceDubbing = updated.enabled;
        clip.enhancements.voiceDubbingLanguage = updated.targetLanguage;
      }
      clip.updatedAt = new Date().toISOString();
      db.commit();
      res.json({
        clip,
        voiceDubbing: updated,
        previewUrl: updated.cacheHash
          ? `/api/v1/clips/${clip.id}/voice-dubbing/preview-stream?v=${updated.cacheHash}`
          : undefined,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Falha ao atualizar dublagem.',
      });
    }
  });

  app.post('/api/v1/clips/:id/voice-dubbing/regenerate-segment', async (req, res) => {
    const state = db.get();
    const clip = state.clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const media = state.mediaFiles.find((m) => m.id === clip.mediaId);
    if (!media) {
      res.status(404).json({ error: 'Mídia associada não encontrada.' });
      return;
    }
    const body = (req.body ?? {}) as {
      segmentId?: string;
      customTranslatedText?: string;
      retranslate?: boolean;
    };
    if (!body.segmentId) {
      res.status(400).json({ error: 'Informe o segmentId para regenerar.' });
      return;
    }

    try {
      const current = clip.voiceDubbing ?? createDefaultVoiceDubbingConfig();
      const updated = await regenerateSingleDubbedSegment({
        clip,
        mediaPath: storage.getFilePath(media.relativePath),
        config: current,
        segmentId: body.segmentId,
        customTranslatedText: body.customTranslatedText,
        retranslate: body.retranslate ?? !body.customTranslatedText,
      });
      clip.voiceDubbing = updated;
      clip.updatedAt = new Date().toISOString();
      db.commit();
      res.json({
        clip,
        voiceDubbing: updated,
        previewUrl: updated.cacheHash
          ? `/api/v1/clips/${clip.id}/voice-dubbing/preview-stream?v=${updated.cacheHash}`
          : undefined,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Falha ao regenerar fala dublada.',
      });
    }
  });

  app.get('/api/v1/clips/:id/voice-dubbing/preview-stream', (req, res) => {
    const clip = db.get().clips.find((c) => c.id === req.params.id);
    const rel = clip?.voiceDubbing?.previewAudioRelPath;
    if (!clip || !rel || !storage.fileExists(rel)) {
      res.status(404).json({ error: 'Prévia de áudio dublado não encontrada.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    streamVideoWithRange(req, res, storage.getFilePath(rel));
  });

  app.get('/api/v1/clips/:id/voice-dubbing/original-stream', async (req, res) => {
    const state = db.get();
    const clip = state.clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const media = state.mediaFiles.find((m) => m.id === clip.mediaId);
    if (!media || !media.hasAudio) {
      res.status(404).json({ error: 'Áudio original indisponível.' });
      return;
    }
    try {
      storage.ensureProjectDirs(clip.projectId);
      const origRel = path.join('dubbing_cache', clip.projectId, `${clip.id}-orig.wav`);
      const origAbs = storage.getFilePath(origRel);
      if (!fs.existsSync(origAbs)) {
        await extractClipOriginalAudioWav({
          mediaPath: storage.getFilePath(media.relativePath),
          outWavPath: origAbs,
          startTime: clip.startTime,
          durationSec: Math.max(0.5, clip.endTime - clip.startTime),
        });
      }
      res.setHeader('Cache-Control', 'no-store');
      streamVideoWithRange(req, res, origAbs);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Falha ao extrair áudio original.',
      });
    }
  });

  // Caption Translation routes
  app.get('/api/v1/clips/:id/caption-translation/events', (req, res) => {
    const clipId = req.params.id;
    const clip = db.get().clips.find((c) => c.id === clipId);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const unsubscribe = subscribeCaptionTranslationProgress(clipId, (ev) => {
      res.write(`data: ${JSON.stringify(ev)}\n\n`);
    });
    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 15000);
    req.on('close', () => {
      clearInterval(keepAlive);
      unsubscribe();
    });
  });

  app.post('/api/v1/clips/:id/caption-translation/generate', async (req, res) => {
    const state = db.get();
    const clip = state.clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const media = state.mediaFiles.find((m) => m.id === clip.mediaId);
    if (!media) {
      res.status(404).json({ error: 'Mídia associada não encontrada.' });
      return;
    }
    const project = state.projects.find((p) => p.id === clip.projectId);
    const transcript = state.transcripts.find(
      (t) => t.projectId === clip.projectId && t.mediaId === clip.mediaId
    );
    const body = (req.body ?? {}) as {
      captionTranslation?: Partial<CaptionTranslationConfig>;
      applyImmediately?: boolean;
    };

    const merged = sanitizeCaptionTranslationConfig({
      ...(clip.captionTranslation ?? createDefaultCaptionTranslationConfig()),
      ...(body.captionTranslation ?? {}),
      status: 'processing',
      error: undefined,
    });

    const controller = registerCaptionTranslationTask(clip.id);
    const emit = (
      stage: Parameters<typeof emitCaptionTranslationProgress>[0]['stage'],
      pct: number,
      msg: string
    ) => {
      emitCaptionTranslationProgress({
        clipId: clip.id,
        status:
          stage === 'done'
            ? 'ready'
            : stage === 'cancelled'
              ? 'cancelled'
              : stage === 'error'
                ? 'error'
                : 'processing',
        stage,
        progressPct: pct,
        message: msg,
      });
    };

    try {
      const result = await generateCaptionTranslationForClip({
        clip,
        media,
        mediaPath: storage.getFilePath(media.relativePath),
        transcript,
        projectLanguage: project?.language || 'pt-BR',
        configOverride: merged,
        applyImmediately: Boolean(body.applyImmediately),
        signal: controller.signal,
        onProgress: emit,
      });

      if (!transcript && result.transcriptUsed) {
        state.transcripts.push(result.transcriptUsed);
        await storage.saveBuffer(
          path.join('transcripts', clip.projectId, 'transcript.json'),
          Buffer.from(JSON.stringify(result.transcriptUsed, null, 2), 'utf-8')
        );
      }

      clip.captionTranslation = result.config;
      if (result.config.enabled && clip.enhancements) {
        clip.enhancements.captionTranslation = true;
        clip.enhancements.captionTranslationLanguage = result.config.targetLanguage;
      }
      clip.updatedAt = new Date().toISOString();
      db.commit();

      res.json({
        clip,
        captionTranslation: clip.captionTranslation,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Falha ao traduzir legendas.';
      if (message === '__TASK_CANCELLED__') {
        clip.captionTranslation = {
          ...merged,
          status: 'cancelled',
          progressStage: 'cancelled',
          progressPct: 0,
          progressMessage: 'Tradução cancelada pelo usuário.',
        };
        clip.updatedAt = new Date().toISOString();
        db.commit();
        emit('cancelled', 0, 'Tradução cancelada pelo usuário.');
        res.json({ cancelled: true, clip, captionTranslation: clip.captionTranslation });
        return;
      }
      clip.captionTranslation = {
        ...merged,
        status: 'error',
        progressStage: 'error',
        progressPct: 0,
        progressMessage: message,
        error: message,
      };
      clip.updatedAt = new Date().toISOString();
      db.commit();
      emit('error', 0, message);
      res.status(500).json({ error: message, clip, captionTranslation: clip.captionTranslation });
    } finally {
      finishCaptionTranslationTask(clip.id, controller);
    }
  });

  app.post('/api/v1/clips/:id/caption-translation/cancel', (req, res) => {
    const clip = db.get().clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const cancelled = cancelCaptionTranslationTask(clip.id);
    if (clip.captionTranslation) {
      clip.captionTranslation = {
        ...clip.captionTranslation,
        status: 'cancelled',
        progressStage: 'cancelled',
        progressPct: 0,
        progressMessage: 'Cancelado pelo usuário.',
      };
      clip.updatedAt = new Date().toISOString();
      db.commit();
    }
    emitCaptionTranslationProgress({
      clipId: clip.id,
      status: 'cancelled',
      stage: 'cancelled',
      progressPct: 0,
      message: 'Cancelado pelo usuário.',
    });
    res.json({
      cancelled,
      clip,
      captionTranslation: clip.captionTranslation ?? createDefaultCaptionTranslationConfig(),
    });
  });

  app.post('/api/v1/clips/:id/caption-translation/actions', (req, res) => {
    const clip = db.get().clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const body = (req.body ?? {}) as CaptionTranslationActionPayload;
    const allowed = new Set<CaptionTranslationActionPayload['action']>([
      'apply_draft',
      'discard_draft',
      'restore_original',
      'update_segment',
      'update_settings',
      'undo',
      'redo',
    ]);
    if (!body.action || !allowed.has(body.action)) {
      res.status(400).json({ error: 'Ação de tradução de legendas inválida.' });
      return;
    }

    try {
      const current = clip.captionTranslation ?? createDefaultCaptionTranslationConfig();
      const updated = applyCaptionTranslationAction(current, body);
      clip.captionTranslation = updated;
      if (clip.enhancements) {
        clip.enhancements.captionTranslation = updated.enabled;
        clip.enhancements.captionTranslationLanguage = updated.targetLanguage;
      }
      clip.updatedAt = new Date().toISOString();
      db.commit();
      res.json({ clip, captionTranslation: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Falha ao atualizar legendas traduzidas.',
      });
    }
  });

  app.post('/api/v1/clips/:id/caption-translation/regenerate-segment', async (req, res) => {
    const clip = db.get().clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const body = (req.body ?? {}) as { segmentId?: string };
    if (!body.segmentId) {
      res.status(400).json({ error: 'Informe o segmentId da legenda.' });
      return;
    }

    try {
      const current = clip.captionTranslation ?? createDefaultCaptionTranslationConfig();
      const updated = await regenerateSingleCaptionSegment({
        config: current,
        segmentId: body.segmentId,
      });
      clip.captionTranslation = updated;
      clip.updatedAt = new Date().toISOString();
      db.commit();
      res.json({ clip, captionTranslation: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Falha ao regenerar linha traduzida.',
      });
    }
  });

  app.get('/api/v1/clips/:id/subtitles/export', (req, res) => {
    try {
      const state = db.get();
      const clip = state.clips.find((c) => c.id === req.params.id);
      if (!clip) {
        res.status(404).json({ error: 'Corte não encontrado.' });
        return;
      }
      const transcript = state.transcripts.find((t) => t.projectId === clip.projectId);
      const format = req.query.format === 'vtt' ? 'vtt' : 'srt';
      const rawSource = String(req.query.source || 'auto');
      const source: 'auto' | 'translated' | 'original' | 'bilingual' =
        rawSource === 'translated' || rawSource === 'original' || rawSource === 'bilingual'
          ? rawSource
          : 'auto';
      const language =
        typeof req.query.language === 'string' && req.query.language.trim()
          ? req.query.language.trim()
          : undefined;

      const baseSegments = transcript?.segments ?? [];
      const content =
        format === 'vtt'
          ? formatSubtitlesVtt({ clip, baseSegments, source, language })
          : formatSubtitlesSrt({ clip, baseSegments, source, language });

      const strippedContent =
        format === 'vtt' ? content.replace(/^WEBVTT\s*/i, '').trim() : content.trim();
      if (!strippedContent) {
        res.status(400).json({
          error: 'Este corte ainda não possui legendas transcritas para exportar.',
        });
        return;
      }

      const slug =
        clip.title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || clip.id;
      const rawLangTag =
        language ||
        (source === 'original'
          ? clip.captionTranslation?.detectedLanguage || 'original'
          : clip.captionTranslation?.targetLanguage || 'captions');
      const safeLangTag = rawLangTag.replace(/[^a-zA-Z0-9._-]/g, '_') || 'captions';
      const safeFilename = `${slug}-${source}-${safeLangTag}.${format}`.replace(
        /[^a-zA-Z0-9._-]/g,
        '_'
      );

      res.setHeader(
        'Content-Type',
        format === 'vtt' ? 'text/vtt; charset=utf-8' : 'application/x-subrip; charset=utf-8'
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${safeFilename}"`
      );
      res.send(content);
    } catch (err) {
      console.error('Erro em /subtitles/export:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Falha ao exportar legendas.',
      });
    }
  });

  // Multi-Language Clip Versions (Mode 4)
  app.post('/api/v1/clips/:id/localized-versions/save', (req, res) => {
    const clip = db.get().clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const body = (req.body ?? {}) as { language?: string };
    const lang = normalizeLanguageCode(
      body.language ||
        clip.voiceDubbing?.targetLanguage ||
        clip.captionTranslation?.targetLanguage ||
        'en-US',
      'en-US'
    );

    const version: ClipLocalizedVersion = {
      language: lang,
      updatedAt: new Date().toISOString(),
      voiceDubbing: clip.voiceDubbing
        ? {
            ...clip.voiceDubbing,
            undoStack: [],
            redoStack: [],
          }
        : undefined,
      captionTranslation: clip.captionTranslation
        ? {
            ...clip.captionTranslation,
            undoStack: [],
            redoStack: [],
          }
        : undefined,
      renderedVideoRelPath: clip.relativeVideoPath,
    };

    clip.localizedVersions = {
      ...(clip.localizedVersions ?? {}),
      [lang]: version,
    };
    clip.activeLocalizedLanguage = lang;
    clip.updatedAt = new Date().toISOString();
    db.commit();
    res.json({ clip, version });
  });

  app.post('/api/v1/clips/:id/localized-versions/activate', (req, res) => {
    const clip = db.get().clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const body = (req.body ?? {}) as { language?: string };
    const lang = body.language ? String(body.language).trim() : '';

    if (!lang || lang === 'original') {
      if (clip.voiceDubbing) {
        clip.voiceDubbing = { ...clip.voiceDubbing, enabled: false };
      }
      if (clip.captionTranslation) {
        clip.captionTranslation = { ...clip.captionTranslation, enabled: false };
      }
      clip.activeLocalizedLanguage = undefined;
      clip.updatedAt = new Date().toISOString();
      db.commit();
      res.json({ clip });
      return;
    }

    const normalized = normalizeLanguageCode(lang, lang);
    const saved = clip.localizedVersions?.[normalized];
    if (!saved) {
      res.status(404).json({ error: `Versão para o idioma ${normalized} não encontrada.` });
      return;
    }

    if (saved.voiceDubbing) {
      clip.voiceDubbing = sanitizeVoiceDubbingConfig(saved.voiceDubbing);
    }
    if (saved.captionTranslation) {
      clip.captionTranslation = sanitizeCaptionTranslationConfig(saved.captionTranslation);
    }
    if (saved.renderedVideoRelPath && storage.fileExists(saved.renderedVideoRelPath)) {
      clip.relativeVideoPath = saved.renderedVideoRelPath;
    }
    clip.activeLocalizedLanguage = normalized;
    clip.updatedAt = new Date().toISOString();
    db.commit();
    res.json({ clip });
  });

  app.delete('/api/v1/clips/:id/localized-versions/:language', (req, res) => {
    const clip = db.get().clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }
    const lang = normalizeLanguageCode(req.params.language, req.params.language);
    if (clip.localizedVersions && clip.localizedVersions[lang]) {
      const nextVersions = { ...clip.localizedVersions };
      delete nextVersions[lang];
      clip.localizedVersions = nextVersions;
      if (clip.activeLocalizedLanguage === lang) {
        clip.activeLocalizedLanguage = undefined;
      }
      clip.updatedAt = new Date().toISOString();
      db.commit();
    }
    res.json({ clip });
  });

  type ExportPrepTaskState = {
    status: 'pending' | 'ready' | 'error' | 'cancelled';
    message?: string;
    progressPct?: number;
    error?: string;
    updatedAt: number;
  };
  const exportPrepTasks = new Map<string, ExportPrepTaskState>();
  const activeExportPromises = new Map<string, Promise<void>>();
  const exportPrepAbortControllers = new Map<string, AbortController>();
  const exportPrepListeners = new Map<string, Set<(task: ExportPrepTaskState) => void>>();

  function setExportPrepTask(taskKey: string, task: ExportPrepTaskState): void {
    exportPrepTasks.set(taskKey, task);
    const listeners = exportPrepListeners.get(taskKey);
    if (listeners) {
      for (const listener of listeners) {
        try {
          listener(task);
        } catch {
          // Ignore listener write errors
        }
      }
      if (task.status !== 'pending') {
        exportPrepListeners.delete(taskKey);
      }
    }
  }

  function parseClipExportOptionsFromPayload(raw: Record<string, unknown>): ClipExportOptions {
    return {
      resolution:
        raw.resolution === '720p' || raw.resolution === '1080p' || raw.resolution === '4k'
          ? (raw.resolution as TalkingExportResolution)
          : undefined,
      fps:
        raw.fps === 'original' || raw.fps === '24' || raw.fps === '30' || raw.fps === '60'
          ? (raw.fps as ClipExportFrameRate)
          : undefined,
      format:
        raw.format === 'mp4' || raw.format === 'mov' || raw.format === 'webm'
          ? (raw.format as ClipExportFormat)
          : undefined,
      codec:
        raw.codec === 'h264' || raw.codec === 'h265' || raw.codec === 'vp9'
          ? (raw.codec as ClipExportCodec)
          : undefined,
      quality:
        raw.quality === 'high' || raw.quality === 'balanced' || raw.quality === 'compact'
          ? (raw.quality as ClipExportQuality)
          : undefined,
    };
  }

  function buildSafeExportFilename(
    rawName: string | undefined,
    fallbackTitle: string,
    clipId: string,
    ext: ClipExportFormat,
    suffixParts: string[] = []
  ): string {
    const cleanedBase = (rawName || fallbackTitle || clipId)
      .replace(/\.(mp4|mov|webm|mkv)$/i, '')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80);
    const base = cleanedBase || clipId;
    const suffix = !rawName && suffixParts.length > 0 ? `-${suffixParts.join('-')}` : '';
    return `${base}${suffix}.${ext}`;
  }

  function isClipRenderStale(clip: Clip): boolean {
    if (clip.renderStatus !== 'ready' || !clip.relativeVideoPath || !storage.fileExists(clip.relativeVideoPath)) {
      return true;
    }
    if (!clip.renderedAt) return true;
    const updatedMs = Date.parse(clip.updatedAt || '');
    const renderedMs = Date.parse(clip.renderedAt || '');
    if (!Number.isFinite(renderedMs)) return true;
    return Number.isFinite(updatedMs) && updatedMs - renderedMs > 250;
  }

  app.post('/api/v1/clips/:id/export/prepare', (req, res) => {
    try {
      const state = db.get();
      const clip = state.clips.find((c) => c.id === req.params.id);
      if (!clip) {
        res.status(404).json({ error: 'Corte não encontrado.' });
        return;
      }
      const media = state.mediaFiles.find((m) => m.id === clip.mediaId);
      if (!media) {
        res.status(404).json({ error: 'Mídia associada não encontrada.' });
        return;
      }
      const transcript = state.transcripts.find((t) => t.projectId === clip.projectId);

      const body = (req.body ?? {}) as Record<string, unknown> & {
        subtitleSource?: string;
        audioMode?: string;
        language?: string;
        forceRender?: boolean;
      };
      const forceRender = Boolean(body.forceRender);
      const rawSubSource = typeof body.subtitleSource === 'string' ? body.subtitleSource : '';
      const rawAudioMode = typeof body.audioMode === 'string' ? body.audioMode : '';
      const rawLang = typeof body.language === 'string' ? body.language.trim() : '';
      const exportOpts = normalizeClipExportOptions(
        parseClipExportOptionsFromPayload(body),
        clip
      );
      const isCustomFormat = !isDefaultMasterExport(exportOpts, clip);
      const stale = isClipRenderStale(clip);

      const wantsBaseOriginalOnly =
        !rawLang &&
        (!rawSubSource || rawSubSource === 'original' || rawSubSource === 'auto') &&
        (!rawAudioMode || rawAudioMode === 'original' || rawAudioMode === 'auto');

      const baseRenderMatchesOriginal =
        !clip.voiceDubbing?.enabled &&
        !clip.captionTranslation?.enabled &&
        !clip.activeLocalizedLanguage;

      if (
        !forceRender &&
        !stale &&
        !isCustomFormat &&
        ((!rawSubSource && !rawAudioMode && !rawLang) ||
          (wantsBaseOriginalOnly && baseRenderMatchesOriginal))
      ) {
        res.json({ status: 'ready', message: 'Vídeo pronto para exportação.', progressPct: 100 });
        return;
      }

      const subtitleSource: 'auto' | 'original' | 'translated' | 'bilingual' =
        rawSubSource === 'original' || rawSubSource === 'translated' || rawSubSource === 'bilingual'
          ? rawSubSource
          : 'auto';
      const audioMode: 'auto' | 'original' | 'dubbed' =
        rawAudioMode === 'original' || rawAudioMode === 'dubbed' ? rawAudioMode : 'auto';
      const needsVariant = Boolean(rawSubSource || rawAudioMode || rawLang);
      const optSig = `${exportOpts.resolution}-${exportOpts.fps}-${exportOpts.format}-${exportOpts.codec}-${exportOpts.quality}`;
      const taskKey = needsVariant
        ? `${clip.id}:${subtitleSource}:${audioMode}:${rawLang || 'active'}:${optSig}`
        : `${clip.id}:base:${optSig}`;

      if (needsVariant && !forceRender && !stale && !isCustomFormat) {
        const safeLang = (rawLang || 'active').replace(/[^a-zA-Z0-9_-]/g, '');
        const variantRelPath = path.join(
          'clips',
          clip.projectId,
          `${clip.id}-${subtitleSource}-${audioMode}-${safeLang}.mp4`
        );
        const variantAbsPath = storage.getFilePath(variantRelPath);
        if (fs.existsSync(variantAbsPath)) {
          try {
            const st = fs.statSync(variantAbsPath);
            const clipUpdatedMs = Date.parse(clip.updatedAt || clip.renderedAt || '');
            if (
              st.size > 1024 &&
              (!Number.isFinite(clipUpdatedMs) || st.mtimeMs >= clipUpdatedMs)
            ) {
              res.json({ status: 'ready', taskKey, message: 'Vídeo pronto para exportação.', progressPct: 100 });
              return;
            }
          } catch {
            // proceed to render
          }
        }
      }

      const existing = exportPrepTasks.get(taskKey);
      if (
        existing &&
        existing.status === 'pending' &&
        (activeExportPromises.has(taskKey) || Date.now() - existing.updatedAt < 10 * 60 * 1000)
      ) {
        res.status(202).json({
          status: 'pending',
          taskKey,
          message: existing.message ?? 'Renderizando vídeo...',
          progressPct: existing.progressPct ?? 20,
          updatedAt: existing.updatedAt,
        });
        return;
      }

      const abortController = new AbortController();
      exportPrepAbortControllers.set(taskKey, abortController);

      const initialNow = Date.now();
      setExportPrepTask(taskKey, {
        status: 'pending',
        message: 'Renderizando vídeo com suas edições...',
        progressPct: 18,
        updatedAt: initialNow,
      });

      let lastPct = 18;
      let lastMsg = 'Renderizando vídeo com suas edições...';
      let lastEmitAt = initialNow;

      const emitMasterProgress = (rawPct: number, msg?: string) => {
        if (abortController.signal.aborted) return;
        const clamped = Math.max(0, Math.min(100, rawPct));
        const mapped = isCustomFormat
          ? Math.round(18 + (clamped / 100) * (72 - 18))
          : Math.round(18 + (clamped / 100) * (98 - 18));
        const pct = Math.max(lastPct, mapped);
        const nextMsg = msg || lastMsg;
        const now = Date.now();
        if (pct - lastPct < 2 && nextMsg === lastMsg && now - lastEmitAt < 1200) {
          return;
        }
        lastPct = pct;
        lastMsg = nextMsg;
        lastEmitAt = now;
        setExportPrepTask(taskKey, {
          status: 'pending',
          message: nextMsg,
          progressPct: pct,
          updatedAt: now,
        });
      };

      let jobPromise!: Promise<void>;
      jobPromise = (async () => {
        try {
          let masterAbsPath = '';
          if (needsVariant && !(wantsBaseOriginalOnly && baseRenderMatchesOriginal)) {
            masterAbsPath = await renderLocalizedClipVariant({
              clip,
              media,
              transcript,
              subtitleSource,
              audioMode,
              language: rawLang || undefined,
              signal: abortController.signal,
              onProgress: emitMasterProgress,
            });
          } else {
            const renderedClip =
              forceRender || stale
                ? await renderClipAsset(clip, media, transcript, {
                    signal: abortController.signal,
                    onProgress: emitMasterProgress,
                  })
                : clip;
            if (!renderedClip.relativeVideoPath || !storage.fileExists(renderedClip.relativeVideoPath)) {
              const rerendered = await renderClipAsset(clip, media, transcript, {
                signal: abortController.signal,
                onProgress: emitMasterProgress,
              });
              masterAbsPath = rerendered.relativeVideoPath
                ? storage.getFilePath(rerendered.relativeVideoPath)
                : '';
            } else {
              masterAbsPath = storage.getFilePath(renderedClip.relativeVideoPath);
            }
          }

          if (abortController.signal.aborted) {
            throw new ExportCancelledError();
          }

          if (!masterAbsPath || !fs.existsSync(masterAbsPath)) {
            throw new Error('Arquivo renderizado não encontrado após processamento.');
          }

          if (isCustomFormat) {
            const transMsg = `Convertendo para ${exportOpts.resolution.toUpperCase()} · ${exportOpts.format.toUpperCase()}${exportOpts.fps !== 'original' ? ` · ${exportOpts.fps}fps` : ''}...`;
            lastPct = Math.max(lastPct, 72);
            lastMsg = transMsg;
            lastEmitAt = Date.now();
            setExportPrepTask(taskKey, {
              status: 'pending',
              message: transMsg,
              progressPct: lastPct,
              updatedAt: lastEmitAt,
            });
            await exportRenderedVideoVariant({
              clip,
              sourceAbsPath: masterAbsPath,
              options: exportOpts,
              signal: abortController.signal,
              onProgress: (rawPct, msg) => {
                if (abortController.signal.aborted) return;
                const pct = Math.max(lastPct, Math.min(98, Math.round(rawPct)));
                const nextMsg = msg || transMsg;
                const now = Date.now();
                if (pct - lastPct < 2 && nextMsg === lastMsg && now - lastEmitAt < 1200) {
                  return;
                }
                lastPct = pct;
                lastMsg = nextMsg;
                lastEmitAt = now;
                setExportPrepTask(taskKey, {
                  status: 'pending',
                  message: nextMsg,
                  progressPct: pct,
                  updatedAt: now,
                });
              },
            });
          }

          if (abortController.signal.aborted) {
            throw new ExportCancelledError();
          }

          setExportPrepTask(taskKey, {
            status: 'ready',
            message: 'Arquivo pronto! Iniciando download...',
            progressPct: 100,
            updatedAt: Date.now(),
          });
        } catch (err) {
          if (abortController.signal.aborted || isExportCancelledError(err)) {
            const currentTask = exportPrepTasks.get(taskKey);
            if (!currentTask || currentTask.status !== 'cancelled') {
              setExportPrepTask(taskKey, {
                status: 'cancelled',
                message: 'Exportação cancelada pelo usuário.',
                updatedAt: Date.now(),
              });
            }
          } else {
            setExportPrepTask(taskKey, {
              status: 'error',
              error: err instanceof Error ? err.message : 'Falha ao preparar vídeo para exportação.',
              updatedAt: Date.now(),
            });
          }
        } finally {
          if (activeExportPromises.get(taskKey) === jobPromise) {
            activeExportPromises.delete(taskKey);
          }
          if (exportPrepAbortControllers.get(taskKey) === abortController) {
            exportPrepAbortControllers.delete(taskKey);
          }
        }
      })();
      activeExportPromises.set(taskKey, jobPromise);

      res.status(202).json({
        status: 'pending',
        taskKey,
        message: 'Renderizando vídeo com suas edições...',
        progressPct: 18,
        updatedAt: initialNow,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Falha ao preparar exportação.',
      });
    }
  });

  app.post('/api/v1/clips/:id/export/cancel', (req, res) => {
    const clip = db.get().clips.find((c) => c.id === req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Corte não encontrado.' });
      return;
    }

    const body = (req.body ?? {}) as { taskKey?: unknown };
    const requestedTaskKey =
      typeof body.taskKey === 'string' ? body.taskKey.trim() : '';

    if (requestedTaskKey && !requestedTaskKey.startsWith(`${clip.id}:`)) {
      res.status(400).json({ error: 'Chave de exportação inválida para este corte.' });
      return;
    }

    const targetKeys = new Set<string>();
    if (requestedTaskKey) {
      targetKeys.add(requestedTaskKey);
    } else {
      const prefix = `${clip.id}:`;
      for (const key of exportPrepAbortControllers.keys()) {
        if (key.startsWith(prefix)) targetKeys.add(key);
      }
      for (const key of activeExportPromises.keys()) {
        if (key.startsWith(prefix)) targetKeys.add(key);
      }
      for (const [key, task] of exportPrepTasks.entries()) {
        if (key.startsWith(prefix) && task.status === 'pending') {
          targetKeys.add(key);
        }
      }
    }

    const cancelledTaskKeys: string[] = [];
    for (const key of targetKeys) {
      const controller = exportPrepAbortControllers.get(key);
      const task = exportPrepTasks.get(key);
      const wasActive = Boolean(controller) || activeExportPromises.has(key) || task?.status === 'pending';
      if (controller && !controller.signal.aborted) {
        controller.abort();
      }
      if (wasActive || task) {
        setExportPrepTask(key, {
          status: 'cancelled',
          message: 'Exportação cancelada pelo usuário.',
          updatedAt: Date.now(),
        });
        cancelledTaskKeys.push(key);
      }
      activeExportPromises.delete(key);
      exportPrepAbortControllers.delete(key);
    }

    const stoppedInFlightRender = cancelInFlightClipRender(clip.id);
    res.json({
      cancelled: cancelledTaskKeys.length > 0 || stoppedInFlightRender,
      cancelledTaskKeys,
    });
  });

  app.get('/api/v1/clips/:id/export/status', (req, res) => {
    const taskKey = typeof req.query.taskKey === 'string' ? req.query.taskKey : '';
    const task = taskKey ? exportPrepTasks.get(taskKey) : undefined;
    if (!task) {
      const clip = db.get().clips.find((c) => c.id === req.params.id);
      if (
        (!taskKey || taskKey.includes(':base:')) &&
        clip &&
        !isClipRenderStale(clip)
      ) {
        res.json({ status: 'ready', message: 'Arquivo pronto!', progressPct: 100 });
        return;
      }
      res.status(404).json({
        status: 'error',
        error: 'Preparação de exportação não encontrada. Tente exportar novamente.',
      });
      return;
    }
    res.json({
      status: task.status,
      message: task.message,
      progressPct: task.progressPct,
      error: task.error,
      updatedAt: task.updatedAt,
    });
  });

  app.get('/api/v1/clips/:id/export/events', (req, res) => {
    const taskKey = typeof req.query.taskKey === 'string' ? req.query.taskKey : '';
    const task = taskKey ? exportPrepTasks.get(taskKey) : undefined;

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (payload: {
      status: 'pending' | 'ready' | 'error' | 'cancelled';
      message?: string;
      progressPct?: number;
      error?: string;
      updatedAt?: number;
    }) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    if (!task) {
      const clip = db.get().clips.find((c) => c.id === req.params.id);
      if (
        (!taskKey || taskKey.includes(':base:')) &&
        clip &&
        !isClipRenderStale(clip)
      ) {
        writeEvent({ status: 'ready', message: 'Arquivo pronto!', progressPct: 100, updatedAt: Date.now() });
        res.end();
        return;
      }
      writeEvent({
        status: 'error',
        error: 'Preparação de exportação não encontrada. Tente exportar novamente.',
      });
      res.end();
      return;
    }

    writeEvent({
      status: task.status,
      message: task.message,
      progressPct: task.progressPct,
      error: task.error,
      updatedAt: task.updatedAt,
    });
    if (task.status !== 'pending') {
      res.end();
      return;
    }

    let listeners = exportPrepListeners.get(taskKey);
    if (!listeners) {
      listeners = new Set();
      exportPrepListeners.set(taskKey, listeners);
    }

    const onUpdate = (updated: ExportPrepTaskState) => {
      writeEvent({
        status: updated.status,
        message: updated.message,
        progressPct: updated.progressPct,
        error: updated.error,
        updatedAt: updated.updatedAt,
      });
      if (updated.status !== 'pending') {
        clearInterval(keepAlive);
        listeners?.delete(onUpdate);
        res.end();
      }
    };
    listeners.add(onUpdate);

    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 12000);

    req.on('close', () => {
      clearInterval(keepAlive);
      listeners?.delete(onUpdate);
      if (listeners && listeners.size === 0) {
        exportPrepListeners.delete(taskKey);
      }
    });
  });

  app.get('/api/v1/clips/:id/download', async (req, res) => {
    try {
      const state = db.get();
      const clip = state.clips.find((c) => c.id === req.params.id);
      if (!clip) {
        res.status(404).json({ error: 'Corte não encontrado.' });
        return;
      }
      const rawSubSource = typeof req.query.subtitleSource === 'string' ? req.query.subtitleSource : '';
      const rawAudioMode = typeof req.query.audioMode === 'string' ? req.query.audioMode : '';
      const rawLang = typeof req.query.language === 'string' ? req.query.language.trim() : '';
      const customFilename = typeof req.query.filename === 'string' ? req.query.filename.trim() : undefined;
      const exportOpts = normalizeClipExportOptions(
        parseClipExportOptionsFromPayload(req.query as Record<string, unknown>),
        clip
      );

      const wantsBaseOriginalOnly =
        !rawLang &&
        (!rawSubSource || rawSubSource === 'original' || rawSubSource === 'auto') &&
        (!rawAudioMode || rawAudioMode === 'original' || rawAudioMode === 'auto');

      const baseRenderMatchesOriginal =
        !clip.voiceDubbing?.enabled &&
        !clip.captionTranslation?.enabled &&
        !clip.activeLocalizedLanguage;

      let masterAbsPath = '';

      if (
        (!rawSubSource && !rawAudioMode && !rawLang && !isClipRenderStale(clip) && clip.relativeVideoPath) ||
        (wantsBaseOriginalOnly && baseRenderMatchesOriginal && !isClipRenderStale(clip) && clip.relativeVideoPath)
      ) {
        masterAbsPath = storage.getFilePath(clip.relativeVideoPath);
      } else if (rawSubSource || rawAudioMode || rawLang) {
        const media = state.mediaFiles.find((m) => m.id === clip.mediaId);
        if (!media) {
          res.status(404).json({ error: 'Mídia associada não encontrada.' });
          return;
        }
        const transcript = state.transcripts.find((t) => t.projectId === clip.projectId);
        const subtitleSource: 'auto' | 'original' | 'translated' | 'bilingual' =
          rawSubSource === 'original' || rawSubSource === 'translated' || rawSubSource === 'bilingual'
            ? rawSubSource
            : 'auto';
        const audioMode: 'auto' | 'original' | 'dubbed' =
          rawAudioMode === 'original' || rawAudioMode === 'dubbed' ? rawAudioMode : 'auto';
        try {
          masterAbsPath = await renderLocalizedClipVariant({
            clip,
            media,
            transcript,
            subtitleSource,
            audioMode,
            language: rawLang || undefined,
          });
        } catch (err) {
          res.status(500).json({
            error: err instanceof Error ? err.message : 'Falha ao exportar versão localizada.',
          });
          return;
        }
      } else {
        const media = state.mediaFiles.find((m) => m.id === clip.mediaId);
        if (!media) {
          res.status(404).json({ error: 'Mídia associada não encontrada.' });
          return;
        }
        const transcript = state.transcripts.find((t) => t.projectId === clip.projectId);
        try {
          const rendered = await renderClipAsset(clip, media, transcript);
          if (rendered.relativeVideoPath && storage.fileExists(rendered.relativeVideoPath)) {
            masterAbsPath = storage.getFilePath(rendered.relativeVideoPath);
          }
        } catch (err) {
          res.status(500).json({
            error: err instanceof Error ? err.message : 'Falha ao renderizar vídeo para exportação.',
          });
          return;
        }
      }

      if (!masterAbsPath || !fs.existsSync(masterAbsPath)) {
        res.status(404).json({ error: 'Vídeo renderizado não disponível.' });
        return;
      }

      const exported = await exportRenderedVideoVariant({
        clip,
        sourceAbsPath: masterAbsPath,
        options: exportOpts,
      });

      const suffixParts = [rawSubSource, rawAudioMode, rawLang].filter(Boolean);
      const downloadName = buildSafeExportFilename(
        customFilename,
        clip.title,
        clip.id,
        exported.format,
        suffixParts
      );

      streamVideoWithRange(req, res, exported.filePath, downloadName);
    } catch (err) {
      console.error('Erro em /download:', err);
      if (!res.headersSent) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Falha interna ao exportar vídeo.',
        });
      }
    }
  });

  app.post('/api/v1/projects/:id/clips/batch-export', async (req, res) => {
    const state = db.get();
    const project = state.projects.find((p) => p.id === req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Projeto não encontrado.' });
      return;
    }

    const body = (req.body ?? {}) as { clipIds?: string[] };
    const requestedIds = Array.isArray(body.clipIds) && body.clipIds.length > 0
      ? new Set(body.clipIds.map(String))
      : null;

    const projectClips = state.clips.filter(
      (c) =>
        c.projectId === project.id &&
        c.renderStatus === 'ready' &&
        Boolean(c.relativeVideoPath) &&
        (!requestedIds || requestedIds.has(c.id))
    );

    const entries = projectClips
      .map((clip, idx) => {
        const filePath = clip.relativeVideoPath
          ? storage.getFilePath(clip.relativeVideoPath)
          : '';
        if (!filePath || !fs.existsSync(filePath)) return null;
        const slug =
          clip.title
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '') || clip.id;
        return {
          name: `${String(idx + 1).padStart(2, '0')}-${slug}.mp4`,
          filePath,
        };
      })
      .filter((item): item is { name: string; filePath: string } => item !== null);

    if (!entries.length) {
      res.status(400).json({ error: 'Nenhum corte renderizado selecionado para exportação.' });
      return;
    }

    try {
      const zipBuffer = await buildZipBuffer(entries);
      const projSlug =
        project.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || project.id;
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${projSlug}-clips.zip"`
      );
      res.setHeader('Content-Length', zipBuffer.length);
      res.send(zipBuffer);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao gerar arquivo ZIP.';
      res.status(500).json({ error: msg });
    }
  });

  // Settings
  app.get('/api/v1/settings', (_req, res) => {
    res.json({ settings: db.get().settings });
  });

  app.patch('/api/v1/settings', (req, res) => {
    const state = db.get();
    const body = req.body as Partial<typeof state.settings>;
    if (typeof body.defaultLanguage === 'string' && body.defaultLanguage.trim()) {
      state.settings.defaultLanguage = body.defaultLanguage.trim();
    }
    if (body.defaultAspectRatio && ['9:16', '16:9', '1:1', '4:5'].includes(body.defaultAspectRatio)) {
      state.settings.defaultAspectRatio = body.defaultAspectRatio;
    }
    if (
      body.defaultFramingMode &&
      ['center', 'manual', 'split_screen', 'smart_layout'].includes(body.defaultFramingMode)
    ) {
      state.settings.defaultFramingMode = body.defaultFramingMode;
    }
    if (body.defaultSubtitleStyle) {
      state.settings.defaultSubtitleStyle = {
        ...state.settings.defaultSubtitleStyle,
        ...body.defaultSubtitleStyle,
      };
    }
    if (Array.isArray(body.favoriteHookHeadlines)) {
      const deduped = new Set<string>();
      for (const item of body.favoriteHookHeadlines) {
        if (typeof item === 'string') {
          const clean = item.trim().slice(0, 120);
          if (clean) deduped.add(clean);
        }
        if (deduped.size >= 60) break;
      }
      state.settings.favoriteHookHeadlines = [...deduped];
    }
    db.commit();
    res.json({ settings: state.settings });
  });

  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (res.headersSent) {
        next(err);
        return;
      }
      if (req.path.startsWith('/api/')) {
        const msg = err instanceof Error ? err.message : 'Erro interno do servidor.';
        res.status(500).json({ error: msg });
        return;
      }
      next(err);
    }
  );

  // Frontend serving: Vite dev middleware in development, static dist/ in production
  const distDir = path.resolve(process.cwd(), 'dist');
  if (process.env.NODE_ENV === 'production' && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AI Video Clipper ativo em http://0.0.0.0:${PORT}`);
    void ensureBuiltinSfxLibrary().catch((err) => {
      console.warn('Falha ao inicializar biblioteca Auto SFX padrão:', err);
    });
  });
}

bootstrap().catch((err) => {
  console.error('Erro fatal ao iniciar o servidor:', err);
  process.exit(1);
});
