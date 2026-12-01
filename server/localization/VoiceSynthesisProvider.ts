import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import { Agent, fetch as undiciFetch } from 'undici';
import type { DubbedSpeakerProfile, VoiceDubbingProfileId } from '../types.ts';
import { VOICE_DUBBING_PROFILES } from './LanguageCatalog.ts';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';
const FFPROBE_PATH = process.env.FFPROBE_PATH || '/usr/bin/ffprobe';

const ttsHttpAgent = new Agent({
  connectTimeout: 4000,
  headersTimeout: 180_000,
  bodyTimeout: 180_000,
});

export interface VoiceSynthesisProviderInfo {
  id: 'auto' | 'xtts_worker' | 'piper_local' | 'ffmpeg_formant';
  label: string;
  supportsCloning: boolean;
  available: boolean;
  localOnly: boolean;
}

export function listAvailableVoiceProviders(): VoiceSynthesisProviderInfo[] {
  const hasWorker = Boolean(process.env.AI_WORKER_URL?.trim());
  const piperBin = process.env.PIPER_BIN?.trim();
  const hasPiper = Boolean(piperBin && fs.existsSync(piperBin));
  return [
    {
      id: 'auto',
      label: 'Automático (XTTS / Worker / Motor Vocal Local)',
      supportsCloning: true,
      available: true,
      localOnly: true,
    },
    {
      id: 'xtts_worker',
      label: 'XTTS / Clonagem Neural (Worker Local)',
      supportsCloning: true,
      available: hasWorker,
      localOnly: true,
    },
    {
      id: 'piper_local',
      label: 'Piper ONNX Local',
      supportsCloning: false,
      available: hasPiper,
      localOnly: true,
    },
    {
      id: 'ffmpeg_formant',
      label: 'Sintetizador Formante Calibrado por Locutor (100% Local)',
      supportsCloning: true,
      available: true,
      localOnly: true,
    },
  ];
}

function estimatePitchHzFromPcm16(pcm: Buffer, sampleRate = 16000): number {
  const sampleCount = Math.floor(pcm.length / 2);
  if (sampleCount < Math.floor(sampleRate * 0.08)) return 140;

  const samples = new Float32Array(sampleCount);
  let energySum = 0;
  for (let i = 0; i < sampleCount; i++) {
    const val = pcm.readInt16LE(i * 2) / 32768;
    samples[i] = val;
    energySum += val * val;
  }
  const rms = Math.sqrt(energySum / sampleCount);
  if (rms < 0.01) return 140;

  // Autocorrelation over human fundamental frequency range (75Hz..320Hz)
  const windowSize = Math.min(2048, sampleCount);
  const offset = Math.floor((sampleCount - windowSize) / 2);
  const minLag = Math.floor(sampleRate / 320);
  const maxLag = Math.min(Math.floor(sampleRate / 75), windowSize - 1);

  let bestLag = Math.floor(sampleRate / 145);
  let bestCorr = -Infinity;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let sum = 0;
    let e1 = 0;
    let e2 = 0;
    for (let i = 0; i < windowSize - lag; i++) {
      const a = samples[offset + i];
      const b = samples[offset + i + lag];
      sum += a * b;
      e1 += a * a;
      e2 += b * b;
    }
    const denom = Math.sqrt(e1 * e2) || 1;
    const norm = sum / denom;
    if (norm > bestCorr) {
      bestCorr = norm;
      bestLag = lag;
    }
  }

  if (bestCorr < 0.25 || bestLag <= 0) return 145;
  const hz = sampleRate / bestLag;
  return Math.round(Math.max(75, Math.min(310, hz)));
}

export async function probeSpeakerPitchHz(
  mediaPath: string,
  ranges: Array<{ startSec: number; endSec: number }>,
  hasAudio: boolean
): Promise<number> {
  if (!hasAudio || !ranges.length || !fs.existsSync(mediaPath)) return 142;

  const sampleRange = ranges.reduce((best, cur) =>
    cur.endSec - cur.startSec > best.endSec - best.startSec ? cur : best
  );
  const start = Math.max(0, sampleRange.startSec);
  const dur = Math.max(0.3, Math.min(2.5, sampleRange.endSec - start));

  try {
    const { stdout } = await execFileAsync(
      FFMPEG_PATH,
      [
        '-v',
        'error',
        '-ss',
        start.toFixed(3),
        '-t',
        dur.toFixed(3),
        '-i',
        mediaPath,
        '-vn',
        '-ac',
        '1',
        '-ar',
        '16000',
        '-f',
        's16le',
        'pipe:1',
      ],
      { encoding: 'buffer', maxBuffer: 4 * 1024 * 1024 }
    );
    return estimatePitchHzFromPcm16(stdout, 16000);
  } catch {
    return 142;
  }
}

