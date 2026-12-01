import { execFile } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import { transcribeMediaRangeWithCache } from '../core/AudioTranscriptionService.ts';
import { localSpeakerProvider } from '../providers.ts';
import { storage } from '../storage.ts';
import type {
  Clip,
  DubbedDialogueSegment,
  DubbedSpeakerProfile,
  MediaFile,
  Transcript,
  TranscriptSegment,
  VoiceDubbingConfig,
  VoiceDubbingProfileId,
  VoiceDubbingProgressEvent,
  VoiceDubbingSnapshot,
  VoiceDubbingStage,
} from '../types.ts';
import {
  VOICE_DUBBING_PROFILES,
  normalizeLanguageCode,
  sanitizeVoiceProfileId,
  sanitizeVoiceStyle,
} from './LanguageCatalog.ts';
import { translateSegmentsContextually } from './TranslationProviderService.ts';
import {
  fitAudioSegmentToSlot,
  measureAudioDurationSec,
  probeSpeakerPitchHz,
  synthesizeDubbedSegmentAudio,
} from './VoiceSynthesisProvider.ts';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';
const FFPROBE_PATH = process.env.FFPROBE_PATH || '/usr/bin/ffprobe';

const activeDubbingControllers = new Map<string, AbortController>();
const dubbingListeners = new Map<string, Set<(ev: VoiceDubbingProgressEvent) => void>>();

export function emitVoiceDubbingProgress(ev: VoiceDubbingProgressEvent): void {
  const subs = dubbingListeners.get(ev.clipId);
  if (subs) subs.forEach((cb) => cb(ev));
}

export function subscribeVoiceDubbingProgress(
  clipId: string,
  cb: (ev: VoiceDubbingProgressEvent) => void
): () => void {
  let set = dubbingListeners.get(clipId);
  if (!set) {
    set = new Set();
    dubbingListeners.set(clipId, set);
  }
  set.add(cb);
  return () => {
    set?.delete(cb);
    if (set && set.size === 0) dubbingListeners.delete(clipId);
  };
}

export function registerVoiceDubbingTask(clipId: string): AbortController {
  activeDubbingControllers.get(clipId)?.abort();
  const controller = new AbortController();
  activeDubbingControllers.set(clipId, controller);
  return controller;
}

export function cancelVoiceDubbingTask(clipId: string): boolean {
  const c = activeDubbingControllers.get(clipId);
  if (!c) return false;
  c.abort();
  return true;
}

export function finishVoiceDubbingTask(clipId: string, controller: AbortController): void {
  if (activeDubbingControllers.get(clipId) === controller) {
    activeDubbingControllers.delete(clipId);
  }
}

export function createDefaultVoiceDubbingConfig(
  overrides?: Partial<VoiceDubbingConfig>
): VoiceDubbingConfig {
  const voiceCloning =
    typeof overrides?.voiceCloning === 'boolean' ? overrides.voiceCloning : true;
  const defaultProfile: VoiceDubbingProfileId = overrides?.voiceProfile
    ? sanitizeVoiceProfileId(overrides.voiceProfile)
    : voiceCloning
      ? 'cloned_authorized'
      : 'creator_studio';

  return {
    enabled: Boolean(overrides?.enabled),
    originalLanguage: overrides?.originalLanguage ?? 'auto',
    detectedLanguage: overrides?.detectedLanguage,
    targetLanguage: overrides?.targetLanguage
      ? normalizeLanguageCode(overrides.targetLanguage, 'en-US')
      : 'en-US',
    voiceProfile: defaultProfile,
    voiceCloning,
    ownerConsentGranted: Boolean(overrides?.ownerConsentGranted),
    ownerConsentAttestation: overrides?.ownerConsentAttestation,
    ownerConsentGrantedAt: overrides?.ownerConsentGrantedAt,
    translationStyle: sanitizeVoiceStyle(overrides?.translationStyle),
    preserveBackgroundMusic: overrides?.preserveBackgroundMusic ?? true,
    preserveOriginalAudio: Boolean(overrides?.preserveOriginalAudio),
    originalAudioMixLevel:
      typeof overrides?.originalAudioMixLevel === 'number' &&
      Number.isFinite(overrides.originalAudioMixLevel)
        ? Math.max(0, Math.min(0.6, overrides.originalAudioMixLevel))
        : 0.14,
    autoDuckMusic: overrides?.autoDuckMusic ?? true,
    providerId: overrides?.providerId ?? 'auto',
    resolvedProvider: overrides?.resolvedProvider,
    speakers: Array.isArray(overrides?.speakers) ? overrides.speakers : [],
    segments: Array.isArray(overrides?.segments) ? overrides.segments : [],
    draftSegments: Array.isArray(overrides?.draftSegments) ? overrides.draftSegments : undefined,
    hasPendingDraft: Boolean(overrides?.hasPendingDraft),
    undoStack: Array.isArray(overrides?.undoStack) ? overrides.undoStack.slice(-15) : [],
    redoStack: Array.isArray(overrides?.redoStack) ? overrides.redoStack.slice(-15) : [],
    previewAudioRelPath: overrides?.previewAudioRelPath,
    previewMusicBedRelPath: overrides?.previewMusicBedRelPath,
    cacheHash: overrides?.cacheHash,
    status: overrides?.status ?? 'idle',
    progressPct: overrides?.progressPct ?? 0,
    progressStage: overrides?.progressStage ?? 'idle',
    progressMessage: overrides?.progressMessage,
    lastGeneratedAt: overrides?.lastGeneratedAt,
    error: overrides?.error,
  };
}

