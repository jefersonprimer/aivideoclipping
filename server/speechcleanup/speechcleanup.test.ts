import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { generateAssContent, probeVideo, renderClipVideo } from '../ffmpeg.ts';
import type { SubtitleStyle, TranscriptSegment } from '../types.ts';
import { detectBadTakesForSpeechCleanup } from './BadTakeDetector.ts';
import { detectFillersForSpeechCleanup } from './FillerWordDetector.ts';
import { detectPausesForSpeechCleanup } from './PauseDetectionService.ts';
import { analyzeSpeechCleanupForClip } from './SpeechCleanupAnalyzer.ts';
import {
  buildNonDestructiveCutConcatFilters,
  buildSpeechCleanupAudioFilters,
  resolveEffectiveKeptIntervals,
} from './SpeechCleanupRenderer.ts';
import {
  buildSpeechKeptIntervals,
  mapSourceTimeToEditedTime,
  remapTranscriptWithSpeechCleanup,
} from './SpeechEditTimeline.ts';
import {
  applySpeechCleanupAction,
  buildTrackedTranscriptText,
  createDefaultSpeechCleanupConfig,
} from './TranscriptChangeTracker.ts';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

const TEST_SUBTITLE_STYLE: SubtitleStyle = {
  enabled: true,
  presetId: 'karaoke-pro',
  fontFamily: 'DejaVu Sans',
  fontSize: 48,
  primaryColor: '#FFFFFF',
  highlightColor: '#FACC15',
  outlineColor: '#000000',
  backgroundBox: false,
  backgroundColor: '#09090B',
  position: 'bottom',
  wordHighlight: true,
  uppercase: false,
  animation: 'pop',
  letterSpacing: 0,
  outlineWidth: 4,
  shadowDepth: 2,
};

/**
 * Generates an MP4 with distinct voiced tone windows separated by real silence intervals:
 *  - [0.0..2.2] speech tone
 *  - [2.2..4.5] silence (2.3s long pause)
 *  - [4.5..6.8] speech tone
 *  - [6.8..7.1] short natural pause (0.30s)
 *  - [7.1..10.0] speech tone
 */
async function createSyntheticSpeechMp4(params: {
  outPath: string;
  durationSec?: number;
  withNoise?: boolean;
}) {
  const { outPath, durationSec = 10, withNoise = false } = params;
  const audioExpr = withNoise
    ? `0.24*sin(2*PI*340*t)*(1-between(t,2.2,4.5)*(1-between(t,6.8,7.1))) + 0.09*sin(2*PI*90*t)`
    : `0.22*sin(2*PI*340*t)*not(between(t,2.2,4.5))*not(between(t,6.8,7.1))`;

  await execFileAsync(
    FFMPEG_PATH,
    [
      '-y',
      '-f',
      'lavfi',
      '-i',
      `color=c=#0F172A:s=1280x720:r=24:d=${durationSec}`,
      '-f',
      'lavfi',
      '-i',
      `aevalsrc='${audioExpr}':d=${durationSec}:s=44100`,
      '-vf',
      'drawbox=x=iw*0.36:y=ih*0.2:w=iw*0.28:h=ih*0.42:color=#E2E8F0@0.85:t=fill',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-shortest',
      outPath,
    ],
    { maxBuffer: 1024 * 1024 * 12 }
  );
}

