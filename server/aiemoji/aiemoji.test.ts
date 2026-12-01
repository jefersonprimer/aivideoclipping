import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { resyncSegmentWords } from '../core/CaptionGenerationService.ts';
import { generateAssContent, probeVideo, renderClipVideo } from '../ffmpeg.ts';
import { remapSegmentsAfterCuts } from '../talking/SmartCutEngine.ts';
import type {
  AiEmojiCategory,
  SubtitleStyle,
  TranscriptSegment,
  TranscriptWord,
} from '../types.ts';
import { analyzeTranscriptForAiEmojis } from './AiEmojiAnalyzer.ts';
import { ensureEmojiPngFile } from './EmojiBitmapRenderer.ts';
import {
  AI_EMOJI_CATEGORY_ORDER,
  createDefaultAiEmojiConfig,
  createDefaultAllowedCategories,
} from './EmojiCategoryCatalog.ts';
import type { EmojiOverlayPlacement } from './EmojiOverlayPlanner.ts';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

function makeWords(text: string, start: number, end: number): TranscriptWord[] {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  const span = Math.max(0.1, end - start) / Math.max(1, tokens.length);
  return tokens.map((word, idx) => ({
    word,
    start: Number((start + idx * span).toFixed(3)),
    end: Number((start + (idx + 1) * span).toFixed(3)),
  }));
}

function makeSegment(id: string, text: string, start: number, end: number): TranscriptSegment {
  return {
    id,
    start,
    end,
    text,
    words: makeWords(text, start, end),
  };
}

const TEST_SUBTITLE_STYLE: SubtitleStyle = {
  enabled: true,
  presetId: 'viral-bold',
  fontFamily: 'DejaVu Sans',
  fontSize: 54,
  primaryColor: '#FFFFFF',
  highlightColor: '#FACC15',
  outlineColor: '#000000',
  backgroundBox: false,
  backgroundColor: '#000000',
  position: 'bottom',
  wordHighlight: true,
  uppercase: true,
  animation: 'pop',
  letterSpacing: 0,
  outlineWidth: 4,
  shadowDepth: 2,
};

test('AI Emoji: context awareness, negation suppression, and multi-clause placement', async () => {
  const segments: TranscriptSegment[] = [
    makeSegment('s1', 'MANO, EU NÃO ACREDITO QUE ISSO ACONTECEU!', 0, 3.2),
    makeSegment('s2', 'Sinceramente, não é engraçado e não teve graça nenhuma.', 3.4, 6.4),
    makeSegment('s3', 'Hoje o dia começou às oito horas e depois fui para a reunião.', 6.6, 9.6),
    makeSegment('s4', 'Isso foi sem falar de dinheiro, apenas um aviso técnico.', 9.8, 12.6),
  ];

  const prevEnv = process.env.OLLAMA_URL;
  const prevWorker = process.env.AI_WORKER_URL;
  delete process.env.OLLAMA_URL;
  delete process.env.AI_WORKER_URL;

  try {
    const res = await analyzeTranscriptForAiEmojis({
      segments,
      language: 'pt-BR',
      config: createDefaultAiEmojiConfig({
        enabled: true,
        intensity: 'balanced',
      }),
    });

    const s1 = res.segments.find((s) => s.id === 's1')!;
    const s2 = res.segments.find((s) => s.id === 's2')!;
    const s3 = res.segments.find((s) => s.id === 's3')!;
    const s4 = res.segments.find((s) => s.id === 's4')!;

    assert.ok(s1.emojis && s1.emojis.length >= 1, 'Exclamatory shock sentence must receive emoji(s)');
    assert.ok(
      s1.emojis.some((e) => ['😱', '😳', '🤯', '💀'].includes(e.emoji)),
      'Surprise/shock sentence should pick appropriate reaction emoji'
    );
    for (const em of s1.emojis) {
      assert.ok(
        em.timestamp >= s1.start && em.timestamp <= s1.end,
        `Emoji timestamp ${em.timestamp} must lie inside [${s1.start}, ${s1.end}]`
      );
    }

    assert.equal(s2.emojis, undefined, 'Negated humor ("não é engraçado") must receive no humor emoji');
    assert.equal(s3.emojis, undefined, 'Neutral factual sentence must receive zero emojis');
    assert.equal(s4.emojis, undefined, 'Negated money mention must receive no money emoji');
  } finally {
    if (prevEnv !== undefined) process.env.OLLAMA_URL = prevEnv;
    if (prevWorker !== undefined) process.env.AI_WORKER_URL = prevWorker;
  }
});

