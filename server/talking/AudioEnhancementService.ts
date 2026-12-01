import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import { storage } from '../storage.ts';
import type {
  AudioEnhancementPreset,
  TalkingAudioEnhancementConfig,
  TalkingBackgroundMusicConfig,
} from '../types.ts';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

export interface MusicLibraryTrack {
  id: string;
  name: string;
  mood: string;
  bpm: number;
  durationSec: number;
  previewUrl: string;
  fileName: string;
  expr: string;
}

export const MUSIC_LIBRARY_TRACKS: MusicLibraryTrack[] = [
  {
    id: 'lofi-chill',
    name: 'Lo-Fi Estúdio',
    mood: 'Calmo · Podcast & Conversa',
    bpm: 78,
    durationSec: 45,
    previewUrl: '/api/v1/music/library/lofi-chill',
    fileName: 'lofi-chill.wav',
    expr: '0.16*sin(2*PI*220*t)+0.11*sin(2*PI*261.63*t)+0.09*sin(2*PI*329.63*t)+0.07*sin(2*PI*392*t)*(0.6+0.4*sin(2*PI*1.3*t))',
  },
  {
    id: 'corporate-tech',
    name: 'Tech Clareza',
    mood: 'Moderno · Educativo & Negócios',
    bpm: 108,
    durationSec: 45,
    previewUrl: '/api/v1/music/library/corporate-tech',
    fileName: 'corporate-tech.wav',
    expr: '0.15*sin(2*PI*261.63*t)*(0.65+0.35*sin(2*PI*1.8*t))+0.11*sin(2*PI*392*t)+0.08*sin(2*PI*523.25*t)*(0.5+0.5*sin(2*PI*3.6*t))',
  },
  {
    id: 'podcast-warm',
    name: 'Warm Lounge',
    mood: 'Acolhedor · Entrevista & Storytelling',
    bpm: 86,
    durationSec: 45,
    previewUrl: '/api/v1/music/library/podcast-warm',
    fileName: 'podcast-warm.wav',
    expr: '0.17*sin(2*PI*196*t)+0.12*sin(2*PI*246.94*t)+0.08*sin(2*PI*293.66*t)+0.06*sin(2*PI*392*t)*(0.55+0.45*sin(2*PI*0.7*t))',
  },
  {
    id: 'cinematic-pulse',
    name: 'Cinematográfico Suave',
    mood: 'Inspirador · Documentário & Opinião',
    bpm: 94,
    durationSec: 45,
    previewUrl: '/api/v1/music/library/cinematic-pulse',
    fileName: 'cinematic-pulse.wav',
    expr: '0.18*sin(2*PI*174.61*t)*(0.7+0.3*sin(2*PI*0.5*t))+0.12*sin(2*PI*261.63*t)+0.09*sin(2*PI*349.23*t)+0.05*sin(2*PI*440*t)',
  },
  {
    id: 'ambient-focus',
    name: 'Foco Minimalista',
    mood: 'Discreto · Aulas & Explicações',
    bpm: 72,
    durationSec: 45,
    previewUrl: '/api/v1/music/library/ambient-focus',
    fileName: 'ambient-focus.wav',
    expr: '0.15*sin(2*PI*246.94*t)+0.12*sin(2*PI*329.63*t)+0.08*sin(2*PI*493.88*t)*(0.5+0.5*sin(2*PI*0.4*t))',
  },
];

export function resolveAudioPresetConfig(
  preset: AudioEnhancementPreset,
  enabled: boolean = true
): TalkingAudioEnhancementConfig {
  switch (preset) {
    case 'podcast':
      return {
        enabled,
        preset,
        noiseReduction: true,
        hissReduction: true,
        humReduction: true,
        normalize: true,
        compression: true,
        voiceEq: true,
        peakLimiter: true,
        clarityBoost: true,
        outputGainDb: 0,
      };
    case 'studio_voice':
      return {
        enabled,
        preset,
        noiseReduction: true,
        hissReduction: true,
        humReduction: true,
        normalize: true,
        compression: true,
        voiceEq: true,
        peakLimiter: true,
        clarityBoost: true,
        outputGainDb: 1.5,
      };
    case 'strong_noise_reduction':
      return {
        enabled,
        preset,
        noiseReduction: true,
        hissReduction: true,
        humReduction: true,
        normalize: true,
        compression: true,
        voiceEq: true,
        peakLimiter: true,
        clarityBoost: false,
        outputGainDb: 1,
      };
    case 'natural':
      return {
        enabled,
        preset,
        noiseReduction: false,
        hissReduction: false,
        humReduction: true,
        normalize: true,
        compression: false,
        voiceEq: false,
        peakLimiter: true,
        clarityBoost: false,
        outputGainDb: 0,
      };
    case 'voice_clean':
    default:
      return {
        enabled,
        preset: 'voice_clean',
        noiseReduction: true,
        hissReduction: true,
        humReduction: true,
        normalize: true,
        compression: true,
        voiceEq: true,
        peakLimiter: true,
        clarityBoost: false,
        outputGainDb: 0,
      };
  }
}

/**
 * Ensures the royalty-free procedural background track exists as a cached WAV file in storage.
 */
