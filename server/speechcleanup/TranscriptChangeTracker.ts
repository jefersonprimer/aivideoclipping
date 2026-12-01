import crypto from 'crypto';
import type {
  Clip,
  SpeechCleanupChange,
  SpeechCleanupChangeStatus,
  SpeechCleanupConfig,
  SpeechCleanupFillerCategories,
  SpeechCleanupPauseMode,
  SpeechCleanupSnapshot,
  TranscriptSegment,
} from '../types.ts';
import { buildSpeechKeptIntervals, computeSpeechCleanupStats } from './SpeechEditTimeline.ts';

export type SpeechCleanupActionType =
  | 'approve'
  | 'reject'
  | 'restore'
  | 'accept_all'
  | 'reject_all'
  | 'accept_selected'
  | 'restore_original'
  | 'undo'
  | 'redo';

export const DEFAULT_FILLER_CATEGORIES: SpeechCleanupFillerCategories = {
  hesitations: true,
  discourseMarkers: true,
  repetitions: true,
  falseStarts: true,
};

export function createDefaultSpeechCleanupConfig(
  clipDurationSec: number = 30,
  partial?: Partial<SpeechCleanupConfig>
): SpeechCleanupConfig {
  const safeDur = Math.max(0.5, Number.isFinite(clipDurationSec) ? clipDurationSec : 30);
  const pauseMode: SpeechCleanupPauseMode = ['off', 'light', 'balanced', 'aggressive'].includes(
    String(partial?.pauseMode)
  )
    ? (partial!.pauseMode as SpeechCleanupPauseMode)
    : 'balanced';

  const changes: SpeechCleanupChange[] = Array.isArray(partial?.changes)
    ? partial!.changes.map((c) => ({
        id: String(c.id || `sc-${crypto.randomUUID().slice(0, 6)}`),
        type:
          c.type === 'pause' || c.type === 'bad_take' || c.type === 'filler'
            ? c.type
            : 'filler',
        subType: String(c.subType || 'general'),
        originalStartSec: Math.max(0, Number(c.originalStartSec) || 0),
        originalEndSec: Math.max(0.05, Number(c.originalEndSec) || 0.1),
        durationSec: Math.max(0.01, Number(c.durationSec) || 0.1),
        originalText: String(c.originalText || ''),
        resultingText: String(c.resultingText || ''),
        reason: String(c.reason || ''),
        confidence: Math.max(0, Math.min(1, Number(c.confidence) || 0.8)),
        status: ['approved', 'rejected', 'pending', 'restored'].includes(String(c.status))
          ? (c.status as SpeechCleanupChangeStatus)
          : 'pending',
        needsUserApproval: Boolean(c.needsUserApproval),
        protectedReason: c.protectedReason ? String(c.protectedReason) : undefined,
        segmentId: c.segmentId ? String(c.segmentId) : undefined,
        speaker: c.speaker ? String(c.speaker) : undefined,
        language: c.language ? String(c.language) : undefined,
      }))
    : [];

  const keptIntervals =
    changes.length > 0
      ? buildSpeechKeptIntervals(changes, safeDur)
      : [{ sourceStart: 0, sourceEnd: safeDur, editedStart: 0, editedEnd: safeDur }];

  const stats = computeSpeechCleanupStats({
    changes,
    keptIntervals,
    clipDurationSec: safeDur,
    overlapProtectedCount: partial?.stats?.overlapProtectedCount ?? 0,
    noisyAudioDetected: Boolean(partial?.stats?.noisyAudioDetected),
    audioBaselineDb: partial?.stats?.audioBaselineDb,
  });

  return {
    enabled: partial?.enabled ?? false,
    shortenPauses: partial?.shortenPauses ?? true,
    pauseMode,
    minSilenceSec: Math.max(0.25, Math.min(2.5, Number(partial?.minSilenceSec) || 0.55)),
    softTransitions: partial?.softTransitions ?? true,
    cleanFillerWords: partial?.cleanFillerWords ?? true,
    fillerCategories: {
      hesitations: partial?.fillerCategories?.hesitations ?? DEFAULT_FILLER_CATEGORIES.hesitations,
      discourseMarkers:
        partial?.fillerCategories?.discourseMarkers ?? DEFAULT_FILLER_CATEGORIES.discourseMarkers,
      repetitions: partial?.fillerCategories?.repetitions ?? DEFAULT_FILLER_CATEGORIES.repetitions,
      falseStarts: partial?.fillerCategories?.falseStarts ?? DEFAULT_FILLER_CATEGORIES.falseStarts,
    },
    removeBadTakes: partial?.removeBadTakes ?? true,
    hideChangesInTranscript: Boolean(partial?.hideChangesInTranscript),
    audioNoiseCleanup: partial?.audioNoiseCleanup ?? true,
    audioNoiseMode:
      partial?.audioNoiseMode === 'noise_only' ? 'noise_only' : 'pauses_and_noise',
    changes,
    keptIntervals,
    stats,
    undoStack: Array.isArray(partial?.undoStack) ? partial!.undoStack.slice(-30) : [],
    redoStack: Array.isArray(partial?.redoStack) ? partial!.redoStack.slice(-30) : [],
    status: ['idle', 'analyzing', 'ready', 'error'].includes(String(partial?.status))
      ? (partial!.status as SpeechCleanupConfig['status'])
      : 'idle',
    progressPct: typeof partial?.progressPct === 'number' ? partial.progressPct : undefined,
    progressMessage: partial?.progressMessage,
    lastAppliedAt: partial?.lastAppliedAt,
  };
}

