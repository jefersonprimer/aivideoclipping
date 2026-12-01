import crypto from 'crypto';
import { transcribeMediaRangeWithCache } from '../core/AudioTranscriptionService.ts';
import { resyncSegmentWords } from '../core/CaptionGenerationService.ts';
import { remapTranscriptWithSpeechCleanup } from '../speechcleanup/SpeechEditTimeline.ts';
import { getKeptIntervals, remapSegmentsAfterCuts } from '../talking/SmartCutEngine.ts';
import type {
  CaptionTranslationConfig,
  CaptionTranslationProgressEvent,
  CaptionTranslationSnapshot,
  CaptionTranslationStage,
  CaptionTranslationStyle,
  Clip,
  MediaFile,
  SpeechKeptInterval,
  Transcript,
  TranscriptSegment,
  TranslatedCaptionSegment,
} from '../types.ts';
import {
  normalizeLanguageCode,
  sanitizeCaptionStyle,
} from './LanguageCatalog.ts';
import { translateSegmentsContextually } from './TranslationProviderService.ts';

const activeCaptionControllers = new Map<string, AbortController>();
const captionListeners = new Map<string, Set<(ev: CaptionTranslationProgressEvent) => void>>();

export function emitCaptionTranslationProgress(ev: CaptionTranslationProgressEvent): void {
  const subs = captionListeners.get(ev.clipId);
  if (subs) subs.forEach((cb) => cb(ev));
}

export function subscribeCaptionTranslationProgress(
  clipId: string,
  cb: (ev: CaptionTranslationProgressEvent) => void
): () => void {
  let set = captionListeners.get(clipId);
  if (!set) {
    set = new Set();
    captionListeners.set(clipId, set);
  }
  set.add(cb);
  return () => {
    set?.delete(cb);
    if (set && set.size === 0) captionListeners.delete(clipId);
  };
}

export function registerCaptionTranslationTask(clipId: string): AbortController {
  activeCaptionControllers.get(clipId)?.abort();
  const controller = new AbortController();
  activeCaptionControllers.set(clipId, controller);
  return controller;
}

export function cancelCaptionTranslationTask(clipId: string): boolean {
  const c = activeCaptionControllers.get(clipId);
  if (!c) return false;
  c.abort();
  return true;
}

export function finishCaptionTranslationTask(clipId: string, controller: AbortController): void {
  if (activeCaptionControllers.get(clipId) === controller) {
    activeCaptionControllers.delete(clipId);
  }
}

export function createDefaultCaptionTranslationConfig(
  overrides?: Partial<CaptionTranslationConfig>
): CaptionTranslationConfig {
  return {
    enabled: Boolean(overrides?.enabled),
    originalLanguage: overrides?.originalLanguage ?? 'auto',
    detectedLanguage: overrides?.detectedLanguage,
    autoDetectLanguage: overrides?.autoDetectLanguage ?? true,
    targetLanguage: overrides?.targetLanguage
      ? normalizeLanguageCode(overrides.targetLanguage, 'en-US')
      : 'en-US',
    translationStyle: sanitizeCaptionStyle(overrides?.translationStyle),
    preserveCaptionStyle: overrides?.preserveCaptionStyle ?? true,
    sideBySideView: overrides?.sideBySideView ?? true,
    providerId: overrides?.providerId ?? 'auto',
    resolvedProvider: overrides?.resolvedProvider,
    segments: Array.isArray(overrides?.segments) ? overrides.segments : [],
    draftSegments: Array.isArray(overrides?.draftSegments) ? overrides.draftSegments : undefined,
    hasPendingDraft: Boolean(overrides?.hasPendingDraft),
    originalSegmentsSnapshot: Array.isArray(overrides?.originalSegmentsSnapshot)
      ? overrides.originalSegmentsSnapshot
      : [],
    undoStack: Array.isArray(overrides?.undoStack) ? overrides.undoStack.slice(-15) : [],
    redoStack: Array.isArray(overrides?.redoStack) ? overrides.redoStack.slice(-15) : [],
    status: overrides?.status ?? 'idle',
    progressPct: overrides?.progressPct ?? 0,
    progressStage: overrides?.progressStage ?? 'idle',
    progressMessage: overrides?.progressMessage,
    lastGeneratedAt: overrides?.lastGeneratedAt,
    error: overrides?.error,
  };
}