test('AI Emoji: covers all 12 categories accurately', async () => {
  const categorySamples: Array<{ cat: AiEmojiCategory; text: string }> = [
    { cat: 'humor', text: 'Morri de rir com essa piada pronta, muito engraçado!' },
    { cat: 'surprise', text: 'Meu Deus, nunca imaginei que isso ia acontecer!' },
    { cat: 'excitement', text: 'Esse lançamento viralizou e decolou em tempo recorde!' },
    { cat: 'sadness', text: 'Chorei muito, partiu o coração e foi uma decepção profunda.' },
    { cat: 'anger', text: 'Que raiva dessa injustiça, isso é revoltante e inadmissível!' },
    { cat: 'love', text: 'Eu amo muito vocês, gratidão eterna de coração!' },
    { cat: 'confusion', text: 'Bugou minha mente, como assim não faz sentido nenhum?' },
    { cat: 'fear', text: 'Que susto sinistro, fiquei morrendo de medo na hora!' },
    { cat: 'money', text: 'Faturei um milhão em lucro líquido neste mês!' },
    { cat: 'approval', text: 'Parabéns, merecem aplausos pelo trabalho impecável!' },
    { cat: 'embarrassment', text: 'Que vergonha alheia, paguei um mico constrangedor!' },
    { cat: 'shock', text: 'Estou sem palavras, caiu o queixo e explodiu a mente!' },
  ];

  const prevEnv = process.env.OLLAMA_URL;
  const prevWorker = process.env.AI_WORKER_URL;
  delete process.env.OLLAMA_URL;
  delete process.env.AI_WORKER_URL;

  try {
    for (const sample of categorySamples) {
      const allowed = createDefaultAllowedCategories(false);
      allowed[sample.cat] = true;

      const res = await analyzeTranscriptForAiEmojis({
        segments: [makeSegment(`seg-${sample.cat}`, sample.text, 0, 3)],
        language: 'pt-BR',
        config: {
          enabled: true,
          intensity: 'expressive',
          allowedCategories: allowed,
        },
      });

      const placed = res.segments[0].emojis ?? [];
      assert.ok(placed.length >= 1, `Expected category ${sample.cat} to place at least 1 emoji`);
      assert.equal(placed[0].category, sample.cat);
    }

    assert.equal(AI_EMOJI_CATEGORY_ORDER.length, 12);
  } finally {
    if (prevEnv !== undefined) process.env.OLLAMA_URL = prevEnv;
    if (prevWorker !== undefined) process.env.AI_WORKER_URL = prevWorker;
  }
});

test('AI Emoji: intensity scaling, non-repetition, and category filtering', async () => {
  const segments: TranscriptSegment[] = [
    makeSegment('a1', 'Que surpresa incrível, não acredito nisso!', 0, 2.5),
    makeSegment('a2', 'Meu Deus, que espanto absurdo agora!', 2.6, 5.0),
    makeSegment('a3', 'Caramba, nunca imaginei algo tão inesperado!', 5.1, 7.6),
    makeSegment('a4', 'Bora decolar com tudo, projeto sensacional!', 7.7, 10.2),
    makeSegment('a5', 'Faturamos milhões em vendas hoje!', 10.3, 12.8),
  ];

  const prevEnv = process.env.OLLAMA_URL;
  const prevWorker = process.env.AI_WORKER_URL;
  delete process.env.OLLAMA_URL;
  delete process.env.AI_WORKER_URL;

  try {
    const discreteRes = await analyzeTranscriptForAiEmojis({
      segments,
      language: 'pt-BR',
      config: createDefaultAiEmojiConfig({ enabled: true, intensity: 'discrete' }),
    });
    const balancedRes = await analyzeTranscriptForAiEmojis({
      segments,
      language: 'pt-BR',
      config: createDefaultAiEmojiConfig({ enabled: true, intensity: 'balanced' }),
    });
    const expressiveRes = await analyzeTranscriptForAiEmojis({
      segments,
      language: 'pt-BR',
      config: createDefaultAiEmojiConfig({ enabled: true, intensity: 'expressive' }),
    });

    assert.ok(discreteRes.totalEmojis <= balancedRes.totalEmojis);
    assert.ok(balancedRes.totalEmojis <= expressiveRes.totalEmojis);
    assert.ok(expressiveRes.totalEmojis >= 3);

    // Consecutive segments with emojis should not repeat the exact same emoji back-to-back
    const segsWithEmoji = expressiveRes.segments.filter((s) => (s.emojis?.length ?? 0) > 0);
    for (let i = 1; i < segsWithEmoji.length; i++) {
      const prevEmoji = segsWithEmoji[i - 1].emojis![segsWithEmoji[i - 1].emojis!.length - 1].emoji;
      const currEmoji = segsWithEmoji[i].emojis![0].emoji;
      assert.notEqual(
        currEmoji,
        prevEmoji,
        `Consecutive segments should vary emoji instead of repeating ${currEmoji}`
      );
    }

    // Disabling 'money' category prevents money emojis
    const noMoneyAllowed = createDefaultAllowedCategories(true);
    noMoneyAllowed.money = false;
    const filtered = await analyzeTranscriptForAiEmojis({
      segments: [makeSegment('m1', 'Faturei um milhão de reais em lucro hoje!', 0, 3)],
      language: 'pt-BR',
      config: { enabled: true, intensity: 'expressive', allowedCategories: noMoneyAllowed },
    });
    const m1Emojis = filtered.segments[0].emojis ?? [];
    assert.ok(!m1Emojis.some((e) => e.category === 'money'));
  } finally {
    if (prevEnv !== undefined) process.env.OLLAMA_URL = prevEnv;
    if (prevWorker !== undefined) process.env.AI_WORKER_URL = prevWorker;
  }
});

