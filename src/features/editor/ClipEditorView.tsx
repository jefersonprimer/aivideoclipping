import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpDown,
  Check,
  Crosshair,
  Download,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Save,
  ScanFace,
  Sparkles,
} from 'lucide-react';
import { api, formatTimecode } from '../../lib/api';
import {
  SUBTITLE_PRESETS,
  type AspectRatio,
  type Clip,
  type FramingMode,
  type MediaFile,
  type SmartCropMode,
  type SplitPersonSettings,
  type SplitScreenConfig,
  type SmartLayoutConfig,
  type SplitTrackKeyframe,
  type SubtitlePosition,
  type SubtitleStyle,
  type Transcript,
  type TranscriptSegment,
  type TranscriptWord,
} from '../../types/studio';

const SMART_CROP_MODES: Array<{ id: SmartCropMode; label: string }> = [
  { id: 'smart_dynamic', label: 'Smart Dynamic Crop' },
  { id: 'single_speaker', label: 'Single Speaker' },
  { id: 'multiple_speakers', label: 'Multiple Speakers' },
  { id: 'active_speaker', label: 'Active Speaker' },
  { id: 'manual', label: 'Manual Crop' },
];

function createDefaultSplitScreen(): SplitScreenConfig {
  return {
    top: {
      offsetX: 0,
      offsetY: 0,
      zoom: 1,
      keyframes: [{ t: 0, x: 0.28, y: 0.42, faceHeight: 0.24 }],
    },
    bottom: {
      offsetX: 0,
      offsetY: 0,
      zoom: 1,
      keyframes: [{ t: 0, x: 0.72, y: 0.42, faceHeight: 0.24 }],
    },
    swapPositions: false,
    autoDetected: false,
  };
}

function interpolateSplitKeyframe(
  keyframes: SplitTrackKeyframe[],
  relTime: number
): SplitTrackKeyframe {
  if (!keyframes || keyframes.length === 0) {
    return { t: 0, x: 0.5, y: 0.45, faceHeight: 0.24 };
  }
  if (keyframes.length === 1 || relTime <= keyframes[0].t) {
    return keyframes[0];
  }
  const last = keyframes[keyframes.length - 1];
  if (relTime >= last.t) {
    return last;
  }
  for (let i = 0; i < keyframes.length - 1; i++) {
    const p0 = keyframes[i];
    const p1 = keyframes[i + 1];
    if (relTime >= p0.t && relTime <= p1.t) {
      const alpha = (relTime - p0.t) / Math.max(0.001, p1.t - p0.t);
      return {
        t: relTime,
        x: p0.x + (p1.x - p0.x) * alpha,
        y: p0.y + (p1.y - p0.y) * alpha,
        faceHeight: p0.faceHeight + (p1.faceHeight - p0.faceHeight) * alpha,
      };
    }
  }
  return last;
}

function computeSplitLiveStyle(
  person: SplitPersonSettings,
  relTime: number,
  srcWidth: number,
  srcHeight: number
): React.CSSProperties {
  const safeW = Math.max(320, srcWidth || 1280);
  const safeH = Math.max(180, srcHeight || 720);
  const halfAspect = 1080 / 960;
  const keyframes =
    person.keyframes && person.keyframes.length > 0
      ? person.keyframes
      : [{ t: 0, x: 0.5, y: 0.45, faceHeight: 0.24 }];

  const avgFaceH =
    keyframes.reduce((acc, k) => acc + (k.faceHeight || 0.24), 0) /
    keyframes.length;

  const zoom = Math.max(0.8, Math.min(2.2, person.zoom || 1));
  const baseWidthFrac = Math.min(0.54, Math.max(0.34, avgFaceH * 2.35));
  let cropW = Math.round((safeW * baseWidthFrac) / zoom);
  cropW = Math.max(240, Math.min(safeW, cropW));
  let cropH = Math.round(cropW / halfAspect);

  if (cropH > safeH) {
    cropH = safeH;
    cropW = Math.min(safeW, Math.round(cropH * halfAspect));
  }

  const maxCropX = Math.max(0, safeW - cropW);
  const maxCropY = Math.max(0, safeH - cropH);
  const kf = interpolateSplitKeyframe(keyframes, relTime);

  const cx = Math.max(0, Math.min(1, kf.x + (person.offsetX || 0)));
  const px = Math.max(0, Math.min(maxCropX, cx * safeW - cropW / 2));

  const cy = Math.max(0, Math.min(1, kf.y + (person.offsetY || 0)));
  const faceTopPx = Math.max(0, (kf.y - kf.faceHeight * 0.62) * safeH);
  const desiredHeadroom = Math.max(12, Math.round(cropH * 0.1));
  let py = cy * safeH - cropH * 0.45;
  if (py > faceTopPx - desiredHeadroom && (person.offsetY || 0) === 0) {
    py = Math.max(0, faceTopPx - desiredHeadroom);
  }
  py = Math.max(0, Math.min(maxCropY, py));

  const widthPct = (safeW / cropW) * 100;
  const heightPct = (safeH / cropH) * 100;
  const txPct = -(px / safeW) * 100;
  const tyPct = -(py / safeH) * 100;

  return {
    position: 'absolute',
    top: 0,
    left: 0,
    maxWidth: 'none',
    maxHeight: 'none',
    width: `${widthPct}%`,
    height: `${heightPct}%`,
    objectFit: 'fill',
    transform: `translate(${txPct}%, ${tyPct}%)`,
    willChange: 'transform',
  };
}

function computeSmartRegionStyle(
  region: { x: number; y: number; width: number; height: number },
  srcWidth: number,
  srcHeight: number,
  targetAspect: number,
): React.CSSProperties {
  let cropW = region.width; let cropH = region.height;
  const regionAspect = (cropW * srcWidth) / Math.max(1, cropH * srcHeight);
  if (regionAspect > targetAspect) cropW = cropH * srcHeight * targetAspect / srcWidth;
  else cropH = cropW * srcWidth / (srcHeight * targetAspect);
  const x = region.x + (region.width - cropW) / 2;
  const y = region.y + (region.height - cropH) / 2;
  return {
    position: 'absolute', top: 0, left: 0, maxWidth: 'none', maxHeight: 'none',
    width: `${100 / Math.max(0.01, cropW)}%`, height: `${100 / Math.max(0.01, cropH)}%`,
    transform: `translate(${-x / Math.max(0.01, cropW) * 100}%, ${-y / Math.max(0.01, cropH) * 100}%)`,
  };
}

interface ClipEditorViewProps {
  clipId: string;
  onBack: (projectId?: string) => void;
  onClipUpdated: () => void;
}

