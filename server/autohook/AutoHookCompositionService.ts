import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import type { AudioEventTimeline } from '../core/AudioTranscriptionService.ts';
import type { SceneTimeline } from '../core/SceneDetectionService.ts';
import type { TrackedFaceCluster } from '../core/SpeakerDetectionService.ts';
import type {
  AspectRatio,
  AutoHookConfig,
  FramingMode,
  SubtitlePosition,
  TalkingExportCodec,
  TranscriptSegment,
} from '../types.ts';
import { analyzeClipForAutoHook } from './AutoHookAnalyzer.ts';
import {
  buildAssHookDialogueLines,
  hexToAssColor,
} from './HeadlineAnimationEngine.ts';
import { generateAutoHookHeadlines } from './HeadlineGenerator.ts';
import {
  buildDefaultAutoHookConfig,
  getAutoHookTemplate,
  recommendAutoHookTemplate,
  sanitizeAutoHookConfig,
} from './HookTemplateEngine.ts';
import { computeSmartHookPosition } from './SmartFacePositioning.ts';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';
const FFPROBE_PATH = process.env.FFPROBE_PATH || '/usr/bin/ffprobe';

function escapeFilterPath(filePath: string): string {
  return filePath
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'")
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]');
}

function hexToFfmpegColor(hex: string, opacity: number): string {
  const clean = (hex || '#09090B').replace('#', '').trim();
  const safeHex = /^[0-9a-fA-F]{6}$/.test(clean) ? clean.toUpperCase() : '09090B';
  const alpha = Math.max(0, Math.min(1, opacity));
  return `0x${safeHex}@${alpha.toFixed(2)}`;
}

export interface HookBoxLayout {
  headlineText: string;
  xPx: number;
  yPx: number;
  boxX: number;
  boxY: number;
  boxW: number;
  boxH: number;
  fontSize: number;
  assAlign: number;
  maxCharsPerLine: number;
  lineCount: number;
  startSec: number;
  endSec: number;
}

function estimateWrappedLines(text: string, maxCharsPerLine: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= maxCharsPerLine) {
      current = `${current} ${w}`;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, 3);
}

/**
 * Resolves exact pixel coordinates, wrapping, font sizing, and active time window
 * for the Auto Hook headline & Smart Background box across any output resolution.
 */