test('Scenario 1 & 2: Shorten Pauses modes (off/light/balanced/aggressive) & preservation of short natural/dramatic pauses', async () => {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'sc-pause-'));
  try {
    const mp4Path = path.join(tmpDir, 'pauses.mp4');
    await createSyntheticSpeechMp4({ outPath: mp4Path, durationSec: 10 });

    const segments: TranscriptSegment[] = [
      { id: 's1', start: 0.1, end: 2.1, text: 'Primeiro ponto importante da aula.', words: [] },
      { id: 's2', start: 4.6, end: 6.7, text: 'Agora veja o resultado prático?', words: [] },
      { id: 's3', start: 7.05, end: 9.8, text: 'Incrível como funciona!', words: [] },
    ];

    // Off mode must make zero pause changes
    const offRes = await detectPausesForSpeechCleanup({
      mediaPath: mp4Path,
      hasAudio: true,
      clipStart: 0,
      clipEnd: 10,
      segments,
      pauseMode: 'off',
      minSilenceSec: 0.55,
    });
    assert.equal(offRes.changes.length, 0);

    // Balanced mode removes long 2.3s silence (preserving small breathing margin) while keeping 0.3s short pause untouched
    const balRes = await detectPausesForSpeechCleanup({
      mediaPath: mp4Path,
      hasAudio: true,
      clipStart: 0,
      clipEnd: 10,
      segments,
      pauseMode: 'balanced',
      minSilenceSec: 0.6,
    });
    const approvedBal = balRes.changes.filter((c) => c.status === 'approved');
    assert.ok(approvedBal.length >= 1, 'Expected at least 1 long pause approved in balanced mode');
    assert.ok(
      approvedBal.some((c) => c.originalStartSec >= 1.9 && c.originalEndSec <= 4.6),
      'Expected cut inside the 2.2-4.5s silence'
    );
    // Dramatic pause after question ("Agora veja o resultado prático?") at ~6.8s must not be aggressively cut
    assert.ok(
      !approvedBal.some((c) => c.originalStartSec >= 6.6 && c.originalEndSec <= 7.2),
      'Short natural pause at 6.8-7.1s must be preserved'
    );

    // Light retains larger breathing room than aggressive
    const lightRes = await detectPausesForSpeechCleanup({
      mediaPath: mp4Path,
      hasAudio: true,
      clipStart: 0,
      clipEnd: 10,
      segments,
      pauseMode: 'light',
      minSilenceSec: 0.6,
    });
    const aggRes = await detectPausesForSpeechCleanup({
      mediaPath: mp4Path,
      hasAudio: true,
      clipStart: 0,
      clipEnd: 10,
      segments,
      pauseMode: 'aggressive',
      minSilenceSec: 0.4,
    });
    const lightSaved = lightRes.changes
      .filter((c) => c.status === 'approved')
      .reduce((acc, c) => acc + c.durationSec, 0);
    const aggSaved = aggRes.changes
      .filter((c) => c.status === 'approved')
      .reduce((acc, c) => acc + c.durationSec, 0);
    assert.ok(aggSaved >= lightSaved, `Expected aggressive (${aggSaved}) >= light (${lightSaved})`);
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Scenario 3: Heavy filler words (PT-BR & EN), category filtering & meaningful word protection', () => {
  const ptSegments: TranscriptSegment[] = [
    {
      id: 'f1',
      start: 0,
      end: 6,
      text: 'É... tipo, hum, eu acho que é importante entender um tipo de modelo, né, hoje.',
      words: [
        { word: 'É...', start: 0.1, end: 0.45 },
        { word: 'tipo,', start: 0.5, end: 0.8 },
        { word: 'hum,', start: 0.85, end: 1.15 },
        { word: 'eu', start: 1.2, end: 1.4 },
        { word: 'acho', start: 1.45, end: 1.7 },
        { word: 'que', start: 1.75, end: 1.9 },
        { word: 'é', start: 1.95, end: 2.1 },
        { word: 'importante', start: 2.15, end: 2.7 },
        { word: 'entender', start: 2.75, end: 3.2 },
        { word: 'um', start: 3.25, end: 3.4 },
        { word: 'tipo', start: 3.45, end: 3.7 },
        { word: 'de', start: 3.75, end: 3.9 },
        { word: 'modelo,', start: 3.95, end: 4.5 },
        { word: 'né,', start: 4.55, end: 4.9 },
        { word: 'hoje.', start: 4.95, end: 5.4 },
      ],
    },
  ];

  const allCats = detectFillersForSpeechCleanup({
    clipStart: 0,
    clipEnd: 6,
    segments: ptSegments,
    language: 'pt-BR',
    categories: { hesitations: true, discourseMarkers: true, repetitions: true, falseStarts: true },
  });

  const approvedWords = allCats.changes
    .filter((c) => c.status === 'approved')
    .map((c) => c.originalText.toLowerCase());
  assert.ok(
    approvedWords.some((w) => w.includes('hum')) &&
      approvedWords.some((w) => w.includes('tipo')) &&
      approvedWords.some((w) => w.includes('né')),
    `Should approve clear vocal hesitations and fillers, got: ${approvedWords.join(', ')}`
  );
  // Meaningful "é importante" and "um tipo de" must be preserved (rejected/protected, never approved)
  const cutMeaningful = allCats.changes.filter(
    (c) =>
      c.status === 'approved' &&
      c.originalStartSec >= 1.9 &&
      c.originalEndSec <= 4.0
  );
  assert.equal(cutMeaningful.length, 0, 'Contextual "é importante" and "tipo de" must NOT be removed');

  // Category filter check: disable discourseMarkers, keep hesitations
  const hesOnly = detectFillersForSpeechCleanup({
    clipStart: 0,
    clipEnd: 6,
    segments: ptSegments,
    language: 'pt-BR',
    categories: { hesitations: true, discourseMarkers: false, repetitions: true, falseStarts: false },
  });
  assert.ok(hesOnly.changes.every((c) => c.subType !== 'discourse_filler'));

  // English support
  const enSegments: TranscriptSegment[] = [
    {
      id: 'en1',
      start: 0,
      end: 4,
      text: 'Um, like, I like this design basically.',
      words: [
        { word: 'Um,', start: 0.1, end: 0.45 },
        { word: 'like,', start: 0.5, end: 0.85 },
        { word: 'I', start: 0.9, end: 1.05 },
        { word: 'like', start: 1.1, end: 1.45 },
        { word: 'this', start: 1.5, end: 1.8 },
        { word: 'design', start: 1.85, end: 2.35 },
        { word: 'basically.', start: 2.4, end: 3.1 },
      ],
    },
  ];
  const enRes = detectFillersForSpeechCleanup({
    clipStart: 0,
    clipEnd: 4,
    segments: enSegments,
    language: 'en-US',
    categories: { hesitations: true, discourseMarkers: true, repetitions: true, falseStarts: true },
  });
  assert.ok(enRes.changes.some((c) => c.status === 'approved' && /um/i.test(c.originalText)));
  // Verb "I like" must NOT be deleted
  assert.equal(
    enRes.changes.some(
      (c) => c.status === 'approved' && c.originalStartSec >= 1.05 && c.originalEndSec <= 1.5
    ),
    false
  );
});

