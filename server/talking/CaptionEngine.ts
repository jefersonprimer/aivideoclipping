import { generateAssContent, getTargetDimensions } from '../ffmpeg.ts';
import type { EmojiOverlayPlacement } from '../aiemoji/EmojiOverlayPlanner.ts';
import type {
  AiEmojiConfig,
  AspectRatio,
  AutoHookConfig,
  MotionGraphicsConfig,
  SubtitleStyle,
  TalkingGraphicElement,
  TranscriptSegment,
} from '../types.ts';
import {
  mapSourceTimeToEditedTime,
  type KeptIntervalMap,
} from './SmartCutEngine.ts';

function formatAssTime(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = Math.floor(clamped % 60);
  const cs = Math.min(99, Math.floor((clamped % 1) * 100));
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function escapeAssText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\{/g, '\\{').replace(/\}/g, '\\}');
}

/**
 * Generates full ASS subtitle script for Talking Edit clips:
 * - Uses post-cut remapped segments
 * - Supports spacing, outline, shadow & 7 subtitle presets
 * - Appends Smart Graphics (stats, keywords, section headers, callout arrows) and animated intro hook banner
 *   strictly in non-overlapping top safe zones when captions are at the bottom.
 */
export function buildTalkingEditAssContent(params: {
  remappedSegments: TranscriptSegment[];
  editedDuration: number;
  subtitleStyle: SubtitleStyle;
  aspectRatio: AspectRatio;
  autoHook?: AutoHookConfig;
  hookText?: string;
  graphics?: TalkingGraphicElement[];
  keptIntervals: KeptIntervalMap[];
  aiEmojis?: boolean;
  aiEmojiConfig?: AiEmojiConfig;
  emojiOverlayMode?: 'ass_inline' | 'png_overlay';
  collectEmojiOverlays?: EmojiOverlayPlacement[];
  motionGraphics?: MotionGraphicsConfig;
  widthOverride?: number;
  heightOverride?: number;
}): string {
  const {
    remappedSegments,
    editedDuration,
    subtitleStyle,
    aspectRatio,
    autoHook,
    hookText,
    graphics = [],
    keptIntervals,
    aiEmojis,
    aiEmojiConfig,
    emojiOverlayMode,
    collectEmojiOverlays,
    motionGraphics,
    widthOverride,
    heightOverride,
  } = params;

  const baseAss = generateAssContent(
    remappedSegments,
    subtitleStyle,
    aspectRatio,
    0,
    editedDuration,
    autoHook,
    hookText,
    aiEmojis,
    {
      omitAutoHook: autoHook?.mode === 'visual_intro',
      widthOverride,
      heightOverride,
      motionGraphics,
      motionKeptIntervals: keptIntervals,
      aiEmojiConfig,
      emojiOverlayMode,
      collectEmojiOverlays,
    }
  );

  const activeGraphics = graphics.filter((g) => g.enabled);
  if (!activeGraphics.length) {
    return baseAss;
  }

  const baseDims = getTargetDimensions(aspectRatio);
  const width = widthOverride ?? baseDims.width;
  const height = heightOverride ?? baseDims.height;
  const gfxFontSize = aspectRatio === '9:16' ? 40 : 32;
  const statFontSize = aspectRatio === '9:16' ? 54 : 42;
  const font = subtitleStyle.fontFamily || 'DejaVu Sans';

  // Inject Graphic styles cleanly into [V4+ Styles]
  const gfxStyles = [
    `Style: GfxPill,${font},${gfxFontSize},&H00FFFFFF,&H00FFFFFF,&H001E1B4B,&H40111827,-1,0,0,0,100,100,1,0,3,10,0,8,48,48,140,1`,
    `Style: GfxStat,${font},${statFontSize},&H0034D399,&H00FFFFFF,&H00000000,&H6009090B,-1,0,0,0,100,100,1,0,3,12,0,8,48,48,140,1`,
  ].join('\n');

  const withStyles = baseAss.replace('[Events]', `${gfxStyles}\n\n[Events]`);
  const extraDialogues: string[] = [];

  for (const g of activeGraphics) {
    const startEd = mapSourceTimeToEditedTime(g.start, keptIntervals);
    const endEd = Math.min(
      editedDuration,
      Math.max(startEd + 0.6, mapSourceTimeToEditedTime(g.end, keptIntervals))
    );
    if (endEd - startEd < 0.5) continue;

    // Place safely at top-center/upper-third (avoiding bottom captions and speaker face center)
    const posX = Math.round(Math.max(0.22, Math.min(0.78, g.x)) * width);
    const safeYFraction =
      subtitleStyle.position === 'top' ? 0.28 : Math.max(0.11, Math.min(0.22, g.y));
    const posY = Math.round(safeYFraction * height);

    const styleName = g.type === 'stat' ? 'GfxStat' : 'GfxPill';
    const label =
      g.type === 'stat' && g.subtext
        ? `${escapeAssText(g.text)}\\N{\\fs${Math.round(gfxFontSize * 0.65)}\\c&H00E4E4E7&}${escapeAssText(g.subtext)}`
        : escapeAssText(g.text);

    extraDialogues.push(
      `Dialogue: 2,${formatAssTime(startEd)},${formatAssTime(endEd)},${styleName},,0,0,0,,{\\pos(${posX},${posY})\\fad(120,120)\\fscx108\\fscy108\\t(0,110,\\fscx100\\fscy100)}${label}`
    );
  }

  return extraDialogues.length
    ? `${withStyles.trimEnd()}\n${extraDialogues.join('\n')}\n`
    : withStyles;
}