test('AI Emoji: timestamps survive resyncSegmentWords and remapSegmentsAfterCuts', () => {
  const seg: TranscriptSegment = {
    ...makeSegment('seg-cut', 'Mano isso aqui é absurdo demais hoje', 10, 14),
    emojis: [
      {
        id: 'emo-mid',
        emoji: '😱',
        position: 'after_word',
        wordIndex: 2, // "aqui"
        timestamp: 11.71,
        category: 'surprise',
        source: 'ai',
      },
      {
        id: 'emo-end',
        emoji: '🔥',
        position: 'end',
        wordIndex: 6, // "hoje"
        timestamp: 14,
        category: 'excitement',
        source: 'manual',
      },
    ],
  };

  const resynced = resyncSegmentWords({ ...seg, text: 'Mano isso aqui é absurdo demais' });
  assert.ok(resynced.emojis && resynced.emojis.length === 2);
  assert.equal(resynced.emojis[0].position, 'after_word');
  assert.equal(resynced.emojis[1].wordIndex, resynced.words.length - 1);

  // Simulate speech cleanup cutting 1.5s before segment (clip [10..16], kept [1.5, 4.5] -> [0, 3])
  const clipRelSeg: TranscriptSegment = {
    ...makeSegment('seg-rel', 'Mano isso aqui é absurdo demais', 11.5, 14.5),
    emojis: [
      {
        id: 'emo-1',
        emoji: '🤯',
        position: 'after_word',
        wordIndex: 4, // "absurdo"
        timestamp: 14.0,
        category: 'shock',
        source: 'ai',
      },
    ],
  };

  const remapped = remapSegmentsAfterCuts([clipRelSeg], 10, 16, [
    { sourceStart: 1.5, sourceEnd: 4.5, editedStart: 0, editedEnd: 3.0 },
  ]);
  assert.equal(remapped.segments.length, 1);
  assert.ok(remapped.segments[0].emojis && remapped.segments[0].emojis.length === 1);
  assert.ok(
    remapped.segments[0].emojis[0].timestamp >= 0 && remapped.segments[0].emojis[0].timestamp <= 3.0,
    'Remapped emoji timestamp must align with post-cut timeline'
  );
});