function captureSnapshot(changes: SpeechCleanupChange[], label: string): SpeechCleanupSnapshot {
  const statuses: Record<string, SpeechCleanupChangeStatus> = {};
  for (const c of changes) {
    statuses[c.id] = c.status;
  }
  return {
    id: `snap-${crypto.randomUUID().slice(0, 8)}`,
    label,
    createdAt: new Date().toISOString(),
    statuses,
  };
}

function applyStatusSnapshot(
  changes: SpeechCleanupChange[],
  snapshot: SpeechCleanupSnapshot
): SpeechCleanupChange[] {
  return changes.map((c) => ({
    ...c,
    status: snapshot.statuses[c.id] ?? c.status,
  }));
}

export function applySpeechCleanupAction(params: {
  config: SpeechCleanupConfig;
  clipDurationSec: number;
  action: SpeechCleanupActionType;
  changeIds?: string[];
}): SpeechCleanupConfig {
  const { config, clipDurationSec, action, changeIds = [] } = params;
  const targetSet = new Set(changeIds);
  let nextChanges = config.changes.map((c) => ({ ...c }));
  let nextUndo = [...config.undoStack];
  let nextRedo = [...config.redoStack];

  if (action === 'undo') {
    const prevSnap = nextUndo.pop();
    if (!prevSnap) return config;
    nextRedo.push(captureSnapshot(nextChanges, 'Refazer alteração'));
    nextChanges = applyStatusSnapshot(nextChanges, prevSnap);
  } else if (action === 'redo') {
    const nextSnap = nextRedo.pop();
    if (!nextSnap) return config;
    nextUndo.push(captureSnapshot(nextChanges, 'Desfazer alteração'));
    nextChanges = applyStatusSnapshot(nextChanges, nextSnap);
  } else {
    const labelMap: Record<string, string> = {
      approve: 'Aprovar ajuste',
      reject: 'Rejeitar ajuste',
      restore: 'Restaurar trecho',
      accept_all: 'Aceitar todas as sugestões',
      reject_all: 'Rejeitar todas as sugestões',
      accept_selected: 'Aceitar selecionados',
      restore_original: 'Restaurar versão original',
    };
    nextUndo.push(captureSnapshot(nextChanges, labelMap[action] || 'Edição'));
    if (nextUndo.length > 30) nextUndo = nextUndo.slice(-30);
    nextRedo = [];

    if (action === 'accept_all') {
      nextChanges = nextChanges.map((c) =>
        c.protectedReason ? c : { ...c, status: 'approved' as const }
      );
    } else if (action === 'reject_all') {
      nextChanges = nextChanges.map((c) => ({ ...c, status: 'rejected' as const }));
    } else if (action === 'restore_original') {
      nextChanges = nextChanges.map((c) => ({ ...c, status: 'restored' as const }));
    } else if (action === 'accept_selected') {
      nextChanges = nextChanges.map((c) =>
        targetSet.has(c.id) ? { ...c, status: 'approved' as const } : c
      );
    } else if (action === 'approve') {
      nextChanges = nextChanges.map((c) =>
        targetSet.has(c.id) ? { ...c, status: 'approved' as const } : c
      );
    } else if (action === 'reject') {
      nextChanges = nextChanges.map((c) =>
        targetSet.has(c.id) ? { ...c, status: 'rejected' as const } : c
      );
    } else if (action === 'restore') {
      nextChanges = nextChanges.map((c) =>
        targetSet.has(c.id) ? { ...c, status: 'restored' as const } : c
      );
    }
  }

  const keptIntervals = buildSpeechKeptIntervals(nextChanges, clipDurationSec);
  const stats = computeSpeechCleanupStats({
    changes: nextChanges,
    keptIntervals,
    clipDurationSec,
    overlapProtectedCount: config.stats.overlapProtectedCount,
    noisyAudioDetected: config.stats.noisyAudioDetected,
    audioBaselineDb: config.stats.audioBaselineDb,
  });

  const hasAnyApproved = nextChanges.some((c) => c.status === 'approved');
  return {
    ...config,
    enabled: action === 'restore_original' ? false : hasAnyApproved || config.enabled,
    changes: nextChanges,
    keptIntervals,
    stats,
    undoStack: nextUndo,
    redoStack: nextRedo,
    status: 'ready',
  };
}

