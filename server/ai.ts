import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import type { TranscriptSegment } from './types.ts';
import { analyzeAudioEnergyPerSecond } from './ffmpeg.ts';
import {
  contentAnalysisProvider,
  localTextToSpeechProvider,
  localTranscriptionProvider,
  selectClipsFromEnergyProfile,
  translateTranscriptSegments,
} from './providers.ts';

export interface ClipCandidate { start: number; end: number; title: string; reason: string; score: number }

export async function transcribeAudioWithTimestamps(audioPath: string, language: string, durationSec: number): Promise<TranscriptSegment[]> {
  return localTranscriptionProvider.transcribe(audioPath, language, durationSec);
}

export async function analyzeTranscriptForClips(segments: TranscriptSegment[], totalDurationSec: number, options: { targetClips: number; minDurationSec: number; maxDurationSec: number; language: string; prompt?: string }): Promise<ClipCandidate[]> {
  return contentAnalysisProvider.suggestClips(segments, totalDurationSec, options);
}

export async function translateSegmentsForClip(segments: TranscriptSegment[], targetLanguage: string): Promise<TranscriptSegment[]> {
  return translateTranscriptSegments(segments, targetLanguage);
}

export async function synthesizeSpeechDub(text: string, outputPath: string): Promise<void> {
  await localTextToSpeechProvider.synthesize(text, outputPath);
}

export async function analyzeAudioEnergyForClips(
  audioPath: string,
  totalDurationSec: number,
  options: { targetClips: number; minDurationSec: number; maxDurationSec: number }
): Promise<ClipCandidate[]> {
  const profile = await analyzeAudioEnergyPerSecond(audioPath);
  return selectClipsFromEnergyProfile(profile, totalDurationSec, options);
}

export async function generateDemoPortugueseSpeechWav(): Promise<Buffer> {
  const script = 'Sabe qual é o maior erro que quase todo criador comete ao gravar um podcast longo? É achar que as pessoas vão assistir a duas horas seguidas sem um gancho forte nos primeiros segundos. Quando você pega uma história com começo, meio e fim, adiciona legendas dinâmicas e ajusta o enquadramento vertical, um único episódio vira dez vídeos curtos prontos para alcançar um público totalmente novo. E a melhor parte: com automação inteligente, você mantém o controle criativo sem perder horas editando manualmente.';
  const outputPath = path.join(os.tmpdir(), `demo-tts-${crypto.randomUUID()}.wav`);
  try {
    await localTextToSpeechProvider.synthesize(script, outputPath);
    return await fs.promises.readFile(outputPath);
  } finally {
    await fs.promises.unlink(outputPath).catch(() => undefined);
  }
}
