import fs from 'fs';
import path from 'path';
import type {
  EnhanceAudioAnalysis,
  EnhanceAudioAppliedParams,
  EnhanceAudioConfig,
  EnhanceAudioEngine,
} from '../types.ts';
import { clampNumber, runCancellableProcess } from './AudioAnalyzer.ts';

const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

export type ResolvedDenoiserEngine = 'ffmpeg_adaptive' | 'rnnoise' | 'deepfilternet';

export interface DenoiseRunParams {
  inputWavPath: string;
  outputWavPath: string;
  analysis: EnhanceAudioAnalysis;
  plan: EnhanceAudioAppliedParams;
  config: EnhanceAudioConfig;
  signal?: AbortSignal;
}

export interface AudioDenoiserProvider {
  id: ResolvedDenoiserEngine;
  label: string;
  isAvailable(): Promise<boolean>;
  denoiseWav(params: DenoiseRunParams): Promise<void>;
}

function findRnnoiseModelPath(): string | null {
  const explicit = process.env.RNNOISE_MODEL_PATH?.trim();
  if (explicit && fs.existsSync(explicit)) {
    return explicit;
  }

  const candidateDirs = [
    path.resolve(process.cwd(), 'models', 'rnnoise'),
    path.resolve(process.cwd(), 'models'),
    '/usr/local/share/rnnoise',
    '/usr/share/rnnoise',
  ];

  for (const dir of candidateDirs) {
    if (!fs.existsSync(dir)) continue;
    try {
      const files = fs.readdirSync(dir);
      const match = files.find((f) => f.toLowerCase().endsWith('.rnnn'));
      if (match) {
        return path.join(dir, match);
      }
    } catch {
      // Ignore unreadable dir
    }
  }
  return null;
}

async function hasCommand(bin: string, args: string[]): Promise<boolean> {
  try {
    await runCancellableProcess(bin, args, undefined, 4000);
    return true;
  } catch {
    return false;
  }
}

let cachedAvailability:
  | {
      deepfilternetBin: string | null;
      deepfilternetPython: boolean;
      rnnoiseModelPath: string | null;
    }
  | null = null;

export async function detectAvailableAudioBackends(forceRefresh = false): Promise<{
  ffmpeg_adaptive: boolean;
  rnnoise: boolean;
  deepfilternet: boolean;
  rnnoiseModelPath: string | null;
  deepfilternetCommand: 'bin' | 'python' | null;
}> {
  if (!cachedAvailability || forceRefresh) {
    const rnnoiseModelPath = findRnnoiseModelPath();
    const customDf = process.env.DEEPFILTER_BIN?.trim() || 'deepFilter';
    const hasDfBin = await hasCommand(customDf, ['--help']);
    const hasDfPy = hasDfBin
      ? false
      : await hasCommand('python3', ['-c', 'import df.enhance']);

    cachedAvailability = {
      deepfilternetBin: hasDfBin ? customDf : null,
      deepfilternetPython: hasDfPy,
      rnnoiseModelPath,
    };
  }

  return {
    ffmpeg_adaptive: true,
    rnnoise: Boolean(cachedAvailability.rnnoiseModelPath),
    deepfilternet: Boolean(
      cachedAvailability.deepfilternetBin || cachedAvailability.deepfilternetPython
    ),
    rnnoiseModelPath: cachedAvailability.rnnoiseModelPath,
    deepfilternetCommand: cachedAvailability.deepfilternetBin
      ? 'bin'
      : cachedAvailability.deepfilternetPython
        ? 'python'
        : null,
  };
}

