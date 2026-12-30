import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Crop, Pause, Play, RotateCcw, X } from 'lucide-react';
import type {
  AspectRatio,
  MediaCropAspectPreset,
  MediaCropRect,
  TimelineMediaOverlayFit,
} from '../../types/studio';
import { getCanvasAspectNumeric } from './pipOverlayUtils';
import { isFullFrameCrop, sanitizeClientMediaCropRect } from './timelineMediaUtils';

type DragHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'w' | 'e';

interface CropStageOverlayProps {
  title: string;
  srcUrl: string;
  kind: 'video' | 'image';
  srcWidth?: number;
  srcHeight?: number;
  initialCrop?: MediaCropRect | null;
  canvasAspectRatio: AspectRatio;
  allowFitModeToggle?: boolean;
  defaultFitMode?: TimelineMediaOverlayFit;
  initialTimeSec?: number;
  clipStartTime?: number;
  clipEndTime?: number;
  onApply: (crop: MediaCropRect | null) => void;
  onCancel: () => void;
}

interface DraftRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const MIN_SIZE = 0.06;

const PRESET_OPTIONS: Array<{ id: MediaCropAspectPreset; label: string }> = [
  { id: 'free', label: 'Livre' },
  { id: 'original', label: 'Orig.' },
  { id: '9:16', label: '9:16' },
  { id: '16:9', label: '16:9' },
  { id: '1:1', label: '1:1' },
  { id: '4:5', label: '4:5' },
];