export function resolveHookBoxLayout(params: {
  autoHook: AutoHookConfig;
  fallbackHeadline: string;
  aspectRatio: AspectRatio;
  outWidth: number;
  outHeight: number;
  clipDuration: number;
  subtitlePosition?: SubtitlePosition;
  subtitleEnabled?: boolean;
}): HookBoxLayout | null {
  const {
    autoHook,
    fallbackHeadline,
    aspectRatio,
    outWidth,
    outHeight,
    clipDuration,
  } = params;

  if (!autoHook.enabled) return null;

  const tpl = getAutoHookTemplate(autoHook.styleId);
  const typo = autoHook.typography ?? tpl.typography;
  const bg = autoHook.background ?? tpl.background;
  const timing = autoHook.timing ?? tpl.timing;
  const pos = autoHook.position ?? {
    x: 0.5,
    y: autoHook.placement === 'center' ? 0.48 : autoHook.placement === 'bottom' ? 0.72 : 0.16,
    maxWidthPct:
      aspectRatio === '9:16'
        ? 86
        : aspectRatio === '4:5'
          ? 84
          : aspectRatio === '1:1'
            ? 80
            : 68,
    autoFaceAvoidance: true,
  };

  const selectedSuggestion =
    autoHook.suggestions && autoHook.suggestions.length > 0
      ? autoHook.suggestions[
          Math.max(0, Math.min(autoHook.suggestions.length - 1, autoHook.selectedSuggestionIndex ?? 0))
        ]?.text
      : undefined;

  const rawText = (autoHook.headlineText || selectedSuggestion || fallbackHeadline || '').trim();
  if (!rawText) return null;
  const headlineText = typo.uppercase ? rawText.toUpperCase() : rawText;

  const scaleFactor =
    aspectRatio === '9:16'
      ? outWidth / 1080
      : aspectRatio === '4:5'
        ? (outWidth / 1080) * 0.94
        : aspectRatio === '1:1'
          ? (outWidth / 1080) * 0.9
          : (outWidth / 1920) * 1.1;

  const fontSize = Math.max(24, Math.round(typo.fontSize * Math.max(0.65, scaleFactor)));
  const maxWidthPx = Math.round(outWidth * (Math.max(42, Math.min(94, pos.maxWidthPct)) / 100));
  const usableTextW = Math.max(180, maxWidthPx - bg.paddingX * 2);
  const avgCharW = fontSize * (0.56 + Math.max(0, typo.letterSpacing) * 0.04);
  const maxCharsPerLine = Math.max(14, Math.min(44, Math.floor(usableTextW / Math.max(12, avgCharW))));

  const wrapped = estimateWrappedLines(headlineText, maxCharsPerLine);
  const lineCount = Math.max(1, wrapped.length);
  const longestLineChars = Math.max(...wrapped.map((l) => l.length), 8);

  const lineH = Math.round(fontSize * 1.24);
  const textBlockH = lineCount * lineH;
  const estimatedTextW = Math.min(usableTextW, Math.round(longestLineChars * avgCharW + fontSize * 0.9));

  const boxW = Math.min(
    outWidth - 24,
    Math.max(
      220,
      Math.round((bg.type === 'ribbon' ? maxWidthPx : estimatedTextW + bg.paddingX * 2) / 2) * 2
    )
  );
  const boxH = Math.min(
    Math.round(outHeight * 0.45),
    Math.max(48, Math.round((textBlockH + bg.paddingY * 2) / 2) * 2)
  );

  const centerX = Math.round(Math.max(boxW / 2 + 12, Math.min(outWidth - boxW / 2 - 12, pos.x * outWidth)));
  const centerY = Math.round(Math.max(boxH / 2 + 16, Math.min(outHeight - boxH / 2 - 16, pos.y * outHeight)));

  const boxX = Math.max(0, Math.min(outWidth - boxW, Math.round((centerX - boxW / 2) / 2) * 2));
  const boxY = Math.max(0, Math.min(outHeight - boxH, Math.round((centerY - boxH / 2) / 2) * 2));

  // Align text inside box based on typography.align (ASS an: 4=mid-left, 5=mid-center, 6=mid-right)
  const assAlign = typo.align === 'left' ? 4 : typo.align === 'right' ? 6 : 5;
  const xPx =
    typo.align === 'left'
      ? boxX + bg.paddingX + (tpl.graphicElement === 'accent_bar_left' ? 10 : 0)
      : typo.align === 'right'
        ? boxX + boxW - bg.paddingX
        : boxX + Math.round(boxW / 2);
  const yPx = boxY + Math.round(boxH / 2);

  const startSec = Math.max(0, Math.min(Math.max(0, clipDuration - 0.8), timing.startOffsetSec));
  const endSec = Math.min(clipDuration, startSec + Math.max(0.8, timing.durationSec));

  return {
    headlineText,
    xPx,
    yPx,
    boxX,
    boxY,
    boxW,
    boxH,
    fontSize,
    assAlign,
    maxCharsPerLine,
    lineCount,
    startSec,
    endSec,
  };
}

/**
 * Generates ASS Style + Animated Dialogue lines for Auto Hook,
 * cleanly delegating animations to HeadlineAnimationEngine.
 */