test('Scenario 4: Involuntary stutters vs intentional rhetorical repetition ("muito muito")', () => {
  const segments: TranscriptSegment[] = [
    {
      id: 'r1',
      start: 0,
      end: 5,
      text: 'Eu eu quero falar que isso é muito muito importante.',
      words: [
        { word: 'Eu', start: 0.1, end: 0.35 },
        { word: 'eu', start: 0.4, end: 0.65 },
        { word: 'quero', start: 0.7, end: 1.0 },
        { word: 'falar', start: 1.05, end: 1.4 },
        { word: 'que', start: 1.45, end: 1.65 },
        { word: 'isso', start: 1.7, end: 1.95 },
        { word: 'é', start: 2.0, end: 2.15 },
        { word: 'muito', start: 2.2, end: 2.6 },
        { word: 'muito', start: 2.65, end: 3.05 },
        { word: 'importante.', start: 3.1, end: 3.9 },
      ],
    },
  ];

  const res = detectFillersForSpeechCleanup({
    clipStart: 0,
    clipEnd: 5,
    segments,
    language: 'pt-BR',
    categories: { hesitations: true, discourseMarkers: true, repetitions: true, falseStarts: true },
  });

  const stutter = res.changes.find((c) => /eu/i.test(c.originalText));
  assert.ok(stutter && stutter.status === 'approved', 'Involuntary stutter "eu eu" should be removed');

  const emphasis = res.changes.find((c) => /muito/i.test(c.originalText));
  assert.ok(emphasis && emphasis.status === 'pending' && emphasis.needsUserApproval, 'Intentional emphasis "muito muito" must be flagged as pending approval');
});

