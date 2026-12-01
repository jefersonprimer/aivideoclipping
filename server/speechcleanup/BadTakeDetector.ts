import crypto from 'crypto';
import type { SpeechCleanupChange, TranscriptSegment } from '../types.ts';

const RESTART_MARKERS_REGEX =
  /\b(espera(?: aí)?|errei|deixa eu (?:começar|recomeçar|repetir|falar) de novo|vou (?:começar|recomeçar|repetir) de novo|corta essa(?: parte)?|vamos (?:de novo|repetir)|desculpa[, ]+de novo|wait[, ]+let me (?:start|do) (?:over|again)|sorry[, ]+let me (?:restart|redo)|start over|voy a empezar de nuevo)\b/i;

const FILLER_STRIP_REGEX =
  /\b(ah|ahn|uh|uhm|hum|hmm|é|né|tipo|então|assim|basicamente|um|er|erm|like|basically|eh|este|pues)\b/gi;

function tokenizeContent(text: string): string[] {
  return text
    .toLowerCase()
    .replace(FILLER_STRIP_REGEX, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

function jaccardAndPrefixScore(aTokens: string[], bTokens: string[]): {
  jaccard: number;
  prefixMatchCount: number;
  containment: number;
} {
  if (!aTokens.length || !bTokens.length) {
    return { jaccard: 0, prefixMatchCount: 0, containment: 0 };
  }
  const setA = new Set(aTokens);
  const setB = new Set(bTokens);
  let intersection = 0;
  for (const t of setA) {
    if (setB.has(t)) intersection++;
  }
  const union = new Set([...setA, ...setB]).size;
  let prefixMatchCount = 0;
  const minLen = Math.min(aTokens.length, bTokens.length);
  for (let i = 0; i < minLen; i++) {
    if (aTokens[i] === bTokens[i]) prefixMatchCount++;
    else break;
  }
  return {
    jaccard: union > 0 ? intersection / union : 0,
    prefixMatchCount,
    containment: setA.size > 0 ? intersection / setA.size : 0,
  };
}

function isMultiSpeakerConflict(
  segA: TranscriptSegment,
  segB?: TranscriptSegment
): boolean {
  if (segA.speakers && segA.speakers.length > 1) return true;
  if (segB) {
    if (segB.speakers && segB.speakers.length > 1) return true;
    if (segA.speaker && segB.speaker && segA.speaker !== segB.speaker) return true;
  }
  return false;
}

export function detectBadTakesForSpeechCleanup(params: {
  clipStart: number;
  clipEnd: number;
  segments: TranscriptSegment[];
  language?: string;
}): {
  changes: SpeechCleanupChange[];
  overlapProtectedCount: number;
} {
  const { clipStart, clipEnd, segments, language = 'pt-BR' } = params;
  const duration = Math.max(0.5, clipEnd - clipStart);

  const inRange = segments
    .filter((s) => s.end > clipStart && s.start < clipEnd && s.text.trim().length > 0)
    .sort((a, b) => a.start - b.start);

  const changes: SpeechCleanupChange[] = [];
  const claimedIds = new Set<string>();
  let overlapProtectedCount = 0;

  for (let i = 0; i < inRange.length; i++) {
    const seg = inRange[i];
    if (claimedIds.has(seg.id)) continue;

    const relStart = Number(Math.max(0, seg.start - clipStart).toFixed(3));
    const relEnd = Number(Math.min(duration, seg.end - clipStart).toFixed(3));
    if (relEnd - relStart < 0.25) continue;

    const trimmed = seg.text.trim();
    const nextSeg = inRange[i + 1];

    // 1. Explicit restart phrase ("não, espera, errei, vou começar de novo")
    if (RESTART_MARKERS_REGEX.test(trimmed)) {
      if (seg.speakers && seg.speakers.length > 1) {
        overlapProtectedCount++;
        continue;
      }

      // Check if next segment is from same speaker restarting cleanly
      const match = trimmed.match(RESTART_MARKERS_REGEX);
      const markerText = match?.[0] ?? 'reinício de frase';
      claimedIds.add(seg.id);
      changes.push({
        id: `sc-take-${crypto.randomUUID().slice(0, 6)}`,
        type: 'bad_take',
        subType: 'explicit_restart',
        originalStartSec: relStart,
        originalEndSec: relEnd,
        durationSec: Number((relEnd - relStart).toFixed(3)),
        originalText: trimmed,
        resultingText: nextSeg ? `[mantido take final: "${nextSeg.text.trim().slice(0, 64)}"]` : '[take descartado]',
        reason: `Tentativa interrompida com marcador de regravação ("${markerText}")`,
        confidence: 0.93,
        status: 'approved',
        needsUserApproval: false,
        segmentId: seg.id,
        speaker: seg.speaker,
        language,
      });
      continue;
    }

    if (!nextSeg || claimedIds.has(nextSeg.id)) continue;

    // Protect speaker turns in podcasts / interviews
    if (isMultiSpeakerConflict(seg, nextSeg)) {
      if (seg.speakers && seg.speakers.length > 1) overlapProtectedCount++;
      continue;
    }

    const gapBetween = nextSeg.start - seg.end;
    if (gapBetween > 5.0) continue;

    const tokensA = tokenizeContent(trimmed);
    const tokensB = tokenizeContent(nextSeg.text);
    if (!tokensA.length || !tokensB.length) continue;

    const { jaccard, prefixMatchCount, containment } = jaccardAndPrefixScore(tokensA, tokensB);
    const endsAborted = /(?:\.\.\.|…|-|—)$/.test(trimmed);
    const lacksTerminalPunct = !/[.!?]$/.test(trimmed);
    const nextIsLongerOrComplete =
      tokensB.length > tokensA.length || /[.!?]$/.test(nextSeg.text.trim());

    // 2. False start / aborted sentence followed immediately by complete re-take
    const isStrongFalseStart =
      (endsAborted || (lacksTerminalPunct && tokensA.length <= 6)) &&
      nextIsLongerOrComplete &&
      (prefixMatchCount >= 2 || (prefixMatchCount >= 1 && containment >= 0.65));

    // 3. Repeated full explanation / second take where the final version supersedes the earlier one
    const isDuplicateTake =
      jaccard >= 0.68 ||
      (containment >= 0.78 && tokensA.length >= 3 && tokensB.length >= tokensA.length);

    if (isStrongFalseStart) {
      claimedIds.add(seg.id);
      changes.push({
        id: `sc-take-${crypto.randomUUID().slice(0, 6)}`,
        type: 'bad_take',
        subType: 'aborted_false_start',
        originalStartSec: relStart,
        originalEndSec: relEnd,
        durationSec: Number((relEnd - relStart).toFixed(3)),
        originalText: trimmed,
        resultingText: `[mantido take completo: "${nextSeg.text.trim().slice(0, 72)}"]`,
        reason: 'Início de frase interrompido seguido de regravação completa',
        confidence: 0.88,
        status: 'approved',
        needsUserApproval: false,
        segmentId: seg.id,
        speaker: seg.speaker,
        language,
      });
    } else if (isDuplicateTake) {
      claimedIds.add(seg.id);
      // If both versions look complete and reasonably long without obvious truncation,
      // flag as pending so intentional emphasis isn't lost blindly.
      const clearImprovement =
        endsAborted ||
        tokensB.length >= tokensA.length + 2 ||
        FILLER_STRIP_REGEX.test(trimmed);
      FILLER_STRIP_REGEX.lastIndex = 0;

      changes.push({
        id: `sc-take-${crypto.randomUUID().slice(0, 6)}`,
        type: 'bad_take',
        subType: clearImprovement ? 'repeated_take' : 'ambiguous_repetition',
        originalStartSec: relStart,
        originalEndSec: relEnd,
        durationSec: Number((relEnd - relStart).toFixed(3)),
        originalText: trimmed,
        resultingText: `[mantido take final: "${nextSeg.text.trim().slice(0, 72)}"]`,
        reason: clearImprovement
          ? 'Repetição da mesma fala — mantendo versão final mais limpa'
          : 'Frase semelhante repetida — revise para confirmar se não é ênfase intencional',
        confidence: clearImprovement ? 0.84 : 0.58,
        status: clearImprovement ? 'approved' : 'pending',
        needsUserApproval: !clearImprovement,
        segmentId: seg.id,
        speaker: seg.speaker,
        language,
      });
    }
  }

  return {
    changes,
    overlapProtectedCount,
  };
}