export function buildAutoHookAssLayer(params: {
  autoHook?: AutoHookConfig;
  fallbackHeadline: string;
  aspectRatio: AspectRatio;
  outWidth: number;
  outHeight: number;
  clipDuration: number;
  subtitlePosition?: SubtitlePosition;
  subtitleEnabled?: boolean;
}): { styleLine: string; dialogues: string[] } {
  const {
    autoHook,
    fallbackHeadline,
    aspectRatio,
    outWidth,
    outHeight,
    clipDuration,
    subtitlePosition,
    subtitleEnabled,
  } = params;

  const tpl = getAutoHookTemplate(autoHook?.styleId);
  const typo = autoHook?.typography ?? tpl.typography;
  const bg = autoHook?.background ?? tpl.background;
  const anim = autoHook?.animation ?? tpl.animation;

  const primaryAss = hexToAssColor(typo.color, '00');
  const accentAss = hexToAssColor(typo.accentColor, '00');
  const outlineAss = hexToAssColor(typo.outlineColor, '00');
  const backAss = '&H90000000';
  const isBold = typo.fontWeight === 'bold' || typo.fontWeight === 'extrabold' ? -1 : 0;

  const layout = autoHook?.enabled
    ? resolveHookBoxLayout({
        autoHook,
        fallbackHeadline,
        aspectRatio,
        outWidth,
        outHeight,
        clipDuration,
        subtitlePosition,
        subtitleEnabled,
      })
    : null;

  const fontSize = layout?.fontSize ?? (aspectRatio === '9:16' ? 52 : 44);
  const assAlign = layout?.assAlign ?? 5;
  // Background cards are drawn cleanly by FFmpeg video filters for solid/translucent/gradient/box/ribbon/blur,
  // so ASS text stays BorderStyle=1 for crisp edges and zero double-boxing.
  const borderStyle = 1;
  const outlineW = bg.type === 'transparent' ? Math.max(2, typo.outlineWidth) : typo.outlineWidth;

  const styleLine = `Style: Hook,${typo.fontFamily || 'DejaVu Sans'},${fontSize},${primaryAss},${accentAss},${outlineAss},${backAss},${isBold},0,0,0,100,100,${typo.letterSpacing},0,${borderStyle},${outlineW},${typo.shadowDepth},${assAlign},48,48,48,1`;

  if (!layout || !autoHook?.enabled) {
    return { styleLine, dialogues: [] };
  }

  const dialogues = buildAssHookDialogueLines({
    text: layout.headlineText,
    animation: anim,
    startSec: layout.startSec,
    endSec: layout.endSec,
    xPx: layout.xPx,
    yPx: layout.yPx,
    frameWidth: outWidth,
    frameHeight: outHeight,
    assAlign: layout.assAlign,
    maxCharsPerLine: layout.maxCharsPerLine,
    primaryAssColor: primaryAss,
    accentAssColor: accentAss,
    italicAccent: tpl.typography.italicAccent,
    styleName: 'Hook',
  });

  return { styleLine, dialogues };
}

/**
 * Generates FFmpeg video filtergraph steps for Smart Backgrounds (solid, translucent,
 * gradient, box, ribbon, blur) + template graphic accents before ASS text burn-in.
 */
