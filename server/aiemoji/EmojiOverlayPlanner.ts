import type {
  AiEmojiConfig,
  AspectRatio,
  SubtitleEmojiItem,
  SubtitleStyle,
  TranscriptSegment,
  TranscriptWord,
} from '../types.ts';
import {
  buildAssSpacerToken,
  ensureEmojiPngFile,
  measureTextWidthPx,
} from './EmojiBitmapRenderer.ts';

export interface EmojiOverlayPlacement {
  emoji: string;
  start: number;
  end: number;
  x: number;
  y: number;
  sizePx: number;
}

export interface ChunkToken {
  kind: 'word' | 'emoji';
  text: string;
  wordIdxInChunk?: number;
  widthPx: number;
  assSpacer?: string;
  emojiSizePx?: number;
}

export function resolveSegmentWords(seg: TranscriptSegment): TranscriptWord[] {
  if (Array.isArray(seg.words) && seg.words.length > 0) {
    return seg.words;
  }
  const tokens = seg.text.trim().split(/\s+/).filter(Boolean);
  const span = Math.max(0.1, seg.end - seg.start) / Math.max(1, tokens.length);
  return tokens.map((word, idx) => ({
    word,
    start: Number((seg.start + idx * span).toFixed(3)),
    end: Number((seg.start + (idx + 1) * span).toFixed(3)),
  }));
}

export function getEmojisForChunk(params: {
  segmentEmojis?: SubtitleEmojiItem[];
  chunkStartWordIdx: number;
  chunkEndWordIdx: number;
  totalWords: number;
  aiEmojiConfig?: AiEmojiConfig;
  aiEmojisFlag?: boolean;
}): {
  startEmojis: SubtitleEmojiItem[];
  afterWordEmojis: Map<number, SubtitleEmojiItem[]>;
  endEmojis: SubtitleEmojiItem[];
} {
  const {
    segmentEmojis,
    chunkStartWordIdx,
    chunkEndWordIdx,
    totalWords,
    aiEmojiConfig,
    aiEmojisFlag,
  } = params;

  const empty = {
    startEmojis: [] as SubtitleEmojiItem[],
    afterWordEmojis: new Map<number, SubtitleEmojiItem[]>(),
    endEmojis: [] as SubtitleEmojiItem[],
  };

  // Explicit config disabled suppresses AI emojis, while keeping manual user emojis only if subtitles enabled?
  // Wait: user spec says "Ativar / desativar AI Emoji" disables automatic emojis; manual edits stay visible unless removed or AI Emoji off hides generated ones.
  // Actually, if aiEmojiConfig?.enabled === false, hide AI-sourced emojis; manual emojis still show if user explicitly added them, OR if aiEmojisFlag === false && !aiEmojiConfig, hide AI ones.
  if (!Array.isArray(segmentEmojis) || segmentEmojis.length === 0) {
    return empty;
  }

  const aiEnabled = aiEmojiConfig ? aiEmojiConfig.enabled : Boolean(aiEmojisFlag);
  const allowedCategories = aiEmojiConfig?.allowedCategories;

  const visibleEmojis = segmentEmojis.filter((e) => {
    if (e.source === 'manual') return true;
    if (!aiEnabled) return false;
    if (e.category && allowedCategories && allowedCategories[e.category] === false) {
      return false;
    }
    return true;
  });

  if (visibleEmojis.length === 0) return empty;

  const startEmojis: SubtitleEmojiItem[] = [];
  const afterWordEmojis = new Map<number, SubtitleEmojiItem[]>();
  const endEmojis: SubtitleEmojiItem[] = [];

  for (const item of visibleEmojis) {
    if (item.position === 'start') {
      const targetIdx = Math.max(
        0,
        Math.min(totalWords - 1, item.wordIndex ?? 0)
      );
      if (targetIdx >= chunkStartWordIdx && targetIdx <= chunkEndWordIdx) {
        startEmojis.push(item);
      }
    } else if (item.position === 'after_word') {
      const targetIdx = Math.max(
        0,
        Math.min(totalWords - 1, item.wordIndex ?? chunkEndWordIdx)
      );
      if (targetIdx >= chunkStartWordIdx && targetIdx <= chunkEndWordIdx) {
        const localIdx = targetIdx - chunkStartWordIdx;
        const list = afterWordEmojis.get(localIdx) ?? [];
        list.push(item);
        afterWordEmojis.set(localIdx, list);
      }
    } else {
      const targetIdx = Math.max(
        0,
        Math.min(totalWords - 1, item.wordIndex ?? Math.max(0, totalWords - 1))
      );
      if (targetIdx >= chunkStartWordIdx && targetIdx <= chunkEndWordIdx) {
        endEmojis.push(item);
      }
    }
  }

  return { startEmojis, afterWordEmojis, endEmojis };
}

