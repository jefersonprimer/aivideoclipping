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

export type AspectRatio = '9:16' | '16:9' | '1:1' | '4:5';
export type FramingMode = 'center' | 'manual' | 'split_screen' | 'smart_layout';
export type AiAvailableLayoutId =
  | 'fill'
  | 'fit'
  | 'split'
  | 'three'
  | 'four'
  | 'screenshare'
  | 'gameplay';
export type FitLayoutCropRatio = 'original' | '16:9' | '4:3' | '1:1';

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

export type SmartLayoutPreset =
  | 'auto'
  | 'single_speaker'
  | 'two_speakers'
  | 'three_speakers'
  | 'four_speakers'
  | 'speaker_content'
  | 'two_speakers_content'
  | 'webcam_gameplay'
  | 'smart_gaming_switch'
  | 'fit';

export type SmartLayoutIntervalMode =
  | 'stacked'
  | 'camera_full'
  | 'gameplay_full'
  | 'single_speaker'
  | 'fit'
  | 'two_speakers'
  | 'three_speakers'
  | 'four_speakers'
  | 'speaker_content'
  | 'two_speakers_content'
  | 'webcam_gameplay';

export type SmartLayoutPrimaryFocus = 'auto' | 'speaker' | 'content' | 'balanced';

export interface SmartLayoutFocusRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SmartLayoutRegionAdjustment {
  x: number;
  y: number;
  width: number;
  height: number;
  faceCx?: number;
  faceCy?: number;
  faceHeight?: number;
  zoom?: number;
  offsetX?: number;
  offsetY?: number;
  boundLeft?: number;
  boundTop?: number;
  boundRight?: number;
  boundBottom?: number;
}

export type SmartLayoutSceneClass =
  | 'A_solo_speaker'
  | 'B_two_dialogue'
  | 'C_three_dialogue'
  | 'D_four_grid'
  | 'E_speaker_screenshare'
  | 'F_gameplay_facecam'
  | 'G_object_demo'
  | 'H_presentation_text';

export type SmartLayoutVisualElement =
  | 'speaker'
  | 'screenshare'
  | 'gameplay'
  | 'presentation'
  | 'object_hand'
  | 'wide_text';

export interface SmartLayoutDetectedParticipant {
  id: string;
  label: string;
  isSpeaking: boolean;
  confidence: number;
  isDuplicate?: boolean;
  cx: number;
  cy: number;
}

export interface SmartLayoutScoreBreakdown {
  contentPreservation: number;
  participantVisibility: number;
  sceneContext: number;
  framingQuality: number;
  visualStability: number;
  total: number;
}

export interface SmartLayoutValidationReport {
  passed: boolean;
  issues: string[];
  repairedFromMode?: SmartLayoutIntervalMode;
  duplicatePrevented?: boolean;
  identityDuplicatePrevented?: boolean;
  textClippingPrevented?: boolean;
  objectClippingPrevented?: boolean;
  emptyPanelPrevented?: boolean;
  screenshareLegibilityChecked?: boolean;
}

export interface SmartLayoutCompositionRegions {
  topRegion?: { y: number; height: number };
  bottomRegion?: { y: number; height: number };
  person1?: SmartLayoutRegionAdjustment;
  person2?: SmartLayoutRegionAdjustment;
  person3?: SmartLayoutRegionAdjustment;
  person4?: SmartLayoutRegionAdjustment;
  contentRegion?: SmartLayoutRegionAdjustment;
  splitRatioTop?: number;
}

export interface SmartLayoutInterval {
  start: number;
  end: number;
  mode: SmartLayoutIntervalMode;
  sceneClass?: SmartLayoutSceneClass;
  visibleFaceCount?: number;
  activeSpeakerCount?: number;
  fitsVerticalSafe?: boolean;
  contentFitContain?: boolean;
  locked?: boolean;
  decisionStatus?: 'suggested' | 'accepted' | 'modified' | 'repaired';
  validation?: SmartLayoutValidationReport;
  confidence?: number;
  focus?: SmartLayoutFocusRegion;
  regions?: SmartLayoutCompositionRegions;
  activeSpeakerIds?: string[];
  detectedParticipants?: SmartLayoutDetectedParticipant[];
  includedParticipantIds?: string[];
  visualElements?: SmartLayoutVisualElement[];
  scoreBreakdown?: SmartLayoutScoreBreakdown;
  reason?: string;
}

export interface SmartLayoutAnalysisSummary {
  detectedScenario: SmartLayoutPreset;
  dominantSceneClass?: SmartLayoutSceneClass;
  speakerCount: number;
  faceCount: number;
  hasWebcam: boolean;
  hasContentRegion: boolean;
  usedVisionWorker: boolean;
  geminiVisionUsed?: boolean;
  textOrWideContentDetected?: boolean;
  objectDemoDetected?: boolean;
  duplicateIdentitySuppressedCount?: number;
  validationRepairsCount?: number;
}

export type DynamicLayoutAnimationMode = 'alternating' | 'pulse' | 'smart';
export type DynamicLayoutAnimationSpeed = 'slow' | 'normal' | 'fast';
export type DynamicLayoutEasing = 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out';
export type DynamicLayoutInitialDirection = 'content_first' | 'creator_first';
export type DynamicLayoutArrangement = 'split_swap' | 'floating_focus';

export interface DynamicLayoutElementAnimOverride {
  enabled?: boolean;
  stateAScale?: number;
  stateBScale?: number;
  highlightShare?: number;
  borderRadius?: number;
}

export interface DynamicLayoutAnimationConfig {
  enabled: boolean;
  mode: DynamicLayoutAnimationMode;
  speed: DynamicLayoutAnimationSpeed;
  transitionDurationSec: number;
  holdDurationSec: number;
  zoomIntensity: number;
  easing: DynamicLayoutEasing;
  loopInfinite: boolean;
  repeatCount: number;
  initialDirection: DynamicLayoutInitialDirection;
  arrangement?: DynamicLayoutArrangement;
  borderRadius?: number;
  cardGapPx?: number;
  minSwitchIntervalSec?: number;
  stateACreatorShare?: number;
  stateBCreatorShare?: number;
  elements?: Record<string, DynamicLayoutElementAnimOverride>;
}

