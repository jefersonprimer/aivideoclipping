import React, { useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { AspectRatio, AutoHookConfig } from '../../types/studio';
import {
  collectStageAlignBoxesFromContainer,
  computeStageAlignment,
  type StageAlignBox,
  type StageAlignmentGuide,
} from '../editor/stageAlignmentUtils';
import { getClientAutoHookTemplate } from './autoHookPresets';

function hexToRgba(hex: string, opacity: number): string {
  const clean = (hex || '#09090B').replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return `rgba(9,9,11,${opacity})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, opacity)).toFixed(2)})`;
}

interface AutoHookPreviewOverlayProps {
  autoHook?: AutoHookConfig;
  fallbackTitle?: string;
  aspectRatio: AspectRatio;
  relPlayheadSec?: number;
  forceVisible?: boolean;
  interactive?: boolean;
  selected?: boolean;
  showFaceGuide?: boolean;
  onSelect?: () => void;
  onDelete?: () => void;
  onChangePosition?: (next: {
    x: number;
    y: number;
    maxWidthPct: number;
  }) => void;
  onAlignmentGuidesChange?: (guides: StageAlignmentGuide[]) => void;
}

export function AutoHookPreviewOverlay({
  autoHook,
  fallbackTitle = 'O segredo que muda tudo em segundos',
  aspectRatio,
  relPlayheadSec = 0.6,
  forceVisible = false,
  interactive = false,
  selected = false,
  showFaceGuide = false,
  onSelect,
  onDelete,
  onChangePosition,
  onAlignmentGuidesChange,
}: AutoHookPreviewOverlayProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const dragModeRef = useRef<'move' | 'resize' | null>(null);
  const dragStartRef = useRef<{
    clientX: number;
    clientY: number;
    origX: number;
    origY: number;
    origW: number;
    widthNorm: number;
    heightNorm: number;
    siblings: StageAlignBox[];
  } | null>(null);
  const [dragging, setDragging] = useState(false);

  if (!autoHook?.enabled) return null;

  const tpl = getClientAutoHookTemplate(autoHook.styleId);
  const timing = autoHook.timing ?? tpl.timing;
  const anim = autoHook.animation ?? tpl.animation;
  const typo = autoHook.typography ?? tpl.typography;
  const bg = autoHook.background ?? tpl.background;
  const pos = autoHook.position ?? {
    x: 0.5,
    y:
      autoHook.placement === 'center'
        ? 0.48
        : autoHook.placement === 'bottom'
          ? 0.72
          : 0.16,
    maxWidthPct: aspectRatio === '9:16' ? 86 : 74,
    autoFaceAvoidance: true,
    detectedFaceBox: null,
  };

  const selectedSuggestion =
    autoHook.suggestions?.[autoHook.selectedSuggestionIndex ?? 0]?.text;
  const rawHeadline = (
    autoHook.headlineText ||
    selectedSuggestion ||
    fallbackTitle ||
    ''
  ).trim();
  if (!rawHeadline) return null;

  const startOffset = timing.startOffsetSec ?? 0;
  const dur = timing.durationSec ?? 3;
  const endTime = startOffset + dur;
  const isWithinWindow =
    forceVisible || (relPlayheadSec >= startOffset && relPlayheadSec <= endTime);

  if (!isWithinWindow) return null;

  const elapsed = Math.max(0, relPlayheadSec - startOffset);
  const speedMult = anim.speed === 'fast' ? 0.72 : anim.speed === 'slow' ? 1.4 : 1;
  const introSec = Math.max(0.08, (anim.introMs * speedMult) / 1000);
  const outroSec = Math.max(0.06, (anim.outroMs * speedMult) / 1000);
  const introProgress = forceVisible ? 1 : Math.min(1, elapsed / introSec);
  const remaining = Math.max(0, endTime - relPlayheadSec);
  const outroProgress = forceVisible
    ? 1
    : remaining < outroSec
      ? Math.max(0, remaining / outroSec)
      : 1;
  const alpha = Math.min(introProgress, outroProgress);

  const fullText = typo.uppercase ? rawHeadline.toUpperCase() : rawHeadline;
  const words = fullText.split(/\s+/).filter(Boolean);

  let visibleWords = words;
  if (
    !forceVisible &&
    (anim.type === 'word_by_word' || anim.type === 'typewriter') &&
    words.length > 1
  ) {
    const revealSpan = Math.min(dur * 0.62, Math.max(0.5, words.length * 0.16 * speedMult));
    const ratio = Math.min(1, Math.max(0.18, elapsed / revealSpan));
    const count = Math.max(1, Math.ceil(words.length * ratio));
    visibleWords = words.slice(0, count);
  }

  let transformExpr = 'translate(-50%, -50%)';
  const shift = Math.round(14 * (1 - introProgress) * (anim.intensity || 1));
  if (anim.type === 'slide_up') {
    const dirSign = anim.direction === 'down' ? -1 : 1;
    transformExpr = `translate(-50%, calc(-50% + ${shift * dirSign}px))`;
  } else if (anim.type === 'slide_down') {
    const dirSign = anim.direction === 'up' ? 1 : -1;
    transformExpr = `translate(-50%, calc(-50% + ${shift * dirSign}px))`;
  } else if (anim.type === 'zoom_in') {
    const s = 0.8 + 0.2 * introProgress;
    const verticalOffset =
      anim.direction === 'up'
        ? Math.round(8 * (1 - introProgress))
        : anim.direction === 'down'
          ? -Math.round(8 * (1 - introProgress))
          : 0;
    transformExpr = `translate(-50%, calc(-50% + ${verticalOffset}px)) scale(${s.toFixed(3)})`;
  } else if (anim.type === 'scale_pop') {
    const s =
      introProgress < 0.65
        ? 0.82 + (introProgress / 0.65) * 0.26
        : 1.08 - ((introProgress - 0.65) / 0.35) * 0.08;
    transformExpr = `translate(-50%, -50%) scale(${s.toFixed(3)})`;
  }

  const clipPath =
    anim.type === 'smooth_reveal' && !forceVisible
      ? `inset(0 ${Math.round((1 - introProgress) * 50)}% 0 ${Math.round((1 - introProgress) * 50)}%)`
      : undefined;

  const fontScale =
    aspectRatio === '9:16' ? 0.31 : aspectRatio === '1:1' ? 0.29 : 0.27;
  const previewFontSize = Math.max(11, Math.round(typo.fontSize * fontScale));

  const backgroundStyle: React.CSSProperties = {};
  if (bg.type === 'transparent' || bg.opacity <= 0.02) {
    backgroundStyle.backgroundColor = 'transparent';
  } else if (bg.type === 'gradient') {
    backgroundStyle.background = `linear-gradient(135deg, ${hexToRgba(
      bg.color,
      bg.opacity
    )}, ${hexToRgba(bg.secondaryColor || bg.color, bg.opacity)})`;
  } else if (bg.type === 'blur') {
    backgroundStyle.backgroundColor = hexToRgba(bg.color, bg.opacity);
    backgroundStyle.backdropFilter = 'blur(10px)';
    backgroundStyle.WebkitBackdropFilter = 'blur(10px)';
  } else {
    backgroundStyle.backgroundColor = hexToRgba(bg.color, bg.opacity);
  }

  if (bg.borderWidth > 0 && bg.borderColor) {
    backgroundStyle.border = `${Math.max(1, Math.round(bg.borderWidth * 0.65))}px solid ${bg.borderColor}`;
  }
  backgroundStyle.borderRadius = `${Math.round(bg.borderRadius * 0.7)}px`;
  backgroundStyle.padding = `${Math.max(4, Math.round(bg.paddingY * 0.45))}px ${Math.max(
    8,
    Math.round(bg.paddingX * 0.45)
  )}px`;
  if (bg.shadow && bg.type !== 'transparent') {
    backgroundStyle.boxShadow = '0 6px 20px rgba(0, 0, 0, 0.45)';
  }

  const canPointerInteract = interactive || Boolean(onSelect);

  const handlePointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    mode: 'move' | 'resize'
  ) => {
    if (!canPointerInteract) return;
    e.stopPropagation();
    e.preventDefault();
    onSelect?.();
    if (!interactive || !onChangePosition || !containerRef.current) return;
    const stageRect = containerRef.current.getBoundingClientRect();
    const cardRect = e.currentTarget.getBoundingClientRect();
    const widthNorm = Math.max(0.05, cardRect.width / Math.max(1, stageRect.width));
    const heightNorm = Math.max(0.04, cardRect.height / Math.max(1, stageRect.height));
    const stageRoot = containerRef.current.parentElement ?? containerRef.current;
    const siblings =
      mode === 'move'
        ? collectStageAlignBoxesFromContainer(stageRoot, '__autohook__')
        : [];
    dragModeRef.current = mode;
    dragStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      origX: pos.x,
      origY: pos.y,
      origW: pos.maxWidthPct,
      widthNorm,
      heightNorm,
      siblings,
    };
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || !dragStartRef.current || !containerRef.current || !onChangePosition) {
      return;
    }
    e.stopPropagation();
    const rect = containerRef.current.getBoundingClientRect();
    const dx = (e.clientX - dragStartRef.current.clientX) / Math.max(1, rect.width);
    const dy = (e.clientY - dragStartRef.current.clientY) / Math.max(1, rect.height);

    if (dragModeRef.current === 'move') {
      const { widthNorm, heightNorm, siblings } = dragStartRef.current;
      const rawCx = Math.max(0.14, Math.min(0.86, dragStartRef.current.origX + dx));
      const rawCy = Math.max(0.08, Math.min(0.9, dragStartRef.current.origY + dy));
      const aligned = computeStageAlignment({
        rawLeft: rawCx - widthNorm / 2,
        rawTop: rawCy - heightNorm / 2,
        width: widthNorm,
        height: heightNorm,
        minLeft: 0.14 - widthNorm / 2,
        maxLeft: 0.86 - widthNorm / 2,
        minTop: 0.08 - heightNorm / 2,
        maxTop: 0.9 - heightNorm / 2,
        siblings,
        disableSnap: e.altKey,
      });
      onAlignmentGuidesChange?.(aligned.guides);
      onChangePosition({
        x: Number(Math.max(0.14, Math.min(0.86, aligned.snappedCenterX)).toFixed(3)),
        y: Number(Math.max(0.08, Math.min(0.9, aligned.snappedCenterY)).toFixed(3)),
        maxWidthPct: dragStartRef.current.origW,
      });
    } else if (dragModeRef.current === 'resize') {
      const nextW = Math.round(
        Math.max(44, Math.min(94, dragStartRef.current.origW + dx * 160))
      );
      onChangePosition({
        x: dragStartRef.current.origX,
        y: dragStartRef.current.origY,
        maxWidthPct: nextW,
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    e.stopPropagation();
    dragModeRef.current = null;
    dragStartRef.current = null;
    setDragging(false);
    onAlignmentGuidesChange?.([]);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  return (
    <div
      ref={containerRef}
      className="pointer-events-none absolute inset-0 z-20 overflow-hidden"
    >
      {/* Visual Intro Mode dim/frame backdrop indicator */}
      {autoHook.mode === 'visual_intro' && (
        <div className="pointer-events-none absolute inset-0 bg-black/25 ring-1 ring-inset ring-amber-400/35">
          <span className="absolute top-2 left-2 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[9px] text-amber-300">
            Intro Visual · {autoHook.introVisual?.transitionType ?? 'fade'}
          </span>
        </div>
      )}

      {/* Optional detected face safe-zone box */}
      {showFaceGuide && pos.detectedFaceBox && (
        <div
          className="pointer-events-none absolute rounded-lg border border-dashed border-emerald-400/70 bg-emerald-500/5"
          style={{
            left: `${(pos.detectedFaceBox.cx - pos.detectedFaceBox.width / 2) * 100}%`,
            top: `${(pos.detectedFaceBox.cy - pos.detectedFaceBox.height / 2) * 100}%`,
            width: `${pos.detectedFaceBox.width * 100}%`,
            height: `${pos.detectedFaceBox.height * 100}%`,
          }}
        >
          <span className="absolute -top-4 left-0 rounded bg-emerald-950/90 px-1 py-0.5 text-[8px] font-mono text-emerald-300 whitespace-nowrap">
            Rosto detectado
          </span>
        </div>
      )}

      {/* Hook Card / Typography Container */}
      <div
        data-stage-align-id="__autohook__"
        onPointerDown={(e) => handlePointerDown(e, 'move')}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onClick={(e) => {
          if (canPointerInteract) {
            e.stopPropagation();
            onSelect?.();
          }
        }}
        style={{
          left: `${pos.x * 100}%`,
          top: `${pos.y * 100}%`,
          width: `${pos.maxWidthPct}%`,
          transform: transformExpr,
          opacity: alpha,
          clipPath,
          transition: dragging ? 'none' : 'opacity 100ms linear',
        }}
        className={`absolute select-none ${
          interactive
            ? 'pointer-events-auto cursor-grab active:cursor-grabbing group'
            : canPointerInteract
              ? 'pointer-events-auto cursor-pointer group'
              : 'pointer-events-none'
        }`}
      >
        <div
          style={{
            ...backgroundStyle,
            textAlign: typo.align,
            fontFamily: typo.fontFamily.includes('Serif')
              ? 'Georgia, Cambria, "Times New Roman", serif'
              : typo.fontFamily.includes('Mono')
                ? '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace'
                : '"DejaVu Sans", "Liberation Sans", "Noto Sans", system-ui, sans-serif',
            fontSize: `${previewFontSize}px`,
            fontWeight:
              typo.fontWeight === 'medium'
                ? 600
                : typo.fontWeight === 'bold'
                  ? 700
                  : 800,
            letterSpacing: `${typo.letterSpacing * 0.4}px`,
            lineHeight: 1.2,
            color: typo.color,
            textShadow:
              bg.type === 'transparent' || typo.outlineWidth > 0 || typo.shadowDepth > 0
                ? `0 ${Math.max(1, typo.shadowDepth)}px ${Math.max(
                    2,
                    typo.outlineWidth * 1.4
                  )}px ${typo.outlineColor}, 0 0 2px ${typo.outlineColor}`
                : undefined,
          }}
          className={`relative transition-shadow ${
            selected
              ? 'ring-2 ring-white ring-offset-1 ring-offset-black/40'
              : canPointerInteract
                ? 'ring-1 ring-transparent group-hover:ring-white/60'
                : ''
          }`}
        >
          {/* Template signature graphic accent */}
          {tpl.graphicElement === 'accent_bar_left' && (
            <span
              className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-full"
              style={{ backgroundColor: typo.accentColor }}
            />
          )}
          {tpl.graphicElement === 'top_rule' && (
            <span
              className="absolute left-3 right-3 top-0 h-0.5 rounded-full"
              style={{ backgroundColor: typo.accentColor }}
            />
          )}
          {tpl.graphicElement === 'highlight_pill' && (
            <span
              className="absolute left-4 right-4 bottom-0.5 h-0.5 rounded-full opacity-75"
              style={{ backgroundColor: typo.accentColor }}
            />
          )}
          {tpl.graphicElement === 'cinema_frame' && (
            <>
              <span
                className="absolute left-2 top-1 h-2 w-2 border-t border-l opacity-75"
                style={{ borderColor: typo.accentColor }}
              />
              <span
                className="absolute right-2 bottom-1 h-2 w-2 border-b border-r opacity-75"
                style={{ borderColor: typo.accentColor }}
              />
            </>
          )}
          {tpl.graphicElement === 'podcast_mic_dot' && (
            <span
              className="mr-1.5 inline-block h-2 w-2 rounded-full align-middle"
              style={{ backgroundColor: typo.accentColor }}
            />
          )}

          {visibleWords.map((word, idx) => {
            const isLast = idx === visibleWords.length - 1 && visibleWords.length >= 2;
            const italicEditorial =
              autoHook.styleId === 'editorial' && isLast ? 'italic' : '';
            return (
              <React.Fragment key={`${word}-${idx}`}>
                <span
                  className={italicEditorial}
                  style={{
                    color:
                      isLast && typo.accentColor !== typo.color
                        ? typo.accentColor
                        : typo.color,
                  }}
                >
                  {word}
                </span>
                {idx < visibleWords.length - 1 ? ' ' : ''}
              </React.Fragment>
            );
          })}
          {anim.type === 'typewriter' &&
            visibleWords.length < words.length && (
              <span className="ml-0.5 inline-block animate-pulse">|</span>
            )}
        </div>

        {/* Selected Quick Delete Button */}
        {selected && onDelete && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            title="Remover texto do Hook (Delete)"
            aria-label="Remover texto do Hook"
            className="absolute -top-3 -right-3 z-30 flex h-6 w-6 items-center justify-center rounded-full border border-white/20 bg-[#141418] text-zinc-300 shadow-lg hover:bg-red-500 hover:text-white transition-colors cursor-pointer"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        )}

        {/* Interactive resize handle in ClipEditorView */}
        {interactive && (
          <div
            onPointerDown={(e) => handlePointerDown(e, 'resize')}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            title="Arraste para ajustar a largura da headline"
            className="absolute -right-1.5 top-1/2 h-5 w-2.5 -translate-y-1/2 cursor-ew-resize rounded-sm border border-white/70 bg-zinc-900 opacity-0 transition-opacity group-hover:opacity-100"
          />
        )}
      </div>
    </div>
  );
}