export function buildTrackedTranscriptText(params: {
  segments: TranscriptSegment[];
  clipStart: number;
  clipEnd: number;
  speechCleanup?: SpeechCleanupConfig;
}): {
  originalText: string;
  cleanedText: string;
} {
  const { segments, clipStart, clipEnd, speechCleanup } = params;
  const inRange = segments
    .filter((s) => s.end > clipStart && s.start < clipEnd)
    .sort((a, b) => a.start - b.start);

  const originalText = inRange
    .map((s) => s.text.trim())
    .filter(Boolean)
    .join(' ');

  if (!speechCleanup || !speechCleanup.changes.some((c) => c.status === 'approved')) {
    return { originalText, cleanedText: originalText };
  }

  const approvedCuts = speechCleanup.changes.filter((c) => c.status === 'approved');
  const cleanedWords: string[] = [];

  for (const seg of inRange) {
    const relSegS = Math.max(0, seg.start - clipStart);
    const relSegE = Math.min(clipEnd - clipStart, seg.end - clipStart);
    const coveredByBadTake = approvedCuts.some(
      (c) =>
        c.type === 'bad_take' &&
        relSegS >= c.originalStartSec - 0.08 &&
        relSegE <= c.originalEndSec + 0.08
    );
    if (coveredByBadTake) continue;

    const words =
      seg.words && seg.words.length > 0
        ? seg.words
        : seg.text
            .trim()
            .split(/\s+/)
            .filter(Boolean)
            .map((w, idx, arr) => {
              const span = (seg.end - seg.start) / Math.max(1, arr.length);
              return { word: w, start: seg.start + idx * span, end: seg.start + (idx + 1) * span };
            });

    for (const w of words) {
      const relMid = (w.start + w.end) / 2 - clipStart;
      const cutHere = approvedCuts.some(
        (c) => c.type !== 'pause' && relMid >= c.originalStartSec - 0.02 && relMid <= c.originalEndSec + 0.02
      );
      if (!cutHere) cleanedWords.push(w.word);
    }
  }

  return {
    originalText,
    cleanedText: cleanedWords.join(' ').trim(),
  };
}

/**
 * Keeps TalkingEdit SmartCuts synced with SpeechCleanup when both exist on the same clip.
 */
export function syncTalkingEditFromSpeechCleanup(clip: Clip): void {
  if (!clip.talkingEdit || !clip.speechCleanup) return;
  const sc = clip.speechCleanup;
  const mappedSegments = sc.changes.map((c) => ({
    id: c.id,
    start: c.originalStartSec,
    end: c.originalEndSec,
    kind:
      c.type === 'pause'
        ? ('silence' as const)
        : c.type === 'bad_take'
          ? ('repetition' as const)
          : ('filler' as const),
    reason: c.reason,
    approved: c.status === 'approved',
  }));

  clip.talkingEdit.smartCuts = {
    ...clip.talkingEdit.smartCuts,
    enabled: sc.enabled && sc.keptIntervals.length > 0 && sc.changes.some((c) => c.status === 'approved'),
    mode:
      sc.pauseMode === 'light'
        ? 'light'
        : sc.pauseMode === 'aggressive'
          ? 'aggressive'
          : 'balanced',
    minSilenceSec: sc.minSilenceSec,
    softTransitions: sc.softTransitions,
    cutCount: sc.stats.removedPausesCount + sc.stats.removedFillersCount + sc.stats.removedBadTakesCount,
    savedSec: sc.stats.savedSec,
    segments: mappedSegments,
  };
}