export interface SmartLayoutConfig {
  enabled?: boolean;
  preset?: SmartLayoutPreset;
  targetAspectRatio?: AspectRatio;
  allowedAiLayouts?: AiAvailableLayoutId[];
  fitCropRatio?: FitLayoutCropRatio;
  camera: { x: number; y: number; width: number; height: number };
  webcamRatio?: number;
  speakerTopRatio?: number;
  transitionDurationSec?: number;
  minDwellSec?: number;
  hysteresisMargin?: number;
  primaryFocus?: SmartLayoutPrimaryFocus;
  manualOverrides?: {
    webcam?: Partial<SmartLayoutRegionAdjustment>;
    person1?: Partial<SmartLayoutRegionAdjustment>;
    person2?: Partial<SmartLayoutRegionAdjustment>;
    person3?: Partial<SmartLayoutRegionAdjustment>;
    person4?: Partial<SmartLayoutRegionAdjustment>;
    content?: Partial<SmartLayoutRegionAdjustment>;
  };
  dynamicAnimation?: DynamicLayoutAnimationConfig;
  intervals: SmartLayoutInterval[];
  autoDetected: boolean;
  facecamDetected?: boolean;
  facecamConfidence?: number;
  contentType?: GamingContentType | LongVideoContentType;
  analysisSummary?: SmartLayoutAnalysisSummary;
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

export type TitleStyle =
  | 'curiosity'
  | 'humor'
  | 'surprise'
  | 'reaction'
  | 'controversial'
  | 'direct'
  | 'storytelling';

export type TitleToneMode = 'balanced' | 'shorter' | 'creative' | 'direct';

export interface TitleScoreBreakdown {
  relevance: number;
  curiosity: number;
  clarity: number;
  originality: number;
  engagement: number;
}

export interface GeneratedTitleSuggestion {
  id: string;
  title: string;
  style: TitleStyle;
  score: number;
  breakdown: TitleScoreBreakdown;
  rationale: string;
  recommended?: boolean;
}

export interface TitleContentAnalysis {
  mainSubject: string;
  keyEvent: string;
  emotions: string[];
  memorableQuotes: string[];
  contextBefore?: string;
  contextAfter?: string;
  visualSummary?: string;
  detectedEntities: string[];
  hasTranscript: boolean;
  usedBeforeAfterContext: boolean;
}

export interface ClipTitleGeneratorState {
  suggestions: GeneratedTitleSuggestion[];
  selectedTitleId?: string;
  selectedTitle?: string;
  mode: TitleToneMode;
  provider: string;
  analysis: TitleContentAnalysis;
  updatedAt: string;
}
export type SubtitlePosition = 'top' | 'middle' | 'bottom';
export type SubtitlePresetId =
  | 'viral-bold'
  | 'minimal-clean'
  | 'dark-box'
  | 'classic-yellow'
  | 'karaoke-pro'
  | 'podcast-studio'
  | 'cinematic-soft';
export type AutoHookStyleId =
  | 'editorial'
  | 'statement'
  | 'sunset'
  | 'classic'
  | 'minimal'
  | 'bold'
  | 'cinematic'
  | 'podcast';
export type AutoHookCategory =
  | 'all'
  | 'editorial'
  | 'impact'
  | 'entertainment'
  | 'podcast';
export type AutoHookPlacement =
  | 'headline'
  | 'center'
  | 'top'
  | 'bottom'
  | 'smart_face'
  | 'custom';
export type AutoHookMode = 'overlay' | 'visual_intro';
export type AutoHookAnimationType =
  | 'fade_in'
  | 'slide_up'
  | 'slide_down'
  | 'zoom_in'
  | 'scale_pop'
  | 'typewriter'
  | 'smooth_reveal'
  | 'word_by_word';
export type AutoHookBackgroundType =
  | 'transparent'
  | 'solid'
  | 'translucent'
  | 'gradient'
  | 'box'
  | 'ribbon'
  | 'blur';

export type TalkingVideoType =
  | 'talking_head'
  | 'podcast'
  | 'interview'
  | 'educational'
  | 'commentary'
  | 'reaction';

export type TalkingEditPreset = 'clean' | 'dynamic' | 'viral';
export type SmartCutIntensity = 'light' | 'balanced' | 'aggressive' | 'manual';
export type SmartZoomIntensity = 'off' | 'light' | 'medium' | 'strong' | 'dynamic';
export type BRollSuggestionMode = 'auto' | 'suggested' | 'manual' | 'none';
export type AudioEnhancementPreset =
  | 'voice_clean'
  | 'podcast'
  | 'studio_voice'
  | 'natural'
  | 'strong_noise_reduction';
export type ColorEnhancementPreset =
  | 'natural'
  | 'cinematic'
  | 'warm'
  | 'cool'
  | 'studio';
export type TalkingExportCodec = 'h264' | 'h265';
export type TalkingExportResolution = '720p' | '1080p' | '4k';
export type ClipExportFormat = 'mp4' | 'mov' | 'webm';
export type ClipExportFrameRate = 'original' | '24' | '30' | '60';
export type ClipExportCodec = 'h264' | 'h265' | 'vp9';
export type ClipExportQuality = 'high' | 'balanced' | 'compact';

export interface ClipExportOptions {
  resolution?: TalkingExportResolution;
  fps?: ClipExportFrameRate;
  format?: ClipExportFormat;
  codec?: ClipExportCodec;
  quality?: ClipExportQuality;
}

export interface TalkingCutSegment {
  id: string;
  start: number;
  end: number;
  kind: 'keep' | 'silence' | 'filler' | 'repetition';
  reason: string;
  approved: boolean;
}

export interface TalkingFillerCandidate {
  id: string;
  word: string;
  start: number;
  end: number;
  language: string;
  contextualPreserve: boolean;
  approved: boolean;
  reason: string;
}

export interface TalkingZoomKeyframe {
  id: string;
  start: number;
  end: number;
  peakZoom: number;
  focusX: number;
  focusY: number;
  label: string;
  reason: string;
  enabled: boolean;
}

export interface TalkingBRollSuggestion {
  id: string;
  start: number;
  end: number;
  keyword: string;
  title: string;
  prompt: string;
  visualTheme: 'tech' | 'travel' | 'finance' | 'education' | 'studio' | 'abstract';
  isIllustrative: boolean;
  status: 'accepted' | 'suggested' | 'rejected';
  assetType: 'illustrative_card' | 'custom_image' | 'custom_video';
  assetRelativePath?: string;
}

export interface TalkingGraphicElement {
  id: string;
  start: number;
  end: number;
  type: 'keyword' | 'stat' | 'title' | 'arrow' | 'circle' | 'emoji';
  text: string;
  subtext?: string;
  x: number;
  y: number;
  enabled: boolean;
}

export interface TalkingHookSuggestion {
  id: string;
  text: string;
  sourceStart?: number;
  isAddedText: boolean;
  reason: string;
}

export interface TalkingAudioEnhancementConfig {
  enabled: boolean;
  preset: AudioEnhancementPreset;
  noiseReduction: boolean;
  hissReduction: boolean;
  humReduction: boolean;
  normalize: boolean;
  compression: boolean;
  voiceEq: boolean;
  peakLimiter: boolean;
  clarityBoost: boolean;
  outputGainDb: number;
}

export interface TalkingVideoEnhancementConfig {
  enabled: boolean;
  preset: ColorEnhancementPreset;
  exposure: number;
  contrast: number;
  saturation: number;
  temperature: number;
  sharpness: number;
  whiteBalance: boolean;
}

export interface TalkingBackgroundMusicConfig {
  enabled: boolean;
  trackId: string;
  customRelativePath?: string;
  customFilename?: string;
  volume: number;
  fadeInSec: number;
  fadeOutSec: number;
  autoDucking: boolean;
}

export interface TalkingEditConfig {
  enabled: boolean;
  preset: TalkingEditPreset;
  smartCuts: {
    enabled: boolean;
    mode: SmartCutIntensity;
    minSilenceSec: number;
    softTransitions: boolean;
  };
  fillerRemoval: {
    enabled: boolean;
    autoApproveSafe: boolean;
  };
  smartZoom: {
    enabled: boolean;
    intensity: SmartZoomIntensity;
  };
  broll: {
    mode: BRollSuggestionMode;
  };
  audioEnhancement: TalkingAudioEnhancementConfig;
  videoEnhancement: TalkingVideoEnhancementConfig;
  backgroundMusic: TalkingBackgroundMusicConfig;
  smartGraphics: {
    enabled: boolean;
  };
  hookGenerator: {
    enabled: boolean;
    animatedIntro: boolean;
  };
  smartLayoutMode: SmartCropMode;
  exportSettings: {
    codec: TalkingExportCodec;
    resolution: TalkingExportResolution;
  };
}

export interface TalkingEditClipMetadata {
  talkingType: TalkingVideoType;
  preset: TalkingEditPreset;
  qualityDiagnostics: {
    audioBaselineDb: number;
    noisyAudio: boolean;
    speechRatio: number;
    avgLuma: number;
    lowLight: boolean;
    overExposed: boolean;
    lowContrast: boolean;
    cameraMotion: number;
  };
  smartCuts: {
    enabled: boolean;
    mode: SmartCutIntensity;
    minSilenceSec: number;
    softTransitions: boolean;
    cutCount: number;
    savedSec: number;
    segments: TalkingCutSegment[];
  };
  fillers: TalkingFillerCandidate[];
  zoom: {
    enabled: boolean;
    intensity: SmartZoomIntensity;
    keyframes: TalkingZoomKeyframe[];
  };
  broll: {
    mode: BRollSuggestionMode;
    suggestions: TalkingBRollSuggestion[];
  };
  graphics: {
    enabled: boolean;
    items: TalkingGraphicElement[];
  };
  hooks: {
    enabled: boolean;
    keepOriginal: boolean;
    animatedIntro: boolean;
    selectedIndex: number;
    suggestions: TalkingHookSuggestion[];
  };
  audioEnhancement: TalkingAudioEnhancementConfig;
  videoEnhancement: TalkingVideoEnhancementConfig;
  backgroundMusic: TalkingBackgroundMusicConfig;
  exportSettings: {
    codec: TalkingExportCodec;
    resolution: TalkingExportResolution;
  };
}

export interface MusicLibraryTrack {
  id: string;
  name: string;
  mood: string;
  bpm: number;
  durationSec: number;
  license: string;
}

export interface AutoHookSuggestion {
  id: string;
  text: string;
  angle: 'impact' | 'curiosity' | 'summary';
  reason: string;
  score: number;
  isVerbatim: boolean;
}

export interface AutoHookTimingConfig {
  durationSec: number;
  startOffsetSec: number;
  preset: '2' | '3' | '5' | '7' | 'custom';
}

export interface AutoHookAnimationConfig {
  type: AutoHookAnimationType;
  speed: 'slow' | 'normal' | 'fast';
  introMs: number;
  outroMs: number;
  direction: 'up' | 'down' | 'center';
  intensity: number;
}

export interface AutoHookTypographyConfig {
  fontFamily: string;
  fontSize: number;
  fontWeight: 'medium' | 'bold' | 'extrabold';
  color: string;
  accentColor: string;
  align: 'left' | 'center' | 'right';
  letterSpacing: number;
  uppercase: boolean;
  outlineWidth: number;
  outlineColor: string;
  shadowDepth: number;
}

export interface AutoHookBackgroundConfig {
  type: AutoHookBackgroundType;
  color: string;
  secondaryColor?: string;
  opacity: number;
  borderColor?: string;
  borderWidth: number;
  borderRadius: number;
  paddingX: number;
  paddingY: number;
  shadow: boolean;
}

export interface AutoHookPositionConfig {
  x: number;
  y: number;
  maxWidthPct: number;
  autoFaceAvoidance: boolean;
  detectedFaceBox?: { cx: number; cy: number; width: number; height: number } | null;
  zoneReason?: string;
}

export interface AutoHookVisualIntroConfig {
  frameTimestampSec: number;
  transitionType: 'fade' | 'slide' | 'zoom';
  transitionDurationSec: number;
}

export interface AutoHookAnalysisSummary {
  mainTopic: string;
  hookType: string;
  tone: string;
  contentType: string;
}

export interface AutoHookConfig {
  enabled: boolean;
  autoSelectTemplate?: boolean;
  styleId: AutoHookStyleId;
  placement: AutoHookPlacement;
  mode?: AutoHookMode;
  headlineText?: string;
  suggestions?: AutoHookSuggestion[];
  selectedSuggestionIndex?: number;
  timing?: AutoHookTimingConfig;
  animation?: AutoHookAnimationConfig;
  typography?: AutoHookTypographyConfig;
  background?: AutoHookBackgroundConfig;
  position?: AutoHookPositionConfig;
  introVisual?: AutoHookVisualIntroConfig;
  analysisSummary?: AutoHookAnalysisSummary;
}

export type MotionTemplateId =
  | 'minimal'
  | 'modern'
  | 'bold'
  | 'cinematic'
  | 'podcast'
  | 'tech'
  | 'social_media';

export type MotionIntensity = 'low' | 'medium' | 'high';

export type MotionElementCategory =
  | 'animated_text'
  | 'dynamic_number'
  | 'animated_icon'
  | 'highlight'
  | 'infographic';

export type MotionAnimationType =
  | 'fade_in'
  | 'fade_out'
  | 'slide_up'
  | 'slide_down'
  | 'zoom_in'
  | 'zoom_out'
  | 'scale_pop'
  | 'bounce'
  | 'typewriter'
  | 'word_reveal'
  | 'smooth_reveal'
  | 'glitch';

export type MotionIconId =
  | 'money'
  | 'tech'
  | 'ai'
  | 'speed'
  | 'location'
  | 'time'
  | 'health'
  | 'education'
  | 'security'
  | 'internet'
  | 'energy'
  | 'transport'
  | 'growth'
  | 'decline'
  | 'question'
  | 'alert'
  | 'trophy'
  | 'star'
  | 'check';

export type MotionHighlightShape =
  | 'arrow'
  | 'circle'
  | 'rectangle'
  | 'line'
  | 'marker'
  | 'underline'
  | 'highlight_box'
  | 'frame'
  | 'pointer'
  | 'glow';

export type MotionInfographicType =
  | 'bar_chart'
  | 'percentage_chart'
  | 'comparison'
  | 'numeric_kpi'
  | 'progress_bar'
  | 'timeline'
  | 'ranking'
  | 'numbered_list'
  | 'flow_diagram';

export interface MotionGraphicsElementContent {
  text: string;
  secondaryText?: string;
  numericStart?: number;
  numericTarget?: number;
  numericUnit?: string;
  numericPrefix?: string;
  numericSuffix?: string;
  numericDecimals?: number;
  progressPct?: number;
  iconId?: MotionIconId;
  highlightShape?: MotionHighlightShape;
  infographicType?: MotionInfographicType;
  bars?: Array<{ label: string; value: number; displayValue?: string }>;
  listItems?: Array<{ label: string; value?: string }>;
  comparisonLeft?: { label: string; value: string };
  comparisonRight?: { label: string; value: string };
}

export interface MotionGraphicsElementPosition {
  x: number;
  y: number;
  widthPct: number;
  scale: number;
  anchor?: 'center' | 'top' | 'bottom' | 'left' | 'right';
  manualOverride?: boolean;
  zoneReason?: string;
}

export interface MotionGraphicsElementAnimation {
  entry: MotionAnimationType;
  exit: MotionAnimationType;
  speed: 'slow' | 'normal' | 'fast';
  intensity: number;
  entryMs: number;
  exitMs: number;
}

export interface MotionGraphicsElementStyle {
  templateId: MotionTemplateId;
  primaryColor: string;
  accentColor: string;
  bgColor: string;
  bgOpacity: number;
  borderRadius: number;
  fontSize: number;
}

export interface MotionGraphicsElement {
  id: string;
  category: MotionElementCategory;
  subType: string;
  contextTopic: string;
  reason: string;
  startSec: number;
  endSec: number;
  layer: number;
  enabled: boolean;
  content: MotionGraphicsElementContent;
  position: MotionGraphicsElementPosition;
  animation: MotionGraphicsElementAnimation;
  style: MotionGraphicsElementStyle;
}

export interface MotionGraphicsAnalysisSummary {
  mainTopics: string[];
  detectedNumbersCount: number;
  detectedEntitiesCount: number;
  contentType: string;
}

export interface MotionGraphicsConfig {
  enabled: boolean;
  templateId: MotionTemplateId;
  autoSelectTemplate?: boolean;
  intensity: MotionIntensity;
  enabledCategories: Record<MotionElementCategory, boolean>;
  smartTiming: {
    avoidOverlap: boolean;
    maxConcurrent: number;
  };
  smartPlacement: {
    avoidFaces: boolean;
    avoidSubtitles: boolean;
    preferredZone: 'auto' | 'top' | 'middle' | 'bottom' | 'sides';
  };
  elements: MotionGraphicsElement[];
  analysisSummary?: MotionGraphicsAnalysisSummary;
}

export type AutoBrollMode = 'dynamic_cutaway' | 'ambient_frame';
export type SpeechCleanupMode = 'pauses_and_noise' | 'noise_only';
export type SpeechCleanupPauseMode = 'off' | 'light' | 'balanced' | 'aggressive';
export type SpeechCleanupChangeType = 'pause' | 'filler' | 'bad_take';
export type SpeechCleanupChangeStatus = 'approved' | 'rejected' | 'pending' | 'restored';

export interface SpeechCleanupFillerCategories {
  hesitations: boolean;
  discourseMarkers: boolean;
  repetitions: boolean;
  falseStarts: boolean;
}

export interface SpeechCleanupChange {
  id: string;
  type: SpeechCleanupChangeType;
  subType: string;
  originalStartSec: number;
  originalEndSec: number;
  durationSec: number;
  originalText: string;
  resultingText: string;
  reason: string;
  confidence: number;
  status: SpeechCleanupChangeStatus;
  needsUserApproval: boolean;
  protectedReason?: string;
  segmentId?: string;
  speaker?: string;
  language?: string;
}

export interface SpeechCleanupSnapshot {
  id: string;
  label: string;
  createdAt: string;
  statuses: Record<string, SpeechCleanupChangeStatus>;
}

export interface SpeechKeptInterval {
  sourceStart: number;
  sourceEnd: number;
  editedStart: number;
  editedEnd: number;
}

export interface SpeechCleanupStats {
  totalOriginalSec: number;
  totalCleanedSec: number;
  savedSec: number;
  removedPausesCount: number;
  removedFillersCount: number;
  removedBadTakesCount: number;
  pendingApprovalCount: number;
  preservedCount: number;
  overlapProtectedCount: number;
  noisyAudioDetected: boolean;
  audioBaselineDb?: number;
}

export interface SpeechCleanupConfig {
  enabled: boolean;
  shortenPauses: boolean;
  pauseMode: SpeechCleanupPauseMode;
  minSilenceSec: number;
  softTransitions: boolean;
  cleanFillerWords: boolean;
  fillerCategories: SpeechCleanupFillerCategories;
  removeBadTakes: boolean;
  hideChangesInTranscript: boolean;
  audioNoiseCleanup: boolean;
  audioNoiseMode: SpeechCleanupMode;
  changes: SpeechCleanupChange[];
  keptIntervals: SpeechKeptInterval[];
  stats: SpeechCleanupStats;
  undoStack: SpeechCleanupSnapshot[];
  redoStack: SpeechCleanupSnapshot[];
  status: 'idle' | 'analyzing' | 'ready' | 'error';
  progressPct?: number;
  progressMessage?: string;
  lastAppliedAt?: string;
}

export type AiEmojiCategory =
  | 'humor'
  | 'surprise'
  | 'excitement'
  | 'sadness'
  | 'anger'
  | 'love'
  | 'confusion'
  | 'fear'
  | 'money'
  | 'approval'
  | 'embarrassment'
  | 'shock';

export type AiEmojiIntensity = 'discrete' | 'balanced' | 'expressive';
export type SubtitleEmojiPosition = 'start' | 'end' | 'after_word';

export interface SubtitleEmojiItem {
  id: string;
  emoji: string;
  position: SubtitleEmojiPosition;
  wordIndex?: number;
  timestamp: number;
  category?: AiEmojiCategory;
  reason?: string;
  source?: 'ai' | 'manual';
}

export interface AiEmojiConfig {
  enabled: boolean;
  intensity: AiEmojiIntensity;
  allowedCategories: Record<AiEmojiCategory, boolean>;
  lastGeneratedAt?: string;
  stats?: {
    totalEmojis: number;
    analyzedSegments: number;
    categoriesUsed: AiEmojiCategory[];
  };
}

export type EnhanceAudioNoiseIntensity = 'low' | 'medium' | 'high';
export type EnhanceAudioEngine = 'auto' | 'ffmpeg_adaptive' | 'rnnoise' | 'deepfilternet';
export type EnhanceAudioStage =
  | 'idle'
  | 'analyzing'
  | 'denoising'
  | 'enhancing'
  | 'normalizing'
  | 'done'
  | 'cancelled'
  | 'error';

export interface EnhanceAudioAnalysis {
  durationSec: number;
  sampleRate: number;
  channels: number;
  noiseFloorDb: number;
  speechRmsDb: number;
  peakDb: number;
  dynamicRangeDb: number;
  estimatedSnrDb: number;
  humRatio: number;
  hissRatio: number;
  muffledScore: number;
  clippingCount: number;
  silenceRatio: number;
  noiseTypeLabel: string;
}

export interface EnhanceAudioAppliedParams {
  highpassHz: number;
  denoiseNrDb: number;
  denoiseFloorDb: number;
  useAnlmdn: boolean;
  deMudDb: number;
  presenceBoostDb: number;
  airBoostDb: number;
  deHissDb: number;
  compressionRatio: number;
  compressionThresholdDb: number;
  targetLufs: number;
}

export interface EnhanceAudioConfig {
  enabled: boolean;
  noiseIntensity: EnhanceAudioNoiseIntensity;
  voiceIntensity: number;
  volumeDb: number;
  engine: EnhanceAudioEngine;
  resolvedEngine?: 'ffmpeg_adaptive' | 'rnnoise' | 'deepfilternet';
  status: 'idle' | 'processing' | 'ready' | 'cancelled' | 'error';
  progressPct?: number;
  progressStage?: EnhanceAudioStage;
  progressMessage?: string;
  cacheHash?: string;
  cachedRelativePath?: string;
  lastProcessedAt?: string;
  error?: string;
  analysis?: EnhanceAudioAnalysis;
  appliedParams?: EnhanceAudioAppliedParams;
}

export interface EnhanceAudioProgressEvent {
  clipId: string;
  status: EnhanceAudioConfig['status'];
  stage: EnhanceAudioStage;
  progressPct: number;
  message: string;
  engine?: EnhanceAudioConfig['resolvedEngine'];
}

export type SfxCategory =
  | 'comedy'
  | 'transitions'
  | 'impact'
  | 'suspense'
  | 'gaming'
  | 'ambient';

export type AutoSfxStyle = 'balanced' | 'comedy' | 'cinematic' | 'gaming';

export type AutoSfxMomentKind =
  | 'comedy'
  | 'surprise'
  | 'confusion'
  | 'failure'
  | 'transition'
  | 'zoom'
  | 'impact'
  | 'explosion'
  | 'fall'
  | 'suspense'
  | 'tension'
  | 'gaming_action'
  | 'victory'
  | 'alert'
  | 'pause_subtle'
  | 'highlight';

export type AutoSfxStage =
  | 'idle'
  | 'analyzing_visual'
  | 'analyzing_audio'
  | 'analyzing_context'
  | 'selecting'
  | 'rendering_preview'
  | 'done'
  | 'cancelled'
  | 'error';

export interface SfxLibraryItem {
  id: string;
  name: string;
  category: SfxCategory;
  subType: string;
  tags: string[];
  relativePath: string;
  filename: string;
  format: 'wav' | 'mp3';
  durationSec: number;
  defaultVolume: number;
  energy: 'low' | 'medium' | 'high';
  license: string;
  source: 'builtin' | 'custom';
}

export interface AutoSfxAnalysisMoment {
  id: string;
  startSec: number;
  endSec: number;
  kind: AutoSfxMomentKind;
  signalSources: Array<
    | 'transcript'
    | 'audio_transient'
    | 'audio_pause'
    | 'visual_cut'
    | 'visual_motion'
    | 'zoom'
    | 'motion_graphics'
    | 'gaming_event'
    | 'ai_context'
  >;
  score: number;
  reason: string;
  keywords?: string[];
}

export interface AutoSfxAnalysisCache {
  clipStart: number;
  clipEnd: number;
  analyzedAt: string;
  usedVisualScan: boolean;
  usedAudioScan: boolean;
  usedOllama: boolean;
  speechActiveRanges: Array<{ startSec: number; endSec: number }>;
  moments: AutoSfxAnalysisMoment[];
}

export interface AutoSfxEvent {
  id: string;
  sfxId: string;
  name: string;
  category: SfxCategory;
  startSec: number;
  durationSec: number;
  trimStartSec: number;
  volume: number;
  fadeInSec: number;
  fadeOutSec: number;
  reason: string;
  confidence: number;
  momentKind?: AutoSfxMomentKind;
  source: 'ai' | 'manual';
}

export interface AutoSfxSnapshot {
  id: string;
  label: string;
  createdAt: string;
  events: AutoSfxEvent[];
}

export interface AutoSfxConfig {
  enabled: boolean;
  style: AutoSfxStyle;
  intensity: number;
  masterVolume: number;
  duckDuringSpeech: boolean;
  events: AutoSfxEvent[];
  draftEvents?: AutoSfxEvent[];
  hasPendingDraft?: boolean;
  undoStack: AutoSfxSnapshot[];
  redoStack: AutoSfxSnapshot[];
  analysisCache?: AutoSfxAnalysisCache;
  previewCacheHash?: string;
  previewRelativePath?: string;
  status: 'idle' | 'processing' | 'ready' | 'cancelled' | 'error';
  progressPct?: number;
  progressStage?: AutoSfxStage;
  progressMessage?: string;
  lastGeneratedAt?: string;
  error?: string;
}

export interface AutoSfxProgressEvent {
  clipId: string;
  status: AutoSfxConfig['status'];
  stage: AutoSfxStage;
  progressPct: number;
  message: string;
}

export type AutoZoomIntensity = 'subtle' | 'balanced' | 'dynamic';
export type AutoZoomStyle = 'gentle' | 'dynamic' | 'reaction' | 'cinematic';
export type AutoZoomMovementType = 'gentle' | 'dynamic' | 'reaction' | 'slow' | 'zoom_out';
export type AutoZoomMomentKind =
  | 'speech_start'
  | 'facial_reaction'
  | 'funny_expression'
  | 'vocal_intensity'
  | 'topic_change'
  | 'suspense'
  | 'gameplay_highlight'
  | 'static_camera'
  | 'manual';
export type AutoZoomStage =
  | 'idle'
  | 'tracking_faces'
  | 'analyzing_moments'
  | 'generating_keyframes'
  | 'done'
  | 'cancelled'
  | 'error';

export interface AutoZoomTrackSample {
  t: number;
  faceDetected: boolean;
  focusX: number;
  focusY: number;
  headTopY: number;
  faceHeight: number;
  activity: number;
  speaker?: string;
  trackId?: string;
}

export interface AutoZoomKeyframe {
  id: string;
  startSec: number;
  endSec: number;
  rampInSec: number;
  holdSec: number;
  rampOutSec: number;
  startZoom: number;
  peakZoom: number;
  endZoom: number;
  focusX: number;
  focusY: number;
  headTopY?: number;
  faceHeight?: number;
  movementType: AutoZoomMovementType;
  easing: 'ease_in_out';
  momentKind: AutoZoomMomentKind;
  reason: string;
  label: string;
  confidence: number;
  enabled: boolean;
  source: 'ai' | 'manual';
  speaker?: string;
}

export interface AutoZoomAnalysisMoment {
  id: string;
  startSec: number;
  endSec: number;
  kind: AutoZoomMomentKind;
  score: number;
  focusX: number;
  focusY: number;
  headTopY?: number;
  faceHeight?: number;
  faceDetected: boolean;
  speaker?: string;
  signalSources: Array<
    | 'visual_face'
    | 'visual_motion'
    | 'visual_static'
    | 'audio_peak'
    | 'transcript'
    | 'speaker_turn'
    | 'gaming_event'
  >;
  reason: string;
  recommendedMovement: AutoZoomMovementType;
}

export interface AutoZoomAnalysisCache {
  clipStart: number;
  clipEnd: number;
  analyzedAt: string;
  srcWidth: number;
  srcHeight: number;
  avgMotionScore: number;
  staticRatio: number;
  facesDetectedCount: number;
  trackSamples: AutoZoomTrackSample[];
  moments: AutoZoomAnalysisMoment[];
}

export interface AutoZoomSnapshot {
  id: string;
  label: string;
  createdAt: string;
  keyframes: AutoZoomKeyframe[];
}

export interface AutoZoomConfig {
  enabled: boolean;
  intensity: AutoZoomIntensity;
  style: AutoZoomStyle;
  faceTracking: boolean;
  smartSpeakerFocus: boolean;
  minTimeBetweenZoomsSec: number;
  defaultRampInSec: number;
  defaultHoldSec: number;
  defaultRampOutSec: number;
  includeZoomOut: boolean;
  keyframes: AutoZoomKeyframe[];
  draftKeyframes?: AutoZoomKeyframe[];
  hasPendingDraft?: boolean;
  undoStack: AutoZoomSnapshot[];
  redoStack: AutoZoomSnapshot[];
  analysisCache?: AutoZoomAnalysisCache;
  status: 'idle' | 'processing' | 'ready' | 'cancelled' | 'error';
  progressPct?: number;
  progressStage?: AutoZoomStage;
  progressMessage?: string;
  lastGeneratedAt?: string;
  error?: string;
}

export interface AutoZoomProgressEvent {
  clipId: string;
  status: AutoZoomConfig['status'];
  stage: AutoZoomStage;
  progressPct: number;
  message: string;
}

export type AutoTransitionCategory = 'basic' | 'motion' | 'dynamic' | 'cinematic';

export type AutoTransitionType =
  | 'cross_dissolve'
  | 'fade_in'
  | 'fade_out'
  | 'dip_to_black'
  | 'dip_to_white'
  | 'smooth_zoom_in'
  | 'smooth_zoom_out'
  | 'swipe_left'
  | 'swipe_right'
  | 'slide_up'
  | 'slide_down'
  | 'zoom_blur'
  | 'motion_blur'
  | 'whip_pan'
  | 'push_transition'
  | 'film_dissolve'
  | 'soft_blur'
  | 'light_leak';

export type AutoTransitionDirection = 'auto' | 'left' | 'right' | 'up' | 'down' | 'in' | 'out';

export type AutoTransitionStyle = 'cinematic' | 'modern' | 'minimal' | 'dynamic';

export type AutoTransitionIntensity = 'subtle' | 'balanced' | 'dynamic';

export type AutoTransitionMomentKind =
  | 'clip_start'
  | 'clip_end'
  | 'scene_change'
  | 'camera_shift'
  | 'environment_change'
  | 'topic_change'
  | 'gameplay_switch'
  | 'story_beat'
  | 'time_passage'
  | 'speech_cut'
  | 'manual';

export type AutoTransitionStage =
  | 'queued'
  | 'analyzing_scenes'
  | 'analyzing_transcript'
  | 'selecting_transitions'
  | 'completed'
  | 'cancelled'
  | 'error';

export interface AutoTransitionEvent {
  id: string;
  clipId: string;
  startSec: number;
  durationSec: number;
  type: AutoTransitionType;
  category: AutoTransitionCategory;
  direction: AutoTransitionDirection;
  intensity: AutoTransitionIntensity;
  momentKind: AutoTransitionMomentKind;
  reason: string;
  confidence: number;
  enabled: boolean;
  isManual?: boolean;
}

export interface AutoTransitionAnalysisMoment {
  id: string;
  timeSec: number;
  kind: AutoTransitionMomentKind;
  confidence: number;
  visualDelta: number;
  colorShift: number;
  isFastCut: boolean;
  hasActiveZoomNearby: boolean;
  label: string;
  reason: string;
}

export interface AutoTransitionAnalysisCache {
  clipStart: number;
  clipEnd: number;
  analyzedAt: string;
  sceneCutRatePerMin: number;
  isFastPaced: boolean;
  detectedChangesCount: number;
  dryCutsPreservedCount: number;
  moments: AutoTransitionAnalysisMoment[];
}

export interface AutoTransitionSnapshot {
  id: string;
  label: string;
  createdAt: string;
  events: AutoTransitionEvent[];
}

export interface AutoTransitionConfig {
  enabled: boolean;
  style: AutoTransitionStyle;
  defaultDurationSec: number;
  intensity: AutoTransitionIntensity;
  smartSelection: boolean;
  preserveDryCutsOnFastPace?: boolean;
  avoidZoomConflict?: boolean;
  events: AutoTransitionEvent[];
  draftEvents?: AutoTransitionEvent[];
  hasPendingDraft?: boolean;
  undoStack: AutoTransitionSnapshot[];
  redoStack: AutoTransitionSnapshot[];
  analysisCache?: AutoTransitionAnalysisCache;
  status: 'idle' | 'processing' | 'ready' | 'cancelled' | 'error';
  progressPct?: number;
  progressStage?: AutoTransitionStage;
  progressMessage?: string;
  lastGeneratedAt?: string;
  lastSeed?: number;
  error?: string;
}

export interface AutoTransitionProgressEvent {
  clipId: string;
  status: AutoTransitionConfig['status'];
  stage: AutoTransitionStage;
  progressPct: number;
  message: string;
}

export type AutoColorMode = 'auto' | 'natural' | 'vibrant' | 'cinematic' | 'reset';

export type AutoColorStage =
  | 'queued'
  | 'sampling_frames'
  | 'analyzing_color'
  | 'smoothing_scenes'
  | 'completed'
  | 'cancelled'
  | 'error';

export type AutoColorIssueTag =
  | 'underexposed'
  | 'overexposed'
  | 'low_contrast'
  | 'high_contrast'
  | 'desaturated'
  | 'oversaturated'
  | 'warm_cast'
  | 'cool_cast'
  | 'tint_cast'
  | 'crushed_shadows'
  | 'blown_highlights'
  | 'tonal_imbalance'
  | 'balanced';

export interface AutoColorAdjustments {
  brightness: number;
  exposure: number;
  contrast: number;
  saturation: number;
  temperature: number;
  tint: number;
  highlights: number;
  shadows: number;
}

export interface AutoColorFrameDiagnostics {
  timeSec: number;
  meanLuma: number;
  contrastSpread: number;
  p5Luma: number;
  p95Luma: number;
  meanSaturation: number;
  warmCoolBias: number;
  greenMagentaBias: number;
  shadowClipRatio: number;
  highlightClipRatio: number;
  skinToneRatio: number;
  issues: AutoColorIssueTag[];
}

export interface AutoColorSegment {
  id: string;
  startSec: number;
  endSec: number;
  label: string;
  mode: AutoColorMode;
  adjustments: AutoColorAdjustments;
  issues: AutoColorIssueTag[];
  skinToneRatio: number;
  enabled: boolean;
  isManual?: boolean;
}

export interface AutoColorAnalysisCache {
  clipStart: number;
  clipEnd: number;
  analyzedAt: string;
  frameCount: number;
  lightingShiftCount: number;
  skinToneDetected: boolean;
  summaryIssues: AutoColorIssueTag[];
  globalMetrics: Omit<AutoColorFrameDiagnostics, 'timeSec'>;
  sampleFrames: AutoColorFrameDiagnostics[];
  suggestedAdjustments: AutoColorAdjustments;
  suggestedSegments: AutoColorSegment[];
}

export interface AutoColorSnapshot {
  id: string;
  label: string;
  createdAt: string;
  mode: AutoColorMode;
  smartScene: boolean;
  enabled: boolean;
  adjustments: AutoColorAdjustments;
  segments: AutoColorSegment[];
}

export interface AutoColorConfig {
  enabled: boolean;
  mode: AutoColorMode;
  smartScene: boolean;
  adjustments: AutoColorAdjustments;
  segments: AutoColorSegment[];
  draftAdjustments?: AutoColorAdjustments;
  draftSegments?: AutoColorSegment[];
  hasPendingDraft?: boolean;
  undoStack: AutoColorSnapshot[];
  redoStack: AutoColorSnapshot[];
  analysisCache?: AutoColorAnalysisCache;
  status: 'idle' | 'processing' | 'ready' | 'cancelled' | 'error';
  progressPct?: number;
  progressStage?: AutoColorStage;
  progressMessage?: string;
  lastGeneratedAt?: string;
  error?: string;
}

export interface AutoColorProgressEvent {
  clipId: string;
  status: AutoColorConfig['status'];
  stage: AutoColorStage;
  progressPct: number;
  message: string;
}

export type VoiceDubbingTranslationStyle = 'natural' | 'conversational' | 'professional';
export type VoiceDubbingProfileId =
  | 'cloned_authorized'
  | 'creator_studio'
  | 'warm_narrator'
  | 'deep_host'
  | 'crisp_presenter'
  | 'soft_conversational';

export type VoiceDubbingStage =
  | 'idle'
  | 'transcribing'
  | 'diarizing'
  | 'translating'
  | 'separating_audio'
  | 'cloning_voice'
  | 'synthesizing'
  | 'synchronizing'
  | 'mixing'
  | 'done'
  | 'cancelled'
  | 'error';

export interface DubbedSpeakerProfile {
  speakerId: string;
  displayName: string;
  segmentCount: number;
  estimatedPitchHz: number;
  voiceProfileId: VoiceDubbingProfileId;
  useVoiceCloning: boolean;
  ownerAuthorized: boolean;
  referenceSampleRelPath?: string;
  referenceDurationSec?: number;
  pitchScale: number;
  timbrePreset: 'neutral' | 'warm' | 'bright' | 'deep';
}

export interface DubbedDialogueSegment {
  id: string;
  sourceSegmentId: string;
  speakerId: string;
  startSec: number;
  endSec: number;
  origDurationSec: number;
  originalText: string;
  translatedText: string;
  voiceProfileId: VoiceDubbingProfileId;
  synthesizedDurationSec?: number;
  appliedTempo?: number;
  syncedStartSec?: number;
  syncedEndSec?: number;
  status: 'pending' | 'ready' | 'regenerated' | 'error';
  error?: string;
}

export interface VoiceDubbingSnapshot {
  id: string;
  label: string;
  createdAt: string;
  targetLanguage: string;
  translationStyle: VoiceDubbingTranslationStyle;
  speakers: DubbedSpeakerProfile[];
  segments: DubbedDialogueSegment[];
}

export interface VoiceDubbingConfig {
  enabled: boolean;
  originalLanguage: string;
  detectedLanguage?: string;
  targetLanguage: string;
  voiceProfile: VoiceDubbingProfileId;
  voiceCloning: boolean;
  ownerConsentGranted: boolean;
  ownerConsentAttestation?: string;
  ownerConsentGrantedAt?: string;
  translationStyle: VoiceDubbingTranslationStyle;
  preserveBackgroundMusic: boolean;
  preserveOriginalAudio: boolean;
  originalAudioMixLevel: number;
  autoDuckMusic: boolean;
  providerId?: string;
  resolvedProvider?: string;
  speakers: DubbedSpeakerProfile[];
  segments: DubbedDialogueSegment[];
  draftSegments?: DubbedDialogueSegment[];
  hasPendingDraft?: boolean;
  undoStack: VoiceDubbingSnapshot[];
  redoStack: VoiceDubbingSnapshot[];
  previewAudioRelPath?: string;
  previewMusicBedRelPath?: string;
  cacheHash?: string;
  status: 'idle' | 'processing' | 'ready' | 'cancelled' | 'error';
  progressPct?: number;
  progressStage?: VoiceDubbingStage;
  progressMessage?: string;
  lastGeneratedAt?: string;
  error?: string;
}

export interface VoiceDubbingProgressEvent {
  clipId: string;
  status: VoiceDubbingConfig['status'];
  stage: VoiceDubbingStage;
  progressPct: number;
  message: string;
  provider?: string;
}

export type CaptionTranslationStyle = 'natural' | 'casual' | 'professional';
export type CaptionTranslationStage =
  | 'idle'
  | 'detecting_language'
  | 'translating'
  | 'aligning'
  | 'done'
  | 'cancelled'
  | 'error';

export interface TranslatedCaptionSegment {
  id: string;
  sourceSegmentId: string;
  start: number;
  end: number;
  speaker?: string;
  originalText: string;
  translatedText: string;
  words: TranscriptWord[];
  emojis?: SubtitleEmojiItem[];
  editedManually?: boolean;
}

export interface CaptionTranslationSnapshot {
  id: string;
  label: string;
  createdAt: string;
  enabled?: boolean;
  targetLanguage: string;
  translationStyle: CaptionTranslationStyle;
  segments: TranslatedCaptionSegment[];
}

export interface CaptionTranslationConfig {
  enabled: boolean;
  originalLanguage: string;
  detectedLanguage?: string;
  autoDetectLanguage: boolean;
  targetLanguage: string;
  translationStyle: CaptionTranslationStyle;
  preserveCaptionStyle: boolean;
  sideBySideView: boolean;
  providerId?: string;
  resolvedProvider?: string;
  segments: TranslatedCaptionSegment[];
  draftSegments?: TranslatedCaptionSegment[];
  hasPendingDraft?: boolean;
  originalSegmentsSnapshot: TranscriptSegment[];
  undoStack: CaptionTranslationSnapshot[];
  redoStack: CaptionTranslationSnapshot[];
  status: 'idle' | 'processing' | 'ready' | 'cancelled' | 'error';
  progressPct?: number;
  progressStage?: CaptionTranslationStage;
  progressMessage?: string;
  lastGeneratedAt?: string;
  error?: string;
}

export interface CaptionTranslationProgressEvent {
  clipId: string;
  status: CaptionTranslationConfig['status'];
  stage: CaptionTranslationStage;
  progressPct: number;
  message: string;
  provider?: string;
}

export interface ClipLocalizedVersion {
  language: string;
  updatedAt: string;
  renderedVideoRelPath?: string;
  voiceDubbing?: VoiceDubbingConfig;
  captionTranslation?: CaptionTranslationConfig;
}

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
  dynamicAnimation?: DynamicLayoutAnimationConfig;
}