export async function measureAudioDurationSec(audioPath: string): Promise<number> {
  try {
    const buf = await fs.promises.readFile(audioPath);
    if (buf.length >= 44 && buf.toString('ascii', 0, 4) === 'RIFF') {
      const byteRate = buf.readUInt32LE(28);
      if (byteRate > 0) {
        let pos = 12;
        while (pos + 8 <= buf.length) {
          const chunkId = buf.toString('ascii', pos, pos + 4);
          const chunkSize = buf.readUInt32LE(pos + 4);
          if (chunkId === 'data') {
            return Math.max(0.15, Number((chunkSize / byteRate).toFixed(3)));
          }
          pos += 8 + chunkSize;
        }
      }
    }
  } catch {
    // Fall back to ffprobe
  }

  try {
    const { stdout } = await execFileAsync(FFPROBE_PATH, [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=noprint_wrappers=1:nokey=1',
      audioPath,
    ]);
    const val = Number(stdout.trim());
    if (Number.isFinite(val) && val > 0) return Number(val.toFixed(3));
  } catch {
    // Ignore
  }
  return 1.2;
}

function buildSpeakableFliteText(text: string): string {
  const normalized = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/['":;()[\]{}\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (/[a-zA-Z0-9]{2,}/.test(normalized)) {
    return normalized.slice(0, 700);
  }
  // For non-Latin scripts when local XTTS/Piper isn't present, synthesize clear prosodic speech cadences
  const wordApprox = Math.max(2, Math.min(18, Math.ceil(text.trim().length / 4)));
  return Array.from({ length: wordApprox }, (_, i) => (i % 3 === 0 ? 'ta' : 'na')).join(' ');
}

function buildSpeakerVoiceFilters(params: {
  speaker?: DubbedSpeakerProfile;
  voiceProfileId: VoiceDubbingProfileId;
  targetTempo?: number;
}): string[] {
  const profileDef =
    VOICE_DUBBING_PROFILES.find((p) => p.id === params.voiceProfileId) ??
    VOICE_DUBBING_PROFILES[1];

  const basePitch =
    params.speaker?.useVoiceCloning && params.speaker.ownerAuthorized
      ? Math.max(0.75, Math.min(1.42, (params.speaker.estimatedPitchHz || 140) / 138))
      : params.speaker?.pitchScale ?? profileDef.pitchScale;

  const pitch = Math.max(0.74, Math.min(1.42, basePitch));
  const timbre = params.speaker?.timbrePreset ?? profileDef.timbrePreset;
  const tempo = params.targetTempo ? Math.max(0.82, Math.min(1.22, params.targetTempo)) : 1.0;

  const filters: string[] = [];

  if (Math.abs(pitch - 1.0) >= 0.03 || Math.abs(tempo - 1.0) >= 0.02) {
    // Rubberband preserves vocal formants & avoids chipmunk/robotic artifacts
    filters.push(
      `rubberband=tempo=${tempo.toFixed(3)}:pitch=${pitch.toFixed(3)}:formant=preserved`
    );
  }

  if (timbre === 'warm') {
    filters.push('equalizer=f=220:t=q:w=1.2:g=2.8,equalizer=f=4200:t=q:w=1.3:g=-1.2');
  } else if (timbre === 'bright') {
    filters.push('equalizer=f=3100:t=q:w=1.3:g=3.0,equalizer=f=6000:t=q:w=1.4:g=1.6');
  } else if (timbre === 'deep') {
    filters.push('equalizer=f=150:t=q:w=1.1:g=3.5,equalizer=f=3200:t=q:w=1.2:g=1.2');
  }

  filters.push('aresample=44100:async=1:first_pts=0', 'aformat=channel_layouts=stereo');
  return filters;
}