test('Scenario 5: Bad Takes detection — explicit restarts, multi-segment restart sequences, aborted starts & ambiguous repetitions', () => {
  const segments: TranscriptSegment[] = [
    {
      id: 'bt0',
      start: 0.2,
      end: 2.5,
      speaker: 'Host',
      text: 'Hoje vamos aprender a criar um aplicativo...',
      words: [],
    },
    {
      id: 'bt1',
      start: 2.7,
      end: 4.8,
      speaker: 'Host',
      text: 'Não, espera, errei. Vou começar de novo.',
      words: [],
    },
    {
      id: 'bt1_ok',
      start: 5.0,
      end: 8.2,
      speaker: 'Host',
      text: 'Hoje vou mostrar como criar um aplicativo profissional.',
      words: [],
    },
    {
      id: 'bt2',
      start: 10.6,
      end: 12.4,
      speaker: 'Host',
      text: 'O segredo da produtividade em equipe...',
      words: [],
    },
    {
      id: 'bt3',
      start: 12.6,
      end: 16.5,
      speaker: 'Host',
      text: 'O segredo da produtividade em equipe está na clareza das metas.',
      words: [],
    },
  ];

  const res = detectBadTakesForSpeechCleanup({
    clipStart: 0,
    clipEnd: 18,
    segments,
    language: 'pt-BR',
  });

  const approvedTakes = res.changes.filter((c) => c.status === 'approved');
  assert.equal(
    approvedTakes.length,
    3,
    `Expected Tentativa 1 (bt0), Interrupção (bt1), and aborted start (bt2) to be removed, got ${approvedTakes.length}`
  );
  assert.equal(approvedTakes[0].segmentId, 'bt0');
  assert.equal(approvedTakes[0].subType, 'aborted_false_start');
  assert.equal(approvedTakes[1].segmentId, 'bt1');
  assert.equal(approvedTakes[1].subType, 'explicit_restart');
  assert.equal(approvedTakes[2].segmentId, 'bt2');
  assert.equal(approvedTakes[2].subType, 'aborted_false_start');
  // Final clean versions must NOT be touched
  assert.equal(res.changes.some((c) => c.segmentId === 'bt1_ok' || c.segmentId === 'bt3'), false);
});

test('Scenario 6, 7, 8 & 10: Podcast (2 speakers), Interview, Educational & Overlapping Speech Protection', async () => {
  const segments: TranscriptSegment[] = [
    {
      id: 'p1',
      start: 0.2,
      end: 3.0,
      speaker: 'Host',
      text: 'Como você começou sua empresa de tecnologia?',
      words: [],
    },
    {
      id: 'p2',
      start: 3.2,
      end: 6.0,
      speaker: 'Guest',
      text: 'Como você começou sua empresa de tecnologia foi uma pergunta ótima.',
      words: [],
    },
    {
      id: 'p3',
      start: 6.1,
      end: 8.8,
      speaker: 'Host',
      speakers: ['Host', 'Guest'],
      text: 'É... hum... exato, concordo totalmente com você!',
      words: [
        { word: 'É...', start: 6.15, end: 6.4 },
        { word: 'hum...', start: 6.45, end: 6.7 },
        { word: 'exato,', start: 6.75, end: 7.2 },
        { word: 'concordo', start: 7.25, end: 7.8 },
        { word: 'totalmente', start: 7.85, end: 8.4 },
        { word: 'com', start: 8.45, end: 8.6 },
        { word: 'você!', start: 8.65, end: 8.8 },
      ],
    },
  ];

  const btRes = detectBadTakesForSpeechCleanup({
    clipStart: 0,
    clipEnd: 10,
    segments,
    language: 'pt-BR',
  });
  // Different speaker turn (Host -> Guest) must never be flagged as bad take
  assert.equal(btRes.changes.length, 0);

  const fullRes = await analyzeSpeechCleanupForClip({
    mediaPath: '',
    hasAudio: false,
    clipStart: 0,
    clipEnd: 10,
    language: 'pt-BR',
    segments,
    config: {
      enabled: true,
      shortenPauses: true,
      pauseMode: 'balanced',
      cleanFillerWords: true,
      removeBadTakes: true,
    },
  });

  // Overlapping speech on segment p3 must protect fillers rather than removing them
  assert.ok(fullRes.stats.overlapProtectedCount > 0, 'Simultaneous multi-speaker segment must be protected');
  assert.equal(
    fullRes.changes.some(
      (c) => c.status === 'approved' && c.originalStartSec >= 6.0 && c.originalEndSec <= 9.0
    ),
    false,
    'Approved cuts must NOT happen during overlapping multi-speaker speech'
  );
});