export type PipOverlayAspectRatio = 'original' | '16:9' | '9:16' | '1:1' | '4:5';
export type PipSwapBoxAspectRatio = PipOverlayAspectRatio | 'free';
export type PipAnimationMode = 'vertical_bounce' | 'swap_focus';
export type PipSwapStyle = 'floating_cards' | 'split_swap' | 'pip_corner' | 'custom';
export type PipSwapInitialFocus = 'main_first' | 'pip_first';

export interface PipSwapBoxConfig {
  x: number;
  y: number;
  width: number;
  height: number;
  aspectRatio?: PipSwapBoxAspectRatio;
  borderRadius?: number;
  zIndex?: number;
}

export interface PipSwapCustomState {
  main: PipSwapBoxConfig;
  pip: PipSwapBoxConfig;
}

export interface PipVisibilityWindow {
  id: string;
  startSec: number;
  endSec: number;
}

export type PipVisibilitySyncMode = 'sync_with_main' | 'from_window_start';

export type PipLayerOrder = 'above_overlays' | 'below_overlays';

export interface PipOverlayConfig {
  enabled: boolean;
  videoRelativePath?: string;
  originalFilename?: string;
  srcWidth?: number;
  srcHeight?: number;
  durationSec?: number;
  hasAudio?: boolean;
  x: number;
  y: number;
  width: number;
  aspectRatio: PipOverlayAspectRatio;
  borderRadius: number;
  borderWidth: number;
  borderColor: string;
  borderImageRelativePath?: string;
  borderImageFilename?: string;
  borderImageTransform?: BorderImageTransform;
  opacity: number;
  loopVideo: boolean;
  muted: boolean;
  volume: number;
  animationEnabled: boolean;
  animationMode?: PipAnimationMode;
  cycleDurationSec: number;
  topY: number;
  bottomY: number;
  swapIntervalSec?: number;
  swapTransitionSec?: number;
  swapStyle?: PipSwapStyle;
  swapInitialFocus?: PipSwapInitialFocus;
  swapBigShare?: number;
  swapEasing?: DynamicLayoutEasing;
  swapStateA?: PipSwapCustomState;
  swapStateB?: PipSwapCustomState;
  swapBorderBySize?: boolean;
  visibilityWindowEnabled?: boolean;
  visibilityWindows?: PipVisibilityWindow[];
  visibilitySyncMode?: PipVisibilitySyncMode;
  layerOrder?: PipLayerOrder;
  flipX?: boolean;
  flipY?: boolean;
  crop?: MediaCropRect | null;
}