export function buildChunkTokensAndPlacements(params: {
  chunk: TranscriptWord[];
  style: SubtitleStyle;
  aspectRatio: AspectRatio;
  frameWidth: number;
  frameHeight: number;
  marginV: number;
  scaledFontSize: number;
  letterSpacing: number;
  chunkStartSec: number;
  chunkEndSec: number;
  startEmojis: SubtitleEmojiItem[];
  afterWordEmojis: Map<number, SubtitleEmojiItem[]>;
  endEmojis: SubtitleEmojiItem[];
  mode: 'ass_inline' | 'png_overlay';
}): {
  lines: ChunkToken[][];
  overlays: EmojiOverlayPlacement[];
} {
  const {
    chunk,
    style,
    frameWidth,
    frameHeight,
    marginV,
    scaledFontSize,
    letterSpacing,
    chunkStartSec,
    chunkEndSec,
    startEmojis,
    afterWordEmojis,
    endEmojis,
    mode,
  } = params;

  const spacerInfo = buildAssSpacerToken(scaledFontSize, letterSpacing);
  const spaceWidth = Math.max(8, measureTextWidthPx(' ', scaledFontSize, letterSpacing));
  const tokens: ChunkToken[] = [];

  const pushEmoji = (emojiItem: SubtitleEmojiItem) => {
    tokens.push({
      kind: 'emoji',
      text: emojiItem.emoji,
      widthPx:
        mode === 'png_overlay'
          ? spacerInfo.spacerWidthPx
          : Math.round(scaledFontSize * 1.05),
      assSpacer: mode === 'png_overlay' ? spacerInfo.assToken : emojiItem.emoji,
      emojiSizePx: spacerInfo.emojiSizePx,
    });
  };

  for (const e of startEmojis) pushEmoji(e);

  for (let idx = 0; idx < chunk.length; idx++) {
    const raw = style.uppercase ? chunk[idx].word.toUpperCase() : chunk[idx].word;
    tokens.push({
      kind: 'word',
      text: raw,
      wordIdxInChunk: idx,
      widthPx: measureTextWidthPx(raw, scaledFontSize, letterSpacing),
    });
    const afterList = afterWordEmojis.get(idx);
    if (afterList) {
      for (const e of afterList) pushEmoji(e);
    }
  }

  for (const e of endEmojis) pushEmoji(e);

  const maxLineWidth = Math.max(240, frameWidth - 128);
  const lines: ChunkToken[][] = [];
  let currentLine: ChunkToken[] = [];
  let currentWidth = 0;

  for (const tok of tokens) {
    const addedWidth = (currentLine.length > 0 ? spaceWidth : 0) + tok.widthPx;
    if (currentLine.length > 0 && currentWidth + addedWidth > maxLineWidth) {
      lines.push(currentLine);
      currentLine = [tok];
      currentWidth = tok.widthPx;
    } else {
      currentLine.push(tok);
      currentWidth += addedWidth;
    }
  }
  if (currentLine.length > 0) {
    lines.push(currentLine);
  }

  const overlays: EmojiOverlayPlacement[] = [];
  if (mode === 'png_overlay') {
    const lineHeight = Math.round(scaledFontSize * 1.18);
    const numLines = lines.length;
    const safeEdge = Math.round(frameWidth * 0.04); // 43px on 1080p

    lines.forEach((lineTokens, lineIdx) => {
      const totalLineW =
        lineTokens.reduce((sum, t) => sum + t.widthPx, 0) +
        Math.max(0, lineTokens.length - 1) * spaceWidth;
      const lineStartX = (frameWidth - totalLineW) / 2;

      let lineCenterY: number;
      if (style.position === 'top') {
        lineCenterY = marginV + lineIdx * lineHeight + scaledFontSize * 0.54;
      } else if (style.position === 'middle') {
        lineCenterY = frameHeight / 2 + (lineIdx - (numLines - 1) / 2) * lineHeight;
      } else {
        lineCenterY =
          frameHeight -
          marginV -
          (numLines - 1 - lineIdx) * lineHeight -
          scaledFontSize * 0.54;
      }

      let cursorX = 0;
      for (let tIdx = 0; tIdx < lineTokens.length; tIdx++) {
        const tok = lineTokens[tIdx];
        if (tok.kind === 'emoji') {
          const sizePx = tok.emojiSizePx ?? spacerInfo.emojiSizePx;
          const centerX = lineStartX + cursorX + tok.widthPx / 2;
          const x = Math.max(
            safeEdge,
            Math.min(frameWidth - safeEdge - sizePx, Math.round(centerX - sizePx / 2))
          );
          const y = Math.max(
            safeEdge,
            Math.min(frameHeight - safeEdge - sizePx, Math.round(lineCenterY - sizePx / 2))
          );
          overlays.push({
            emoji: tok.text,
            start: chunkStartSec,
            end: chunkEndSec,
            x,
            y,
            sizePx,
          });
        }
        cursorX += tok.widthPx + (tIdx < lineTokens.length - 1 ? spaceWidth : 0);
      }
    });
  }

  return { lines, overlays };
}