export function sanitizeTranslatedCaptionSegment(
  raw: Partial<TranslatedCaptionSegment>,
  idx = 0
): TranslatedCaptionSegment {
  const start = Math.max(0, Number(raw.start ?? 0));
  const end = Math.max(start + 0.1, Number(raw.end ?? start + 1));
  const translatedText = String(raw.translatedText ?? raw.originalText ?? '').trim();
  const baseSeg: TranscriptSegment = {
    id: String(raw.sourceSegmentId || raw.id || `seg-${idx + 1}`),
    start: Number(start.toFixed(3)),
    end: Number(end.toFixed(3)),
    text: translatedText,
    words: Array.isArray(raw.words) ? raw.words : [],
    speaker: raw.speaker,
    emojis: raw.emojis,
  };
  const synced = resyncSegmentWords(baseSeg);
  return {
    id: String(raw.id || `trcap-${crypto.randomUUID().slice(0, 8)}`),
    sourceSegmentId: String(raw.sourceSegmentId || synced.id),
    start: synced.start,
    end: synced.end,
    speaker: synced.speaker,
    originalText: String(raw.originalText ?? '').trim(),
    translatedText: synced.text,
    words: synced.words,
    emojis: synced.emojis,
    editedManually: Boolean(raw.editedManually),
  };
}

export function sanitizeCaptionTranslationConfig(
  raw?: Partial<CaptionTranslationConfig>
): CaptionTranslationConfig {
  const base = createDefaultCaptionTranslationConfig(raw);
  return {
    ...base,
    originalLanguage: base.originalLanguage || 'auto',
    targetLanguage: normalizeLanguageCode(base.targetLanguage, 'en-US'),
    translationStyle: sanitizeCaptionStyle(base.translationStyle),
    segments: (base.segments ?? []).map((s, i) => sanitizeTranslatedCaptionSegment(s, i)),
    draftSegments: base.draftSegments?.map((s, i) => sanitizeTranslatedCaptionSegment(s, i)),
  };
}

function makeSnapshot(config: CaptionTranslationConfig, label: string): CaptionTranslationSnapshot {
  return {
    id: `capsnap-${crypto.randomUUID().slice(0, 8)}`,
    label,
    createdAt: new Date().toISOString(),
    enabled: config.enabled,
    targetLanguage: config.targetLanguage,
    translationStyle: config.translationStyle,
    segments: config.segments.map((s) => ({ ...s, words: s.words.map((w) => ({ ...w })) })),
  };
}

