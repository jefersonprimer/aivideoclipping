import React, { useMemo, useRef } from 'react';
import { Trash2 } from 'lucide-react';
import type {
  AspectRatio,
  MotionAnimationType,
  MotionGraphicsConfig,
  MotionGraphicsElement,
} from '../../types/studio';
import { AnimatedMotionIcon } from './AnimatedMotionIcon';
import { CLIENT_MOTION_TEMPLATES } from './motionGraphicsPresets';
import {
  collectStageAlignBoxesFromContainer,
  computeStageAlignment,
  type StageAlignBox,
  type StageAlignmentGuide,
} from '../editor/stageAlignmentUtils';

interface MotionGraphicsPreviewOverlayProps {
  config: MotionGraphicsConfig;
  aspectRatio: AspectRatio;
  relPlayheadSec: number;
  selectedElementId?: string | null;
  interactive?: boolean;
  selectable?: boolean;
  onSelectElement?: (id: string) => void;
  onDeleteElement?: (id: string) => void;
  onUpdateElementPosition?: (
    id: string,
    next: Partial<MotionGraphicsElement['position']>
  ) => void;
  onAlignmentGuidesChange?: (guides: StageAlignmentGuide[]) => void;
}

function formatPreviewNumber(el: MotionGraphicsElement, progress: number): string {
  const target = el.content.numericTarget;
  if (typeof target !== 'number' || !Number.isFinite(target)) {
    return el.content.text;
  }
  const start = el.content.numericStart ?? 0;
  const eased = 1 - Math.pow(1 - Math.max(0, Math.min(1, progress)), 2.2);
  const current = start + (target - start) * eased;
  const decimals = progress >= 0.99 ? (el.content.numericDecimals ?? 0) : 0;
  const rounded = progress >= 0.99 ? target : Math.round(current);

  const prefix = el.content.numericPrefix ? `${el.content.numericPrefix} ` : '';
  const suffix = el.content.numericSuffix || '';
  const unit = el.content.numericUnit || '';

  if (!unit && Math.abs(rounded) >= 1_000_000_000) {
    const s = rounded / 1_000_000_000;
    return `${prefix}${Number.isInteger(s) ? s : s.toFixed(1).replace('.', ',')} BI${suffix}`;
  }
  if (!unit && Math.abs(rounded) >= 1_000_000 && el.content.numericPrefix === 'R$') {
    const s = rounded / 1_000_000;
    return `${prefix}${Number.isInteger(s) ? s : s.toFixed(1).replace('.', ',')} ${s === 1 ? 'MILHÃO' : 'MILHÕES'}${suffix}`;
  }

  return `${prefix}${rounded.toLocaleString('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}${unit ? ` ${unit}` : ''}${suffix}`;
}

function computeEntryStyle(
  entry: MotionAnimationType,
  elapsedSec: number,
  remainingSec: number,
  entryMs: number,
  exitMs: number,
  intensity: number
): React.CSSProperties {
  const entrySec = Math.max(0.12, entryMs / 1000);
  const exitSec = Math.max(0.12, exitMs / 1000);
  const inP = Math.max(0, Math.min(1, elapsedSec / entrySec));
  const outP = Math.max(0, Math.min(1, remainingSec / exitSec));
  const opacity = Math.min(inP < 1 ? Math.min(1, inP * 1.4) : 1, outP);

  let transform = '';
  const shift = Math.round(22 * intensity);
  switch (entry) {
    case 'slide_up':
      transform = `translateY(${((1 - inP) * shift).toFixed(1)}px)`;
      break;
    case 'slide_down':
      transform = `translateY(${(-(1 - inP) * shift).toFixed(1)}px)`;
      break;
    case 'zoom_in':
      transform = `scale(${(0.75 + 0.25 * inP).toFixed(3)})`;
      break;
    case 'zoom_out':
      transform = `scale(${(1.28 - 0.28 * inP).toFixed(3)})`;
      break;
    case 'scale_pop': {
      const s = inP < 0.65 ? 0.65 + (inP / 0.65) * 0.48 : 1.13 - ((inP - 0.65) / 0.35) * 0.13;
      transform = `scale(${s.toFixed(3)})`;
      break;
    }
    case 'bounce': {
      const s = inP < 0.5 ? 0.68 + (inP / 0.5) * 0.48 : 1.16 - ((inP - 0.5) / 0.5) * 0.16;
      transform = `scale(${s.toFixed(3)})`;
      break;
    }
    case 'glitch': {
      const jitter = inP < 0.8 ? (Math.sin(elapsedSec * 90) * 3).toFixed(1) : '0';
      transform = `translateX(${jitter}px)`;
      break;
    }
    default:
      transform = 'none';
  }

  return {
    opacity,
    transform,
    filter: entry === 'smooth_reveal' && inP < 1 ? `blur(${((1 - inP) * 3).toFixed(1)}px)` : undefined,
    transition: 'opacity 60ms linear',
  };
}