function escapeFilterValue(value: string): string {
  return value.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

export class FfmpegAdaptiveDenoiserProvider implements AudioDenoiserProvider {
  id: ResolvedDenoiserEngine = 'ffmpeg_adaptive';
  label = 'FFmpeg Adaptive Spectral Denoiser (CPU)';

  async isAvailable(): Promise<boolean> {
    return true;
  }

  async denoiseWav(params: DenoiseRunParams): Promise<void> {
    const { inputWavPath, outputWavPath, analysis, plan, config, signal } = params;
    const filters: string[] = [];

    if (config.noiseIntensity !== 'low' || analysis.clippingCount > 0) {
      filters.push('adeclick');
    }
    if (analysis.clippingCount > 5 || analysis.peakDb >= -0.3) {
      filters.push('adeclip');
    }

    filters.push(`highpass=f=${plan.highpassHz}`);
    if (analysis.humRatio > 0.35 || config.noiseIntensity === 'high') {
      filters.push(`highpass=f=${Math.max(65, Math.round(plan.highpassHz * 0.84))}`);
    }

    if (plan.useAnlmdn) {
      const anlmdnParams =
        config.noiseIntensity === 'high'
          ? 's=0.008:p=0.004:r=0.01:m=15'
          : 's=0.003:p=0.004:r=0.008:m=15';
      filters.push(`anlmdn=${anlmdnParams}`);
    }

    // Adaptive FFT denoiser with automatic noise floor tracking (tn=1)
    filters.push(
      `afftdn=nr=${plan.denoiseNrDb.toFixed(1)}:nf=${plan.denoiseFloorDb.toFixed(1)}:tn=1`
    );

    if (plan.deHissDb < -0.2) {
      filters.push(
        `equalizer=f=8200:t=q:w=0.9:g=${plan.deHissDb.toFixed(1)}`
      );
    }

    await runCancellableProcess(
      FFMPEG_PATH,
      [
        '-y',
        '-i',
        inputWavPath,
        '-af',
        filters.join(','),
        '-ar',
        '48000',
        '-ac',
        '2',
        '-c:a',
        'pcm_s16le',
        outputWavPath,
      ],
      signal
    );
  }
}

export class RnnoiseProvider implements AudioDenoiserProvider {
  id: ResolvedDenoiserEngine = 'rnnoise';
  label = 'RNNoise Neural Denoiser (FFmpeg arnndn)';

  async isAvailable(): Promise<boolean> {
    const detected = await detectAvailableAudioBackends();
    return detected.rnnoise;
  }

  async denoiseWav(params: DenoiseRunParams): Promise<void> {
    const { inputWavPath, outputWavPath, plan, config, signal } = params;
    const detected = await detectAvailableAudioBackends();
    if (!detected.rnnoiseModelPath) {
      throw new Error('Modelo RNNoise (.rnnn) não encontrado no ambiente local.');
    }

    const mix =
      config.noiseIntensity === 'low'
        ? 0.65
        : config.noiseIntensity === 'high'
          ? 0.95
          : 0.82;

    const filters = [
      `highpass=f=${plan.highpassHz}`,
      `arnndn=m='${escapeFilterValue(detected.rnnoiseModelPath)}':mix=${clampNumber(mix, 0.3, 1).toFixed(2)}`,
    ];

    await runCancellableProcess(
      FFMPEG_PATH,
      [
        '-y',
        '-i',
        inputWavPath,
        '-af',
        filters.join(','),
        '-ar',
        '48000',
        '-ac',
        '2',
        '-c:a',
        'pcm_s16le',
        outputWavPath,
      ],
      signal
    );
  }
}

export class DeepFilterNetProvider implements AudioDenoiserProvider {
  id: ResolvedDenoiserEngine = 'deepfilternet';
  label = 'DeepFilterNet2/3 Neural Speech Enhancer';

  async isAvailable(): Promise<boolean> {
    const detected = await detectAvailableAudioBackends();
    return detected.deepfilternet;
  }

  async denoiseWav(params: DenoiseRunParams): Promise<void> {
    const { inputWavPath, outputWavPath, config, signal } = params;
    const detected = await detectAvailableAudioBackends();
    const outDir = path.dirname(outputWavPath);
    const baseName = path.basename(inputWavPath);
    const attenLimit =
      config.noiseIntensity === 'low'
        ? '12'
        : config.noiseIntensity === 'high'
          ? '100'
          : '28';

    if (detected.deepfilternetCommand === 'bin' && cachedAvailability?.deepfilternetBin) {
      await runCancellableProcess(
        cachedAvailability.deepfilternetBin,
        ['-o', outDir, '-a', attenLimit, inputWavPath],
        signal
      );
    } else if (detected.deepfilternetCommand === 'python') {
      await runCancellableProcess(
        'python3',
        ['-m', 'df.enhance', '-o', outDir, '-a', attenLimit, inputWavPath],
        signal
      );
    } else {
      throw new Error('DeepFilterNet não disponível no ambiente local.');
    }

    const produced = path.join(outDir, baseName);
    if (!fs.existsSync(produced)) {
      throw new Error('DeepFilterNet não gerou o arquivo de áudio esperado.');
    }
    if (produced !== outputWavPath) {
      await fs.promises.rename(produced, outputWavPath);
    }
  }
}

export async function resolveDenoiserBackend(
  requested: EnhanceAudioEngine
): Promise<AudioDenoiserProvider> {
  const df = new DeepFilterNetProvider();
  const rn = new RnnoiseProvider();
  const ff = new FfmpegAdaptiveDenoiserProvider();

  if (requested === 'deepfilternet') {
    if (await df.isAvailable()) return df;
    if (await rn.isAvailable()) return rn;
    return ff;
  }

  if (requested === 'rnnoise') {
    if (await rn.isAvailable()) return rn;
    return ff;
  }

  if (requested === 'ffmpeg_adaptive') {
    return ff;
  }

  // 'auto': DeepFilterNet -> RNNoise -> FFmpeg Adaptive
  if (await df.isAvailable()) return df;
  if (await rn.isAvailable()) return rn;
  return ff;
}