export async function generateCaptionTranslationForClip(params: {
  clip: Clip;
  media: MediaFile;
  mediaPath: string;
  transcript?: Transcript | null;
  projectLanguage?: string;
  configOverride?: Partial<CaptionTranslationConfig>;
  applyImmediately?: boolean;
  signal?: AbortSignal;
  onProgress?: (stage: CaptionTranslationStage, pct: number, message: string) => void;
}): Promise<{
  config: CaptionTranslationConfig;
  transcriptUsed: Transcript | undefined;
}> {
  const {
    clip,
    media,
    mediaPath,
    projectLanguage = 'pt-BR',
    configOverride,
    applyImmediately = false,
    signal,
    onProgress,
  } = params;

  const base = sanitizeCaptionTranslationConfig({
    ...(clip.captionTranslation ?? createDefaultCaptionTranslationConfig()),
    ...(configOverride ?? {}),
  });

  if (!base.targetLanguage || base.targetLanguage === 'auto') {
    throw new Error('Selecione um idioma de destino válido para traduzir as legendas.');
  }

  let activeTranscript = params.transcript ?? undefined;
  let inRangeSegments = (activeTranscript?.segments ?? []).filter(
    (seg) => seg.end > clip.startTime && seg.start < clip.endTime
  );

  // Reuse cached transcript whenever available; transcribe missing range only if empty
  if (!inRangeSegments.length && media.hasAudio) {
    onProgress?.('detecting_language', 12, 'Reutilizando ou gerando transcrição base...');
    const txRes = await transcribeMediaRangeWithCache({
      projectId: clip.projectId,
      mediaId: clip.mediaId,
      mediaPath,
      hasAudio: media.hasAudio,
      language:
        base.autoDetectLanguage || base.originalLanguage === 'auto'
          ? projectLanguage
          : base.originalLanguage,
      startTime: clip.startTime,
      endTime: clip.endTime,
    });
    if (txRes.transcript) {
      activeTranscript = txRes.transcript;
      inRangeSegments = txRes.transcript.segments.filter(
        (seg) => seg.end > clip.startTime && seg.start < clip.endTime
      );
    }
  }

  if (!inRangeSegments.length) {
    throw new Error('Não há falas ou legendas transcritas dentro do intervalo deste corte.');
  }

  if (signal?.aborted) throw new Error('__TASK_CANCELLED__');

  onProgress?.('detecting_language', 28, 'Identificando idioma original e contexto das frases...');

  const txResult = await translateSegmentsContextually({
    segments: inRangeSegments,
    sourceLanguage: base.autoDetectLanguage ? 'auto' : base.originalLanguage,
    targetLanguage: base.targetLanguage,
    style: base.translationStyle,
    providerId: base.providerId ?? 'auto',
    signal,
    onProgress: (pct, msg) => onProgress?.('translating', Math.max(35, Math.min(82, pct)), msg),
  });

  if (signal?.aborted) throw new Error('__TASK_CANCELLED__');
  onProgress?.('aligning', 90, 'Sincronizando timestamps e estilo visual das legendas...');

  const translatedSegments: TranslatedCaptionSegment[] = inRangeSegments.map((seg, idx) => {
    const text = txResult.translatedTexts[idx] ?? seg.text;
    return sanitizeTranslatedCaptionSegment(
      {
        id: `trcap-${seg.id}`,
        sourceSegmentId: seg.id,
        start: seg.start,
        end: seg.end,
        speaker: seg.speaker ?? seg.speakers?.[0],
        originalText: seg.text,
        translatedText: text,
        emojis: seg.emojis,
        editedManually: false,
      },
      idx
    );
  });

  const snapshotOriginal =
    base.originalSegmentsSnapshot.length > 0
      ? base.originalSegmentsSnapshot
      : inRangeSegments.map((s) => ({
          ...s,
          words: (s.words ?? []).map((w) => ({ ...w })),
        }));

  const prevUndo = base.segments.length
    ? [...base.undoStack, makeSnapshot(base, `Tradução (${base.targetLanguage})`)].slice(-15)
    : base.undoStack;

  const updated: CaptionTranslationConfig = {
    ...base,
    enabled: applyImmediately ? true : base.enabled,
    detectedLanguage: txResult.detectedSourceLanguage,
    resolvedProvider: txResult.resolvedProvider,
    originalSegmentsSnapshot: snapshotOriginal,
    segments: applyImmediately ? translatedSegments : base.segments,
    draftSegments: applyImmediately ? undefined : translatedSegments,
    hasPendingDraft: !applyImmediately,
    undoStack: applyImmediately ? prevUndo : base.undoStack,
    redoStack: applyImmediately ? [] : base.redoStack,
    status: 'ready',
    progressStage: 'done',
    progressPct: 100,
    progressMessage: `${translatedSegments.length} legendas traduzidas (${base.targetLanguage}).`,
    lastGeneratedAt: new Date().toISOString(),
    error: undefined,
  };

  onProgress?.('done', 100, updated.progressMessage ?? 'Tradução concluída.');
  return { config: updated, transcriptUsed: activeTranscript };
}