export function sanitizeVoiceDubbingConfig(
  raw?: Partial<VoiceDubbingConfig>
): VoiceDubbingConfig {
  const base = createDefaultVoiceDubbingConfig(raw);
  return {
    ...base,
    originalLanguage: base.originalLanguage || 'auto',
    targetLanguage: normalizeLanguageCode(base.targetLanguage, 'en-US'),
    voiceProfile: sanitizeVoiceProfileId(base.voiceProfile),
    translationStyle: sanitizeVoiceStyle(base.translationStyle),
    speakers: base.speakers.map((sp, i) => ({
      speakerId: String(sp.speakerId || `Speaker ${i + 1}`),
      displayName: String(sp.displayName || sp.speakerId || `Locutor ${i + 1}`),
      segmentCount: Math.max(0, Number(sp.segmentCount || 0)),
      estimatedPitchHz: Math.max(75, Math.min(310, Number(sp.estimatedPitchHz || 140))),
      voiceProfileId: sanitizeVoiceProfileId(sp.voiceProfileId),
      useVoiceCloning: Boolean(sp.useVoiceCloning),
      ownerAuthorized: Boolean(sp.ownerAuthorized && base.ownerConsentGranted),
      referenceSampleRelPath: sp.referenceSampleRelPath,
      referenceDurationSec: sp.referenceDurationSec,
      pitchScale: Math.max(0.75, Math.min(1.4, Number(sp.pitchScale || 1.0))),
      timbrePreset:
        sp.timbrePreset === 'warm' ||
        sp.timbrePreset === 'bright' ||
        sp.timbrePreset === 'deep'
          ? sp.timbrePreset
          : 'neutral',
    })),
    segments: base.segments.map((seg, i) => ({
      ...seg,
      id: String(seg.id || `dubseg-${i + 1}`),
      sourceSegmentId: String(seg.sourceSegmentId || seg.id || `seg-${i + 1}`),
      speakerId: String(seg.speakerId || 'Speaker 1'),
      startSec: Math.max(0, Number(seg.startSec || 0)),
      endSec: Math.max(Number(seg.startSec || 0) + 0.1, Number(seg.endSec || 1)),
      origDurationSec: Math.max(0.1, Number(seg.origDurationSec || 1)),
      originalText: String(seg.originalText || ''),
      translatedText: String(seg.translatedText || ''),
      voiceProfileId: sanitizeVoiceProfileId(seg.voiceProfileId),
      status:
        seg.status === 'ready' || seg.status === 'regenerated' || seg.status === 'error'
          ? seg.status
          : 'pending',
    })),
  };
}

function makeDubbingSnapshot(config: VoiceDubbingConfig, label: string): VoiceDubbingSnapshot {
  return {
    id: `dubsnap-${crypto.randomUUID().slice(0, 8)}`,
    label,
    createdAt: new Date().toISOString(),
    targetLanguage: config.targetLanguage,
    translationStyle: config.translationStyle,
    speakers: config.speakers.map((sp) => ({ ...sp })),
    segments: config.segments.map((seg) => ({ ...seg })),
  };
}

function computeDubbingCacheHash(params: {
  clipId: string;
  startTime: number;
  endTime: number;
  targetLanguage: string;
  translationStyle: string;
  voiceProfile: string;
  voiceCloning: boolean;
  ownerConsentGranted: boolean;
  preserveBackgroundMusic: boolean;
  preserveOriginalAudio: boolean;
  originalAudioMixLevel: number;
  autoDuckMusic: boolean;
  providerId: string;
  speakers: Array<{ speakerId: string; voiceProfileId: string; useVoiceCloning: boolean; ownerAuthorized: boolean }>;
  segments: Array<{ id: string; startSec: number; endSec: number; speakerId: string; translatedText: string }>;
}): string {
  return crypto
    .createHash('sha1')
    .update(JSON.stringify(params))
    .digest('hex')
    .slice(0, 16);
}

async function probeAudioChannels(audioPath: string): Promise<number> {
  try {
    const { stdout } = await execFileAsync(FFPROBE_PATH, [
      '-v',
      'error',
      '-select_streams',
      'a:0',
      '-show_entries',
      'stream=channels',
      '-of',
      'default=noprint_wrappers=1:nokey=1',
      audioPath,
    ]);
    const ch = Number(stdout.trim());
    return Number.isFinite(ch) && ch >= 1 ? ch : 2;
  } catch {
    return 2;
  }
}

export async function extractClipOriginalAudioWav(params: {
  mediaPath: string;
  outWavPath: string;
  startTime: number;
  durationSec: number;
}): Promise<void> {
  await fs.promises.mkdir(path.dirname(params.outWavPath), { recursive: true });
  await execFileAsync(
    FFMPEG_PATH,
    [
      '-y',
      '-ss',
      Math.max(0, params.startTime).toFixed(3),
      '-t',
      Math.max(0.5, params.durationSec).toFixed(3),
      '-i',
      params.mediaPath,
      '-vn',
      '-ar',
      '44100',
      '-ac',
      '2',
      '-c:a',
      'pcm_s16le',
      params.outWavPath,
    ],
    { maxBuffer: 20 * 1024 * 1024 }
  );
}

/**
 * Separates/attenuates foreground voice frequencies so background music & ambience
 * remain preserved cleanly behind the dubbed speech.
 */
async function extractBackgroundMusicBedWav(params: {
  originalClipWavPath: string;
  outBedWavPath: string;
}): Promise<void> {
  await fs.promises.mkdir(path.dirname(params.outBedWavPath), { recursive: true });
  const channels = await probeAudioChannels(params.originalClipWavPath);
  const filter =
    channels >= 2
      ? 'pan=stereo|c0=0.72*c0-0.55*c1|c1=0.72*c1-0.55*c0,highpass=f=45,bandreject=f=1100:width_type=h:w=1400,volume=0.58'
      : 'highpass=f=45,bandreject=f=1100:width_type=h:w=1900,lowpass=f=12000,volume=0.45';

  await execFileAsync(
    FFMPEG_PATH,
    [
      '-y',
      '-i',
      params.originalClipWavPath,
      '-af',
      filter,
      '-ar',
      '44100',
      '-ac',
      '2',
      '-c:a',
      'pcm_s16le',
      params.outBedWavPath,
    ],
    { maxBuffer: 20 * 1024 * 1024 }
  );
}

async function extractSpeakerReferenceSample(params: {
  originalClipWavPath: string;
  outSamplePath: string;
  relStartSec: number;
  relEndSec: number;
}): Promise<number> {
  await fs.promises.mkdir(path.dirname(params.outSamplePath), { recursive: true });
  const start = Math.max(0, params.relStartSec);
  const dur = Math.max(0.5, Math.min(4.5, params.relEndSec - start));
  await execFileAsync(
    FFMPEG_PATH,
    [
      '-y',
      '-ss',
      start.toFixed(3),
      '-t',
      dur.toFixed(3),
      '-i',
      params.originalClipWavPath,
      '-ar',
      '22050',
      '-ac',
      '1',
      '-c:a',
      'pcm_s16le',
      params.outSamplePath,
    ],
    { maxBuffer: 8 * 1024 * 1024 }
  );
  return measureAudioDurationSec(params.outSamplePath);
}

