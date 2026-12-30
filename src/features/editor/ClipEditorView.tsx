import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpDown,
  AudioLines,
  Captions,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Coins,
  Copy,
  Crop,
  Crosshair,
  Download,
  Eye,
  FileText,
  Film,
  FlipHorizontal2,
  FlipVertical2,
  FolderPlus,
  Globe,
  GripVertical,
  Image as ImageIcon,
  Languages,
  Layers,
  Layout,
  Loader2,
  Maximize2,
  Menu,
  Mic,
  Minimize2,
  Move,
  Music,
  Palette,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Pencil,
  PictureInPicture2,
  Play,
  Plus,
  Redo2,
  RefreshCw,
  RotateCcw,
  Save,
  ScanFace,
  Scissors,
  Search,
  ShieldCheck,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Type,
  Undo2,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
  Waves,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  api,
  downloadFileFromApi,
  ExportCancelledError,
  formatTimecode,
  getMediaLibraryAssetUrl,
  getThumbnailUrl,
  isExportCancelledError,
  mediaLibraryApi,
  type LocalizationLanguageOption,
  type LocalizationProviderOption,
  type LocalizationVoiceProfileOption,
  type SfxLibraryClientItem,
} from '../../lib/api';
import { VoiceDubbingPanel } from '../localization/VoiceDubbingPanel';
import { CaptionTranslationPanel } from '../localization/CaptionTranslationPanel';
import { AiTitleGeneratorPanel } from './AiTitleGeneratorPanel';
import { CropStageOverlay } from './CropStageOverlay';
import { ExportSidebar, type ExportSidebarPayload } from './ExportSidebar';
import { MediaLibraryPanel, type SelectedTimelineMediaLayer } from './MediaLibraryPanel';
import { PipOverlayPanel, type PipVideoChoice } from './PipOverlayPanel';
import { BorderTransformControls } from './BorderTransformControls';
import { StageBorderOverlay } from './StageBorderOverlay';
import { StageAlignmentGuidesOverlay } from './StageAlignmentGuidesOverlay';
import {
  collectStageAlignBoxesFromContainer,
  computeStageAlignment,
  type StageAlignmentGuide,
} from './stageAlignmentUtils';
import {
  computePipBoxLayout,
  createDefaultClientPipOverlay,
  getCanvasAspectNumeric,
  getPipAspectNumeric,
  normalizePipHexColor,
  parsePipHexColor,
  resolvePipStreamUrl,
} from './pipOverlayUtils';
import {
  MEDIA_DND_MIME,
  computeComposedTimelineMetrics,
  computeCroppedInnerElementStyle,
  computeCroppedViewportBoxStyle,
  computeMainStageBoxLayout,
  computeTimelineOverlayBoxLayout,
  createDefaultAudioOverlayFromItem,
  createDefaultMediaOverlayFromItem,
  createDefaultSequenceItemFromItem,
  createEmptyMediaSequence,
  getCroppedMediaAspect,
  getTimelineLayerObjectPosition,
  getTimelineOverlayLayoutLabel,
  getTimelineSequenceLayoutLabel,
  resolveComposedPlaybackSegment,
  sanitizeClientMainBackground,
  sanitizeClientMainTransform,
  sanitizeClientMediaSequence,
} from './timelineMediaUtils';
import {
  resolveMainTransformAtTime,
  sanitizeMainTimeSegments,
} from '../../lib/mainTransformTimeline';
import { DynamicLayoutAnimationPanel } from './DynamicLayoutAnimationPanel';
import { AudioMuteZonesPanel } from './AudioMuteZonesPanel';
import {
  computeAudioMuteEnvelopeAtTime,
  createAudioMuteZoneAtCursor,
  makeAudioMuteZoneId,
} from './audioMuteZonesUtils';
import { SmartLayoutPanel } from './SmartLayoutPanel';
import {
  buildSplitScreenBaseAndSpecs,
  evaluateDynamicLayoutFrame,
  sanitizeDynamicLayoutAnimationConfig,
} from '../../lib/dynamicLayoutAnimation';
import {
  evaluatePipSwapFrame,
  fitBoxToAspectRatio,
  isPipSwapActive,
  isPipVisibleAtTime,
  materializePipSwapCustomStates,
  resolvePipPlaybackTimeSec,
  resolveSwapBoxAspectNumeric,
  sanitizePipSwapBoxConfig,
  sanitizePipVisibilityWindows,
} from '../../lib/pipSwapLayout';
import {
  computeCoverCropRect,
  resolveIntervalCompositionGeometry,
  resolveIntervalCompositionWithSpecs,
} from '../../lib/smartLayoutGeometry';
import {
  createDefaultClientCaptionTranslationConfig,
  createDefaultClientVoiceDubbingConfig,
  DEFAULT_LOCALIZATION_LANGUAGES,
  DEFAULT_VOICE_PROFILES,
  getLanguageShortTag,
} from '../localization/localizationDefaults';
import { AutoHookPanel } from '../autohook/AutoHookPanel';
import { AutoHookPreviewOverlay } from '../autohook/AutoHookPreviewOverlay';
import { buildClientAutoHookConfig } from '../autohook/autoHookPresets';
import { MotionGraphicsPanel } from '../motiongraphics/MotionGraphicsPanel';
import { MotionGraphicsPreviewOverlay } from '../motiongraphics/MotionGraphicsPreviewOverlay';
import { MotionGraphicsTimeline } from '../motiongraphics/MotionGraphicsTimeline';
import { buildClientMotionGraphicsConfig } from '../motiongraphics/motionGraphicsPresets';
import { SpeechCleanupPanel } from '../speechcleanup/SpeechCleanupPanel';
import {
  SpeechCleanupReviewEditor,
  type SpeechCleanupAction,
} from '../speechcleanup/SpeechCleanupReviewEditor';
import { buildClientSpeechCleanupConfig } from '../speechcleanup/speechCleanupPresets';
import { AiEmojiPanel } from '../aiemoji/AiEmojiPanel';
import {
  createDefaultClientAiEmojiConfig,
  sanitizeClientAiEmojiConfig,
} from '../aiemoji/aiEmojiPresets';
import { EnhanceAudioPanel } from '../enhanceaudio/EnhanceAudioPanel';
import { createDefaultClientEnhanceAudioConfig } from '../enhanceaudio/enhanceAudioPresets';
import { AutoSfxPanel } from '../autosfx/AutoSfxPanel';
import { SfxTimelineTrack } from '../autosfx/SfxTimelineTrack';
import { createDefaultClientAutoSfxConfig } from '../autosfx/autoSfxPresets';
import { AutoZoomPanel } from '../autozoom/AutoZoomPanel';
import { ZoomTimelineTrack } from '../autozoom/ZoomTimelineTrack';
import {
  createDefaultClientAutoZoomConfig,
  evaluateClientAutoZoomAtTime,
  resolveClientEffectiveKeyframes,
} from '../autozoom/autoZoomPresets';
import { AutoTransitionsPanel } from '../autotransitions/AutoTransitionsPanel';
import { TransitionsTimelineTrack } from '../autotransitions/TransitionsTimelineTrack';
import {
  createDefaultClientAutoTransitionConfig,
  evaluateClientAutoTransitionAtTime,
  getClientTransitionMeta,
  resolveClientEffectiveTransitionEvents,
} from '../autotransitions/autoTransitionsPresets';
import { AutoColorPanel, type ColorCompareMode } from '../autocolor/AutoColorPanel';
import { ColorTimelineTrack } from '../autocolor/ColorTimelineTrack';
import {
  buildClientCssColorFilter,
  createDefaultClientAutoColorConfig,
  resolveEffectiveClientColorState,
  sanitizeClientAdjustments,
  ZERO_CLIENT_COLOR_ADJUSTMENTS,
} from '../autocolor/autoColorPresets';
import {
  AUDIO_PRESET_LABELS,
  COLOR_PRESET_LABELS,
  resolveClientAudioPreset,
  resolveClientColorPreset,
  TALKING_TYPE_LABELS,
} from '../projects/talkingPresets';
import {
  SUBTITLE_PRESETS,
  type AiEmojiConfig,
  type AspectRatio,
  type AudioEnhancementPreset,
  type AutoColorAdjustments,
  type AutoColorConfig,
  type AutoColorMode,
  type AutoHookConfig,
  type AutoSfxConfig,
  type AutoSfxEvent,
  type AutoTransitionConfig,
  type AutoTransitionEvent,
  type AutoTransitionType,
  type AutoZoomConfig,
  type AutoZoomKeyframe,
  type AutoZoomMovementType,
  type BRollSuggestionMode,
  type CaptionTranslationConfig,
  type Clip,
  type ClipTitleGeneratorState,
  type ColorEnhancementPreset,
  type DubbedDialogueSegment,
  type DubbedSpeakerProfile,
  type EnhanceAudioConfig,
  type FramingMode,
  type GeneratedTitleSuggestion,
  type MediaCropRect,
  type MediaFile,
  type MediaLibraryItem,
  type MotionGraphicsConfig,
  type MotionGraphicsElement,
  type MusicLibraryTrack,
  type PipOverlayConfig,
  type PipSwapBoxAspectRatio,
  type PipSwapBoxConfig,
  type PipSwapCustomState,
  type SfxCategory,
  type SmartCropMode,
  type SpeechCleanupConfig,
  type SplitPersonSettings,
  type SplitScreenConfig,
  type SmartLayoutConfig,
  type SplitTrackKeyframe,
  type SubtitleEmojiItem,
  type SubtitlePosition,
  type SubtitleStyle,
  type TalkingEditClipMetadata,
  type TalkingExportCodec,
  type TalkingExportResolution,
  type TimelineAudioOverlayItem,
  type TimelineMainBackgroundConfig,
  type TimelineMainSourceConfig,
  type TimelineMainTransformConfig,
  type TimelineMediaOverlayItem,
  type TimelineMediaOverlayMode,
  type TimelineMediaSequenceConfig,
  type TimelineSequenceItem,
  type TitleToneMode,
  type Transcript,
  type TranscriptSegment,
  type TranscriptWord,
  type TranslatedCaptionSegment,
  type VoiceDubbingConfig,
} from '../../types/studio';

const SMART_CROP_MODES: Array<{ id: SmartCropMode; label: string }> = [
  { id: 'smart_dynamic', label: 'Smart Dynamic Crop' },
  { id: 'single_speaker', label: 'Single Speaker' },
  { id: 'multiple_speakers', label: 'Multiple Speakers' },
  { id: 'active_speaker', label: 'Active Speaker' },
  { id: 'manual', label: 'Manual Crop' },
];

function computeTalkingMetrics(segments: TalkingEditClipMetadata['smartCuts']['segments']) {
  let cutCount = 0;
  let savedSec = 0;
  for (const s of segments) {
    if (s.kind !== 'keep' && s.approved) {
      cutCount++;
      savedSec += Math.max(0, s.end - s.start);
    }
  }
  return { cutCount, savedSec: Number(savedSec.toFixed(2)) };
}

function buildBrollUrl(relativePath?: string): string | undefined {
  if (!relativePath) return undefined;
  const parts = relativePath.split('/');
  if (parts.length >= 3 && parts[0] === 'broll_assets') {
    return `/api/v1/broll/${parts[1]}/${parts[2]}`;
  }
  return undefined;
}

function buildCustomMusicUrl(relativePath?: string): string | undefined {
  if (!relativePath) return undefined;
  const parts = relativePath.split('/');
  if (parts.length >= 3 && parts[0] === 'music_library') {
    return `/api/v1/music/custom/${parts[1]}/${parts[2]}`;
  }
  return undefined;
}

const TIMELINE_HEIGHT_STORAGE_KEY = 'clipper-editor-timeline-height';
const DEFAULT_TIMELINE_HEIGHT_PX = 252;
const MIN_TIMELINE_HEIGHT_PX = 160;

type SelectedStageComponent =
  | { kind: 'main' }
  | { kind: 'main_border' }
  | { kind: 'autohook' }
  | { kind: 'motion_element'; id: string }
  | { kind: 'pip' }
  | { kind: 'pip_border' }
  | { kind: 'subtitle' };

type EditorClipboardItem =
  | { kind: 'overlay'; anchorId: string; item: TimelineMediaOverlayItem }
  | { kind: 'audio'; anchorId: string; item: TimelineAudioOverlayItem }
  | { kind: 'sequence'; edge: 'before' | 'after'; anchorId: string; item: TimelineSequenceItem }
  | { kind: 'motion_element'; item: MotionGraphicsElement }
  | { kind: 'autohook'; config: AutoHookConfig }
  | { kind: 'pip'; config: PipOverlayConfig };

interface EditorUndoSnapshot {
  mainSource: TimelineMainSourceConfig | null;
  mainTransform: TimelineMainTransformConfig | null;
  mainBackground: TimelineMainBackgroundConfig | null;
  startTime: number;
  endTime: number;
  framingMode: FramingMode;
  cropOffsetX: number;
  mediaOverlays: TimelineMediaOverlayItem[];
  audioOverlays: TimelineAudioOverlayItem[];
  audioMuteZones: import('../../types/studio').TimelineAudioMuteZone[];
  mediaSequence: TimelineMediaSequenceConfig;
  pipOverlay: PipOverlayConfig;
  autoHook: AutoHookConfig;
  motionGraphics: MotionGraphicsConfig;
  subtitleStyle: SubtitleStyle;
  manualCrop: MediaCropRect | null;
}

function makeEditorLayerId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

function cloneSnapshotValue<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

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

interface ClipEditorViewProps {
  clipId: string;
  onBack: (projectId?: string) => void;
  onClipUpdated: () => void;
  onOpenMobileMenu?: () => void;
  onOpenCreditsModal?: () => void;
}

export function ClipEditorView({
  clipId,
  onBack,
  onClipUpdated,
  onOpenMobileMenu,
  onOpenCreditsModal,
}: ClipEditorViewProps) {
  const [clip, setClip] = useState<Clip | null>(null);
  const [media, setMedia] = useState<MediaFile | null>(null);
  const [transcript, setTranscript] = useState<Transcript | null>(null);
  const [segments, setSegments] = useState<TranscriptSegment[]>([]);

  // Editable clip state
  const [title, setTitle] = useState('');
  const [titleSuggestions, setTitleSuggestions] = useState<string[]>([]);
  const [selectedTitleIndex, setSelectedTitleIndex] = useState(0);
  const [titleGenerator, setTitleGenerator] = useState<ClipTitleGeneratorState | null>(null);
  const [savingTitleOnly, setSavingTitleOnly] = useState(false);
  const [startTime, setStartTime] = useState(0);
  const [endTime, setEndTime] = useState(10);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('9:16');
  const [framingMode, setFramingMode] = useState<FramingMode>('smart_layout');
  const [smartCropMode, setSmartCropMode] = useState<SmartCropMode>('smart_dynamic');
  const [cropOffsetX, setCropOffsetX] = useState(0.5);
  const [splitScreen, setSplitScreen] = useState<SplitScreenConfig>(
    createDefaultSplitScreen
  );
  const [smartLayout, setSmartLayout] = useState<SmartLayoutConfig>({
    enabled: true,
    preset: 'auto',
    camera: { x: 0.68, y: 0.58, width: 0.29, height: 0.39 },
    webcamRatio: 0.4,
    speakerTopRatio: 0.45,
    transitionDurationSec: 0.35,
    minDwellSec: 2.0,
    hysteresisMargin: 0.14,
    primaryFocus: 'auto',
    intervals: [{ start: 0, end: 10, mode: 'single_speaker' }],
    autoDetected: false,
  });
  const [subtitleStyle, setSubtitleStyle] = useState<SubtitleStyle>(
    SUBTITLE_PRESETS[0].style
  );
  const [talkingEdit, setTalkingEdit] = useState<TalkingEditClipMetadata | null>(
    null
  );
  const [autoHook, setAutoHook] = useState<AutoHookConfig>(() =>
    buildClientAutoHookConfig('classic', { enabled: false })
  );
  const [favoriteHookHeadlines, setFavoriteHookHeadlines] = useState<string[]>([]);
  const [generatingHookSuggestions, setGeneratingHookSuggestions] = useState(false);
  const [analyzingHookPosition, setAnalyzingHookPosition] = useState(false);
  const [showHookFaceGuide, setShowHookFaceGuide] = useState(true);
  const [pinHookPreview, setPinHookPreview] = useState(true);
  const [hookPreviewIntroUrl, setHookPreviewIntroUrl] = useState<string | null>(null);
  const [motionGraphics, setMotionGraphics] = useState<MotionGraphicsConfig>(() =>
    buildClientMotionGraphicsConfig({ enabled: false })
  );
  const [selectedMotionId, setSelectedMotionId] = useState<string | null>(null);
  const [analyzingMotion, setAnalyzingMotion] = useState(false);
  const [speechCleanup, setSpeechCleanup] = useState<SpeechCleanupConfig>(() =>
    buildClientSpeechCleanupConfig(30)
  );
  const [applyingCleanup, setApplyingCleanup] = useState(false);
  const [cleanupProgressPct, setCleanupProgressPct] = useState(0);
  const [cleanupProgressMsg, setCleanupProgressMsg] = useState('');
  const [loadingCleanupAction, setLoadingCleanupAction] = useState(false);
  const [cleanupTranscriptText, setCleanupTranscriptText] = useState<{
    originalText: string;
    cleanedText: string;
  } | null>(null);
  const [aiEmojiConfig, setAiEmojiConfig] = useState<AiEmojiConfig>(() =>
    createDefaultClientAiEmojiConfig({ enabled: false })
  );
  const [generatingAiEmojis, setGeneratingAiEmojis] = useState(false);
  const [clearingAiEmojis, setClearingAiEmojis] = useState(false);
  const [enhanceAudio, setEnhanceAudio] = useState<EnhanceAudioConfig>(() =>
    createDefaultClientEnhanceAudioConfig()
  );
  const [abAudioMode, setAbAudioMode] = useState<'enhanced' | 'original'>('enhanced');
  const [processingEnhanceAudio, setProcessingEnhanceAudio] = useState(false);
  const [enhanceProgressPct, setEnhanceProgressPct] = useState(0);
  const [enhanceProgressMsg, setEnhanceProgressMsg] = useState('');
  const [audioBackends, setAudioBackends] = useState<{
    ffmpeg_adaptive: boolean;
    rnnoise: boolean;
    deepfilternet: boolean;
  }>({ ffmpeg_adaptive: true, rnnoise: false, deepfilternet: false });
  const [musicTracks, setMusicTracks] = useState<MusicLibraryTrack[]>([]);
  const [compareView, setCompareView] = useState<'after' | 'before'>('after');
  const [previewingMusic, setPreviewingMusic] = useState(false);
  const [uploadingBrollId, setUploadingBrollId] = useState<string | null>(null);
  const [uploadingCustomMusic, setUploadingCustomMusic] = useState(false);
  const [autoSfx, setAutoSfx] = useState<AutoSfxConfig>(() =>
    createDefaultClientAutoSfxConfig()
  );
  const [sfxLibrary, setSfxLibrary] = useState<SfxLibraryClientItem[]>([]);
  const [selectedSfxId, setSelectedSfxId] = useState<string | null>(null);
  const [generatingAutoSfx, setGeneratingAutoSfx] = useState(false);
  const [sfxProgressPct, setSfxProgressPct] = useState(0);
  const [sfxProgressMsg, setSfxProgressMsg] = useState('');
  const [sfxSeed, setSfxSeed] = useState(1);
  const [renderingSfxPreview, setRenderingSfxPreview] = useState(false);
  const [sfxPreviewActive, setSfxPreviewActive] = useState(false);
  const [sfxPreviewUrl, setSfxPreviewUrl] = useState<string | null>(null);
  const [playingSoloSfxId, setPlayingSoloSfxId] = useState<string | null>(null);
  const [uploadingSfx, setUploadingSfx] = useState(false);
  const [autoZoom, setAutoZoom] = useState<AutoZoomConfig>(() =>
    createDefaultClientAutoZoomConfig()
  );
  const [selectedZoomId, setSelectedZoomId] = useState<string | null>(null);
  const [generatingAutoZoom, setGeneratingAutoZoom] = useState(false);
  const [zoomProgressPct, setZoomProgressPct] = useState(0);
  const [zoomProgressMsg, setZoomProgressMsg] = useState('');
  const [zoomSeed, setZoomSeed] = useState(1);
  const [pickingZoomFocus, setPickingZoomFocus] = useState(false);
  const [dragZoomFocus, setDragZoomFocus] = useState<{
    keyframeId: string;
    focusX: number;
    focusY: number;
  } | null>(null);
  const [autoTransitions, setAutoTransitions] = useState<AutoTransitionConfig>(() =>
    createDefaultClientAutoTransitionConfig()
  );
  const [selectedTransitionId, setSelectedTransitionId] = useState<string | null>(null);
  const [generatingAutoTransitions, setGeneratingAutoTransitions] = useState(false);
  const [applyingAllTransitions, setApplyingAllTransitions] = useState(false);
  const [transitionsProgressPct, setTransitionsProgressPct] = useState(0);
  const [transitionsProgressMsg, setTransitionsProgressMsg] = useState('');
  const [applyAllTransitionsMsg, setApplyAllTransitionsMsg] = useState<string | null>(null);
  const [autoColor, setAutoColor] = useState<AutoColorConfig>(() =>
    createDefaultClientAutoColorConfig()
  );
  const [selectedColorSegmentId, setSelectedColorSegmentId] = useState<string | null>(null);
  const [analyzingAutoColor, setAnalyzingAutoColor] = useState(false);
  const [colorProgressPct, setColorProgressPct] = useState(0);
  const [colorProgressMsg, setColorProgressMsg] = useState('');
  const [applyingAllColors, setApplyingAllColors] = useState(false);
  const [applyAllColorsMsg, setApplyAllColorsMsg] = useState<string | null>(null);
  const [colorSplitActive, setColorSplitActive] = useState(false);
  const [colorSplitPct, setColorSplitPct] = useState(50);
  const [draggingColorSplit, setDraggingColorSplit] = useState(false);
  const [localizationLanguages, setLocalizationLanguages] = useState<LocalizationLanguageOption[]>(
    () => DEFAULT_LOCALIZATION_LANGUAGES
  );
  const [localizationVoiceProfiles, setLocalizationVoiceProfiles] = useState<
    LocalizationVoiceProfileOption[]
  >(() => DEFAULT_VOICE_PROFILES);
  const [translationProviders, setTranslationProviders] = useState<LocalizationProviderOption[]>([]);
  const [voiceProviders, setVoiceProviders] = useState<LocalizationProviderOption[]>([]);
  const [voiceDubbing, setVoiceDubbing] = useState<VoiceDubbingConfig>(() =>
    createDefaultClientVoiceDubbingConfig()
  );
  const [generatingVoiceDubbing, setGeneratingVoiceDubbing] = useState(false);
  const [dubbingProgressPct, setDubbingProgressPct] = useState(0);
  const [dubbingProgressMsg, setDubbingProgressMsg] = useState('');
  const [dubAbMode, setDubAbMode] = useState<'dubbed' | 'original'>('dubbed');
  const [captionTranslation, setCaptionTranslation] = useState<CaptionTranslationConfig>(() =>
    createDefaultClientCaptionTranslationConfig()
  );
  const [generatingCaptionTranslation, setGeneratingCaptionTranslation] = useState(false);
  const [captionProgressPct, setCaptionProgressPct] = useState(0);
  const [captionProgressMsg, setCaptionProgressMsg] = useState('');
  const [bilingualPreview, setBilingualPreview] = useState(false);
  const [savingLocalizedVersion, setSavingLocalizedVersion] = useState(false);
  const [exportSidebarOpen, setExportSidebarOpen] = useState(false);
  const [exportProgressPct, setExportProgressPct] = useState(0);
  const [exportProgressMsg, setExportProgressMsg] = useState('');
  const [exportSuccessMsg, setExportSuccessMsg] = useState<string | null>(null);
  const [exportCancelledMsg, setExportCancelledMsg] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [cancellingExport, setCancellingExport] = useState(false);
  const exportAbortControllerRef = useRef<AbortController | null>(null);
  const exportTaskKeyRef = useRef<string | null>(null);
  const exportRunIdRef = useRef(0);
  const audioPreviewRef = useRef<HTMLAudioElement | null>(null);
  const enhancedAudioRef = useRef<HTMLAudioElement | null>(null);
  const dubAudioRef = useRef<HTMLAudioElement | null>(null);
  const sfxMixAudioRef = useRef<HTMLAudioElement | null>(null);
  const sfxSoloAudioRef = useRef<HTMLAudioElement | null>(null);
  const subtitleCarouselRef = useRef<HTMLDivElement | null>(null);
  const beforeCompareVideoRef = useRef<HTMLVideoElement | null>(null);
  const pipVideoRef = useRef<HTMLVideoElement | null>(null);
  const pipPreviewContainerRef = useRef<HTMLDivElement | null>(null);
  const [pipOverlay, setPipOverlay] = useState<PipOverlayConfig>(() =>
    createDefaultClientPipOverlay()
  );
  const [uploadingPip, setUploadingPip] = useState(false);
  const [pipUploadProgress, setPipUploadProgress] = useState(0);
  const [pipAnimTimeSec, setPipAnimTimeSec] = useState(0);
  const pipAnimClockRef = useRef(0);
  const pipAnimLastTickRef = useRef<number | null>(null);
  const [pipCustomEditState, setPipCustomEditState] = useState<'auto' | 'A' | 'B'>('A');
  const [dynamicAnimRelSec, setDynamicAnimRelSec] = useState(0);
  const latestRelPlayheadRef = useRef(0);
  const [mediaLibraryItems, setMediaLibraryItems] = useState<MediaLibraryItem[]>([]);
  const [loadingMediaLibrary, setLoadingMediaLibrary] = useState(false);
  const [uploadingMediaLibrary, setUploadingMediaLibrary] = useState(false);
  const [mediaLibraryUploadPct, setMediaLibraryUploadPct] = useState(0);
  const [mediaOverlays, setMediaOverlays] = useState<TimelineMediaOverlayItem[]>([]);
  const [audioOverlays, setAudioOverlays] = useState<TimelineAudioOverlayItem[]>([]);
  const [audioMuteZones, setAudioMuteZones] = useState<
    import('../../types/studio').TimelineAudioMuteZone[]
  >([]);
  const [selectedMuteZoneId, setSelectedMuteZoneId] = useState<string | null>(null);
  const [mediaSequence, setMediaSequence] = useState<TimelineMediaSequenceConfig>(
    createEmptyMediaSequence
  );
  const [selectedMediaLayer, setSelectedMediaLayer] =
    useState<SelectedTimelineMediaLayer | null>(null);
  const [preferMainLayout, setPreferMainLayout] = useState(false);
  const [selectedStageComponent, setSelectedStageComponent] =
    useState<SelectedStageComponent | null>(null);
  const [clipboardItem, setClipboardItem] = useState<EditorClipboardItem | null>(null);
  const [shortcutToast, setShortcutToast] = useState<string | null>(null);
  const shortcutToastTimerRef = useRef<number | null>(null);
  const [pendingSequenceEdge, setPendingSequenceEdge] = useState<'before' | 'after' | null>(
    null
  );
  const [replacingOverlayId, setReplacingOverlayId] = useState<string | null>(null);
  const [mainSource, setMainSource] = useState<TimelineMainSourceConfig | null>(null);
  const [mainTransform, setMainTransform] = useState<TimelineMainTransformConfig | null>(null);
  const [mainBackground, setMainBackground] = useState<TimelineMainBackgroundConfig | null>(null);
  const [uploadingMainBgImage, setUploadingMainBgImage] = useState(false);
  const mainBgFileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadingMainBorderImage, setUploadingMainBorderImage] = useState(false);
  const mainBorderFileInputRef = useRef<HTMLInputElement | null>(null);
  const [mainBorderMode, setMainBorderMode] = useState<'color' | 'png'>('color');
  const [mainBorderColorInput, setMainBorderColorInput] = useState('#FFFFFF');
  const [uploadingPipBorderImage, setUploadingPipBorderImage] = useState(false);
  const [manualCrop, setManualCrop] = useState<MediaCropRect | null>(null);
  const [cropEditorTarget, setCropEditorTarget] = useState<
    | { kind: 'main' }
    | { kind: 'main_segment'; id: string }
    | { kind: 'pip' }
    | { kind: 'overlay'; id: string }
    | { kind: 'sequence'; edge: 'before' | 'after'; id: string }
    | null
  >(null);
  const [composedTimeSec, setComposedTimeSec] = useState(0);
  const [stageAlignmentGuides, setStageAlignmentGuides] = useState<
    StageAlignmentGuide[]
  >([]);
  const sequenceVideoRef = useRef<HTMLVideoElement | null>(null);
  const overlayVideoRefs = useRef<Record<string, HTMLVideoElement | null>>({});
  const audioOverlayRefs = useRef<Record<string, HTMLAudioElement | null>>({});
  const mediaOverlayTrackRef = useRef<HTMLDivElement | null>(null);
  const mediaAudioTrackRef = useRef<HTMLDivElement | null>(null);
  const muteZonesTrackRef = useRef<HTMLDivElement | null>(null);
  const muteAudioCtxRef = useRef<AudioContext | null>(null);
  const muteFilterNodesRef = useRef<
    WeakMap<HTMLMediaElement, { ctx: AudioContext; filter: BiquadFilterNode }>
  >(new WeakMap());
  const mainSequenceRowRef = useRef<HTMLDivElement | null>(null);
  const mainTrackRowRef = useRef<HTMLDivElement | null>(null);
  const layerRowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const audioRowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [layerDragState, setLayerDragState] = useState<{
    kind: 'overlay' | 'audio' | 'main' | 'sequence';
    id: string;
    edge?: 'before' | 'after';
    targetVisualIdx: number;
    mainDropZone?: 'before' | 'swap' | 'after';
    promoteToOverlay?: boolean;
  } | null>(null);
  const [timelineSnapGuideSec, setTimelineSnapGuideSec] = useState<number | null>(null);
  const [mediaTrackDropEdge, setMediaTrackDropEdge] = useState<
    'overlay' | 'before' | 'after' | 'audio' | null
  >(null);
  const undoStackRef = useRef<EditorUndoSnapshot[]>([]);
  const redoStackRef = useRef<EditorUndoSnapshot[]>([]);
  const [historyCounts, setHistoryCounts] = useState<{ undo: number; redo: number }>({
    undo: 0,
    redo: 0,
  });

  // UI state
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<
    | 'trim'
    | 'pip'
    | 'media'
    | 'titles'
    | 'autohook'
    | 'motion'
    | 'cleanup'
    | 'audio'
    | 'mute_zones'
    | 'dubbing'
    | 'caption_translation'
    | 'sfx'
    | 'zoom'
    | 'transitions'
    | 'autocolor'
    | 'talking'
    | 'subtitles'
    | 'transcript'
  >('trim');
  const [previewMode, setPreviewMode] = useState<'live' | 'rendered'>('live');
  const [showTimeline, setShowTimeline] = useState(true);
  const [showTrimTrack, setShowTrimTrack] = useState(false);
  const [timelineZoom, setTimelineZoom] = useState(1);
  const [timelineHeightPx, setTimelineHeightPx] = useState<number>(() => {
    if (typeof window === 'undefined') return DEFAULT_TIMELINE_HEIGHT_PX;
    try {
      const saved = Number(window.localStorage.getItem(TIMELINE_HEIGHT_STORAGE_KEY));
      if (Number.isFinite(saved) && saved >= MIN_TIMELINE_HEIGHT_PX) {
        return Math.min(560, Math.round(saved));
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_TIMELINE_HEIGHT_PX;
  });
  const [resizingTimeline, setResizingTimeline] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [transcriptSearchOpen, setTranscriptSearchOpen] = useState(false);
  const [transcriptSearch, setTranscriptSearch] = useState('');
  const [editingTranscriptSegId, setEditingTranscriptSegId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [exporting, setExporting] = useState(false);
  const pendingBaselineSyncRef = useRef(true);
  const lastSavedClipSnapshotRef = useRef('');
  const lastSavedSegmentsSnapshotRef = useRef('');
  const saveInFlightRef = useRef<Promise<Clip | null> | null>(null);
  const [detectingSplit, setDetectingSplit] = useState(false);
  const [regeneratingTitles, setRegeneratingTitles] = useState(false);
  const [applyingSmartCrop, setApplyingSmartCrop] = useState(false);
  const [selectingCamera, setSelectingCamera] = useState(false);

  // Player & Timeline state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const bottomVideoRef = useRef<HTMLVideoElement | null>(null);
  const rightVideoRef = useRef<HTMLVideoElement | null>(null);
  const fourthVideoRef = useRef<HTMLVideoElement | null>(null);
  const timelineRef = useRef<HTMLDivElement | null>(null);
  const cameraSelectionStart = useRef<{ x: number; y: number } | null>(null);
  const userDrewCameraRef = useRef(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [draggingHandle, setDraggingHandle] = useState<'start' | 'end' | null>(
    null
  );
  const [filmstripFrames, setFilmstripFrames] = useState<string[]>([]);
  const [clipFilmstripFrames, setClipFilmstripFrames] = useState<string[]>([]);

  const loadData = useCallback(async () => {
    pendingBaselineSyncRef.current = true;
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
      setTitleGenerator(data.clip.titleGenerator ?? null);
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
      userDrewCameraRef.current = false;
      setSmartLayout(data.clip.smartLayout ?? {
        enabled: true,
        preset: 'auto',
        camera: { x: 0.68, y: 0.58, width: 0.29, height: 0.39 },
        webcamRatio: 0.4,
        speakerTopRatio: 0.45,
        transitionDurationSec: 0.35,
        minDwellSec: 3.0,
        hysteresisMargin: 0.15,
        primaryFocus: 'auto',
        intervals: [{ start: 0, end: data.clip.endTime - data.clip.startTime, mode: 'webcam_gameplay' }],
        autoDetected: false,
      });
      setSubtitleStyle(data.clip.subtitleStyle);
      setTalkingEdit(data.clip.talkingEdit ?? null);
      setAutoHook(
        data.clip.autoHook
          ? buildClientAutoHookConfig(data.clip.autoHook.styleId, data.clip.autoHook)
          : buildClientAutoHookConfig('classic', {
              enabled: false,
              headlineText: data.clip.title,
            })
      );
      setMotionGraphics(
        data.clip.motionGraphics
          ? buildClientMotionGraphicsConfig(data.clip.motionGraphics)
          : buildClientMotionGraphicsConfig({
              enabled: Boolean(data.clip.enhancements?.motionGraphics),
            })
      );
      setSelectedMotionId(data.clip.motionGraphics?.elements?.[0]?.id ?? null);
      const loadedDur = Math.max(1, data.clip.endTime - data.clip.startTime);
      setSpeechCleanup(
        data.clip.speechCleanup
          ? buildClientSpeechCleanupConfig(loadedDur, data.clip.speechCleanup)
          : buildClientSpeechCleanupConfig(loadedDur, {
              enabled: Boolean(data.clip.enhancements?.speechCleanup),
              audioNoiseCleanup: Boolean(data.clip.enhancements?.speechCleanup),
              audioNoiseMode:
                data.clip.enhancements?.speechCleanupMode ?? 'pauses_and_noise',
            })
      );
      setCleanupTranscriptText(null);
      setAiEmojiConfig(
        data.clip.aiEmojiConfig
          ? sanitizeClientAiEmojiConfig(data.clip.aiEmojiConfig)
          : createDefaultClientAiEmojiConfig({
              enabled: Boolean(data.clip.enhancements?.aiEmojis),
            })
      );
      const loadedEnhance = data.clip.enhanceAudio
        ? createDefaultClientEnhanceAudioConfig(data.clip.enhanceAudio)
        : createDefaultClientEnhanceAudioConfig({
            enabled: Boolean(data.clip.enhancements?.enhanceAudio),
          });
      setEnhanceAudio(loadedEnhance);
      setAbAudioMode(
        loadedEnhance.enabled && loadedEnhance.cachedRelativePath ? 'enhanced' : 'original'
      );
      const loadedSfx = data.clip.autoSfx
        ? createDefaultClientAutoSfxConfig(data.clip.autoSfx)
        : createDefaultClientAutoSfxConfig({
            enabled: Boolean(data.clip.enhancements?.autoSfx),
          });
      setAutoSfx(loadedSfx);
      const initialSfxEvents =
        loadedSfx.hasPendingDraft && loadedSfx.draftEvents?.length
          ? loadedSfx.draftEvents
          : loadedSfx.events;
      setSelectedSfxId(initialSfxEvents[0]?.id ?? null);
      setSfxPreviewActive(false);
      setSfxPreviewUrl(
        loadedSfx.previewCacheHash
          ? `/api/v1/clips/${data.clip.id}/auto-sfx/preview-stream?v=${encodeURIComponent(loadedSfx.previewCacheHash)}`
          : null
      );
      const loadedZoom = data.clip.autoZoom
        ? createDefaultClientAutoZoomConfig(data.clip.autoZoom)
        : createDefaultClientAutoZoomConfig({
            enabled: Boolean(data.clip.enhancements?.autoZoom),
          });
      setAutoZoom(loadedZoom);
      const initialZoomKeyframes =
        loadedZoom.hasPendingDraft && loadedZoom.draftKeyframes?.length
          ? loadedZoom.draftKeyframes
          : loadedZoom.keyframes;
      setSelectedZoomId(initialZoomKeyframes[0]?.id ?? null);
      const loadedTransitions = data.clip.autoTransitions
        ? createDefaultClientAutoTransitionConfig(data.clip.autoTransitions)
        : createDefaultClientAutoTransitionConfig({
            enabled: Boolean(data.clip.enhancements?.autoTransitions),
          });
      setAutoTransitions(loadedTransitions);
      const initialTransitionEvents =
        loadedTransitions.hasPendingDraft && loadedTransitions.draftEvents?.length
          ? loadedTransitions.draftEvents
          : loadedTransitions.events;
      setSelectedTransitionId(initialTransitionEvents[0]?.id ?? null);
      const loadedAutoColor = data.clip.autoColor
        ? createDefaultClientAutoColorConfig(data.clip.autoColor)
        : createDefaultClientAutoColorConfig({
            enabled: Boolean(data.clip.enhancements?.autoColorCorrection),
          });
      setAutoColor(loadedAutoColor);
      setSelectedColorSegmentId(loadedAutoColor.segments[0]?.id ?? null);
      const loadedVoiceDubbing = data.clip.voiceDubbing
        ? createDefaultClientVoiceDubbingConfig(data.clip.voiceDubbing)
        : createDefaultClientVoiceDubbingConfig({
            enabled: Boolean(data.clip.enhancements?.voiceDubbing),
            targetLanguage: data.clip.enhancements?.voiceDubbingLanguage || 'en-US',
          });
      setVoiceDubbing(loadedVoiceDubbing);
      setDubAbMode(
        loadedVoiceDubbing.previewAudioRelPath &&
          (loadedVoiceDubbing.enabled || loadedVoiceDubbing.hasPendingDraft)
          ? 'dubbed'
          : 'original'
      );
      const loadedCaptionTranslation = data.clip.captionTranslation
        ? createDefaultClientCaptionTranslationConfig(data.clip.captionTranslation)
        : createDefaultClientCaptionTranslationConfig({
            enabled: Boolean(data.clip.enhancements?.captionTranslation),
            targetLanguage: data.clip.enhancements?.captionTranslationLanguage || 'en-US',
          });
      setCaptionTranslation(loadedCaptionTranslation);
      setPipOverlay(createDefaultClientPipOverlay(data.clip.pipOverlay));
      setMainSource(data.clip.mainSource ?? null);
      setMainTransform(data.clip.mainTransform ?? null);
      setMainBackground(data.clip.mainBackground ?? null);
      setManualCrop(data.clip.manualCrop ?? null);
      setCropEditorTarget(null);
      const loadedOverlays = Array.isArray(data.clip.mediaOverlays)
        ? data.clip.mediaOverlays
        : [];
      const loadedAudios = Array.isArray(data.clip.audioOverlays)
        ? data.clip.audioOverlays
        : [];
      const loadedMuteZones = Array.isArray(data.clip.audioMuteZones)
        ? data.clip.audioMuteZones
        : [];
      const loadedSeq = sanitizeClientMediaSequence(data.clip.mediaSequence);
      setMediaOverlays(loadedOverlays);
      setAudioOverlays(loadedAudios);
      setAudioMuteZones(loadedMuteZones);
      setSelectedMuteZoneId(null);
      setMediaSequence(loadedSeq);
      setSelectedMediaLayer(null);
      setPreferMainLayout(false);
      setSelectedStageComponent(null);
      setClipboardItem(null);
      undoStackRef.current = [];
      redoStackRef.current = [];
      setHistoryCounts({ undo: 0, redo: 0 });
      setPendingSequenceEdge(null);
      setReplacingOverlayId(null);
      const loadedMetrics = computeComposedTimelineMetrics(loadedDur, loadedSeq);
      setComposedTimeSec(loadedMetrics.beforeDuration);

      if (data.clip.talkingEdit) {
        setInspectorTab('talking');
      }
      setCurrentTime(data.clip.startTime);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar corte.');
    } finally {
      setLoading(false);
    }
  }, [clipId]);

  useEffect(() => {
    const projectId = clip?.projectId;
    if (!projectId) {
      setMediaLibraryItems([]);
      return;
    }
    let cancelled = false;
    setLoadingMediaLibrary(true);
    void mediaLibraryApi
      .list(projectId)
      .then((res) => {
        if (!cancelled) {
          setMediaLibraryItems(res.items ?? []);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoadingMediaLibrary(false);
      });
    return () => {
      cancelled = true;
    };
  }, [clip?.projectId]);

  useEffect(() => {
    void loadData();
    void api.music
      .listLibrary()
      .then((res) => setMusicTracks(res.tracks ?? []))
      .catch(() => undefined);
    void api.sfx
      .listLibrary()
      .then((res) => setSfxLibrary(res.items ?? []))
      .catch(() => undefined);
    void api.enhanceAudio
      .listBackends()
      .then((res) => {
        if (res.backends) setAudioBackends(res.backends);
      })
      .catch(() => undefined);
    void api.settings
      .get()
      .then((res) => setFavoriteHookHeadlines(res.settings.favoriteHookHeadlines ?? []))
      .catch(() => undefined);
    void api.localization
      .getCatalog()
      .then((res) => {
        if (res.languages?.length) setLocalizationLanguages(res.languages);
        if (res.voiceProfiles?.length) setLocalizationVoiceProfiles(res.voiceProfiles);
        if (res.translationProviders) setTranslationProviders(res.translationProviders);
        if (res.voiceProviders) setVoiceProviders(res.voiceProviders);
      })
      .catch(() => undefined);
    return () => {
      audioPreviewRef.current?.pause();
      enhancedAudioRef.current?.pause();
      dubAudioRef.current?.pause();
      sfxMixAudioRef.current?.pause();
      sfxSoloAudioRef.current?.pause();
    };
  }, [loadData]);

  const effectiveMainMedia = useMemo(() => {
    const matchedOrigLib = media
      ? mediaLibraryItems.find((it) => it.relativePath === media.relativePath)
      : undefined;
    if (
      mainSource &&
      mainSource.relativePath &&
      (!media || mainSource.relativePath !== media.relativePath)
    ) {
      const matchedSwapLib = mediaLibraryItems.find(
        (it) =>
          (mainSource.libraryItemId && it.id === mainSource.libraryItemId) ||
          it.relativePath === mainSource.relativePath
      );
      return {
        isSwapped: true,
        kind: mainSource.kind,
        relativePath: mainSource.relativePath,
        originalFilename: mainSource.originalFilename,
        streamUrl:
          getMediaLibraryAssetUrl(mainSource.relativePath, media?.id) ??
          (media ? `/api/v1/media/${media.id}/stream` : ''),
        width: mainSource.srcWidth ?? matchedSwapLib?.width ?? media?.width ?? 1920,
        height: mainSource.srcHeight ?? matchedSwapLib?.height ?? media?.height ?? 1080,
        durationSec:
          mainSource.durationSec ??
          matchedSwapLib?.durationSec ??
          (mainSource.kind === 'image'
            ? Math.max(5, endTime - startTime)
            : media?.durationSec ?? 10),
        hasAudio:
          mainSource.hasAudio ??
          matchedSwapLib?.hasAudio ??
          mainSource.kind === 'video',
        muted: Boolean(mainSource.muted),
        volume: mainSource.volume ?? 1,
        fitMode: mainSource.fitMode ?? ('cover' as const),
        thumbnailRelativePath: matchedSwapLib?.thumbnailRelativePath,
        projectId: media?.projectId,
      };
    }
    return {
      isSwapped: false,
      kind: 'video' as const,
      relativePath: media?.relativePath ?? '',
      originalFilename: media?.originalFilename ?? 'Vídeo original',
      streamUrl: media ? `/api/v1/media/${media.id}/stream` : '',
      width: media?.width ?? 1920,
      height: media?.height ?? 1080,
      durationSec: media?.durationSec ?? 10,
      hasAudio: Boolean(media?.hasAudio ?? true),
      muted: Boolean(mainSource?.muted),
      volume: 1,
      fitMode: mainSource?.fitMode ?? ('cover' as const),
      thumbnailRelativePath:
        matchedOrigLib?.thumbnailRelativePath ?? media?.thumbnailRelativePath,
      projectId: media?.projectId,
    };
  }, [mainSource, media, mediaLibraryItems, startTime, endTime]);

  const effectiveMainDurationSec = Math.max(0.5, effectiveMainMedia.durationSec);

  const hasMainTimeSegments = Boolean(mainTransform?.timeSegments?.length);
  const mainClipDurSec = Math.max(1, endTime - startTime);
  const mainRelPlayheadSec = useMemo(() => {
    const raw =
      isPlaying &&
      (hasMainTimeSegments ||
        (pipOverlay.enabled &&
          (pipOverlay.animationEnabled || pipOverlay.visibilityWindowEnabled)))
        ? pipAnimTimeSec
        : Math.max(0, currentTime - startTime);
    return Math.max(0, raw);
  }, [
    isPlaying,
    hasMainTimeSegments,
    pipOverlay.enabled,
    pipOverlay.animationEnabled,
    pipOverlay.visibilityWindowEnabled,
    pipAnimTimeSec,
    currentTime,
    startTime,
  ]);

  const resolvedMainAtPlayhead = useMemo(
    () =>
      resolveMainTransformAtTime(mainTransform, mainRelPlayheadSec, mainClipDurSec),
    [mainTransform, mainRelPlayheadSec, mainClipDurSec]
  );
  const activeMainTimeSegment = resolvedMainAtPlayhead.activeSegment;
  const effectiveMainCrop = resolvedMainAtPlayhead.activeSegmentCrop ?? manualCrop;

  const mainStageBoxLayout = useMemo(
    () =>
      computeMainStageBoxLayout({
        transform: resolvedMainAtPlayhead.transform,
        aspectRatio,
        mediaWidth: effectiveMainMedia.width,
        mediaHeight: effectiveMainMedia.height,
        manualCrop: effectiveMainCrop,
        framingMode,
        fallbackFitMode: effectiveMainMedia.fitMode,
      }),
    [
      resolvedMainAtPlayhead.transform,
      aspectRatio,
      effectiveMainMedia.width,
      effectiveMainMedia.height,
      effectiveMainMedia.fitMode,
      effectiveMainCrop,
      framingMode,
    ]
  );

  const hasCustomMainBackground = Boolean(
    mainBackground && mainBackground.type !== 'none'
  );

  const mainBgImageUrl = useMemo(() => {
    if (mainBackground?.type !== 'image' || !mainBackground.imageRelativePath) {
      return undefined;
    }
    return getMediaLibraryAssetUrl(mainBackground.imageRelativePath, media?.id);
  }, [mainBackground, media?.id]);

  const mainBorderImageUrl = useMemo(() => {
    if (!mainTransform?.borderImageRelativePath) {
      return undefined;
    }
    return getMediaLibraryAssetUrl(mainTransform.borderImageRelativePath, media?.id);
  }, [mainTransform?.borderImageRelativePath, media?.id]);

  useEffect(() => {
    setMainBorderColorInput(normalizePipHexColor(mainTransform?.borderColor, '#FFFFFF'));
  }, [mainTransform?.borderColor]);

  useEffect(() => {
    if (mainTransform?.borderImageRelativePath) {
      setMainBorderMode('png');
    }
  }, [mainTransform?.borderImageRelativePath]);

  const pipBorderImageUrl = useMemo(() => {
    if (!pipOverlay.borderImageRelativePath) {
      return undefined;
    }
    return getMediaLibraryAssetUrl(pipOverlay.borderImageRelativePath, media?.id);
  }, [pipOverlay.borderImageRelativePath, media?.id]);

  useEffect(() => {
    if (!media?.id) {
      setFilmstripFrames([]);
      return;
    }
    if (effectiveMainMedia.kind === 'image') {
      setFilmstripFrames(effectiveMainMedia.streamUrl ? [effectiveMainMedia.streamUrl] : []);
      return;
    }
    let cancelled = false;
    void api.media
      .getFilmstrip(media.id, {
        count: 12,
        relativePath: effectiveMainMedia.isSwapped
          ? effectiveMainMedia.relativePath
          : undefined,
      })
      .then((res) => {
        if (!cancelled && Array.isArray(res.frames)) {
          setFilmstripFrames(res.frames);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [
    media?.id,
    effectiveMainMedia.isSwapped,
    effectiveMainMedia.kind,
    effectiveMainMedia.relativePath,
    effectiveMainMedia.streamUrl,
  ]);

  const isFullVideoWindow =
    !media ||
    effectiveMainMedia.kind === 'image' ||
    endTime - startTime >= Math.max(1, effectiveMainDurationSec) * 0.92;

  useEffect(() => {
    if (!media?.id || draggingHandle) return;
    if (effectiveMainMedia.kind === 'image') {
      setClipFilmstripFrames([]);
      return;
    }
    if (isFullVideoWindow) {
      setClipFilmstripFrames([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void api.media
        .getFilmstrip(media.id, {
          start: startTime,
          end: endTime,
          count: 12,
          relativePath: effectiveMainMedia.isSwapped
            ? effectiveMainMedia.relativePath
            : undefined,
        })
        .then((res) => {
          if (!cancelled && Array.isArray(res.frames)) {
            setClipFilmstripFrames(res.frames);
          }
        })
        .catch(() => undefined);
    }, 650);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    media?.id,
    startTime,
    endTime,
    isFullVideoWindow,
    draggingHandle,
    effectiveMainMedia.isSwapped,
    effectiveMainMedia.kind,
    effectiveMainMedia.relativePath,
  ]);

  useEffect(() => {
    if (!clip || !autoHook.enabled || autoHook.mode !== 'visual_intro') {
      setHookPreviewIntroUrl(null);
      return;
    }
    const timer = setTimeout(() => {
      void api.autoHook
        .previewClip(clip.id, { autoHook })
        .then((res) => {
          setHookPreviewIntroUrl(res.introFrameUrl ?? null);
        })
        .catch(() => undefined);
    }, 260);
    return () => clearTimeout(timer);
  }, [
    clip?.id,
    autoHook.enabled,
    autoHook.mode,
    autoHook.introVisual?.frameTimestampSec,
  ]);

  useEffect(() => {
    if (framingMode !== 'smart_layout') setSelectingCamera(false);
  }, [framingMode]);

  // Reset playing indicator when switching video element modes
  useEffect(() => {
    setIsPlaying(false);
  }, [previewMode, framingMode, selectingCamera]);

  // Keep live video inside [startTime, endTime] without interrupting active seeks or playback
  useEffect(() => {
    const video = videoRef.current;
    const bot = bottomVideoRef.current;
    if (!video || previewMode !== 'live') return;
    if (video.readyState >= 1 && !video.seeking) {
      if (video.currentTime < startTime - 0.25 || video.currentTime > endTime + 0.25) {
        video.currentTime = startTime;
      }
    }
    const rgt = rightVideoRef.current;
    if (bot && (framingMode === 'split_screen' || framingMode === 'smart_layout')) {
      if (bot.readyState >= 1 && !bot.seeking && !video.seeking && Math.abs(bot.currentTime - video.currentTime) > 0.3) {
        bot.currentTime = video.currentTime;
      }
      if (!video.paused && bot.paused) {
        void bot.play().catch(() => undefined);
      } else if (video.paused && !bot.paused) {
        bot.pause();
      }
    }
    if (rgt && framingMode === 'smart_layout') {
      if (rgt.readyState >= 1 && !rgt.seeking && !video.seeking && Math.abs(rgt.currentTime - video.currentTime) > 0.3) {
        rgt.currentTime = video.currentTime;
      }
      if (!video.paused && rgt.paused) {
        void rgt.play().catch(() => undefined);
      } else if (video.paused && !rgt.paused) {
        rgt.pause();
      }
    }
    const fth = fourthVideoRef.current;
    if (fth && framingMode === 'smart_layout') {
      if (fth.readyState >= 1 && !fth.seeking && !video.seeking && Math.abs(fth.currentTime - video.currentTime) > 0.3) {
        fth.currentTime = video.currentTime;
      }
      if (!video.paused && fth.paused) {
        void fth.play().catch(() => undefined);
      } else if (video.paused && !fth.paused) {
        fth.pause();
      }
    }
  }, [startTime, endTime, previewMode, framingMode]);

  const syncCutSkip = useCallback(
    (video: HTMLVideoElement): boolean => {
      if (previewMode !== 'live' || compareView !== 'after') return false;
      const rel = video.currentTime - startTime;
      let jumpEndSec: number | null = null;

      if (
        talkingEdit?.smartCuts.enabled &&
        talkingEdit.smartCuts.segments.length > 0
      ) {
        const insideCut = talkingEdit.smartCuts.segments.find(
          (s) => s.kind !== 'keep' && s.approved && rel >= s.start && rel < s.end - 0.03
        );
        if (insideCut) jumpEndSec = insideCut.end;
      } else if (
        speechCleanup.enabled &&
        speechCleanup.changes.length > 0
      ) {
        const insideCleanupCut = speechCleanup.changes.find(
          (c) =>
            c.status === 'approved' &&
            rel >= c.originalStartSec &&
            rel < c.originalEndSec - 0.03
        );
        if (insideCleanupCut) jumpEndSec = insideCleanupCut.originalEndSec;
      }

      if (jumpEndSec !== null) {
        const jumpTo = Math.min(endTime - 0.04, startTime + jumpEndSec);
        video.currentTime = jumpTo;
        if (bottomVideoRef.current) {
          bottomVideoRef.current.currentTime = jumpTo;
        }
        if (enhancedAudioRef.current) {
          enhancedAudioRef.current.currentTime = Math.max(0, jumpTo - startTime);
        }
        if (dubAudioRef.current) {
          dubAudioRef.current.currentTime = Math.max(0, jumpTo - startTime);
        }
        if (sfxMixAudioRef.current) {
          sfxMixAudioRef.current.currentTime = Math.max(0, jumpTo - startTime);
        }
        setCurrentTime(jumpTo);
        return true;
      }
      return false;
    },
    [previewMode, compareView, startTime, endTime, talkingEdit, speechCleanup]
  );

  const hasCachedEnhancedAudio = Boolean(
    !effectiveMainMedia.isSwapped &&
    enhanceAudio.enabled &&
    enhanceAudio.cachedRelativePath &&
    effectiveMainMedia.hasAudio
  );
  const hasCachedDubbedAudio = Boolean(
    !effectiveMainMedia.isSwapped &&
    voiceDubbing.previewAudioRelPath &&
    effectiveMainMedia.hasAudio &&
    ((voiceDubbing.hasPendingDraft && voiceDubbing.draftSegments?.length) ||
      voiceDubbing.segments.length > 0)
  );
  const sfxMixTrackActive =
    previewMode === 'live' && sfxPreviewActive && Boolean(sfxPreviewUrl);
  const usingDubbedAudioTrack =
    previewMode === 'live' &&
    compareView === 'after' &&
    !sfxMixTrackActive &&
    hasCachedDubbedAudio &&
    (voiceDubbing.enabled || voiceDubbing.hasPendingDraft || inspectorTab === 'dubbing') &&
    dubAbMode === 'dubbed';
  const usingEnhancedAudioTrack =
    previewMode === 'live' &&
    !sfxMixTrackActive &&
    !usingDubbedAudioTrack &&
    hasCachedEnhancedAudio &&
    abAudioMode === 'enhanced';
  const enhancedAudioStreamUrl =
    clip && hasCachedEnhancedAudio
      ? api.enhanceAudio.getStreamUrl(clip.id, enhanceAudio.cacheHash)
      : undefined;
  const dubbedAudioStreamUrl =
    clip && hasCachedDubbedAudio
      ? api.voiceDubbing.getPreviewStreamUrl(clip.id, voiceDubbing.cacheHash)
      : undefined;

  useEffect(() => {
    const video = videoRef.current;
    const da = dubAudioRef.current;
    if (!video || !da) return;
    if (usingDubbedAudioTrack) {
      const targetRel = Math.max(0, video.currentTime - startTime);
      if (Math.abs(da.currentTime - targetRel) > 0.06) {
        da.currentTime = targetRel;
      }
      if (!video.paused && da.paused) {
        void da.play().catch(() => undefined);
      }
    } else if (!da.paused) {
      da.pause();
    }
  }, [usingDubbedAudioTrack, startTime, dubbedAudioStreamUrl]);

  useEffect(() => {
    const video = videoRef.current;
    const ea = enhancedAudioRef.current;
    if (!video || !ea) return;
    if (usingEnhancedAudioTrack) {
      const targetRel = Math.max(0, video.currentTime - startTime);
      if (Math.abs(ea.currentTime - targetRel) > 0.06) {
        ea.currentTime = targetRel;
      }
      if (!video.paused && ea.paused) {
        void ea.play().catch(() => undefined);
      }
    } else if (!ea.paused) {
      ea.pause();
    }
  }, [usingEnhancedAudioTrack, startTime, enhancedAudioStreamUrl]);

  useEffect(() => {
    const video = videoRef.current;
    const sm = sfxMixAudioRef.current;
    if (!video || !sm) return;
    if (sfxMixTrackActive) {
      const targetRel = Math.max(0, video.currentTime - startTime);
      if (Math.abs(sm.currentTime - targetRel) > 0.06) {
        sm.currentTime = targetRel;
      }
      if (!video.paused && sm.paused) {
        void sm.play().catch(() => undefined);
      }
    } else if (!sm.paused) {
      sm.pause();
    }
  }, [sfxMixTrackActive, startTime, sfxPreviewUrl]);

  // High-precision 35ms monitor so short filler cuts (<250ms) are skipped cleanly during live cleaned preview
  useEffect(() => {
    if (!isPlaying || previewMode !== 'live' || compareView !== 'after') return;
    const hasCuts =
      (talkingEdit?.smartCuts.enabled &&
        talkingEdit.smartCuts.segments.some((s) => s.kind !== 'keep' && s.approved)) ||
      (speechCleanup.enabled && speechCleanup.changes.some((c) => c.status === 'approved'));
    if (!hasCuts) return;

    const timer = window.setInterval(() => {
      const video = videoRef.current;
      if (video && !video.paused) {
        syncCutSkip(video);
      }
    }, 35);
    return () => window.clearInterval(timer);
  }, [isPlaying, previewMode, compareView, talkingEdit, speechCleanup, syncCutSkip]);

  const clipDuration = Math.max(1, endTime - startTime);
  const composedMetrics = useMemo(
    () => computeComposedTimelineMetrics(clipDuration, mediaSequence),
    [clipDuration, mediaSequence]
  );
  const hasSequenceMedia =
    composedMetrics.beforeDuration > 0 || composedMetrics.afterDuration > 0;
  const activeComposedSegment = useMemo(
    () => resolveComposedPlaybackSegment(composedTimeSec, startTime, composedMetrics),
    [composedTimeSec, startTime, composedMetrics]
  );
  const activeMediaOverlays = useMemo(() => {
    if (previewMode !== 'live' || compareView !== 'after') return [];
    return mediaOverlays.filter(
      (ov) => composedTimeSec >= ov.startSec && composedTimeSec <= ov.endSec
    );
  }, [previewMode, compareView, mediaOverlays, composedTimeSec]);

  const selectedOverlay = useMemo(
    () =>
      selectedMediaLayer?.kind === 'overlay'
        ? mediaOverlays.find((o) => o.id === selectedMediaLayer.id) ?? null
        : null,
    [selectedMediaLayer, mediaOverlays]
  );

  const selectedSequenceItem = useMemo(() => {
    if (!selectedMediaLayer) return null;
    if (selectedMediaLayer.kind === 'sequence_before') {
      const idx = mediaSequence.before.findIndex((i) => i.id === selectedMediaLayer.id);
      return idx >= 0
        ? {
            edge: 'before' as const,
            index: idx,
            totalInEdge: mediaSequence.before.length,
            item: mediaSequence.before[idx],
          }
        : null;
    }
    if (selectedMediaLayer.kind === 'sequence_after') {
      const idx = mediaSequence.after.findIndex((i) => i.id === selectedMediaLayer.id);
      return idx >= 0
        ? {
            edge: 'after' as const,
            index: idx,
            totalInEdge: mediaSequence.after.length,
            item: mediaSequence.after[idx],
          }
        : null;
    }
    return null;
  }, [selectedMediaLayer, mediaSequence]);

  const selectedAudioOverlay = useMemo(
    () =>
      selectedMediaLayer?.kind === 'audio'
        ? audioOverlays.find((a) => a.id === selectedMediaLayer.id) ?? null
        : null,
    [selectedMediaLayer, audioOverlays]
  );

  const activeFullscreenOverlay = useMemo(() => {
    for (let i = activeMediaOverlays.length - 1; i >= 0; i--) {
      if (activeMediaOverlays[i].mode === 'fullscreen') {
        return activeMediaOverlays[i];
      }
    }
    return null;
  }, [activeMediaOverlays]);

  const activeLayoutTarget = useMemo(() => {
    if (selectedOverlay) {
      const idx = mediaOverlays.findIndex((o) => o.id === selectedOverlay.id);
      return {
        kind: 'overlay' as const,
        overlay: selectedOverlay,
        layerNumber: idx >= 0 ? idx + 1 : 1,
      };
    }
    if (selectedSequenceItem) {
      return {
        kind: 'sequence' as const,
        edge: selectedSequenceItem.edge,
        item: selectedSequenceItem.item,
        index: selectedSequenceItem.index,
        totalInEdge: selectedSequenceItem.totalInEdge,
      };
    }
    if (!preferMainLayout && activeComposedSegment.kind !== 'main') {
      const list =
        activeComposedSegment.kind === 'before'
          ? mediaSequence.before
          : mediaSequence.after;
      return {
        kind: 'sequence' as const,
        edge: activeComposedSegment.kind,
        item: activeComposedSegment.item,
        index: activeComposedSegment.index,
        totalInEdge: list.length,
      };
    }
    if (!preferMainLayout && activeFullscreenOverlay) {
      const idx = mediaOverlays.findIndex((o) => o.id === activeFullscreenOverlay.id);
      return {
        kind: 'overlay' as const,
        overlay: activeFullscreenOverlay,
        layerNumber: idx >= 0 ? idx + 1 : 1,
      };
    }
    return { kind: 'main' as const };
  }, [
    selectedOverlay,
    selectedSequenceItem,
    preferMainLayout,
    activeComposedSegment,
    activeFullscreenOverlay,
    mediaOverlays,
    mediaSequence,
  ]);

  // Sync extra audio overlays & video media overlays with playback state
  useEffect(() => {
    const active = previewMode === 'live' && compareView === 'after';
    for (const ao of audioOverlays) {
      const el = audioOverlayRefs.current[ao.id];
      if (!el) continue;
      el.muted = Boolean(ao.muted);
      el.volume = ao.muted ? 0 : Math.max(0, Math.min(1, ao.volume));
      const inWindow = active && composedTimeSec >= ao.startSec && composedTimeSec <= ao.endSec;
      if (inWindow) {
        const expectedLocal = Math.max(0, composedTimeSec - ao.startSec);
        const dur = el.duration && Number.isFinite(el.duration) ? el.duration : 0;
        const target = dur > 0 ? expectedLocal % dur : expectedLocal;
        if (Math.abs(el.currentTime - target) > 0.35) {
          el.currentTime = target;
        }
        if (isPlaying && el.paused) {
          void el.play().catch(() => undefined);
        } else if (!isPlaying && !el.paused) {
          el.pause();
        }
      } else if (!el.paused) {
        el.pause();
      }
    }

    for (const ov of mediaOverlays) {
      if (ov.kind !== 'video') continue;
      const vid = overlayVideoRefs.current[ov.id];
      if (!vid) continue;
      vid.muted = ov.muted;
      vid.volume = Math.max(0, Math.min(1, ov.volume));
      const inWindow = active && composedTimeSec >= ov.startSec && composedTimeSec <= ov.endSec;
      if (inWindow) {
        const local = Math.max(0, composedTimeSec - ov.startSec);
        const vidDur =
          ov.durationSec && ov.durationSec > 0 ? ov.durationSec : vid.duration || 0;
        const srcStart = Math.max(0, ov.sourceStartSec ?? 0);
        const hasSubrange =
          ov.sourceEndSec !== undefined && ov.sourceEndSec > srcStart + 0.1;
        const subSpan = hasSubrange
          ? Math.max(0.3, ov.sourceEndSec! - srcStart)
          : vidDur > 0
            ? Math.max(0.3, vidDur - srcStart)
            : 0;
        const target =
          subSpan > 0
            ? srcStart + (ov.loopVideo ? local % subSpan : Math.min(local, subSpan))
            : srcStart + local;
        if (vid.readyState >= 1 && !vid.seeking && Math.abs(vid.currentTime - target) > 0.35) {
          vid.currentTime = target;
        }
        if (isPlaying && vid.paused && (ov.loopVideo || subSpan <= 0 || local < subSpan)) {
          void vid.play().catch(() => undefined);
        } else if (!isPlaying && !vid.paused) {
          vid.pause();
        }
      } else if (!vid.paused) {
        vid.pause();
      }
    }
  }, [audioOverlays, mediaOverlays, composedTimeSec, isPlaying, previewMode, compareView]);

  // Real-time audio mute & low-pass muffle preview envelope for manual [X -> Y] zones
  const syncAudioMuteEnvelopeAtTime = useCallback(
    (atComposedSec: number) => {
      const liveAfterActive = previewMode === 'live' && compareView === 'after';
      const env = liveAfterActive
        ? computeAudioMuteEnvelopeAtTime(audioMuteZones, atComposedSec)
        : { gain: 1, isMuffled: false, cutoffHz: 20000, activeZoneId: null };

      const needsMuffleGraph =
        liveAfterActive && audioMuteZones.some((z) => z.mode === 'muffle');

      const applyFilterToElement = (el: HTMLMediaElement | null) => {
        if (!el) return;
        let entry = muteFilterNodesRef.current.get(el);
        if (!entry && needsMuffleGraph) {
          try {
            const AudioCtx =
              window.AudioContext ||
              (window as unknown as { webkitAudioContext?: typeof AudioContext })
                .webkitAudioContext;
            if (AudioCtx) {
              if (!muteAudioCtxRef.current) {
                muteAudioCtxRef.current = new AudioCtx();
              }
              const ctx = muteAudioCtxRef.current;
              const src = ctx.createMediaElementSource(el);
              const filter = ctx.createBiquadFilter();
              filter.type = 'lowpass';
              filter.Q.value = 0.7;
              filter.frequency.value = 20000;
              src.connect(filter);
              filter.connect(ctx.destination);
              entry = { ctx, filter };
              muteFilterNodesRef.current.set(el, entry);
            }
          } catch {
            // Fall back silently to gain attenuation if element source cannot be attached
          }
        }
        if (entry) {
          if (entry.ctx.state === 'suspended' && isPlaying) {
            void entry.ctx.resume().catch(() => undefined);
          }
          const targetFreq = env.isMuffled ? env.cutoffHz : 20000;
          entry.filter.frequency.setTargetAtTime(
            targetFreq,
            entry.ctx.currentTime,
            0.02
          );
        }
      };

      if (videoRef.current) {
        const baseVol = effectiveMainMedia.volume;
        videoRef.current.volume = Math.max(0, Math.min(1, baseVol * env.gain));
        applyFilterToElement(videoRef.current);
      }
      if (enhancedAudioRef.current) {
        enhancedAudioRef.current.volume = Math.max(0, Math.min(1, env.gain));
        applyFilterToElement(enhancedAudioRef.current);
      }
      if (dubAudioRef.current) {
        dubAudioRef.current.volume = Math.max(0, Math.min(1, env.gain));
        applyFilterToElement(dubAudioRef.current);
      }
      if (sfxMixAudioRef.current) {
        sfxMixAudioRef.current.volume = Math.max(0, Math.min(1, env.gain));
        applyFilterToElement(sfxMixAudioRef.current);
      }
      if (pipVideoRef.current) {
        pipVideoRef.current.volume = Math.max(
          0,
          Math.min(1, pipOverlay.volume * env.gain)
        );
        applyFilterToElement(pipVideoRef.current);
      }
      if (sequenceVideoRef.current && activeComposedSegment.kind !== 'main') {
        sequenceVideoRef.current.volume = Math.max(
          0,
          Math.min(1, activeComposedSegment.item.volume * env.gain)
        );
        applyFilterToElement(sequenceVideoRef.current);
      }
    },
    [
      previewMode,
      compareView,
      audioMuteZones,
      isPlaying,
      effectiveMainMedia.volume,
      pipOverlay.volume,
      activeComposedSegment,
    ]
  );

  useEffect(() => {
    syncAudioMuteEnvelopeAtTime(composedTimeSec);
  }, [syncAudioMuteEnvelopeAtTime, composedTimeSec]);

  useEffect(() => {
    if (selectedMediaLayer || selectedStageComponent) {
      setSelectedMuteZoneId(null);
    }
  }, [selectedMediaLayer, selectedStageComponent]);

  useEffect(() => {
    if (
      !isPlaying ||
      previewMode !== 'live' ||
      compareView !== 'after' ||
      audioMuteZones.length === 0
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      let liveSec = composedTimeSec;
      if (
        activeComposedSegment.kind === 'main' &&
        effectiveMainMedia.kind === 'video' &&
        videoRef.current
      ) {
        liveSec =
          composedMetrics.beforeDuration +
          Math.max(0, videoRef.current.currentTime - startTime);
      }
      syncAudioMuteEnvelopeAtTime(liveSec);
    }, 35);
    return () => window.clearInterval(timer);
  }, [
    isPlaying,
    previewMode,
    compareView,
    audioMuteZones.length,
    activeComposedSegment.kind,
    effectiveMainMedia.kind,
    composedMetrics.beforeDuration,
    startTime,
    composedTimeSec,
    syncAudioMuteEnvelopeAtTime,
  ]);

  // Drive playback smoothly when playhead is inside a before/after sequence item
  useEffect(() => {
    if (!isPlaying || previewMode !== 'live' || activeComposedSegment.kind === 'main') {
      return;
    }

    const seqVid = sequenceVideoRef.current;
    if (activeComposedSegment.item.kind === 'video' && seqVid) {
      seqVid.muted = activeComposedSegment.item.muted;
      if (seqVid.paused) {
        void seqVid.play().catch(() => undefined);
      }
    }

    let lastTs = performance.now();
    let rafId = 0;
    const tick = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      setComposedTimeSec((prev) => {
        const next = prev + dt;
        if (
          activeComposedSegment.kind === 'before' &&
          next >= composedMetrics.mainStartSec
        ) {
          sequenceVideoRef.current?.pause();
          const video = videoRef.current;
          if (video) {
            video.currentTime = startTime;
            if (bottomVideoRef.current && (framingMode === 'split_screen' || framingMode === 'smart_layout')) {
              bottomVideoRef.current.currentTime = startTime;
              void bottomVideoRef.current.play().catch(() => undefined);
            }
            if (rightVideoRef.current && framingMode === 'smart_layout') {
              rightVideoRef.current.currentTime = startTime;
              void rightVideoRef.current.play().catch(() => undefined);
            }
            if (fourthVideoRef.current && framingMode === 'smart_layout') {
              fourthVideoRef.current.currentTime = startTime;
              void fourthVideoRef.current.play().catch(() => undefined);
            }
            void video.play().catch(() => undefined);
          }
          setCurrentTime(startTime);
          return composedMetrics.mainStartSec;
        }
        if (next >= composedMetrics.totalDuration) {
          sequenceVideoRef.current?.pause();
          if (composedMetrics.beforeDuration > 0) {
            setCurrentTime(startTime);
            return 0;
          }
          const video = videoRef.current;
          if (video) {
            video.currentTime = startTime;
            void video.play().catch(() => undefined);
          }
          setCurrentTime(startTime);
          return composedMetrics.mainStartSec;
        }
        return next;
      });
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [
    isPlaying,
    previewMode,
    activeComposedSegment.kind,
    activeComposedSegment.kind === 'main' ? '' : activeComposedSegment.item.id,
    composedMetrics.mainStartSec,
    composedMetrics.beforeDuration,
    composedMetrics.totalDuration,
    startTime,
    framingMode,
  ]);

  // Drive playback smoothly when active Main source is a static image (e.g. swapped photo layer)
  useEffect(() => {
    if (
      !isPlaying ||
      previewMode !== 'live' ||
      effectiveMainMedia.kind !== 'image' ||
      activeComposedSegment.kind !== 'main'
    ) {
      return;
    }

    let lastTs = performance.now();
    let rafId = 0;
    const tick = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      setComposedTimeSec((prev) => {
        const next = prev + dt;
        if (next >= composedMetrics.mainEndSec) {
          if (composedMetrics.afterDuration > 0) {
            setCurrentTime(endTime);
            return composedMetrics.mainEndSec;
          }
          if (composedMetrics.beforeDuration > 0) {
            setCurrentTime(startTime);
            return 0;
          }
          setCurrentTime(startTime);
          return composedMetrics.mainStartSec;
        }
        const rel = Math.max(0, next - composedMetrics.mainStartSec);
        setCurrentTime(Math.min(endTime, startTime + rel));
        return next;
      });
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [
    isPlaying,
    previewMode,
    effectiveMainMedia.kind,
    activeComposedSegment.kind,
    composedMetrics.mainStartSec,
    composedMetrics.mainEndSec,
    composedMetrics.beforeDuration,
    composedMetrics.afterDuration,
    startTime,
    endTime,
  ]);

  const handleTimeUpdate = () => {
    const video = videoRef.current;
    if (!video) return;
    if (previewMode === 'live') {
      if (hasSequenceMedia && activeComposedSegment.kind !== 'main') {
        return;
      }

      if (syncCutSkip(video)) {
        return;
      }

      if (video.currentTime >= endTime) {
        if (composedMetrics.afterDuration > 0) {
          video.pause();
          bottomVideoRef.current?.pause();
          rightVideoRef.current?.pause();
          fourthVideoRef.current?.pause();
          beforeCompareVideoRef.current?.pause();
          dubAudioRef.current?.pause();
          enhancedAudioRef.current?.pause();
          sfxMixAudioRef.current?.pause();
          setCurrentTime(endTime);
          setComposedTimeSec(composedMetrics.mainEndSec);
          return;
        }
        if (composedMetrics.beforeDuration > 0) {
          video.pause();
          bottomVideoRef.current?.pause();
          rightVideoRef.current?.pause();
          fourthVideoRef.current?.pause();
          beforeCompareVideoRef.current?.pause();
          dubAudioRef.current?.pause();
          enhancedAudioRef.current?.pause();
          sfxMixAudioRef.current?.pause();
          setCurrentTime(startTime);
          setComposedTimeSec(0);
          return;
        }

        video.currentTime = startTime;
        if (bottomVideoRef.current) {
          bottomVideoRef.current.currentTime = startTime;
        }
        if (rightVideoRef.current) {
          rightVideoRef.current.currentTime = startTime;
        }
        if (fourthVideoRef.current) {
          fourthVideoRef.current.currentTime = startTime;
        }
        if (beforeCompareVideoRef.current) {
          beforeCompareVideoRef.current.currentTime = startTime;
        }
        if (pipVideoRef.current && pipOverlay.enabled) {
          const pipVisibleAtStart = isPipVisibleAtTime(pipOverlay, 0, clipDuration);
          pipVideoRef.current.muted = pipOverlay.muted || !pipVisibleAtStart;
          pipVideoRef.current.currentTime = 0;
          if (!pipVisibleAtStart && !pipVideoRef.current.paused) {
            pipVideoRef.current.pause();
          }
        }
        if (enhancedAudioRef.current) {
          enhancedAudioRef.current.currentTime = 0;
        }
        if (dubAudioRef.current) {
          dubAudioRef.current.currentTime = 0;
        }
        if (sfxMixAudioRef.current) {
          sfxMixAudioRef.current.currentTime = 0;
        }
      } else {
        if (
          bottomVideoRef.current &&
          (framingMode === 'split_screen' || framingMode === 'smart_layout') &&
          bottomVideoRef.current.readyState >= 1 &&
          !bottomVideoRef.current.seeking &&
          Math.abs(bottomVideoRef.current.currentTime - video.currentTime) > 0.3
        ) {
          bottomVideoRef.current.currentTime = video.currentTime;
        }
        if (
          rightVideoRef.current &&
          framingMode === 'smart_layout' &&
          rightVideoRef.current.readyState >= 1 &&
          !rightVideoRef.current.seeking &&
          Math.abs(rightVideoRef.current.currentTime - video.currentTime) > 0.3
        ) {
          rightVideoRef.current.currentTime = video.currentTime;
        }
        if (
          fourthVideoRef.current &&
          framingMode === 'smart_layout' &&
          fourthVideoRef.current.readyState >= 1 &&
          !fourthVideoRef.current.seeking &&
          Math.abs(fourthVideoRef.current.currentTime - video.currentTime) > 0.3
        ) {
          fourthVideoRef.current.currentTime = video.currentTime;
        }
        if (
          beforeCompareVideoRef.current &&
          colorSplitActive &&
          beforeCompareVideoRef.current.readyState >= 1 &&
          !beforeCompareVideoRef.current.seeking &&
          Math.abs(beforeCompareVideoRef.current.currentTime - video.currentTime) > 0.35
        ) {
          beforeCompareVideoRef.current.currentTime = video.currentTime;
        }
        if (
          pipVideoRef.current &&
          pipOverlay.enabled &&
          pipVideoRef.current.readyState >= 1 &&
          !pipVideoRef.current.seeking
        ) {
          const relMain = Math.max(0, video.currentTime - startTime);
          const pipDur =
            pipOverlay.durationSec && pipOverlay.durationSec > 0
              ? pipOverlay.durationSec
              : pipVideoRef.current.duration || 0;
          const pipVisibleNow = isPipVisibleAtTime(pipOverlay, relMain, clipDuration);
          pipVideoRef.current.muted = pipOverlay.muted || !pipVisibleNow;
          const expectedPip = resolvePipPlaybackTimeSec({
            pip: pipOverlay,
            relTimeSec: relMain,
            pipDurationSec: pipDur,
            clipDurationSec: clipDuration,
          });
          if (Math.abs(pipVideoRef.current.currentTime - expectedPip) > 0.35) {
            pipVideoRef.current.currentTime = expectedPip;
          }
          if (!pipVisibleNow) {
            if (!pipVideoRef.current.paused) {
              pipVideoRef.current.pause();
            }
          } else if (
            !video.paused &&
            pipVideoRef.current.paused &&
            (pipOverlay.loopVideo || pipDur <= 0 || expectedPip < pipDur - 0.02)
          ) {
            void pipVideoRef.current.play().catch(() => undefined);
          } else if (video.paused && !pipVideoRef.current.paused) {
            pipVideoRef.current.pause();
          }
        }
      }

      const da = dubAudioRef.current;
      if (da && usingDubbedAudioTrack) {
        const expectedRel = Math.max(0, video.currentTime - startTime);
        if (Math.abs(da.currentTime - expectedRel) > 0.1) {
          da.currentTime = expectedRel;
        }
        if (!video.paused && da.paused) {
          void da.play().catch(() => undefined);
        }
      }

      const ea = enhancedAudioRef.current;
      if (ea && usingEnhancedAudioTrack) {
        const expectedRel = Math.max(0, video.currentTime - startTime);
        if (Math.abs(ea.currentTime - expectedRel) > 0.1) {
          ea.currentTime = expectedRel;
        }
        if (!video.paused && ea.paused) {
          void ea.play().catch(() => undefined);
        }
      }

      const sm = sfxMixAudioRef.current;
      if (sm && sfxMixTrackActive) {
        const expectedRel = Math.max(0, video.currentTime - startTime);
        if (Math.abs(sm.currentTime - expectedRel) > 0.1) {
          sm.currentTime = expectedRel;
        }
        if (!video.paused && sm.paused) {
          void sm.play().catch(() => undefined);
        }
      }

      setCurrentTime(video.currentTime);
      setComposedTimeSec(
        composedMetrics.beforeDuration + Math.max(0, video.currentTime - startTime)
      );
    } else {
      dubAudioRef.current?.pause();
      enhancedAudioRef.current?.pause();
      sfxMixAudioRef.current?.pause();
      setComposedTimeSec(video.currentTime);
      setCurrentTime(startTime + Math.max(0, video.currentTime - composedMetrics.beforeDuration));
    }
  };

  const describeVideoPlaybackError = (
    mediaErr?: MediaError | null,
    playErr?: unknown
  ): string => {
    const parts: string[] = [];
    if (mediaErr) {
      if (mediaErr.code === 2) {
        parts.push('erro de rede ao carregar o vídeo');
      } else if (mediaErr.code === 3) {
        parts.push('erro ao decodificar o vídeo (arquivo corrompido ou formato incompatível)');
      } else if (mediaErr.code === 4) {
        parts.push('formato/codec não suportado pelo navegador');
      } else if (mediaErr.message) {
        parts.push(mediaErr.message);
      } else {
        parts.push(`código ${mediaErr.code}`);
      }
    } else if (playErr instanceof DOMException) {
      if (playErr.name === 'NotSupportedError') {
        parts.push('formato/codec não suportado pelo navegador');
      } else {
        parts.push(`${playErr.name}${playErr.message ? `: ${playErr.message}` : ''}`);
      }
    } else if (playErr instanceof Error && playErr.message) {
      parts.push(playErr.message);
    }

    if (
      !effectiveMainMedia.isSwapped &&
      media &&
      (mediaErr?.code === 3 ||
        mediaErr?.code === 4 ||
        (playErr instanceof DOMException && playErr.name === 'NotSupportedError'))
    ) {
      const vc = media.videoCodec && media.videoCodec !== 'unknown' ? media.videoCodec : '';
      const ac = media.audioCodec && media.audioCodec !== 'none' ? media.audioCodec : '';
      const codecText = [vc ? `vídeo: ${vc}` : '', ac ? `áudio: ${ac}` : '']
        .filter(Boolean)
        .join(', ');
      if (codecText) {
        parts.push(codecText);
      }
    }

    return parts.join(' — ');
  };

  const runPlaybackDiagnostics = (baseMsg: string) => {
    const targetMediaId = !effectiveMainMedia.isSwapped ? media?.id : undefined;
    const targetStreamUrl = effectiveMainMedia.streamUrl;
    if (!targetMediaId || !targetStreamUrl) return;
    void (async () => {
      try {
        const [probeRes, diagRes] = await Promise.all([
          fetch(targetStreamUrl, { headers: { Range: 'bytes=0-1' } }).catch(() => null),
          fetch(`/api/v1/media/${encodeURIComponent(targetMediaId)}/diagnostics`).catch(() => null),
        ]);
        const findings: string[] = [];
        if (probeRes && probeRes.status !== 200 && probeRes.status !== 206) {
          findings.push(`stream retornou HTTP ${probeRes.status}`);
        } else if (probeRes) {
          const ct = probeRes.headers.get('content-type') || '';
          if (ct && !ct.startsWith('video/')) {
            findings.push(`Content-Type inesperado: ${ct}`);
          }
        }
        if (diagRes?.ok) {
          const diag = (await diagRes.json()) as {
            video?: { codec?: string; profile?: string; pixFmt?: string; width?: number; height?: number };
            audio?: { codec?: string; channels?: number };
            moovBeforeMdat?: boolean | null;
            formatName?: string;
            issues?: string[];
          };
          if (Array.isArray(diag.issues) && diag.issues.length > 0) {
            findings.push(...diag.issues);
          } else {
            const tech: string[] = [];
            if (diag.formatName) tech.push(`contêiner=${diag.formatName}`);
            if (diag.video?.codec) {
              tech.push(
                `vídeo=${diag.video.codec}${diag.video.profile ? `/${diag.video.profile}` : ''}${diag.video.pixFmt ? `/${diag.video.pixFmt}` : ''}`
              );
            }
            if (diag.audio?.codec) {
              tech.push(
                `áudio=${diag.audio.codec}${diag.audio.channels ? `/${diag.audio.channels}ch` : ''}`
              );
            }
            if (diag.moovBeforeMdat === true) tech.push('faststart=sim');
            if (diag.moovBeforeMdat === false) tech.push('faststart=não');
            if (tech.length > 0) findings.push(tech.join(', '));
          }
        } else if (diagRes) {
          findings.push(`diagnóstico retornou HTTP ${diagRes.status}`);
        } else {
          findings.push('diagnóstico sem resposta do servidor');
        }
        if (findings.length > 0) {
          setError(`${baseMsg} | Diagnóstico: ${findings.join(' · ')}`);
        }
      } catch {
        // Keep base error message
      }
    })();
  };

  const handleVideoElementError = (
    event: React.SyntheticEvent<HTMLVideoElement>,
    contextLabel: string
  ) => {
    const mediaErr = event.currentTarget.error;
    if (mediaErr && mediaErr.code === 1) return;
    if (previewMode === 'live' && clip?.renderStatus === 'ready') {
      setError(null);
      setPreviewMode('rendered');
      return;
    }
    const detail = describeVideoPlaybackError(mediaErr);
    const msg = detail
      ? `Erro ao carregar ${contextLabel} (${detail}).`
      : `Erro ao carregar ${contextLabel}.`;
    setError(msg);
    if (mediaErr?.code === 2 || mediaErr?.code === 3 || mediaErr?.code === 4) {
      runPlaybackDiagnostics(msg);
    }
  };

  const seekToComposed = (nextComposedSec: number) => {
    const clampedComposed = Math.max(0, Math.min(composedMetrics.totalDuration, nextComposedSec));
    setComposedTimeSec(clampedComposed);

    const video = videoRef.current;
    if (previewMode === 'rendered') {
      if (video) {
        video.currentTime = clampedComposed;
      }
      setCurrentTime(
        startTime + Math.max(0, Math.min(clipDuration, clampedComposed - composedMetrics.beforeDuration))
      );
      return;
    }

    const seg = resolveComposedPlaybackSegment(
      clampedComposed,
      startTime,
      composedMetrics
    );
    if (seg.kind === 'main') {
      sequenceVideoRef.current?.pause();
      setCurrentTime(seg.absSourceTimeSec);
      if (video) {
        video.currentTime = seg.absSourceTimeSec;
        if (isPlaying && video.paused) {
          void video.play().catch(() => undefined);
        }
      }
      if (bottomVideoRef.current) bottomVideoRef.current.currentTime = seg.absSourceTimeSec;
      if (rightVideoRef.current) rightVideoRef.current.currentTime = seg.absSourceTimeSec;
      if (fourthVideoRef.current) fourthVideoRef.current.currentTime = seg.absSourceTimeSec;
      if (beforeCompareVideoRef.current) beforeCompareVideoRef.current.currentTime = seg.absSourceTimeSec;
      if (dubAudioRef.current) dubAudioRef.current.currentTime = seg.localTimeSec;
      if (enhancedAudioRef.current) enhancedAudioRef.current.currentTime = seg.localTimeSec;
      if (sfxMixAudioRef.current) sfxMixAudioRef.current.currentTime = seg.localTimeSec;
    } else {
      video?.pause();
      bottomVideoRef.current?.pause();
      rightVideoRef.current?.pause();
      fourthVideoRef.current?.pause();
      beforeCompareVideoRef.current?.pause();
      dubAudioRef.current?.pause();
      enhancedAudioRef.current?.pause();
      sfxMixAudioRef.current?.pause();
      setCurrentTime(seg.kind === 'before' ? startTime : endTime);
      const seqVid = sequenceVideoRef.current;
      if (seqVid && seg.item.kind === 'video') {
        const srcDur = seg.item.sourceDurationSec || seqVid.duration || 0;
        seqVid.currentTime = srcDur > 0 ? seg.localTimeSec % srcDur : seg.localTimeSec;
        if (isPlaying && seqVid.paused) {
          void seqVid.play().catch(() => undefined);
        }
      }
    }
  };

  const togglePlay = () => {
    if (muteAudioCtxRef.current?.state === 'suspended') {
      void muteAudioCtxRef.current.resume().catch(() => undefined);
    }
    const video = videoRef.current;
    const bot = bottomVideoRef.current;
    const rgt = rightVideoRef.current;
    const cmp = beforeCompareVideoRef.current;
    const da = dubAudioRef.current;
    const ea = enhancedAudioRef.current;
    const sm = sfxMixAudioRef.current;

    if (previewMode === 'live' && hasSequenceMedia) {
      if (isPlaying) {
        setIsPlaying(false);
        video?.pause();
        bot?.pause();
        rgt?.pause();
        fourthVideoRef.current?.pause();
        cmp?.pause();
        da?.pause();
        ea?.pause();
        sm?.pause();
        pipVideoRef.current?.pause();
        sequenceVideoRef.current?.pause();
        Object.values(overlayVideoRefs.current).forEach((v) => v?.pause());
        Object.values(audioOverlayRefs.current).forEach((a) => a?.pause());
        return;
      }

      const startFrom =
        composedTimeSec >= composedMetrics.totalDuration - 0.05 ? 0 : composedTimeSec;
      if (startFrom !== composedTimeSec) {
        setComposedTimeSec(startFrom);
      }
      const seg = resolveComposedPlaybackSegment(startFrom, startTime, composedMetrics);
      setIsPlaying(true);
      if (seg.kind !== 'main') {
        video?.pause();
        if (sequenceVideoRef.current && seg.item.kind === 'video') {
          void sequenceVideoRef.current.play().catch(() => undefined);
        }
        return;
      }
    }

    if (!video) {
      if (previewMode === 'live' && effectiveMainMedia.kind === 'image') {
        if (isPlaying) {
          setIsPlaying(false);
          da?.pause();
          ea?.pause();
          sm?.pause();
          pipVideoRef.current?.pause();
          sequenceVideoRef.current?.pause();
          Object.values(overlayVideoRefs.current).forEach((v) => v?.pause());
          Object.values(audioOverlayRefs.current).forEach((a) => a?.pause());
        } else {
          setIsPlaying(true);
        }
      }
      return;
    }
    if (video.paused) {
      if (
        previewMode === 'live' &&
        video.readyState >= 1 &&
        (video.currentTime < startTime - 0.15 || video.currentTime >= endTime)
      ) {
        video.currentTime = startTime;
      }
      if (bot && previewMode === 'live' && (framingMode === 'split_screen' || framingMode === 'smart_layout')) {
        if (bot.readyState >= 1) {
          bot.currentTime = video.currentTime;
        }
        void bot.play().catch(() => undefined);
      }
      if (rgt && previewMode === 'live' && framingMode === 'smart_layout') {
        if (rgt.readyState >= 1) {
          rgt.currentTime = video.currentTime;
        }
        void rgt.play().catch(() => undefined);
      }
      if (fourthVideoRef.current && previewMode === 'live' && framingMode === 'smart_layout') {
        if (fourthVideoRef.current.readyState >= 1) {
          fourthVideoRef.current.currentTime = video.currentTime;
        }
        void fourthVideoRef.current.play().catch(() => undefined);
      }
      if (cmp && previewMode === 'live' && colorSplitActive) {
        if (cmp.readyState >= 1) {
          cmp.currentTime = video.currentTime;
        }
        void cmp.play().catch(() => undefined);
      }
      if (da && usingDubbedAudioTrack) {
        da.currentTime = Math.max(0, video.currentTime - startTime);
        void da.play().catch(() => undefined);
      }
      if (ea && usingEnhancedAudioTrack) {
        ea.currentTime = Math.max(0, video.currentTime - startTime);
        void ea.play().catch(() => undefined);
      }
      if (sm && sfxMixTrackActive) {
        sm.currentTime = Math.max(0, video.currentTime - startTime);
        void sm.play().catch(() => undefined);
      }
      if (pipVideoRef.current && previewMode === 'live' && pipOverlay.enabled) {
        const relMain = Math.max(0, video.currentTime - startTime);
        const pipDur =
          pipOverlay.durationSec && pipOverlay.durationSec > 0
            ? pipOverlay.durationSec
            : pipVideoRef.current.duration || 0;
        const pipVisibleNow = isPipVisibleAtTime(pipOverlay, relMain, clipDuration);
        pipVideoRef.current.muted = pipOverlay.muted || !pipVisibleNow;
        const expectedPip = resolvePipPlaybackTimeSec({
          pip: pipOverlay,
          relTimeSec: relMain,
          pipDurationSec: pipDur,
          clipDurationSec: clipDuration,
        });
        if (pipVideoRef.current.readyState >= 1) {
          pipVideoRef.current.currentTime = expectedPip;
        }
        if (
          pipVisibleNow &&
          (pipOverlay.loopVideo || pipDur <= 0 || expectedPip < pipDur - 0.02)
        ) {
          void pipVideoRef.current.play().catch(() => undefined);
        } else {
          pipVideoRef.current.pause();
        }
      }
      const playPromise = video.play();
      if (playPromise) {
        void playPromise.catch((err) => {
          if (err instanceof DOMException && err.name === 'NotAllowedError' && !video.muted) {
            video.muted = true;
            void video.play().catch((retryErr) => {
              if (!(retryErr instanceof DOMException && retryErr.name === 'AbortError')) {
                const detail = describeVideoPlaybackError(video.error, retryErr);
                setError(
                  detail
                    ? `Não foi possível iniciar a reprodução do vídeo (${detail}).`
                    : 'Não foi possível iniciar a reprodução do vídeo.'
                );
              }
            });
            return;
          }
          if (!(err instanceof DOMException && err.name === 'AbortError')) {
            const detail = describeVideoPlaybackError(video.error, err);
            const msg = detail
              ? `Não foi possível reproduzir o vídeo (${detail}).`
              : 'Não foi possível reproduzir o vídeo.';
            setError(msg);
            if (
              video.error?.code === 2 ||
              video.error?.code === 3 ||
              video.error?.code === 4 ||
              (err instanceof DOMException && err.name === 'NotSupportedError')
            ) {
              runPlaybackDiagnostics(msg);
            }
          }
        });
      }
    } else {
      setIsPlaying(false);
      video.pause();
      bot?.pause();
      rgt?.pause();
      fourthVideoRef.current?.pause();
      cmp?.pause();
      da?.pause();
      ea?.pause();
      sm?.pause();
      pipVideoRef.current?.pause();
      sequenceVideoRef.current?.pause();
      Object.values(overlayVideoRefs.current).forEach((v) => v?.pause());
      Object.values(audioOverlayRefs.current).forEach((a) => a?.pause());
    }
  };

  const seekToAbsolute = (absTime: number) => {
    const clamped = Math.max(startTime, Math.min(endTime, absTime));
    setCurrentTime(clamped);
    setComposedTimeSec(composedMetrics.beforeDuration + Math.max(0, clamped - startTime));
    sequenceVideoRef.current?.pause();
    const video = videoRef.current;
    if (!video) return;
    const target =
      previewMode === 'live'
        ? clamped
        : composedMetrics.beforeDuration + Math.max(0, clamped - startTime);
    video.currentTime = target;
    if (bottomVideoRef.current && previewMode === 'live') {
      bottomVideoRef.current.currentTime = target;
    }
    if (rightVideoRef.current && previewMode === 'live') {
      rightVideoRef.current.currentTime = target;
    }
    if (fourthVideoRef.current && previewMode === 'live') {
      fourthVideoRef.current.currentTime = target;
    }
    if (beforeCompareVideoRef.current && previewMode === 'live') {
      beforeCompareVideoRef.current.currentTime = target;
    }
    if (dubAudioRef.current && previewMode === 'live') {
      dubAudioRef.current.currentTime = Math.max(0, clamped - startTime);
    }
    if (enhancedAudioRef.current && previewMode === 'live') {
      enhancedAudioRef.current.currentTime = Math.max(0, clamped - startTime);
    }
    if (sfxMixAudioRef.current && previewMode === 'live') {
      sfxMixAudioRef.current.currentTime = Math.max(0, clamped - startTime);
    }
    const nextRel = Math.max(0, clamped - startTime);
    pipAnimClockRef.current = nextRel;
    pipAnimLastTickRef.current = null;
    setPipAnimTimeSec(nextRel);
    setDynamicAnimRelSec(nextRel);
    if (pipVideoRef.current && previewMode === 'live' && pipOverlay.enabled) {
      const relMain = nextRel;
      const pipDur =
        pipOverlay.durationSec && pipOverlay.durationSec > 0
          ? pipOverlay.durationSec
          : pipVideoRef.current.duration || 0;
      const pipVisibleNow = isPipVisibleAtTime(pipOverlay, relMain, clipDuration);
      pipVideoRef.current.muted = pipOverlay.muted || !pipVisibleNow;
      pipVideoRef.current.currentTime = resolvePipPlaybackTimeSec({
        pip: pipOverlay,
        relTimeSec: relMain,
        pipDurationSec: pipDur,
        clipDurationSec: clipDuration,
      });
      if (!pipVisibleNow && !pipVideoRef.current.paused) {
        pipVideoRef.current.pause();
      }
    }
  };

  // Drag timeline handles
  useEffect(() => {
    if (!draggingHandle || !media) return;

    const handleMouseMove = (ev: MouseEvent) => {
      if (!timelineRef.current) return;
      const rect = timelineRef.current.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
      const time = Number((ratio * effectiveMainDurationSec).toFixed(2));

      if (draggingHandle === 'start') {
        setStartTime(Math.min(time, endTime - 0.4));
      } else {
        setEndTime(Math.max(time, startTime + 0.4));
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
  }, [draggingHandle, media, effectiveMainDurationSec, startTime, endTime]);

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

  const handleSuggestSmartLayout = async (
    overrides?: Partial<SmartLayoutConfig> & {
      respectUserCameraBox?: boolean;
      segmentRange?: { start: number; end: number };
    }
  ) => {
    if (!clip) return;
    setDetectingSplit(true);
    setError(null);
    try {
      const reqPreset = overrides?.preset ?? smartLayout.preset ?? 'auto';
      const { clip: updated } = await api.clips.suggestSmartLayout(clip.id, {
        camera: overrides?.camera ?? smartLayout.camera,
        respectUserCameraBox: overrides?.respectUserCameraBox ?? userDrewCameraRef.current,
        preset: reqPreset,
        targetAspectRatio: aspectRatio,
        allowedAiLayouts: clip.aiLayouts,
        fitCropRatio: clip.fitCropRatio,
        webcamRatio: overrides?.webcamRatio ?? smartLayout.webcamRatio ?? 0.4,
        speakerTopRatio:
          overrides?.speakerTopRatio ?? (reqPreset === 'auto' ? undefined : smartLayout.speakerTopRatio),
        transitionDurationSec:
          overrides?.transitionDurationSec ?? smartLayout.transitionDurationSec ?? 0.35,
        minDwellSec: overrides?.minDwellSec ?? smartLayout.minDwellSec ?? 2.0,
        hysteresisMargin: overrides?.hysteresisMargin ?? smartLayout.hysteresisMargin ?? 0.14,
        primaryFocus: overrides?.primaryFocus ?? smartLayout.primaryFocus ?? 'auto',
        manualOverrides: overrides?.manualOverrides ?? smartLayout.manualOverrides,
        ...(overrides?.segmentRange ? { segmentRange: overrides.segmentRange } : {}),
      });
      setClip(updated);
      setSmartLayout(updated.smartLayout ?? smartLayout);
      setFramingMode('smart_layout');
      setPreviewMode('live');
      setAspectRatio(updated.aspectRatio ?? aspectRatio);
      onClipUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao sugerir layouts.');
    } finally {
      setDetectingSplit(false);
    }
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
    userDrewCameraRef.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    setSmartLayout((prev) => ({
      ...prev,
      enabled: true,
      autoDetected: false,
      facecamDetected: true,
      camera: { x: point.x, y: point.y, width: 0.02, height: 0.02 },
      manualOverrides: {
        ...prev.manualOverrides,
        webcam: { zoom: 1, offsetX: 0, offsetY: 0 },
      },
    }));
  };

  const handleCameraPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const origin = cameraSelectionStart.current;
    if (!selectingCamera || !origin) return;
    const point = pointerPosition(event);
    const nextCamera = {
      x: Math.min(origin.x, point.x),
      y: Math.min(origin.y, point.y),
      width: Math.max(0.02, Math.abs(point.x - origin.x)),
      height: Math.max(0.02, Math.abs(point.y - origin.y)),
    };
    setSmartLayout((prev) => ({
      ...prev,
      enabled: true,
      autoDetected: false,
      facecamDetected: true,
      camera: nextCamera,
    }));
  };

  const handleCameraPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const hadOrigin = Boolean(cameraSelectionStart.current);
    cameraSelectionStart.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (!hadOrigin) return;
    setSmartLayout((prev) => {
      const hasWebcamInterval = prev.intervals.some(
        (iv) => iv.mode === 'webcam_gameplay' || iv.mode === 'camera_full'
      );
      const safeCam = {
        x: Math.max(0, Math.min(0.95, prev.camera.x)),
        y: Math.max(0, Math.min(0.95, prev.camera.y)),
        width: Math.max(0.05, Math.min(1 - prev.camera.x, prev.camera.width)),
        height: Math.max(0.05, Math.min(1 - prev.camera.y, prev.camera.height)),
      };
      return {
        ...prev,
        enabled: true,
        autoDetected: false,
        facecamDetected: true,
        camera: safeCam,
        manualOverrides: {
          ...prev.manualOverrides,
          webcam: { zoom: 1, offsetX: 0, offsetY: 0 },
        },
        intervals: prev.intervals.map((iv) => {
          const nextMode = hasWebcamInterval ? iv.mode : 'webcam_gameplay';
          const cleanPerson1 =
            nextMode === 'webcam_gameplay' || nextMode === 'camera_full'
              ? { ...safeCam }
              : iv.regions?.person1;
          return {
            ...iv,
            mode: nextMode,
            regions: iv.regions
              ? {
                  ...iv.regions,
                  ...(cleanPerson1 ? { person1: cleanPerson1 } : {}),
                }
              : undefined,
          };
        }),
      };
    });
  };

  const handleGenerateTitles = async (mode: TitleToneMode = 'balanced') => {
    if (!clip) return;
    setRegeneratingTitles(true);
    setError(null);
    try {
      const { clip: updated, titleGenerator: nextGen } = await api.clips.generateTitles(clip.id, {
        mode,
        count: 7,
        currentTitle: title,
      });
      setClip(updated);
      setTitleGenerator(nextGen);
      setTitleSuggestions(nextGen.suggestions.map((s) => s.title));
      onClipUpdated();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao gerar sugestões de título.'
      );
    } finally {
      setRegeneratingTitles(false);
    }
  };

  const handleSelectTitleSuggestion = async (suggestion: GeneratedTitleSuggestion) => {
    if (!clip) return;
    setTitle(suggestion.title);
    const nextIdx = titleSuggestions.findIndex((t) => t === suggestion.title);
    if (nextIdx >= 0) setSelectedTitleIndex(nextIdx);
    const nextGenerator: ClipTitleGeneratorState | undefined = titleGenerator
      ? {
          ...titleGenerator,
          selectedTitleId: suggestion.id,
          selectedTitle: suggestion.title,
          updatedAt: new Date().toISOString(),
        }
      : undefined;
    if (nextGenerator) setTitleGenerator(nextGenerator);

    setSavingTitleOnly(true);
    setError(null);
    try {
      const { clip: updated } = await api.clips.update(clip.id, {
        title: suggestion.title,
        selectedTitleId: suggestion.id,
        titleGenerator: nextGenerator,
      });
      setClip(updated);
      if (updated.titleGenerator) setTitleGenerator(updated.titleGenerator);
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2000);
      onClipUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao selecionar título.');
    } finally {
      setSavingTitleOnly(false);
    }
  };

  const handleSaveTitleOnly = async () => {
    if (!clip || !title.trim()) return;
    setSavingTitleOnly(true);
    setError(null);
    const cleanTitle = title.trim();
    const matched = titleGenerator?.suggestions.find(
      (s) => s.title.trim().toLowerCase() === cleanTitle.toLowerCase()
    );
    const nextGenerator: ClipTitleGeneratorState | undefined = titleGenerator
      ? {
          ...titleGenerator,
          selectedTitleId: matched?.id,
          selectedTitle: cleanTitle,
          updatedAt: new Date().toISOString(),
        }
      : undefined;
    try {
      const { clip: updated } = await api.clips.update(clip.id, {
        title: cleanTitle,
        selectedTitleId: matched?.id,
        titleGenerator: nextGenerator,
      });
      setClip(updated);
      setTitle(updated.title);
      if (updated.titleGenerator) setTitleGenerator(updated.titleGenerator);
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2000);
      onClipUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar título.');
    } finally {
      setSavingTitleOnly(false);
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
      setManualCrop(updated.manualCrop ?? null);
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

  const currentClipSavePayload = useMemo(() => {
    const nextSuggestions =
      titleSuggestions.length > 0
        ? titleSuggestions.map((item, idx) =>
            idx === selectedTitleIndex && title.trim() ? title.trim() : item
          )
        : undefined;
    return {
      title,
      selectedTitleIndex: nextSuggestions ? selectedTitleIndex : undefined,
      selectedTitleId: titleGenerator?.selectedTitleId,
      titleSuggestions: nextSuggestions,
      titleGenerator: titleGenerator ?? undefined,
      smartCropMode,
      startTime,
      endTime,
      aspectRatio: framingMode === 'split_screen' ? ('9:16' as AspectRatio) : aspectRatio,
      framingMode,
      cropOffsetX,
      splitScreen,
      smartLayout,
      subtitleStyle,
      autoHook,
      motionGraphics,
      speechCleanup,
      aiEmojiConfig,
      enhanceAudio,
      autoSfx,
      autoZoom,
      autoTransitions,
      autoColor,
      voiceDubbing,
      captionTranslation,
      talkingEdit: talkingEdit ?? undefined,
      pipOverlay: pipOverlay.videoRelativePath
        ? { ...pipOverlay, crop: pipOverlay.crop ?? null }
        : null,
      mainSource: mainSource ?? null,
      mainTransform: sanitizeClientMainTransform(mainTransform),
      mainBackground: sanitizeClientMainBackground(mainBackground),
      manualCrop: manualCrop ?? null,
      mediaOverlays,
      audioOverlays,
      audioMuteZones,
      mediaSequence,
    };
  }, [
    title,
    selectedTitleIndex,
    titleGenerator,
    titleSuggestions,
    smartCropMode,
    startTime,
    endTime,
    aspectRatio,
    framingMode,
    cropOffsetX,
    splitScreen,
    smartLayout,
    subtitleStyle,
    autoHook,
    motionGraphics,
    speechCleanup,
    aiEmojiConfig,
    enhanceAudio,
    autoSfx,
    autoZoom,
    autoTransitions,
    autoColor,
    voiceDubbing,
    captionTranslation,
    talkingEdit,
    pipOverlay,
    mainSource,
    mainTransform,
    mainBackground,
    manualCrop,
    mediaOverlays,
    audioOverlays,
    audioMuteZones,
    mediaSequence,
  ]);

  const clipPayloadSnapshot = useMemo(
    () => JSON.stringify(currentClipSavePayload),
    [currentClipSavePayload]
  );
  const segmentsSnapshot = useMemo(() => JSON.stringify(segments), [segments]);

  const latestSaveRef = useRef({
    clip,
    transcript,
    segments,
    segmentsSnapshot,
    clipPayload: currentClipSavePayload,
    clipPayloadSnapshot,
  });
  latestSaveRef.current = {
    clip,
    transcript,
    segments,
    segmentsSnapshot,
    clipPayload: currentClipSavePayload,
    clipPayloadSnapshot,
  };

  const handleSave = useCallback(
    async (opts?: { silent?: boolean }): Promise<Clip | null> => {
      if (saveInFlightRef.current) {
        await saveInFlightRef.current;
      }

      const snap = latestSaveRef.current;
      if (!snap.clip) return null;

      const segmentsDirty =
        Boolean(snap.transcript) &&
        snap.segmentsSnapshot !== lastSavedSegmentsSnapshotRef.current;
      const clipDirty =
        snap.clipPayloadSnapshot !== lastSavedClipSnapshotRef.current;

      if (opts?.silent && !segmentsDirty && !clipDirty) {
        setHasUnsavedChanges(false);
        return snap.clip;
      }

      const targetClipId = snap.clip.id;
      const targetProjectId = snap.clip.projectId;
      const snapshotClipAtStart = snap.clipPayloadSnapshot;
      const snapshotSegsAtStart = snap.segmentsSnapshot;
      const payloadAtStart = snap.clipPayload;
      const segmentsAtStart = snap.segments;
      const hasTranscript = Boolean(snap.transcript);

      const runSave = async (): Promise<Clip | null> => {
        setSaving(true);
        if (!opts?.silent) setError(null);
        try {
          if (hasTranscript && (segmentsDirty || !opts?.silent)) {
            await api.projects.updateTranscript(targetProjectId, segmentsAtStart);
            lastSavedSegmentsSnapshotRef.current = snapshotSegsAtStart;
          }

          const { clip: updated } = await api.clips.update(
            targetClipId,
            payloadAtStart
          );
          lastSavedClipSnapshotRef.current = snapshotClipAtStart;
          lastSavedSegmentsSnapshotRef.current = snapshotSegsAtStart;

          const stillMatchesLatest =
            latestSaveRef.current.clipPayloadSnapshot === snapshotClipAtStart &&
            latestSaveRef.current.segmentsSnapshot === snapshotSegsAtStart;

          if (stillMatchesLatest) {
            setHasUnsavedChanges(false);
            setClip(updated);
            if (!opts?.silent) {
              setMainSource(updated.mainSource ?? null);
              setManualCrop(updated.manualCrop ?? null);
              if (updated.pipOverlay) {
                setPipOverlay(createDefaultClientPipOverlay(updated.pipOverlay));
              } else if (!payloadAtStart.pipOverlay?.videoRelativePath) {
                setPipOverlay(createDefaultClientPipOverlay());
              }
              if (Array.isArray(updated.mediaOverlays)) {
                setMediaOverlays(updated.mediaOverlays);
              }
              if (Array.isArray(updated.audioOverlays)) {
                setAudioOverlays(updated.audioOverlays);
              }
              if (Array.isArray(updated.audioMuteZones)) {
                setAudioMuteZones(updated.audioMuteZones);
              } else if (payloadAtStart.audioMuteZones?.length === 0) {
                setAudioMuteZones([]);
              }
              if (updated.mediaSequence) {
                setMediaSequence(sanitizeClientMediaSequence(updated.mediaSequence));
              }
              if (updated.titleGenerator) {
                setTitleGenerator(updated.titleGenerator);
              }
              if (updated.longVideo?.titleSuggestions) {
                setTitleSuggestions(updated.longVideo.titleSuggestions);
                setSelectedTitleIndex(updated.longVideo.selectedTitleIndex ?? 0);
              }
              if (updated.splitScreen) {
                setSplitScreen(updated.splitScreen);
              }
              if (updated.talkingEdit) {
                setTalkingEdit(updated.talkingEdit);
              }
              if (updated.autoHook) {
                setAutoHook(
                  buildClientAutoHookConfig(updated.autoHook.styleId, updated.autoHook)
                );
              }
              if (updated.motionGraphics) {
                setMotionGraphics(buildClientMotionGraphicsConfig(updated.motionGraphics));
              }
              if (updated.speechCleanup) {
                const dur = Math.max(1, updated.endTime - updated.startTime);
                setSpeechCleanup(
                  buildClientSpeechCleanupConfig(dur, updated.speechCleanup)
                );
              }
              if (updated.aiEmojiConfig) {
                setAiEmojiConfig(sanitizeClientAiEmojiConfig(updated.aiEmojiConfig));
              }
              if (updated.enhanceAudio) {
                setEnhanceAudio(
                  createDefaultClientEnhanceAudioConfig(updated.enhanceAudio)
                );
              }
              if (updated.autoSfx) {
                setAutoSfx(createDefaultClientAutoSfxConfig(updated.autoSfx));
              }
              if (updated.autoZoom) {
                setAutoZoom(createDefaultClientAutoZoomConfig(updated.autoZoom));
              }
              if (updated.autoTransitions) {
                setAutoTransitions(
                  createDefaultClientAutoTransitionConfig(updated.autoTransitions)
                );
              }
              if (updated.autoColor) {
                setAutoColor(createDefaultClientAutoColorConfig(updated.autoColor));
              }
              if (updated.voiceDubbing) {
                setVoiceDubbing(
                  createDefaultClientVoiceDubbingConfig(updated.voiceDubbing)
                );
              }
              if (updated.captionTranslation) {
                setCaptionTranslation(
                  createDefaultClientCaptionTranslationConfig(updated.captionTranslation)
                );
              }
            }
          } else {
            setClip((prev) =>
              prev
                ? {
                    ...prev,
                    updatedAt: updated.updatedAt,
                    renderStatus: updated.renderStatus,
                    renderedAt: updated.renderedAt,
                  }
                : updated
            );
          }

          setSavedNotice(true);
          window.setTimeout(() => setSavedNotice(false), 2000);
          onClipUpdated();
          return updated;
        } catch (err) {
          if (!opts?.silent) {
            setError(
              err instanceof Error ? err.message : 'Erro ao salvar alterações.'
            );
          }
          return null;
        } finally {
          setSaving(false);
          saveInFlightRef.current = null;
        }
      };

      const promise = runSave();
      saveInFlightRef.current = promise;
      return promise;
    },
    [onClipUpdated]
  );

  // Automatic debounced background save whenever edits happen
  useEffect(() => {
    if (loading || !clip) return;
    if (pendingBaselineSyncRef.current) {
      lastSavedClipSnapshotRef.current = clipPayloadSnapshot;
      lastSavedSegmentsSnapshotRef.current = segmentsSnapshot;
      pendingBaselineSyncRef.current = false;
      setHasUnsavedChanges(false);
      return;
    }

    const dirty =
      clipPayloadSnapshot !== lastSavedClipSnapshotRef.current ||
      segmentsSnapshot !== lastSavedSegmentsSnapshotRef.current;
    setHasUnsavedChanges(dirty);
    if (!dirty) return;

    const timer = window.setTimeout(() => {
      void handleSave({ silent: true });
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [loading, clip?.id, clipPayloadSnapshot, segmentsSnapshot, handleSave]);

  const handleProcessEnhanceAudio = async () => {
    if (!clip) return;
    setProcessingEnhanceAudio(true);
    setEnhanceProgressPct(6);
    setEnhanceProgressMsg('Iniciando melhoria de áudio...');
    setError(null);
    const unsubscribe = api.enhanceAudio.subscribeProgress(clip.id, (ev) => {
      setEnhanceProgressPct(ev.progressPct);
      setEnhanceProgressMsg(ev.message);
    });
    try {
      const res = await api.enhanceAudio.process(clip.id, {
        enhanceAudio: {
          ...enhanceAudio,
          enabled: true,
        },
      });
      setClip(res.clip);
      setEnhanceAudio(createDefaultClientEnhanceAudioConfig(res.enhanceAudio));
      if (res.backends) {
        setAudioBackends(res.backends);
      }
      if (!res.cancelled) {
        setPreviewMode('live');
        setAbAudioMode('enhanced');
        setEnhanceProgressPct(100);
      }
      onClipUpdated();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao processar melhoria de áudio.'
      );
    } finally {
      unsubscribe();
      setProcessingEnhanceAudio(false);
    }
  };

  const handleCancelEnhanceAudio = async () => {
    if (!clip) return;
    try {
      const res = await api.enhanceAudio.cancel(clip.id);
      setClip(res.clip);
      setEnhanceAudio(createDefaultClientEnhanceAudioConfig(res.enhanceAudio));
      setProcessingEnhanceAudio(false);
      setEnhanceProgressPct(0);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao cancelar processamento de áudio.'
      );
    }
  };

  const handleRestoreEnhanceAudio = async () => {
    if (!clip) return;
    try {
      const res = await api.enhanceAudio.restore(clip.id);
      setClip(res.clip);
      setEnhanceAudio(createDefaultClientEnhanceAudioConfig(res.enhanceAudio));
      setAbAudioMode('original');
      enhancedAudioRef.current?.pause();
      onClipUpdated();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao restaurar áudio original.'
      );
    }
  };

  const handleGenerateAutoSfx = async (opts?: { reuseAnalysis?: boolean }) => {
    if (!clip) return;
    setGeneratingAutoSfx(true);
    setSfxProgressPct(6);
    setSfxProgressMsg('Iniciando análise inteligente de SFX...');
    setSfxPreviewActive(false);
    sfxMixAudioRef.current?.pause();
    setError(null);
    const nextSeed = opts?.reuseAnalysis ? sfxSeed + 1 : 0;
    if (opts?.reuseAnalysis) {
      setSfxSeed(nextSeed);
    }
    const unsubscribe = api.autoSfx.subscribeProgress(clip.id, (ev) => {
      setSfxProgressPct(ev.progressPct);
      setSfxProgressMsg(ev.message);
    });
    try {
      const res = await api.autoSfx.generate(clip.id, {
        autoSfx: {
          ...autoSfx,
          enabled: true,
        },
        reuseAnalysis: Boolean(opts?.reuseAnalysis),
        applyImmediately: false,
        seed: nextSeed,
      });
      setClip(res.clip);
      const nextCfg = createDefaultClientAutoSfxConfig(res.autoSfx);
      setAutoSfx(nextCfg);
      const draftOrEvents =
        nextCfg.hasPendingDraft && nextCfg.draftEvents
          ? nextCfg.draftEvents
          : nextCfg.events;
      setSelectedSfxId(draftOrEvents[0]?.id ?? null);
      if (!res.cancelled) {
        setSfxProgressPct(100);
        setPreviewMode('live');
      }
      onClipUpdated();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao gerar efeitos sonoros automáticos.'
      );
    } finally {
      unsubscribe();
      setGeneratingAutoSfx(false);
    }
  };

  const handleCancelAutoSfx = async () => {
    if (!clip) return;
    try {
      const res = await api.autoSfx.cancel(clip.id);
      setClip(res.clip);
      setAutoSfx(createDefaultClientAutoSfxConfig(res.autoSfx));
      setGeneratingAutoSfx(false);
      setSfxProgressPct(0);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao cancelar análise de Auto SFX.'
      );
    }
  };

  const handleToggleSfxMixPreview = async () => {
    if (!clip) return;
    if (sfxPreviewActive) {
      setSfxPreviewActive(false);
      sfxMixAudioRef.current?.pause();
      return;
    }
    setRenderingSfxPreview(true);
    setError(null);
    try {
      const activeList =
        autoSfx.hasPendingDraft && Array.isArray(autoSfx.draftEvents)
          ? autoSfx.draftEvents
          : autoSfx.events;
      const res = await api.autoSfx.preview(clip.id, {
        autoSfx,
        events: activeList,
      });
      setSfxPreviewUrl(res.previewUrl);
      setPreviewMode('live');
      setSfxPreviewActive(true);
      const video = videoRef.current;
      if (video && video.paused) {
        void video.play().catch(() => undefined);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao gerar prévia mixada de SFX.'
      );
    } finally {
      setRenderingSfxPreview(false);
    }
  };

  const handleAutoSfxAction = async (payload: {
    action:
      | 'apply_draft'
      | 'discard_draft'
      | 'update_event'
      | 'delete_event'
      | 'add_manual_event'
      | 'remove_all'
      | 'undo'
      | 'redo';
    eventId?: string;
    eventPatch?: Partial<AutoSfxEvent>;
    manualEvent?: { sfxId: string; startSec: number; volume?: number; durationSec?: number };
  }) => {
    if (!clip) return;
    setError(null);
    setSfxPreviewActive(false);
    sfxMixAudioRef.current?.pause();
    try {
      const res = await api.autoSfx.performAction(clip.id, payload);
      setClip(res.clip);
      const nextCfg = createDefaultClientAutoSfxConfig(res.autoSfx);
      setAutoSfx(nextCfg);
      const list =
        nextCfg.hasPendingDraft && Array.isArray(nextCfg.draftEvents)
          ? nextCfg.draftEvents
          : nextCfg.events;
      if (payload.action === 'delete_event' || payload.action === 'remove_all' || payload.action === 'discard_draft') {
        setSelectedSfxId(list[0]?.id ?? null);
      } else if (payload.action === 'add_manual_event' && list.length > 0) {
        const added = [...list].sort((a, b) => Math.abs(a.startSec - (payload.manualEvent?.startSec ?? 0)) - Math.abs(b.startSec - (payload.manualEvent?.startSec ?? 0)))[0];
        if (added) setSelectedSfxId(added.id);
      }
      onClipUpdated();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao atualizar trilha de efeitos sonoros.'
      );
    }
  };

  const handleGenerateAutoZoom = async (opts?: {
    reuseAnalysis?: boolean;
    applyImmediately?: boolean;
  }) => {
    if (!clip) return;
    setGeneratingAutoZoom(true);
    setZoomProgressPct(6);
    setZoomProgressMsg('Iniciando rastreamento facial e análise multimodal...');
    setError(null);
    const nextSeed = opts?.reuseAnalysis ? zoomSeed + 1 : 0;
    if (opts?.reuseAnalysis) {
      setZoomSeed(nextSeed);
    }
    const unsubscribe = api.autoZoom.subscribeProgress(clip.id, (ev) => {
      setZoomProgressPct(ev.progressPct);
      setZoomProgressMsg(ev.message);
    });
    try {
      const res = await api.autoZoom.generate(clip.id, {
        autoZoom: {
          ...autoZoom,
          enabled: true,
        },
        reuseAnalysis: Boolean(opts?.reuseAnalysis),
        applyImmediately: Boolean(opts?.applyImmediately),
        seed: nextSeed,
      });
      setClip(res.clip);
      const nextCfg = createDefaultClientAutoZoomConfig(res.autoZoom);
      setAutoZoom(nextCfg);
      const list =
        nextCfg.hasPendingDraft && nextCfg.draftKeyframes
          ? nextCfg.draftKeyframes
          : nextCfg.keyframes;
      setSelectedZoomId(list[0]?.id ?? null);
      if (!res.cancelled) {
        setZoomProgressPct(100);
        setPreviewMode('live');
        setCompareView('after');
      }
      onClipUpdated();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao gerar keyframes de Auto Zoom.'
      );
    } finally {
      unsubscribe();
      setGeneratingAutoZoom(false);
    }
  };

  const handleCancelAutoZoom = async () => {
    if (!clip) return;
    try {
      const res = await api.autoZoom.cancel(clip.id);
      setClip(res.clip);
      setAutoZoom(createDefaultClientAutoZoomConfig(res.autoZoom));
      setGeneratingAutoZoom(false);
      setZoomProgressPct(0);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao cancelar análise de Auto Zoom.'
      );
    }
  };

  const handleAutoZoomAction = async (payload: {
    action:
      | 'apply_draft'
      | 'discard_draft'
      | 'update_keyframe'
      | 'delete_keyframe'
      | 'add_manual_keyframe'
      | 'remove_all'
      | 'undo'
      | 'redo';
    keyframeId?: string;
    keyframePatch?: Partial<AutoZoomKeyframe>;
    manualKeyframe?: {
      startSec: number;
      endSec?: number;
      peakZoom?: number;
      focusX?: number;
      focusY?: number;
      movementType?: AutoZoomMovementType;
      label?: string;
    };
  }) => {
    if (!clip) return;
    setError(null);
    try {
      const res = await api.autoZoom.performAction(clip.id, payload);
      setClip(res.clip);
      const nextCfg = createDefaultClientAutoZoomConfig(res.autoZoom);
      setAutoZoom(nextCfg);
      const list =
        nextCfg.hasPendingDraft && Array.isArray(nextCfg.draftKeyframes)
          ? nextCfg.draftKeyframes
          : nextCfg.keyframes;
      if (
        payload.action === 'delete_keyframe' ||
        payload.action === 'remove_all' ||
        payload.action === 'discard_draft'
      ) {
        setSelectedZoomId(list[0]?.id ?? null);
      } else if (payload.action === 'add_manual_keyframe' && list.length > 0) {
        const added = [...list].sort(
          (a, b) =>
            Math.abs(a.startSec - (payload.manualKeyframe?.startSec ?? 0)) -
            Math.abs(b.startSec - (payload.manualKeyframe?.startSec ?? 0))
        )[0];
        if (added) setSelectedZoomId(added.id);
      }
      setPreviewMode('live');
      setCompareView('after');
      onClipUpdated();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao atualizar trilha de Auto Zoom.'
      );
    }
  };

  const handleGenerateAutoTransitions = async (opts?: {
    reuseAnalysis?: boolean;
    applyImmediately?: boolean;
    randomize?: boolean;
  }) => {
    if (!clip) return;
    setGeneratingAutoTransitions(true);
    setTransitionsProgressPct(8);
    setTransitionsProgressMsg('Detectando cenas, cortes e mudanças de assunto...');
    setApplyAllTransitionsMsg(null);
    setError(null);
    const unsubscribe = api.autoTransitions.subscribeProgress(clip.id, (ev) => {
      setTransitionsProgressPct(ev.progressPct);
      setTransitionsProgressMsg(ev.message);
    });
    try {
      const res = await api.autoTransitions.generate(clip.id, {
        autoTransitions: {
          ...autoTransitions,
          enabled: true,
        },
        reuseAnalysis: Boolean(opts?.reuseAnalysis),
        applyImmediately: Boolean(opts?.applyImmediately),
        randomize: Boolean(opts?.randomize),
      });
      setClip(res.clip);
      const nextCfg = createDefaultClientAutoTransitionConfig(res.autoTransitions);
      setAutoTransitions(nextCfg);
      const list =
        nextCfg.hasPendingDraft && Array.isArray(nextCfg.draftEvents)
          ? nextCfg.draftEvents
          : nextCfg.events;
      setSelectedTransitionId(list[0]?.id ?? null);
      if (!res.cancelled) {
        setTransitionsProgressPct(100);
        setPreviewMode('live');
        setCompareView('after');
      }
      onClipUpdated();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao gerar Auto Transitions.'
      );
    } finally {
      unsubscribe();
      setGeneratingAutoTransitions(false);
    }
  };

  const handleCancelAutoTransitions = async () => {
    if (!clip) return;
    try {
      const res = await api.autoTransitions.cancel(clip.id);
      setClip(res.clip);
      setAutoTransitions(createDefaultClientAutoTransitionConfig(res.autoTransitions));
      setGeneratingAutoTransitions(false);
      setTransitionsProgressPct(0);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao cancelar análise de Auto Transitions.'
      );
    }
  };

  const handleAutoTransitionsAction = async (payload: {
    action:
      | 'apply_draft'
      | 'discard_draft'
      | 'update_event'
      | 'delete_event'
      | 'add_manual_event'
      | 'remove_all'
      | 'undo'
      | 'redo';
    eventId?: string;
    patch?: Partial<AutoTransitionEvent>;
    event?: Partial<AutoTransitionEvent> & { startSec: number; type: AutoTransitionType };
  }) => {
    if (!clip) return;
    setError(null);
    try {
      const res = await api.autoTransitions.performAction(clip.id, payload);
      setClip(res.clip);
      const nextCfg = createDefaultClientAutoTransitionConfig(res.autoTransitions);
      setAutoTransitions(nextCfg);
      const list =
        nextCfg.hasPendingDraft && Array.isArray(nextCfg.draftEvents)
          ? nextCfg.draftEvents
          : nextCfg.events;
      if (
        payload.action === 'delete_event' ||
        payload.action === 'remove_all' ||
        payload.action === 'discard_draft'
      ) {
        setSelectedTransitionId(list[0]?.id ?? null);
      } else if (payload.action === 'add_manual_event' && list.length > 0) {
        const targetT = payload.event?.startSec ?? 0;
        const added = [...list].sort(
          (a, b) => Math.abs(a.startSec - targetT) - Math.abs(b.startSec - targetT)
        )[0];
        if (added) setSelectedTransitionId(added.id);
      }
      setPreviewMode('live');
      setCompareView('after');
      onClipUpdated();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao atualizar trilha de Auto Transitions.'
      );
    }
  };

  const handleApplyAutoTransitionsToAll = async () => {
    if (!clip) return;
    setApplyingAllTransitions(true);
    setApplyAllTransitionsMsg(null);
    setError(null);
    try {
      const res = await api.autoTransitions.applyToAllClips(clip.projectId, {
        sourceClipId: clip.id,
        autoTransitions: {
          ...autoTransitions,
          enabled: true,
        },
        regenerate: true,
      });
      setApplyAllTransitionsMsg(
        `Aplicado em ${res.updatedCount} corte${res.updatedCount === 1 ? '' : 's'} compatíve${res.updatedCount === 1 ? 'l' : 'is'}.`
      );
      onClipUpdated();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao aplicar Auto Transitions em lote.'
      );
    } finally {
      setApplyingAllTransitions(false);
    }
  };

  const handlePreviewTransitionEvent = (ev: AutoTransitionEvent) => {
    setPreviewMode('live');
    setCompareView('after');
    const dur = Math.max(0.5, endTime - startTime);
    const seekRel =
      ev.type === 'fade_in'
        ? 0
        : ev.type === 'fade_out'
          ? Math.max(0, dur - ev.durationSec - 0.35)
          : Math.max(0, ev.startSec - ev.durationSec * 0.75 - 0.35);
    const absTarget = startTime + seekRel;
    if (videoRef.current) {
      videoRef.current.currentTime = absTarget;
      setCurrentTime(absTarget);
      void videoRef.current.play().catch(() => undefined);
    } else {
      setCurrentTime(absTarget);
    }
  };

  const handlePreviewAutoTransitions = () => {
    const events = resolveClientEffectiveTransitionEvents(autoTransitions, true);
    if (!events.length) {
      void handleGenerateAutoTransitions({ reuseAnalysis: Boolean(autoTransitions.analysisCache), applyImmediately: false });
      return;
    }
    const first = events.find((e) => e.type !== 'fade_in') ?? events[0];
    setSelectedTransitionId(first.id);
    handlePreviewTransitionEvent(first);
  };

  const handleAnalyzeAutoColor = async (opts?: {
    mode?: AutoColorMode;
    smartScene?: boolean;
    reuseAnalysis?: boolean;
  }) => {
    if (!clip) return;
    setAnalyzingAutoColor(true);
    setColorProgressPct(8);
    setColorProgressMsg('Iniciando análise inteligente de frames...');
    setApplyAllColorsMsg(null);
    setError(null);
    const unsubscribe = api.autoColor.subscribeProgress(clip.id, (ev) => {
      setColorProgressPct(ev.progressPct);
      setColorProgressMsg(ev.message);
    });
    try {
      const nextMode = opts?.mode ?? (autoColor.mode === 'reset' ? 'auto' : autoColor.mode);
      const nextSmartScene = opts?.smartScene ?? autoColor.smartScene;
      const res = await api.autoColor.generate(clip.id, {
        autoColor: {
          ...autoColor,
          enabled: true,
          mode: nextMode,
          smartScene: nextSmartScene,
        },
        reuseAnalysis: Boolean(opts?.reuseAnalysis),
        applyImmediately: true,
      });
      setClip(res.clip);
      const nextCfg = createDefaultClientAutoColorConfig(res.autoColor);
      setAutoColor(nextCfg);
      setSelectedColorSegmentId(nextCfg.segments[0]?.id ?? null);
      if (!res.cancelled) {
        setColorProgressPct(100);
        setPreviewMode('live');
        setCompareView('after');
      }
      onClipUpdated();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao analisar cores com IA.'
      );
    } finally {
      unsubscribe();
      setAnalyzingAutoColor(false);
    }
  };

  const handleCancelAutoColor = async () => {
    if (!clip) return;
    try {
      const res = await api.autoColor.cancel(clip.id);
      setClip(res.clip);
      setAutoColor(createDefaultClientAutoColorConfig(res.autoColor));
      setAnalyzingAutoColor(false);
      setColorProgressPct(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao cancelar análise de cor.');
    }
  };

  const handleAutoColorAction = async (
    payload: Parameters<typeof api.autoColor.performAction>[1]
  ) => {
    if (!clip) return;
    setError(null);
    try {
      const res = await api.autoColor.performAction(clip.id, payload);
      setClip(res.clip);
      const nextCfg = createDefaultClientAutoColorConfig(res.autoColor);
      setAutoColor(nextCfg);
      if (!selectedColorSegmentId && nextCfg.segments[0]) {
        setSelectedColorSegmentId(nextCfg.segments[0].id);
      }
      setPreviewMode('live');
      setCompareView('after');
      onClipUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar correção de cor.');
    }
  };

  const handleUpdateColorAdjustments = (
    patch: Partial<AutoColorAdjustments>,
    targetSegmentId?: string | null
  ) => {
    setPreviewMode('live');
    setCompareView('after');
    setAutoColor((prev) => {
      if (prev.smartScene && targetSegmentId) {
        const nextSegs = prev.segments.map((seg) =>
          seg.id === targetSegmentId
            ? {
                ...seg,
                adjustments: sanitizeClientAdjustments({
                  ...seg.adjustments,
                  ...patch,
                }),
                isManual: true,
              }
            : seg
        );
        return {
          ...prev,
          enabled: true,
          mode: prev.mode === 'reset' ? 'auto' : prev.mode,
          segments: nextSegs,
        };
      }
      const nextAdj = sanitizeClientAdjustments({
        ...prev.adjustments,
        ...patch,
      });
      return {
        ...prev,
        enabled: true,
        mode: prev.mode === 'reset' ? 'auto' : prev.mode,
        adjustments: nextAdj,
      };
    });
  };

  const handleSelectColorMode = (mode: AutoColorMode) => {
    setPreviewMode('live');
    setCompareView('after');
    if (mode === 'reset') {
      void handleAutoColorAction({ action: 'reset' });
      return;
    }
    if (autoColor.analysisCache) {
      void handleAutoColorAction({ action: 'set_mode', mode });
    } else {
      void handleAnalyzeAutoColor({ mode, smartScene: autoColor.smartScene });
    }
  };

  const handleApplyColor = async () => {
    if (!clip) return;
    if (autoColor.hasPendingDraft) {
      await handleAutoColorAction({ action: 'apply_draft' });
      return;
    }
    try {
      const { clip: updated } = await api.clips.update(clip.id, {
        autoColor: {
          ...autoColor,
          enabled: autoColor.mode !== 'reset' && autoColor.enabled,
        },
      });
      setClip(updated);
      if (updated.autoColor) {
        setAutoColor(createDefaultClientAutoColorConfig(updated.autoColor));
      }
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 1800);
      onClipUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao aplicar correção de cor.');
    }
  };

  const handleApplyColorToAllClips = async () => {
    if (!clip) return;
    setApplyingAllColors(true);
    setApplyAllColorsMsg(null);
    setError(null);
    try {
      const res = await api.autoColor.applyToAllClips(clip.projectId, {
        sourceClipId: clip.id,
        autoColor: {
          ...autoColor,
          enabled: true,
        },
        regenerate: true,
      });
      setApplyAllColorsMsg(
        `Aplicado em ${res.updatedCount} corte${res.updatedCount === 1 ? '' : 's'} do projeto.`
      );
      onClipUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao aplicar cores em lote.');
    } finally {
      setApplyingAllColors(false);
    }
  };

  const colorCompareMode: ColorCompareMode = colorSplitActive
    ? 'split'
    : compareView === 'before'
      ? 'before'
      : 'after';

  const handleChangeColorCompareMode = (mode: ColorCompareMode) => {
    setPreviewMode('live');
    if (mode === 'split') {
      setCompareView('after');
      setColorSplitActive(true);
    } else {
      setColorSplitActive(false);
      setCompareView(mode);
    }
  };

  const handleSuggestSfxForTransition = async (
    startSec: number,
    type: AutoTransitionType
  ) => {
    if (!clip) return;
    const existing =
      autoSfx.hasPendingDraft && Array.isArray(autoSfx.draftEvents)
        ? autoSfx.draftEvents
        : autoSfx.events;
    if (existing.some((ev) => Math.abs(ev.startSec - startSec) <= 0.48)) {
      return;
    }
    const preferWhoosh =
      type === 'zoom_blur' || type === 'smooth_zoom_in' || type === 'smooth_zoom_out';
    const match =
      (preferWhoosh
        ? sfxLibrary.find(
            (s) =>
              s.category === 'transitions' &&
              (s.subType.includes('whoosh') || s.tags.some((t) => t.includes('whoosh')))
          )
        : sfxLibrary.find((s) => s.category === 'transitions')) ??
      sfxLibrary.find((s) => s.category === 'transitions' || s.category === 'impact') ??
      sfxLibrary[0];
    if (!match) return;
    await handleAutoSfxAction({
      action: 'add_manual_event',
      manualEvent: {
        sfxId: match.id,
        startSec: Number(Math.max(0, startSec - 0.1).toFixed(2)),
      },
    });
  };

  const handlePlaySoloSfx = (item: SfxLibraryClientItem) => {
    const audio = sfxSoloAudioRef.current;
    if (!audio) return;
    if (playingSoloSfxId === item.id) {
      audio.pause();
      setPlayingSoloSfxId(null);
      return;
    }
    audio.src = item.url;
    audio.volume = Math.min(1, item.defaultVolume * 1.1);
    void audio
      .play()
      .then(() => setPlayingSoloSfxId(item.id))
      .catch(() => setPlayingSoloSfxId(null));
  };

  const handleUploadSfx = async (file: File, category: SfxCategory) => {
    setUploadingSfx(true);
    setError(null);
    try {
      const res = await api.sfx.upload(file, category);
      const listRes = await api.sfx.listLibrary();
      setSfxLibrary(listRes.items ?? []);
      if (res.item && clip) {
        await handleAutoSfxAction({
          action: 'add_manual_event',
          manualEvent: {
            sfxId: res.item.id,
            startSec: Math.max(0, Math.min(clipDuration - 0.25, relPlayheadSec)),
          },
        });
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao importar efeito sonoro WAV/MP3.'
      );
    } finally {
      setUploadingSfx(false);
    }
  };

  const handleApplySpeechCleanup = async () => {
    if (!clip) return;
    setApplyingCleanup(true);
    setCleanupProgressPct(8);
    setCleanupProgressMsg('Iniciando análise de fala...');
    setError(null);
    const unsubscribe = api.speechCleanup.subscribeProgress(clip.id, (ev) => {
      setCleanupProgressPct(ev.progressPct);
      setCleanupProgressMsg(ev.message);
    });
    try {
      const res = await api.speechCleanup.apply(clip.id, {
        speechCleanup: {
          ...speechCleanup,
          enabled: true,
        },
      });
      const dur = Math.max(1, res.clip.endTime - res.clip.startTime);
      setClip(res.clip);
      setSpeechCleanup(buildClientSpeechCleanupConfig(dur, res.speechCleanup));
      if (res.clip.talkingEdit) {
        setTalkingEdit(res.clip.talkingEdit);
      }
      setCleanupTranscriptText(res.transcriptText);
      setPreviewMode('live');
      setCompareView('after');
      setCleanupProgressPct(100);
      onClipUpdated();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao aplicar limpeza de fala.'
      );
    } finally {
      unsubscribe();
      setApplyingCleanup(false);
    }
  };

  const handleSpeechCleanupAction = async (
    action: SpeechCleanupAction,
    changeIds?: string[]
  ) => {
    if (!clip) return;
    setLoadingCleanupAction(true);
    setError(null);
    try {
      const res = await api.speechCleanup.performAction(clip.id, {
        action,
        changeIds,
      });
      const dur = Math.max(1, res.clip.endTime - res.clip.startTime);
      setClip(res.clip);
      setSpeechCleanup(buildClientSpeechCleanupConfig(dur, res.speechCleanup));
      if (res.clip.talkingEdit) {
        setTalkingEdit(res.clip.talkingEdit);
      }
      setCleanupTranscriptText(res.transcriptText);
      setPreviewMode('live');
      if (action === 'restore_original' || action === 'reject_all') {
        setCompareView('before');
      } else if (res.speechCleanup.changes.some((c) => c.status === 'approved')) {
        setCompareView('after');
      }
      onClipUpdated();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao atualizar revisão da limpeza de fala.'
      );
    } finally {
      setLoadingCleanupAction(false);
    }
  };

  const handleToggleFavoriteHookHeadline = async (headline: string) => {
    const clean = headline.trim();
    if (!clean) return;
    const exists = favoriteHookHeadlines.includes(clean);
    const next = exists
      ? favoriteHookHeadlines.filter((item) => item !== clean)
      : [clean, ...favoriteHookHeadlines].slice(0, 60);
    setFavoriteHookHeadlines(next);
    try {
      const res = await api.settings.update({ favoriteHookHeadlines: next });
      setFavoriteHookHeadlines(res.settings.favoriteHookHeadlines ?? next);
    } catch {
      // keep optimistic local state
    }
  };

  const handleRegenerateAutoHook = async () => {
    if (!clip) return;
    setGeneratingHookSuggestions(true);
    setError(null);
    try {
      const seed = Math.floor(Math.random() * 8) + 1;
      const res = await api.autoHook.regenerateForClip(clip.id, { seed });
      setClip(res.clip);
      setAutoHook((prev) =>
        buildClientAutoHookConfig(prev.styleId, {
          ...prev,
          enabled: true,
          suggestions: res.suggestions,
          selectedSuggestionIndex: 0,
          headlineText: res.suggestions[0]?.text || prev.headlineText,
          analysisSummary: res.clip.autoHook?.analysisSummary ?? prev.analysisSummary,
        })
      );
      setPreviewMode('live');
      onClipUpdated();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Erro ao gerar sugestões de headline para o Auto Hook.'
      );
    } finally {
      setGeneratingHookSuggestions(false);
    }
  };

  const handleAnalyzeAutoHookPosition = async () => {
    if (!clip) return;
    setAnalyzingHookPosition(true);
    setError(null);
    try {
      const res = await api.autoHook.analyzeClip(clip.id, {
        placement: 'smart_face',
        autoSelectTemplate: autoHook.autoSelectTemplate,
      });
      setClip(res.clip);
      setAutoHook((prev) =>
        buildClientAutoHookConfig(
          prev.autoSelectTemplate ? res.autoHook.styleId : prev.styleId,
          {
            ...prev,
            placement: 'smart_face',
            position: res.autoHook.position,
            analysisSummary: res.autoHook.analysisSummary ?? prev.analysisSummary,
            suggestions:
              prev.suggestions && prev.suggestions.length > 0
                ? prev.suggestions
                : res.autoHook.suggestions,
            headlineText: prev.headlineText?.trim()
              ? prev.headlineText
              : res.autoHook.headlineText,
          }
        )
      );
      setShowHookFaceGuide(true);
      setPreviewMode('live');
      onClipUpdated();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Erro ao analisar posicionamento inteligente do Auto Hook.'
      );
    } finally {
      setAnalyzingHookPosition(false);
    }
  };

  const handleTestAutoHookOpening = () => {
    const startAt = startTime + (autoHook.timing?.startOffsetSec ?? 0);
    setPreviewMode('live');
    setCompareView('after');
    seekToAbsolute(startAt);
    const video = videoRef.current;
    if (video) {
      void video.play().catch(() => undefined);
    }
    const bot = bottomVideoRef.current;
    if (bot && (framingMode === 'split_screen' || framingMode === 'smart_layout')) {
      bot.currentTime = startAt;
      void bot.play().catch(() => undefined);
    }
    const rgt = rightVideoRef.current;
    if (rgt && framingMode === 'smart_layout') {
      rgt.currentTime = startAt;
      void rgt.play().catch(() => undefined);
    }
  };

  const handleToggleMusicPreview = () => {
    if (!talkingEdit) return;
    const audio = audioPreviewRef.current;
    if (!audio) return;
    if (previewingMusic) {
      audio.pause();
      setPreviewingMusic(false);
      return;
    }
    const src = talkingEdit.backgroundMusic.customRelativePath
      ? buildCustomMusicUrl(talkingEdit.backgroundMusic.customRelativePath)
      : `/api/v1/music/library/${talkingEdit.backgroundMusic.trackId || 'lofi-chill'}`;
    if (!src) return;
    audio.src = src;
    audio.volume = Math.min(0.8, (talkingEdit.backgroundMusic.volume || 0.14) * 2.2);
    void audio
      .play()
      .then(() => setPreviewingMusic(true))
      .catch(() => setPreviewingMusic(false));
  };

  const handleUploadBrollAsset = async (slotId: string, file: File) => {
    if (!clip || !talkingEdit) return;
    setUploadingBrollId(slotId);
    setError(null);
    try {
      const uploaded = await api.clips.uploadBroll(clip.id, file);
      setTalkingEdit((prev) =>
        prev
          ? {
              ...prev,
              broll: {
                ...prev.broll,
                suggestions: prev.broll.suggestions.map((item) =>
                  item.id === slotId
                    ? {
                        ...item,
                        status: 'accepted',
                        assetType: uploaded.assetType,
                        assetRelativePath: uploaded.relativePath,
                        isIllustrative: false,
                        title: uploaded.filename.replace(/\.[^.]+$/, '').slice(0, 40),
                      }
                    : item
                ),
              },
            }
          : prev
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao enviar mídia de B-Roll.'
      );
    } finally {
      setUploadingBrollId(null);
    }
  };

  const handleUploadCustomMusicEditor = async (file: File) => {
    if (!clip || !talkingEdit) return;
    setUploadingCustomMusic(true);
    setError(null);
    try {
      const uploaded = await api.projects.uploadMusic(clip.projectId, file);
      setTalkingEdit((prev) =>
        prev
          ? {
              ...prev,
              backgroundMusic: {
                ...prev.backgroundMusic,
                enabled: true,
                customRelativePath: uploaded.relativePath,
                customFilename: uploaded.filename,
              },
            }
          : prev
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao enviar música de fundo.'
      );
    } finally {
      setUploadingCustomMusic(false);
    }
  };

  const handleCancelExport = async () => {
    if (!clip || !exporting || cancellingExport) return;
    setCancellingExport(true);
    setExportProgressMsg('Cancelando exportação...');
    const activeTaskKey = exportTaskKeyRef.current || undefined;
    exportAbortControllerRef.current?.abort();
    try {
      await api.clips.cancelExport(clip.id, activeTaskKey);
    } catch {
      // Local abort already stopped client-side preparation/download
    } finally {
      const refreshed = await api.clips.get(clip.id, true).catch(() => null);
      if (refreshed?.clip) {
        setClip(refreshed.clip);
        onClipUpdated();
      }
      setCancellingExport(false);
      setExporting(false);
      setExportProgressPct(0);
      setExportProgressMsg('');
      setExportError(null);
      setError(null);
      setExportCancelledMsg(
        'Exportação cancelada. Ajuste o que precisar e exporte novamente.'
      );
      flashShortcutToast('Exportação cancelada');
    }
  };

  const handleStartExport = async (payload: ExportSidebarPayload) => {
    if (!clip || exporting) return;
    const runId = ++exportRunIdRef.current;
    const controller = new AbortController();
    exportAbortControllerRef.current = controller;
    exportTaskKeyRef.current = null;

    setExporting(true);
    setCancellingExport(false);
    setExportError(null);
    setExportSuccessMsg(null);
    setExportCancelledMsg(null);
    setExportProgressPct(6);
    setExportProgressMsg('Salvando alterações...');
    setError(null);
    try {
      const saved = await handleSave({ silent: true });
      if (controller.signal.aborted) {
        throw new ExportCancelledError();
      }
      if (!saved) {
        throw new Error('Não foi possível salvar as alterações antes de exportar.');
      }

      const cleanBase =
        payload.filename
          .replace(/\.(mp4|mov|webm|mkv)$/i, '')
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, '-')
          .replace(/^-+|-+$/g, '') || clip.id;
      const fallbackFilename = `${cleanBase}.${payload.format}`;
      const downloadUrl = api.clips.getDownloadUrl(clip.id, {
        subtitleSource: payload.subtitleSource,
        audioMode: payload.audioMode,
        resolution: payload.resolution,
        fps: payload.fps,
        format: payload.format,
        codec: payload.codec,
        quality: payload.quality,
        filename: payload.filename,
      });

      await downloadFileFromApi(downloadUrl, fallbackFilename, {
        signal: controller.signal,
        onTaskKey: (tk) => {
          if (exportRunIdRef.current === runId) {
            exportTaskKeyRef.current = tk;
          }
        },
        onProgress: ({ message, progressPct }) => {
          if (controller.signal.aborted || exportRunIdRef.current !== runId) return;
          if (message) setExportProgressMsg(message);
          if (typeof progressPct === 'number') setExportProgressPct(progressPct);
        },
      });

      if (controller.signal.aborted) {
        throw new ExportCancelledError();
      }

      const refreshed = await api.clips.get(clip.id, true).catch(() => null);
      if (refreshed?.clip) {
        setClip(refreshed.clip);
        onClipUpdated();
      }
      if (exportRunIdRef.current === runId) {
        setExportProgressPct(100);
        setExportSuccessMsg(`Arquivo ${fallbackFilename} exportado!`);
      }
    } catch (err) {
      if (isExportCancelledError(err) || controller.signal.aborted) {
        if (exportRunIdRef.current === runId) {
          setExportError(null);
          setError(null);
          setExportCancelledMsg(
            'Exportação cancelada. Ajuste o que precisar e exporte novamente.'
          );
        }
        return;
      }
      const msg = err instanceof Error ? err.message : 'Erro ao exportar arquivo.';
      if (exportRunIdRef.current === runId) {
        setExportError(msg);
        setError(msg);
      }
    } finally {
      if (exportRunIdRef.current === runId) {
        if (exportAbortControllerRef.current === controller) {
          exportAbortControllerRef.current = null;
        }
        exportTaskKeyRef.current = null;
        setExporting(false);
        setCancellingExport(false);
      }
    }
  };

  useEffect(() => {
    return () => {
      exportAbortControllerRef.current?.abort();
    };
  }, []);

  const handleDownloadSubtitles = async (format: 'srt' | 'vtt') => {
    if (!clip || exporting) return;
    setExporting(true);
    setExportError(null);
    setExportSuccessMsg(null);
    setExportProgressPct(40);
    setExportProgressMsg(`Gerando legendas .${format.toUpperCase()}...`);
    try {
      await handleSave({ silent: true });
      const slug =
        (title || clip.title || clip.id)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || clip.id;
      await downloadFileFromApi(
        api.captionTranslation.getExportSubtitlesUrl(clip.id, {
          format,
          source: 'auto',
        }),
        `${slug}.${format}`
      );
      setExportProgressPct(100);
      setExportSuccessMsg(`Legendas .${format.toUpperCase()} baixadas!`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao exportar legendas.';
      setExportError(msg);
      setError(msg);
    } finally {
      setExporting(false);
    }
  };

  const handleGenerateAiEmojis = async () => {
    if (!clip) return;
    setGeneratingAiEmojis(true);
    setError(null);
    try {
      const res = await api.aiEmojis.generate(clip.id, {
        aiEmojiConfig: {
          ...aiEmojiConfig,
          enabled: true,
        },
      });
      setClip(res.clip);
      setAiEmojiConfig(sanitizeClientAiEmojiConfig(res.aiEmojiConfig));
      if (res.transcript) {
        setTranscript(res.transcript);
        setSegments(res.transcript.segments);
      }
      if (!subtitleStyle.enabled) {
        setSubtitleStyle((s) => ({ ...s, enabled: true }));
      }
      setPreviewMode('live');
      setCompareView('after');
      onClipUpdated();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Erro ao gerar emojis inteligentes nas legendas.'
      );
    } finally {
      setGeneratingAiEmojis(false);
    }
  };

  const handleClearAiEmojis = async () => {
    if (!clip) return;
    setClearingAiEmojis(true);
    setError(null);
    try {
      const res = await api.aiEmojis.clear(clip.id);
      setClip(res.clip);
      setAiEmojiConfig(sanitizeClientAiEmojiConfig(res.aiEmojiConfig));
      if (res.transcript) {
        setTranscript(res.transcript);
        setSegments(res.transcript.segments);
      } else {
        setSegments((prev) =>
          prev.map((seg) =>
            seg.end > startTime && seg.start < endTime
              ? { ...seg, emojis: undefined }
              : seg
          )
        );
      }
      onClipUpdated();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao remover emojis das legendas.'
      );
    } finally {
      setClearingAiEmojis(false);
    }
  };

  const handleUpdateSegmentEmojis = (
    segmentId: string,
    nextEmojis: SubtitleEmojiItem[] | undefined
  ) => {
    setSegments((prev) =>
      prev.map((seg) => (seg.id === segmentId ? { ...seg, emojis: nextEmojis } : seg))
    );
  };

  const handleGenerateVoiceDubbing = async (opts?: { forceRegenerate?: boolean }) => {
    if (!clip) return;
    setGeneratingVoiceDubbing(true);
    setDubbingProgressPct(6);
    setDubbingProgressMsg('Iniciando transcrição e tradução contextual...');
    setError(null);
    const unsubscribe = api.voiceDubbing.subscribeProgress(clip.id, (ev) => {
      setDubbingProgressPct(ev.progressPct);
      setDubbingProgressMsg(ev.message);
    });
    try {
      const res = await api.voiceDubbing.generate(clip.id, {
        voiceDubbing: {
          ...voiceDubbing,
          enabled: true,
        },
        applyImmediately: false,
        forceRegenerate: Boolean(opts?.forceRegenerate),
      });
      setClip(res.clip);
      const nextCfg = createDefaultClientVoiceDubbingConfig(res.voiceDubbing);
      setVoiceDubbing(nextCfg);
      if (!res.cancelled) {
        setDubbingProgressPct(100);
        setPreviewMode('live');
        setCompareView('after');
        setDubAbMode('dubbed');
      }
      onClipUpdated();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao gerar dublagem de voz.'
      );
    } finally {
      unsubscribe();
      setGeneratingVoiceDubbing(false);
    }
  };

  const handleCancelVoiceDubbing = async () => {
    if (!clip) return;
    try {
      const res = await api.voiceDubbing.cancel(clip.id);
      setClip(res.clip);
      setVoiceDubbing(createDefaultClientVoiceDubbingConfig(res.voiceDubbing));
      setGeneratingVoiceDubbing(false);
      setDubbingProgressPct(0);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao cancelar dublagem.'
      );
    }
  };

  const handleVoiceDubbingAction = async (payload: {
    action:
      | 'apply_draft'
      | 'discard_draft'
      | 'remove_dubbing'
      | 'update_segment'
      | 'update_speaker'
      | 'grant_consent'
      | 'update_settings'
      | 'remix'
      | 'undo'
      | 'redo';
    segmentId?: string;
    segmentPatch?: Partial<Pick<DubbedDialogueSegment, 'translatedText' | 'speakerId'>>;
    speakerId?: string;
    speakerPatch?: Partial<DubbedSpeakerProfile>;
    consentGranted?: boolean;
    consentAttestation?: string;
    settings?: Partial<VoiceDubbingConfig>;
  }) => {
    if (!clip) return;
    setError(null);
    try {
      const res = await api.voiceDubbing.performAction(clip.id, payload);
      setClip(res.clip);
      const nextCfg = createDefaultClientVoiceDubbingConfig(res.voiceDubbing);
      setVoiceDubbing(nextCfg);
      if (payload.action === 'remove_dubbing' || payload.action === 'discard_draft') {
        if (!nextCfg.previewAudioRelPath) {
          setDubAbMode('original');
          dubAudioRef.current?.pause();
        }
      } else if (payload.action === 'apply_draft' || payload.action === 'remix') {
        setPreviewMode('live');
        setCompareView('after');
        setDubAbMode('dubbed');
      }
      onClipUpdated();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao atualizar dublagem de voz.'
      );
    }
  };

  const handleRegenerateDubbedSegment = async (payload: {
    segmentId: string;
    customTranslatedText?: string;
    retranslate?: boolean;
  }) => {
    if (!clip) return;
    setError(null);
    try {
      const res = await api.voiceDubbing.regenerateSegment(clip.id, payload);
      setClip(res.clip);
      setVoiceDubbing(createDefaultClientVoiceDubbingConfig(res.voiceDubbing));
      setPreviewMode('live');
      setCompareView('after');
      setDubAbMode('dubbed');
      onClipUpdated();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao regenerar fala dublada.'
      );
    }
  };

  const handleGenerateCaptionTranslation = async () => {
    if (!clip) return;
    setGeneratingCaptionTranslation(true);
    setCaptionProgressPct(8);
    setCaptionProgressMsg('Detectando idioma e traduzindo legendas...');
    setError(null);
    const unsubscribe = api.captionTranslation.subscribeProgress(clip.id, (ev) => {
      setCaptionProgressPct(ev.progressPct);
      setCaptionProgressMsg(ev.message);
    });
    try {
      const res = await api.captionTranslation.generate(clip.id, {
        captionTranslation: {
          ...captionTranslation,
          enabled: true,
        },
        applyImmediately: false,
      });
      setClip(res.clip);
      setCaptionTranslation(
        createDefaultClientCaptionTranslationConfig(res.captionTranslation)
      );
      if (!res.cancelled) {
        setCaptionProgressPct(100);
        setPreviewMode('live');
        setCompareView('after');
        if (!subtitleStyle.enabled) {
          setSubtitleStyle((s) => ({ ...s, enabled: true }));
        }
      }
      onClipUpdated();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao traduzir legendas.'
      );
    } finally {
      unsubscribe();
      setGeneratingCaptionTranslation(false);
    }
  };

  const handleCancelCaptionTranslation = async () => {
    if (!clip) return;
    try {
      const res = await api.captionTranslation.cancel(clip.id);
      setClip(res.clip);
      setCaptionTranslation(
        createDefaultClientCaptionTranslationConfig(res.captionTranslation)
      );
      setGeneratingCaptionTranslation(false);
      setCaptionProgressPct(0);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao cancelar tradução de legendas.'
      );
    }
  };

  const handleCaptionTranslationAction = async (payload: {
    action:
      | 'apply_draft'
      | 'discard_draft'
      | 'restore_original'
      | 'update_segment'
      | 'update_settings'
      | 'undo'
      | 'redo';
    segmentId?: string;
    patch?: Partial<Pick<TranslatedCaptionSegment, 'translatedText' | 'start' | 'end' | 'speaker'>>;
    settings?: Partial<CaptionTranslationConfig>;
  }) => {
    if (!clip) return;
    setError(null);
    try {
      const res = await api.captionTranslation.performAction(clip.id, payload);
      setClip(res.clip);
      setCaptionTranslation(
        createDefaultClientCaptionTranslationConfig(res.captionTranslation)
      );
      if (payload.action === 'apply_draft') {
        setPreviewMode('live');
        setCompareView('after');
        if (!subtitleStyle.enabled) {
          setSubtitleStyle((s) => ({ ...s, enabled: true }));
        }
      }
      onClipUpdated();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao atualizar legendas traduzidas.'
      );
    }
  };

  const handleRegenerateCaptionSegment = async (segmentId: string) => {
    if (!clip) return;
    setError(null);
    try {
      const res = await api.captionTranslation.regenerateSegment(clip.id, { segmentId });
      setClip(res.clip);
      setCaptionTranslation(
        createDefaultClientCaptionTranslationConfig(res.captionTranslation)
      );
      onClipUpdated();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao regenerar linha traduzida.'
      );
    }
  };

  const handleSaveLocalizedVersion = async (lang?: string) => {
    if (!clip) return;
    setSavingLocalizedVersion(true);
    setError(null);
    try {
      const saved = await handleSave();
      const targetId = saved?.id ?? clip.id;
      const targetLang =
        lang ||
        (inspectorTab === 'caption_translation'
          ? captionTranslation.targetLanguage
          : voiceDubbing.targetLanguage) ||
        'en-US';
      const res = await api.localizedVersions.save(targetId, targetLang);
      setClip(res.clip);
      onClipUpdated();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao salvar versão de idioma.'
      );
    } finally {
      setSavingLocalizedVersion(false);
    }
  };

  const handleActivateLocalizedVersion = async (lang: string) => {
    if (!clip) return;
    setError(null);
    try {
      const res = await api.localizedVersions.activate(clip.id, lang);
      setClip(res.clip);
      const nextDub = res.clip.voiceDubbing
        ? createDefaultClientVoiceDubbingConfig(res.clip.voiceDubbing)
        : createDefaultClientVoiceDubbingConfig();
      const nextCap = res.clip.captionTranslation
        ? createDefaultClientCaptionTranslationConfig(res.clip.captionTranslation)
        : createDefaultClientCaptionTranslationConfig();
      setVoiceDubbing(nextDub);
      setCaptionTranslation(nextCap);
      setDubAbMode(
        nextDub.enabled && nextDub.previewAudioRelPath ? 'dubbed' : 'original'
      );
      setPreviewMode('live');
      setCompareView('after');
      onClipUpdated();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao alternar idioma do corte.'
      );
    }
  };

  const handleDeleteLocalizedVersion = async (lang: string) => {
    if (!clip) return;
    setError(null);
    try {
      const res = await api.localizedVersions.remove(clip.id, lang);
      setClip(res.clip);
      onClipUpdated();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao remover versão de idioma.'
      );
    }
  };

  const activeTranslatedCaptionSegments = useMemo(() => {
    if (compareView === 'before') return null;
    const active =
      captionTranslation.enabled ||
      captionTranslation.hasPendingDraft ||
      inspectorTab === 'caption_translation';
    if (!active) return null;
    const list =
      captionTranslation.hasPendingDraft && captionTranslation.draftSegments?.length
        ? captionTranslation.draftSegments
        : captionTranslation.segments;
    return list.length > 0 ? list : null;
  }, [compareView, captionTranslation, inspectorTab]);

  const previewTranscriptSegments = useMemo((): TranscriptSegment[] => {
    if (!activeTranslatedCaptionSegments) return segments;
    return activeTranslatedCaptionSegments.map((tr) => ({
      id: tr.sourceSegmentId || tr.id,
      start: tr.start,
      end: tr.end,
      text: tr.translatedText,
      words: tr.words ?? [],
      speaker: tr.speaker,
      emojis: tr.emojis,
    }));
  }, [activeTranslatedCaptionSegments, segments]);

  // Active subtitle chunk for live preview overlay (respecting cleaned cuts in 'after' mode and AI Emojis)
  const activeSubtitleChunk = useMemo(() => {
    if (!subtitleStyle.enabled) return null;
    const chunkSize = aspectRatio === '9:16' ? 3 : aspectRatio === '4:5' ? 4 : 6;
    const activeApprovedCuts =
      previewMode === 'live' && compareView === 'after' && speechCleanup.enabled
        ? speechCleanup.changes.filter((c) => c.status === 'approved')
        : [];

    for (const seg of previewTranscriptSegments) {
      if (currentTime < seg.start || currentTime > seg.end) continue;
      const rawWords: TranscriptWord[] =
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

      const indexedWords =
        activeApprovedCuts.length > 0
          ? rawWords
              .map((w, origIdx) => ({ w, origIdx }))
              .filter(({ w }) => {
                const relMid = (w.start + w.end) / 2 - startTime;
                return !activeApprovedCuts.some(
                  (c) =>
                    c.type !== 'pause' &&
                    relMid >= c.originalStartSec - 0.02 &&
                    relMid <= c.originalEndSec + 0.02
                );
              })
          : rawWords.map((w, origIdx) => ({ w, origIdx }));

      const visibleEmojis = (seg.emojis ?? []).filter((e) => {
        if (e.source === 'manual') return true;
        if (!aiEmojiConfig.enabled) return false;
        if (e.category && aiEmojiConfig.allowedCategories[e.category] === false) {
          return false;
        }
        return true;
      });

      const secondaryLine =
        bilingualPreview && activeTranslatedCaptionSegments
          ? activeTranslatedCaptionSegments.find(
              (tr) => (tr.sourceSegmentId || tr.id) === seg.id && Math.abs(tr.start - seg.start) < 0.05
            )?.originalText
          : undefined;

      for (let i = 0; i < indexedWords.length; i += chunkSize) {
        const chunkItems = indexedWords.slice(i, i + chunkSize);
        if (chunkItems.length === 0) continue;
        const cStart = chunkItems[0].w.start;
        const cEnd = chunkItems[chunkItems.length - 1].w.end;
        if (currentTime >= cStart - 0.05 && currentTime <= cEnd + 0.15) {
          const origIndices = new Set(chunkItems.map((item) => item.origIdx));
          const minOrigIdx = chunkItems[0].origIdx;
          const maxOrigIdx = chunkItems[chunkItems.length - 1].origIdx;
          const isFirstChunk = i === 0;
          const isLastChunk = i + chunkSize >= indexedWords.length;

          const startEmojis: SubtitleEmojiItem[] = [];
          const afterWordEmojis = new Map<number, SubtitleEmojiItem[]>();
          const endEmojis: SubtitleEmojiItem[] = [];

          for (const em of visibleEmojis) {
            if (em.position === 'start') {
              const targetOrig = Math.max(
                0,
                Math.min(Math.max(0, rawWords.length - 1), em.wordIndex ?? 0)
              );
              if (origIndices.has(targetOrig) || (isFirstChunk && targetOrig < minOrigIdx)) {
                startEmojis.push(em);
              }
            } else if (em.position === 'after_word') {
              const targetOrig = Math.max(
                0,
                Math.min(
                  Math.max(0, rawWords.length - 1),
                  em.wordIndex ?? Math.max(0, rawWords.length - 1)
                )
              );
              const localIdx = chunkItems.findIndex((item) => item.origIdx === targetOrig);
              if (localIdx !== -1) {
                const list = afterWordEmojis.get(localIdx) ?? [];
                list.push(em);
                afterWordEmojis.set(localIdx, list);
              } else if (isLastChunk && targetOrig > maxOrigIdx) {
                endEmojis.push(em);
              }
            } else {
              const targetOrig = Math.max(
                0,
                Math.min(
                  Math.max(0, rawWords.length - 1),
                  em.wordIndex ?? Math.max(0, rawWords.length - 1)
                )
              );
              if (origIndices.has(targetOrig) || (isLastChunk && targetOrig >= maxOrigIdx)) {
                endEmojis.push(em);
              }
            }
          }

          return {
            words: chunkItems.map((item) => item.w),
            startEmojis,
            afterWordEmojis,
            endEmojis,
            secondaryLine,
          };
        }
      }
    }
    return null;
  }, [
    previewTranscriptSegments,
    activeTranslatedCaptionSegments,
    bilingualPreview,
    currentTime,
    subtitleStyle.enabled,
    aspectRatio,
    previewMode,
    compareView,
    speechCleanup.enabled,
    speechCleanup.changes,
    startTime,
    aiEmojiConfig,
  ]);

  const clipSegments = useMemo(() => {
    return previewTranscriptSegments.filter((s) => s.end >= startTime && s.start <= endTime);
  }, [previewTranscriptSegments, startTime, endTime]);

  const relPlayheadSec = Math.max(0, currentTime - startTime);

  const isPipVisibleAtPlayhead = useMemo(
    () =>
      isPipVisibleAtTime(
        pipOverlay,
        (pipOverlay.animationEnabled || pipOverlay.visibilityWindowEnabled) &&
          isPlaying
          ? pipAnimTimeSec
          : relPlayheadSec,
        clipDuration
      ),
    [pipOverlay, isPlaying, pipAnimTimeSec, relPlayheadSec, clipDuration]
  );

  const pipStreamUrl = useMemo(
    () => resolvePipStreamUrl(pipOverlay, media?.id),
    [pipOverlay, media?.id]
  );

  // Sync PiP audio settings with PiP preview video element
  useEffect(() => {
    const pv = pipVideoRef.current;
    if (!pv) return;
    pv.muted = pipOverlay.muted || !isPipVisibleAtPlayhead;
    pv.volume = Math.max(0, Math.min(1, pipOverlay.volume));
    if (!isPipVisibleAtPlayhead && !pv.paused) {
      pv.pause();
    }
  }, [pipOverlay.muted, pipOverlay.volume, pipStreamUrl, pipOverlay.enabled, isPipVisibleAtPlayhead]);

  latestRelPlayheadRef.current = relPlayheadSec;

  // 60fps continuous clock during playback for PiP animations, visibility windows & main time segments
  useEffect(() => {
    const active =
      previewMode === 'live' &&
      compareView === 'after' &&
      (hasMainTimeSegments ||
        (pipOverlay.enabled &&
          (pipOverlay.animationEnabled || pipOverlay.visibilityWindowEnabled) &&
          Boolean(pipStreamUrl)));

    if (!active || !isPlaying) {
      pipAnimClockRef.current = relPlayheadSec;
      pipAnimLastTickRef.current = null;
      setPipAnimTimeSec(relPlayheadSec);
      return;
    }

    pipAnimClockRef.current = latestRelPlayheadRef.current;
    pipAnimLastTickRef.current = performance.now();
    setPipAnimTimeSec(pipAnimClockRef.current);

    let rafId = 0;
    const tick = (now: number) => {
      const prev = pipAnimLastTickRef.current;
      pipAnimLastTickRef.current = now;
      if (prev !== null) {
        const dt = Math.max(0, Math.min(0.1, (now - prev) / 1000));
        pipAnimClockRef.current += dt;
        setPipAnimTimeSec(pipAnimClockRef.current);
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => {
      pipAnimLastTickRef.current = null;
      window.cancelAnimationFrame(rafId);
    };
  }, [
    isPlaying,
    previewMode,
    compareView,
    hasMainTimeSegments,
    pipOverlay.enabled,
    pipOverlay.animationEnabled,
    pipOverlay.visibilityWindowEnabled,
    pipStreamUrl,
  ]);

  useEffect(() => {
    if (!isPlaying) {
      pipAnimClockRef.current = relPlayheadSec;
      setPipAnimTimeSec(relPlayheadSec);
    }
  }, [isPlaying, relPlayheadSec]);

  const pipBoxLayout = useMemo(
    () =>
      computePipBoxLayout({
        pip: pipOverlay,
        aspectRatio,
        fallbackSrcWidth: media?.width,
        fallbackSrcHeight: media?.height,
        relTimeSec: pipOverlay.animationEnabled ? pipAnimTimeSec : relPlayheadSec,
      }),
    [pipOverlay, aspectRatio, media?.width, media?.height, pipAnimTimeSec, relPlayheadSec]
  );

  const pipSwapEval = useMemo(() => {
    if (
      previewMode !== 'live' ||
      compareView !== 'after' ||
      activeComposedSegment.kind !== 'main' ||
      !isPipSwapActive(pipOverlay) ||
      !pipStreamUrl
    ) {
      return null;
    }
    const canvasDims =
      aspectRatio === '9:16'
        ? { w: 1080, h: 1920 }
        : aspectRatio === '4:5'
          ? { w: 1080, h: 1350 }
          : aspectRatio === '1:1'
            ? { w: 1080, h: 1080 }
            : { w: 1920, h: 1080 };
    const holdSec = Math.max(1, Math.min(60, Number(pipOverlay.swapIntervalSec ?? 5)));
    const transSec = Math.max(0.2, Math.min(3, Number(pipOverlay.swapTransitionSec ?? 0.85)));
    const lockCustomEdit =
      !isPlaying &&
      (pipOverlay.swapStyle ?? 'floating_cards') === 'custom' &&
      pipCustomEditState !== 'auto';
    const evalTSec = lockCustomEdit
      ? pipCustomEditState === 'B'
        ? holdSec + transSec + 0.05
        : 0
      : isPlaying
        ? pipAnimTimeSec
        : relPlayheadSec;
    const rawSwapPipW = pipOverlay.srcWidth || media?.width || 1080;
    const rawSwapPipH = pipOverlay.srcHeight || media?.height || 1920;
    const effSwapPipW = pipOverlay.crop
      ? Math.max(16, Math.round(rawSwapPipW * pipOverlay.crop.width))
      : rawSwapPipW;
    const effSwapPipH = pipOverlay.crop
      ? Math.max(16, Math.round(rawSwapPipH * pipOverlay.crop.height))
      : rawSwapPipH;
    return evaluatePipSwapFrame({
      pip: pipOverlay,
      outW: canvasDims.w,
      outH: canvasDims.h,
      mainSrcW: effectiveMainMedia.width || 1080,
      mainSrcH: effectiveMainMedia.height || 1920,
      pipSrcW: effSwapPipW,
      pipSrcH: effSwapPipH,
      mainCropOffsetX: cropOffsetX,
      mainBorderWidth: mainStageBoxLayout.borderWidth,
      mainBorderColor: mainStageBoxLayout.borderColor,
      mainHasBorderImage: Boolean(mainBorderImageUrl),
      tSec: evalTSec,
      durationSec: clipDuration,
      roundToEven: false,
    });
  }, [
    previewMode,
    compareView,
    activeComposedSegment.kind,
    pipOverlay,
    pipStreamUrl,
    aspectRatio,
    effectiveMainMedia.width,
    effectiveMainMedia.height,
    media?.width,
    media?.height,
    cropOffsetX,
    mainStageBoxLayout.borderWidth,
    mainStageBoxLayout.borderColor,
    mainBorderImageUrl,
    isPlaying,
    pipCustomEditState,
    pipAnimTimeSec,
    relPlayheadSec,
    clipDuration,
  ]);

  const isCustomSwapInteractive = Boolean(
    pipSwapEval && !pipSwapEval.pipHidden && !isPlaying
  );

  const activeDynAnimConfig = useMemo(() => {
    if (framingMode === 'smart_layout' && smartLayout.enabled !== false) {
      return smartLayout.dynamicAnimation;
    }
    if (framingMode === 'split_screen') {
      return splitScreen.dynamicAnimation;
    }
    return undefined;
  }, [
    framingMode,
    smartLayout.enabled,
    smartLayout.dynamicAnimation,
    splitScreen.dynamicAnimation,
  ]);

  const isDynamicLayoutAnimPlayingLive =
    previewMode === 'live' &&
    activeComposedSegment.kind === 'main' &&
    Boolean(activeDynAnimConfig?.enabled) &&
    isPlaying &&
    effectiveMainMedia.kind !== 'image';

  // 60fps video-synced clock while Dynamic Layout Animation is playing in live preview
  useEffect(() => {
    if (!isDynamicLayoutAnimPlayingLive) {
      setDynamicAnimRelSec(relPlayheadSec);
      return;
    }
    let rafId = 0;
    const tick = () => {
      const vid = videoRef.current;
      if (vid) {
        setDynamicAnimRelSec(Math.max(0, vid.currentTime - startTime));
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [isDynamicLayoutAnimPlayingLive, startTime]);

  const effectiveDynAnimRelSec = isDynamicLayoutAnimPlayingLive
    ? dynamicAnimRelSec
    : relPlayheadSec;

  const dynamicLayoutEval = useMemo(() => {
    const srcW = Math.max(16, effectiveMainMedia.width || 1920);
    const srcH = Math.max(16, effectiveMainMedia.height || 1080);

    if (framingMode === 'smart_layout' && smartLayout.enabled !== false) {
      const activeInterval =
        smartLayout.intervals.find(
          (item) =>
            effectiveDynAnimRelSec >= item.start &&
            effectiveDynAnimRelSec < item.end
        ) ??
        smartLayout.intervals[smartLayout.intervals.length - 1] ?? {
          start: 0,
          end: Math.max(1, clipDuration),
          mode: 'webcam_gameplay' as const,
        };

      const resolved = resolveIntervalCompositionWithSpecs({
        config: {
          ...smartLayout,
          targetAspectRatio: aspectRatio,
          fitCropRatio: smartLayout.fitCropRatio ?? clip?.fitCropRatio,
        },
        interval: activeInterval,
        srcWidth: srcW,
        srcHeight: srcH,
        roundToEven: false,
      });

      const elementSlots = resolved.frame.cells.map((c) => ({
        id: c.id,
        label: c.label,
      }));

      if (smartLayout.dynamicAnimation?.enabled) {
        const evalFrame = evaluateDynamicLayoutFrame({
          config: sanitizeDynamicLayoutAnimationConfig(
            smartLayout.dynamicAnimation
          ),
          baseFrame: resolved.frame,
          cellSpecs: resolved.cellSpecs,
          tSec: effectiveDynAnimRelSec,
          durationSec: clipDuration,
          srcWidth: srcW,
          srcHeight: srcH,
          roundToEven: false,
          intervals: smartLayout.intervals,
          transcriptSegments: previewTranscriptSegments,
          clipStartSec: startTime,
        });
        return {
          mode: 'smart_layout' as const,
          animated: true as const,
          evalFrame,
          baseFrame: resolved.frame,
          elementSlots,
        };
      }

      return {
        mode: 'smart_layout' as const,
        animated: false as const,
        evalFrame: null,
        baseFrame: resolved.frame,
        elementSlots,
      };
    }

    if (framingMode === 'split_screen' && splitScreen.dynamicAnimation?.enabled) {
      const { frame: baseFrame, cellSpecs } = buildSplitScreenBaseAndSpecs({
        splitScreen,
        srcWidth: srcW,
        srcHeight: srcH,
        relTimeSec: effectiveDynAnimRelSec,
        roundToEven: false,
      });
      const evalFrame = evaluateDynamicLayoutFrame({
        config: sanitizeDynamicLayoutAnimationConfig(
          splitScreen.dynamicAnimation
        ),
        baseFrame,
        cellSpecs,
        tSec: effectiveDynAnimRelSec,
        durationSec: clipDuration,
        srcWidth: srcW,
        srcHeight: srcH,
        roundToEven: false,
        transcriptSegments: previewTranscriptSegments,
        clipStartSec: startTime,
      });
      return {
        mode: 'split_screen' as const,
        animated: true as const,
        evalFrame,
        baseFrame,
        elementSlots: baseFrame.cells.map((c) => ({
          id: c.id,
          label: c.label,
        })),
      };
    }

    return null;
  }, [
    framingMode,
    smartLayout,
    splitScreen,
    aspectRatio,
    clip?.fitCropRatio,
    effectiveMainMedia.width,
    effectiveMainMedia.height,
    effectiveDynAnimRelSec,
    clipDuration,
    previewTranscriptSegments,
    startTime,
  ]);

  const dynamicAnimPhaseLabel = useMemo(() => {
    if (!dynamicLayoutEval?.animated) return undefined;
    const st = dynamicLayoutEval.evalFrame.state;
    if (st.phase === 'pulse') {
      return `Pulso ativo (${Math.round(st.pulseAmount * 100)}%)`;
    }
    const curSlot = dynamicLayoutEval.elementSlots[st.activeFocusIndex];
    const focusName =
      curSlot?.label ?? (st.activeFocusIndex === 0 ? 'Criador' : 'Conteúdo');
    if (st.phase === 'transition') {
      return `Em transição → ${focusName}`;
    }
    return `Destaque: ${focusName}`;
  }, [dynamicLayoutEval]);

  const handleUploadPipVideo = async (file: File) => {
    if (!clip) return;
    setUploadingPip(true);
    setPipUploadProgress(0);
    setError(null);
    try {
      const res = await api.clips.uploadPipVideo(clip.id, file, (pct) => {
        setPipUploadProgress(pct);
      });
      setClip(res.clip);
      setPipOverlay(createDefaultClientPipOverlay(res.pipOverlay));
      setPreviewMode('live');
      setCompareView('after');
      onClipUpdated();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao enviar vídeo PiP.'
      );
    } finally {
      setUploadingPip(false);
      setPipUploadProgress(0);
    }
  };

  const handleRemovePipVideo = async () => {
    if (!clip) return;
    const resetPip = createDefaultClientPipOverlay();
    setPipOverlay(resetPip);
    try {
      const { clip: updated } = await api.clips.update(clip.id, {
        pipOverlay: null,
      });
      setClip(updated);
      onClipUpdated();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao remover vídeo PiP.'
      );
    }
  };

  const effectiveAutoColorState = useMemo(
    () => resolveEffectiveClientColorState(autoColor, relPlayheadSec),
    [autoColor, relPlayheadSec]
  );

  const liveVideoCssFilter = useMemo(() => {
    if (compareView === 'before') {
      return undefined;
    }
    if (autoColor.enabled && autoColor.mode !== 'reset') {
      return buildClientCssColorFilter(effectiveAutoColorState.adjustments);
    }
    if (!talkingEdit?.videoEnhancement.enabled) {
      return undefined;
    }
    const v = talkingEdit.videoEnhancement;
    const brightness = 1 + (v.exposure || 0) * 1.4;
    const contrast = v.contrast || 1;
    const saturate = v.saturation || 1;
    const sepia = (v.temperature || 0) > 0.05 ? Math.min(0.25, v.temperature * 0.28) : 0;
    const hueRotate = (v.temperature || 0) < -0.05 ? Math.round(v.temperature * 14) : 0;
    return `brightness(${brightness.toFixed(2)}) contrast(${contrast.toFixed(2)}) saturate(${saturate.toFixed(2)})${
      sepia > 0 ? ` sepia(${sepia.toFixed(2)})` : ''
    }${hueRotate !== 0 ? ` hue-rotate(${hueRotate}deg)` : ''}`;
  }, [compareView, autoColor.enabled, autoColor.mode, effectiveAutoColorState, talkingEdit?.videoEnhancement]);

  const effectiveAutoZoomKeyframes = useMemo(() => {
    const base = resolveClientEffectiveKeyframes(autoZoom, true);
    if (!dragZoomFocus) return base;
    return base.map((kf) =>
      kf.id === dragZoomFocus.keyframeId
        ? { ...kf, focusX: dragZoomFocus.focusX, focusY: dragZoomFocus.focusY }
        : kf
    );
  }, [autoZoom, dragZoomFocus]);

  const selectedZoomKeyframe = useMemo(() => {
    const list =
      autoZoom.hasPendingDraft && Array.isArray(autoZoom.draftKeyframes)
        ? autoZoom.draftKeyframes
        : autoZoom.keyframes;
    const found = list.find((k) => k.id === selectedZoomId) ?? null;
    if (!found) return null;
    if (dragZoomFocus && dragZoomFocus.keyframeId === found.id) {
      return {
        ...found,
        focusX: dragZoomFocus.focusX,
        focusY: dragZoomFocus.focusY,
      };
    }
    return found;
  }, [autoZoom.hasPendingDraft, autoZoom.draftKeyframes, autoZoom.keyframes, selectedZoomId, dragZoomFocus]);

  const liveZoomTransform = useMemo((): React.CSSProperties => {
    if (compareView === 'before') {
      return {};
    }
    if (effectiveAutoZoomKeyframes.length > 0) {
      const evalState = evaluateClientAutoZoomAtTime(
        effectiveAutoZoomKeyframes,
        relPlayheadSec
      );
      if (evalState.scale <= 1.001) {
        return { transition: 'transform 120ms ease-out' };
      }
      return {
        transform: `scale(${evalState.scale.toFixed(4)})`,
        transformOrigin: `${(evalState.focusX * 100).toFixed(2)}% ${(evalState.focusY * 100).toFixed(2)}%`,
        willChange: 'transform',
      };
    }
    if (!talkingEdit?.zoom.enabled || !talkingEdit.zoom.keyframes.length) {
      return {};
    }
    const active = talkingEdit.zoom.keyframes.find(
      (kf) => kf.enabled && relPlayheadSec >= kf.start && relPlayheadSec <= kf.end
    );
    if (!active) return { transition: 'transform 220ms ease-out' };
    const span = Math.max(0.2, active.end - active.start);
    const mid = active.start + span / 2;
    const dist = Math.abs(relPlayheadSec - mid) / (span / 2);
    const weight = Math.max(0, 1 - dist);
    const scale = 1 + (active.peakZoom - 1) * weight;
    return {
      transform: `scale(${scale.toFixed(3)})`,
      transformOrigin: `${Math.round(active.focusX * 100)}% ${Math.round(active.focusY * 100)}%`,
      transition: 'transform 180ms ease-out',
    };
  }, [compareView, effectiveAutoZoomKeyframes, talkingEdit?.zoom, relPlayheadSec]);

  const effectiveAutoTransitionEvents = useMemo(
    () => resolveClientEffectiveTransitionEvents(autoTransitions, true),
    [autoTransitions]
  );

  const liveTransitionEval = useMemo(() => {
    if (compareView === 'before' || !effectiveAutoTransitionEvents.length) {
      return evaluateClientAutoTransitionAtTime([], relPlayheadSec, Math.max(0.5, endTime - startTime));
    }
    return evaluateClientAutoTransitionAtTime(
      effectiveAutoTransitionEvents,
      relPlayheadSec,
      Math.max(0.5, endTime - startTime)
    );
  }, [compareView, effectiveAutoTransitionEvents, relPlayheadSec, endTime, startTime]);

  const composedLiveFilter = useMemo(() => {
    const parts = [liveVideoCssFilter, liveTransitionEval.videoStyle.filter].filter(Boolean);
    return parts.length ? parts.join(' ') : undefined;
  }, [liveVideoCssFilter, liveTransitionEval.videoStyle.filter]);

  const composedLiveTransformStyle = useMemo((): React.CSSProperties => {
    const transforms = [
      liveZoomTransform.transform,
      liveTransitionEval.videoStyle.transform,
    ].filter(Boolean);
    return {
      ...liveZoomTransform,
      ...liveTransitionEval.videoStyle,
      transform: transforms.length ? transforms.join(' ') : undefined,
      filter: composedLiveFilter,
    };
  }, [liveZoomTransform, liveTransitionEval.videoStyle, composedLiveFilter]);

  const activeBrollSlot = useMemo(() => {
    if (compareView === 'before' || !talkingEdit || talkingEdit.broll.mode === 'none') {
      return null;
    }
    return (
      talkingEdit.broll.suggestions.find(
        (b) =>
          (b.status === 'accepted' ||
            (talkingEdit.broll.mode === 'auto' && b.status !== 'rejected')) &&
          relPlayheadSec >= b.start &&
          relPlayheadSec <= b.end
      ) ?? null
    );
  }, [compareView, talkingEdit, relPlayheadSec]);

  const activeGraphicItem = useMemo(() => {
    if (compareView === 'before' || !talkingEdit?.graphics.enabled) return null;
    return (
      talkingEdit.graphics.items.find(
        (g) => g.enabled && relPlayheadSec >= g.start && relPlayheadSec <= g.end
      ) ?? null
    );
  }, [compareView, talkingEdit?.graphics, relPlayheadSec]);

  const activeOpeningHook = useMemo(() => {
    if (
      autoHook.enabled ||
      compareView === 'before' ||
      !talkingEdit?.hooks.enabled ||
      talkingEdit.hooks.keepOriginal ||
      relPlayheadSec > 3.2
    ) {
      return null;
    }
    return talkingEdit.hooks.suggestions[talkingEdit.hooks.selectedIndex] ?? null;
  }, [autoHook.enabled, compareView, talkingEdit?.hooks, relPlayheadSec]);

  const computedCleanupTexts = useMemo(() => {
    if (cleanupTranscriptText) return cleanupTranscriptText;
    const originalText = clipSegments
      .map((s) => s.text.trim())
      .filter(Boolean)
      .join(' ');
    const approvedCuts = speechCleanup.changes.filter((c) => c.status === 'approved');
    if (approvedCuts.length === 0) {
      return { originalText, cleanedText: originalText };
    }
    const cleanedWords: string[] = [];
    for (const seg of clipSegments) {
      const relS = Math.max(0, seg.start - startTime);
      const relE = Math.min(endTime - startTime, seg.end - startTime);
      const coveredByBadTake = approvedCuts.some(
        (c) =>
          c.type === 'bad_take' &&
          relS >= c.originalStartSec - 0.08 &&
          relE <= c.originalEndSec + 0.08
      );
      if (coveredByBadTake) continue;
      const words =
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
      for (const w of words) {
        const relMid = (w.start + w.end) / 2 - startTime;
        const cutHere = approvedCuts.some(
          (c) =>
            c.type !== 'pause' &&
            relMid >= c.originalStartSec - 0.02 &&
            relMid <= c.originalEndSec + 0.02
        );
        if (!cutHere) cleanedWords.push(w.word);
      }
    }
    return { originalText, cleanedText: cleanedWords.join(' ').trim() };
  }, [cleanupTranscriptText, clipSegments, speechCleanup.changes, startTime, endTime]);

  const handleUploadMediaLibraryFiles = async (files: FileList | File[]) => {
    if (!clip) return;
    const list = Array.from(files);
    if (list.length === 0) return;
    setUploadingMediaLibrary(true);
    setMediaLibraryUploadPct(0);
    setError(null);
    try {
      for (const file of list) {
        const { item } = await mediaLibraryApi.upload(clip.projectId, file, (pct) => {
          setMediaLibraryUploadPct(pct);
        });
        setMediaLibraryItems((prev) => [item, ...prev.filter((p) => p.id !== item.id)]);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao enviar arquivo para a biblioteca.'
      );
    } finally {
      setUploadingMediaLibrary(false);
      setMediaLibraryUploadPct(0);
    }
  };

  const handleDeleteMediaLibraryItem = async (item: MediaLibraryItem) => {
    if (!clip || item.isPrimaryMedia) return;
    setError(null);
    try {
      await mediaLibraryApi.delete(clip.projectId, item.id);
      setMediaLibraryItems((prev) => prev.filter((x) => x.id !== item.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao excluir mídia.');
    }
  };

  const flashShortcutToast = useCallback((msg: string) => {
    setShortcutToast(msg);
    if (shortcutToastTimerRef.current) {
      window.clearTimeout(shortcutToastTimerRef.current);
    }
    shortcutToastTimerRef.current = window.setTimeout(() => {
      setShortcutToast(null);
      shortcutToastTimerRef.current = null;
    }, 1800);
  }, []);

  const captureEditorSnapshot = useCallback((): EditorUndoSnapshot => ({
    mainSource: mainSource ? cloneSnapshotValue(mainSource) : null,
    mainTransform: mainTransform ? cloneSnapshotValue(mainTransform) : null,
    mainBackground: mainBackground ? cloneSnapshotValue(mainBackground) : null,
    startTime,
    endTime,
    framingMode,
    cropOffsetX,
    mediaOverlays: cloneSnapshotValue(mediaOverlays),
    audioOverlays: cloneSnapshotValue(audioOverlays),
    audioMuteZones: cloneSnapshotValue(audioMuteZones),
    mediaSequence: cloneSnapshotValue(mediaSequence),
    pipOverlay: cloneSnapshotValue(pipOverlay),
    autoHook: cloneSnapshotValue(autoHook),
    motionGraphics: cloneSnapshotValue(motionGraphics),
    subtitleStyle: cloneSnapshotValue(subtitleStyle),
    manualCrop: manualCrop ? cloneSnapshotValue(manualCrop) : null,
  }), [
    mainSource,
    mainTransform,
    mainBackground,
    startTime,
    endTime,
    framingMode,
    cropOffsetX,
    mediaOverlays,
    audioOverlays,
    audioMuteZones,
    mediaSequence,
    pipOverlay,
    autoHook,
    motionGraphics,
    subtitleStyle,
    manualCrop,
  ]);

  const applyEditorSnapshot = useCallback((snap: EditorUndoSnapshot) => {
    setMainSource(snap.mainSource ? cloneSnapshotValue(snap.mainSource) : null);
    setMainTransform(snap.mainTransform ? cloneSnapshotValue(snap.mainTransform) : null);
    setMainBackground(snap.mainBackground ? cloneSnapshotValue(snap.mainBackground) : null);
    setStartTime(snap.startTime);
    setEndTime(snap.endTime);
    setFramingMode(snap.framingMode);
    setCropOffsetX(snap.cropOffsetX);
    setMediaOverlays(cloneSnapshotValue(snap.mediaOverlays));
    setAudioOverlays(cloneSnapshotValue(snap.audioOverlays));
    setAudioMuteZones(cloneSnapshotValue(snap.audioMuteZones));
    setMediaSequence(cloneSnapshotValue(snap.mediaSequence));
    setPipOverlay(cloneSnapshotValue(snap.pipOverlay));
    setAutoHook(cloneSnapshotValue(snap.autoHook));
    setMotionGraphics(cloneSnapshotValue(snap.motionGraphics));
    setSubtitleStyle(cloneSnapshotValue(snap.subtitleStyle));
    setManualCrop(snap.manualCrop ? cloneSnapshotValue(snap.manualCrop) : null);
  }, []);

  const pushEditorSnapshot = useCallback(() => {
    const snap = captureEditorSnapshot();
    undoStackRef.current = [...undoStackRef.current.slice(-39), snap];
    redoStackRef.current = [];
    setHistoryCounts({ undo: undoStackRef.current.length, redo: 0 });
  }, [captureEditorSnapshot]);

  const handleEditorUndo = useCallback(() => {
    const past = undoStackRef.current;
    if (past.length === 0) return;
    const prevSnap = past[past.length - 1];
    const currentSnap = captureEditorSnapshot();
    undoStackRef.current = past.slice(0, -1);
    redoStackRef.current = [...redoStackRef.current.slice(-39), currentSnap];
    applyEditorSnapshot(prevSnap);
    setHistoryCounts({
      undo: undoStackRef.current.length,
      redo: redoStackRef.current.length,
    });
    flashShortcutToast('Ação desfeita');
  }, [applyEditorSnapshot, captureEditorSnapshot, flashShortcutToast]);

  const handleEditorRedo = useCallback(() => {
    const future = redoStackRef.current;
    if (future.length === 0) return;
    const nextSnap = future[future.length - 1];
    const currentSnap = captureEditorSnapshot();
    redoStackRef.current = future.slice(0, -1);
    undoStackRef.current = [...undoStackRef.current.slice(-39), currentSnap];
    applyEditorSnapshot(nextSnap);
    setHistoryCounts({
      undo: undoStackRef.current.length,
      redo: redoStackRef.current.length,
    });
    flashShortcutToast('Ação refeita');
  }, [applyEditorSnapshot, captureEditorSnapshot, flashShortcutToast]);

  const handleAddOverlayFromLibrary = (
    item: MediaLibraryItem,
    mode: TimelineMediaOverlayMode = 'overlay',
    atSec?: number
  ) => {
    if (item.kind === 'audio') return;
    pushEditorSnapshot();
    const next = createDefaultMediaOverlayFromItem(
      item,
      atSec ?? composedTimeSec,
      composedMetrics.totalDuration,
      mode
    );
    setMediaOverlays((prev) => [...prev, next]);
    setPreferMainLayout(false);
    setSelectedStageComponent(null);
    setSelectedMediaLayer({ kind: 'overlay', id: next.id });
    setPendingSequenceEdge(null);
    setReplacingOverlayId(null);
    setPreviewMode('live');
    setCompareView('after');
    setInspectorTab('media');
    setInspectorOpen(true);
  };

  const handleReplaceOverlayFromLibrary = (
    overlayId: string,
    item: MediaLibraryItem
  ) => {
    if (item.kind === 'audio') return;
    pushEditorSnapshot();
    setMediaOverlays((prev) =>
      prev.map((ov) =>
        ov.id === overlayId
          ? {
              ...ov,
              libraryItemId: item.id,
              kind: item.kind === 'video' ? 'video' : 'image',
              relativePath: item.relativePath,
              originalFilename: item.originalFilename,
              srcWidth: item.width,
              srcHeight: item.height,
              durationSec: item.durationSec,
              hasAudio: item.hasAudio,
            }
          : ov
      )
    );
    setReplacingOverlayId(null);
    setPreferMainLayout(false);
    setSelectedStageComponent(null);
    setSelectedMediaLayer({ kind: 'overlay', id: overlayId });
  };

  const handleAddSequenceFromLibrary = (
    item: MediaLibraryItem,
    edge: 'before' | 'after'
  ) => {
    if (item.kind === 'audio') return;
    pushEditorSnapshot();
    const nextItem = createDefaultSequenceItemFromItem(item);
    setMediaSequence((prev) => ({
      ...prev,
      [edge]:
        edge === 'before' ? [...prev.before, nextItem] : [...prev.after, nextItem],
    }));
    setPreferMainLayout(false);
    setSelectedStageComponent(null);
    setSelectedMediaLayer({
      kind: edge === 'before' ? 'sequence_before' : 'sequence_after',
      id: nextItem.id,
    });
    setPendingSequenceEdge(null);
    setReplacingOverlayId(null);
    setPreviewMode('live');
    setCompareView('after');
    setInspectorTab('media');
    setInspectorOpen(true);
    if (edge === 'before') {
      setComposedTimeSec(0);
    }
  };

  const handleAddAudioOverlayFromLibrary = (
    item: MediaLibraryItem,
    atSec?: number
  ) => {
    if (item.kind !== 'audio') return;
    pushEditorSnapshot();
    const nextAudio = createDefaultAudioOverlayFromItem(
      item,
      atSec ?? composedTimeSec,
      composedMetrics.totalDuration
    );
    setAudioOverlays((prev) => [...prev, nextAudio]);
    setSelectedStageComponent(null);
    setSelectedMediaLayer({ kind: 'audio', id: nextAudio.id });
    setPendingSequenceEdge(null);
    setReplacingOverlayId(null);
    setPreviewMode('live');
    setCompareView('after');
    setInspectorTab('media');
    setInspectorOpen(true);
  };

  const handleUpdateOverlay = (
    id: string,
    patch: Partial<TimelineMediaOverlayItem>
  ) => {
    setMediaOverlays((prev) =>
      prev.map((ov) => (ov.id === id ? { ...ov, ...patch } : ov))
    );
  };

  const handleMoveOverlayLayer = (
    id: string,
    target: number | 'up' | 'down'
  ) => {
    const curIdx = mediaOverlays.findIndex((o) => o.id === id);
    if (curIdx < 0) return;
    const rawTarget =
      target === 'up'
        ? curIdx + 1
        : target === 'down'
          ? curIdx - 1
          : target;
    const clampedTarget = Math.max(0, Math.min(mediaOverlays.length - 1, rawTarget));
    if (clampedTarget === curIdx) return;
    pushEditorSnapshot();
    setMediaOverlays((prev) => {
      const idx = prev.findIndex((o) => o.id === id);
      if (idx < 0) return prev;
      const to = Math.max(0, Math.min(prev.length - 1, clampedTarget));
      if (to === idx) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(to, 0, item);
      return copy;
    });
    flashShortcutToast('Ordem da camada atualizada');
  };

  const buildOverlayFromCurrentMain = (
    targetTimelineDurSec: number
  ): TimelineMediaOverlayItem => {
    const matchedLib = mediaLibraryItems.find(
      (it) =>
        (mainSource?.libraryItemId && it.id === mainSource.libraryItemId) ||
        it.relativePath === effectiveMainMedia.relativePath
    );
    const mainDur = Math.max(0.4, endTime - startTime);
    const totalOverlayEnd = Number(
      Math.max(0.4, Math.min(targetTimelineDurSec, mainDur)).toFixed(2)
    );
    return {
      id: makeEditorLayerId('mov'),
      libraryItemId: mainSource?.libraryItemId ?? matchedLib?.id,
      kind: effectiveMainMedia.kind,
      relativePath: effectiveMainMedia.relativePath,
      originalFilename: effectiveMainMedia.originalFilename,
      startSec: 0,
      endSec: totalOverlayEnd,
      sourceStartSec:
        effectiveMainMedia.kind === 'video' ? Number(startTime.toFixed(2)) : undefined,
      sourceEndSec:
        effectiveMainMedia.kind === 'video' ? Number(endTime.toFixed(2)) : undefined,
      mode: 'overlay',
      fitMode: effectiveMainMedia.fitMode,
      framingMode: framingMode === 'manual' ? 'manual' : 'center',
      cropOffsetX,
      cropOffsetY: 0.5,
      crop: manualCrop ? cloneSnapshotValue(manualCrop) : undefined,
      x: 0.56,
      y: 0.08,
      width: 0.36,
      aspectRatio: 'original',
      borderRadius: 14,
      opacity: 1,
      muted: effectiveMainMedia.muted,
      volume: effectiveMainMedia.volume,
      loopVideo: true,
      srcWidth: effectiveMainMedia.width,
      srcHeight: effectiveMainMedia.height,
      durationSec: effectiveMainMedia.durationSec,
      hasAudio: effectiveMainMedia.hasAudio,
    };
  };

  const computePromotedRange = (ov: TimelineMediaOverlayItem) => {
    const matchedLib = mediaLibraryItems.find(
      (it) =>
        (ov.libraryItemId && it.id === ov.libraryItemId) ||
        it.relativePath === ov.relativePath
    );
    const rawDuration =
      ov.durationSec ??
      matchedLib?.durationSec ??
      (media && ov.relativePath === media.relativePath ? media.durationSec : undefined);
    const currentMainDur = Math.max(1, endTime - startTime);
    const overlayDur = Math.max(0.4, ov.endSec - ov.startSec);
    let nextStart = 0;
    let nextEnd = overlayDur;
    if (ov.kind === 'video') {
      const maxDur = Math.max(0.5, rawDuration ?? Math.max(currentMainDur, overlayDur));
      if (
        typeof ov.sourceStartSec === 'number' &&
        typeof ov.sourceEndSec === 'number' &&
        ov.sourceEndSec > ov.sourceStartSec + 0.35
      ) {
        nextStart = Math.max(0, Math.min(maxDur - 0.4, ov.sourceStartSec));
        nextEnd = Math.max(nextStart + 0.4, Math.min(maxDur, ov.sourceEndSec));
      } else {
        nextStart = 0;
        nextEnd = Math.max(0.4, Math.min(maxDur, overlayDur));
      }
    } else {
      nextStart = 0;
      nextEnd = Math.max(1, overlayDur);
    }
    return {
      nextStart: Number(nextStart.toFixed(2)),
      nextEnd: Number(nextEnd.toFixed(2)),
      matchedLib,
      rawDuration,
    };
  };

  const handleSwapOverlayWithMain = (overlayId: string) => {
    const idx = mediaOverlays.findIndex((o) => o.id === overlayId);
    if (idx < 0 || !media) return;
    const targetOv = mediaOverlays[idx];
    if (isPlaying) togglePlay();
    pushEditorSnapshot();

    const { nextStart, nextEnd, matchedLib, rawDuration } =
      computePromotedRange(targetOv);
    const nextMainDur = Math.max(0.4, nextEnd - nextStart);
    const oldMainAsOverlay = buildOverlayFromCurrentMain(nextMainDur);
    const remaining = mediaOverlays.filter((o) => o.id !== overlayId);
    const nextOverlays = [oldMainAsOverlay, ...remaining];

    const isBackToOriginal = targetOv.relativePath === media.relativePath;
    setMainSource(
      isBackToOriginal
        ? targetOv.muted
          ? {
              kind: 'video',
              relativePath: media.relativePath,
              originalFilename: media.originalFilename,
              fitMode: 'cover',
              muted: true,
              volume: 1,
              srcWidth: media.width,
              srcHeight: media.height,
              durationSec: media.durationSec,
              hasAudio: media.hasAudio,
            }
          : null
        : {
            libraryItemId: targetOv.libraryItemId ?? matchedLib?.id,
            kind: targetOv.kind,
            relativePath: targetOv.relativePath,
            originalFilename: targetOv.originalFilename,
            fitMode: targetOv.fitMode,
            muted: targetOv.muted,
            volume: targetOv.volume,
            srcWidth: targetOv.srcWidth ?? matchedLib?.width,
            srcHeight: targetOv.srcHeight ?? matchedLib?.height,
            durationSec: rawDuration,
            hasAudio: targetOv.hasAudio ?? matchedLib?.hasAudio,
          }
    );
    setStartTime(nextStart);
    setEndTime(nextEnd);
    setManualCrop(targetOv.crop ? cloneSnapshotValue(targetOv.crop) : null);
    setCropOffsetX(targetOv.cropOffsetX ?? 0.5);
    setFramingMode(
      targetOv.crop || targetOv.framingMode === 'manual' ? 'manual' : 'center'
    );
    setMediaOverlays(nextOverlays);
    setCurrentTime(nextStart);
    setComposedTimeSec(composedMetrics.beforeDuration);
    setSelectedMediaLayer(null);
    setPreferMainLayout(true);
    setSelectedStageComponent(null);
    setPreviewMode('live');
    setCompareView('after');
    flashShortcutToast(`${targetOv.originalFilename} definida como principal`);
  };

  const handleSwapMainUpToVisualIdx = (targetVisualIdx: number) => {
    if (mediaOverlays.length === 0 || !media) return;
    // Bottom-most overlay V1 (mediaOverlays[0]) drops into Main; old Main rises to targetVisualIdx.
    const bottomV1 = mediaOverlays[0];
    if (isPlaying) togglePlay();
    pushEditorSnapshot();

    const { nextStart, nextEnd, matchedLib, rawDuration } =
      computePromotedRange(bottomV1);
    const nextMainDur = Math.max(0.4, nextEnd - nextStart);
    const oldMainAsOverlay = buildOverlayFromCurrentMain(nextMainDur);
    const remaining = mediaOverlays.slice(1);
    const clampedVisual = Math.max(
      0,
      Math.min(mediaOverlays.length - 1, targetVisualIdx)
    );
    const insertIdx = Math.max(
      0,
      Math.min(remaining.length, remaining.length - clampedVisual)
    );
    const nextOverlays = [...remaining];
    nextOverlays.splice(insertIdx, 0, oldMainAsOverlay);

    const isBackToOriginal = bottomV1.relativePath === media.relativePath;
    setMainSource(
      isBackToOriginal
        ? bottomV1.muted
          ? {
              kind: 'video',
              relativePath: media.relativePath,
              originalFilename: media.originalFilename,
              fitMode: 'cover',
              muted: true,
              volume: 1,
              srcWidth: media.width,
              srcHeight: media.height,
              durationSec: media.durationSec,
              hasAudio: media.hasAudio,
            }
          : null
        : {
            libraryItemId: bottomV1.libraryItemId ?? matchedLib?.id,
            kind: bottomV1.kind,
            relativePath: bottomV1.relativePath,
            originalFilename: bottomV1.originalFilename,
            fitMode: bottomV1.fitMode,
            muted: bottomV1.muted,
            volume: bottomV1.volume,
            srcWidth: bottomV1.srcWidth ?? matchedLib?.width,
            srcHeight: bottomV1.srcHeight ?? matchedLib?.height,
            durationSec: rawDuration,
            hasAudio: bottomV1.hasAudio ?? matchedLib?.hasAudio,
          }
    );
    setStartTime(nextStart);
    setEndTime(nextEnd);
    setManualCrop(bottomV1.crop ? cloneSnapshotValue(bottomV1.crop) : null);
    setCropOffsetX(bottomV1.cropOffsetX ?? 0.5);
    setFramingMode(
      bottomV1.crop || bottomV1.framingMode === 'manual' ? 'manual' : 'center'
    );
    setMediaOverlays(nextOverlays);
    setCurrentTime(nextStart);
    setComposedTimeSec(composedMetrics.beforeDuration);
    setSelectedMediaLayer({ kind: 'overlay', id: oldMainAsOverlay.id });
    setPreferMainLayout(false);
    setSelectedStageComponent(null);
    setPreviewMode('live');
    setCompareView('after');
    flashShortcutToast('Timeline movida para camada superior');
  };

  const handleToggleMainMute = () => {
    if (!media && !mainSource) return;
    if (effectiveMainMedia.kind === 'image') return;
    pushEditorSnapshot();
    const nextMuted = !effectiveMainMedia.muted;
    setMainSource((prev) => {
      if (prev) {
        return { ...prev, muted: nextMuted };
      }
      if (!media) return prev;
      return {
        kind: 'video',
        relativePath: media.relativePath,
        originalFilename: media.originalFilename,
        fitMode: 'cover',
        muted: nextMuted,
        volume: 1,
        srcWidth: media.width,
        srcHeight: media.height,
        durationSec: media.durationSec,
        hasAudio: media.hasAudio,
      };
    });
  };

  const handleUpdateMainTransform = useCallback(
    (
      patch:
        | Partial<TimelineMainTransformConfig>
        | ((cur: typeof mainStageBoxLayout) => Partial<TimelineMainTransformConfig>)
    ) => {
      const resolvedPatch =
        typeof patch === 'function' ? patch(mainStageBoxLayout) : patch;
      const hasBoxGeoPatch =
        'scale' in resolvedPatch ||
        'width' in resolvedPatch ||
        'height' in resolvedPatch ||
        'x' in resolvedPatch ||
        'y' in resolvedPatch ||
        'fitMode' in resolvedPatch ||
        'borderRadius' in resolvedPatch;

      const curSourceBox = activeMainTimeSegment ?? mainTransform;
      const curWidth =
        'width' in resolvedPatch
          ? resolvedPatch.width
          : curSourceBox?.width;
      const curHeight =
        'height' in resolvedPatch
          ? resolvedPatch.height
          : curSourceBox?.height;

      const nextBorderImageRelativePath =
        resolvedPatch.borderImageRelativePath !== undefined
          ? resolvedPatch.borderImageRelativePath || undefined
          : mainTransform?.borderImageRelativePath;
      const nextBorderImageFilename =
        resolvedPatch.borderImageFilename !== undefined
          ? resolvedPatch.borderImageFilename || undefined
          : resolvedPatch.borderImageRelativePath === ''
            ? undefined
            : nextBorderImageRelativePath
              ? mainTransform?.borderImageFilename
              : undefined;
      const nextBorderImageTransform =
        resolvedPatch.borderImageRelativePath === ''
          ? undefined
          : resolvedPatch.borderImageTransform !== undefined
            ? resolvedPatch.borderImageTransform
            : nextBorderImageRelativePath
              ? mainTransform?.borderImageTransform
              : undefined;

      const nextRaw: TimelineMainTransformConfig = {
        scale: resolvedPatch.scale ?? mainStageBoxLayout.scale,
        ...(curWidth !== undefined ? { width: curWidth } : {}),
        ...(curHeight !== undefined ? { height: curHeight } : {}),
        x: resolvedPatch.x ?? mainStageBoxLayout.clampedX,
        y: resolvedPatch.y ?? mainStageBoxLayout.clampedY,
        fitMode: resolvedPatch.fitMode ?? mainStageBoxLayout.fitMode,
        borderRadius: resolvedPatch.borderRadius ?? mainStageBoxLayout.borderRadius,
        borderWidth: resolvedPatch.borderWidth ?? mainStageBoxLayout.borderWidth,
        borderColor: resolvedPatch.borderColor ?? mainStageBoxLayout.borderColor,
        flipX: resolvedPatch.flipX ?? mainStageBoxLayout.flipX,
        flipY: resolvedPatch.flipY ?? mainStageBoxLayout.flipY,
        borderImageRelativePath: nextBorderImageRelativePath,
        borderImageFilename: nextBorderImageFilename,
        borderImageTransform: nextBorderImageTransform,
      };
      const nextLayout = computeMainStageBoxLayout({
        transform: nextRaw,
        aspectRatio,
        mediaWidth: effectiveMainMedia.width,
        mediaHeight: effectiveMainMedia.height,
        manualCrop: effectiveMainCrop,
        framingMode,
        fallbackFitMode: nextRaw.fitMode,
      });

      if (activeMainTimeSegment && hasBoxGeoPatch && mainTransform?.timeSegments?.length) {
        const effW = Number(nextLayout.widthNorm.toFixed(3));
        const effH = Number(nextLayout.heightNorm.toFixed(3));
        const nextSegments = sanitizeMainTimeSegments(
          mainTransform.timeSegments.map((seg) =>
            seg.id === activeMainTimeSegment.id
              ? {
                  ...seg,
                  scale: Number(Math.max(nextLayout.scale, effW, effH).toFixed(3)),
                  width: curWidth !== undefined ? effW : undefined,
                  height: curHeight !== undefined ? effH : undefined,
                  x: Number(nextLayout.clampedX.toFixed(3)),
                  y: Number(nextLayout.clampedY.toFixed(3)),
                  fitMode: nextLayout.fitMode,
                  borderRadius: nextLayout.borderRadius,
                }
              : seg
          ),
          clipDuration
        );
        const sanitized = sanitizeClientMainTransform({
          scale: mainTransform.scale ?? 1,
          ...(mainTransform.width !== undefined ? { width: mainTransform.width } : {}),
          ...(mainTransform.height !== undefined ? { height: mainTransform.height } : {}),
          x: mainTransform.x ?? 0,
          y: mainTransform.y ?? 0,
          fitMode: mainTransform.fitMode ?? 'cover',
          borderRadius: mainTransform.borderRadius ?? 0,
          borderWidth: nextLayout.borderWidth,
          borderColor: nextLayout.borderColor,
          flipX: nextLayout.flipX,
          flipY: nextLayout.flipY,
          borderImageRelativePath: nextLayout.borderImageRelativePath,
          borderImageFilename: nextLayout.borderImageFilename,
          borderImageTransform: nextLayout.borderImageTransform,
          timeSegments: nextSegments,
        });
        setMainTransform(sanitized);
      } else {
        const sanitized = sanitizeClientMainTransform({
          scale: nextLayout.scale,
          ...(curWidth !== undefined ? { width: Number(nextLayout.widthNorm.toFixed(3)) } : {}),
          ...(curHeight !== undefined ? { height: Number(nextLayout.heightNorm.toFixed(3)) } : {}),
          x: nextLayout.clampedX,
          y: nextLayout.clampedY,
          fitMode: nextLayout.fitMode,
          borderRadius: nextLayout.borderRadius,
          borderWidth: nextLayout.borderWidth,
          borderColor: nextLayout.borderColor,
          flipX: nextLayout.flipX,
          flipY: nextLayout.flipY,
          borderImageRelativePath: nextLayout.borderImageRelativePath,
          borderImageFilename: nextLayout.borderImageFilename,
          borderImageTransform: nextLayout.borderImageTransform,
          timeSegments: mainTransform?.timeSegments,
        });
        setMainTransform(sanitized);
        if (
          resolvedPatch.fitMode !== undefined &&
          mainSource &&
          mainSource.fitMode !== nextLayout.fitMode
        ) {
          setMainSource((prev) =>
            prev ? { ...prev, fitMode: nextLayout.fitMode } : prev
          );
        }
      }
      setPreviewMode('live');
      setCompareView('after');
    },
    [
      mainStageBoxLayout,
      activeMainTimeSegment,
      mainTransform,
      clipDuration,
      aspectRatio,
      effectiveMainMedia.width,
      effectiveMainMedia.height,
      effectiveMainCrop,
      framingMode,
      mainSource,
    ]
  );

  const handleUploadMainBorderImage = async (file: File) => {
    if (!clip) return;
    setUploadingMainBorderImage(true);
    setError(null);
    try {
      const { item } = await mediaLibraryApi.upload(clip.projectId, file);
      setMediaLibraryItems((prev) => [
        item,
        ...prev.filter((p) => p.id !== item.id),
      ]);
      pushEditorSnapshot();
      handleUpdateMainTransform({
        borderImageRelativePath: item.relativePath,
        borderImageFilename: item.originalFilename,
      });
      flashShortcutToast('Moldura PNG aplicada ao vídeo principal');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao enviar moldura PNG.'
      );
    } finally {
      setUploadingMainBorderImage(false);
    }
  };

  const handleUploadPipBorderImage = async (file: File) => {
    if (!clip) return;
    setUploadingPipBorderImage(true);
    setError(null);
    try {
      const { item } = await mediaLibraryApi.upload(clip.projectId, file);
      setMediaLibraryItems((prev) => [
        item,
        ...prev.filter((p) => p.id !== item.id),
      ]);
      pushEditorSnapshot();
      setPipOverlay((prev) => ({
        ...prev,
        borderImageRelativePath: item.relativePath,
        borderImageFilename: item.originalFilename,
        ...(prev.videoRelativePath ? { enabled: true } : {}),
      }));
      setPreviewMode('live');
      setCompareView('after');
      flashShortcutToast('Moldura PNG aplicada à borda do PiP');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao enviar moldura PNG.'
      );
    } finally {
      setUploadingPipBorderImage(false);
    }
  };

  const handleUploadMainBgImage = async (file: File) => {
    if (!clip) return;
    setUploadingMainBgImage(true);
    setError(null);
    try {
      const { item } = await mediaLibraryApi.upload(clip.projectId, file);
      setMediaLibraryItems((prev) => [
        item,
        ...prev.filter((p) => p.id !== item.id),
      ]);
      pushEditorSnapshot();
      setMainBackground({
        type: 'image',
        imageRelativePath: item.relativePath,
        imageLibraryItemId: item.id,
        originalFilename: item.originalFilename,
        fitMode: 'cover',
        blur: 0,
      });
      setPreviewMode('live');
      setCompareView('after');
      flashShortcutToast('Imagem de fundo aplicada na timeline Principal');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Erro ao enviar imagem de fundo.'
      );
    } finally {
      setUploadingMainBgImage(false);
    }
  };

  const startMainDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    setSelectedStageComponent({ kind: 'main' });
    setSelectedMediaLayer(null);
    setPreferMainLayout(true);
    const parentEl = pipPreviewContainerRef.current;
    if (!parentEl) return;
    const rect = parentEl.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const initialX = mainStageBoxLayout.clampedX;
    const initialY = mainStageBoxLayout.clampedY;
    const boxW = mainStageBoxLayout.widthNorm;
    const boxH = mainStageBoxLayout.heightNorm;
    const maxX = mainStageBoxLayout.maxX;
    const maxY = mainStageBoxLayout.maxY;
    if (maxX <= 0.001 && maxY <= 0.001) return;

    const siblings = collectStageAlignBoxesFromContainer(parentEl, 'main');
    let didMove = false;
    let didPushUndo = false;

    const onMove = (moveEvt: PointerEvent) => {
      const dxPx = moveEvt.clientX - startX;
      const dyPx = moveEvt.clientY - startY;
      if (!didMove && Math.hypot(dxPx, dyPx) < 3) return;
      didMove = true;
      if (!didPushUndo) {
        pushEditorSnapshot();
        didPushUndo = true;
      }
      const dxNorm = dxPx / Math.max(1, rect.width);
      const dyNorm = dyPx / Math.max(1, rect.height);
      const rawX = Math.max(0, Math.min(maxX, initialX + dxNorm));
      const rawY = Math.max(0, Math.min(maxY, initialY + dyNorm));
      const aligned = computeStageAlignment({
        rawLeft: rawX,
        rawTop: rawY,
        width: boxW,
        height: boxH,
        minLeft: 0,
        maxLeft: maxX,
        minTop: 0,
        maxTop: maxY,
        siblings,
        disableSnap: moveEvt.altKey,
      });
      setStageAlignmentGuides(aligned.guides);
      handleUpdateMainTransform({
        x: Number(aligned.snappedLeft.toFixed(3)),
        y: Number(aligned.snappedTop.toFixed(3)),
      });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setStageAlignmentGuides([]);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const startMainCornerResize = (
    corner: 'nw' | 'ne' | 'sw' | 'se',
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    e.stopPropagation();
    const parentEl = pipPreviewContainerRef.current;
    if (!parentEl) return;
    const handleEl = e.currentTarget;
    handleEl.setPointerCapture?.(e.pointerId);
    const rect = parentEl.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const initialScale = mainStageBoxLayout.scale;
    const initialW = mainStageBoxLayout.widthNorm;
    const initialH = mainStageBoxLayout.heightNorm;
    const initialX = mainStageBoxLayout.clampedX;
    const initialY = mainStageBoxLayout.clampedY;
    const initialRight = initialX + initialW;
    const initialBottom = initialY + initialH;
    const fitModeCur = mainStageBoxLayout.fitMode;
    let didPushUndo = false;

    const onMove = (moveEvt: PointerEvent) => {
      if (!didPushUndo) {
        pushEditorSnapshot();
        didPushUndo = true;
      }
      const dxNorm = (moveEvt.clientX - startX) / Math.max(1, rect.width);
      const dyNorm = (moveEvt.clientY - startY) / Math.max(1, rect.height);

      if (fitModeCur === 'cover' && !moveEvt.shiftKey) {
        const rawW =
          corner === 'ne' || corner === 'se' ? initialW + dxNorm : initialW - dxNorm;
        const rawH =
          corner === 'sw' || corner === 'se' ? initialH + dyNorm : initialH - dyNorm;
        const maxAllowedW =
          corner === 'nw' || corner === 'sw' ? initialRight : Math.max(0.15, 1 - initialX);
        const maxAllowedH =
          corner === 'nw' || corner === 'ne' ? initialBottom : Math.max(0.15, 1 - initialY);
        const nextW = Number(Math.max(0.15, Math.min(maxAllowedW, rawW)).toFixed(3));
        const nextH = Number(Math.max(0.15, Math.min(maxAllowedH, rawH)).toFixed(3));
        const rawNextX =
          corner === 'nw' || corner === 'sw' ? initialRight - nextW : initialX;
        const rawNextY =
          corner === 'nw' || corner === 'ne' ? initialBottom - nextH : initialY;
        const clampedNextX = Number(
          Math.max(0, Math.min(Math.max(0, 1 - nextW), rawNextX)).toFixed(3)
        );
        const clampedNextY = Number(
          Math.max(0, Math.min(Math.max(0, 1 - nextH), rawNextY)).toFixed(3)
        );

        handleUpdateMainTransform({
          scale: Number(Math.max(nextW, nextH).toFixed(3)),
          width: nextW,
          height: nextH,
          x: clampedNextX,
          y: clampedNextY,
        });
        return;
      }

      const signedDelta =
        corner === 'se'
          ? Math.abs(dxNorm) >= Math.abs(dyNorm)
            ? dxNorm
            : dyNorm
          : corner === 'nw'
            ? Math.abs(dxNorm) >= Math.abs(dyNorm)
              ? -dxNorm
              : -dyNorm
            : corner === 'ne'
              ? Math.abs(dxNorm) >= Math.abs(dyNorm)
                ? dxNorm
                : -dyNorm
              : Math.abs(dxNorm) >= Math.abs(dyNorm)
                ? -dxNorm
                : dyNorm;

      const factor = Math.max(
        0.15 / Math.max(0.15, Math.min(initialW, initialH)),
        Math.min(1 / Math.max(0.15, Math.max(initialW, initialH)), 1 + signedDelta)
      );
      const nextW = Number(Math.max(0.15, Math.min(1, initialW * factor)).toFixed(3));
      const nextH = Number(Math.max(0.15, Math.min(1, initialH * factor)).toFixed(3));
      const nextScale = Number(
        Math.max(0.15, Math.min(1, initialScale + signedDelta)).toFixed(3)
      );
      const useCustomDims =
        fitModeCur === 'cover' && Math.abs(initialW - initialH) > 0.01;
      const nextBox = computeMainStageBoxLayout({
        transform: {
          scale: useCustomDims ? Math.max(nextW, nextH) : nextScale,
          ...(useCustomDims ? { width: nextW, height: nextH } : {}),
          x: initialX,
          y: initialY,
          fitMode: fitModeCur,
          borderRadius: mainStageBoxLayout.borderRadius,
          flipX: mainStageBoxLayout.flipX,
          flipY: mainStageBoxLayout.flipY,
        },
        aspectRatio,
        mediaWidth: effectiveMainMedia.width,
        mediaHeight: effectiveMainMedia.height,
        manualCrop: effectiveMainCrop,
        framingMode,
        fallbackFitMode: effectiveMainMedia.fitMode,
      });

      const rawNextX =
        corner === 'nw' || corner === 'sw'
          ? initialRight - nextBox.widthNorm
          : initialX;
      const rawNextY =
        corner === 'nw' || corner === 'ne'
          ? initialBottom - nextBox.heightNorm
          : initialY;

      const clampedNextX = Number(
        Math.max(0, Math.min(Math.max(0, 1 - nextBox.widthNorm), rawNextX)).toFixed(3)
      );
      const clampedNextY = Number(
        Math.max(0, Math.min(Math.max(0, 1 - nextBox.heightNorm), rawNextY)).toFixed(3)
      );

      handleUpdateMainTransform({
        scale: useCustomDims ? Number(Math.max(nextW, nextH).toFixed(3)) : nextScale,
        width: useCustomDims ? nextW : undefined,
        height: useCustomDims ? nextH : undefined,
        x: clampedNextX,
        y: clampedNextY,
      });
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

  const startMainEdgeResize = (
    edge: 'n' | 's' | 'w' | 'e',
    ev: React.PointerEvent<HTMLDivElement>
  ) => {
    ev.stopPropagation();
    const parentEl = pipPreviewContainerRef.current;
    if (!parentEl) return;
    const handleEl = ev.currentTarget;
    handleEl.setPointerCapture?.(ev.pointerId);
    const rect = parentEl.getBoundingClientRect();
    const startX = ev.clientX;
    const startY = ev.clientY;
    const initialW = mainStageBoxLayout.widthNorm;
    const initialH = mainStageBoxLayout.heightNorm;
    const initialX = mainStageBoxLayout.clampedX;
    const initialY = mainStageBoxLayout.clampedY;
    const initialRight = initialX + initialW;
    const initialBottom = initialY + initialH;
    let didPushUndo = false;

    const onMove = (moveEvt: PointerEvent) => {
      if (!didPushUndo) {
        pushEditorSnapshot();
        didPushUndo = true;
      }
      const dxNorm = (moveEvt.clientX - startX) / Math.max(1, rect.width);
      const dyNorm = (moveEvt.clientY - startY) / Math.max(1, rect.height);

      let nextW = initialW;
      let nextH = initialH;
      let nextX = initialX;
      let nextY = initialY;

      if (edge === 'e') {
        nextW = Number(
          Math.max(0.15, Math.min(1 - initialX, initialW + dxNorm)).toFixed(3)
        );
      } else if (edge === 'w') {
        nextW = Number(
          Math.max(0.15, Math.min(initialRight, initialW - dxNorm)).toFixed(3)
        );
        nextX = Number(Math.max(0, initialRight - nextW).toFixed(3));
      } else if (edge === 's') {
        nextH = Number(
          Math.max(0.15, Math.min(1 - initialY, initialH + dyNorm)).toFixed(3)
        );
      } else if (edge === 'n') {
        nextH = Number(
          Math.max(0.15, Math.min(initialBottom, initialH - dyNorm)).toFixed(3)
        );
        nextY = Number(Math.max(0, initialBottom - nextH).toFixed(3));
      }

      handleUpdateMainTransform({
        scale: Number(Math.max(nextW, nextH).toFixed(3)),
        width: nextW,
        height: nextH,
        x: nextX,
        y: nextY,
      });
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

  const getPipCanvasDims = () =>
    aspectRatio === '9:16'
      ? { w: 1080, h: 1920 }
      : aspectRatio === '4:5'
        ? { w: 1080, h: 1350 }
        : aspectRatio === '1:1'
          ? { w: 1080, h: 1080 }
          : { w: 1920, h: 1080 };

  const resolveCustomSwapEditTargets = (prev: PipOverlayConfig) => {
    const dims = getPipCanvasDims();
    const { stateA, stateB } = materializePipSwapCustomStates({
      pip: prev,
      outW: dims.w,
      outH: dims.h,
      mainSrcW: effectiveMainMedia.width || 1920,
      mainSrcH: effectiveMainMedia.height || 1080,
      pipSrcW: prev.srcWidth || media?.width || 1280,
      pipSrcH: prev.srcHeight || media?.height || 720,
      durationSec: clipDuration,
    });
    return { dims, stateA, stateB };
  };

  const getActiveCustomSwapKey = (): 'swapStateA' | 'swapStateB' => {
    if (pipCustomEditState === 'B') return 'swapStateB';
    if (pipCustomEditState === 'A') return 'swapStateA';
    return (pipSwapEval?.state.morphP ?? 0) >= 0.5 ? 'swapStateB' : 'swapStateA';
  };

  const updateCustomSwapBox = (
    target: 'main' | 'pip',
    stateKey: 'swapStateA' | 'swapStateB',
    updater: (box: PipSwapBoxConfig) => PipSwapBoxConfig
  ) => {
    setPipOverlay((prev) => {
      const { stateA, stateB } = resolveCustomSwapEditTargets(prev);
      const st = stateKey === 'swapStateB' ? stateB : stateA;
      const nextBox = sanitizePipSwapBoxConfig(updater(st[target]), st[target]);
      const nextState: PipSwapCustomState = { ...st, [target]: nextBox };
      return {
        ...prev,
        swapStyle: 'custom',
        swapStateA: stateKey === 'swapStateA' ? nextState : stateA,
        swapStateB: stateKey === 'swapStateB' ? nextState : stateB,
      };
    });
  };

  const startCustomSwapBoxDrag = (
    target: 'main' | 'pip',
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    e.stopPropagation();
    setSelectedMediaLayer(null);
    setSelectedStageComponent({ kind: target });
    if (target === 'main') setPreferMainLayout(true);
    setExportSidebarOpen(false);
    setInspectorTab('pip');
    setInspectorOpen(true);
    const parentEl = pipPreviewContainerRef.current;
    if (!parentEl) return;
    const stateKey = getActiveCustomSwapKey();
    const { stateA, stateB } = resolveCustomSwapEditTargets(pipOverlay);
    const activeState = stateKey === 'swapStateB' ? stateB : stateA;
    const box = activeState[target];
    const targetEl = e.currentTarget;
    targetEl.setPointerCapture?.(e.pointerId);
    const rect = parentEl.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const initialX = box.x;
    const initialY = box.y;
    const maxX = Math.max(0, 1 - box.width);
    const maxY = Math.max(0, 1 - box.height);
    const siblings = collectStageAlignBoxesFromContainer(
      parentEl,
      target === 'main' ? 'main' : '__pip__'
    );
    let didMove = false;
    let didPushUndo = false;

    const onMove = (moveEvt: PointerEvent) => {
      const dxPx = moveEvt.clientX - startX;
      const dyPx = moveEvt.clientY - startY;
      if (!didMove && Math.hypot(dxPx, dyPx) < 2) return;
      didMove = true;
      if (pipCustomEditState === 'auto') {
        setPipCustomEditState(stateKey === 'swapStateB' ? 'B' : 'A');
      }
      if (!didPushUndo) {
        pushEditorSnapshot();
        didPushUndo = true;
      }
      const dxNorm = dxPx / Math.max(1, rect.width);
      const dyNorm = dyPx / Math.max(1, rect.height);
      const rawX = Math.max(0, Math.min(maxX, initialX + dxNorm));
      const rawY = Math.max(0, Math.min(maxY, initialY + dyNorm));
      const aligned = computeStageAlignment({
        rawLeft: rawX,
        rawTop: rawY,
        width: box.width,
        height: box.height,
        minLeft: 0,
        maxLeft: maxX,
        minTop: 0,
        maxTop: maxY,
        siblings,
        disableSnap: moveEvt.altKey,
      });
      setStageAlignmentGuides(aligned.guides);
      const nextX = Number(aligned.snappedLeft.toFixed(3));
      const nextY = Number(aligned.snappedTop.toFixed(3));
      updateCustomSwapBox(target, stateKey, (b) => ({
        ...b,
        x: nextX,
        y: nextY,
      }));
    };

    const onUp = (upEvt: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setStageAlignmentGuides([]);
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

  const startCustomSwapCornerResize = (
    target: 'main' | 'pip',
    corner: 'nw' | 'ne' | 'sw' | 'se',
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    e.stopPropagation();
    setSelectedMediaLayer(null);
    setSelectedStageComponent({ kind: target });
    const parentEl = pipPreviewContainerRef.current;
    if (!parentEl) return;
    const stateKey = getActiveCustomSwapKey();
    if (pipCustomEditState === 'auto') {
      setPipCustomEditState(stateKey === 'swapStateB' ? 'B' : 'A');
    }
    const { dims, stateA, stateB } = resolveCustomSwapEditTargets(pipOverlay);
    const activeState = stateKey === 'swapStateB' ? stateB : stateA;
    const box = activeState[target];
    const srcW =
      target === 'main'
        ? effectiveMainMedia.width || 1920
        : pipOverlay.srcWidth || media?.width || 1280;
    const srcH =
      target === 'main'
        ? effectiveMainMedia.height || 1080
        : pipOverlay.srcHeight || media?.height || 720;
    const handleEl = e.currentTarget;
    handleEl.setPointerCapture?.(e.pointerId);
    const rect = parentEl.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const initialX = box.x;
    const initialY = box.y;
    const initialW = box.width;
    const initialH = box.height;
    const initialRight = initialX + initialW;
    const initialBottom = initialY + initialH;
    const canvasRatio = Math.max(0.1, dims.w / Math.max(1, dims.h));
    const fixedNumAspect = resolveSwapBoxAspectNumeric(box.aspectRatio, srcW, srcH);
    let didPushUndo = false;

    const onMove = (moveEvt: PointerEvent) => {
      if (!didPushUndo) {
        pushEditorSnapshot();
        didPushUndo = true;
      }
      const dxNorm = (moveEvt.clientX - startX) / Math.max(1, rect.width);
      const dyNorm = (moveEvt.clientY - startY) / Math.max(1, rect.height);
      const availMaxW =
        corner === 'nw' || corner === 'sw'
          ? Math.max(0.1, initialRight)
          : Math.max(0.1, 1 - initialX);
      const availMaxH =
        corner === 'nw' || corner === 'ne'
          ? Math.max(0.1, initialBottom)
          : Math.max(0.1, 1 - initialY);

      const useAspect = !moveEvt.shiftKey ? fixedNumAspect : null;
      let candW = initialW;
      let candH = initialH;

      if (useAspect && useAspect > 0) {
        const normRatio = useAspect / canvasRatio;
        const dwFromX = corner === 'se' || corner === 'ne' ? dxNorm : -dxNorm;
        const dwFromY =
          (corner === 'se' || corner === 'sw' ? dyNorm : -dyNorm) * normRatio;
        const deltaW =
          Math.abs(dxNorm) >= Math.abs(dyNorm) ? dwFromX : dwFromY;
        candW = Math.max(0.1, Math.min(availMaxW, initialW + deltaW));
        candH = candW / normRatio;
        if (candH > availMaxH) {
          candH = availMaxH;
          candW = Math.min(availMaxW, candH * normRatio);
        }
        if (candH < 0.1) {
          candH = 0.1;
          candW = Math.min(availMaxW, candH * normRatio);
        }
      } else {
        const rawW = corner === 'se' || corner === 'ne' ? initialW + dxNorm : initialW - dxNorm;
        const rawH = corner === 'se' || corner === 'sw' ? initialH + dyNorm : initialH - dyNorm;
        candW = Math.max(0.1, Math.min(availMaxW, rawW));
        candH = Math.max(0.1, Math.min(availMaxH, rawH));
      }

      candW = Number(Math.max(0.1, Math.min(1, candW)).toFixed(3));
      candH = Number(Math.max(0.1, Math.min(1, candH)).toFixed(3));
      const rawNextX =
        corner === 'nw' || corner === 'sw' ? initialRight - candW : initialX;
      const rawNextY =
        corner === 'nw' || corner === 'ne' ? initialBottom - candH : initialY;
      const nextX = Number(Math.max(0, Math.min(1 - candW, rawNextX)).toFixed(3));
      const nextY = Number(Math.max(0, Math.min(1 - candH, rawNextY)).toFixed(3));
      const nextRatio: PipSwapBoxAspectRatio =
        moveEvt.shiftKey ? 'free' : box.aspectRatio ?? 'free';

      updateCustomSwapBox(target, stateKey, (b) => ({
        ...b,
        x: nextX,
        y: nextY,
        width: candW,
        height: candH,
        aspectRatio: nextRatio,
      }));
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

  const handleJoinOverlayToMainSequence = (
    overlayId: string,
    edge: 'before' | 'after'
  ) => {
    const ov = mediaOverlays.find((o) => o.id === overlayId);
    if (!ov) return;
    if (isPlaying) togglePlay();
    pushEditorSnapshot();

    const overlaySpan = Math.max(0.4, Number((ov.endSec - ov.startSec).toFixed(2)));
    const matchedLib = mediaLibraryItems.find(
      (it) =>
        (ov.libraryItemId && it.id === ov.libraryItemId) ||
        it.relativePath === ov.relativePath
    );
    const seqItem: TimelineSequenceItem = {
      id: makeEditorLayerId('seq'),
      libraryItemId: ov.libraryItemId ?? matchedLib?.id,
      kind: ov.kind,
      relativePath: ov.relativePath,
      originalFilename: ov.originalFilename,
      durationSec: overlaySpan,
      sourceDurationSec: ov.durationSec ?? matchedLib?.durationSec,
      fitMode: ov.fitMode,
      framingMode: ov.framingMode,
      cropOffsetX: ov.cropOffsetX,
      cropOffsetY: ov.cropOffsetY,
      muted: ov.muted,
      volume: ov.volume,
      crop: ov.crop ? cloneSnapshotValue(ov.crop) : undefined,
      srcWidth: ov.srcWidth ?? matchedLib?.width,
      srcHeight: ov.srcHeight ?? matchedLib?.height,
      hasAudio: ov.hasAudio ?? matchedLib?.hasAudio,
    };

    setMediaOverlays((prev) => prev.filter((o) => o.id !== overlayId));
    setMediaSequence((prev) => ({
      ...prev,
      [edge]: edge === 'before' ? [...prev.before, seqItem] : [...prev.after, seqItem],
    }));
    setPreferMainLayout(false);
    setSelectedStageComponent(null);
    setSelectedMediaLayer({
      kind: edge === 'before' ? 'sequence_before' : 'sequence_after',
      id: seqItem.id,
    });
    setPreviewMode('live');
    setCompareView('after');
    if (edge === 'before') {
      setComposedTimeSec(0);
    }
    flashShortcutToast(
      edge === 'before'
        ? `${ov.originalFilename} juntado no início da timeline`
        : `${ov.originalFilename} juntado ao final da timeline`
    );
  };

  const handleMoveSequenceToOverlay = (
    edge: 'before' | 'after',
    seqId: string,
    _atSec?: number
  ) => {
    const item = mediaSequence[edge].find((s) => s.id === seqId);
    if (!item) return;
    if (isPlaying) togglePlay();
    pushEditorSnapshot();

    const remainingBeforeDur = mediaSequence.before
      .filter((s) => !(edge === 'before' && s.id === seqId))
      .reduce((sum, s) => sum + Math.max(0.4, Number(s.durationSec) || 3), 0);
    const remainingAfterDur = mediaSequence.after
      .filter((s) => !(edge === 'after' && s.id === seqId))
      .reduce((sum, s) => sum + Math.max(0.4, Number(s.durationSec) || 3), 0);
    const nextTotalDur = Math.max(
      1,
      remainingBeforeDur + clipDuration + remainingAfterDur
    );
    const startSec = 0;
    const endSec = Number(nextTotalDur.toFixed(2));

    const ovItem: TimelineMediaOverlayItem = {
      id: makeEditorLayerId('mov'),
      libraryItemId: item.libraryItemId,
      kind: item.kind,
      relativePath: item.relativePath,
      originalFilename: item.originalFilename,
      startSec,
      endSec,
      mode: 'overlay',
      fitMode: item.fitMode,
      framingMode: item.framingMode ?? 'center',
      cropOffsetX: item.cropOffsetX ?? 0.5,
      cropOffsetY: item.cropOffsetY ?? 0.5,
      x: 0.3,
      y: 0.08,
      width: 0.42,
      aspectRatio: 'original',
      borderRadius: 12,
      opacity: 1,
      muted: item.muted,
      volume: item.volume,
      loopVideo: true,
      crop: item.crop ? cloneSnapshotValue(item.crop) : undefined,
      srcWidth: item.srcWidth,
      srcHeight: item.srcHeight,
      durationSec: item.sourceDurationSec,
      hasAudio: item.hasAudio,
    };

    setMediaSequence((prev) => ({
      ...prev,
      [edge]: prev[edge].filter((s) => s.id !== seqId),
    }));
    setMediaOverlays((prev) => [...prev, ovItem]);
    setPreferMainLayout(false);
    setSelectedStageComponent(null);
    setSelectedMediaLayer({ kind: 'overlay', id: ovItem.id });
    setPreviewMode('live');
    setCompareView('after');
    flashShortcutToast(`${item.originalFilename} movido para camada acima`);
  };

  const handleRelocateSequenceItem = (
    sourceEdge: 'before' | 'after',
    seqId: string,
    targetEdge: 'before' | 'after',
    targetIndex?: number
  ) => {
    const item = mediaSequence[sourceEdge].find((s) => s.id === seqId);
    if (!item) return;
    if (isPlaying) togglePlay();
    pushEditorSnapshot();

    setMediaSequence((prev) => {
      const sourceList = prev[sourceEdge].filter((s) => s.id !== seqId);
      const destBase = sourceEdge === targetEdge ? sourceList : [...prev[targetEdge]];
      const insertAt =
        typeof targetIndex === 'number'
          ? Math.max(0, Math.min(destBase.length, targetIndex))
          : destBase.length;
      destBase.splice(insertAt, 0, item);
      if (sourceEdge === targetEdge) {
        return { ...prev, [targetEdge]: destBase };
      }
      return {
        ...prev,
        [sourceEdge]: sourceList,
        [targetEdge]: destBase,
      };
    });
    setPreferMainLayout(false);
    setSelectedStageComponent(null);
    setSelectedMediaLayer({
      kind: targetEdge === 'before' ? 'sequence_before' : 'sequence_after',
      id: item.id,
    });
    flashShortcutToast(
      targetEdge === 'before'
        ? `${item.originalFilename} movido para o início`
        : `${item.originalFilename} movido para o final`
    );
  };

  const handleUseLibraryItemAsMain = (item: MediaLibraryItem) => {
    if (item.kind === 'audio' || !media) return;
    if (isPlaying) togglePlay();
    pushEditorSnapshot();

    const isOriginal = item.relativePath === media.relativePath;
    const targetDur =
      item.kind === 'image'
        ? Math.max(1, endTime - startTime)
        : Math.max(
            0.4,
            Math.min(
              item.durationSec ?? endTime - startTime,
              Math.max(3, endTime - startTime)
            )
          );

    setMainSource(
      isOriginal
        ? null
        : {
            libraryItemId: item.id,
            kind: item.kind === 'image' ? 'image' : 'video',
            relativePath: item.relativePath,
            originalFilename: item.originalFilename,
            fitMode: 'cover',
            muted: false,
            volume: 1,
            srcWidth: item.width,
            srcHeight: item.height,
            durationSec: item.durationSec,
            hasAudio: item.hasAudio,
          }
    );
    setStartTime(0);
    setEndTime(Number(targetDur.toFixed(2)));
    setManualCrop(null);
    setCropOffsetX(0.5);
    setFramingMode('center');
    setCurrentTime(0);
    setComposedTimeSec(composedMetrics.beforeDuration);
    setSelectedMediaLayer(null);
    setPreferMainLayout(true);
    setSelectedStageComponent(null);
    setPreviewMode('live');
    setCompareView('after');
    flashShortcutToast(`${item.originalFilename} definido como Principal (Main)`);
  };

  const handleSelectMainVideoChoice = (choice: PipVideoChoice) => {
    if (!media) return;
    if (isPlaying) togglePlay();
    pushEditorSnapshot();
    const isOriginal = choice.relativePath === media.relativePath;
    const curDur = Math.max(1, endTime - startTime);
    const maxSourceDur = choice.durationSec ?? curDur;
    const nextDur = Math.max(0.5, Math.min(maxSourceDur, curDur));

    setMainSource(
      isOriginal
        ? null
        : {
            libraryItemId: choice.libraryItemId,
            kind: 'video',
            relativePath: choice.relativePath,
            originalFilename: choice.originalFilename,
            fitMode: 'cover',
            muted: false,
            volume: 1,
            srcWidth: choice.width,
            srcHeight: choice.height,
            durationSec: choice.durationSec,
            hasAudio: choice.hasAudio,
          }
    );
    if (isOriginal) {
      const maxOrig = Math.max(1, media.durationSec);
      const nextStart = Math.max(0, Math.min(maxOrig - 0.5, startTime));
      const nextEnd = Math.max(nextStart + 0.5, Math.min(maxOrig, nextStart + nextDur));
      setStartTime(Number(nextStart.toFixed(2)));
      setEndTime(Number(nextEnd.toFixed(2)));
      setCurrentTime(nextStart);
    } else {
      setStartTime(0);
      setEndTime(Number(nextDur.toFixed(2)));
      setCurrentTime(0);
    }
    setManualCrop(null);
    setCropOffsetX(0.5);
    setFramingMode('center');
    setComposedTimeSec(composedMetrics.beforeDuration);
    setSelectedMediaLayer(null);
    setPreferMainLayout(true);
    setSelectedStageComponent(null);
    setPreviewMode('live');
    setCompareView('after');
    flashShortcutToast(`${choice.originalFilename} definido como Vídeo 1 (Principal)`);
  };

  const handleSwapMainAndPip = () => {
    if (!media || !pipOverlay.videoRelativePath) return;
    if (isPlaying) togglePlay();
    pushEditorSnapshot();

    const oldMain = {
      relativePath: effectiveMainMedia.relativePath,
      originalFilename: effectiveMainMedia.originalFilename,
      width: effectiveMainMedia.width,
      height: effectiveMainMedia.height,
      durationSec: effectiveMainMedia.durationSec,
      hasAudio: effectiveMainMedia.hasAudio,
    };
    const oldPip: PipVideoChoice = {
      relativePath: pipOverlay.videoRelativePath,
      originalFilename: pipOverlay.originalFilename || 'Vídeo PiP',
      width: pipOverlay.srcWidth,
      height: pipOverlay.srcHeight,
      durationSec: pipOverlay.durationSec,
      hasAudio: pipOverlay.hasAudio,
    };

    const isOldPipOriginal = oldPip.relativePath === media.relativePath;
    const curDur = Math.max(1, endTime - startTime);
    const nextDur = Math.max(0.5, Math.min(oldPip.durationSec ?? curDur, curDur));

    const prevMainFlipX = Boolean(mainTransform?.flipX);
    const prevMainFlipY = Boolean(mainTransform?.flipY);
    const prevPipFlipX = Boolean(pipOverlay.flipX);
    const prevPipFlipY = Boolean(pipOverlay.flipY);

    setMainSource(
      isOldPipOriginal
        ? null
        : {
            kind: 'video',
            relativePath: oldPip.relativePath,
            originalFilename: oldPip.originalFilename,
            fitMode: 'cover',
            muted: false,
            volume: 1,
            srcWidth: oldPip.width,
            srcHeight: oldPip.height,
            durationSec: oldPip.durationSec,
            hasAudio: oldPip.hasAudio,
          }
    );
    if (prevMainFlipX || prevMainFlipY || prevPipFlipX || prevPipFlipY) {
      handleUpdateMainTransform({
        flipX: prevPipFlipX,
        flipY: prevPipFlipY,
      });
    }
    setPipOverlay((prev) => ({
      ...prev,
      enabled: true,
      videoRelativePath: oldMain.relativePath,
      originalFilename: oldMain.originalFilename,
      srcWidth: oldMain.width,
      srcHeight: oldMain.height,
      durationSec: oldMain.durationSec,
      hasAudio: oldMain.hasAudio,
      flipX: prevMainFlipX,
      flipY: prevMainFlipY,
      crop: null,
    }));

    if (isOldPipOriginal) {
      const maxOrig = Math.max(1, media.durationSec);
      setStartTime(0);
      setEndTime(Number(Math.min(maxOrig, Math.max(1, nextDur)).toFixed(2)));
    } else {
      setStartTime(0);
      setEndTime(Number(nextDur.toFixed(2)));
    }
    setManualCrop(null);
    setCropOffsetX(0.5);
    setFramingMode('center');
    setCurrentTime(0);
    setComposedTimeSec(composedMetrics.beforeDuration);
    setPreviewMode('live');
    setCompareView('after');
    flashShortcutToast('Vídeos 1 e 2 invertidos!');
  };

  const handleRestoreOriginalMain = () => {
    if (!media) return;
    const origInOverlays = mediaOverlays.find(
      (o) => o.relativePath === media.relativePath
    );
    if (origInOverlays) {
      handleSwapOverlayWithMain(origInOverlays.id);
      return;
    }
    if (isPlaying) togglePlay();
    pushEditorSnapshot();
    const maxDur = Math.max(1, media.durationSec);
    const nextStart = Math.max(0, Math.min(maxDur - 1, clip?.startTime ?? 0));
    const nextEnd = Math.max(
      nextStart + 1,
      Math.min(maxDur, clip?.endTime ?? Math.min(maxDur, 15))
    );
    setMainSource(null);
    setStartTime(nextStart);
    setEndTime(nextEnd);
    setManualCrop(null);
    setCropOffsetX(0.5);
    setFramingMode('center');
    setCurrentTime(nextStart);
    setComposedTimeSec(composedMetrics.beforeDuration);
    setSelectedMediaLayer(null);
    setPreferMainLayout(true);
    setPreviewMode('live');
    flashShortcutToast('Vídeo original restaurado na timeline Main');
  };

  const handleDuplicateOverlay = (id: string) => {
    const idx = mediaOverlays.findIndex((o) => o.id === id);
    if (idx < 0) return;
    pushEditorSnapshot();
    const clone: TimelineMediaOverlayItem = {
      ...cloneSnapshotValue(mediaOverlays[idx]),
      id: makeEditorLayerId('mov'),
    };
    setMediaOverlays((prev) => {
      const i = prev.findIndex((o) => o.id === id);
      const insertAt = i >= 0 ? i + 1 : prev.length;
      const next = [...prev];
      next.splice(insertAt, 0, clone);
      return next;
    });
    setPreferMainLayout(false);
    setSelectedStageComponent(null);
    setSelectedMediaLayer({ kind: 'overlay', id: clone.id });
    setPreviewMode('live');
    setCompareView('after');
    flashShortcutToast('Camada duplicada acima');
  };

  const handleDeleteOverlay = (id: string) => {
    pushEditorSnapshot();
    setMediaOverlays((prev) => prev.filter((ov) => ov.id !== id));
    if (selectedMediaLayer?.kind === 'overlay' && selectedMediaLayer.id === id) {
      setSelectedMediaLayer(null);
    }
    if (replacingOverlayId === id) setReplacingOverlayId(null);
    flashShortcutToast('Camada removida');
  };

  const handleUpdateSequenceItem = (
    edge: 'before' | 'after',
    id: string,
    patch: Partial<TimelineSequenceItem>
  ) => {
    setMediaSequence((prev) => ({
      ...prev,
      [edge]: prev[edge].map((it) => (it.id === id ? { ...it, ...patch } : it)),
    }));
  };

  const handleMoveSequenceItem = (
    edge: 'before' | 'after',
    id: string,
    direction: -1 | 1
  ) => {
    pushEditorSnapshot();
    setMediaSequence((prev) => {
      const list = [...prev[edge]];
      const idx = list.findIndex((i) => i.id === id);
      const target = idx + direction;
      if (idx < 0 || target < 0 || target >= list.length) return prev;
      const [removed] = list.splice(idx, 1);
      list.splice(target, 0, removed);
      return { ...prev, [edge]: list };
    });
  };

  const handleDeleteSequenceItem = (edge: 'before' | 'after', id: string) => {
    pushEditorSnapshot();
    setMediaSequence((prev) => ({
      ...prev,
      [edge]: prev[edge].filter((i) => i.id !== id),
    }));
    if (
      (selectedMediaLayer?.kind === 'sequence_before' ||
        selectedMediaLayer?.kind === 'sequence_after') &&
      selectedMediaLayer.id === id
    ) {
      setSelectedMediaLayer(null);
    }
    flashShortcutToast('Segmento removido');
  };

  const handleUpdateAudioOverlay = (
    id: string,
    patch: Partial<TimelineAudioOverlayItem>
  ) => {
    setAudioOverlays((prev) =>
      prev.map((a) => (a.id === id ? { ...a, ...patch } : a))
    );
  };

  const handleMoveAudioLayer = (id: string, targetIndex: number) => {
    const curIdx = audioOverlays.findIndex((a) => a.id === id);
    if (curIdx < 0) return;
    const clampedTarget = Math.max(0, Math.min(audioOverlays.length - 1, targetIndex));
    if (clampedTarget === curIdx) return;
    pushEditorSnapshot();
    setAudioOverlays((prev) => {
      const idx = prev.findIndex((a) => a.id === id);
      if (idx < 0) return prev;
      const to = Math.max(0, Math.min(prev.length - 1, clampedTarget));
      if (to === idx) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(to, 0, item);
      return copy;
    });
    flashShortcutToast('Faixa de áudio reordenada');
  };

  const handleDeleteAudioOverlay = (id: string) => {
    pushEditorSnapshot();
    setAudioOverlays((prev) => prev.filter((a) => a.id !== id));
    if (selectedMediaLayer?.kind === 'audio' && selectedMediaLayer.id === id) {
      setSelectedMediaLayer(null);
    }
    flashShortcutToast('Áudio removido');
  };

  const handleAddAudioMuteZoneAtCursor = (
    mode: import('../../types/studio').TimelineAudioMuteZoneMode = 'mute'
  ) => {
    pushEditorSnapshot();
    const created = createAudioMuteZoneAtCursor(
      composedTimeSec,
      composedMetrics.totalDuration,
      mode
    );
    setAudioMuteZones((prev) =>
      [...prev, created].sort((a, b) => a.startSec - b.startSec)
    );
    setSelectedMediaLayer(null);
    setSelectedStageComponent(null);
    setSelectedMuteZoneId(created.id);
    setInspectorTab('mute_zones');
    setInspectorOpen(true);
    setPreviewMode('live');
    setCompareView('after');
    flashShortcutToast(
      mode === 'muffle' ? 'Trecho abafado marcado' : 'Trecho silenciado marcado'
    );
  };

  const handleUpdateAudioMuteZone = (
    id: string,
    patch: Partial<import('../../types/studio').TimelineAudioMuteZone>
  ) => {
    setAudioMuteZones((prev) =>
      prev.map((z) => (z.id === id ? { ...z, ...patch } : z))
    );
  };

  const handleDuplicateAudioMuteZone = (id: string) => {
    const found = audioMuteZones.find((z) => z.id === id);
    if (!found) return;
    pushEditorSnapshot();
    const span = Math.max(0.25, found.endSec - found.startSec);
    const totalDur = Math.max(0.5, composedMetrics.totalDuration);
    const nextStart = Math.min(
      Math.max(0, totalDur - span),
      Number((found.endSec + 0.5).toFixed(2))
    );
    const clone: import('../../types/studio').TimelineAudioMuteZone = {
      ...cloneSnapshotValue(found),
      id: makeAudioMuteZoneId(),
      startSec: nextStart,
      endSec: Number(Math.min(totalDur, nextStart + span).toFixed(2)),
    };
    setAudioMuteZones((prev) =>
      [...prev, clone].sort((a, b) => a.startSec - b.startSec)
    );
    setSelectedMediaLayer(null);
    setSelectedStageComponent(null);
    setSelectedMuteZoneId(clone.id);
    flashShortcutToast('Trecho duplicado');
  };

  const handleDeleteAudioMuteZone = (id: string) => {
    pushEditorSnapshot();
    setAudioMuteZones((prev) => prev.filter((z) => z.id !== id));
    if (selectedMuteZoneId === id) {
      setSelectedMuteZoneId(null);
    }
    flashShortcutToast('Trecho removido');
  };

  const handleClearAudioMuteZones = () => {
    if (audioMuteZones.length === 0) return;
    pushEditorSnapshot();
    setAudioMuteZones([]);
    setSelectedMuteZoneId(null);
    flashShortcutToast('Trechos silenciados removidos');
  };

  const handleDeleteMotionElement = (id: string) => {
    pushEditorSnapshot();
    setMotionGraphics((prev) => {
      const nextElements = prev.elements.filter((el) => el.id !== id);
      return {
        ...prev,
        enabled: nextElements.length > 0 ? prev.enabled : false,
        elements: nextElements,
      };
    });
    if (selectedMotionId === id) {
      setSelectedMotionId(null);
    }
    if (
      selectedStageComponent?.kind === 'motion_element' &&
      selectedStageComponent.id === id
    ) {
      setSelectedStageComponent(null);
    }
    flashShortcutToast('Componente removido');
  };

  const handleCopySelected = (): boolean => {
    if (selectedMediaLayer) {
      if (selectedMediaLayer.kind === 'overlay') {
        const found = mediaOverlays.find((o) => o.id === selectedMediaLayer.id);
        if (!found) return false;
        setClipboardItem({
          kind: 'overlay',
          anchorId: found.id,
          item: cloneSnapshotValue(found),
        });
        flashShortcutToast('Camada copiada (Ctrl+V para colar acima)');
        return true;
      }
      if (selectedMediaLayer.kind === 'audio') {
        const found = audioOverlays.find((a) => a.id === selectedMediaLayer.id);
        if (!found) return false;
        setClipboardItem({
          kind: 'audio',
          anchorId: found.id,
          item: cloneSnapshotValue(found),
        });
        flashShortcutToast('Áudio copiado');
        return true;
      }
      const edge =
        selectedMediaLayer.kind === 'sequence_before' ? 'before' : 'after';
      const found = mediaSequence[edge].find((s) => s.id === selectedMediaLayer.id);
      if (!found) return false;
      setClipboardItem({
        kind: 'sequence',
        edge,
        anchorId: found.id,
        item: cloneSnapshotValue(found),
      });
      flashShortcutToast('Segmento copiado');
      return true;
    }

    if (selectedStageComponent) {
      if (selectedStageComponent.kind === 'motion_element') {
        const found = motionGraphics.elements.find(
          (el) => el.id === selectedStageComponent.id
        );
        if (!found) return false;
        setClipboardItem({
          kind: 'motion_element',
          item: cloneSnapshotValue(found),
        });
        flashShortcutToast('Elemento de texto copiado');
        return true;
      }
      if (selectedStageComponent.kind === 'autohook') {
        setClipboardItem({
          kind: 'autohook',
          config: cloneSnapshotValue(autoHook),
        });
        flashShortcutToast('Hook de texto copiado');
        return true;
      }
      if (selectedStageComponent.kind === 'pip' && pipOverlay.videoRelativePath) {
        setClipboardItem({
          kind: 'pip',
          config: cloneSnapshotValue(pipOverlay),
        });
        flashShortcutToast('Vídeo PiP copiado');
        return true;
      }
    }

    return false;
  };

  const handlePasteClipboard = (): boolean => {
    if (!clipboardItem) return false;

    if (clipboardItem.kind === 'overlay') {
      pushEditorSnapshot();
      const clone: TimelineMediaOverlayItem = {
        ...cloneSnapshotValue(clipboardItem.item),
        id: makeEditorLayerId('mov'),
      };
      setMediaOverlays((prev) => {
        const anchorIdx = prev.findIndex((o) => o.id === clipboardItem.anchorId);
        const insertAt = anchorIdx >= 0 ? anchorIdx + 1 : prev.length;
        const next = [...prev];
        next.splice(insertAt, 0, clone);
        return next;
      });
      setClipboardItem((prev) =>
        prev && prev.kind === 'overlay' ? { ...prev, anchorId: clone.id } : prev
      );
      setPreferMainLayout(false);
      setSelectedStageComponent(null);
      setSelectedMediaLayer({ kind: 'overlay', id: clone.id });
      setPreviewMode('live');
      setCompareView('after');
      flashShortcutToast('Camada colada acima');
      return true;
    }

    if (clipboardItem.kind === 'audio') {
      pushEditorSnapshot();
      const clone: TimelineAudioOverlayItem = {
        ...cloneSnapshotValue(clipboardItem.item),
        id: makeEditorLayerId('aov'),
      };
      setAudioOverlays((prev) => {
        const anchorIdx = prev.findIndex((a) => a.id === clipboardItem.anchorId);
        const insertAt = anchorIdx >= 0 ? anchorIdx + 1 : prev.length;
        const next = [...prev];
        next.splice(insertAt, 0, clone);
        return next;
      });
      setClipboardItem((prev) =>
        prev && prev.kind === 'audio' ? { ...prev, anchorId: clone.id } : prev
      );
      setSelectedStageComponent(null);
      setSelectedMediaLayer({ kind: 'audio', id: clone.id });
      setPreviewMode('live');
      setCompareView('after');
      flashShortcutToast('Faixa de áudio colada');
      return true;
    }

    if (clipboardItem.kind === 'sequence') {
      pushEditorSnapshot();
      const edge = clipboardItem.edge;
      const clone: TimelineSequenceItem = {
        ...cloneSnapshotValue(clipboardItem.item),
        id: makeEditorLayerId('seq'),
      };
      setMediaSequence((prev) => {
        const list = [...prev[edge]];
        const anchorIdx = list.findIndex((s) => s.id === clipboardItem.anchorId);
        const insertAt = anchorIdx >= 0 ? anchorIdx + 1 : list.length;
        list.splice(insertAt, 0, clone);
        return { ...prev, [edge]: list };
      });
      setClipboardItem((prev) =>
        prev && prev.kind === 'sequence' ? { ...prev, anchorId: clone.id } : prev
      );
      setPreferMainLayout(false);
      setSelectedStageComponent(null);
      setSelectedMediaLayer({
        kind: edge === 'before' ? 'sequence_before' : 'sequence_after',
        id: clone.id,
      });
      setPreviewMode('live');
      setCompareView('after');
      flashShortcutToast('Segmento colado na sequência');
      return true;
    }

    if (clipboardItem.kind === 'motion_element') {
      pushEditorSnapshot();
      const maxLayer = motionGraphics.elements.reduce(
        (m, el) => Math.max(m, el.layer ?? 1),
        1
      );
      const clone: MotionGraphicsElement = {
        ...cloneSnapshotValue(clipboardItem.item),
        id: makeEditorLayerId('mg'),
        enabled: true,
        layer: maxLayer + 1,
        position: {
          ...clipboardItem.item.position,
          y: Number(Math.min(0.88, clipboardItem.item.position.y + 0.06).toFixed(3)),
          manualOverride: true,
        },
      };
      setMotionGraphics((prev) => ({
        ...prev,
        enabled: true,
        elements: [...prev.elements, clone],
      }));
      setSelectedMediaLayer(null);
      setSelectedMotionId(clone.id);
      setSelectedStageComponent({ kind: 'motion_element', id: clone.id });
      setPreviewMode('live');
      setCompareView('after');
      flashShortcutToast('Elemento de texto colado');
      return true;
    }

    if (clipboardItem.kind === 'autohook') {
      pushEditorSnapshot();
      setAutoHook({ ...cloneSnapshotValue(clipboardItem.config), enabled: true });
      setSelectedMediaLayer(null);
      setSelectedStageComponent({ kind: 'autohook' });
      setPreviewMode('live');
      setCompareView('after');
      flashShortcutToast('Hook de texto restaurado');
      return true;
    }

    if (clipboardItem.kind === 'pip' && clipboardItem.config.videoRelativePath) {
      const pipVideoPath = clipboardItem.config.videoRelativePath;
      pushEditorSnapshot();
      const cfg = clipboardItem.config;
      const newOv: TimelineMediaOverlayItem = {
        id: makeEditorLayerId('mov'),
        kind: 'video',
        relativePath: pipVideoPath,
        originalFilename: cfg.originalFilename || 'Vídeo PiP',
        startSec: 0,
        endSec: Number(Math.max(1, composedMetrics.totalDuration).toFixed(2)),
        mode: 'overlay',
        fitMode: 'cover',
        x: cfg.x,
        y: cfg.y,
        width: cfg.width,
        aspectRatio: cfg.aspectRatio,
        borderRadius: cfg.borderRadius,
        opacity: cfg.opacity,
        muted: cfg.muted,
        volume: cfg.volume,
        loopVideo: cfg.loopVideo,
        srcWidth: cfg.srcWidth,
        srcHeight: cfg.srcHeight,
        durationSec: cfg.durationSec,
      };
      setMediaOverlays((prev) => [...prev, newOv]);
      setSelectedStageComponent(null);
      setSelectedMediaLayer({ kind: 'overlay', id: newOv.id });
      setPreviewMode('live');
      setCompareView('after');
      flashShortcutToast('Camada de vídeo colada acima');
      return true;
    }

    return false;
  };

  const handleDeleteSelected = (): boolean => {
    if (selectedMuteZoneId) {
      handleDeleteAudioMuteZone(selectedMuteZoneId);
      return true;
    }

    if (selectedMediaLayer) {
      if (selectedMediaLayer.kind === 'overlay') {
        handleDeleteOverlay(selectedMediaLayer.id);
        return true;
      }
      if (selectedMediaLayer.kind === 'sequence_before') {
        handleDeleteSequenceItem('before', selectedMediaLayer.id);
        return true;
      }
      if (selectedMediaLayer.kind === 'sequence_after') {
        handleDeleteSequenceItem('after', selectedMediaLayer.id);
        return true;
      }
      if (selectedMediaLayer.kind === 'audio') {
        handleDeleteAudioOverlay(selectedMediaLayer.id);
        return true;
      }
    }

    if (selectedStageComponent) {
      if (selectedStageComponent.kind === 'main') {
        return false;
      }
      if (selectedStageComponent.kind === 'main_border') {
        pushEditorSnapshot();
        handleUpdateMainTransform({
          borderImageRelativePath: '',
          borderImageFilename: '',
          borderImageTransform: undefined,
        });
        setSelectedStageComponent({ kind: 'main' });
        flashShortcutToast('Moldura PNG principal removida');
        return true;
      }
      if (selectedStageComponent.kind === 'pip_border') {
        pushEditorSnapshot();
        setPipOverlay((prev) => ({
          ...prev,
          borderImageRelativePath: '',
          borderImageFilename: '',
          borderImageTransform: undefined,
        }));
        setSelectedStageComponent({ kind: 'pip' });
        flashShortcutToast('Moldura PNG do PiP removida');
        return true;
      }
      if (selectedStageComponent.kind === 'motion_element') {
        handleDeleteMotionElement(selectedStageComponent.id);
        return true;
      }
      if (selectedStageComponent.kind === 'autohook') {
        pushEditorSnapshot();
        setAutoHook((prev) => ({ ...prev, enabled: false }));
        setSelectedStageComponent(null);
        flashShortcutToast('Hook de texto removido');
        return true;
      }
      if (selectedStageComponent.kind === 'pip') {
        pushEditorSnapshot();
        setPipOverlay((prev) => ({ ...prev, enabled: false }));
        setSelectedStageComponent(null);
        flashShortcutToast('PiP desativado');
        return true;
      }
      if (selectedStageComponent.kind === 'subtitle') {
        pushEditorSnapshot();
        setSubtitleStyle((prev) => ({ ...prev, enabled: false }));
        setSelectedStageComponent(null);
        flashShortcutToast('Legendas ocultadas');
        return true;
      }
    }

    return false;
  };

  const handleDuplicateSelected = (): boolean => {
    if (selectedMuteZoneId) {
      handleDuplicateAudioMuteZone(selectedMuteZoneId);
      return true;
    }
    if (selectedMediaLayer?.kind === 'overlay') {
      handleDuplicateOverlay(selectedMediaLayer.id);
      return true;
    }
    if (selectedMediaLayer?.kind === 'audio') {
      const found = audioOverlays.find((a) => a.id === selectedMediaLayer.id);
      if (!found) return false;
      pushEditorSnapshot();
      const clone: TimelineAudioOverlayItem = {
        ...cloneSnapshotValue(found),
        id: makeEditorLayerId('aov'),
      };
      setAudioOverlays((prev) => {
        const idx = prev.findIndex((a) => a.id === found.id);
        const next = [...prev];
        next.splice(idx >= 0 ? idx + 1 : prev.length, 0, clone);
        return next;
      });
      setSelectedMediaLayer({ kind: 'audio', id: clone.id });
      flashShortcutToast('Faixa de áudio duplicada');
      return true;
    }
    if (
      selectedMediaLayer?.kind === 'sequence_before' ||
      selectedMediaLayer?.kind === 'sequence_after'
    ) {
      const edge =
        selectedMediaLayer.kind === 'sequence_before' ? 'before' : 'after';
      const found = mediaSequence[edge].find((s) => s.id === selectedMediaLayer.id);
      if (!found) return false;
      pushEditorSnapshot();
      const clone: TimelineSequenceItem = {
        ...cloneSnapshotValue(found),
        id: makeEditorLayerId('seq'),
      };
      setMediaSequence((prev) => {
        const list = [...prev[edge]];
        const idx = list.findIndex((s) => s.id === found.id);
        list.splice(idx >= 0 ? idx + 1 : list.length, 0, clone);
        return { ...prev, [edge]: list };
      });
      setSelectedMediaLayer({ kind: selectedMediaLayer.kind, id: clone.id });
      flashShortcutToast('Segmento duplicado');
      return true;
    }
    if (selectedStageComponent?.kind === 'motion_element') {
      const found = motionGraphics.elements.find(
        (el) => el.id === selectedStageComponent.id
      );
      if (!found) return false;
      pushEditorSnapshot();
      const maxLayer = motionGraphics.elements.reduce(
        (m, el) => Math.max(m, el.layer ?? 1),
        1
      );
      const clone: MotionGraphicsElement = {
        ...cloneSnapshotValue(found),
        id: makeEditorLayerId('mg'),
        enabled: true,
        layer: maxLayer + 1,
        position: {
          ...found.position,
          y: Number(Math.min(0.88, found.position.y + 0.06).toFixed(3)),
          manualOverride: true,
        },
      };
      setMotionGraphics((prev) => ({
        ...prev,
        enabled: true,
        elements: [...prev.elements, clone],
      }));
      setSelectedMotionId(clone.id);
      setSelectedStageComponent({ kind: 'motion_element', id: clone.id });
      flashShortcutToast('Elemento duplicado');
      return true;
    }
    return false;
  };

  // Persist resizable timeline panel height
  useEffect(() => {
    try {
      window.localStorage.setItem(
        TIMELINE_HEIGHT_STORAGE_KEY,
        String(timelineHeightPx)
      );
    } catch {
      // ignore storage errors
    }
  }, [timelineHeightPx]);

  // Ref-backed global keyboard shortcuts (Ctrl+C, Ctrl+V, Ctrl+S, Ctrl+D, Ctrl+Z, Ctrl+Shift+Z, Delete, Escape, Space)
  const keyboardActionsRef = useRef({
    ready: false,
    cropOpen: false,
    saving: false,
    hasSelection: false,
    hasClipboard: false,
    handleSave: () => {},
    handleCopy: () => false as boolean,
    handlePaste: () => false as boolean,
    handleDuplicate: () => false as boolean,
    handleDelete: () => false as boolean,
    handleUndo: () => {},
    handleRedo: () => {},
    togglePlay: () => {},
    clearSelection: () => {},
    flashToast: (_m: string) => {},
  });

  keyboardActionsRef.current = {
    ready: !loading && Boolean(clip && media),
    cropOpen: Boolean(cropEditorTarget),
    saving,
    hasSelection: Boolean(selectedMediaLayer || selectedStageComponent || selectedMuteZoneId),
    hasClipboard: Boolean(clipboardItem),
    handleSave: () => {
      void handleSave().then((res) => {
        if (res) flashShortcutToast('Alterações salvas (Ctrl+S)');
      });
    },
    handleCopy: handleCopySelected,
    handlePaste: handlePasteClipboard,
    handleDuplicate: handleDuplicateSelected,
    handleDelete: handleDeleteSelected,
    handleUndo: handleEditorUndo,
    handleRedo: handleEditorRedo,
    togglePlay,
    clearSelection: () => {
      setSelectedMediaLayer(null);
      setSelectedStageComponent(null);
      setSelectedMuteZoneId(null);
    },
    flashToast: flashShortcutToast,
  };

  useEffect(() => {
    const isEditableTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (target.isContentEditable) return true;
      return Boolean(target.closest('[contenteditable="true"]'));
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const acts = keyboardActionsRef.current;
      if (!acts.ready) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      // Ctrl/Cmd+S always saves (even when editing inputs)
      if (mod && key === 's') {
        e.preventDefault();
        if (!acts.saving) {
          acts.handleSave();
        }
        return;
      }

      if (acts.cropOpen) return;
      if (isEditableTarget(e.target)) return;

      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          acts.handleRedo();
        } else {
          acts.handleUndo();
        }
        return;
      }

      if (mod && key === 'y') {
        e.preventDefault();
        acts.handleRedo();
        return;
      }

      if (mod && key === 'c') {
        const selectedText = window.getSelection()?.toString()?.trim();
        if (selectedText) return;
        if (acts.hasSelection) {
          e.preventDefault();
          acts.handleCopy();
        }
        return;
      }

      if (mod && key === 'v') {
        if (acts.hasClipboard) {
          e.preventDefault();
          acts.handlePaste();
        }
        return;
      }

      if (mod && key === 'd') {
        if (acts.hasSelection) {
          e.preventDefault();
          acts.handleDuplicate();
        }
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (acts.hasSelection) {
          e.preventDefault();
          acts.handleDelete();
        }
        return;
      }

      if (e.key === 'Escape') {
        acts.clearSelection();
        return;
      }

      if (e.code === 'Space') {
        const targetEl = e.target instanceof HTMLElement ? e.target : null;
        if (
          targetEl &&
          (targetEl.tagName === 'BUTTON' ||
            targetEl.tagName === 'A' ||
            targetEl.getAttribute('role') === 'switch')
        ) {
          return;
        }
        e.preventDefault();
        acts.togglePlay();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (loading) {
    return (
      <div className="flex h-full flex-col bg-[#050507] text-zinc-100">
        <header className="flex min-h-14 items-center justify-between gap-3 border-b border-zinc-800/80 bg-[#09090B] px-4 py-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {onOpenMobileMenu && (
              <button
                type="button"
                onClick={onOpenMobileMenu}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100 lg:hidden cursor-pointer"
                aria-label="Abrir menu"
              >
                <Menu className="h-5 w-5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onBack()}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/[0.06] hover:text-white transition-colors shrink-0 cursor-pointer"
              aria-label="Voltar para o projeto"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="text-xs text-zinc-400">Carregando editor...</span>
          </div>
          {onOpenCreditsModal && (
            <button
              type="button"
              onClick={onOpenCreditsModal}
              title="Adicionar Créditos"
              aria-label="Adicionar Créditos"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white hover:bg-indigo-500 transition-colors shrink-0 cursor-pointer"
            >
              <Coins className="h-4 w-4" />
            </button>
          )}
        </header>
        <div className="flex flex-1 items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-indigo-400" />
        </div>
      </div>
    );
  }

  if (!clip || !media) {
    return (
      <div className="flex h-full flex-col bg-[#050507] text-zinc-100">
        <header className="flex min-h-14 items-center justify-between gap-3 border-b border-zinc-800/80 bg-[#09090B] px-4 py-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {onOpenMobileMenu && (
              <button
                type="button"
                onClick={onOpenMobileMenu}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100 lg:hidden cursor-pointer"
                aria-label="Abrir menu"
              >
                <Menu className="h-5 w-5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onBack()}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/[0.06] hover:text-white transition-colors shrink-0 cursor-pointer"
              aria-label="Voltar para o projeto"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          </div>
          {onOpenCreditsModal && (
            <button
              type="button"
              onClick={onOpenCreditsModal}
              title="Adicionar Créditos"
              aria-label="Adicionar Créditos"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white hover:bg-indigo-500 transition-colors shrink-0 cursor-pointer"
            >
              <Coins className="h-4 w-4" />
            </button>
          )}
        </header>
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
      </div>
    );
  }

  const relPlayhead = Math.max(
    0,
    Math.min(100, ((currentTime - startTime) / clipDuration) * 100)
  );
  const fullStartPct = (startTime / Math.max(1, effectiveMainDurationSec)) * 100;
  const fullEndPct = (endTime / Math.max(1, effectiveMainDurationSec)) * 100;

  const parseDraggedMediaItem = (
    dataTransfer: DataTransfer
  ): MediaLibraryItem | null => {
    const raw = dataTransfer.getData(MEDIA_DND_MIME);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as MediaLibraryItem;
    } catch {
      return null;
    }
  };

  const handleExtendClip = (edge: 'start' | 'end', deltaSec = 2) => {
    if (edge === 'start') {
      setStartTime((prev) =>
        Math.max(0, Math.min(endTime - 0.4, Number((prev - deltaSec).toFixed(1))))
      );
    } else {
      setEndTime((prev) =>
        Math.min(
          effectiveMainDurationSec,
          Math.max(startTime + 0.4, Number((prev + deltaSec).toFixed(1)))
        )
      );
    }
  };

  const openInspectorTool = (tab: typeof inspectorTab) => {
    if (exportSidebarOpen) {
      setExportSidebarOpen(false);
      setInspectorTab(tab);
      setInspectorOpen(true);
      return;
    }
    if (inspectorTab === tab && inspectorOpen) {
      setInspectorOpen(false);
    } else {
      setInspectorTab(tab);
      setInspectorOpen(true);
    }
  };

  const cycleAspectRatio = () => {
    const order: AspectRatio[] = ['9:16', '4:5', '1:1', '16:9'];
    const next = order[(order.indexOf(aspectRatio) + 1) % order.length];
    setAspectRatio(next);
    if (framingMode === 'split_screen' && next !== '9:16') {
      setFramingMode('center');
    }
  };

  const framingLabel =
    framingMode === 'split_screen'
      ? 'Tela Dividida'
      : framingMode === 'smart_layout'
        ? 'Smart Layout'
        : effectiveMainCrop
          ? 'Crop Manual'
          : framingMode === 'manual'
            ? 'Manual'
            : 'Centro';

  const activeLayoutButtonTitle =
    activeLayoutTarget.kind === 'overlay'
      ? `Layout V${activeLayoutTarget.layerNumber} (${activeLayoutTarget.overlay.originalFilename}): ${getTimelineOverlayLayoutLabel(activeLayoutTarget.overlay)}`
      : activeLayoutTarget.kind === 'sequence'
        ? `Layout ${activeLayoutTarget.edge === 'before' ? 'Abertura' : 'Encerramento'} (${activeLayoutTarget.item.originalFilename}): ${getTimelineSequenceLayoutLabel(activeLayoutTarget.item)}`
        : mediaOverlays.length > 0 || hasSequenceMedia
          ? `Layout Principal: ${framingLabel}`
          : `Layout: ${framingLabel}`;

  const isPipCropFocus =
    activeLayoutTarget.kind === 'main' &&
    pipOverlay.enabled &&
    Boolean(pipStreamUrl) &&
    (selectedStageComponent?.kind === 'pip' ||
      (inspectorTab === 'pip' &&
        inspectorOpen &&
        selectedStageComponent?.kind !== 'main'));

  const activeCropHasValue =
    activeLayoutTarget.kind === 'overlay'
      ? Boolean(activeLayoutTarget.overlay.crop)
      : activeLayoutTarget.kind === 'sequence'
        ? Boolean(activeLayoutTarget.item.crop)
        : isPipCropFocus
          ? Boolean(pipOverlay.crop)
          : Boolean(effectiveMainCrop);

  const railTools: Array<{
    id: typeof inspectorTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    activeIndicator?: boolean;
  }> = [
    { id: 'trim', label: 'Recorte', icon: Scissors },
    {
      id: 'media',
      label: 'Mídia',
      icon: FolderPlus,
      activeIndicator:
        mediaOverlays.length > 0 ||
        audioOverlays.length > 0 ||
        mediaSequence.before.length > 0 ||
        mediaSequence.after.length > 0,
    },
    {
      id: 'pip',
      label: 'Vídeo PiP',
      icon: PictureInPicture2,
      activeIndicator: Boolean(pipOverlay.enabled && pipOverlay.videoRelativePath),
    },
    { id: 'titles', label: 'Títulos IA', icon: Pencil, activeIndicator: Boolean(titleGenerator?.suggestions?.length) },
    { id: 'autohook', label: 'Auto Hook', icon: Sparkles, activeIndicator: autoHook.enabled },
    { id: 'subtitles', label: 'Legendas', icon: Captions, activeIndicator: subtitleStyle.enabled },
    {
      id: 'caption_translation',
      label: 'Trad. Leg.',
      icon: Languages,
      activeIndicator: captionTranslation.enabled,
    },
    {
      id: 'dubbing',
      label: 'Dublagem',
      icon: Mic,
      activeIndicator: voiceDubbing.enabled,
    },
    { id: 'audio', label: 'Áudio IA', icon: Volume2, activeIndicator: enhanceAudio.enabled },
    {
      id: 'mute_zones',
      label: 'Silenciar',
      icon: VolumeX,
      activeIndicator: audioMuteZones.length > 0,
    },
    { id: 'sfx', label: 'Auto SFX', icon: Music, activeIndicator: autoSfx.enabled },
    {
      id: 'motion',
      label: 'Motion',
      icon: Type,
      activeIndicator: motionGraphics.enabled,
    },
    { id: 'zoom', label: 'Auto Zoom', icon: ZoomIn, activeIndicator: autoZoom.enabled },
    {
      id: 'transitions',
      label: 'Transições',
      icon: Wand2,
      activeIndicator: autoTransitions.enabled,
    },
    {
      id: 'autocolor',
      label: 'Cor',
      icon: Palette,
      activeIndicator: autoColor.enabled,
    },
    {
      id: 'cleanup',
      label: 'Limpeza',
      icon: AudioLines,
      activeIndicator: speechCleanup.enabled,
    },
    ...(talkingEdit
      ? [{ id: 'talking' as const, label: 'Pós-Prod.', icon: SlidersHorizontal }]
      : []),
    { id: 'transcript', label: 'Texto', icon: FileText },
  ];

  const activeToolTitle =
    inspectorTab === 'trim'
      ? activeLayoutTarget.kind === 'overlay'
        ? `Layout · V${activeLayoutTarget.layerNumber}`
        : activeLayoutTarget.kind === 'sequence'
          ? `Layout · ${activeLayoutTarget.edge === 'before' ? 'Abertura' : 'Encerramento'}`
          : mediaOverlays.length > 0 || hasSequenceMedia
            ? 'Layout · Principal'
            : 'Recorte'
      : railTools.find((t) => t.id === inspectorTab)?.label ?? 'Inspetor';

  const filteredTranscriptSegments = transcriptSearch.trim()
    ? clipSegments.filter((seg) =>
        seg.text.toLowerCase().includes(transcriptSearch.trim().toLowerCase())
      )
    : clipSegments;

  return (
    <div className="flex h-full flex-col bg-[#050507] text-zinc-100">
      {/* Unified Editor & Studio Top Header */}
      <header className="flex min-h-14 flex-wrap items-center justify-between gap-2.5 border-b border-zinc-800/80 bg-[#09090B] px-4 py-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {onOpenMobileMenu && (
            <button
              type="button"
              onClick={onOpenMobileMenu}
              className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100 lg:hidden cursor-pointer shrink-0"
              aria-label="Abrir menu"
            >
              <Menu className="h-5 w-5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              void handleSave({ silent: true }).finally(() => onBack(clip.projectId));
            }}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/[0.06] hover:text-white transition-colors shrink-0 cursor-pointer"
            aria-label="Voltar para o projeto"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <h1 className="truncate font-display text-sm font-semibold tracking-tight text-zinc-100 max-w-[200px] sm:max-w-[300px] xl:max-w-[380px]">
            {title || clip.title}
          </h1>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            title={
              saving
                ? 'Salvando alterações...'
                : hasUnsavedChanges
                  ? 'Salvando em instantes (Ctrl+S para salvar agora)'
                  : 'Salvo na nuvem (Ctrl+S)'
            }
            aria-label={
              saving || hasUnsavedChanges
                ? 'Salvando alterações na nuvem'
                : 'Alterações salvas na nuvem'
            }
            className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200 disabled:opacity-90 transition-colors shrink-0 cursor-pointer"
          >
            {saving || hasUnsavedChanges ? (
              <svg
                viewBox="0 0 24 24"
                fill="none"
                className="h-[18px] w-[18px] text-indigo-400"
                aria-hidden="true"
              >
                <defs>
                  <clipPath id="cloud-save-upload-clip">
                    <rect x="7" y="9" width="10" height="9" rx="1" />
                  </clipPath>
                </defs>
                <path
                  d="M6.5 19h11a4.5 4.5 0 0 0 .9-8.9A5.5 5.5 0 0 0 7.6 8.3 4 4 0 0 0 6.5 19Z"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <g clipPath="url(#cloud-save-upload-clip)">
                  <g className="animate-cloud-arrow-rise">
                    <path
                      d="M12 16.5v-5.5m0 0-2.25 2.25M12 11l2.25 2.25"
                      stroke="currentColor"
                      strokeWidth="1.85"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </g>
                </g>
              </svg>
            ) : (
              <svg
                viewBox="0 0 24 24"
                fill="none"
                className="h-[18px] w-[18px]"
                aria-hidden="true"
              >
                <path
                  d="M6.5 19h11a4.5 4.5 0 0 0 .9-8.9A5.5 5.5 0 0 0 7.6 8.3 4 4 0 0 0 6.5 19Z"
                  className="text-zinc-400"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="m9.4 13.7 1.85 1.85 3.45-3.65"
                  className="text-emerald-400"
                  stroke="currentColor"
                  strokeWidth="1.85"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {(talkingEdit || autoColor.enabled || speechCleanup.changes.some((c) => c.status === 'approved')) &&
            previewMode === 'live' && (
            <div className="hidden xl:flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#050507] p-0.5">
              <button
                type="button"
                onClick={() => handleChangeColorCompareMode('before')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  colorCompareMode === 'before'
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Eye className="h-3 w-3" />
                Antes
              </button>
              <button
                type="button"
                onClick={() => handleChangeColorCompareMode('split')}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  colorCompareMode === 'split'
                    ? 'bg-amber-600 text-white'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Antes / Depois
              </button>
              <button
                type="button"
                onClick={() => handleChangeColorCompareMode('after')}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  colorCompareMode === 'after'
                    ? 'bg-indigo-600 text-white'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Depois
              </button>
            </div>
          )}

          <div className="hidden sm:flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#050507] p-0.5">
            <button
              type="button"
              onClick={() => setPreviewMode('live')}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 cursor-pointer ${
                previewMode === 'rendered'
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              MP4 Renderizado
            </button>
          </div>

          <div className="inline-flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                setExportError(null);
                setExportSuccessMsg(null);
                setExportCancelledMsg(null);
                setExportSidebarOpen((prev) => !prev);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                exportSidebarOpen
                  ? 'bg-indigo-600 text-white hover:bg-indigo-500'
                  : 'bg-white text-zinc-950 hover:bg-zinc-200'
              }`}
            >
              {exporting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              <span>{exporting ? 'Exportando...' : 'Exportar'}</span>
            </button>
            {exporting && (
              <button
                type="button"
                disabled={cancellingExport}
                onClick={() => void handleCancelExport()}
                title="Cancelar exportação"
                aria-label="Cancelar exportação"
                className="inline-flex items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/15 px-2.5 py-1.5 text-xs font-medium text-red-200 hover:bg-red-500/25 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
                <span className="hidden md:inline">
                  {cancellingExport ? 'Cancelando...' : 'Cancelar'}
                </span>
              </button>
            )}
          </div>

          {onOpenCreditsModal && (
            <>
              <div className="hidden sm:block h-5 w-px bg-white/[0.08]" />
              <button
                type="button"
                onClick={onOpenCreditsModal}
                title="Adicionar Créditos"
                aria-label="Adicionar Créditos"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white hover:bg-indigo-500 transition-colors shrink-0 cursor-pointer"
              >
                <Coins className="h-4 w-4" />
              </button>
            </>
          )}
        </div>
      </header>

      {error && (
        <div className="flex items-center gap-2 border-b border-red-900/50 bg-red-950/30 px-5 py-2 text-xs text-red-300 shrink-0">
          <AlertCircle className="h-3.5 w-3.5 text-red-400" />
          <span>{error}</span>
        </div>
      )}

      {/* Main 3-Pane Studio Area */}
      <div className="flex flex-1 min-h-0 flex-col overflow-y-auto lg:overflow-hidden lg:flex-row">
        {/* Left Pane: Interactive Transcript & Quick Cleanup */}
        <section
          aria-label="Transcrição do corte"
          className="flex w-full shrink-0 flex-col border-b border-white/[0.08] bg-[#0B0B0D] lg:w-[360px] xl:w-[410px] lg:border-b-0 lg:border-r max-h-[240px] lg:max-h-none min-h-0"
        >
          {/* Transcript Toolbar */}
          <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-2.5 shrink-0">
            <button
              type="button"
              onClick={() => openInspectorTool('cleanup')}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                inspectorTab === 'cleanup' && inspectorOpen
                  ? 'border-white/25 bg-white/10 text-white'
                  : 'border-white/[0.1] bg-[#141417] text-zinc-200 hover:bg-zinc-800'
              }`}
            >
              <AudioLines className="h-3.5 w-3.5 text-zinc-300" />
              <span>Speech cleanup</span>
            </button>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setTranscriptSearchOpen((prev) => !prev)}
                title="Buscar na transcrição"
                aria-label="Buscar na transcrição"
                className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  transcriptSearchOpen || transcriptSearch
                    ? 'bg-white/10 text-white'
                    : 'text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100'
                }`}
              >
                <Search className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => openInspectorTool('subtitles')}
                title="Estilo das legendas"
                aria-label="Estilo das legendas"
                className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  inspectorTab === 'subtitles' && inspectorOpen
                    ? 'bg-white/10 text-white'
                    : 'text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100'
                }`}
              >
                <Captions className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => openInspectorTool('transcript')}
                title="Abrir editor completo da transcrição"
                aria-label="Abrir editor completo da transcrição"
                className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  inspectorTab === 'transcript' && inspectorOpen
                    ? 'bg-white/10 text-white'
                    : 'text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100'
                }`}
              >
                <FileText className="h-4 w-4" />
              </button>
            </div>
          </div>

          {transcriptSearchOpen && (
            <div className="border-b border-white/[0.06] px-4 py-2 shrink-0">
              <div className="flex items-center gap-2 rounded-lg border border-white/[0.1] bg-[#050507] px-2.5 py-1.5">
                <Search className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
                <input
                  type="text"
                  value={transcriptSearch}
                  onChange={(e) => setTranscriptSearch(e.target.value)}
                  placeholder="Filtrar palavras na transcrição..."
                  className="min-w-0 flex-1 bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                />
                {transcriptSearch && (
                  <button
                    type="button"
                    onClick={() => setTranscriptSearch('')}
                    className="text-zinc-500 hover:text-zinc-200 cursor-pointer"
                    aria-label="Limpar busca"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Transcript Scroll Body */}
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#141417] p-1">
                <button
                  type="button"
                  onClick={() => handleExtendClip('start', 2)}
                  disabled={startTime <= 0}
                  title="Antecipar início em 2s"
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-zinc-300 hover:bg-white/[0.06] hover:text-white disabled:opacity-40 transition-colors cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                  <span>2s início</span>
                </button>
                <span className="h-3.5 w-px bg-white/[0.08]" aria-hidden="true" />
                <button
                  type="button"
                  onClick={() => handleExtendClip('end', 2)}
                  disabled={endTime >= effectiveMainDurationSec}
                  title="Estender fim em 2s"
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-zinc-300 hover:bg-white/[0.06] hover:text-white disabled:opacity-40 transition-colors cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                  <span>Estender +2s</span>
                </button>
              </div>
              <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                {clipSegments.length} {clipSegments.length === 1 ? 'fala' : 'falas'}
              </span>
            </div>

            {filteredTranscriptSegments.length === 0 ? (
              <p className="py-8 text-center text-xs text-zinc-500">
                {transcriptSearch
                  ? 'Nenhum trecho encontrado para esta busca.'
                  : 'Nenhum segmento transcrito dentro deste intervalo.'}
              </p>
            ) : (
              <div className="space-y-3 text-[15px] leading-[1.75] text-zinc-300">
                {filteredTranscriptSegments.map((seg, idx) => {
                  const prevSeg = idx > 0 ? filteredTranscriptSegments[idx - 1] : null;
                  const gapSec = prevSeg ? Number((seg.start - prevSeg.end).toFixed(2)) : 0;
                  const isActiveSeg =
                    currentTime >= seg.start && currentTime <= seg.end + 0.05;
                  const isEditing = editingTranscriptSegId === seg.id;

                  return (
                    <div key={seg.id} className="group space-y-1">
                      {gapSec >= 0.35 && (
                        <button
                          type="button"
                          onClick={() => seekToAbsolute(prevSeg!.end)}
                          title="Pausa detectada — clique para ir até este ponto"
                          className="mr-1.5 inline-flex items-center rounded border border-white/[0.1] bg-[#161619] px-1.5 py-0.5 align-middle font-mono text-[11px] text-zinc-400 hover:border-white/25 hover:text-zinc-200 tabular-nums cursor-pointer"
                        >
                          {gapSec.toFixed(2)}s
                        </button>
                      )}

                      {isEditing ? (
                        <div className="rounded-lg border border-indigo-500/40 bg-[#050507] p-2.5 space-y-2">
                          <textarea
                            rows={2}
                            autoFocus
                            value={seg.text}
                            onChange={(e) => {
                              const val = e.target.value;
                              setSegments((prev) =>
                                prev.map((item) =>
                                  item.id === seg.id ? { ...item, text: val } : item
                                )
                              );
                            }}
                            className="w-full bg-transparent text-sm text-zinc-100 focus:outline-none resize-none"
                          />
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={() => setEditingTranscriptSegId(null)}
                              className="rounded bg-white px-2.5 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-zinc-200 cursor-pointer"
                            >
                              Concluir
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div
                          className={`relative rounded-lg px-2 py-1 -mx-2 transition-colors ${
                            isActiveSeg
                              ? 'bg-white/[0.07] text-white'
                              : 'hover:bg-white/[0.03]'
                          }`}
                        >
                          {seg.words && seg.words.length > 0 ? (
                            <span className="inline">
                              {seg.words.map((w, wIdx) => {
                                const isActiveWord =
                                  currentTime >= w.start && currentTime <= w.end + 0.08;
                                return (
                                  <button
                                    key={`${seg.id}-w-${wIdx}`}
                                    type="button"
                                    onClick={() => seekToAbsolute(w.start)}
                                    className={`inline text-left transition-colors cursor-pointer ${
                                      isActiveWord
                                        ? 'text-white underline decoration-indigo-400 underline-offset-4'
                                        : isActiveSeg
                                          ? 'text-zinc-100'
                                          : 'text-zinc-300 hover:text-white'
                                    }`}
                                  >
                                    {w.word}{' '}
                                  </button>
                                );
                              })}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => seekToAbsolute(seg.start)}
                              className="inline text-left cursor-pointer"
                            >
                              {seg.text}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setEditingTranscriptSegId(seg.id)}
                            title="Editar fala"
                            aria-label="Editar fala"
                            className="ml-2 inline-flex h-5 w-5 items-center justify-center rounded text-zinc-500 opacity-0 group-hover:opacity-100 hover:bg-white/[0.08] hover:text-zinc-200 transition-opacity align-middle cursor-pointer"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Center Video Stage */}
        <div className="flex flex-1 min-w-0 min-h-[160px] flex-col bg-[#050507] overflow-hidden">
          {/* Minimal Icon-Only Stage Toolbar */}
          <div className="flex items-center justify-center gap-2 px-4 pt-3 pb-1 text-xs shrink-0">
            <button
              type="button"
              onClick={cycleAspectRatio}
              title={`Proporção (${aspectRatio}) — clique para alternar`}
              className="inline-flex h-8 items-center justify-center rounded-lg px-2 font-mono text-[11px] font-medium text-zinc-400 hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer tabular-nums"
            >
              {aspectRatio}
            </button>

            <button
              type="button"
              onClick={() => openInspectorTool('trim')}
              title={activeLayoutButtonTitle}
              aria-label={activeLayoutButtonTitle}
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                inspectorTab === 'trim' && inspectorOpen
                  ? 'bg-white/[0.1] text-white'
                  : 'text-zinc-400 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <Layout className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                if (cropEditorTarget) {
                  setCropEditorTarget(null);
                  return;
                }
                if (isPlaying) togglePlay();
                if (activeLayoutTarget.kind === 'overlay') {
                  setCropEditorTarget({
                    kind: 'overlay',
                    id: activeLayoutTarget.overlay.id,
                  });
                  return;
                }
                if (activeLayoutTarget.kind === 'sequence') {
                  setCropEditorTarget({
                    kind: 'sequence',
                    edge: activeLayoutTarget.edge,
                    id: activeLayoutTarget.item.id,
                  });
                  return;
                }
                if (isPipCropFocus) {
                  setCropEditorTarget({ kind: 'pip' });
                  return;
                }
                if (activeMainTimeSegment) {
                  setCropEditorTarget({
                    kind: 'main_segment',
                    id: activeMainTimeSegment.id,
                  });
                  return;
                }
                setCropEditorTarget({ kind: 'main' });
              }}
              title={
                cropEditorTarget
                  ? 'Fechar recorte (Crop)'
                  : activeLayoutTarget.kind === 'overlay'
                    ? `Recortar camada V${activeLayoutTarget.layerNumber} (Crop)`
                    : activeLayoutTarget.kind === 'sequence'
                      ? `Recortar ${activeLayoutTarget.edge === 'before' ? 'abertura' : 'encerramento'} (Crop)`
                      : isPipCropFocus
                        ? 'Recortar vídeo PiP (Crop)'
                        : activeMainTimeSegment
                          ? `Recortar vídeo neste trecho (${activeMainTimeSegment.startSec.toFixed(1)}s–${activeMainTimeSegment.endSec.toFixed(1)}s)`
                          : 'Recortar área do vídeo (Crop)'
              }
              aria-label="Recortar área (Crop)"
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                cropEditorTarget
                  ? 'bg-white text-zinc-950'
                  : activeCropHasValue
                    ? 'bg-white/[0.12] text-white hover:bg-white/[0.18]'
                    : 'text-zinc-400 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <Crop className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => openInspectorTool('media')}
              title="Mídia e camadas"
              aria-label="Mídia e camadas"
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                inspectorTab === 'media' && inspectorOpen
                  ? 'bg-white/[0.1] text-white'
                  : mediaOverlays.length > 0 || hasSequenceMedia
                    ? 'text-zinc-200 hover:bg-white/[0.06] hover:text-white'
                    : 'text-zinc-400 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <FolderPlus className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => openInspectorTool('pip')}
              title={`Vídeo PiP (${pipOverlay.enabled && pipOverlay.videoRelativePath ? 'Ativo' : 'Desativado'})`}
              aria-label="Vídeo PiP"
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                inspectorTab === 'pip' && inspectorOpen
                  ? 'bg-white/[0.1] text-white'
                  : pipOverlay.enabled && pipOverlay.videoRelativePath
                    ? 'text-white hover:bg-white/[0.06]'
                    : 'text-zinc-400 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <PictureInPicture2 className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => openInspectorTool('autocolor')}
              title={`Cor automática (${autoColor.enabled ? 'Ativo' : 'Desativado'})`}
              aria-label="Cor automática"
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                inspectorTab === 'autocolor' && inspectorOpen
                  ? 'bg-white/[0.1] text-white'
                  : autoColor.enabled
                    ? 'text-white hover:bg-white/[0.06]'
                    : 'text-zinc-400 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <Palette className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => openInspectorTool('subtitles')}
              title={`Legendas (${subtitleStyle.enabled ? 'Ativo' : 'Desativado'})`}
              aria-label="Legendas"
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                inspectorTab === 'subtitles' && inspectorOpen
                  ? 'bg-white/[0.1] text-white'
                  : subtitleStyle.enabled
                    ? 'text-zinc-200 hover:bg-white/[0.06] hover:text-white'
                    : 'text-zinc-400 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <Captions className="h-4 w-4" />
            </button>

            {voiceDubbing.enabled && (
              <button
                type="button"
                onClick={() => openInspectorTool('dubbing')}
                title={`Dublagem (${getLanguageShortTag(voiceDubbing.targetLanguage)})`}
                aria-label="Dublagem"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-200 hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer"
              >
                <Mic className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Aspect Ratio Video Frame OR Interactive Crop Studio */}
          <div className="flex flex-1 min-h-[140px] items-center justify-center p-3 sm:p-5 overflow-hidden">
            {cropEditorTarget ? (() => {
              if (cropEditorTarget.kind === 'overlay') {
                const targetOv = mediaOverlays.find((o) => o.id === cropEditorTarget.id);
                const ovUrl = targetOv
                  ? getMediaLibraryAssetUrl(targetOv.relativePath, media.id)
                  : undefined;
                if (targetOv && ovUrl) {
                  return (
                    <CropStageOverlay
                      title={`Recortar camada · ${targetOv.originalFilename}`}
                      srcUrl={ovUrl}
                      kind={targetOv.kind}
                      srcWidth={targetOv.srcWidth}
                      srcHeight={targetOv.srcHeight}
                      initialCrop={targetOv.crop}
                      canvasAspectRatio={aspectRatio}
                      allowFitModeToggle={false}
                      defaultFitMode={targetOv.fitMode}
                      onApply={(nextCrop) => {
                        pushEditorSnapshot();
                        handleUpdateOverlay(targetOv.id, {
                          crop: nextCrop ?? undefined,
                        });
                        setCropEditorTarget(null);
                      }}
                      onCancel={() => setCropEditorTarget(null)}
                    />
                  );
                }
              } else if (cropEditorTarget.kind === 'sequence') {
                const targetSeq = mediaSequence[cropEditorTarget.edge].find(
                  (s) => s.id === cropEditorTarget.id
                );
                const seqUrl = targetSeq
                  ? getMediaLibraryAssetUrl(targetSeq.relativePath, media.id)
                  : undefined;
                if (targetSeq && seqUrl) {
                  return (
                    <CropStageOverlay
                      title={`Recortar mídia · ${targetSeq.originalFilename}`}
                      srcUrl={seqUrl}
                      kind={targetSeq.kind}
                      srcWidth={targetSeq.srcWidth}
                      srcHeight={targetSeq.srcHeight}
                      initialCrop={targetSeq.crop}
                      canvasAspectRatio={aspectRatio}
                      allowFitModeToggle={false}
                      defaultFitMode={targetSeq.fitMode}
                      onApply={(nextCrop) => {
                        pushEditorSnapshot();
                        handleUpdateSequenceItem(
                          cropEditorTarget.edge,
                          targetSeq.id,
                          { crop: nextCrop ?? undefined }
                        );
                        setCropEditorTarget(null);
                      }}
                      onCancel={() => setCropEditorTarget(null)}
                    />
                  );
                }
              } else if (cropEditorTarget.kind === 'pip' && pipStreamUrl) {
                return (
                  <CropStageOverlay
                    title={`Recortar PiP · ${pipOverlay.originalFilename || 'Vídeo 2'}`}
                    srcUrl={pipStreamUrl}
                    kind="video"
                    srcWidth={pipOverlay.srcWidth}
                    srcHeight={pipOverlay.srcHeight}
                    initialCrop={pipOverlay.crop}
                    canvasAspectRatio={aspectRatio}
                    allowFitModeToggle={false}
                    defaultFitMode="cover"
                    onApply={(nextCrop) => {
                      pushEditorSnapshot();
                      setPipOverlay((prev) => ({
                        ...prev,
                        crop: nextCrop ?? null,
                      }));
                      setPreviewMode('live');
                      setCompareView('after');
                      setCropEditorTarget(null);
                    }}
                    onCancel={() => setCropEditorTarget(null)}
                  />
                );
              } else if (cropEditorTarget.kind === 'main_segment') {
                const targetSeg = mainTransform?.timeSegments?.find(
                  (s) => s.id === cropEditorTarget.id
                );
                if (targetSeg) {
                  const clipDur = Math.max(0.5, endTime - startTime);
                  const segMidAbs =
                    startTime +
                    Math.min(
                      clipDur,
                      Math.max(0, (targetSeg.startSec + targetSeg.endSec) / 2)
                    );
                  const relCur = Math.max(0, currentTime - startTime);
                  const openTimeSec =
                    relCur >= targetSeg.startSec && relCur <= targetSeg.endSec
                      ? currentTime
                      : segMidAbs;
                  return (
                    <CropStageOverlay
                      title={`Recortar só webcam · Trecho ${targetSeg.startSec.toFixed(1)}s–${targetSeg.endSec.toFixed(1)}s`}
                      srcUrl={effectiveMainMedia.streamUrl}
                      kind={effectiveMainMedia.kind}
                      srcWidth={effectiveMainMedia.width}
                      srcHeight={effectiveMainMedia.height}
                      initialCrop={targetSeg.crop ?? manualCrop}
                      canvasAspectRatio={aspectRatio}
                      allowFitModeToggle={true}
                      defaultFitMode="cover"
                      initialTimeSec={openTimeSec}
                      clipStartTime={startTime}
                      clipEndTime={endTime}
                      onApply={(nextCrop) => {
                        pushEditorSnapshot();
                        const dur = Math.max(0.5, endTime - startTime);
                        const nextSegments = sanitizeMainTimeSegments(
                          (mainTransform?.timeSegments ?? []).map((s) =>
                            s.id === targetSeg.id
                              ? { ...s, crop: nextCrop ?? undefined }
                              : s
                          ),
                          dur
                        );
                        setMainTransform(
                          sanitizeClientMainTransform({
                            scale: mainTransform?.scale ?? 1,
                            ...(mainTransform?.width !== undefined
                              ? { width: mainTransform.width }
                              : {}),
                            ...(mainTransform?.height !== undefined
                              ? { height: mainTransform.height }
                              : {}),
                            x: mainTransform?.x ?? 0,
                            y: mainTransform?.y ?? 0,
                            fitMode: mainTransform?.fitMode ?? 'cover',
                            borderRadius: mainTransform?.borderRadius ?? 0,
                            borderWidth: mainTransform?.borderWidth,
                            borderColor: mainTransform?.borderColor,
                            flipX: mainTransform?.flipX,
                            flipY: mainTransform?.flipY,
                            borderImageRelativePath:
                              mainTransform?.borderImageRelativePath,
                            borderImageFilename:
                              mainTransform?.borderImageFilename,
                            borderImageTransform:
                              mainTransform?.borderImageTransform,
                            timeSegments: nextSegments,
                          })
                        );
                        if (relCur < targetSeg.startSec || relCur > targetSeg.endSec) {
                          seekToAbsolute(segMidAbs);
                        }
                        setPreviewMode('live');
                        setCompareView('after');
                        setCropEditorTarget(null);
                      }}
                      onCancel={() => setCropEditorTarget(null)}
                    />
                  );
                }
              }

              return (
                <CropStageOverlay
                  title="Selecionar área do vídeo (Crop)"
                  srcUrl={effectiveMainMedia.streamUrl}
                  kind={effectiveMainMedia.kind}
                  srcWidth={effectiveMainMedia.width}
                  srcHeight={effectiveMainMedia.height}
                  initialCrop={manualCrop}
                  canvasAspectRatio={aspectRatio}
                  allowFitModeToggle={true}
                  defaultFitMode="contain"
                  initialTimeSec={currentTime}
                  clipStartTime={startTime}
                  clipEndTime={endTime}
                  onApply={(nextCrop) => {
                    pushEditorSnapshot();
                    setManualCrop(nextCrop);
                    if (nextCrop) {
                      setFramingMode('manual');
                      setSmartCropMode('manual');
                    }
                    setPreviewMode('live');
                    setCompareView('after');
                    setCropEditorTarget(null);
                  }}
                  onCancel={() => setCropEditorTarget(null)}
                />
              );
            })() : (
            <div
              ref={pipPreviewContainerRef}
              onClick={() => {
                setSelectedStageComponent(null);
                setSelectedMediaLayer(null);
              }}
              className={`relative overflow-hidden rounded-xl border border-white/[0.12] bg-black shadow-[0_24px_80px_rgba(0,0,0,0.85)] ${
                selectingCamera && framingMode === 'smart_layout'
                  ? 'inline-flex items-center justify-center max-w-2xl max-h-full'
                  : aspectRatio === '9:16'
                    ? 'aspect-[9/16] h-full max-h-[540px] min-h-[130px] w-auto max-w-full'
                    : aspectRatio === '4:5'
                      ? 'aspect-[4/5] h-full max-h-[520px] min-h-[130px] w-auto max-w-full'
                      : aspectRatio === '1:1'
                        ? 'aspect-square h-full max-h-[480px] min-h-[130px] w-auto max-w-full'
                        : 'aspect-video w-full max-w-2xl max-h-full'
              }`}
            >
              {selectingCamera && framingMode === 'smart_layout' ? (
                <div className="relative inline-block max-h-full max-w-full">
                  <video
                    ref={videoRef}
                    playsInline
                    preload="metadata"
                    muted={effectiveMainMedia.muted || usingDubbedAudioTrack || usingEnhancedAudioTrack || sfxMixTrackActive}
                    src={effectiveMainMedia.streamUrl}
                    onLoadedMetadata={(event) => {
                      event.currentTarget.volume = Math.max(0, Math.min(1, effectiveMainMedia.volume));
                      event.currentTarget.currentTime = Math.max(startTime, Math.min(endTime, currentTime || startTime));
                    }}
                    onTimeUpdate={handleTimeUpdate}
                    onPlay={() => setIsPlaying(true)}
                    onPause={() => setIsPlaying(false)}
                    onError={(e) => handleVideoElementError(e, 'o vídeo para reprodução')}
                    className="pointer-events-none block max-h-[500px] max-w-full w-auto h-auto"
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
                </div>
              ) : previewMode === 'rendered' && clip.renderStatus === 'ready' ? (
                <video
                  ref={videoRef}
                  playsInline
                  preload="metadata"
                  src={`/api/v1/clips/${clip.id}/stream?t=${clip.renderedAt || ''}`}
                  onLoadedMetadata={(event) => {
                    const rel = Math.max(0, Math.min(clipDuration, currentTime - startTime));
                    if (rel > 0.05) event.currentTarget.currentTime = rel;
                  }}
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => setIsPlaying(false)}
                  onTimeUpdate={handleTimeUpdate}
                  onError={(e) => handleVideoElementError(e, 'o vídeo renderizado')}
                  onClick={togglePlay}
                  loop
                  className="h-full w-full object-contain cursor-pointer"
                />
              ) : (
                <>
                  {/* Main-only Background Layer (Color or Image) */}
                  {previewMode === 'live' &&
                    activeComposedSegment.kind === 'main' &&
                    mainBackground &&
                    mainBackground.type !== 'none' && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
                        style={
                          mainBackground.type === 'color'
                            ? { backgroundColor: mainBackground.color || '#09090B' }
                            : { backgroundColor: '#000000' }
                        }
                      >
                        {mainBackground.type === 'image' && mainBgImageUrl && (
                          <img
                            src={mainBgImageUrl}
                            alt=""
                            referrerPolicy="no-referrer"
                            className={`h-full w-full ${
                              mainBackground.fitMode === 'contain'
                                ? 'object-contain'
                                : 'object-cover'
                            }`}
                            style={
                              mainBackground.blur && mainBackground.blur > 0
                                ? {
                                    filter: `blur(${Math.round(mainBackground.blur * 0.6)}px)`,
                                    transform: 'scale(1.06)',
                                  }
                                : undefined
                            }
                          />
                        )}
                      </div>
                    )}

                  {pipSwapEval?.usesCanvasBackdrop &&
                    (!mainBackground || mainBackground.type === 'none') && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 z-0 bg-[#09090B]"
                      />
                    )}

                  {/* Interactive Resizable / Movable Main Video Box */}
                  <div
                    data-stage-align-id="main"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedStageComponent({ kind: 'main' });
                      setSelectedMediaLayer(null);
                      setPreferMainLayout(true);
                      if (pipSwapEval) {
                        setExportSidebarOpen(false);
                        setInspectorTab('pip');
                        setInspectorOpen(true);
                      }
                    }}
                    onPointerDown={
                      isCustomSwapInteractive
                        ? (e) => startCustomSwapBoxDrag('main', e)
                        : pipSwapEval
                          ? undefined
                          : startMainDragMove
                    }
                    style={{
                      left: `${pipSwapEval ? pipSwapEval.main.leftPct : mainStageBoxLayout.leftPct}%`,
                      top: `${pipSwapEval ? pipSwapEval.main.topPct : mainStageBoxLayout.topPct}%`,
                      width: `${pipSwapEval ? pipSwapEval.main.widthPct : mainStageBoxLayout.widthPct}%`,
                      height: `${pipSwapEval ? pipSwapEval.main.heightPct : mainStageBoxLayout.heightPct}%`,
                      zIndex: pipSwapEval
                        ? pipSwapEval.style === 'pip_corner'
                          ? pipSwapEval.main.zIndex > pipSwapEval.pip.zIndex
                            ? 16
                            : 2
                          : pipSwapEval.main.zIndex > pipSwapEval.pip.zIndex
                            ? 8
                            : 4
                        : 1,
                      opacity: pipSwapEval ? pipSwapEval.main.opacity : 1,
                      borderRadius: pipSwapEval
                        ? pipSwapEval.main.borderRadius > 0
                          ? `${(pipSwapEval.main.borderRadius / Math.max(1, pipSwapEval.main.outW)) * 100}% / ${(pipSwapEval.main.borderRadius / Math.max(1, pipSwapEval.main.outH)) * 100}%`
                          : '0px'
                        : `${Math.round(mainStageBoxLayout.borderRadius * 0.5)}px`,
                      border: mainBorderImageUrl
                        ? undefined
                        : pipSwapEval
                          ? pipSwapEval.main.borderWidth > 0
                            ? `${Math.max(1, Math.round(pipSwapEval.main.borderWidth * 0.45))}px solid ${pipSwapEval.main.borderColor}`
                            : undefined
                          : mainStageBoxLayout.borderWidth > 0
                            ? `${Math.max(1, Math.round(mainStageBoxLayout.borderWidth * 0.45))}px solid ${mainStageBoxLayout.borderColor}`
                            : undefined,
                    }}
                    className={`group absolute overflow-hidden ${
                      isCustomSwapInteractive ||
                      (!pipSwapEval &&
                        (mainStageBoxLayout.maxX > 0.001 || mainStageBoxLayout.maxY > 0.001))
                        ? 'cursor-grab active:cursor-grabbing'
                        : 'cursor-default'
                    } ${
                      isCustomSwapInteractive
                        ? selectedStageComponent?.kind === 'main'
                          ? 'ring-2 ring-inset ring-emerald-400 shadow-2xl'
                          : 'ring-1 ring-inset ring-white/30 hover:ring-emerald-300/70 shadow-xl'
                        : selectedStageComponent?.kind === 'main' &&
                            activeComposedSegment.kind === 'main' &&
                            !pipSwapEval
                          ? 'ring-2 ring-inset ring-white shadow-2xl'
                          : !pipSwapEval &&
                              (mainStageBoxLayout.scale < 0.995 || mainStageBoxLayout.borderRadius > 0)
                            ? 'ring-1 ring-inset ring-white/20 hover:ring-white/50 shadow-xl'
                            : ''
                    }`}
                  >
                    <div
                      className="h-full w-full"
                      style={
                        mainStageBoxLayout.flipX || mainStageBoxLayout.flipY
                          ? {
                              transform: [
                                mainStageBoxLayout.flipX ? 'scaleX(-1)' : '',
                                mainStageBoxLayout.flipY ? 'scaleY(-1)' : '',
                              ]
                                .filter(Boolean)
                                .join(' '),
                            }
                          : undefined
                      }
                    >
                    {framingMode === 'smart_layout' ||
                    (framingMode === 'split_screen' &&
                      Boolean(splitScreen.dynamicAnimation?.enabled)) ? (
                      (() => {
                        if (
                          framingMode === 'smart_layout' &&
                          smartLayout.enabled === false
                        ) {
                          const fallbackCrop = computeCoverCropRect({
                            srcWidth: effectiveMainMedia.width,
                            srcHeight: effectiveMainMedia.height,
                            targetWidth: pipSwapEval ? pipSwapEval.main.outW : 1080,
                            targetHeight: pipSwapEval ? pipSwapEval.main.outH : 1920,
                          });
                          return (
                            <div
                              className="relative h-full w-full overflow-hidden bg-black"
                              style={{
                                transform: liveTransitionEval.videoStyle.transform,
                                opacity: liveTransitionEval.videoStyle.opacity,
                                filter: composedLiveFilter,
                              }}
                            >
                              <video
                                ref={videoRef}
                                playsInline
                                preload="metadata"
                                muted={
                                  effectiveMainMedia.muted ||
                                  usingDubbedAudioTrack ||
                                  usingEnhancedAudioTrack ||
                                  sfxMixTrackActive
                                }
                                src={effectiveMainMedia.streamUrl}
                                onLoadedMetadata={(event) => {
                                  event.currentTarget.volume = Math.max(
                                    0,
                                    Math.min(1, effectiveMainMedia.volume)
                                  );
                                  event.currentTarget.currentTime = Math.max(
                                    startTime,
                                    Math.min(endTime, currentTime || startTime)
                                  );
                                }}
                                onPlay={() => setIsPlaying(true)}
                                onPause={() => setIsPlaying(false)}
                                onTimeUpdate={handleTimeUpdate}
                                onError={(e) =>
                                  handleVideoElementError(e, 'o vídeo para reprodução')
                                }
                                style={{
                                  position: 'absolute',
                                  top: 0,
                                  left: 0,
                                  maxWidth: 'none',
                                  maxHeight: 'none',
                                  width: `${(1 / Math.max(0.01, fallbackCrop.normW)) * 100}%`,
                                  height: `${(1 / Math.max(0.01, fallbackCrop.normH)) * 100}%`,
                                  objectFit: 'fill',
                                  transform: `translate3d(${-fallbackCrop.normX * 100}%, ${-fallbackCrop.normY * 100}%, 0)`,
                                }}
                              />
                            </div>
                          );
                        }

                        const isDynAnimated = Boolean(dynamicLayoutEval?.animated);
                        const geom =
                          dynamicLayoutEval?.animated
                            ? dynamicLayoutEval.evalFrame
                            : dynamicLayoutEval?.baseFrame ??
                              resolveIntervalCompositionGeometry({
                                config: {
                                  ...smartLayout,
                                  targetAspectRatio: aspectRatio,
                                  fitCropRatio:
                                    smartLayout.fitCropRatio ?? clip?.fitCropRatio,
                                },
                                interval:
                                  smartLayout.intervals.find(
                                    (item) =>
                                      effectiveDynAnimRelSec >= item.start &&
                                      effectiveDynAnimRelSec < item.end
                                  ) ??
                                  smartLayout.intervals[
                                    smartLayout.intervals.length - 1
                                  ] ?? {
                                    start: 0,
                                    end: Math.max(1, endTime - startTime),
                                    mode: 'webcam_gameplay' as const,
                                  },
                                srcWidth: effectiveMainMedia.width,
                                srcHeight: effectiveMainMedia.height,
                                roundToEven: false,
                              });

                        const transMs = isDynAnimated
                          ? 0
                          : Math.round(
                              (smartLayout.transitionDurationSec ?? 0.35) * 1000
                            );

                        const renderVideoCell = (
                          cell: (typeof geom.cells)[number],
                          cellIdx: number
                        ) => {
                          const isPrimary = cellIdx === 0;
                          const cellRef =
                            cellIdx === 0
                              ? videoRef
                              : cellIdx === 1
                                ? bottomVideoRef
                                : cellIdx === 2
                                  ? rightVideoRef
                                  : fourthVideoRef;

                          const crop = cell.crop;
                          const coverStyle: React.CSSProperties = {
                            position: 'absolute',
                            top: 0,
                            left: 0,
                            maxWidth: 'none',
                            maxHeight: 'none',
                            width: `${(1 / Math.max(0.01, crop.normW)) * 100}%`,
                            height: `${(1 / Math.max(0.01, crop.normH)) * 100}%`,
                            objectFit: 'fill',
                            transform: `translate3d(${-crop.normX * 100}%, ${-crop.normY * 100}%, 0)`,
                            transition:
                              !isDynAnimated && transMs > 0
                                ? `transform ${Math.min(450, transMs)}ms ease-out`
                                : undefined,
                          };

                          const animCell = isDynAnimated
                            ? (cell as typeof cell & {
                                borderRadius?: number;
                                zIndex?: number;
                                fitBox?: { x: number; y: number; w: number; h: number };
                              })
                            : null;

                          const fitInnerAspect = crop.cropW / Math.max(1, crop.cropH);
                          const cellContainerAspect =
                            cell.outW / Math.max(1, cell.outH);
                          const fitBoxStyle: React.CSSProperties =
                            animCell?.fitBox
                              ? {
                                  width: `${(animCell.fitBox.w / Math.max(1, cell.outW)) * 100}%`,
                                  height: `${(animCell.fitBox.h / Math.max(1, cell.outH)) * 100}%`,
                                }
                              : fitInnerAspect >= cellContainerAspect
                                ? {
                                    width: '100%',
                                    height: `${(cellContainerAspect / fitInnerAspect) * 100}%`,
                                  }
                                : {
                                    height: '100%',
                                    width: `${(fitInnerAspect / cellContainerAspect) * 100}%`,
                                  };

                          const cellRadius =
                            animCell?.borderRadius && animCell.borderRadius > 0
                              ? `${(animCell.borderRadius / Math.max(1, cell.outW)) * 100}% / ${(animCell.borderRadius / Math.max(1, cell.outH)) * 100}%`
                              : undefined;

                          return (
                            <div
                              key={`${cell.id}-${cellIdx}`}
                              className={`absolute overflow-hidden flex items-center justify-center ${
                                isDynAnimated ? 'bg-[#09090B]' : 'bg-black'
                              }`}
                              style={{
                                left: `${(cell.outX / geom.canvasWidth) * 100}%`,
                                top: `${(cell.outY / geom.canvasHeight) * 100}%`,
                                width: `${(cell.outW / geom.canvasWidth) * 100}%`,
                                height: `${(cell.outH / geom.canvasHeight) * 100}%`,
                                zIndex: animCell?.zIndex,
                                borderRadius: cellRadius,
                                transition:
                                  !isDynAnimated && transMs > 0
                                    ? `top ${transMs}ms ease, height ${transMs}ms ease, left ${transMs}ms ease, width ${transMs}ms ease`
                                    : undefined,
                              }}
                            >
                              {cell.fitContain && (
                                <div
                                  className="absolute inset-0 scale-110 bg-zinc-900/90 backdrop-blur-2xl"
                                  style={{
                                    background:
                                      'radial-gradient(circle at center, rgba(63,63,70,0.45), rgba(9,9,11,0.95))',
                                  }}
                                />
                              )}
                              <div
                                className={
                                  cell.fitContain
                                    ? 'relative overflow-hidden shadow-2xl'
                                    : 'relative h-full w-full overflow-hidden'
                                }
                                style={cell.fitContain ? fitBoxStyle : undefined}
                              >
                                <video
                                  ref={cellRef}
                                  playsInline
                                  preload="metadata"
                                  muted={
                                    isPrimary
                                      ? effectiveMainMedia.muted ||
                                        usingDubbedAudioTrack ||
                                        usingEnhancedAudioTrack ||
                                        sfxMixTrackActive
                                      : true
                                  }
                                  src={`${effectiveMainMedia.streamUrl}${isPrimary ? '' : `${effectiveMainMedia.streamUrl.includes('?') ? '&' : '?'}layer=${cell.id}_${cellIdx}`}`}
                                  onLoadedMetadata={(event) => {
                                    if (isPrimary) {
                                      event.currentTarget.volume = Math.max(
                                        0,
                                        Math.min(1, effectiveMainMedia.volume)
                                      );
                                    }
                                    const syncTarget =
                                      !isPrimary &&
                                      videoRef.current &&
                                      videoRef.current.readyState >= 1
                                        ? videoRef.current.currentTime
                                        : Math.max(
                                            startTime,
                                            Math.min(endTime, currentTime || startTime)
                                          );
                                    event.currentTarget.currentTime = syncTarget;
                                    if (
                                      !isPrimary &&
                                      videoRef.current &&
                                      !videoRef.current.paused
                                    ) {
                                      void event.currentTarget
                                        .play()
                                        .catch(() => undefined);
                                    }
                                  }}
                                  onPlay={
                                    isPrimary
                                      ? () => {
                                          setIsPlaying(true);
                                          const mainT =
                                            videoRef.current?.currentTime ?? startTime;
                                          [
                                            bottomVideoRef.current,
                                            rightVideoRef.current,
                                            fourthVideoRef.current,
                                          ].forEach((sec) => {
                                            if (!sec) return;
                                            if (sec.readyState >= 1)
                                              sec.currentTime = mainT;
                                            void sec.play().catch(() => undefined);
                                          });
                                        }
                                      : undefined
                                  }
                                  onPause={
                                    isPrimary
                                      ? () => {
                                          setIsPlaying(false);
                                          bottomVideoRef.current?.pause();
                                          rightVideoRef.current?.pause();
                                          fourthVideoRef.current?.pause();
                                        }
                                      : undefined
                                  }
                                  onTimeUpdate={
                                    isPrimary ? handleTimeUpdate : undefined
                                  }
                                  onError={
                                    isPrimary
                                      ? (e) =>
                                          handleVideoElementError(
                                            e,
                                            'o vídeo para reprodução'
                                          )
                                      : undefined
                                  }
                                  style={coverStyle}
                                />
                              </div>
                            </div>
                          );
                        };

                        const swapBoxAspect = pipSwapEval
                          ? pipSwapEval.main.outW / Math.max(1, pipSwapEval.main.outH)
                          : geom.canvasWidth / Math.max(1, geom.canvasHeight);
                        const geomAspect =
                          geom.canvasWidth / Math.max(1, geom.canvasHeight);
                        const smartSwapWrapperStyle: React.CSSProperties =
                          pipSwapEval && Math.abs(swapBoxAspect - geomAspect) > 0.01
                            ? geomAspect >= swapBoxAspect
                              ? {
                                  height: '100%',
                                  width: `${(geomAspect / swapBoxAspect) * 100}%`,
                                  flexShrink: 0,
                                }
                              : {
                                  width: '100%',
                                  height: `${(swapBoxAspect / geomAspect) * 100}%`,
                                  flexShrink: 0,
                                }
                            : { width: '100%', height: '100%' };

                        return (
                          <div className="relative flex h-full w-full items-center justify-center overflow-hidden">
                            <div
                              className={`relative overflow-hidden ${
                                isDynAnimated ? 'bg-[#09090B]' : 'bg-black'
                              }`}
                              style={{
                                ...smartSwapWrapperStyle,
                                transform: liveTransitionEval.videoStyle.transform,
                                opacity: liveTransitionEval.videoStyle.opacity,
                                filter: composedLiveFilter,
                              }}
                            >
                              {geom.cells.map((cell, idx) =>
                                renderVideoCell(cell, idx)
                              )}
                            </div>
                          </div>
                        );
                      })()
                    ) : framingMode === 'split_screen' ? (
                      <div
                        className="flex h-full w-full flex-col"
                        style={composedLiveTransformStyle}
                      >
                        <div className="relative h-1/2 w-full overflow-hidden border-b border-zinc-800/70 bg-black">
                          <video
                            ref={videoRef}
                            playsInline
                            preload="metadata"
                            muted={
                              effectiveMainMedia.muted ||
                              usingDubbedAudioTrack ||
                              usingEnhancedAudioTrack ||
                              sfxMixTrackActive
                            }
                            src={effectiveMainMedia.streamUrl}
                            onLoadedMetadata={(event) => {
                              event.currentTarget.volume = Math.max(
                                0,
                                Math.min(1, effectiveMainMedia.volume)
                              );
                              event.currentTarget.currentTime = Math.max(
                                startTime,
                                Math.min(endTime, currentTime || startTime)
                              );
                            }}
                            onPlay={() => {
                              setIsPlaying(true);
                              if (bottomVideoRef.current && videoRef.current) {
                                if (bottomVideoRef.current.readyState >= 1) {
                                  bottomVideoRef.current.currentTime =
                                    videoRef.current.currentTime;
                                }
                                void bottomVideoRef.current.play().catch(() => undefined);
                              }
                            }}
                            onPause={() => {
                              setIsPlaying(false);
                              bottomVideoRef.current?.pause();
                            }}
                            onTimeUpdate={handleTimeUpdate}
                            onError={(e) =>
                              handleVideoElementError(e, 'o vídeo para reprodução')
                            }
                            style={{
                              ...computeSplitLiveStyle(
                                splitScreen.swapPositions
                                  ? splitScreen.bottom
                                  : splitScreen.top,
                                Math.max(0, currentTime - startTime),
                                effectiveMainMedia.width,
                                effectiveMainMedia.height
                              ),
                              filter: liveVideoCssFilter,
                            }}
                          />
                        </div>
                        <div className="relative h-1/2 w-full overflow-hidden bg-black">
                          <video
                            ref={bottomVideoRef}
                            playsInline
                            preload="metadata"
                            muted
                            src={`${effectiveMainMedia.streamUrl}${effectiveMainMedia.streamUrl.includes('?') ? '&' : '?'}layer=bottom`}
                            onLoadedMetadata={(event) => {
                              const syncTarget =
                                videoRef.current && videoRef.current.readyState >= 1
                                  ? videoRef.current.currentTime
                                  : Math.max(
                                      startTime,
                                      Math.min(endTime, currentTime || startTime)
                                    );
                              event.currentTarget.currentTime = syncTarget;
                              if (videoRef.current && !videoRef.current.paused) {
                                void event.currentTarget.play().catch(() => undefined);
                              }
                            }}
                            style={{
                              ...computeSplitLiveStyle(
                                splitScreen.swapPositions
                                  ? splitScreen.top
                                  : splitScreen.bottom,
                                Math.max(0, currentTime - startTime),
                                effectiveMainMedia.width,
                                effectiveMainMedia.height
                              ),
                              filter: liveVideoCssFilter,
                            }}
                          />
                        </div>
                      </div>
                    ) : (
                      (() => {
                        const boxAspect =
                          (mainStageBoxLayout.widthNorm *
                            getCanvasAspectNumeric(aspectRatio)) /
                          Math.max(0.05, mainStageBoxLayout.heightNorm);
                        const croppedAspect = effectiveMainCrop
                          ? getCroppedMediaAspect(
                              effectiveMainMedia.width,
                              effectiveMainMedia.height,
                              effectiveMainCrop
                            )
                          : 1;
                        const viewportStyle = effectiveMainCrop
                          ? computeCroppedViewportBoxStyle({
                              containerAspect: boxAspect,
                              croppedSourceAspect: croppedAspect,
                              fitMode:
                                mainStageBoxLayout.fitMode === 'contain'
                                  ? 'contain'
                                  : effectiveMainCrop.fitMode ??
                                    (activeMainTimeSegment?.crop
                                      ? 'cover'
                                      : 'contain'),
                            })
                          : { width: '100%', height: '100%' };
                        const innerCropStyle = effectiveMainCrop
                          ? computeCroppedInnerElementStyle(effectiveMainCrop)
                          : undefined;
                        return (
                          <div className="relative flex h-full w-full items-center justify-center overflow-hidden">
                            <div
                              className="relative overflow-hidden shrink-0"
                              style={{
                                ...viewportStyle,
                                ...composedLiveTransformStyle,
                              }}
                            >
                              {effectiveMainMedia.kind === 'image' ? (
                                <img
                                  src={effectiveMainMedia.streamUrl}
                                  alt={effectiveMainMedia.originalFilename}
                                  draggable={false}
                                  referrerPolicy="no-referrer"
                                  className={
                                    innerCropStyle
                                      ? undefined
                                      : `relative h-full w-full ${
                                          mainStageBoxLayout.fitMode === 'contain'
                                            ? 'object-contain'
                                            : 'object-cover'
                                        }`
                                  }
                                  style={
                                    innerCropStyle
                                      ? innerCropStyle
                                      : {
                                          objectPosition: `${cropOffsetX * 100}% 50%`,
                                        }
                                  }
                                />
                              ) : (
                                <video
                                  ref={videoRef}
                                  playsInline
                                  preload="metadata"
                                  muted={
                                    effectiveMainMedia.muted ||
                                    usingDubbedAudioTrack ||
                                    usingEnhancedAudioTrack ||
                                    sfxMixTrackActive
                                  }
                                  src={effectiveMainMedia.streamUrl}
                                  onLoadedMetadata={(event) => {
                                    event.currentTarget.volume = Math.max(
                                      0,
                                      Math.min(1, effectiveMainMedia.volume)
                                    );
                                    event.currentTarget.currentTime = Math.max(
                                      startTime,
                                      Math.min(endTime, currentTime || startTime)
                                    );
                                  }}
                                  onPlay={() => {
                                    setIsPlaying(true);
                                    if (
                                      usingDubbedAudioTrack &&
                                      dubAudioRef.current &&
                                      videoRef.current
                                    ) {
                                      dubAudioRef.current.currentTime = Math.max(
                                        0,
                                        videoRef.current.currentTime - startTime
                                      );
                                      void dubAudioRef.current.play().catch(() => undefined);
                                    }
                                    if (
                                      usingEnhancedAudioTrack &&
                                      enhancedAudioRef.current &&
                                      videoRef.current
                                    ) {
                                      enhancedAudioRef.current.currentTime = Math.max(
                                        0,
                                        videoRef.current.currentTime - startTime
                                      );
                                      void enhancedAudioRef.current
                                        .play()
                                        .catch(() => undefined);
                                    }
                                    if (
                                      sfxMixTrackActive &&
                                      sfxMixAudioRef.current &&
                                      videoRef.current
                                    ) {
                                      sfxMixAudioRef.current.currentTime = Math.max(
                                        0,
                                        videoRef.current.currentTime - startTime
                                      );
                                      void sfxMixAudioRef.current
                                        .play()
                                        .catch(() => undefined);
                                    }
                                  }}
                                  onPause={() => {
                                    setIsPlaying(false);
                                    dubAudioRef.current?.pause();
                                    enhancedAudioRef.current?.pause();
                                    sfxMixAudioRef.current?.pause();
                                  }}
                                  onTimeUpdate={handleTimeUpdate}
                                  onError={(e) =>
                                    handleVideoElementError(
                                      e,
                                      'o vídeo para reprodução'
                                    )
                                  }
                                  className={
                                    innerCropStyle
                                      ? undefined
                                      : `h-full w-full ${
                                          mainStageBoxLayout.fitMode === 'contain'
                                            ? 'object-contain'
                                            : 'object-cover'
                                        }`
                                  }
                                  style={
                                    innerCropStyle
                                      ? innerCropStyle
                                      : {
                                          objectPosition:
                                            mainStageBoxLayout.fitMode === 'contain'
                                              ? '50% 50%'
                                              : `${cropOffsetX * 100}% 50%`,
                                        }
                                  }
                                />
                              )}
                            </div>
                          </div>
                        );
                      })()
                    )}
                    </div>

                    {/* Main Selection Corner Resize Handles */}
                    {isCustomSwapInteractive ? (
                      <>
                        <span className="pointer-events-none absolute left-2 top-2 z-20 rounded bg-emerald-950/85 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-200 ring-1 ring-emerald-400/40 opacity-0 group-hover:opacity-100 transition-opacity">
                          Vídeo 1
                        </span>
                        {(
                          [
                            { key: 'nw' as const, pos: 'top-1.5 left-1.5 cursor-nwse-resize' },
                            { key: 'ne' as const, pos: 'top-1.5 right-1.5 cursor-nesw-resize' },
                            { key: 'sw' as const, pos: 'bottom-1.5 left-1.5 cursor-nesw-resize' },
                            { key: 'se' as const, pos: 'bottom-1.5 right-1.5 cursor-nwse-resize' },
                          ] as const
                        ).map((handle) => (
                          <div
                            key={`custom-main-${handle.key}`}
                            onPointerDown={(e) => startCustomSwapCornerResize('main', handle.key, e)}
                            onClick={(e) => e.stopPropagation()}
                            title="Arraste para redimensionar Vídeo 1 (Shift = proporção livre)"
                            className={`absolute ${handle.pos} z-30 h-3 w-3 rounded-full border-2 border-white shadow-md transition-all hover:scale-125 ${
                              selectedStageComponent?.kind === 'main'
                                ? 'bg-emerald-500 opacity-100'
                                : 'bg-[#18181B]/90 opacity-0 group-hover:opacity-100'
                            }`}
                          />
                        ))}
                      </>
                    ) : (
                      !pipSwapEval &&
                      selectedStageComponent?.kind === 'main' &&
                      activeComposedSegment.kind === 'main' && (
                        <>
                          {(
                            [
                              {
                                key: 'nw' as const,
                                pos: `${mainStageBoxLayout.topPct < 2 ? 'top-1' : '-top-1.5'} ${mainStageBoxLayout.leftPct < 2 ? 'left-1' : '-left-1.5'} cursor-nwse-resize`,
                              },
                              {
                                key: 'ne' as const,
                                pos: `${mainStageBoxLayout.topPct < 2 ? 'top-1' : '-top-1.5'} ${mainStageBoxLayout.leftPct + mainStageBoxLayout.widthPct > 98 ? 'right-1' : '-right-1.5'} cursor-nesw-resize`,
                              },
                              {
                                key: 'sw' as const,
                                pos: `${mainStageBoxLayout.topPct + mainStageBoxLayout.heightPct > 98 ? 'bottom-1' : '-bottom-1.5'} ${mainStageBoxLayout.leftPct < 2 ? 'left-1' : '-left-1.5'} cursor-nesw-resize`,
                              },
                              {
                                key: 'se' as const,
                                pos: `${mainStageBoxLayout.topPct + mainStageBoxLayout.heightPct > 98 ? 'bottom-1' : '-bottom-1.5'} ${mainStageBoxLayout.leftPct + mainStageBoxLayout.widthPct > 98 ? 'right-1' : '-right-1.5'} cursor-nwse-resize`,
                              },
                            ] as const
                          ).map((handle) => (
                            <div
                              key={handle.key}
                              onPointerDown={(e) => startMainCornerResize(handle.key, e)}
                              onClick={(e) => e.stopPropagation()}
                              title="Arrastar para redimensionar (Shift = manter proporção)"
                              className={`absolute ${handle.pos} z-30 h-3 w-3 rounded-full border-2 border-white bg-[#18181B] shadow-md transition-transform hover:scale-125`}
                            />
                          ))}
                          {mainStageBoxLayout.fitMode === 'cover' &&
                            (
                              [
                                {
                                  key: 'n' as const,
                                  pos: `${mainStageBoxLayout.topPct < 2 ? 'top-1' : '-top-1.5'} left-1/2 -translate-x-1/2 h-2 w-5 cursor-ns-resize`,
                                },
                                {
                                  key: 's' as const,
                                  pos: `${mainStageBoxLayout.topPct + mainStageBoxLayout.heightPct > 98 ? 'bottom-1' : '-bottom-1.5'} left-1/2 -translate-x-1/2 h-2 w-5 cursor-ns-resize`,
                                },
                                {
                                  key: 'w' as const,
                                  pos: `${mainStageBoxLayout.leftPct < 2 ? 'left-1' : '-left-1.5'} top-1/2 -translate-y-1/2 h-5 w-2 cursor-ew-resize`,
                                },
                                {
                                  key: 'e' as const,
                                  pos: `${mainStageBoxLayout.leftPct + mainStageBoxLayout.widthPct > 98 ? 'right-1' : '-right-1.5'} top-1/2 -translate-y-1/2 h-5 w-2 cursor-ew-resize`,
                                },
                              ] as const
                            ).map((edge) => (
                              <div
                                key={edge.key}
                                onPointerDown={(e) => startMainEdgeResize(edge.key, e)}
                                onClick={(e) => e.stopPropagation()}
                                title="Arrastar borda para ajustar largura ou altura"
                                className={`absolute ${edge.pos} z-30 rounded-full border border-white bg-[#18181B] shadow-md transition-transform hover:scale-110`}
                              />
                            ))}
                        </>
                      )
                    )}
                  </div>

                  {/* Floating Stage Resize & Background Bar for Main Timeline */}
                  {!pipSwapEval &&
                    selectedStageComponent?.kind === 'main' &&
                    activeComposedSegment.kind === 'main' && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        onPointerDown={(e) => e.stopPropagation()}
                        className="absolute bottom-3 left-1/2 z-30 flex max-w-[94%] -translate-x-1/2 items-center gap-1.5 rounded-lg border border-white/15 bg-[#18181D]/95 px-2.5 py-1.5 shadow-2xl backdrop-blur-md"
                      >
                        {activeMainTimeSegment && (
                          <span
                            title={`Editando cena ${activeMainTimeSegment.startSec.toFixed(1)}s–${activeMainTimeSegment.endSec.toFixed(1)}s`}
                            className="rounded bg-indigo-500/20 border border-indigo-500/40 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-200 whitespace-nowrap"
                          >
                            {activeMainTimeSegment.startSec.toFixed(1)}s–
                            {activeMainTimeSegment.endSec.toFixed(1)}s
                          </span>
                        )}
                        <label className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-200 whitespace-nowrap">
                          <span className="text-zinc-400">Escala</span>
                          <input
                            type="range"
                            min={15}
                            max={100}
                            step={1}
                            value={Math.round(mainStageBoxLayout.scale * 100)}
                            onChange={(e) => {
                              const nextScale = Number(e.target.value) / 100;
                              const nextBox = computeMainStageBoxLayout({
                                transform: {
                                  scale: nextScale,
                                  fitMode: mainStageBoxLayout.fitMode,
                                  borderRadius: mainStageBoxLayout.borderRadius,
                                  flipX: mainStageBoxLayout.flipX,
                                  flipY: mainStageBoxLayout.flipY,
                                },
                                aspectRatio,
                                mediaWidth: effectiveMainMedia.width,
                                mediaHeight: effectiveMainMedia.height,
                                manualCrop: effectiveMainCrop,
                                framingMode,
                                fallbackFitMode: effectiveMainMedia.fitMode,
                              });
                              handleUpdateMainTransform({
                                scale: nextScale,
                                width: undefined,
                                height: undefined,
                                x: Number((nextBox.maxX / 2).toFixed(3)),
                                y: Number((nextBox.maxY / 2).toFixed(3)),
                              });
                            }}
                            className="w-20 accent-white cursor-pointer"
                          />
                          <span className="text-right font-mono text-[10px] text-zinc-100 tabular-nums whitespace-nowrap">
                            {Math.round(mainStageBoxLayout.widthNorm * 100)}×
                            {Math.round(mainStageBoxLayout.heightNorm * 100)}%
                          </span>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            if (isPlaying) togglePlay();
                            if (activeMainTimeSegment) {
                              setCropEditorTarget({
                                kind: 'main_segment',
                                id: activeMainTimeSegment.id,
                              });
                            } else {
                              setCropEditorTarget({ kind: 'main' });
                            }
                          }}
                          title={
                            activeMainTimeSegment
                              ? 'Recortar só a webcam neste trecho'
                              : 'Recortar área do vídeo (Crop)'
                          }
                          className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                            activeMainTimeSegment?.crop || (!activeMainTimeSegment && manualCrop)
                              ? 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-500/40'
                              : 'text-zinc-200 hover:bg-white/10'
                          }`}
                        >
                          <Crop className="h-3 w-3" />
                          Crop
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPreferMainLayout(true);
                            setSelectedMediaLayer(null);
                            setInspectorTab('trim');
                            setInspectorOpen(true);
                            window.requestAnimationFrame(() => {
                              document
                                .getElementById('main-resize-card')
                                ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                            });
                          }}
                          title="Abrir controles completos de tamanho e trechos por tempo"
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-indigo-200 hover:bg-indigo-500/20 cursor-pointer whitespace-nowrap"
                        >
                          <Clock className="h-3 w-3" />
                          Cenas
                        </button>
                        <div className="h-3.5 w-px bg-white/15" />
                        <button
                          type="button"
                          onClick={() => {
                            pushEditorSnapshot();
                            const nextFit =
                              mainStageBoxLayout.fitMode === 'cover'
                                ? 'contain'
                                : 'cover';
                            const nextBox = computeMainStageBoxLayout({
                              transform: {
                                scale: mainStageBoxLayout.scale,
                                fitMode: nextFit,
                                borderRadius: mainStageBoxLayout.borderRadius,
                                flipX: mainStageBoxLayout.flipX,
                                flipY: mainStageBoxLayout.flipY,
                              },
                              aspectRatio,
                              mediaWidth: effectiveMainMedia.width,
                              mediaHeight: effectiveMainMedia.height,
                              manualCrop: effectiveMainCrop,
                              framingMode,
                              fallbackFitMode: nextFit,
                            });
                            handleUpdateMainTransform({
                              fitMode: nextFit,
                              x: Number((nextBox.maxX / 2).toFixed(3)),
                              y: Number((nextBox.maxY / 2).toFixed(3)),
                            });
                          }}
                          title="Alternar Preencher / Ajustar"
                          className="rounded px-1.5 py-0.5 text-[11px] font-medium text-zinc-200 hover:bg-white/10 cursor-pointer whitespace-nowrap"
                        >
                          {mainStageBoxLayout.fitMode === 'cover' ? 'Fit' : 'Fill'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            pushEditorSnapshot();
                            handleUpdateMainTransform({
                              flipX: !mainStageBoxLayout.flipX,
                            });
                          }}
                          title="Espelhar horizontalmente"
                          aria-pressed={mainStageBoxLayout.flipX}
                          className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                            mainStageBoxLayout.flipX
                              ? 'bg-indigo-500/25 text-indigo-200 ring-1 ring-indigo-400/50'
                              : 'text-zinc-200 hover:bg-white/10'
                          }`}
                        >
                          <FlipHorizontal2 className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            pushEditorSnapshot();
                            handleUpdateMainTransform({
                              flipY: !mainStageBoxLayout.flipY,
                            });
                          }}
                          title="Espelhar verticalmente"
                          aria-pressed={mainStageBoxLayout.flipY}
                          className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                            mainStageBoxLayout.flipY
                              ? 'bg-indigo-500/25 text-indigo-200 ring-1 ring-indigo-400/50'
                              : 'text-zinc-200 hover:bg-white/10'
                          }`}
                        >
                          <FlipVertical2 className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (isPlaying) togglePlay();
                            setCropEditorTarget({ kind: 'main' });
                          }}
                          title="Recortar área (Crop)"
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-zinc-200 hover:bg-white/10 cursor-pointer whitespace-nowrap"
                        >
                          <Crop className="h-3 w-3" />
                          Crop
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPreferMainLayout(true);
                            setSelectedMediaLayer(null);
                            setInspectorTab('trim');
                            setInspectorOpen(true);
                            window.requestAnimationFrame(() => {
                              document
                                .getElementById('main-background-card')
                                ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                            });
                          }}
                          title="Escolher cor ou imagem de fundo da timeline Main"
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-zinc-200 hover:bg-white/10 cursor-pointer whitespace-nowrap"
                        >
                          <Palette className="h-3 w-3" />
                          Fundo
                        </button>
                        {mainBorderImageUrl && (
                          <button
                            type="button"
                            onClick={() => setSelectedStageComponent({ kind: 'main_border' })}
                            title="Arrastar e redimensionar moldura PNG"
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-amber-300 hover:bg-amber-500/15 cursor-pointer whitespace-nowrap"
                          >
                            <Move className="h-3 w-3" />
                            Borda PNG
                          </button>
                        )}
                        {!mainStageBoxLayout.isIdentity && (
                          <button
                            type="button"
                            onClick={() => {
                              pushEditorSnapshot();
                              setMainTransform(null);
                              if (mainSource && mainSource.fitMode !== 'cover') {
                                setMainSource((prev) =>
                                  prev ? { ...prev, fitMode: 'cover' } : prev
                                );
                              }
                            }}
                            title="Restaurar tamanho 100% e espelhamento"
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-medium text-zinc-300 hover:bg-white/10 hover:text-white cursor-pointer whitespace-nowrap"
                          >
                            100%
                          </button>
                        )}
                      </div>
                    )}

                  {/* Interactive Main PNG Border Layer (unclipped by video radius so frames wrap cleanly) */}
                  {mainBorderImageUrl &&
                    activeComposedSegment.kind === 'main' &&
                    (!pipSwapEval ||
                      (!pipSwapEval.pipHidden &&
                        (pipSwapEval.style !== 'pip_corner' ||
                          pipSwapEval.main.widthPct < 99.5 ||
                          pipSwapEval.main.heightPct < 99.5 ||
                          pipSwapEval.main.zIndex > pipSwapEval.pip.zIndex))) && (
                      <StageBorderOverlay
                        imageUrl={mainBorderImageUrl}
                        label="Moldura Principal"
                        accent="amber"
                        containerRef={pipPreviewContainerRef}
                        hostBox={{
                          leftPct: pipSwapEval
                            ? pipSwapEval.main.leftPct
                            : mainStageBoxLayout.leftPct,
                          topPct: pipSwapEval
                            ? pipSwapEval.main.topPct
                            : mainStageBoxLayout.topPct,
                          widthPct: pipSwapEval
                            ? pipSwapEval.main.widthPct
                            : mainStageBoxLayout.widthPct,
                          heightPct: pipSwapEval
                            ? pipSwapEval.main.heightPct
                            : mainStageBoxLayout.heightPct,
                        }}
                        zIndex={
                          pipSwapEval
                            ? (pipSwapEval.style === 'pip_corner'
                                ? pipSwapEval.main.zIndex > pipSwapEval.pip.zIndex
                                  ? 16
                                  : 2
                                : pipSwapEval.main.zIndex > pipSwapEval.pip.zIndex
                                  ? 8
                                  : 4) + 1
                            : 2
                        }
                        baseOpacity={pipSwapEval ? pipSwapEval.main.opacity : 1}
                        transform={mainTransform?.borderImageTransform}
                        selected={selectedStageComponent?.kind === 'main_border'}
                        onSelect={() => {
                          setSelectedMediaLayer(null);
                          setPreferMainLayout(true);
                          setSelectedStageComponent({ kind: 'main_border' });
                        }}
                        onDoneSelecting={() =>
                          setSelectedStageComponent({ kind: 'main' })
                        }
                        onBeginMutation={pushEditorSnapshot}
                        onChange={(nextTx) =>
                          handleUpdateMainTransform({ borderImageTransform: nextTx })
                        }
                        onRemove={() => {
                          handleUpdateMainTransform({
                            borderImageRelativePath: '',
                            borderImageFilename: '',
                            borderImageTransform: undefined,
                          });
                          setSelectedStageComponent({ kind: 'main' });
                          flashShortcutToast('Moldura PNG removida');
                        }}
                      />
                    )}

                  {/* Floating Mirror Bar for Main Video during PiP Swap mode */}
                  {pipSwapEval &&
                    !pipSwapEval.pipHidden &&
                    selectedStageComponent?.kind === 'main' &&
                    activeComposedSegment.kind === 'main' && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        onPointerDown={(e) => e.stopPropagation()}
                        className="absolute bottom-3 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-lg border border-white/15 bg-[#18181D]/95 px-2.5 py-1.5 shadow-2xl backdrop-blur-md"
                      >
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-emerald-300 whitespace-nowrap">
                          Vídeo 1
                        </span>
                        <div className="h-3.5 w-px bg-white/15" />
                        <button
                          type="button"
                          onClick={() => {
                            pushEditorSnapshot();
                            handleUpdateMainTransform({
                              flipX: !mainStageBoxLayout.flipX,
                            });
                          }}
                          title="Espelhar horizontalmente"
                          aria-pressed={mainStageBoxLayout.flipX}
                          className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                            mainStageBoxLayout.flipX
                              ? 'bg-indigo-500/25 text-indigo-200 ring-1 ring-indigo-400/50'
                              : 'text-zinc-200 hover:bg-white/10'
                          }`}
                        >
                          <FlipHorizontal2 className="h-3 w-3" />
                          <span>Horizontal</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            pushEditorSnapshot();
                            handleUpdateMainTransform({
                              flipY: !mainStageBoxLayout.flipY,
                            });
                          }}
                          title="Espelhar verticalmente"
                          aria-pressed={mainStageBoxLayout.flipY}
                          className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                            mainStageBoxLayout.flipY
                              ? 'bg-indigo-500/25 text-indigo-200 ring-1 ring-indigo-400/50'
                              : 'text-zinc-200 hover:bg-white/10'
                          }`}
                        >
                          <FlipVertical2 className="h-3 w-3" />
                          <span>Vertical</span>
                        </button>
                      </div>
                    )}

                  {/* Live B-Roll Cutaway Preview Overlay */}
                  {activeBrollSlot && (
                    <div className="pointer-events-none absolute inset-0 z-[2] flex items-center justify-center bg-black/85">
                      {activeBrollSlot.assetType === 'custom_image' &&
                      activeBrollSlot.assetRelativePath ? (
                        <img
                          src={buildBrollUrl(activeBrollSlot.assetRelativePath)}
                          alt={activeBrollSlot.title}
                          className="h-full w-full object-cover"
                        />
                      ) : activeBrollSlot.assetType === 'custom_video' &&
                        activeBrollSlot.assetRelativePath ? (
                        <video
                          src={buildBrollUrl(activeBrollSlot.assetRelativePath)}
                          muted
                          autoPlay
                          loop
                          playsInline
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="mx-4 rounded-xl border border-zinc-700 bg-zinc-900/95 p-5 text-center space-y-1.5">
                          <span className="text-[10px] font-mono uppercase tracking-wider text-indigo-300">
                            Ilustrativo · B-Roll
                          </span>
                          <p className="text-sm font-bold text-white">
                            {activeBrollSlot.title}
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Live Opening Hook Overlay */}
                  {activeOpeningHook && (
                    <div className="pointer-events-none absolute top-4 left-4 right-4 z-[2] flex flex-col items-center gap-1 text-center">
                      <div className="rounded-lg bg-white px-3 py-1.5 text-xs font-extrabold text-zinc-950 shadow-lg">
                        {activeOpeningHook.text}
                      </div>
                      {activeOpeningHook.isAddedText && (
                        <span className="rounded bg-black/75 px-1.5 py-0.5 text-[9px] font-mono text-zinc-300">
                          [Texto adicionado]
                        </span>
                      )}
                    </div>
                  )}

                  {/* Live Smart Graphics Overlay */}
                  {!motionGraphics.enabled && !activeOpeningHook && activeGraphicItem && (
                    <div
                      className="pointer-events-none absolute left-4 right-4 z-[2] flex justify-center text-center"
                      style={{ top: `${Math.round(activeGraphicItem.y * 100)}%` }}
                    >
                      <div className="rounded-lg border border-indigo-400/40 bg-zinc-950/90 px-3 py-1.5 text-xs font-bold text-white shadow">
                        {activeGraphicItem.type === 'stat' && (
                          <span className="mr-1.5 text-amber-300">
                            {activeGraphicItem.text}
                          </span>
                        )}
                        <span>
                          {activeGraphicItem.type === 'stat'
                            ? activeGraphicItem.subtext
                            : activeGraphicItem.text}
                        </span>
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* Interactive Before / After Color Split Comparison Slider */}
              {!selectingCamera &&
                previewMode === 'live' &&
                colorSplitActive && (
                  <div
                    className="absolute inset-0 z-15 select-none"
                    onPointerMove={(e) => {
                      if (!draggingColorSplit) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const pct = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100;
                      setColorSplitPct(Math.max(4, Math.min(96, Math.round(pct))));
                    }}
                    onPointerUp={() => setDraggingColorSplit(false)}
                    onPointerCancel={() => setDraggingColorSplit(false)}
                  >
                    {/* Original (Before) Left Clipped Layer */}
                    <div
                      className="pointer-events-none absolute inset-0 overflow-hidden bg-black"
                      style={{ clipPath: `inset(0 ${100 - colorSplitPct}% 0 0)` }}
                    >
                      {effectiveMainMedia.kind === 'image' ? (
                        <img
                          src={effectiveMainMedia.streamUrl}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                          style={{
                            objectPosition: `${cropOffsetX * 100}% 50%`,
                          }}
                        />
                      ) : (
                        <video
                          ref={beforeCompareVideoRef}
                          playsInline
                          preload="metadata"
                          muted
                          src={`${effectiveMainMedia.streamUrl}${effectiveMainMedia.streamUrl.includes('?') ? '&' : '?'}layer=compare`}
                          onLoadedMetadata={(e) => {
                            e.currentTarget.currentTime = currentTime;
                            if (isPlaying) {
                              void e.currentTarget.play().catch(() => undefined);
                            }
                          }}
                          className="h-full w-full object-cover"
                          style={{
                            objectPosition: `${cropOffsetX * 100}% 50%`,
                          }}
                        />
                      )}
                    </div>

                    {/* Split Labels */}
                    <span className="pointer-events-none absolute top-2.5 left-2.5 rounded bg-black/75 px-2 py-0.5 font-mono text-[10px] font-medium text-zinc-200">
                      Original (Antes)
                    </span>
                    <span className="pointer-events-none absolute top-2.5 right-2.5 rounded bg-indigo-600/85 px-2 py-0.5 font-mono text-[10px] font-medium text-white">
                      Corrigido (Depois)
                    </span>

                    {/* Draggable Divider Line & Handle */}
                    <div
                      role="slider"
                      aria-label="Comparador Antes e Depois de Cor"
                      aria-valuemin={4}
                      aria-valuemax={96}
                      aria-valuenow={colorSplitPct}
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowLeft') setColorSplitPct((p) => Math.max(4, p - 4));
                        if (e.key === 'ArrowRight') setColorSplitPct((p) => Math.min(96, p + 4));
                      }}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
                        setDraggingColorSplit(true);
                      }}
                      style={{ left: `${colorSplitPct}%` }}
                      className="absolute top-0 bottom-0 -ml-0.5 w-1 cursor-ew-resize bg-white shadow-[0_0_8px_rgba(0,0,0,0.85)]"
                    >
                      <div className="absolute top-1/2 left-1/2 flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-zinc-900 bg-white text-[10px] font-bold text-zinc-950 shadow">
                        ↔
                      </div>
                    </div>
                  </div>
                )}

              {/* Live Auto Transitions Visual Overlay */}
              {!selectingCamera &&
                previewMode === 'live' &&
                compareView === 'after' &&
                liveTransitionEval.activeEvent && (
                  <>
                    {liveTransitionEval.overlayKind === 'black' && (
                      <div
                        className="pointer-events-none absolute inset-0 z-10 bg-black"
                        style={{ opacity: liveTransitionEval.overlayOpacity }}
                      />
                    )}
                    {liveTransitionEval.overlayKind === 'white' && (
                      <div
                        className="pointer-events-none absolute inset-0 z-10 bg-white"
                        style={{ opacity: liveTransitionEval.overlayOpacity }}
                      />
                    )}
                    {liveTransitionEval.overlayKind === 'light_leak' && (
                      <div
                        className="pointer-events-none absolute inset-0 z-10"
                        style={{
                          opacity: liveTransitionEval.overlayOpacity,
                          background:
                            'radial-gradient(circle at 75% 30%, rgba(251,191,36,0.9), rgba(249,115,22,0.5) 45%, transparent 78%)',
                        }}
                      />
                    )}
                    {liveTransitionEval.overlayKind === 'dissolve' && (
                      <div
                        className="pointer-events-none absolute inset-0 z-10 bg-zinc-900"
                        style={{ opacity: liveTransitionEval.overlayOpacity }}
                      />
                    )}
                    {liveTransitionEval.overlayKind === 'wipe' &&
                      liveTransitionEval.overlayStyle && (
                        <div
                          className="pointer-events-none absolute z-10 bg-white/80 shadow-[0_0_16px_rgba(255,255,255,0.85)]"
                          style={{
                            ...liveTransitionEval.overlayStyle,
                            opacity: liveTransitionEval.overlayOpacity,
                          }}
                        />
                      )}
                    {inspectorTab === 'transitions' && (
                      <div className="pointer-events-none absolute top-2.5 right-2.5 z-30 rounded border border-sky-400/50 bg-zinc-950/85 px-2 py-0.5 font-mono text-[10px] text-sky-200 shadow">
                        {getClientTransitionMeta(liveTransitionEval.activeEvent.type).label}
                      </div>
                    )}
                  </>
                )}

              {/* Active Before / After Sequence Visual Segment */}
              {!selectingCamera &&
                previewMode === 'live' &&
                activeComposedSegment.kind !== 'main' && (() => {
                  const seqItem = activeComposedSegment.item;
                  const seqUrl = getMediaLibraryAssetUrl(seqItem.relativePath, media.id);
                  if (!seqUrl) return null;
                  const isContain = seqItem.fitMode === 'contain';
                  const seqInnerCropStyle = computeCroppedInnerElementStyle(seqItem.crop);
                  const seqViewportStyle = seqInnerCropStyle
                    ? computeCroppedViewportBoxStyle({
                        containerAspect: getCanvasAspectNumeric(aspectRatio),
                        croppedSourceAspect: getCroppedMediaAspect(
                          seqItem.srcWidth,
                          seqItem.srcHeight,
                          seqItem.crop
                        ),
                        fitMode: seqItem.fitMode,
                      })
                    : undefined;
                  return (
                    <div
                      onClick={(e) => {
                        e.stopPropagation();
                        togglePlay();
                      }}
                      className="absolute inset-0 z-[12] flex cursor-pointer items-center justify-center overflow-hidden bg-black"
                    >
                      {isContain && (
                        <img
                          src={seqUrl}
                          alt=""
                          aria-hidden="true"
                          referrerPolicy="no-referrer"
                          className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-35 blur-2xl"
                        />
                      )}
                      {seqInnerCropStyle && seqViewportStyle ? (
                        <div
                          className="relative overflow-hidden shrink-0"
                          style={seqViewportStyle}
                        >
                          {seqItem.kind === 'image' ? (
                            <img
                              src={seqUrl}
                              alt={seqItem.originalFilename}
                              referrerPolicy="no-referrer"
                              style={seqInnerCropStyle}
                            />
                          ) : (
                            <video
                              key={seqItem.id}
                              ref={sequenceVideoRef}
                              src={seqUrl}
                              playsInline
                              preload="metadata"
                              loop
                              muted={seqItem.muted}
                              onLoadedMetadata={(ev) => {
                                const v = ev.currentTarget;
                                v.muted = seqItem.muted;
                                v.volume = Math.max(0, Math.min(1, seqItem.volume));
                                const dur = v.duration || seqItem.sourceDurationSec || 0;
                                if (dur > 0) {
                                  v.currentTime = activeComposedSegment.localTimeSec % dur;
                                }
                                if (isPlaying) {
                                  void v.play().catch(() => undefined);
                                }
                              }}
                              style={seqInnerCropStyle}
                            />
                          )}
                        </div>
                      ) : seqItem.kind === 'image' ? (
                        <img
                          src={seqUrl}
                          alt={seqItem.originalFilename}
                          referrerPolicy="no-referrer"
                          style={{ objectPosition: getTimelineLayerObjectPosition(seqItem) }}
                          className={`relative h-full w-full ${
                            isContain ? 'object-contain' : 'object-cover'
                          }`}
                        />
                      ) : (
                        <video
                          key={seqItem.id}
                          ref={sequenceVideoRef}
                          src={seqUrl}
                          playsInline
                          preload="metadata"
                          loop
                          muted={seqItem.muted}
                          onLoadedMetadata={(ev) => {
                            const v = ev.currentTarget;
                            v.muted = seqItem.muted;
                            v.volume = Math.max(0, Math.min(1, seqItem.volume));
                            const dur = v.duration || seqItem.sourceDurationSec || 0;
                            if (dur > 0) {
                              v.currentTime = activeComposedSegment.localTimeSec % dur;
                            }
                            if (isPlaying) {
                              void v.play().catch(() => undefined);
                            }
                          }}
                          style={{ objectPosition: getTimelineLayerObjectPosition(seqItem) }}
                          className={`relative h-full w-full ${
                            isContain ? 'object-contain' : 'object-cover'
                          }`}
                        />
                      )}
                    </div>
                  );
                })()}

              {/* Timeline Media Overlays (Windowed or Fullscreen B-Roll Layers, Z-isolated stacking context) */}
              {!selectingCamera &&
                previewMode === 'live' &&
                compareView === 'after' &&
                activeMediaOverlays.length > 0 && (
                <div className="pointer-events-none absolute inset-0 z-[16]">
                  {activeMediaOverlays.map((ov) => {
                    const assetUrl = getMediaLibraryAssetUrl(ov.relativePath, media.id);
                    if (!assetUrl) return null;
                    const ovIdx = mediaOverlays.findIndex((o) => o.id === ov.id);
                    const ovZIndex = ovIdx >= 0 ? ovIdx + 1 : 1;
                    const isSelected =
                      selectedMediaLayer?.kind === 'overlay' &&
                      selectedMediaLayer.id === ov.id;

                    if (ov.mode === 'fullscreen') {
                      const isContain = ov.fitMode === 'contain';
                      const fsCropStyle = computeCroppedInnerElementStyle(ov.crop);
                      const fsViewportStyle = fsCropStyle
                        ? computeCroppedViewportBoxStyle({
                            containerAspect: getCanvasAspectNumeric(aspectRatio),
                            croppedSourceAspect: getCroppedMediaAspect(
                              ov.srcWidth,
                              ov.srcHeight,
                              ov.crop
                            ),
                            fitMode: ov.fitMode,
                          })
                        : undefined;
                      return (
                        <div
                          key={ov.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            setPreferMainLayout(false);
                            setSelectedStageComponent(null);
                            setSelectedMediaLayer({ kind: 'overlay', id: ov.id });
                            setInspectorTab((prev) => (prev === 'trim' ? 'trim' : 'media'));
                            setInspectorOpen(true);
                          }}
                          style={{ opacity: ov.opacity, zIndex: ovZIndex }}
                          className={`pointer-events-auto absolute inset-0 flex cursor-pointer items-center justify-center overflow-hidden bg-black ${
                            isSelected ? 'ring-2 ring-inset ring-white' : ''
                          }`}
                        >
                          {isContain && ov.kind === 'image' && (
                            <img
                              src={assetUrl}
                              alt=""
                              aria-hidden="true"
                              referrerPolicy="no-referrer"
                              className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-35 blur-2xl"
                            />
                          )}
                          <div
                            className="relative flex h-full w-full items-center justify-center overflow-hidden"
                            style={
                              ov.flipX || ov.flipY
                                ? {
                                    transform: [
                                      ov.flipX ? 'scaleX(-1)' : '',
                                      ov.flipY ? 'scaleY(-1)' : '',
                                    ]
                                      .filter(Boolean)
                                      .join(' '),
                                  }
                                : undefined
                            }
                          >
                          {fsCropStyle && fsViewportStyle ? (
                            <div
                              className="relative overflow-hidden shrink-0"
                              style={fsViewportStyle}
                            >
                              {ov.kind === 'image' ? (
                                <img
                                  src={assetUrl}
                                  alt={ov.originalFilename}
                                  referrerPolicy="no-referrer"
                                  style={fsCropStyle}
                                />
                              ) : (
                                <video
                                  ref={(el) => {
                                    overlayVideoRefs.current[ov.id] = el;
                                  }}
                                  src={assetUrl}
                                  playsInline
                                  preload="metadata"
                                  loop={ov.loopVideo}
                                  muted={ov.muted}
                                  style={fsCropStyle}
                                />
                              )}
                            </div>
                          ) : ov.kind === 'image' ? (
                            <img
                              src={assetUrl}
                              alt={ov.originalFilename}
                              referrerPolicy="no-referrer"
                              style={{ objectPosition: getTimelineLayerObjectPosition(ov) }}
                              className={`relative h-full w-full ${
                                isContain ? 'object-contain' : 'object-cover'
                              }`}
                            />
                          ) : (
                            <video
                              ref={(el) => {
                                overlayVideoRefs.current[ov.id] = el;
                              }}
                              src={assetUrl}
                              playsInline
                              preload="metadata"
                              loop={ov.loopVideo}
                              muted={ov.muted}
                              style={{ objectPosition: getTimelineLayerObjectPosition(ov) }}
                              className={`relative h-full w-full ${
                                isContain ? 'object-contain' : 'object-cover'
                              }`}
                            />
                          )}
                          </div>

                          {isSelected && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="absolute bottom-3 left-1/2 z-30 flex -translate-x-1/2 items-center gap-0.5 rounded-lg border border-white/10 bg-[#1C1C20]/95 p-1 shadow-2xl"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  if (isPlaying) togglePlay();
                                  setCropEditorTarget({ kind: 'overlay', id: ov.id });
                                }}
                                title="Recortar área (Crop)"
                                className="rounded p-1.5 text-zinc-200 hover:bg-white/10 cursor-pointer"
                              >
                                <Crop className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  pushEditorSnapshot();
                                  handleUpdateOverlay(ov.id, { flipX: !ov.flipX });
                                }}
                                title="Espelhar horizontalmente"
                                aria-pressed={Boolean(ov.flipX)}
                                className={`rounded p-1.5 transition-colors cursor-pointer ${
                                  ov.flipX
                                    ? 'bg-indigo-500/25 text-indigo-200'
                                    : 'text-zinc-200 hover:bg-white/10'
                                }`}
                              >
                                <FlipHorizontal2 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  pushEditorSnapshot();
                                  handleUpdateOverlay(ov.id, { flipY: !ov.flipY });
                                }}
                                title="Espelhar verticalmente"
                                aria-pressed={Boolean(ov.flipY)}
                                className={`rounded p-1.5 transition-colors cursor-pointer ${
                                  ov.flipY
                                    ? 'bg-indigo-500/25 text-indigo-200'
                                    : 'text-zinc-200 hover:bg-white/10'
                                }`}
                              >
                                <FlipVertical2 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateOverlay(ov.id, { mode: 'overlay' })
                                }
                                title="Mudar para janela sobreposta"
                                className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-zinc-200 hover:bg-white/10 cursor-pointer whitespace-nowrap"
                              >
                                <Minimize2 className="h-3 w-3" />
                                Janela
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateOverlay(ov.id, {
                                    fitMode: ov.fitMode === 'cover' ? 'contain' : 'cover',
                                  })
                                }
                                title="Alternar Preencher / Ajustar"
                                className="rounded px-2 py-1 text-[11px] font-medium text-zinc-200 hover:bg-white/10 cursor-pointer whitespace-nowrap"
                              >
                                {ov.fitMode === 'cover' ? 'Ajustar' : 'Preencher'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setReplacingOverlayId(ov.id);
                                  setInspectorTab('media');
                                  setInspectorOpen(true);
                                }}
                                title="Substituir mídia"
                                className="rounded p-1.5 text-zinc-200 hover:bg-white/10 cursor-pointer"
                              >
                                <RefreshCw className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteOverlay(ov.id)}
                                title="Remover camada"
                                className="rounded p-1.5 text-zinc-300 hover:bg-red-500/15 hover:text-red-400 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    }

                    const box = computeTimelineOverlayBoxLayout({
                      overlay: ov,
                      aspectRatio,
                      fallbackSrcWidth: effectiveMainMedia.width,
                      fallbackSrcHeight: effectiveMainMedia.height,
                    });

                    const startOverlayDragMove = (
                      e: React.PointerEvent<HTMLDivElement>
                    ) => {
                      e.stopPropagation();
                      setPreferMainLayout(false);
                      setSelectedStageComponent(null);
                      setSelectedMediaLayer({ kind: 'overlay', id: ov.id });
                      setInspectorTab((prev) => (prev === 'trim' ? 'trim' : 'media'));
                      setInspectorOpen(true);
                      const parentEl = pipPreviewContainerRef.current;
                      if (!parentEl) return;
                      const targetEl = e.currentTarget;
                      targetEl.setPointerCapture?.(e.pointerId);
                      const rect = parentEl.getBoundingClientRect();
                      const startX = e.clientX;
                      const startY = e.clientY;
                      const initialX = box.clampedX;
                      const initialY = box.clampedY;
                      const siblings = collectStageAlignBoxesFromContainer(
                        parentEl,
                        `overlay:${ov.id}`
                      );
                      let didPushUndo = false;

                      const onMove = (moveEvt: PointerEvent) => {
                        if (!didPushUndo) {
                          pushEditorSnapshot();
                          didPushUndo = true;
                        }
                        const dxNorm =
                          (moveEvt.clientX - startX) / Math.max(1, rect.width);
                        const dyNorm =
                          (moveEvt.clientY - startY) / Math.max(1, rect.height);
                        const rawX = Math.max(0, Math.min(box.maxX, initialX + dxNorm));
                        const rawY = Math.max(0, Math.min(box.maxY, initialY + dyNorm));
                        const aligned = computeStageAlignment({
                          rawLeft: rawX,
                          rawTop: rawY,
                          width: box.widthNorm,
                          height: box.heightNorm,
                          minLeft: 0,
                          maxLeft: box.maxX,
                          minTop: 0,
                          maxTop: box.maxY,
                          siblings,
                          disableSnap: moveEvt.altKey,
                        });
                        setStageAlignmentGuides(aligned.guides);
                        handleUpdateOverlay(ov.id, {
                          x: Number(aligned.snappedLeft.toFixed(3)),
                          y: Number(aligned.snappedTop.toFixed(3)),
                        });
                      };
                      const onUp = (upEvt: PointerEvent) => {
                        window.removeEventListener('pointermove', onMove);
                        window.removeEventListener('pointerup', onUp);
                        window.removeEventListener('pointercancel', onUp);
                        setStageAlignmentGuides([]);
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

                    const startOverlayCornerResize = (
                      corner: 'nw' | 'ne' | 'sw' | 'se',
                      e: React.PointerEvent<HTMLDivElement>
                    ) => {
                      e.stopPropagation();
                      const parentEl = pipPreviewContainerRef.current;
                      if (!parentEl) return;
                      const handleEl = e.currentTarget;
                      handleEl.setPointerCapture?.(e.pointerId);
                      const rect = parentEl.getBoundingClientRect();
                      const startClientX = e.clientX;
                      const initialWidth = ov.width;
                      const initialX = box.clampedX;
                      let didPushUndo = false;

                      const onMove = (moveEvt: PointerEvent) => {
                        if (!didPushUndo) {
                          pushEditorSnapshot();
                          didPushUndo = true;
                        }
                        const dxNorm =
                          (moveEvt.clientX - startClientX) / Math.max(1, rect.width);
                        if (corner === 'ne' || corner === 'se') {
                          const nextWidth = Number(
                            Math.max(0.14, Math.min(0.96, initialWidth + dxNorm)).toFixed(3)
                          );
                          handleUpdateOverlay(ov.id, { width: nextWidth });
                        } else {
                          const rawWidth = initialWidth - dxNorm;
                          const clampedW = Number(
                            Math.max(0.14, Math.min(0.96, rawWidth)).toFixed(3)
                          );
                          const deltaW = clampedW - initialWidth;
                          const nextX = Number(
                            Math.max(0, Math.min(0.86, initialX - deltaW)).toFixed(3)
                          );
                          handleUpdateOverlay(ov.id, { width: clampedW, x: nextX });
                        }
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

                    const ovInnerCropStyle = computeCroppedInnerElementStyle(ov.crop);
                    const ovBoxRatio = getPipAspectNumeric(
                      ov.aspectRatio,
                      ov.srcWidth && ov.crop ? ov.srcWidth * ov.crop.width : ov.srcWidth ?? effectiveMainMedia.width,
                      ov.srcHeight && ov.crop ? ov.srcHeight * ov.crop.height : ov.srcHeight ?? effectiveMainMedia.height
                    );
                    const ovViewportStyle = ovInnerCropStyle
                      ? computeCroppedViewportBoxStyle({
                          containerAspect: ovBoxRatio,
                          croppedSourceAspect: getCroppedMediaAspect(
                            ov.srcWidth ?? effectiveMainMedia.width,
                            ov.srcHeight ?? effectiveMainMedia.height,
                            ov.crop
                          ),
                          fitMode: ov.fitMode,
                        })
                      : undefined;

                    return (
                      <div
                        key={ov.id}
                        data-stage-align-id={`overlay:${ov.id}`}
                        style={{
                          left: `${box.leftPct}%`,
                          top: `${box.topPct}%`,
                          width: `${box.widthPct}%`,
                          height: `${box.heightPct}%`,
                          opacity: ov.opacity,
                          zIndex: ovZIndex,
                        }}
                        className="pointer-events-auto absolute"
                      >
                        <div
                          onClick={(e) => e.stopPropagation()}
                          onPointerDown={startOverlayDragMove}
                          style={{
                            borderRadius: `${Math.max(
                              0,
                              Math.round(ov.borderRadius * 0.38)
                            )}px`,
                          }}
                          className={`flex items-center justify-center h-full w-full cursor-grab active:cursor-grabbing overflow-hidden bg-black shadow-[0_12px_32px_rgba(0,0,0,0.65)] ${
                            isSelected
                              ? 'ring-2 ring-white'
                              : 'ring-1 ring-white/25 hover:ring-white/60'
                          }`}
                        >
                          <div
                            className="flex h-full w-full items-center justify-center overflow-hidden pointer-events-none"
                            style={
                              ov.flipX || ov.flipY
                                ? {
                                    transform: [
                                      ov.flipX ? 'scaleX(-1)' : '',
                                      ov.flipY ? 'scaleY(-1)' : '',
                                    ]
                                      .filter(Boolean)
                                      .join(' '),
                                  }
                                : undefined
                            }
                          >
                          {ovInnerCropStyle && ovViewportStyle ? (
                            <div
                              className="relative overflow-hidden shrink-0 pointer-events-none"
                              style={ovViewportStyle}
                            >
                              {ov.kind === 'image' ? (
                                <img
                                  src={assetUrl}
                                  alt={ov.originalFilename}
                                  draggable={false}
                                  referrerPolicy="no-referrer"
                                  style={ovInnerCropStyle}
                                />
                              ) : (
                                <video
                                  ref={(el) => {
                                    overlayVideoRefs.current[ov.id] = el;
                                  }}
                                  src={assetUrl}
                                  playsInline
                                  preload="metadata"
                                  loop={ov.loopVideo}
                                  muted={ov.muted}
                                  style={ovInnerCropStyle}
                                />
                              )}
                            </div>
                          ) : ov.kind === 'image' ? (
                            <img
                              src={assetUrl}
                              alt={ov.originalFilename}
                              draggable={false}
                              referrerPolicy="no-referrer"
                              style={{ objectPosition: getTimelineLayerObjectPosition(ov) }}
                              className={`pointer-events-none h-full w-full ${
                                ov.fitMode === 'contain' ? 'object-contain' : 'object-cover'
                              }`}
                            />
                          ) : (
                            <video
                              ref={(el) => {
                                overlayVideoRefs.current[ov.id] = el;
                              }}
                              src={assetUrl}
                              playsInline
                              preload="metadata"
                              loop={ov.loopVideo}
                              muted={ov.muted}
                              style={{ objectPosition: getTimelineLayerObjectPosition(ov) }}
                              className={`pointer-events-none h-full w-full ${
                                ov.fitMode === 'contain' ? 'object-contain' : 'object-cover'
                              }`}
                            />
                          )}
                          </div>
                        </div>

                        {isSelected && (
                          <>
                            {(
                              [
                                { key: 'nw', cls: '-top-1.5 -left-1.5 cursor-nwse-resize' },
                                { key: 'ne', cls: '-top-1.5 -right-1.5 cursor-nesw-resize' },
                                { key: 'sw', cls: '-bottom-1.5 -left-1.5 cursor-nesw-resize' },
                                { key: 'se', cls: '-bottom-1.5 -right-1.5 cursor-nwse-resize' },
                              ] as const
                            ).map((handle) => (
                              <div
                                key={handle.key}
                                onPointerDown={(e) =>
                                  startOverlayCornerResize(handle.key, e)
                                }
                                className={`absolute ${handle.cls} h-2.5 w-2.5 rounded-full border-[1.5px] border-white bg-[#18181B] shadow`}
                              />
                            ))}

                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="absolute left-1/2 top-full mt-2 z-30 flex -translate-x-1/2 items-center gap-0.5 rounded-lg border border-white/10 bg-[#1C1C20]/95 p-1 shadow-2xl"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  if (isPlaying) togglePlay();
                                  setCropEditorTarget({ kind: 'overlay', id: ov.id });
                                }}
                                title="Recortar área (Crop)"
                                className={`rounded p-1.5 transition-colors cursor-pointer ${
                                  ov.crop
                                    ? 'bg-white/15 text-white'
                                    : 'text-zinc-200 hover:bg-white/10'
                                }`}
                              >
                                <Crop className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  pushEditorSnapshot();
                                  handleUpdateOverlay(ov.id, { flipX: !ov.flipX });
                                }}
                                title="Espelhar horizontalmente"
                                aria-pressed={Boolean(ov.flipX)}
                                className={`rounded p-1.5 transition-colors cursor-pointer ${
                                  ov.flipX
                                    ? 'bg-indigo-500/25 text-indigo-200'
                                    : 'text-zinc-200 hover:bg-white/10'
                                }`}
                              >
                                <FlipHorizontal2 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  pushEditorSnapshot();
                                  handleUpdateOverlay(ov.id, { flipY: !ov.flipY });
                                }}
                                title="Espelhar verticalmente"
                                aria-pressed={Boolean(ov.flipY)}
                                className={`rounded p-1.5 transition-colors cursor-pointer ${
                                  ov.flipY
                                    ? 'bg-indigo-500/25 text-indigo-200'
                                    : 'text-zinc-200 hover:bg-white/10'
                                }`}
                              >
                                <FlipVertical2 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateOverlay(ov.id, { mode: 'fullscreen' })
                                }
                                title="Expandir para tela cheia"
                                className="rounded p-1.5 text-zinc-200 hover:bg-white/10 cursor-pointer"
                              >
                                <Maximize2 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateOverlay(ov.id, {
                                    fitMode: ov.fitMode === 'cover' ? 'contain' : 'cover',
                                  })
                                }
                                title={
                                  ov.fitMode === 'cover'
                                    ? 'Mudar para Ajustar'
                                    : 'Mudar para Preencher'
                                }
                                className="rounded px-2 py-1 text-[10px] font-medium text-zinc-200 hover:bg-white/10 cursor-pointer whitespace-nowrap"
                              >
                                {ov.fitMode === 'cover' ? 'Fit' : 'Fill'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setReplacingOverlayId(ov.id);
                                  setInspectorTab('media');
                                  setInspectorOpen(true);
                                }}
                                title="Substituir mídia"
                                className="rounded p-1.5 text-zinc-200 hover:bg-white/10 cursor-pointer"
                              >
                                <RefreshCw className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteOverlay(ov.id)}
                                title="Remover camada"
                                className="rounded p-1.5 text-zinc-300 hover:bg-red-500/15 hover:text-red-400 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
                )}

              {/* Picture-in-Picture (PiP) Overlay Live Preview */}
              {!selectingCamera &&
                previewMode === 'live' &&
                compareView === 'after' &&
                pipOverlay.enabled &&
                pipStreamUrl && (() => {
                  const isPipHiddenNow =
                    !isPipVisibleAtPlayhead || Boolean(pipSwapEval?.pipHidden);
                  const isPipSelected =
                    !isPipHiddenNow && selectedStageComponent?.kind === 'pip';
                  const showPipPngBorder = Boolean(
                    !isPipHiddenNow &&
                      pipBorderImageUrl &&
                      (!pipSwapEval ||
                        (pipOverlay.swapBorderBySize
                          ? !pipSwapEval.pip.isBig
                          : pipSwapEval.style !== 'pip_corner' ||
                            pipSwapEval.pip.widthPct < 99.5 ||
                            pipSwapEval.pip.heightPct < 99.5))
                  );
                  const pipAboveOverlays = pipOverlay.layerOrder !== 'below_overlays';
                  return (
                  <>
                    {!isPipHiddenNow &&
                      inspectorTab === 'pip' &&
                      pipOverlay.animationEnabled &&
                      pipOverlay.animationMode !== 'swap_focus' && (
                      <div
                        className={`pointer-events-none absolute ${
                          pipAboveOverlays ? 'z-[17]' : 'z-[13]'
                        }`}
                        style={{
                          left: `${pipBoxLayout.leftPct + pipBoxLayout.widthPct / 2}%`,
                          top: `${pipBoxLayout.topBoundPct}%`,
                          height: `${Math.max(
                            4,
                            pipBoxLayout.bottomBoundPct -
                              pipBoxLayout.topBoundPct +
                              pipBoxLayout.heightPct
                          )}%`,
                        }}
                      >
                        <div className="h-full w-px -translate-x-1/2 border-l border-dashed border-indigo-400/70" />
                        <span className="absolute top-0 left-2 rounded bg-indigo-950/90 px-1 py-0.5 font-mono text-[9px] text-indigo-200 whitespace-nowrap">
                          Topo
                        </span>
                        <span className="absolute bottom-0 left-2 rounded bg-indigo-950/90 px-1 py-0.5 font-mono text-[9px] text-indigo-200 whitespace-nowrap">
                          Base ({pipOverlay.cycleDurationSec}s)
                        </span>
                      </div>
                    )}

                    <div
                      data-stage-align-id={isPipHiddenNow ? undefined : '__pip__'}
                      onClick={(e) => {
                        if (isPipHiddenNow) return;
                        e.stopPropagation();
                        setSelectedMediaLayer(null);
                        setSelectedStageComponent({ kind: 'pip' });
                        if (pipSwapEval) {
                          setExportSidebarOpen(false);
                          setInspectorTab('pip');
                          setInspectorOpen(true);
                        }
                      }}
                      onPointerDown={(e) => {
                        if (isPipHiddenNow) return;
                        e.stopPropagation();
                        setSelectedMediaLayer(null);
                        setSelectedStageComponent({ kind: 'pip' });
                        if (isCustomSwapInteractive) {
                          startCustomSwapBoxDrag('pip', e);
                          return;
                        }
                        if (inspectorTab !== 'pip') return;
                        if (pipSwapEval && pipSwapEval.style !== 'pip_corner') return;
                        const parentEl = pipPreviewContainerRef.current;
                        if (!parentEl) return;
                        const targetEl = e.currentTarget;
                        targetEl.setPointerCapture?.(e.pointerId);
                        const rect = parentEl.getBoundingClientRect();
                        const startClientX = e.clientX;
                        const startClientY = e.clientY;
                        const initialX = pipBoxLayout.clampedX;
                        const initialY = pipBoxLayout.clampedY;
                        const dragWidthNorm = pipBoxLayout.widthNorm;
                        const dragHeightNorm = pipBoxLayout.heightNorm;
                        const dragMaxX = pipBoxLayout.maxX;
                        const dragMaxY = pipBoxLayout.maxY;
                        const dragAnimEnabled = pipOverlay.animationEnabled;
                        const siblings = collectStageAlignBoxesFromContainer(
                          parentEl,
                          '__pip__'
                        );
                        let didPushUndo = false;

                        const onMove = (moveEvt: PointerEvent) => {
                          if (!didPushUndo) {
                            pushEditorSnapshot();
                            didPushUndo = true;
                          }
                          const dxNorm =
                            (moveEvt.clientX - startClientX) / Math.max(1, rect.width);
                          const dyNorm =
                            (moveEvt.clientY - startClientY) / Math.max(1, rect.height);
                          const rawX = Math.max(0, Math.min(dragMaxX, initialX + dxNorm));
                          const rawY = Math.max(0, Math.min(dragMaxY, initialY + dyNorm));
                          const aligned = computeStageAlignment({
                            rawLeft: rawX,
                            rawTop: rawY,
                            width: dragWidthNorm,
                            height: dragHeightNorm,
                            minLeft: 0,
                            maxLeft: dragMaxX,
                            minTop: 0,
                            maxTop: dragMaxY,
                            siblings,
                            disableSnap: moveEvt.altKey,
                            lockY: dragAnimEnabled,
                          });
                          setStageAlignmentGuides(aligned.guides);
                          const nextX = Number(aligned.snappedLeft.toFixed(3));
                          const nextY = Number(aligned.snappedTop.toFixed(3));
                          setPipOverlay((prev) => ({
                            ...prev,
                            x: nextX,
                            y: prev.animationEnabled ? prev.y : nextY,
                          }));
                        };

                        const onUp = (upEvt: PointerEvent) => {
                          window.removeEventListener('pointermove', onMove);
                          window.removeEventListener('pointerup', onUp);
                          window.removeEventListener('pointercancel', onUp);
                          setStageAlignmentGuides([]);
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
                      }}
                      style={{
                        left: `${pipSwapEval ? pipSwapEval.pip.leftPct : pipBoxLayout.leftPct}%`,
                        top: `${pipSwapEval ? pipSwapEval.pip.topPct : pipBoxLayout.topPct}%`,
                        width: `${pipSwapEval ? pipSwapEval.pip.widthPct : pipBoxLayout.widthPct}%`,
                        height: `${pipSwapEval ? pipSwapEval.pip.heightPct : pipBoxLayout.heightPct}%`,
                        pointerEvents: isPipHiddenNow ? 'none' : undefined,
                        zIndex: isPipHiddenNow
                          ? 0
                          : pipSwapEval
                            ? pipSwapEval.style === 'pip_corner'
                              ? pipSwapEval.pip.zIndex >= pipSwapEval.main.zIndex
                                ? 16
                                : 2
                              : pipSwapEval.pip.zIndex >= pipSwapEval.main.zIndex
                                ? 8
                                : 4
                            : pipAboveOverlays
                              ? 18
                              : 14,
                        borderRadius: pipSwapEval
                          ? pipSwapEval.pip.borderRadius > 0
                            ? `${(pipSwapEval.pip.borderRadius / Math.max(1, pipSwapEval.pip.outW)) * 100}% / ${(pipSwapEval.pip.borderRadius / Math.max(1, pipSwapEval.pip.outH)) * 100}%`
                            : '0px'
                          : `${Math.max(0, Math.round(pipOverlay.borderRadius * 0.38))}px`,
                        border:
                          isPipHiddenNow || showPipPngBorder
                            ? 'none'
                            : pipSwapEval
                              ? pipSwapEval.pip.borderWidth > 0
                                ? `${Math.max(1, Math.round(pipSwapEval.pip.borderWidth * 0.45))}px solid ${pipSwapEval.pip.borderColor}`
                                : 'none'
                              : pipOverlay.borderWidth > 0
                                ? `${Math.max(1, Math.round(pipOverlay.borderWidth * 0.45))}px solid ${pipOverlay.borderColor}`
                                : 'none',
                        opacity: isPipHiddenNow
                          ? 0
                          : pipSwapEval
                            ? pipSwapEval.pip.opacity
                            : pipOverlay.opacity,
                      }}
                      className={`group absolute overflow-hidden bg-black ${
                        isPipHiddenNow ||
                        (pipSwapEval && pipSwapEval.style !== 'pip_corner' && !isCustomSwapInteractive)
                          ? ''
                          : 'shadow-[0_12px_32px_rgba(0,0,0,0.65)]'
                      } ${
                        isPipHiddenNow
                          ? ''
                          : isCustomSwapInteractive
                            ? isPipSelected
                              ? 'cursor-grab active:cursor-grabbing ring-2 ring-inset ring-indigo-400 shadow-2xl'
                              : 'cursor-grab active:cursor-grabbing ring-1 ring-inset ring-white/30 hover:ring-indigo-400/80'
                            : inspectorTab === 'pip' && (!pipSwapEval || pipSwapEval.style === 'pip_corner')
                              ? 'cursor-grab active:cursor-grabbing ring-2 ring-indigo-400/80'
                              : isPipSelected && !pipSwapEval
                                ? 'cursor-pointer ring-2 ring-white'
                                : 'cursor-pointer hover:ring-1 hover:ring-white/60'
                      }`}
                    >
                      {(() => {
                        const pipInnerCropStyle = computeCroppedInnerElementStyle(
                          pipOverlay.crop
                        );
                        const pipContainerAspect = pipSwapEval
                          ? pipSwapEval.pip.outW / Math.max(1, pipSwapEval.pip.outH)
                          : (pipBoxLayout.widthNorm *
                              getCanvasAspectNumeric(aspectRatio)) /
                            Math.max(0.01, pipBoxLayout.heightNorm);
                        const pipViewportStyle = pipInnerCropStyle
                          ? computeCroppedViewportBoxStyle({
                              containerAspect: pipContainerAspect,
                              croppedSourceAspect: getCroppedMediaAspect(
                                pipOverlay.srcWidth ?? effectiveMainMedia.width,
                                pipOverlay.srcHeight ?? effectiveMainMedia.height,
                                pipOverlay.crop
                              ),
                              fitMode: 'cover',
                            })
                          : undefined;

                        const handlePipMeta = (
                          ev: React.SyntheticEvent<HTMLVideoElement>
                        ) => {
                          const pv = ev.currentTarget;
                          const relMain = Math.max(
                            0,
                            (videoRef.current?.currentTime ?? currentTime) - startTime
                          );
                          const pipVisibleNow = isPipVisibleAtTime(
                            pipOverlay,
                            relMain,
                            clipDuration
                          );
                          pv.muted = pipOverlay.muted || !pipVisibleNow;
                          pv.volume = Math.max(0, Math.min(1, pipOverlay.volume));
                          const pipDur =
                            pipOverlay.durationSec && pipOverlay.durationSec > 0
                              ? pipOverlay.durationSec
                              : pv.duration || 0;
                          const expectedPip = resolvePipPlaybackTimeSec({
                            pip: pipOverlay,
                            relTimeSec: relMain,
                            pipDurationSec: pipDur,
                            clipDurationSec: clipDuration,
                          });
                          pv.currentTime = expectedPip;
                          if (
                            pipVisibleNow &&
                            videoRef.current &&
                            !videoRef.current.paused &&
                            (pipOverlay.loopVideo || pipDur <= 0 || expectedPip < pipDur - 0.02)
                          ) {
                            void pv.play().catch(() => undefined);
                          }
                        };

                        return (
                          <div
                            className="flex h-full w-full items-center justify-center overflow-hidden pointer-events-none"
                            style={
                              pipOverlay.flipX || pipOverlay.flipY
                                ? {
                                    transform: [
                                      pipOverlay.flipX ? 'scaleX(-1)' : '',
                                      pipOverlay.flipY ? 'scaleY(-1)' : '',
                                    ]
                                      .filter(Boolean)
                                      .join(' '),
                                  }
                                : undefined
                            }
                          >
                            {pipInnerCropStyle && pipViewportStyle ? (
                              <div
                                className="relative overflow-hidden shrink-0 pointer-events-none"
                                style={pipViewportStyle}
                              >
                                <video
                                  ref={pipVideoRef}
                                  src={pipStreamUrl}
                                  playsInline
                                  preload="metadata"
                                  loop={pipOverlay.loopVideo}
                                  muted={pipOverlay.muted}
                                  onLoadedMetadata={handlePipMeta}
                                  style={pipInnerCropStyle}
                                />
                              </div>
                            ) : (
                              <video
                                ref={pipVideoRef}
                                src={pipStreamUrl}
                                playsInline
                                preload="metadata"
                                loop={pipOverlay.loopVideo}
                                muted={pipOverlay.muted}
                                onLoadedMetadata={handlePipMeta}
                                className="pointer-events-none h-full w-full object-cover"
                              />
                            )}
                          </div>
                        );
                      })()}

                      {isCustomSwapInteractive && (
                        <span className="pointer-events-none absolute left-2 top-2 z-20 rounded bg-indigo-950/90 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-indigo-200 ring-1 ring-indigo-400/40 opacity-0 group-hover:opacity-100 transition-opacity">
                          Vídeo 2 (PiP)
                        </span>
                      )}

                      {isPipSelected && isCustomSwapInteractive && (
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (isPlaying) togglePlay();
                            setCropEditorTarget({ kind: 'pip' });
                          }}
                          title="Recortar vídeo PiP (Crop)"
                          className={`absolute left-1/2 top-1.5 z-30 -translate-x-1/2 inline-flex h-5 items-center gap-1 rounded-full px-2 text-[10px] font-medium ring-1 ring-white/25 cursor-pointer ${
                            pipOverlay.crop
                              ? 'bg-indigo-600 text-white hover:bg-indigo-500'
                              : 'bg-zinc-950/90 text-zinc-200 hover:bg-indigo-600 hover:text-white'
                          }`}
                        >
                          <Crop className="h-3 w-3" />
                          <span>Crop</span>
                        </button>
                      )}

                      {isPipSelected && !isCustomSwapInteractive && (
                        <div
                          onPointerDown={(e) => e.stopPropagation()}
                          className="absolute right-1 top-1 z-20 flex items-center gap-1"
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (isPlaying) togglePlay();
                              setCropEditorTarget({ kind: 'pip' });
                            }}
                            title="Recortar vídeo PiP (Crop)"
                            className={`flex h-5 w-5 items-center justify-center rounded-full ring-1 ring-white/25 cursor-pointer ${
                              pipOverlay.crop
                                ? 'bg-indigo-600 text-white hover:bg-indigo-500'
                                : 'bg-zinc-950/90 text-zinc-200 hover:bg-indigo-600 hover:text-white'
                            }`}
                          >
                            <Crop className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              pushEditorSnapshot();
                              setPipOverlay((prev) => ({ ...prev, enabled: false }));
                              setSelectedStageComponent(null);
                              flashShortcutToast('PiP desativado');
                            }}
                            title="Desativar vídeo PiP (Delete)"
                            className="flex h-5 w-5 items-center justify-center rounded-full bg-zinc-950/90 text-red-400 ring-1 ring-white/25 hover:bg-red-600 hover:text-white cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      )}

                      {!isPipHiddenNow && isCustomSwapInteractive ? (
                        <>
                          {(
                            [
                              { key: 'nw' as const, pos: 'top-1.5 left-1.5 cursor-nwse-resize' },
                              { key: 'ne' as const, pos: 'top-1.5 right-1.5 cursor-nesw-resize' },
                              { key: 'sw' as const, pos: 'bottom-1.5 left-1.5 cursor-nesw-resize' },
                              { key: 'se' as const, pos: 'bottom-1.5 right-1.5 cursor-nwse-resize' },
                            ] as const
                          ).map((handle) => (
                            <div
                              key={`custom-pip-${handle.key}`}
                              onPointerDown={(e) => startCustomSwapCornerResize('pip', handle.key, e)}
                              onClick={(e) => e.stopPropagation()}
                              title="Arraste para redimensionar Vídeo 2 (Shift = proporção livre)"
                              className={`absolute ${handle.pos} z-30 h-3 w-3 rounded-full border-2 border-white shadow-md transition-all hover:scale-125 ${
                                isPipSelected
                                  ? 'bg-indigo-500 opacity-100'
                                  : 'bg-[#18181B]/90 opacity-0 group-hover:opacity-100'
                              }`}
                            />
                          ))}
                        </>
                      ) : (
                        !isPipHiddenNow &&
                        inspectorTab === 'pip' &&
                        (!pipSwapEval || pipSwapEval.style === 'pip_corner') && (
                          <div
                            title="Arraste para redimensionar o PiP"
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              const parentEl = pipPreviewContainerRef.current;
                              if (!parentEl) return;
                              const handleEl = e.currentTarget;
                              handleEl.setPointerCapture?.(e.pointerId);
                              const rect = parentEl.getBoundingClientRect();
                              const startClientX = e.clientX;
                              const initialWidth = pipOverlay.width;
                              let didPushUndo = false;

                              const onMove = (moveEvt: PointerEvent) => {
                                if (!didPushUndo) {
                                  pushEditorSnapshot();
                                  didPushUndo = true;
                                }
                                const dxNorm =
                                  (moveEvt.clientX - startClientX) /
                                  Math.max(1, rect.width);
                                const nextWidth = Number(
                                  Math.max(
                                    0.14,
                                    Math.min(0.85, initialWidth + dxNorm)
                                  ).toFixed(3)
                                );
                                setPipOverlay((prev) => ({
                                  ...prev,
                                  width: nextWidth,
                                }));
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
                            }}
                            className="absolute right-1 bottom-1 h-3.5 w-3.5 cursor-nwse-resize rounded-sm border border-white bg-indigo-600 shadow"
                          />
                        )
                      )}
                    </div>

                    {isPipSelected && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        onPointerDown={(e) => e.stopPropagation()}
                        className="absolute bottom-3 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-lg border border-white/15 bg-[#18181D]/95 px-2.5 py-1.5 shadow-2xl backdrop-blur-md"
                      >
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-indigo-300 whitespace-nowrap">
                          Vídeo PiP
                        </span>
                        <div className="h-3.5 w-px bg-white/15" />
                        <button
                          type="button"
                          onClick={() => {
                            pushEditorSnapshot();
                            setPipOverlay((prev) => ({
                              ...prev,
                              flipX: !prev.flipX,
                            }));
                            setPreviewMode('live');
                            setCompareView('after');
                          }}
                          title="Espelhar PiP horizontalmente"
                          aria-pressed={Boolean(pipOverlay.flipX)}
                          className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                            pipOverlay.flipX
                              ? 'bg-indigo-500/25 text-indigo-200 ring-1 ring-indigo-400/50'
                              : 'text-zinc-200 hover:bg-white/10'
                          }`}
                        >
                          <FlipHorizontal2 className="h-3 w-3" />
                          <span>Horizontal</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            pushEditorSnapshot();
                            setPipOverlay((prev) => ({
                              ...prev,
                              flipY: !prev.flipY,
                            }));
                            setPreviewMode('live');
                            setCompareView('after');
                          }}
                          title="Espelhar PiP verticalmente"
                          aria-pressed={Boolean(pipOverlay.flipY)}
                          className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                            pipOverlay.flipY
                              ? 'bg-indigo-500/25 text-indigo-200 ring-1 ring-indigo-400/50'
                              : 'text-zinc-200 hover:bg-white/10'
                          }`}
                        >
                          <FlipVertical2 className="h-3 w-3" />
                          <span>Vertical</span>
                        </button>
                        {showPipPngBorder && (
                            <>
                              <div className="h-3.5 w-px bg-white/15" />
                              <button
                                type="button"
                                onClick={() =>
                                  setSelectedStageComponent({ kind: 'pip_border' })
                                }
                                title="Arrastar e redimensionar moldura PNG do PiP"
                                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-cyan-300 hover:bg-cyan-500/15 cursor-pointer whitespace-nowrap"
                              >
                                <Move className="h-3 w-3" />
                                <span>Borda PNG</span>
                              </button>
                            </>
                          )}
                        {!isCustomSwapInteractive && (
                          <>
                            <div className="h-3.5 w-px bg-white/15" />
                            <button
                              type="button"
                              onClick={() => {
                                pushEditorSnapshot();
                                setPipOverlay((prev) => ({ ...prev, enabled: false }));
                                setSelectedStageComponent(null);
                                flashShortcutToast('PiP desativado');
                              }}
                              title="Desativar vídeo PiP"
                              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-red-400 hover:bg-red-500/15 cursor-pointer whitespace-nowrap"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </>
                        )}
                      </div>
                    )}

                    {/* Interactive PiP PNG Border Layer */}
                    {showPipPngBorder && pipBorderImageUrl && (
                        <StageBorderOverlay
                          imageUrl={pipBorderImageUrl}
                          label="Moldura PiP"
                          accent="cyan"
                          containerRef={pipPreviewContainerRef}
                          hostBox={{
                            leftPct: pipSwapEval
                              ? pipSwapEval.pip.leftPct
                              : pipBoxLayout.leftPct,
                            topPct: pipSwapEval
                              ? pipSwapEval.pip.topPct
                              : pipBoxLayout.topPct,
                            widthPct: pipSwapEval
                              ? pipSwapEval.pip.widthPct
                              : pipBoxLayout.widthPct,
                            heightPct: pipSwapEval
                              ? pipSwapEval.pip.heightPct
                              : pipBoxLayout.heightPct,
                          }}
                          zIndex={
                            (pipSwapEval
                              ? pipSwapEval.style === 'pip_corner'
                                ? pipSwapEval.pip.zIndex >= pipSwapEval.main.zIndex
                                  ? 16
                                  : 2
                                : pipSwapEval.pip.zIndex >= pipSwapEval.main.zIndex
                                  ? 8
                                  : 4
                              : pipAboveOverlays
                                ? 18
                                : 14) + 1
                          }
                          baseOpacity={
                            pipSwapEval ? pipSwapEval.pip.opacity : pipOverlay.opacity
                          }
                          transform={pipOverlay.borderImageTransform}
                          selected={selectedStageComponent?.kind === 'pip_border'}
                          onSelect={() => {
                            setSelectedMediaLayer(null);
                            setSelectedStageComponent({ kind: 'pip_border' });
                          }}
                          onDoneSelecting={() =>
                            setSelectedStageComponent({ kind: 'pip' })
                          }
                          onBeginMutation={pushEditorSnapshot}
                          onChange={(nextTx) => {
                            setPipOverlay((prev) => ({
                              ...prev,
                              borderImageTransform: nextTx,
                            }));
                            setPreviewMode('live');
                            setCompareView('after');
                          }}
                          onRemove={() => {
                            setPipOverlay((prev) => ({
                              ...prev,
                              borderImageRelativePath: '',
                              borderImageFilename: '',
                              borderImageTransform: undefined,
                            }));
                            setSelectedStageComponent({ kind: 'pip' });
                            flashShortcutToast('Moldura PNG do PiP removida');
                          }}
                        />
                      )}
                  </>
                  );
                })()}

              {/* Shared Live Synchronized Subtitle + AI Emoji Preview Overlay (all framing modes) */}
              {!selectingCamera &&
                previewMode === 'live' &&
                compareView === 'after' &&
                !effectiveMainMedia.isSwapped &&
                subtitleStyle.enabled &&
                activeSubtitleChunk && (
                  <div
                    className={`pointer-events-none absolute left-3 right-3 z-20 flex justify-center text-center ${
                      subtitleStyle.position === 'top'
                        ? 'top-8'
                        : subtitleStyle.position === 'middle'
                          ? 'top-1/2 -translate-y-1/2'
                          : 'bottom-10'
                    }`}
                  >
                    <div
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedMediaLayer(null);
                        setSelectedStageComponent({ kind: 'subtitle' });
                      }}
                      title="Clique para selecionar legenda (Delete para ocultar)"
                      className={`pointer-events-auto relative inline-flex max-w-[94%] flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 rounded-md px-3 py-1.5 font-display font-bold leading-tight cursor-pointer ${
                        selectedStageComponent?.kind === 'subtitle'
                          ? 'ring-2 ring-white bg-black/25'
                          : 'hover:ring-1 hover:ring-white/40'
                      }`}
                      style={{
                        fontSize: `${Math.max(14, Math.round(subtitleStyle.fontSize * 0.36))}px`,
                        letterSpacing: `${subtitleStyle.letterSpacing ?? 0}px`,
                        backgroundColor: subtitleStyle.backgroundBox
                          ? `${subtitleStyle.backgroundColor}CC`
                          : 'transparent',
                        textShadow: subtitleStyle.backgroundBox
                          ? 'none'
                          : `0 ${Math.max(1, subtitleStyle.shadowDepth ?? 2)}px ${Math.max(3, (subtitleStyle.outlineWidth ?? 4) * 1.5)}px ${subtitleStyle.outlineColor}, 0 0 2px ${subtitleStyle.outlineColor}`,
                      }}
                    >
                      {selectedStageComponent?.kind === 'subtitle' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            pushEditorSnapshot();
                            setSubtitleStyle((prev) => ({ ...prev, enabled: false }));
                            setSelectedStageComponent(null);
                            flashShortcutToast('Legendas desativadas');
                          }}
                          title="Ocultar legendas (Delete)"
                          className="absolute -right-2.5 -top-2.5 z-10 flex h-5 w-5 items-center justify-center rounded-full bg-zinc-950 text-red-400 ring-1 ring-white/25 hover:bg-red-600 hover:text-white cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                      {activeSubtitleChunk.startEmojis.map((em) => (
                        <span
                          key={em.id}
                          className="inline-block leading-none select-none"
                          style={{ fontSize: '1.08em', textShadow: 'none' }}
                        >
                          {em.emoji}
                        </span>
                      ))}
                      {activeSubtitleChunk.words.map((w, idx) => {
                        const isCurrentWord =
                          subtitleStyle.wordHighlight &&
                          currentTime >= w.start &&
                          currentTime <= w.end + 0.08;
                        const displayWord = subtitleStyle.uppercase
                          ? w.word.toUpperCase()
                          : w.word;
                        const inlineAfter =
                          activeSubtitleChunk.afterWordEmojis.get(idx) ?? [];
                        return (
                          <React.Fragment key={`${w.word}-${idx}`}>
                            <span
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
                            {inlineAfter.map((em) => (
                              <span
                                key={em.id}
                                className="inline-block leading-none select-none"
                                style={{ fontSize: '1.08em', textShadow: 'none' }}
                              >
                                {em.emoji}
                              </span>
                            ))}
                          </React.Fragment>
                        );
                      })}
                      {activeSubtitleChunk.endEmojis.map((em) => (
                        <span
                          key={em.id}
                          className="inline-block leading-none select-none"
                          style={{ fontSize: '1.08em', textShadow: 'none' }}
                        >
                          {em.emoji}
                        </span>
                      ))}
                      {activeSubtitleChunk.secondaryLine && (
                        <span className="basis-full mt-0.5 text-[0.65em] font-medium text-zinc-200/90">
                          {activeSubtitleChunk.secondaryLine}
                        </span>
                      )}
                    </div>
                  </div>
                )}

              {/* Visual Intro Card Frame Preview (Mode 2) */}
              {!selectingCamera &&
                previewMode === 'live' &&
                compareView === 'after' &&
                autoHook.enabled &&
                autoHook.mode === 'visual_intro' &&
                hookPreviewIntroUrl &&
                ((pinHookPreview && inspectorTab === 'autohook' && !isPlaying) ||
                  (relPlayheadSec >= (autoHook.timing?.startOffsetSec ?? 0) &&
                    relPlayheadSec <=
                      (autoHook.timing?.startOffsetSec ?? 0) +
                        (autoHook.timing?.durationSec ?? 3))) && (
                  <img
                    src={hookPreviewIntroUrl}
                    alt="Intro visual do Auto Hook"
                    className="pointer-events-none absolute inset-0 z-10 h-full w-full object-cover brightness-75"
                  />
                )}

              {/* Interactive Auto Hook Live Preview Overlay */}
              {!selectingCamera &&
                previewMode === 'live' &&
                compareView === 'after' &&
                autoHook.enabled && (
                  <AutoHookPreviewOverlay
                    autoHook={autoHook}
                    fallbackTitle={title}
                    aspectRatio={aspectRatio}
                    relPlayheadSec={relPlayheadSec}
                    forceVisible={pinHookPreview && inspectorTab === 'autohook' && !isPlaying}
                    interactive={inspectorTab === 'autohook'}
                    selected={selectedStageComponent?.kind === 'autohook'}
                    onSelect={() => {
                      setSelectedMediaLayer(null);
                      setSelectedStageComponent({ kind: 'autohook' });
                    }}
                    onDelete={() => {
                      pushEditorSnapshot();
                      setAutoHook((prev) => ({ ...prev, enabled: false }));
                      setSelectedStageComponent(null);
                      flashShortcutToast('Hook de texto removido');
                    }}
                      showFaceGuide={showHookFaceGuide && inspectorTab === 'autohook'}
                      onAlignmentGuidesChange={setStageAlignmentGuides}
                      onChangePosition={(nextPos) =>
                      setAutoHook((prev) => ({
                        ...prev,
                        placement: 'custom',
                        position: {
                          ...(prev.position ?? {
                            x: 0.5,
                            y: 0.16,
                            maxWidthPct: 86,
                            autoFaceAvoidance: false,
                          }),
                          ...nextPos,
                          autoFaceAvoidance: false,
                        },
                      }))
                    }
                  />
                )}

              {/* Interactive AI Motion Graphics Live Preview Overlay */}
              {!selectingCamera &&
                previewMode === 'live' &&
                compareView === 'after' &&
                motionGraphics.enabled && (
                  <MotionGraphicsPreviewOverlay
                    config={motionGraphics}
                    aspectRatio={aspectRatio}
                    relPlayheadSec={relPlayheadSec}
                    selectedElementId={
                      selectedStageComponent?.kind === 'motion_element'
                        ? selectedStageComponent.id
                        : inspectorTab === 'motion'
                          ? selectedMotionId
                          : null
                    }
                    interactive={inspectorTab === 'motion'}
                    selectable={true}
                    onSelectElement={(id) => {
                      setSelectedMotionId(id);
                      setSelectedMediaLayer(null);
                      setSelectedStageComponent({ kind: 'motion_element', id });
                    }}
                    onDeleteElement={handleDeleteMotionElement}
                    onAlignmentGuidesChange={setStageAlignmentGuides}
                    onUpdateElementPosition={(id, nextPos) =>
                      setMotionGraphics((prev) => ({
                        ...prev,
                        elements: prev.elements.map((el) =>
                          el.id === id
                            ? { ...el, position: { ...el.position, ...nextPos } }
                            : el
                        ),
                      }))
                    }
                  />
                )}

              {/* Smart Center & Sibling Alignment Guides */}
              {!selectingCamera &&
                previewMode === 'live' &&
                stageAlignmentGuides.length > 0 && (
                  <StageAlignmentGuidesOverlay guides={stageAlignmentGuides} />
                )}

              {/* Interactive Auto Zoom Focal Point Reticle Overlay */}
              {!selectingCamera &&
                previewMode === 'live' &&
                compareView === 'after' &&
                inspectorTab === 'zoom' &&
                selectedZoomKeyframe && (
                  <>
                    {pickingZoomFocus && (
                      <div
                        className="absolute inset-0 z-30 cursor-crosshair bg-indigo-950/15"
                        onClick={(e) => {
                          e.stopPropagation();
                          const pt = pointerPosition(
                            e as unknown as React.PointerEvent<HTMLDivElement>
                          );
                          const focusX = Number(Math.max(0.05, Math.min(0.95, pt.x)).toFixed(3));
                          const focusY = Number(Math.max(0.05, Math.min(0.92, pt.y)).toFixed(3));
                          setPickingZoomFocus(false);
                          void handleAutoZoomAction({
                            action: 'update_keyframe',
                            keyframeId: selectedZoomKeyframe.id,
                            keyframePatch: { focusX, focusY },
                          });
                        }}
                      />
                    )}
                    <div className="absolute top-2.5 left-2.5 z-30 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPickingZoomFocus((prev) => !prev);
                        }}
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-medium shadow ${
                          pickingZoomFocus
                            ? 'border-indigo-400 bg-indigo-600 text-white'
                            : 'border-zinc-700 bg-zinc-950/85 text-zinc-200 hover:bg-zinc-900'
                        }`}
                      >
                        <Crosshair className="h-3 w-3" />
                        {pickingZoomFocus ? 'Clique no vídeo...' : 'Focar no clique'}
                      </button>
                    </div>
                    <div
                      title="Arraste para reposicionar o ponto focal do Auto Zoom"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        const parentEl = e.currentTarget.parentElement;
                        if (!parentEl) return;
                        const handleEl = e.currentTarget;
                        handleEl.setPointerCapture(e.pointerId);
                        const kfId = selectedZoomKeyframe.id;
                        const updateFromPointer = (clientX: number, clientY: number) => {
                          const rect = parentEl.getBoundingClientRect();
                          const focusX = Number(
                            Math.max(0.05, Math.min(0.95, (clientX - rect.left) / Math.max(1, rect.width))).toFixed(3)
                          );
                          const focusY = Number(
                            Math.max(0.05, Math.min(0.92, (clientY - rect.top) / Math.max(1, rect.height))).toFixed(3)
                          );
                          return { focusX, focusY };
                        };
                        const onMove = (moveEvt: PointerEvent) => {
                          const next = updateFromPointer(moveEvt.clientX, moveEvt.clientY);
                          setDragZoomFocus({ keyframeId: kfId, ...next });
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
                          const next = updateFromPointer(upEvt.clientX, upEvt.clientY);
                          setDragZoomFocus(null);
                          void handleAutoZoomAction({
                            action: 'update_keyframe',
                            keyframeId: kfId,
                            keyframePatch: next,
                          });
                        };
                        window.addEventListener('pointermove', onMove);
                        window.addEventListener('pointerup', onUp);
                        window.addEventListener('pointercancel', onUp);
                      }}
                      style={{
                        left: `${Math.round(selectedZoomKeyframe.focusX * 100)}%`,
                        top: `${Math.round(selectedZoomKeyframe.focusY * 100)}%`,
                      }}
                      className="absolute z-30 -translate-x-1/2 -translate-y-1/2 cursor-grab active:cursor-grabbing rounded-full border-2 border-indigo-400 bg-indigo-500/25 p-1.5 text-white shadow-lg"
                    >
                      <Crosshair className="h-3.5 w-3.5" />
                    </div>
                  </>
                )}
          </div>
            )}
        </div>
        </div>

        {/* Right Side: Collapsible Inspector Drawer + Vertical Icon Tool Rail */}
        <aside className="flex flex-col lg:flex-row shrink-0 border-t border-white/[0.08] bg-[#0B0B0D] lg:border-t-0 lg:border-l min-h-0">
          <audio
            ref={audioPreviewRef}
            onEnded={() => setPreviewingMusic(false)}
            className="hidden"
          />
          <audio
            ref={sfxSoloAudioRef}
            onEnded={() => setPlayingSoloSfxId(null)}
            className="hidden"
          />
          {sfxPreviewUrl && (
            <audio
              ref={sfxMixAudioRef}
              src={sfxPreviewUrl}
              muted={!sfxMixTrackActive || effectiveMainMedia.muted}
              preload="auto"
              className="hidden"
            />
          )}
          {enhancedAudioStreamUrl && (
            <audio
              ref={enhancedAudioRef}
              src={enhancedAudioStreamUrl}
              muted={!usingEnhancedAudioTrack || effectiveMainMedia.muted}
              preload="auto"
              className="hidden"
            />
          )}
          {dubbedAudioStreamUrl && (
            <audio
              ref={dubAudioRef}
              src={dubbedAudioStreamUrl}
              muted={!usingDubbedAudioTrack || effectiveMainMedia.muted}
              preload="auto"
              className="hidden"
            />
          )}
          {audioOverlays.map((ao) => {
            const url = getMediaLibraryAssetUrl(ao.relativePath, media.id);
            if (!url) return null;
            return (
              <audio
                key={ao.id}
                ref={(el) => {
                  audioOverlayRefs.current[ao.id] = el;
                }}
                src={url}
                muted={Boolean(ao.muted)}
                preload="auto"
                loop
                className="hidden"
              />
            );
          })}

          {exportSidebarOpen ? (
            <ExportSidebar
              clip={clip}
              clipTitle={title || clip.title}
              aspectRatio={aspectRatio}
              framingMode={framingMode}
              clipDurationSec={clipDuration}
              hasTranslatedCaptions={captionTranslation.segments.length > 0}
              translatedLanguageTag={
                captionTranslation.segments.length > 0
                  ? getLanguageShortTag(captionTranslation.targetLanguage)
                  : undefined
              }
              hasDubbedAudio={voiceDubbing.segments.length > 0}
              dubbedLanguageTag={
                voiceDubbing.segments.length > 0
                  ? getLanguageShortTag(voiceDubbing.targetLanguage)
                  : undefined
              }
              exporting={exporting}
              cancellingExport={cancellingExport}
              exportProgressPct={exportProgressPct}
              exportProgressMsg={exportProgressMsg}
              exportSuccessMsg={exportSuccessMsg}
              exportCancelledMsg={exportCancelledMsg}
              exportError={exportError}
              onClose={() => setExportSidebarOpen(false)}
              onStartExport={(payload) => void handleStartExport(payload)}
              onCancelExport={() => void handleCancelExport()}
              onDownloadSubtitles={(fmt) => void handleDownloadSubtitles(fmt)}
            />
          ) : (
            inspectorOpen && (
            <div className="flex w-full flex-col border-r border-white/[0.08] bg-[#0E0E11] lg:w-[360px] min-h-0">
              <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-2.5 shrink-0">
                <h2 className="font-display text-xs font-semibold tracking-wide text-zinc-200 truncate">
                  {activeToolTitle}
                </h2>
                <button
                  type="button"
                  onClick={() => setInspectorOpen(false)}
                  title="Recolher painel"
                  aria-label="Recolher painel"
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer"
                >
                  <PanelRightClose className="h-4 w-4" />
                </button>
              </div>

              {(inspectorTab === 'dubbing' ||
                inspectorTab === 'caption_translation' ||
                Object.keys(clip.localizedVersions ?? {}).length > 0) && (
                <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-white/[0.07] bg-[#09090B] px-3 py-2 text-[11px] shrink-0">
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="inline-flex items-center gap-1 text-zinc-400 mr-1">
                      <Globe className="h-3 w-3 text-indigo-400" />
                      Versões:
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleActivateLocalizedVersion('original')}
                      className={`rounded px-2 py-0.5 font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        !clip.activeLocalizedLanguage
                          ? 'bg-zinc-800 text-zinc-100'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Original
                    </button>
                    {Object.keys(clip.localizedVersions ?? {}).map((langKey) => {
                      const isActive = clip.activeLocalizedLanguage === langKey;
                      return (
                        <div key={langKey} className="inline-flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => void handleActivateLocalizedVersion(langKey)}
                            className={`rounded-l px-2 py-0.5 font-mono font-medium transition-colors whitespace-nowrap cursor-pointer ${
                              isActive
                                ? 'bg-indigo-600 text-white'
                                : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
                            }`}
                          >
                            {getLanguageShortTag(langKey)}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteLocalizedVersion(langKey)}
                            title={`Remover versão ${langKey}`}
                            className="rounded-r bg-zinc-900 px-1 py-0.5 text-zinc-500 hover:text-red-300 cursor-pointer"
                          >
                            ×
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    disabled={savingLocalizedVersion}
                    onClick={() => void handleSaveLocalizedVersion()}
                    className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10px] font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40 whitespace-nowrap cursor-pointer"
                  >
                    {savingLocalizedVersion ? (
                      <Loader2 className="h-2.5 w-2.5 animate-spin" />
                    ) : (
                      <Save className="h-2.5 w-2.5" />
                    )}
                    Salvar Idioma
                  </button>
                </div>
              )}

              <div className="flex-1 overflow-y-auto p-4 space-y-5">
            {inspectorTab === 'dubbing' && (
              <VoiceDubbingPanel
                value={voiceDubbing}
                hasAudio={Boolean(!effectiveMainMedia.isSwapped && effectiveMainMedia.hasAudio)}
                processing={generatingVoiceDubbing}
                progressPct={dubbingProgressPct}
                progressMessage={dubbingProgressMsg}
                abMode={dubAbMode}
                isPlaying={isPlaying}
                clipStartTime={startTime}
                languages={localizationLanguages}
                voiceProfiles={localizationVoiceProfiles}
                voiceProviders={voiceProviders}
                onChange={setVoiceDubbing}
                onGenerate={(opts) => void handleGenerateVoiceDubbing(opts)}
                onCancel={() => void handleCancelVoiceDubbing()}
                onAction={(payload) => void handleVoiceDubbingAction(payload)}
                onRegenerateSegment={(payload) => void handleRegenerateDubbedSegment(payload)}
                onChangeAbMode={(mode) => {
                  setDubAbMode(mode);
                  setPreviewMode('live');
                  setCompareView('after');
                }}
                onTogglePreviewPlay={() => {
                  setPreviewMode('live');
                  setCompareView('after');
                  togglePlay();
                }}
                onSeekTo={seekToAbsolute}
              />
            )}

            {inspectorTab === 'caption_translation' && (
              <CaptionTranslationPanel
                clipId={clip.id}
                value={captionTranslation}
                processing={generatingCaptionTranslation}
                progressPct={captionProgressPct}
                progressMessage={captionProgressMsg}
                bilingualPreview={bilingualPreview}
                isPlaying={isPlaying}
                languages={localizationLanguages}
                translationProviders={translationProviders}
                onChange={setCaptionTranslation}
                onToggleBilingualPreview={setBilingualPreview}
                onGenerate={() => void handleGenerateCaptionTranslation()}
                onCancel={() => void handleCancelCaptionTranslation()}
                onAction={(payload) => void handleCaptionTranslationAction(payload)}
                onRegenerateSegment={(segId) => void handleRegenerateCaptionSegment(segId)}
                onTogglePreviewPlay={() => {
                  setPreviewMode('live');
                  setCompareView('after');
                  togglePlay();
                }}
                onSeekTo={seekToAbsolute}
              />
            )}
            {inspectorTab === 'titles' && (
              <AiTitleGeneratorPanel
                title={title}
                titleGenerator={titleGenerator}
                generating={regeneratingTitles}
                savingTitle={savingTitleOnly}
                onChangeTitle={setTitle}
                onGenerate={(mode) => void handleGenerateTitles(mode)}
                onSelectSuggestion={(item) => void handleSelectTitleSuggestion(item)}
                onSaveTitle={() => void handleSaveTitleOnly()}
              />
            )}

            {inspectorTab === 'media' && (
              <MediaLibraryPanel
                projectId={clip.projectId}
                primaryMediaId={media.id}
                items={mediaLibraryItems}
                loading={loadingMediaLibrary}
                uploading={uploadingMediaLibrary}
                uploadProgress={mediaLibraryUploadPct}
                aspectRatio={aspectRatio}
                totalDurationSec={composedMetrics.totalDuration}
                selectedLayer={selectedMediaLayer}
                selectedOverlay={selectedOverlay}
                selectedOverlayLayerInfo={
                  selectedOverlay
                    ? {
                        index: mediaOverlays.findIndex((o) => o.id === selectedOverlay.id),
                        total: mediaOverlays.length,
                      }
                    : null
                }
                selectedSequenceItem={selectedSequenceItem}
                selectedAudioOverlay={selectedAudioOverlay}
                pendingSequenceEdge={pendingSequenceEdge}
                replacingOverlayId={replacingOverlayId}
                onCancelTargetMode={() => {
                  setPendingSequenceEdge(null);
                  setReplacingOverlayId(null);
                }}
                onUploadFiles={(files) => void handleUploadMediaLibraryFiles(files)}
                onDeleteLibraryItem={(item) => void handleDeleteMediaLibraryItem(item)}
                onAddOverlay={(item, mode) => handleAddOverlayFromLibrary(item, mode)}
                onReplaceOverlay={handleReplaceOverlayFromLibrary}
                onAddSequenceItem={handleAddSequenceFromLibrary}
                onAddAudioOverlay={(item) => handleAddAudioOverlayFromLibrary(item)}
                onUpdateOverlay={handleUpdateOverlay}
                onMoveOverlayLayer={(id, dir) => handleMoveOverlayLayer(id, dir)}
                onDuplicateOverlay={handleDuplicateOverlay}
                onDeleteOverlay={handleDeleteOverlay}
                onUpdateSequenceItem={handleUpdateSequenceItem}
                onMoveSequenceItem={handleMoveSequenceItem}
                onDeleteSequenceItem={handleDeleteSequenceItem}
                onUpdateAudioOverlay={handleUpdateAudioOverlay}
                onDeleteAudioOverlay={handleDeleteAudioOverlay}
                hasActiveSwappedMain={effectiveMainMedia.isSwapped}
                onMakeOverlayMain={handleSwapOverlayWithMain}
                onUseItemAsMain={handleUseLibraryItemAsMain}
                onRestoreOriginalMain={handleRestoreOriginalMain}
                onClearSelection={() => {
                  setSelectedMediaLayer(null);
                  setPendingSequenceEdge(null);
                  setReplacingOverlayId(null);
                }}
                onOpenCropLayer={(target) => {
                  if (isPlaying) togglePlay();
                  setCropEditorTarget(target);
                }}
              />
            )}

            {inspectorTab === 'pip' && (
              <PipOverlayPanel
                value={pipOverlay}
                aspectRatio={aspectRatio}
                projectMedia={media}
                mainVideoInfo={{
                  relativePath: effectiveMainMedia.relativePath,
                  originalFilename: effectiveMainMedia.originalFilename,
                  width: effectiveMainMedia.width,
                  height: effectiveMainMedia.height,
                  durationSec: effectiveMainMedia.durationSec,
                  hasAudio: effectiveMainMedia.hasAudio,
                }}
                libraryVideos={mediaLibraryItems.filter((it) => it.kind === 'video')}
                imageLibraryItems={mediaLibraryItems.filter((it) => it.kind === 'image')}
                mainBackground={mainBackground}
                uploadingBgImage={uploadingMainBgImage}
                onChangeMainBackground={(next) => {
                  pushEditorSnapshot();
                  setMainBackground(next);
                  setPreviewMode('live');
                  setCompareView('after');
                }}
                onUploadBgImage={(file) => void handleUploadMainBgImage(file)}
                uploadingBorderImage={uploadingPipBorderImage}
                onUploadBorderImage={(file) => void handleUploadPipBorderImage(file)}
                editingBorderOnStage={selectedStageComponent?.kind === 'pip_border'}
                onToggleEditBorderOnStage={() => {
                  setSelectedMediaLayer(null);
                  setPreviewMode('live');
                  setCompareView('after');
                  setSelectedStageComponent((prev) =>
                    prev?.kind === 'pip_border'
                      ? { kind: 'pip' }
                      : { kind: 'pip_border' }
                  );
                }}
                uploading={uploadingPip}
                uploadProgress={pipUploadProgress}
                clipDurationSec={clipDuration}
                currentRelTimeSec={relPlayheadSec}
                onSeekToRelTime={(relSec) => seekToAbsolute(startTime + relSec)}
                selectedTarget={
                  selectedStageComponent?.kind === 'main' ||
                  selectedStageComponent?.kind === 'main_border'
                    ? 'main'
                    : selectedStageComponent?.kind === 'pip' ||
                        selectedStageComponent?.kind === 'pip_border'
                      ? 'pip'
                      : null
                }
                editSwapState={pipCustomEditState}
                onChangeEditSwapState={(next) => {
                  if (next !== 'auto' && isPlaying) togglePlay();
                  setPipCustomEditState(next);
                }}
                onChange={(next) => {
                  setPipOverlay(next);
                  setPreviewMode('live');
                  setCompareView('after');
                }}
                onUploadFile={(file) => void handleUploadPipVideo(file)}
                onRemoveVideo={() => void handleRemovePipVideo()}
                onSelectMainVideo={handleSelectMainVideoChoice}
                onSwapMainAndPip={handleSwapMainAndPip}
                onOpenCropPip={() => {
                  if (!pipStreamUrl) return;
                  if (isPlaying) togglePlay();
                  setCropEditorTarget({ kind: 'pip' });
                }}
                onClearCropPip={() => {
                  pushEditorSnapshot();
                  setPipOverlay((prev) => ({ ...prev, crop: null }));
                  setPreviewMode('live');
                  setCompareView('after');
                }}
              />
            )}

            {inspectorTab === 'trim' && (
              <>
                {(mediaOverlays.length > 0 || hasSequenceMedia) && (
                  <div className="rounded-xl border border-white/[0.08] bg-[#141418] p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-medium text-zinc-400">
                        Timeline selecionada
                      </span>
                      <span className="truncate font-mono text-[10px] text-zinc-300">
                        {activeLayoutTarget.kind === 'overlay'
                          ? `V${activeLayoutTarget.layerNumber} (independente)`
                          : activeLayoutTarget.kind === 'sequence'
                            ? `${activeLayoutTarget.edge === 'before' ? 'Abertura' : 'Encerramento'} (independente)`
                            : 'Principal (Main)'}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedStageComponent(null);
                          setSelectedMediaLayer(null);
                          setPreferMainLayout(true);
                        }}
                        className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                          activeLayoutTarget.kind === 'main'
                            ? 'bg-white text-zinc-950'
                            : 'bg-[#09090B] text-zinc-400 hover:bg-[#1E1E24] hover:text-zinc-200'
                        }`}
                      >
                        Principal
                      </button>
                      {mediaOverlays.map((ov, ovIdx) => {
                        const isTarget =
                          activeLayoutTarget.kind === 'overlay' &&
                          activeLayoutTarget.overlay.id === ov.id;
                        return (
                          <button
                            key={`tl-sw-${ov.id}`}
                            type="button"
                            onClick={() => {
                              setPreferMainLayout(false);
                              setSelectedStageComponent(null);
                              setSelectedMediaLayer({ kind: 'overlay', id: ov.id });
                              seekToComposed(ov.startSec);
                            }}
                            title={`V${ovIdx + 1}: ${ov.originalFilename}`}
                            className={`rounded-md px-2 py-1 font-mono text-[11px] font-medium transition-colors cursor-pointer ${
                              isTarget
                                ? 'bg-white text-zinc-950'
                                : 'bg-[#09090B] text-zinc-400 hover:bg-[#1E1E24] hover:text-zinc-200'
                            }`}
                          >
                            V{ovIdx + 1}
                          </button>
                        );
                      })}
                      {composedMetrics.beforeSegments.map((seg, idx) => {
                        const isTarget =
                          activeLayoutTarget.kind === 'sequence' &&
                          activeLayoutTarget.edge === 'before' &&
                          activeLayoutTarget.item.id === seg.item.id;
                        return (
                          <button
                            key={`tl-sw-b-${seg.item.id}`}
                            type="button"
                            onClick={() => {
                              setPreferMainLayout(false);
                              setSelectedStageComponent(null);
                              setSelectedMediaLayer({
                                kind: 'sequence_before',
                                id: seg.item.id,
                              });
                              seekToComposed(seg.startSec);
                            }}
                            title={seg.item.originalFilename}
                            className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                              isTarget
                                ? 'bg-white text-zinc-950'
                                : 'bg-[#09090B] text-zinc-400 hover:bg-[#1E1E24] hover:text-zinc-200'
                            }`}
                          >
                            Início {composedMetrics.beforeSegments.length > 1 ? idx + 1 : ''}
                          </button>
                        );
                      })}
                      {composedMetrics.afterSegments.map((seg, idx) => {
                        const isTarget =
                          activeLayoutTarget.kind === 'sequence' &&
                          activeLayoutTarget.edge === 'after' &&
                          activeLayoutTarget.item.id === seg.item.id;
                        return (
                          <button
                            key={`tl-sw-a-${seg.item.id}`}
                            type="button"
                            onClick={() => {
                              setPreferMainLayout(false);
                              setSelectedStageComponent(null);
                              setSelectedMediaLayer({
                                kind: 'sequence_after',
                                id: seg.item.id,
                              });
                              seekToComposed(seg.startSec);
                            }}
                            title={seg.item.originalFilename}
                            className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                              isTarget
                                ? 'bg-white text-zinc-950'
                                : 'bg-[#09090B] text-zinc-400 hover:bg-[#1E1E24] hover:text-zinc-200'
                            }`}
                          >
                            Fim {composedMetrics.afterSegments.length > 1 ? idx + 1 : ''}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {activeLayoutTarget.kind === 'overlay' ? (() => {
                  const ov = activeLayoutTarget.overlay;
                  return (
                    <div className="space-y-4">
                      <div className="rounded-xl border border-white/[0.08] bg-[#141418] p-3.5 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[11px] font-medium text-zinc-400">
                              Layout exclusivo · V{activeLayoutTarget.layerNumber}
                            </div>
                            <div className="truncate text-xs font-semibold text-zinc-100">
                              {ov.originalFilename}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setInspectorTab('media')}
                            className="shrink-0 rounded-md border border-white/[0.08] bg-[#09090B] px-2 py-1 text-[11px] text-zinc-300 hover:bg-[#1E1E24] hover:text-white cursor-pointer"
                          >
                            Mídia
                          </button>
                        </div>

                        <div className="space-y-1.5">
                          <span className="block text-xs font-medium text-zinc-400">
                            Modo na tela
                          </span>
                          <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-[#09090B] p-1 text-xs">
                            <button
                              type="button"
                              onClick={() => {
                                pushEditorSnapshot();
                                handleUpdateOverlay(ov.id, { mode: 'overlay' });
                              }}
                              className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 font-medium transition-colors cursor-pointer ${
                                ov.mode === 'overlay'
                                  ? 'bg-white text-zinc-950'
                                  : 'text-zinc-400 hover:text-zinc-200'
                              }`}
                            >
                              <Minimize2 className="h-3.5 w-3.5" />
                              Janela
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                pushEditorSnapshot();
                                handleUpdateOverlay(ov.id, { mode: 'fullscreen' });
                              }}
                              className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 font-medium transition-colors cursor-pointer ${
                                ov.mode === 'fullscreen'
                                  ? 'bg-white text-zinc-950'
                                  : 'text-zinc-400 hover:text-zinc-200'
                              }`}
                            >
                              <Maximize2 className="h-3.5 w-3.5" />
                              Tela Cheia
                            </button>
                          </div>
                        </div>

                        <div className="space-y-2">
                          <span className="block text-xs font-medium text-zinc-400">
                            Enquadramento de V{activeLayoutTarget.layerNumber}
                          </span>
                          <div className="grid grid-cols-3 gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                pushEditorSnapshot();
                                handleUpdateOverlay(ov.id, {
                                  fitMode: 'cover',
                                  framingMode: 'center',
                                  cropOffsetX: 0.5,
                                  cropOffsetY: 0.5,
                                  crop: undefined,
                                });
                              }}
                              className={`rounded-lg border py-2 px-1.5 text-xs font-medium transition-colors cursor-pointer ${
                                ov.fitMode === 'cover' &&
                                ov.framingMode !== 'manual' &&
                                !ov.crop
                                  ? 'border-indigo-500 bg-indigo-500/15 text-indigo-300'
                                  : 'border-zinc-800 bg-[#09090B] text-zinc-400 hover:text-zinc-200'
                              }`}
                            >
                              Centralizado
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                pushEditorSnapshot();
                                handleUpdateOverlay(ov.id, {
                                  fitMode: 'cover',
                                  framingMode: 'manual',
                                  crop: undefined,
                                });
                              }}
                              className={`rounded-lg border py-2 px-1.5 text-xs font-medium transition-colors cursor-pointer ${
                                ov.fitMode === 'cover' &&
                                ov.framingMode === 'manual' &&
                                !ov.crop
                                  ? 'border-indigo-500 bg-indigo-500/15 text-indigo-300'
                                  : 'border-zinc-800 bg-[#09090B] text-zinc-400 hover:text-zinc-200'
                              }`}
                            >
                              Posição Manual
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                pushEditorSnapshot();
                                handleUpdateOverlay(ov.id, { fitMode: 'contain' });
                              }}
                              className={`rounded-lg border py-2 px-1.5 text-xs font-medium transition-colors cursor-pointer ${
                                ov.fitMode === 'contain'
                                  ? 'border-indigo-500 bg-indigo-500/15 text-indigo-300'
                                  : 'border-zinc-800 bg-[#09090B] text-zinc-400 hover:text-zinc-200'
                              }`}
                            >
                              Ajustar
                            </button>
                          </div>

                          {ov.fitMode === 'cover' &&
                            ov.framingMode === 'manual' &&
                            !ov.crop && (
                              <div className="space-y-2.5 rounded-lg border border-zinc-800 bg-[#09090B] p-3">
                                <div className="space-y-1">
                                  <div className="flex items-center justify-between text-xs text-zinc-400">
                                    <span>Deslocamento horizontal</span>
                                    <span className="font-mono text-zinc-200 tabular-nums">
                                      {Math.round((ov.cropOffsetX ?? 0.5) * 100)}%
                                    </span>
                                  </div>
                                  <input
                                    type="range"
                                    min={0}
                                    max={1}
                                    step={0.02}
                                    value={ov.cropOffsetX ?? 0.5}
                                    onChange={(e) =>
                                      handleUpdateOverlay(ov.id, {
                                        cropOffsetX: Number(e.target.value),
                                      })
                                    }
                                    className="w-full accent-indigo-500"
                                  />
                                </div>
                                <div className="space-y-1">
                                  <div className="flex items-center justify-between text-xs text-zinc-400">
                                    <span>Deslocamento vertical</span>
                                    <span className="font-mono text-zinc-200 tabular-nums">
                                      {Math.round((ov.cropOffsetY ?? 0.5) * 100)}%
                                    </span>
                                  </div>
                                  <input
                                    type="range"
                                    min={0}
                                    max={1}
                                    step={0.02}
                                    value={ov.cropOffsetY ?? 0.5}
                                    onChange={(e) =>
                                      handleUpdateOverlay(ov.id, {
                                        cropOffsetY: Number(e.target.value),
                                      })
                                    }
                                    className="w-full accent-indigo-500"
                                  />
                                </div>
                              </div>
                            )}

                          <div className="flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                if (isPlaying) togglePlay();
                                setCropEditorTarget({ kind: 'overlay', id: ov.id });
                              }}
                              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                                ov.crop
                                  ? 'border-white/30 bg-white/[0.1] text-white'
                                  : 'border-zinc-800 bg-[#09090B] text-zinc-200 hover:bg-zinc-900'
                              }`}
                            >
                              <Crop className="h-3.5 w-3.5" />
                              {ov.crop
                                ? 'Editar recorte de V' + activeLayoutTarget.layerNumber
                                : 'Recortar área (Crop)'}
                            </button>
                            {ov.crop && (
                              <button
                                type="button"
                                onClick={() => {
                                  pushEditorSnapshot();
                                  handleUpdateOverlay(ov.id, { crop: undefined });
                                }}
                                className="rounded-lg border border-zinc-800 bg-[#09090B] px-2.5 py-2 text-xs text-zinc-400 hover:text-white cursor-pointer"
                              >
                                Limpar
                              </button>
                            )}
                          </div>

                          <div className="space-y-1.5 pt-1">
                            <span className="block text-xs font-medium text-zinc-400">
                              Espelhamento de V{activeLayoutTarget.layerNumber}
                            </span>
                            <div className="grid grid-cols-2 gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  pushEditorSnapshot();
                                  handleUpdateOverlay(ov.id, { flipX: !ov.flipX });
                                }}
                                aria-pressed={Boolean(ov.flipX)}
                                className={`inline-flex items-center justify-center gap-1.5 rounded-lg border py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                                  ov.flipX
                                    ? 'border-indigo-500 bg-indigo-500/15 text-indigo-300'
                                    : 'border-zinc-800 bg-[#09090B] text-zinc-400 hover:text-zinc-200'
                                }`}
                              >
                                <FlipHorizontal2 className="h-3.5 w-3.5" />
                                Horizontal
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  pushEditorSnapshot();
                                  handleUpdateOverlay(ov.id, { flipY: !ov.flipY });
                                }}
                                aria-pressed={Boolean(ov.flipY)}
                                className={`inline-flex items-center justify-center gap-1.5 rounded-lg border py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                                  ov.flipY
                                    ? 'border-indigo-500 bg-indigo-500/15 text-indigo-300'
                                    : 'border-zinc-800 bg-[#09090B] text-zinc-400 hover:text-zinc-200'
                                }`}
                              >
                                <FlipVertical2 className="h-3.5 w-3.5" />
                                Vertical
                              </button>
                            </div>
                          </div>
                        </div>

                        {ov.mode === 'overlay' && (
                          <div className="space-y-3 border-t border-white/[0.06] pt-3">
                            <div className="space-y-1.5">
                              <span className="block text-xs font-medium text-zinc-400">
                                Proporção da janela
                              </span>
                              <div className="grid grid-cols-5 gap-1">
                                {(
                                  [
                                    { id: 'original', label: 'Orig.' },
                                    { id: '16:9', label: '16:9' },
                                    { id: '9:16', label: '9:16' },
                                    { id: '1:1', label: '1:1' },
                                    { id: '4:5', label: '4:5' },
                                  ] as const
                                ).map((opt) => (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() => {
                                      pushEditorSnapshot();
                                      handleUpdateOverlay(ov.id, {
                                        aspectRatio: opt.id,
                                      });
                                    }}
                                    className={`rounded-md py-1.5 font-mono text-[11px] font-medium transition-colors cursor-pointer ${
                                      ov.aspectRatio === opt.id
                                        ? 'bg-white text-zinc-950'
                                        : 'bg-[#09090B] text-zinc-400 hover:text-zinc-200'
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                ))}
                              </div>
                            </div>

                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-xs text-zinc-400">
                                <span>Largura</span>
                                <span className="font-mono text-zinc-200 tabular-nums">
                                  {Math.round(ov.width * 100)}%
                                </span>
                              </div>
                              <input
                                type="range"
                                min={0.14}
                                max={0.94}
                                step={0.02}
                                value={ov.width}
                                onChange={(e) =>
                                  handleUpdateOverlay(ov.id, {
                                    width: Number(e.target.value),
                                  })
                                }
                                className="w-full accent-white"
                              />
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                              <div className="space-y-1">
                                <div className="flex items-center justify-between text-xs text-zinc-400">
                                  <span>Cantos</span>
                                  <span className="font-mono text-zinc-200 tabular-nums">
                                    {ov.borderRadius}px
                                  </span>
                                </div>
                                <input
                                  type="range"
                                  min={0}
                                  max={48}
                                  step={2}
                                  value={ov.borderRadius}
                                  onChange={(e) =>
                                    handleUpdateOverlay(ov.id, {
                                      borderRadius: Number(e.target.value),
                                    })
                                  }
                                  className="w-full accent-white"
                                />
                              </div>
                              <div className="space-y-1">
                                <div className="flex items-center justify-between text-xs text-zinc-400">
                                  <span>Opacidade</span>
                                  <span className="font-mono text-zinc-200 tabular-nums">
                                    {Math.round(ov.opacity * 100)}%
                                  </span>
                                </div>
                                <input
                                  type="range"
                                  min={0.2}
                                  max={1}
                                  step={0.05}
                                  value={ov.opacity}
                                  onChange={(e) =>
                                    handleUpdateOverlay(ov.id, {
                                      opacity: Number(e.target.value),
                                    })
                                  }
                                  className="w-full accent-white"
                                />
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })() : activeLayoutTarget.kind === 'sequence' ? (() => {
                  const seqItem = activeLayoutTarget.item;
                  const seqEdge = activeLayoutTarget.edge;
                  return (
                    <div className="space-y-4">
                      <div className="rounded-xl border border-white/[0.08] bg-[#141418] p-3.5 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[11px] font-medium text-zinc-400">
                              Layout exclusivo ·{' '}
                              {seqEdge === 'before' ? 'Abertura' : 'Encerramento'}
                            </div>
                            <div className="truncate text-xs font-semibold text-zinc-100">
                              {seqItem.originalFilename}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setInspectorTab('media')}
                            className="shrink-0 rounded-md border border-white/[0.08] bg-[#09090B] px-2 py-1 text-[11px] text-zinc-300 hover:bg-[#1E1E24] hover:text-white cursor-pointer"
                          >
                            Mídia
                          </button>
                        </div>

                        <div className="space-y-2">
                          <span className="block text-xs font-medium text-zinc-400">
                            Enquadramento do segmento
                          </span>
                          <div className="grid grid-cols-3 gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                pushEditorSnapshot();
                                handleUpdateSequenceItem(seqEdge, seqItem.id, {
                                  fitMode: 'cover',
                                  framingMode: 'center',
                                  cropOffsetX: 0.5,
                                  cropOffsetY: 0.5,
                                  crop: undefined,
                                });
                              }}
                              className={`rounded-lg border py-2 px-1.5 text-xs font-medium transition-colors cursor-pointer ${
                                seqItem.fitMode === 'cover' &&
                                seqItem.framingMode !== 'manual' &&
                                !seqItem.crop
                                  ? 'border-indigo-500 bg-indigo-500/15 text-indigo-300'
                                  : 'border-zinc-800 bg-[#09090B] text-zinc-400 hover:text-zinc-200'
                              }`}
                            >
                              Centralizado
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                pushEditorSnapshot();
                                handleUpdateSequenceItem(seqEdge, seqItem.id, {
                                  fitMode: 'cover',
                                  framingMode: 'manual',
                                  crop: undefined,
                                });
                              }}
                              className={`rounded-lg border py-2 px-1.5 text-xs font-medium transition-colors cursor-pointer ${
                                seqItem.fitMode === 'cover' &&
                                seqItem.framingMode === 'manual' &&
                                !seqItem.crop
                                  ? 'border-indigo-500 bg-indigo-500/15 text-indigo-300'
                                  : 'border-zinc-800 bg-[#09090B] text-zinc-400 hover:text-zinc-200'
                              }`}
                            >
                              Posição Manual
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                pushEditorSnapshot();
                                handleUpdateSequenceItem(seqEdge, seqItem.id, {
                                  fitMode: 'contain',
                                });
                              }}
                              className={`rounded-lg border py-2 px-1.5 text-xs font-medium transition-colors cursor-pointer ${
                                seqItem.fitMode === 'contain'
                                  ? 'border-indigo-500 bg-indigo-500/15 text-indigo-300'
                                  : 'border-zinc-800 bg-[#09090B] text-zinc-400 hover:text-zinc-200'
                              }`}
                            >
                              Ajustar
                            </button>
                          </div>

                          {seqItem.fitMode === 'cover' &&
                            seqItem.framingMode === 'manual' &&
                            !seqItem.crop && (
                              <div className="space-y-2.5 rounded-lg border border-zinc-800 bg-[#09090B] p-3">
                                <div className="space-y-1">
                                  <div className="flex items-center justify-between text-xs text-zinc-400">
                                    <span>Deslocamento horizontal</span>
                                    <span className="font-mono text-zinc-200 tabular-nums">
                                      {Math.round((seqItem.cropOffsetX ?? 0.5) * 100)}%
                                    </span>
                                  </div>
                                  <input
                                    type="range"
                                    min={0}
                                    max={1}
                                    step={0.02}
                                    value={seqItem.cropOffsetX ?? 0.5}
                                    onChange={(e) =>
                                      handleUpdateSequenceItem(seqEdge, seqItem.id, {
                                        cropOffsetX: Number(e.target.value),
                                      })
                                    }
                                    className="w-full accent-indigo-500"
                                  />
                                </div>
                                <div className="space-y-1">
                                  <div className="flex items-center justify-between text-xs text-zinc-400">
                                    <span>Deslocamento vertical</span>
                                    <span className="font-mono text-zinc-200 tabular-nums">
                                      {Math.round((seqItem.cropOffsetY ?? 0.5) * 100)}%
                                    </span>
                                  </div>
                                  <input
                                    type="range"
                                    min={0}
                                    max={1}
                                    step={0.02}
                                    value={seqItem.cropOffsetY ?? 0.5}
                                    onChange={(e) =>
                                      handleUpdateSequenceItem(seqEdge, seqItem.id, {
                                        cropOffsetY: Number(e.target.value),
                                      })
                                    }
                                    className="w-full accent-indigo-500"
                                  />
                                </div>
                              </div>
                            )}

                          <div className="flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                if (isPlaying) togglePlay();
                                setCropEditorTarget({
                                  kind: 'sequence',
                                  edge: seqEdge,
                                  id: seqItem.id,
                                });
                              }}
                              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                                seqItem.crop
                                  ? 'border-white/30 bg-white/[0.1] text-white'
                                  : 'border-zinc-800 bg-[#09090B] text-zinc-200 hover:bg-zinc-900'
                              }`}
                            >
                              <Crop className="h-3.5 w-3.5" />
                              {seqItem.crop
                                ? 'Editar recorte (Crop)'
                                : 'Recortar área (Crop)'}
                            </button>
                            {seqItem.crop && (
                              <button
                                type="button"
                                onClick={() => {
                                  pushEditorSnapshot();
                                  handleUpdateSequenceItem(seqEdge, seqItem.id, {
                                    crop: undefined,
                                  });
                                }}
                                className="rounded-lg border border-zinc-800 bg-[#09090B] px-2.5 py-2 text-xs text-zinc-400 hover:text-white cursor-pointer"
                              >
                                Limpar
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })() : (
                  <>
                {(effectiveMainMedia.isSwapped || mediaOverlays.length > 0) && (
                  <div className="rounded-xl border border-zinc-800 bg-[#09090B] p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="block text-[11px] font-semibold text-zinc-200">
                          Timeline Principal (Main)
                        </span>
                        <span className="block truncate font-mono text-[10px] text-zinc-400">
                          {effectiveMainMedia.originalFilename}
                        </span>
                      </div>
                      {effectiveMainMedia.isSwapped && (
                        <button
                          type="button"
                          onClick={handleRestoreOriginalMain}
                          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-[10px] font-medium text-zinc-200 hover:bg-zinc-800 cursor-pointer"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Restaurar original
                        </button>
                      )}
                    </div>

                    {effectiveMainMedia.isSwapped && (
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const nextFit =
                              mainStageBoxLayout.fitMode === 'contain'
                                ? 'cover'
                                : 'contain';
                            handleUpdateMainTransform({ fitMode: nextFit });
                          }}
                          className={`rounded-md border px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                            mainStageBoxLayout.fitMode === 'contain'
                              ? 'border-indigo-500 bg-indigo-500/15 text-indigo-300'
                              : 'border-zinc-800 bg-[#111114] text-zinc-300 hover:text-white'
                          }`}
                        >
                          {mainStageBoxLayout.fitMode === 'contain' ? 'Ajustar (Fit)' : 'Preencher (Fill)'}
                        </button>
                        {effectiveMainMedia.kind === 'video' && (
                          <button
                            type="button"
                            onClick={() =>
                              setMainSource((prev) =>
                                prev ? { ...prev, muted: !prev.muted } : prev
                              )
                            }
                            className={`rounded-md border px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                              effectiveMainMedia.muted
                                ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                                : 'border-zinc-800 bg-[#111114] text-zinc-300 hover:text-white'
                            }`}
                          >
                            {effectiveMainMedia.muted ? 'Áudio mutado' : 'Com áudio'}
                          </button>
                        )}
                      </div>
                    )}

                    {mediaOverlays.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleSwapOverlayWithMain(mediaOverlays[0].id)}
                        className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800 transition-colors cursor-pointer"
                      >
                        <ArrowLeftRight className="h-3.5 w-3.5" />
                        Trocar com V1 ({mediaOverlays[0].originalFilename})
                      </button>
                    )}
                  </div>
                )}

                {/* Main-Only Resize Controls */}
                <div
                  id="main-resize-card"
                  className="rounded-xl border border-white/[0.08] bg-[#141418] p-3.5 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Maximize2 className="h-3.5 w-3.5 text-zinc-300 shrink-0" />
                      <span className="text-xs font-semibold text-zinc-100 truncate">
                        Redimensionar vídeo principal
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {activeMainTimeSegment ? (
                        <span className="rounded border border-indigo-500/40 bg-indigo-500/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-indigo-200">
                          Trecho {activeMainTimeSegment.startSec.toFixed(1)}s–
                          {activeMainTimeSegment.endSec.toFixed(1)}s
                        </span>
                      ) : hasMainTimeSegments ? (
                        <span className="rounded bg-[#09090B] px-1.5 py-0.5 font-mono text-[9px] text-zinc-400">
                          Padrão
                        </span>
                      ) : null}
                      <span className="rounded bg-[#09090B] px-1.5 py-0.5 font-mono text-[10px] text-zinc-200 tabular-nums">
                        {Math.round(mainStageBoxLayout.widthNorm * 100)}×
                        {Math.round(mainStageBoxLayout.heightNorm * 100)}%
                      </span>
                    </div>
                  </div>

                  {/* Quick Webcam Size & Position Presets */}
                  <div className="grid grid-cols-4 gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        pushEditorSnapshot();
                        handleUpdateMainTransform({
                          scale: 1,
                          width: undefined,
                          height: undefined,
                          x: 0,
                          y: 0,
                          fitMode: 'cover',
                        });
                      }}
                      className={`rounded-md border py-1 text-[10px] font-medium transition-colors cursor-pointer ${
                        mainStageBoxLayout.widthNorm >= 0.99 &&
                        mainStageBoxLayout.heightNorm >= 0.99
                          ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                          : 'border-zinc-800 bg-[#09090B] text-zinc-300 hover:text-white'
                      }`}
                    >
                      Tela Cheia
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        pushEditorSnapshot();
                        handleUpdateMainTransform({
                          scale: 0.48,
                          width: 0.46,
                          height: 0.42,
                          x: 0.02,
                          y: 0.28,
                          fitMode: 'cover',
                        });
                      }}
                      className="rounded-md border border-zinc-800 bg-[#09090B] py-1 text-[10px] font-medium text-zinc-300 hover:border-indigo-500/60 hover:text-white transition-colors cursor-pointer"
                    >
                      Esq. Menor
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        pushEditorSnapshot();
                        handleUpdateMainTransform({
                          scale: 0.48,
                          width: 0.46,
                          height: 0.42,
                          x: 0.52,
                          y: 0.28,
                          fitMode: 'cover',
                        });
                      }}
                      className="rounded-md border border-zinc-800 bg-[#09090B] py-1 text-[10px] font-medium text-zinc-300 hover:border-indigo-500/60 hover:text-white transition-colors cursor-pointer"
                    >
                      Dir. Menor
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        pushEditorSnapshot();
                        const canvasRatio = getCanvasAspectNumeric(aspectRatio);
                        const curW = Math.min(0.85, Math.max(0.2, mainStageBoxLayout.widthNorm));
                        const sqH = Number(
                          Math.max(0.15, Math.min(1, curW * canvasRatio)).toFixed(3)
                        );
                        const sqW =
                          curW * canvasRatio > 1
                            ? Number(Math.max(0.15, 1 / canvasRatio).toFixed(3))
                            : Number(curW.toFixed(3));
                        const clampedX = Math.min(mainStageBoxLayout.clampedX, Math.max(0, 1 - sqW));
                        const clampedY = Math.min(mainStageBoxLayout.clampedY, Math.max(0, 1 - sqH));
                        handleUpdateMainTransform({
                          scale: Number(Math.max(sqW, sqH).toFixed(3)),
                          width: sqW,
                          height: sqH,
                          x: Number(clampedX.toFixed(3)),
                          y: Number(clampedY.toFixed(3)),
                          fitMode: 'cover',
                        });
                      }}
                      className="rounded-md border border-zinc-800 bg-[#09090B] py-1 text-[10px] font-medium text-zinc-300 hover:border-indigo-500/60 hover:text-white transition-colors cursor-pointer"
                    >
                      1:1 Quad.
                    </button>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-zinc-400">
                      <span>Tamanho proporcional (Escala)</span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedStageComponent({ kind: 'main' });
                          setSelectedMediaLayer(null);
                          setPreferMainLayout(true);
                          setPreviewMode('live');
                        }}
                        className="text-[11px] text-indigo-300 hover:text-indigo-200 cursor-pointer"
                      >
                        Selecionar no vídeo
                      </button>
                    </div>
                    <input
                      type="range"
                      min={15}
                      max={100}
                      step={1}
                      value={Math.round(mainStageBoxLayout.scale * 100)}
                      onChange={(e) => {
                        const nextScale = Number(e.target.value) / 100;
                        const nextBox = computeMainStageBoxLayout({
                          transform: {
                            scale: nextScale,
                            fitMode: mainStageBoxLayout.fitMode,
                            borderRadius: mainStageBoxLayout.borderRadius,
                            flipX: mainStageBoxLayout.flipX,
                            flipY: mainStageBoxLayout.flipY,
                          },
                          aspectRatio,
                          mediaWidth: effectiveMainMedia.width,
                          mediaHeight: effectiveMainMedia.height,
                          manualCrop: effectiveMainCrop,
                          framingMode,
                          fallbackFitMode: effectiveMainMedia.fitMode,
                        });
                        handleUpdateMainTransform({
                          scale: nextScale,
                          width: undefined,
                          height: undefined,
                          x: Number(
                            Math.min(nextBox.maxX, mainStageBoxLayout.clampedX).toFixed(3)
                          ),
                          y: Number(
                            Math.min(nextBox.maxY, mainStageBoxLayout.clampedY).toFixed(3)
                          ),
                        });
                      }}
                      className="w-full accent-white cursor-pointer"
                    />
                  </div>

                  {mainStageBoxLayout.fitMode === 'cover' && (
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block space-y-1 text-[10px] text-zinc-400">
                        <span className="flex justify-between">
                          <span>Largura</span>
                          <span className="font-mono text-zinc-200 tabular-nums">
                            {Math.round(mainStageBoxLayout.widthNorm * 100)}%
                          </span>
                        </span>
                        <input
                          type="range"
                          min={15}
                          max={100}
                          step={1}
                          value={Math.round(mainStageBoxLayout.widthNorm * 100)}
                          onChange={(e) => {
                            const nextW = Number(e.target.value) / 100;
                            const curH = mainStageBoxLayout.heightNorm;
                            handleUpdateMainTransform({
                              scale: Number(Math.max(nextW, curH).toFixed(3)),
                              width: Number(nextW.toFixed(3)),
                              height: Number(curH.toFixed(3)),
                              x: Number(
                                Math.min(Math.max(0, 1 - nextW), mainStageBoxLayout.clampedX).toFixed(3)
                              ),
                            });
                          }}
                          className="w-full accent-white cursor-pointer"
                        />
                      </label>
                      <label className="block space-y-1 text-[10px] text-zinc-400">
                        <span className="flex justify-between">
                          <span>Altura</span>
                          <span className="font-mono text-zinc-200 tabular-nums">
                            {Math.round(mainStageBoxLayout.heightNorm * 100)}%
                          </span>
                        </span>
                        <input
                          type="range"
                          min={15}
                          max={100}
                          step={1}
                          value={Math.round(mainStageBoxLayout.heightNorm * 100)}
                          onChange={(e) => {
                            const nextH = Number(e.target.value) / 100;
                            const curW = mainStageBoxLayout.widthNorm;
                            handleUpdateMainTransform({
                              scale: Number(Math.max(curW, nextH).toFixed(3)),
                              width: Number(curW.toFixed(3)),
                              height: Number(nextH.toFixed(3)),
                              y: Number(
                                Math.min(Math.max(0, 1 - nextH), mainStageBoxLayout.clampedY).toFixed(3)
                              ),
                            });
                          }}
                          className="w-full accent-white cursor-pointer"
                        />
                      </label>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        pushEditorSnapshot();
                        const nextBox = computeMainStageBoxLayout({
                          transform: {
                            scale: mainStageBoxLayout.scale,
                            fitMode: 'cover',
                            borderRadius: mainStageBoxLayout.borderRadius,
                            flipX: mainStageBoxLayout.flipX,
                            flipY: mainStageBoxLayout.flipY,
                          },
                          aspectRatio,
                          mediaWidth: effectiveMainMedia.width,
                          mediaHeight: effectiveMainMedia.height,
                          manualCrop: effectiveMainCrop,
                          framingMode,
                          fallbackFitMode: 'cover',
                        });
                        handleUpdateMainTransform({
                          fitMode: 'cover',
                          x: Number((nextBox.maxX / 2).toFixed(3)),
                          y: Number((nextBox.maxY / 2).toFixed(3)),
                        });
                      }}
                      className={`rounded-lg border py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                        mainStageBoxLayout.fitMode === 'cover'
                          ? 'border-indigo-500 bg-indigo-500/15 text-indigo-300'
                          : 'border-zinc-800 bg-[#09090B] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Preencher (Fill)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        pushEditorSnapshot();
                        const nextBox = computeMainStageBoxLayout({
                          transform: {
                            scale: mainStageBoxLayout.scale,
                            fitMode: 'contain',
                            borderRadius: mainStageBoxLayout.borderRadius,
                            flipX: mainStageBoxLayout.flipX,
                            flipY: mainStageBoxLayout.flipY,
                          },
                          aspectRatio,
                          mediaWidth: effectiveMainMedia.width,
                          mediaHeight: effectiveMainMedia.height,
                          manualCrop: effectiveMainCrop,
                          framingMode,
                          fallbackFitMode: 'contain',
                        });
                        handleUpdateMainTransform({
                          fitMode: 'contain',
                          x: Number((nextBox.maxX / 2).toFixed(3)),
                          y: Number((nextBox.maxY / 2).toFixed(3)),
                        });
                      }}
                      className={`rounded-lg border py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                        mainStageBoxLayout.fitMode === 'contain'
                          ? 'border-indigo-500 bg-indigo-500/15 text-indigo-300'
                          : 'border-zinc-800 bg-[#09090B] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Ajustar (Fit)
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-zinc-400">
                      <span>Espelhamento</span>
                      {(mainStageBoxLayout.flipX || mainStageBoxLayout.flipY) && (
                        <span className="font-mono text-[10px] text-indigo-300">
                          {[
                            mainStageBoxLayout.flipX ? 'H' : '',
                            mainStageBoxLayout.flipY ? 'V' : '',
                          ]
                            .filter(Boolean)
                            .join(' + ')}
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          pushEditorSnapshot();
                          handleUpdateMainTransform({
                            flipX: !mainStageBoxLayout.flipX,
                          });
                        }}
                        aria-pressed={mainStageBoxLayout.flipX}
                        className={`inline-flex items-center justify-center gap-1.5 rounded-lg border py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                          mainStageBoxLayout.flipX
                            ? 'border-indigo-500 bg-indigo-500/15 text-indigo-300'
                            : 'border-zinc-800 bg-[#09090B] text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <FlipHorizontal2 className="h-3.5 w-3.5" />
                        Horizontal
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          pushEditorSnapshot();
                          handleUpdateMainTransform({
                            flipY: !mainStageBoxLayout.flipY,
                          });
                        }}
                        aria-pressed={mainStageBoxLayout.flipY}
                        className={`inline-flex items-center justify-center gap-1.5 rounded-lg border py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                          mainStageBoxLayout.flipY
                            ? 'border-indigo-500 bg-indigo-500/15 text-indigo-300'
                            : 'border-zinc-800 bg-[#09090B] text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <FlipVertical2 className="h-3.5 w-3.5" />
                        Vertical
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-zinc-400">
                      <span>Cantos arredondados</span>
                      <span className="font-mono text-zinc-200 tabular-nums">
                        {mainStageBoxLayout.borderRadius}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={48}
                      step={2}
                      value={mainStageBoxLayout.borderRadius}
                      onChange={(e) =>
                        handleUpdateMainTransform({
                          borderRadius: Number(e.target.value),
                        })
                      }
                      className="w-full accent-white cursor-pointer"
                    />
                  </div>

                  {(() => {
                    const showMainPngPanel =
                      mainBorderMode === 'png' || Boolean(mainTransform?.borderImageRelativePath);
                    const mainBorderColor = normalizePipHexColor(
                      mainStageBoxLayout.borderColor,
                      '#FFFFFF'
                    );
                    return (
                      <div className="space-y-2 rounded-lg border border-zinc-800/80 bg-[#09090B] p-2.5">
                        <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
                          <span>Borda do vídeo</span>
                          <div className="grid grid-cols-2 gap-1 rounded-md bg-[#141418] p-0.5 text-[10px]">
                            <button
                              type="button"
                              onClick={() => {
                                setMainBorderMode('color');
                                if (mainTransform?.borderImageRelativePath) {
                                  pushEditorSnapshot();
                                  handleUpdateMainTransform({
                                    borderImageRelativePath: '',
                                    borderImageFilename: '',
                                    borderImageTransform: undefined,
                                  });
                                }
                              }}
                              className={`rounded px-2 py-0.5 font-medium transition-colors cursor-pointer ${
                                !showMainPngPanel
                                  ? 'bg-white text-zinc-950'
                                  : 'text-zinc-400 hover:text-zinc-200'
                              }`}
                            >
                              Cor (Hex)
                            </button>
                            <button
                              type="button"
                              onClick={() => setMainBorderMode('png')}
                              className={`rounded px-2 py-0.5 font-medium transition-colors cursor-pointer ${
                                showMainPngPanel
                                  ? 'bg-white text-zinc-950'
                                  : 'text-zinc-400 hover:text-zinc-200'
                              }`}
                            >
                              Moldura PNG
                            </button>
                          </div>
                        </div>

                        {showMainPngPanel ? (
                          <div className="space-y-2">
                            <input
                              ref={mainBorderFileInputRef}
                              type="file"
                              accept="image/png,image/webp,image/gif,image/*"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) void handleUploadMainBorderImage(file);
                                e.target.value = '';
                              }}
                            />

                            {mainTransform?.borderImageRelativePath && (
                              <div className="flex items-center gap-2 rounded-md border border-white/15 bg-[#141418] p-1.5">
                                <div className="h-8 w-8 shrink-0 overflow-hidden rounded border border-zinc-800 bg-zinc-900">
                                  {mainBorderImageUrl ? (
                                    <img
                                      src={mainBorderImageUrl}
                                      alt={mainTransform.borderImageFilename || 'Moldura PNG'}
                                      referrerPolicy="no-referrer"
                                      className="h-full w-full object-contain"
                                    />
                                  ) : (
                                    <ImageIcon className="m-auto h-4 w-4 text-zinc-500" />
                                  )}
                                </div>
                                <span className="min-w-0 flex-1 truncate text-[11px] text-zinc-200">
                                  {mainTransform.borderImageFilename || 'Moldura PNG'}
                                </span>
                                <button
                                  type="button"
                                  title="Remover moldura PNG"
                                  onClick={() => {
                                    pushEditorSnapshot();
                                    handleUpdateMainTransform({
                                      borderImageRelativePath: '',
                                      borderImageFilename: '',
                                      borderImageTransform: undefined,
                                    });
                                    setMainBorderMode('color');
                                  }}
                                  className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-red-300 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            )}

                            <button
                              type="button"
                              disabled={uploadingMainBorderImage}
                              onClick={() => mainBorderFileInputRef.current?.click()}
                              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-zinc-700 bg-[#141418] px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 hover:border-zinc-500 hover:text-white transition-colors cursor-pointer disabled:opacity-60"
                            >
                              {uploadingMainBorderImage ? (
                                <>
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  <span>Enviando PNG...</span>
                                </>
                              ) : (
                                <>
                                  <Upload className="h-3.5 w-3.5" />
                                  <span>
                                    {mainTransform?.borderImageRelativePath
                                      ? 'Trocar PNG de borda'
                                      : 'Enviar PNG de borda'}
                                  </span>
                                </>
                              )}
                            </button>

                            {mediaLibraryItems.filter((it) => it.kind === 'image').length > 0 && (
                              <div className="grid grid-cols-4 gap-1.5 max-h-28 overflow-y-auto pr-0.5">
                                {mediaLibraryItems
                                  .filter((it) => it.kind === 'image')
                                  .map((imgItem) => {
                                    const thumbUrl = getMediaLibraryAssetUrl(
                                      imgItem.thumbnailRelativePath || imgItem.relativePath,
                                      media?.id
                                    );
                                    const isActiveImg =
                                      mainTransform?.borderImageRelativePath ===
                                      imgItem.relativePath;
                                    return (
                                      <button
                                        key={imgItem.id}
                                        type="button"
                                        title={imgItem.originalFilename}
                                        onClick={() => {
                                          pushEditorSnapshot();
                                          handleUpdateMainTransform({
                                            borderImageRelativePath: imgItem.relativePath,
                                            borderImageFilename: imgItem.originalFilename,
                                          });
                                        }}
                                        className={`relative aspect-square overflow-hidden rounded-md border bg-[#141418] cursor-pointer ${
                                          isActiveImg
                                            ? 'border-white ring-1 ring-white'
                                            : 'border-zinc-800 hover:border-zinc-600'
                                        }`}
                                      >
                                        {thumbUrl ? (
                                          <img
                                            src={thumbUrl}
                                            alt={imgItem.originalFilename}
                                            referrerPolicy="no-referrer"
                                            className="h-full w-full object-contain"
                                          />
                                        ) : (
                                          <ImageIcon className="m-auto h-4 w-4 text-zinc-500" />
                                        )}
                                      </button>
                                    );
                                  })}
                              </div>
                            )}

                            {mainTransform?.borderImageRelativePath && (
                              <BorderTransformControls
                                value={mainTransform.borderImageTransform}
                                accent="white"
                                editingOnStage={selectedStageComponent?.kind === 'main_border'}
                                onToggleStageEdit={() => {
                                  setSelectedMediaLayer(null);
                                  setPreferMainLayout(true);
                                  setSelectedStageComponent((prev) =>
                                    prev?.kind === 'main_border'
                                      ? { kind: 'main' }
                                      : { kind: 'main_border' }
                                  );
                                }}
                                onChange={(nextTx) =>
                                  handleUpdateMainTransform({ borderImageTransform: nextTx })
                                }
                              />
                            )}
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <div className="flex items-center justify-between text-[11px] text-zinc-400">
                              <span>Espessura</span>
                              <span className="font-mono text-zinc-200 tabular-nums">
                                {mainStageBoxLayout.borderWidth}px
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={24}
                              step={1}
                              value={mainStageBoxLayout.borderWidth}
                              onChange={(e) =>
                                handleUpdateMainTransform({
                                  borderWidth: Number(e.target.value),
                                })
                              }
                              className="w-full accent-white cursor-pointer"
                            />
                            <div className="flex items-center gap-2">
                              <input
                                type="color"
                                aria-label="Escolher cor hexadecimal da borda do vídeo principal"
                                value={mainBorderColor}
                                onChange={(e) => {
                                  const nextHex = e.target.value.toUpperCase();
                                  setMainBorderColorInput(nextHex);
                                  handleUpdateMainTransform({
                                    borderColor: nextHex,
                                    borderWidth:
                                      mainStageBoxLayout.borderWidth === 0
                                        ? 4
                                        : mainStageBoxLayout.borderWidth,
                                  });
                                }}
                                className="h-7 w-9 shrink-0 cursor-pointer rounded border border-zinc-700 bg-[#141418] p-0.5"
                              />
                              <input
                                type="text"
                                aria-label="Código hexadecimal da borda do vídeo principal"
                                placeholder="#FFFFFF"
                                maxLength={7}
                                value={mainBorderColorInput}
                                onChange={(e) => {
                                  const raw = e.target.value.toUpperCase();
                                  setMainBorderColorInput(raw);
                                  const fullHex = parsePipHexColor(raw, false);
                                  if (fullHex) {
                                    handleUpdateMainTransform({
                                      borderColor: fullHex,
                                      borderWidth:
                                        mainStageBoxLayout.borderWidth === 0
                                          ? 4
                                          : mainStageBoxLayout.borderWidth,
                                    });
                                  }
                                }}
                                onBlur={() => {
                                  const resolved = parsePipHexColor(mainBorderColorInput, true);
                                  if (resolved) {
                                    setMainBorderColorInput(resolved);
                                    if (resolved !== mainBorderColor) {
                                      handleUpdateMainTransform({
                                        borderColor: resolved,
                                        borderWidth:
                                          mainStageBoxLayout.borderWidth === 0
                                            ? 4
                                            : mainStageBoxLayout.borderWidth,
                                      });
                                    }
                                  } else {
                                    setMainBorderColorInput(mainBorderColor);
                                  }
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.currentTarget.blur();
                                  }
                                }}
                                className="w-24 rounded-md border border-zinc-800 bg-[#141418] px-2 py-1 font-mono text-[11px] text-zinc-100 uppercase focus:border-white focus:outline-none"
                              />
                              <div className="flex flex-1 items-center justify-end gap-1">
                                {[
                                  '#FFFFFF',
                                  '#09090B',
                                  '#6366F1',
                                  '#10B981',
                                  '#F59E0B',
                                ].map((swatch) => (
                                  <button
                                    key={swatch}
                                    type="button"
                                    title={swatch}
                                    aria-label={`Cor da borda ${swatch}`}
                                    onClick={() => {
                                      pushEditorSnapshot();
                                      setMainBorderColorInput(swatch);
                                      handleUpdateMainTransform({
                                        borderColor: swatch,
                                        borderWidth:
                                          mainStageBoxLayout.borderWidth === 0
                                            ? 4
                                            : mainStageBoxLayout.borderWidth,
                                      });
                                    }}
                                    style={{ backgroundColor: swatch }}
                                    className={`h-4 w-4 rounded-full border transition-transform cursor-pointer ${
                                      mainBorderColor === swatch
                                        ? 'scale-110 border-white ring-1 ring-white'
                                        : 'border-zinc-600'
                                    }`}
                                  />
                                ))}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* Time-Based Main Video Size Segments (Scenes) */}
                  {(() => {
                    const segs = mainTransform?.timeSegments ?? [];
                    const effDur = Math.max(1, clipDuration);
                    const playheadClamped = Math.max(0, Math.min(effDur, mainRelPlayheadSec));

                    const updateTimeSegments = (nextRawSegs: typeof segs) => {
                      const nextSegs = sanitizeMainTimeSegments(nextRawSegs, effDur);
                      pushEditorSnapshot();
                      const sanitized = sanitizeClientMainTransform({
                        scale: mainTransform?.scale ?? 1,
                        ...(mainTransform?.width !== undefined
                          ? { width: mainTransform.width }
                          : {}),
                        ...(mainTransform?.height !== undefined
                          ? { height: mainTransform.height }
                          : {}),
                        x: mainTransform?.x ?? 0,
                        y: mainTransform?.y ?? 0,
                        fitMode: mainTransform?.fitMode ?? 'cover',
                        borderRadius: mainTransform?.borderRadius ?? 0,
                        borderWidth: mainStageBoxLayout.borderWidth,
                        borderColor: mainStageBoxLayout.borderColor,
                        flipX: mainStageBoxLayout.flipX,
                        flipY: mainStageBoxLayout.flipY,
                        borderImageRelativePath: mainStageBoxLayout.borderImageRelativePath,
                        borderImageFilename: mainStageBoxLayout.borderImageFilename,
                        borderImageTransform: mainStageBoxLayout.borderImageTransform,
                        timeSegments: nextSegs,
                      });
                      setMainTransform(sanitized);
                      setPreviewMode('live');
                      setCompareView('after');
                    };

                    const addMainSegmentFromPlayhead = () => {
                      const start =
                        playheadClamped < effDur - 0.3
                          ? Number(playheadClamped.toFixed(1))
                          : Number(Math.max(0, effDur - 2).toFixed(1));
                      const end = Number(effDur.toFixed(1));
                      const newSeg = {
                        id: `mts-${Date.now()}-${segs.length + 1}`,
                        startSec: start,
                        endSec: Math.max(Number((start + 0.5).toFixed(1)), end),
                        scale: 0.48,
                        width: 0.46,
                        height: 0.42,
                        x: 0.02,
                        y: 0.28,
                        fitMode: 'cover' as const,
                        borderRadius: mainStageBoxLayout.borderRadius,
                      };
                      updateTimeSegments([...segs, newSeg]);
                      seekToAbsolute(startTime + start);
                    };

                    const syncFromPipWindows = () => {
                      const pipWins = pipOverlay.visibilityWindows ?? [];
                      if (!pipWins.length) return;
                      const synced = pipWins.map((win, idx) => ({
                        id: `mts-pip-${win.id || idx + 1}`,
                        startSec: win.startSec,
                        endSec: win.endSec,
                        scale: 0.48,
                        width: 0.46,
                        height: 0.42,
                        x: 0.02,
                        y: 0.28,
                        fitMode: 'cover' as const,
                        borderRadius: mainStageBoxLayout.borderRadius,
                      }));
                      updateTimeSegments(synced);
                      if (synced[0]) {
                        seekToAbsolute(startTime + synced[0].startSec);
                      }
                      flashShortcutToast(
                        'Webcam reduzida à esquerda sincronizada com os trechos do PiP'
                      );
                    };

                    return (
                      <div className="rounded-lg border border-white/[0.07] bg-[#09090B] p-2.5 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-100">
                              <Clock className="h-3 w-3 text-indigo-400" />
                              <span>Tamanho por Tempo (Cenas)</span>
                            </div>
                            <p className="text-[10px] leading-snug text-zinc-400">
                              Mude o tamanho da webcam só em trechos específicos (ex.: tela cheia ao falar e menor à esquerda durante o PiP).
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 rounded-md border border-white/[0.06] bg-[#121216] px-2 py-1.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-mono text-[10px] text-zinc-300 tabular-nums">
                              {playheadClamped.toFixed(1)}s
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[9px] font-semibold truncate ${
                                activeMainTimeSegment
                                  ? 'bg-indigo-500/20 text-indigo-200'
                                  : 'bg-zinc-800 text-zinc-300'
                              }`}
                            >
                              {activeMainTimeSegment ? 'Editando Trecho' : 'Padrão'}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={addMainSegmentFromPlayhead}
                            className="inline-flex items-center gap-1 rounded border border-indigo-500/40 bg-indigo-500/15 px-2 py-0.5 text-[10px] font-medium text-indigo-200 hover:bg-indigo-500/25 transition-colors cursor-pointer shrink-0"
                          >
                            <Plus className="h-2.5 w-2.5" />
                            <span>+ Trecho da agulha</span>
                          </button>
                        </div>

                        {pipOverlay.enabled &&
                          (pipOverlay.visibilityWindows?.length ?? 0) > 0 && (
                            <button
                              type="button"
                              onClick={syncFromPipWindows}
                              className="w-full rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2 py-1.5 text-[10px] font-medium text-emerald-200 hover:bg-emerald-500/20 transition-colors cursor-pointer"
                            >
                              Sincronizar trechos com &quot;Quando mostrar o PiP&quot;
                            </button>
                          )}

                        {segs.length > 0 && (
                          <div className="space-y-2">
                            {segs.map((seg, idx) => {
                              const isActiveHere = activeMainTimeSegment?.id === seg.id;
                              const segW = Math.round((seg.width ?? seg.scale) * 100);
                              const segH = Math.round((seg.height ?? seg.scale) * 100);
                              return (
                                <div
                                  key={seg.id || `mts-${idx}`}
                                  className={`rounded-md border p-2 space-y-2 ${
                                    isActiveHere
                                      ? 'border-indigo-500/60 bg-indigo-950/20'
                                      : 'border-zinc-800 bg-[#121216]'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-1.5">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                      <span className="text-[10px] font-semibold text-zinc-200">
                                        Trecho #{idx + 1}
                                      </span>
                                      <span className="rounded bg-[#09090B] px-1 py-0.5 font-mono text-[9px] text-zinc-400">
                                        {segW}×{segH}%
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          seekToAbsolute(
                                            startTime +
                                              Math.min(
                                                effDur,
                                                (seg.startSec + seg.endSec) / 2
                                              )
                                          )
                                        }
                                        title="Ir para este trecho para editar na prévia"
                                        className="rounded border border-zinc-700 bg-[#09090B] px-1.5 py-0.5 text-[9px] font-medium text-zinc-200 hover:border-indigo-500/60 cursor-pointer"
                                      >
                                        Ir ({seg.startSec.toFixed(1)}s)
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateTimeSegments(
                                            segs.filter((_, sIdx) => sIdx !== idx)
                                          )
                                        }
                                        title="Remover trecho"
                                        className="rounded p-1 text-zinc-500 hover:bg-red-950/40 hover:text-red-300 cursor-pointer"
                                      >
                                        <Trash2 className="h-3 w-3" />
                                      </button>
                                    </div>
                                  </div>

                                  <div className="grid grid-cols-2 gap-1.5">
                                    <div className="space-y-0.5">
                                      <div className="flex items-center justify-between">
                                        <span className="text-[9px] text-zinc-400">Início (s)</span>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            updateTimeSegments(
                                              segs.map((item, sIdx) =>
                                                sIdx === idx
                                                  ? {
                                                      ...item,
                                                      startSec: Math.min(
                                                        playheadClamped,
                                                        Math.max(0, item.endSec - 0.1)
                                                      ),
                                                    }
                                                  : item
                                              )
                                            )
                                          }
                                          className="text-[9px] text-indigo-300 hover:text-indigo-200 cursor-pointer"
                                        >
                                          Agulha
                                        </button>
                                      </div>
                                      <input
                                        type="number"
                                        min={0}
                                        max={Math.max(0.1, effDur - 0.1)}
                                        step={0.1}
                                        value={Number(seg.startSec.toFixed(2))}
                                        onChange={(e) => {
                                          const v = parseFloat(e.target.value);
                                          if (!Number.isFinite(v)) return;
                                          updateTimeSegments(
                                            segs.map((item, sIdx) =>
                                              sIdx === idx
                                                ? {
                                                    ...item,
                                                    startSec: Math.min(
                                                      Math.max(0, v),
                                                      Math.max(0, item.endSec - 0.1)
                                                    ),
                                                  }
                                                : item
                                            )
                                          );
                                        }}
                                        className="w-full rounded border border-zinc-700 bg-[#09090B] px-1.5 py-0.5 font-mono text-[10px] text-zinc-100 focus:border-indigo-500 focus:outline-none"
                                      />
                                    </div>
                                    <div className="space-y-0.5">
                                      <div className="flex items-center justify-between">
                                        <span className="text-[9px] text-zinc-400">Fim (s)</span>
                                        <div className="flex items-center gap-1">
                                          <button
                                            type="button"
                                            onClick={() =>
                                              updateTimeSegments(
                                                segs.map((item, sIdx) =>
                                                  sIdx === idx
                                                    ? {
                                                        ...item,
                                                        endSec: Math.max(
                                                          playheadClamped,
                                                          item.startSec + 0.1
                                                        ),
                                                      }
                                                    : item
                                                )
                                              )
                                            }
                                            className="text-[9px] text-indigo-300 hover:text-indigo-200 cursor-pointer"
                                          >
                                            Agulha
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              updateTimeSegments(
                                                segs.map((item, sIdx) =>
                                                  sIdx === idx
                                                    ? { ...item, endSec: effDur }
                                                    : item
                                                )
                                              )
                                            }
                                            className="text-[9px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
                                          >
                                            Fim
                                          </button>
                                        </div>
                                      </div>
                                      <input
                                        type="number"
                                        min={0.1}
                                        max={effDur}
                                        step={0.1}
                                        value={Number(seg.endSec.toFixed(2))}
                                        onChange={(e) => {
                                          const v = parseFloat(e.target.value);
                                          if (!Number.isFinite(v)) return;
                                          updateTimeSegments(
                                            segs.map((item, sIdx) =>
                                              sIdx === idx
                                                ? {
                                                    ...item,
                                                    endSec: Math.max(
                                                      Math.min(effDur, v),
                                                      item.startSec + 0.1
                                                    ),
                                                  }
                                                : item
                                            )
                                          );
                                        }}
                                        className="w-full rounded border border-zinc-700 bg-[#09090B] px-1.5 py-0.5 font-mono text-[10px] text-zinc-100 focus:border-indigo-500 focus:outline-none"
                                      />
                                    </div>
                                  </div>

                                  <div className="grid grid-cols-3 gap-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        updateTimeSegments(
                                          segs.map((item, sIdx) =>
                                            sIdx === idx
                                              ? {
                                                  ...item,
                                                  scale: 0.48,
                                                  width: 0.46,
                                                  height: 0.42,
                                                  x: 0.02,
                                                  y: 0.28,
                                                  fitMode: 'cover',
                                                }
                                              : item
                                          )
                                        );
                                        seekToAbsolute(startTime + seg.startSec);
                                      }}
                                      className="rounded border border-zinc-800 bg-[#09090B] py-0.5 text-[9px] font-medium text-zinc-300 hover:border-indigo-500/60 hover:text-white cursor-pointer"
                                    >
                                      Esq. Menor
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const cRatio = getCanvasAspectNumeric(aspectRatio);
                                        const sqW = 0.46;
                                        const sqH = Number(
                                          Math.max(0.15, Math.min(1, sqW * cRatio)).toFixed(3)
                                        );
                                        updateTimeSegments(
                                          segs.map((item, sIdx) =>
                                            sIdx === idx
                                              ? {
                                                  ...item,
                                                  scale: Number(Math.max(sqW, sqH).toFixed(3)),
                                                  width: sqW,
                                                  height: sqH,
                                                  x: 0.02,
                                                  y: Number(Math.max(0, (1 - sqH) / 2).toFixed(3)),
                                                  fitMode: 'cover',
                                                }
                                              : item
                                          )
                                        );
                                        seekToAbsolute(startTime + seg.startSec);
                                      }}
                                      className="rounded border border-zinc-800 bg-[#09090B] py-0.5 text-[9px] font-medium text-zinc-300 hover:border-indigo-500/60 hover:text-white cursor-pointer"
                                    >
                                      1:1 Esq.
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        updateTimeSegments(
                                          segs.map((item, sIdx) =>
                                            sIdx === idx
                                              ? {
                                                  ...item,
                                                  scale: 1,
                                                  width: undefined,
                                                  height: undefined,
                                                  x: 0,
                                                  y: 0,
                                                  fitMode: 'cover',
                                                }
                                              : item
                                          )
                                        );
                                        seekToAbsolute(startTime + seg.startSec);
                                      }}
                                      className="rounded border border-zinc-800 bg-[#09090B] py-0.5 text-[9px] font-medium text-zinc-300 hover:border-indigo-500/60 hover:text-white cursor-pointer"
                                    >
                                      Tela Cheia
                                    </button>
                                  </div>

                                  <div className="flex items-center gap-1 pt-0.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (isPlaying) togglePlay();
                                        const relCur = Math.max(
                                          0,
                                          currentTime - startTime
                                        );
                                        if (
                                          relCur < seg.startSec ||
                                          relCur > seg.endSec
                                        ) {
                                          seekToAbsolute(
                                            startTime +
                                              Math.min(
                                                effDur,
                                                Math.max(
                                                  0,
                                                  (seg.startSec + seg.endSec) / 2
                                                )
                                              )
                                          );
                                        }
                                        setCropEditorTarget({
                                          kind: 'main_segment',
                                          id: seg.id,
                                        });
                                      }}
                                      title="Recortar apenas a webcam neste trecho (não afeta o resto do vídeo)"
                                      className={`flex flex-1 items-center justify-center gap-1 rounded border py-1 px-1.5 text-[10px] font-medium transition-colors cursor-pointer ${
                                        seg.crop
                                          ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                                          : 'border-zinc-800 bg-[#09090B] text-zinc-300 hover:border-indigo-500/60 hover:text-white'
                                      }`}
                                    >
                                      <Crop className="h-3 w-3 shrink-0" />
                                      <span>
                                        {seg.crop
                                          ? `Editar Crop (${Math.round(seg.crop.width * 100)}×${Math.round(seg.crop.height * 100)}%)`
                                          : 'Recortar só webcam (Crop)'}
                                      </span>
                                    </button>
                                    {seg.crop && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateTimeSegments(
                                            segs.map((item, sIdx) =>
                                              sIdx === idx
                                                ? { ...item, crop: undefined }
                                                : item
                                            )
                                          )
                                        }
                                        title="Remover recorte deste trecho"
                                        className="rounded border border-zinc-800 bg-[#09090B] px-2 py-1 text-[10px] text-zinc-400 hover:text-white cursor-pointer"
                                      >
                                        Limpar
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        pushEditorSnapshot();
                        handleUpdateMainTransform({
                          x: Number((mainStageBoxLayout.maxX / 2).toFixed(3)),
                          y: Number((mainStageBoxLayout.maxY / 2).toFixed(3)),
                        });
                      }}
                      className="rounded-lg border border-zinc-800 bg-[#09090B] py-1.5 text-[11px] font-medium text-zinc-300 hover:bg-zinc-900 hover:text-white transition-colors cursor-pointer"
                    >
                      Centralizar
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        pushEditorSnapshot();
                        if (activeMainTimeSegment) {
                          handleUpdateMainTransform({
                            scale: 1,
                            width: undefined,
                            height: undefined,
                            x: 0,
                            y: 0,
                            fitMode: 'cover',
                            borderRadius: 0,
                          });
                        } else {
                          setMainTransform(null);
                          if (mainSource && mainSource.fitMode !== 'cover') {
                            setMainSource((prev) =>
                              prev ? { ...prev, fitMode: 'cover' } : prev
                            );
                          }
                        }
                      }}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-zinc-800 bg-[#09090B] py-1.5 text-[11px] font-medium text-zinc-300 hover:bg-zinc-900 hover:text-white transition-colors cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3" />
                      {activeMainTimeSegment ? 'Cheia neste trecho' : 'Restaurar 100%'}
                    </button>
                  </div>
                </div>

                {/* Main-Only Background Card (Color or Image) */}
                <div
                  id="main-background-card"
                  className="rounded-xl border border-white/[0.08] bg-[#141418] p-3.5 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Palette className="h-3.5 w-3.5 text-zinc-300 shrink-0" />
                      <span className="text-xs font-semibold text-zinc-100 truncate">
                        Background
                      </span>
                    </div>
                    <span className="rounded bg-[#09090B] px-1.5 py-0.5 text-[10px] font-medium text-zinc-400">
                      Timeline Main
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#09090B] p-1 text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        pushEditorSnapshot();
                        setMainBackground(null);
                        setPreviewMode('live');
                        setCompareView('after');
                      }}
                      className={`rounded-md py-1.5 font-medium transition-colors cursor-pointer ${
                        !mainBackground || mainBackground.type === 'none'
                          ? 'bg-white text-zinc-950'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Padrão
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        pushEditorSnapshot();
                        setMainBackground({
                          type: 'color',
                          color:
                            mainBackground?.type === 'color' && mainBackground.color
                              ? mainBackground.color
                              : '#18181B',
                        });
                        setPreviewMode('live');
                        setCompareView('after');
                      }}
                      className={`rounded-md py-1.5 font-medium transition-colors cursor-pointer ${
                        mainBackground?.type === 'color'
                          ? 'bg-white text-zinc-950'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Cor
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (mainBackground?.type === 'image') return;
                        const firstImg = mediaLibraryItems.find(
                          (it) => it.kind === 'image'
                        );
                        pushEditorSnapshot();
                        if (firstImg) {
                          setMainBackground({
                            type: 'image',
                            imageRelativePath: firstImg.relativePath,
                            imageLibraryItemId: firstImg.id,
                            originalFilename: firstImg.originalFilename,
                            fitMode: 'cover',
                            blur: 0,
                          });
                        } else {
                          setMainBackground({
                            type: 'image',
                            fitMode: 'cover',
                            blur: 0,
                          });
                        }
                        setPreviewMode('live');
                        setCompareView('after');
                      }}
                      className={`rounded-md py-1.5 font-medium transition-colors cursor-pointer ${
                        mainBackground?.type === 'image'
                          ? 'bg-white text-zinc-950'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Imagem
                    </button>
                  </div>

                  {mainBackground?.type === 'color' && (
                    <div className="space-y-2.5">
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          aria-label="Escolher cor de fundo"
                          value={mainBackground.color || '#18181B'}
                          onChange={(e) => {
                            const hex = e.target.value.toUpperCase();
                            setMainBackground({ type: 'color', color: hex });
                            setPreviewMode('live');
                            setCompareView('after');
                          }}
                          className="h-8 w-10 cursor-pointer rounded border border-zinc-700 bg-[#09090B] p-0.5"
                        />
                        <input
                          type="text"
                          value={mainBackground.color || '#18181B'}
                          maxLength={7}
                          onChange={(e) => {
                            const val = e.target.value.trim();
                            setMainBackground({ type: 'color', color: val });
                          }}
                          onBlur={(e) => {
                            const clean = /^#[0-9a-fA-F]{6}$/.test(
                              e.target.value.trim()
                            )
                              ? e.target.value.trim().toUpperCase()
                              : '#18181B';
                            setMainBackground({ type: 'color', color: clean });
                          }}
                          className="flex-1 rounded-lg border border-zinc-800 bg-[#09090B] px-2.5 py-1.5 font-mono text-xs text-zinc-100 uppercase focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                      <div className="grid grid-cols-8 gap-1.5">
                        {[
                          '#09090B',
                          '#18181B',
                          '#FFFFFF',
                          '#1E1B4B',
                          '#0F172A',
                          '#3B0764',
                          '#064E3B',
                          '#7F1D1D',
                        ].map((swatch) => (
                          <button
                            key={swatch}
                            type="button"
                            title={swatch}
                            onClick={() => {
                              pushEditorSnapshot();
                              setMainBackground({ type: 'color', color: swatch });
                              setPreviewMode('live');
                              setCompareView('after');
                            }}
                            style={{ backgroundColor: swatch }}
                            className={`h-6 w-full rounded border transition-transform hover:scale-105 cursor-pointer ${
                              mainBackground.color?.toUpperCase() === swatch
                                ? 'border-white ring-1 ring-white'
                                : 'border-white/20'
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {mainBackground?.type === 'image' && (
                    <div className="space-y-2.5">
                      <input
                        ref={mainBgFileInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void handleUploadMainBgImage(file);
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        disabled={uploadingMainBgImage}
                        onClick={() => mainBgFileInputRef.current?.click()}
                        className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-zinc-700 bg-[#09090B] px-3 py-2 text-xs font-medium text-zinc-200 hover:border-zinc-500 hover:bg-zinc-900 transition-colors cursor-pointer disabled:opacity-60"
                      >
                        {uploadingMainBgImage ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Enviando imagem...
                          </>
                        ) : (
                          <>
                            <Upload className="h-3.5 w-3.5" />
                            Enviar imagem de fundo
                          </>
                        )}
                      </button>

                      {mediaLibraryItems.filter((it) => it.kind === 'image').length >
                      0 ? (
                        <div className="grid grid-cols-4 gap-1.5 max-h-36 overflow-y-auto pr-0.5">
                          {mediaLibraryItems
                            .filter((it) => it.kind === 'image')
                            .map((imgItem) => {
                              const thumbUrl = getMediaLibraryAssetUrl(
                                imgItem.thumbnailRelativePath || imgItem.relativePath,
                                media?.id
                              );
                              const isActiveImg =
                                mainBackground.imageRelativePath ===
                                imgItem.relativePath;
                              return (
                                <button
                                  key={imgItem.id}
                                  type="button"
                                  title={imgItem.originalFilename}
                                  onClick={() => {
                                    pushEditorSnapshot();
                                    setMainBackground((prev) => ({
                                      type: 'image',
                                      imageRelativePath: imgItem.relativePath,
                                      imageLibraryItemId: imgItem.id,
                                      originalFilename: imgItem.originalFilename,
                                      fitMode:
                                        prev?.type === 'image'
                                          ? prev.fitMode ?? 'cover'
                                          : 'cover',
                                      blur:
                                        prev?.type === 'image' ? prev.blur ?? 0 : 0,
                                    }));
                                    setPreviewMode('live');
                                    setCompareView('after');
                                  }}
                                  className={`relative aspect-square overflow-hidden rounded-md border bg-[#09090B] cursor-pointer ${
                                    isActiveImg
                                      ? 'border-white ring-1 ring-white'
                                      : 'border-zinc-800 hover:border-zinc-600'
                                  }`}
                                >
                                  {thumbUrl ? (
                                    <img
                                      src={thumbUrl}
                                      alt={imgItem.originalFilename}
                                      referrerPolicy="no-referrer"
                                      className="h-full w-full object-cover"
                                    />
                                  ) : (
                                    <ImageIcon className="m-auto h-4 w-4 text-zinc-500" />
                                  )}
                                </button>
                              );
                            })}
                        </div>
                      ) : (
                        <p className="text-[11px] text-zinc-500">
                          Nenhuma imagem na biblioteca ainda. Envie uma imagem acima para usar no fundo.
                        </p>
                      )}

                      {mainBackground.imageRelativePath && (
                        <div className="space-y-2 border-t border-white/[0.06] pt-2.5">
                          <div className="grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setMainBackground((prev) =>
                                  prev?.type === 'image'
                                    ? { ...prev, fitMode: 'cover' }
                                    : prev
                                )
                              }
                              className={`rounded-md border py-1 text-[11px] font-medium cursor-pointer ${
                                (mainBackground.fitMode ?? 'cover') === 'cover'
                                  ? 'border-indigo-500 bg-indigo-500/15 text-indigo-300'
                                  : 'border-zinc-800 bg-[#09090B] text-zinc-400 hover:text-zinc-200'
                              }`}
                            >
                              Preencher
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setMainBackground((prev) =>
                                  prev?.type === 'image'
                                    ? { ...prev, fitMode: 'contain' }
                                    : prev
                                )
                              }
                              className={`rounded-md border py-1 text-[11px] font-medium cursor-pointer ${
                                mainBackground.fitMode === 'contain'
                                  ? 'border-indigo-500 bg-indigo-500/15 text-indigo-300'
                                  : 'border-zinc-800 bg-[#09090B] text-zinc-400 hover:text-zinc-200'
                              }`}
                            >
                              Ajustar
                            </button>
                          </div>

                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px] text-zinc-400">
                              <span>Desfoque do fundo</span>
                              <span className="font-mono text-zinc-200 tabular-nums">
                                {mainBackground.blur ?? 0}
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={20}
                              step={1}
                              value={mainBackground.blur ?? 0}
                              onChange={(e) =>
                                setMainBackground((prev) =>
                                  prev?.type === 'image'
                                    ? { ...prev, blur: Number(e.target.value) }
                                    : prev
                                )
                              }
                              className="w-full accent-white cursor-pointer"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {hasCustomMainBackground &&
                    mainStageBoxLayout.scale >= 0.995 &&
                    mainStageBoxLayout.fitMode === 'cover' && (
                      <button
                        type="button"
                        onClick={() => {
                          pushEditorSnapshot();
                          handleUpdateMainTransform({
                            scale: 0.85,
                            x: 0.075,
                            y: 0.075,
                          });
                        }}
                        className="w-full rounded-lg border border-indigo-500/35 bg-indigo-500/10 px-2.5 py-1.5 text-[11px] font-medium text-indigo-200 hover:bg-indigo-500/20 transition-colors cursor-pointer"
                      >
                        Reduzir vídeo para 85% para revelar o fundo
                      </button>
                    )}
                </div>

                <AiTitleGeneratorPanel
                  title={title}
                  titleGenerator={titleGenerator}
                  generating={regeneratingTitles}
                  savingTitle={savingTitleOnly}
                  onChangeTitle={setTitle}
                  onGenerate={(mode) => void handleGenerateTitles(mode)}
                  onSelectSuggestion={(item) => void handleSelectTitleSuggestion(item)}
                  onSaveTitle={() => void handleSaveTitleOnly()}
                />

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                      Início (seg)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      max={Math.max(0, endTime - 0.4)}
                      value={startTime}
                      disabled={effectiveMainMedia.kind === 'image'}
                      onChange={(e) =>
                        setStartTime(
                          Math.max(
                            0,
                            Math.min(endTime - 0.4, Number(e.target.value) || 0)
                          )
                        )
                      }
                      className="w-full rounded-lg border border-zinc-800 bg-[#09090B] px-3 py-2 font-mono text-sm text-zinc-100 tabular-nums focus:border-indigo-500 focus:outline-none disabled:opacity-50"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                      {effectiveMainMedia.kind === 'image' ? 'Duração (seg)' : 'Fim (seg)'}
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min={effectiveMainMedia.kind === 'image' ? 1 : startTime + 0.4}
                      max={effectiveMainMedia.kind === 'image' ? 120 : effectiveMainDurationSec}
                      value={endTime}
                      onChange={(e) =>
                        setEndTime(
                          effectiveMainMedia.kind === 'image'
                            ? Math.max(1, Math.min(120, Number(e.target.value) || 5))
                            : Math.max(
                                startTime + 0.4,
                                Math.min(
                                  effectiveMainDurationSec,
                                  Number(e.target.value) || startTime + 0.4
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
                  <div className="grid grid-cols-4 gap-2">
                    {(['9:16', '4:5', '1:1', '16:9'] as const).map((ratio) => (
                      <button
                        key={ratio}
                        type="button"
                        onClick={() => {
                          setAspectRatio(ratio);
                          if (framingMode === 'split_screen' && ratio !== '9:16') {
                            setFramingMode('center');
                            setCropOffsetX(0.5);
                          } else if (framingMode === 'smart_layout') {
                            setSmartLayout((prev) => ({
                              ...prev,
                              targetAspectRatio: ratio,
                            }));
                          }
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
                        setManualCrop(null);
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
                        setManualCrop(null);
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
                        setManualCrop(null);
                        setFramingMode('smart_layout');
                        setSmartCropMode('smart_dynamic');
                      }}
                      className={`rounded-lg border py-2 px-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        framingMode === 'smart_layout' ? 'border-indigo-500 bg-indigo-500/15 text-indigo-300' : 'border-zinc-800 bg-[#09090B] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Smart Layout
                    </button>
                  </div>

                  <div className="mt-3 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (isPlaying) togglePlay();
                        setCropEditorTarget({ kind: 'main' });
                      }}
                      className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                        manualCrop
                          ? 'border-white/30 bg-white/[0.1] text-white'
                          : 'border-zinc-800 bg-[#09090B] text-zinc-200 hover:bg-zinc-900'
                      }`}
                    >
                      <Crop className="h-3.5 w-3.5" />
                      {manualCrop ? 'Editar área recortada (Crop)' : 'Selecionar área (Crop)'}
                    </button>
                    {manualCrop && (
                      <button
                        type="button"
                        onClick={() => setManualCrop(null)}
                        title="Remover recorte manual"
                        className="rounded-lg border border-zinc-800 bg-[#09090B] px-2.5 py-2 text-xs text-zinc-400 hover:text-white transition-colors cursor-pointer"
                      >
                        Limpar
                      </button>
                    )}
                  </div>

                  {framingMode === 'manual' && !manualCrop && (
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

                      <DynamicLayoutAnimationPanel
                        value={splitScreen.dynamicAnimation}
                        onChange={(nextDyn) =>
                          setSplitScreen((prev) => ({
                            ...prev,
                            dynamicAnimation: nextDyn,
                          }))
                        }
                        elementSlots={[
                          {
                            id: 'person1',
                            label: splitScreen.swapPositions
                              ? 'Pessoa Inferior (Slot 1)'
                              : 'Pessoa Superior (Slot 1)',
                          },
                          {
                            id: 'person2',
                            label: splitScreen.swapPositions
                              ? 'Pessoa Superior (Slot 2)'
                              : 'Pessoa Inferior (Slot 2)',
                          },
                        ]}
                        activePhaseLabel={dynamicAnimPhaseLabel}
                        usedSpeechFallback={
                          dynamicLayoutEval?.animated
                            ? dynamicLayoutEval.evalFrame.state.usedSpeechFallback
                            : false
                        }
                      />
                    </div>
                  )}

                  {framingMode === 'smart_layout' && (
                    <SmartLayoutPanel
                      smartLayout={smartLayout}
                      setSmartLayout={setSmartLayout}
                      clipDuration={Math.max(0.5, endTime - startTime)}
                      currentRelTime={Math.max(0, currentTime - startTime)}
                      selectingCamera={selectingCamera}
                      onToggleSelectCamera={() => {
                        if (!selectingCamera) {
                          setPreviewMode('live');
                          videoRef.current?.pause();
                          setIsPlaying(false);
                        }
                        setSelectingCamera((active) => !active);
                      }}
                      detecting={detectingSplit}
                      onAnalyzeAndGenerate={handleSuggestSmartLayout}
                      dynamicElementSlots={dynamicLayoutEval?.elementSlots}
                      dynamicPhaseLabel={dynamicAnimPhaseLabel}
                      dynamicSpeechFallback={
                        dynamicLayoutEval?.animated
                          ? dynamicLayoutEval.evalFrame.state.usedSpeechFallback
                          : false
                      }
                    />
                  )}
                </div>

                <div className="rounded-lg border border-indigo-500/25 bg-[#09090B] p-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-zinc-200 flex items-center gap-1.5">
                      <PictureInPicture2 className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
                      <span>Vídeo PiP (Sobreposto)</span>
                    </p>
                    <p className="text-[11px] text-zinc-400 truncate">
                      {pipOverlay.enabled && pipOverlay.videoRelativePath
                        ? `${pipOverlay.originalFilename || 'Ativo'}${
                            pipOverlay.animationEnabled
                              ? ` · Loop ${pipOverlay.cycleDurationSec}s`
                              : ''
                          }`
                        : 'Adicione um vídeo menor com loop de descer e subir'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openInspectorTool('pip')}
                    className="shrink-0 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-1.5 text-[11px] font-medium text-indigo-200 hover:bg-indigo-500/25 transition-colors cursor-pointer"
                  >
                    Configurar PiP
                  </button>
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
              </>
            )}

            {inspectorTab === 'autohook' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-[#09090B] p-2.5">
                  <button
                    type="button"
                    disabled={!autoHook.enabled}
                    onClick={handleTestAutoHookOpening}
                    className="inline-flex items-center gap-1.5 rounded-md bg-white px-2.5 py-1.5 text-[11px] font-semibold text-zinc-950 hover:bg-zinc-200 disabled:opacity-40"
                  >
                    <Play className="h-3 w-3" />
                    Testar abertura
                  </button>

                  <div className="flex items-center gap-3 text-[11px] text-zinc-300">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={pinHookPreview}
                        onChange={(e) => setPinHookPreview(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-900 accent-white"
                      />
                      Fixar preview
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={showHookFaceGuide}
                        onChange={(e) => setShowHookFaceGuide(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-900 accent-white"
                      />
                      Guia de rosto
                    </label>
                  </div>
                </div>

                <AutoHookPanel
                  value={autoHook}
                  onChange={(next) => {
                    setAutoHook(next);
                    setPreviewMode('live');
                    setCompareView('after');
                  }}
                  compact
                  favoriteHeadlines={favoriteHookHeadlines}
                  onToggleFavoriteHeadline={(h) => void handleToggleFavoriteHookHeadline(h)}
                  onGenerateSuggestions={handleRegenerateAutoHook}
                  generatingSuggestions={generatingHookSuggestions}
                  onAnalyzeFacePosition={handleAnalyzeAutoHookPosition}
                  analyzingPosition={analyzingHookPosition}
                  fallbackHeadline={title}
                />

                {autoHook.enabled && (
                  <p className="text-[11px] leading-relaxed text-zinc-500">
                    Arraste a headline diretamente no vídeo acima para reposicionar ou ajuste pela barra lateral da caixa para redimensionar. As alterações são salvas automaticamente e aplicadas ao exportar.
                  </p>
                )}
              </div>
            )}

            {inspectorTab === 'motion' && (
              <MotionGraphicsPanel
                value={motionGraphics}
                clipDuration={clipDuration}
                relPlayheadSec={relPlayheadSec}
                selectedElementId={selectedMotionId}
                analyzing={analyzingMotion}
                onChange={(next) => {
                  setMotionGraphics(next);
                  setPreviewMode('live');
                  setCompareView('after');
                }}
                onSelectElement={setSelectedMotionId}
                onSeekTo={(relSec) => seekToAbsolute(startTime + relSec)}
                onAnalyzeWithAI={() => {
                  if (!clip) return;
                  setAnalyzingMotion(true);
                  setError(null);
                  void api.motionGraphics
                    .analyzeClip(clip.id, { motionGraphics, preserveManual: true })
                    .then((res) => {
                      setClip(res.clip);
                      const nextCfg = buildClientMotionGraphicsConfig(res.motionGraphics);
                      setMotionGraphics(nextCfg);
                      setSelectedMotionId(nextCfg.elements[0]?.id ?? null);
                      setPreviewMode('live');
                      setCompareView('after');
                      onClipUpdated();
                    })
                    .catch((err) =>
                      setError(
                        err instanceof Error
                          ? err.message
                          : 'Erro ao analisar conteúdo para Motion Graphics.'
                      )
                    )
                    .finally(() => setAnalyzingMotion(false));
                }}
              />
            )}

            {inspectorTab === 'cleanup' && (
              <div className="space-y-5">
                <SpeechCleanupPanel
                  value={speechCleanup}
                  hasAudio={Boolean(effectiveMainMedia.hasAudio)}
                  applying={applyingCleanup}
                  progressPct={cleanupProgressPct}
                  progressMessage={cleanupProgressMsg}
                  onChange={(next) => {
                    const hideToggled =
                      next.hideChangesInTranscript !== speechCleanup.hideChangesInTranscript;
                    setSpeechCleanup(next);
                    setPreviewMode('live');
                    if (hideToggled && clip && speechCleanup.changes.length > 0) {
                      void api.clips
                        .update(clip.id, { speechCleanup: next })
                        .catch(() => undefined);
                    }
                  }}
                  onApplyCleanup={() => void handleApplySpeechCleanup()}
                />

                <SpeechCleanupReviewEditor
                  config={speechCleanup}
                  originalText={computedCleanupTexts.originalText}
                  cleanedText={computedCleanupTexts.cleanedText}
                  loadingAction={loadingCleanupAction}
                  onPerformAction={(action, changeIds) =>
                    void handleSpeechCleanupAction(action, changeIds)
                  }
                  onPlayOriginalAt={(relSec) => {
                    setPreviewMode('live');
                    setCompareView('before');
                    seekToAbsolute(startTime + relSec);
                    void videoRef.current?.play().catch(() => undefined);
                    if (
                      bottomVideoRef.current &&
                      (framingMode === 'split_screen' || framingMode === 'smart_layout')
                    ) {
                      bottomVideoRef.current.currentTime = startTime + relSec;
                      void bottomVideoRef.current.play().catch(() => undefined);
                    }
                  }}
                  onPlayCleanedAt={(relSec) => {
                    setPreviewMode('live');
                    setCompareView('after');
                    let targetRel = Math.max(0, relSec);
                    const insideCut = speechCleanup.changes.find(
                      (c) =>
                        c.status === 'approved' &&
                        targetRel >= c.originalStartSec &&
                        targetRel < c.originalEndSec
                    );
                    if (insideCut) {
                      targetRel = insideCut.originalEndSec;
                    }
                    seekToAbsolute(startTime + targetRel);
                    void videoRef.current?.play().catch(() => undefined);
                    if (
                      bottomVideoRef.current &&
                      (framingMode === 'split_screen' || framingMode === 'smart_layout')
                    ) {
                      bottomVideoRef.current.currentTime = startTime + targetRel;
                      void bottomVideoRef.current.play().catch(() => undefined);
                    }
                  }}
                />
              </div>
            )}

            {inspectorTab === 'audio' && (
              <EnhanceAudioPanel
                value={enhanceAudio}
                hasAudio={Boolean(effectiveMainMedia.hasAudio)}
                processing={processingEnhanceAudio}
                progressPct={enhanceProgressPct}
                progressMessage={enhanceProgressMsg}
                abMode={abAudioMode}
                hasCachedEnhancedAudio={hasCachedEnhancedAudio}
                backends={audioBackends}
                onChange={(next) => {
                  setEnhanceAudio(next);
                  setPreviewMode('live');
                }}
                onProcess={() => void handleProcessEnhanceAudio()}
                onCancel={() => void handleCancelEnhanceAudio()}
                onRestoreOriginal={() => void handleRestoreEnhanceAudio()}
                onChangeAbMode={(mode) => {
                  setPreviewMode('live');
                  setAbAudioMode(mode);
                }}
              />
            )}

            {inspectorTab === 'mute_zones' && (
              <AudioMuteZonesPanel
                zones={audioMuteZones}
                selectedZoneId={selectedMuteZoneId}
                composedTimeSec={composedTimeSec}
                totalDurationSec={composedMetrics.totalDuration}
                hasMainAudio={Boolean(effectiveMainMedia.hasAudio)}
                onSelectZone={(id) => {
                  setSelectedMediaLayer(null);
                  setSelectedStageComponent(null);
                  setSelectedMuteZoneId(id);
                }}
                onAddZoneAtCursor={handleAddAudioMuteZoneAtCursor}
                onUpdateZone={handleUpdateAudioMuteZone}
                onDuplicateZone={handleDuplicateAudioMuteZone}
                onDeleteZone={handleDeleteAudioMuteZone}
                onClearAllZones={handleClearAudioMuteZones}
                onSeekTo={(sec) => seekToComposed(sec)}
              />
            )}

            {inspectorTab === 'sfx' && (
              <AutoSfxPanel
                value={autoSfx}
                hasAudio={Boolean(effectiveMainMedia.hasAudio)}
                clipDuration={clipDuration}
                relPlayheadSec={relPlayheadSec}
                library={sfxLibrary}
                generating={generatingAutoSfx}
                progressPct={sfxProgressPct}
                progressMessage={sfxProgressMsg}
                renderingPreview={renderingSfxPreview}
                previewActive={sfxPreviewActive}
                playingSoloSfxId={playingSoloSfxId}
                uploadingSfx={uploadingSfx}
                onChange={(next) => {
                  setAutoSfx(next);
                  setSfxPreviewActive(false);
                }}
                onGenerate={(opts) => void handleGenerateAutoSfx(opts)}
                onCancel={() => void handleCancelAutoSfx()}
                onToggleMixPreview={() => void handleToggleSfxMixPreview()}
                onApplyDraft={() =>
                  void handleAutoSfxAction({ action: 'apply_draft' })
                }
                onDiscardDraft={() =>
                  void handleAutoSfxAction({ action: 'discard_draft' })
                }
                onRemoveAll={() =>
                  void handleAutoSfxAction({ action: 'remove_all' })
                }
                onAddManualSfx={(sfxId, startSec) =>
                  void handleAutoSfxAction({
                    action: 'add_manual_event',
                    manualEvent: { sfxId, startSec },
                  })
                }
                onPlaySoloSfx={handlePlaySoloSfx}
                onUploadSfx={(file, category) =>
                  void handleUploadSfx(file, category)
                }
              />
            )}

            {inspectorTab === 'zoom' && (
              <AutoZoomPanel
                value={autoZoom}
                clipDuration={clipDuration}
                relPlayheadSec={relPlayheadSec}
                selectedKeyframeId={selectedZoomId}
                generating={generatingAutoZoom}
                progressPct={zoomProgressPct}
                progressMessage={zoomProgressMsg}
                onChange={(next) => {
                  setAutoZoom(next);
                  setPreviewMode('live');
                  setCompareView('after');
                }}
                onGenerate={(opts) => void handleGenerateAutoZoom(opts)}
                onCancel={() => void handleCancelAutoZoom()}
                onApplyDraft={() =>
                  void handleAutoZoomAction({ action: 'apply_draft' })
                }
                onDiscardDraft={() =>
                  void handleAutoZoomAction({ action: 'discard_draft' })
                }
                onRemoveAll={() =>
                  void handleAutoZoomAction({ action: 'remove_all' })
                }
                onSelectKeyframe={(id) => setSelectedZoomId(id)}
                onSeekTo={(relSec) => seekToAbsolute(startTime + relSec)}
                onToggleKeyframeEnabled={(keyframeId, enabled) =>
                  void handleAutoZoomAction({
                    action: 'update_keyframe',
                    keyframeId,
                    keyframePatch: { enabled },
                  })
                }
                onDeleteKeyframe={(keyframeId) =>
                  void handleAutoZoomAction({ action: 'delete_keyframe', keyframeId })
                }
                onAddManualKeyframe={(sec) =>
                  void handleAutoZoomAction({
                    action: 'add_manual_keyframe',
                    manualKeyframe: { startSec: sec },
                  })
                }
              />
            )}

            {inspectorTab === 'transitions' && (
              <AutoTransitionsPanel
                value={autoTransitions}
                autoSfx={autoSfx}
                clipDuration={clipDuration}
                relPlayheadSec={relPlayheadSec}
                selectedEventId={selectedTransitionId}
                generating={generatingAutoTransitions}
                applyingAll={applyingAllTransitions}
                progressPct={transitionsProgressPct}
                progressMessage={transitionsProgressMsg}
                applyAllMessage={applyAllTransitionsMsg}
                onChange={(next) => {
                  setAutoTransitions(next);
                  setPreviewMode('live');
                  setCompareView('after');
                }}
                onGenerate={(opts) => void handleGenerateAutoTransitions(opts)}
                onCancel={() => void handleCancelAutoTransitions()}
                onPreview={handlePreviewAutoTransitions}
                onApplyDraft={() =>
                  void handleAutoTransitionsAction({ action: 'apply_draft' })
                }
                onDiscardDraft={() =>
                  void handleAutoTransitionsAction({ action: 'discard_draft' })
                }
                onApplyToAllClips={() => void handleApplyAutoTransitionsToAll()}
                onRemoveAll={() =>
                  void handleAutoTransitionsAction({ action: 'remove_all' })
                }
                onSelectEvent={(id) => setSelectedTransitionId(id)}
                onSeekTo={(relSec) => seekToAbsolute(startTime + relSec)}
                onToggleEventEnabled={(eventId, enabled) =>
                  void handleAutoTransitionsAction({
                    action: 'update_event',
                    eventId,
                    patch: { enabled },
                  })
                }
                onDeleteEvent={(eventId) =>
                  void handleAutoTransitionsAction({
                    action: 'delete_event',
                    eventId,
                  })
                }
                onAddManualEvent={(type, sec) =>
                  void handleAutoTransitionsAction({
                    action: 'add_manual_event',
                    event: { startSec: sec, type },
                  })
                }
                onSuggestSfxForTransition={(sec, type) =>
                  void handleSuggestSfxForTransition(sec, type)
                }
              />
            )}

            {inspectorTab === 'autocolor' && (
              <AutoColorPanel
                value={autoColor}
                clipDuration={clipDuration}
                relPlayheadSec={relPlayheadSec}
                selectedSegmentId={selectedColorSegmentId}
                compareMode={colorCompareMode}
                analyzing={analyzingAutoColor}
                applyingAll={applyingAllColors}
                progressPct={colorProgressPct}
                progressMessage={colorProgressMsg}
                applyAllMessage={applyAllColorsMsg}
                onChange={(next) => {
                  setAutoColor(next);
                  setPreviewMode('live');
                  setCompareView('after');
                }}
                onChangeCompareMode={handleChangeColorCompareMode}
                onAnalyze={(opts) => void handleAnalyzeAutoColor(opts)}
                onCancelAnalyze={() => void handleCancelAutoColor()}
                onApply={() => void handleApplyColor()}
                onReset={() => void handleAutoColorAction({ action: 'reset' })}
                onSelectMode={handleSelectColorMode}
                onUpdateAdjustments={handleUpdateColorAdjustments}
                onToggleSegmentEnabled={(segmentId, enabled) =>
                  void handleAutoColorAction({
                    action: 'update_segment',
                    segmentId,
                    patch: { enabled },
                  })
                }
                onSplitSegmentAtPlayhead={() =>
                  void handleAutoColorAction({
                    action: 'split_segment',
                    atSec: relPlayheadSec,
                    clipDurationSec: clipDuration,
                  })
                }
                onSeekTo={(relSec) => seekToAbsolute(startTime + relSec)}
                onSelectSegment={(id) => setSelectedColorSegmentId(id)}
                onUndo={() => void handleAutoColorAction({ action: 'undo' })}
                onRedo={() => void handleAutoColorAction({ action: 'redo' })}
                onApplyToAllClips={() => void handleApplyColorToAllClips()}
              />
            )}

            {inspectorTab === 'talking' && talkingEdit && (
              <div className="space-y-5 text-xs">
                {/* Diagnostics Summary */}
                <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-zinc-100">
                      {TALKING_TYPE_LABELS[talkingEdit.talkingType]}
                    </span>
                    <span className="font-mono text-[11px] text-indigo-300 uppercase">
                      Preset {talkingEdit.preset}
                    </span>
                  </div>
                  <p className="text-[11px] font-mono text-zinc-400 tabular-nums">
                    Áudio: {talkingEdit.qualityDiagnostics.audioBaselineDb}dB
                    {talkingEdit.qualityDiagnostics.noisyAudio ? ' (ruído)' : ' (limpo)'} ·
                    Luma: {Math.round(talkingEdit.qualityDiagnostics.avgLuma)}
                    {talkingEdit.qualityDiagnostics.lowLight
                      ? ' (escuro)'
                      : talkingEdit.qualityDiagnostics.overExposed
                        ? ' (claro)'
                        : ''}
                  </p>
                </div>

                {/* Smart Cuts & Fillers */}
                <div className="space-y-2.5 rounded-lg border border-zinc-800 bg-[#09090B] p-3">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-200">
                      <Scissors className="h-3.5 w-3.5 text-zinc-400" />
                      Smart Cuts ({talkingEdit.smartCuts.cutCount} · -
                      {talkingEdit.smartCuts.savedSec.toFixed(1)}s)
                    </span>
                    <input
                      type="checkbox"
                      checked={talkingEdit.smartCuts.enabled}
                      onChange={(e) =>
                        setTalkingEdit((prev) =>
                          prev
                            ? {
                                ...prev,
                                smartCuts: {
                                  ...prev.smartCuts,
                                  enabled: e.target.checked,
                                },
                              }
                            : prev
                        )
                      }
                      className="h-4 w-4 accent-indigo-500"
                    />
                  </div>

                  <label className="inline-flex items-center gap-2 text-[11px] text-zinc-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={talkingEdit.smartCuts.softTransitions}
                      onChange={(e) =>
                        setTalkingEdit((prev) =>
                          prev
                            ? {
                                ...prev,
                                smartCuts: {
                                  ...prev.smartCuts,
                                  softTransitions: e.target.checked,
                                },
                              }
                            : prev
                        )
                      }
                      className="h-3.5 w-3.5 accent-indigo-500"
                    />
                    <span>Transições discretas de áudio entre cortes</span>
                  </label>

                  <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                    {talkingEdit.smartCuts.segments
                      .filter((s) => s.kind !== 'keep')
                      .map((seg) => (
                        <label
                          key={seg.id}
                          className="flex items-start justify-between gap-2 rounded border border-zinc-800/80 bg-[#141416] px-2 py-1.5 text-[11px] cursor-pointer"
                        >
                          <div
                            className="min-w-0 flex-1"
                            onClick={(ev) => {
                              ev.preventDefault();
                              seekToAbsolute(startTime + seg.start);
                            }}
                          >
                            <span className="font-mono text-indigo-300 tabular-nums">
                              {seg.start.toFixed(1)}s–{seg.end.toFixed(1)}s
                            </span>{' '}
                            <span className="text-zinc-300">{seg.reason}</span>
                          </div>
                          <input
                            type="checkbox"
                            checked={seg.approved}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setTalkingEdit((prev) => {
                                if (!prev) return prev;
                                const nextSegs = prev.smartCuts.segments.map((item) =>
                                  item.id === seg.id
                                    ? { ...item, approved: checked }
                                    : item
                                );
                                const m = computeTalkingMetrics(nextSegs);
                                return {
                                  ...prev,
                                  smartCuts: {
                                    ...prev.smartCuts,
                                    segments: nextSegs,
                                    cutCount: m.cutCount,
                                    savedSec: m.savedSec,
                                  },
                                };
                              });
                            }}
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-indigo-500"
                          />
                        </label>
                      ))}
                  </div>

                  {talkingEdit.fillers.length > 0 && (
                    <div className="border-t border-zinc-800/80 pt-2 space-y-1">
                      <span className="block text-[11px] font-medium text-zinc-400">
                        Vícios detectados ({talkingEdit.fillers.length})
                      </span>
                      <div className="max-h-28 overflow-y-auto space-y-1 pr-1">
                        {talkingEdit.fillers.map((f) => (
                          <div
                            key={f.id}
                            className="flex items-center justify-between gap-2 rounded bg-[#141416] px-2 py-1 text-[11px]"
                          >
                            <button
                              type="button"
                              onClick={() => seekToAbsolute(startTime + f.start)}
                              className="min-w-0 truncate text-left text-zinc-300 hover:text-white"
                            >
                              <span className="font-semibold">&ldquo;{f.word}&rdquo;</span>{' '}
                              <span className="text-zinc-500">
                                {f.contextualPreserve ? '(Preservado)' : f.reason}
                              </span>
                            </button>
                            <input
                              type="checkbox"
                              checked={f.approved}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setTalkingEdit((prev) => {
                                  if (!prev) return prev;
                                  const nextFillers = prev.fillers.map((item) =>
                                    item.id === f.id
                                      ? { ...item, approved: checked }
                                      : item
                                  );
                                  const nextSegs = prev.smartCuts.segments.map((seg) =>
                                    seg.kind !== 'keep' &&
                                    Math.abs(seg.start - f.start) < 0.15
                                      ? { ...seg, approved: checked }
                                      : seg
                                  );
                                  const m = computeTalkingMetrics(nextSegs);
                                  return {
                                    ...prev,
                                    fillers: nextFillers,
                                    smartCuts: {
                                      ...prev.smartCuts,
                                      segments: nextSegs,
                                      cutCount: m.cutCount,
                                      savedSec: m.savedSec,
                                    },
                                  };
                                });
                              }}
                              className="h-3.5 w-3.5 shrink-0 accent-indigo-500"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Smart Zoom */}
                <div className="space-y-2 rounded-lg border border-zinc-800 bg-[#09090B] p-3">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-200">
                      <ZoomIn className="h-3.5 w-3.5 text-zinc-400" />
                      Smart Zoom ({talkingEdit.zoom.keyframes.filter((k) => k.enabled).length})
                    </span>
                    <input
                      type="checkbox"
                      checked={talkingEdit.zoom.enabled}
                      onChange={(e) =>
                        setTalkingEdit((prev) =>
                          prev
                            ? {
                                ...prev,
                                zoom: { ...prev.zoom, enabled: e.target.checked },
                              }
                            : prev
                        )
                      }
                      className="h-4 w-4 accent-indigo-500"
                    />
                  </div>
                  {talkingEdit.zoom.keyframes.length > 0 && (
                    <div className="max-h-24 overflow-y-auto space-y-1">
                      {talkingEdit.zoom.keyframes.map((kf) => (
                        <label
                          key={kf.id}
                          className="flex items-center justify-between gap-2 text-[11px] text-zinc-300 cursor-pointer"
                        >
                          <span
                            onClick={(ev) => {
                              ev.preventDefault();
                              seekToAbsolute(startTime + kf.start);
                            }}
                            className="truncate"
                          >
                            {kf.start.toFixed(1)}s · {kf.peakZoom.toFixed(2)}× · {kf.label}
                          </span>
                          <input
                            type="checkbox"
                            checked={kf.enabled}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setTalkingEdit((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      zoom: {
                                        ...prev.zoom,
                                        keyframes: prev.zoom.keyframes.map((item) =>
                                          item.id === kf.id
                                            ? { ...item, enabled: checked }
                                            : item
                                        ),
                                      },
                                    }
                                  : prev
                              );
                            }}
                            className="h-3.5 w-3.5 shrink-0 accent-indigo-500"
                          />
                        </label>
                      ))}
                    </div>
                  )}
                </div>

                {/* B-Roll */}
                <div className="space-y-2.5 rounded-lg border border-zinc-800 bg-[#09090B] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-200">
                      <Film className="h-3.5 w-3.5 text-zinc-400" />
                      B-Roll Automático
                    </span>
                    <select
                      value={talkingEdit.broll.mode}
                      onChange={(e) =>
                        setTalkingEdit((prev) =>
                          prev
                            ? {
                                ...prev,
                                broll: {
                                  ...prev.broll,
                                  mode: e.target.value as BRollSuggestionMode,
                                },
                              }
                            : prev
                        )
                      }
                      className="rounded border border-zinc-800 bg-[#141416] px-2 py-1 text-[11px] text-zinc-200"
                    >
                      <option value="auto">Automático</option>
                      <option value="suggested">Sugerido</option>
                      <option value="manual">Manual</option>
                      <option value="none">Desativado</option>
                    </select>
                  </div>

                  <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                    {talkingEdit.broll.suggestions.map((b) => (
                      <div
                        key={b.id}
                        className="rounded border border-zinc-800/80 bg-[#141416] p-2 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <button
                            type="button"
                            onClick={() => seekToAbsolute(startTime + b.start)}
                            className="truncate font-medium text-zinc-200 hover:text-white text-left"
                          >
                            {b.start.toFixed(1)}s–{b.end.toFixed(1)}s · {b.title}
                          </button>
                          {b.isIllustrative && (
                            <span className="shrink-0 font-mono text-[9px] text-amber-300">
                              Ilustrativo
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setTalkingEdit((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      broll: {
                                        ...prev.broll,
                                        suggestions: prev.broll.suggestions.map((item) =>
                                          item.id === b.id
                                            ? { ...item, status: 'accepted' }
                                            : item
                                        ),
                                      },
                                    }
                                  : prev
                              )
                            }
                            className={`rounded px-2 py-1 text-[10px] font-medium ${
                              b.status === 'accepted'
                                ? 'bg-emerald-600 text-white'
                                : 'border border-zinc-700 text-zinc-300'
                            }`}
                          >
                            Aceitar
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setTalkingEdit((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      broll: {
                                        ...prev.broll,
                                        suggestions: prev.broll.suggestions.map((item) =>
                                          item.id === b.id
                                            ? { ...item, status: 'rejected' }
                                            : item
                                        ),
                                      },
                                    }
                                  : prev
                              )
                            }
                            className={`rounded px-2 py-1 text-[10px] font-medium ${
                              b.status === 'rejected'
                                ? 'bg-red-900/60 text-red-200'
                                : 'border border-zinc-700 text-zinc-400'
                            }`}
                          >
                            Rejeitar
                          </button>
                          <label className="ml-auto inline-flex items-center gap-1 rounded border border-zinc-700 px-2 py-1 text-[10px] text-zinc-200 hover:bg-zinc-800 cursor-pointer">
                            <Upload className="h-3 w-3" />
                            <span>
                              {uploadingBrollId === b.id ? 'Enviando...' : 'Substituir'}
                            </span>
                            <input
                              type="file"
                              accept="image/*,video/*,.jpg,.jpeg,.png,.webp,.mp4,.mov,.webm"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) void handleUploadBrollAsset(b.id, file);
                                e.target.value = '';
                              }}
                            />
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      const s = Math.max(0.2, Math.min(clipDuration - 2, relPlayheadSec));
                      setTalkingEdit((prev) =>
                        prev
                          ? {
                              ...prev,
                              broll: {
                                ...prev.broll,
                                suggestions: [
                                  ...prev.broll.suggestions,
                                  {
                                    id: `br-man-${Date.now()}`,
                                    start: Number(s.toFixed(2)),
                                    end: Number(Math.min(clipDuration - 0.2, s + 2.4).toFixed(2)),
                                    keyword: 'Destaque',
                                    title: 'Cutaway Manual',
                                    prompt: 'Cartão ilustrativo inserido manualmente',
                                    visualTheme: 'studio',
                                    isIllustrative: true,
                                    status: 'accepted',
                                    assetType: 'illustrative_card',
                                  },
                                ],
                              },
                            }
                          : prev
                      );
                    }}
                    className="inline-flex w-full items-center justify-center gap-1 rounded border border-zinc-800 py-1.5 text-[11px] text-zinc-300 hover:bg-zinc-900"
                  >
                    <Plus className="h-3 w-3" />
                    Adicionar slot de B-Roll aqui
                  </button>
                </div>

                {/* Opening Hook Generator */}
                <div className="space-y-2.5 rounded-lg border border-zinc-800 bg-[#09090B] p-3">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-200">
                      <Sparkles className="h-3.5 w-3.5 text-zinc-400" />
                      Ganchos de Abertura (3 opções)
                    </span>
                    <input
                      type="checkbox"
                      checked={!talkingEdit.hooks.keepOriginal && talkingEdit.hooks.enabled}
                      onChange={(e) =>
                        setTalkingEdit((prev) =>
                          prev
                            ? {
                                ...prev,
                                hooks: {
                                  ...prev.hooks,
                                  enabled: e.target.checked,
                                  keepOriginal: !e.target.checked,
                                },
                              }
                            : prev
                        )
                      }
                      className="h-4 w-4 accent-indigo-500"
                    />
                  </div>

                  <label className="inline-flex items-center gap-2 text-[11px] text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={talkingEdit.hooks.animatedIntro}
                      disabled={talkingEdit.hooks.keepOriginal}
                      onChange={(e) =>
                        setTalkingEdit((prev) =>
                          prev
                            ? {
                                ...prev,
                                hooks: {
                                  ...prev.hooks,
                                  animatedIntro: e.target.checked,
                                },
                              }
                            : prev
                        )
                      }
                      className="h-3.5 w-3.5 accent-indigo-500"
                    />
                    <span>Intro animada no banner inicial</span>
                  </label>

                  <div className="space-y-1.5">
                    {talkingEdit.hooks.suggestions.map((hk, idx) => {
                      const active =
                        !talkingEdit.hooks.keepOriginal &&
                        talkingEdit.hooks.selectedIndex === idx;
                      return (
                        <div
                          key={hk.id}
                          onClick={() =>
                            setTalkingEdit((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    hooks: {
                                      ...prev.hooks,
                                      enabled: true,
                                      keepOriginal: false,
                                      selectedIndex: idx,
                                    },
                                  }
                                : prev
                            )
                          }
                          className={`rounded border p-2 cursor-pointer transition-colors ${
                            active
                              ? 'border-indigo-500 bg-indigo-500/15'
                              : 'border-zinc-800 bg-[#141416] hover:border-zinc-700'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[10px] text-zinc-400 mb-1">
                            <span>Opção #{idx + 1}</span>
                            {hk.isAddedText && (
                              <span className="font-mono text-amber-300">
                                [Texto adicionado]
                              </span>
                            )}
                          </div>
                          <input
                            type="text"
                            value={hk.text}
                            onClick={(ev) => ev.stopPropagation()}
                            onChange={(e) => {
                              const val = e.target.value;
                              setTalkingEdit((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      hooks: {
                                        ...prev.hooks,
                                        suggestions: prev.hooks.suggestions.map(
                                          (item, i) =>
                                            i === idx ? { ...item, text: val } : item
                                        ),
                                      },
                                    }
                                  : prev
                              );
                            }}
                            className="w-full rounded bg-transparent text-[11px] text-zinc-100 focus:bg-zinc-900 focus:outline-none px-1 py-0.5"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Smart Graphics */}
                <div className="space-y-2 rounded-lg border border-zinc-800 bg-[#09090B] p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-zinc-200">
                      Smart Graphics ({talkingEdit.graphics.items.filter((g) => g.enabled).length})
                    </span>
                    <input
                      type="checkbox"
                      checked={talkingEdit.graphics.enabled}
                      onChange={(e) =>
                        setTalkingEdit((prev) =>
                          prev
                            ? {
                                ...prev,
                                graphics: {
                                  ...prev.graphics,
                                  enabled: e.target.checked,
                                },
                              }
                            : prev
                        )
                      }
                      className="h-4 w-4 accent-indigo-500"
                    />
                  </div>
                  <div className="max-h-28 overflow-y-auto space-y-1">
                    {talkingEdit.graphics.items.map((g) => (
                      <div
                        key={g.id}
                        className="flex items-center justify-between gap-2 rounded bg-[#141416] px-2 py-1 text-[11px]"
                      >
                        <input
                          type="text"
                          value={g.text}
                          onChange={(e) => {
                            const val = e.target.value;
                            setTalkingEdit((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    graphics: {
                                      ...prev.graphics,
                                      items: prev.graphics.items.map((item) =>
                                        item.id === g.id ? { ...item, text: val } : item
                                      ),
                                    },
                                  }
                                : prev
                            );
                          }}
                          className="min-w-0 flex-1 bg-transparent text-zinc-200 focus:outline-none"
                        />
                        <input
                          type="checkbox"
                          checked={g.enabled}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setTalkingEdit((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    graphics: {
                                      ...prev.graphics,
                                      items: prev.graphics.items.map((item) =>
                                        item.id === g.id
                                          ? { ...item, enabled: checked }
                                          : item
                                      ),
                                    },
                                  }
                                : prev
                            );
                          }}
                          className="h-3.5 w-3.5 shrink-0 accent-indigo-500"
                        />
                      </div>
                    ))}
                  </div>
                </div>

                {/* Audio Enhancement & Background Music */}
                <div className="space-y-3 rounded-lg border border-zinc-800 bg-[#09090B] p-3">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-200">
                      <Volume2 className="h-3.5 w-3.5 text-zinc-400" />
                      Aprimoramento de Áudio
                    </span>
                    <input
                      type="checkbox"
                      checked={talkingEdit.audioEnhancement.enabled}
                      onChange={(e) =>
                        setTalkingEdit((prev) =>
                          prev
                            ? {
                                ...prev,
                                audioEnhancement: {
                                  ...prev.audioEnhancement,
                                  enabled: e.target.checked,
                                },
                              }
                            : prev
                        )
                      }
                      className="h-4 w-4 accent-indigo-500"
                    />
                  </div>
                  <select
                    value={talkingEdit.audioEnhancement.preset}
                    disabled={!talkingEdit.audioEnhancement.enabled}
                    onChange={(e) =>
                      setTalkingEdit((prev) =>
                        prev
                          ? {
                              ...prev,
                              audioEnhancement: resolveClientAudioPreset(
                                e.target.value as AudioEnhancementPreset,
                                prev.audioEnhancement.enabled
                              ),
                            }
                          : prev
                      )
                    }
                    className="w-full rounded border border-zinc-800 bg-[#141416] px-2.5 py-1.5 text-xs text-zinc-100"
                  >
                    {(Object.keys(AUDIO_PRESET_LABELS) as AudioEnhancementPreset[]).map(
                      (k) => (
                        <option key={k} value={k}>
                          {AUDIO_PRESET_LABELS[k]}
                        </option>
                      )
                    )}
                  </select>

                  <div className="grid grid-cols-2 gap-1.5 text-[11px] text-zinc-300">
                    {(
                      [
                        ['noiseReduction', 'Ruído'],
                        ['hissReduction', 'Chiado'],
                        ['humReduction', 'Zumbido'],
                        ['normalize', 'Normalizar'],
                        ['compression', 'Compressor'],
                        ['voiceEq', 'EQ Voz'],
                        ['peakLimiter', 'Limiter'],
                        ['clarityBoost', 'Clareza'],
                      ] as const
                    ).map(([field, label]) => (
                      <label key={field} className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={talkingEdit.audioEnhancement[field]}
                          disabled={!talkingEdit.audioEnhancement.enabled}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setTalkingEdit((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    audioEnhancement: {
                                      ...prev.audioEnhancement,
                                      [field]: checked,
                                    },
                                  }
                                : prev
                            );
                          }}
                          className="h-3.5 w-3.5 accent-indigo-500"
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>

                  {/* Background Music */}
                  <div className="border-t border-zinc-800/80 pt-2.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-200">
                        <Music className="h-3.5 w-3.5 text-zinc-400" />
                        Música de Fundo
                      </span>
                      <input
                        type="checkbox"
                        checked={talkingEdit.backgroundMusic.enabled}
                        onChange={(e) =>
                          setTalkingEdit((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  backgroundMusic: {
                                    ...prev.backgroundMusic,
                                    enabled: e.target.checked,
                                  },
                                }
                              : prev
                          )
                        }
                        className="h-4 w-4 accent-indigo-500"
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <select
                        value={talkingEdit.backgroundMusic.trackId}
                        disabled={!talkingEdit.backgroundMusic.enabled}
                        onChange={(e) =>
                          setTalkingEdit((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  backgroundMusic: {
                                    ...prev.backgroundMusic,
                                    trackId: e.target.value,
                                    customRelativePath: undefined,
                                    customFilename: undefined,
                                  },
                                }
                              : prev
                          )
                        }
                        className="flex-1 rounded border border-zinc-800 bg-[#141416] px-2 py-1.5 text-[11px] text-zinc-100"
                      >
                        {(musicTracks.length > 0
                          ? musicTracks
                          : [
                              {
                                id: 'lofi-chill',
                                name: 'Lo-Fi Estúdio',
                                mood: 'Calmo',
                                bpm: 78,
                                durationSec: 45,
                                license: 'Royalty-Free',
                              },
                            ]
                        ).map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={!talkingEdit.backgroundMusic.enabled}
                        onClick={handleToggleMusicPreview}
                        className="rounded border border-zinc-700 px-2 py-1.5 text-[11px] text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
                        title="Ouvir trilha"
                      >
                        {previewingMusic ? (
                          <Pause className="h-3 w-3" />
                        ) : (
                          <Play className="h-3 w-3" />
                        )}
                      </button>
                      <label className="rounded border border-zinc-700 px-2 py-1.5 text-[11px] text-zinc-200 hover:bg-zinc-800 cursor-pointer">
                        <Upload className="h-3 w-3" />
                        <input
                          type="file"
                          accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void handleUploadCustomMusicEditor(f);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>
                    {uploadingCustomMusic && (
                      <p className="text-[10px] text-zinc-400">Enviando trilha...</p>
                    )}
                    {talkingEdit.backgroundMusic.customFilename && (
                      <p className="text-[10px] text-emerald-400 truncate">
                        Custom: {talkingEdit.backgroundMusic.customFilename}
                      </p>
                    )}
                    <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
                      <span>Volume</span>
                      <input
                        type="range"
                        min={0.03}
                        max={0.35}
                        step={0.01}
                        disabled={!talkingEdit.backgroundMusic.enabled}
                        value={talkingEdit.backgroundMusic.volume}
                        onChange={(e) =>
                          setTalkingEdit((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  backgroundMusic: {
                                    ...prev.backgroundMusic,
                                    volume: Number(e.target.value),
                                  },
                                }
                              : prev
                          )
                        }
                        className="flex-1 accent-indigo-500"
                      />
                      <span className="font-mono tabular-nums w-8 text-right">
                        {Math.round(talkingEdit.backgroundMusic.volume * 100)}%
                      </span>
                    </div>
                    <label className="inline-flex items-center gap-2 text-[11px] text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={talkingEdit.backgroundMusic.autoDucking}
                        disabled={!talkingEdit.backgroundMusic.enabled}
                        onChange={(e) =>
                          setTalkingEdit((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  backgroundMusic: {
                                    ...prev.backgroundMusic,
                                    autoDucking: e.target.checked,
                                  },
                                }
                              : prev
                          )
                        }
                        className="h-3.5 w-3.5 accent-indigo-500"
                      />
                      <span>Auto-ducking durante a fala</span>
                    </label>
                  </div>
                </div>

                {/* Video / Color Correction */}
                <div className="space-y-2.5 rounded-lg border border-zinc-800 bg-[#09090B] p-3">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-200">
                      <Palette className="h-3.5 w-3.5 text-zinc-400" />
                      Cor e Iluminação
                    </span>
                    <input
                      type="checkbox"
                      checked={talkingEdit.videoEnhancement.enabled}
                      onChange={(e) =>
                        setTalkingEdit((prev) =>
                          prev
                            ? {
                                ...prev,
                                videoEnhancement: {
                                  ...prev.videoEnhancement,
                                  enabled: e.target.checked,
                                },
                              }
                            : prev
                        )
                      }
                      className="h-4 w-4 accent-indigo-500"
                    />
                  </div>
                  <select
                    value={talkingEdit.videoEnhancement.preset}
                    disabled={!talkingEdit.videoEnhancement.enabled}
                    onChange={(e) =>
                      setTalkingEdit((prev) =>
                        prev
                          ? {
                              ...prev,
                              videoEnhancement: resolveClientColorPreset(
                                e.target.value as ColorEnhancementPreset,
                                prev.videoEnhancement.enabled
                              ),
                            }
                          : prev
                      )
                    }
                    className="w-full rounded border border-zinc-800 bg-[#141416] px-2.5 py-1.5 text-xs text-zinc-100"
                  >
                    {(Object.keys(COLOR_PRESET_LABELS) as ColorEnhancementPreset[]).map(
                      (k) => (
                        <option key={k} value={k}>
                          {COLOR_PRESET_LABELS[k]}
                        </option>
                      )
                    )}
                  </select>

                  {(
                    [
                      ['exposure', 'Exposição', -0.2, 0.2, 0.01],
                      ['contrast', 'Contraste', 0.85, 1.25, 0.01],
                      ['saturation', 'Saturação', 0.8, 1.3, 0.01],
                      ['temperature', 'Temperatura', -1, 1, 0.05],
                      ['sharpness', 'Nitidez', 0, 1, 0.05],
                    ] as const
                  ).map(([field, label, min, max, step]) => (
                    <label key={field} className="block space-y-0.5 text-[11px] text-zinc-400">
                      <span className="flex justify-between">
                        <span>{label}</span>
                        <span className="font-mono tabular-nums">
                          {Number(talkingEdit.videoEnhancement[field]).toFixed(2)}
                        </span>
                      </span>
                      <input
                        type="range"
                        min={min}
                        max={max}
                        step={step}
                        disabled={!talkingEdit.videoEnhancement.enabled}
                        value={talkingEdit.videoEnhancement[field]}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          setTalkingEdit((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  videoEnhancement: {
                                    ...prev.videoEnhancement,
                                    [field]: val,
                                  },
                                }
                              : prev
                          );
                        }}
                        className="w-full accent-indigo-500"
                      />
                    </label>
                  ))}
                </div>

                {/* Export Codec & Resolution */}
                <div className="grid grid-cols-2 gap-2 rounded-lg border border-zinc-800 bg-[#09090B] p-3">
                  <label className="space-y-1">
                    <span className="block text-[11px] text-zinc-400">Resolução</span>
                    <select
                      value={talkingEdit.exportSettings.resolution}
                      onChange={(e) =>
                        setTalkingEdit((prev) =>
                          prev
                            ? {
                                ...prev,
                                exportSettings: {
                                  ...prev.exportSettings,
                                  resolution: e.target.value as TalkingExportResolution,
                                },
                              }
                            : prev
                        )
                      }
                      className="w-full rounded border border-zinc-800 bg-[#141416] px-2 py-1.5 text-xs text-zinc-100"
                    >
                      <option value="720p">720p</option>
                      <option value="1080p">1080p</option>
                      <option value="4k">4K</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[11px] text-zinc-400">Codec</span>
                    <select
                      value={talkingEdit.exportSettings.codec}
                      onChange={(e) =>
                        setTalkingEdit((prev) =>
                          prev
                            ? {
                                ...prev,
                                exportSettings: {
                                  ...prev.exportSettings,
                                  codec: e.target.value as TalkingExportCodec,
                                },
                              }
                            : prev
                        )
                      }
                      className="w-full rounded border border-zinc-800 bg-[#141416] px-2 py-1.5 text-xs text-zinc-100"
                    >
                      <option value="h264">H.264</option>
                      <option value="h265">H.265</option>
                    </select>
                  </label>
                </div>
              </div>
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

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-medium text-zinc-400">
                      Modelos prontos
                    </label>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          subtitleCarouselRef.current?.scrollBy({
                            left: -200,
                            behavior: 'smooth',
                          })
                        }
                        aria-label="Estilos anteriores"
                        className="flex h-6 w-6 items-center justify-center rounded-md border border-zinc-800 bg-[#09090B] text-zinc-300 hover:border-zinc-700 hover:text-white"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          subtitleCarouselRef.current?.scrollBy({
                            left: 200,
                            behavior: 'smooth',
                          })
                        }
                        aria-label="Próximos estilos"
                        className="flex h-6 w-6 items-center justify-center rounded-md border border-zinc-800 bg-[#09090B] text-zinc-300 hover:border-zinc-700 hover:text-white"
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <div
                    ref={subtitleCarouselRef}
                    className="flex gap-2 overflow-x-auto scroll-smooth snap-x snap-mandatory pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                  >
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
                        className={`w-28 shrink-0 snap-start rounded-lg border px-2.5 py-2 text-center transition-colors ${
                          subtitleStyle.presetId === preset.id
                            ? 'border-indigo-500 bg-indigo-500/15'
                            : 'border-zinc-800 bg-[#09090B] hover:border-zinc-700'
                        }`}
                      >
                        <span
                          className="block truncate text-[11px] font-bold"
                          style={{
                            color: preset.style.highlightColor,
                          }}
                        >
                          {preset.style.uppercase ? 'LEGENDA' : 'Legenda'}
                        </span>
                        <p className="mt-1 truncate text-[11px] font-medium text-zinc-200">
                          {preset.name}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-3">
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

                  <div>
                    <div className="flex items-center justify-between text-xs text-zinc-400 mb-1.5">
                      <span>Espaçamento entre letras</span>
                      <span className="font-mono tabular-nums">
                        {(subtitleStyle.letterSpacing ?? 0).toFixed(1)}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-1}
                      max={6}
                      step={0.5}
                      value={subtitleStyle.letterSpacing ?? 0}
                      onChange={(e) =>
                        setSubtitleStyle((s) => ({
                          ...s,
                          letterSpacing: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-indigo-500"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <div className="flex items-center justify-between text-[11px] text-zinc-400 mb-1">
                        <span>Contorno</span>
                        <span className="font-mono tabular-nums">
                          {subtitleStyle.outlineWidth ?? 4}px
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={8}
                        step={1}
                        value={subtitleStyle.outlineWidth ?? 4}
                        onChange={(e) =>
                          setSubtitleStyle((s) => ({
                            ...s,
                            outlineWidth: Number(e.target.value),
                          }))
                        }
                        className="w-full accent-indigo-500"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between text-[11px] text-zinc-400 mb-1">
                        <span>Sombra</span>
                        <span className="font-mono tabular-nums">
                          {subtitleStyle.shadowDepth ?? 2}px
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={5}
                        step={1}
                        value={subtitleStyle.shadowDepth ?? 2}
                        onChange={(e) =>
                          setSubtitleStyle((s) => ({
                            ...s,
                            shadowDepth: Number(e.target.value),
                          }))
                        }
                        className="w-full accent-indigo-500"
                      />
                    </div>
                  </div>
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

                <AiEmojiPanel
                  value={aiEmojiConfig}
                  segments={clipSegments}
                  subtitlesEnabled={subtitleStyle.enabled}
                  hasAudio={Boolean(effectiveMainMedia.hasAudio)}
                  generating={generatingAiEmojis}
                  clearing={clearingAiEmojis}
                  onChange={setAiEmojiConfig}
                  onGenerate={() => void handleGenerateAiEmojis()}
                  onClearAll={() => void handleClearAiEmojis()}
                  onUpdateSegmentEmojis={handleUpdateSegmentEmojis}
                  onSeekTo={seekToAbsolute}
                />
              </>
            )}

            {inspectorTab === 'transcript' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-zinc-400">
                    Corrija qualquer palavra abaixo; tudo é salvo automaticamente e atualizado ao exportar o corte.
                  </p>
                  {speechCleanup.changes.length > 0 && (
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400 whitespace-nowrap shrink-0 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={speechCleanup.hideChangesInTranscript}
                        onChange={(e) => {
                          const next = {
                            ...speechCleanup,
                            hideChangesInTranscript: e.target.checked,
                          };
                          setSpeechCleanup(next);
                          if (clip) {
                            void api.clips
                              .update(clip.id, { speechCleanup: next })
                              .catch(() => undefined);
                          }
                        }}
                        className="h-3.5 w-3.5 accent-indigo-500"
                      />
                      <span>Ocultar alterações</span>
                    </label>
                  )}
                </div>

                {clipSegments.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-4">
                    Nenhum segmento transcrito dentro deste intervalo.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {clipSegments.map((seg) => {
                      const relSegStart = Math.max(0, seg.start - startTime);
                      const relSegEnd = Math.min(clipDuration, seg.end - startTime);
                      const segChanges =
                        !speechCleanup.hideChangesInTranscript &&
                        speechCleanup.changes.length > 0
                          ? speechCleanup.changes.filter(
                              (c) =>
                                c.originalEndSec >= relSegStart - 0.1 &&
                                c.originalStartSec <= relSegEnd + 0.1
                            )
                          : [];
                      return (
                        <div
                          key={seg.id}
                          className="rounded-lg border border-zinc-800 bg-[#09090B] p-3 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => seekToAbsolute(seg.start)}
                              className="font-mono text-[11px] text-indigo-400 hover:text-indigo-300 tabular-nums"
                            >
                              {formatTimecode(seg.start)} – {formatTimecode(seg.end)}
                            </button>
                            {segChanges.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setInspectorTab('cleanup')}
                                className="text-[10px] font-medium text-zinc-400 hover:text-zinc-200 tabular-nums"
                              >
                                {segChanges.length} alteração(ões) de fala
                              </button>
                            )}
                          </div>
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
                          {segChanges.length > 0 && (
                            <div className="space-y-1 border-t border-zinc-800/80 pt-2">
                              {segChanges.map((ch) => (
                                <div
                                  key={ch.id}
                                  className="flex items-center justify-between gap-2 rounded border border-zinc-800 bg-[#141416] px-2 py-1 text-[11px]"
                                >
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    {ch.status === 'approved' ? (
                                      <Trash2 className="h-3 w-3 shrink-0 text-red-400" />
                                    ) : ch.status === 'pending' ? (
                                      <AlertTriangle className="h-3 w-3 shrink-0 text-amber-400" />
                                    ) : (
                                      <ShieldCheck className="h-3 w-3 shrink-0 text-emerald-400" />
                                    )}
                                    <span
                                      title={ch.reason}
                                      className={`truncate ${
                                        ch.status === 'approved'
                                          ? 'line-through text-zinc-400'
                                          : 'text-zinc-200'
                                      }`}
                                    >
                                      {ch.originalText || ch.reason}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {ch.status === 'approved' ? (
                                      <button
                                        type="button"
                                        disabled={loadingCleanupAction}
                                        onClick={() => void handleSpeechCleanupAction('restore', [ch.id])}
                                        className="rounded border border-sky-500/40 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-200 hover:bg-sky-500/25"
                                      >
                                        Restaurar
                                      </button>
                                    ) : (
                                      <>
                                        <button
                                          type="button"
                                          disabled={loadingCleanupAction}
                                          onClick={() => void handleSpeechCleanupAction('approve', [ch.id])}
                                          className="rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-200 hover:bg-emerald-500/25"
                                        >
                                          Aprovar
                                        </button>
                                        {ch.status === 'pending' && (
                                          <button
                                            type="button"
                                            disabled={loadingCleanupAction}
                                            onClick={() => void handleSpeechCleanupAction('reject', [ch.id])}
                                            className="rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 text-[10px] font-medium text-zinc-300 hover:bg-zinc-700"
                                          >
                                            Rejeitar
                                          </button>
                                        )}
                                      </>
                                    )}
                                    <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
                                      {ch.status === 'approved'
                                        ? 'Removido'
                                        : ch.status === 'pending'
                                          ? 'Pendente'
                                          : ch.status === 'restored'
                                            ? 'Restaurado'
                                            : 'Preservado'}
                                    </span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
              </div>
            </div>
            )
          )}

          {/* Rightmost Vertical Studio Tool Rail */}
          <nav
            aria-label="Ferramentas do editor"
            className="flex w-full overflow-x-auto lg:w-[70px] lg:flex-col lg:overflow-y-auto lg:overflow-x-hidden items-center gap-1 bg-[#0B0B0D] px-1.5 py-2.5 shrink-0"
          >
            {(!inspectorOpen || exportSidebarOpen) && (
              <button
                type="button"
                onClick={() => {
                  setExportSidebarOpen(false);
                  setInspectorOpen(true);
                }}
                title="Abrir painel da ferramenta"
                aria-label="Abrir painel da ferramenta"
                className="mb-1 hidden lg:flex h-8 w-11 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/[0.06] hover:text-white transition-colors shrink-0 cursor-pointer"
              >
                <PanelRightOpen className="h-4 w-4" />
              </button>
            )}

            {railTools.map((tool) => {
              const Icon = tool.icon;
              const isSelected = !exportSidebarOpen && inspectorTab === tool.id && inspectorOpen;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => openInspectorTool(tool.id)}
                  title={tool.label}
                  className={`relative flex min-w-[58px] lg:w-full flex-col items-center justify-center gap-1 rounded-lg px-1 py-2 text-center transition-colors shrink-0 cursor-pointer ${
                    isSelected
                      ? 'bg-white/[0.08] text-white'
                      : 'text-zinc-500 hover:bg-white/[0.04] hover:text-zinc-200'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="text-[10px] font-medium leading-tight whitespace-nowrap">
                    {tool.label}
                  </span>
                  {tool.activeIndicator && (
                    <span
                      aria-hidden="true"
                      className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-white"
                    />
                  )}
                </button>
              );
            })}
          </nav>
        </aside>
      </div>

      {/* Bottom Full-Width Transport & Clean Multi-Track Timeline Dock */}
      <div className="border-t border-white/[0.08] bg-[#0B0B0D] shrink-0">
        {/* Vertical Resize Splitter Bar (pull timeline up/down; double-click to reset) */}
        {showTimeline && (
          <div
            role="separator"
            aria-orientation="horizontal"
            title="Arraste para cima ou para baixo para ajustar a altura da timeline (duplo clique para restaurar)"
            onDoubleClick={() => setTimelineHeightPx(DEFAULT_TIMELINE_HEIGHT_PX)}
            onPointerDown={(e) => {
              e.preventDefault();
              const handleEl = e.currentTarget;
              handleEl.setPointerCapture?.(e.pointerId);
              setResizingTimeline(true);
              const startY = e.clientY;
              const initialHeight = timelineHeightPx;
              const maxH = Math.max(280, Math.round(window.innerHeight * 0.65));

              const onMove = (mv: PointerEvent) => {
                const dy = startY - mv.clientY;
                const clamped = Math.max(
                  MIN_TIMELINE_HEIGHT_PX,
                  Math.min(maxH, Math.round(initialHeight + dy))
                );
                setTimelineHeightPx(clamped);
              };

              const onUp = (upEvt: PointerEvent) => {
                setResizingTimeline(false);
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
            }}
            className={`group flex h-2.5 w-full cursor-ns-resize items-center justify-center border-b border-white/[0.04] transition-colors select-none touch-none ${
              resizingTimeline ? 'bg-white/[0.12]' : 'hover:bg-white/[0.06]'
            }`}
          >
            <span
              className={`h-0.5 w-10 rounded-full transition-colors ${
                resizingTimeline
                  ? 'bg-white'
                  : 'bg-zinc-700 group-hover:bg-zinc-400'
              }`}
            />
          </div>
        )}

        {/* Clean Minimalist Transport Bar */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-4 py-2 border-b border-white/[0.06]">
          {/* Left Icon Controls */}
          <div className="flex items-center gap-1 min-w-0">
            <button
              type="button"
              onClick={() => setShowTimeline((prev) => !prev)}
              title={showTimeline ? 'Ocultar timeline' : 'Mostrar timeline'}
              aria-label={showTimeline ? 'Ocultar timeline' : 'Mostrar timeline'}
              className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer shrink-0"
            >
              {showTimeline ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronUp className="h-4 w-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowTrimTrack((prev) => !prev)}
              title="Mostrar/ocultar barra de recorte no vídeo original"
              aria-label="Alternar barra de recorte"
              className={`flex h-7 w-7 items-center justify-center rounded-md transition-colors cursor-pointer shrink-0 ${
                showTrimTrack
                  ? 'bg-white/[0.1] text-white'
                  : 'text-zinc-400 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <Scissors className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => {
                setPendingSequenceEdge(null);
                setReplacingOverlayId(null);
                setInspectorTab('media');
                setInspectorOpen(true);
              }}
              title="Abrir biblioteca de mídia e camadas"
              aria-label="Abrir biblioteca de mídia"
              className={`flex h-7 w-7 items-center justify-center rounded-md transition-colors cursor-pointer shrink-0 ${
                inspectorTab === 'media' && inspectorOpen
                  ? 'bg-white/[0.1] text-white'
                  : 'text-zinc-400 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => {
                setInspectorTab('mute_zones');
                setInspectorOpen(true);
              }}
              title="Silenciar ou abafar trechos com música (X → Y)"
              aria-label="Silenciar trechos de áudio"
              className={`relative flex h-7 w-7 items-center justify-center rounded-md transition-colors cursor-pointer shrink-0 ${
                inspectorTab === 'mute_zones' && inspectorOpen
                  ? 'bg-red-500/20 text-red-200'
                  : audioMuteZones.length > 0
                    ? 'text-red-300 hover:bg-white/[0.06]'
                    : 'text-zinc-400 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <VolumeX className="h-3.5 w-3.5" />
              {audioMuteZones.length > 0 && (
                <span className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-red-400" />
              )}
            </button>

            <span className="mx-1 h-4 w-px bg-white/[0.08] shrink-0" />

            <button
              type="button"
              disabled={historyCounts.undo === 0}
              onClick={handleEditorUndo}
              title="Desfazer (Ctrl+Z)"
              aria-label="Desfazer"
              className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-white/[0.06] hover:text-white disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer shrink-0"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              disabled={historyCounts.redo === 0}
              onClick={handleEditorRedo}
              title="Refazer (Ctrl+Shift+Z)"
              aria-label="Refazer"
              className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-white/[0.06] hover:text-white disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer shrink-0"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              disabled={!selectedMediaLayer && !selectedStageComponent && !selectedMuteZoneId}
              onClick={handleDuplicateSelected}
              title="Duplicar selecionado acima (Ctrl+D)"
              aria-label="Duplicar selecionado"
              className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-white/[0.06] hover:text-white disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer shrink-0"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              disabled={!selectedMediaLayer && !selectedStageComponent && !selectedMuteZoneId}
              onClick={handleDeleteSelected}
              title="Excluir item ou camada selecionada (Delete)"
              aria-label="Excluir selecionado"
              className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-white/[0.06] hover:text-red-400 disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>

            {shortcutToast && (
              <span className="ml-2 hidden md:inline-flex items-center rounded bg-white/[0.08] px-2 py-0.5 text-[10px] font-medium text-zinc-200 whitespace-nowrap">
                {shortcutToast}
              </span>
            )}

            {previewMode === 'live' && hasCachedDubbedAudio && (
              <div className="ml-2 hidden sm:flex items-center rounded-md bg-[#16161A] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setDubAbMode('original')}
                  className={`rounded px-2 py-0.5 font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    dubAbMode === 'original'
                      ? 'bg-zinc-800 text-zinc-100'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Original
                </button>
                <button
                  type="button"
                  onClick={() => setDubAbMode('dubbed')}
                  className={`rounded px-2 py-0.5 font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    dubAbMode === 'dubbed'
                      ? 'bg-white text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Dublagem ({getLanguageShortTag(voiceDubbing.targetLanguage)})
                </button>
              </div>
            )}

            {previewMode === 'live' && hasCachedEnhancedAudio && !usingDubbedAudioTrack && (
              <div className="ml-2 hidden sm:flex items-center rounded-md bg-[#16161A] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setAbAudioMode('original')}
                  className={`rounded px-2 py-0.5 font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    abAudioMode === 'original'
                      ? 'bg-zinc-800 text-zinc-100'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Original
                </button>
                <button
                  type="button"
                  onClick={() => setAbAudioMode('enhanced')}
                  className={`rounded px-2 py-0.5 font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    abAudioMode === 'enhanced'
                      ? 'bg-white text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Áudio IA
                </button>
              </div>
            )}
          </div>

          {/* Center Playback Transport & Timecode */}
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => seekToComposed(composedTimeSec - 5)}
                className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-300 hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer"
                title="Voltar 5s"
                aria-label="Voltar 5 segundos"
              >
                <SkipBack className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={togglePlay}
                title={isPlaying ? 'Pausar (Espaço)' : 'Reproduzir (Espaço)'}
                aria-label={isPlaying ? 'Pausar' : 'Reproduzir'}
                className="flex h-7 w-7 items-center justify-center rounded-md text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
              >
                {isPlaying ? (
                  <Pause className="h-4 w-4 fill-current" />
                ) : (
                  <Play className="h-4 w-4 fill-current" />
                )}
              </button>
              <button
                type="button"
                onClick={() => seekToComposed(composedTimeSec + 5)}
                className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-300 hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer"
                title="Avançar 5s"
                aria-label="Avançar 5 segundos"
              >
                <SkipForward className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="font-mono text-xs text-zinc-100 tabular-nums select-none">
              {formatTimecode(composedTimeSec)}{' '}
              <span className="text-zinc-500">
                / {formatTimecode(composedMetrics.totalDuration)}
              </span>
            </div>
          </div>

          {/* Right Layer Count & Timeline Zoom Slider */}
          <div className="flex items-center justify-end gap-3">
            {mediaOverlays.length > 0 && (
              <span className="hidden sm:inline font-mono text-[10px] text-zinc-500 tabular-nums select-none">
                {mediaOverlays.length}{' '}
                {mediaOverlays.length === 1 ? 'camada' : 'camadas'}
              </span>
            )}
            <input
              type="range"
              min={1}
              max={2.5}
              step={0.1}
              value={timelineZoom}
              onChange={(e) => setTimelineZoom(Number(e.target.value))}
              aria-label="Zoom da timeline"
              title={`Zoom da timeline (${timelineZoom.toFixed(1)}x)`}
              className="w-24 h-1 cursor-pointer accent-white bg-zinc-700 rounded-full"
            />
          </div>
        </div>

        {/* Clean Minimalist N-Layer Vertical-Scroll Multi-Track Timeline Canvas */}
        {showTimeline && (
          <div
            style={{ height: `${timelineHeightPx}px` }}
            className="overflow-y-auto overflow-x-auto bg-[#08080A] px-4 pt-0 pb-4 space-y-2.5 select-none"
          >
            {(() => {
              const totalDur = Math.max(0.5, composedMetrics.totalDuration);
              const playheadPct = Math.max(
                0,
                Math.min(100, (composedTimeSec / totalDur) * 100)
              );
              const rulerStep =
                totalDur > 90 ? 30 : totalDur > 40 ? 15 : totalDur > 16 ? 10 : 5;
              const rulerMajorMarks: number[] = [];
              for (let t = 0; t <= totalDur; t += rulerStep) {
                rulerMajorMarks.push(t);
              }
              const subStep = Math.max(1, rulerStep / 5);
              const rulerMinorMarks: number[] = [];
              for (let t = subStep; t < totalDur; t += subStep) {
                if (Math.abs(t % rulerStep) > 0.01) {
                  rulerMinorMarks.push(t);
                }
              }

              // Render top = highest Z-index foreground layer (V{N}) down to V1 above main video
              const visualOverlays = [...mediaOverlays].reverse();
              const visualMainIdx = visualOverlays.length;

              const resolveMainDropZoneFromPointer = (
                clientX: number,
                preferSwapInHeaderCol = false
              ): 'before' | 'swap' | 'after' => {
                const rowRect = mainSequenceRowRef.current?.getBoundingClientRect();
                if (!rowRect) return 'swap';
                if (preferSwapInHeaderCol && clientX < rowRect.left + 8) {
                  return 'swap';
                }
                const ratio = (clientX - rowRect.left) / Math.max(1, rowRect.width);
                if (ratio < 0.25) return 'before';
                if (ratio > 0.75) return 'after';
                return 'swap';
              };

              const startDragLayerHeader = (
                kind: 'overlay' | 'audio' | 'main',
                id: string,
                initialVisualIdx: number,
                e: React.PointerEvent<HTMLElement>
              ) => {
                e.stopPropagation();
                e.preventDefault();
                if (kind === 'main') {
                  if (visualOverlays.length === 0) return;
                  setSelectedMediaLayer(null);
                  setPreferMainLayout(true);
                  setSelectedStageComponent(null);
                } else {
                  setPreferMainLayout(false);
                  setSelectedStageComponent(null);
                  setSelectedMediaLayer({ kind, id });
                  if (kind === 'overlay') {
                    setInspectorTab((prev) => (prev === 'trim' ? 'trim' : 'media'));
                  } else {
                    setInspectorTab('media');
                  }
                  setInspectorOpen(true);
                }

                const handleEl = e.currentTarget;
                handleEl.setPointerCapture?.(e.pointerId);
                let currentTargetIdx = initialVisualIdx;
                let currentMainZone: 'before' | 'swap' | 'after' | undefined;
                setLayerDragState({ kind, id, targetVisualIdx: initialVisualIdx });

                const resolveTargetIndex = (clientY: number) => {
                  if (kind === 'audio') {
                    let bestIdx = initialVisualIdx;
                    let bestDist = Infinity;
                    audioOverlays.forEach((item, idx) => {
                      const rowEl = audioRowRefs.current[item.id];
                      if (!rowEl) return;
                      const r = rowEl.getBoundingClientRect();
                      const mid = r.top + r.height / 2;
                      const d = Math.abs(clientY - mid);
                      if (d < bestDist) {
                        bestDist = d;
                        bestIdx = idx;
                      }
                    });
                    return bestIdx;
                  }

                  let bestIdx = initialVisualIdx;
                  let bestDist = Infinity;
                  visualOverlays.forEach((item, idx) => {
                    const rowEl = layerRowRefs.current[item.id];
                    if (!rowEl) return;
                    const r = rowEl.getBoundingClientRect();
                    const mid = r.top + r.height / 2;
                    const d = Math.abs(clientY - mid);
                    if (d < bestDist) {
                      bestDist = d;
                      bestIdx = idx;
                    }
                  });
                  const mainTargetEl = mainSequenceRowRef.current ?? mainTrackRowRef.current;
                  if (mainTargetEl) {
                    const mr = mainTargetEl.getBoundingClientRect();
                    const mainMid = mr.top + mr.height / 2;
                    const mainDist = Math.abs(clientY - mainMid);
                    if (mainDist < bestDist || clientY >= mr.top) {
                      bestDist = mainDist;
                      bestIdx = visualMainIdx;
                    }
                  }
                  return bestIdx;
                };

                const onMove = (mv: PointerEvent) => {
                  const nextIdx = resolveTargetIndex(mv.clientY);
                  const nextZone =
                    kind === 'overlay' && nextIdx === visualMainIdx
                      ? resolveMainDropZoneFromPointer(mv.clientX, true)
                      : undefined;
                  if (nextIdx !== currentTargetIdx || nextZone !== currentMainZone) {
                    currentTargetIdx = nextIdx;
                    currentMainZone = nextZone;
                    setLayerDragState({
                      kind,
                      id,
                      targetVisualIdx: nextIdx,
                      mainDropZone: nextZone,
                    });
                  }
                };

                const onUp = (upEvt: PointerEvent) => {
                  window.removeEventListener('pointermove', onMove);
                  window.removeEventListener('pointerup', onUp);
                  window.removeEventListener('pointercancel', onUp);
                  setLayerDragState(null);
                  try {
                    if (handleEl.hasPointerCapture(upEvt.pointerId)) {
                      handleEl.releasePointerCapture(upEvt.pointerId);
                    }
                  } catch {
                    // ignore
                  }
                  if (currentTargetIdx !== initialVisualIdx) {
                    if (kind === 'overlay') {
                      if (currentTargetIdx === visualMainIdx) {
                        if (currentMainZone === 'before' || currentMainZone === 'after') {
                          handleJoinOverlayToMainSequence(id, currentMainZone);
                        } else {
                          handleSwapOverlayWithMain(id);
                        }
                      } else {
                        const targetActualIdx =
                          mediaOverlays.length - 1 - currentTargetIdx;
                        handleMoveOverlayLayer(id, targetActualIdx);
                      }
                    } else if (kind === 'main') {
                      if (currentTargetIdx < visualMainIdx) {
                        handleSwapMainUpToVisualIdx(currentTargetIdx);
                      }
                    } else {
                      handleMoveAudioLayer(id, currentTargetIdx);
                    }
                  }
                };

                window.addEventListener('pointermove', onMove);
                window.addEventListener('pointerup', onUp);
                window.addEventListener('pointercancel', onUp);
              };

              const startDragSequenceSegment = (
                edge: 'before' | 'after',
                segId: string,
                e: React.PointerEvent<HTMLElement>
              ) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                setPreferMainLayout(false);
                setSelectedStageComponent(null);
                setSelectedMediaLayer({
                  kind: edge === 'before' ? 'sequence_before' : 'sequence_after',
                  id: segId,
                });
                setInspectorTab((prev) => (prev === 'trim' ? 'trim' : 'media'));
                setInspectorOpen(true);

                const originX = e.clientX;
                const originY = e.clientY;
                let draggingStarted = false;
                let promoteToOverlay = false;
                let targetEdge: 'before' | 'after' = edge;
                let dropAtSec = 0;

                const onMove = (mv: PointerEvent) => {
                  if (!draggingStarted) {
                    if (
                      Math.abs(mv.clientX - originX) < 6 &&
                      Math.abs(mv.clientY - originY) < 6
                    ) {
                      return;
                    }
                    draggingStarted = true;
                  }

                  const mainRowRect = mainSequenceRowRef.current?.getBoundingClientRect();
                  const overlayTrackEl = mediaOverlayTrackRef.current;
                  if (mainRowRect && mv.clientY < mainRowRect.top - 10) {
                    promoteToOverlay = true;
                    const refRect = overlayTrackEl?.getBoundingClientRect() ?? mainRowRect;
                    const ratio = Math.max(
                      0,
                      Math.min(1, (mv.clientX - refRect.left) / Math.max(1, refRect.width))
                    );
                    dropAtSec = ratio * totalDur;
                    setMediaTrackDropEdge('overlay');
                    setLayerDragState({
                      kind: 'sequence',
                      id: segId,
                      edge,
                      targetVisualIdx: 0,
                      promoteToOverlay: true,
                    });
                  } else {
                    promoteToOverlay = false;
                    setMediaTrackDropEdge(null);
                    const centerRect = mainTrackRowRef.current?.getBoundingClientRect() ?? mainRowRect;
                    if (centerRect) {
                      const midX = centerRect.left + centerRect.width / 2;
                      targetEdge = mv.clientX < midX ? 'before' : 'after';
                    }
                    setLayerDragState({
                      kind: 'sequence',
                      id: segId,
                      edge,
                      targetVisualIdx: visualMainIdx,
                      mainDropZone: targetEdge,
                      promoteToOverlay: false,
                    });
                  }
                };

                const onUp = (upEvt: PointerEvent) => {
                  window.removeEventListener('pointermove', onMove);
                  window.removeEventListener('pointerup', onUp);
                  window.removeEventListener('pointercancel', onUp);
                  setMediaTrackDropEdge(null);
                  setLayerDragState(null);
                  if (!draggingStarted) return;

                  if (promoteToOverlay) {
                    handleMoveSequenceToOverlay(edge, segId, dropAtSec);
                    return;
                  }

                  const mainRowRect = mainSequenceRowRef.current?.getBoundingClientRect();
                  if (!mainRowRect) return;
                  if (targetEdge !== edge) {
                    handleRelocateSequenceItem(
                      edge,
                      segId,
                      targetEdge,
                      targetEdge === 'before' ? mediaSequence.before.length : mediaSequence.after.length
                    );
                  } else if (mediaSequence[edge].length > 1) {
                    const list = mediaSequence[edge];
                    const curIdx = list.findIndex((s) => s.id === segId);
                    if (curIdx >= 0) {
                      const ratio = Math.max(
                        0,
                        Math.min(1, (upEvt.clientX - mainRowRect.left) / Math.max(1, mainRowRect.width))
                      );
                      const nextIdx =
                        edge === 'before'
                          ? Math.min(list.length - 1, Math.floor(ratio * list.length * 2.5))
                          : Math.max(0, Math.min(list.length - 1, Math.floor((ratio - 0.65) * 3 * list.length)));
                      if (nextIdx !== curIdx) {
                        handleRelocateSequenceItem(edge, segId, edge, nextIdx);
                      }
                    }
                  }
                };

                window.addEventListener('pointermove', onMove);
                window.addEventListener('pointerup', onUp);
                window.addEventListener('pointercancel', onUp);
              };

              const startDragMainSegment = (e: React.PointerEvent<HTMLElement>) => {
                if (e.button !== 0 || visualOverlays.length === 0) return;
                const originX = e.clientX;
                const originY = e.clientY;
                let active = false;
                let targetVisualIdx = visualMainIdx;

                const onMove = (mv: PointerEvent) => {
                  if (!active) {
                    if (Math.abs(mv.clientY - originY) < 18 && Math.abs(mv.clientX - originX) < 18) {
                      return;
                    }
                    if (originY - mv.clientY < 18) return;
                    active = true;
                  }

                  let bestIdx = visualMainIdx;
                  let bestDist = Infinity;
                  visualOverlays.forEach((item, idx) => {
                    const rowEl = layerRowRefs.current[item.id];
                    if (!rowEl) return;
                    const r = rowEl.getBoundingClientRect();
                    const mid = r.top + r.height / 2;
                    const dist = Math.abs(mv.clientY - mid);
                    if (dist < bestDist) {
                      bestDist = dist;
                      bestIdx = idx;
                    }
                  });
                  if (mainSequenceRowRef.current) {
                    const mr = mainSequenceRowRef.current.getBoundingClientRect();
                    const mainMid = mr.top + mr.height / 2;
                    const mainDist = Math.abs(mv.clientY - mainMid);
                    if (mainDist < bestDist) {
                      bestIdx = visualMainIdx;
                    }
                  }
                  targetVisualIdx = bestIdx;
                  setLayerDragState({
                    kind: 'main',
                    id: '__main__',
                    targetVisualIdx: bestIdx,
                  });
                };

                const onUp = () => {
                  window.removeEventListener('pointermove', onMove);
                  window.removeEventListener('pointerup', onUp);
                  window.removeEventListener('pointercancel', onUp);
                  if (active) {
                    setLayerDragState(null);
                    if (targetVisualIdx < visualMainIdx) {
                      handleSwapMainUpToVisualIdx(targetVisualIdx);
                    }
                  }
                };

                window.addEventListener('pointermove', onMove);
                window.addEventListener('pointerup', onUp);
                window.addEventListener('pointercancel', onUp);
              };

              return (
                <div
                  style={{ width: `${Math.round(timelineZoom * 100)}%`, minWidth: '100%' }}
                  className="mx-auto space-y-1.5"
                >
                  {/* Sticky Time Ruler Row (stays pinned on vertical scroll, supports drag-scrub) */}
                  <div className="sticky top-0 z-30 flex items-center gap-2 bg-[#08080A]/95 pt-2 pb-1 backdrop-blur-xs">
                    <div className="w-[56px] shrink-0" />
                    <div
                      onPointerDown={(e) => {
                        const rulerEl = e.currentTarget;
                        rulerEl.setPointerCapture?.(e.pointerId);
                        const scrubToClientX = (clientX: number) => {
                          const rect = rulerEl.getBoundingClientRect();
                          const ratio = Math.max(
                            0,
                            Math.min(1, (clientX - rect.left) / Math.max(1, rect.width))
                          );
                          seekToComposed(ratio * totalDur);
                        };
                        scrubToClientX(e.clientX);
                        const onMove = (mv: PointerEvent) => scrubToClientX(mv.clientX);
                        const onUp = (upEvt: PointerEvent) => {
                          window.removeEventListener('pointermove', onMove);
                          window.removeEventListener('pointerup', onUp);
                          window.removeEventListener('pointercancel', onUp);
                          try {
                            if (rulerEl.hasPointerCapture(upEvt.pointerId)) {
                              rulerEl.releasePointerCapture(upEvt.pointerId);
                            }
                          } catch {
                            // ignore
                          }
                        };
                        window.addEventListener('pointermove', onMove);
                        window.addEventListener('pointerup', onUp);
                        window.addEventListener('pointercancel', onUp);
                      }}
                      className="relative h-6 flex-1 min-w-0 cursor-pointer select-none"
                    >
                      {rulerMajorMarks.map((sec) => {
                        const pct = (sec / totalDur) * 100;
                        return (
                          <span
                            key={`maj-${sec}`}
                            style={{ left: `${pct}%` }}
                            className={`absolute top-0 font-mono text-[10px] leading-none text-zinc-500 tabular-nums ${
                              sec === 0 ? 'translate-x-0' : '-translate-x-1/2'
                            }`}
                          >
                            {Math.round(sec)}
                          </span>
                        );
                      })}
                      {rulerMinorMarks.map((sec) => (
                        <span
                          key={`min-${sec}`}
                          style={{ left: `${(sec / totalDur) * 100}%` }}
                          className="absolute top-[15px] h-0.5 w-0.5 -translate-x-1/2 rounded-full bg-zinc-700"
                        />
                      ))}
                      <span
                        style={{ left: `${playheadPct}%` }}
                        className="pointer-events-none absolute top-3.5 -translate-x-1/2 h-2.5 w-2.5 rounded-full bg-white shadow"
                      />
                    </div>
                  </div>

                  {/* Aligned 2-Column Tracks Frame: [Mute & Layer Grips] | [N Layers + Layout + Filmstrip + Playhead] */}
                  <div className="flex items-stretch gap-2">
                    {/* Left Track Controls (Grip + Sound Mute Toggle, no Main/V1/V2/A1 badges) */}
                    <div className="flex w-[56px] shrink-0 flex-col justify-between gap-1.5">
                      <div className="flex flex-col gap-1.5">
                        {visualOverlays.length > 0 ? (
                          visualOverlays.map((ov, vIdx) => {
                            const isSel =
                              selectedMediaLayer?.kind === 'overlay' &&
                              selectedMediaLayer.id === ov.id;
                            const isDragging =
                              layerDragState?.kind === 'overlay' &&
                              layerDragState.id === ov.id;
                            const isImage = ov.kind === 'image';
                            const isMuted = isImage || ov.muted;
                            return (
                              <div key={`vhdr-${ov.id}`} className="flex flex-col gap-0.5">
                                <div className="h-[18px]" />
                                <div
                                  className={`flex h-9 w-full items-center justify-between gap-0.5 rounded-md px-1 transition-colors ${
                                    isDragging
                                      ? 'bg-white text-zinc-950'
                                      : isSel
                                        ? 'bg-[#26262C] text-white ring-1 ring-white/35'
                                        : 'bg-[#141418] text-zinc-400 hover:bg-[#1E1E24] hover:text-zinc-200'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onPointerDown={(e) =>
                                      startDragLayerHeader('overlay', ov.id, vIdx, e)
                                    }
                                    title={`${ov.originalFilename} — arraste para reordenar ou juntar na timeline principal`}
                                    aria-label={`Reordenar ${ov.originalFilename}`}
                                    className="flex h-full flex-1 items-center justify-center cursor-grab active:cursor-grabbing opacity-60 hover:opacity-100"
                                  >
                                    <GripVertical className="h-3.5 w-3.5 shrink-0" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isImage}
                                    onPointerDown={(e) => e.stopPropagation()}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (isImage) return;
                                      pushEditorSnapshot();
                                      handleUpdateOverlay(ov.id, { muted: !ov.muted });
                                    }}
                                    title={
                                      isImage
                                        ? 'Imagem sem faixa de áudio'
                                        : isMuted
                                          ? 'Ativar som da timeline'
                                          : 'Silenciar som da timeline'
                                    }
                                    aria-label={
                                      isImage
                                        ? 'Imagem sem faixa de áudio'
                                        : isMuted
                                          ? 'Ativar som da timeline'
                                          : 'Silenciar som da timeline'
                                    }
                                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded transition-colors ${
                                      isImage
                                        ? 'opacity-30 cursor-not-allowed text-zinc-500'
                                        : isDragging
                                          ? 'text-zinc-900 hover:bg-black/10 cursor-pointer'
                                          : isMuted
                                            ? 'text-red-400 hover:bg-white/[0.08] cursor-pointer'
                                            : 'text-zinc-200 hover:bg-white/[0.08] hover:text-white cursor-pointer'
                                    }`}
                                  >
                                    {isMuted ? (
                                      <VolumeX className="h-3.5 w-3.5" />
                                    ) : (
                                      <Volume2 className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                </div>
                              </div>
                            );
                          })
                        ) : (
                          <div
                            className={
                              mediaTrackDropEdge === 'overlay' ||
                              layerDragState?.promoteToOverlay
                                ? 'h-9'
                                : 'h-3'
                            }
                          />
                        )}

                        {audioOverlays.length > 0 ? (
                          audioOverlays.map((ao, aIdx) => {
                            const isSel =
                              selectedMediaLayer?.kind === 'audio' &&
                              selectedMediaLayer.id === ao.id;
                            const isDragging =
                              layerDragState?.kind === 'audio' &&
                              layerDragState.id === ao.id;
                            const isMuted = Boolean(ao.muted);
                            return (
                              <div
                                key={`ahdr-${ao.id}`}
                                className={`flex h-6 w-full items-center justify-between gap-0.5 rounded-md px-1 transition-colors ${
                                  isDragging
                                    ? 'bg-emerald-300 text-zinc-950'
                                    : isSel
                                      ? 'bg-emerald-950/80 text-emerald-100 ring-1 ring-white/35'
                                      : 'bg-[#141418] text-emerald-400/80 hover:bg-[#1A2421] hover:text-emerald-200'
                                }`}
                              >
                                <button
                                  type="button"
                                  onPointerDown={(e) =>
                                    startDragLayerHeader('audio', ao.id, aIdx, e)
                                  }
                                  title={`${ao.originalFilename} — arraste para reordenar`}
                                  aria-label={`Reordenar ${ao.originalFilename}`}
                                  className="flex h-full flex-1 items-center justify-center cursor-grab active:cursor-grabbing opacity-65 hover:opacity-100"
                                >
                                  <GripVertical className="h-3 w-3 shrink-0" />
                                </button>
                                <button
                                  type="button"
                                  onPointerDown={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    pushEditorSnapshot();
                                    handleUpdateAudioOverlay(ao.id, { muted: !ao.muted });
                                  }}
                                  title={
                                    isMuted
                                      ? 'Ativar som da faixa de áudio'
                                      : 'Silenciar faixa de áudio'
                                  }
                                  aria-label={
                                    isMuted
                                      ? 'Ativar som da faixa de áudio'
                                      : 'Silenciar faixa de áudio'
                                  }
                                  className={`flex h-5 w-6 shrink-0 items-center justify-center rounded transition-colors cursor-pointer ${
                                    isDragging
                                      ? 'text-zinc-900 hover:bg-black/10'
                                      : isMuted
                                        ? 'text-red-400 hover:bg-white/[0.08]'
                                        : 'text-emerald-300 hover:bg-white/[0.08] hover:text-emerald-100'
                                  }`}
                                >
                                  {isMuted ? (
                                    <VolumeX className="h-3 w-3" />
                                  ) : (
                                    <Volume2 className="h-3 w-3" />
                                  )}
                                </button>
                              </div>
                            );
                          })
                        ) : mediaTrackDropEdge === 'audio' ? (
                          <div className="h-6" />
                        ) : null}

                        {(audioMuteZones.length > 0 || inspectorTab === 'mute_zones') && (
                          <div className="flex h-6 w-full items-center justify-between gap-0.5 rounded-md bg-[#141418] px-1 text-red-300">
                            <span
                              title="Trechos silenciados / abafados (X → Y)"
                              className="flex h-full flex-1 items-center justify-center opacity-80"
                            >
                              <VolumeX className="h-3 w-3 shrink-0" />
                            </span>
                            <button
                              type="button"
                              onClick={() => handleAddAudioMuteZoneAtCursor('mute')}
                              title="Mutar trecho no cursor (X → Y)"
                              aria-label="Adicionar trecho mutado"
                              className="flex h-5 w-6 shrink-0 items-center justify-center rounded text-zinc-200 hover:bg-white/[0.08] hover:text-white cursor-pointer"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </div>
                        )}

                        <div className="h-[18px]" />
                      </div>

                      {/* Main Track Header Control (Drag Grip + Mute Sound Icon, no Main badge) */}
                      <div
                        className={`flex h-16 w-full items-center justify-between gap-0.5 rounded-md px-1 transition-colors ${
                          layerDragState?.kind === 'main'
                            ? 'bg-white text-zinc-950'
                            : activeLayoutTarget.kind === 'main' &&
                                (effectiveMainMedia.isSwapped || mediaOverlays.length > 0)
                              ? 'bg-[#26262C] text-white ring-1 ring-white/35'
                              : 'bg-[#141418] text-zinc-300 hover:bg-[#1E1E24] hover:text-white'
                        }`}
                      >
                        <button
                          type="button"
                          onPointerDown={(e) =>
                            startDragLayerHeader('main', '__main__', visualMainIdx, e)
                          }
                          onClick={() => {
                            setSelectedStageComponent(null);
                            setSelectedMediaLayer(null);
                            setPreferMainLayout(true);
                            setInspectorTab('trim');
                            setInspectorOpen(true);
                          }}
                          title={
                            visualOverlays.length > 0
                              ? `${effectiveMainMedia.originalFilename} — arraste para cima para mover de camada`
                              : effectiveMainMedia.originalFilename
                          }
                          aria-label={effectiveMainMedia.originalFilename}
                          className={`flex h-full flex-1 items-center justify-center opacity-60 hover:opacity-100 ${
                            visualOverlays.length > 0
                              ? 'cursor-grab active:cursor-grabbing'
                              : 'cursor-pointer'
                          }`}
                        >
                          <GripVertical className="h-3.5 w-3.5 shrink-0" />
                        </button>
                        <button
                          type="button"
                          disabled={effectiveMainMedia.kind === 'image'}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleMainMute();
                          }}
                          title={
                            effectiveMainMedia.kind === 'image'
                              ? 'Imagem sem faixa de áudio'
                              : effectiveMainMedia.muted
                                ? 'Ativar som da timeline principal'
                                : 'Silenciar som da timeline principal'
                          }
                          aria-label={
                            effectiveMainMedia.kind === 'image'
                              ? 'Imagem sem faixa de áudio'
                              : effectiveMainMedia.muted
                                ? 'Ativar som da timeline principal'
                                : 'Silenciar som da timeline principal'
                          }
                          className={`flex h-7 w-6 shrink-0 items-center justify-center rounded transition-colors ${
                            effectiveMainMedia.kind === 'image'
                              ? 'opacity-30 cursor-not-allowed text-zinc-500'
                              : layerDragState?.kind === 'main'
                                ? 'text-zinc-900 hover:bg-black/10 cursor-pointer'
                                : effectiveMainMedia.muted
                                  ? 'text-red-400 hover:bg-white/[0.08] cursor-pointer'
                                  : 'text-zinc-200 hover:bg-white/[0.08] hover:text-white cursor-pointer'
                          }`}
                        >
                          {effectiveMainMedia.kind === 'image' ||
                          effectiveMainMedia.muted ? (
                            <VolumeX className="h-3.5 w-3.5" />
                          ) : (
                            <Volume2 className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Center Synchronized Multi-Track Container + Single Unified Playhead */}
                    <div className="relative flex-1 min-w-0 flex flex-col gap-1.5">
                      {/* N Individual Video/Image Overlay Layer Rows */}
                      {visualOverlays.length > 0 ? (
                        <div
                          ref={mediaOverlayTrackRef}
                          onDragOver={(e) => {
                            if (e.dataTransfer.types.includes(MEDIA_DND_MIME)) {
                              e.preventDefault();
                              setMediaTrackDropEdge('overlay');
                            }
                          }}
                          onDragLeave={() => {
                            if (mediaTrackDropEdge === 'overlay') setMediaTrackDropEdge(null);
                          }}
                          onDrop={(e) => {
                            setMediaTrackDropEdge(null);
                            const dropped = parseDraggedMediaItem(e.dataTransfer);
                            if (!dropped) return;
                            e.preventDefault();
                            const rect = e.currentTarget.getBoundingClientRect();
                            const ratio = Math.max(
                              0,
                              Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))
                            );
                            if (dropped.kind === 'audio') {
                              handleAddAudioOverlayFromLibrary(dropped, ratio * totalDur);
                              return;
                            }
                            handleAddOverlayFromLibrary(dropped, 'overlay', ratio * totalDur);
                          }}
                          className={`flex flex-col gap-1.5 rounded-md transition-colors ${
                            mediaTrackDropEdge === 'overlay' ||
                            layerDragState?.promoteToOverlay
                              ? 'ring-1 ring-dashed ring-white/50 bg-white/[0.04]'
                              : ''
                          }`}
                        >
                          {visualOverlays.map((ov, vIdx) => {
                            const leftPct = Math.max(
                              0,
                              Math.min(99, (ov.startSec / totalDur) * 100)
                            );
                            const widthPct = Math.max(
                              3,
                              Math.min(
                                100 - leftPct,
                                ((ov.endSec - ov.startSec) / totalDur) * 100
                              )
                            );
                            const isSel =
                              selectedMediaLayer?.kind === 'overlay' &&
                              selectedMediaLayer.id === ov.id;
                            const isDragOrigin =
                              layerDragState?.kind === 'overlay' &&
                              layerDragState.id === ov.id;
                            const isMainDropTargetOnLayer =
                              layerDragState?.kind === 'main' &&
                              layerDragState.targetVisualIdx === vIdx;
                            const isDropTargetAbove =
                              isMainDropTargetOnLayer ||
                              (layerDragState?.kind === 'overlay' &&
                                layerDragState.id !== ov.id &&
                                layerDragState.targetVisualIdx === vIdx &&
                                visualOverlays.findIndex((o) => o.id === layerDragState.id) >
                                  vIdx);
                            const isDropTargetBelow =
                              layerDragState?.kind === 'overlay' &&
                              layerDragState.id !== ov.id &&
                              layerDragState.targetVisualIdx === vIdx &&
                              visualOverlays.findIndex((o) => o.id === layerDragState.id) <
                                vIdx;

                            const libItem = mediaLibraryItems.find(
                              (it) =>
                                it.id === ov.libraryItemId ||
                                it.relativePath === ov.relativePath
                            );
                            const thumb =
                              ov.kind === 'image'
                                ? getMediaLibraryAssetUrl(ov.relativePath, media.id)
                                : getThumbnailUrl(libItem?.thumbnailRelativePath);

                            const startDragOverlaySegment = (
                              mode: 'move' | 'start' | 'end',
                              e: React.PointerEvent<HTMLElement>
                            ) => {
                              e.stopPropagation();
                              setPreferMainLayout(false);
                              setSelectedStageComponent(null);
                              setSelectedMediaLayer({ kind: 'overlay', id: ov.id });
                              setInspectorTab((prev) => (prev === 'trim' ? 'trim' : 'media'));
                              setInspectorOpen(true);
                              const trackEl = mediaOverlayTrackRef.current;
                              if (!trackEl) return;
                              const rect = trackEl.getBoundingClientRect();
                              const originX = e.clientX;
                              const originY = e.clientY;
                              const origStart = ov.startSec;
                              const origEnd = ov.endSec;
                              const span = Math.max(0.4, origEnd - origStart);
                              let didPushUndo = false;
                              let verticalMode = false;
                              let targetVisualIdx = vIdx;
                              let targetMainZone: 'before' | 'swap' | 'after' | undefined;

                              // Collect magnetic snap anchors (edges of other segments, main cut boundaries, playhead)
                              const snapThresholdSec = Math.min(
                                0.6,
                                (10 / Math.max(1, rect.width)) * totalDur
                              );
                              const snapTargets: number[] = [
                                0,
                                totalDur,
                                composedMetrics.mainStartSec,
                                composedMetrics.mainEndSec,
                                composedTimeSec,
                              ];
                              mediaOverlays.forEach((other) => {
                                if (other.id === ov.id) return;
                                snapTargets.push(other.startSec, other.endSec);
                              });

                              const applySnap = (
                                candidateStart: number,
                                candidateEnd: number,
                                snapKind: 'move' | 'start' | 'end'
                              ): { start: number; end: number; guide: number | null } => {
                                let bestDelta = Infinity;
                                let bestGuide: number | null = null;
                                if (snapKind === 'move' || snapKind === 'start') {
                                  for (const t of snapTargets) {
                                    const d = Math.abs(candidateStart - t);
                                    if (d < snapThresholdSec && d < Math.abs(bestDelta)) {
                                      bestDelta = t - candidateStart;
                                      bestGuide = t;
                                    }
                                  }
                                }
                                if (snapKind === 'move' || snapKind === 'end') {
                                  for (const t of snapTargets) {
                                    const d = Math.abs(candidateEnd - t);
                                    if (d < snapThresholdSec && d < Math.abs(bestDelta)) {
                                      bestDelta = t - candidateEnd;
                                      bestGuide = t;
                                    }
                                  }
                                }
                                if (bestGuide === null || !Number.isFinite(bestDelta)) {
                                  return { start: candidateStart, end: candidateEnd, guide: null };
                                }
                                if (snapKind === 'move') {
                                  const nextS = Math.max(
                                    0,
                                    Math.min(totalDur - span, candidateStart + bestDelta)
                                  );
                                  return { start: nextS, end: nextS + span, guide: bestGuide };
                                }
                                if (snapKind === 'start') {
                                  const nextS = Math.max(
                                    0,
                                    Math.min(candidateEnd - 0.4, candidateStart + bestDelta)
                                  );
                                  return { start: nextS, end: candidateEnd, guide: bestGuide };
                                }
                                const nextE = Math.max(
                                  candidateStart + 0.4,
                                  Math.min(totalDur, candidateEnd + bestDelta)
                                );
                                return { start: candidateStart, end: nextE, guide: bestGuide };
                              };

                              const onMove = (mv: PointerEvent) => {
                                if (!didPushUndo) {
                                  pushEditorSnapshot();
                                  didPushUndo = true;
                                }
                                if (
                                  mode === 'move' &&
                                  visualOverlays.length >= 1 &&
                                  !verticalMode &&
                                  Math.abs(mv.clientY - originY) > 18
                                ) {
                                  verticalMode = true;
                                }
                                if (verticalMode) {
                                  setTimelineSnapGuideSec(null);
                                  let bestIdx = vIdx;
                                  let bestDist = Infinity;
                                  visualOverlays.forEach((item, idx) => {
                                    const rowEl = layerRowRefs.current[item.id];
                                    if (!rowEl) return;
                                    const r = rowEl.getBoundingClientRect();
                                    const mid = r.top + r.height / 2;
                                    const dist = Math.abs(mv.clientY - mid);
                                    if (dist < bestDist) {
                                      bestDist = dist;
                                      bestIdx = idx;
                                    }
                                  });
                                  const mainTargetEl =
                                    mainSequenceRowRef.current ?? mainTrackRowRef.current;
                                  if (mainTargetEl) {
                                    const mr = mainTargetEl.getBoundingClientRect();
                                    const mainMid = mr.top + mr.height / 2;
                                    const mainDist = Math.abs(mv.clientY - mainMid);
                                    if (mainDist < bestDist || mv.clientY >= mr.top) {
                                      bestDist = mainDist;
                                      bestIdx = visualMainIdx;
                                    }
                                  }
                                  targetVisualIdx = bestIdx;
                                  targetMainZone =
                                    bestIdx === visualMainIdx
                                      ? resolveMainDropZoneFromPointer(mv.clientX, false)
                                      : undefined;
                                  setLayerDragState({
                                    kind: 'overlay',
                                    id: ov.id,
                                    targetVisualIdx: bestIdx,
                                    mainDropZone: targetMainZone,
                                  });
                                  return;
                                }

                                const dSec =
                                  ((mv.clientX - originX) / Math.max(1, rect.width)) *
                                  totalDur;
                                if (mode === 'move') {
                                  const rawStart = Math.max(
                                    0,
                                    Math.min(totalDur - span, origStart + dSec)
                                  );
                                  const snapped = applySnap(rawStart, rawStart + span, 'move');
                                  setTimelineSnapGuideSec(snapped.guide);
                                  handleUpdateOverlay(ov.id, {
                                    startSec: Number(snapped.start.toFixed(2)),
                                    endSec: Number(snapped.end.toFixed(2)),
                                  });
                                } else if (mode === 'start') {
                                  const rawStart = Math.max(
                                    0,
                                    Math.min(origEnd - 0.4, origStart + dSec)
                                  );
                                  const snapped = applySnap(rawStart, origEnd, 'start');
                                  setTimelineSnapGuideSec(snapped.guide);
                                  handleUpdateOverlay(ov.id, {
                                    startSec: Number(snapped.start.toFixed(2)),
                                  });
                                } else {
                                  const rawEnd = Math.max(
                                    origStart + 0.4,
                                    Math.min(totalDur, origEnd + dSec)
                                  );
                                  const snapped = applySnap(origStart, rawEnd, 'end');
                                  setTimelineSnapGuideSec(snapped.guide);
                                  handleUpdateOverlay(ov.id, {
                                    endSec: Number(snapped.end.toFixed(2)),
                                  });
                                }
                              };

                              const onUp = () => {
                                window.removeEventListener('pointermove', onMove);
                                window.removeEventListener('pointerup', onUp);
                                window.removeEventListener('pointercancel', onUp);
                                setTimelineSnapGuideSec(null);
                                if (verticalMode) {
                                  setLayerDragState(null);
                                  if (targetVisualIdx === visualMainIdx) {
                                    if (
                                      targetMainZone === 'before' ||
                                      targetMainZone === 'after'
                                    ) {
                                      handleJoinOverlayToMainSequence(
                                        ov.id,
                                        targetMainZone
                                      );
                                    } else {
                                      handleSwapOverlayWithMain(ov.id);
                                    }
                                  } else if (targetVisualIdx !== vIdx) {
                                    const targetActualIdx =
                                      mediaOverlays.length - 1 - targetVisualIdx;
                                    handleMoveOverlayLayer(ov.id, targetActualIdx);
                                  }
                                }
                              };
                              window.addEventListener('pointermove', onMove);
                              window.addEventListener('pointerup', onUp);
                              window.addEventListener('pointercancel', onUp);
                            };

                            const overlayLayoutLabel = getTimelineOverlayLayoutLabel(ov);
                            const isLayoutSelected =
                              activeLayoutTarget.kind === 'overlay' &&
                              activeLayoutTarget.overlay.id === ov.id &&
                              inspectorTab === 'trim' &&
                              inspectorOpen;

                            return (
                              <div
                                key={ov.id}
                                ref={(el) => {
                                  layerRowRefs.current[ov.id] = el;
                                }}
                                className={`flex flex-col gap-0.5 ${
                                  isDropTargetAbove
                                    ? 'border-t-2 border-white'
                                    : isDropTargetBelow
                                      ? 'border-b-2 border-white'
                                      : ''
                                } ${isDragOrigin ? 'opacity-70' : ''}`}
                              >
                                {/* Independent Per-Layer Layout Strip */}
                                <div className="relative h-[18px] w-full">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setPreferMainLayout(false);
                                      setSelectedStageComponent(null);
                                      setSelectedMediaLayer({
                                        kind: 'overlay',
                                        id: ov.id,
                                      });
                                      setInspectorTab('trim');
                                      setInspectorOpen(true);
                                    }}
                                    style={{
                                      left: `${leftPct}%`,
                                      width: `${Math.max(widthPct, 12)}%`,
                                      maxWidth: `${100 - leftPct}%`,
                                    }}
                                    title={`${overlayLayoutLabel} — clique para editar o layout independente desta timeline`}
                                    className={`absolute inset-y-0 truncate rounded-[4px] px-2 text-left text-[10px] font-medium transition-colors cursor-pointer ${
                                      isLayoutSelected
                                        ? 'bg-white text-zinc-950'
                                        : isSel
                                          ? 'bg-[#282830] text-zinc-100 ring-1 ring-white/25'
                                          : 'bg-[#1E1E22] text-zinc-400 hover:bg-[#27272D] hover:text-zinc-200'
                                    }`}
                                  >
                                    {overlayLayoutLabel}
                                  </button>
                                </div>
                                <div className="relative h-9 w-full rounded-md bg-[#111114]/80">
                                  <div
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setPreferMainLayout(false);
                                      setSelectedStageComponent(null);
                                      setSelectedMediaLayer({ kind: 'overlay', id: ov.id });
                                      setInspectorTab((prev) =>
                                        prev === 'trim' ? 'trim' : 'media'
                                      );
                                      setInspectorOpen(true);
                                      seekToComposed(ov.startSec);
                                    }}
                                    onPointerDown={(e) => startDragOverlaySegment('move', e)}
                                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                                    title={`${ov.originalFilename} (${ov.startSec.toFixed(1)}s–${ov.endSec.toFixed(1)}s)`}
                                    className={`group absolute inset-y-0 overflow-hidden rounded-md bg-[#18181C] cursor-grab active:cursor-grabbing ${
                                      isSel
                                        ? 'ring-2 ring-white'
                                        : 'ring-1 ring-white/15 hover:ring-white/45'
                                    }`}
                                  >
                                    {thumb ? (
                                      <div
                                        className="h-full w-full bg-repeat-x bg-center pointer-events-none"
                                        style={{
                                          backgroundImage: `url(${thumb})`,
                                          backgroundSize: 'auto 100%',
                                        }}
                                      />
                                    ) : (
                                      <div className="flex h-full w-full items-center justify-center">
                                        <ImageIcon className="h-3.5 w-3.5 text-zinc-400" />
                                      </div>
                                    )}
                                    <div
                                      onPointerDown={(e) =>
                                        startDragOverlaySegment('start', e)
                                      }
                                      className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize bg-white/50 opacity-0 group-hover:opacity-100"
                                    />
                                    <div
                                      onPointerDown={(e) =>
                                        startDragOverlaySegment('end', e)
                                      }
                                      className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize bg-white/50 opacity-0 group-hover:opacity-100"
                                    />
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div
                          ref={mediaOverlayTrackRef}
                          onDragOver={(e) => {
                            if (e.dataTransfer.types.includes(MEDIA_DND_MIME)) {
                              e.preventDefault();
                              setMediaTrackDropEdge('overlay');
                            }
                          }}
                          onDragLeave={() => {
                            if (mediaTrackDropEdge === 'overlay') setMediaTrackDropEdge(null);
                          }}
                          onDrop={(e) => {
                            setMediaTrackDropEdge(null);
                            const dropped = parseDraggedMediaItem(e.dataTransfer);
                            if (!dropped) return;
                            e.preventDefault();
                            const rect = e.currentTarget.getBoundingClientRect();
                            const ratio = Math.max(
                              0,
                              Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))
                            );
                            if (dropped.kind === 'audio') {
                              handleAddAudioOverlayFromLibrary(dropped, ratio * totalDur);
                              return;
                            }
                            handleAddOverlayFromLibrary(dropped, 'overlay', ratio * totalDur);
                          }}
                          className={`relative flex w-full items-center justify-center select-none transition-all ${
                            mediaTrackDropEdge === 'overlay' ||
                            layerDragState?.promoteToOverlay
                              ? 'h-9 rounded-lg border border-dashed border-white/50 bg-white/[0.04]'
                              : 'h-3'
                          }`}
                        >
                          {(mediaTrackDropEdge === 'overlay' ||
                            layerDragState?.promoteToOverlay) && (
                            <span className="pointer-events-none text-[10px] font-medium text-zinc-200">
                              Soltar como camada acima
                            </span>
                          )}
                        </div>
                      )}

                      {/* N Individual Audio Overlay Strips */}
                      {(audioOverlays.length > 0 || mediaTrackDropEdge === 'audio') && (
                        <div
                          ref={mediaAudioTrackRef}
                          onDragOver={(e) => {
                            if (e.dataTransfer.types.includes(MEDIA_DND_MIME)) {
                              e.preventDefault();
                              setMediaTrackDropEdge('audio');
                            }
                          }}
                          onDragLeave={() => {
                            if (mediaTrackDropEdge === 'audio') setMediaTrackDropEdge(null);
                          }}
                          onDrop={(e) => {
                            setMediaTrackDropEdge(null);
                            const dropped = parseDraggedMediaItem(e.dataTransfer);
                            if (!dropped || dropped.kind !== 'audio') return;
                            e.preventDefault();
                            const rect = e.currentTarget.getBoundingClientRect();
                            const ratio = Math.max(
                              0,
                              Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))
                            );
                            handleAddAudioOverlayFromLibrary(dropped, ratio * totalDur);
                          }}
                          className={`flex flex-col gap-1.5 rounded-md ${
                            mediaTrackDropEdge === 'audio'
                              ? 'ring-1 ring-emerald-400/50 bg-emerald-500/10'
                              : ''
                          }`}
                        >
                          {audioOverlays.length === 0 ? (
                            <div className="h-6 w-full rounded-md bg-emerald-500/10" />
                          ) : (
                            audioOverlays.map((ao, aIdx) => {
                              const leftPct = Math.max(
                                0,
                                Math.min(99, (ao.startSec / totalDur) * 100)
                              );
                              const widthPct = Math.max(
                                3,
                                Math.min(
                                  100 - leftPct,
                                  ((ao.endSec - ao.startSec) / totalDur) * 100
                                )
                              );
                              const isSel =
                                selectedMediaLayer?.kind === 'audio' &&
                                selectedMediaLayer.id === ao.id;
                              const isDropAbove =
                                layerDragState?.kind === 'audio' &&
                                layerDragState.id !== ao.id &&
                                layerDragState.targetVisualIdx === aIdx &&
                                audioOverlays.findIndex((x) => x.id === layerDragState.id) >
                                  aIdx;
                              const isDropBelow =
                                layerDragState?.kind === 'audio' &&
                                layerDragState.id !== ao.id &&
                                layerDragState.targetVisualIdx === aIdx &&
                                audioOverlays.findIndex((x) => x.id === layerDragState.id) <
                                  aIdx;

                              const startDragAudioSegment = (
                                mode: 'move' | 'start' | 'end',
                                e: React.PointerEvent<HTMLElement>
                              ) => {
                                e.stopPropagation();
                                setSelectedStageComponent(null);
                                setSelectedMediaLayer({ kind: 'audio', id: ao.id });
                                setInspectorTab('media');
                                setInspectorOpen(true);
                                const trackEl = mediaAudioTrackRef.current;
                                if (!trackEl) return;
                                const rect = trackEl.getBoundingClientRect();
                                const originX = e.clientX;
                                const origStart = ao.startSec;
                                const origEnd = ao.endSec;
                                const span = Math.max(0.4, origEnd - origStart);
                                let didPushUndo = false;

                                const onMove = (mv: PointerEvent) => {
                                  if (!didPushUndo) {
                                    pushEditorSnapshot();
                                    didPushUndo = true;
                                  }
                                  const dSec =
                                    ((mv.clientX - originX) / Math.max(1, rect.width)) *
                                    totalDur;
                                  if (mode === 'move') {
                                    const nextStart = Math.max(
                                      0,
                                      Math.min(totalDur - span, origStart + dSec)
                                    );
                                    handleUpdateAudioOverlay(ao.id, {
                                      startSec: Number(nextStart.toFixed(2)),
                                      endSec: Number((nextStart + span).toFixed(2)),
                                    });
                                  } else if (mode === 'start') {
                                    const nextStart = Math.max(
                                      0,
                                      Math.min(origEnd - 0.4, origStart + dSec)
                                    );
                                    handleUpdateAudioOverlay(ao.id, {
                                      startSec: Number(nextStart.toFixed(2)),
                                    });
                                  } else {
                                    const nextEnd = Math.max(
                                      origStart + 0.4,
                                      Math.min(totalDur, origEnd + dSec)
                                    );
                                    handleUpdateAudioOverlay(ao.id, {
                                      endSec: Number(nextEnd.toFixed(2)),
                                    });
                                  }
                                };
                                const onUp = () => {
                                  window.removeEventListener('pointermove', onMove);
                                  window.removeEventListener('pointerup', onUp);
                                  window.removeEventListener('pointercancel', onUp);
                                };
                                window.addEventListener('pointermove', onMove);
                                window.addEventListener('pointerup', onUp);
                                window.addEventListener('pointercancel', onUp);
                              };

                              return (
                                <div
                                  key={ao.id}
                                  ref={(el) => {
                                    audioRowRefs.current[ao.id] = el;
                                  }}
                                  className={`relative h-6 w-full overflow-hidden rounded-md bg-[#121216] ${
                                    isDropAbove
                                      ? 'border-t-2 border-emerald-400'
                                      : isDropBelow
                                        ? 'border-b-2 border-emerald-400'
                                        : ''
                                  }`}
                                >
                                  <div
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedStageComponent(null);
                                      setSelectedMediaLayer({ kind: 'audio', id: ao.id });
                                      setInspectorTab('media');
                                      setInspectorOpen(true);
                                      seekToComposed(ao.startSec);
                                    }}
                                    onPointerDown={(e) => startDragAudioSegment('move', e)}
                                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                                    className={`group absolute inset-y-0.5 flex items-center gap-1 overflow-hidden rounded px-2 cursor-grab active:cursor-grabbing ${
                                      isSel
                                        ? 'bg-emerald-600/40 ring-1 ring-white'
                                        : 'bg-emerald-950/65 hover:bg-emerald-900/60'
                                    } ${ao.muted ? 'opacity-50' : ''}`}
                                  >
                                    <Music className="h-3 w-3 text-emerald-300 shrink-0" />
                                    <span className="truncate text-[10px] text-emerald-100">
                                      {ao.originalFilename}
                                    </span>
                                    <div
                                      onPointerDown={(e) =>
                                        startDragAudioSegment('start', e)
                                      }
                                      className="absolute inset-y-0 left-0 w-1 cursor-ew-resize bg-white/50 opacity-0 group-hover:opacity-100"
                                    />
                                    <div
                                      onPointerDown={(e) =>
                                        startDragAudioSegment('end', e)
                                      }
                                      className="absolute inset-y-0 right-0 w-1 cursor-ew-resize bg-white/50 opacity-0 group-hover:opacity-100"
                                    />
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>
                      )}

                      {/* Audio Mute / Muffle Zones Strip (Manual X -> Y copyright masking) */}
                      {(audioMuteZones.length > 0 || inspectorTab === 'mute_zones') && (
                        <div
                          ref={muteZonesTrackRef}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedMediaLayer(null);
                            setSelectedStageComponent(null);
                            setInspectorTab('mute_zones');
                            setInspectorOpen(true);
                            const rect = e.currentTarget.getBoundingClientRect();
                            const ratio = Math.max(
                              0,
                              Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))
                            );
                            seekToComposed(ratio * totalDur);
                          }}
                          title="Trechos mutados / abafados — clique para posicionar o cursor ou arraste as bordas"
                          className="relative h-6 w-full overflow-hidden rounded-md bg-[#121216] ring-1 ring-white/[0.06]"
                        >
                          {audioMuteZones.length === 0 ? (
                            <div className="flex h-full items-center justify-center pointer-events-none">
                              <span className="text-[10px] text-zinc-500">
                                Clique em + à esquerda ou &ldquo;Mutar aqui (X→Y)&rdquo; para marcar um trecho
                              </span>
                            </div>
                          ) : (
                            audioMuteZones.map((zone) => {
                              const leftPct = Math.max(
                                0,
                                Math.min(99, (zone.startSec / totalDur) * 100)
                              );
                              const widthPct = Math.max(
                                2.2,
                                Math.min(
                                  100 - leftPct,
                                  ((zone.endSec - zone.startSec) / totalDur) * 100
                                )
                              );
                              const isSel = selectedMuteZoneId === zone.id;
                              const isMuffle = zone.mode === 'muffle';

                              const startDragMuteZone = (
                                dragMode: 'move' | 'start' | 'end',
                                e: React.PointerEvent<HTMLElement>
                              ) => {
                                e.stopPropagation();
                                setSelectedStageComponent(null);
                                setSelectedMediaLayer(null);
                                setSelectedMuteZoneId(zone.id);
                                setInspectorTab('mute_zones');
                                setInspectorOpen(true);
                                const trackEl = muteZonesTrackRef.current;
                                if (!trackEl) return;
                                const rect = trackEl.getBoundingClientRect();
                                const originX = e.clientX;
                                const origStart = zone.startSec;
                                const origEnd = zone.endSec;
                                const span = Math.max(0.25, origEnd - origStart);
                                let didPushUndo = false;

                                const snapThresholdSec = Math.min(
                                  0.5,
                                  (8 / Math.max(1, rect.width)) * totalDur
                                );
                                const snapTargets: number[] = [
                                  0,
                                  totalDur,
                                  composedMetrics.mainStartSec,
                                  composedMetrics.mainEndSec,
                                  composedTimeSec,
                                ];
                                audioMuteZones.forEach((other) => {
                                  if (other.id === zone.id) return;
                                  snapTargets.push(other.startSec, other.endSec);
                                });

                                const snapEdge = (val: number): { val: number; guide: number | null } => {
                                  let bestDelta = Infinity;
                                  let bestGuide: number | null = null;
                                  for (const t of snapTargets) {
                                    const d = Math.abs(val - t);
                                    if (d < snapThresholdSec && d < Math.abs(bestDelta)) {
                                      bestDelta = t - val;
                                      bestGuide = t;
                                    }
                                  }
                                  return bestGuide !== null
                                    ? { val: bestGuide, guide: bestGuide }
                                    : { val, guide: null };
                                };

                                const onMove = (mv: PointerEvent) => {
                                  if (!didPushUndo) {
                                    pushEditorSnapshot();
                                    didPushUndo = true;
                                  }
                                  const dSec =
                                    ((mv.clientX - originX) / Math.max(1, rect.width)) *
                                    totalDur;
                                  if (dragMode === 'move') {
                                    const rawStart = Math.max(
                                      0,
                                      Math.min(totalDur - span, origStart + dSec)
                                    );
                                    const sSnap = snapEdge(rawStart);
                                    const eSnap = snapEdge(rawStart + span);
                                    let finalStart = rawStart;
                                    let guide: number | null = null;
                                    if (sSnap.guide !== null) {
                                      finalStart = Math.max(0, Math.min(totalDur - span, sSnap.val));
                                      guide = sSnap.guide;
                                    } else if (eSnap.guide !== null) {
                                      finalStart = Math.max(0, Math.min(totalDur - span, eSnap.val - span));
                                      guide = eSnap.guide;
                                    }
                                    setTimelineSnapGuideSec(guide);
                                    handleUpdateAudioMuteZone(zone.id, {
                                      startSec: Number(finalStart.toFixed(2)),
                                      endSec: Number((finalStart + span).toFixed(2)),
                                    });
                                  } else if (dragMode === 'start') {
                                    const rawStart = Math.max(
                                      0,
                                      Math.min(origEnd - 0.15, origStart + dSec)
                                    );
                                    const snapped = snapEdge(rawStart);
                                    const nextStart = Math.max(
                                      0,
                                      Math.min(origEnd - 0.15, snapped.val)
                                    );
                                    setTimelineSnapGuideSec(snapped.guide);
                                    const nextSpan = origEnd - nextStart;
                                    handleUpdateAudioMuteZone(zone.id, {
                                      startSec: Number(nextStart.toFixed(2)),
                                      fadeSec: Number(
                                        Math.min(zone.fadeSec ?? 0.2, nextSpan / 2).toFixed(2)
                                      ),
                                    });
                                  } else {
                                    const rawEnd = Math.max(
                                      origStart + 0.15,
                                      Math.min(totalDur, origEnd + dSec)
                                    );
                                    const snapped = snapEdge(rawEnd);
                                    const nextEnd = Math.max(
                                      origStart + 0.15,
                                      Math.min(totalDur, snapped.val)
                                    );
                                    setTimelineSnapGuideSec(snapped.guide);
                                    const nextSpan = nextEnd - origStart;
                                    handleUpdateAudioMuteZone(zone.id, {
                                      endSec: Number(nextEnd.toFixed(2)),
                                      fadeSec: Number(
                                        Math.min(zone.fadeSec ?? 0.2, nextSpan / 2).toFixed(2)
                                      ),
                                    });
                                  }
                                };

                                const onUp = () => {
                                  window.removeEventListener('pointermove', onMove);
                                  window.removeEventListener('pointerup', onUp);
                                  window.removeEventListener('pointercancel', onUp);
                                  setTimelineSnapGuideSec(null);
                                };
                                window.addEventListener('pointermove', onMove);
                                window.addEventListener('pointerup', onUp);
                                window.addEventListener('pointercancel', onUp);
                              };

                              return (
                                <div
                                  key={zone.id}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedStageComponent(null);
                                    setSelectedMediaLayer(null);
                                    setSelectedMuteZoneId(zone.id);
                                    setInspectorTab('mute_zones');
                                    setInspectorOpen(true);
                                    seekToComposed(zone.startSec);
                                  }}
                                  onPointerDown={(e) => startDragMuteZone('move', e)}
                                  style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                                  title={`${isMuffle ? 'Abafado' : 'Mudo'}: ${zone.startSec.toFixed(1)}s → ${zone.endSec.toFixed(1)}s`}
                                  className={`group absolute inset-y-0.5 flex items-center gap-1 overflow-hidden rounded px-1.5 cursor-grab active:cursor-grabbing ${
                                    isMuffle
                                      ? isSel
                                        ? 'bg-amber-500/45 ring-1 ring-white text-amber-50'
                                        : 'bg-amber-500/25 border border-amber-400/50 text-amber-100 hover:bg-amber-500/35'
                                      : isSel
                                        ? 'bg-red-500/45 ring-1 ring-white text-red-50'
                                        : 'bg-red-500/25 border border-red-400/50 text-red-100 hover:bg-red-500/35'
                                  }`}
                                >
                                  <VolumeX className="h-3 w-3 shrink-0 opacity-90" />
                                  <span className="truncate font-mono text-[10px] tabular-nums">
                                    {zone.label?.trim()
                                      ? zone.label
                                      : `${zone.startSec.toFixed(1)}–${zone.endSec.toFixed(1)}s`}
                                  </span>
                                  <div
                                    onPointerDown={(e) => startDragMuteZone('start', e)}
                                    className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize bg-white/60 opacity-0 group-hover:opacity-100"
                                  />
                                  <div
                                    onPointerDown={(e) => startDragMuteZone('end', e)}
                                    className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize bg-white/60 opacity-0 group-hover:opacity-100"
                                  />
                                </div>
                              );
                            })
                          )}
                        </div>
                      )}

                      {/* Layout Strip (flat matte pills directly above main filmstrip) */}
                      <div className="flex items-center gap-1">
                        {composedMetrics.beforeSegments.map((seg) => {
                          const isSeqLayoutSelected =
                            activeLayoutTarget.kind === 'sequence' &&
                            activeLayoutTarget.edge === 'before' &&
                            activeLayoutTarget.item.id === seg.item.id &&
                            inspectorTab === 'trim' &&
                            inspectorOpen;
                          return (
                            <button
                              key={seg.item.id}
                              type="button"
                              onClick={() => {
                                setPreferMainLayout(false);
                                setSelectedStageComponent(null);
                                setSelectedMediaLayer({
                                  kind: 'sequence_before',
                                  id: seg.item.id,
                                });
                                setInspectorTab('trim');
                                setInspectorOpen(true);
                              }}
                              style={{
                                width: `${(seg.durationSec / totalDur) * 100}%`,
                              }}
                              title={`Layout de abertura: ${getTimelineSequenceLayoutLabel(seg.item)}`}
                              className={`h-[18px] truncate rounded-[4px] px-2 text-left text-[10px] font-medium transition-colors cursor-pointer ${
                                isSeqLayoutSelected
                                  ? 'bg-white text-zinc-950'
                                  : 'bg-[#1E1E22] text-zinc-400 hover:bg-[#27272D] hover:text-zinc-200'
                              }`}
                            >
                              {getTimelineSequenceLayoutLabel(seg.item)}
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedStageComponent(null);
                            setSelectedMediaLayer(null);
                            setPreferMainLayout(true);
                            setInspectorTab('trim');
                            setInspectorOpen(true);
                          }}
                          style={{
                            width: `${(clipDuration / totalDur) * 100}%`,
                          }}
                          title="Clique para ajustar o layout do vídeo principal"
                          className={`h-[18px] truncate rounded-[4px] px-2 text-left text-[10px] font-medium transition-colors cursor-pointer ${
                            activeLayoutTarget.kind === 'main' &&
                            inspectorTab === 'trim' &&
                            inspectorOpen
                              ? 'bg-white text-zinc-950'
                              : 'bg-[#1E1E22] text-zinc-400 hover:bg-[#27272D] hover:text-zinc-200'
                          }`}
                        >
                          {framingMode === 'smart_layout'
                            ? 'Smart Layout'
                            : framingMode === 'split_screen'
                              ? 'Tela Dividida'
                              : effectiveMainCrop
                                ? 'Crop Manual'
                                : framingMode === 'manual'
                                  ? 'Posição Manual'
                                  : 'Centralizado'}
                        </button>
                        {composedMetrics.afterSegments.map((seg) => {
                          const isSeqLayoutSelected =
                            activeLayoutTarget.kind === 'sequence' &&
                            activeLayoutTarget.edge === 'after' &&
                            activeLayoutTarget.item.id === seg.item.id &&
                            inspectorTab === 'trim' &&
                            inspectorOpen;
                          return (
                            <button
                              key={seg.item.id}
                              type="button"
                              onClick={() => {
                                setPreferMainLayout(false);
                                setSelectedStageComponent(null);
                                setSelectedMediaLayer({
                                  kind: 'sequence_after',
                                  id: seg.item.id,
                                });
                                setInspectorTab('trim');
                                setInspectorOpen(true);
                              }}
                              style={{
                                width: `${(seg.durationSec / totalDur) * 100}%`,
                              }}
                              title={`Layout de encerramento: ${getTimelineSequenceLayoutLabel(seg.item)}`}
                              className={`h-[18px] truncate rounded-[4px] px-2 text-left text-[10px] font-medium transition-colors cursor-pointer ${
                                isSeqLayoutSelected
                                  ? 'bg-white text-zinc-950'
                                  : 'bg-[#1E1E22] text-zinc-400 hover:bg-[#27272D] hover:text-zinc-200'
                              }`}
                            >
                              {getTimelineSequenceLayoutLabel(seg.item)}
                            </button>
                          );
                        })}
                      </div>

                      {/* Main Filmstrip Sequence Track (Before + Main Clip + After) — Supports Drag-to-Join */}
                      <div
                        ref={mainSequenceRowRef}
                        onDragOver={(e) => {
                          if (!e.dataTransfer.types.includes(MEDIA_DND_MIME)) return;
                          e.preventDefault();
                          const rect = e.currentTarget.getBoundingClientRect();
                          const ratio = (e.clientX - rect.left) / Math.max(1, rect.width);
                          if (ratio < 0.25) {
                            setMediaTrackDropEdge('before');
                          } else if (ratio > 0.75) {
                            setMediaTrackDropEdge('after');
                          } else {
                            setMediaTrackDropEdge('overlay');
                          }
                        }}
                        onDragLeave={() => {
                          if (
                            mediaTrackDropEdge === 'before' ||
                            mediaTrackDropEdge === 'after' ||
                            mediaTrackDropEdge === 'overlay'
                          ) {
                            setMediaTrackDropEdge(null);
                          }
                        }}
                        onDrop={(e) => {
                          setMediaTrackDropEdge(null);
                          const dropped = parseDraggedMediaItem(e.dataTransfer);
                          if (!dropped) return;
                          e.preventDefault();
                          const rect = e.currentTarget.getBoundingClientRect();
                          const ratio = Math.max(
                            0,
                            Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))
                          );
                          if (dropped.kind === 'audio') {
                            handleAddAudioOverlayFromLibrary(dropped, ratio * totalDur);
                            return;
                          }
                          if (ratio < 0.25) {
                            handleAddSequenceFromLibrary(dropped, 'before');
                          } else if (ratio > 0.75) {
                            handleAddSequenceFromLibrary(dropped, 'after');
                          } else {
                            handleAddOverlayFromLibrary(dropped, 'overlay', ratio * totalDur);
                          }
                        }}
                        onClick={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          const ratio = Math.max(
                            0,
                            Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))
                          );
                          seekToComposed(ratio * totalDur);
                        }}
                        className="relative flex h-16 w-full cursor-pointer select-none items-stretch gap-1"
                      >
                        {composedMetrics.beforeSegments.map((seg) => {
                          const widthPct = (seg.durationSec / totalDur) * 100;
                          const isSel =
                            selectedMediaLayer?.kind === 'sequence_before' &&
                            selectedMediaLayer.id === seg.item.id;
                          const isDraggingSeq =
                            layerDragState?.kind === 'sequence' &&
                            layerDragState.id === seg.item.id;
                          const libItem = mediaLibraryItems.find(
                            (it) =>
                              it.id === seg.item.libraryItemId ||
                              it.relativePath === seg.item.relativePath
                          );
                          const thumb =
                            seg.item.kind === 'image'
                              ? getMediaLibraryAssetUrl(seg.item.relativePath, media.id)
                              : getThumbnailUrl(libItem?.thumbnailRelativePath);
                          return (
                            <div
                              key={seg.item.id}
                              onPointerDown={(e) =>
                                startDragSequenceSegment('before', seg.item.id, e)
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                setPreferMainLayout(false);
                                setSelectedStageComponent(null);
                                setSelectedMediaLayer({
                                  kind: 'sequence_before',
                                  id: seg.item.id,
                                });
                                setInspectorTab((prev) =>
                                  prev === 'trim' ? 'trim' : 'media'
                                );
                                setInspectorOpen(true);
                                seekToComposed(seg.startSec);
                              }}
                              style={{ width: `${widthPct}%` }}
                              title={`${seg.item.originalFilename} (${seg.durationSec.toFixed(1)}s) — arraste para cima para mover de camada ou para a direita para juntar ao final`}
                              className={`relative h-full shrink-0 overflow-hidden rounded-lg bg-[#18181C] cursor-grab active:cursor-grabbing ${
                                isDraggingSeq
                                  ? 'opacity-60 ring-2 ring-white/60'
                                  : isSel
                                    ? 'ring-2 ring-white'
                                    : 'ring-1 ring-white/[0.12] hover:ring-white/40'
                              }`}
                            >
                              {thumb ? (
                                <div
                                  className="h-full w-full bg-repeat-x bg-center pointer-events-none"
                                  style={{
                                    backgroundImage: `url(${thumb})`,
                                    backgroundSize: 'auto 100%',
                                  }}
                                />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center text-zinc-400">
                                  <Film className="h-4 w-4" />
                                </div>
                              )}
                              {seg.item.kind === 'video' && (
                                <div
                                  aria-hidden="true"
                                  className="pointer-events-none absolute inset-x-0 bottom-0 h-3 bg-black/55"
                                  style={{
                                    backgroundImage:
                                      'repeating-linear-gradient(90deg, rgba(255,255,255,0.45) 0 1.5px, transparent 1.5px 4px)',
                                    maskImage:
                                      'linear-gradient(to top, rgba(0,0,0,0.85), rgba(0,0,0,0.15))',
                                  }}
                                />
                              )}
                            </div>
                          );
                        })}

                        {/* Primary Clip Filmstrip Segment */}
                        <div
                          ref={mainTrackRowRef}
                          onPointerDown={startDragMainSegment}
                          onClick={() => {
                            setSelectedStageComponent({ kind: 'main' });
                            setSelectedMediaLayer(null);
                            setPreferMainLayout(true);
                            setInspectorTab('trim');
                            setInspectorOpen(true);
                          }}
                          style={{
                            width: `${(clipDuration / totalDur) * 100}%`,
                          }}
                          className={`relative h-full min-w-[20%] flex-1 overflow-hidden rounded-lg bg-[#141417] ${
                            layerDragState?.kind === 'overlay' &&
                            layerDragState.targetVisualIdx === visualMainIdx &&
                            layerDragState.mainDropZone === 'swap'
                              ? 'ring-2 ring-white bg-white/10'
                              : layerDragState?.kind === 'main'
                                ? 'opacity-65 ring-1 ring-white/30'
                                : activeLayoutTarget.kind === 'main' &&
                                    (mediaOverlays.length > 0 ||
                                      hasSequenceMedia ||
                                      effectiveMainMedia.isSwapped)
                                  ? 'ring-2 ring-white/40'
                                  : 'ring-1 ring-white/[0.14]'
                          }`}
                        >
                          {(clipFilmstripFrames.length > 0 ? clipFilmstripFrames : filmstripFrames)
                            .length > 0 ? (
                            <div className="flex h-full w-full">
                              {(clipFilmstripFrames.length > 0
                                ? clipFilmstripFrames
                                : filmstripFrames
                              ).map((frameUrl, idx) => (
                                <img
                                  key={`${frameUrl}-${idx}`}
                                  src={frameUrl}
                                  alt={`Frame ${idx + 1}`}
                                  draggable={false}
                                  className="h-full min-w-0 flex-1 object-cover pointer-events-none"
                                />
                              ))}
                            </div>
                          ) : effectiveMainMedia.thumbnailRelativePath ? (
                            <div
                              className="h-full w-full bg-repeat-x bg-center opacity-75"
                              style={{
                                backgroundImage: `url(${getThumbnailUrl(effectiveMainMedia.thumbnailRelativePath)})`,
                                backgroundSize: 'auto 100%',
                              }}
                            />
                          ) : (
                            <div className="h-full w-full bg-zinc-900" />
                          )}
                          {/* Subtle Audio Waveform Strip Along Bottom */}
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-x-0 bottom-0 h-3.5 bg-black/50"
                            style={{
                              backgroundImage:
                                'repeating-linear-gradient(90deg, rgba(255,255,255,0.45) 0 1.5px, transparent 1.5px 4px)',
                              maskImage:
                                'linear-gradient(to top, rgba(0,0,0,0.9), rgba(0,0,0,0.2))',
                            }}
                          />
                        </div>

                        {composedMetrics.afterSegments.map((seg) => {
                          const widthPct = (seg.durationSec / totalDur) * 100;
                          const isSel =
                            selectedMediaLayer?.kind === 'sequence_after' &&
                            selectedMediaLayer.id === seg.item.id;
                          const isDraggingSeq =
                            layerDragState?.kind === 'sequence' &&
                            layerDragState.id === seg.item.id;
                          const libItem = mediaLibraryItems.find(
                            (it) =>
                              it.id === seg.item.libraryItemId ||
                              it.relativePath === seg.item.relativePath
                          );
                          const thumb =
                            seg.item.kind === 'image'
                              ? getMediaLibraryAssetUrl(seg.item.relativePath, media.id)
                              : getThumbnailUrl(libItem?.thumbnailRelativePath);
                          return (
                            <div
                              key={seg.item.id}
                              onPointerDown={(e) =>
                                startDragSequenceSegment('after', seg.item.id, e)
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                setPreferMainLayout(false);
                                setSelectedStageComponent(null);
                                setSelectedMediaLayer({
                                  kind: 'sequence_after',
                                  id: seg.item.id,
                                });
                                setInspectorTab((prev) =>
                                  prev === 'trim' ? 'trim' : 'media'
                                );
                                setInspectorOpen(true);
                                seekToComposed(seg.startSec);
                              }}
                              style={{ width: `${widthPct}%` }}
                              title={`${seg.item.originalFilename} (${seg.durationSec.toFixed(1)}s) — arraste para cima para mover de camada ou para a esquerda para juntar no início`}
                              className={`relative h-full shrink-0 overflow-hidden rounded-lg bg-[#18181C] cursor-grab active:cursor-grabbing ${
                                isDraggingSeq
                                  ? 'opacity-60 ring-2 ring-white/60'
                                  : isSel
                                    ? 'ring-2 ring-white'
                                    : 'ring-1 ring-white/[0.12] hover:ring-white/40'
                              }`}
                            >
                              {thumb ? (
                                <div
                                  className="h-full w-full bg-repeat-x bg-center pointer-events-none"
                                  style={{
                                    backgroundImage: `url(${thumb})`,
                                    backgroundSize: 'auto 100%',
                                  }}
                                />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center text-zinc-400">
                                  <Film className="h-4 w-4" />
                                </div>
                              )}
                              {seg.item.kind === 'video' && (
                                <div
                                  aria-hidden="true"
                                  className="pointer-events-none absolute inset-x-0 bottom-0 h-3 bg-black/55"
                                  style={{
                                    backgroundImage:
                                      'repeating-linear-gradient(90deg, rgba(255,255,255,0.45) 0 1.5px, transparent 1.5px 4px)',
                                    maskImage:
                                      'linear-gradient(to top, rgba(0,0,0,0.85), rgba(0,0,0,0.15))',
                                  }}
                                />
                              )}
                            </div>
                          );
                        })}

                        {/* Visual Drag-to-Join Drop Indicators on Main Row */}
                        {(mediaTrackDropEdge === 'before' ||
                          (layerDragState?.targetVisualIdx === visualMainIdx &&
                            layerDragState.mainDropZone === 'before' &&
                            layerDragState.edge !== 'before')) && (
                          <div className="pointer-events-none absolute inset-y-0 left-0 z-10 flex w-24 items-center justify-start rounded-l-lg border-l-2 border-white bg-gradient-to-r from-white/25 to-transparent pl-2">
                            <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-zinc-950 shadow">
                              Juntar início
                            </span>
                          </div>
                        )}
                        {(mediaTrackDropEdge === 'after' ||
                          (layerDragState?.targetVisualIdx === visualMainIdx &&
                            layerDragState.mainDropZone === 'after' &&
                            layerDragState.edge !== 'after')) && (
                          <div className="pointer-events-none absolute inset-y-0 right-0 z-10 flex w-24 items-center justify-end rounded-r-lg border-r-2 border-white bg-gradient-to-l from-white/25 to-transparent pr-2">
                            <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-zinc-950 shadow">
                              Juntar fim
                            </span>
                          </div>
                        )}
                        {layerDragState?.kind === 'overlay' &&
                          layerDragState.targetVisualIdx === visualMainIdx &&
                          layerDragState.mainDropZone === 'swap' && (
                            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-lg bg-white/10">
                              <span className="rounded bg-white px-2 py-0.5 text-[10px] font-semibold text-zinc-950 shadow">
                                Trocar principal
                              </span>
                            </div>
                          )}
                      </div>

                      {/* Magnetic Snap Guide Across All Tracks */}
                      {timelineSnapGuideSec !== null && (
                        <div
                          className="pointer-events-none absolute top-0 bottom-0 z-15 w-[1px] bg-amber-300/90 shadow-[0_0_6px_rgba(252,211,77,0.75)]"
                          style={{
                            left: `${Math.max(0, Math.min(100, (timelineSnapGuideSec / totalDur) * 100))}%`,
                          }}
                        />
                      )}

                      {/* Single Continuous Unified Playhead Across All N Tracks */}
                      <div
                        className="pointer-events-none absolute top-0 bottom-0 z-20 w-[1.5px] bg-white shadow-[0_0_8px_rgba(255,255,255,0.75)]"
                        style={{ left: `${playheadPct}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Source Video Trim Bar (toggled via Scissors icon in transport bar) */}
            {showTrimTrack && effectiveMainMedia.kind === 'video' && (
              <div className="space-y-1 border-t border-white/[0.06] pt-2">
                <div className="flex items-center justify-between text-[10px] text-zinc-400">
                  <span className="font-medium text-zinc-400">
                    {effectiveMainMedia.isSwapped
                      ? `Recorte na Main (${effectiveMainMedia.originalFilename})`
                      : 'Recorte no vídeo original'}
                  </span>
                  <span className="font-mono tabular-nums text-zinc-500">
                    {formatTimecode(startTime)} – {formatTimecode(endTime)} / {formatTimecode(effectiveMainDurationSec)}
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
                    seekToAbsolute(ratio * effectiveMainDurationSec);
                  }}
                  className="relative h-9 w-full cursor-pointer select-none rounded-lg border border-white/[0.1] bg-[#0D0D10]"
                >
                  <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-lg">
                    {filmstripFrames.length > 0 ? (
                      <div className="flex h-full w-full divide-x divide-black/30">
                        {filmstripFrames.map((frameUrl, idx) => (
                          <img
                            key={frameUrl}
                            src={frameUrl}
                            alt={`Frame ${idx + 1}`}
                            draggable={false}
                            className="h-full min-w-0 flex-1 object-cover"
                          />
                        ))}
                      </div>
                    ) : effectiveMainMedia.thumbnailRelativePath ? (
                      <div
                        className="h-full w-full bg-repeat-x bg-center opacity-50"
                        style={{
                          backgroundImage: `url(${getThumbnailUrl(effectiveMainMedia.thumbnailRelativePath)})`,
                          backgroundSize: 'auto 100%',
                        }}
                      />
                    ) : (
                      <div className="h-full w-full bg-gradient-to-r from-zinc-900 via-zinc-800/50 to-zinc-900" />
                    )}

                    <div
                      className="absolute inset-y-0 left-0 bg-black/70"
                      style={{ width: `${fullStartPct}%` }}
                    />
                    <div
                      className="absolute inset-y-0 right-0 bg-black/70"
                      style={{ width: `${Math.max(0, 100 - fullEndPct)}%` }}
                    />
                  </div>

                  <div
                    className="absolute top-0 bottom-0 bg-white/10 border-y-2 border-white/80"
                    style={{
                      left: `${fullStartPct}%`,
                      width: `${Math.max(1, fullEndPct - fullStartPct)}%`,
                    }}
                  >
                    <div
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        setDraggingHandle('start');
                      }}
                      className="absolute -left-1.5 top-0 bottom-0 w-3 cursor-ew-resize rounded-l bg-white flex items-center justify-center shadow"
                      title="Arrastar início do corte"
                    >
                      <span className="h-4 w-0.5 bg-zinc-950 rounded" />
                    </div>

                    <div
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        setDraggingHandle('end');
                      }}
                      className="absolute -right-1.5 top-0 bottom-0 w-3 cursor-ew-resize rounded-r bg-white flex items-center justify-center shadow"
                      title="Arrastar fim do corte"
                    >
                      <span className="h-4 w-0.5 bg-zinc-950 rounded" />
                    </div>
                  </div>

                  <div
                    className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_8px_rgba(255,255,255,0.75)]"
                    style={{
                      left: `${
                        fullStartPct +
                        (relPlayhead / 100) * Math.max(0.5, fullEndPct - fullStartPct)
                      }%`,
                    }}
                  >
                    <span className="absolute -top-1 left-1/2 -translate-x-1/2 h-2 w-2 rotate-45 bg-white" />
                  </div>
                </div>
              </div>
            )}

            {talkingEdit && inspectorTab === 'talking' && (
              <div className="space-y-1.5 border-t border-white/[0.06] pt-2">
                <div className="flex items-center justify-between text-[11px] text-zinc-400">
                  <span className="font-medium text-zinc-300">
                    Timeline multipista (5 faixas)
                  </span>
                  <span className="font-mono tabular-nums text-zinc-500">
                    {talkingEdit.smartCuts.cutCount} cortes · -
                    {talkingEdit.smartCuts.savedSec.toFixed(1)}s economizados
                  </span>
                </div>

                {/* Track 1: Vídeo & Cortes */}
                <div className="flex items-center gap-2 text-[10px]">
                  <span className="w-24 shrink-0 text-zinc-400">Vídeo &amp; Cortes</span>
                  <div className="relative h-5 flex-1 overflow-hidden rounded bg-[#0D0D10] border border-white/[0.07]">
                    {talkingEdit.smartCuts.segments.map((seg) => {
                      const left = (seg.start / clipDuration) * 100;
                      const width = Math.max(
                        0.8,
                        ((seg.end - seg.start) / clipDuration) * 100
                      );
                      const isCut = seg.kind !== 'keep';
                      return (
                        <button
                          key={seg.id}
                          type="button"
                          onClick={() => {
                            seekToAbsolute(startTime + seg.start);
                          }}
                          title={`${seg.reason} (${seg.start.toFixed(1)}s–${seg.end.toFixed(1)}s)`}
                          style={{ left: `${left}%`, width: `${width}%` }}
                          className={`absolute top-0.5 bottom-0.5 rounded-sm ${
                            isCut
                              ? seg.approved
                                ? 'bg-red-500/75 border border-red-400/60'
                                : 'bg-amber-500/45 border border-amber-400/50'
                              : 'bg-zinc-500/40'
                          }`}
                        />
                      );
                    })}
                    <div
                      className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-white"
                      style={{ left: `${relPlayhead}%` }}
                    />
                  </div>
                </div>

                {/* Track 2: Áudio & Música */}
                <div className="flex items-center gap-2 text-[10px]">
                  <span className="w-24 shrink-0 text-zinc-400">Áudio &amp; Música</span>
                  <div className="relative h-5 flex-1 overflow-hidden rounded bg-[#0D0D10] border border-white/[0.07] flex items-center px-2">
                    <span className="truncate font-mono text-[9px] text-emerald-300/90">
                      {talkingEdit.audioEnhancement.enabled
                        ? AUDIO_PRESET_LABELS[talkingEdit.audioEnhancement.preset]
                        : 'Voz Original'}
                      {talkingEdit.backgroundMusic.enabled
                        ? ` + Música (${Math.round(talkingEdit.backgroundMusic.volume * 100)}%${talkingEdit.backgroundMusic.autoDucking ? ' · Ducking' : ''})`
                        : ''}
                    </span>
                    <div
                      className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-white"
                      style={{ left: `${relPlayhead}%` }}
                    />
                  </div>
                </div>

                {/* Track 3: Legendas */}
                <div className="flex items-center gap-2 text-[10px]">
                  <span className="w-24 shrink-0 text-zinc-400">Legendas</span>
                  <div className="relative h-5 flex-1 overflow-hidden rounded bg-[#0D0D10] border border-white/[0.07]">
                    {subtitleStyle.enabled &&
                      clipSegments.map((seg) => {
                        const relS = Math.max(0, seg.start - startTime);
                        const relE = Math.min(clipDuration, seg.end - startTime);
                        const left = (relS / clipDuration) * 100;
                        const width = Math.max(1, ((relE - relS) / clipDuration) * 100);
                        return (
                          <button
                            key={seg.id}
                            type="button"
                            onClick={() => seekToAbsolute(seg.start)}
                            title={seg.text}
                            style={{ left: `${left}%`, width: `${width}%` }}
                            className="absolute top-1 bottom-1 rounded-sm bg-amber-400/50 hover:bg-amber-400/80"
                          />
                        );
                      })}
                    <div
                      className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-white"
                      style={{ left: `${relPlayhead}%` }}
                    />
                  </div>
                </div>

                {/* Track 4: Gráficos & Hooks */}
                <div className="flex items-center gap-2 text-[10px]">
                  <span className="w-24 shrink-0 text-zinc-400">Gráficos</span>
                  <div className="relative h-5 flex-1 overflow-hidden rounded bg-[#0D0D10] border border-white/[0.07]">
                    {talkingEdit.hooks.enabled && !talkingEdit.hooks.keepOriginal && (
                      <button
                        type="button"
                        onClick={() => seekToAbsolute(startTime)}
                        style={{
                          left: '0%',
                          width: `${Math.min(100, (3.2 / clipDuration) * 100)}%`,
                        }}
                        title="Gancho de abertura"
                        className="absolute top-1 bottom-1 rounded-sm bg-fuchsia-500/65"
                      />
                    )}
                    {talkingEdit.graphics.enabled &&
                      talkingEdit.graphics.items
                        .filter((g) => g.enabled)
                        .map((g) => (
                          <button
                            key={g.id}
                            type="button"
                            onClick={() => seekToAbsolute(startTime + g.start)}
                            title={g.text}
                            style={{
                              left: `${(g.start / clipDuration) * 100}%`,
                              width: `${Math.max(1.5, ((g.end - g.start) / clipDuration) * 100)}%`,
                            }}
                            className="absolute top-1 bottom-1 rounded-sm bg-sky-500/70 hover:bg-sky-400"
                          />
                        ))}
                    <div
                      className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-white"
                      style={{ left: `${relPlayhead}%` }}
                    />
                  </div>
                </div>

                {/* Track 5: B-Roll */}
                <div className="flex items-center gap-2 text-[10px]">
                  <span className="w-24 shrink-0 text-zinc-400">B-Roll</span>
                  <div className="relative h-5 flex-1 overflow-hidden rounded bg-[#0D0D10] border border-white/[0.07]">
                    {talkingEdit.broll.suggestions
                      .filter((b) => b.status !== 'rejected')
                      .map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => seekToAbsolute(startTime + b.start)}
                          title={`${b.title}${b.isIllustrative ? ' (Ilustrativo)' : ''}`}
                          style={{
                            left: `${(b.start / clipDuration) * 100}%`,
                            width: `${Math.max(1.5, ((b.end - b.start) / clipDuration) * 100)}%`,
                          }}
                          className={`absolute top-1 bottom-1 rounded-sm ${
                            b.status === 'accepted'
                              ? 'bg-emerald-500/75'
                              : 'bg-zinc-600/70'
                          }`}
                        />
                      ))}
                    <div
                      className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-white"
                      style={{ left: `${relPlayhead}%` }}
                    />
                  </div>
                </div>
              </div>
            )}

            {speechCleanup.changes.length > 0 && (
              <div className="space-y-1.5 border-t border-white/[0.06] pt-2">
                <div className="flex items-center justify-between text-[11px] text-zinc-400">
                  <button
                    type="button"
                    onClick={() => {
                      setInspectorTab('cleanup');
                      setInspectorOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 font-medium text-zinc-300 hover:text-white cursor-pointer"
                  >
                    <AudioLines className="h-3.5 w-3.5 text-zinc-300" />
                    <span>Speech Cleanup</span>
                  </button>
                  <span className="font-mono tabular-nums text-zinc-500">
                    -{speechCleanup.stats.savedSec.toFixed(1)}s ·{' '}
                    {speechCleanup.stats.removedPausesCount +
                      speechCleanup.stats.removedFillersCount +
                      speechCleanup.stats.removedBadTakesCount}{' '}
                    cortes
                  </span>
                </div>
                <div className="relative h-5 w-full overflow-hidden rounded border border-white/[0.07] bg-[#0D0D10]">
                  {speechCleanup.changes.map((c) => {
                    const left = (c.originalStartSec / clipDuration) * 100;
                    const width = Math.max(
                      0.9,
                      ((c.originalEndSec - c.originalStartSec) / clipDuration) * 100
                    );
                    const tone =
                      c.status === 'approved'
                        ? 'bg-red-500/70 hover:bg-red-400'
                        : c.status === 'pending'
                          ? 'bg-amber-500/75 hover:bg-amber-400'
                          : 'bg-emerald-500/55 hover:bg-emerald-400';
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          seekToAbsolute(startTime + c.originalStartSec);
                          setInspectorTab('cleanup');
                          setInspectorOpen(true);
                        }}
                        title={`${c.reason} (${c.originalStartSec.toFixed(1)}s–${c.originalEndSec.toFixed(1)}s)`}
                        style={{ left: `${left}%`, width: `${width}%` }}
                        className={`absolute top-1 bottom-1 rounded-sm ${tone}`}
                      />
                    );
                  })}
                  <div
                    className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-white"
                    style={{ left: `${relPlayhead}%` }}
                  />
                </div>
              </div>
            )}

            <MotionGraphicsTimeline
              config={motionGraphics}
              clipDuration={clipDuration}
              relPlayheadSec={relPlayheadSec}
              selectedElementId={selectedMotionId}
              onChange={(next) => {
                setMotionGraphics(next);
                setPreviewMode('live');
                setCompareView('after');
              }}
              onSelectElement={(id) => {
                setSelectedMotionId(id);
                if (id) {
                  setInspectorTab('motion');
                  setInspectorOpen(true);
                }
              }}
              onSeekTo={(relSec) => seekToAbsolute(startTime + relSec)}
            />

            <SfxTimelineTrack
              config={autoSfx}
              clipDuration={clipDuration}
              relPlayheadSec={relPlayheadSec}
              library={sfxLibrary}
              selectedEventId={selectedSfxId}
              playingSoloSfxId={playingSoloSfxId}
              onSelectEvent={(id) => {
                setSelectedSfxId(id);
                if (id) {
                  setInspectorTab('sfx');
                  setInspectorOpen(true);
                }
              }}
              onSeekTo={(relSec) => seekToAbsolute(startTime + relSec)}
              onUpdateEvent={(eventId, patch) =>
                void handleAutoSfxAction({
                  action: 'update_event',
                  eventId,
                  eventPatch: patch,
                })
              }
              onDeleteEvent={(eventId) =>
                void handleAutoSfxAction({ action: 'delete_event', eventId })
              }
              onUndo={() => void handleAutoSfxAction({ action: 'undo' })}
              onRedo={() => void handleAutoSfxAction({ action: 'redo' })}
              onPlaySoloSfx={handlePlaySoloSfx}
              onOpenSfxTab={() => {
                setInspectorTab('sfx');
                setInspectorOpen(true);
              }}
            />

            <ZoomTimelineTrack
              config={autoZoom}
              clipDuration={clipDuration}
              relPlayheadSec={relPlayheadSec}
              selectedKeyframeId={selectedZoomId}
              onSelectKeyframe={(id) => {
                setSelectedZoomId(id);
                if (id) {
                  setInspectorTab('zoom');
                  setInspectorOpen(true);
                }
              }}
              onSeekTo={(relSec) => seekToAbsolute(startTime + relSec)}
              onUpdateKeyframe={(keyframeId, patch) =>
                void handleAutoZoomAction({
                  action: 'update_keyframe',
                  keyframeId,
                  keyframePatch: patch,
                })
              }
              onDeleteKeyframe={(keyframeId) =>
                void handleAutoZoomAction({ action: 'delete_keyframe', keyframeId })
              }
              onAddManualKeyframe={(sec) =>
                void handleAutoZoomAction({
                  action: 'add_manual_keyframe',
                  manualKeyframe: { startSec: sec },
                })
              }
              onUndo={() => void handleAutoZoomAction({ action: 'undo' })}
              onRedo={() => void handleAutoZoomAction({ action: 'redo' })}
              onOpenZoomTab={() => {
                setInspectorTab('zoom');
                setInspectorOpen(true);
              }}
            />

            <TransitionsTimelineTrack
              config={autoTransitions}
              autoSfx={autoSfx}
              clipDuration={clipDuration}
              relPlayheadSec={relPlayheadSec}
              selectedEventId={selectedTransitionId}
              onSelectEvent={(id) => {
                setSelectedTransitionId(id);
                if (id) {
                  setInspectorTab('transitions');
                  setInspectorOpen(true);
                }
              }}
              onSeekTo={(relSec) => seekToAbsolute(startTime + relSec)}
              onPreviewEvent={handlePreviewTransitionEvent}
              onUpdateEvent={(eventId, patch) =>
                void handleAutoTransitionsAction({
                  action: 'update_event',
                  eventId,
                  patch,
                })
              }
              onDeleteEvent={(eventId) =>
                void handleAutoTransitionsAction({ action: 'delete_event', eventId })
              }
              onAddManualEvent={(sec) =>
                void handleAutoTransitionsAction({
                  action: 'add_manual_event',
                  event: { startSec: sec, type: 'cross_dissolve' },
                })
              }
              onUndo={() => void handleAutoTransitionsAction({ action: 'undo' })}
              onRedo={() => void handleAutoTransitionsAction({ action: 'redo' })}
              onOpenTransitionsTab={() => {
                setInspectorTab('transitions');
                setInspectorOpen(true);
              }}
              onSuggestSfxForTransition={(sec, type) =>
                void handleSuggestSfxForTransition(sec, type)
              }
            />

            {(autoColor.enabled ||
              autoColor.segments.length > 1 ||
              inspectorTab === 'autocolor') && (
              <ColorTimelineTrack
                config={autoColor}
                clipDuration={clipDuration}
                relPlayheadSec={relPlayheadSec}
                selectedSegmentId={selectedColorSegmentId}
                onSelectSegment={(id) => setSelectedColorSegmentId(id)}
                onSeekTo={(relSec) => seekToAbsolute(startTime + relSec)}
                onSplitAtPlayhead={() =>
                  void handleAutoColorAction({
                    action: 'split_segment',
                    atSec: relPlayheadSec,
                    clipDurationSec: clipDuration,
                  })
                }
                onReset={() => void handleAutoColorAction({ action: 'reset' })}
                onUndo={() => void handleAutoColorAction({ action: 'undo' })}
                onRedo={() => void handleAutoColorAction({ action: 'redo' })}
                onOpenColorTab={() => {
                  setInspectorTab('autocolor');
                  setInspectorOpen(true);
                }}
              />
            )}

            {dynamicLayoutEval?.animated &&
              dynamicLayoutEval.evalFrame.state.timelineBlocks.length > 0 && (
                <div className="space-y-1.5 border-t border-white/[0.06] pt-2">
                  <div className="flex items-center justify-between text-[11px] text-zinc-400">
                    <button
                      type="button"
                      onClick={() => {
                        setInspectorTab('trim');
                        setInspectorOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 font-medium text-zinc-300 hover:text-white cursor-pointer"
                    >
                      <Waves className="h-3.5 w-3.5 text-indigo-400" />
                      <span>Animação de Layout</span>
                    </button>
                    <span className="font-mono tabular-nums text-zinc-500">
                      {activeDynAnimConfig?.mode === 'pulse'
                        ? `Pulso · ${Math.round((activeDynAnimConfig.zoomIntensity ?? 0.15) * 100)}%`
                        : activeDynAnimConfig?.mode === 'smart'
                          ? dynamicLayoutEval.evalFrame.state.usedSpeechFallback
                            ? 'Smart (Fallback Alternado)'
                            : 'Smart (Fala IA)'
                          : `Alternado · ${activeDynAnimConfig?.transitionDurationSec.toFixed(1)}s`}
                      {' · '}
                      {activeDynAnimConfig?.loopInfinite
                        ? 'Loop ∞'
                        : `${activeDynAnimConfig?.repeatCount ?? 1}× ciclos`}
                    </span>
                  </div>
                  <div
                    className="relative h-5 w-full overflow-hidden rounded border border-white/[0.07] bg-[#0D0D10] cursor-pointer"
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const ratio = Math.max(
                        0,
                        Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))
                      );
                      seekToAbsolute(startTime + ratio * clipDuration);
                    }}
                  >
                    {dynamicLayoutEval.evalFrame.state.timelineBlocks.map(
                      (blk, bIdx) => {
                        const clampedStart = Math.max(0, Math.min(clipDuration, blk.startSec));
                        const clampedEnd = Math.max(clampedStart, Math.min(clipDuration, blk.endSec));
                        const span = clampedEnd - clampedStart;
                        if (span <= 0.01) return null;
                        const left = (clampedStart / clipDuration) * 100;
                        const width = Math.max(0.8, (span / clipDuration) * 100);
                        const tone =
                          blk.kind === 'transition'
                            ? 'bg-violet-500/65 border border-violet-400/50 hover:bg-violet-400/80'
                            : blk.kind === 'pulse'
                              ? 'bg-cyan-500/45 border border-cyan-400/40 hover:bg-cyan-400/65'
                              : blk.fromFocusIdx === 0
                                ? 'bg-indigo-500/55 border border-indigo-400/40 hover:bg-indigo-400/75'
                                : 'bg-emerald-500/45 border border-emerald-400/40 hover:bg-emerald-400/65';
                        return (
                          <button
                            key={`${blk.kind}-${bIdx}-${blk.startSec.toFixed(2)}`}
                            type="button"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              seekToAbsolute(startTime + clampedStart);
                            }}
                            title={`${blk.label} (${clampedStart.toFixed(1)}s–${clampedEnd.toFixed(1)}s)`}
                            style={{ left: `${left}%`, width: `${width}%` }}
                            className={`absolute top-0.5 bottom-0.5 flex items-center justify-center overflow-hidden rounded-sm px-1 text-[9px] font-medium text-white/90 ${tone}`}
                          >
                            {width >= 9 ? (
                              <span className="truncate">{blk.label}</span>
                            ) : null}
                          </button>
                        );
                      }
                    )}
                    <div
                      className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_6px_rgba(255,255,255,0.8)]"
                      style={{
                        left: `${Math.max(0, Math.min(100, (effectiveDynAnimRelSec / clipDuration) * 100))}%`,
                      }}
                    />
                  </div>
                </div>
              )}

            {pipOverlay.enabled && pipStreamUrl && pipOverlay.visibilityWindowEnabled && (() => {
              const visList = sanitizePipVisibilityWindows(
                pipOverlay.visibilityWindows,
                clipDuration
              );
              return (
                <div className="space-y-1.5 border-t border-white/[0.06] pt-2">
                  <div className="flex items-center justify-between text-[11px] text-zinc-400">
                    <button
                      type="button"
                      onClick={() => {
                        setInspectorTab('pip');
                        setInspectorOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 font-medium text-zinc-300 hover:text-white cursor-pointer"
                    >
                      <PictureInPicture2 className="h-3.5 w-3.5 text-cyan-400" />
                      <span>Exibição do PiP (Trechos Visíveis)</span>
                    </button>
                    <span className="font-mono tabular-nums text-zinc-500">
                      {visList.length === 0
                        ? 'PiP oculto (só Principal)'
                        : `${visList.length} ${visList.length === 1 ? 'trecho' : 'trechos'}`}
                    </span>
                  </div>
                  <div
                    className="relative h-5 w-full overflow-hidden rounded border border-white/[0.07] bg-[#0D0D10] cursor-pointer"
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const ratio = Math.max(
                        0,
                        Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))
                      );
                      seekToAbsolute(startTime + ratio * clipDuration);
                    }}
                  >
                    {visList.map((win, wIdx) => {
                      const clampedStart = Math.max(0, Math.min(clipDuration, win.startSec));
                      const clampedEnd = Math.max(clampedStart, Math.min(clipDuration, win.endSec));
                      const span = clampedEnd - clampedStart;
                      if (span <= 0.01) return null;
                      const left = (clampedStart / clipDuration) * 100;
                      const width = Math.max(0.8, (span / clipDuration) * 100);
                      return (
                        <button
                          key={`pip-vis-${win.id || wIdx}`}
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            seekToAbsolute(startTime + clampedStart);
                          }}
                          title={`PiP visível (${clampedStart.toFixed(1)}s–${clampedEnd.toFixed(1)}s)`}
                          style={{ left: `${left}%`, width: `${width}%` }}
                          className="absolute top-0.5 bottom-0.5 flex items-center justify-center overflow-hidden rounded-sm border border-cyan-400/50 bg-cyan-500/45 px-1 text-[9px] font-medium text-white/95 hover:bg-cyan-400/65"
                        >
                          {width >= 10 ? (
                            <span className="truncate">
                              PiP {clampedStart.toFixed(1)}s–{clampedEnd.toFixed(1)}s
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                    <div
                      className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_6px_rgba(255,255,255,0.8)]"
                      style={{
                        left: `${Math.max(
                          0,
                          Math.min(
                            100,
                            ((isPlaying && pipOverlay.animationEnabled
                              ? pipAnimTimeSec
                              : relPlayheadSec) /
                              clipDuration) *
                              100
                          )
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              );
            })()}

            {pipSwapEval && !pipSwapEval.pipHidden && pipSwapEval.state.timelineBlocks.length > 0 && (
              <div className="space-y-1.5 border-t border-white/[0.06] pt-2">
                <div className="flex items-center justify-between text-[11px] text-zinc-400">
                  <button
                    type="button"
                    onClick={() => {
                      setInspectorTab('pip');
                      setInspectorOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 font-medium text-zinc-300 hover:text-white cursor-pointer"
                  >
                    <PictureInPicture2 className="h-3.5 w-3.5 text-indigo-400" />
                    <span>Animação PiP (Grande ↔ Pequeno)</span>
                  </button>
                  <span className="font-mono tabular-nums text-zinc-500">
                    Troca a cada {pipSwapEval.state.holdSec.toFixed(1)}s · Loop ∞
                  </span>
                </div>
                <div
                  className="relative h-5 w-full overflow-hidden rounded border border-white/[0.07] bg-[#0D0D10] cursor-pointer"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const ratio = Math.max(
                      0,
                      Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))
                    );
                    setPipCustomEditState('auto');
                    seekToAbsolute(startTime + ratio * clipDuration);
                  }}
                >
                  {pipSwapEval.state.timelineBlocks.map((blk, bIdx) => {
                    const clampedStart = Math.max(0, Math.min(clipDuration, blk.startSec));
                    const clampedEnd = Math.max(clampedStart, Math.min(clipDuration, blk.endSec));
                    const span = clampedEnd - clampedStart;
                    if (span <= 0.01) return null;
                    const left = (clampedStart / clipDuration) * 100;
                    const width = Math.max(0.8, (span / clipDuration) * 100);
                    const tone =
                      blk.kind === 'transition'
                        ? 'bg-violet-500/65 border border-violet-400/50 hover:bg-violet-400/80'
                        : blk.activeBig === 'pip'
                          ? 'bg-indigo-500/55 border border-indigo-400/40 hover:bg-indigo-400/75'
                          : 'bg-emerald-500/45 border border-emerald-400/40 hover:bg-emerald-400/65';
                    return (
                      <button
                        key={`pip-swap-${blk.kind}-${bIdx}`}
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          setPipCustomEditState('auto');
                          seekToAbsolute(startTime + clampedStart);
                        }}
                        title={`${blk.label} (${clampedStart.toFixed(1)}s–${clampedEnd.toFixed(1)}s)`}
                        style={{ left: `${left}%`, width: `${width}%` }}
                        className={`absolute top-0.5 bottom-0.5 flex items-center justify-center overflow-hidden rounded-sm px-1 text-[9px] font-medium text-white/90 ${tone}`}
                      >
                        {width >= 9 ? <span className="truncate">{blk.label}</span> : null}
                      </button>
                    );
                  })}
                  <div
                    className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_6px_rgba(255,255,255,0.8)]"
                    style={{
                      left: `${Math.max(
                        0,
                        Math.min(
                          100,
                          ((isPlaying ? pipAnimTimeSec : relPlayheadSec) / clipDuration) * 100
                        )
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
