import crypto from 'crypto';
import { detectAudioEvents } from '../core/AudioTranscriptionService.ts';
import type {
  SpeechCleanupChange,
  SpeechCleanupConfig,
  TranscriptSegment,
} from '../types.ts';
import { detectBadTakesForSpeechCleanup } from './BadTakeDetector.ts';
import { detectFillersForSpeechCleanup } from './FillerWordDetector.ts';
import { detectPausesForSpeechCleanup } from './PauseDetectionService.ts';
import { buildSpeechKeptIntervals, computeSpeechCleanupStats } from './SpeechEditTimeline.ts';
import { createDefaultSpeechCleanupConfig } from './TranscriptChangeTracker.ts';

export interface SpeechCleanupProgressEvent {
  progressPct: number;
  stage: 'audio' | 'pauses' | 'fillers' | 'bad_takes' | 'timeline' | 'done';
  message: string;
}

export async function analyzeSpeechCleanupForClip(params: {
  mediaPath: string;
  hasAudio: boolean;
  clipStart: number;
  clipEnd: number;
  language?: string;
  segments: TranscriptSegment[];
  config?: Partial<SpeechCleanupConfig>;
  onProgress?: (event: SpeechCleanupProgressEvent) => void;
}): Promise<SpeechCleanupConfig> {
  const {
    mediaPath,
    hasAudio,
    clipStart,
    clipEnd,
    language = 'pt-BR',
    segments,
    config,
    onProgress,
  } = params;

  const clipDuration = Math.max(0.5, clipEnd - clipStart);
  const base = createDefaultSpeechCleanupConfig(clipDuration, {
    ...(config ?? {}),
    enabled: config?.enabled ?? true,
  });

  onProgress?.({
    progressPct: 12,
    stage: 'audio',
    message: 'Analisando assinatura acústica e ruído de fundo...',
  });

  let baselineRmsDb = -26;
  let noisyAudioDetected = false;
  let audioTimeline;

  if (hasAudio && mediaPath) {
    try {
      audioTimeline = await detectAudioEvents(mediaPath, clipStart, clipDuration, hasAudio);
      baselineRmsDb = audioTimeline.baselineRmsDb;
      noisyAudioDetected =
        baselineRmsDb > -23 ||
        audioTimeline.events.filter((e) => e.rmsDb > -22).length > clipDuration * 0.7;
    } catch {
      // Fall back silently to transcript-driven timing if media probe fails
    }
  }

  let pauseChanges: SpeechCleanupChange[] = [];
  let overlapProtectedCount = 0;
  let preservedCount = 0;

  if (base.shortenPauses && base.pauseMode !== 'off') {
    onProgress?.({
      progressPct: 35,
      stage: 'pauses',
      message: 'Detectando pausas excessivas e protegendo respirações naturais...',
    });

    const pauseRes = await detectPausesForSpeechCleanup({
      mediaPath,
      hasAudio,
      clipStart,
      clipEnd,
      baselineRmsDb,
      audio: audioTimeline,
      segments,
      pauseMode: base.pauseMode,
      minSilenceSec: base.minSilenceSec,
      noisyAudio: noisyAudioDetected,
    });
    pauseChanges = pauseRes.changes;
    overlapProtectedCount += pauseRes.overlapProtectedCount;
    preservedCount += pauseRes.preservedCount;
  }

  let badTakeChanges: SpeechCleanupChange[] = [];
  if (base.removeBadTakes) {
    onProgress?.({
      progressPct: 60,
      stage: 'bad_takes',
      message: 'Identificando reinícios de frase e tentativas ruins de gravação...',
    });

    const badTakeRes = detectBadTakesForSpeechCleanup({
      clipStart,
      clipEnd,
      segments,
      language,
    });
    badTakeChanges = badTakeRes.changes;
    overlapProtectedCount += badTakeRes.overlapProtectedCount;
  }

  let fillerChanges: SpeechCleanupChange[] = [];
  if (base.cleanFillerWords) {
    onProgress?.({
      progressPct: 80,
      stage: 'fillers',
      message: 'Analisando vícios de linguagem e repetições involuntárias...',
    });

    const fillerRes = detectFillersForSpeechCleanup({
      clipStart,
      clipEnd,
      segments,
      language,
      categories: base.fillerCategories,
      noisyAudio: noisyAudioDetected,
    });
    fillerChanges = fillerRes.changes;
    overlapProtectedCount += fillerRes.overlapProtectedCount;
    preservedCount += fillerRes.preservedCount;
  }

  onProgress?.({
    progressPct: 95,
    stage: 'timeline',
    message: 'Construindo timeline não destrutiva e rastreamento de alterações...',
  });

  // Merge non-overlapping changes: bad takes take precedence over nested fillers/pauses
  const badTakeApprovedRanges = badTakeChanges
    .filter((c) => c.status === 'approved')
    .map((c) => ({ s: c.originalStartSec, e: c.originalEndSec }));

  const filteredFillers = fillerChanges.filter(
    (f) =>
      !badTakeApprovedRanges.some(
        (bt) => f.originalStartSec >= bt.s - 0.05 && f.originalEndSec <= bt.e + 0.05
      )
  );

  const combinedRaw = [...badTakeChanges, ...filteredFillers, ...pauseChanges].sort(
    (a, b) => a.originalStartSec - b.originalStartSec
  );

  // Ensure approved cuts never overlap each other
  const mergedChanges: SpeechCleanupChange[] = [];
  for (const item of combinedRaw) {
    const prevApproved = [...mergedChanges]
      .reverse()
      .find((m) => m.status === 'approved');
    if (
      item.status === 'approved' &&
      prevApproved &&
      item.originalStartSec < prevApproved.originalEndSec - 0.02
    ) {
      // Keep higher-priority change, skip redundant overlapping cut
      continue;
    }
    mergedChanges.push(item);
  }

  const keptIntervals = buildSpeechKeptIntervals(mergedChanges, clipDuration);
  const stats = computeSpeechCleanupStats({
    changes: mergedChanges,
    keptIntervals,
    clipDurationSec: clipDuration,
    overlapProtectedCount,
    noisyAudioDetected,
    audioBaselineDb: Number(baselineRmsDb.toFixed(1)),
  });
  stats.preservedCount += preservedCount;

  // Preserve previous statuses in undo stack if re-analyzing
  const nextUndo = [...base.undoStack];
  if (base.changes.length > 0) {
    const prevStatuses: Record<string, SpeechCleanupChange['status']> = {};
    for (const c of base.changes) prevStatuses[c.id] = c.status;
    nextUndo.push({
      id: `snap-${crypto.randomUUID().slice(0, 8)}`,
      label: 'Análise anterior',
      createdAt: new Date().toISOString(),
      statuses: prevStatuses,
    });
  }

  onProgress?.({
    progressPct: 100,
    stage: 'done',
    message: 'Limpeza de fala concluída.',
  });

  return {
    ...base,
    enabled: true,
    changes: mergedChanges,
    keptIntervals,
    stats,
    undoStack: nextUndo.slice(-30),
    redoStack: [],
    status: 'ready',
    progressPct: 100,
    progressMessage: 'Limpeza de fala concluída.',
    lastAppliedAt: new Date().toISOString(),
  };
}
