import type {AccentId, DarkSurfaceId, RadiusMode, ThemeConfig} from '../types/player';

export interface SurfacePreset {
  id: DarkSurfaceId;
  name: string;
  description: string;
  isDark: boolean;
  canvas: string;
  surface: string;
  elevated: string;
  mica: string;
  border: string;
  borderStrong: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
}

export const SURFACE_PRESETS: SurfacePreset[] = [
  {
    id: 'mica-obsidian',
    name: 'Mica Obsidian',
    description: 'Nền tối Windows 11 Mica mặc định',
    isDark: true,
    canvas: '#0b0d11',
    surface: '#12161f',
    elevated: '#181d28',
    mica: 'rgba(18, 22, 31, 0.78)',
    border: 'rgba(255, 255, 255, 0.08)',
    borderStrong: 'rgba(255, 255, 255, 0.16)',
    textPrimary: '#f1f5f9',
    textSecondary: '#94a3b8',
    textMuted: '#64748b',
  },
  {
    id: 'midnight-slate',
    name: 'Midnight Slate',
    description: 'Xanh thẫm phòng dựng hậu kỳ',
    isDark: true,
    canvas: '#090f1a',
    surface: '#0f172a',
    elevated: '#172238',
    mica: 'rgba(15, 23, 42, 0.80)',
    border: 'rgba(148, 163, 184, 0.12)',
    borderStrong: 'rgba(148, 163, 184, 0.22)',
    textPrimary: '#f8fafc',
    textSecondary: '#94a3b8',
    textMuted: '#64748b',
  },
  {
    id: 'oled-black',
    name: 'OLED Pure Black',
    description: 'Đen tuyền tiết kiệm điểm ảnh OLED',
    isDark: true,
    canvas: '#000000',
    surface: '#0a0a0c',
    elevated: '#141418',
    mica: 'rgba(10, 10, 12, 0.86)',
    border: 'rgba(255, 255, 255, 0.09)',
    borderStrong: 'rgba(255, 255, 255, 0.18)',
    textPrimary: '#fafafa',
    textSecondary: '#a1a1aa',
    textMuted: '#71717a',
  },
  {
    id: 'warm-charcoal',
    name: 'Warm Charcoal',
    description: 'Than ấm dịu mắt khi xem phim đêm',
    isDark: true,
    canvas: '#12100e',
    surface: '#1a1714',
    elevated: '#24201c',
    mica: 'rgba(26, 23, 20, 0.82)',
    border: 'rgba(245, 235, 220, 0.08)',
    borderStrong: 'rgba(245, 235, 220, 0.16)',
    textPrimary: '#f5f2ed',
    textSecondary: '#b0a69b',
    textMuted: '#7a7167',
  },
  {
    id: 'daylight-studio',
    name: 'Daylight Studio',
    description: 'Chế độ sáng tương phản cao ban ngày',
    isDark: false,
    canvas: '#f4f5f7',
    surface: '#ffffff',
    elevated: '#eceff3',
    mica: 'rgba(255, 255, 255, 0.84)',
    border: 'rgba(15, 23, 42, 0.09)',
    borderStrong: 'rgba(15, 23, 42, 0.18)',
    textPrimary: '#0f172a',
    textSecondary: '#475569',
    textMuted: '#64748b',
  },
];

export interface AccentPreset {
  id: AccentId;
  name: string;
  hex: string;
  hover: string;
  soft: string;
  contrast: string;
}

export const ACCENT_PRESETS: AccentPreset[] = [
  {
    id: 'amber',
    name: 'Hổ phách 35mm',
    hex: '#e59a3c',
    hover: '#f0ab52',
    soft: 'rgba(229, 154, 60, 0.16)',
    contrast: '#0b0d11',
  },
  {
    id: 'cobalt',
    name: 'Windows Cobalt',
    hex: '#3b82f6',
    hover: '#60a5fa',
    soft: 'rgba(59, 130, 246, 0.16)',
    contrast: '#ffffff',
  },
  {
    id: 'crimson',
    name: 'Crimson Reel',
    hex: '#e11d48',
    hover: '#f43f5e',
    soft: 'rgba(225, 29, 72, 0.16)',
    contrast: '#ffffff',
  },
  {
    id: 'emerald',
    name: 'Emerald Studio',
    hex: '#10b981',
    hover: '#34d399',
    soft: 'rgba(16, 185, 129, 0.16)',
    contrast: '#052e16',
  },
  {
    id: 'silver',
    name: 'Bạc tối giản',
    hex: '#a1a1aa',
    hover: '#d4d4d8',
    soft: 'rgba(161, 161, 170, 0.16)',
    contrast: '#09090b',
  },
];

export const DEFAULT_THEME_CONFIG: ThemeConfig = {
  surfaceId: 'mica-obsidian',
  accentId: 'amber',
  micaGlass: true,
  radiusMode: 'win11',
  compactDensity: false,
};

const RADIUS_MAP: Record<RadiusMode, string> = {
  sharp: '4px',
  win11: '10px',
  soft: '16px',
};

export function applyThemeToDocument(config: ThemeConfig): void {
  const surface =
    SURFACE_PRESETS.find((s) => s.id === config.surfaceId) ?? SURFACE_PRESETS[0];
  const accent =
    ACCENT_PRESETS.find((a) => a.id === config.accentId) ?? ACCENT_PRESETS[0];

  const root = document.documentElement;
  if (surface.isDark) {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }

  root.style.setProperty('--hd-bg-canvas', surface.canvas);
  root.style.setProperty('--hd-bg-surface', surface.surface);
  root.style.setProperty('--hd-bg-elevated', surface.elevated);
  root.style.setProperty(
    '--hd-bg-mica',
    config.micaGlass ? surface.mica : surface.surface
  );
  root.style.setProperty('--hd-border', surface.border);
  root.style.setProperty('--hd-border-strong', surface.borderStrong);
  root.style.setProperty('--hd-text-primary', surface.textPrimary);
  root.style.setProperty('--hd-text-secondary', surface.textSecondary);
  root.style.setProperty('--hd-text-muted', surface.textMuted);

  root.style.setProperty('--hd-accent', accent.hex);
  root.style.setProperty('--hd-accent-hover', accent.hover);
  root.style.setProperty('--hd-accent-soft', accent.soft);
  root.style.setProperty('--hd-accent-contrast', accent.contrast);
  root.style.setProperty('--hd-radius', RADIUS_MAP[config.radiusMode]);

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', surface.canvas);
  }
}
