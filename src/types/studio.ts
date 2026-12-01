export type JobStatus =
  | 'pending'
  | 'validating'
  | 'transcribing'
  | 'analyzing'
  | 'generating'
  | 'rendering'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type AspectRatio = '9:16' | '16:9' | '1:1';
export type FramingMode = 'center' | 'manual' | 'split_screen' | 'smart_layout';

export type GamingMomentCategory =
  | 'clutch'
  | 'funny'
  | 'rage'
  | 'reaction'
  | 'epic'
  | 'interesting';

export type GamingVerticalLayout =
  | 'smart_dynamic'
  | 'facecam_gameplay'
  | 'gameplay_full'
  | 'facecam_full';

export type GamingContentType =
  | 'gameplay_with_facecam'
  | 'gameplay_only'
  | 'react_stream'
  | 'talking_stream';

export type GamingDurationPreset = 'auto' | '15-30' | '30-45' | '45-60' | '60-90';
export type GamingIntensity = 'low' | 'medium' | 'high';
export type GamingFacecamMode = 'auto' | 'always' | 'off';

export interface GamingConfig {
  enabled: boolean;
  durationPreset: GamingDurationPreset;
  verticalLayout: GamingVerticalLayout;
  intensity: GamingIntensity;
  categories: GamingMomentCategory[];
  useFacecam: GamingFacecamMode;
  autoDynamicLayout: boolean;
}

export interface GamingClipMetadata {
  category: GamingMomentCategory;
  viralityScore: number;
  viralityTier: 'excelente' | 'alto' | 'bom' | 'moderado';
  description: string;
  hashtags: string[];
  contentType: GamingContentType;
  layoutMode: GamingVerticalLayout;
  audioPeakDb?: number;
  visualMotionScore?: number;
  facecamReactionScore?: number;
}

export interface SmartLayoutFocusRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SmartLayoutInterval {
  start: number;
  end: number;
  mode: 'stacked' | 'camera_full' | 'gameplay_full';
  confidence?: number;
  focus?: SmartLayoutFocusRegion;
}

export interface SmartLayoutConfig {
  camera: { x: number; y: number; width: number; height: number };
  intervals: SmartLayoutInterval[];
  autoDetected: boolean;
  facecamDetected?: boolean;
  facecamConfidence?: number;
  contentType?: GamingContentType | LongVideoContentType;
}

export type LongVideoContentType =
  | 'podcast'
  | 'interview'
  | 'react'
  | 'live'
  | 'conversation'
  | 'opinion'
  | 'documentary'
  | 'educational'
  | 'entertainment'
  | 'gameplay'
  | 'lecture'
  | 'visual';

export type LongVideoMomentCategory =
  | 'interesting'
  | 'funny'
  | 'controversial'
  | 'emotional'
  | 'educational'
  | 'storytelling'
  | 'epic';

export type LongVideoDurationPreset =
  | 'auto'
  | '15-30'
  | '30-45'
  | '45-60'
  | '60-90'
  | '90-180';

export type SmartCropMode =
  | 'single_speaker'
  | 'multiple_speakers'
  | 'active_speaker'
  | 'smart_dynamic'
  | 'manual';

export interface LongVideoConfig {
  enabled: boolean;
  autoMode: boolean;
  durationPreset: LongVideoDurationPreset;
  categories: LongVideoMomentCategory[];
  intensity: 'low' | 'medium' | 'high';
  smartCropMode: SmartCropMode;
  generateTitles: boolean;
}

export interface LongVideoClipMetadata {
  category: LongVideoMomentCategory;
  viralityScore: number;
  viralityTier: 'excelente' | 'alto' | 'bom' | 'moderado';
  hookScore: number;
  contentType: LongVideoContentType;
  smartCropMode: SmartCropMode;
  titleSuggestions: string[];
  selectedTitleIndex: number;
  summary: string;
  description: string;
  hashtags: string[];
  keywords: string[];
}
export type SubtitlePosition = 'top' | 'middle' | 'bottom';
export type SubtitlePresetId =
  | 'viral-bold'
  | 'minimal-clean'
  | 'dark-box'
  | 'classic-yellow';
export type AutoHookStyleId = 'editorial' | 'statement' | 'sunset' | 'classic';
export type AutoHookPlacement = 'headline' | 'center';

export interface AutoHookConfig {
  enabled: boolean;
  styleId: AutoHookStyleId;
  placement: AutoHookPlacement;
}

export type AutoBrollMode = 'dynamic_cutaway' | 'ambient_frame';
export type SpeechCleanupMode = 'pauses_and_noise' | 'noise_only';

export interface EnhancementOptions {
  motionGraphics: boolean;
  aiEmojis: boolean;
  autoBroll: boolean;
  autoBrollMode: AutoBrollMode;
  speechCleanup: boolean;
  speechCleanupMode: SpeechCleanupMode;
  enhanceAudio: boolean;
  autoSfx: boolean;
  autoZoom: boolean;
  autoTransitions: boolean;
  autoColorCorrection: boolean;
  voiceDubbing: boolean;
  voiceDubbingLanguage: string;
  captionTranslation: boolean;
  captionTranslationLanguage: string;
}

export interface SplitTrackKeyframe {
  t: number;
  x: number;
  y: number;
  faceHeight: number;
}

export interface SplitPersonSettings {
  offsetX: number;
  offsetY: number;
  zoom: number;
  keyframes: SplitTrackKeyframe[];
}