test('Scenario 9: Noisy audio detection, afftdn cleanup filters & ultra-short hesitation caution', async () => {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'sc-noise-'));
  try {
    const noisyPath = path.join(tmpDir, 'noisy.mp4');
    await createSyntheticSpeechMp4({ outPath: noisyPath, durationSec: 8, withNoise: true });

    const segments: TranscriptSegment[] = [
      {
        id: 'n1',
        start: 0.2,
        end: 7.5,
        text: 'é aula prática de áudio com limpeza inteligente.',
        words: [
          { word: 'é', start: 0.22, end: 0.31 },
          { word: 'aula', start: 0.35, end: 0.8 },
          { word: 'prática', start: 0.85, end: 1.4 },
        ],
      },
    ];

    const stages: number[] = [];
    const res = await analyzeSpeechCleanupForClip({
      mediaPath: noisyPath,
      hasAudio: true,
      clipStart: 0,
      clipEnd: 8,
      language: 'pt-BR',
      segments,
      config: {
        enabled: true,
        audioNoiseCleanup: true,
        audioNoiseMode: 'pauses_and_noise',
      },
      onProgress: (ev) => stages.push(ev.progressPct),
    });

    assert.ok(stages.length >= 4 && stages[stages.length - 1] === 100, 'Real progress callbacks expected');
    assert.ok(res.stats.noisyAudioDetected, 'Should detect noisy acoustic baseline');

    const audioFilters = buildSpeechCleanupAudioFilters(res);
    assert.ok(audioFilters.some((f) => f.includes('afftdn')), 'Should apply afftdn noise reduction filter');
    assert.ok(audioFilters.some((f) => f.includes('loudnorm')), 'Should apply loudnorm loudness leveling');
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Transcript traceability, Hide Changes toggle, Undo/Redo, Batch Actions & Restore Original', () => {
  const segments: TranscriptSegment[] = [
    {
      id: 't1',
      start: 0,
      end: 5,
      text: 'Hum, eu acho que isso funciona muito bem.',
      words: [
        { word: 'Hum,', start: 0.1, end: 0.5 },
        { word: 'eu', start: 0.6, end: 0.8 },
        { word: 'acho', start: 0.85, end: 1.1 },
        { word: 'que', start: 1.15, end: 1.3 },
        { word: 'isso', start: 1.35, end: 1.7 },
        { word: 'funciona', start: 1.75, end: 2.4 },
        { word: 'muito', start: 2.45, end: 2.9 },
        { word: 'bem.', start: 2.95, end: 3.4 },
      ],
    },
  ];

  const base = createDefaultSpeechCleanupConfig(5, {
    enabled: true,
    hideChangesInTranscript: false,
    changes: [
      {
        id: 'c1',
        type: 'filler',
        subType: 'vocal_hesitation',
        originalStartSec: 0.1,
        originalEndSec: 0.5,
        durationSec: 0.4,
        originalText: 'Hum,',
        resultingText: '[removido]',
        reason: 'Hesitação vocal',
        confidence: 0.9,
        status: 'approved',
        needsUserApproval: false,
      },
      {
        id: 'c2',
        type: 'pause',
        subType: 'silence_shorten',
        originalStartSec: 3.6,
        originalEndSec: 4.5,
        durationSec: 0.9,
        originalText: '[silêncio 1.05s]',
        resultingText: '[pausa natural 0.15s]',
        reason: 'Silêncio longo reduzido',
        confidence: 0.92,
        status: 'pending',
        needsUserApproval: true,
      },
    ],
  });

  // Hide Changes in Transcript is visual only — must keep history intact
  const hiddenCfg = createDefaultSpeechCleanupConfig(5, { ...base, hideChangesInTranscript: true });
  assert.equal(hiddenCfg.changes.length, 2);

  // Tracked text removes only approved filler "Hum,"
  const tracked1 = buildTrackedTranscriptText({
    segments,
    clipStart: 0,
    clipEnd: 5,
    speechCleanup: base,
  });
  assert.equal(tracked1.originalText, 'Hum, eu acho que isso funciona muito bem.');
  assert.equal(tracked1.cleanedText, 'eu acho que isso funciona muito bem.');

  // Accept All approves pending c2
  const acceptedAll = applySpeechCleanupAction({
    config: base,
    clipDurationSec: 5,
    action: 'accept_all',
  });
  assert.equal(acceptedAll.changes.every((c) => c.status === 'approved'), true);
  assert.ok(acceptedAll.stats.savedSec >= 1.2);

  // Undo restores previous statuses
  const undone = applySpeechCleanupAction({
    config: acceptedAll,
    clipDurationSec: 5,
    action: 'undo',
  });
  assert.equal(undone.changes.find((c) => c.id === 'c2')?.status, 'pending');

  // Redo re-applies Accept All
  const redone = applySpeechCleanupAction({
    config: undone,
    clipDurationSec: 5,
    action: 'redo',
  });
  assert.equal(redone.changes.every((c) => c.status === 'approved'), true);

  // Restore Original keeps entire clip duration intact while keeping non-destructive history
  const restored = applySpeechCleanupAction({
    config: redone,
    clipDurationSec: 5,
    action: 'restore_original',
  });
  assert.equal(restored.enabled, false);
  assert.equal(restored.stats.savedSec, 0);
  assert.equal(restored.stats.totalCleanedSec, 5);
  assert.equal(restored.changes.every((c) => c.status === 'restored'), true);
});

