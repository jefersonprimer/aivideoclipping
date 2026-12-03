import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  AudioLines,
  Captions,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  Film,
  Gamepad2,
  Globe,
  Info,
  Languages,
  LayoutGrid,
  Loader2,
  Maximize2,
  Mic,
  Music,
  Palette,
  Play,
  RefreshCw,
  Save,
  Scissors,
  Search,
  Sliders,
  Smartphone,
  Smile,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  Wand2,
  X,
  ZoomIn,
} from 'lucide-react';
import { VideoSourceDropzone } from '../../components/VideoSourceDropzone';
import { ProjectClipsGallery } from './ProjectClipsGallery';
import {
  AI_LAYOUT_CARDS,
  DEFAULT_AI_LAYOUTS,
  LayoutModal,
} from './LayoutModal';
import {
  BUILTIN_RECIPES,
  CUSTOM_RECIPES_STORAGE_KEY,
  RecipeModal,
  SELECTED_RECIPE_STORAGE_KEY,
  type RecipeConfig,
  type RecipeTemplate,
} from './RecipeModal';
import {
  AUDIO_PRESET_LABELS,
  buildTalkingEditPreset,
  COLOR_PRESET_LABELS,
  resolveClientAudioPreset,
  resolveClientColorPreset,
  TALKING_TYPE_LABELS,
} from './talkingPresets';
import {
  api,
  downloadFileFromApi,
  formatBytes,
  formatJobProgressWithEta,
  formatTimecode,
  getThumbnailUrl,
} from '../../lib/api';
import {
  createDefaultClientEnhanceAudioConfig,
  NOISE_INTENSITY_OPTIONS,
} from '../enhanceaudio/enhanceAudioPresets';
import {
  AUTO_SFX_STYLE_OPTIONS,
  createDefaultClientAutoSfxConfig,
} from '../autosfx/autoSfxPresets';
import {
  AUTO_ZOOM_INTENSITY_OPTIONS,
  AUTO_ZOOM_STYLE_OPTIONS,
  createDefaultClientAutoZoomConfig,
} from '../autozoom/autoZoomPresets';
import {
  AUTO_TRANSITION_INTENSITY_OPTIONS,
  AUTO_TRANSITION_STYLE_OPTIONS,
  createDefaultClientAutoTransitionConfig,
} from '../autotransitions/autoTransitionsPresets';
import {
  AUTO_COLOR_MODE_OPTIONS,
  createDefaultClientAutoColorConfig,
} from '../autocolor/autoColorPresets';
import type {
  AutoColorMode,
  AutoSfxStyle,
  AutoTransitionIntensity,
  AutoTransitionStyle,
  AutoZoomIntensity,
  AutoZoomStyle,
  EnhanceAudioNoiseIntensity,
} from '../../types/studio';
import { AutoHookPanel } from '../autohook/AutoHookPanel';
import { AutoHookPreviewOverlay } from '../autohook/AutoHookPreviewOverlay';
import {
  buildClientAutoHookConfig,
  getClientAutoHookTemplate,
} from '../autohook/autoHookPresets';
import {
  buildClientMotionGraphicsConfig,
  CLIENT_MOTION_TEMPLATES,
  MOTION_CATEGORY_LABELS,
} from '../motiongraphics/motionGraphicsPresets';
import {
  buildClientSpeechCleanupConfig,
  FILLER_CATEGORY_OPTIONS,
  PAUSE_MODE_OPTIONS,
} from '../speechcleanup/speechCleanupPresets';
import {
  AI_EMOJI_INTENSITY_OPTIONS,
  createDefaultClientAiEmojiConfig,
} from '../aiemoji/aiEmojiPresets';
import {
  SUBTITLE_PRESETS,
  type AiAvailableLayoutId,
  type AiEmojiIntensity,
  type AppSettings,
  type AspectRatio,
  type AudioEnhancementPreset,
  type AutoBrollMode,
  type AutoHookConfig,
  type BRollSuggestionMode,
  type Clip,
  type ColorEnhancementPreset,
  type FitLayoutCropRatio,
  type FramingMode,
  type GamingDurationPreset,
  type GamingFacecamMode,
  type GamingIntensity,
  type GamingMomentCategory,
  type GamingVerticalLayout,
  type LongVideoDurationPreset,
  type LongVideoMomentCategory,
  type MediaFile,
  type MotionElementCategory,
  type MotionGraphicsConfig,
  type MotionIntensity,
  type MotionTemplateId,
  type MusicLibraryTrack,
  type ProcessingJob,
  type Project,
  type SmartCropMode,
  type SmartCutIntensity,
  type SmartZoomIntensity,
  type SpeechCleanupConfig,
  type SpeechCleanupFillerCategories,
  type SpeechCleanupMode,
  type SpeechCleanupPauseMode,
  type SubtitlePosition,
  type SubtitlePresetId,
  type TalkingEditConfig,
  type TalkingEditPreset,
  type TalkingExportCodec,
  type TalkingExportResolution,
  type Transcript,
  type TranscriptSegment,
} from '../../types/studio';

const GAMING_CATEGORIES: Array<{ id: GamingMomentCategory; label: string }> = [
  { id: 'clutch', label: 'Clutch' },
  { id: 'funny', label: 'Funny' },
  { id: 'rage', label: 'Rage' },
  { id: 'reaction', label: 'Reactions' },
  { id: 'epic', label: 'Epic' },
  { id: 'interesting', label: 'Interesting' },
];

const LONG_VIDEO_CATEGORIES: Array<{ id: LongVideoMomentCategory; label: string }> = [
  { id: 'interesting', label: 'Interessante' },
  { id: 'funny', label: 'Engraçado' },
  { id: 'controversial', label: 'Polêmico' },
  { id: 'emotional', label: 'Emocional' },
  { id: 'educational', label: 'Educativo' },
  { id: 'storytelling', label: 'Storytelling' },
  { id: 'epic', label: 'Épico' },
];

const GAMING_DURATION_OPTIONS: Array<{
  id: GamingDurationPreset;
  label: string;
  min: number;
  max: number;
}> = [
  { id: 'auto', label: 'Automático', min: 18, max: 55 },
  { id: '15-30', label: '15–30s', min: 15, max: 30 },
  { id: '30-45', label: '30–45s', min: 30, max: 45 },
  { id: '45-60', label: '45–60s', min: 45, max: 60 },
  { id: '60-90', label: '60–90s', min: 60, max: 90 },
];

const LONG_VIDEO_DURATION_OPTIONS: Array<{
  id: LongVideoDurationPreset;
  label: string;
  min: number;
  max: number;
}> = [
  { id: 'auto', label: 'Auto (IA decide)', min: 20, max: 75 },
  { id: '15-30', label: '15–30s', min: 15, max: 30 },
  { id: '30-45', label: '30–45s', min: 30, max: 45 },
  { id: '45-60', label: '45–60s', min: 45, max: 60 },
  { id: '60-90', label: '60–90s', min: 60, max: 90 },
  { id: '90-180', label: '90–180s', min: 90, max: 180 },
];

const SMART_CROP_LABELS: Record<SmartCropMode, string> = {
  smart_dynamic: 'Smart Dynamic Crop',
  single_speaker: 'Single Speaker',
  multiple_speakers: 'Multiple Speakers',
  active_speaker: 'Active Speaker',
  manual: 'Manual Crop',
};

const CAPTION_ANIMATION_OPTIONS: Array<{
  id: 'pop' | 'fade' | 'none';
  label: string;
}> = [
  { id: 'pop', label: 'Pop dinâmico' },
  { id: 'fade', label: 'Fade suave' },
  { id: 'none', label: 'Sem animação' },
];

const GAMING_LAYOUT_LABELS: Record<GamingVerticalLayout, string> = {
  smart_dynamic: 'Smart Dynamic',
  facecam_gameplay: 'Facecam + Gameplay',
  gameplay_full: 'Gameplay Fullscreen',
  facecam_full: 'Facecam Fullscreen',
};

const VIRALITY_TIER_LABELS: Record<
  'excelente' | 'alto' | 'bom' | 'moderado',
  string
> = {
  excelente: 'Excelente potencial',
  alto: 'Alto potencial',
  bom: 'Bom potencial',
  moderado: 'Potencial moderado',
};

const TRANSLATION_LANGUAGES = [
  { value: 'pt-BR', label: 'Português (Brasil)' },
  { value: 'en-US', label: 'Inglês' },
  { value: 'es-ES', label: 'Espanhol' },
  { value: 'fr-FR', label: 'Francês' },
  { value: 'de-DE', label: 'Alemão' },
  { value: 'it-IT', label: 'Italiano' },
  { value: 'ja-JP', label: 'Japonês' },
  { value: 'ko-KR', label: 'Coreano' },
  { value: 'zh-CN', label: 'Chinês Mandarim' },
  { value: 'hi-IN', label: 'Hindi' },
];

interface ProjectWorkspaceProps {
  projectId: string;
  settings: AppSettings;
  onBack: () => void;
  onOpenEditor: (clipId: string) => void;
  onProjectsChanged: () => void;
  onProcessingStarted?: () => void;
}

const JOB_PHASE_LABELS: Record<string, string> = {
  pending: 'Na fila',
  validating: 'Validando mídia',
  transcribing: 'Transcrevendo áudio',
  analyzing: 'Selecionando momentos',
  generating: 'Preparando cortes',
  rendering: 'Renderizando vídeos',
  completed: 'Concluído',
  failed: 'Falhou',
  cancelled: 'Cancelado',
};

const FRAMING_LABELS: Record<FramingMode, string> = {
  center: 'Centralizado',
  manual: 'Posição Manual',
  split_screen: 'Foco inteligente por fala',
  smart_layout: 'Smart Layout (webcam + tela)',
};

type DurationPresetId = 'auto' | 'short' | 'medium' | 'long' | 'custom';