export async function regenerateSingleCaptionSegment(params: {
  config: CaptionTranslationConfig;
  segmentId: string;
  signal?: AbortSignal;
}): Promise<CaptionTranslationConfig> {
  const { config, segmentId, signal } = params;
  const list =
    config.hasPendingDraft && config.draftSegments?.length
      ? config.draftSegments
      : config.segments;
  const idx = list.findIndex((s) => s.id === segmentId);
  if (idx === -1) return config;

  const segsForContext: TranscriptSegment[] = list.map((s) => ({
    id: s.sourceSegmentId,
    start: s.start,
    end: s.end,
    text: s.originalText,
    words: s.words,
    speaker: s.speaker,
  }));

  const res = await translateSegmentsContextually({
    segments: [segsForContext[idx]],
    sourceLanguage: config.autoDetectLanguage
      ? config.detectedLanguage ?? 'auto'
      : config.originalLanguage,
    targetLanguage: config.targetLanguage,
    style: config.translationStyle,
    providerId: config.providerId ?? 'auto',
    signal,
  });

  const nextSeg = sanitizeTranslatedCaptionSegment(
    {
      ...list[idx],
      translatedText: res.translatedTexts[0] ?? list[idx].translatedText,
      editedManually: false,
    },
    idx
  );

  const nextList = list.map((item, i) => (i === idx ? nextSeg : item));
  if (config.hasPendingDraft && config.draftSegments?.length) {
    return { ...config, draftSegments: nextList, resolvedProvider: res.resolvedProvider };
  }
  return {
    ...config,
    undoStack: [...config.undoStack, makeSnapshot(config, 'Regenerar frase')].slice(-15),
    redoStack: [],
    segments: nextList,
    resolvedProvider: res.resolvedProvider,
  };
}

export interface CaptionTranslationActionPayload {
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
  settings?: Partial<
    Pick<
      CaptionTranslationConfig,
      | 'enabled'
      | 'originalLanguage'
      | 'autoDetectLanguage'
      | 'targetLanguage'
      | 'translationStyle'
      | 'preserveCaptionStyle'
      | 'sideBySideView'
      | 'providerId'
    >
  >;
}

