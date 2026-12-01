import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { storage } from '../storage.ts';
import { renderClipVideo } from '../ffmpeg.ts';
import type { Clip } from '../types.ts';
import {
  analyzeAudioForEnhance,
  computeAdaptiveDspPlan,
  computeEnhanceAudioHash,
  createDefaultEnhanceAudioConfig,
  EnhanceAudioCancelledError,
} from './AudioAnalyzer.ts';
import { detectAvailableAudioBackends } from './DenoiserBackends.ts';
import {
  cancelEnhanceAudioTask,
  processEnhanceAudioForClip,
  restoreOriginalAudioForClip,
} from './EnhanceAudioService.ts';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';
const FFPROBE_PATH = process.env.FFPROBE_PATH || '/usr/bin/ffprobe';

async function createNoisyVideoFixture(tmpDir: string): Promise<string> {
  const outMp4 = path.join(tmpDir, 'noisy-source.mp4');
  // 5s video + speech-like bursts (220Hz + 440Hz + 1800Hz formants) during 0.5-2.0s & 3.0-4.5s,
  // mixed with continuous 60Hz fan hum + high-frequency white hiss across all 5 seconds.
  const audioExpr =
    '0.14*sin(2*PI*60*t)+0.05*sin(2*PI*120*t)+' +
    '0.22*(between(t,0.5,2.0)+between(t,3.0,4.5))*(0.55*sin(2*PI*220*t)+0.35*sin(2*PI*440*t)+0.25*sin(2*PI*1800*t))';

  await execFileAsync(FFMPEG_PATH, [
    '-y',
    '-f',
    'lavfi',
    '-i',
    'color=c=#18181B:s=640x360:r=30:d=5',
    '-f',
    'lavfi',
    '-i',
    `aevalsrc='${audioExpr}':d=5:s=48000`,
    '-f',
    'lavfi',
    '-i',
    'anoisesrc=color=white:amplitude=0.045:d=5:r=48000',
    '-filter_complex',
    '[1:a][2:a]amix=inputs=2:duration=first:normalize=0[amix]',
    '-map',
    '0:v',
    '-map',
    '[amix]',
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
    outMp4,
  ]);
  return outMp4;
}

async function probeMediaStats(filePath: string): Promise<{
  durationSec: number;
  hasVideo: boolean;
  hasAudio: boolean;
  sampleRate?: number;
}> {
  const { stdout } = await execFileAsync(FFPROBE_PATH, [
    '-v',
    'error',
    '-show_entries',
    'stream=codec_type,sample_rate:format=duration',
    '-of',
    'json',
    filePath,
  ]);
  const parsed = JSON.parse(stdout) as {
    streams?: Array<{ codec_type?: string; sample_rate?: string }>;
    format?: { duration?: string };
  };
  const streams = parsed.streams ?? [];
  const audioStream = streams.find((s) => s.codec_type === 'audio');
  return {
    durationSec: Number(parsed.format?.duration || 0),
    hasVideo: streams.some((s) => s.codec_type === 'video'),
    hasAudio: Boolean(audioStream),
    sampleRate: audioStream?.sample_rate ? Number(audioStream.sample_rate) : undefined,
  };
}