function SwitchToggle({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        checked
          ? 'border-white bg-white'
          : 'border-zinc-700 bg-zinc-800'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
          checked
            ? 'translate-x-5.5 bg-zinc-950'
            : 'translate-x-1 bg-zinc-400'
        }`}
      />
    </button>
  );
}

export function ProjectWorkspace({
  projectId,
  settings,
  onBack,
  onOpenEditor,
  onProjectsChanged,
  onProcessingStarted,
}: ProjectWorkspaceProps) {
  const [project, setProject] = useState<Project | null>(null);
  const [media, setMedia] = useState<MediaFile | null>(null);
  const [transcript, setTranscript] = useState<Transcript | null>(null);
  const [clips, setClips] = useState<Clip[]>([]);
  const [activeJob, setActiveJob] = useState<ProcessingJob | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Upload & URL import states
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [importingUrl, setImportingUrl] = useState(false);
  const [creatingDemo, setCreatingDemo] = useState(false);
  const [openingManualEditor, setOpeningManualEditor] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Recipe / Processing options
  const [recipeModalOpen, setRecipeModalOpen] = useState(false);
  const [layoutModalOpen, setLayoutModalOpen] = useState(false);
  const [customRecipes, setCustomRecipes] = useState<RecipeTemplate[]>(() => {
    try {
      const raw = localStorage.getItem(CUSTOM_RECIPES_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as RecipeTemplate[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [selectedRecipeId, setSelectedRecipeId] = useState<string>(() => {
    try {
      return (
        localStorage.getItem(SELECTED_RECIPE_STORAGE_KEY) || BUILTIN_RECIPES[0].id
      );
    } catch {
      return BUILTIN_RECIPES[0].id;
    }
  });
  const [selectedRecipeName, setSelectedRecipeName] = useState<string>(() => {
    try {
      const storedId = localStorage.getItem(SELECTED_RECIPE_STORAGE_KEY);
      if (storedId) {
        const found = [...BUILTIN_RECIPES, ...customRecipes].find(
          (r) => r.id === storedId
        );
        if (found) return found.name;
      }
    } catch {
      // Ignore storage read error
    }
    return BUILTIN_RECIPES[0].name;
  });
  const [recipeOpen, setRecipeOpen] = useState(true);
  const [durationPreset, setDurationPreset] = useState<DurationPresetId>('auto');
  const [targetClips, setTargetClips] = useState(3);
  const [minDurationSec, setMinDurationSec] = useState(15);
  const [maxDurationSec, setMaxDurationSec] = useState(60);
  const [sourceStartTime, setSourceStartTime] = useState(0);
  const [sourceEndTime, setSourceEndTime] = useState(0);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>(
    settings.defaultFramingMode === 'split_screen' || settings.defaultFramingMode === 'smart_layout'
      ? '9:16'
      : settings.defaultAspectRatio
  );
  const [framingMode, setFramingMode] = useState<FramingMode>(
    settings.defaultFramingMode
  );
  const [aiLayouts, setAiLayouts] = useState<AiAvailableLayoutId[]>(
    () => [...DEFAULT_AI_LAYOUTS]
  );
  const [fitCropRatio, setFitCropRatio] =
    useState<FitLayoutCropRatio>('original');
  const [presetId, setPresetId] = useState<SubtitlePresetId>(
    settings.defaultSubtitleStyle.presetId
  );
  const [captionsEnabled, setCaptionsEnabled] = useState<boolean>(
    settings.defaultSubtitleStyle.enabled
  );
  const [captionPosition, setCaptionPosition] = useState<SubtitlePosition>(
    settings.defaultSubtitleStyle.position
  );
  const [wordHighlight, setWordHighlight] = useState<boolean>(
    settings.defaultSubtitleStyle.wordHighlight
  );
  const [uppercaseCaptions, setUppercaseCaptions] = useState<boolean>(
    settings.defaultSubtitleStyle.uppercase
  );
  const [captionAnimation, setCaptionAnimation] = useState<'pop' | 'fade' | 'none'>(
    settings.defaultSubtitleStyle.animation ?? 'pop'
  );
  const [momentsPrompt, setMomentsPrompt] = useState('');
  const [showPromptTip, setShowPromptTip] = useState(false);
  const [autoHookConfig, setAutoHookConfig] = useState<AutoHookConfig>(() =>
    buildClientAutoHookConfig('classic', { enabled: false })
  );
  const [favoriteHookHeadlines, setFavoriteHookHeadlines] = useState<string[]>(
    () => settings.favoriteHookHeadlines ?? []
  );
  const [generatingHookSuggestions, setGeneratingHookSuggestions] =
    useState(false);
  const [analyzingHookPosition, setAnalyzingHookPosition] = useState(false);
  const [motionGraphicsConfig, setMotionGraphicsConfig] =
    useState<MotionGraphicsConfig>(() =>
      buildClientMotionGraphicsConfig({ enabled: false })
    );
  const motionGraphics = motionGraphicsConfig.enabled;
  const setMotionGraphics = (next: boolean) =>
    setMotionGraphicsConfig((prev) => ({ ...prev, enabled: next }));
  const [aiEmojis, setAiEmojis] = useState(false);
  const [aiEmojiIntensity, setAiEmojiIntensity] =
    useState<AiEmojiIntensity>('balanced');
  const [autoBroll, setAutoBroll] = useState(false);
  const [autoBrollMode, setAutoBrollMode] =
    useState<AutoBrollMode>('dynamic_cutaway');
  const [speechCleanupConfig, setSpeechCleanupConfig] =
    useState<SpeechCleanupConfig>(() =>
      buildClientSpeechCleanupConfig(30, { enabled: false })
    );
  const speechCleanup = speechCleanupConfig.enabled;
  const setSpeechCleanup = (next: boolean) =>
    setSpeechCleanupConfig((prev) => ({
      ...prev,
      enabled: next,
      audioNoiseCleanup: next,
    }));
  const speechCleanupMode: SpeechCleanupMode = speechCleanupConfig.audioNoiseMode;
  const setSpeechCleanupMode = (mode: SpeechCleanupMode) =>
    setSpeechCleanupConfig((prev) => ({ ...prev, audioNoiseMode: mode }));
  const [enhanceAudio, setEnhanceAudio] = useState(false);
  const [enhanceAudioNoiseIntensity, setEnhanceAudioNoiseIntensity] =
    useState<EnhanceAudioNoiseIntensity>('medium');
  const [autoSfx, setAutoSfx] = useState(false);
  const [autoSfxStyle, setAutoSfxStyle] = useState<AutoSfxStyle>('balanced');
  const [autoSfxIntensity, setAutoSfxIntensity] = useState(60);
  const [autoZoom, setAutoZoom] = useState(false);
  const [autoZoomStyle, setAutoZoomStyle] = useState<AutoZoomStyle>('gentle');
  const [autoZoomIntensity, setAutoZoomIntensity] =
    useState<AutoZoomIntensity>('balanced');
  const [autoZoomFaceTracking, setAutoZoomFaceTracking] = useState(true);
  const [autoZoomSpeakerFocus, setAutoZoomSpeakerFocus] = useState(true);
  const [autoZoomMinGapSec, setAutoZoomMinGapSec] = useState(3.2);
  const [autoTransitions, setAutoTransitions] = useState(false);
  const [autoTransitionStyle, setAutoTransitionStyle] =
    useState<AutoTransitionStyle>('modern');
  const [autoTransitionIntensity, setAutoTransitionIntensity] =
    useState<AutoTransitionIntensity>('balanced');
  const [autoTransitionDurationSec, setAutoTransitionDurationSec] = useState(0.4);
  const [autoTransitionSmartSelection, setAutoTransitionSmartSelection] =
    useState(true);
  const [autoTransitionPreserveDryCuts, setAutoTransitionPreserveDryCuts] =
    useState(true);
  const [autoColorCorrection, setAutoColorCorrection] = useState(false);
  const [autoColorMode, setAutoColorMode] = useState<AutoColorMode>('auto');
  const [autoColorSmartScene, setAutoColorSmartScene] = useState(false);
  const [voiceDubbing, setVoiceDubbing] = useState(false);
  const [voiceDubbingLanguage, setVoiceDubbingLanguage] = useState('');
  const [captionTranslation, setCaptionTranslation] = useState(false);
  const [captionTranslationLanguage, setCaptionTranslationLanguage] =
    useState('en-US');
  const [updatingLanguage, setUpdatingLanguage] = useState(false);

  // Gaming Clipper configuration state
  const [gamingEnabled, setGamingEnabled] = useState<boolean>(
    () => selectedRecipeId === 'gaming-streams'
  );
  const [gamingDurationPreset, setGamingDurationPreset] =
    useState<GamingDurationPreset>('15-30');
  const [gamingVerticalLayout, setGamingVerticalLayout] =
    useState<GamingVerticalLayout>('smart_dynamic');
  const [gamingIntensity, setGamingIntensity] =
    useState<GamingIntensity>('medium');
  const [gamingCategories, setGamingCategories] = useState<
    GamingMomentCategory[]
  >(['clutch', 'funny', 'rage', 'reaction', 'epic', 'interesting']);
  const [gamingUseFacecam, setGamingUseFacecam] =
    useState<GamingFacecamMode>('auto');
  const [gamingAutoDynamicLayout, setGamingAutoDynamicLayout] =
    useState<boolean>(true);

  // Clip Long Video configuration state
  const [longVideoEnabled, setLongVideoEnabled] = useState<boolean>(
    () => selectedRecipeId === 'clip-long'
  );
  const [longVideoAutoMode, setLongVideoAutoMode] = useState<boolean>(true);
  const [longVideoDurationPreset, setLongVideoDurationPreset] =
    useState<LongVideoDurationPreset>('auto');
  const [longVideoIntensity, setLongVideoIntensity] =
    useState<'low' | 'medium' | 'high'>('medium');
  const [longVideoCategories, setLongVideoCategories] = useState<
    LongVideoMomentCategory[]
  >([
    'interesting',
    'funny',
    'controversial',
    'emotional',
    'educational',
    'storytelling',
    'epic',
  ]);
  const [longVideoSmartCropMode, setLongVideoSmartCropMode] =
    useState<SmartCropMode>('smart_dynamic');
  const [longVideoGenerateTitles, setLongVideoGenerateTitles] =
    useState<boolean>(true);

  // Auto-Edit Talking Videos configuration state
  const [talkingEditEnabled, setTalkingEditEnabled] = useState<boolean>(
    () => selectedRecipeId === 'talking-videos'
  );
  const [talkingConfig, setTalkingConfig] = useState<TalkingEditConfig>(() =>
    buildTalkingEditPreset('dynamic')
  );
  const [musicTracks, setMusicTracks] = useState<MusicLibraryTrack[]>([]);
  const [uploadingMusic, setUploadingMusic] = useState(false);
  const musicUploadRef = useRef<HTMLInputElement | null>(null);

  // Workspace sub-tab & results filtering/sorting/batch export
  const [workspaceMode, setWorkspaceMode] = useState<'clips' | 'configure'>('clips');
  const [activeTab, setActiveTab] = useState<'clips' | 'transcript'>('clips');
  const [clipSearchQuery, setClipSearchQuery] = useState('');
  const [clipCategoryFilter, setClipCategoryFilter] = useState<
    'all' | GamingMomentCategory | LongVideoMomentCategory
  >('all');
  const [clipAspectFilter, setClipAspectFilter] = useState<
    'all' | '9:16' | '1:1' | '4:5' | '16:9'
  >('all');
  const [clipSortBy, setClipSortBy] = useState<
    'virality' | 'shortest' | 'longest' | 'chronological'
  >('virality');
  const [selectedClipIds, setSelectedClipIds] = useState<string[]>([]);
  const [batchExporting, setBatchExporting] = useState(false);
  const [transcriptSearch, setTranscriptSearch] = useState('');
  const [editableSegments, setEditableSegments] = useState<TranscriptSegment[]>([]);
  const [savingTranscript, setSavingTranscript] = useState(false);
  const [transcriptSaved, setTranscriptSaved] = useState(false);

  // Preview clip modal & original video player state
  const [previewClip, setPreviewClip] = useState<Clip | null>(null);
  const [isOriginalPlaying, setIsOriginalPlaying] = useState(false);
  const [originalModalOpen, setOriginalModalOpen] = useState(false);
  const [pendingOriginalSeekSec, setPendingOriginalSeekSec] = useState<number | null>(null);
  const [filmstripFrames, setFilmstripFrames] = useState<string[]>([]);
  const [activeTrimHandle, setActiveTrimHandle] = useState<'start' | 'end' | 'window' | null>(null);
  const originalVideoRef = useRef<HTMLVideoElement | null>(null);
  const filmstripRef = useRef<HTMLDivElement | null>(null);
  const subtitleCarouselRef = useRef<HTMLDivElement | null>(null);

  const scrollSubtitleCarousel = (direction: 'left' | 'right') => {
    const el = subtitleCarouselRef.current;
    if (!el) return;
    el.scrollBy({
      left: direction === 'left' ? -280 : 280,
      behavior: 'smooth',
    });
  };

  const loadProject = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.projects.get(projectId);
      setProject(data.project);
      setMedia(data.media);
      setTranscript(data.transcript);
      setEditableSegments(data.transcript?.segments ?? []);
      setClips(data.clips);
      setSelectedClipIds((prev) =>
        prev.filter((id) => data.clips.some((c) => c.id === id))
      );
      setActiveJob(data.jobs[0] ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar projeto.');
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    setWorkspaceMode('clips');
    setClipSearchQuery('');
    setClipCategoryFilter('all');
    setClipAspectFilter('all');
    setSelectedClipIds([]);
  }, [projectId]);

  useEffect(() => {
    void loadProject();
    void api.music
      .listLibrary()
      .then((res) => setMusicTracks(res.tracks ?? []))
      .catch(() => undefined);
  }, [loadProject]);

  useEffect(() => {
    if (!media) {
      setFilmstripFrames([]);
      return;
    }
    setSourceStartTime(0);
    setSourceEndTime(media.durationSec);

    let cancelled = false;
    setFilmstripFrames([]);
    void api.media
      .getFilmstrip(media.id)
      .then((res) => {
        if (!cancelled && Array.isArray(res.frames)) {
          setFilmstripFrames(res.frames);
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [media?.id, media?.durationSec]);

  const onProjectsChangedRef = useRef(onProjectsChanged);
  onProjectsChangedRef.current = onProjectsChanged;

  // Subscribe to SSE if active job is running (with lightweight exponential-backoff job polling if SSE drops)
  useEffect(() => {
    if (
      !activeJob ||
      ['completed', 'failed', 'cancelled'].includes(activeJob.status)
    ) {
      return;
    }

    let retryTimer: number | null = null;
    let disposed = false;
    let fallbackStep = 0;

    const pollJob = () => {
      if (disposed) return;
      const delayMs = Math.min(25000, 5000 * Math.pow(2, fallbackStep));
      fallbackStep = Math.min(3, fallbackStep + 1);
      retryTimer = window.setTimeout(async () => {
        if (disposed) return;
        try {
          const { job: updated } = await api.jobs.get(activeJob.id);
          if (disposed) return;
          setActiveJob(updated);
          if (updated.status === 'completed') {
            setWorkspaceMode('clips');
            setActiveTab('clips');
            void loadProject();
            onProjectsChangedRef.current();
            return;
          }
          if (updated.status === 'failed' || updated.status === 'cancelled') {
            onProjectsChangedRef.current();
            return;
          }
        } catch {
          // Ignore transient 429 / network drops during background polling
        }
        pollJob();
      }, delayMs);
    };

    const unsubscribe = api.jobs.subscribe(
      activeJob.id,
      (updated) => {
        if (disposed) return;
        fallbackStep = 0;
        setActiveJob(updated);
        if (updated.status === 'completed') {
          setWorkspaceMode('clips');
          setActiveTab('clips');
          void loadProject();
          onProjectsChangedRef.current();
        } else if (updated.status === 'failed' || updated.status === 'cancelled') {
          onProjectsChangedRef.current();
        }
      },
      () => {
        if (disposed) return;
        pollJob();
      }
    );

    return () => {
      disposed = true;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
      unsubscribe();
    };
  }, [activeJob?.id, activeJob?.status, loadProject]);

  const handleLanguageChange = async (language: string) => {
    if (!project) return;
    setUpdatingLanguage(true);
    try {
      const { project: updated } = await api.projects.update(project.id, { language });
      setProject(updated);
      onProjectsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar idioma.');
    } finally {
      setUpdatingLanguage(false);
    }
  };

  const handleDurationPresetChange = (next: DurationPresetId) => {
    setDurationPreset(next);
    if (next === 'auto') {
      setMinDurationSec(15);
      setMaxDurationSec(60);
    } else if (next === 'short') {
      setMinDurationSec(5);
      setMaxDurationSec(25);
    } else if (next === 'medium') {
      setMinDurationSec(20);
      setMaxDurationSec(60);
    } else if (next === 'long') {
      setMinDurationSec(45);
      setMaxDurationSec(120);
    }
  };

  const handleSelectSubtitlePreset = (id: SubtitlePresetId) => {
    setPresetId(id);
    const preset = SUBTITLE_PRESETS.find((p) => p.id === id);
    if (preset) {
      setCaptionPosition(preset.style.position);
      setWordHighlight(preset.style.wordHighlight);
      setUppercaseCaptions(preset.style.uppercase);
      setCaptionAnimation(preset.style.animation ?? 'pop');
    }
  };

  const applyRecipeTemplate = useCallback((recipe: RecipeTemplate) => {
    setSelectedRecipeId(recipe.id);
    setSelectedRecipeName(recipe.name);
    try {
      localStorage.setItem(SELECTED_RECIPE_STORAGE_KEY, recipe.id);
    } catch {
      // Ignore storage write error
    }
    const cfg = recipe.config;
    setTargetClips(cfg.targetClips);
    setMinDurationSec(cfg.minDurationSec);
    setMaxDurationSec(cfg.maxDurationSec);
    setDurationPreset('custom');
    setFramingMode(cfg.framingMode);
    setAspectRatio(
      cfg.framingMode === 'split_screen'
        ? '9:16'
        : cfg.aspectRatio
    );
    setCaptionsEnabled(cfg.captionsEnabled);
    setPresetId(cfg.presetId);
    setCaptionPosition(cfg.captionPosition);
    setWordHighlight(cfg.wordHighlight);
    setUppercaseCaptions(cfg.uppercaseCaptions);
    const preset = SUBTITLE_PRESETS.find((p) => p.id === cfg.presetId);
    if (preset) {
      setCaptionAnimation(preset.style.animation ?? 'pop');
    }

    const isGamingRecipe = Boolean(
      recipe.gaming?.enabled || recipe.id === 'gaming-streams'
    );
    const isLongVideoRecipe = Boolean(
      !isGamingRecipe && (recipe.longVideo?.enabled || recipe.id === 'clip-long')
    );
    const isTalkingRecipe = Boolean(
      !isGamingRecipe &&
        !isLongVideoRecipe &&
        (recipe.talkingEdit?.enabled || recipe.id === 'talking-videos')
    );

    setGamingEnabled(isGamingRecipe);
    setLongVideoEnabled(isLongVideoRecipe);
    setTalkingEditEnabled(isTalkingRecipe);

    if (isGamingRecipe) {
      setFramingMode('smart_layout');
      setAspectRatio('9:16');
      setGamingDurationPreset(recipe.gaming?.durationPreset ?? '15-30');
      setGamingVerticalLayout(recipe.gaming?.verticalLayout ?? 'smart_dynamic');
      setGamingIntensity(recipe.gaming?.intensity ?? 'medium');
      setGamingCategories(
        recipe.gaming?.categories?.length
          ? recipe.gaming.categories
          : ['clutch', 'funny', 'rage', 'reaction', 'epic', 'interesting']
      );
      setGamingUseFacecam(recipe.gaming?.useFacecam ?? 'auto');
      setGamingAutoDynamicLayout(recipe.gaming?.autoDynamicLayout ?? true);
    } else if (isLongVideoRecipe) {
      setLongVideoAutoMode(recipe.longVideo?.autoMode ?? true);
      setLongVideoDurationPreset(recipe.longVideo?.durationPreset ?? 'auto');
      setLongVideoIntensity(recipe.longVideo?.intensity ?? 'medium');
      setLongVideoCategories(
        recipe.longVideo?.categories?.length
          ? recipe.longVideo.categories
          : [
              'interesting',
              'funny',
              'controversial',
              'emotional',
              'educational',
              'storytelling',
              'epic',
            ]
      );
      setLongVideoSmartCropMode(recipe.longVideo?.smartCropMode ?? 'smart_dynamic');
      setLongVideoGenerateTitles(recipe.longVideo?.generateTitles !== false);
    } else if (isTalkingRecipe) {
      const nextCfg = recipe.talkingEdit ?? buildTalkingEditPreset('dynamic');
      setTalkingConfig(nextCfg);
      setAspectRatio(cfg.aspectRatio);
      setFramingMode(
        nextCfg.smartLayoutMode === 'multiple_speakers'
          ? 'split_screen'
          : nextCfg.smartLayoutMode === 'manual'
            ? cfg.framingMode
            : 'smart_layout'
      );
    }
  }, []);

  const handleSelectTalkingPreset = (preset: TalkingEditPreset) => {
    const built = buildTalkingEditPreset(preset);
    setTalkingConfig((prev) => ({
      ...built,
      backgroundMusic: prev.backgroundMusic.customRelativePath
        ? {
            ...built.backgroundMusic,
            customRelativePath: prev.backgroundMusic.customRelativePath,
            customFilename: prev.backgroundMusic.customFilename,
          }
        : built.backgroundMusic,
    }));
    const targetSubPreset: SubtitlePresetId =
      preset === 'clean'
        ? 'minimal-clean'
        : preset === 'viral'
          ? 'viral-bold'
          : 'karaoke-pro';
    handleSelectSubtitlePreset(targetSubPreset);
  };

  const handleUploadCustomMusic = async (file: File) => {
    setUploadingMusic(true);
    setError(null);
    try {
      const uploaded = await api.projects.uploadMusic(projectId, file);
      setTalkingConfig((prev) => ({
        ...prev,
        backgroundMusic: {
          ...prev.backgroundMusic,
          enabled: true,
          customRelativePath: uploaded.relativePath,
          customFilename: uploaded.filename,
        },
      }));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao enviar música de fundo.'
      );
    } finally {
      setUploadingMusic(false);
    }
  };

  const handleLongVideoDurationChange = (preset: LongVideoDurationPreset) => {
    setLongVideoDurationPreset(preset);
    setLongVideoAutoMode(preset === 'auto');
    const opt = LONG_VIDEO_DURATION_OPTIONS.find((d) => d.id === preset);
    if (opt) {
      setMinDurationSec(opt.min);
      setMaxDurationSec(opt.max);
    }
  };

  const handleGamingDurationChange = (preset: GamingDurationPreset) => {
    setGamingDurationPreset(preset);
    const opt = GAMING_DURATION_OPTIONS.find((d) => d.id === preset);
    if (opt) {
      setMinDurationSec(opt.min);
      setMaxDurationSec(opt.max);
    }
  };

  const handleToggleGamingCategory = (cat: GamingMomentCategory) => {
    setGamingCategories((prev) => {
      if (prev.includes(cat)) {
        if (prev.length <= 1) return prev;
        return prev.filter((item) => item !== cat);
      }
      return [...prev, cat];
    });
  };

  useEffect(() => {
    try {
      const storedId = localStorage.getItem(SELECTED_RECIPE_STORAGE_KEY);
      if (!storedId) return;
      const found = [...BUILTIN_RECIPES, ...customRecipes].find(
        (r) => r.id === storedId
      );
      if (found) {
        applyRecipeTemplate(found);
      }
    } catch {
      // Ignore storage error
    }
    // Apply initial recipe preset once on workspace mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  const saveCustomRecipe = (name: string, config: RecipeConfig) => {
    const newRecipe: RecipeTemplate = {
      id: `custom-${Date.now()}`,
      name,
      description: `${config.aspectRatio} · ${FRAMING_LABELS[config.framingMode]} · ${config.minDurationSec}–${config.maxDurationSec}s`,
      tag: 'Personalizada',
      builtin: false,
      talkingEdit:
        !gamingEnabled && !longVideoEnabled && talkingEditEnabled
          ? talkingConfig
          : undefined,
      config,
    };
    setCustomRecipes((prev) => {
      const next = [newRecipe, ...prev];
      try {
        localStorage.setItem(CUSTOM_RECIPES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
    setSelectedRecipeId(newRecipe.id);
    setSelectedRecipeName(newRecipe.name);
    try {
      localStorage.setItem(SELECTED_RECIPE_STORAGE_KEY, newRecipe.id);
    } catch {
      // Ignore storage write error
    }
  };

  const deleteCustomRecipe = (id: string) => {
    setCustomRecipes((prev) => {
      const next = prev.filter((item) => item.id !== id);
      try {
        localStorage.setItem('aivideoclipper.customRecipes.v1', JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
    if (selectedRecipeId === id) {
      setSelectedRecipeId(BUILTIN_RECIPES[0].id);
      setSelectedRecipeName(BUILTIN_RECIPES[0].name);
    }
  };

  const handleFileUpload = async (file: File) => {
    setUploading(true);
    setUploadProgress(0);
    setError(null);
    try {
      const { media: uploaded } = await api.projects.uploadVideo(
        projectId,
        file,
        setUploadProgress
      );
      setMedia(uploaded);
      setClips([]);
      setTranscript(null);
      setEditableSegments([]);
      setActiveJob(null);
      onProjectsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar vídeo.');
    } finally {
      setUploading(false);
    }
  };

  const handleImportUrl = async (url: string) => {
    setImportingUrl(true);
    setError(null);
    try {
      const { media: imported } = await api.projects.importUrl(projectId, url);
      setMedia(imported);
      setClips([]);
      setTranscript(null);
      setEditableSegments([]);
      setActiveJob(null);
      onProjectsChanged();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao importar vídeo pelo link.'
      );
    } finally {
      setImportingUrl(false);
    }
  };

  const handleCreateDemoVideo = async () => {
    setCreatingDemo(true);
    setError(null);
    try {
      const { media: demoMedia } = await api.projects.createDemoVideo(projectId);
      setMedia(demoMedia);
      setClips([]);
      setTranscript(null);
      setEditableSegments([]);
      setActiveJob(null);
      onProjectsChanged();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível gerar o vídeo de demonstração.'
      );
    } finally {
      setCreatingDemo(false);
    }
  };

  const handleOpenManualEditor = async () => {
    if (!media || openingManualEditor || isJobRunning) return;
    setOpeningManualEditor(true);
    setError(null);
    try {
      const { clip } = await api.projects.createManualClip(projectId, {
        startTime: sourceStartTime,
        endTime: sourceEndTime,
        aspectRatio: effectiveAspectRatio,
        framingMode: 'center',
      });
      onProjectsChanged();
      onOpenEditor(clip.id);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível abrir o editor manual.'
      );
    } finally {
      setOpeningManualEditor(false);
    }
  };

  const handleFileUploadManual = async (file: File) => {
    setOpeningManualEditor(true);
    setUploading(true);
    setUploadProgress(0);
    setError(null);
    try {
      const { media: uploaded } = await api.projects.uploadVideo(
        projectId,
        file,
        setUploadProgress
      );
      setMedia(uploaded);
      const { clip } = await api.projects.createManualClip(projectId, {
        aspectRatio: effectiveAspectRatio,
        framingMode: 'center',
      });
      onProjectsChanged();
      onOpenEditor(clip.id);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Erro ao enviar vídeo para o editor manual.'
      );
    } finally {
      setUploading(false);
      setOpeningManualEditor(false);
    }
  };

  const handleImportUrlManual = async (url: string) => {
    setOpeningManualEditor(true);
    setImportingUrl(true);
    setError(null);
    try {
      const { media: imported } = await api.projects.importUrl(projectId, url);
      setMedia(imported);
      const { clip } = await api.projects.createManualClip(projectId, {
        aspectRatio: effectiveAspectRatio,
        framingMode: 'center',
      });
      onProjectsChanged();
      onOpenEditor(clip.id);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Erro ao importar vídeo para o editor manual.'
      );
    } finally {
      setImportingUrl(false);
      setOpeningManualEditor(false);
    }
  };

  const handleStartProcessing = async () => {
    setError(null);
    const preset =
      SUBTITLE_PRESETS.find((p) => p.id === presetId) ?? SUBTITLE_PRESETS[0];
    const effectiveFraming: FramingMode = gamingEnabled
      ? 'smart_layout'
      : longVideoEnabled
        ? longVideoSmartCropMode === 'multiple_speakers'
          ? 'split_screen'
          : longVideoSmartCropMode === 'manual'
            ? framingMode
            : 'smart_layout'
        : talkingEditEnabled
          ? talkingConfig.smartLayoutMode === 'multiple_speakers'
            ? 'split_screen'
            : talkingConfig.smartLayoutMode === 'manual'
              ? framingMode
              : 'smart_layout'
          : framingMode;
    try {
      setClipCategoryFilter('all');
      const isTalkingMode =
        !gamingEnabled && !longVideoEnabled && talkingEditEnabled;
      const { job } = await api.projects.process(projectId, {
        targetClips,
        minDurationSec,
        maxDurationSec,
        sourceStartTime,
        sourceEndTime,
        momentsPrompt: momentsPrompt.trim() || undefined,
        gaming: gamingEnabled
          ? {
              enabled: true,
              durationPreset: gamingDurationPreset,
              verticalLayout: gamingVerticalLayout,
              intensity: gamingIntensity,
              categories: gamingCategories,
              useFacecam: gamingUseFacecam,
              autoDynamicLayout: gamingAutoDynamicLayout,
            }
          : undefined,
        longVideo:
          !gamingEnabled && longVideoEnabled
            ? {
                enabled: true,
                autoMode: longVideoAutoMode,
                durationPreset: longVideoDurationPreset,
                categories: longVideoCategories,
                intensity: longVideoIntensity,
                smartCropMode: longVideoSmartCropMode,
                generateTitles: longVideoGenerateTitles,
              }
            : undefined,
        talkingEdit: isTalkingMode ? talkingConfig : undefined,
        autoHook: autoHookConfig,
        motionGraphics: motionGraphicsConfig,
        speechCleanup: {
          ...speechCleanupConfig,
          enabled: speechCleanup && Boolean(media?.hasAudio),
          audioNoiseCleanup: speechCleanup && Boolean(media?.hasAudio),
          audioNoiseMode: speechCleanupMode,
        },
        aiEmojiConfig: createDefaultClientAiEmojiConfig({
          enabled: aiEmojis && captionsEnabled && Boolean(media?.hasAudio),
          intensity: aiEmojiIntensity,
        }),
        enhanceAudio:
          enhanceAudio && Boolean(media?.hasAudio)
            ? createDefaultClientEnhanceAudioConfig({
                enabled: true,
                noiseIntensity: enhanceAudioNoiseIntensity,
              })
            : undefined,
        autoSfx:
          autoSfx && Boolean(media?.hasAudio)
            ? createDefaultClientAutoSfxConfig({
                enabled: true,
                style: autoSfxStyle,
                intensity: autoSfxIntensity,
              })
            : undefined,
        autoZoom: autoZoom
          ? createDefaultClientAutoZoomConfig({
              enabled: true,
              style: autoZoomStyle,
              intensity: autoZoomIntensity,
              faceTracking: autoZoomFaceTracking,
              smartSpeakerFocus: autoZoomSpeakerFocus,
              minTimeBetweenZoomsSec: autoZoomMinGapSec,
            })
          : undefined,
        autoTransitions: autoTransitions
          ? createDefaultClientAutoTransitionConfig({
              enabled: true,
              style: autoTransitionStyle,
              intensity: autoTransitionIntensity,
              defaultDurationSec: autoTransitionDurationSec,
              smartSelection: autoTransitionSmartSelection,
              preserveDryCutsOnFastPace: autoTransitionPreserveDryCuts,
            })
          : undefined,
        autoColor: autoColorCorrection
          ? createDefaultClientAutoColorConfig({
              enabled: true,
              mode: autoColorMode,
              smartScene: autoColorSmartScene,
            })
          : undefined,
        enhancements: {
          motionGraphics: motionGraphicsConfig.enabled,
          aiEmojis: aiEmojis && captionsEnabled && Boolean(media?.hasAudio),
          autoBroll,
          autoBrollMode,
          speechCleanup: speechCleanup && Boolean(media?.hasAudio),
          speechCleanupMode,
          enhanceAudio: enhanceAudio && Boolean(media?.hasAudio),
          autoSfx: autoSfx && Boolean(media?.hasAudio),
          autoZoom,
          autoTransitions,
          autoColorCorrection,
          voiceDubbing: voiceDubbing && Boolean(voiceDubbingLanguage) && Boolean(media?.hasAudio),
          voiceDubbingLanguage,
          captionTranslation: captionTranslation && captionsEnabled && Boolean(media?.hasAudio),
          captionTranslationLanguage,
        },
        aspectRatio: effectiveFraming === 'split_screen' ? '9:16' : aspectRatio,
        framingMode: effectiveFraming,
        aiLayouts,
        fitCropRatio,
        subtitleStyle: {
          ...preset.style,
          enabled: captionsEnabled && Boolean(media?.hasAudio),
          position: captionPosition,
          wordHighlight,
          uppercase: uppercaseCaptions,
          animation: captionAnimation,
        },
      });
      setActiveJob(job);
      onProjectsChanged();
      if (onProcessingStarted) {
        onProcessingStarted();
      } else {
        setWorkspaceMode('configure');
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Falha ao iniciar processamento.'
      );
    }
  };

  const handleCancelJob = async () => {
    if (!activeJob) return;
    try {
      const { job } = await api.jobs.cancel(activeJob.id);
      setActiveJob(job);
      onProjectsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao cancelar tarefa.');
    }
  };

  const handleDeleteClip = async (clipId: string) => {
    try {
      await api.clips.delete(clipId);
      setClips((prev) => prev.filter((c) => c.id !== clipId));
      setSelectedClipIds((prev) => prev.filter((id) => id !== clipId));
      onProjectsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao excluir corte.');
    }
  };

  const handleToggleSelectClip = (clipId: string) => {
    setSelectedClipIds((prev) =>
      prev.includes(clipId)
        ? prev.filter((id) => id !== clipId)
        : [...prev, clipId]
    );
  };

  const handleBatchExport = async () => {
    const readyIds = clips
      .filter((c) => c.renderStatus === 'ready')
      .map((c) => c.id);
    const targetIds = selectedClipIds.length > 0 ? selectedClipIds : readyIds;
    if (!targetIds.length) return;
    setBatchExporting(true);
    setError(null);
    try {
      await api.projects.batchExportClips(projectId, targetIds);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao exportar cortes em lote.'
      );
    } finally {
      setBatchExporting(false);
    }
  };

  const handleSaveTranscript = async () => {
    setSavingTranscript(true);
    setTranscriptSaved(false);
    try {
      const { transcript: updated } = await api.projects.updateTranscript(
        projectId,
        editableSegments
      );
      setTranscript(updated);
      setEditableSegments(updated.segments);
      setTranscriptSaved(true);
      setTimeout(() => setTranscriptSaved(false), 2500);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao salvar transcrição.'
      );
    } finally {
      setSavingTranscript(false);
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
      // Keep local optimistic state
    }
  };

  const handleGenerateWorkspaceHookSuggestions = async () => {
    if (!media) return;
    setGeneratingHookSuggestions(true);
    setError(null);
    try {
      const moduleHint = gamingEnabled
        ? 'gaming'
        : longVideoEnabled
          ? 'clip_long_video'
          : talkingEditEnabled
            ? 'talking_edit'
            : 'standard';
      const res = await api.autoHook.suggestForProject(projectId, {
        sourceStartTime,
        sourceEndTime,
        aspectRatio: effectiveAspectRatio,
        framingMode,
        subtitlePosition: captionPosition,
        subtitlesEnabled: captionsEnabled && Boolean(media.hasAudio),
        moduleHint,
        baseConfig: autoHookConfig,
        seed: Math.floor(Math.random() * 8) + 1,
      });
      setAutoHookConfig((prev) =>
        buildClientAutoHookConfig(
          prev.autoSelectTemplate ? res.recommendedStyleId : prev.styleId,
          {
            ...prev,
            enabled: true,
            suggestions: res.suggestions,
            selectedSuggestionIndex: 0,
            headlineText:
              res.suggestions[0]?.text ||
              res.autoHook.headlineText ||
              prev.headlineText,
            position: res.autoHook.position ?? prev.position,
            analysisSummary: res.autoHook.analysisSummary ?? prev.analysisSummary,
          }
        )
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Erro ao gerar sugestões de headline com IA.'
      );
    } finally {
      setGeneratingHookSuggestions(false);
    }
  };

  const handleAnalyzeWorkspaceHookPosition = async () => {
    if (!media) return;
    setAnalyzingHookPosition(true);
    setError(null);
    try {
      const moduleHint = gamingEnabled
        ? 'gaming'
        : longVideoEnabled
          ? 'clip_long_video'
          : talkingEditEnabled
            ? 'talking_edit'
            : 'standard';
      const res = await api.autoHook.suggestForProject(projectId, {
        sourceStartTime,
        sourceEndTime,
        aspectRatio: effectiveAspectRatio,
        framingMode,
        subtitlePosition: captionPosition,
        subtitlesEnabled: captionsEnabled && Boolean(media.hasAudio),
        moduleHint,
        baseConfig: {
          ...autoHookConfig,
          enabled: true,
          placement: 'smart_face',
        },
      });
      setAutoHookConfig((prev) =>
        buildClientAutoHookConfig(
          prev.autoSelectTemplate ? res.recommendedStyleId : prev.styleId,
          {
            ...prev,
            enabled: true,
            placement: 'smart_face',
            position: res.autoHook.position ?? prev.position,
            analysisSummary: res.autoHook.analysisSummary ?? prev.analysisSummary,
            suggestions:
              prev.suggestions && prev.suggestions.length > 0
                ? prev.suggestions
                : res.suggestions,
            headlineText: prev.headlineText?.trim()
              ? prev.headlineText
              : res.autoHook.headlineText,
          }
        )
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Erro ao analisar melhor posição livre de rosto.'
      );
    } finally {
      setAnalyzingHookPosition(false);
    }
  };

  const handleSeekOriginal = (seconds: number) => {
    if (originalVideoRef.current) {
      originalVideoRef.current.currentTime = seconds;
      void originalVideoRef.current.play().catch(() => undefined);
    }
  };

  const toggleOriginalPlayback = () => {
    const video = originalVideoRef.current;
    if (!video) return;
    if (video.paused || video.ended) {
      if (video.currentTime === 0 && sourceStartTime > 0) {
        video.currentTime = sourceStartTime;
      }
      void video.play().catch(() => undefined);
    } else {
      video.pause();
    }
  };

  const startTrimDrag = (
    handle: 'start' | 'end' | 'window',
    event: React.PointerEvent<HTMLElement>
  ) => {
    if (isJobRunning || !media || !filmstripRef.current) return;
    event.preventDefault();
    event.stopPropagation();

    const stripEl = filmstripRef.current;
    const totalDuration = Math.max(2, media.durationSec);
    const minSpan = Math.min(2, totalDuration);
    const startClientX = event.clientX;
    const initialStart = sourceStartTime;
    const initialEnd = sourceEndTime;
    const span = initialEnd - initialStart;
    const stepPrecision = totalDuration < 30 ? 10 : 1;
    const roundTime = (val: number) => Math.round(val * stepPrecision) / stepPrecision;

    setActiveTrimHandle(handle);

    const onPointerMove = (moveEvt: PointerEvent) => {
      const rect = stripEl.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (moveEvt.clientX - rect.left) / rect.width));
      const pointerSec = ratio * totalDuration;

      if (handle === 'start') {
        const nextStart = roundTime(
          Math.max(0, Math.min(pointerSec, initialEnd - minSpan))
        );
        setSourceStartTime(nextStart);
        if (originalVideoRef.current && originalVideoRef.current.paused) {
          originalVideoRef.current.currentTime = nextStart;
        }
      } else if (handle === 'end') {
        const nextEnd = roundTime(
          Math.min(totalDuration, Math.max(pointerSec, initialStart + minSpan))
        );
        setSourceEndTime(nextEnd);
        if (originalVideoRef.current && originalVideoRef.current.paused) {
          originalVideoRef.current.currentTime = nextEnd;
        }
      } else {
        const deltaRatio = (moveEvt.clientX - startClientX) / rect.width;
        const deltaSec = deltaRatio * totalDuration;
        const clampedStart = roundTime(
          Math.max(0, Math.min(totalDuration - span, initialStart + deltaSec))
        );
        setSourceStartTime(clampedStart);
        setSourceEndTime(roundTime(clampedStart + span));
      }
    };

    const onPointerUp = () => {
      setActiveTrimHandle(null);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
  };

  const filteredSegments = useMemo(() => {
    const q = transcriptSearch.trim().toLowerCase();
    if (!q) return editableSegments;
    return editableSegments.filter((s) => s.text.toLowerCase().includes(q));
  }, [editableSegments, transcriptSearch]);

  const hasGamingClips = useMemo(
    () => clips.some((c) => Boolean(c.gaming)),
    [clips]
  );

  const hasLongVideoClips = useMemo(
    () => clips.some((c) => Boolean(c.longVideo)),
    [clips]
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: clips.length };
    for (const c of clips) {
      const cat = c.gaming?.category ?? c.longVideo?.category;
      if (cat) {
        counts[cat] = (counts[cat] ?? 0) + 1;
      }
    }
    return counts;
  }, [clips]);

  const filteredAndSortedClips = useMemo(() => {
    const q = clipSearchQuery.trim().toLowerCase();
    const base = clips.filter((c) => {
      if (
        clipCategoryFilter !== 'all' &&
        c.gaming?.category !== clipCategoryFilter &&
        c.longVideo?.category !== clipCategoryFilter
      ) {
        return false;
      }
      if (clipAspectFilter !== 'all' && c.aspectRatio !== clipAspectFilter) {
        return false;
      }
      if (!q) return true;

      const haystack = [
        c.title,
        c.reason,
        c.longVideo?.description,
        c.longVideo?.summary,
        ...(c.longVideo?.hashtags ?? []),
        ...(c.longVideo?.keywords ?? []),
        c.gaming?.description,
        ...(c.gaming?.hashtags ?? []),
        c.autoHook?.headlineText,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      if (haystack.includes(q)) return true;

      return editableSegments.some(
        (seg) =>
          seg.end >= c.startTime &&
          seg.start <= c.endTime &&
          seg.text.toLowerCase().includes(q)
      );
    });

    return [...base].sort((a, b) => {
      if (clipSortBy === 'virality') {
        return (
          (b.longVideo?.viralityScore ?? b.gaming?.viralityScore ?? b.score) -
          (a.longVideo?.viralityScore ?? a.gaming?.viralityScore ?? a.score)
        );
      }
      if (clipSortBy === 'shortest') {
        return a.endTime - a.startTime - (b.endTime - b.startTime);
      }
      if (clipSortBy === 'longest') {
        return b.endTime - b.startTime - (a.endTime - a.startTime);
      }
      return a.startTime - b.startTime;
    });
  }, [
    clips,
    clipCategoryFilter,
    clipAspectFilter,
    clipSearchQuery,
    clipSortBy,
    editableSegments,
  ]);

  const activeFeatureCount = useMemo(() => {
    const flags = [
      captionsEnabled && Boolean(media?.hasAudio),
      autoHookConfig.enabled,
      motionGraphics,
      aiEmojis && captionsEnabled && Boolean(media?.hasAudio),
      autoBroll,
      speechCleanup && Boolean(media?.hasAudio),
      enhanceAudio && Boolean(media?.hasAudio),
      autoSfx && Boolean(media?.hasAudio),
      autoZoom,
      autoTransitions,
      autoColorCorrection,
      voiceDubbing && Boolean(voiceDubbingLanguage) && Boolean(media?.hasAudio),
      captionTranslation && captionsEnabled && Boolean(media?.hasAudio),
    ];
    return flags.filter(Boolean).length;
  }, [
    captionsEnabled,
    media?.hasAudio,
    autoHookConfig.enabled,
    motionGraphics,
    aiEmojis,
    autoBroll,
    speechCleanup,
    enhanceAudio,
    autoSfx,
    autoZoom,
    autoTransitions,
    autoColorCorrection,
    voiceDubbing,
    voiceDubbingLanguage,
    captionTranslation,
  ]);

  const isJobRunning =
    activeJob !== null &&
    !['completed', 'failed', 'cancelled'].includes(activeJob.status);

  const showClipsGallery =
    workspaceMode === 'clips' && clips.length > 0;

  const selectedPreset =
    SUBTITLE_PRESETS.find((p) => p.id === presetId) ?? SUBTITLE_PRESETS[0];

  const effectiveAspectRatio: AspectRatio =
    framingMode === 'split_screen' ? '9:16' : aspectRatio;

  const layoutButtonLabel = useMemo(() => {
    if (aiLayouts.length === AI_LAYOUT_CARDS.length) {
      return `${effectiveAspectRatio}, ${FRAMING_LABELS[framingMode]}`;
    }
    if (aiLayouts.length === 1) {
      const single = AI_LAYOUT_CARDS.find((c) => c.id === aiLayouts[0]);
      return `${effectiveAspectRatio}, ${single?.label ?? FRAMING_LABELS[framingMode]}`;
    }
    return `${effectiveAspectRatio}, ${aiLayouts.length} layouts`;
  }, [aiLayouts, effectiveAspectRatio, framingMode]);

  const mediaDuration = Math.max(2, media?.durationSec ?? 2);
  const startPct = Math.max(0, Math.min(100, (sourceStartTime / mediaDuration) * 100));
  const endPct = Math.max(startPct, Math.min(100, (sourceEndTime / mediaDuration) * 100));
  const thumbUrl = getThumbnailUrl(media?.thumbnailRelativePath);
  const resolutionLabel = media
    ? media.height >= 2160
      ? '4K'
      : media.height >= 1440
        ? '2K'
        : `${media.height}p`
    : '';

  const renderMomentsPromptField = (extraClassName = '') => (
    <div className={`space-y-2 pt-1 ${extraClassName}`}>
      <div className="flex items-center justify-between gap-3 text-xs">
        <label
          htmlFor="moments-prompt-input"
          className="font-medium text-zinc-300"
        >
          Momentos para incluir (opcional)
        </label>
        <button
          type="button"
          onClick={() => setShowPromptTip((prev) => !prev)}
          className="inline-flex items-center gap-1 text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
        >
          <span>Como descrever</span>
          <Info className="h-3.5 w-3.5" />
        </button>
      </div>

      {showPromptTip && (
        <p className="rounded-lg border border-zinc-800 bg-[#0D0D10] px-3 py-2 text-[11px] leading-relaxed text-zinc-400">
          Descreva os momentos, temas, emoções ou palavras-chave para priorizar nos cortes (ex.: &ldquo;compile todos os momentos mais engraçados&rdquo;, &ldquo;partes mais polêmicas&rdquo;, &ldquo;quando falam sobre inteligência artificial&rdquo;).
        </p>
      )}

      <input
        id="moments-prompt-input"
        type="text"
        maxLength={300}
        disabled={isJobRunning}
        value={momentsPrompt}
        onChange={(e) => setMomentsPrompt(e.target.value)}
        placeholder="Exemplo: compile todos os momentos mais engraçados"
        className="w-full rounded-xl border border-zinc-700/70 bg-[#1C1C1F] px-3.5 py-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-zinc-500 focus:outline-none disabled:opacity-60"
      />
    </div>
  );

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-6 py-10 space-y-6">
        <div className="h-8 w-56 rounded-lg bg-zinc-900 animate-pulse" />
        <div className="h-72 rounded-2xl border border-zinc-800 bg-[#141416] animate-pulse" />
      </div>
    );
  }

  if (!project) {
    return (
      <div className="mx-auto max-w-6xl px-6 py-12 text-center">
        <p className="text-sm text-red-400">
          {error || 'Projeto não encontrado.'}
        </p>
        <button
          type="button"
          onClick={onBack}
          className="mt-4 rounded-lg border border-zinc-800 px-4 py-2 text-sm text-zinc-200 hover:bg-zinc-900"
        >
          Voltar para Projetos
        </button>
      </div>
    );
  }

  return (
    <>
      {media && (
        <input
          ref={fileInputRef}
          type="file"
          accept="video/mp4,video/quicktime,video/webm,video/x-matroska,.mp4,.mov,.webm,.mkv"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFileUpload(file);
            e.target.value = '';
          }}
        />
      )}

      {showClipsGallery ? (
        <>
          {error && (
            <div className="mx-auto max-w-[1440px] px-5 sm:px-6 pt-4">
              <div
                className="flex items-center justify-between gap-3 rounded-xl border border-red-900/60 bg-red-950/30 px-4 py-3 text-sm text-red-300"
                role="alert"
              >
                <div className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
                  <span>{error}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setError(null)}
                  className="text-red-400 hover:text-red-200 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {isJobRunning && activeJob && (
            <div className="mx-auto max-w-[1440px] px-5 sm:px-6 pt-4">
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-amber-300" />
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-medium text-amber-100 truncate">
                        Processando em segundo plano ·{' '}
                        <span className="font-mono tabular-nums">
                          {formatJobProgressWithEta(activeJob)}
                        </span>
                      </p>
                      <p className="text-xs text-amber-200/80 truncate">
                        {activeJob.message}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={onBack}
                      className="rounded-lg border border-amber-400/30 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-100 hover:bg-amber-500/25 transition-colors cursor-pointer"
                    >
                      Voltar para Projetos
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCancelJob()}
                      className="rounded-lg border border-zinc-700 bg-zinc-900/80 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800/80">
                  <div
                    className="h-full bg-amber-400 transition-all duration-300"
                    style={{ width: `${Math.max(4, Math.min(100, activeJob.progress))}%` }}
                  />
                </div>
              </div>
            </div>
          )}

          <ProjectClipsGallery
            project={project}
            media={media}
            clips={clips}
            filteredAndSortedClips={filteredAndSortedClips}
            activeTab={activeTab}
            onChangeTab={setActiveTab}
            clipCategoryFilter={clipCategoryFilter}
            onChangeCategoryFilter={setClipCategoryFilter}
            clipSortBy={clipSortBy}
            onChangeSortBy={setClipSortBy}
            categoryCounts={categoryCounts}
            hasGamingClips={hasGamingClips}
            hasLongVideoClips={hasLongVideoClips}
            gamingCategories={GAMING_CATEGORIES}
            longVideoCategories={LONG_VIDEO_CATEGORIES}
            framingLabels={FRAMING_LABELS}
            selectedClipIds={selectedClipIds}
            onToggleSelectClip={handleToggleSelectClip}
            onSelectAllReady={(ids) => setSelectedClipIds(ids)}
            onClearSelection={() => setSelectedClipIds([])}
            batchExporting={batchExporting}
            onBatchExport={() => void handleBatchExport()}
            selectedRecipeName={selectedRecipeName}
            activeFeatureCount={activeFeatureCount}
            searchQuery={clipSearchQuery}
            onChangeSearchQuery={setClipSearchQuery}
            clipAspectFilter={clipAspectFilter}
            onChangeAspectFilter={setClipAspectFilter}
            onBack={onBack}
            onOpenEditor={onOpenEditor}
            onPreviewClip={setPreviewClip}
            onDeleteClip={(id) => void handleDeleteClip(id)}
            onOpenConfigure={() => setWorkspaceMode('configure')}
            onOpenOriginalModal={() => {
              setPendingOriginalSeekSec(null);
              setOriginalModalOpen(true);
            }}
            onReplaceVideo={() => fileInputRef.current?.click()}
            uploading={uploading}
            isJobRunning={isJobRunning}
            editableSegments={editableSegments}
            filteredSegments={filteredSegments}
            transcriptSearch={transcriptSearch}
            onChangeTranscriptSearch={setTranscriptSearch}
            onUpdateSegmentText={(id, text) =>
              setEditableSegments((prev) =>
                prev.map((item) => (item.id === id ? { ...item, text } : item))
              )
            }
            onSaveTranscript={() => void handleSaveTranscript()}
            savingTranscript={savingTranscript}
            transcriptSaved={transcriptSaved}
            onSeekOriginalInModal={(seconds) => {
              setPendingOriginalSeekSec(seconds);
              setOriginalModalOpen(true);
            }}
          />
        </>
      ) : (
        <div className="mx-auto max-w-6xl px-6 py-7 space-y-8">
          {/* Top project header */}
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => {
                  if (clips.length > 0) {
                    setWorkspaceMode('clips');
                  } else {
                    onBack();
                  }
                }}
                className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100 transition-colors shrink-0 cursor-pointer"
                aria-label={
                  clips.length > 0
                    ? 'Voltar para cortes gerados'
                    : 'Voltar para projetos'
                }
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <div className="min-w-0">
                <h1 className="truncate text-lg sm:text-xl font-semibold tracking-tight text-zinc-100">
                  {project.name}
                </h1>
              </div>
            </div>

            {media && (
              <div className="flex items-center gap-2.5 shrink-0">
                {clips.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setWorkspaceMode('clips')}
                    className="inline-flex items-center gap-2 rounded-lg bg-zinc-800 px-3.5 py-2 text-xs font-medium text-zinc-100 hover:bg-zinc-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                    Ver cortes ({clips.length})
                  </button>
                )}
                <button
                  type="button"
                  disabled={uploading || isJobRunning}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 rounded-lg border border-zinc-800 bg-[#141416] px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Substituir vídeo
                </button>
              </div>
            )}
          </div>

          {error && (
            <div
              className="flex items-center justify-between gap-3 rounded-xl border border-red-900/60 bg-red-950/30 px-4 py-3 text-sm text-red-300"
              role="alert"
            >
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={() => setError(null)}
                className="text-red-400 hover:text-red-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Stage 1: Link or Upload Zone if no media yet */}
          {!media ? (
        <VideoSourceDropzone
          uploading={uploading}
          uploadProgress={uploadProgress}
          importingUrl={importingUrl}
          creatingDemo={creatingDemo}
          manualBusy={openingManualEditor}
          onSelectFile={(file) => void handleFileUpload(file)}
          onImportUrl={(url) => void handleImportUrl(url)}
          onCreateDemo={() => void handleCreateDemoVideo()}
          onSelectFileManual={(file) => void handleFileUploadManual(file)}
          onImportUrlManual={(url) => void handleImportUrlManual(url)}
        />
      ) : (
        /* Stage 2: Two-column Recipe & Range configuration + Sticky Summary */
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          {/* Left Column: Source & Range Card + Recipe Settings Card */}
          <div className="lg:col-span-8 space-y-5">
            {/* Card 1: Video Preview & Range Selector */}
            <div className="rounded-2xl border border-zinc-800/80 bg-[#141416] p-5">
              <div className="grid grid-cols-1 gap-6 md:grid-cols-12 items-start">
                {/* Left: Video Player + Language & Metadata */}
                <div className="md:col-span-5 space-y-3">
                  <div className="group relative aspect-video overflow-hidden rounded-xl border border-zinc-800 bg-black">
                    <video
                      ref={originalVideoRef}
                      src={`/api/v1/media/${media.id}/stream`}
                      poster={thumbUrl}
                      preload="metadata"
                      playsInline
                      controls={isOriginalPlaying}
                      onPlay={() => setIsOriginalPlaying(true)}
                      onPause={() => setIsOriginalPlaying(false)}
                      onEnded={() => setIsOriginalPlaying(false)}
                      className="h-full w-full object-contain"
                    />
                    {!isOriginalPlaying ? (
                      <button
                        type="button"
                        onClick={toggleOriginalPlayback}
                        aria-label="Reproduzir prévia do vídeo"
                        className="absolute inset-0 flex items-center justify-center bg-black/25 transition-colors hover:bg-black/15 cursor-pointer focus:outline-none"
                      >
                        <span className="flex h-11 w-11 items-center justify-center rounded-full border border-white/25 bg-black/70 text-white backdrop-blur-sm transition-transform group-hover:scale-105">
                          <Play className="h-5 w-5 ml-0.5" />
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={toggleOriginalPlayback}
                        aria-label="Pausar prévia do vídeo"
                        className="absolute inset-x-0 top-0 bottom-11 cursor-pointer bg-transparent focus:outline-none"
                      />
                    )}
                    <span className="pointer-events-none absolute top-2.5 left-2.5 rounded-md bg-black/75 px-2 py-0.5 font-mono text-[11px] font-medium text-zinc-100">
                      {resolutionLabel}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        originalVideoRef.current?.pause();
                        setOriginalModalOpen(true);
                      }}
                      aria-label="Ampliar prévia do vídeo"
                      title="Ampliar vídeo"
                      className="absolute top-2.5 right-2.5 flex h-7 w-7 items-center justify-center rounded-md bg-black/75 text-zinc-200 opacity-90 transition-opacity hover:bg-black hover:text-white cursor-pointer"
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="space-y-1.5 text-xs">
                    <div className="flex items-center gap-2 text-zinc-400">
                      <span className="shrink-0">Idioma da fala:</span>
                      <select
                        value={project.language}
                        disabled={updatingLanguage || isJobRunning}
                        onChange={(e) => void handleLanguageChange(e.target.value)}
                        className="bg-transparent font-medium text-zinc-200 focus:outline-none cursor-pointer disabled:opacity-60"
                      >
                        <option value="pt-BR" className="bg-[#141416]">Português (Brasil)</option>
                        <option value="en-US" className="bg-[#141416]">Inglês</option>
                        <option value="es-ES" className="bg-[#141416]">Espanhol</option>
                      </select>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-zinc-500 font-mono tabular-nums">
                      <span>{media.width}×{media.height}</span>
                      <span aria-hidden="true">·</span>
                      <span>{media.fps} fps</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatBytes(media.sizeBytes)}</span>
                    </div>
                  </div>
                </div>

                {/* Right: Adjust Range Filmstrip & Timecodes */}
                <div className="md:col-span-7 flex flex-col justify-between space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-zinc-200">
                      Ajustar trecho
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSourceStartTime(0);
                        setSourceEndTime(media.durationSec);
                      }}
                      className="text-xs font-medium text-amber-400 hover:text-amber-300 transition-colors"
                    >
                      Vídeo inteiro
                    </button>
                  </div>

                  {/* Visual Draggable Filmstrip Range Selector */}
                  <div className="space-y-3">
                    <div
                      ref={filmstripRef}
                      className="relative h-14 w-full overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950 select-none touch-none"
                    >
                      {filmstripFrames.length > 0 ? (
                        <div className="flex h-full w-full">
                          {filmstripFrames.map((frameUrl, idx) => (
                            <img
                              key={frameUrl}
                              src={frameUrl}
                              alt={`Frame ${idx + 1}`}
                              draggable={false}
                              className="h-full min-w-0 flex-1 object-cover pointer-events-none"
                            />
                          ))}
                        </div>
                      ) : thumbUrl ? (
                        <div
                          className="absolute inset-0 bg-repeat-x bg-center opacity-75 pointer-events-none"
                          style={{
                            backgroundImage: `url(${thumbUrl})`,
                            backgroundSize: 'auto 100%',
                          }}
                        />
                      ) : (
                        <div className="absolute inset-0 bg-gradient-to-r from-zinc-900 via-zinc-800/60 to-zinc-900 pointer-events-none" />
                      )}

                      {/* Left trimmed-out region */}
                      <div
                        className="absolute inset-y-0 left-0 bg-black/75 pointer-events-none"
                        style={{ width: `${startPct}%` }}
                      />
                      {/* Right trimmed-out region */}
                      <div
                        className="absolute inset-y-0 right-0 bg-black/75 pointer-events-none"
                        style={{ width: `${Math.max(0, 100 - endPct)}%` }}
                      />

                      {/* Active range window with draggable edges */}
                      <div
                        className={`absolute inset-y-0 border-y-2 border-white ${
                          activeTrimHandle ? 'ring-1 ring-white/40' : ''
                        }`}
                        style={{
                          left: `${startPct}%`,
                          width: `${Math.max(3, endPct - startPct)}%`,
                        }}
                      >
                        {/* Middle window drag handle when range is shorter than full video */}
                        <div
                          onPointerDown={(e) => startTrimDrag('window', e)}
                          className={`absolute inset-y-0 left-3.5 right-3.5 ${
                            endPct - startPct < 99.5 && !isJobRunning
                              ? 'cursor-grab active:cursor-grabbing'
                              : ''
                          }`}
                          title="Arraste para mover o trecho selecionado"
                        />

                        {/* Left edge trim handle (Ponta / Início) */}
                        <button
                          type="button"
                          role="slider"
                          aria-label="Ajustar início do trecho"
                          aria-valuemin={0}
                          aria-valuemax={Math.max(0, sourceEndTime - 2)}
                          aria-valuenow={sourceStartTime}
                          disabled={isJobRunning}
                          onPointerDown={(e) => startTrimDrag('start', e)}
                          onKeyDown={(e) => {
                            if (e.key === 'ArrowLeft') {
                              e.preventDefault();
                              setSourceStartTime((prev) => Math.max(0, prev - 1));
                            } else if (e.key === 'ArrowRight') {
                              e.preventDefault();
                              setSourceStartTime((prev) =>
                                Math.min(Math.max(0, sourceEndTime - 2), prev + 1)
                              );
                            }
                          }}
                          title="Arraste para cortar o início"
                          className="group/handle absolute inset-y-0 left-0 flex w-4 items-center justify-center bg-white text-zinc-900 cursor-ew-resize focus:outline-none disabled:opacity-50"
                        >
                          <span className="h-5 w-0.5 rounded-full bg-zinc-900 transition-transform group-hover/handle:scale-y-110" />
                        </button>

                        {/* Right edge trim handle (Traseira / Fim) */}
                        <button
                          type="button"
                          role="slider"
                          aria-label="Ajustar fim do trecho"
                          aria-valuemin={Math.min(sourceStartTime + 2, mediaDuration)}
                          aria-valuemax={mediaDuration}
                          aria-valuenow={sourceEndTime}
                          disabled={isJobRunning}
                          onPointerDown={(e) => startTrimDrag('end', e)}
                          onKeyDown={(e) => {
                            if (e.key === 'ArrowLeft') {
                              e.preventDefault();
                              setSourceEndTime((prev) =>
                                Math.max(sourceStartTime + 2, prev - 1)
                              );
                            } else if (e.key === 'ArrowRight') {
                              e.preventDefault();
                              setSourceEndTime((prev) =>
                                Math.min(media.durationSec, prev + 1)
                              );
                            }
                          }}
                          title="Arraste para cortar o final"
                          className="group/handle absolute inset-y-0 right-0 flex w-4 items-center justify-center bg-white text-zinc-900 cursor-ew-resize focus:outline-none disabled:opacity-50"
                        >
                          <span className="h-5 w-0.5 rounded-full bg-zinc-900 transition-transform group-hover/handle:scale-y-110" />
                        </button>
                      </div>
                    </div>

                    {/* 3-Column Timecode Display */}
                    <div className="grid grid-cols-3 items-center gap-3 pt-1">
                      <div className="rounded-lg border border-zinc-800 bg-[#1C1C1F] px-3 py-2 text-center font-mono text-xs text-zinc-200 tabular-nums">
                        {formatTimecode(sourceStartTime)}
                      </div>
                      <div className="text-center font-mono text-xs text-zinc-400 tabular-nums">
                        {formatTimecode(Math.max(0, sourceEndTime - sourceStartTime))}
                      </div>
                      <div className="rounded-lg border border-zinc-800 bg-[#1C1C1F] px-3 py-2 text-center font-mono text-xs text-zinc-200 tabular-nums">
                        {formatTimecode(sourceEndTime)}
                      </div>
                    </div>
                  </div>

                  {/* Layout & Ratio Footer Row */}
                  <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-zinc-400">
                    <div className="inline-flex items-center gap-2">
                      <span>Layout</span>
                      <button
                        type="button"
                        disabled={isJobRunning}
                        onClick={() => setLayoutModalOpen(true)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#1C1C1F] px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:border-zinc-700 hover:bg-[#232328] transition-colors disabled:opacity-60 cursor-pointer"
                      >
                        <Smartphone className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                        <span className="whitespace-nowrap">
                          {layoutButtonLabel}
                        </span>
                        <ChevronDown className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                      </button>
                    </div>
                    {transcript && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('transcript')}
                        className="text-xs font-medium text-zinc-300 hover:text-white transition-colors"
                      >
                        Editar transcrição ({editableSegments.length})
                      </button>
                    )}
                  </div>

                  {!media.hasAudio && (
                    <p className="text-xs text-amber-400">
                      Este arquivo não possui faixa de áudio. As legendas ficam desativadas e serão gerados cortes visuais.
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Card 2: Recipe & Settings Card */}
            <div className="rounded-2xl border border-zinc-800/80 bg-[#141416] p-6 space-y-6">
              {/* Top Dual Recipe + Framing Selector Cards */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={isJobRunning}
                  onClick={() => setRecipeModalOpen(true)}
                  className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-[#1C1C1F] px-4 py-3 text-left transition-colors hover:border-zinc-700 hover:bg-[#222226] disabled:opacity-60 cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white ${
                        gamingEnabled
                          ? 'bg-emerald-600'
                          : talkingEditEnabled && !longVideoEnabled
                            ? 'bg-indigo-600'
                            : 'bg-blue-600'
                      }`}
                    >
                      {gamingEnabled ? (
                        <Gamepad2 className="h-4 w-4" />
                      ) : talkingEditEnabled && !longVideoEnabled ? (
                        <Mic className="h-4 w-4" />
                      ) : (
                        <LayoutGrid className="h-4 w-4" />
                      )}
                    </div>
                    <span className="text-sm font-medium text-zinc-100 whitespace-nowrap">
                      Receita
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 min-w-0 text-xs font-medium text-zinc-300">
                    <span className="truncate">{selectedRecipeName}</span>
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                  </div>
                </button>

                <div className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-[#1C1C1F] px-4 py-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white">
                      <Sliders className="h-4 w-4" />
                    </div>
                    <span className="text-sm font-medium text-zinc-100 whitespace-nowrap">
                      Enquadramento
                    </span>
                  </div>
                  <select
                    value={framingMode}
                    disabled={isJobRunning}
                    onChange={(e) => {
                      const mode = e.target.value as FramingMode;
                      setFramingMode(mode);
                      if (mode === 'split_screen') {
                        setAspectRatio('9:16');
                      }
                    }}
                    className="min-w-0 bg-transparent text-right text-xs font-medium text-zinc-300 focus:outline-none cursor-pointer"
                  >
                    <option value="smart_layout" className="bg-[#1C1C1F]">Smart Layout (IA)</option>
                    <option value="center" className="bg-[#1C1C1F]">Centralizado</option>
                    <option value="manual" className="bg-[#1C1C1F]">Posição Manual</option>
                    <option value="split_screen" className="bg-[#1C1C1F]">Foco por fala (9:16)</option>
                  </select>
                </div>
              </div>

              <p className="text-xs text-zinc-400">
                Sua receita escolhe um modelo pronto de edição. Você pode personalizar cortes, enquadramento e legendas abaixo.
              </p>

              {/* Collapsible Recipe Settings Header */}
              <div>
                <button
                  type="button"
                  onClick={() => setRecipeOpen((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300 hover:text-white transition-colors"
                >
                  <span>Configurações da receita</span>
                  {recipeOpen ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>

              {recipeOpen && (
                <div className="space-y-6">
                  {/* Clip Long Video Universal Configuration Section (only when Clip Long Video recipe is selected) */}
                  {longVideoEnabled && !gamingEnabled && (
                    <div className="space-y-4 border-t border-zinc-800/80 pt-5">
                      <div className="flex items-center gap-3">
                        <div className="flex h-8 w-8 items-center justify-center rounded-full border border-blue-500/60 bg-blue-600 text-white">
                          <Sparkles className="h-4 w-4" />
                        </div>
                        <div>
                          <span className="block text-sm font-medium text-zinc-100">
                            Clip Long Video (Universal)
                          </span>
                          <span className="block text-xs text-zinc-400">
                            Detecção automática de hooks, contexto narrativo, Smart Crop e 3 sugestões de título
                          </span>
                        </div>
                      </div>

                      <div className="space-y-5 pl-0 sm:pl-11 pt-1">
                        {/* Duration Presets & Auto Mode */}
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="block text-xs font-medium text-zinc-300">
                              Duração dos cortes
                            </span>
                            <label className="inline-flex items-center gap-2 text-xs text-zinc-400 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={longVideoAutoMode}
                                disabled={isJobRunning}
                                onChange={(e) => {
                                  const checked = e.target.checked;
                                  setLongVideoAutoMode(checked);
                                  if (checked) {
                                    handleLongVideoDurationChange('auto');
                                  }
                                }}
                                className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-900 accent-white"
                              />
                              <span>Modo Auto (IA escolhe melhor faixa)</span>
                            </label>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {LONG_VIDEO_DURATION_OPTIONS.map((opt) => {
                              const active = longVideoDurationPreset === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  disabled={isJobRunning}
                                  onClick={() => handleLongVideoDurationChange(opt.id)}
                                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                    active
                                      ? 'border-white bg-white text-zinc-950'
                                      : 'border-zinc-800 bg-[#09090B] text-zinc-300 hover:border-zinc-700 hover:text-white'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Smart Crop & Intensity */}
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 text-xs">
                          <label className="space-y-1.5">
                            <span className="block font-medium text-zinc-300">
                              Smart Crop automático
                            </span>
                            <select
                              value={longVideoSmartCropMode}
                              disabled={isJobRunning}
                              onChange={(e) => {
                                const mode = e.target.value as SmartCropMode;
                                setLongVideoSmartCropMode(mode);
                                if (mode === 'multiple_speakers') {
                                  setFramingMode('split_screen');
                                  setAspectRatio('9:16');
                                } else if (mode !== 'manual') {
                                  setFramingMode('smart_layout');
                                  setAspectRatio('9:16');
                                }
                              }}
                              className="w-full rounded-lg border border-zinc-800 bg-[#09090B] px-3 py-2 text-xs text-zinc-100 focus:border-zinc-600 focus:outline-none cursor-pointer"
                            >
                              <option value="smart_dynamic">
                                Smart Dynamic Crop (IA adapta ao contexto)
                              </option>
                              <option value="single_speaker">
                                Single Speaker (centraliza pessoa)
                              </option>
                              <option value="multiple_speakers">
                                Multiple Speakers (split-screen 9:16)
                              </option>
                              <option value="active_speaker">
                                Active Speaker (foco em quem fala)
                              </option>
                              <option value="manual">
                                Manual Crop (usar enquadramento escolhido)
                              </option>
                            </select>
                          </label>

                          <div className="space-y-1.5">
                            <span className="block font-medium text-zinc-300">
                              Sensibilidade de seleção
                            </span>
                            <div className="grid grid-cols-3 gap-1 rounded-lg border border-zinc-800 bg-[#09090B] p-1">
                              {(
                                [
                                  { id: 'low', label: 'Baixa' },
                                  { id: 'medium', label: 'Média' },
                                  { id: 'high', label: 'Alta' },
                                ] as const
                              ).map((lvl) => (
                                <button
                                  key={lvl.id}
                                  type="button"
                                  disabled={isJobRunning}
                                  onClick={() => setLongVideoIntensity(lvl.id)}
                                  className={`rounded-md py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                                    longVideoIntensity === lvl.id
                                      ? 'bg-zinc-800 text-white'
                                      : 'text-zinc-400 hover:text-zinc-200'
                                  }`}
                                >
                                  {lvl.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>

                        {/* Moments to include prompt */}
                        {renderMomentsPromptField()}

                        {/* Generate 3 Title Suggestions Toggle */}
                        <div className="flex items-center justify-between gap-3 pt-1">
                          <div>
                            <span className="block text-xs font-medium text-zinc-200">
                              Gerar 3 sugestões de título por corte
                            </span>
                            <span className="block text-[11px] text-zinc-500">
                              Cria 3 títulos baseados no conteúdo real do trecho para escolha ou edição no Editor
                            </span>
                          </div>
                          <SwitchToggle
                            checked={longVideoGenerateTitles}
                            disabled={isJobRunning}
                            onChange={setLongVideoGenerateTitles}
                            label="Gerar 3 sugestões de título por corte"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Gaming Clipper Configuration Section (only when Gaming recipe is selected) */}
                  {gamingEnabled && (
                    <div className="space-y-4 border-t border-zinc-800/80 pt-5">
                      <div className="flex items-center gap-3">
                        <div className="flex h-8 w-8 items-center justify-center rounded-full border border-emerald-500/60 bg-emerald-600 text-white">
                          <Gamepad2 className="h-4 w-4" />
                        </div>
                        <div>
                          <span className="block text-sm font-medium text-zinc-100">
                            Gaming Clipper
                          </span>
                          <span className="block text-xs text-zinc-400">
                            Detecção multimodal de gameplay, áudio, facecam e reações em 9:16
                          </span>
                        </div>
                      </div>

                      <div className="space-y-5 pl-0 sm:pl-11 pt-1">
                        {/* Gaming Duration Presets */}
                        <div className="space-y-2">
                          <span className="block text-xs font-medium text-zinc-300">
                            Duração dos cortes
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {GAMING_DURATION_OPTIONS.map((opt) => {
                              const active = gamingDurationPreset === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  disabled={isJobRunning}
                                  onClick={() => handleGamingDurationChange(opt.id)}
                                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                    active
                                      ? 'border-white bg-white text-zinc-950'
                                      : 'border-zinc-800 bg-[#09090B] text-zinc-300 hover:border-zinc-700 hover:text-white'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Layout & Facecam & Intensity */}
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 text-xs">
                          <label className="space-y-1.5">
                            <span className="block font-medium text-zinc-300">
                              Smart Gaming Layout (9:16)
                            </span>
                            <select
                              value={gamingVerticalLayout}
                              disabled={isJobRunning}
                              onChange={(e) =>
                                setGamingVerticalLayout(
                                  e.target.value as GamingVerticalLayout
                                )
                              }
                              className="w-full rounded-lg border border-zinc-800 bg-[#09090B] px-3 py-2 text-xs text-zinc-100 focus:border-zinc-600 focus:outline-none cursor-pointer"
                            >
                              <option value="smart_dynamic">
                                Smart Dynamic (IA alterna)
                              </option>
                              <option value="facecam_gameplay">
                                Facecam + Gameplay
                              </option>
                              <option value="gameplay_full">
                                Gameplay Fullscreen
                              </option>
                              <option value="facecam_full">
                                Facecam Fullscreen
                              </option>
                            </select>
                          </label>

                          <label className="space-y-1.5">
                            <span className="block font-medium text-zinc-300">
                              Detecção de facecam
                            </span>
                            <select
                              value={gamingUseFacecam}
                              disabled={isJobRunning}
                              onChange={(e) =>
                                setGamingUseFacecam(
                                  e.target.value as GamingFacecamMode
                                )
                              }
                              className="w-full rounded-lg border border-zinc-800 bg-[#09090B] px-3 py-2 text-xs text-zinc-100 focus:border-zinc-600 focus:outline-none cursor-pointer"
                            >
                              <option value="auto">Automática (recomendado)</option>
                              <option value="always">Sempre usar facecam</option>
                              <option value="off">Sem facecam (gameplay pura)</option>
                            </select>
                          </label>

                          <div className="space-y-1.5">
                            <span className="block font-medium text-zinc-300">
                              Intensidade dos momentos
                            </span>
                            <div className="grid grid-cols-3 gap-1 rounded-lg border border-zinc-800 bg-[#09090B] p-1">
                              {(
                                [
                                  { id: 'low', label: 'Baixa' },
                                  { id: 'medium', label: 'Média' },
                                  { id: 'high', label: 'Alta' },
                                ] as const
                              ).map((lvl) => (
                                <button
                                  key={lvl.id}
                                  type="button"
                                  disabled={isJobRunning}
                                  onClick={() => setGamingIntensity(lvl.id)}
                                  className={`rounded-md py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                                    gamingIntensity === lvl.id
                                      ? 'bg-zinc-800 text-white'
                                      : 'text-zinc-400 hover:text-zinc-200'
                                  }`}
                                >
                                  {lvl.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>

                        {/* Categories Multi-Select */}
                        <div className="space-y-2">
                          <span className="block text-xs font-medium text-zinc-300">
                            Tipos de momentos para capturar
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {GAMING_CATEGORIES.map((cat) => {
                              const active = gamingCategories.includes(cat.id);
                              return (
                                <button
                                  key={cat.id}
                                  type="button"
                                  disabled={isJobRunning}
                                  onClick={() => handleToggleGamingCategory(cat.id)}
                                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                    active
                                      ? 'border-emerald-500/70 bg-emerald-500/15 text-emerald-200'
                                      : 'border-zinc-800 bg-[#09090B] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                                  }`}
                                >
                                  {cat.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Moments to include prompt */}
                        {renderMomentsPromptField()}

                        {/* Auto Dynamic Switcher Toggle */}
                        <div className="flex items-center justify-between gap-3 pt-1">
                          <div>
                            <span className="block text-xs font-medium text-zinc-200">
                              Alternância automática entre layouts
                            </span>
                            <span className="block text-[11px] text-zinc-500">
                              Alterna suavemente entre Facecam + Gameplay, Gameplay e Facecam conforme a ação
                            </span>
                          </div>
                          <SwitchToggle
                            checked={gamingAutoDynamicLayout}
                            disabled={isJobRunning || gamingUseFacecam === 'off'}
                            onChange={setGamingAutoDynamicLayout}
                            label="Alternância automática entre layouts"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Auto-Edit Talking Videos Configuration Section (only when Auto-Edit recipe is selected) */}
                  {talkingEditEnabled && !gamingEnabled && !longVideoEnabled && (
                    <div className="space-y-4 border-t border-zinc-800/80 pt-5">
                      <div className="flex items-center gap-3">
                        <div className="flex h-8 w-8 items-center justify-center rounded-full border border-indigo-500/60 bg-indigo-600 text-white">
                          <Mic className="h-4 w-4" />
                        </div>
                        <div>
                          <span className="block text-sm font-medium text-zinc-100">
                            Auto-Edit Talking Videos
                          </span>
                          <span className="block text-xs text-zinc-400">
                            Cortes de silêncio e vícios, zoom facial, B-Roll, áudio de estúdio, música e hooks
                          </span>
                        </div>
                      </div>

                      <div className="space-y-5 pl-0 sm:pl-11 pt-1">
                        {/* Clean / Dynamic / Viral Presets */}
                        <div className="space-y-2">
                          <span className="block text-xs font-medium text-zinc-300">
                            Modo rápido de edição
                          </span>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                            {(
                              [
                                {
                                  id: 'clean',
                                  title: 'Clean',
                                  desc: 'Cortes leves, voz limpa e visual discreto',
                                },
                                {
                                  id: 'dynamic',
                                  title: 'Dynamic',
                                  desc: 'Equilíbrio de cortes, zoom, B-Roll e gráficos',
                                },
                                {
                                  id: 'viral',
                                  title: 'Viral',
                                  desc: 'Ritmo ágil, hooks, música, zoom e destaque máximo',
                                },
                              ] as const
                            ).map((item) => {
                              const active = talkingConfig.preset === item.id;
                              return (
                                <button
                                  key={item.id}
                                  type="button"
                                  disabled={isJobRunning}
                                  onClick={() => handleSelectTalkingPreset(item.id)}
                                  className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                                    active
                                      ? 'border-white bg-[#232329]'
                                      : 'border-zinc-800 bg-[#09090B] hover:border-zinc-700'
                                  }`}
                                >
                                  <span className="block text-xs font-semibold text-zinc-100">
                                    {item.title}
                                  </span>
                                  <span className="mt-1 block text-[11px] leading-snug text-zinc-400">
                                    {item.desc}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Smart Cuts & Filler Removal */}
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 rounded-xl border border-zinc-800/80 bg-[#09090B] p-4 text-xs">
                          <div className="space-y-3">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-zinc-200">
                                Smart Cuts (Silêncios e pausas)
                              </span>
                              <input
                                type="checkbox"
                                checked={talkingConfig.smartCuts.enabled}
                                disabled={isJobRunning}
                                onChange={(e) =>
                                  setTalkingConfig((prev) => ({
                                    ...prev,
                                    smartCuts: {
                                      ...prev.smartCuts,
                                      enabled: e.target.checked,
                                    },
                                  }))
                                }
                                className="h-4 w-4 rounded accent-white"
                              />
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <label className="space-y-1 text-[11px] text-zinc-400">
                                <span className="block">Remoção</span>
                                <select
                                  value={talkingConfig.smartCuts.mode}
                                  disabled={isJobRunning || !talkingConfig.smartCuts.enabled}
                                  onChange={(e) =>
                                    setTalkingConfig((prev) => ({
                                      ...prev,
                                      smartCuts: {
                                        ...prev.smartCuts,
                                        mode: e.target.value as SmartCutIntensity,
                                      },
                                    }))
                                  }
                                  className="w-full rounded-lg border border-zinc-800 bg-[#141416] px-2.5 py-1.5 text-xs text-zinc-100"
                                >
                                  <option value="light">Leve</option>
                                  <option value="balanced">Equilibrada</option>
                                  <option value="aggressive">Agressiva</option>
                                  <option value="manual">Manual (revisar)</option>
                                </select>
                              </label>
                              <label className="space-y-1 text-[11px] text-zinc-400">
                                <span className="block">Silêncio mín. (s)</span>
                                <input
                                  type="number"
                                  min={0.2}
                                  max={2.5}
                                  step={0.05}
                                  disabled={isJobRunning || !talkingConfig.smartCuts.enabled}
                                  value={talkingConfig.smartCuts.minSilenceSec}
                                  onChange={(e) =>
                                    setTalkingConfig((prev) => ({
                                      ...prev,
                                      smartCuts: {
                                        ...prev.smartCuts,
                                        minSilenceSec: Math.max(
                                          0.2,
                                          Math.min(2.5, Number(e.target.value) || 0.55)
                                        ),
                                      },
                                    }))
                                  }
                                  className="w-full rounded-lg border border-zinc-800 bg-[#141416] px-2.5 py-1.5 font-mono text-xs text-zinc-100 tabular-nums"
                                />
                              </label>
                            </div>
                            <label className="inline-flex items-center gap-2 text-[11px] text-zinc-300 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={talkingConfig.smartCuts.softTransitions}
                                disabled={isJobRunning || !talkingConfig.smartCuts.enabled}
                                onChange={(e) =>
                                  setTalkingConfig((prev) => ({
                                    ...prev,
                                    smartCuts: {
                                      ...prev.smartCuts,
                                      softTransitions: e.target.checked,
                                    },
                                  }))
                                }
                                className="h-3.5 w-3.5 rounded accent-white"
                              />
                              <span>Transições suaves entre cortes</span>
                            </label>
                          </div>

                          <div className="space-y-3">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-zinc-200">
                                Vícios de linguagem e repetições
                              </span>
                              <input
                                type="checkbox"
                                checked={talkingConfig.fillerRemoval.enabled}
                                disabled={isJobRunning}
                                onChange={(e) =>
                                  setTalkingConfig((prev) => ({
                                    ...prev,
                                    fillerRemoval: {
                                      ...prev.fillerRemoval,
                                      enabled: e.target.checked,
                                    },
                                  }))
                                }
                                className="h-4 w-4 rounded accent-white"
                              />
                            </div>
                            <p className="text-[11px] leading-relaxed text-zinc-400">
                              Identifica &ldquo;ééé&rdquo;, &ldquo;tipo&rdquo;, &ldquo;um&rdquo;, &ldquo;uh&rdquo; e repetições preservando palavras úteis ao sentido da frase.
                            </p>
                            <label className="inline-flex items-center gap-2 text-[11px] text-zinc-300 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={talkingConfig.fillerRemoval.autoApproveSafe}
                                disabled={
                                  isJobRunning || !talkingConfig.fillerRemoval.enabled
                                }
                                onChange={(e) =>
                                  setTalkingConfig((prev) => ({
                                    ...prev,
                                    fillerRemoval: {
                                      ...prev.fillerRemoval,
                                      autoApproveSafe: e.target.checked,
                                    },
                                  }))
                                }
                                className="h-3.5 w-3.5 rounded accent-white"
                              />
                              <span>Remover automaticamente vícios seguros</span>
                            </label>
                          </div>
                        </div>

                        {/* Layout, Zoom, B-Roll, Graphics, Hooks */}
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4 text-xs">
                          <label className="space-y-1">
                            <span className="block text-[11px] font-medium text-zinc-400">
                              Proporção
                            </span>
                            <select
                              value={aspectRatio}
                              disabled={isJobRunning}
                              onChange={(e) => {
                                const nextRatio = e.target.value as AspectRatio;
                                setAspectRatio(nextRatio);
                                if (nextRatio !== '9:16' && framingMode === 'split_screen') {
                                  setFramingMode('smart_layout');
                                  setTalkingConfig((prev) => ({
                                    ...prev,
                                    smartLayoutMode: 'active_speaker',
                                  }));
                                }
                              }}
                              className="w-full rounded-lg border border-zinc-800 bg-[#09090B] px-2.5 py-2 text-xs text-zinc-100"
                            >
                              <option value="9:16">Vertical (9:16)</option>
                              <option value="16:9">Horizontal (16:9)</option>
                              <option value="1:1">Quadrado (1:1)</option>
                            </select>
                          </label>

                          <label className="space-y-1">
                            <span className="block text-[11px] font-medium text-zinc-400">
                              Smart Layout
                            </span>
                            <select
                              value={talkingConfig.smartLayoutMode}
                              disabled={isJobRunning}
                              onChange={(e) => {
                                const mode = e.target.value as SmartCropMode;
                                setTalkingConfig((prev) => ({
                                  ...prev,
                                  smartLayoutMode: mode,
                                }));
                                if (mode === 'multiple_speakers') {
                                  setFramingMode('split_screen');
                                  setAspectRatio('9:16');
                                } else if (mode === 'manual') {
                                  setFramingMode('center');
                                } else {
                                  setFramingMode('smart_layout');
                                }
                              }}
                              className="w-full rounded-lg border border-zinc-800 bg-[#09090B] px-2.5 py-2 text-xs text-zinc-100"
                            >
                              <option value="smart_dynamic">Smart Dynamic</option>
                              <option value="single_speaker">Uma pessoa</option>
                              <option value="active_speaker">Falante ativo</option>
                              <option value="multiple_speakers">Dividido (9:16)</option>
                              <option value="manual">Manual</option>
                            </select>
                          </label>

                          <label className="space-y-1">
                            <span className="block text-[11px] font-medium text-zinc-400">
                              Smart Zoom
                            </span>
                            <select
                              value={
                                talkingConfig.smartZoom.enabled
                                  ? talkingConfig.smartZoom.intensity
                                  : 'off'
                              }
                              disabled={isJobRunning}
                              onChange={(e) => {
                                const val = e.target.value as SmartZoomIntensity;
                                setTalkingConfig((prev) => ({
                                  ...prev,
                                  smartZoom: {
                                    enabled: val !== 'off',
                                    intensity: val,
                                  },
                                }));
                              }}
                              className="w-full rounded-lg border border-zinc-800 bg-[#09090B] px-2.5 py-2 text-xs text-zinc-100"
                            >
                              <option value="off">Desativado</option>
                              <option value="light">Leve</option>
                              <option value="medium">Médio</option>
                              <option value="strong">Forte</option>
                              <option value="dynamic">Dinâmico</option>
                            </select>
                          </label>

                          <label className="space-y-1">
                            <span className="block text-[11px] font-medium text-zinc-400">
                              Auto B-Roll
                            </span>
                            <select
                              value={talkingConfig.broll.mode}
                              disabled={isJobRunning}
                              onChange={(e) =>
                                setTalkingConfig((prev) => ({
                                  ...prev,
                                  broll: {
                                    mode: e.target.value as BRollSuggestionMode,
                                  },
                                }))
                              }
                              className="w-full rounded-lg border border-zinc-800 bg-[#09090B] px-2.5 py-2 text-xs text-zinc-100"
                            >
                              <option value="auto">Automático</option>
                              <option value="suggested">Sugerido (revisar)</option>
                              <option value="manual">Apenas manual</option>
                              <option value="none">Desativado</option>
                            </select>
                          </label>
                        </div>

                        {/* Graphics & Hook Generator */}
                        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-zinc-300">
                          <label className="inline-flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={talkingConfig.smartGraphics.enabled}
                              disabled={isJobRunning}
                              onChange={(e) =>
                                setTalkingConfig((prev) => ({
                                  ...prev,
                                  smartGraphics: { enabled: e.target.checked },
                                }))
                              }
                              className="h-3.5 w-3.5 rounded accent-white"
                            />
                            <span>Smart Graphics (estatísticas e palavras-chave)</span>
                          </label>

                          <label className="inline-flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={talkingConfig.hookGenerator.enabled}
                              disabled={isJobRunning}
                              onChange={(e) =>
                                setTalkingConfig((prev) => ({
                                  ...prev,
                                  hookGenerator: {
                                    ...prev.hookGenerator,
                                    enabled: e.target.checked,
                                  },
                                }))
                              }
                              className="h-3.5 w-3.5 rounded accent-white"
                            />
                            <span>Gerar 3 ganchos de abertura</span>
                          </label>

                          <label className="inline-flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={talkingConfig.hookGenerator.animatedIntro}
                              disabled={
                                isJobRunning || !talkingConfig.hookGenerator.enabled
                              }
                              onChange={(e) =>
                                setTalkingConfig((prev) => ({
                                  ...prev,
                                  hookGenerator: {
                                    ...prev.hookGenerator,
                                    animatedIntro: e.target.checked,
                                  },
                                }))
                              }
                              className="h-3.5 w-3.5 rounded accent-white"
                            />
                            <span>Intro animada no gancho</span>
                          </label>
                        </div>

                        {/* Audio Enhancement + Music */}
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 rounded-xl border border-zinc-800/80 bg-[#09090B] p-4 text-xs">
                          <div className="space-y-3">
                            <div className="flex items-center justify-between">
                              <span className="inline-flex items-center gap-1.5 font-medium text-zinc-200">
                                <Volume2 className="h-3.5 w-3.5 text-zinc-400" />
                                Aprimoramento de áudio
                              </span>
                              <input
                                type="checkbox"
                                checked={talkingConfig.audioEnhancement.enabled}
                                disabled={isJobRunning || !media.hasAudio}
                                onChange={(e) =>
                                  setTalkingConfig((prev) => ({
                                    ...prev,
                                    audioEnhancement: {
                                      ...prev.audioEnhancement,
                                      enabled: e.target.checked,
                                    },
                                  }))
                                }
                                className="h-4 w-4 rounded accent-white"
                              />
                            </div>

                            <select
                              value={talkingConfig.audioEnhancement.preset}
                              disabled={
                                isJobRunning ||
                                !media.hasAudio ||
                                !talkingConfig.audioEnhancement.enabled
                              }
                              onChange={(e) =>
                                setTalkingConfig((prev) => ({
                                  ...prev,
                                  audioEnhancement: resolveClientAudioPreset(
                                    e.target.value as AudioEnhancementPreset,
                                    prev.audioEnhancement.enabled
                                  ),
                                }))
                              }
                              className="w-full rounded-lg border border-zinc-800 bg-[#141416] px-2.5 py-1.5 text-xs text-zinc-100"
                            >
                              {(
                                Object.keys(AUDIO_PRESET_LABELS) as AudioEnhancementPreset[]
                              ).map((key) => (
                                <option key={key} value={key}>
                                  {AUDIO_PRESET_LABELS[key]}
                                </option>
                              ))}
                            </select>

                            <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] text-zinc-300">
                              {(
                                [
                                  ['noiseReduction', 'Reduzir ruído'],
                                  ['hissReduction', 'Chiado'],
                                  ['normalize', 'Normalizar'],
                                  ['compression', 'Compressor'],
                                  ['voiceEq', 'EQ de voz'],
                                ] as const
                              ).map(([field, label]) => (
                                <label
                                  key={field}
                                  className="inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                  <input
                                    type="checkbox"
                                    checked={talkingConfig.audioEnhancement[field]}
                                    disabled={
                                      isJobRunning ||
                                      !media.hasAudio ||
                                      !talkingConfig.audioEnhancement.enabled
                                    }
                                    onChange={(e) =>
                                      setTalkingConfig((prev) => ({
                                        ...prev,
                                        audioEnhancement: {
                                          ...prev.audioEnhancement,
                                          [field]: e.target.checked,
                                        },
                                      }))
                                    }
                                    className="h-3.5 w-3.5 rounded accent-white"
                                  />
                                  <span>{label}</span>
                                </label>
                              ))}
                            </div>
                          </div>

                          <div className="space-y-3">
                            <div className="flex items-center justify-between">
                              <span className="inline-flex items-center gap-1.5 font-medium text-zinc-200">
                                <Music className="h-3.5 w-3.5 text-zinc-400" />
                                Música de fundo
                              </span>
                              <input
                                type="checkbox"
                                checked={talkingConfig.backgroundMusic.enabled}
                                disabled={isJobRunning || !media.hasAudio}
                                onChange={(e) =>
                                  setTalkingConfig((prev) => ({
                                    ...prev,
                                    backgroundMusic: {
                                      ...prev.backgroundMusic,
                                      enabled: e.target.checked,
                                    },
                                  }))
                                }
                                className="h-4 w-4 rounded accent-white"
                              />
                            </div>

                            <div className="flex items-center gap-2">
                              <select
                                value={talkingConfig.backgroundMusic.trackId}
                                disabled={
                                  isJobRunning ||
                                  !media.hasAudio ||
                                  !talkingConfig.backgroundMusic.enabled
                                }
                                onChange={(e) =>
                                  setTalkingConfig((prev) => ({
                                    ...prev,
                                    backgroundMusic: {
                                      ...prev.backgroundMusic,
                                      trackId: e.target.value,
                                      customRelativePath: undefined,
                                      customFilename: undefined,
                                    },
                                  }))
                                }
                                className="flex-1 rounded-lg border border-zinc-800 bg-[#141416] px-2.5 py-1.5 text-xs text-zinc-100"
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
                                ).map((track) => (
                                  <option key={track.id} value={track.id}>
                                    {track.name} · {track.mood}
                                  </option>
                                ))}
                              </select>

                              <input
                                ref={musicUploadRef}
                                type="file"
                                accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg"
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f) void handleUploadCustomMusic(f);
                                  e.target.value = '';
                                }}
                              />
                              <button
                                type="button"
                                disabled={uploadingMusic || isJobRunning || !media.hasAudio}
                                onClick={() => musicUploadRef.current?.click()}
                                className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-[#141416] px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                              >
                                <Upload className="h-3 w-3" />
                                {uploadingMusic ? 'Enviando...' : 'Enviar áudio'}
                              </button>
                            </div>

                            {talkingConfig.backgroundMusic.customFilename && (
                              <p className="text-[11px] text-emerald-400 truncate">
                                Faixa personalizada: {talkingConfig.backgroundMusic.customFilename}
                              </p>
                            )}

                            <div className="flex flex-wrap items-center justify-between gap-3 text-[11px] text-zinc-300">
                              <label className="flex items-center gap-2 flex-1 min-w-[140px]">
                                <span>Vol.</span>
                                <input
                                  type="range"
                                  min={0.03}
                                  max={0.35}
                                  step={0.01}
                                  disabled={
                                    isJobRunning || !talkingConfig.backgroundMusic.enabled
                                  }
                                  value={talkingConfig.backgroundMusic.volume}
                                  onChange={(e) =>
                                    setTalkingConfig((prev) => ({
                                      ...prev,
                                      backgroundMusic: {
                                        ...prev.backgroundMusic,
                                        volume: Number(e.target.value),
                                      },
                                    }))
                                  }
                                  className="flex-1 accent-white"
                                />
                                <span className="font-mono tabular-nums w-8 text-right">
                                  {Math.round(talkingConfig.backgroundMusic.volume * 100)}%
                                </span>
                              </label>
                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={talkingConfig.backgroundMusic.autoDucking}
                                  disabled={
                                    isJobRunning || !talkingConfig.backgroundMusic.enabled
                                  }
                                  onChange={(e) =>
                                    setTalkingConfig((prev) => ({
                                      ...prev,
                                      backgroundMusic: {
                                        ...prev.backgroundMusic,
                                        autoDucking: e.target.checked,
                                      },
                                    }))
                                  }
                                  className="h-3.5 w-3.5 rounded accent-white"
                                />
                                <span>Auto-ducking na fala</span>
                              </label>
                            </div>
                          </div>
                        </div>

                        {/* Color Preset & Export Settings */}
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
                          <label className="space-y-1">
                            <span className="block text-[11px] font-medium text-zinc-400">
                              Cor e iluminação
                            </span>
                            <select
                              value={
                                talkingConfig.videoEnhancement.enabled
                                  ? talkingConfig.videoEnhancement.preset
                                  : 'off'
                              }
                              disabled={isJobRunning}
                              onChange={(e) => {
                                const val = e.target.value;
                                if (val === 'off') {
                                  setTalkingConfig((prev) => ({
                                    ...prev,
                                    videoEnhancement: {
                                      ...prev.videoEnhancement,
                                      enabled: false,
                                    },
                                  }));
                                } else {
                                  setTalkingConfig((prev) => ({
                                    ...prev,
                                    videoEnhancement: resolveClientColorPreset(
                                      val as ColorEnhancementPreset,
                                      true
                                    ),
                                  }));
                                }
                              }}
                              className="w-full rounded-lg border border-zinc-800 bg-[#09090B] px-2.5 py-2 text-xs text-zinc-100"
                            >
                              <option value="off">Original (sem filtro)</option>
                              {(
                                Object.keys(COLOR_PRESET_LABELS) as ColorEnhancementPreset[]
                              ).map((key) => (
                                <option key={key} value={key}>
                                  {COLOR_PRESET_LABELS[key]}
                                </option>
                              ))}
                            </select>
                          </label>

                          <label className="space-y-1">
                            <span className="block text-[11px] font-medium text-zinc-400">
                              Resolução de exportação
                            </span>
                            <select
                              value={talkingConfig.exportSettings.resolution}
                              disabled={isJobRunning}
                              onChange={(e) =>
                                setTalkingConfig((prev) => ({
                                  ...prev,
                                  exportSettings: {
                                    ...prev.exportSettings,
                                    resolution: e.target.value as TalkingExportResolution,
                                  },
                                }))
                              }
                              className="w-full rounded-lg border border-zinc-800 bg-[#09090B] px-2.5 py-2 text-xs text-zinc-100"
                            >
                              <option value="720p">720p (HD)</option>
                              <option value="1080p">1080p (Full HD)</option>
                              <option value="4k">4K (Ultra HD)</option>
                            </select>
                          </label>

                          <label className="space-y-1">
                            <span className="block text-[11px] font-medium text-zinc-400">
                              Codec de vídeo
                            </span>
                            <select
                              value={talkingConfig.exportSettings.codec}
                              disabled={isJobRunning}
                              onChange={(e) =>
                                setTalkingConfig((prev) => ({
                                  ...prev,
                                  exportSettings: {
                                    ...prev.exportSettings,
                                    codec: e.target.value as TalkingExportCodec,
                                  },
                                }))
                              }
                              className="w-full rounded-lg border border-zinc-800 bg-[#09090B] px-2.5 py-2 text-xs text-zinc-100"
                            >
                              <option value="h264">H.264 (MP4 compatível)</option>
                              <option value="h265">H.265 / HEVC</option>
                            </select>
                          </label>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Clipping Section */}
                  <div className="space-y-3.5 border-t border-zinc-800/80 pt-5">
                    <div className="flex items-center gap-3">
                      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-900 border border-zinc-800 text-zinc-200">
                        <Scissors className="h-4 w-4" />
                      </div>
                      <span className="text-sm font-medium text-zinc-100">
                        Cortes automáticos
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-6 gap-y-3 pl-11 text-xs">
                      <label className="inline-flex items-center gap-2 text-zinc-400">
                        <span>Duração:</span>
                        <select
                          value={durationPreset}
                          disabled={isJobRunning}
                          onChange={(e) =>
                            handleDurationPresetChange(e.target.value as DurationPresetId)
                          }
                          className="rounded-md bg-transparent font-medium text-zinc-200 focus:outline-none cursor-pointer"
                        >
                          <option value="auto" className="bg-[#141416]">Padrão (15–60s)</option>
                          <option value="short" className="bg-[#141416]">Rápidos (5–25s)</option>
                          <option value="medium" className="bg-[#141416]">Médios (20–60s)</option>
                          <option value="long" className="bg-[#141416]">Longos (45–120s)</option>
                          <option value="custom" className="bg-[#141416]">Personalizado</option>
                        </select>
                      </label>

                      <label className="inline-flex items-center gap-2 text-zinc-400">
                        <span>Quantidade:</span>
                        <select
                          value={targetClips}
                          disabled={isJobRunning}
                          onChange={(e) => setTargetClips(Number(e.target.value))}
                          className="rounded-md bg-transparent font-medium text-zinc-200 focus:outline-none cursor-pointer"
                        >
                          {[1, 2, 3, 5, 8].map((n) => (
                            <option key={n} value={n} className="bg-[#141416]">
                              Até {n} {n === 1 ? 'corte' : 'cortes'}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="inline-flex items-center gap-2 text-zinc-400">
                        <span>Mín. (s):</span>
                        <input
                          type="number"
                          min={5}
                          max={60}
                          disabled={isJobRunning}
                          value={minDurationSec}
                          onChange={(e) => {
                            setDurationPreset('custom');
                            setMinDurationSec(Math.max(5, Math.min(60, Number(e.target.value) || 5)));
                          }}
                          className="w-16 rounded-md border border-zinc-800 bg-[#09090B] px-2 py-1 font-mono text-xs text-zinc-100 tabular-nums focus:border-zinc-600 focus:outline-none"
                        />
                      </label>

                      <label className="inline-flex items-center gap-2 text-zinc-400">
                        <span>Máx. (s):</span>
                        <input
                          type="number"
                          min={15}
                          max={180}
                          disabled={isJobRunning}
                          value={maxDurationSec}
                          onChange={(e) => {
                            setDurationPreset('custom');
                            setMaxDurationSec(Math.max(15, Math.min(180, Number(e.target.value) || 15)));
                          }}
                          className="w-16 rounded-md border border-zinc-800 bg-[#09090B] px-2 py-1 font-mono text-xs text-zinc-100 tabular-nums focus:border-zinc-600 focus:outline-none"
                        />
                      </label>
                    </div>

                    {!longVideoEnabled &&
                      !gamingEnabled &&
                      !talkingEditEnabled &&
                      renderMomentsPromptField('pl-0 sm:pl-11')}
                  </div>

                  {/* Captions Section */}
                  <div className="space-y-4 border-t border-zinc-800/80 pt-5">
                    <p className="text-xs font-medium text-zinc-400">Essenciais</p>

                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-900 border border-zinc-800 text-zinc-200">
                          <Captions className="h-4 w-4" />
                        </div>
                        <span className="text-sm font-medium text-zinc-100">
                          Legendas automáticas
                        </span>
                      </div>
                      <SwitchToggle
                        checked={captionsEnabled && Boolean(media.hasAudio)}
                        onChange={(next) => setCaptionsEnabled(next)}
                        label="Ativar legendas automáticas"
                      />
                    </div>

                    {captionsEnabled && media.hasAudio && (
                      <div className="space-y-4 pl-0 sm:pl-11">
                        {/* Visual Subtitle Preset Carousel */}
                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-zinc-400">
                              Estilo das legendas
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => scrollSubtitleCarousel('left')}
                                aria-label="Estilos anteriores"
                                className="flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-800 bg-[#09090B] text-zinc-300 hover:border-zinc-700 hover:text-white transition-colors"
                              >
                                <ChevronLeft className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => scrollSubtitleCarousel('right')}
                                aria-label="Próximos estilos"
                                className="flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-800 bg-[#09090B] text-zinc-300 hover:border-zinc-700 hover:text-white transition-colors"
                              >
                                <ChevronRight className="h-4 w-4" />
                              </button>
                            </div>
                          </div>

                          <div
                            ref={subtitleCarouselRef}
                            className="flex gap-3 overflow-x-auto scroll-smooth snap-x snap-mandatory pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                          >
                            {SUBTITLE_PRESETS.map((preset) => {
                              const selected = preset.id === presetId;
                              const samplePrimary = preset.style.uppercase
                                ? 'PARA'
                                : 'Para';
                              const sampleHighlight = preset.style.uppercase
                                ? 'COMEÇAR'
                                : 'começar';

                              return (
                                <button
                                  key={preset.id}
                                  type="button"
                                  disabled={isJobRunning}
                                  onClick={() => handleSelectSubtitlePreset(preset.id)}
                                  className="group w-36 shrink-0 snap-start text-left space-y-1.5 focus:outline-none"
                                >
                                  <div
                                    className={`relative flex h-24 items-center justify-center rounded-xl p-3 transition-colors ${
                                      selected
                                        ? 'border-2 border-white bg-[#242429]'
                                        : 'border border-zinc-800 bg-[#1C1C1F] group-hover:border-zinc-700'
                                    }`}
                                  >
                                    {selected && (
                                      <span className="absolute top-2 left-2 rounded bg-zinc-900/90 px-1.5 py-0.5 text-[10px] font-medium text-zinc-200">
                                        Selecionado
                                      </span>
                                    )}
                                    <span
                                      className="text-center text-sm font-bold leading-tight tracking-tight"
                                      style={{
                                        color: preset.style.primaryColor,
                                        backgroundColor: preset.style.backgroundBox
                                          ? preset.style.backgroundColor
                                          : 'transparent',
                                        padding: preset.style.backgroundBox
                                          ? '3px 7px'
                                          : '0',
                                        borderRadius: preset.style.backgroundBox
                                          ? '4px'
                                          : '0',
                                      }}
                                    >
                                      {samplePrimary}{' '}
                                      <span
                                        style={{
                                          color: preset.style.wordHighlight
                                            ? preset.style.highlightColor
                                            : preset.style.primaryColor,
                                        }}
                                      >
                                        {sampleHighlight}
                                      </span>
                                    </span>
                                  </div>
                                  <p className="text-center text-[11px] font-medium text-zinc-400 group-hover:text-zinc-200 truncate">
                                    {preset.name}
                                  </p>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Wired Caption Fine-Tuning Row */}
                        <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5 text-xs text-zinc-400">
                          <label className="inline-flex items-center gap-2">
                            <span>Posição:</span>
                            <select
                              value={captionPosition}
                              disabled={isJobRunning}
                              onChange={(e) =>
                                setCaptionPosition(e.target.value as SubtitlePosition)
                              }
                              className="rounded-md border border-zinc-800 bg-[#09090B] px-2.5 py-1 text-xs text-zinc-200 focus:outline-none"
                            >
                              <option value="bottom">Inferior</option>
                              <option value="middle">Centro</option>
                              <option value="top">Superior</option>
                            </select>
                          </label>

                          <label className="inline-flex items-center gap-2">
                            <span>Animação:</span>
                            <select
                              value={captionAnimation}
                              disabled={isJobRunning}
                              onChange={(e) =>
                                setCaptionAnimation(
                                  e.target.value as 'pop' | 'fade' | 'none'
                                )
                              }
                              className="rounded-md border border-zinc-800 bg-[#09090B] px-2.5 py-1 text-xs text-zinc-200 focus:outline-none"
                            >
                              {CAPTION_ANIMATION_OPTIONS.map((opt) => (
                                <option key={opt.id} value={opt.id}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </label>

                          <label className="inline-flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={wordHighlight}
                              disabled={isJobRunning}
                              onChange={(e) => setWordHighlight(e.target.checked)}
                              className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-900 accent-white"
                            />
                            <span className="text-zinc-300">Destaque palavra por palavra</span>
                          </label>

                          <label className="inline-flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={uppercaseCaptions}
                              disabled={isJobRunning}
                              onChange={(e) => setUppercaseCaptions(e.target.checked)}
                              className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-900 accent-white"
                            />
                            <span className="text-zinc-300">Caixa alta</span>
                          </label>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Auto Hook Section */}
                  <div className="space-y-4 border-t border-zinc-800/80 pt-5">
                    <AutoHookPanel
                      value={autoHookConfig}
                      onChange={setAutoHookConfig}
                      disabled={isJobRunning}
                      favoriteHeadlines={favoriteHookHeadlines}
                      onToggleFavoriteHeadline={(h) =>
                        void handleToggleFavoriteHookHeadline(h)
                      }
                      onGenerateSuggestions={
                        media ? handleGenerateWorkspaceHookSuggestions : undefined
                      }
                      generatingSuggestions={generatingHookSuggestions}
                      onAnalyzeFacePosition={
                        media ? handleAnalyzeWorkspaceHookPosition : undefined
                      }
                      analyzingPosition={analyzingHookPosition}
                      fallbackHeadline={project.name}
                    />

                    {autoHookConfig.enabled && (
                      <div className="sm:pl-11">
                        <div className="rounded-xl border border-zinc-800 bg-[#09090B] p-3.5 space-y-2.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-medium text-zinc-300">
                              Pré-visualização em tempo real ({effectiveAspectRatio})
                            </span>
                            <span className="font-mono text-[11px] text-zinc-500">
                              {getClientAutoHookTemplate(autoHookConfig.styleId).name} ·{' '}
                              {autoHookConfig.mode === 'visual_intro'
                                ? 'Intro visual'
                                : 'Overlay'}{' '}
                              · arraste para ajustar
                            </span>
                          </div>
                          <div className="flex justify-center">
                            <div
                              className={`relative overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950 ${
                                effectiveAspectRatio === '9:16'
                                  ? 'aspect-[9/16] w-48'
                                  : effectiveAspectRatio === '4:5'
                                    ? 'aspect-[4/5] w-52'
                                    : effectiveAspectRatio === '1:1'
                                      ? 'aspect-square w-60'
                                      : 'aspect-video w-full max-w-md'
                              }`}
                            >
                              {thumbUrl ? (
                                <img
                                  src={thumbUrl}
                                  alt="Pré-visualização do Auto Hook"
                                  className="h-full w-full object-cover opacity-80"
                                />
                              ) : (
                                <div className="h-full w-full bg-gradient-to-b from-zinc-900 to-zinc-950" />
                              )}
                              <AutoHookPreviewOverlay
                                autoHook={autoHookConfig}
                                fallbackTitle={project.name}
                                aspectRatio={effectiveAspectRatio}
                                forceVisible
                                interactive
                                showFaceGuide
                                onChangePosition={(nextPos) =>
                                  setAutoHookConfig((prev) => ({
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
                              {captionsEnabled && media?.hasAudio && (
                                <div
                                  className={`pointer-events-none absolute left-3 right-3 text-center ${
                                    captionPosition === 'top'
                                      ? 'top-3'
                                      : captionPosition === 'middle'
                                        ? 'top-1/2 -translate-y-1/2'
                                        : 'bottom-3'
                                  }`}
                                >
                                  <span className="inline-block rounded bg-black/70 px-2 py-0.5 text-[10px] font-bold text-yellow-300">
                                    Legenda sincronizada
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Motion graphics, AI Emojis & Auto B-roll */}
                  <div className="space-y-4 pt-1">
                    {/* Motion graphics */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div
                            className={`flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${
                              motionGraphicsConfig.enabled
                                ? 'border-white bg-white text-zinc-950'
                                : 'border-zinc-800 bg-zinc-900 text-zinc-300'
                            }`}
                          >
                            <Sparkles className="h-4 w-4" />
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium text-zinc-100">
                              AI Motion graphics
                            </span>
                            <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-medium text-zinc-300">
                              IA
                            </span>
                          </div>
                        </div>

                        <SwitchToggle
                          checked={motionGraphicsConfig.enabled}
                          disabled={isJobRunning}
                          onChange={(next) => setMotionGraphics(next)}
                          label="Ativar AI Motion graphics"
                        />
                      </div>

                      {motionGraphicsConfig.enabled && (
                        <div className="ml-11 space-y-3 rounded-lg border border-zinc-800 bg-[#09090B] p-3 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-medium text-zinc-300">
                              Template visual
                            </span>
                            <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(motionGraphicsConfig.autoSelectTemplate)}
                                disabled={isJobRunning}
                                onChange={(e) =>
                                  setMotionGraphicsConfig((prev) => ({
                                    ...prev,
                                    autoSelectTemplate: e.target.checked,
                                  }))
                                }
                                className="h-3.5 w-3.5 accent-indigo-500"
                              />
                              Automático por conteúdo
                            </label>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                            {Object.values(CLIENT_MOTION_TEMPLATES).map((tpl) => {
                              const active = motionGraphicsConfig.templateId === tpl.id;
                              return (
                                <button
                                  key={tpl.id}
                                  type="button"
                                  disabled={isJobRunning}
                                  onClick={() =>
                                    setMotionGraphicsConfig((prev) => ({
                                      ...prev,
                                      templateId: tpl.id as MotionTemplateId,
                                      autoSelectTemplate: false,
                                    }))
                                  }
                                  className={`flex items-center gap-1.5 rounded border px-2 py-1.5 text-[11px] transition-colors ${
                                    active
                                      ? 'border-indigo-400 bg-indigo-500/15 text-zinc-100'
                                      : 'border-zinc-800 bg-[#141416] text-zinc-300 hover:border-zinc-700'
                                  }`}
                                >
                                  <span
                                    className="h-2.5 w-2.5 shrink-0 rounded-sm"
                                    style={{ backgroundColor: tpl.accentColor }}
                                  />
                                  <span className="truncate">{tpl.name}</span>
                                </button>
                              );
                            })}
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[11px] text-zinc-400">Intensidade:</span>
                              {(['low', 'medium', 'high'] as MotionIntensity[]).map((lvl) => (
                                <button
                                  key={lvl}
                                  type="button"
                                  disabled={isJobRunning}
                                  onClick={() =>
                                    setMotionGraphicsConfig((prev) => ({
                                      ...prev,
                                      intensity: lvl,
                                      smartTiming: {
                                        ...prev.smartTiming,
                                        maxConcurrent: lvl === 'high' ? 3 : 2,
                                      },
                                    }))
                                  }
                                  className={`rounded px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${
                                    motionGraphicsConfig.intensity === lvl
                                      ? 'bg-zinc-800 text-zinc-100'
                                      : 'text-zinc-400 hover:text-zinc-200'
                                  }`}
                                >
                                  {lvl === 'low' ? 'Baixa' : lvl === 'high' ? 'Alta' : 'Média'}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-2 pt-1 border-t border-zinc-800">
                            {(Object.keys(MOTION_CATEGORY_LABELS) as MotionElementCategory[]).map(
                              (cat) => (
                                <label
                                  key={cat}
                                  className="inline-flex items-center gap-1.5 rounded border border-zinc-800 bg-[#141416] px-2 py-1 text-[11px] text-zinc-300 cursor-pointer"
                                >
                                  <input
                                    type="checkbox"
                                    disabled={isJobRunning}
                                    checked={motionGraphicsConfig.enabledCategories[cat]}
                                    onChange={(e) =>
                                      setMotionGraphicsConfig((prev) => ({
                                        ...prev,
                                        enabledCategories: {
                                          ...prev.enabledCategories,
                                          [cat]: e.target.checked,
                                        },
                                      }))
                                    }
                                    className="h-3.5 w-3.5 accent-indigo-500"
                                  />
                                  <span>{MOTION_CATEGORY_LABELS[cat]}</span>
                                </label>
                              )
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* AI Emojis */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div
                            className={`flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${
                              aiEmojis && captionsEnabled && media.hasAudio
                                ? 'border-white bg-white text-zinc-950'
                                : 'border-zinc-800 bg-zinc-900 text-zinc-300'
                            }`}
                          >
                            <Smile className="h-4 w-4" />
                          </div>
                          <span className="text-sm font-medium text-zinc-100">
                            AI Emojis
                          </span>
                        </div>

                        <SwitchToggle
                          checked={aiEmojis && captionsEnabled && Boolean(media.hasAudio)}
                          disabled={isJobRunning || !media.hasAudio}
                          onChange={(next) => {
                            setAiEmojis(next);
                            if (next && !captionsEnabled && media.hasAudio) {
                              setCaptionsEnabled(true);
                            }
                          }}
                          label="Ativar AI Emojis"
                        />
                      </div>

                      {aiEmojis && captionsEnabled && media.hasAudio && (
                        <div className="pl-11 flex items-center gap-1.5">
                          {AI_EMOJI_INTENSITY_OPTIONS.map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              disabled={isJobRunning}
                              onClick={() => setAiEmojiIntensity(opt.id)}
                              className={`flex-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                                aiEmojiIntensity === opt.id
                                  ? 'border-indigo-500 bg-indigo-500/15 text-indigo-200'
                                  : 'border-zinc-800 bg-[#09090B] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Auto B-roll */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div
                          className={`flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${
                            autoBroll
                              ? 'border-white bg-white text-zinc-950'
                              : 'border-zinc-800 bg-zinc-900 text-zinc-300'
                          }`}
                        >
                          <Film className="h-4 w-4" />
                        </div>
                        <span className="text-sm font-medium text-zinc-100">
                          Auto B-roll
                        </span>
                      </div>

                      <div className="flex items-center gap-3">
                        <select
                          value={autoBrollMode}
                          disabled={isJobRunning}
                          aria-label="Estilo de Auto B-roll"
                          onChange={(e) =>
                            setAutoBrollMode(e.target.value as AutoBrollMode)
                          }
                          className="bg-transparent text-xs font-medium text-zinc-300 focus:outline-none cursor-pointer disabled:opacity-60"
                        >
                          <option value="dynamic_cutaway" className="bg-[#141416]">
                            Cutaway dinâmico
                          </option>
                          <option value="ambient_frame" className="bg-[#141416]">
                            Enquadramento ambiente
                          </option>
                        </select>

                        <SwitchToggle
                          checked={autoBroll}
                          disabled={isJobRunning}
                          onChange={(next) => setAutoBroll(next)}
                          label="Ativar Auto B-roll"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Sound sharp / Speech cleanup Section */}
                  <div className="space-y-4 border-t border-zinc-800/80 pt-5">
                    <p className="text-xs font-medium text-zinc-400">Som limpo</p>

                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div
                            className={`flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${
                              speechCleanup && media.hasAudio
                                ? 'border-white bg-white text-zinc-950'
                                : 'border-zinc-800 bg-zinc-900 text-zinc-300'
                            }`}
                          >
                            <AudioLines className="h-4 w-4" />
                          </div>
                          <div>
                            <span className="block text-sm font-medium text-zinc-100">
                              Limpeza de fala (Speech Cleanup)
                            </span>
                            <span className="block text-[11px] text-zinc-400">
                              Remove pausas longas, vícios e tentativas ruins
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-3">
                          <select
                            value={speechCleanupMode}
                            disabled={isJobRunning || !media.hasAudio}
                            aria-label="Modo de limpeza de fala"
                            onChange={(e) =>
                              setSpeechCleanupMode(
                                e.target.value as SpeechCleanupMode
                              )
                            }
                            className="bg-transparent text-xs font-medium text-zinc-300 focus:outline-none cursor-pointer disabled:opacity-60"
                          >
                            <option value="pauses_and_noise" className="bg-[#141416]">
                              Reduzir ruído e nivelar
                            </option>
                            <option value="noise_only" className="bg-[#141416]">
                              Redução leve de ruído
                            </option>
                          </select>

                          <SwitchToggle
                            checked={speechCleanup && Boolean(media.hasAudio)}
                            disabled={isJobRunning || !media.hasAudio}
                            onChange={(next) => setSpeechCleanup(next)}
                            label="Ativar limpeza de fala"
                          />
                        </div>
                      </div>

                      {speechCleanup && media.hasAudio && (
                        <div className="ml-11 space-y-3 rounded-xl border border-zinc-800 bg-[#09090B] p-3.5 text-xs">
                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="font-medium text-zinc-200">Shorten Pauses</span>
                              <div className="flex items-center gap-2">
                                <select
                                  value={speechCleanupConfig.pauseMode}
                                  disabled={isJobRunning}
                                  onChange={(e) => {
                                    const mode = e.target.value as SpeechCleanupPauseMode;
                                    setSpeechCleanupConfig((prev) => ({
                                      ...prev,
                                      pauseMode: mode,
                                      shortenPauses: mode !== 'off',
                                    }));
                                  }}
                                  className="rounded border border-zinc-800 bg-[#141416] px-2 py-1 text-[11px] text-zinc-200 focus:outline-none"
                                >
                                  {PAUSE_MODE_OPTIONS.map((opt) => (
                                    <option key={opt.id} value={opt.id}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                                {speechCleanupConfig.pauseMode !== 'off' && (
                                  <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                                    &ge; {speechCleanupConfig.minSilenceSec.toFixed(2)}s
                                  </span>
                                )}
                              </div>
                            </div>
                            {speechCleanupConfig.pauseMode !== 'off' && (
                              <input
                                type="range"
                                min={0.25}
                                max={2.0}
                                step={0.05}
                                disabled={isJobRunning}
                                value={speechCleanupConfig.minSilenceSec}
                                onChange={(e) =>
                                  setSpeechCleanupConfig((prev) => ({
                                    ...prev,
                                    minSilenceSec: Number(e.target.value) || 0.55,
                                  }))
                                }
                                className="w-full accent-indigo-500"
                              />
                            )}
                          </div>

                          <div className="space-y-1.5 border-t border-zinc-800/80 pt-2.5">
                            <label className="flex items-center justify-between cursor-pointer">
                              <span className="font-medium text-zinc-200">
                                Clean Up Filler Words
                              </span>
                              <input
                                type="checkbox"
                                disabled={isJobRunning}
                                checked={speechCleanupConfig.cleanFillerWords}
                                onChange={(e) =>
                                  setSpeechCleanupConfig((prev) => ({
                                    ...prev,
                                    cleanFillerWords: e.target.checked,
                                  }))
                                }
                                className="h-3.5 w-3.5 accent-indigo-500"
                              />
                            </label>
                            {speechCleanupConfig.cleanFillerWords && (
                              <div className="grid grid-cols-2 gap-1.5 pt-1">
                                {FILLER_CATEGORY_OPTIONS.map((cat) => (
                                  <label
                                    key={cat.key}
                                    className="flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer"
                                  >
                                    <input
                                      type="checkbox"
                                      disabled={isJobRunning}
                                      checked={
                                        speechCleanupConfig.fillerCategories[
                                          cat.key as keyof SpeechCleanupFillerCategories
                                        ]
                                      }
                                      onChange={() =>
                                        setSpeechCleanupConfig((prev) => ({
                                          ...prev,
                                          fillerCategories: {
                                            ...prev.fillerCategories,
                                            [cat.key]:
                                              !prev.fillerCategories[
                                                cat.key as keyof SpeechCleanupFillerCategories
                                              ],
                                          },
                                        }))
                                      }
                                      className="h-3 w-3 accent-indigo-500"
                                    />
                                    <span>{cat.label}</span>
                                  </label>
                                ))}
                              </div>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/80 pt-2.5">
                            <label className="inline-flex items-center gap-2 text-[11px] text-zinc-200 cursor-pointer">
                              <input
                                type="checkbox"
                                disabled={isJobRunning}
                                checked={speechCleanupConfig.removeBadTakes}
                                onChange={(e) =>
                                  setSpeechCleanupConfig((prev) => ({
                                    ...prev,
                                    removeBadTakes: e.target.checked,
                                  }))
                                }
                                className="h-3.5 w-3.5 accent-indigo-500"
                              />
                              <span>Remove Bad Takes</span>
                            </label>
                            <label className="inline-flex items-center gap-2 text-[11px] text-zinc-400 cursor-pointer">
                              <input
                                type="checkbox"
                                disabled={isJobRunning}
                                checked={speechCleanupConfig.hideChangesInTranscript}
                                onChange={(e) =>
                                  setSpeechCleanupConfig((prev) => ({
                                    ...prev,
                                    hideChangesInTranscript: e.target.checked,
                                  }))
                                }
                                className="h-3.5 w-3.5 accent-indigo-500"
                              />
                              <span>Hide Changes in Transcript After Cleanup</span>
                            </label>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Enhance audio */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div
                            className={`flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${
                              enhanceAudio && media.hasAudio
                                ? 'border-white bg-white text-zinc-950'
                                : 'border-zinc-800 bg-zinc-900 text-zinc-300'
                            }`}
                          >
                            <Volume2 className="h-4 w-4" />
                          </div>
                          <span className="text-sm font-medium text-zinc-100">
                            Melhorar áudio
                          </span>
                        </div>

                        <SwitchToggle
                          checked={enhanceAudio && Boolean(media.hasAudio)}
                          disabled={isJobRunning || !media.hasAudio}
                          onChange={(next) => setEnhanceAudio(next)}
                          label="Ativar melhoria de áudio"
                        />
                      </div>

                      {enhanceAudio && media.hasAudio && (
                        <div className="ml-11 grid grid-cols-3 gap-1.5 rounded-lg border border-zinc-800 bg-[#09090B] p-1">
                          {NOISE_INTENSITY_OPTIONS.map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              disabled={isJobRunning}
                              onClick={() => setEnhanceAudioNoiseIntensity(opt.id)}
                              className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                                enhanceAudioNoiseIntensity === opt.id
                                  ? 'bg-zinc-800 text-zinc-100'
                                  : 'text-zinc-400 hover:text-zinc-200'
                              }`}
                            >
                              Ruído {opt.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Auto SFX */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div
                            className={`flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${
                              autoSfx && media.hasAudio
                                ? 'border-white bg-white text-zinc-950'
                                : 'border-zinc-800 bg-zinc-900 text-zinc-300'
                            }`}
                          >
                            <Wand2 className="h-4 w-4" />
                          </div>
                          <span className="text-sm font-medium text-zinc-100">
                            Auto SFX
                          </span>
                        </div>

                        <SwitchToggle
                          checked={autoSfx && Boolean(media.hasAudio)}
                          disabled={isJobRunning || !media.hasAudio}
                          onChange={(next) => setAutoSfx(next)}
                          label="Ativar Auto SFX"
                        />
                      </div>

                      {autoSfx && media.hasAudio && (
                        <div className="ml-11 space-y-2">
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                            {AUTO_SFX_STYLE_OPTIONS.map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                disabled={isJobRunning}
                                onClick={() => setAutoSfxStyle(opt.id)}
                                className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                                  autoSfxStyle === opt.id
                                    ? 'border-white bg-white text-zinc-950'
                                    : 'border-zinc-800 bg-zinc-900/70 text-zinc-300 hover:border-zinc-700'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                          <div className="flex items-center gap-3 text-[11px] text-zinc-400">
                            <span className="whitespace-nowrap">Intensidade</span>
                            <input
                              type="range"
                              min={10}
                              max={100}
                              step={5}
                              disabled={isJobRunning}
                              value={autoSfxIntensity}
                              onChange={(e) => setAutoSfxIntensity(Number(e.target.value))}
                              className="flex-1 accent-white cursor-pointer"
                            />
                            <span className="font-mono text-zinc-200 tabular-nums w-8 text-right">
                              {autoSfxIntensity}%
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Look good Section */}
                  <div className="space-y-4 border-t border-zinc-800/80 pt-5">
                    <p className="text-xs font-medium text-zinc-400">Aparência</p>

                    {/* Auto Zoom */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div
                            className={`flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${
                              autoZoom
                                ? 'border-white bg-white text-zinc-950'
                                : 'border-zinc-800 bg-zinc-900 text-zinc-300'
                            }`}
                          >
                            <ZoomIn className="h-4 w-4" />
                          </div>
                          <div>
                            <span className="text-sm font-medium text-zinc-100">
                              Auto Zoom
                            </span>
                            <p className="text-[11px] text-zinc-400">
                              Zoom inteligente com rastreamento facial e Ease-In-Out
                            </p>
                          </div>
                        </div>

                        <SwitchToggle
                          checked={autoZoom}
                          disabled={isJobRunning}
                          onChange={(next) => setAutoZoom(next)}
                          label="Ativar Auto Zoom"
                        />
                      </div>

                      {autoZoom && (
                        <div className="ml-11 space-y-2.5">
                          <div className="grid grid-cols-3 gap-1.5">
                            {AUTO_ZOOM_INTENSITY_OPTIONS.map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                disabled={isJobRunning}
                                onClick={() => setAutoZoomIntensity(opt.id)}
                                className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                                  autoZoomIntensity === opt.id
                                    ? 'border-white bg-white text-zinc-950'
                                    : 'border-zinc-800 bg-zinc-900/70 text-zinc-300 hover:border-zinc-700'
                                }`}
                              >
                                {opt.label} ({opt.rangeLabel})
                              </button>
                            ))}
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                            {AUTO_ZOOM_STYLE_OPTIONS.map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                disabled={isJobRunning}
                                onClick={() => setAutoZoomStyle(opt.id)}
                                className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                                  autoZoomStyle === opt.id
                                    ? 'border-white bg-white text-zinc-950'
                                    : 'border-zinc-800 bg-zinc-900/70 text-zinc-300 hover:border-zinc-700'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>

                          <div className="flex items-center gap-3 text-[11px] text-zinc-400">
                            <span className="whitespace-nowrap">Intervalo mínimo</span>
                            <input
                              type="range"
                              min={1.5}
                              max={8.0}
                              step={0.1}
                              disabled={isJobRunning}
                              value={autoZoomMinGapSec}
                              onChange={(e) => setAutoZoomMinGapSec(Number(e.target.value))}
                              className="flex-1 accent-white cursor-pointer"
                            />
                            <span className="font-mono text-zinc-200 tabular-nums w-10 text-right">
                              {autoZoomMinGapSec.toFixed(1)}s
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-4 text-[11px] text-zinc-300">
                            <label className="inline-flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={autoZoomFaceTracking}
                                disabled={isJobRunning}
                                onChange={(e) => setAutoZoomFaceTracking(e.target.checked)}
                                className="h-3.5 w-3.5 accent-white"
                              />
                              <span>Rastreamento facial</span>
                            </label>
                            <label className="inline-flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={autoZoomSpeakerFocus}
                                disabled={isJobRunning}
                                onChange={(e) => setAutoZoomSpeakerFocus(e.target.checked)}
                                className="h-3.5 w-3.5 accent-white"
                              />
                              <span>Foco no falante ativo</span>
                            </label>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Auto transitions */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div
                            className={`flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${
                              autoTransitions
                                ? 'border-white bg-white text-zinc-950'
                                : 'border-zinc-800 bg-zinc-900 text-zinc-300'
                            }`}
                          >
                            <svg
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              className="h-4 w-4"
                              aria-hidden="true"
                            >
                              <path d="M5 7v10l7-5-7-5Z" />
                              <path d="M19 7v10l-7-5 7-5Z" />
                            </svg>
                          </div>
                          <span className="text-sm font-medium text-zinc-100">
                            Auto transições
                          </span>
                        </div>

                        <SwitchToggle
                          checked={autoTransitions}
                          disabled={isJobRunning}
                          onChange={(next) => setAutoTransitions(next)}
                          label="Ativar Auto transições"
                        />
                      </div>

                      {autoTransitions && (
                        <div className="ml-11 space-y-2.5">
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                            {AUTO_TRANSITION_STYLE_OPTIONS.map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                disabled={isJobRunning}
                                onClick={() => setAutoTransitionStyle(opt.id)}
                                className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                                  autoTransitionStyle === opt.id
                                    ? 'border-white bg-white text-zinc-950'
                                    : 'border-zinc-800 bg-zinc-900/70 text-zinc-300 hover:border-zinc-700'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>

                          <div className="grid grid-cols-3 gap-1.5">
                            {AUTO_TRANSITION_INTENSITY_OPTIONS.map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                disabled={isJobRunning}
                                onClick={() => setAutoTransitionIntensity(opt.id)}
                                className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                                  autoTransitionIntensity === opt.id
                                    ? 'border-white bg-white text-zinc-950'
                                    : 'border-zinc-800 bg-zinc-900/70 text-zinc-300 hover:border-zinc-700'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>

                          <div className="flex items-center gap-3 text-[11px] text-zinc-400">
                            <span className="whitespace-nowrap">Duração padrão</span>
                            <input
                              type="range"
                              min={0.15}
                              max={1.5}
                              step={0.05}
                              disabled={isJobRunning}
                              value={autoTransitionDurationSec}
                              onChange={(e) =>
                                setAutoTransitionDurationSec(Number(e.target.value))
                              }
                              className="flex-1 accent-white cursor-pointer"
                            />
                            <span className="font-mono text-zinc-200 tabular-nums w-11 text-right">
                              {autoTransitionDurationSec.toFixed(2)}s
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-4 text-[11px] text-zinc-300">
                            <label className="inline-flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={autoTransitionSmartSelection}
                                disabled={isJobRunning}
                                onChange={(e) =>
                                  setAutoTransitionSmartSelection(e.target.checked)
                                }
                                className="h-3.5 w-3.5 accent-white"
                              />
                              <span>Seleção IA por contexto</span>
                            </label>
                            <label className="inline-flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={autoTransitionPreserveDryCuts}
                                disabled={isJobRunning}
                                onChange={(e) =>
                                  setAutoTransitionPreserveDryCuts(e.target.checked)
                                }
                                className="h-3.5 w-3.5 accent-white"
                              />
                              <span>Preservar cortes secos em ritmo rápido</span>
                            </label>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Auto Color Correction */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div
                            className={`flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${
                              autoColorCorrection
                                ? 'border-white bg-white text-zinc-950'
                                : 'border-zinc-800 bg-zinc-900 text-zinc-300'
                            }`}
                          >
                            <Palette className="h-4 w-4" />
                          </div>
                          <span className="text-sm font-medium text-zinc-100">
                            Auto Color Correction
                          </span>
                        </div>

                        <SwitchToggle
                          checked={autoColorCorrection}
                          disabled={isJobRunning}
                          onChange={(next) => setAutoColorCorrection(next)}
                          label="Ativar Auto Color Correction"
                        />
                      </div>

                      {autoColorCorrection && (
                        <div className="ml-11 grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-lg border border-zinc-800/80 bg-[#09090B] p-3">
                          <label className="space-y-1">
                            <span className="block text-[11px] text-zinc-400">
                              Modo de correção
                            </span>
                            <select
                              value={autoColorMode}
                              disabled={isJobRunning}
                              onChange={(e) =>
                                setAutoColorMode(e.target.value as AutoColorMode)
                              }
                              className="w-full rounded border border-zinc-800 bg-[#141416] px-2 py-1.5 text-xs text-zinc-100"
                            >
                              {AUTO_COLOR_MODE_OPTIONS.filter((o) => o.id !== 'reset').map(
                                (opt) => (
                                  <option key={opt.id} value={opt.id}>
                                    {opt.label}
                                  </option>
                                )
                              )}
                            </select>
                          </label>
                          <label className="flex items-center gap-2 pt-4 text-[11px] text-zinc-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={autoColorSmartScene}
                              disabled={isJobRunning}
                              onChange={(e) => setAutoColorSmartScene(e.target.checked)}
                              className="h-3.5 w-3.5 accent-white"
                            />
                            <span>Smart Scene (por cena)</span>
                          </label>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Translate Section */}
                  <div className="space-y-4 border-t border-zinc-800/80 pt-5">
                    <p className="text-xs font-medium text-zinc-400">Traduzir</p>

                    {/* Voice dubbing */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div
                          className={`flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${
                            voiceDubbing && voiceDubbingLanguage && media.hasAudio
                              ? 'border-white bg-white text-zinc-950'
                              : 'border-zinc-800 bg-zinc-900 text-zinc-300'
                          }`}
                        >
                          <Globe className="h-4 w-4" />
                        </div>
                        <span className="text-sm font-medium text-zinc-100">
                          Dublagem de voz
                        </span>
                      </div>

                      <div className="flex items-center gap-3">
                        <select
                          value={voiceDubbingLanguage}
                          disabled={isJobRunning || !media.hasAudio}
                          aria-label="Idioma da dublagem de voz"
                          onChange={(e) => {
                            const lang = e.target.value;
                            setVoiceDubbingLanguage(lang);
                            if (lang && media.hasAudio) {
                              setVoiceDubbing(true);
                            } else if (!lang) {
                              setVoiceDubbing(false);
                            }
                          }}
                          className="bg-transparent text-xs font-medium text-zinc-300 focus:outline-none cursor-pointer disabled:opacity-60"
                        >
                          <option value="" className="bg-[#141416]">
                            Escolher idioma
                          </option>
                          {TRANSLATION_LANGUAGES.map((lang) => (
                            <option
                              key={lang.value}
                              value={lang.value}
                              className="bg-[#141416]"
                            >
                              {lang.label}
                            </option>
                          ))}
                        </select>

                        <SwitchToggle
                          checked={
                            voiceDubbing &&
                            Boolean(voiceDubbingLanguage) &&
                            Boolean(media.hasAudio)
                          }
                          disabled={isJobRunning || !media.hasAudio}
                          onChange={(next) => {
                            if (next && !voiceDubbingLanguage) {
                              setVoiceDubbingLanguage(
                                project.language === 'en-US' ? 'pt-BR' : 'en-US'
                              );
                            }
                            setVoiceDubbing(next);
                          }}
                          label="Ativar dublagem de voz"
                        />
                      </div>
                    </div>

                    {/* Caption translation */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div
                          className={`flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${
                            captionTranslation && captionsEnabled && media.hasAudio
                              ? 'border-white bg-white text-zinc-950'
                              : 'border-zinc-800 bg-zinc-900 text-zinc-300'
                          }`}
                        >
                          <Languages className="h-4 w-4" />
                        </div>
                        <span className="text-sm font-medium text-zinc-100">
                          Tradução de legendas
                        </span>
                      </div>

                      <div className="flex items-center gap-3">
                        <select
                          value={captionTranslationLanguage}
                          disabled={isJobRunning || !media.hasAudio}
                          aria-label="Idioma da tradução de legendas"
                          onChange={(e) => {
                            setCaptionTranslationLanguage(e.target.value);
                            if (media.hasAudio) {
                              setCaptionTranslation(true);
                              if (!captionsEnabled) setCaptionsEnabled(true);
                            }
                          }}
                          className="bg-transparent text-xs font-medium text-zinc-300 focus:outline-none cursor-pointer disabled:opacity-60"
                        >
                          {TRANSLATION_LANGUAGES.map((lang) => (
                            <option
                              key={lang.value}
                              value={lang.value}
                              className="bg-[#141416]"
                            >
                              {lang.label}
                            </option>
                          ))}
                        </select>

                        <SwitchToggle
                          checked={
                            captionTranslation &&
                            captionsEnabled &&
                            Boolean(media.hasAudio)
                          }
                          disabled={isJobRunning || !media.hasAudio}
                          onChange={(next) => {
                            setCaptionTranslation(next);
                            if (next && !captionsEnabled && media.hasAudio) {
                              setCaptionsEnabled(true);
                            }
                          }}
                          label="Ativar tradução de legendas"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Framing Guidance Note */}
                  {(framingMode === 'split_screen' || framingMode === 'smart_layout') && (
                    <div className="border-t border-zinc-800/80 pt-4 text-xs text-zinc-400">
                      {framingMode === 'split_screen'
                        ? 'Foco inteligente por fala: alterna automaticamente entre foco individual e tela empilhada em 9:16.'
                        : 'Smart Layout: detecta trechos com fala e pouca movimentação visual para destacar a webcam em 9:16.'}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Sticky Summary OR Live Processing Progress */}
          <div className="lg:col-span-4 lg:sticky lg:top-6">
            <div className="rounded-2xl border border-zinc-800/80 bg-[#141416] p-6 space-y-5">
              {isJobRunning || activeJob?.status === 'failed' ? (
                <div className="space-y-5">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-base font-semibold text-zinc-100">
                        Processamento com IA
                      </h2>
                      <span className="font-mono text-xs sm:text-sm font-medium text-white tabular-nums text-right">
                        {activeJob.status === 'failed'
                          ? `${activeJob.progress}%`
                          : formatJobProgressWithEta(activeJob)}
                      </span>
                    </div>

                    <p className="mt-2 text-sm text-zinc-300">
                      {activeJob.message}
                    </p>
                    {activeJob.status !== 'failed' && (
                      <p className="mt-1 text-xs text-zinc-500">
                        O processamento continua em segundo plano na lista de Projetos.
                      </p>
                    )}

                    <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                      <div
                        className={`h-full transition-all duration-300 ${
                          activeJob.status === 'failed'
                            ? 'bg-red-500'
                            : 'bg-white'
                        }`}
                        style={{ width: `${activeJob.progress}%` }}
                      />
                    </div>

                    <div className="mt-6 space-y-2.5">
                      {(
                        [
                          'validating',
                          'transcribing',
                          'analyzing',
                          'generating',
                          'rendering',
                        ] as const
                      ).map((step, idx) => {
                        const order = [
                          'pending',
                          'validating',
                          'transcribing',
                          'analyzing',
                          'generating',
                          'rendering',
                          'completed',
                        ];
                        const currentIdx = order.indexOf(activeJob.status);
                        const stepIdx = idx + 1;
                        const isDone = currentIdx > stepIdx;
                        const isCurrent = currentIdx === stepIdx;

                        return (
                          <div
                            key={step}
                            className="flex items-center justify-between text-xs"
                          >
                            <div className="flex items-center gap-2.5">
                              {isDone ? (
                                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                              ) : isCurrent ? (
                                <Loader2 className="h-4 w-4 animate-spin text-white" />
                              ) : (
                                <span className="h-4 w-4 rounded-full border border-zinc-700 inline-block" />
                              )}
                              <span
                                className={
                                  isDone
                                    ? 'text-zinc-200'
                                    : isCurrent
                                      ? 'font-medium text-white'
                                      : 'text-zinc-500'
                                }
                              >
                                {JOB_PHASE_LABELS[step]}
                              </span>
                            </div>
                            <span className="font-mono text-zinc-500 tabular-nums">
                              {isDone ? 'OK' : isCurrent ? 'Ativo' : '—'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {activeJob.status === 'failed' ? (
                    <div className="space-y-3 pt-4 border-t border-zinc-800">
                      <p className="text-xs text-red-400">{activeJob.error}</p>
                      <button
                        type="button"
                        onClick={handleStartProcessing}
                        className="w-full rounded-full bg-white px-5 py-3 text-sm font-semibold text-zinc-950 hover:bg-zinc-200 transition-colors cursor-pointer"
                      >
                        Tentar Novamente
                      </button>
                    </div>
                  ) : (
                    <div className="pt-4 border-t border-zinc-800 space-y-2.5">
                      <button
                        type="button"
                        onClick={onBack}
                        className="w-full rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-zinc-200 transition-colors cursor-pointer"
                      >
                        Continuar em segundo plano
                      </button>
                      <button
                        type="button"
                        onClick={handleCancelJob}
                        className="w-full rounded-full border border-zinc-800 px-5 py-2.5 text-sm font-medium text-zinc-300 hover:bg-zinc-900 transition-colors cursor-pointer"
                      >
                        Cancelar Processamento
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <h2 className="text-sm font-semibold text-zinc-100">Resumo</h2>

                  <div className="space-y-3 text-xs">
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-zinc-400">Receita</span>
                      <span className="truncate text-zinc-200 text-right">
                        {selectedRecipeName}
                      </span>
                    </div>
                    {gamingEnabled && (
                      <>
                        <div className="flex items-center justify-between gap-4">
                          <span className="text-zinc-400">Modo</span>
                          <span className="text-emerald-300 text-right font-medium">
                            Gaming Clipper
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-4">
                          <span className="text-zinc-400">Layout vertical</span>
                          <span className="text-zinc-200 text-right">
                            {GAMING_LAYOUT_LABELS[gamingVerticalLayout]}
                          </span>
                        </div>
                      </>
                    )}
                    {!gamingEnabled && longVideoEnabled && (
                      <>
                        <div className="flex items-center justify-between gap-4">
                          <span className="text-zinc-400">Modo</span>
                          <span className="text-blue-300 text-right font-medium">
                            Clip Long Video
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-4">
                          <span className="text-zinc-400">Smart Crop</span>
                          <span className="text-zinc-200 text-right">
                            {SMART_CROP_LABELS[longVideoSmartCropMode]}
                          </span>
                        </div>
                      </>
                    )}
                    {!gamingEnabled && !longVideoEnabled && talkingEditEnabled && (
                      <>
                        <div className="flex items-center justify-between gap-4">
                          <span className="text-zinc-400">Modo</span>
                          <span className="text-indigo-300 text-right font-medium">
                            Auto-Edit · {talkingConfig.preset.toUpperCase()}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-4">
                          <span className="text-zinc-400">Exportação</span>
                          <span className="font-mono text-zinc-200 text-right">
                            {talkingConfig.exportSettings.resolution.toUpperCase()} ·{' '}
                            {talkingConfig.exportSettings.codec.toUpperCase()}
                          </span>
                        </div>
                      </>
                    )}
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-zinc-400">Vídeo</span>
                      <span className="font-mono text-zinc-200 tabular-nums">
                        {formatTimecode(media.durationSec)} · {resolutionLabel}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-zinc-400">Trecho analisado</span>
                      <span className="font-mono text-zinc-200 tabular-nums">
                        {formatTimecode(sourceStartTime)} – {formatTimecode(sourceEndTime)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-zinc-400">Cortes</span>
                      <span className="text-zinc-200 tabular-nums">
                        Até {targetClips} ({minDurationSec}s–{maxDurationSec}s)
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-zinc-400">Proporção</span>
                      <span className="font-mono text-zinc-200">
                        {gamingEnabled ||
                        (longVideoEnabled && longVideoSmartCropMode !== 'manual')
                          ? '9:16'
                          : effectiveAspectRatio}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-zinc-400">Enquadramento</span>
                      <span className="text-zinc-200 text-right">
                        {gamingEnabled
                          ? GAMING_LAYOUT_LABELS[gamingVerticalLayout]
                          : longVideoEnabled
                            ? SMART_CROP_LABELS[longVideoSmartCropMode]
                            : talkingEditEnabled
                              ? SMART_CROP_LABELS[talkingConfig.smartLayoutMode]
                              : FRAMING_LABELS[framingMode]}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-zinc-400">Legendas</span>
                      <span className="text-zinc-200 text-right">
                        {captionsEnabled && media.hasAudio
                          ? `${selectedPreset.name} · ${CAPTION_ANIMATION_OPTIONS.find((o) => o.id === captionAnimation)?.label ?? 'Pop'}`
                          : 'Desativadas'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-zinc-400">Auto hook</span>
                      <span className="text-zinc-200 text-right">
                        {autoHookConfig.enabled
                          ? `${getClientAutoHookTemplate(autoHookConfig.styleId).name} · ${
                              autoHookConfig.mode === 'visual_intro'
                                ? 'Intro visual'
                                : 'Overlay'
                            } · ${(autoHookConfig.timing?.durationSec ?? 3).toFixed(1)}s`
                          : 'Desativado'}
                      </span>
                    </div>
                    {(motionGraphics ||
                      (aiEmojis && captionsEnabled && media.hasAudio) ||
                      autoBroll ||
                      (speechCleanup && media.hasAudio) ||
                      (enhanceAudio && media.hasAudio) ||
                      (autoSfx && media.hasAudio) ||
                      autoZoom ||
                      autoTransitions ||
                      autoColorCorrection ||
                      (voiceDubbing && Boolean(voiceDubbingLanguage) && media.hasAudio) ||
                      (captionTranslation && captionsEnabled && media.hasAudio)) && (
                      <div className="flex items-start justify-between gap-4">
                        <span className="text-zinc-400 shrink-0">Melhorias</span>
                        <span className="text-zinc-200 text-right">
                          {[
                            motionGraphics && 'Motion graphics',
                            aiEmojis && captionsEnabled && media.hasAudio && 'AI Emojis',
                            autoBroll && 'Auto B-roll',
                            speechCleanup && media.hasAudio && 'Limpeza de fala',
                            enhanceAudio && media.hasAudio && 'Melhorar áudio',
                            autoSfx && media.hasAudio && 'Auto SFX',
                            autoZoom && 'Auto Zoom',
                            autoTransitions && 'Auto transições',
                            autoColorCorrection && 'Correção de cor',
                            voiceDubbing &&
                              Boolean(voiceDubbingLanguage) &&
                              media.hasAudio &&
                              `Dublagem (${TRANSLATION_LANGUAGES.find((l) => l.value === voiceDubbingLanguage)?.label ?? voiceDubbingLanguage})`,
                            captionTranslation &&
                              captionsEnabled &&
                              media.hasAudio &&
                              `Legendas (${TRANSLATION_LANGUAGES.find((l) => l.value === captionTranslationLanguage)?.label ?? captionTranslationLanguage})`,
                          ]
                            .filter(Boolean)
                            .join(', ')}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="border-t border-zinc-800/80 pt-4 space-y-2.5">
                    <button
                      type="button"
                      onClick={handleStartProcessing}
                      disabled={openingManualEditor || sourceEndTime - sourceStartTime < 2}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-white px-6 py-3.5 text-sm font-semibold text-zinc-950 hover:bg-zinc-200 transition-colors whitespace-nowrap shrink-0 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                    >
                      {clips.length > 0 ? 'Reprocessar Cortes' : 'Gerar Cortes'}
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleOpenManualEditor()}
                      disabled={openingManualEditor || sourceEndTime - sourceStartTime < 0.5}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-full border border-zinc-700/80 bg-[#1B1B1F] px-6 py-3 text-sm font-medium text-zinc-100 hover:bg-zinc-800 hover:border-zinc-600 transition-colors whitespace-nowrap shrink-0 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                    >
                      {openingManualEditor ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>Abrindo editor...</span>
                        </>
                      ) : (
                        <>
                          <Sliders className="h-4 w-4 text-zinc-300" />
                          <span>Auto editar</span>
                        </>
                      )}
                    </button>

                    <p className="text-center text-[11px] leading-relaxed text-zinc-500">
                      Gere cortes com IA acima ou clique em Auto editar para ir direto ao editor manual (sem IA).
                    </p>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Stage 3: Results & Transcript */}
      {(clips.length > 0 || transcript) && (
        <div className="space-y-6 pt-2">
          <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
            <div className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-[#111114] p-1">
              <button
                type="button"
                onClick={() => setActiveTab('clips')}
                className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'clips'
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Cortes Gerados ({clips.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('transcript')}
                className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'transcript'
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Transcrição ({editableSegments.length})
              </button>
            </div>
          </div>

          {activeTab === 'clips' ? (
            clips.length === 0 ? (
              <div className="rounded-xl border border-zinc-800 bg-[#111114] p-10 text-center text-sm text-zinc-400">
                Nenhum corte gerado ainda. Clique em "Gerar Cortes" acima.
              </div>
            ) : (
              <div className="space-y-5">
                {/* Category Filter Tabs, Sorting & Batch Export Bar */}
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  {hasGamingClips || hasLongVideoClips ? (
                    <div className="flex flex-wrap items-center gap-1 rounded-lg border border-zinc-800 bg-[#111114] p-1">
                      <button
                        type="button"
                        onClick={() => setClipCategoryFilter('all')}
                        className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          clipCategoryFilter === 'all'
                            ? 'bg-zinc-800 text-white'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        Todos ({categoryCounts.all ?? clips.length})
                      </button>
                      {(hasGamingClips ? GAMING_CATEGORIES : LONG_VIDEO_CATEGORIES).map((cat) => {
                        const count = categoryCounts[cat.id] ?? 0;
                        const active = clipCategoryFilter === cat.id;
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => setClipCategoryFilter(cat.id)}
                            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              active
                                ? 'bg-zinc-800 text-white'
                                : count === 0
                                  ? 'text-zinc-600 hover:text-zinc-400'
                                  : 'text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            {cat.label} ({count})
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div />
                  )}

                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <select
                      value={clipSortBy}
                      aria-label="Ordenar cortes"
                      onChange={(e) =>
                        setClipSortBy(
                          e.target.value as
                            | 'virality'
                            | 'shortest'
                            | 'longest'
                            | 'chronological'
                        )
                      }
                      className="rounded-lg border border-zinc-800 bg-[#111114] px-3 py-2 text-xs font-medium text-zinc-200 focus:border-zinc-600 focus:outline-none cursor-pointer"
                    >
                      <option value="virality">Maior potencial estimado</option>
                      <option value="shortest">Menor duração</option>
                      <option value="longest">Maior duração</option>
                      <option value="chronological">Ordem cronológica</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => {
                        const readyIds = filteredAndSortedClips
                          .filter((c) => c.renderStatus === 'ready')
                          .map((c) => c.id);
                        if (
                          readyIds.length > 0 &&
                          readyIds.every((id) => selectedClipIds.includes(id))
                        ) {
                          setSelectedClipIds([]);
                        } else {
                          setSelectedClipIds(readyIds);
                        }
                      }}
                      className="rounded-lg border border-zinc-800 bg-[#111114] px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {filteredAndSortedClips.some(
                        (c) =>
                          c.renderStatus === 'ready' &&
                          !selectedClipIds.includes(c.id)
                      )
                        ? 'Selecionar todos'
                        : 'Limpar seleção'}
                    </button>

                    <button
                      type="button"
                      disabled={
                        batchExporting ||
                        !clips.some((c) => c.renderStatus === 'ready')
                      }
                      onClick={() => void handleBatchExport()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-zinc-200 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {batchExporting ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                      {selectedClipIds.length > 0
                        ? `Exportar selecionados (${selectedClipIds.length})`
                        : 'Exportar todos (.zip)'}
                    </button>
                  </div>
                </div>

                {(hasGamingClips || hasLongVideoClips) && (
                  <p className="text-[11px] text-zinc-500">
                    Nota: a pontuação (0–100) é uma estimativa multimodal baseada em ganchos, áudio, transcrição e dinamismo visual — não garante desempenho viral.
                  </p>
                )}

                {filteredAndSortedClips.length === 0 ? (
                  <div className="rounded-xl border border-zinc-800 bg-[#111114] p-8 text-center text-sm text-zinc-400">
                    Nenhum corte encontrado nesta categoria.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                    {filteredAndSortedClips.map((clip) => {
                      const thumb = getThumbnailUrl(clip.relativeThumbnailPath);
                      const duration = Math.max(0, clip.endTime - clip.startTime);
                      const isSelected = selectedClipIds.includes(clip.id);
                      const categoryLabel = clip.gaming
                        ? GAMING_CATEGORIES.find(
                            (c) => c.id === clip.gaming?.category
                          )?.label ?? clip.gaming.category
                        : clip.longVideo
                          ? LONG_VIDEO_CATEGORIES.find(
                              (c) => c.id === clip.longVideo?.category
                            )?.label ?? clip.longVideo.category
                          : null;
                      const tierLabel = clip.gaming
                        ? VIRALITY_TIER_LABELS[clip.gaming.viralityTier]
                        : clip.longVideo
                          ? VIRALITY_TIER_LABELS[clip.longVideo.viralityTier]
                          : null;
                      const scoreValue =
                        clip.longVideo?.viralityScore ??
                        clip.gaming?.viralityScore ??
                        clip.score;
                      const hashtags =
                        clip.longVideo?.hashtags ?? clip.gaming?.hashtags ?? [];

                      return (
                        <div
                          key={clip.id}
                          className={`flex flex-col justify-between overflow-hidden rounded-xl border bg-[#111114] transition-colors ${
                            isSelected ? 'border-white' : 'border-zinc-800'
                          }`}
                        >
                          <div>
                            <div className="relative aspect-[9/16] max-h-72 w-full bg-zinc-950 overflow-hidden flex items-center justify-center">
                              {thumb ? (
                                <img
                                  src={thumb}
                                  alt={clip.title}
                                  referrerPolicy="no-referrer"
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <Scissors className="h-6 w-6 text-zinc-700" />
                              )}

                              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent" />

                              {clip.renderStatus === 'ready' && (
                                <label
                                  className="absolute top-3 left-3 z-10 flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border border-white/30 bg-black/70 text-white hover:border-white"
                                  title="Selecionar para exportação em lote"
                                >
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    onChange={() => handleToggleSelectClip(clip.id)}
                                    aria-label={`Selecionar ${clip.title}`}
                                    className="sr-only"
                                  />
                                  {isSelected && <Check className="h-3.5 w-3.5" />}
                                </label>
                              )}

                              {clip.renderStatus === 'ready' && (
                                <button
                                  type="button"
                                  onClick={() => setPreviewClip(clip)}
                                  aria-label={`Visualizar ${clip.title}`}
                                  className="absolute inset-0 flex items-center justify-center group"
                                >
                                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/70 border border-white/20 text-white group-hover:scale-105 group-hover:bg-indigo-600 transition-all">
                                    <Play className="h-5 w-5 ml-0.5" />
                                  </span>
                                </button>
                              )}

                              <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between text-xs text-zinc-200 font-mono tabular-nums">
                                <span>
                                  {formatTimecode(duration)} · {clip.aspectRatio}
                                </span>
                                <span
                                  className={
                                    scoreValue >= 90
                                      ? 'font-semibold text-emerald-400'
                                      : scoreValue >= 75
                                        ? 'font-semibold text-amber-300'
                                        : 'text-zinc-200'
                                  }
                                >
                                  {scoreValue}/100
                                </span>
                              </div>
                            </div>

                            <div className="p-4 space-y-2">
                              {clip.gaming && (
                                <p className="text-xs text-zinc-400 tabular-nums">
                                  <span className="font-medium text-emerald-400">
                                    {categoryLabel}
                                  </span>
                                  <span aria-hidden="true"> · </span>
                                  <span>{tierLabel}</span>
                                  <span aria-hidden="true"> · </span>
                                  <span>
                                    {GAMING_LAYOUT_LABELS[clip.gaming.layoutMode]}
                                  </span>
                                </p>
                              )}

                              {!clip.gaming && clip.longVideo && (
                                <p className="text-xs text-zinc-400 tabular-nums">
                                  <span className="font-medium text-blue-400">
                                    {categoryLabel}
                                  </span>
                                  <span aria-hidden="true"> · </span>
                                  <span>{tierLabel}</span>
                                  <span aria-hidden="true"> · </span>
                                  <span>
                                    {SMART_CROP_LABELS[clip.longVideo.smartCropMode]}
                                  </span>
                                </p>
                              )}

                              {!clip.gaming && !clip.longVideo && clip.talkingEdit && (
                                <p className="text-xs text-zinc-400 tabular-nums">
                                  <span className="font-medium text-indigo-400">
                                    {TALKING_TYPE_LABELS[clip.talkingEdit.talkingType]}
                                  </span>
                                  <span aria-hidden="true"> · </span>
                                  <span>{clip.talkingEdit.smartCuts.cutCount} cortes</span>
                                  <span aria-hidden="true"> · </span>
                                  <span>
                                    -{clip.talkingEdit.smartCuts.savedSec.toFixed(1)}s
                                  </span>
                                  <span aria-hidden="true"> · </span>
                                  <span>
                                    {clip.talkingEdit.exportSettings.resolution.toUpperCase()}
                                  </span>
                                </p>
                              )}

                              <h3 className="text-sm font-semibold text-zinc-100 leading-snug">
                                {clip.title}
                              </h3>

                              <p className="text-xs text-zinc-400 leading-relaxed line-clamp-3">
                                {clip.reason}
                              </p>

                              {hashtags.length > 0 && (
                                <p className="text-[11px] font-mono text-zinc-500 truncate">
                                  {hashtags.join(' ')}
                                </p>
                              )}

                              {clip.autoHook?.enabled && (
                                <p className="text-[11px] text-indigo-300/90 truncate">
                                  Auto Hook ({getClientAutoHookTemplate(clip.autoHook.styleId).name}):{' '}
                                  <span className="text-zinc-200">
                                    {clip.autoHook.headlineText || clip.title}
                                  </span>
                                </p>
                              )}

                              <p className="pt-0.5 text-xs font-mono text-zinc-500 tabular-nums">
                                {formatTimecode(clip.startTime)} —{' '}
                                {formatTimecode(clip.endTime)}
                                {clip.longVideo?.titleSuggestions &&
                                clip.longVideo.titleSuggestions.length > 1
                                  ? ` · ${clip.longVideo.titleSuggestions.length} títulos sugeridos`
                                  : ''}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2 border-t border-zinc-800/80 px-4 py-3">
                            <button
                              type="button"
                              onClick={() => onOpenEditor(clip.id)}
                              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-medium text-white hover:bg-indigo-500 transition-colors whitespace-nowrap shrink-0"
                            >
                              <Sliders className="h-3.5 w-3.5" />
                              Editar Corte
                            </button>

                            {clip.renderStatus === 'ready' && (
                              <a
                                href={`/api/v1/clips/${clip.id}/download`}
                                onClick={(e) => {
                                  e.preventDefault();
                                  void downloadFileFromApi(
                                    `/api/v1/clips/${clip.id}/download`,
                                    `${clip.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || clip.id}.mp4`
                                  );
                                }}
                                className="inline-flex items-center justify-center rounded-lg border border-zinc-800 p-2 text-zinc-300 hover:bg-zinc-800 hover:text-white transition-colors"
                                aria-label={`Baixar ${clip.title}`}
                                title="Baixar MP4"
                              >
                                <Download className="h-4 w-4" />
                              </a>
                            )}

                            <button
                              type="button"
                              onClick={() => handleDeleteClip(clip.id)}
                              className="inline-flex items-center justify-center rounded-lg border border-zinc-800 p-2 text-zinc-400 hover:bg-red-950/50 hover:text-red-400 transition-colors"
                              aria-label={`Excluir ${clip.title}`}
                              title="Excluir corte"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )
          ) : (
            /* Transcript Editor */
            <div className="rounded-xl border border-zinc-800 bg-[#111114] p-5 space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="relative flex-1 max-w-sm">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                  <input
                    type="text"
                    value={transcriptSearch}
                    onChange={(e) => setTranscriptSearch(e.target.value)}
                    placeholder="Filtrar falas na transcrição..."
                    className="w-full rounded-lg border border-zinc-800 bg-[#09090B] py-2 pl-9 pr-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <button
                  type="button"
                  disabled={savingTranscript}
                  onClick={handleSaveTranscript}
                  className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                >
                  {transcriptSaved ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      Transcrição Salva
                    </>
                  ) : (
                    <>
                      <Save className="h-3.5 w-3.5" />
                      {savingTranscript ? 'Salvando...' : 'Salvar Correções'}
                    </>
                  )}
                </button>
              </div>

              <div className="divide-y divide-zinc-800/80 max-h-[480px] overflow-y-auto pr-1">
                {filteredSegments.map((seg) => (
                  <div
                    key={seg.id}
                    className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:gap-4"
                  >
                    <button
                      type="button"
                      onClick={() => handleSeekOriginal(seg.start)}
                      className="font-mono text-xs text-indigo-400 hover:text-indigo-300 tabular-nums shrink-0 pt-2 text-left"
                      title="Ir para este momento no vídeo"
                    >
                      {formatTimecode(seg.start)} – {formatTimecode(seg.end)}
                    </button>
                    <input
                      type="text"
                      value={seg.text}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEditableSegments((prev) =>
                          prev.map((item) =>
                            item.id === seg.id ? { ...item, text: val } : item
                          )
                        );
                      }}
                      className="flex-1 rounded-lg border border-transparent bg-transparent px-2.5 py-1.5 text-sm text-zinc-200 hover:border-zinc-800 focus:border-indigo-500 focus:bg-[#09090B] focus:outline-none"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
        </div>
      )}

      {/* Quick Clip Video Preview Modal */}
      {previewClip && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setPreviewClip(null)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-zinc-800 bg-[#111114] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-zinc-800">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-semibold text-zinc-100">
                  {previewClip.title}
                </h3>
                <p className="mt-0.5 font-mono text-[11px] text-zinc-400 tabular-nums">
                  {formatTimecode(previewClip.startTime)} –{' '}
                  {formatTimecode(previewClip.endTime)} · {previewClip.aspectRatio}{' '}
                  · Pontuação{' '}
                  {previewClip.longVideo?.viralityScore ??
                    previewClip.gaming?.viralityScore ??
                    previewClip.score}
                  /100
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewClip(null)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 shrink-0 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="bg-black flex items-center justify-center">
              <video
                src={`/api/v1/clips/${previewClip.id}/stream?t=${previewClip.renderedAt || ''}`}
                controls
                autoPlay
                className="max-h-[60vh] w-full object-contain"
              />
            </div>
            {previewClip.reason && (
              <div className="px-4 pt-3 text-xs text-zinc-400 leading-relaxed line-clamp-3">
                {previewClip.reason}
              </div>
            )}
            <div className="flex items-center justify-between gap-3 p-4 border-t border-zinc-800 mt-3">
              <button
                type="button"
                onClick={() => {
                  const id = previewClip.id;
                  setPreviewClip(null);
                  onOpenEditor(id);
                }}
                className="flex-1 rounded-lg border border-zinc-800 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                Abrir no Editor
              </button>
              <a
                href={`/api/v1/clips/${previewClip.id}/download`}
                onClick={(e) => {
                  e.preventDefault();
                  void downloadFileFromApi(
                    `/api/v1/clips/${previewClip.id}/download`,
                    `${previewClip.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || previewClip.id}.mp4`
                  );
                }}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-medium text-white hover:bg-indigo-500 transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                Exportar MP4
              </a>
            </div>
          </div>
        </div>
      )}
      {/* Original Source Video Expanded Modal */}
      {originalModalOpen && media && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setOriginalModalOpen(false)}
        >
          <div
            className="w-full max-w-3xl rounded-xl border border-zinc-800 bg-[#111114] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-800">
              <h3 className="truncate text-sm font-semibold text-zinc-100">
                {project.name}
              </h3>
              <button
                type="button"
                onClick={() => setOriginalModalOpen(false)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="bg-black flex items-center justify-center">
              <video
                src={`/api/v1/media/${media.id}/stream`}
                poster={thumbUrl}
                controls
                autoPlay
                playsInline
                onLoadedMetadata={(e) => {
                  if (pendingOriginalSeekSec !== null) {
                    e.currentTarget.currentTime = pendingOriginalSeekSec;
                  }
                }}
                className="max-h-[75vh] w-full object-contain"
              />
            </div>
          </div>
        </div>
      )}
      <RecipeModal
        open={recipeModalOpen}
        activeRecipeId={selectedRecipeId}
        customRecipes={customRecipes}
        currentConfig={{
          targetClips,
          minDurationSec,
          maxDurationSec,
          aspectRatio: effectiveAspectRatio,
          framingMode,
          captionsEnabled,
          presetId,
          captionPosition,
          wordHighlight,
          uppercaseCaptions,
        }}
        onClose={() => setRecipeModalOpen(false)}
        onSelectRecipe={applyRecipeTemplate}
        onSaveCustomRecipe={saveCustomRecipe}
        onDeleteCustomRecipe={deleteCustomRecipe}
      />
      <LayoutModal
        open={layoutModalOpen}
        aspectRatio={effectiveAspectRatio}
        aiLayouts={aiLayouts}
        fitCropRatio={fitCropRatio}
        onSelectAspectRatio={(ratio) => {
          setAspectRatio(ratio);
          if (ratio !== '9:16' && framingMode === 'split_screen') {
            setFramingMode('smart_layout');
          }
        }}
        onToggleAiLayout={(layoutId) => {
          setAiLayouts((prev) => {
            const exists = prev.includes(layoutId);
            if (exists) {
              if (prev.length <= 1) return prev;
              const next = prev.filter((item) => item !== layoutId);
              const hasSplitCapable = next.some((id) =>
                ['split', 'three', 'four'].includes(id)
              );
              if (!hasSplitCapable && framingMode === 'split_screen') {
                setFramingMode('smart_layout');
              }
              return next;
            }
            return [...prev, layoutId];
          });
        }}
        onSelectAllAiLayouts={() => setAiLayouts([...DEFAULT_AI_LAYOUTS])}
        onChangeFitCropRatio={setFitCropRatio}
        onClose={() => setLayoutModalOpen(false)}
      />
    </>
  );
}