test('Real FFmpeg MP4 Export: synchronized A/V cuts, subtitle timestamp remapping & Restore Original full duration', async () => {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'sc-render-'));
  try {
    const srcPath = path.join(tmpDir, 'source.mp4');
    const cleanedOutPath = path.join(tmpDir, 'cleaned.mp4');
    const restoredOutPath = path.join(tmpDir, 'restored.mp4');
    const assCleanedPath = path.join(tmpDir, 'cleaned.ass');
    const assRestoredPath = path.join(tmpDir, 'restored.ass');

    await createSyntheticSpeechMp4({ outPath: srcPath, durationSec: 10 });

    const segments: TranscriptSegment[] = [
      {
        id: 'seg1',
        start: 0.2,
        end: 2.1,
        text: 'Introdução clara.',
        words: [
          { word: 'Introdução', start: 0.2, end: 1.1 },
          { word: 'clara.', start: 1.15, end: 2.1 },
        ],
      },
      {
        id: 'seg2',
        start: 4.6,
        end: 9.6,
        text: 'Conteúdo principal após a pausa.',
        words: [
          { word: 'Conteúdo', start: 4.6, end: 5.8 },
          { word: 'principal', start: 5.85, end: 7.0 },
          { word: 'após', start: 7.05, end: 7.8 },
          { word: 'a', start: 7.85, end: 8.2 },
          { word: 'pausa.', start: 8.25, end: 9.6 },
        ],
      },
    ];

    const cleanupCfg = await analyzeSpeechCleanupForClip({
      mediaPath: srcPath,
      hasAudio: true,
      clipStart: 0,
      clipEnd: 10,
      language: 'pt-BR',
      segments,
      config: {
        enabled: true,
        shortenPauses: true,
        pauseMode: 'balanced',
        minSilenceSec: 0.6,
        softTransitions: true,
        cleanFillerWords: false,
        removeBadTakes: false,
        audioNoiseCleanup: true,
      },
    });

    const keptIntervals = buildSpeechKeptIntervals(cleanupCfg.changes, 10);
    const filterPlan = buildNonDestructiveCutConcatFilters({
      hasAudio: true,
      keptIntervals,
      softTransitions: true,
    });
    assert.equal(filterPlan.appliedCuts, true);
    assert.ok(filterPlan.editedDurationSec < 9.2);

    const remap = remapTranscriptWithSpeechCleanup({
      segments,
      clipStart: 0,
      clipEnd: 10,
      speechCleanup: cleanupCfg,
    });
    // Second segment must shift earlier in cleaned timeline
    assert.ok(remap.segments[1].start < 4.0, `Expected remapped seg2 start < 4.0s, got ${remap.segments[1].start}`);
    const mappedCheck = mapSourceTimeToEditedTime(4.6, keptIntervals);
    assert.ok(Math.abs(mappedCheck - remap.segments[1].start) < 0.2);

    const assCleaned = generateAssContent(
      remap.segments,
      TEST_SUBTITLE_STYLE,
      '9:16',
      0,
      remap.editedDuration,
      undefined,
      'Speech Cleanup Test'
    );
    await fs.promises.writeFile(assCleanedPath, assCleaned, 'utf8');

    await renderClipVideo({
      originalPath: srcPath,
      outClipPath: cleanedOutPath,
      assPath: assCleanedPath,
      startTime: 0,
      endTime: 10,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '9:16',
      cropOffsetX: 0.5,
      framingMode: 'center',
      subtitleEnabled: true,
      speechCleanup: cleanupCfg,
      speechKeptIntervals: keptIntervals,
    });

    const cleanedMeta = await probeVideo(cleanedOutPath);
    assert.ok(cleanedMeta.hasAudio, 'Cleaned MP4 must retain valid audio stream');
    assert.equal(cleanedMeta.width, 1080);
    assert.equal(cleanedMeta.height, 1920);
    assert.ok(
      cleanedMeta.durationSec < 9.0 && cleanedMeta.durationSec > 6.5,
      `Expected shortened duration ~7.8s, got ${cleanedMeta.durationSec}`
    );

    // Restore Original & re-render: duration must return to ~10s and original media must be untouched
    const restoredCfg = applySpeechCleanupAction({
      config: cleanupCfg,
      clipDurationSec: 10,
      action: 'restore_original',
    });
    const restoredKept = resolveEffectiveKeptIntervals(restoredCfg, 10);
    const assRestored = generateAssContent(
      segments,
      TEST_SUBTITLE_STYLE,
      '9:16',
      0,
      10
    );
    await fs.promises.writeFile(assRestoredPath, assRestored, 'utf8');

    await renderClipVideo({
      originalPath: srcPath,
      outClipPath: restoredOutPath,
      assPath: assRestoredPath,
      startTime: 0,
      endTime: 10,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '9:16',
      cropOffsetX: 0.5,
      framingMode: 'center',
      subtitleEnabled: true,
      speechCleanup: restoredCfg,
      speechKeptIntervals: restoredKept,
    });

    const restoredMeta = await probeVideo(restoredOutPath);
    assert.ok(restoredMeta.durationSec >= 9.7, `Expected restored duration ~10s, got ${restoredMeta.durationSec}`);
    const srcMeta = await probeVideo(srcPath);
    assert.ok(srcMeta.durationSec >= 9.9, 'Original source MP4 must never be mutated');
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  }
});
