import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { generateAssContent, resyncSegmentWords } from './server/core/CaptionGenerationService.ts';
import { scanVideoVisualStream } from './server/core/SceneDetectionService.ts';
import { analyzeGamingContent } from './server/gaming/GamingContentAnalyzer.ts';
import { generateGamingClipBoundaries } from './server/gaming/GamingClipGenerator.ts';
import { rankGamingMoments } from './server/gaming/GamingMomentRanker.ts';
import { buildZipBuffer } from './server/gaming/ZipArchive.ts';
import { generateLongVideoCandidates } from './server/longvideo/ClipGenerationService.ts';
import { analyzeLongVideoContent } from './server/longvideo/LongVideoAnalyzer.ts';
import { regenerateTitlesForClipData } from './server/longvideo/MetadataGenerationService.ts';
import { resolveSmartCropPlan } from './server/longvideo/SmartCropService.ts';
import { probeVideo, renderClipVideo } from './server/ffmpeg.ts';
import { DEFAULT_SUBTITLE_STYLE, storage } from './server/storage.ts';
import type { LongVideoConfig, TranscriptSegment } from './server/types.ts';

const execFileAsync = promisify(execFile);
const TMP_DIR = '/tmp/e2e-longvideo-suite';

function buildSegments(
  lines: Array<{ start: number; end: number; text: string; speaker?: string }>
): TranscriptSegment[] {
  return lines.map((line, i) =>
    resyncSegmentWords({
      id: `seg-${i + 1}`,
      start: line.start,
      end: line.end,
      text: line.text,
      speaker: line.speaker,
      words: [],
    })
  );
}

async function makeSyntheticVideo(
  outPath: string,
  options: {
    durationSec: number;
    withAudio: boolean;
    highMotion?: boolean;
    sceneCuts?: boolean;
    cornerBox?: boolean;
    loudPeakAtSec?: number;
  }
): Promise<void> {
  const { durationSec, withAudio, highMotion, sceneCuts, cornerBox, loudPeakAtSec } = options;
  let videoFilter = 'testsrc2=size=640x360:rate=15';
  if (sceneCuts) {
    videoFilter =
      'geq=r=\'128+120*sin(2*PI*T*1.6)\':g=\'128+120*cos(2*PI*T*2.1)\':b=\'64+100*sin(2*PI*T*3.2)\',scale=640:360';
    // Simpler ultra-fast changing pattern
    videoFilter = 'testsrc=size=640x360:rate=15,hue=H=t*180';
  } else if (highMotion) {
    videoFilter = 'mandelbrot=size=640x360:rate=15';
  }
  if (cornerBox) {
    videoFilter += ',drawbox=x=440:y=200:w=180:h=140:color=red@0.8:t=fill';
  }

  const args: string[] = ['-y', '-f', 'lavfi', '-t', String(durationSec), '-i', videoFilter];
  if (withAudio) {
    const peak = loudPeakAtSec ?? Math.floor(durationSec / 2);
    const audioFilter = `sine=frequency=440:sample_rate=44100:duration=${durationSec},volume='if(between(t,${peak - 1},${peak + 2}),2.2,0.35)'`;
    args.push('-f', 'lavfi', '-i', audioFilter);
  }
  args.push('-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p');
  if (withAudio) {
    args.push('-c:a', 'aac', '-b:a', '96k');
  }
  args.push(outPath);
  await execFileAsync('/usr/bin/ffmpeg', args, { maxBuffer: 20 * 1024 * 1024 });
}

function defaultLongConfig(overrides: Partial<LongVideoConfig> = {}): LongVideoConfig {
  return {
    enabled: true,
    autoMode: true,
    durationPreset: 'auto',
    categories: [
      'interesting',
      'funny',
      'controversial',
      'emotional',
      'educational',
      'storytelling',
      'epic',
    ],
    intensity: 'medium',
    smartCropMode: 'smart_dynamic',
    generateTitles: true,
    ...overrides,
  };
}