export function ClipEditorView({
  clipId,
  onBack,
  onClipUpdated,
}: ClipEditorViewProps) {
  const [clip, setClip] = useState<Clip | null>(null);
  const [media, setMedia] = useState<MediaFile | null>(null);
  const [transcript, setTranscript] = useState<Transcript | null>(null);
  const [segments, setSegments] = useState<TranscriptSegment[]>([]);

  // Editable clip state
  const [title, setTitle] = useState('');
  const [titleSuggestions, setTitleSuggestions] = useState<string[]>([]);
  const [selectedTitleIndex, setSelectedTitleIndex] = useState(0);
  const [startTime, setStartTime] = useState(0);
  const [endTime, setEndTime] = useState(10);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('9:16');
  const [framingMode, setFramingMode] = useState<FramingMode>('center');
  const [smartCropMode, setSmartCropMode] = useState<SmartCropMode>('smart_dynamic');
  const [cropOffsetX, setCropOffsetX] = useState(0.5);
  const [splitScreen, setSplitScreen] = useState<SplitScreenConfig>(
    createDefaultSplitScreen
  );
  const [smartLayout, setSmartLayout] = useState<SmartLayoutConfig>({
    camera: { x: 0.68, y: 0.58, width: 0.29, height: 0.39 },
    intervals: [{ start: 0, end: 10, mode: 'stacked' }], autoDetected: false,
  });
  const [subtitleStyle, setSubtitleStyle] = useState<SubtitleStyle>(
    SUBTITLE_PRESETS[0].style
  );

  // UI state
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<
    'trim' | 'subtitles' | 'transcript'
  >('trim');
  const [previewMode, setPreviewMode] = useState<'live' | 'rendered'>('live');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [detectingSplit, setDetectingSplit] = useState(false);
  const [regeneratingTitles, setRegeneratingTitles] = useState(false);
  const [applyingSmartCrop, setApplyingSmartCrop] = useState(false);
  const [selectingCamera, setSelectingCamera] = useState(false);

  // Player & Timeline state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const bottomVideoRef = useRef<HTMLVideoElement | null>(null);
  const timelineRef = useRef<HTMLDivElement | null>(null);
  const cameraSelectionStart = useRef<{ x: number; y: number } | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [draggingHandle, setDraggingHandle] = useState<'start' | 'end' | null>(
    null
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.clips.get(clipId);
      setClip(data.clip);
      setMedia(data.media);
      setTranscript(data.transcript);
      setSegments(data.transcript?.segments ?? []);

      setTitle(data.clip.title);
      setTitleSuggestions(data.clip.longVideo?.titleSuggestions ?? []);
      setSelectedTitleIndex(data.clip.longVideo?.selectedTitleIndex ?? 0);
      setStartTime(data.clip.startTime);
      setEndTime(data.clip.endTime);
      setAspectRatio(data.clip.aspectRatio);
      setFramingMode(data.clip.framingMode);
      setSmartCropMode(
        data.clip.smartCropMode ??
          data.clip.longVideo?.smartCropMode ??
          (data.clip.framingMode === 'split_screen'
            ? 'multiple_speakers'
            : data.clip.framingMode === 'smart_layout'
              ? 'smart_dynamic'
              : 'manual')
      );
      setCropOffsetX(data.clip.cropOffsetX);
      setSplitScreen(data.clip.splitScreen ?? createDefaultSplitScreen());
      setSmartLayout(data.clip.smartLayout ?? {
        camera: { x: 0.68, y: 0.58, width: 0.29, height: 0.39 },
        intervals: [{ start: 0, end: data.clip.endTime - data.clip.startTime, mode: 'stacked' }], autoDetected: false,
      });
      setSubtitleStyle(data.clip.subtitleStyle);
      setCurrentTime(data.clip.startTime);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar corte.');
    } finally {
      setLoading(false);
    }
  }, [clipId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (framingMode !== 'smart_layout') setSelectingCamera(false);
  }, [framingMode]);

  // Keep live video inside [startTime, endTime] and sync split-screen bottom video
  useEffect(() => {
    const video = videoRef.current;
    const bot = bottomVideoRef.current;
    if (!video || previewMode !== 'live') return;
    if (video.currentTime < startTime || video.currentTime > endTime) {
      video.currentTime = startTime;
    }
    if (bot && (framingMode === 'split_screen' || framingMode === 'smart_layout')) {
      if (Math.abs(bot.currentTime - video.currentTime) > 0.08) {
        bot.currentTime = video.currentTime;
      }
      if (!video.paused && bot.paused) {
        void bot.play().catch(() => undefined);
      } else if (video.paused && !bot.paused) {
        bot.pause();
      }
    }
  }, [startTime, endTime, previewMode, framingMode, currentTime]);

  const handleTimeUpdate = () => {
    const video = videoRef.current;
    if (!video) return;
    if (previewMode === 'live') {
      if (video.currentTime >= endTime) {
        video.currentTime = startTime;
        if (bottomVideoRef.current) {
          bottomVideoRef.current.currentTime = startTime;
        }
      } else if (
        bottomVideoRef.current &&
        (framingMode === 'split_screen' || framingMode === 'smart_layout') &&
        Math.abs(bottomVideoRef.current.currentTime - video.currentTime) > 0.1
      ) {
        bottomVideoRef.current.currentTime = video.currentTime;
      }
      setCurrentTime(video.currentTime);
    } else {
      setCurrentTime(startTime + video.currentTime);
    }
  };

  const togglePlay = () => {
    const video = videoRef.current;
    const bot = bottomVideoRef.current;
    if (!video) return;
    if (video.paused) {
      if (previewMode === 'live' && (video.currentTime < startTime || video.currentTime >= endTime)) {
        video.currentTime = startTime;
      }
      if (bot && previewMode === 'live' && (framingMode === 'split_screen' || framingMode === 'smart_layout')) {
        bot.currentTime = video.currentTime;
        void bot.play().catch(() => undefined);
      }
      void video.play().catch(() => undefined);
    } else {
      video.pause();
      bot?.pause();
    }
  };

  const seekToAbsolute = (absTime: number) => {
    const clamped = Math.max(startTime, Math.min(endTime, absTime));
    setCurrentTime(clamped);
    const video = videoRef.current;
    if (!video) return;
    const target =
      previewMode === 'live' ? clamped : Math.max(0, clamped - startTime);
    video.currentTime = target;
    if (bottomVideoRef.current && previewMode === 'live') {
      bottomVideoRef.current.currentTime = target;
    }
  };

  // Drag timeline handles
  useEffect(() => {
    if (!draggingHandle || !media) return;

    const handleMouseMove = (ev: MouseEvent) => {
      if (!timelineRef.current) return;
      const rect = timelineRef.current.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
      const time = Number((ratio * media.durationSec).toFixed(2));

      if (draggingHandle === 'start') {
        setStartTime(Math.min(time, endTime - 1));
      } else {
        setEndTime(Math.max(time, startTime + 1));
      }
    };

    const handleMouseUp = () => {
      setDraggingHandle(null);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [draggingHandle, media, startTime, endTime]);

  const handleDetectSplitScreen = async () => {
    if (!clip) return;
    setDetectingSplit(true);
    setError(null);
    try {
      const { clip: updated } = await api.clips.detectSplitScreen(clip.id, {
        startTime,
        endTime,
      });
      setClip(updated);
      setFramingMode('split_screen');
      setAspectRatio('9:16');
      if (updated.splitScreen) {
        setSplitScreen(updated.splitScreen);
      }
      onClipUpdated();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Erro ao detectar rostos para Tela Dividida.'
      );
    } finally {
      setDetectingSplit(false);
    }
  };

  const handleSuggestSmartLayout = async () => {
    if (!clip) return;
    setDetectingSplit(true);
    setError(null);
    try {
      const { clip: updated } = await api.clips.suggestSmartLayout(clip.id, smartLayout.camera);
      setClip(updated);
      setSmartLayout(updated.smartLayout ?? smartLayout);
      setFramingMode('smart_layout');
      setAspectRatio('9:16');
      onClipUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao sugerir layouts.');
    } finally { setDetectingSplit(false); }
  };

  const pointerPosition = (event: React.PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)),
      y: Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height)),
    };
  };

  const handleCameraPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!selectingCamera) return;
    const point = pointerPosition(event);
    cameraSelectionStart.current = point;
    event.currentTarget.setPointerCapture(event.pointerId);
    setSmartLayout((prev) => ({ ...prev, autoDetected: false, camera: { ...prev.camera, x: point.x, y: point.y, width: 0.02, height: 0.02 } }));
  };

  const handleCameraPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const origin = cameraSelectionStart.current;
    if (!selectingCamera || !origin) return;
    const point = pointerPosition(event);
    setSmartLayout((prev) => ({
      ...prev,
      autoDetected: false,
      camera: {
        x: Math.min(origin.x, point.x), y: Math.min(origin.y, point.y),
        width: Math.max(0.02, Math.abs(point.x - origin.x)),
        height: Math.max(0.02, Math.abs(point.y - origin.y)),
      },
    }));
  };

  const handleCameraPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    cameraSelectionStart.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const handleRegenerateTitles = async () => {
    if (!clip) return;
    setRegeneratingTitles(true);
    setError(null);
    try {
      const { clip: updated } = await api.clips.regenerateTitles(clip.id);
      setClip(updated);
      setTitle(updated.title);
      setTitleSuggestions(updated.longVideo?.titleSuggestions ?? [updated.title]);
      setSelectedTitleIndex(updated.longVideo?.selectedTitleIndex ?? 0);
      onClipUpdated();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao regenerar sugestões de título.'
      );
    } finally {
      setRegeneratingTitles(false);
    }
  };

  const handleApplySmartCrop = async (nextMode: SmartCropMode) => {
    if (!clip) return;
    setSmartCropMode(nextMode);
    setApplyingSmartCrop(true);
    setError(null);
    try {
      const { clip: updated } = await api.clips.applySmartCrop(clip.id, nextMode);
      setClip(updated);
      setSmartCropMode(updated.smartCropMode ?? nextMode);
      setFramingMode(updated.framingMode);
      setAspectRatio(updated.aspectRatio);
      setCropOffsetX(updated.cropOffsetX);
      if (updated.splitScreen) setSplitScreen(updated.splitScreen);
      if (updated.smartLayout) setSmartLayout(updated.smartLayout);
      setPreviewMode('live');
      onClipUpdated();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao aplicar Smart Crop.'
      );
    } finally {
      setApplyingSmartCrop(false);
    }
  };

  const handleSave = async (): Promise<Clip | null> => {
    if (!clip) return null;
    setSaving(true);
    setError(null);
    try {
      if (transcript) {
        await api.projects.updateTranscript(clip.projectId, segments);
      }
      const nextSuggestions =
        titleSuggestions.length > 0
          ? titleSuggestions.map((item, idx) =>
              idx === selectedTitleIndex && title.trim() ? title.trim() : item
            )
          : undefined;
      const { clip: updated } = await api.clips.update(clip.id, {
        title,
        selectedTitleIndex: nextSuggestions ? selectedTitleIndex : undefined,
        titleSuggestions: nextSuggestions,
        smartCropMode,
        startTime,
        endTime,
        aspectRatio: framingMode === 'split_screen' || framingMode === 'smart_layout' ? '9:16' : aspectRatio,
        framingMode,
        cropOffsetX,
        splitScreen,
        smartLayout,
        subtitleStyle,
      });
      setClip(updated);
      if (updated.longVideo?.titleSuggestions) {
        setTitleSuggestions(updated.longVideo.titleSuggestions);
        setSelectedTitleIndex(updated.longVideo.selectedTitleIndex ?? 0);
      }
      if (updated.splitScreen) {
        setSplitScreen(updated.splitScreen);
      }
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2000);
      onClipUpdated();
      return updated;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar alterações.');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleRender = async () => {
    if (!clip) return;
    setRendering(true);
    setError(null);
    try {
      const saved = await handleSave();
      if (!saved) return;
      const { clip: rendered } = await api.clips.render(clip.id);
      setClip(rendered);
      setPreviewMode('rendered');
      onClipUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao renderizar vídeo.');
    } finally {
      setRendering(false);
    }
  };

  // Active subtitle chunk for live preview overlay
  const activeSubtitleChunk = useMemo(() => {
    if (!subtitleStyle.enabled) return null;
    const chunkSize = aspectRatio === '9:16' ? 3 : 6;

    for (const seg of segments) {
      if (currentTime < seg.start || currentTime > seg.end) continue;
      const words: TranscriptWord[] =
        seg.words && seg.words.length > 0
          ? seg.words
          : seg.text
              .trim()
              .split(/\s+/)
              .filter(Boolean)
              .map((word, idx, arr) => {
                const span = (seg.end - seg.start) / Math.max(1, arr.length);
                return {
                  word,
                  start: seg.start + idx * span,
                  end: seg.start + (idx + 1) * span,
                };
              });

      for (let i = 0; i < words.length; i += chunkSize) {
        const chunk = words.slice(i, i + chunkSize);
        if (chunk.length === 0) continue;
        const cStart = chunk[0].start;
        const cEnd = chunk[chunk.length - 1].end;
        if (currentTime >= cStart - 0.05 && currentTime <= cEnd + 0.15) {
          return chunk;
        }
      }
    }
    return null;
  }, [segments, currentTime, subtitleStyle.enabled, aspectRatio]);

  const clipSegments = useMemo(() => {
    return segments.filter((s) => s.end >= startTime && s.start <= endTime);
  }, [segments, startTime, endTime]);

  if (loading) {
    return (
      <div className="flex h-[calc(100vh-56px)] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-indigo-400" />
      </div>
    );
  }

  if (!clip || !media) {
    return (
      <div className="p-8 text-center">
        <p className="text-sm text-red-400">{error || 'Corte não encontrado.'}</p>
        <button
          type="button"
          onClick={() => onBack()}
          className="mt-4 rounded-lg border border-zinc-800 px-4 py-2 text-sm text-zinc-200 hover:bg-zinc-900"
        >
          Voltar
        </button>
      </div>
    );
  }

  const clipDuration = Math.max(1, endTime - startTime);
  const relPlayhead = Math.max(
    0,
    Math.min(100, ((currentTime - startTime) / clipDuration) * 100)
  );
  const fullStartPct = (startTime / Math.max(1, media.durationSec)) * 100;
  const fullEndPct = (endTime / Math.max(1, media.durationSec)) * 100;

  return (
    <div className="flex h-[calc(100vh-56px)] flex-col bg-[#09090B]">
      {/* Editor Top Sub-bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 bg-[#111114] px-5 py-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => onBack(clip.projectId)}
            className="rounded-lg border border-zinc-800 p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 transition-colors shrink-0"
            aria-label="Voltar para o projeto"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold text-zinc-100">
              {title || clip.title}
            </h1>
            <p className="text-xs font-mono text-zinc-400 tabular-nums">
              {formatTimecode(startTime)} – {formatTimecode(endTime)} ·{' '}
              {formatTimecode(clipDuration)} · {aspectRatio}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <div className="hidden sm:flex items-center gap-1 rounded-lg border border-zinc-800 bg-[#09090B] p-1">
            <button
              type="button"
              onClick={() => setPreviewMode('live')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                previewMode === 'live'
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Prévia ao Vivo
            </button>
            <button
              type="button"
              disabled={clip.renderStatus !== 'ready'}
              onClick={() => setPreviewMode('rendered')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
                previewMode === 'rendered'
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              MP4 Renderizado
            </button>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            {savedNotice ? (
              <Check className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            {savedNotice ? 'Salvo' : 'Salvar'}
          </button>

          <button
            type="button"
            disabled={rendering}
            onClick={handleRender}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            {rendering ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {rendering ? 'Renderizando...' : 'Renderizar MP4'}
          </button>

          {clip.renderStatus === 'ready' && (
            <a
              href={`/api/v1/clips/${clip.id}/download`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-100 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Exportar
            </a>
          )}
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 border-b border-red-900/50 bg-red-950/30 px-5 py-2 text-xs text-red-300">
          <AlertCircle className="h-3.5 w-3.5 text-red-400" />
          <span>{error}</span>
        </div>
      )}

      {/* Main Studio Area */}
      <div className="flex flex-1 flex-col overflow-hidden lg:flex-row">
        {/* Left/Center Video Stage + Timeline */}
        <div className="flex flex-1 flex-col justify-between overflow-y-auto p-5">
          {/* Aspect Ratio Video Frame */}
          <div className="flex flex-1 items-center justify-center min-h-[340px]">
            <div
              className={`relative overflow-hidden rounded-xl border border-zinc-800 bg-black shadow-2xl ${
                selectingCamera && framingMode === 'smart_layout'
                  ? 'w-full max-w-2xl max-h-[54vh]'
                  : aspectRatio === '9:16'
                  ? 'aspect-[9/16] h-[54vh] max-h-[540px]'
                  : aspectRatio === '1:1'
                    ? 'aspect-square h-[52vh] max-h-[480px]'
                    : 'aspect-video w-full max-w-2xl'
              }`}
              style={selectingCamera && framingMode === 'smart_layout' ? { aspectRatio: `${media.width}/${media.height}` } : undefined}
            >
              {selectingCamera && framingMode === 'smart_layout' ? (
                <>
                  <video
                    ref={videoRef}
                    src={`/api/v1/media/${media.id}/stream`}
                    onLoadedMetadata={(event) => { event.currentTarget.currentTime = currentTime; }}
                    onTimeUpdate={handleTimeUpdate}
                    onPlay={() => setIsPlaying(true)}
                    onPause={() => setIsPlaying(false)}
                    className="pointer-events-none absolute inset-0 h-full w-full object-fill"
                  />
                  <div
                    className="absolute inset-0 cursor-crosshair touch-none"
                    onPointerDown={handleCameraPointerDown}
                    onPointerMove={handleCameraPointerMove}
                    onPointerUp={handleCameraPointerUp}
                    onPointerCancel={handleCameraPointerUp}
                  >
                    <div
                      className="absolute rounded-md border-2 border-fuchsia-300 bg-fuchsia-500/20 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]"
                      style={{
                        left: `${smartLayout.camera.x * 100}%`, top: `${smartLayout.camera.y * 100}%`,
                        width: `${smartLayout.camera.width * 100}%`, height: `${smartLayout.camera.height * 100}%`,
                      }}
                    >
                      <span className="absolute -top-6 left-0 rounded bg-fuchsia-500 px-1.5 py-0.5 text-[10px] font-semibold text-white">WEBCAM</span>
                    </div>
                    <div className="pointer-events-none absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full border border-white/15 bg-black/70 px-3 py-1.5 text-[11px] text-white">
                      <span>Arraste para contornar a webcam</span>
                      <button type="button" className="pointer-events-auto rounded-full bg-white/15 px-2 py-1 hover:bg-white/25" onPointerDown={(event) => event.stopPropagation()} onClick={() => {
                        const video = videoRef.current;
                        if (video?.paused) void video.play().catch(() => undefined);
                        else video?.pause();
                      }}>{isPlaying ? 'Pausar' : 'Continuar'}</button>
                    </div>
                  </div>
                </>
              ) : previewMode === 'rendered' && clip.renderStatus === 'ready' ? (
                <video
                  ref={videoRef}
                  src={`/api/v1/clips/${clip.id}/stream?t=${clip.renderedAt || ''}`}
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => setIsPlaying(false)}
                  onTimeUpdate={handleTimeUpdate}
                  onClick={togglePlay}
                  loop
                  className="h-full w-full object-contain cursor-pointer"
                />
              ) : framingMode === 'smart_layout' ? (
                (() => {
                  const relative = Math.max(0, currentTime - startTime);
                  const interval = smartLayout.intervals.find((item) => relative >= item.start && relative < item.end);
                  const mode = interval?.mode ?? 'stacked';
                  const fullCam = mode === 'camera_full';
                  const fullGameplay = mode === 'gameplay_full';
                  const fx = interval?.focus?.x ?? 0.5;
                  const fy = interval?.focus?.y ?? 0.5;
                  const gpWidth = Math.min(1, (media.height * 9) / (16 * Math.max(1, media.width)));
                  const focusRegion = {
                    x: Math.max(0, Math.min(1 - gpWidth, fx - gpWidth / 2)),
                    y: Math.max(0, Math.min(0.2, fy - 0.5)),
                    width: gpWidth,
                    height: 1,
                  };
                  const stackedContentRegion = {
                    x: Math.max(0, Math.min(0.35, fx - 0.325)),
                    y: 0,
                    width: 0.65,
                    height: 1,
                  };
                  return (
                    <div className="flex h-full w-full flex-col cursor-pointer" onClick={togglePlay}>
                      {fullGameplay ? (
                        <div className="relative h-full w-full overflow-hidden bg-black">
                          <video
                            ref={videoRef}
                            src={`/api/v1/media/${media.id}/stream`}
                            onLoadedMetadata={(event) => { event.currentTarget.currentTime = currentTime; }}
                            onPlay={() => setIsPlaying(true)}
                            onPause={() => setIsPlaying(false)}
                            onTimeUpdate={handleTimeUpdate}
                            style={computeSmartRegionStyle(focusRegion, media.width, media.height, 1080 / 1920)}
                          />
                        </div>
                      ) : (
                        <>
                          <div className={`relative w-full overflow-hidden bg-black ${fullCam ? 'h-full' : 'h-[37.5%] border-b border-zinc-800/70'}`}>
                            <video
                              ref={videoRef}
                              src={`/api/v1/media/${media.id}/stream`}
                              onLoadedMetadata={(event) => { event.currentTarget.currentTime = currentTime; }}
                              onPlay={() => {
                                setIsPlaying(true);
                                if (!fullCam && bottomVideoRef.current && videoRef.current) {
                                  bottomVideoRef.current.currentTime = videoRef.current.currentTime;
                                  void bottomVideoRef.current.play().catch(() => undefined);
                                }
                              }}
                              onPause={() => { setIsPlaying(false); bottomVideoRef.current?.pause(); }}
                              onTimeUpdate={handleTimeUpdate}
                              style={computeSmartRegionStyle(smartLayout.camera, media.width, media.height, fullCam ? 1080 / 1920 : 1080 / 720)}
                            />
                          </div>
                          {!fullCam && (
                            <div className="relative h-[62.5%] w-full overflow-hidden bg-black">
                              <video
                                ref={bottomVideoRef}
                                muted
                                src={`/api/v1/media/${media.id}/stream`}
                                onLoadedMetadata={(event) => { event.currentTarget.currentTime = currentTime; }}
                                style={computeSmartRegionStyle(stackedContentRegion, media.width, media.height, 1080 / 1200)}
                              />
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })()
              ) : framingMode === 'split_screen' ? (
                <>
                  <div
                    className="flex h-full w-full flex-col cursor-pointer"
                    onClick={togglePlay}
                  >
                    <div className="relative h-1/2 w-full overflow-hidden border-b border-zinc-800/70 bg-black">
                      <video
                        ref={videoRef}
                        src={`/api/v1/media/${media.id}/stream`}
                        onPlay={() => {
                          setIsPlaying(true);
                          if (bottomVideoRef.current && videoRef.current) {
                            bottomVideoRef.current.currentTime =
                              videoRef.current.currentTime;
                            void bottomVideoRef.current.play().catch(() => undefined);
                          }
                        }}
                        onPause={() => {
                          setIsPlaying(false);
                          bottomVideoRef.current?.pause();
                        }}
                        onTimeUpdate={handleTimeUpdate}
                        style={computeSplitLiveStyle(
                          splitScreen.swapPositions
                            ? splitScreen.bottom
                            : splitScreen.top,
                          Math.max(0, currentTime - startTime),
                          media.width,
                          media.height
                        )}
                      />
                    </div>
                    <div className="relative h-1/2 w-full overflow-hidden bg-black">
                      <video
                        ref={bottomVideoRef}
                        muted
                        src={`/api/v1/media/${media.id}/stream`}
                        style={computeSplitLiveStyle(
                          splitScreen.swapPositions
                            ? splitScreen.top
                            : splitScreen.bottom,
                          Math.max(0, currentTime - startTime),
                          media.width,
                          media.height
                        )}
                      />
                    </div>
                  </div>

                  {/* Live Synchronized Subtitle Preview Overlay */}
                  {subtitleStyle.enabled && activeSubtitleChunk && (
                    <div
                      className={`pointer-events-none absolute left-4 right-4 flex justify-center text-center ${
                        subtitleStyle.position === 'top'
                          ? 'top-8'
                          : subtitleStyle.position === 'middle'
                            ? 'top-1/2 -translate-y-1/2'
                            : 'bottom-10'
                      }`}
                    >
                      <div
                        className="inline-flex flex-wrap justify-center gap-x-1.5 rounded-md px-3 py-1.5 font-display font-bold leading-tight"
                        style={{
                          fontSize: `${Math.max(14, Math.round(subtitleStyle.fontSize * 0.36))}px`,
                          backgroundColor: subtitleStyle.backgroundBox
                            ? `${subtitleStyle.backgroundColor}CC`
                            : 'transparent',
                          textShadow: subtitleStyle.backgroundBox
                            ? 'none'
                            : `0 2px 6px ${subtitleStyle.outlineColor}, 0 0 2px ${subtitleStyle.outlineColor}`,
                        }}
                      >
                        {activeSubtitleChunk.map((w, idx) => {
                          const isCurrentWord =
                            subtitleStyle.wordHighlight &&
                            currentTime >= w.start &&
                            currentTime <= w.end + 0.08;
                          const displayWord = subtitleStyle.uppercase
                            ? w.word.toUpperCase()
                            : w.word;
                          return (
                            <span
                              key={`${w.word}-${idx}`}
                              style={{
                                color: isCurrentWord
                                  ? subtitleStyle.highlightColor
                                  : subtitleStyle.primaryColor,
                                transform: isCurrentWord ? 'scale(1.06)' : 'scale(1)',
                                transition: 'transform 100ms ease',
                              }}
                            >
                              {displayWord}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <video
                    ref={videoRef}
                    src={`/api/v1/media/${media.id}/stream`}
                    onPlay={() => setIsPlaying(true)}
                    onPause={() => setIsPlaying(false)}
                    onTimeUpdate={handleTimeUpdate}
                    onClick={togglePlay}
                    className="h-full w-full object-cover cursor-pointer"
                    style={{
                      objectPosition: `${cropOffsetX * 100}% 50%`,
                    }}
                  />

                  {/* Live Synchronized Subtitle Preview Overlay */}
                  {subtitleStyle.enabled && activeSubtitleChunk && (
                    <div
                      className={`pointer-events-none absolute left-4 right-4 flex justify-center text-center ${
                        subtitleStyle.position === 'top'
                          ? 'top-8'
                          : subtitleStyle.position === 'middle'
                            ? 'top-1/2 -translate-y-1/2'
                            : 'bottom-10'
                      }`}
                    >
                      <div
                        className="inline-flex flex-wrap justify-center gap-x-1.5 rounded-md px-3 py-1.5 font-display font-bold leading-tight"
                        style={{
                          fontSize: `${Math.max(14, Math.round(subtitleStyle.fontSize * 0.36))}px`,
                          backgroundColor: subtitleStyle.backgroundBox
                            ? `${subtitleStyle.backgroundColor}CC`
                            : 'transparent',
                          textShadow: subtitleStyle.backgroundBox
                            ? 'none'
                            : `0 2px 6px ${subtitleStyle.outlineColor}, 0 0 2px ${subtitleStyle.outlineColor}`,
                        }}
                      >
                        {activeSubtitleChunk.map((w, idx) => {
                          const isCurrentWord =
                            subtitleStyle.wordHighlight &&
                            currentTime >= w.start &&
                            currentTime <= w.end + 0.08;
                          const displayWord = subtitleStyle.uppercase
                            ? w.word.toUpperCase()
                            : w.word;
                          return (
                            <span
                              key={`${w.word}-${idx}`}
                              style={{
                                color: isCurrentWord
                                  ? subtitleStyle.highlightColor
                                  : subtitleStyle.primaryColor,
                                transform: isCurrentWord ? 'scale(1.06)' : 'scale(1)',
                                transition: 'transform 100ms ease',
                              }}
                            >
                              {displayWord}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Transport & Interactive Trim Timeline */}
          <div className="mt-5 rounded-xl border border-zinc-800 bg-[#111114] p-4 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => seekToAbsolute(currentTime - 5)}
                  className="rounded-lg border border-zinc-800 p-2 text-zinc-300 hover:bg-zinc-800"
                  title="Voltar 5s"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={togglePlay}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-white transition-colors"
                >
                  {isPlaying ? (
                    <>
                      <Pause className="h-3.5 w-3.5" />
                      Pausar
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5" />
                      Reproduzir
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => seekToAbsolute(currentTime + 5)}
                  className="rounded-lg border border-zinc-800 p-2 text-zinc-300 hover:bg-zinc-800"
                  title="Avançar 5s"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="font-mono text-xs text-zinc-300 tabular-nums">
                {formatTimecode(Math.max(0, currentTime - startTime))} /{' '}
                <span className="text-zinc-500">
                  {formatTimecode(clipDuration)}
                </span>
              </div>
            </div>

            {/* Full Video Range Timeline with Draggable Trim Handles */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-mono text-zinc-500 tabular-nums">
                <span>Linha do tempo original ({formatTimecode(media.durationSec)})</span>
                <span>
                  Janela: {formatTimecode(startTime)} – {formatTimecode(endTime)}
                </span>
              </div>

              <div
                ref={timelineRef}
                onClick={(e) => {
                  if (!timelineRef.current || draggingHandle) return;
                  const rect = timelineRef.current.getBoundingClientRect();
                  const ratio = Math.max(
                    0,
                    Math.min(1, (e.clientX - rect.left) / rect.width)
                  );
                  seekToAbsolute(ratio * media.durationSec);
                }}
                className="relative h-10 w-full cursor-pointer select-none rounded-lg border border-zinc-800 bg-[#09090B]"
              >
                {/* Selected clip window */}
                <div
                  className="absolute top-0 bottom-0 bg-indigo-500/20 border-y border-indigo-500/60"
                  style={{
                    left: `${fullStartPct}%`,
                    width: `${Math.max(1, fullEndPct - fullStartPct)}%`,
                  }}
                >
                  {/* Start Handle */}
                  <div
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      setDraggingHandle('start');
                    }}
                    className="absolute -left-1.5 top-0 bottom-0 w-3 cursor-ew-resize rounded-l bg-indigo-500 flex items-center justify-center"
                    title="Arrastar início do corte"
                  >
                    <span className="h-4 w-0.5 bg-white/80 rounded" />
                  </div>

                  {/* End Handle */}
                  <div
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      setDraggingHandle('end');
                    }}
                    className="absolute -right-1.5 top-0 bottom-0 w-3 cursor-ew-resize rounded-r bg-indigo-500 flex items-center justify-center"
                    title="Arrastar fim do corte"
                  >
                    <span className="h-4 w-0.5 bg-white/80 rounded" />
                  </div>
                </div>

                {/* Playhead */}
                <div
                  className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-white"
                  style={{
                    left: `${
                      fullStartPct +
                      (relPlayhead / 100) * Math.max(0.5, fullEndPct - fullStartPct)
                    }%`,
                  }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Right Studio Inspector */}
        <aside className="w-full lg:w-[370px] shrink-0 border-t lg:border-t-0 lg:border-l border-zinc-800 bg-[#111114] flex flex-col">
          <div className="border-b border-zinc-800 p-3">
            <div className="grid grid-cols-3 gap-1 rounded-lg border border-zinc-800 bg-[#09090B] p-1">
              {(
                [
                  { id: 'trim', label: 'Recorte' },
                  { id: 'subtitles', label: 'Legendas' },
                  { id: 'transcript', label: 'Transcrição' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setInspectorTab(tab.id)}
                  className={`rounded-md py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    inspectorTab === tab.id
                      ? 'bg-zinc-800 text-zinc-100'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            {inspectorTab === 'trim' && (
              <>
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-medium text-zinc-400">
                      Título do corte
                    </label>
                    <button
                      type="button"
                      disabled={regeneratingTitles}
                      onClick={() => void handleRegenerateTitles()}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-300 hover:text-indigo-200 disabled:opacity-50"
                    >
                      {regeneratingTitles ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3 w-3" />
                      )}
                      {titleSuggestions.length > 0
                        ? 'Regenerar 3 títulos'
                        : 'Sugerir 3 títulos'}
                    </button>
                  </div>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => {
                      const val = e.target.value;
                      setTitle(val);
                      if (titleSuggestions.length > 0) {
                        setTitleSuggestions((prev) =>
                          prev.map((item, idx) =>
                            idx === selectedTitleIndex ? val : item
                          )
                        );
                      }
                    }}
                    className="w-full rounded-lg border border-zinc-800 bg-[#09090B] px-3 py-2 text-sm text-zinc-100 focus:border-indigo-500 focus:outline-none"
                  />

                  {titleSuggestions.length > 0 && (
                    <div className="space-y-1.5 rounded-lg border border-zinc-800/80 bg-[#09090B] p-2.5">
                      <span className="block text-[11px] font-medium text-zinc-400">
                        3 sugestões de título (clique para selecionar)
                      </span>
                      <div className="space-y-1">
                        {titleSuggestions.map((suggestion, idx) => {
                          const active = idx === selectedTitleIndex;
                          return (
                            <button
                              key={`${idx}-${suggestion}`}
                              type="button"
                              onClick={() => {
                                setSelectedTitleIndex(idx);
                                setTitle(suggestion);
                              }}
                              className={`flex w-full items-start gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                                active
                                  ? 'bg-indigo-500/20 text-indigo-100 border border-indigo-500/40'
                                  : 'text-zinc-300 hover:bg-zinc-900 border border-transparent'
                              }`}
                            >
                              <span className="font-mono text-[10px] text-zinc-500 pt-0.5 shrink-0">
                                #{idx + 1}
                              </span>
                              <span className="leading-snug">{suggestion}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                      Início (seg)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      max={Math.max(0, endTime - 1)}
                      value={startTime}
                      onChange={(e) =>
                        setStartTime(
                          Math.max(
                            0,
                            Math.min(endTime - 1, Number(e.target.value) || 0)
                          )
                        )
                      }
                      className="w-full rounded-lg border border-zinc-800 bg-[#09090B] px-3 py-2 font-mono text-sm text-zinc-100 tabular-nums focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                      Fim (seg)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min={startTime + 1}
                      max={media.durationSec}
                      value={endTime}
                      onChange={(e) =>
                        setEndTime(
                          Math.max(
                            startTime + 1,
                            Math.min(
                              media.durationSec,
                              Number(e.target.value) || startTime + 1
                            )
                          )
                        )
                      }
                      className="w-full rounded-lg border border-zinc-800 bg-[#09090B] px-3 py-2 font-mono text-sm text-zinc-100 tabular-nums focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                    Proporção do vídeo
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(['9:16', '1:1', '16:9'] as const).map((ratio) => (
                      <button
                        key={ratio}
                        type="button"
                        onClick={() => {
                          setAspectRatio(ratio);
                          if (framingMode === 'split_screen' && ratio !== '9:16') {
                            setFramingMode('center');
                            setCropOffsetX(0.5);
                          }
                          if (framingMode === 'smart_layout' && ratio !== '9:16') setFramingMode('center');
                        }}
                        className={`rounded-lg border py-2 font-mono text-xs font-medium transition-colors ${
                          aspectRatio === ratio
                            ? 'border-indigo-500 bg-indigo-500/15 text-indigo-300'
                            : 'border-zinc-800 bg-[#09090B] text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {ratio}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                    Enquadramento
                  </label>
                  <div className="mb-3 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-zinc-400">
                      <span>Smart Crop (IA)</span>
                      {applyingSmartCrop && (
                        <span className="inline-flex items-center gap-1 text-indigo-300">
                          <Loader2 className="h-3 w-3 animate-spin" />
                          Ajustando...
                        </span>
                      )}
                    </div>
                    <select
                      value={smartCropMode}
                      disabled={applyingSmartCrop}
                      onChange={(e) =>
                        void handleApplySmartCrop(e.target.value as SmartCropMode)
                      }
                      className="w-full rounded-lg border border-zinc-800 bg-[#09090B] px-2.5 py-1.5 text-xs text-zinc-200 focus:border-indigo-500 focus:outline-none cursor-pointer disabled:opacity-60"
                    >
                      {SMART_CROP_MODES.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setFramingMode('center');
                        setSmartCropMode('manual');
                        setCropOffsetX(0.5);
                      }}
                      className={`rounded-lg border py-2 px-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        framingMode === 'center'
                          ? 'border-indigo-500 bg-indigo-500/15 text-indigo-300'
                          : 'border-zinc-800 bg-[#09090B] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Centralizado
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFramingMode('manual');
                        setSmartCropMode('manual');
                      }}
                      className={`rounded-lg border py-2 px-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        framingMode === 'manual'
                          ? 'border-indigo-500 bg-indigo-500/15 text-indigo-300'
                          : 'border-zinc-800 bg-[#09090B] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Posição Manual
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFramingMode('split_screen');
                        setSmartCropMode('multiple_speakers');
                        setAspectRatio('9:16');
                        if (!splitScreen.autoDetected && !detectingSplit) {
                          void handleDetectSplitScreen();
                        }
                      }}
                      className={`rounded-lg border py-2 px-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        framingMode === 'split_screen'
                          ? 'border-indigo-500 bg-indigo-500/15 text-indigo-300'
                          : 'border-zinc-800 bg-[#09090B] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Foco por falante
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFramingMode('smart_layout');
                        setSmartCropMode('smart_dynamic');
                        setAspectRatio('9:16');
                      }}
                      className={`rounded-lg border py-2 px-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        framingMode === 'smart_layout' ? 'border-indigo-500 bg-indigo-500/15 text-indigo-300' : 'border-zinc-800 bg-[#09090B] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Smart Layout
                    </button>
                  </div>

                  {framingMode === 'manual' && (
                    <div className="mt-3 space-y-1.5">
                      <div className="flex items-center justify-between text-xs text-zinc-400">
                        <span>Deslocamento horizontal</span>
                        <span className="font-mono tabular-nums">
                          {Math.round(cropOffsetX * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.02}
                        value={cropOffsetX}
                        onChange={(e) => setCropOffsetX(Number(e.target.value))}
                        className="w-full accent-indigo-500"
                      />
                    </div>
                  )}

                  {framingMode === 'split_screen' && (
                    <div className="mt-3 space-y-3 rounded-lg border border-zinc-800 bg-[#09090B] p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-zinc-200">
                          Tela Dividida 9:16 (2 pessoas)
                        </span>
                        <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                          1080×1920
                        </span>
                      </div>

                      <div className="grid grid-cols-1 gap-2">
                        <button
                          type="button"
                          disabled={detectingSplit}
                          onClick={() => void handleDetectSplitScreen()}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600/20 border border-indigo-500/40 px-3 py-2 text-xs font-medium text-indigo-200 hover:bg-indigo-600/30 disabled:opacity-50 transition-colors"
                        >
                          {detectingSplit ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <ScanFace className="h-3.5 w-3.5" />
                          )}
                          {detectingSplit
                            ? 'Rastreando rostos com IA...'
                            : splitScreen.autoDetected
                              ? 'Reanalisar Rostos com IA'
                              : 'Detectar Rostos com IA'}
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setSplitScreen((prev) => ({
                              ...prev,
                              swapPositions: !prev.swapPositions,
                            }))
                          }
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-900 transition-colors"
                        >
                          <ArrowUpDown className="h-3.5 w-3.5" />
                          Inverter Superior / Inferior
                        </button>
                      </div>

                      {(
                        [
                          {
                            slotKey: splitScreen.swapPositions ? 'bottom' : 'top',
                            label: 'Pessoa Superior',
                          },
                          {
                            slotKey: splitScreen.swapPositions ? 'top' : 'bottom',
                            label: 'Pessoa Inferior',
                          },
                        ] as const
                      ).map(({ slotKey, label }) => {
                        const person = splitScreen[slotKey];
                        return (
                          <div
                            key={label}
                            className="space-y-2 border-t border-zinc-800/80 pt-2.5"
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-medium text-zinc-300">
                                {label}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setSplitScreen((prev) => ({
                                    ...prev,
                                    [slotKey]: {
                                      ...prev[slotKey],
                                      offsetX: 0,
                                      offsetY: 0,
                                      zoom: 1,
                                    },
                                  }))
                                }
                                className="text-[11px] text-zinc-500 hover:text-zinc-300"
                              >
                                Resetar
                              </button>
                            </div>

                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                                <span>Posição X</span>
                                <span className="font-mono tabular-nums">
                                  {Math.round(person.offsetX * 100)}%
                                </span>
                              </div>
                              <input
                                type="range"
                                min={-0.35}
                                max={0.35}
                                step={0.01}
                                value={person.offsetX}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  setSplitScreen((prev) => ({
                                    ...prev,
                                    [slotKey]: { ...prev[slotKey], offsetX: val },
                                  }));
                                }}
                                className="w-full accent-indigo-500"
                              />
                            </div>

                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                                <span>Posição Y</span>
                                <span className="font-mono tabular-nums">
                                  {Math.round(person.offsetY * 100)}%
                                </span>
                              </div>
                              <input
                                type="range"
                                min={-0.3}
                                max={0.3}
                                step={0.01}
                                value={person.offsetY}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  setSplitScreen((prev) => ({
                                    ...prev,
                                    [slotKey]: { ...prev[slotKey], offsetY: val },
                                  }));
                                }}
                                className="w-full accent-indigo-500"
                              />
                            </div>

                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                                <span>Zoom</span>
                                <span className="font-mono tabular-nums">
                                  {person.zoom.toFixed(2)}×
                                </span>
                              </div>
                              <input
                                type="range"
                                min={0.8}
                                max={2.2}
                                step={0.05}
                                value={person.zoom}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  setSplitScreen((prev) => ({
                                    ...prev,
                                    [slotKey]: { ...prev[slotKey], zoom: val },
                                  }));
                                }}
                                className="w-full accent-indigo-500"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {framingMode === 'smart_layout' && (
                    <div className="mt-3 space-y-3 rounded-lg border border-zinc-800 bg-[#09090B] p-3">
                      <div>
                        <p className="text-xs font-medium text-zinc-200">Câmera e análise automática</p>
                        <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">Marque a webcam uma vez; a análise ignora essa área ao medir a atividade do conteúdo e usa esse recorte nos layouts.</p>
                      </div>
                      <button type="button" onClick={() => {
                        if (!selectingCamera) {
                          setPreviewMode('live');
                          videoRef.current?.pause();
                          setIsPlaying(false);
                        }
                        setSelectingCamera((active) => !active);
                      }}
                        className={`inline-flex w-full items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${selectingCamera ? 'border-fuchsia-400 bg-fuchsia-500/15 text-fuchsia-200' : 'border-zinc-700 text-zinc-200 hover:bg-zinc-900'}`}>
                        <Crosshair className="h-3.5 w-3.5" />
                        {selectingCamera ? 'Concluir seleção da webcam' : 'Desenhar área da webcam no vídeo'}
                      </button>
                      {selectingCamera && (
                        <p className="text-[11px] leading-relaxed text-fuchsia-200/80">Arraste do canto superior esquerdo ao canto inferior direito da webcam. Você também pode arrastar na direção inversa.</p>
                      )}
                      <button type="button" onClick={() => {
                        setSmartLayout((prev) => ({
                          ...prev,
                          autoDetected: false,
                          intervals: [{ start: 0, end: Math.max(0.2, endTime - startTime), mode: 'stacked' }],
                        }));
                        setPreviewMode('live');
                        setSelectingCamera(false);
                      }}
                        className="inline-flex w-full items-center justify-center rounded-lg border border-emerald-700/60 bg-emerald-950/30 px-3 py-2 text-xs font-medium text-emerald-200 hover:bg-emerald-900/40">
                        Webcam em cima + conteúdo embaixo no corte inteiro
                      </button>
                      {([
                        ['x', 'Posição X'], ['y', 'Posição Y'], ['width', 'Largura'], ['height', 'Altura'],
                      ] as const).map(([key, label]) => (
                        <label key={key} className="block text-[11px] text-zinc-400">
                          <span className="mb-1 flex justify-between"><span>{label}</span><span>{Math.round(smartLayout.camera[key] * 100)}%</span></span>
                          <input type="range" min={0.02} max={0.98} step={0.01} value={smartLayout.camera[key]}
                            onChange={(event) => setSmartLayout((prev) => ({ ...prev, autoDetected: false, camera: { ...prev.camera, [key]: Number(event.target.value) } }))}
                            className="w-full accent-indigo-500" />
                        </label>
                      ))}
                      <button type="button" disabled={detectingSplit} onClick={() => void handleSuggestSmartLayout()}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600/20 border border-indigo-500/40 px-3 py-2 text-xs font-medium text-indigo-200 hover:bg-indigo-600/30 disabled:opacity-50">
                        {detectingSplit ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                        {detectingSplit ? 'Analisando vídeo...' : smartLayout.autoDetected ? 'Analisar novamente' : 'Sugerir layouts'}
                      </button>
                      <div className="space-y-1.5 border-t border-zinc-800 pt-2">
                        <p className="text-[11px] font-medium text-zinc-400">Timeline · tempos relativos ao corte</p>
                        {smartLayout.intervals.map((interval, index) => (
                          <div key={`${interval.start}-${index}`} className="flex items-center gap-1.5 text-[10px]">
                            <span className="w-20 font-mono text-zinc-500">{formatTimecode(interval.start)}–{formatTimecode(interval.end)}</span>
                            <select value={interval.mode} onChange={(event) => setSmartLayout((prev) => ({ ...prev, intervals: prev.intervals.map((item, i) => i === index ? { ...item, mode: event.target.value as 'stacked' | 'camera_full' | 'gameplay_full' } : item) }))}
                              className="min-w-0 flex-1 rounded border border-zinc-800 bg-zinc-950 px-1.5 py-1 text-zinc-300">
                              <option value="stacked">Webcam + conteúdo</option>
                              <option value="gameplay_full">Gameplay em tela cheia</option>
                              <option value="camera_full">Criador em tela cheia</option>
                            </select>
                            <button type="button" title="Usar webcam + conteúdo neste trecho" onClick={() => setSmartLayout((prev) => ({ ...prev, intervals: prev.intervals.map((item, i) => i === index ? { ...item, mode: 'stacked' } : item) }))} className="px-1 text-zinc-500 hover:text-zinc-200">↺</button>
                          </div>
                        ))}
                        <button type="button" onClick={() => {
                          const at = Math.max(0, Math.min(endTime - startTime - 0.2, currentTime - startTime));
                          const intervals = smartLayout.intervals.flatMap((item) => item.end <= at ? [item] : item.start < at ? [{ ...item, end: at }] : []);
                          intervals.push({ start: at, end: Math.max(at + 0.2, endTime - startTime), mode: 'camera_full' as const });
                          setSmartLayout((prev) => ({ ...prev, intervals, autoDetected: false }));
                        }} className="text-[11px] text-indigo-300 hover:text-indigo-200">+ Tela cheia do ponto atual até o fim</button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="rounded-lg border border-zinc-800/80 bg-[#09090B] p-3.5 text-xs text-zinc-400 space-y-2">
                  <p className="font-medium text-zinc-200">
                    Justificativa da seleção ({clip.longVideo?.viralityScore ?? clip.gaming?.viralityScore ?? clip.score}/100)
                  </p>
                  <p className="leading-relaxed">{clip.reason}</p>
                  {clip.longVideo?.summary && (
                    <p className="text-[11px] leading-relaxed text-zinc-400">
                      Resumo: {clip.longVideo.summary}
                    </p>
                  )}
                  {(clip.longVideo?.hashtags?.length || clip.gaming?.hashtags?.length) ? (
                    <p className="font-mono text-[11px] text-zinc-500">
                      {(clip.longVideo?.hashtags ?? clip.gaming?.hashtags ?? []).join(' ')}
                    </p>
                  ) : null}
                  {clip.longVideo?.keywords?.length ? (
                    <p className="text-[11px] text-zinc-500">
                      Palavras-chave: {clip.longVideo.keywords.join(' · ')}
                    </p>
                  ) : null}
                  <p className="text-[10px] text-zinc-500 pt-0.5">
                    Estimativa multimodal baseada em ganchos, áudio, fala e dinamismo visual — não garante viralização.
                  </p>
                </div>
              </>
            )}

            {inspectorTab === 'subtitles' && (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-zinc-200">
                    Exibir legendas no vídeo
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setSubtitleStyle((s) => ({ ...s, enabled: !s.enabled }))
                    }
                    className={`relative h-6 w-11 rounded-full transition-colors ${
                      subtitleStyle.enabled ? 'bg-indigo-600' : 'bg-zinc-700'
                    }`}
                    role="switch"
                    aria-checked={subtitleStyle.enabled}
                  >
                    <span
                      className={`block h-4 w-4 rounded-full bg-white transition-transform ${
                        subtitleStyle.enabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-2">
                    Modelos prontos
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {SUBTITLE_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          setSubtitleStyle({
                            ...preset.style,
                            enabled: subtitleStyle.enabled,
                          })
                        }
                        className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                          subtitleStyle.presetId === preset.id
                            ? 'border-indigo-500 bg-indigo-500/15'
                            : 'border-zinc-800 bg-[#09090B] hover:border-zinc-700'
                        }`}
                      >
                        <p className="text-xs font-semibold text-zinc-100">
                          {preset.name}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs text-zinc-400 mb-1.5">
                    <span>Tamanho da fonte</span>
                    <span className="font-mono tabular-nums">
                      {subtitleStyle.fontSize}px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={28}
                    max={84}
                    step={2}
                    value={subtitleStyle.fontSize}
                    onChange={(e) =>
                      setSubtitleStyle((s) => ({
                        ...s,
                        fontSize: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-indigo-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                      Cor principal
                    </label>
                    <input
                      type="color"
                      value={subtitleStyle.primaryColor}
                      onChange={(e) =>
                        setSubtitleStyle((s) => ({
                          ...s,
                          primaryColor: e.target.value,
                        }))
                      }
                      className="h-9 w-full cursor-pointer rounded-lg border border-zinc-800 bg-[#09090B] p-1"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                      Cor destaque
                    </label>
                    <input
                      type="color"
                      value={subtitleStyle.highlightColor}
                      onChange={(e) =>
                        setSubtitleStyle((s) => ({
                          ...s,
                          highlightColor: e.target.value,
                        }))
                      }
                      className="h-9 w-full cursor-pointer rounded-lg border border-zinc-800 bg-[#09090B] p-1"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                    Posição na tela
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'top', label: 'Topo' },
                        { id: 'middle', label: 'Centro' },
                        { id: 'bottom', label: 'Inferior' },
                      ] as const
                    ).map((pos) => (
                      <button
                        key={pos.id}
                        type="button"
                        onClick={() =>
                          setSubtitleStyle((s) => ({
                            ...s,
                            position: pos.id as SubtitlePosition,
                          }))
                        }
                        className={`rounded-lg border py-1.5 text-xs font-medium transition-colors ${
                          subtitleStyle.position === pos.id
                            ? 'border-indigo-500 bg-indigo-500/15 text-indigo-300'
                            : 'border-zinc-800 bg-[#09090B] text-zinc-400'
                        }`}
                      >
                        {pos.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                    Animação da legenda
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'pop', label: 'Pop' },
                        { id: 'fade', label: 'Fade' },
                        { id: 'none', label: 'Nenhuma' },
                      ] as const
                    ).map((anim) => (
                      <button
                        key={anim.id}
                        type="button"
                        onClick={() =>
                          setSubtitleStyle((s) => ({
                            ...s,
                            animation: anim.id,
                          }))
                        }
                        className={`rounded-lg border py-1.5 text-xs font-medium transition-colors ${
                          (subtitleStyle.animation ?? 'pop') === anim.id
                            ? 'border-indigo-500 bg-indigo-500/15 text-indigo-300'
                            : 'border-zinc-800 bg-[#09090B] text-zinc-400'
                        }`}
                      >
                        {anim.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2.5 pt-1">
                  <label className="flex items-center justify-between text-xs text-zinc-300 cursor-pointer">
                    <span>Destaque palavra por palavra</span>
                    <input
                      type="checkbox"
                      checked={subtitleStyle.wordHighlight}
                      onChange={(e) =>
                        setSubtitleStyle((s) => ({
                          ...s,
                          wordHighlight: e.target.checked,
                        }))
                      }
                      className="accent-indigo-500 h-4 w-4"
                    />
                  </label>
                  <label className="flex items-center justify-between text-xs text-zinc-300 cursor-pointer">
                    <span>Caixa de fundo atrás do texto</span>
                    <input
                      type="checkbox"
                      checked={subtitleStyle.backgroundBox}
                      onChange={(e) =>
                        setSubtitleStyle((s) => ({
                          ...s,
                          backgroundBox: e.target.checked,
                        }))
                      }
                      className="accent-indigo-500 h-4 w-4"
                    />
                  </label>
                  <label className="flex items-center justify-between text-xs text-zinc-300 cursor-pointer">
                    <span>Texto em maiúsculas</span>
                    <input
                      type="checkbox"
                      checked={subtitleStyle.uppercase}
                      onChange={(e) =>
                        setSubtitleStyle((s) => ({
                          ...s,
                          uppercase: e.target.checked,
                        }))
                      }
                      className="accent-indigo-500 h-4 w-4"
                    />
                  </label>
                </div>
              </>
            )}

            {inspectorTab === 'transcript' && (
              <div className="space-y-3">
                <p className="text-xs text-zinc-400">
                  Corrija qualquer palavra abaixo e clique em Renderizar MP4 para atualizar as legendas do corte.
                </p>

                {clipSegments.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-4">
                    Nenhum segmento transcrito dentro deste intervalo.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {clipSegments.map((seg) => (
                      <div
                        key={seg.id}
                        className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-1.5"
                      >
                        <button
                          type="button"
                          onClick={() => seekToAbsolute(seg.start)}
                          className="font-mono text-[11px] text-indigo-400 hover:text-indigo-300 tabular-nums"
                        >
                          {formatTimecode(seg.start)} – {formatTimecode(seg.end)}
                        </button>
                        <textarea
                          rows={2}
                          value={seg.text}
                          onChange={(e) => {
                            const val = e.target.value;
                            setSegments((prev) =>
                              prev.map((item) =>
                                item.id === seg.id
                                  ? { ...item, text: val }
                                  : item
                              )
                            );
                          }}
                          className="w-full rounded bg-transparent text-xs text-zinc-200 focus:outline-none resize-none"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