export interface SplitScreenConfig {
  top: SplitPersonSettings;
  bottom: SplitPersonSettings;
  swapPositions?: boolean;
  autoDetected: boolean;
  detectedAt?: string;
}

export interface SubtitleStyle {
  enabled: boolean;
  presetId: SubtitlePresetId;
  fontFamily: string;
  fontSize: number;
  primaryColor: string;
  highlightColor: string;
  outlineColor: string;
  backgroundBox: boolean;
  backgroundColor: string;
  position: SubtitlePosition;
  wordHighlight: boolean;
  uppercase: boolean;
  animation?: 'none' | 'pop' | 'fade';
}

export interface TranscriptWord {
  word: string;
  start: number;
  end: number;
}

export interface TranscriptSegment {
  id: string;
  start: number;
  end: number;
  text: string;
  words: TranscriptWord[];
  speaker?: string;
  speakers?: string[];
}

export interface Transcript {
  id: string;
  projectId: string;
  mediaId: string;
  language: string;
  segments: TranscriptSegment[];
  coverage?: Array<{ start: number; end: number }>;
  createdAt: string;
  updatedAt: string;
}

export interface MediaFile {
  id: string;
  projectId: string;
  originalFilename: string;
  mimeType: string;
  relativePath: string;
  audioRelativePath?: string;
  thumbnailRelativePath?: string;
  sizeBytes: number;
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  videoCodec: string;
  audioCodec: string;
  hasAudio: boolean;
  createdAt: string;
}

export interface Clip {
  id: string;
  projectId: string;
  mediaId: string;
  title: string;
  reason: string;
  score: number;
  startTime: number;
  endTime: number;
  aspectRatio: AspectRatio;
  framingMode: FramingMode;
  cropOffsetX: number;
  splitScreen?: SplitScreenConfig;
  smartLayout?: SmartLayoutConfig;
  smartCropMode?: SmartCropMode;
  gaming?: GamingClipMetadata;
  longVideo?: LongVideoClipMetadata;
  autoHook?: AutoHookConfig;
  enhancements?: EnhancementOptions;
  subtitleStyle: SubtitleStyle;
  relativeVideoPath?: string;
  relativeSubtitlePath?: string;
  relativeThumbnailPath?: string;
  renderedAt?: string;
  renderStatus: 'idle' | 'rendering' | 'ready' | 'error';
  renderError?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProcessingJob {
  id: string;
  projectId: string;
  mediaId: string;
  status: JobStatus;
  progress: number;
  message: string;
  startedAt?: string;
  completedAt?: string;
  error?: string;
  createdAt: string;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  language: string;
  mediaId?: string;
  activeJobId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EnrichedProject extends Project {
  media: MediaFile | null;
  clipsCount: number;
  latestJob: ProcessingJob | null;
}

export interface AppSettings {
  defaultLanguage: string;
  defaultAspectRatio: AspectRatio;
  defaultFramingMode: FramingMode;
  defaultSubtitleStyle: SubtitleStyle;
  storageDriver: 'local';
  storagePath: string;
}

export interface SubtitlePreset {
  id: SubtitlePresetId;
  name: string;
  description: string;
  style: SubtitleStyle;
}

export const SUBTITLE_PRESETS: SubtitlePreset[] = [
  {
    id: 'viral-bold',
    name: 'Destaque Virais',
    description: 'Caixa alta com destaque amarelo palavra por palavra',
    style: {
      enabled: true,
      presetId: 'viral-bold',
      fontFamily: 'DejaVu Sans',
      fontSize: 56,
      primaryColor: '#FFFFFF',
      highlightColor: '#FACC15',
      outlineColor: '#000000',
      backgroundBox: false,
      backgroundColor: '#000000',
      position: 'bottom',
      wordHighlight: true,
      uppercase: true,
      animation: 'pop',
    },
  },
  {
    id: 'minimal-clean',
    name: 'Minimalista',
    description: 'Texto limpo com destaque índigo suave',
    style: {
      enabled: true,
      presetId: 'minimal-clean',
      fontFamily: 'DejaVu Sans',
      fontSize: 46,
      primaryColor: '#F4F4F5',
      highlightColor: '#818CF8',
      outlineColor: '#09090B',
      backgroundBox: false,
      backgroundColor: '#09090B',
      position: 'bottom',
      wordHighlight: true,
      uppercase: false,
      animation: 'fade',
    },
  },
  {
    id: 'dark-box',
    name: 'Caixa Escura',
    description: 'Fundo escuro sólido para máxima leitura',
    style: {
      enabled: true,
      presetId: 'dark-box',
      fontFamily: 'DejaVu Sans',
      fontSize: 48,
      primaryColor: '#FFFFFF',
      highlightColor: '#34D399',
      outlineColor: '#000000',
      backgroundBox: true,
      backgroundColor: '#09090B',
      position: 'bottom',
      wordHighlight: true,
      uppercase: false,
    },
  },
  {
    id: 'classic-yellow',
    name: 'Clássico Amarelo',
    description: 'Estilo cinema tradicional em bloco contínuo',
    style: {
      enabled: true,
      presetId: 'classic-yellow',
      fontFamily: 'DejaVu Sans',
      fontSize: 44,
      primaryColor: '#FDE047',
      highlightColor: '#FFFFFF',
      outlineColor: '#000000',
      backgroundBox: false,
      backgroundColor: '#000000',
      position: 'bottom',
      wordHighlight: false,
      uppercase: false,
      animation: 'none',
    },
  },
];