test('Enhance Audio: adaptive analysis, CPU denoising, cache reuse, restore, cancel & MP4 export', async () => {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ea-test-'));
  const projectId = `proj-ea-${Date.now()}`;
  const clipId = `clip-ea-1`;
  storage.ensureProjectDirs(projectId);

  try {
    const sourceMp4 = await createNoisyVideoFixture(tmpDir);
    const sourceStatBefore = fs.statSync(sourceMp4);

    // 1. Backend detection reports local CPU provider available
    const backends = await detectAvailableAudioBackends();
    assert.equal(backends.ffmpeg_adaptive, true);

    // 2. Acoustic analysis detects noise floor, hum/hiss & computes adaptive DSP plan
    const clipStart = 0.5;
    const clipEnd = 4.5;
    const rawAnalysis = await analyzeAudioForEnhance({
      mediaPath: sourceMp4,
      startTime: clipStart,
      endTime: clipEnd,
    });
    assert.ok(Math.abs(rawAnalysis.durationSec - 4.0) < 0.15);
    assert.ok(rawAnalysis.humRatio > 0.2, `expected noticeable hum ratio, got ${rawAnalysis.humRatio}`);

    const plan = computeAdaptiveDspPlan(rawAnalysis, {
      noiseIntensity: 'high',
      voiceIntensity: 75,
    });
    assert.ok(plan.highpassHz >= 78 && plan.highpassHz <= 105);
    assert.ok(plan.denoiseNrDb >= 8);
    assert.ok(plan.presenceBoostDb > 0.5);

    // 3. Process Enhance Audio slice -> outputs 48kHz WAV with exact duration and quieter silent floor
    const progressEvents: number[] = [];
    const res1 = await processEnhanceAudioForClip({
      projectId,
      clipId,
      mediaId: 'media-ea-test',
      mediaPath: sourceMp4,
      hasAudio: true,
      startTime: clipStart,
      endTime: clipEnd,
      config: {
        enabled: true,
        noiseIntensity: 'high',
        voiceIntensity: 75,
        volumeDb: 0,
        engine: 'auto',
      },
      onProgress: (ev) => progressEvents.push(ev.progressPct),
    });

    assert.equal(res1.config.status, 'ready');
    assert.equal(res1.config.enabled, true);
    assert.ok(progressEvents.includes(100));
    assert.ok(fs.existsSync(res1.wavPath));

    const wavStats = await probeMediaStats(res1.wavPath);
    assert.equal(wavStats.hasAudio, true);
    assert.equal(wavStats.sampleRate, 48000);
    assert.ok(
      Math.abs(wavStats.durationSec - (clipEnd - clipStart)) < 0.08,
      `WAV duration mismatch: ${wavStats.durationSec}`
    );

    // Verify noise energy in the middle silent gap dropped AND speech-to-noise SNR improved cleanly
    const rawSpeechAnalysis = await analyzeAudioForEnhance({
      mediaPath: sourceMp4,
      startTime: 0.6,
      endTime: 1.9,
    });
    const rawGapAnalysis = await analyzeAudioForEnhance({
      mediaPath: sourceMp4,
      startTime: 2.15,
      endTime: 2.85,
    });
    const enhancedSpeechAnalysis = await analyzeAudioForEnhance({
      mediaPath: res1.wavPath,
      startTime: 0.1,
      endTime: 1.4,
    });
    const enhancedGapAnalysis = await analyzeAudioForEnhance({
      mediaPath: res1.wavPath,
      startTime: 1.65,
      endTime: 2.35,
    });
    const rawSnr = rawSpeechAnalysis.speechRmsDb - rawGapAnalysis.speechRmsDb;
    const enhancedSnr = enhancedSpeechAnalysis.speechRmsDb - enhancedGapAnalysis.speechRmsDb;
    assert.ok(
      enhancedGapAnalysis.speechRmsDb < rawGapAnalysis.speechRmsDb - 5,
      `Expected silent-gap noise RMS drop >=5 dB, got raw=${rawGapAnalysis.speechRmsDb} enhanced=${enhancedGapAnalysis.speechRmsDb}`
    );
    assert.ok(
      enhancedSnr > rawSnr + 5,
      `Expected speech-to-noise SNR gain >5 dB, got rawSnr=${rawSnr.toFixed(1)} enhancedSnr=${enhancedSnr.toFixed(1)}`
    );

    // 4. Cache hit reuse when config unchanged, invalidation when config changes
    const mtime1 = fs.statSync(res1.wavPath).mtimeMs;
    const res2 = await processEnhanceAudioForClip({
      projectId,
      clipId,
      mediaId: 'media-ea-test',
      mediaPath: sourceMp4,
      hasAudio: true,
      startTime: clipStart,
      endTime: clipEnd,
      config: res1.config,
    });
    assert.equal(res2.wavPath, res1.wavPath);
    assert.equal(fs.statSync(res2.wavPath).mtimeMs, mtime1);

    const hashDifferentVol = computeEnhanceAudioHash({
      mediaId: 'media-ea-test',
      startTime: clipStart,
      endTime: clipEnd,
      noiseIntensity: 'high',
      voiceIntensity: 75,
      volumeDb: 4,
      engine: 'auto',
    });
    assert.notEqual(hashDifferentVol, res1.config.cacheHash);

    // 5. Cancellation aborts running enhancement cleanly
    const cancelPromise = processEnhanceAudioForClip({
      projectId,
      clipId: `${clipId}-cancel`,
      mediaId: 'media-ea-test',
      mediaPath: sourceMp4,
      hasAudio: true,
      startTime: 0,
      endTime: 5,
      config: { enabled: true, noiseIntensity: 'high', voiceIntensity: 80, volumeDb: 0, engine: 'auto' },
      force: true,
    });
    setTimeout(() => {
      cancelEnhanceAudioTask(`${clipId}-cancel`);
    }, 30);
    await assert.rejects(cancelPromise, (err: unknown) => err instanceof EnhanceAudioCancelledError);

    // 6. Export MP4 using cached enhancedAudioPath (both without and with SpeechCleanup cut)
    const exportedMp4 = path.join(tmpDir, 'exported-enhanced.mp4');
    await renderClipVideo({
      originalPath: sourceMp4,
      outClipPath: exportedMp4,
      startTime: clipStart,
      endTime: clipEnd,
      srcWidth: 640,
      srcHeight: 360,
      hasAudio: true,
      aspectRatio: '9:16',
      cropOffsetX: 0.5,
      framingMode: 'center',
      subtitleEnabled: false,
      enhancedAudioPath: res1.wavPath,
      enhancements: {
        motionGraphics: false,
        aiEmojis: false,
        autoBroll: false,
        autoBrollMode: 'dynamic_cutaway',
        speechCleanup: false,
        speechCleanupMode: 'pauses_and_noise',
        enhanceAudio: true,
        autoSfx: false,
        autoZoom: false,
        autoTransitions: false,
        autoColorCorrection: false,
        voiceDubbing: false,
        voiceDubbingLanguage: '',
        captionTranslation: false,
        captionTranslationLanguage: 'en-US',
      },
    });

    const exportedStats = await probeMediaStats(exportedMp4);
    assert.equal(exportedStats.hasVideo, true);
    assert.equal(exportedStats.hasAudio, true);
    assert.ok(
      Math.abs(exportedStats.durationSec - (clipEnd - clipStart)) < 0.2,
      `Exported MP4 duration mismatch: ${exportedStats.durationSec}`
    );

    // 7. Restore original audio disables enhancement and leaves source file untouched
    const fakeClip: Clip = {
      id: clipId,
      projectId,
      mediaId: 'media-ea-test',
      title: 'Test Clip',
      reason: 'test',
      score: 90,
      startTime: clipStart,
      endTime: clipEnd,
      aspectRatio: '9:16',
      framingMode: 'center',
      cropOffsetX: 0.5,
      enhanceAudio: res1.config,
      enhancements: {
        motionGraphics: false,
        aiEmojis: false,
        autoBroll: false,
        autoBrollMode: 'dynamic_cutaway',
        speechCleanup: false,
        speechCleanupMode: 'pauses_and_noise',
        enhanceAudio: true,
        autoSfx: false,
        autoZoom: false,
        autoTransitions: false,
        autoColorCorrection: false,
        voiceDubbing: false,
        voiceDubbingLanguage: '',
        captionTranslation: false,
        captionTranslationLanguage: 'en-US',
      },
      subtitleStyle: {
        enabled: false,
        presetId: 'viral-bold',
        fontFamily: 'DejaVu Sans',
        fontSize: 48,
        primaryColor: '#FFFFFF',
        highlightColor: '#FACC15',
        outlineColor: '#000000',
        backgroundBox: false,
        backgroundColor: '#000000',
        position: 'bottom',
        wordHighlight: true,
        uppercase: false,
      },
      renderStatus: 'idle',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const restored = restoreOriginalAudioForClip(fakeClip);
    assert.equal(restored.enabled, false);
    assert.equal(fakeClip.enhancements?.enhanceAudio, false);

    const sourceStatAfter = fs.statSync(sourceMp4);
    assert.equal(sourceStatAfter.size, sourceStatBefore.size);
    assert.equal(sourceStatAfter.mtimeMs, sourceStatBefore.mtimeMs);
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
    await fs.promises.rm(storage.getFilePath(path.join('audio_enhanced', projectId)), {
      recursive: true,
      force: true,
    });
    await fs.promises.rm(storage.getFilePath(path.join('clips', projectId)), {
      recursive: true,
      force: true,
    });
  }
});

test('Enhance Audio: default config sanitizer clamps invalid ranges safely', () => {
  const cfg = createDefaultEnhanceAudioConfig({
    enabled: true,
    voiceIntensity: 240,
    volumeDb: -35,
  });
  assert.equal(cfg.voiceIntensity, 100);
  assert.equal(cfg.volumeDb, -12);
});