async function detectOrAssignSpeakers(params: {
  segments: TranscriptSegment[];
  mediaPath: string;
  originalClipWavPath: string;
  clipStart: number;
  hasAudio: boolean;
}): Promise<Array<{ segment: TranscriptSegment; speakerId: string }>> {
  const { segments, originalClipWavPath, clipStart, hasAudio } = params;

  const hasExplicitSpeakers = segments.some(
    (s) => Boolean(s.speaker?.trim()) || Boolean(s.speakers?.length)
  );
  if (hasExplicitSpeakers) {
    return segments.map((segment) => ({
      segment,
      speakerId: segment.speaker?.trim() || segment.speakers?.[0]?.trim() || 'Speaker 1',
    }));
  }

  // Try optional local diarization provider
  if (hasAudio && fs.existsSync(originalClipWavPath)) {
    const diarized = await localSpeakerProvider.diarize(originalClipWavPath).catch(() => []);
    if (diarized.length > 0) {
      return segments.map((segment) => {
        const relMid = (segment.start + segment.end) / 2 - clipStart;
        const match = diarized.find((d) => relMid >= d.start && relMid <= d.end);
        return {
          segment,
          speakerId: match?.speaker || 'Speaker 1',
        };
      });
    }
  }

  // Acoustic pitch-cluster fallback across segments so multi-speaker clips still separate voices
  if (hasAudio && fs.existsSync(originalClipWavPath) && segments.length >= 2) {
    const pitches: number[] = [];
    for (const seg of segments) {
      const relStart = Math.max(0, seg.start - clipStart);
      const relEnd = Math.max(relStart + 0.35, seg.end - clipStart);
      const hz = await probeSpeakerPitchHz(
        originalClipWavPath,
        [{ startSec: relStart, endSec: relEnd }],
        true
      );
      pitches.push(hz);
    }
    const minHz = Math.min(...pitches);
    const maxHz = Math.max(...pitches);
    if (maxHz - minHz >= 38) {
      const midHz = (minHz + maxHz) / 2;
      return segments.map((segment, i) => ({
        segment,
        speakerId: pitches[i] >= midHz ? 'Speaker 2' : 'Speaker 1',
      }));
    }
  }

  return segments.map((segment) => ({ segment, speakerId: 'Speaker 1' }));
}

export async function mixDubbedAudioMaster(params: {
  clipId: string;
  projectId: string;
  clipDurationSec: number;
  originalClipWavPath: string;
  musicBedWavPath?: string;
  segmentFiles: Array<{
    wavPath: string;
    startSec: number;
  }>;
  outMasterWavPath: string;
  preserveBackgroundMusic: boolean;
  preserveOriginalAudio: boolean;
  originalAudioMixLevel: number;
  autoDuckMusic: boolean;
}): Promise<void> {
  const {
    clipDurationSec,
    originalClipWavPath,
    musicBedWavPath,
    segmentFiles,
    outMasterWavPath,
    preserveBackgroundMusic,
    preserveOriginalAudio,
    originalAudioMixLevel,
    autoDuckMusic,
  } = params;

  await fs.promises.mkdir(path.dirname(outMasterWavPath), { recursive: true });
  const safeDur = Math.max(0.5, clipDurationSec);
  const validSegs = segmentFiles.filter((s) => fs.existsSync(s.wavPath));

  const inputArgs: string[] = [
    '-y',
    '-f',
    'lavfi',
    '-i',
    `anullsrc=r=44100:cl=stereo:d=${safeDur.toFixed(3)}`,
  ];
  let nextIdx = 1;

  let origIdx: number | null = null;
  if (preserveOriginalAudio && fs.existsSync(originalClipWavPath)) {
    origIdx = nextIdx++;
    inputArgs.push('-i', originalClipWavPath);
  }

  let bedIdx: number | null = null;
  if (preserveBackgroundMusic && musicBedWavPath && fs.existsSync(musicBedWavPath)) {
    bedIdx = nextIdx++;
    inputArgs.push('-i', musicBedWavPath);
  }

  const segEntries = validSegs.map((seg) => {
    const idx = nextIdx++;
    inputArgs.push('-i', seg.wavPath);
    return { ...seg, idx };
  });

  const filters: string[] = [];

  // Build synchronized dubbed speech bus [dub_speech]
  let dubBusLabel = '[0:a]';
  if (segEntries.length > 0) {
    const delayedLabels: string[] = ['[0:a]'];
    segEntries.forEach((entry, i) => {
      const delayMs = Math.max(0, Math.round(entry.startSec * 1000));
      const lbl = `[dseg${i}]`;
      filters.push(
        `[${entry.idx}:a]aresample=44100,aformat=channel_layouts=stereo,adelay=${delayMs}|${delayMs}${lbl}`
      );
      delayedLabels.push(lbl);
    });
    filters.push(
      `${delayedLabels.join('')}amix=inputs=${delayedLabels.length}:duration=first:normalize=0,volume=1.18[dub_speech]`
    );
    dubBusLabel = '[dub_speech]';
  }

  const mixInputs: string[] = [];

  if (bedIdx !== null) {
    if (autoDuckMusic && segEntries.length > 0) {
      filters.push(`${dubBusLabel}asplit=2[dub_mix][dub_sc]`);
      filters.push(
        `[${bedIdx}:a]aresample=44100,aformat=channel_layouts=stereo,atrim=0:${safeDur.toFixed(3)},asetpts=PTS-STARTPTS[bed_clean]`
      );
      filters.push(
        `[bed_clean][dub_sc]sidechaincompress=threshold=0.025:ratio=6:attack=25:release=260:makeup=1.0[bed_ducked]`
      );
      mixInputs.push('[dub_mix]', '[bed_ducked]');
    } else {
      filters.push(
        `[${bedIdx}:a]aresample=44100,aformat=channel_layouts=stereo,atrim=0:${safeDur.toFixed(3)},asetpts=PTS-STARTPTS,volume=0.5[bed_flat]`
      );
      mixInputs.push(dubBusLabel, '[bed_flat]');
    }
  } else {
    mixInputs.push(dubBusLabel);
  }

  if (origIdx !== null) {
    const origVol = Math.max(0.02, Math.min(0.6, originalAudioMixLevel));
    filters.push(
      `[${origIdx}:a]aresample=44100,aformat=channel_layouts=stereo,atrim=0:${safeDur.toFixed(3)},asetpts=PTS-STARTPTS,volume=${origVol.toFixed(3)}[orig_low]`
    );
    mixInputs.push('[orig_low]');
  }

  if (mixInputs.length === 1) {
    filters.push(
      `${mixInputs[0]}atrim=0:${safeDur.toFixed(3)},alimiter=limit=0.92:attack=5:release=50,loudnorm=I=-16:TP=-1.5:LRA=11[aout]`
    );
  } else {
    filters.push(
      `${mixInputs.join('')}amix=inputs=${mixInputs.length}:duration=first:normalize=0,atrim=0:${safeDur.toFixed(3)},alimiter=limit=0.92:attack=5:release=50,loudnorm=I=-16:TP=-1.5:LRA=11[aout]`
    );
  }

  await execFileAsync(
    FFMPEG_PATH,
    [
      ...inputArgs,
      '-filter_complex',
      filters.join(';'),
      '-map',
      '[aout]',
      '-ar',
      '44100',
      '-ac',
      '2',
      '-c:a',
      'pcm_s16le',
      outMasterWavPath,
    ],
    { maxBuffer: 25 * 1024 * 1024 }
  );
}

