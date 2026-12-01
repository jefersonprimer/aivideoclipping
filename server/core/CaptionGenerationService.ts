import { generateAssContent } from '../ffmpeg.ts';
import { sanitizeSubtitleEmojis } from '../aiemoji/EmojiCategoryCatalog.ts';
import type {
  AiEmojiConfig,
  AspectRatio,
  AutoHookConfig,
  SubtitleStyle,
  TranscriptSegment,
} from '../types.ts';

export { generateAssContent };

/**
 * Re-synchronizes word timestamps proportionally whenever a user edits subtitle text
 * manually so word-by-word highlights, AI emojis, and ASS timing remain accurate before rendering.
 */
export function resyncSegmentWords(segment: TranscriptSegment): TranscriptSegment {
  const cleanText = String(segment.text ?? '').trim();
  const tokens = cleanText.split(/\s+/).filter(Boolean);
  const start = Number(segment.start) || 0;
  const end = Math.max(start + 0.1, Number(segment.end) || start + 1);
  const step = (end - start) / Math.max(1, tokens.length);
  const words = tokens.map((word, idx) => ({
    word,
    start: Number((start + idx * step).toFixed(3)),
    end: Number((start + (idx + 1) * step).toFixed(3)),
  }));

  return {
    ...segment,
    text: cleanText,
    words,
    emojis: sanitizeSubtitleEmojis(segment.emojis, words, start, end),
  };
}

export function buildClipAssSubtitles(params: {
  segments: TranscriptSegment[];
  style: SubtitleStyle;
  aspectRatio: AspectRatio;
  clipStart: number;
  clipEnd: number;
  autoHook?: AutoHookConfig;
  hookTitle?: string;
  aiEmojis?: boolean;
  aiEmojiConfig?: AiEmojiConfig;
}): string {
  return generateAssContent(
    params.segments,
    params.style,
    params.aspectRatio,
    params.clipStart,
    params.clipEnd,
    params.autoHook,
    params.hookTitle,
    params.aiEmojis,
    {
      aiEmojiConfig: params.aiEmojiConfig,
    }
  );
}