function getRevealText(el: MotionGraphicsElement, elapsedSec: number): string {
  const txt = el.content.text || '';
  if (el.animation.entry === 'typewriter') {
    const p = Math.max(0.08, Math.min(1, elapsedSec / 0.75));
    return txt.slice(0, Math.max(1, Math.ceil(txt.length * p)));
  }
  if (el.animation.entry === 'word_reveal') {
    const words = txt.split(/\s+/).filter(Boolean);
    const p = Math.max(0.15, Math.min(1, elapsedSec / 0.85));
    return words.slice(0, Math.max(1, Math.ceil(words.length * p))).join(' ');
  }
  return txt;
}

export const MotionGraphicsPreviewOverlay: React.FC<MotionGraphicsPreviewOverlayProps> = ({
  config,
  aspectRatio,
  relPlayheadSec,
  selectedElementId,
  interactive = false,
  selectable = false,
  onSelectElement,
  onDeleteElement,
  onUpdateElementPosition,
  onAlignmentGuidesChange,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    id: string;
    mode: 'move' | 'scale';
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origScale: number;
    widthNorm: number;
    heightNorm: number;
    siblings: StageAlignBox[];
  } | null>(null);

  const activeElements = useMemo(() => {
    if (!config.enabled) return [];
    return config.elements.filter((el) => {
      if (!el.enabled) return false;
      if (config.enabledCategories[el.category] === false) return false;
      return relPlayheadSec >= el.startSec && relPlayheadSec <= el.endSec;
    });
  }, [config, relPlayheadSec]);

  if (!config.enabled || activeElements.length === 0) return null;

  const canSelect = interactive || selectable;

  const handlePointerDown = (
    e: React.PointerEvent<HTMLElement>,
    el: MotionGraphicsElement,
    mode: 'move' | 'scale'
  ) => {
    if (!canSelect) return;
    e.stopPropagation();
    onSelectElement?.(el.id);
    if (!interactive) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const stageRect = containerRef.current?.getBoundingClientRect();
    const elRect = e.currentTarget.getBoundingClientRect();
    const widthNorm =
      stageRect && stageRect.width > 1
        ? Math.max(0.04, elRect.width / stageRect.width)
        : Math.max(0.08, (el.position.widthPct || 40) / 100);
    const heightNorm =
      stageRect && stageRect.height > 1
        ? Math.max(0.03, elRect.height / stageRect.height)
        : 0.08;
    const stageRoot = containerRef.current?.parentElement ?? containerRef.current;
    const siblings =
      mode === 'move'
        ? collectStageAlignBoxesFromContainer(stageRoot, `motion:${el.id}`)
        : [];
    dragStateRef.current = {
      id: el.id,
      mode,
      startX: e.clientX,
      startY: e.clientY,
      origX: el.position.x,
      origY: el.position.y,
      origScale: el.position.scale,
      widthNorm,
      heightNorm,
      siblings,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const ds = dragStateRef.current;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!ds || !rect || !onUpdateElementPosition) return;
    const dx = (e.clientX - ds.startX) / Math.max(1, rect.width);
    const dy = (e.clientY - ds.startY) / Math.max(1, rect.height);
    if (ds.mode === 'move') {
      const rawCx = Math.max(0.1, Math.min(0.9, ds.origX + dx));
      const rawCy = Math.max(0.1, Math.min(0.9, ds.origY + dy));
      const aligned = computeStageAlignment({
        rawLeft: rawCx - ds.widthNorm / 2,
        rawTop: rawCy - ds.heightNorm / 2,
        width: ds.widthNorm,
        height: ds.heightNorm,
        minLeft: 0.1 - ds.widthNorm / 2,
        maxLeft: 0.9 - ds.widthNorm / 2,
        minTop: 0.1 - ds.heightNorm / 2,
        maxTop: 0.9 - ds.heightNorm / 2,
        siblings: ds.siblings,
        disableSnap: e.altKey,
      });
      onAlignmentGuidesChange?.(aligned.guides);
      onUpdateElementPosition(ds.id, {
        x: Number(Math.max(0.1, Math.min(0.9, aligned.snappedCenterX)).toFixed(3)),
        y: Number(Math.max(0.1, Math.min(0.9, aligned.snappedCenterY)).toFixed(3)),
        manualOverride: true,
      });
    } else {
      onUpdateElementPosition(ds.id, {
        scale: Number(Math.max(0.6, Math.min(1.8, ds.origScale + dx * 1.4)).toFixed(2)),
        manualOverride: true,
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (dragStateRef.current && e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragStateRef.current = null;
    onAlignmentGuidesChange?.([]);
  };

  return (
    <div
      ref={containerRef}
      className="pointer-events-none absolute inset-0 z-20 overflow-hidden"
    >
      {activeElements.map((el) => {
        const tpl = CLIENT_MOTION_TEMPLATES[el.style.templateId] ?? CLIENT_MOTION_TEMPLATES.modern;
        const elapsed = Math.max(0, relPlayheadSec - el.startSec);
        const remaining = Math.max(0, el.endSec - relPlayheadSec);
        const dur = Math.max(0.4, el.endSec - el.startSec);
        const animCss = computeEntryStyle(
          el.animation.entry,
          elapsed,
          remaining,
          el.animation.entryMs,
          el.animation.exitMs,
          el.animation.intensity
        );
        const isSelected = canSelect && selectedElementId === el.id;
        const fontScale = aspectRatio === '9:16' ? 0.44 : 0.42;
        const pxFontSize = Math.max(11, Math.round(el.style.fontSize * fontScale * el.position.scale));
        const bgHexAlpha = Math.round(el.style.bgOpacity * 255)
          .toString(16)
          .padStart(2, '0');
        const bgColorWithAlpha = `${el.style.bgColor}${bgHexAlpha}`;

        const countProgress = Math.min(1, elapsed / Math.min(dur * 0.65, 1.3));
        const displayText =
          el.category === 'dynamic_number'
            ? formatPreviewNumber(el, countProgress)
            : getRevealText(el, elapsed);

        return (
          <div
            key={el.id}
            data-stage-align-id={`motion:${el.id}`}
            style={{
              left: `${el.position.x * 100}%`,
              top: `${el.position.y * 100}%`,
              width: el.category === 'animated_icon' ? 'auto' : `${el.position.widthPct}%`,
              transform: 'translate(-50%, -50%)',
              zIndex: 20 + el.layer,
            }}
            onClick={(e) => {
              if (canSelect) {
                e.stopPropagation();
                onSelectElement?.(el.id);
              }
            }}
            onPointerDown={(e) => handlePointerDown(e, el, 'move')}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className={`absolute ${
              interactive
                ? 'pointer-events-auto cursor-move'
                : canSelect
                  ? 'pointer-events-auto cursor-pointer'
                  : 'pointer-events-none'
            } ${isSelected ? 'ring-2 ring-white ring-offset-1 ring-offset-black/40' : ''}`}
          >
            <div style={animCss}>
              {el.category === 'animated_icon' ? (
                <div
                  className="flex flex-col items-center gap-1 px-2.5 py-2 shadow-lg"
                  style={{
                    backgroundColor: bgColorWithAlpha,
                    border: `1.5px solid ${el.style.accentColor}`,
                    borderRadius: `${el.style.borderRadius}px`,
                    transform: `scale(${el.position.scale})`,
                  }}
                >
                  <AnimatedMotionIcon
                    iconId={el.content.iconId || 'ai'}
                    color={el.style.accentColor}
                    size={26}
                  />
                  {el.content.text && (
                    <span
                      className="font-bold tracking-wide leading-none"
                      style={{
                        color: el.style.primaryColor,
                        fontSize: `${Math.max(9, Math.round(pxFontSize * 0.68))}px`,
                      }}
                    >
                      {el.content.text}
                    </span>
                  )}
                </div>
              ) : el.category === 'highlight' ? (
                <div className="relative flex flex-col items-center justify-center px-3 py-1.5 text-center">
                  <div
                    className="px-3 py-1 font-extrabold tracking-wide leading-tight shadow"
                    style={{
                      color: el.style.primaryColor,
                      backgroundColor:
                        el.content.highlightShape === 'underline' ||
                        el.content.highlightShape === 'line'
                          ? 'transparent'
                          : `${el.style.accentColor}30`,
                      border:
                        el.content.highlightShape === 'circle' ||
                        el.content.highlightShape === 'frame' ||
                        el.content.highlightShape === 'rectangle'
                          ? `2px solid ${el.style.accentColor}`
                          : undefined,
                      borderBottom:
                        el.content.highlightShape === 'underline' ||
                        el.content.highlightShape === 'line'
                          ? `3px solid ${el.style.accentColor}`
                          : undefined,
                      borderRadius:
                        el.content.highlightShape === 'circle'
                          ? '999px'
                          : `${el.style.borderRadius}px`,
                      fontSize: `${pxFontSize}px`,
                    }}
                  >
                    {el.content.text}
                  </div>
                  {(el.content.highlightShape === 'arrow' ||
                    el.content.highlightShape === 'pointer') && (
                    <svg width="48" height="14" viewBox="0 0 48 14" className="mt-1">
                      <path
                        d="M2 7h38M34 2l6 5-6 5"
                        stroke={el.style.accentColor}
                        strokeWidth="2.5"
                        fill="none"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  )}
                </div>
              ) : el.category === 'infographic' ? (
                <div
                  className="px-3 py-2.5 shadow-xl space-y-1.5"
                  style={{
                    backgroundColor: bgColorWithAlpha,
                    border: `1.5px solid ${el.style.accentColor}`,
                    borderRadius: `${el.style.borderRadius}px`,
                    backdropFilter: tpl.cardVariant === 'glass' ? 'blur(6px)' : undefined,
                  }}
                >
                  <div
                    className="text-center font-extrabold tracking-wider"
                    style={{
                      color: el.style.accentColor,
                      fontSize: `${Math.max(10, Math.round(pxFontSize * 0.78))}px`,
                    }}
                  >
                    {el.content.text}
                  </div>

                  {el.content.infographicType === 'comparison' &&
                  el.content.comparisonLeft &&
                  el.content.comparisonRight ? (
                    <div className="grid grid-cols-2 gap-2 border-t border-white/15 pt-1.5 text-center">
                      <div>
                        <div className="text-[9px] text-zinc-400">
                          {el.content.comparisonLeft.label}
                        </div>
                        <div
                          className="text-xs font-bold tabular-nums"
                          style={{ color: el.style.primaryColor }}
                        >
                          {el.content.comparisonLeft.value}
                        </div>
                      </div>
                      <div className="border-l border-white/15 pl-2">
                        <div className="text-[9px] text-zinc-400">
                          {el.content.comparisonRight.label}
                        </div>
                        <div
                          className="text-xs font-bold tabular-nums"
                          style={{ color: el.style.accentColor }}
                        >
                          {el.content.comparisonRight.value}
                        </div>
                      </div>
                    </div>
                  ) : el.content.infographicType === 'bar_chart' && el.content.bars?.length ? (
                    <div className="space-y-1 pt-0.5">
                      {el.content.bars.slice(0, 4).map((bar, idx) => (
                        <div key={idx} className="flex items-center gap-2 text-[10px]">
                          <span
                            className="w-14 truncate"
                            style={{ color: el.style.primaryColor }}
                          >
                            {bar.label}
                          </span>
                          <div className="h-2 flex-1 overflow-hidden rounded-sm bg-white/15">
                            <div
                              className="h-full transition-all duration-300"
                              style={{
                                width: `${Math.max(8, Math.min(100, bar.value))}%`,
                                backgroundColor: el.style.accentColor,
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (el.content.infographicType === 'percentage_chart' ||
                      el.content.infographicType === 'progress_bar') &&
                    typeof el.content.progressPct === 'number' ? (
                    <div className="space-y-1">
                      {el.content.secondaryText && (
                        <div
                          className="truncate text-center text-[10px]"
                          style={{ color: el.style.primaryColor }}
                        >
                          {el.content.secondaryText}
                        </div>
                      )}
                      <div className="h-2 w-full overflow-hidden rounded-sm bg-white/15">
                        <div
                          className="h-full"
                          style={{
                            width: `${Math.max(5, Math.min(100, el.content.progressPct * countProgress))}%`,
                            backgroundColor: el.style.accentColor,
                          }}
                        />
                      </div>
                    </div>
                  ) : el.content.listItems?.length ? (
                    <div className="space-y-0.5 text-[10px]" style={{ color: el.style.primaryColor }}>
                      {el.content.listItems.slice(0, 4).map((it, idx) => (
                        <div key={idx} className="truncate">
                          {it.label}
                          {it.value ? ` — ${it.value}` : ''}
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : (
                /* Animated Text or Dynamic Number Card */
                <div
                  className="px-3 py-2 text-center shadow-lg"
                  style={{
                    backgroundColor: bgColorWithAlpha,
                    border:
                      tpl.cardVariant === 'underline'
                        ? 'none'
                        : `1.5px solid ${el.style.accentColor}`,
                    borderBottom:
                      tpl.cardVariant === 'underline'
                        ? `2.5px solid ${el.style.accentColor}`
                        : undefined,
                    borderRadius: `${el.style.borderRadius}px`,
                    backdropFilter: tpl.cardVariant === 'glass' ? 'blur(6px)' : undefined,
                  }}
                >
                  <div
                    className="font-extrabold leading-tight tracking-tight tabular-nums"
                    style={{
                      color:
                        el.category === 'dynamic_number'
                          ? el.style.accentColor
                          : el.style.primaryColor,
                      fontSize: `${pxFontSize}px`,
                    }}
                  >
                    {displayText}
                  </div>
                  {el.content.secondaryText && (
                    <div
                      className="mt-0.5 truncate font-medium leading-tight opacity-90"
                      style={{
                        color: el.style.primaryColor,
                        fontSize: `${Math.max(9, Math.round(pxFontSize * 0.56))}px`,
                      }}
                    >
                      {el.content.secondaryText}
                    </div>
                  )}
                  {el.category === 'dynamic_number' &&
                    typeof el.content.progressPct === 'number' && (
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-sm bg-white/15">
                        <div
                          className="h-full"
                          style={{
                            width: `${Math.max(5, Math.min(100, el.content.progressPct * countProgress))}%`,
                            backgroundColor: el.style.accentColor,
                          }}
                        />
                      </div>
                    )}
                </div>
              )}
            </div>

            {isSelected && onDeleteElement && (
              <button
                type="button"
                title="Remover elemento (Delete)"
                aria-label="Remover elemento"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteElement(el.id);
                }}
                className="absolute -top-3 -right-3 z-30 flex h-6 w-6 items-center justify-center rounded-full border border-white/20 bg-[#141418] text-zinc-300 shadow-lg hover:bg-red-500 hover:text-white transition-colors cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            )}

            {isSelected && interactive && (
              <button
                type="button"
                title="Arraste para redimensionar"
                onPointerDown={(e) => handlePointerDown(e, el, 'scale')}
                className="absolute -bottom-1.5 -right-1.5 h-3.5 w-3.5 rounded-sm border border-white bg-indigo-500 cursor-nwse-resize"
              />
            )}
          </div>
        );
      })}
    </div>
  );
};