function resolveSegmentWavRelPath(projectId: string, clipId: string, segId: string): string {
  const safeSeg = segId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.join('dubbing_cache', projectId, `${clipId}-seg-${safeSeg}.wav`);
}

export async function generateVoiceDubbingForClip(params: {
  clip: Clip;
  media: MediaFile;
  mediaPath: string;
  transcript?: Transcript | null;
  projectLanguage?: string;
  configOverride?: Partial<VoiceDubbingConfig>;
  applyImmediately?: boolean;
  forceRegenerate?: boolean;
  signal?: AbortSignal;
  onProgress?: (stage: VoiceDubbingStage, pct: number, message: string) => void;
}): Promise<{
  config: VoiceDubbingConfig;
  transcriptUsed: Transcript | undefined;
}> {
  const {
    clip,
    media,
    mediaPath,
    projectLanguage = 'pt-BR',
    configOverride,
    applyImmediately = false,
    forceRegenerate = false,
    signal,
    onProgress,
  } = params;

  if (!media.hasAudio) {
    throw new Error('Este vídeo não possui faixa de áudio para dublagem.');
  }

  const base = sanitizeVoiceDubbingConfig({
    ...(clip.voiceDubbing ?? createDefaultVoiceDubbingConfig()),
    ...(configOverride ?? {}),
  });

  if (!base.targetLanguage || base.targetLanguage === 'auto') {
    throw new Error('Selecione um idioma de destino válido para a dublagem.');
  }

  if (base.voiceCloning && !base.ownerConsentGranted) {
    throw new Error(
      'A clonagem de voz exige autorização explícita do proprietário da voz. Marque a confirmação de consentimento ou desative a clonagem.'
    );
  }

  const clipDuration = Math.max(0.5, clip.endTime - clip.startTime);

  // Stage 1: Transcription & Diarization
  onProgress?.('transcribing', 10, 'Extraindo áudio e verificando transcrição com timestamps...');
  let activeTranscript = params.transcript ?? undefined;
  let inRangeSegments = (activeTranscript?.segments ?? []).filter(
    (s) => s.end > clip.startTime && s.start < clip.endTime
  );

  if (!inRangeSegments.length) {
    const txRes = await transcribeMediaRangeWithCache({
      projectId: clip.projectId,
      mediaId: clip.mediaId,
      mediaPath,
      hasAudio: media.hasAudio,
      language:
        base.originalLanguage === 'auto' ? projectLanguage : base.originalLanguage,
      startTime: clip.startTime,
      endTime: clip.endTime,
    });
    if (txRes.transcript) {
      activeTranscript = txRes.transcript;
      inRangeSegments = txRes.transcript.segments.filter(
        (s) => s.end > clip.startTime && s.start < clip.endTime
      );
    }
  }

  if (!inRangeSegments.length) {
    throw new Error('Não há falas identificadas dentro deste corte para dublar.');
  }
  if (signal?.aborted) throw new Error('__TASK_CANCELLED__');

  storage.ensureProjectDirs(clip.projectId);
  const origClipWavRel = path.join('dubbing_cache', clip.projectId, `${clip.id}-orig.wav`);
  const origClipWavAbs = storage.getFilePath(origClipWavRel);
  if (!fs.existsSync(origClipWavAbs)) {
    await extractClipOriginalAudioWav({
      mediaPath,
      outWavPath: origClipWavAbs,
      startTime: clip.startTime,
      durationSec: clipDuration,
    });
  }

  onProgress?.('diarizing', 22, 'Identificando locutores e calibrando perfis vocais...');
  const speakerAssigned = await detectOrAssignSpeakers({
    segments: inRangeSegments,
    mediaPath,
    originalClipWavPath: origClipWavAbs,
    clipStart: clip.startTime,
    hasAudio: media.hasAudio,
  });

  if (signal?.aborted) throw new Error('__TASK_CANCELLED__');

  // Build / preserve per-speaker profiles + reference samples for authorized voice cloning
  const existingSpeakerMap = new Map(base.speakers.map((s) => [s.speakerId, s]));
  const groupedBySpeaker = new Map<string, TranscriptSegment[]>();
  for (const item of speakerAssigned) {
    const arr = groupedBySpeaker.get(item.speakerId) ?? [];
    arr.push(item.segment);
    groupedBySpeaker.set(item.speakerId, arr);
  }

  const alternateStudioProfiles: VoiceDubbingProfileId[] = [
    'creator_studio',
    'warm_narrator',
    'deep_host',
    'crisp_presenter',
    'soft_conversational',
  ];

  const speakerProfiles: DubbedSpeakerProfile[] = [];
  let speakerIdx = 0;
  for (const [speakerId, spSegs] of groupedBySpeaker.entries()) {
    const existing = existingSpeakerMap.get(speakerId);
    const longest = spSegs.reduce((best, cur) =>
      cur.end - cur.start > best.end - best.start ? cur : best
    );
    const relStart = Math.max(0, longest.start - clip.startTime);
    const relEnd = Math.min(clipDuration, Math.max(relStart + 0.4, longest.end - clip.startTime));
    const refRelPath = path.join(
      'dubbing_cache',
      clip.projectId,
      `${clip.id}-speaker-${speakerIdx + 1}-ref.wav`
    );
    const refAbsPath = storage.getFilePath(refRelPath);
    let refDur = existing?.referenceDurationSec;
    if (!fs.existsSync(refAbsPath)) {
      refDur = await extractSpeakerReferenceSample({
        originalClipWavPath: origClipWavAbs,
        outSamplePath: refAbsPath,
        relStartSec: relStart,
        relEndSec: relEnd,
      }).catch(() => undefined);
    }

    const estimatedPitchHz =
      existing?.estimatedPitchHz ??
      (await probeSpeakerPitchHz(
        origClipWavAbs,
        spSegs.map((s) => ({
          startSec: Math.max(0, s.start - clip.startTime),
          endSec: Math.min(clipDuration, Math.max(0.3, s.end - clip.startTime)),
        })),
        true
      ));

    const fallbackProfile =
      base.voiceCloning && base.ownerConsentGranted
        ? 'cloned_authorized'
        : speakerIdx === 0
          ? base.voiceProfile === 'cloned_authorized'
            ? 'creator_studio'
            : base.voiceProfile
          : alternateStudioProfiles[speakerIdx % alternateStudioProfiles.length];

    const chosenProfile = existing?.voiceProfileId ?? fallbackProfile;
    const profileMeta =
      VOICE_DUBBING_PROFILES.find((p) => p.id === chosenProfile) ?? VOICE_DUBBING_PROFILES[1];

    speakerProfiles.push({
      speakerId,
      displayName:
        existing?.displayName ||
        (groupedBySpeaker.size > 1 ? `Locutor ${speakerIdx + 1}` : 'Locutor Principal'),
      segmentCount: spSegs.length,
      estimatedPitchHz,
      voiceProfileId: chosenProfile,
      useVoiceCloning:
        existing?.useVoiceCloning ?? (base.voiceCloning && base.ownerConsentGranted),
      ownerAuthorized: Boolean(
        base.ownerConsentGranted &&
          (existing ? existing.ownerAuthorized : base.voiceCloning)
      ),
      referenceSampleRelPath: fs.existsSync(refAbsPath) ? refRelPath : undefined,
      referenceDurationSec: refDur,
      pitchScale: existing?.pitchScale ?? profileMeta.pitchScale,
      timbrePreset: existing?.timbrePreset ?? profileMeta.timbrePreset,
    });
    speakerIdx++;
  }

  const speakerMap = new Map(speakerProfiles.map((sp) => [sp.speakerId, sp]));

  // Stage 2: Contextual Translation
  onProgress?.('translating', 38, 'Traduzindo falas com adaptação contextual e expressões naturais...');
  const txResult = await translateSegmentsContextually({
    segments: speakerAssigned.map((item) => item.segment),
    sourceLanguage: base.originalLanguage,
    targetLanguage: base.targetLanguage,
    style: base.translationStyle,
    providerId: 'auto',
    signal,
  });

  if (signal?.aborted) throw new Error('__TASK_CANCELLED__');

  // Stage 3 & 4: Authorized Voice Cloning/Synthesis + Time Synchronization
  onProgress?.(
    base.voiceCloning ? 'cloning_voice' : 'synthesizing',
    55,
    base.voiceCloning
      ? 'Reproduzindo timbre vocal autorizado por locutor...'
      : 'Sintetizando vozes para cada fala...'
  );

  const dubbedSegments: DubbedDialogueSegment[] = [];
  const fittedFiles: Array<{ wavPath: string; startSec: number }> = [];
  let prevSyncedEnd = 0;
  let resolvedVoiceProvider = 'ffmpeg_formant';

  for (let i = 0; i < speakerAssigned.length; i++) {
    if (signal?.aborted) throw new Error('__TASK_CANCELLED__');

    const { segment, speakerId } = speakerAssigned[i];
    const sp = speakerMap.get(speakerId);
    const relStart = Math.max(0, segment.start - clip.startTime);
    const relEnd = Math.min(clipDuration, Math.max(relStart + 0.25, segment.end - clip.startTime));
    const origDur = Math.max(0.25, relEnd - relStart);
    const translatedText = txResult.translatedTexts[i] || segment.text;

    const segId = `dubseg-${segment.id}`;
    const rawWavRel = resolveSegmentWavRelPath(clip.projectId, clip.id, `${segId}-raw`);
    const fitWavRel = resolveSegmentWavRelPath(clip.projectId, clip.id, segId);
    const rawWavAbs = storage.getFilePath(rawWavRel);
    const fitWavAbs = storage.getFilePath(fitWavRel);

    const synthRes = await synthesizeDubbedSegmentAudio({
      text: translatedText,
      targetLanguage: base.targetLanguage,
      outputWavPath: rawWavAbs,
      speaker: sp,
      voiceProfileId: sp?.voiceProfileId ?? base.voiceProfile,
      providerId: base.providerId ?? 'auto',
      signal,
    });
    resolvedVoiceProvider = synthRes.resolvedProvider;

    const slotStart = Math.max(prevSyncedEnd > 0 ? prevSyncedEnd + 0.04 : 0, relStart);
    const nextSeg = speakerAssigned[i + 1]?.segment;
    const nextStart = nextSeg
      ? Math.max(slotStart + 0.35, nextSeg.start - clip.startTime)
      : clipDuration;
    const targetMaxSec = Math.max(0.35, Math.min(clipDuration - slotStart, nextStart - slotStart - 0.03));

    onProgress?.(
      'synchronizing',
      Math.round(60 + ((i + 1) / speakerAssigned.length) * 20),
      `Sincronizando fala ${i + 1}/${speakerAssigned.length}...`
    );

    const fitted = await fitAudioSegmentToSlot({
      inputWavPath: rawWavAbs,
      outputWavPath: fitWavAbs,
      targetMaxSec,
      origDurationSec: origDur,
    });

    await fs.promises.unlink(rawWavAbs).catch(() => undefined);
    const syncedEnd = Math.min(clipDuration, slotStart + fitted.durationSec);
    prevSyncedEnd = syncedEnd;

    fittedFiles.push({ wavPath: fitWavAbs, startSec: slotStart });
    dubbedSegments.push({
      id: segId,
      sourceSegmentId: segment.id,
      speakerId,
      startSec: Number(relStart.toFixed(3)),
      endSec: Number(relEnd.toFixed(3)),
      origDurationSec: Number(origDur.toFixed(3)),
      originalText: segment.text,
      translatedText,
      voiceProfileId: sp?.voiceProfileId ?? base.voiceProfile,
      synthesizedDurationSec: fitted.durationSec,
      appliedTempo: fitted.appliedTempo,
      syncedStartSec: Number(slotStart.toFixed(3)),
      syncedEndSec: Number(syncedEnd.toFixed(3)),
      status: 'ready',
    });
  }

  if (signal?.aborted) throw new Error('__TASK_CANCELLED__');

  // Stage 5: Background music separation + master mixing
  let musicBedRelPath = base.previewMusicBedRelPath;
  if (base.preserveBackgroundMusic) {
    onProgress?.('separating_audio', 84, 'Separando música de fundo e sons ambientes...');
    musicBedRelPath = path.join('dubbing_cache', clip.projectId, `${clip.id}-musicbed.wav`);
    const musicBedAbs = storage.getFilePath(musicBedRelPath);
    if (!fs.existsSync(musicBedAbs) || forceRegenerate) {
      await extractBackgroundMusicBedWav({
        originalClipWavPath: origClipWavAbs,
        outBedWavPath: musicBedAbs,
      });
    }
  }

  const cacheHash = computeDubbingCacheHash({
    clipId: clip.id,
    startTime: clip.startTime,
    endTime: clip.endTime,
    targetLanguage: base.targetLanguage,
    translationStyle: base.translationStyle,
    voiceProfile: base.voiceProfile,
    voiceCloning: base.voiceCloning,
    ownerConsentGranted: base.ownerConsentGranted,
    preserveBackgroundMusic: base.preserveBackgroundMusic,
    preserveOriginalAudio: base.preserveOriginalAudio,
    originalAudioMixLevel: base.originalAudioMixLevel,
    autoDuckMusic: base.autoDuckMusic,
    providerId: base.providerId ?? 'auto',
    speakers: speakerProfiles.map((sp) => ({
      speakerId: sp.speakerId,
      voiceProfileId: sp.voiceProfileId,
      useVoiceCloning: sp.useVoiceCloning,
      ownerAuthorized: sp.ownerAuthorized,
    })),
    segments: dubbedSegments.map((s) => ({
      id: s.id,
      startSec: s.startSec,
      endSec: s.endSec,
      speakerId: s.speakerId,
      translatedText: s.translatedText,
    })),
  });

  const masterRelPath = path.join(
    'dubbing_cache',
    clip.projectId,
    `${clip.id}-dub-${cacheHash}.wav`
  );
  const masterAbsPath = storage.getFilePath(masterRelPath);

  onProgress?.('mixing', 92, 'Mixando vozes dubladas, pausas e trilha de fundo...');
  if (!fs.existsSync(masterAbsPath) || forceRegenerate) {
    await mixDubbedAudioMaster({
      clipId: clip.id,
      projectId: clip.projectId,
      clipDurationSec: clipDuration,
      originalClipWavPath: origClipWavAbs,
      musicBedWavPath: musicBedRelPath ? storage.getFilePath(musicBedRelPath) : undefined,
      segmentFiles: fittedFiles,
      outMasterWavPath: masterAbsPath,
      preserveBackgroundMusic: base.preserveBackgroundMusic,
      preserveOriginalAudio: base.preserveOriginalAudio,
      originalAudioMixLevel: base.originalAudioMixLevel,
      autoDuckMusic: base.autoDuckMusic,
    });
  }

  const prevUndo = base.segments.length
    ? [...base.undoStack, makeDubbingSnapshot(base, `Dublagem (${base.targetLanguage})`)].slice(-15)
    : base.undoStack;

  const updated: VoiceDubbingConfig = {
    ...base,
    enabled: applyImmediately ? true : base.enabled,
    detectedLanguage: txResult.detectedSourceLanguage,
    resolvedProvider: `${resolvedVoiceProvider} + ${txResult.resolvedProvider}`,
    speakers: speakerProfiles,
    segments: applyImmediately ? dubbedSegments : base.segments,
    draftSegments: applyImmediately ? undefined : dubbedSegments,
    hasPendingDraft: !applyImmediately,
    undoStack: applyImmediately ? prevUndo : base.undoStack,
    redoStack: applyImmediately ? [] : base.redoStack,
    previewAudioRelPath: masterRelPath,
    previewMusicBedRelPath: musicBedRelPath,
    cacheHash,
    status: 'ready',
    progressStage: 'done',
    progressPct: 100,
    progressMessage: `${dubbedSegments.length} fala(s) dubladas (${speakerProfiles.length} locutor(es)) em ${base.targetLanguage}.`,
    lastGeneratedAt: new Date().toISOString(),
    error: undefined,
  };

  onProgress?.('done', 100, updated.progressMessage ?? 'Dublagem pronta para prévia.');
  return { config: updated, transcriptUsed: activeTranscript };
}