async function runSuite(): Promise<void> {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  const avVideo = path.join(TMP_DIR, 'av_base.mp4');
  const reactVideo = path.join(TMP_DIR, 'react_cam.mp4');
  const silentVideo = path.join(TMP_DIR, 'silent_visual.mp4');
  const choppyVideo = path.join(TMP_DIR, 'choppy_cuts.mp4');

  console.log('1) Generating synthetic test media with FFmpeg...');
  await makeSyntheticVideo(avVideo, { durationSec: 45, withAudio: true, loudPeakAtSec: 24 });
  await makeSyntheticVideo(reactVideo, { durationSec: 40, withAudio: true, cornerBox: true, highMotion: true, loudPeakAtSec: 20 });
  await makeSyntheticVideo(silentVideo, { durationSec: 36, withAudio: false, highMotion: true });
  await makeSyntheticVideo(choppyVideo, { durationSec: 40, withAudio: true, sceneCuts: true, loudPeakAtSec: 22 });

  // Scenario 1: Podcast 2 pessoas
  console.log('2) Scenario 1: Podcast 2 pessoas...');
  const podcast2Segs = buildSegments([
    { start: 1, end: 7, speaker: 'SPEAKER_00', text: 'Muita gente acha que produtividade é trabalhar 14 horas por dia, mas isso é o maior erro!' },
    { start: 7.4, end: 15, speaker: 'SPEAKER_01', text: 'Exatamente, o segredo que mudou tudo pra mim foi descobrir que foco vale dez vezes mais que esforço.' },
    { start: 15.5, end: 23, speaker: 'SPEAKER_00', text: 'Na verdade, deixa eu te contar a história real de como perdemos o contrato por causa disso haha!' },
    { start: 23.4, end: 32, speaker: 'SPEAKER_01', text: 'Sério?! Você nunca tinha contado esse bastidor no podcast, o resultado foi surpreendente!' },
    { start: 32.5, end: 41, speaker: 'SPEAKER_00', text: 'No final, a lição definitiva é priorizar clareza antes de velocidade.' },
  ]);
  const s1 = await generateLongVideoCandidates({
    projectId: 'e2e-test-s1',
    mediaId: 'm-s1',
    mediaPath: avVideo,
    hasAudio: true,
    sourceStartTime: 0,
    sourceEndTime: 45,
    segments: podcast2Segs,
    allTranscriptSegments: podcast2Segs,
    targetClips: 2,
    minDurationSec: 15,
    maxDurationSec: 40,
    fallbackAspectRatio: '9:16',
    config: defaultLongConfig({ smartCropMode: 'multiple_speakers' }),
  });
  assert.ok(s1.candidates.length >= 1, 'Scenario 1 should produce clips');
  assert.equal(s1.candidates[0].aspectRatio, '9:16');
  assert.equal(s1.candidates[0].framingMode, 'split_screen');
  assert.equal(s1.candidates[0].longVideo.titleSuggestions.length, 3);

  // Scenario 2: Podcast 3+ participantes
  console.log('3) Scenario 2: Podcast 3+ participantes...');
  const podcast3Segs = buildSegments([
    { start: 1, end: 8, speaker: 'SPEAKER_00', text: 'Bem-vindos à mesa redonda sobre futuro da tecnologia.' },
    { start: 8.5, end: 17, speaker: 'SPEAKER_01', text: 'Eu discordo totalmente dessa tese, ninguém fala da verdade por trás dos custos!' },
    { start: 17.5, end: 27, speaker: 'SPEAKER_02', text: 'Concordo com um ponto, mas a revelação real está nos dados de retenção da última década.' },
    { start: 27.5, end: 38, speaker: 'SPEAKER_01', text: 'Como você prova isso? Explica passo a passo para quem está assistindo!' },
  ]);
  const s2 = await generateLongVideoCandidates({
    projectId: 'e2e-test-s2',
    mediaId: 'm-s2',
    mediaPath: avVideo,
    hasAudio: true,
    sourceStartTime: 0,
    sourceEndTime: 45,
    segments: podcast3Segs,
    allTranscriptSegments: podcast3Segs,
    targetClips: 2,
    minDurationSec: 15,
    maxDurationSec: 40,
    fallbackAspectRatio: '9:16',
    config: defaultLongConfig({ smartCropMode: 'active_speaker' }),
  });
  assert.ok(s2.analysis.speakers.estimatedSpeakerCount >= 3, 'Should detect 3+ speakers');
  assert.ok(s2.candidates.length >= 1, 'Scenario 2 should produce clips');

  // Scenario 3: React 1 pessoa
  console.log('4) Scenario 3: React 1 pessoa...');
  const react1Segs = buildSegments([
    { start: 2, end: 10, speaker: 'SPEAKER_00', text: 'Olha esse vídeo que enviaram, espera até ver o que acontece no segundo 20!' },
    { start: 10.5, end: 22, speaker: 'SPEAKER_00', text: 'CARAMBA, NÃO ACREDITO nisso! Olha a reação absurda na tela, isso foi hilário hahaha!' },
    { start: 22.5, end: 35, speaker: 'SPEAKER_00', text: 'Cara, ninguém esperava esse final, vou rever essa jogada agora.' },
  ]);
  const s3 = await generateLongVideoCandidates({
    projectId: 'e2e-test-s3',
    mediaId: 'm-s3',
    mediaPath: reactVideo,
    hasAudio: true,
    sourceStartTime: 0,
    sourceEndTime: 40,
    segments: react1Segs,
    allTranscriptSegments: react1Segs,
    targetClips: 2,
    minDurationSec: 15,
    maxDurationSec: 35,
    fallbackAspectRatio: '9:16',
    config: defaultLongConfig({ smartCropMode: 'smart_dynamic' }),
  });
  assert.ok(s3.candidates.length >= 1, 'Scenario 3 should produce clips');
  assert.ok(['react', 'gameplay', 'entertainment', 'conversation'].includes(s3.analysis.understanding.contentType));

  // Scenario 4: React 2 pessoas
  console.log('5) Scenario 4: React 2 pessoas...');
  const react2Segs = buildSegments([
    { start: 1, end: 11, speaker: 'SPEAKER_00', text: 'Assiste isso comigo, quero ver sua reação sincera!' },
    { start: 11.4, end: 23, speaker: 'SPEAKER_01', text: 'Meu Deus! Que absurdo é esse?! Hahaha não é possível que fizeram isso ao vivo!' },
    { start: 23.5, end: 36, speaker: 'SPEAKER_00', text: 'Eu avisei que ia ser inacreditável, melhor react do ano.' },
  ]);
  const s4 = await generateLongVideoCandidates({
    projectId: 'e2e-test-s4',
    mediaId: 'm-s4',
    mediaPath: reactVideo,
    hasAudio: true,
    sourceStartTime: 0,
    sourceEndTime: 40,
    segments: react2Segs,
    allTranscriptSegments: react2Segs,
    targetClips: 1,
    minDurationSec: 15,
    maxDurationSec: 35,
    fallbackAspectRatio: '9:16',
    config: defaultLongConfig({ smartCropMode: 'smart_dynamic' }),
  });
  assert.ok(s4.candidates.length >= 1, 'Scenario 4 should produce clips');

  // Scenario 5: Entrevista longa com vários hooks
  console.log('6) Scenario 5: Entrevista longa com hooks e ordem cronológica...');
  const interviewSegs = buildSegments([
    { start: 0.5, end: 9, speaker: 'SPEAKER_00', text: 'Como você começou do zero sem nenhum investimento inicial?' },
    { start: 9.4, end: 22, speaker: 'SPEAKER_01', text: 'A verdade que ninguém conta: quase fechei tudo no terceiro mês porque cometi três erros bobos.' },
    { start: 22.4, end: 33, speaker: 'SPEAKER_00', text: 'E qual foi a virada decisiva que mudou o faturamento naquele ano?' },
    { start: 33.4, end: 43, speaker: 'SPEAKER_01', text: 'Quando descobri por que os clientes iam embora, tudo dobrou em 60 dias.' },
  ]);
  const s5 = await generateLongVideoCandidates({
    projectId: 'e2e-test-s5',
    mediaId: 'm-s5',
    mediaPath: avVideo,
    hasAudio: true,
    sourceStartTime: 0,
    sourceEndTime: 45,
    segments: interviewSegs,
    allTranscriptSegments: interviewSegs,
    targetClips: 2,
    minDurationSec: 15,
    maxDurationSec: 40,
    fallbackAspectRatio: '9:16',
    config: defaultLongConfig({ smartCropMode: 'active_speaker' }),
  });
  assert.equal(s5.analysis.understanding.contentType, 'interview');
  assert.ok(s5.candidates[0].longVideo.hookScore > 20);
  assert.ok(s5.candidates[0].start < s5.candidates[0].end, 'Chronological cut preserved');

  // Scenario 6: Vídeo de múltiplas horas (simulado O(1) RAM 0.5fps + cache JSON hit)
  console.log('7) Scenario 6: O(1) RAM streaming visual scan + cache hit...');
  const streamScan = await scanVideoVisualStream(avVideo, 0, 45);
  assert.ok(streamScan.samples.length >= 15 && streamScan.frameCount >= 15, 'Streaming visual scan should yield frames cleanly');
  const cachedAnalysis = await analyzeLongVideoContent({
    projectId: 'e2e-test-s1',
    mediaId: 'm-s1',
    mediaPath: avVideo,
    hasAudio: true,
    startTime: 0,
    endTime: 45,
    segments: podcast2Segs,
  });
  assert.equal(cachedAnalysis.durationSec, s1.analysis.durationSec);
  assert.ok(
    fs.existsSync(storage.getFilePath(path.join('longvideo_analysis', 'e2e-test-s1'))),
    'Long video analysis cache directory should exist'
  );

  // Scenario 7: Vídeo educativo (preset 90-180 clamped cleanly to media length)
  console.log('8) Scenario 7: Vídeo educativo...');
  const eduSegs = buildSegments([
    { start: 1, end: 14, speaker: 'SPEAKER_00', text: 'Nesta aula passo a passo você vai aprender como funciona a arquitetura de memória em sistemas reais.' },
    { start: 14.5, end: 28, speaker: 'SPEAKER_00', text: 'Primeiro passo: entenda a diferença prática entre cache local e streaming em blocos.' },
    { start: 28.5, end: 42, speaker: 'SPEAKER_00', text: 'Segundo passo: resumo da regra de ouro para evitar gargalos de processamento.' },
  ]);
  const s7 = await generateLongVideoCandidates({
    projectId: 'e2e-test-s7',
    mediaId: 'm-s7',
    mediaPath: avVideo,
    hasAudio: true,
    sourceStartTime: 0,
    sourceEndTime: 45,
    segments: eduSegs,
    allTranscriptSegments: eduSegs,
    targetClips: 1,
    minDurationSec: 30,
    maxDurationSec: 180,
    fallbackAspectRatio: '9:16',
    config: defaultLongConfig({ durationPreset: '90-180', autoMode: false, smartCropMode: 'single_speaker' }),
  });
  assert.ok(
    ['educational', 'lecture'].includes(s7.analysis.understanding.contentType),
    `Expected educational/lecture, got ${s7.analysis.understanding.contentType} (speech=${s7.analysis.audio.speechActiveRatio}, speakers=${s7.analysis.speakers.estimatedSpeakerCount}, corner=${s7.analysis.speakers.hasCornerWebcamOverlay}, static=${s7.analysis.scene.staticRatio})`
  );
  assert.ok(s7.candidates.length >= 1);

  // Scenario 8: Documentário / storytelling
  console.log('9) Scenario 8: Documentário / storytelling...');
  const docSegs = buildSegments([
    { start: 1, end: 13, speaker: 'SPEAKER_00', text: 'Em 1998, naquela pequena cidade do interior, uma história real começou a mudar tudo.' },
    { start: 13.5, end: 27, speaker: 'SPEAKER_00', text: 'Na época ninguém acreditava, até que aconteceu uma reviravolta histórica impressionante.' },
    { start: 27.5, end: 42, speaker: 'SPEAKER_00', text: 'Hoje, décadas depois, essa trajetória permanece como um marco emocionante.' },
  ]);
  const s8 = await generateLongVideoCandidates({
    projectId: 'e2e-test-s8',
    mediaId: 'm-s8',
    mediaPath: avVideo,
    hasAudio: true,
    sourceStartTime: 0,
    sourceEndTime: 45,
    segments: docSegs,
    allTranscriptSegments: docSegs,
    targetClips: 1,
    minDurationSec: 18,
    maxDurationSec: 45,
    fallbackAspectRatio: '9:16',
    config: defaultLongConfig({ smartCropMode: 'smart_dynamic' }),
  });
  assert.equal(s8.analysis.understanding.contentType, 'documentary');
  assert.ok(s8.candidates.length >= 1);

  // Scenario 9: Vídeo quase sem fala / visual
  console.log('10) Scenario 9: Vídeo sem fala (visual fallback)...');
  const s9 = await generateLongVideoCandidates({
    projectId: 'e2e-test-s9',
    mediaId: 'm-s9',
    mediaPath: silentVideo,
    hasAudio: false,
    sourceStartTime: 0,
    sourceEndTime: 36,
    segments: [],
    allTranscriptSegments: [],
    targetClips: 2,
    minDurationSec: 12,
    maxDurationSec: 30,
    fallbackAspectRatio: '9:16',
    config: defaultLongConfig({ smartCropMode: 'smart_dynamic' }),
  });
  assert.equal(s9.analysis.understanding.contentType, 'visual');
  assert.ok(s9.candidates.length >= 1, 'Visual-only video should still yield valid clips');
  assert.equal(s9.candidates[0].longVideo.titleSuggestions.length, 3);

  // Scenario 10: Vídeo com muitas mudanças de cena
  console.log('11) Scenario 10: Vídeo com muitas mudanças de cena...');
  const choppySegs = buildSegments([
    { start: 2, end: 18, speaker: 'SPEAKER_00', text: 'Sequência intensa com vários cortes rápidos e acontecimentos visuais em seguida.' },
    { start: 19, end: 36, speaker: 'SPEAKER_00', text: 'E aqui está o momento principal que amarra toda a explicação do vídeo!' },
  ]);
  const s10 = await generateLongVideoCandidates({
    projectId: 'e2e-test-s10',
    mediaId: 'm-s10',
    mediaPath: choppyVideo,
    hasAudio: true,
    sourceStartTime: 0,
    sourceEndTime: 40,
    segments: choppySegs,
    allTranscriptSegments: choppySegs,
    targetClips: 1,
    minDurationSec: 15,
    maxDurationSec: 35,
    fallbackAspectRatio: '9:16',
    config: defaultLongConfig({ smartCropMode: 'smart_dynamic' }),
  });
  assert.ok(s10.candidates.length >= 1, 'Choppy scene video should still select cleanest available cut');

  // Extra checks: Gaming regression, 3 title regeneration, ASS animations, 1080x1920 render + FFprobe + ZIP
  console.log('12) Gaming Clipper regression + Title regen + Smart Crop + ASS animations + MP4 render + ZIP...');
  const gAnalysis = await analyzeGamingContent({
    projectId: 'e2e-test-gaming',
    mediaId: 'm-g1',
    mediaPath: reactVideo,
    hasAudio: true,
    startTime: 0,
    endTime: 40,
    segments: react1Segs,
    useFacecamMode: 'auto',
  });
  const gRanked = rankGamingMoments(gAnalysis, react1Segs, {
    categories: ['clutch', 'funny', 'rage', 'reaction', 'epic', 'interesting'],
    intensity: 'medium',
  });
  const gSelected = generateGamingClipBoundaries(gAnalysis, gRanked, react1Segs, {
    targetClips: 1,
    durationPreset: '15-30',
    minDurationSec: 15,
    maxDurationSec: 30,
    intensity: 'medium',
  });
  assert.ok(gSelected.length >= 1, 'Gaming Clipper regression should remain functional');

  const regenTitles = await regenerateTitlesForClipData({
    clip: {
      id: 'tmp-clip',
      projectId: 'tmp-proj',
      mediaId: 'tmp-media',
      title: 'Draft',
      reason: 'Hook forte no início',
      score: 85,
      startTime: 0,
      endTime: 24,
      aspectRatio: '9:16',
      framingMode: 'center',
      cropOffsetX: 0.5,
      longVideo: {
        category: 'interesting',
        viralityScore: 85,
        viralityTier: 'alto',
        hookScore: 84,
        contentType: 'podcast',
        smartCropMode: 'smart_dynamic',
        titleSuggestions: [],
        selectedTitleIndex: 0,
        summary: '',
        description: '',
        hashtags: ['#podcast'],
        keywords: ['foco', 'produtividade'],
      },
      subtitleStyle: DEFAULT_SUBTITLE_STYLE,
      renderStatus: 'idle',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    segments: podcast2Segs,
    count: 5,
    attemptSeed: 42,
  });
  assert.ok(regenTitles.suggestions.length >= 5, 'Should regenerate 5+ title suggestions');
  assert.equal(new Set(regenTitles.suggestions.map((s) => s.title)).size, regenTitles.suggestions.length, 'All regenerated titles should be distinct');

  const manualCrop = resolveSmartCropPlan({
    mode: 'manual',
    analysis: s1.analysis,
    clipStart: 0,
    clipEnd: 20,
    segments: podcast2Segs,
    fallbackAspectRatio: '16:9',
    manualCropOffsetX: 0.4,
  });
  assert.equal(manualCrop.aspectRatio, '16:9');
  assert.equal(manualCrop.framingMode, 'manual');

  const assPop = generateAssContent(podcast2Segs, { ...DEFAULT_SUBTITLE_STYLE, animation: 'pop' }, '9:16', 0, 20);
  const assFade = generateAssContent(podcast2Segs, { ...DEFAULT_SUBTITLE_STYLE, animation: 'fade' }, '9:16', 0, 20);
  const assNone = generateAssContent(podcast2Segs, { ...DEFAULT_SUBTITLE_STYLE, wordHighlight: false, animation: 'none' }, '9:16', 0, 20);
  assert.ok(assPop.includes('\\fscx112') || assPop.includes('\\fscx114'), 'Pop animation should generate ASS \\fscx pop tag');
  assert.ok(assFade.includes('\\fad(120,90)'), 'Fade animation should generate ASS \\fad tag');
  assert.ok(!assNone.includes('\\fscx112') && !assNone.includes('\\fad('), 'None animation should omit motion tags');

  const renderedAssPath = path.join(TMP_DIR, 'clip.ass');
  const renderedMp4Path = path.join(TMP_DIR, 'clip_vertical.mp4');
  fs.writeFileSync(renderedAssPath, assPop, 'utf-8');
  await renderClipVideo({
    originalPath: avVideo,
    outClipPath: renderedMp4Path,
    assPath: renderedAssPath,
    startTime: s1.candidates[0].start,
    endTime: Math.min(s1.candidates[0].start + 5, s1.candidates[0].end),
    srcWidth: 640,
    srcHeight: 360,
    hasAudio: true,
    aspectRatio: '9:16',
    cropOffsetX: 0.5,
    framingMode: 'smart_layout',
    smartLayout: s3.candidates[0].smartLayout,
    subtitleEnabled: true,
  });
  const probed = await probeVideo(renderedMp4Path);
  assert.equal(probed.width, 1080, 'Rendered vertical MP4 width must be 1080');
  assert.equal(probed.height, 1920, 'Rendered vertical MP4 height must be 1920');

  const zipBuf = await buildZipBuffer([{ name: '01-test-clip.mp4', filePath: renderedMp4Path }]);
  assert.ok(zipBuf.length > 1000 && zipBuf.subarray(0, 2).toString('utf8') === 'PK', 'Batch ZIP buffer should start with PK header');

  console.log('ALL 10 CLIP LONG VIDEO SCENARIOS + GAMING REGRESSION + RENDER/ZIP PASSED!');
}

runSuite()
  .catch((err) => {
    console.error('E2E verification failed:', err);
    process.exitCode = 1;
  })
  .finally(() => {
    fs.rmSync(TMP_DIR, { recursive: true, force: true });
    const cacheRoot = storage.getFilePath('longvideo_analysis');
    if (fs.existsSync(cacheRoot)) {
      for (const entry of fs.readdirSync(cacheRoot)) {
        if (entry.startsWith('e2e-test-')) {
          fs.rmSync(path.join(cacheRoot, entry), { recursive: true, force: true });
        }
      }
    }
    const gamingRoot = storage.getFilePath('gaming_analysis');
    if (fs.existsSync(gamingRoot)) {
      for (const entry of fs.readdirSync(gamingRoot)) {
        if (entry.startsWith('e2e-test-')) {
          fs.rmSync(path.join(gamingRoot, entry), { recursive: true, force: true });
        }
      }
    }
  });
