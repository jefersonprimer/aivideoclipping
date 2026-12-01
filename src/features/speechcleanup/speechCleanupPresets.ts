import type {
  SpeechCleanupChange,
  SpeechCleanupConfig,
  SpeechCleanupFillerCategories,
  SpeechCleanupPauseMode,
} from '../../types/studio';

export const DEFAULT_CLIENT_FILLER_CATEGORIES: SpeechCleanupFillerCategories = {
  hesitations: true,
  discourseMarkers: true,
  repetitions: true,
  falseStarts: true,
};

export const PAUSE_MODE_OPTIONS: Array<{
  id: SpeechCleanupPauseMode;
  label: string;
  hint: string;
}> = [
  { id: 'off', label: 'Desligado', hint: 'Não altera pausas' },
  { id: 'light', label: 'Leve', hint: 'Apenas silêncios longos' },
  { id: 'balanced', label: 'Equilibrado', hint: 'Ritmo natural fluido' },
  { id: 'aggressive', label: 'Intenso', hint: 'Cortes rápidos sem espaços' },
];

export const FILLER_CATEGORY_OPTIONS: Array<{
  key: keyof SpeechCleanupFillerCategories;
  label: string;
  examples: string;
}> = [
  { key: 'hesitations', label: 'Hesitações vocais', examples: 'é..., hum, ah, uh, um' },
  {
    key: 'discourseMarkers',
    label: 'Vícios de linguagem',
    examples: 'tipo, né, então, assim, basicamente',
  },
  { key: 'repetitions', label: 'Repetições involuntárias', examples: 'eu eu, que que, gaguejos' },
  { key: 'falseStarts', label: 'Falsos inícios', examples: 'tipo assim, quer dizer' },
];

export function buildClientSpeechCleanupConfig(
  clipDurationSec: number = 30,
  partial?: Partial<SpeechCleanupConfig>
): SpeechCleanupConfig {
  const safeDur = Math.max(0.5, Number.isFinite(clipDurationSec) ? clipDurationSec : 30);
  const changes: SpeechCleanupChange[] = Array.isArray(partial?.changes) ? partial!.changes : [];
  const totalCleanedSec =
    partial?.stats?.totalCleanedSec ??
    Math.max(
      0.5,
      safeDur -
        changes
          .filter((c) => c.status === 'approved')
          .reduce((acc, c) => acc + Math.max(0, c.originalEndSec - c.originalStartSec), 0)
    );

  return {
    enabled: partial?.enabled ?? false,
    shortenPauses: partial?.shortenPauses ?? true,
    pauseMode: partial?.pauseMode ?? 'balanced',
    minSilenceSec: Math.max(0.25, Math.min(2.5, Number(partial?.minSilenceSec) || 0.55)),
    softTransitions: partial?.softTransitions ?? true,
    cleanFillerWords: partial?.cleanFillerWords ?? true,
    fillerCategories: {
      ...DEFAULT_CLIENT_FILLER_CATEGORIES,
      ...(partial?.fillerCategories ?? {}),
    },
    removeBadTakes: partial?.removeBadTakes ?? true,
    hideChangesInTranscript: Boolean(partial?.hideChangesInTranscript),
    audioNoiseCleanup: partial?.audioNoiseCleanup ?? true,
    audioNoiseMode: partial?.audioNoiseMode ?? 'pauses_and_noise',
    changes,
    keptIntervals:
      partial?.keptIntervals && partial.keptIntervals.length > 0
        ? partial.keptIntervals
        : [{ sourceStart: 0, sourceEnd: safeDur, editedStart: 0, editedEnd: safeDur }],
    stats: partial?.stats ?? {
      totalOriginalSec: Number(safeDur.toFixed(2)),
      totalCleanedSec: Number(totalCleanedSec.toFixed(2)),
      savedSec: Number(Math.max(0, safeDur - totalCleanedSec).toFixed(2)),
      removedPausesCount: changes.filter((c) => c.type === 'pause' && c.status === 'approved').length,
      removedFillersCount: changes.filter((c) => c.type === 'filler' && c.status === 'approved').length,
      removedBadTakesCount: changes.filter((c) => c.type === 'bad_take' && c.status === 'approved').length,
      pendingApprovalCount: changes.filter((c) => c.status === 'pending').length,
      preservedCount: changes.filter((c) => c.status === 'rejected' || c.status === 'restored').length,
      overlapProtectedCount: 0,
      noisyAudioDetected: false,
    },
    undoStack: partial?.undoStack ?? [],
    redoStack: partial?.redoStack ?? [],
    status: partial?.status ?? 'idle',
    progressPct: partial?.progressPct,
    progressMessage: partial?.progressMessage,
    lastAppliedAt: partial?.lastAppliedAt,
  };
}