export async function remixExistingDubbingMaster(params: {
  clip: Clip;
  config: VoiceDubbingConfig;
  mediaPath: string;
}): Promise<VoiceDubbingConfig> {
  const { clip, config, mediaPath } = params;
  const activeSegs =
    config.hasPendingDraft && config.draftSegments?.length
      ? config.draftSegments
      : config.segments;
  if (!activeSegs.length) return config;

  const clipDuration = Math.max(0.5, clip.endTime - clip.startTime);
  const origClipWavRel = path.join('dubbing_cache', clip.projectId, `${clip.id}-orig.wav`);
  const origClipWavAbs = storage.getFilePath(origClipWavRel);
  if (!fs.existsSync(origClipWavAbs)) {
    await extractClipOriginalAudioWav({
      mediaPath,
      outWavPath: origClipWavAbs,
      startTime: clip.startTime,
      durationSec: clipDuration,
    });
  }

  let musicBedRelPath = config.previewMusicBedRelPath;
  if (config.preserveBackgroundMusic) {
    musicBedRelPath = path.join('dubbing_cache', clip.projectId, `${clip.id}-musicbed.wav`);
    const musicBedAbs = storage.getFilePath(musicBedRelPath);
    if (!fs.existsSync(musicBedAbs)) {
      await extractBackgroundMusicBedWav({
        originalClipWavPath: origClipWavAbs,
        outBedWavPath: musicBedAbs,
      });
    }
  }

  const segmentFiles = activeSegs
    .map((seg) => ({
      wavPath: storage.getFilePath(resolveSegmentWavRelPath(clip.projectId, clip.id, seg.id)),
      startSec: seg.syncedStartSec ?? seg.startSec,
    }))
    .filter((f) => fs.existsSync(f.wavPath));

  if (!segmentFiles.length) return config;

  const cacheHash = computeDubbingCacheHash({
    clipId: clip.id,
    startTime: clip.startTime,
    endTime: clip.endTime,
    targetLanguage: config.targetLanguage,
    translationStyle: config.translationStyle,
    voiceProfile: config.voiceProfile,
    voiceCloning: config.voiceCloning,
    ownerConsentGranted: config.ownerConsentGranted,
    preserveBackgroundMusic: config.preserveBackgroundMusic,
    preserveOriginalAudio: config.preserveOriginalAudio,
    originalAudioMixLevel: config.originalAudioMixLevel,
    autoDuckMusic: config.autoDuckMusic,
    providerId: config.providerId ?? 'auto',
    speakers: config.speakers.map((sp) => ({
      speakerId: sp.speakerId,
      voiceProfileId: sp.voiceProfileId,
      useVoiceCloning: sp.useVoiceCloning,
      ownerAuthorized: sp.ownerAuthorized,
    })),
    segments: activeSegs.map((s) => ({
      id: s.id,
      startSec: s.startSec,
      endSec: s.endSec,
      speakerId: s.speakerId,
      translatedText: s.translatedText,
    })),
  });

  const masterRelPath = path.join(
    'dubbing_cache',
    clip.projectId,
    `${clip.id}-dub-${cacheHash}.wav`
  );
  const masterAbsPath = storage.getFilePath(masterRelPath);

  await mixDubbedAudioMaster({
    clipId: clip.id,
    projectId: clip.projectId,
    clipDurationSec: clipDuration,
    originalClipWavPath: origClipWavAbs,
    musicBedWavPath: musicBedRelPath ? storage.getFilePath(musicBedRelPath) : undefined,
    segmentFiles,
    outMasterWavPath: masterAbsPath,
    preserveBackgroundMusic: config.preserveBackgroundMusic,
    preserveOriginalAudio: config.preserveOriginalAudio,
    originalAudioMixLevel: config.originalAudioMixLevel,
    autoDuckMusic: config.autoDuckMusic,
  });

  return {
    ...config,
    previewAudioRelPath: masterRelPath,
    previewMusicBedRelPath: musicBedRelPath,
    cacheHash,
  };
}

