import { spawn } from 'child_process';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { SmartLayoutSceneClass } from '../types.ts';

const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

export interface GeminiShotVisionInsight {
  timestampSec: number;
  sceneClass: SmartLayoutSceneClass;
  distinctSpeakersVisible: number;
  activeSpeakerCount: number;
  hasReadableWideText: boolean;
  hasScreenShare: boolean;
  hasGameplay: boolean;
  personShowingObject: boolean;
  requires16x9Fit: boolean;
  reasonPtBr: string;
}

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey: string | undefined;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedApiKey = apiKey;
  }
  return cachedClient;
}

async function extractJpegFrameBase64(mediaPath: string, absSec: number): Promise<string | null> {
  return new Promise((resolve) => {
    const args = [
      '-v',
      'error',
      '-ss',
      String(Math.max(0, Number(absSec.toFixed(2)))),
      '-i',
      mediaPath,
      '-frames:v',
      '1',
      '-vf',
      'scale=640:360:force_original_aspect_ratio=decrease',
      '-f',
      'image2pipe',
      '-vcodec',
      'mjpeg',
      '-q:v',
      '5',
      'pipe:1',
    ];
    const proc = spawn(FFMPEG_PATH, args, { stdio: ['ignore', 'pipe', 'ignore'] });
    const chunks: Buffer[] = [];
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      resolve(null);
    }, 3500);

    proc.stdout.on('data', (c: Buffer) => chunks.push(c));
    proc.on('error', () => {
      clearTimeout(timer);
      resolve(null);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 || !chunks.length) {
        resolve(null);
        return;
      }
      resolve(Buffer.concat(chunks).toString('base64'));
    });
  });
}

const VALID_SCENE_CLASSES = new Set<SmartLayoutSceneClass>([
  'A_solo_speaker',
  'B_two_dialogue',
  'C_three_dialogue',
  'D_four_grid',
  'E_speaker_screenshare',
  'F_gameplay_facecam',
  'G_object_demo',
  'H_presentation_text',
]);

/**
 * Optional server-side Gemini Vision scene classifier (`gemini-4-hydrogen`).
 * Inspects representative keyframes when `GEMINI_API_KEY` is configured to distinguish
 * horizontal articles/slides, objects held by speakers, screen shares, gameplay, and real speaker counts.
 * Returns `[]` cleanly when unconfigured or offline so deterministic local analysis remains primary.
 */
export async function analyzeKeyframesWithGeminiVision(params: {
  mediaPath: string;
  startTime: number;
  timestampsRel: number[];
}): Promise<GeminiShotVisionInsight[]> {
  const ai = getGeminiClient();
  if (!ai || !params.timestampsRel.length) return [];

  const uniqueRel = [...new Set(params.timestampsRel.map((t) => Number(t.toFixed(2))))].slice(0, 5);
  const frames = await Promise.all(
    uniqueRel.map(async (relT) => ({
      relT,
      b64: await extractJpegFrameBase64(params.mediaPath, params.startTime + relT),
    }))
  );
  const validFrames = frames.filter((f): f is { relT: number; b64: string } => Boolean(f.b64));
  if (!validFrames.length) return [];

  const parts: Array<
    | { inlineData: { mimeType: string; data: string } }
    | { text: string }
  > = [];

  validFrames.forEach((f, idx) => {
    parts.push({
      text: `Quadro ${idx} (tempo ${f.relT.toFixed(2)}s):`,
    });
    parts.push({
      inlineData: {
        mimeType: 'image/jpeg',
        data: f.b64,
      },
    });
  });

  parts.push({
    text:
      'Classifique cada quadro para composição de vídeo vertical (9:16 vs 16:9 Fit). ' +
      'Regras rigorosas: ' +
      '(1) Conte APENAS rostos humanos reais distintos (ignore mãos, braços, microfones, lâmpadas ou sofás). ' +
      '(2) Se houver texto horizontal, notícia, slide, código ou gráfico largo que seria cortado em 9:16, marque hasReadableWideText=true e requires16x9Fit=true (sceneClass=H_presentation_text). ' +
      '(3) Se uma pessoa estiver segurando/mostrando um objeto importante com as mãos, marque personShowingObject=true e requires16x9Fit=true (sceneClass=G_object_demo). ' +
      '(4) Use E_speaker_screenshare apenas quando houver falante + tela compartilhada/slide visível ao lado/fundo. ' +
      '(5) Use F_gameplay_facecam apenas quando houver jogo + webcam no canto ou gameplay dominante. ' +
      'Responda somente no schema JSON com reasonPtBr curto (máx 12 palavras).',
  });

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    const response = await Promise.race([
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                frameIndex: { type: Type.INTEGER },
                sceneClass: { type: Type.STRING },
                distinctSpeakersVisible: { type: Type.INTEGER },
                activeSpeakerCount: { type: Type.INTEGER },
                hasReadableWideText: { type: Type.BOOLEAN },
                hasScreenShare: { type: Type.BOOLEAN },
                hasGameplay: { type: Type.BOOLEAN },
                personShowingObject: { type: Type.BOOLEAN },
                requires16x9Fit: { type: Type.BOOLEAN },
                reasonPtBr: { type: Type.STRING },
              },
            },
          },
        },
      }),
      new Promise<never>((_, reject) => {
        controller.signal.addEventListener('abort', () =>
          reject(new Error('Gemini Vision scene timeout'))
        );
      }),
    ]);
    clearTimeout(timeoutId);

    const raw = (response.text ?? '[]').trim();
    const parsed = JSON.parse(raw) as Array<{
      frameIndex?: number;
      sceneClass?: string;
      distinctSpeakersVisible?: number;
      activeSpeakerCount?: number;
      hasReadableWideText?: boolean;
      hasScreenShare?: boolean;
      hasGameplay?: boolean;
      personShowingObject?: boolean;
      requires16x9Fit?: boolean;
      reasonPtBr?: string;
    }>;

    if (!Array.isArray(parsed)) return [];
    const insights: GeminiShotVisionInsight[] = [];
    for (const item of parsed) {
      const idx = typeof item.frameIndex === 'number' ? item.frameIndex : insights.length;
      const frame = validFrames[idx];
      if (!frame) continue;
      const sceneClass: SmartLayoutSceneClass = VALID_SCENE_CLASSES.has(
        item.sceneClass as SmartLayoutSceneClass
      )
        ? (item.sceneClass as SmartLayoutSceneClass)
        : 'A_solo_speaker';

      insights.push({
        timestampSec: frame.relT,
        sceneClass,
        distinctSpeakersVisible: Math.max(0, Math.min(4, Math.round(item.distinctSpeakersVisible ?? 1))),
        activeSpeakerCount: Math.max(0, Math.min(4, Math.round(item.activeSpeakerCount ?? 1))),
        hasReadableWideText: Boolean(item.hasReadableWideText),
        hasScreenShare: Boolean(item.hasScreenShare),
        hasGameplay: Boolean(item.hasGameplay),
        personShowingObject: Boolean(item.personShowingObject),
        requires16x9Fit: Boolean(item.requires16x9Fit),
        reasonPtBr: String(item.reasonPtBr || '').trim().slice(0, 110),
      });
    }
    return insights;
  } catch {
    return [];
  }
}
