import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'util';
import { renderLocalizedClipVariant } from '../jobs.ts';
import { storage } from '../storage.ts';
import type { Clip, MediaFile, SubtitleStyle, Transcript, TranscriptSegment } from '../types.ts';
import {
  applyCaptionTranslationAction,
  createDefaultCaptionTranslationConfig,
  formatSubtitlesSrt,
  formatSubtitlesVtt,
  generateCaptionTranslationForClip,
  regenerateSingleCaptionSegment,
} from './CaptionTranslationService.ts';
import {
  SUPPORTED_LOCALIZATION_LANGUAGES,
  detectTextLanguage,
  isValidLanguageCode,
  normalizeLanguageCode,
} from './LanguageCatalog.ts';
import {
  listAvailableTranslationProviders,
  translateSegmentsContextually,
} from './TranslationProviderService.ts';
import {
  applyVoiceDubbingAction,
  createDefaultVoiceDubbingConfig,
  generateVoiceDubbingForClip,
  regenerateSingleDubbedSegment,
} from './VoiceDubbingService.ts';
import { listAvailableVoiceProviders } from './VoiceSynthesisProvider.ts';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';
const FFPROBE_PATH = process.env.FFPROBE_PATH || '/usr/bin/ffprobe';

const DEFAULT_SUBTITLE_STYLE: SubtitleStyle = {
  enabled: true,
  presetId: 'viral-bold',
  fontFamily: 'Montserrat',
  fontSize: 48,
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

async function createTwoSpeakerMusicFixture(
  projectId: string,
  filename = 'localization-fixture.mp4'
): Promise<{ absPath: string; relPath: string }> {
  storage.ensureProjectDirs(projectId);
  const relPath = path.join('uploads', projectId, filename);
  const absPath = storage.getFilePath(relPath);
  fs.mkdirSync(path.dirname(absPath), { recursive: true });

  // 6s synthetic video with:
  // - Speaker 1 (0.2s–2.4s): 145Hz fundamental + harmonics
  // - Speaker 2 (2.8s–5.4s): 235Hz fundamental + harmonics
  // - Soft continuous background music pad: 330Hz + 495Hz chord
  const audioExpr =
    '0.04*(sin(2*PI*330*t)+0.7*sin(2*PI*495*t))+' +
    '0.28*between(t,0.2,2.4)*(0.6*sin(2*PI*145*t)+0.3*sin(2*PI*290*t))+' +
    '0.28*between(t,2.8,5.4)*(0.6*sin(2*PI*235*t)+0.3*sin(2*PI*470*t))';

  await execFileAsync(FFMPEG_PATH, [
    '-y',
    '-f',
    'lavfi',
    '-i',
    'color=c=#111114:s=640x360:r=24:d=6',
    '-f',
    'lavfi',
    '-i',
    `aevalsrc='${audioExpr}':d=6:s=48000`,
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
    absPath,
  ]);

  return { absPath, relPath };
}

async function probeStreams(filePath: string): Promise<{
  durationSec: number;
  hasVideo: boolean;
  hasAudio: boolean;
}> {
  const { stdout } = await execFileAsync(FFPROBE_PATH, [
    '-v',
    'error',
    '-show_entries',
    'stream=codec_type:format=duration',
    '-of',
    'json',
    filePath,
  ]);
  const parsed = JSON.parse(stdout) as {
    streams?: Array<{ codec_type?: string }>;
    format?: { duration?: string };
  };
  const streams = parsed.streams ?? [];
  return {
    durationSec: Number(parsed.format?.duration || 0),
    hasVideo: streams.some((s) => s.codec_type === 'video'),
    hasAudio: streams.some((s) => s.codec_type === 'audio'),
  };
}

test('Localization Catalog: 10 initial languages, custom BCP-47 tags, detector & providers', () => {
  assert.equal(SUPPORTED_LOCALIZATION_LANGUAGES.length, 10);
  const codes = SUPPORTED_LOCALIZATION_LANGUAGES.map((l) => l.code);
  for (const required of [
    'pt-BR',
    'en-US',
    'es-ES',
    'fr-FR',
    'de-DE',
    'it-IT',
    'ja-JP',
    'ko-KR',
    'zh-CN',
    'hi-IN',
  ]) {
    assert.ok(codes.includes(required), `Missing required language ${required}`);
  }

  assert.equal(isValidLanguageCode('nl-NL'), true);
  assert.equal(normalizeLanguageCode('nl-NL'), 'nl-NL');
  assert.equal(normalizeLanguageCode('pt'), 'pt-BR');

  assert.equal(detectTextLanguage(['Olá pessoal, isso é muito bom para você agora!']), 'pt-BR');
  assert.equal(detectTextLanguage(['Hello guys, this video is very good and important for your workflow!']), 'en-US');
  assert.equal(detectTextLanguage(['Hola amigos, muchas gracias por ver este video ahora!']), 'es-ES');
  assert.equal(detectTextLanguage(['こんにちは、これは素晴らしいビデオです']), 'ja-JP');
  assert.equal(detectTextLanguage(['안녕하세요 오늘 영상을 시작합니다']), 'ko-KR');
  assert.equal(detectTextLanguage(['大家好欢迎来到今天的视频']), 'zh-CN');
  assert.equal(detectTextLanguage(['नमस्ते दोस्तों आज हम नया वीडियो बना रहे हैं']), 'hi-IN');

  const transProviders = listAvailableTranslationProviders();
  assert.ok(transProviders.some((p) => p.id === 'offline' && p.available));

  const voiceProviders = listAvailableVoiceProviders();
  assert.ok(voiceProviders.some((p) => p.id === 'ffmpeg_formant' && p.available));
});

test('Voice Dubbing: consent guard, 2-speaker cloning, sync & mixing, segment regen, Mode 2 MP4', async () => {
  const projectId = `proj-dub-${Date.now()}`;
  const clipId = `clip-dub-${Date.now()}`;
  const { absPath, relPath } = await createTwoSpeakerMusicFixture(projectId);

  try {
    const media: MediaFile = {
      id: `media-${Date.now()}`,
      projectId,
      originalFilename: 'two-speaker.mp4',
      mimeType: 'video/mp4',
      relativePath: relPath,
      sizeBytes: fs.statSync(absPath).size,
      durationSec: 6,
      width: 640,
      height: 360,
      fps: 24,
      videoCodec: 'h264',
      audioCodec: 'aac',
      hasAudio: true,
      createdAt: new Date().toISOString(),
    };

    const segs: TranscriptSegment[] = [
      {
        id: 'seg-1',
        start: 0.2,
        end: 2.4,
        speaker: 'SPEAKER_00',
        text: 'Olá pessoal, bem-vindos ao nosso vídeo de hoje!',
        words: [
          { word: 'Olá', start: 0.2, end: 0.5 },
          { word: 'pessoal,', start: 0.5, end: 0.9 },
          { word: 'bem-vindos', start: 0.9, end: 1.4 },
          { word: 'ao', start: 1.4, end: 1.6 },
          { word: 'nosso', start: 1.6, end: 1.9 },
          { word: 'vídeo', start: 1.9, end: 2.2 },
          { word: 'de', start: 2.2, end: 2.3 },
          { word: 'hoje!', start: 2.3, end: 2.4 },
        ],
      },
      {
        id: 'seg-2',
        start: 2.8,
        end: 5.4,
        speaker: 'SPEAKER_01',
        text: 'Obrigado! Vamos mostrar resultados incríveis sem complicação.',
        words: [
          { word: 'Obrigado!', start: 2.8, end: 3.3 },
          { word: 'Vamos', start: 3.3, end: 3.7 },
          { word: 'mostrar', start: 3.7, end: 4.1 },
          { word: 'resultados', start: 4.1, end: 4.6 },
          { word: 'incríveis', start: 4.6, end: 5.0 },
          { word: 'sem', start: 5.0, end: 5.2 },
          { word: 'complicação.', start: 5.2, end: 5.4 },
        ],
      },
    ];

    const transcript: Transcript = {
      id: `tr-${Date.now()}`,
      projectId,
      mediaId: media.id,
      language: 'pt-BR',
      segments: segs,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const clip: Clip = {
      id: clipId,
      projectId,
      mediaId: media.id,
      title: 'Two-speaker clip',
      reason: 'test',
      score: 95,
      startTime: 0,
      endTime: 6,
      aspectRatio: '16:9',
      framingMode: 'center',
      cropOffsetX: 0.5,
      subtitleStyle: DEFAULT_SUBTITLE_STYLE,
      renderStatus: 'idle',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // 1. Mandatory owner consent check blocks unauthorized voice cloning
    await assert.rejects(
      () =>
        generateVoiceDubbingForClip({
          clip,
          media,
          mediaPath: absPath,
          transcript,
          projectLanguage: 'pt-BR',
          configOverride: createDefaultVoiceDubbingConfig({
            enabled: true,
            voiceCloning: true,
            ownerConsentGranted: false,
            targetLanguage: 'en-US',
          }),
        }),
      /autorização explícita/i
    );

    // 2. Authorized cloning + conversational style + music bed + original audio blend
    const stagesSeen = new Set<string>();
    const generated = await generateVoiceDubbingForClip({
      clip,
      media,
      mediaPath: absPath,
      transcript,
      projectLanguage: 'pt-BR',
      configOverride: createDefaultVoiceDubbingConfig({
        enabled: true,
        voiceCloning: true,
        ownerConsentGranted: true,
        ownerConsentAttestation: 'Autorizado pelo criador no teste',
        voiceProfile: 'cloned_authorized',
        translationStyle: 'conversational',
        targetLanguage: 'en-US',
        preserveBackgroundMusic: true,
        preserveOriginalAudio: true,
        originalAudioMixLevel: 0.15,
        autoDuckMusic: true,
        providerId: 'ffmpeg_formant',
      }),
      applyImmediately: false,
      onProgress: (stage) => stagesSeen.add(stage),
    });

    assert.ok(stagesSeen.has('translating'));
    assert.ok(stagesSeen.has('cloning_voice'));
    assert.ok(stagesSeen.has('synchronizing'));
    assert.ok(stagesSeen.has('mixing'));
    assert.ok(stagesSeen.has('done'));

    const cfg = generated.config;
    assert.equal(cfg.hasPendingDraft, true);
    assert.equal(cfg.detectedLanguage, 'pt-BR');
    assert.equal(cfg.speakers.length, 2);
    assert.ok(cfg.speakers.every((sp) => sp.ownerAuthorized && sp.useVoiceCloning));

    const draftSegs = cfg.draftSegments ?? [];
    assert.equal(draftSegs.length, 2);
    assert.notEqual(draftSegs[0].speakerId, draftSegs[1].speakerId);

    // Verify no overlap and safe tempo clamp
    for (let i = 0; i < draftSegs.length; i++) {
      const s = draftSegs[i];
      assert.ok((s.appliedTempo ?? 1) <= 1.48 && (s.appliedTempo ?? 1) >= 0.72);
      if (i > 0) {
        const prev = draftSegs[i - 1];
        assert.ok(
          (s.syncedStartSec ?? s.startSec) >= (prev.syncedEndSec ?? prev.endSec) - 0.02,
          'Dubbed dialogue segments must not overlap'
        );
      }
    }

    assert.ok(cfg.previewAudioRelPath && storage.fileExists(cfg.previewAudioRelPath));

    // 3. Apply draft, regenerate a single segment with custom text, test undo/redo
    clip.voiceDubbing = await applyVoiceDubbingAction({
      clip,
      mediaPath: absPath,
      current: cfg,
      payload: { action: 'apply_draft' },
    });
    assert.equal(clip.voiceDubbing.hasPendingDraft, false);
    assert.equal(clip.voiceDubbing.enabled, true);

    clip.voiceDubbing = await regenerateSingleDubbedSegment({
      clip,
      mediaPath: absPath,
      config: clip.voiceDubbing,
      segmentId: clip.voiceDubbing.segments[0].id,
      customTranslatedText: 'Hey everyone, welcome to our show today!',
      retranslate: false,
    });
    assert.equal(
      clip.voiceDubbing.segments[0].translatedText,
      'Hey everyone, welcome to our show today!'
    );

    const afterUndo = await applyVoiceDubbingAction({
      clip,
      mediaPath: absPath,
      current: clip.voiceDubbing,
      payload: { action: 'undo' },
    });
    assert.notEqual(
      afterUndo.segments[0].translatedText,
      'Hey everyone, welcome to our show today!'
    );

    // 4. Render Mode 2 MP4 (dubbed audio + original captions)
    const renderedAbs = await renderLocalizedClipVariant({
      clip,
      media,
      transcript,
      subtitleSource: 'original',
      audioMode: 'dubbed',
    });
    assert.ok(fs.existsSync(renderedAbs));
    const stats = await probeStreams(renderedAbs);
    assert.equal(stats.hasVideo, true);
    assert.equal(stats.hasAudio, true);
    assert.ok(stats.durationSec >= 5);
  } finally {
    const dirs = ['uploads', 'dubbing_cache', 'clips', 'subtitles'];
    for (const d of dirs) {
      fs.rmSync(storage.getFilePath(path.join(d, projectId)), { recursive: true, force: true });
    }
  }
});

test('Caption Translation (Mode 1), SRT/VTT export, Modes 3 & 4 multi-language versions', async () => {
  const projectId = `proj-cap-${Date.now()}`;
  const clipId = `clip-cap-${Date.now()}`;
  const { absPath, relPath } = await createTwoSpeakerMusicFixture(projectId);

  try {
    const media: MediaFile = {
      id: `media-cap-${Date.now()}`,
      projectId,
      originalFilename: 'caption-source.mp4',
      mimeType: 'video/mp4',
      relativePath: relPath,
      sizeBytes: fs.statSync(absPath).size,
      durationSec: 6,
      width: 640,
      height: 360,
      fps: 24,
      videoCodec: 'h264',
      audioCodec: 'aac',
      hasAudio: true,
      createdAt: new Date().toISOString(),
    };

    const segs: TranscriptSegment[] = [
      {
        id: 'cseg-1',
        start: 0.2,
        end: 2.5,
        speaker: 'SPEAKER_00',
        text: 'Olá pessoal, o Google Cloud funciona muito bem com FFmpeg.',
        words: [],
      },
      {
        id: 'cseg-2',
        start: 2.8,
        end: 5.4,
        speaker: 'SPEAKER_00',
        text: 'Vamos manter o áudio original intacto nas legendas.',
        words: [],
      },
    ];

    const transcript: Transcript = {
      id: `tr-cap-${Date.now()}`,
      projectId,
      mediaId: media.id,
      language: 'pt-BR',
      segments: segs,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const clip: Clip = {
      id: clipId,
      projectId,
      mediaId: media.id,
      title: 'Caption localization clip',
      reason: 'test',
      score: 90,
      startTime: 0,
      endTime: 6,
      aspectRatio: '9:16',
      framingMode: 'center',
      cropOffsetX: 0.5,
      subtitleStyle: DEFAULT_SUBTITLE_STYLE,
      renderStatus: 'idle',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // Verify contextual proper-noun preservation directly
    const directTrans = await translateSegmentsContextually({
      segments: [segs[0]],
      sourceLanguage: 'pt-BR',
      targetLanguage: 'en-US',
      style: 'natural',
      providerId: 'offline',
    });
    assert.ok(directTrans.translatedTexts[0].includes('Google Cloud'));
    assert.ok(directTrans.translatedTexts[0].includes('FFmpeg'));

    // Generate Caption Translation (Mode 1)
    const capRes = await generateCaptionTranslationForClip({
      clip,
      media,
      mediaPath: absPath,
      transcript,
      projectLanguage: 'pt-BR',
      configOverride: createDefaultCaptionTranslationConfig({
        enabled: true,
        autoDetectLanguage: true,
        targetLanguage: 'en-US',
        translationStyle: 'casual',
        preserveCaptionStyle: true,
        sideBySideView: true,
        providerId: 'offline',
      }),
      applyImmediately: false,
    });

    assert.equal(capRes.config.detectedLanguage, 'pt-BR');
    assert.equal(capRes.config.hasPendingDraft, true);
    assert.equal(capRes.config.draftSegments?.length, 2);

    // Apply draft, edit line text + timestamps, regenerate line, test restore & undo
    let capCfg = applyCaptionTranslationAction(capRes.config, { action: 'apply_draft' });
    assert.equal(capCfg.enabled, true);
    assert.equal(capCfg.segments[0].start, 0.2);
    assert.equal(capCfg.segments[0].end, 2.5);

    capCfg = applyCaptionTranslationAction(capCfg, {
      action: 'update_segment',
      segmentId: capCfg.segments[0].id,
      patch: {
        translatedText: 'Hey folks, Google Cloud works great with FFmpeg.',
        start: 0.25,
        end: 2.6,
      },
    });
    assert.equal(
      capCfg.segments[0].translatedText,
      'Hey folks, Google Cloud works great with FFmpeg.'
    );
    assert.equal(capCfg.segments[0].start, 0.25);
    assert.equal(capCfg.segments[0].editedManually, true);

    capCfg = await regenerateSingleCaptionSegment({
      config: capCfg,
      segmentId: capCfg.segments[1].id,
    });
    assert.ok(capCfg.segments[1].translatedText.length > 0);

    clip.captionTranslation = capCfg;

    // Export SRT & VTT (Original, Translated, Bilingual)
    const srtTranslated = formatSubtitlesSrt({
      clip,
      baseSegments: segs,
      source: 'translated',
    });
    const srtBilingual = formatSubtitlesSrt({
      clip,
      baseSegments: segs,
      source: 'bilingual',
    });
    const vttOriginal = formatSubtitlesVtt({
      clip,
      baseSegments: segs,
      source: 'original',
    });

    assert.ok(srtTranslated.includes('Google Cloud works great with FFmpeg.'));
    assert.ok(srtBilingual.includes('Olá pessoal'));
    assert.ok(srtBilingual.includes('Google Cloud works great with FFmpeg.'));
    assert.ok(vttOriginal.startsWith('WEBVTT'));
    assert.ok(vttOriginal.includes('Vamos manter o áudio original intacto'));

    // Render Mode 1 MP4 (translated subtitles + original audio intact)
    const mode1Abs = await renderLocalizedClipVariant({
      clip,
      media,
      transcript,
      subtitleSource: 'translated',
      audioMode: 'original',
    });
    assert.ok(fs.existsSync(mode1Abs));
    const mode1Stats = await probeStreams(mode1Abs);
    assert.equal(mode1Stats.hasVideo, true);
    assert.equal(mode1Stats.hasAudio, true);

    // Restore original captions, then undo to bring back translated captions
    const restored = applyCaptionTranslationAction(capCfg, { action: 'restore_original' });
    assert.equal(restored.enabled, false);
    const undoneRestore = applyCaptionTranslationAction(restored, { action: 'undo' });
    assert.equal(undoneRestore.enabled, true);

    // Mode 3 & 4: Spanish dubbing + Spanish captions stored alongside English version
    const esDub = await generateVoiceDubbingForClip({
      clip,
      media,
      mediaPath: absPath,
      transcript,
      projectLanguage: 'pt-BR',
      configOverride: createDefaultVoiceDubbingConfig({
        enabled: true,
        voiceCloning: false,
        voiceProfile: 'creator_studio',
        targetLanguage: 'es-ES',
        providerId: 'ffmpeg_formant',
      }),
      applyImmediately: true,
    });
    const esCap = await generateCaptionTranslationForClip({
      clip,
      media,
      mediaPath: absPath,
      transcript,
      projectLanguage: 'pt-BR',
      configOverride: createDefaultCaptionTranslationConfig({
        enabled: true,
        targetLanguage: 'es-ES',
        providerId: 'offline',
      }),
      applyImmediately: true,
    });

    clip.localizedVersions = {
      'en-US': {
        language: 'en-US',
        updatedAt: new Date().toISOString(),
        captionTranslation: undoneRestore,
      },
      'es-ES': {
        language: 'es-ES',
        updatedAt: new Date().toISOString(),
        voiceDubbing: esDub.config,
        captionTranslation: esCap.config,
      },
    };
    clip.voiceDubbing = esDub.config;
    clip.captionTranslation = esCap.config;

    const mode3Abs = await renderLocalizedClipVariant({
      clip,
      media,
      transcript,
      subtitleSource: 'translated',
      audioMode: 'dubbed',
      language: 'es-ES',
    });
    assert.ok(fs.existsSync(mode3Abs));
    const mode3Stats = await probeStreams(mode3Abs);
    assert.equal(mode3Stats.hasVideo, true);
    assert.equal(mode3Stats.hasAudio, true);
  } finally {
    const dirs = ['uploads', 'dubbing_cache', 'clips', 'subtitles'];
    for (const d of dirs) {
      fs.rmSync(storage.getFilePath(path.join(d, projectId)), { recursive: true, force: true });
    }
  }
});