export async function ensureLibraryMusicTrack(trackId: string): Promise<string> {
  const track =
    MUSIC_LIBRARY_TRACKS.find((t) => t.id === trackId) ?? MUSIC_LIBRARY_TRACKS[0];
  const relPath = path.join('music_library', track.fileName);
  const absPath = storage.getFilePath(relPath);
  if (fs.existsSync(absPath) && fs.statSync(absPath).size > 2048) {
    return absPath;
  }

  await fs.promises.mkdir(path.dirname(absPath), { recursive: true });
  await execFileAsync(
    FFMPEG_PATH,
    [
      '-y',
      '-f',
      'lavfi',
      '-i',
      `aevalsrc='${track.expr}':d=${track.durationSec}:s=44100`,
      '-af',
      'lowpass=f=2400,highpass=f=90,afade=t=in:st=0:d=1.2,afade=t=out:st=43:d=2',
      '-c:a',
      'pcm_s16le',
      absPath,
    ],
    { maxBuffer: 1024 * 1024 * 8 }
  );

  return absPath;
}

/**
 * Builds FFmpeg voice enhancement filter list according to preset + manual toggles.
 */
export function buildVoiceEnhancementFilters(
  config: TalkingAudioEnhancementConfig
): string[] {
  if (!config.enabled) return [];

  const filters: string[] = [];
  if (config.humReduction) {
    filters.push('highpass=f=85');
  }
  if (config.noiseReduction) {
    const nf = config.preset === 'strong_noise_reduction' ? -30 : -22;
    filters.push(`afftdn=nf=${nf}`);
  }
  if (config.hissReduction) {
    filters.push('lowpass=f=12500');
  }
  if (config.voiceEq) {
    filters.push('equalizer=f=180:t=q:w=1.2:g=2.5,equalizer=f=3000:t=q:w=1.3:g=2.8');
  }
  if (config.clarityBoost) {
    filters.push('equalizer=f=4800:t=q:w=1.5:g=2.4');
  }
  if (config.compression) {
    const ratio = config.preset === 'studio_voice' ? 3.5 : 2.8;
    filters.push(`acompressor=threshold=-20dB:ratio=${ratio}:attack=8:release=80`);
  }
  if (config.normalize) {
    filters.push('loudnorm=I=-16:TP=-1.5:LRA=11');
  }
  if (config.outputGainDb && Math.abs(config.outputGainDb) >= 0.2) {
    const clampedGain = Math.max(-12, Math.min(12, config.outputGainDb));
    filters.push(`volume=${clampedGain.toFixed(1)}dB`);
  }
  if (config.peakLimiter) {
    filters.push('alimiter=limit=0.95');
  }
  return filters;
}

/**
 * Resolves the background music file path (uploaded custom audio or built-in library WAV).
 */
export async function resolveBackgroundMusicPath(
  music: TalkingBackgroundMusicConfig
): Promise<string | null> {
  if (!music.enabled) return null;
  if (music.customRelativePath && storage.fileExists(music.customRelativePath)) {
    return storage.getFilePath(music.customRelativePath);
  }
  return ensureLibraryMusicTrack(music.trackId || 'lofi-chill');
}

/**
 * Builds an FFmpeg audio graph combining enhanced speech [voiceLabel] and looped background music
 * from input index `musicInputIdx`, with volume, fade-in/fade-out, and optional sidechain auto-ducking.
 */
export function buildSpeechPlusMusicGraph(params: {
  voiceInLabel: string;
  musicInputIdx: number;
  outLabel: string;
  durationSec: number;
  audioConfig: TalkingAudioEnhancementConfig;
  musicConfig: TalkingBackgroundMusicConfig;
  skipVoiceFilters?: boolean;
}): string[] {
  const {
    voiceInLabel,
    musicInputIdx,
    outLabel,
    durationSec,
    audioConfig,
    musicConfig,
    skipVoiceFilters = false,
  } = params;

  const voiceFilters = skipVoiceFilters ? [] : buildVoiceEnhancementFilters(audioConfig);
  const graph: string[] = [];

  const voicePrep = voiceFilters.length
    ? `${voiceInLabel}aresample=44100,aformat=channel_layouts=stereo,${voiceFilters.join(',')}[vclean]`
    : `${voiceInLabel}aresample=44100,aformat=channel_layouts=stereo[vclean]`;
  graph.push(voicePrep);

  const vol = Math.max(0.02, Math.min(0.45, musicConfig.volume ?? 0.14));
  const fadeIn = Math.max(0, Math.min(4, musicConfig.fadeInSec ?? 0.8));
  const fadeOut = Math.max(0, Math.min(5, musicConfig.fadeOutSec ?? 1.2));
  const fadeOutStart = Math.max(0, durationSec - fadeOut);

  const musicChainParts = [
    `aresample=44100`,
    `aformat=channel_layouts=stereo`,
    `atrim=start=0:end=${durationSec.toFixed(3)}`,
    `asetpts=PTS-STARTPTS`,
    `volume=${vol.toFixed(3)}`,
  ];
  if (fadeIn > 0.05) {
    musicChainParts.push(`afade=t=in:st=0:d=${fadeIn.toFixed(2)}`);
  }
  if (fadeOut > 0.05 && durationSec > fadeOut + 0.2) {
    musicChainParts.push(
      `afade=t=out:st=${fadeOutStart.toFixed(2)}:d=${fadeOut.toFixed(2)}`
    );
  }

  graph.push(`[${musicInputIdx}:a]${musicChainParts.join(',')}[mus_base]`);

  if (musicConfig.autoDucking) {
    graph.push(`[vclean]asplit=2[vmain][vkey]`);
    graph.push(
      `[mus_base][vkey]sidechaincompress=threshold=0.03:ratio=5:attack=15:release=260[mus_ducked]`
    );
    graph.push(
      `[vmain][mus_ducked]amix=inputs=2:duration=first:normalize=0${outLabel}`
    );
  } else {
    graph.push(
      `[vclean][mus_base]amix=inputs=2:duration=first:normalize=0${outLabel}`
    );
  }

  return graph;
}