export function applyCaptionTranslationAction(
  current: CaptionTranslationConfig,
  payload: CaptionTranslationActionPayload
): CaptionTranslationConfig {
  switch (payload.action) {
    case 'apply_draft': {
      const nextSegs = current.draftSegments?.length ? current.draftSegments : current.segments;
      return {
        ...current,
        enabled: nextSegs.length > 0,
        undoStack: current.segments.length
          ? [...current.undoStack, makeSnapshot(current, 'Aplicar tradução')].slice(-15)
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

    case 'restore_original': {
      const restored = current.originalSegmentsSnapshot.map((s, idx) =>
        sanitizeTranslatedCaptionSegment(
          {
            id: `trcap-${s.id}`,
            sourceSegmentId: s.id,
            start: s.start,
            end: s.end,
            speaker: s.speaker ?? s.speakers?.[0],
            originalText: s.text,
            translatedText: s.text,
            emojis: s.emojis,
          },
          idx
        )
      );
      return {
        ...current,
        enabled: false,
        undoStack: [...current.undoStack, makeSnapshot(current, 'Restaurar legendas originais')].slice(-15),
        redoStack: [],
        segments: restored,
        draftSegments: undefined,
        hasPendingDraft: false,
      };
    }

    case 'update_segment': {
      if (!payload.segmentId || !payload.patch) return current;
      const updateList = (list: TranslatedCaptionSegment[]) =>
        list.map((seg, idx) =>
          seg.id === payload.segmentId
            ? sanitizeTranslatedCaptionSegment(
                {
                  ...seg,
                  ...payload.patch,
                  editedManually: true,
                },
                idx
              )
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
        undoStack: [...current.undoStack, makeSnapshot(current, 'Edição manual de legenda')].slice(-15),
        redoStack: [],
        segments: updateList(current.segments),
      };
    }

    case 'update_settings': {
      const s = payload.settings ?? {};
      return {
        ...current,
        enabled: s.enabled ?? current.enabled,
        originalLanguage: s.originalLanguage ?? current.originalLanguage,
        autoDetectLanguage: s.autoDetectLanguage ?? current.autoDetectLanguage,
        targetLanguage: s.targetLanguage
          ? normalizeLanguageCode(s.targetLanguage, current.targetLanguage)
          : current.targetLanguage,
        translationStyle: s.translationStyle
          ? sanitizeCaptionStyle(s.translationStyle)
          : current.translationStyle,
        preserveCaptionStyle: s.preserveCaptionStyle ?? current.preserveCaptionStyle,
        sideBySideView: s.sideBySideView ?? current.sideBySideView,
        providerId: s.providerId ?? current.providerId,
      };
    }

    case 'undo': {
      const prev = current.undoStack[current.undoStack.length - 1];
      if (!prev) return current;
      const inferredEnabled =
        prev.enabled ??
        (prev.segments.length > 0 &&
          prev.segments.some((s) => s.translatedText.trim() !== s.originalText.trim()));
      return {
        ...current,
        enabled: inferredEnabled,
        targetLanguage: prev.targetLanguage,
        translationStyle: prev.translationStyle,
        segments: prev.segments,
        redoStack: [...current.redoStack, makeSnapshot(current, 'Refazer')].slice(-15),
        undoStack: current.undoStack.slice(0, -1),
      };
    }

    case 'redo': {
      const next = current.redoStack[current.redoStack.length - 1];
      if (!next) return current;
      const inferredEnabled =
        next.enabled ??
        (next.segments.length > 0 &&
          next.segments.some((s) => s.translatedText.trim() !== s.originalText.trim()));
      return {
        ...current,
        enabled: inferredEnabled,
        targetLanguage: next.targetLanguage,
        translationStyle: next.translationStyle,
        segments: next.segments,
        undoStack: [...current.undoStack, makeSnapshot(current, 'Desfazer')].slice(-15),
        redoStack: current.redoStack.slice(0, -1),
      };
    }

    default:
      return current;
  }
}

/**
 * Resolves the active subtitle segments for clip preview/rendering:
 * Keeps audio untouched while swapping caption text/timestamps cleanly when Caption Translation is enabled.
 */
export function resolveClipExportTranscriptSegments(params: {
  clip: Clip;
  baseSegments: TranscriptSegment[];
  source?: 'auto' | 'translated' | 'original' | 'bilingual';
  language?: string;
}): TranscriptSegment[] {
  const { clip, baseSegments, source = 'auto', language } = params;
  const inRange = baseSegments.filter(
    (s) => s.end > clip.startTime && s.start < clip.endTime
  );

  if (source === 'original') {
    if (clip.captionTranslation?.originalSegmentsSnapshot?.length) {
      return clip.captionTranslation.originalSegmentsSnapshot;
    }
    return inRange;
  }

  const versionTranslation = language
    ? clip.localizedVersions?.[language]?.captionTranslation
    : undefined;

  const activeTranslated = versionTranslation?.segments?.length
    ? versionTranslation.segments
    : clip.captionTranslation?.enabled && clip.captionTranslation.segments.length > 0
      ? clip.captionTranslation.segments
      : clip.captionTranslation?.hasPendingDraft &&
          clip.captionTranslation.draftSegments?.length &&
          source === 'translated'
        ? clip.captionTranslation.draftSegments
        : null;

  if (!activeTranslated || !activeTranslated.length) {
    return inRange;
  }

  return activeTranslated.map((seg) => ({
    id: seg.sourceSegmentId || seg.id,
    start: seg.start,
    end: seg.end,
    speaker: seg.speaker,
    text:
      source === 'bilingual' && seg.originalText && seg.originalText !== seg.translatedText
        ? `${seg.translatedText}\n(${seg.originalText})`
        : seg.translatedText,
    words: seg.words,
    emojis: seg.emojis,
  }));
}

function formatSrtTimestamp(sec: number): string {
  const clamped = Math.max(0, sec);
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = Math.floor(clamped % 60);
  const ms = Math.round((clamped % 1) * 1000);
  const rollSec = ms >= 1000 ? 1 : 0;
  const finalMs = ms >= 1000 ? 0 : ms;
  const adj = clamped + rollSec;
  return `${String(Math.floor(adj / 3600)).padStart(2, '0')}:${String(Math.floor((adj % 3600) / 60)).padStart(2, '0')}:${String(Math.floor(adj % 60)).padStart(2, '0')},${String(finalMs).padStart(3, '0')}`;
}

function formatVttTimestamp(sec: number): string {
  return formatSrtTimestamp(sec).replace(',', '.');
}

function resolveRelativeSegmentsForExport(
  clip: Clip,
  baseSegments: TranscriptSegment[],
  source: 'auto' | 'translated' | 'original' | 'bilingual',
  language?: string
): Array<{ start: number; end: number; text: string }> {
  const chosen = resolveClipExportTranscriptSegments({
    clip,
    baseSegments,
    source,
    language,
  });

  const clipDur = Math.max(0.5, clip.endTime - clip.startTime);

  if (clip.talkingEdit?.smartCuts.enabled) {
    const kept = getKeptIntervals(clip.talkingEdit.smartCuts.segments, clipDur);
    const remapped = remapSegmentsAfterCuts(chosen, clip.startTime, clip.endTime, kept);
    return remapped.segments
      .map((s) => ({
        start: Math.max(0, s.start),
        end: Math.max(s.start + 0.1, s.end),
        text: s.text.trim(),
      }))
      .filter((s) => Boolean(s.text));
  }

  if (
    clip.speechCleanup?.enabled &&
    clip.speechCleanup.changes.some((c) => c.status === 'approved')
  ) {
    const sc = remapTranscriptWithSpeechCleanup({
      segments: chosen,
      clipStart: clip.startTime,
      clipEnd: clip.endTime,
      speechCleanup: clip.speechCleanup,
    });
    return sc.segments
      .map((s) => ({
        start: Math.max(0, s.start - clip.startTime),
        end: Math.max(s.start - clip.startTime + 0.1, s.end - clip.startTime),
        text: s.text.trim(),
      }))
      .filter((s) => Boolean(s.text));
  }

  return chosen
    .map((s) => ({
      start: Math.max(0, s.start - clip.startTime),
      end: Math.min(clipDur, Math.max(s.start - clip.startTime + 0.1, s.end - clip.startTime)),
      text: s.text.trim(),
    }))
    .filter((s) => Boolean(s.text) && s.end > s.start);
}

export function formatSubtitlesSrt(params: {
  clip: Clip;
  baseSegments: TranscriptSegment[];
  source?: 'auto' | 'translated' | 'original' | 'bilingual';
  language?: string;
}): string {
  const lines = resolveRelativeSegmentsForExport(
    params.clip,
    params.baseSegments,
    params.source ?? 'auto',
    params.language
  );
  if (!lines.length) return '';
  return lines
    .map(
      (item, idx) =>
        `${idx + 1}\n${formatSrtTimestamp(item.start)} --> ${formatSrtTimestamp(item.end)}\n${item.text}\n`
    )
    .join('\n');
}

export function formatSubtitlesVtt(params: {
  clip: Clip;
  baseSegments: TranscriptSegment[];
  source?: 'auto' | 'translated' | 'original' | 'bilingual';
  language?: string;
}): string {
  const lines = resolveRelativeSegmentsForExport(
    params.clip,
    params.baseSegments,
    params.source ?? 'auto',
    params.language
  );
  const body = lines
    .map(
      (item, idx) =>
        `${idx + 1}\n${formatVttTimestamp(item.start)} --> ${formatVttTimestamp(item.end)}\n${item.text}\n`
    )
    .join('\n');
  return `WEBVTT\n\n${body}`;
}

export function buildSpeechKeptIdentity(clipDuration: number): SpeechKeptInterval[] {
  return [
    {
      sourceStart: 0,
      sourceEnd: clipDuration,
      editedStart: 0,
      editedEnd: clipDuration,
    },
  ];
}