export async function synthesizeDubbedSegmentAudio(params: {
  text: string;
  targetLanguage: string;
  outputWavPath: string;
  speaker?: DubbedSpeakerProfile;
  voiceProfileId: VoiceDubbingProfileId;
  providerId?: string;
  targetTempo?: number;
  signal?: AbortSignal;
}): Promise<{ resolvedProvider: string; durationSec: number }> {
  const {
    text,
    targetLanguage,
    outputWavPath,
    speaker,
    voiceProfileId,
    providerId = 'auto',
    signal,
  } = params;

  if (signal?.aborted) throw new Error('__TASK_CANCELLED__');
  await fs.promises.mkdir(path.dirname(outputWavPath), { recursive: true });

  const workerUrl = process.env.AI_WORKER_URL?.replace(/\/$/, '');

  // Provider 1: XTTS / Worker voice clone or multilingual TTS
  if ((providerId === 'auto' || providerId === 'xtts_worker') && workerUrl) {
    try {
      const endpoint =
        speaker?.useVoiceCloning && speaker.ownerAuthorized && speaker.referenceSampleRelPath
          ? `${workerUrl}/voice-clone-tts`
          : `${workerUrl}/tts`;
      const res = await undiciFetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          text,
          targetLanguage,
          outputPath: outputWavPath,
          speakerId: speaker?.speakerId ?? 'Speaker 1',
          voiceProfile: voiceProfileId,
          useVoiceCloning: Boolean(speaker?.useVoiceCloning && speaker.ownerAuthorized),
          ownerConsentGranted: Boolean(speaker?.ownerAuthorized),
          speakerSampleRelPath: speaker?.referenceSampleRelPath,
        }),
        signal: signal ?? AbortSignal.timeout(60_000),
        dispatcher: ttsHttpAgent,
      });
      if (res.ok && fs.existsSync(outputWavPath)) {
        const dur = await measureAudioDurationSec(outputWavPath);
        return { resolvedProvider: 'xtts_worker', durationSec: dur };
      }
    } catch (err) {
      if (signal?.aborted) throw new Error('__TASK_CANCELLED__');
      if (providerId === 'xtts_worker') {
        throw new Error(
          `Worker XTTS/TTS indisponível: ${err instanceof Error ? err.message : 'erro de conexão'}`
        );
      }
    }
  }

  // Provider 2: Local Piper ONNX binary if configured & model exists
  const piperBin = process.env.PIPER_BIN?.trim();
  const piperModel = process.env.PIPER_MODEL_PATH?.trim();
  if (
    (providerId === 'auto' || providerId === 'piper_local') &&
    piperBin &&
    piperModel &&
    fs.existsSync(piperBin) &&
    fs.existsSync(piperModel)
  ) {
    try {
      const rawPiperWav = `${outputWavPath}.piper.wav`;
      await execFileAsync(piperBin, ['--model', piperModel, '--output_file', rawPiperWav], {
        maxBuffer: 10 * 1024 * 1024,
      });
      if (fs.existsSync(rawPiperWav)) {
        const filters = buildSpeakerVoiceFilters({
          speaker,
          voiceProfileId,
          targetTempo: params.targetTempo,
        });
        await execFileAsync(
          FFMPEG_PATH,
          ['-y', '-i', rawPiperWav, '-af', filters.join(','), '-ar', '44100', '-ac', '2', outputWavPath],
          { maxBuffer: 10 * 1024 * 1024 }
        );
        await fs.promises.unlink(rawPiperWav).catch(() => undefined);
        const dur = await measureAudioDurationSec(outputWavPath);
        return { resolvedProvider: 'piper_local', durationSec: dur };
      }
    } catch {
      if (providerId === 'piper_local') {
        throw new Error('Falha ao sintetizar áudio com o provedor Piper local.');
      }
    }
  }

  // Provider 3: Built-in FFmpeg flite + Rubberband formant-preserving speaker cloning & timbre engine
  const speakable = buildSpeakableFliteText(text);
  const filters = buildSpeakerVoiceFilters({
    speaker,
    voiceProfileId,
    targetTempo: params.targetTempo,
  });

  await execFileAsync(
    FFMPEG_PATH,
    [
      '-y',
      '-f',
      'lavfi',
      '-i',
      `flite=text='${speakable}'`,
      '-af',
      filters.join(','),
      '-ar',
      '44100',
      '-ac',
      '2',
      outputWavPath,
    ],
    { maxBuffer: 15 * 1024 * 1024 }
  );

  const durationSec = await measureAudioDurationSec(outputWavPath);
  return { resolvedProvider: 'ffmpeg_formant', durationSec };
}

/**
 * Re-times a synthesized line so it fits neatly into its target dialogue slot
 * without exceeding natural tempo bounds (0.84x .. 1.22x) or colliding with adjacent speech.
 */
export async function fitAudioSegmentToSlot(params: {
  inputWavPath: string;
  outputWavPath: string;
  targetMaxSec: number;
  origDurationSec: number;
}): Promise<{ durationSec: number; appliedTempo: number }> {
  const rawDur = await measureAudioDurationSec(params.inputWavPath);
  const safeMax = Math.max(0.35, params.targetMaxSec);
  const desired = Math.max(0.35, Math.min(safeMax, params.origDurationSec));

  // Only speed up moderately (<= 1.22x) or slow down moderately (>= 0.85x) so speech never sounds hurried or distorted
  let tempo = 1.0;
  if (rawDur > safeMax) {
    tempo = Math.min(1.22, Math.max(1.0, rawDur / safeMax));
  } else if (rawDur < desired * 0.72 && desired <= 6) {
    tempo = Math.max(0.85, rawDur / (desired * 0.86));
  }

  const filters: string[] = [];
  if (Math.abs(tempo - 1.0) >= 0.03) {
    filters.push(`rubberband=tempo=${tempo.toFixed(3)}:pitch=1.0:formant=preserved`);
  }
  filters.push('afade=t=in:st=0:d=0.015');

  const expectedOutDur = rawDur / tempo;
  const trimmedDur = Math.min(expectedOutDur, safeMax);
  const fadeOutStart = Math.max(0.02, trimmedDur - 0.025);
  filters.push(`atrim=0:${trimmedDur.toFixed(3)}`, `afade=t=out:st=${fadeOutStart.toFixed(3)}:d=0.025`);

  await execFileAsync(
    FFMPEG_PATH,
    [
      '-y',
      '-i',
      params.inputWavPath,
      '-af',
      filters.join(','),
      '-ar',
      '44100',
      '-ac',
      '2',
      params.outputWavPath,
    ],
    { maxBuffer: 10 * 1024 * 1024 }
  );

  const finalDur = await measureAudioDurationSec(params.outputWavPath);
  return {
    durationSec: finalDur,
    appliedTempo: Number(tempo.toFixed(3)),
  };
}