export function buildAutoHookVideoFilters(params: {
  inLabel: string;
  outLabel: string;
  width: number;
  height: number;
  autoHook?: AutoHookConfig;
  fallbackHeadline: string;
  aspectRatio: AspectRatio;
  clipDuration: number;
  subtitlePosition?: SubtitlePosition;
  subtitleEnabled?: boolean;
  isIntroFrameRender?: boolean;
}): string[] {
  const {
    inLabel,
    outLabel,
    width,
    height,
    autoHook,
    fallbackHeadline,
    aspectRatio,
    clipDuration,
    subtitlePosition,
    subtitleEnabled,
    isIntroFrameRender = false,
  } = params;

  if (!autoHook?.enabled) {
    return [`${inLabel}null${outLabel}`];
  }

  // In visual_intro mode, background/headline are baked into the dedicated intro frame rather than main clip.
  if (autoHook.mode === 'visual_intro' && !isIntroFrameRender) {
    return [`${inLabel}null${outLabel}`];
  }

  const layout = resolveHookBoxLayout({
    autoHook,
    fallbackHeadline,
    aspectRatio,
    outWidth: width,
    outHeight: height,
    clipDuration,
    subtitlePosition,
    subtitleEnabled,
  });
  if (!layout) {
    return [`${inLabel}null${outLabel}`];
  }

  const tpl = getAutoHookTemplate(autoHook.styleId);
  const bg = autoHook.background ?? tpl.background;
  if (bg.type === 'transparent' || bg.opacity <= 0.02) {
    return [`${inLabel}null${outLabel}`];
  }

  const enableExpr = `between(t,${layout.startSec.toFixed(2)},${layout.endSec.toFixed(2)})`;
  const { boxX, boxY, boxW, boxH } = layout;
  const drawFilters: string[] = [];

  // Optional soft drop shadow
  if (bg.shadow && boxX + boxW + 6 <= width && boxY + boxH + 6 <= height) {
    drawFilters.push(
      `drawbox=x=${boxX + 4}:y=${boxY + 5}:w=${boxW}:h=${boxH}:color=0x000000@0.35:t=fill:enable='${enableExpr}'`
    );
  }

  let baseStage = inLabel;
  const chain: string[] = [];

  if (bg.type === 'blur') {
    const safeX = Math.max(0, Math.min(width - 16, boxX));
    const safeY = Math.max(0, Math.min(height - 16, boxY));
    const safeW = Math.max(16, Math.min(width - safeX, boxW));
    const safeH = Math.max(16, Math.min(height - safeY, boxH));
    chain.push(`${inLabel}split=2[ah_m][ah_b]`);
    chain.push(
      `[ah_b]crop=${safeW}:${safeH}:${safeX}:${safeY},boxblur=14:2,drawbox=x=0:y=0:w=iw:h=ih:color=${hexToFfmpegColor(bg.color, bg.opacity)}:t=fill[ah_blur]`
    );
    chain.push(`[ah_m][ah_blur]overlay=x=${safeX}:y=${safeY}:enable='${enableExpr}'[ah_bgdone]`);
    baseStage = '[ah_bgdone]';
  } else if (bg.type === 'gradient') {
    const c1 = bg.color;
    const c2 = bg.secondaryColor || bg.color;
    const leftW = Math.round(boxW * 0.56);
    const midW = Math.round(boxW * 0.44);
    drawFilters.push(
      `drawbox=x=${boxX}:y=${boxY}:w=${boxW}:h=${boxH}:color=${hexToFfmpegColor(c1, bg.opacity)}:t=fill:enable='${enableExpr}'`,
      `drawbox=x=${boxX + Math.round(boxW * 0.35)}:y=${boxY}:w=${Math.max(16, boxW - Math.round(boxW * 0.35))}:h=${boxH}:color=${hexToFfmpegColor(c2, bg.opacity * 0.65)}:t=fill:enable='${enableExpr}'`,
      `drawbox=x=${boxX + leftW}:y=${boxY}:w=${Math.max(16, midW)}:h=${boxH}:color=${hexToFfmpegColor(c2, bg.opacity * 0.85)}:t=fill:enable='${enableExpr}'`
    );
  } else {
    drawFilters.push(
      `drawbox=x=${boxX}:y=${boxY}:w=${boxW}:h=${boxH}:color=${hexToFfmpegColor(bg.color, bg.opacity)}:t=fill:enable='${enableExpr}'`
    );
  }

  // Border outline around Smart Background card
  if (bg.borderWidth > 0 && bg.borderColor) {
    drawFilters.push(
      `drawbox=x=${boxX}:y=${boxY}:w=${boxW}:h=${boxH}:color=${hexToFfmpegColor(bg.borderColor, Math.min(1, bg.opacity + 0.12))}:t=${Math.max(1, Math.min(8, bg.borderWidth))}:enable='${enableExpr}'`
    );
  }

  // Template signature graphic elements
  const accentHex = autoHook.typography?.accentColor || tpl.typography.accentColor;
  if (tpl.graphicElement === 'accent_bar_left') {
    drawFilters.push(
      `drawbox=x=${boxX}:y=${boxY}:w=8:h=${boxH}:color=${hexToFfmpegColor(accentHex, 0.96)}:t=fill:enable='${enableExpr}'`
    );
  } else if (tpl.graphicElement === 'top_rule') {
    drawFilters.push(
      `drawbox=x=${boxX}:y=${boxY}:w=${boxW}:h=4:color=${hexToFfmpegColor(accentHex, 0.95)}:t=fill:enable='${enableExpr}'`
    );
  } else if (tpl.graphicElement === 'podcast_mic_dot') {
    drawFilters.push(
      `drawbox=x=${boxX + 12}:y=${boxY + Math.round(boxH / 2) - 5}:w=10:h=10:color=${hexToFfmpegColor(accentHex, 0.98)}:t=fill:enable='${enableExpr}'`
    );
  } else if (tpl.graphicElement === 'cinema_frame') {
    drawFilters.push(
      `drawbox=x=${Math.max(0, boxX + 8)}:y=${Math.max(0, boxY - 6)}:w=${Math.max(24, Math.round(boxW * 0.25))}:h=2:color=${hexToFfmpegColor(accentHex, 0.85)}:t=fill:enable='${enableExpr}'`
    );
  }

  if (drawFilters.length > 0) {
    chain.push(`${baseStage}${drawFilters.join(',')}${outLabel}`);
  } else {
    chain.push(`${baseStage}null${outLabel}`);
  }

  return chain;
}

/**
 * Runs complete Auto Hook analysis + 3-headline generation + AI template selection +
 * smart face avoidance positioning for a clip or preview window.
 */
