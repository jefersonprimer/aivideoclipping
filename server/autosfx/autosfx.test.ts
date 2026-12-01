import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { renderClipVideo } from '../ffmpeg.ts';
import { storage } from '../storage.ts';
import type { Clip, TranscriptSegment } from '../types.ts';
import {
  analyzeVideoForAutoSfx,
  AutoSfxCancelledError,
} from './AutoSfxAnalyzer.ts';
import { renderAutoSfxMixPreviewAudio } from './AutoSfxMixerService.ts';
import {
  applyAutoSfxAction,
  createDefaultAutoSfxConfig,
  selectAutoSfxEvents,
} from './AutoSfxSelectionService.ts';
import {
  ensureBuiltinSfxLibrary,
  listSfxLibrary,
  SFX_CATEGORIES,
} from './SfxLibraryService.ts';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';
const FFPROBE_PATH = process.env.FFPROBE_PATH || '/usr/bin/ffprobe';

async function createMultiEventVideoFixture(tmpDir: string): Promise<string> {
  const outMp4 = path.join(tmpDir, 'autosfx-source.mp4');
  // 7s fixture: scene cut at t=3.0s (dark slate -> warm amber), quiet ambient bed,
  // speech tone at 0.4-1.4s and 5.5-6.6s, sharp audio transient at 1.6s, quiet pause 4.1-5.4s.
  const audioExpr =
    '0.015*sin(2*PI*220*t)*between(t,0.4,1.4)+' +
    '0.015*sin(2*PI*260*t)*between(t,5.5,6.6)+' +
    '0.35*sin(2*PI*500*t)*between(t,1.58,1.72)';

  await execFileAsync(FFMPEG_PATH, [
    '-y',
    '-f',
    'lavfi',
    '-i',
    'color=c=#18181B:s=640x360:r=25:d=3',
    '-f',
    'lavfi',
    '-i',
    'color=c=#B45309:s=640x360:r=25:d=4',
    '-f',
    'lavfi',
    '-i',
    `aevalsrc='${audioExpr}':d=7:s=44100`,
    '-filter_complex',
    '[0:v][1:v]concat=n=2:v=1:a=0[vcat]',
    '-map',
    '[vcat]',
    '-map',
    '2:a',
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

async function measureWindowRmsDb(
  mediaPath: string,
  startSec: number,
  endSec: number
): Promise<number> {
  const { stderr } = await execFileAsync(FFMPEG_PATH, [
    '-ss',
    String(startSec),
    '-to',
    String(endSec),
    '-i',
    mediaPath,
    '-af',
    'astats=metadata=0:reset=0',
    '-f',
    'null',
    '-',
  ]);
  const matches = [...stderr.matchAll(/RMS level dB:\s*(-?\d+(?:\.\d+)?|-inf)/gi)];
  const numeric = matches
    .map((m) => (m[1] === '-inf' ? -96 : Number(m[1])))
    .filter((v) => Number.isFinite(v));
  return numeric.length > 0 ? numeric[numeric.length - 1] : -96;
}

async function probeVideoStats(filePath: string): Promise<{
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

test('Auto SFX: extensível WAV/MP3 library, multimodal analysis, selection, edit/undo, cancel & MP4 mix export', async () => {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'autosfx-test-'));
  const customDropName = `custom-test-pop-${Date.now()}.wav`;
  const customDropPath = storage.resolveSafePath(
    path.join('sfx_library', 'comedy', customDropName)
  );
  const projectId = `proj-sfx-${Date.now()}`;
  const clipId = 'clip-sfx-1';
  storage.ensureProjectDirs(projectId);

  try {
    // 1. Built-in SFX library covers all 6 categories & licenses + auto-discovers dropped WAV files
    await ensureBuiltinSfxLibrary();
    const library = await listSfxLibrary();
    for (const cat of SFX_CATEGORIES) {
      const catItems = library.filter((item) => item.category === cat);
      assert.ok(catItems.length >= 4, `Expected >=4 built-in SFX for ${cat}`);
      assert.ok(catItems.every((item) => item.license.length > 0 && item.durationSec > 0));
    }

    await execFileAsync(FFMPEG_PATH, [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=880:duration=0.4:sample_rate=44100',
      '-ac',
      '2',
      customDropPath,
    ]);
    const refreshedLibrary = await listSfxLibrary('comedy');
    const discoveredCustom = refreshedLibrary.find((i) => i.filename === customDropName);
    assert.ok(discoveredCustom, 'Dropped WAV file should be auto-discovered without code edits');
    assert.equal(discoveredCustom.source, 'custom');

    // 2. Analyze real multi-event MP4 + comedy/surprise Portuguese transcript
    const sourceMp4 = await createMultiEventVideoFixture(tmpDir);
    const clip: Clip = {
      id: clipId,
      projectId,
      mediaId: 'media-sfx-1',
      title: 'Teste Auto SFX',
      reason: 'Momentos variados para teste de SFX',
      score: 90,
      startTime: 0,
      endTime: 7,
      aspectRatio: '9:16',
      framingMode: 'center',
      cropOffsetX: 0.5,
      subtitleStyle: {
        enabled: true,
        presetId: 'viral-bold',
        fontFamily: 'DejaVu Sans',
        fontSize: 52,
        primaryColor: '#FFFFFF',
        highlightColor: '#FACC15',
        outlineColor: '#000000',
        backgroundBox: false,
        backgroundColor: '#000000',
        position: 'bottom',
        wordHighlight: true,
        uppercase: true,
      },
      renderStatus: 'idle',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const segments: TranscriptSegment[] = [
      {
        id: 'seg-1',
        start: 0.4,
        end: 1.4,
        text: 'Mano, não acredito nisso! Que susto absurdo!',
        words: [
          { word: 'Mano,', start: 0.4, end: 0.6 },
          { word: 'não', start: 0.6, end: 0.8 },
          { word: 'acredito', start: 0.8, end: 1.0 },
          { word: 'nisso!', start: 1.0, end: 1.2 },
          { word: 'susto!', start: 1.2, end: 1.4 },
        ],
      },
      {
        id: 'seg-2',
        start: 5.5,
        end: 6.6,
        text: 'Olha essa explosão épica de vitória!',
        words: [
          { word: 'Olha', start: 5.5, end: 5.7 },
          { word: 'explosão', start: 5.7, end: 6.1 },
          { word: 'vitória!', start: 6.1, end: 6.6 },
        ],
      },
    ];

    const stages: string[] = [];
    const analysis = await analyzeVideoForAutoSfx({
      clip,
      mediaPath: sourceMp4,
      hasAudio: true,
      segments,
      onProgress: (stage) => stages.push(stage),
    });

    assert.ok(analysis.usedVisualScan);
    assert.ok(analysis.usedAudioScan);
    assert.ok(analysis.moments.length >= 3, 'Should detect visual, audio & transcript moments');
    assert.ok(stages.includes('analyzing_visual'));
    assert.ok(stages.includes('analyzing_audio'));

    // 3. Selection, style adaptation, anti-repetition & regeneration reusing cache
    const selected1 = selectAutoSfxEvents({
      analysis,
      library: refreshedLibrary,
      clipDuration: 7,
      style: 'comedy',
      intensity: 80,
      duckDuringSpeech: true,
      seed: 0,
    });
    assert.ok(selected1.length >= 2, 'Should select multiple synced SFX events');
    for (let i = 1; i < selected1.length; i++) {
      assert.notEqual(
        selected1[i].sfxId,
        selected1[i - 1].sfxId,
        'Consecutive SFX events should avoid identical sound repetition'
      );
      assert.ok(selected1[i].startSec + selected1[i].durationSec <= 7.05);
    }

    const selected2 = selectAutoSfxEvents({
      analysis,
      library: refreshedLibrary,
      clipDuration: 7,
      style: 'comedy',
      intensity: 80,
      duckDuringSpeech: true,
      seed: 3,
    });
    assert.ok(selected2.length >= 2);

    // 4. Draft apply, edit, delete, manual add, undo, redo & remove_all actions
    let cfg = createDefaultAutoSfxConfig({
      enabled: false,
      style: 'comedy',
      intensity: 80,
      draftEvents: selected1,
      hasPendingDraft: true,
      analysisCache: analysis,
    });

    cfg = applyAutoSfxAction({
      config: cfg,
      action: 'apply_draft',
      clipDuration: 7,
      library: refreshedLibrary,
    });
    assert.equal(cfg.enabled, true);
    assert.equal(cfg.hasPendingDraft, false);
    assert.equal(cfg.events.length, selected1.length);

    const firstEventId = cfg.events[0].id;
    cfg = applyAutoSfxAction({
      config: cfg,
      action: 'update_event',
      eventId: firstEventId,
      eventPatch: { startSec: 2.2, volume: 0.9 },
      clipDuration: 7,
      library: refreshedLibrary,
    });
    assert.equal(cfg.events.find((e) => e.id === firstEventId)?.startSec, 2.2);

    cfg = applyAutoSfxAction({
      config: cfg,
      action: 'undo',
      clipDuration: 7,
      library: refreshedLibrary,
    });
    assert.notEqual(cfg.events.find((e) => e.id === firstEventId)?.startSec, 2.2);

    cfg = applyAutoSfxAction({
      config: cfg,
      action: 'redo',
      clipDuration: 7,
      library: refreshedLibrary,
    });
    assert.equal(cfg.events.find((e) => e.id === firstEventId)?.startSec, 2.2);

    cfg = applyAutoSfxAction({
      config: cfg,
      action: 'add_manual_event',
      manualEvent: { sfxId: discoveredCustom.id, startSec: 4.5, volume: 0.95 },
      clipDuration: 7,
      library: refreshedLibrary,
    });
    assert.ok(cfg.events.some((e) => e.sfxId === discoveredCustom.id));

    cfg = applyAutoSfxAction({
      config: cfg,
      action: 'delete_event',
      eventId: firstEventId,
      clipDuration: 7,
      library: refreshedLibrary,
    });
    assert.equal(cfg.events.some((e) => e.id === firstEventId), false);

    // 5. Cancellation throws AutoSfxCancelledError
    const abortCtrl = new AbortController();
    abortCtrl.abort();
    await assert.rejects(
      () =>
        analyzeVideoForAutoSfx({
          clip,
          mediaPath: sourceMp4,
          hasAudio: true,
          segments,
          signal: abortCtrl.signal,
        }),
      AutoSfxCancelledError
    );

    // 6. Preview WAV mix + real MP4 export with measurable SFX audio presence
    const impactItem = refreshedLibrary.find((i) => i.id === 'impact-sub-boom') ?? refreshedLibrary[0];
    const renderSfxConfig = createDefaultAutoSfxConfig({
      enabled: true,
      masterVolume: 1.25,
      events: [
        {
          id: 'ev-export-1',
          sfxId: impactItem.id,
          name: impactItem.name,
          category: impactItem.category,
          startSec: 2.3,
          durationSec: 0.9,
          trimStartSec: 0,
          volume: 1.15,
          fadeInSec: 0.02,
          fadeOutSec: 0.12,
          reason: 'Teste de exportação',
          confidence: 0.95,
          source: 'manual',
        },
      ],
    });

    const preview = await renderAutoSfxMixPreviewAudio({
      clip,
      mediaPath: sourceMp4,
      hasAudio: true,
      events: renderSfxConfig.events,
      masterVolume: renderSfxConfig.masterVolume,
    });
    assert.ok(fs.existsSync(preview.absPath));
    assert.ok(fs.statSync(preview.absPath).size > 2000);

    const outBaselineMp4 = path.join(tmpDir, 'out-baseline.mp4');
    const outWithSfxMp4 = path.join(tmpDir, 'out-with-sfx.mp4');

    await renderClipVideo({
      originalPath: sourceMp4,
      outClipPath: outBaselineMp4,
      startTime: 0,
      endTime: 7,
      srcWidth: 640,
      srcHeight: 360,
      hasAudio: true,
      aspectRatio: '9:16',
      cropOffsetX: 0.5,
      subtitleEnabled: false,
    });

    await renderClipVideo({
      originalPath: sourceMp4,
      outClipPath: outWithSfxMp4,
      startTime: 0,
      endTime: 7,
      srcWidth: 640,
      srcHeight: 360,
      hasAudio: true,
      aspectRatio: '9:16',
      cropOffsetX: 0.5,
      subtitleEnabled: false,
      autoSfx: renderSfxConfig,
    });

    const stats = await probeVideoStats(outWithSfxMp4);
    assert.equal(stats.hasVideo, true);
    assert.equal(stats.hasAudio, true);
    assert.ok(Math.abs(stats.durationSec - 7) < 0.35);

    const baseWindowDb = await measureWindowRmsDb(outBaselineMp4, 2.3, 3.1);
    const sfxWindowDb = await measureWindowRmsDb(outWithSfxMp4, 2.3, 3.1);
    assert.ok(
      sfxWindowDb > baseWindowDb + 10,
      `Expected SFX window RMS (${sfxWindowDb} dB) to be clearly louder than quiet baseline (${baseWindowDb} dB)`
    );

    const cleared = applyAutoSfxAction({
      config: renderSfxConfig,
      action: 'remove_all',
      clipDuration: 7,
      library: refreshedLibrary,
    });
    assert.equal(cleared.events.length, 0);
    assert.equal(cleared.enabled, false);
  } finally {
    fs.rmSync(customDropPath, { force: true });
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(storage.resolveSafePath(path.join('sfx_cache', clipId)), {
      recursive: true,
      force: true,
    });
  }
});