export type MediaLibraryKind = 'image' | 'video' | 'audio';

export interface MediaLibraryItem {
  id: string;
  projectId: string;
  kind: MediaLibraryKind;
  originalFilename: string;
  mimeType: string;
  relativePath: string;
  thumbnailRelativePath?: string;
  sizeBytes: number;
  durationSec?: number;
  width?: number;
  height?: number;
  hasAudio?: boolean;
  isPrimaryMedia?: boolean;
  createdAt: string;
}

export type TimelineMediaOverlayMode = 'overlay' | 'fullscreen';
export type TimelineMediaOverlayFit = 'cover' | 'contain';
export type TimelineLayerFramingMode = 'center' | 'manual';
export type MediaCropAspectPreset = 'free' | 'original' | '9:16' | '16:9' | '1:1' | '4:5';

export interface MediaCropRect {
  x: number;
  y: number;
  width: number;
  height: number;
  aspectPreset?: MediaCropAspectPreset;
  fitMode?: TimelineMediaOverlayFit;
}

export interface TimelineMediaOverlayItem {
  id: string;
  libraryItemId?: string;
  kind: 'image' | 'video';
  relativePath: string;
  originalFilename: string;
  startSec: number;
  endSec: number;
  mode: TimelineMediaOverlayMode;
  fitMode: TimelineMediaOverlayFit;
  framingMode?: TimelineLayerFramingMode;
  cropOffsetX?: number;
  cropOffsetY?: number;
  x: number;
  y: number;
  width: number;
  aspectRatio: PipOverlayAspectRatio;
  borderRadius: number;
  opacity: number;
  muted: boolean;
  volume: number;
  loopVideo: boolean;
  crop?: MediaCropRect;
  srcWidth?: number;
  srcHeight?: number;
  durationSec?: number;
  sourceStartSec?: number;
  sourceEndSec?: number;
  hasAudio?: boolean;
  flipX?: boolean;
  flipY?: boolean;
}