export async function regenerateSingleDubbedSegment(params: {
  clip: Clip;
  mediaPath: string;
  config: VoiceDubbingConfig;
  segmentId: string;
  customTranslatedText?: string;
  retranslate?: boolean;
  signal?: AbortSignal;
}): Promise<VoiceDubbingConfig> {
  const { clip, mediaPath, config, segmentId, customTranslatedText, retranslate = true, signal } =
    params;

  const isDraft = Boolean(config.hasPendingDraft && config.draftSegments?.length);
  const list = isDraft ? [...config.draftSegments!] : [...config.segments];
  const idx = list.findIndex((s) => s.id === segmentId);
  if (idx === -1) return config;

  const target = list[idx];
  if (config.voiceCloning && !config.ownerConsentGranted) {
    throw new Error('Marque a autorização do proprietário antes de regenerar com clonagem de voz.');
  }

  let nextText = customTranslatedText?.trim() || target.translatedText;
  if (retranslate && !customTranslatedText) {
    const txRes = await translateSegmentsContextually({
      segments: [
        {
          id: target.sourceSegmentId,
          start: clip.startTime + target.startSec,
          end: clip.startTime + target.endSec,
          text: target.originalText,
          speaker: target.speakerId,
          words: [],
        },
      ],
      sourceLanguage: config.originalLanguage,
      targetLanguage: config.targetLanguage,
      style: config.translationStyle,
      signal,
    });
    nextText = txRes.translatedTexts[0] || nextText;
  }

  const sp = config.speakers.find((s) => s.speakerId === target.speakerId);
  const rawWavRel = resolveSegmentWavRelPath(clip.projectId, clip.id, `${target.id}-raw`);
  const fitWavRel = resolveSegmentWavRelPath(clip.projectId, clip.id, target.id);
  const rawWavAbs = storage.getFilePath(rawWavRel);
  const fitWavAbs = storage.getFilePath(fitWavRel);

  await synthesizeDubbedSegmentAudio({
    text: nextText,
    targetLanguage: config.targetLanguage,
    outputWavPath: rawWavAbs,
    speaker: sp,
    voiceProfileId: sp?.voiceProfileId ?? target.voiceProfileId,
    providerId: config.providerId ?? 'auto',
    signal,
  });

  const clipDuration = Math.max(0.5, clip.endTime - clip.startTime);
  const prevEnd = idx > 0 ? list[idx - 1].syncedEndSec ?? list[idx - 1].endSec : 0;
  const slotStart = Math.max(prevEnd > 0 ? prevEnd + 0.04 : 0, target.startSec);
  const nextStart = idx + 1 < list.length ? list[idx + 1].startSec : clipDuration;
  const targetMaxSec = Math.max(0.35, Math.min(clipDuration - slotStart, nextStart - slotStart - 0.03));

  const fitted = await fitAudioSegmentToSlot({
    inputWavPath: rawWavAbs,
    outputWavPath: fitWavAbs,
    targetMaxSec,
    origDurationSec: target.origDurationSec,
  });
  await fs.promises.unlink(rawWavAbs).catch(() => undefined);

  list[idx] = {
    ...target,
    translatedText: nextText,
    synthesizedDurationSec: fitted.durationSec,
    appliedTempo: fitted.appliedTempo,
    syncedStartSec: Number(slotStart.toFixed(3)),
    syncedEndSec: Number(Math.min(clipDuration, slotStart + fitted.durationSec).toFixed(3)),
    status: 'regenerated',
  };

  const nextCfg: VoiceDubbingConfig = isDraft
    ? { ...config, draftSegments: list }
    : {
        ...config,
        undoStack: [...config.undoStack, makeDubbingSnapshot(config, 'Regenerar fala dublada')].slice(-15),
        redoStack: [],
        segments: list,
      };

  return remixExistingDubbingMaster({ clip, config: nextCfg, mediaPath });
}