test('AI Emoji: NotoColorEmoji PNG extraction and FFmpeg full-color MP4 render', async () => {
  // 1. Verify NotoColorEmoji bitmap extraction produces valid PNG headers
  const pngPath = await ensureEmojiPngFile('😱');
  assert.ok(pngPath && fs.existsSync(pngPath), 'Expected extracted PNG file for 😱');
  const pngBuf = fs.readFileSync(pngPath);
  assert.equal(pngBuf.subarray(0, 4).toString('hex'), '89504e47', 'Must be valid PNG header');
  assert.ok(pngBuf.length > 500, 'Emoji PNG should contain rich bitmap payload');

  // Also test ZWJ sequence emoji (😵‍💫)
  const zwjPath = await ensureEmojiPngFile('😵‍💫');
  assert.ok(zwjPath && fs.existsSync(zwjPath), 'Expected extracted PNG file for ZWJ emoji 😵‍💫');

  // 2. Create synthetic video and render vertical 9:16 MP4 with AI Emojis burned in full color
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aiemoji-render-'));
  try {
    const srcPath = path.join(tmpDir, 'source.mp4');
    const outPath = path.join(tmpDir, 'clip-emoji.mp4');
    const assPath = path.join(tmpDir, 'subs.ass');
    const framePath = path.join(tmpDir, 'frame.png');

    await execFileAsync(
      FFMPEG_PATH,
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'color=c=#18181B:s=1280x720:r=24:d=3',
        '-f',
        'lavfi',
        '-i',
        'anullsrc=channel_layout=stereo:sample_rate=44100',
        '-t',
        '3',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        srcPath,
      ],
      { maxBuffer: 10 * 1024 * 1024 }
    );

    const seg: TranscriptSegment = {
      ...makeSegment('r1', 'MANO EU NÃO ACREDITO QUE ISSO ACONTECEU', 0.2, 2.8),
      emojis: [
        {
          id: 'r-e1',
          emoji: '😱',
          position: 'after_word',
          wordIndex: 3, // ACREDITO
          timestamp: 1.4,
          category: 'surprise',
          source: 'ai',
        },
        {
          id: 'r-e2',
          emoji: '🤯',
          position: 'end',
          wordIndex: 6, // ACONTECEU
          timestamp: 2.8,
          category: 'shock',
          source: 'ai',
        },
      ],
    };

    const collectedOverlays: EmojiOverlayPlacement[] = [];
    const assContent = generateAssContent(
      [seg],
      TEST_SUBTITLE_STYLE,
      '9:16',
      0,
      3,
      undefined,
      undefined,
      true,
      {
        aiEmojiConfig: createDefaultAiEmojiConfig({ enabled: true, intensity: 'expressive' }),
        emojiOverlayMode: 'png_overlay',
        collectEmojiOverlays: collectedOverlays,
      }
    );

    assert.ok(assContent.includes('Dialogue:'), 'ASS should contain Dialogue lines');
    assert.ok(collectedOverlays.length >= 1, 'png_overlay mode must collect emoji placements');

    fs.writeFileSync(assPath, assContent, 'utf-8');

    await renderClipVideo({
      originalPath: srcPath,
      outClipPath: outPath,
      assPath,
      startTime: 0,
      endTime: 3,
      srcWidth: 1280,
      srcHeight: 720,
      hasAudio: true,
      aspectRatio: '9:16',
      cropOffsetX: 0.5,
      framingMode: 'center',
      subtitleEnabled: true,
      emojiOverlays: collectedOverlays,
    });

    assert.ok(fs.existsSync(outPath), 'Rendered MP4 must exist');
    const info = await probeVideo(outPath);
    assert.equal(info.width, 1080);
    assert.equal(info.height, 1920);
    assert.ok(info.durationSec >= 2.5);

    // Extract a frame during the emoji timestamp and inspect RGB pixels in the emoji box
    const firstOverlay = collectedOverlays[0];
    const sampleT = Number(((firstOverlay.start + firstOverlay.end) / 2).toFixed(2));
    await execFileAsync(
      FFMPEG_PATH,
      ['-y', '-ss', String(sampleT), '-i', outPath, '-frames:v', '1', framePath],
      { maxBuffer: 10 * 1024 * 1024 }
    );
    assert.ok(fs.existsSync(framePath));

    // Read raw RGB pixels over the emoji box to assert non-monochrome full color presence
    const { stdout } = await execFileAsync(
      FFMPEG_PATH,
      [
        '-v',
        'error',
        '-i',
        framePath,
        '-vf',
        `crop=${firstOverlay.sizePx}:${firstOverlay.sizePx}:${firstOverlay.x}:${firstOverlay.y}`,
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgb24',
        'pipe:1',
      ],
      { encoding: 'buffer', maxBuffer: 5 * 1024 * 1024 }
    );

    let colorfulPixels = 0;
    for (let i = 0; i + 2 < stdout.length; i += 3) {
      const r = stdout[i];
      const g = stdout[i + 1];
      const b = stdout[i + 2];
      const spread = Math.max(r, g, b) - Math.min(r, g, b);
      if (spread > 35) colorfulPixels++;
    }
    assert.ok(
      colorfulPixels > 50,
      `Expected rich color pixels inside rendered emoji box, found ${colorfulPixels}`
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