export interface TimelineMainSourceConfig {
  libraryItemId?: string;
  kind: 'image' | 'video';
  relativePath: string;
  originalFilename: string;
  fitMode?: TimelineMediaOverlayFit;
  muted?: boolean;
  volume?: number;
  srcWidth?: number;
  srcHeight?: number;
  durationSec?: number;
  hasAudio?: boolean;
}

export interface BorderImageTransform {
  x: number;
  y: number;
  width: number;
  height: number;
  opacity?: number;
}

export interface TimelineMainTransformSegment {
  id: string;
  startSec: number;
  endSec: number;
  scale: number;
  width?: number;
  height?: number;
  x: number;
  y: number;
  fitMode?: TimelineMediaOverlayFit;
  borderRadius?: number;
  crop?: MediaCropRect;
}

export interface TimelineMainTransformConfig {
  scale: number;
  width?: number;
  height?: number;
  x: number;
  y: number;
  fitMode?: TimelineMediaOverlayFit;
  borderRadius?: number;
  borderWidth?: number;
  borderColor?: string;
  flipX?: boolean;
  flipY?: boolean;
  borderImageRelativePath?: string;
  borderImageFilename?: string;
  borderImageTransform?: BorderImageTransform;
  timeSegments?: TimelineMainTransformSegment[];
}