export async function prepareAutoHookForClip(params: {
  mediaPath?: string;
  hasAudio?: boolean;
  startTime: number;
  endTime: number;
  segments: TranscriptSegment[];
  aspectRatio: AspectRatio;
  framingMode?: FramingMode;
  subtitlePosition?: SubtitlePosition;
  subtitlesEnabled?: boolean;
  moduleHint?: 'clip_long_video' | 'gaming' | 'talking_edit' | 'standard';
  baseConfig?: Partial<AutoHookConfig>;
  existingFaces?: TrackedFaceCluster[];
  existingAudio?: AudioEventTimeline;
  existingScene?: SceneTimeline;
  seed?: number;
}): Promise<AutoHookConfig> {
  const {
    mediaPath,
    hasAudio = true,
    startTime,
    endTime,
    segments,
    aspectRatio,
    framingMode = 'center',
    subtitlePosition = 'bottom',
    subtitlesEnabled = true,
    moduleHint = 'standard',
    baseConfig,
    existingFaces,
    existingAudio,
    existingScene,
    seed = 0,
  } = params;

  const sanitizedBase = sanitizeAutoHookConfig(baseConfig);

  const analysis = await analyzeClipForAutoHook({
    mediaPath,
    hasAudio,
    startTime,
    endTime,
    segments,
    moduleHint,
    existingFaces,
    existingAudio,
    existingScene,
  });

  const suggestions = await generateAutoHookHeadlines({
    analysis,
    segments,
    clipStart: startTime,
    clipEnd: endTime,
    moduleHint,
    seed,
  });

  const effectiveStyleId = sanitizedBase.autoSelectTemplate
    ? recommendAutoHookTemplate({
        contentType: analysis.contentType,
        tone: analysis.tone,
        hookType: analysis.hookType,
        moduleHint,
        speakerCount: analysis.speakerCount,
      })
    : sanitizedBase.styleId;

  const merged = sanitizedBase.autoSelectTemplate
    ? buildDefaultAutoHookConfig(effectiveStyleId, {
        enabled: sanitizedBase.enabled,
        autoSelectTemplate: true,
        mode: sanitizedBase.mode,
        headlineText: baseConfig?.headlineText,
        timing: baseConfig?.timing,
        introVisual: {
          ...sanitizedBase.introVisual!,
          frameTimestampSec: analysis.bestFrameTime,
        },
      })
    : sanitizeAutoHookConfig({
        ...sanitizedBase,
        enabled: sanitizedBase.enabled,
        autoSelectTemplate: false,
        mode: sanitizedBase.mode,
        placement: baseConfig?.placement ?? sanitizedBase.placement,
        timing: baseConfig?.timing ?? sanitizedBase.timing,
        animation: baseConfig?.animation ?? sanitizedBase.animation,
        typography: baseConfig?.typography ?? sanitizedBase.typography,
        background: baseConfig?.background ?? sanitizedBase.background,
        introVisual: {
          ...sanitizedBase.introVisual!,
          frameTimestampSec: analysis.bestFrameTime,
        },
      });

  const smartPos = computeSmartHookPosition({
    faces: analysis.faces,
    aspectRatio,
    framingMode,
    subtitlePosition,
    subtitlesEnabled,
    placement: merged.placement,
    customPosition: merged.position,
  });

  const preservedManualHeadline =
    typeof baseConfig?.headlineText === 'string' && baseConfig.headlineText.trim()
      ? baseConfig.headlineText.trim()
      : undefined;

  return {
    ...merged,
    headlineText: preservedManualHeadline ?? suggestions[0]?.text ?? merged.headlineText,
    suggestions,
    selectedSuggestionIndex: 0,
    position: {
      x: smartPos.x,
      y: smartPos.y,
      maxWidthPct: smartPos.maxWidthPct,
      autoFaceAvoidance: merged.position?.autoFaceAvoidance ?? true,
      detectedFaceBox: smartPos.detectedFaceBox,
      zoneReason: smartPos.zoneReason,
    },
    analysisSummary: {
      mainTopic: analysis.mainTopic,
      hookType: analysis.hookType,
      tone: analysis.tone,
      contentType: analysis.contentType,
    },
  };
}