/**
 * Resolves cached PNG files for all overlay placements and emits FFmpeg filter_complex
 * input arguments + overlay filter chain starting from `inVideoLabel` -> `outVideoLabel`.
 */
export async function buildFfmpegEmojiOverlayPlan(params: {
  placements: EmojiOverlayPlacement[];
  inVideoLabel: string;
  outVideoLabel: string;
  firstInputIndex: number;
}): Promise<{
  inputArgs: string[];
  filterChain: string[];
  finalLabel: string;
}> {
  const { placements, inVideoLabel, outVideoLabel, firstInputIndex } = params;
  if (!placements.length) {
    return {
      inputArgs: [],
      filterChain: [],
      finalLabel: inVideoLabel,
    };
  }

  const capped = placements.slice(0, 48);
  const emojiPaths = new Map<string, string>();
  for (const p of capped) {
    if (!emojiPaths.has(p.emoji)) {
      const png = await ensureEmojiPngFile(p.emoji);
      if (png) emojiPaths.set(p.emoji, png);
    }
  }

  const activePlacements = capped.filter((p) => emojiPaths.has(p.emoji));
  if (!activePlacements.length) {
    return {
      inputArgs: [],
      filterChain: [],
      finalLabel: inVideoLabel,
    };
  }

  // Group placements by (emoji + sizePx) so each unique PNG+size is loaded & scaled only once
  const grouped = new Map<
    string,
    { pngPath: string; sizePx: number; items: EmojiOverlayPlacement[] }
  >();
  for (const p of activePlacements) {
    const key = `${p.emoji}__${p.sizePx}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.items.push(p);
    } else {
      grouped.set(key, {
        pngPath: emojiPaths.get(p.emoji)!,
        sizePx: p.sizePx,
        items: [p],
      });
    }
  }

  const inputArgs: string[] = [];
  const filterChain: string[] = [];
  let nextInIdx = firstInputIndex;
  let currentVLabel = inVideoLabel;
  let stepIdx = 0;
  const totalSteps = activePlacements.length;

  for (const group of grouped.values()) {
    const inIdx = nextInIdx++;
    inputArgs.push('-i', group.pngPath);

    if (group.items.length === 1) {
      const item = group.items[0];
      const scaledLbl = `[emo_sc_${stepIdx}]`;
      const isLast = stepIdx === totalSteps - 1;
      const nextV = isLast ? outVideoLabel : `[v_emo_${stepIdx}]`;
      filterChain.push(
        `[${inIdx}:v]format=rgba,scale=${group.sizePx}:${group.sizePx}:flags=lanczos${scaledLbl}`
      );
      filterChain.push(
        `${currentVLabel}${scaledLbl}overlay=x=${item.x}:y=${item.y}:enable='between(t,${item.start.toFixed(3)},${item.end.toFixed(3)})'${nextV}`
      );
      currentVLabel = nextV;
      stepIdx++;
    } else {
      const scaledLbl = `[emo_base_${stepIdx}]`;
      const splitLabels = group.items
        .map((_, idx) => `[emo_sp_${stepIdx}_${idx}]`)
        .join('');
      filterChain.push(
        `[${inIdx}:v]format=rgba,scale=${group.sizePx}:${group.sizePx}:flags=lanczos,split=${group.items.length}${splitLabels}`
      );
      group.items.forEach((item, idx) => {
        const branchLbl = `[emo_sp_${stepIdx}_${idx}]`;
        const isLast = stepIdx === totalSteps - 1;
        const nextV = isLast ? outVideoLabel : `[v_emo_${stepIdx}]`;
        filterChain.push(
          `${currentVLabel}${branchLbl}overlay=x=${item.x}:y=${item.y}:enable='between(t,${item.start.toFixed(3)},${item.end.toFixed(3)})'${nextV}`
        );
        currentVLabel = nextV;
        stepIdx++;
      });
      void scaledLbl;
    }
  }

  return {
    inputArgs,
    filterChain,
    finalLabel: currentVLabel,
  };
}