export type TimelineMainBackgroundType = 'none' | 'color' | 'image';

export interface TimelineMainBackgroundConfig {
  type: TimelineMainBackgroundType;
  color?: string;
  imageRelativePath?: string;
  imageLibraryItemId?: string;
  originalFilename?: string;
  fitMode?: TimelineMediaOverlayFit;
  blur?: number;
}

export interface TimelineAudioOverlayItem {
  id: string;
  libraryItemId?: string;
  relativePath: string;
  originalFilename: string;
  startSec: number;
  endSec: number;
  muted?: boolean;
  volume: number;
  durationSec?: number;
}

export interface TimelineSequenceItem {
  id: string;
  libraryItemId?: string;
  kind: 'image' | 'video';
  relativePath: string;
  originalFilename: string;
  durationSec: number;
  sourceDurationSec?: number;
  fitMode: TimelineMediaOverlayFit;
  framingMode?: TimelineLayerFramingMode;
  cropOffsetX?: number;
  cropOffsetY?: number;
  muted: boolean;
  volume: number;
  crop?: MediaCropRect;
  srcWidth?: number;
  srcHeight?: number;
  hasAudio?: boolean;
}

export interface TimelineMediaSequenceConfig {
  before: TimelineSequenceItem[];
  after: TimelineSequenceItem[];
}

