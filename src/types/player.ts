export type MediaKind = 'video' | 'audio';

export interface MediaItem {
  id: string;
  name: string;
  url: string;
  file?: File;
  format: string;
  mediaType: MediaKind;
  sizeBytes: number;
  duration: number;
  width?: number;
  height?: number;
  addedAt: number;
}

export type SubtitleSource = 'auto-whisper' | 'auto-vad' | 'imported' | 'manual';

export type SubtitleLanguage = 'auto' | 'vi' | 'en' | 'zh' | 'ko' | 'ja';

export type TranslationTarget = 'vi' | 'en';

export type TranslationEngine = 'envit5' | 'nllb-200' | 'opus-mt';

export const STANDARD_WHISPER_MODEL_ID = 'onnx-community/whisper-small';
export const STANDARD_TRANSLATOR_MODEL_ID = 'huuquyet/envit5-translation';

export type VideoSizeMode = 'original' | 'contain' | 'stretch';

export interface ABLoopState {
  pointA: number | null;
  pointB: number | null;
  enabled: boolean;
}

export interface SubtitleCue {
  id: string;
  startTime: number;
  endTime: number;
  text: string;
  originalText?: string;
  source: SubtitleSource;
}

export interface SubtitleStyle {
  fontSize: number; // px, 16..38
  bottomOffset: number; // %, 4..24
  bgOpacity: number; // 0..0.9
  textColor: '#ffffff' | '#fde047' | '#93c5fd';
  fontWeight: 'medium' | 'semibold' | 'bold';
}

export type AspectMask = 'none' | '2.39:1' | '1.85:1' | '4:3';

export interface ColorGradingSettings {
  presetId: string;
  exposure: number; // -50 .. 50
  contrast: number; // -50 .. 50
  saturation: number; // -100 .. 100
  temperature: number; // -50 .. 50 (cool to warm)
  tint: number; // -50 .. 50 (green to magenta)
  fade: number; // 0 .. 40 (lifted blacks)
  shadowsHue: number; // 0 .. 360
  shadowsSat: number; // 0 .. 50
  highlightsHue: number; // 0 .. 360
  highlightsSat: number; // 0 .. 50
  vignette: number; // 0 .. 85
  grain: number; // 0 .. 50
  sharpness: number; // 0 .. 100
  aspectMask: AspectMask;
}

export interface ColorPreset {
  id: string;
  name: string;
  subtitle: string;
  swatch: [string, string, string];
  settings: Omit<ColorGradingSettings, 'presetId'>;
}

export type DarkSurfaceId =
  | 'mica-obsidian'
  | 'midnight-slate'
  | 'oled-black'
  | 'warm-charcoal'
  | 'daylight-studio';

export type AccentId = 'amber' | 'cobalt' | 'crimson' | 'emerald' | 'silver';

export type RadiusMode = 'sharp' | 'win11' | 'soft';

export interface ThemeConfig {
  surfaceId: DarkSurfaceId;
  accentId: AccentId;
  micaGlass: boolean;
  radiusMode: RadiusMode;
  compactDensity: boolean;
}

export type WhisperEngineState =
  | 'unloaded'
  | 'downloading'
  | 'ready'
  | 'transcribing'
  | 'error';

export type RightPanelTab = 'subtitles' | 'color' | 'playlist' | 'theme';