function clampNum(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function getPresetPixelAspect(
  preset: MediaCropAspectPreset,
  srcAspect: number
): number | null {
  switch (preset) {
    case 'free':
      return null;
    case 'original':
      return srcAspect;
    case '9:16':
      return 9 / 16;
    case '16:9':
      return 16 / 9;
    case '1:1':
      return 1;
    case '4:5':
      return 4 / 5;
  }
}

function fitAspectRectAroundCenter(
  current: DraftRect,
  normRatio: number
): DraftRect {
  const cx = current.x + current.width / 2;
  const cy = current.y + current.height / 2;

  let w = current.width;
  let h = w / normRatio;
  if (h > 1) {
    h = 1;
    w = h * normRatio;
  }
  if (w > 1) {
    w = 1;
    h = w / normRatio;
  }
  if (w < MIN_SIZE) {
    w = MIN_SIZE;
    h = w / normRatio;
  }
  if (h < MIN_SIZE) {
    h = MIN_SIZE;
    w = h * normRatio;
  }
  if (w > 1) {
    w = 1;
    h = w / normRatio;
  }
  if (h > 1) {
    h = 1;
    w = h * normRatio;
  }

  const x = clampNum(cx - w / 2, 0, Math.max(0, 1 - w));
  const y = clampNum(cy - h / 2, 0, Math.max(0, 1 - h));
  return { x, y, width: w, height: h };
}

export function CropStageOverlay({
  title,
  srcUrl,
  kind,
  srcWidth,
  srcHeight,
  initialCrop,
  canvasAspectRatio,
  allowFitModeToggle = true,
  defaultFitMode = 'contain',
  initialTimeSec = 0,
  clipStartTime = 0,
  clipEndTime,
  onApply,
  onCancel,
}: CropStageOverlayProps) {
  const [naturalDims, setNaturalDims] = useState<{ w: number; h: number }>({
    w: srcWidth && srcWidth > 0 ? srcWidth : 1920,
    h: srcHeight && srcHeight > 0 ? srcHeight : 1080,
  });
  const [preset, setPreset] = useState<MediaCropAspectPreset>(
    initialCrop?.aspectPreset ?? 'free'
  );
  const [fitMode, setFitMode] = useState<TimelineMediaOverlayFit>(
    initialCrop?.fitMode ?? defaultFitMode
  );
  const [rect, setRect] = useState<DraftRect>(() =>
    initialCrop
      ? {
          x: clampNum(initialCrop.x, 0, 0.94),
          y: clampNum(initialCrop.y, 0, 0.94),
          width: clampNum(initialCrop.width, MIN_SIZE, 1),
          height: clampNum(initialCrop.height, MIN_SIZE, 1),
        }
      : { x: 0.1, y: 0.1, width: 0.8, height: 0.8 }
  );
  const [draggingHandle, setDraggingHandle] = useState<DragHandle | null>(null);
  const [playing, setPlaying] = useState(false);

  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const srcAspect = useMemo(
    () => Math.max(0.15, naturalDims.w / Math.max(1, naturalDims.h)),
    [naturalDims]
  );

  const pixelReadout = useMemo(() => {
    const pxW = Math.max(2, Math.round(naturalDims.w * rect.width));
    const pxH = Math.max(2, Math.round(naturalDims.h * rect.height));
    return `${pxW} × ${pxH}`;
  }, [naturalDims, rect.width, rect.height]);

  const handleSelectPreset = (nextPreset: MediaCropAspectPreset) => {
    setPreset(nextPreset);
    const targetPixelRatio = getPresetPixelAspect(nextPreset, srcAspect);
    if (!targetPixelRatio) return;
    const normRatio = targetPixelRatio / srcAspect;
    setRect((prev) => fitAspectRectAroundCenter(prev, normRatio));

    if (nextPreset === canvasAspectRatio) {
      setFitMode('cover');
    } else if (nextPreset === 'free') {
      setFitMode('contain');
    }
  };

  const handleReset = () => {
    setPreset('free');
    setFitMode(defaultFitMode);
    setRect({ x: 0, y: 0, width: 1, height: 1 });
  };

  const commitApply = useCallback(() => {
    if (isFullFrameCrop(rect)) {
      onApply(null);
      return;
    }
    const clean = sanitizeClientMediaCropRect({
      ...rect,
      aspectPreset: preset,
      fitMode,
    });
    onApply(clean ?? null);
  }, [rect, preset, fitMode, onApply]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        commitApply();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commitApply, onCancel]);

  const startDrag = (handle: DragHandle, e: React.PointerEvent<HTMLElement>) => {
    e.stopPropagation();
    e.preventDefault();
    const surfaceEl = surfaceRef.current;
    if (!surfaceEl) return;
    const targetEl = e.currentTarget;
    targetEl.setPointerCapture?.(e.pointerId);

    const bounds = surfaceEl.getBoundingClientRect();
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const orig = { ...rect };
    const targetPixelRatio = getPresetPixelAspect(preset, srcAspect);
    const lockedNormRatio = targetPixelRatio ? targetPixelRatio / srcAspect : null;

    setDraggingHandle(handle);

    const onMove = (mv: PointerEvent) => {
      const dx = (mv.clientX - startClientX) / Math.max(1, bounds.width);
      const dy = (mv.clientY - startClientY) / Math.max(1, bounds.height);

      if (handle === 'move') {
        const nextX = clampNum(orig.x + dx, 0, Math.max(0, 1 - orig.width));
        const nextY = clampNum(orig.y + dy, 0, Math.max(0, 1 - orig.height));
        setRect({ ...orig, x: nextX, y: nextY });
        return;
      }

      if (!lockedNormRatio) {
        let left = orig.x;
        let top = orig.y;
        let right = orig.x + orig.width;
        let bottom = orig.y + orig.height;

        if (handle.includes('w')) {
          left = clampNum(orig.x + dx, 0, right - MIN_SIZE);
        }
        if (handle.includes('e')) {
          right = clampNum(orig.x + orig.width + dx, left + MIN_SIZE, 1);
        }
        if (handle.includes('n')) {
          top = clampNum(orig.y + dy, 0, bottom - MIN_SIZE);
        }
        if (handle.includes('s')) {
          bottom = clampNum(orig.y + orig.height + dy, top + MIN_SIZE, 1);
        }

        setRect({
          x: left,
          y: top,
          width: Math.max(MIN_SIZE, right - left),
          height: Math.max(MIN_SIZE, bottom - top),
        });
        return;
      }

      // Aspect-locked resize
      let anchorX = orig.x;
      let anchorY = orig.y;
      let nextW = orig.width;
      let nextH = orig.height;

      if (handle === 'e' || handle === 'w') {
        const rawW = handle === 'e' ? orig.width + dx : orig.width - dx;
        const maxW = handle === 'e' ? 1 - orig.x : orig.x + orig.width;
        const maxHFromBounds = Math.min(
          1,
          orig.y + orig.height > 0.5 ? orig.y + orig.height : 1 - orig.y
        );
        const maxWByH = maxHFromBounds * lockedNormRatio;
        nextW = clampNum(rawW, MIN_SIZE, Math.min(maxW, maxWByH));
        nextH = nextW / lockedNormRatio;
        anchorX = handle === 'e' ? orig.x : orig.x + orig.width - nextW;
        anchorY = clampNum(
          orig.y + (orig.height - nextH) / 2,
          0,
          Math.max(0, 1 - nextH)
        );
      } else if (handle === 'n' || handle === 's') {
        const rawH = handle === 's' ? orig.height + dy : orig.height - dy;
        const maxH = handle === 's' ? 1 - orig.y : orig.y + orig.height;
        const maxWByBounds = 1;
        const maxHByW = maxWByBounds / lockedNormRatio;
        nextH = clampNum(rawH, MIN_SIZE, Math.min(maxH, maxHByW));
        nextW = nextH * lockedNormRatio;
        anchorY = handle === 's' ? orig.y : orig.y + orig.height - nextH;
        anchorX = clampNum(
          orig.x + (orig.width - nextW) / 2,
          0,
          Math.max(0, 1 - nextW)
        );
      } else {
        // Corner handles (nw, ne, sw, se)
        const fixedRight = handle.includes('w') ? orig.x + orig.width : null;
        const fixedLeft = handle.includes('e') ? orig.x : null;
        const fixedBottom = handle.includes('n') ? orig.y + orig.height : null;
        const fixedTop = handle.includes('s') ? orig.y : null;

        const maxW = fixedLeft !== null ? 1 - fixedLeft : fixedRight ?? 1;
        const maxH = fixedTop !== null ? 1 - fixedTop : fixedBottom ?? 1;

        const candW =
          fixedLeft !== null ? orig.width + dx : orig.width - dx;
        const candH =
          fixedTop !== null ? orig.height + dy : orig.height - dy;

        const useWidthDriver =
          Math.abs(candW - orig.width) >= Math.abs(candH * lockedNormRatio - orig.width);

        if (useWidthDriver) {
          nextW = clampNum(candW, MIN_SIZE, Math.min(maxW, maxH * lockedNormRatio));
          nextH = nextW / lockedNormRatio;
        } else {
          nextH = clampNum(candH, MIN_SIZE, Math.min(maxH, maxW / lockedNormRatio));
          nextW = nextH * lockedNormRatio;
        }

        if (nextW < MIN_SIZE) {
          nextW = MIN_SIZE;
          nextH = nextW / lockedNormRatio;
        }
        if (nextH < MIN_SIZE) {
          nextH = MIN_SIZE;
          nextW = nextH * lockedNormRatio;
        }

        anchorX = fixedLeft !== null ? fixedLeft : Math.max(0, (fixedRight ?? 1) - nextW);
        anchorY = fixedTop !== null ? fixedTop : Math.max(0, (fixedBottom ?? 1) - nextH);
      }

      setRect({
        x: clampNum(anchorX, 0, Math.max(0, 1 - nextW)),
        y: clampNum(anchorY, 0, Math.max(0, 1 - nextH)),
        width: clampNum(nextW, MIN_SIZE, 1),
        height: clampNum(nextH, MIN_SIZE, 1),
      });
    };

    const onUp = (upEvt: PointerEvent) => {
      setDraggingHandle(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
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

  const toggleVideoPlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      void v.play().catch(() => undefined);
    } else {
      v.pause();
    }
  };

  const canvasAspectNum = getCanvasAspectNumeric(canvasAspectRatio);
  const croppedAspect = Math.max(0.15, (srcAspect * rect.width) / Math.max(0.01, rect.height));
  const showsContainHint =
    allowFitModeToggle &&
    fitMode === 'contain' &&
    Math.abs(croppedAspect - canvasAspectNum) > 0.04;

  return (
    <div className="flex h-full w-full flex-col items-center justify-between gap-2.5 px-3 py-2 select-none">
      {/* Minimal Top Context Bar */}
      <div className="flex items-center justify-between gap-3 w-full max-w-2xl px-1">
        <div className="flex items-center gap-2 min-w-0">
          <Crop className="h-3.5 w-3.5 text-zinc-300 shrink-0" />
          <span className="truncate text-xs font-medium text-zinc-200">{title}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="rounded-md bg-[#16161A] border border-white/[0.08] px-2 py-0.5 font-mono text-[11px] text-zinc-300 tabular-nums">
            {pixelReadout}
          </span>
          {showsContainHint && (
            <span className="hidden sm:inline text-[10px] text-zinc-500">
              Ajustado ao quadro
            </span>
          )}
        </div>
      </div>

      {/* Center Un-cropped Media Canvas + Interactive Selection Frame */}
      <div className="flex flex-1 min-h-0 w-full items-center justify-center overflow-hidden">
        <div
          ref={surfaceRef}
          onDoubleClick={handleReset}
          className="relative inline-block max-h-full max-w-full overflow-hidden rounded-lg border border-white/[0.14] bg-black shadow-[0_20px_60px_rgba(0,0,0,0.85)]"
        >
          {kind === 'image' ? (
            <img
              src={srcUrl}
              alt={title}
              draggable={false}
              referrerPolicy="no-referrer"
              onLoad={(e) => {
                const nw = e.currentTarget.naturalWidth;
                const nh = e.currentTarget.naturalHeight;
                if (nw > 0 && nh > 0) setNaturalDims({ w: nw, h: nh });
              }}
              className="pointer-events-none block max-h-[min(400px,45vh)] max-w-full w-auto h-auto"
            />
          ) : (
            <video
              ref={videoRef}
              src={srcUrl}
              playsInline
              preload="metadata"
              muted
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                if (v.videoWidth > 0 && v.videoHeight > 0) {
                  setNaturalDims({ w: v.videoWidth, h: v.videoHeight });
                }
                const target = Math.max(
                  clipStartTime,
                  clipEndTime ? Math.min(clipEndTime, initialTimeSec) : initialTimeSec
                );
                if (Number.isFinite(target) && target > 0) {
                  v.currentTime = target;
                }
              }}
              onTimeUpdate={(e) => {
                if (clipEndTime && e.currentTarget.currentTime >= clipEndTime) {
                  e.currentTarget.currentTime = clipStartTime;
                }
              }}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              className="pointer-events-none block max-h-[min(400px,45vh)] max-w-full w-auto h-auto"
            />
          )}

          {/* Dimmed Outside Mask + Draggable Crop Box */}
          <div className="absolute inset-0">
            <div
              onPointerDown={(e) => startDrag('move', e)}
              style={{
                left: `${rect.x * 100}%`,
                top: `${rect.y * 100}%`,
                width: `${rect.width * 100}%`,
                height: `${rect.height * 100}%`,
                boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.72)',
              }}
              className="absolute cursor-move border-[1.5px] border-white touch-none"
            >
              {/* Rule-of-thirds gridlines */}
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-0 transition-opacity ${
                  draggingHandle ? 'opacity-90' : 'opacity-45'
                }`}
              >
                <div className="absolute inset-y-0 left-1/3 w-px bg-white/35" />
                <div className="absolute inset-y-0 left-2/3 w-px bg-white/35" />
                <div className="absolute inset-x-0 top-1/3 h-px bg-white/35" />
                <div className="absolute inset-x-0 top-2/3 h-px bg-white/35" />
              </div>

              {/* 4 Corner Handles */}
              {(
                [
                  { h: 'nw', cls: '-top-1.5 -left-1.5 cursor-nwse-resize' },
                  { h: 'ne', cls: '-top-1.5 -right-1.5 cursor-nesw-resize' },
                  { h: 'sw', cls: '-bottom-1.5 -left-1.5 cursor-nesw-resize' },
                  { h: 'se', cls: '-bottom-1.5 -right-1.5 cursor-nwse-resize' },
                ] as const
              ).map((item) => (
                <div
                  key={item.h}
                  onPointerDown={(e) => startDrag(item.h, e)}
                  className={`absolute ${item.cls} z-10 h-3 w-3 rounded-full border border-zinc-900 bg-white shadow-md touch-none`}
                />
              ))}

              {/* 4 Edge Pill Handles */}
              <div
                onPointerDown={(e) => startDrag('n', e)}
                className="absolute -top-1 left-1/2 -translate-x-1/2 z-10 h-1.5 w-6 cursor-ns-resize rounded-full bg-white shadow touch-none"
              />
              <div
                onPointerDown={(e) => startDrag('s', e)}
                className="absolute -bottom-1 left-1/2 -translate-x-1/2 z-10 h-1.5 w-6 cursor-ns-resize rounded-full bg-white shadow touch-none"
              />
              <div
                onPointerDown={(e) => startDrag('w', e)}
                className="absolute top-1/2 -left-1 -translate-y-1/2 z-10 h-6 w-1.5 cursor-ew-resize rounded-full bg-white shadow touch-none"
              />
              <div
                onPointerDown={(e) => startDrag('e', e)}
                className="absolute top-1/2 -right-1 -translate-y-1/2 z-10 h-6 w-1.5 cursor-ew-resize rounded-full bg-white shadow touch-none"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Clean Matte Crop Action Toolbar */}
      <div className="flex flex-wrap items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-[#141418]/95 px-2.5 py-1.5 shadow-2xl">
        {/* Aspect Ratio Presets */}
        <div className="flex items-center gap-0.5 rounded-lg bg-[#0B0B0D] p-0.5">
          {PRESET_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => handleSelectPreset(opt.id)}
              className={`rounded-md px-2 py-1 font-mono text-[10px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                preset === opt.id
                  ? 'bg-white text-zinc-950'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {/* Fit vs Fill toggle for output canvas */}
        {allowFitModeToggle && (
          <div className="flex items-center gap-0.5 rounded-lg bg-[#0B0B0D] p-0.5">
            {(['contain', 'cover'] as TimelineMediaOverlayFit[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setFitMode(mode)}
                title={
                  mode === 'contain'
                    ? 'Mantém toda a área selecionada visível'
                    : 'Preenche todo o quadro sem bordas'
                }
                className={`rounded-md px-2 py-1 text-[10px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  fitMode === mode
                    ? 'bg-zinc-800 text-white'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {mode === 'contain' ? 'Ajustar' : 'Preencher'}
              </button>
            ))}
          </div>
        )}

        {kind === 'video' && (
          <button
            type="button"
            onClick={toggleVideoPlay}
            title={playing ? 'Pausar prévia' : 'Reproduzir prévia'}
            aria-label={playing ? 'Pausar prévia' : 'Reproduzir prévia'}
            className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#0B0B0D] text-zinc-200 hover:bg-white/[0.08] cursor-pointer"
          >
            {playing ? (
              <Pause className="h-3.5 w-3.5" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
          </button>
        )}

        <div className="h-4 w-px bg-white/[0.08] mx-0.5" />

        <button
          type="button"
          onClick={handleReset}
          title="Restaurar quadro completo"
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-zinc-300 hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
        >
          <RotateCcw className="h-3 w-3" />
          Resetar
        </button>

        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100 transition-colors cursor-pointer whitespace-nowrap"
        >
          <X className="h-3 w-3" />
          Cancelar
        </button>

        <button
          type="button"
          onClick={commitApply}
          className="inline-flex items-center gap-1 rounded-lg bg-white px-3 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-zinc-200 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Check className="h-3.5 w-3.5" />
          Aplicar
        </button>
      </div>
    </div>
  );
}