export type TimelineAudioMuteZoneMode = 'mute' | 'muffle';

export interface TimelineAudioMuteZone {
  id: string;
  startSec: number;
  endSec: number;
  mode: TimelineAudioMuteZoneMode;
  fadeSec: number;
  muffleCutoffHz?: number;
  attenuateVolume?: number;
  label?: string;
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
  letterSpacing?: number;
  outlineWidth?: number;
  shadowDepth?: number;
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
  emojis?: SubtitleEmojiItem[];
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
  aiLayouts?: AiAvailableLayoutId[];
  selectedAiLayout?: AiAvailableLayoutId;
  fitCropRatio?: FitLayoutCropRatio;
  splitScreen?: SplitScreenConfig;
  smartLayout?: SmartLayoutConfig;
  smartCropMode?: SmartCropMode;
  gaming?: GamingClipMetadata;
  longVideo?: LongVideoClipMetadata;
  talkingEdit?: TalkingEditClipMetadata;
  titleGenerator?: ClipTitleGeneratorState;
  autoHook?: AutoHookConfig;
  motionGraphics?: MotionGraphicsConfig;
  speechCleanup?: SpeechCleanupConfig;
  aiEmojiConfig?: AiEmojiConfig;
  enhanceAudio?: EnhanceAudioConfig;
  autoSfx?: AutoSfxConfig;
  autoZoom?: AutoZoomConfig;
  autoTransitions?: AutoTransitionConfig;
  autoColor?: AutoColorConfig;
  voiceDubbing?: VoiceDubbingConfig;
  captionTranslation?: CaptionTranslationConfig;
  localizedVersions?: Record<string, ClipLocalizedVersion>;
  activeLocalizedLanguage?: string;
  pipOverlay?: PipOverlayConfig;
  manualCrop?: MediaCropRect | null;
  mainSource?: TimelineMainSourceConfig | null;
  mainTransform?: TimelineMainTransformConfig | null;
  mainBackground?: TimelineMainBackgroundConfig | null;
  mediaOverlays?: TimelineMediaOverlayItem[];
  audioOverlays?: TimelineAudioOverlayItem[];
  audioMuteZones?: TimelineAudioMuteZone[];
  mediaSequence?: TimelineMediaSequenceConfig;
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
  etaSeconds?: number | null;
  estimatedTotalSeconds?: number;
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
  favoriteHookHeadlines?: string[];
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
    name: 'Highlight',
    description: 'Contraste amarelo marcante para ênfase imediata',
    style: {
      enabled: true,
      presetId: 'classic-yellow',
      fontFamily: 'DejaVu Sans',
      fontSize: 48,
      primaryColor: '#FDE047',
      highlightColor: '#FFFFFF',
      outlineColor: '#000000',
      backgroundBox: false,
      backgroundColor: '#000000',
      position: 'bottom',
      wordHighlight: true,
      uppercase: false,
      animation: 'pop',
      letterSpacing: 0,
      outlineWidth: 4,
      shadowDepth: 2,
    },
  },
  {
    id: 'karaoke-pro',
    name: 'Karaoke',
    description: 'Palavra ativa iluminada em ciano com leitura rápida',
    style: {
      enabled: true,
      presetId: 'karaoke-pro',
      fontFamily: 'DejaVu Sans',
      fontSize: 52,
      primaryColor: '#FFFFFF',
      highlightColor: '#38BDF8',
      outlineColor: '#09090B',
      backgroundBox: false,
      backgroundColor: '#09090B',
      position: 'bottom',
      wordHighlight: true,
      uppercase: true,
      animation: 'pop',
      letterSpacing: 0.5,
      outlineWidth: 5,
      shadowDepth: 2,
    },
  },
  {
    id: 'podcast-studio',
    name: 'Podcast',
    description: 'Bloco nítido para conversas e entrevistas longas',
    style: {
      enabled: true,
      presetId: 'podcast-studio',
      fontFamily: 'DejaVu Sans',
      fontSize: 48,
      primaryColor: '#F4F4F5',
      highlightColor: '#FBBF24',
      outlineColor: '#09090B',
      backgroundBox: true,
      backgroundColor: '#111114',
      position: 'bottom',
      wordHighlight: true,
      uppercase: false,
      animation: 'fade',
      letterSpacing: 0,
      outlineWidth: 6,
      shadowDepth: 0,
    },
  },
  {
    id: 'cinematic-soft',
    name: 'Cinematic',
    description: 'Tipografia elegante com sombra suave para documentário e narrativa',
    style: {
      enabled: true,
      presetId: 'cinematic-soft',
      fontFamily: 'DejaVu Serif',
      fontSize: 42,
      primaryColor: '#FAFAFA',
      highlightColor: '#E4E4E7',
      outlineColor: '#000000',
      backgroundBox: false,
      backgroundColor: '#000000',
      position: 'bottom',
      wordHighlight: false,
      uppercase: false,
      animation: 'fade',
      letterSpacing: 1.5,
      outlineWidth: 2,
      shadowDepth: 3,
    },
  },
];