export interface VoiceDubbingActionPayload {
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
  settings?: Partial<
    Pick<
      VoiceDubbingConfig,
      | 'enabled'
      | 'originalLanguage'
      | 'targetLanguage'
      | 'voiceProfile'
      | 'voiceCloning'
      | 'translationStyle'
      | 'preserveBackgroundMusic'
      | 'preserveOriginalAudio'
      | 'originalAudioMixLevel'
      | 'autoDuckMusic'
      | 'providerId'
    >
  >;
}

export async function applyVoiceDubbingAction(params: {
  clip: Clip;
  mediaPath: string;
  current: VoiceDubbingConfig;
  payload: VoiceDubbingActionPayload;
}): Promise<VoiceDubbingConfig> {
  const { clip, mediaPath, current, payload } = params;

  switch (payload.action) {
    case 'apply_draft': {
      const nextSegs = current.draftSegments?.length ? current.draftSegments : current.segments;
      return {
        ...current,
        enabled: nextSegs.length > 0,
        undoStack: current.segments.length
          ? [...current.undoStack, makeDubbingSnapshot(current, 'Aplicar dublagem')].slice(-15)
          : current.undoStack,
        redoStack: [],
        segments: nextSegs,
        draftSegments: undefined,
        hasPendingDraft: false,
      };
    }

    case 'discard_draft':
      return {
        ...current,
        draftSegments: undefined,
        hasPendingDraft: false,
      };

    case 'remove_dubbing':
      return {
        ...current,
        enabled: false,
        draftSegments: undefined,
        hasPendingDraft: false,
      };

    case 'grant_consent': {
      const granted = Boolean(payload.consentGranted);
      const now = new Date().toISOString();
      return {
        ...current,
        ownerConsentGranted: granted,
        ownerConsentAttestation:
          payload.consentAttestation?.trim() ||
          (granted
            ? 'Confirmo ser o proprietário da voz ou possuir autorização explícita para dublagem sintética.'
            : undefined),
        ownerConsentGrantedAt: granted ? now : undefined,
        speakers: current.speakers.map((sp) => ({
          ...sp,
          ownerAuthorized: granted && sp.useVoiceCloning,
        })),
      };
    }

    case 'update_speaker': {
      if (!payload.speakerId || !payload.speakerPatch) return current;
      const nextSpeakers = current.speakers.map((sp) => {
        if (sp.speakerId !== payload.speakerId) return sp;
        const nextProfileId = payload.speakerPatch?.voiceProfileId
          ? sanitizeVoiceProfileId(payload.speakerPatch.voiceProfileId)
          : sp.voiceProfileId;
        const profileMeta =
          VOICE_DUBBING_PROFILES.find((p) => p.id === nextProfileId) ?? VOICE_DUBBING_PROFILES[1];
        const nextCloning =
          typeof payload.speakerPatch?.useVoiceCloning === 'boolean'
            ? payload.speakerPatch.useVoiceCloning
            : sp.useVoiceCloning;
        return {
          ...sp,
          ...payload.speakerPatch,
          voiceProfileId: nextProfileId,
          useVoiceCloning: nextCloning,
          ownerAuthorized: Boolean(current.ownerConsentGranted && nextCloning),
          pitchScale: payload.speakerPatch?.pitchScale ?? profileMeta.pitchScale,
          timbrePreset: payload.speakerPatch?.timbrePreset ?? profileMeta.timbrePreset,
        };
      });
      return {
        ...current,
        speakers: nextSpeakers,
      };
    }

    case 'update_segment': {
      if (!payload.segmentId || !payload.segmentPatch) return current;
      const updateList = (list: DubbedDialogueSegment[]) =>
        list.map((seg) =>
          seg.id === payload.segmentId
            ? {
                ...seg,
                ...payload.segmentPatch,
              }
            : seg
        );
      if (current.hasPendingDraft && current.draftSegments?.length) {
        return {
          ...current,
          draftSegments: updateList(current.draftSegments),
        };
      }
      return {
        ...current,
        undoStack: [...current.undoStack, makeDubbingSnapshot(current, 'Editar fala dublada')].slice(-15),
        redoStack: [],
        segments: updateList(current.segments),
      };
    }

    case 'update_settings': {
      const s = payload.settings ?? {};
      const next = sanitizeVoiceDubbingConfig({
        ...current,
        ...s,
      });
      if (
        typeof s.preserveBackgroundMusic === 'boolean' ||
        typeof s.preserveOriginalAudio === 'boolean' ||
        typeof s.originalAudioMixLevel === 'number' ||
        typeof s.autoDuckMusic === 'boolean'
      ) {
        return remixExistingDubbingMaster({ clip, config: next, mediaPath });
      }
      return next;
    }

    case 'remix':
      return remixExistingDubbingMaster({ clip, config: current, mediaPath });

    case 'undo': {
      const prev = current.undoStack[current.undoStack.length - 1];
      if (!prev) return current;
      const nextCfg: VoiceDubbingConfig = {
        ...current,
        targetLanguage: prev.targetLanguage,
        translationStyle: prev.translationStyle,
        speakers: prev.speakers,
        segments: prev.segments,
        redoStack: [...current.redoStack, makeDubbingSnapshot(current, 'Refazer')].slice(-15),
        undoStack: current.undoStack.slice(0, -1),
      };
      return remixExistingDubbingMaster({ clip, config: nextCfg, mediaPath });
    }

    case 'redo': {
      const nextSnap = current.redoStack[current.redoStack.length - 1];
      if (!nextSnap) return current;
      const nextCfg: VoiceDubbingConfig = {
        ...current,
        targetLanguage: nextSnap.targetLanguage,
        translationStyle: nextSnap.translationStyle,
        speakers: nextSnap.speakers,
        segments: nextSnap.segments,
        undoStack: [...current.undoStack, makeDubbingSnapshot(current, 'Desfazer')].slice(-15),
        redoStack: current.redoStack.slice(0, -1),
      };
      return remixExistingDubbingMaster({ clip, config: nextCfg, mediaPath });
    }

    default:
      return current;
  }
}