async function probeRenderedDurationAndAudio(filePath: string): Promise<{
  durationSec: number;
  hasAudio: boolean;
}> {
  const { stdout } = await execFileAsync(FFPROBE_PATH, [
    '-v',
    'quiet',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    filePath,
  ]);
  const parsed = JSON.parse(stdout) as {
    format?: { duration?: string };
    streams?: Array<{ codec_type?: string; duration?: string }>;
  };
  const vStream = parsed.streams?.find((s) => s.codec_type === 'video');
  const aStream = parsed.streams?.find((s) => s.codec_type === 'audio');
  const durationSec = Math.max(
    0.5,
    Number(parsed.format?.duration) || Number(vStream?.duration) || 1
  );
  return { durationSec, hasAudio: Boolean(aStream) };
}

/**
 * Mode 2 (visual_intro): Creates a dedicated styled opening visual card from the chosen frame
 * (or best visual frame) with animated headline + Smart Background, then seamlessly joins it
 * into the start of the rendered clip using FFmpeg xfade + acrossfade while preserving
 * full lip/caption synchronization on the main clip.
 */
export async function prependVisualIntroIfNeeded(params: {
  originalPath: string;
  clipPath: string;
  tempDir: string;
  width: number;
  height: number;
  fps?: number;
  codec?: TalkingExportCodec;
  autoHook?: AutoHookConfig;
  headlineText: string;
  aspectRatio: AspectRatio;
  clipStartTime: number;
  subtitlePosition?: SubtitlePosition;
  subtitleEnabled?: boolean;
}): Promise<void> {
  const {
    originalPath,
    clipPath,
    tempDir,
    width,
    height,
    fps = 30,
    codec = 'h264',
    autoHook,
    headlineText,
    aspectRatio,
    clipStartTime,
    subtitlePosition,
    subtitleEnabled,
  } = params;

  if (!autoHook?.enabled || autoHook.mode !== 'visual_intro') {
    return;
  }

  const effectiveHeadline = (autoHook.headlineText || headlineText || '').trim();
  if (!effectiveHeadline) return;

  const introDuration = Math.max(1.4, Math.min(6, autoHook.timing?.durationSec ?? 2.6));
  const transDur = Math.max(
    0.15,
    Math.min(Math.min(0.8, introDuration * 0.35), autoHook.introVisual?.transitionDurationSec ?? 0.4)
  );
  const frameTs = Math.max(
    0,
    autoHook.introVisual?.frameTimestampSec ?? clipStartTime + 0.35
  );

  const mainProbe = await probeRenderedDurationAndAudio(clipPath);
  if (mainProbe.durationSec < transDur + 0.3) return;

  await fs.promises.mkdir(tempDir, { recursive: true });
  const uid = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const rawFramePath = path.join(tempDir, `intro-frame-${uid}.jpg`);
  const introAssPath = path.join(tempDir, `intro-${uid}.ass`);
  const introMp4Path = path.join(tempDir, `intro-${uid}.mp4`);
  const joinedMp4Path = path.join(tempDir, `joined-${uid}.mp4`);

  try {
    // 1. Extract frame at chosen timestamp
    await execFileAsync(FFMPEG_PATH, [
      '-y',
      '-ss',
      frameTs.toFixed(2),
      '-i',
      originalPath,
      '-vframes',
      '1',
      '-q:v',
      '2',
      rawFramePath,
    ]);
    if (!fs.existsSync(rawFramePath)) return;

    // 2. Build intro ASS script (starting cleanly at t=0 for introDuration)
    const introHookConfig: AutoHookConfig = {
      ...autoHook,
      timing: {
        durationSec: introDuration,
        startOffsetSec: 0,
        preset: autoHook.timing?.preset ?? '3',
      },
    };
    const { styleLine, dialogues } = buildAutoHookAssLayer({
      autoHook: introHookConfig,
      fallbackHeadline: effectiveHeadline,
      aspectRatio,
      outWidth: width,
      outHeight: height,
      clipDuration: introDuration,
      subtitlePosition,
      subtitleEnabled,
    });
    const assScript = `[Script Info]\nScriptType: v4.00+\nPlayResX: ${width}\nPlayResY: ${height}\nScaledBorderAndShadow: yes\nWrapStyle: 2\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n${styleLine}\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n${dialogues.join('\n')}\n`;
    await fs.promises.writeFile(introAssPath, assScript, 'utf-8');

    // 3. Render dedicated animated visual intro clip
    const bgFilters = buildAutoHookVideoFilters({
      inLabel: '[v_zoomed]',
      outLabel: '[v_bg]',
      width,
      height,
      autoHook: introHookConfig,
      fallbackHeadline: effectiveHeadline,
      aspectRatio,
      clipDuration: introDuration,
      subtitlePosition,
      subtitleEnabled,
      isIntroFrameRender: true,
    });

    const zoomExpr = `scale=w='trunc(iw*(1+0.05*t/${introDuration.toFixed(2)})/2)*2':h='trunc(ih*(1+0.05*t/${introDuration.toFixed(2)})/2)*2':eval=frame:flags=bilinear,crop=${width}:${height}:(iw-${width})/2:(ih-${height})/2,eq=contrast=1.06:brightness=-0.05:saturation=1.08`;
    const introGraph = [
      `[0:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,fps=${Math.max(24, Math.min(60, Math.round(fps)))},${zoomExpr}[v_zoomed]`,
      ...bgFilters,
      `[v_bg]ass='${escapeFilterPath(introAssPath)}'[v_intro]`,
    ];

    const codecArgs =
      codec === 'h265'
        ? ['-c:v', 'libx265', '-preset', 'veryfast', '-crf', '24', '-tag:v', 'hvc1']
        : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22'];

    const introArgs: string[] = [
      '-y',
      '-loop',
      '1',
      '-t',
      introDuration.toFixed(2),
      '-i',
      rawFramePath,
    ];
    if (mainProbe.hasAudio) {
      introArgs.push('-f', 'lavfi', '-t', introDuration.toFixed(2), '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100');
    }
    introArgs.push(
      '-filter_complex',
      introGraph.join(';'),
      '-map',
      '[v_intro]'
    );
    if (mainProbe.hasAudio) {
      introArgs.push('-map', '1:a', '-c:a', 'aac', '-b:a', '128k', '-shortest');
    } else {
      introArgs.push('-an');
    }
    introArgs.push(...codecArgs, '-pix_fmt', 'yuv420p', introMp4Path);

    await execFileAsync(FFMPEG_PATH, introArgs, { maxBuffer: 1024 * 1024 * 20 });

    // 4. Join [intro] + [main clip] with xfade & acrossfade
    const xfadeName =
      autoHook.introVisual?.transitionType === 'slide'
        ? 'slideleft'
        : autoHook.introVisual?.transitionType === 'zoom'
          ? 'circleopen'
          : 'fade';
    const xfadeOffset = Math.max(0.2, introDuration - transDur);

    const joinFilters = [
      `[0:v]settb=AVTB,fps=${Math.max(24, Math.min(60, Math.round(fps)))},format=yuv420p[vin0]`,
      `[1:v]settb=AVTB,fps=${Math.max(24, Math.min(60, Math.round(fps)))},format=yuv420p[vin1]`,
      `[vin0][vin1]xfade=transition=${xfadeName}:duration=${transDur.toFixed(2)}:offset=${xfadeOffset.toFixed(2)},format=yuv420p[vjoined]`,
    ];
    const joinMapArgs = ['-map', '[vjoined]'];
    if (mainProbe.hasAudio) {
      joinFilters.push(
        `[0:a]aresample=44100,aformat=channel_layouts=stereo[ain0]`,
        `[1:a]aresample=44100,aformat=channel_layouts=stereo[ain1]`,
        `[ain0][ain1]acrossfade=d=${transDur.toFixed(2)}[ajoined]`
      );
      joinMapArgs.push('-map', '[ajoined]', '-c:a', 'aac', '-b:a', '160k');
    } else {
      joinMapArgs.push('-an');
    }

    await execFileAsync(
      FFMPEG_PATH,
      [
        '-y',
        '-i',
        introMp4Path,
        '-i',
        clipPath,
        '-filter_complex',
        joinFilters.join(';'),
        ...joinMapArgs,
        ...codecArgs,
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        joinedMp4Path,
      ],
      { maxBuffer: 1024 * 1024 * 24 }
    );

    if (fs.existsSync(joinedMp4Path) && fs.statSync(joinedMp4Path).size > 1024) {
      await fs.promises.rename(joinedMp4Path, clipPath);
    }
  } finally {
    await fs.promises.unlink(rawFramePath).catch(() => undefined);
    await fs.promises.unlink(introAssPath).catch(() => undefined);
    await fs.promises.unlink(introMp4Path).catch(() => undefined);
    await fs.promises.unlink(joinedMp4Path).catch(() => undefined);
  }
}
