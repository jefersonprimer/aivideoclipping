import React, { useRef, useState } from 'react';
import { Maximize2, Minimize2, Move, RotateCcw, Trash2 } from 'lucide-react';
import type { BorderImageTransform } from '../../types/studio';
import { sanitizeClientBorderImageTransform } from './pipOverlayUtils';

export interface StageBorderOverlayProps {
  imageUrl: string;
  label: string;
  accent?: 'amber' | 'cyan';
  containerRef: React.RefObject<HTMLDivElement | null>;
  hostBox: {
    leftPct: number;
    topPct: number;
    widthPct: number;
    heightPct: number;
  };
  zIndex: number;
  baseOpacity?: number;
  transform?: Partial<BorderImageTransform> | null;
  selected: boolean;
  onSelect: () => void;
  onDoneSelecting: () => void;
  onBeginMutation?: () => void;
  onChange: (next: BorderImageTransform) => void;
  onRemove: () => void;
}

type ResizeHandle = 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'w' | 'e';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function StageBorderOverlay({
  imageUrl,
  label,
  accent = 'amber',
  containerRef,
  hostBox,
  zIndex,
  baseOpacity = 1,
  transform,
  selected,
  onSelect,
  onDoneSelecting,
  onBeginMutation,
  onChange,
  onRemove,
}: StageBorderOverlayProps) {
  const tx = sanitizeClientBorderImageTransform(transform);
  const [snapGuides, setSnapGuides] = useState<{ x: boolean; y: boolean }>({
    x: false,
    y: false,
  });
  const didPushUndoRef = useRef(false);

  const leftPct = hostBox.leftPct + tx.x * hostBox.widthPct;
  const topPct = hostBox.topPct + tx.y * hostBox.heightPct;
  const widthPct = tx.width * hostBox.widthPct;
  const heightPct = tx.height * hostBox.heightPct;
  const effectiveOpacity = clamp(baseOpacity * (tx.opacity ?? 1), 0.05, 1);

  const ringClass =
    accent === 'cyan'
      ? 'ring-2 ring-cyan-400 shadow-[0_0_0_1px_rgba(6,182,212,0.4)]'
      : 'ring-2 ring-amber-400 shadow-[0_0_0_1px_rgba(251,191,36,0.4)]';
  const handleBgClass = accent === 'cyan' ? 'bg-cyan-500' : 'bg-amber-500';
  const badgeTextClass = accent === 'cyan' ? 'text-cyan-300' : 'text-amber-300';

  const startDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    onSelect();
    const parentEl = containerRef.current;
    if (!parentEl) return;
    const rect = parentEl.getBoundingClientRect();
    const hostWNorm = Math.max(0.02, hostBox.widthPct / 100);
    const hostHNorm = Math.max(0.02, hostBox.heightPct / 100);
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const initialX = tx.x;
    const initialY = tx.y;
    const curW = tx.width;
    const curH = tx.height;
    const curOpacity = tx.opacity ?? 1;
    const targetEl = e.currentTarget;
    targetEl.setPointerCapture?.(e.pointerId);
    didPushUndoRef.current = false;

    const onMove = (moveEvt: PointerEvent) => {
      const dxPx = moveEvt.clientX - startClientX;
      const dyPx = moveEvt.clientY - startClientY;
      if (!didPushUndoRef.current && (Math.abs(dxPx) > 1 || Math.abs(dyPx) > 1)) {
        onBeginMutation?.();
        didPushUndoRef.current = true;
      }
      const dxBox = dxPx / Math.max(1, rect.width) / hostWNorm;
      const dyBox = dyPx / Math.max(1, rect.height) / hostHNorm;
      let nextX = clamp(initialX + dxBox, -0.6, 0.8);
      let nextY = clamp(initialY + dyBox, -0.6, 0.8);

      let snappedX = false;
      let snappedY = false;
      if (!moveEvt.altKey) {
        const centerX = (1 - curW) / 2;
        const centerY = (1 - curH) / 2;
        const xCandidates = [0, centerX, 1 - curW];
        for (const cand of xCandidates) {
          if (Math.abs(nextX - cand) < 0.018) {
            nextX = cand;
            snappedX = true;
            break;
          }
        }
        const yCandidates = [0, centerY, 1 - curH];
        for (const cand of yCandidates) {
          if (Math.abs(nextY - cand) < 0.018) {
            nextY = cand;
            snappedY = true;
            break;
          }
        }
      }
      setSnapGuides({ x: snappedX, y: snappedY });
      onChange(
        sanitizeClientBorderImageTransform({
          x: nextX,
          y: nextY,
          width: curW,
          height: curH,
          opacity: curOpacity,
        })
      );
    };

    const onUp = (upEvt: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setSnapGuides({ x: false, y: false });
      try {
        if (targetEl.hasPointerCapture(upEvt.pointerId)) {
          targetEl.releasePointerCapture(upEvt.pointerId);
        }
      } catch {
        // ignore
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const startHandleResize = (
    handle: ResizeHandle,
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    e.stopPropagation();
    onSelect();
    const parentEl = containerRef.current;
    if (!parentEl) return;
    const rect = parentEl.getBoundingClientRect();
    const hostWNorm = Math.max(0.02, hostBox.widthPct / 100);
    const hostHNorm = Math.max(0.02, hostBox.heightPct / 100);
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const initX = tx.x;
    const initY = tx.y;
    const initW = tx.width;
    const initH = tx.height;
    const initRight = initX + initW;
    const initBottom = initY + initH;
    const curOpacity = tx.opacity ?? 1;
    const isCorner =
      handle === 'nw' || handle === 'ne' || handle === 'sw' || handle === 'se';
    const aspectRatioWH = initW / Math.max(0.05, initH);

    const handleEl = e.currentTarget;
    handleEl.setPointerCapture?.(e.pointerId);
    didPushUndoRef.current = false;

    const onMove = (moveEvt: PointerEvent) => {
      const dxPx = moveEvt.clientX - startClientX;
      const dyPx = moveEvt.clientY - startClientY;
      if (!didPushUndoRef.current && (Math.abs(dxPx) > 1 || Math.abs(dyPx) > 1)) {
        onBeginMutation?.();
        didPushUndoRef.current = true;
      }
      const dxBox = dxPx / Math.max(1, rect.width) / hostWNorm;
      const dyBox = dyPx / Math.max(1, rect.height) / hostHNorm;

      let nextX = initX;
      let nextY = initY;
      let nextW = initW;
      let nextH = initH;

      if (isCorner && !moveEvt.shiftKey) {
        const dwFromX = handle === 'ne' || handle === 'se' ? dxBox : -dxBox;
        const dhFromY = handle === 'sw' || handle === 'se' ? dyBox : -dyBox;
        const deltaW =
          Math.abs(dxBox) >= Math.abs(dyBox)
            ? dwFromX
            : dhFromY * aspectRatioWH;
        nextW = clamp(initW + deltaW, 0.2, 2.0);
        nextH = clamp(nextW / Math.max(0.05, aspectRatioWH), 0.2, 2.0);
        if (nextH === 2.0 || nextH === 0.2) {
          nextW = clamp(nextH * aspectRatioWH, 0.2, 2.0);
        }
        nextX = handle === 'nw' || handle === 'sw' ? initRight - nextW : initX;
        nextY = handle === 'nw' || handle === 'ne' ? initBottom - nextH : initY;
      } else {
        if (handle.includes('e')) {
          nextW = clamp(initW + dxBox, 0.2, 2.0);
        }
        if (handle.includes('w')) {
          nextW = clamp(initW - dxBox, 0.2, 2.0);
          nextX = initRight - nextW;
        }
        if (handle.includes('s')) {
          nextH = clamp(initH + dyBox, 0.2, 2.0);
        }
        if (handle.includes('n')) {
          nextH = clamp(initH - dyBox, 0.2, 2.0);
          nextY = initBottom - nextH;
        }
      }

      nextX = clamp(nextX, -0.6, 0.8);
      nextY = clamp(nextY, -0.6, 0.8);

      onChange(
        sanitizeClientBorderImageTransform({
          x: nextX,
          y: nextY,
          width: nextW,
          height: nextH,
          opacity: curOpacity,
        })
      );
    };

    const onUp = (upEvt: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      try {
        if (handleEl.hasPointerCapture(upEvt.pointerId)) {
          handleEl.releasePointerCapture(upEvt.pointerId);
        }
      } catch {
        // ignore
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const nudgeScale = (delta: number) => {
    onBeginMutation?.();
    const nextW = clamp(tx.width + delta, 0.2, 2.0);
    const nextH = clamp(tx.height + delta, 0.2, 2.0);
    const cx = tx.x + tx.width / 2;
    const cy = tx.y + tx.height / 2;
    onChange(
      sanitizeClientBorderImageTransform({
        x: cx - nextW / 2,
        y: cy - nextH / 2,
        width: nextW,
        height: nextH,
        opacity: tx.opacity ?? 1,
      })
    );
  };

  return (
    <>
      <div
        onClick={(e) => {
          if (!selected) return;
          e.stopPropagation();
        }}
        onPointerDown={selected ? startDragMove : undefined}
        style={{
          left: `${leftPct}%`,
          top: `${topPct}%`,
          width: `${widthPct}%`,
          height: `${heightPct}%`,
          zIndex: selected ? 28 : zIndex,
        }}
        className={`absolute select-none ${
          selected
            ? `pointer-events-auto cursor-grab active:cursor-grabbing ${ringClass}`
            : 'pointer-events-none'
        }`}
      >
        <img
          src={imageUrl}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          draggable={false}
          style={{ opacity: effectiveOpacity }}
          className="pointer-events-none h-full w-full object-fill"
        />

        {/* Snap guides centered on host box */}
        {selected && snapGuides.x && (
          <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-emerald-400/90" />
        )}
        {selected && snapGuides.y && (
          <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-emerald-400/90" />
        )}

        {/* When unselected, thin edge hit-strips let users grab the frame without blocking center video clicks */}
        {!selected && (
          <>
            <div
              title={`Arrastar ou ajustar ${label}`}
              onPointerDown={startDragMove}
              onClick={(e) => {
                e.stopPropagation();
                onSelect();
              }}
              className="pointer-events-auto absolute inset-x-0 top-0 h-2.5 cursor-grab"
            />
            <div
              title={`Arrastar ou ajustar ${label}`}
              onPointerDown={startDragMove}
              onClick={(e) => {
                e.stopPropagation();
                onSelect();
              }}
              className="pointer-events-auto absolute inset-x-0 bottom-0 h-2.5 cursor-grab"
            />
            <div
              title={`Arrastar ou ajustar ${label}`}
              onPointerDown={startDragMove}
              onClick={(e) => {
                e.stopPropagation();
                onSelect();
              }}
              className="pointer-events-auto absolute inset-y-0 left-0 w-2.5 cursor-grab"
            />
            <div
              title={`Arrastar ou ajustar ${label}`}
              onPointerDown={startDragMove}
              onClick={(e) => {
                e.stopPropagation();
                onSelect();
              }}
              className="pointer-events-auto absolute inset-y-0 right-0 w-2.5 cursor-grab"
            />
          </>
        )}

        {/* Interactive 8 handles (4 proportional corners + 4 independent edge stretch bars) */}
        {selected && (
          <>
            {(
              [
                { key: 'nw' as const, pos: '-top-1.5 -left-1.5 cursor-nwse-resize' },
                { key: 'ne' as const, pos: '-top-1.5 -right-1.5 cursor-nesw-resize' },
                { key: 'sw' as const, pos: '-bottom-1.5 -left-1.5 cursor-nesw-resize' },
                { key: 'se' as const, pos: '-bottom-1.5 -right-1.5 cursor-nwse-resize' },
              ] as const
            ).map((h) => (
              <div
                key={h.key}
                onPointerDown={(e) => startHandleResize(h.key, e)}
                onClick={(e) => e.stopPropagation()}
                title="Arraste para redimensionar (Shift = livre)"
                className={`absolute ${h.pos} z-30 h-3 w-3 rounded-full border-2 border-white ${handleBgClass} shadow-md transition-transform hover:scale-125`}
              />
            ))}

            {/* Top / Bottom independent edge handles */}
            <div
              onPointerDown={(e) => startHandleResize('n', e)}
              onClick={(e) => e.stopPropagation()}
              title="Ajustar altura pela borda superior"
              className={`absolute -top-1 left-1/2 z-30 h-2 w-6 -translate-x-1/2 rounded-full border border-white ${handleBgClass} cursor-ns-resize shadow`}
            />
            <div
              onPointerDown={(e) => startHandleResize('s', e)}
              onClick={(e) => e.stopPropagation()}
              title="Ajustar altura pela borda inferior"
              className={`absolute -bottom-1 left-1/2 z-30 h-2 w-6 -translate-x-1/2 rounded-full border border-white ${handleBgClass} cursor-ns-resize shadow`}
            />
            {/* Left / Right independent edge handles */}
            <div
              onPointerDown={(e) => startHandleResize('w', e)}
              onClick={(e) => e.stopPropagation()}
              title="Ajustar largura pela borda esquerda"
              className={`absolute top-1/2 -left-1 z-30 h-6 w-2 -translate-y-1/2 rounded-full border border-white ${handleBgClass} cursor-ew-resize shadow`}
            />
            <div
              onPointerDown={(e) => startHandleResize('e', e)}
              onClick={(e) => e.stopPropagation()}
              title="Ajustar largura pela borda direita"
              className={`absolute top-1/2 -right-1 z-30 h-6 w-2 -translate-y-1/2 rounded-full border border-white ${handleBgClass} cursor-ew-resize shadow`}
            />
          </>
        )}
      </div>

      {/* Floating Border Control Bar */}
      {selected && (
        <div
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute bottom-3 left-1/2 z-30 flex max-w-[95%] -translate-x-1/2 items-center gap-1 rounded-lg border border-white/15 bg-[#18181D]/95 px-2.5 py-1.5 shadow-2xl backdrop-blur-md"
        >
          <Move className={`h-3 w-3 shrink-0 ${badgeTextClass}`} />
          <span
            className={`text-[10px] font-semibold uppercase tracking-wide whitespace-nowrap ${badgeTextClass}`}
          >
            {label}
          </span>
          <span className="font-mono text-[10px] text-zinc-400 tabular-nums whitespace-nowrap">
            {Math.round(tx.width * 100)}×{Math.round(tx.height * 100)}%
          </span>
          <div className="h-3.5 w-px bg-white/15 mx-0.5" />
          <button
            type="button"
            onClick={() => nudgeScale(-0.02)}
            title="Encolher borda (-2%)"
            className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-medium text-zinc-200 hover:bg-white/10 cursor-pointer whitespace-nowrap"
          >
            <Minimize2 className="h-3 w-3" />
            <span>-2%</span>
          </button>
          <button
            type="button"
            onClick={() => nudgeScale(0.02)}
            title="Expandir borda (+2%)"
            className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-medium text-zinc-200 hover:bg-white/10 cursor-pointer whitespace-nowrap"
          >
            <Maximize2 className="h-3 w-3" />
            <span>+2%</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onBeginMutation?.();
              onChange(
                sanitizeClientBorderImageTransform({
                  x: (1 - tx.width) / 2,
                  y: (1 - tx.height) / 2,
                  width: tx.width,
                  height: tx.height,
                  opacity: tx.opacity ?? 1,
                })
              );
            }}
            title="Centralizar moldura no vídeo"
            className="rounded px-1.5 py-0.5 text-[11px] font-medium text-zinc-200 hover:bg-white/10 cursor-pointer whitespace-nowrap"
          >
            Centralizar
          </button>
          <button
            type="button"
            onClick={() => {
              onBeginMutation?.();
              onChange({ x: 0, y: 0, width: 1, height: 1, opacity: 1 });
            }}
            title="Restaurar 100% encaixado no vídeo"
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-zinc-200 hover:bg-white/10 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="h-3 w-3" />
            <span>100%</span>
          </button>
          <button
            type="button"
            onClick={onDoneSelecting}
            className="rounded bg-white px-2 py-0.5 text-[11px] font-semibold text-zinc-950 hover:bg-zinc-200 cursor-pointer whitespace-nowrap"
          >
            OK
          </button>
          <button
            type="button"
            onClick={() => {
              onBeginMutation?.();
              onRemove();
            }}
            title="Remover moldura PNG"
            className="rounded p-1 text-red-400 hover:bg-red-500/15 cursor-pointer"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      )}
    </>
  );
}
