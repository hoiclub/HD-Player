import type {ColorGradingSettings, ColorPreset} from '../types/player';

export const DEFAULT_COLOR_GRADING: ColorGradingSettings = {
  presetId: 'original',
  exposure: 0,
  contrast: 0,
  saturation: 0,
  temperature: 0,
  tint: 0,
  fade: 0,
  shadowsHue: 200,
  shadowsSat: 0,
  highlightsHue: 35,
  highlightsSat: 0,
  vignette: 0,
  grain: 0,
  sharpness: 0,
  aspectMask: 'none',
};

export const CINEMA_COLOR_PRESETS: ColorPreset[] = [
  {
    id: 'original',
    name: 'Nguyên bản',
    subtitle: 'Màu gốc không can thiệp',
    swatch: ['#334155', '#64748b', '#cbd5e1'],
    settings: {
      exposure: 0,
      contrast: 0,
      saturation: 0,
      temperature: 0,
      tint: 0,
      fade: 0,
      shadowsHue: 200,
      shadowsSat: 0,
      highlightsHue: 35,
      highlightsSat: 0,
      vignette: 0,
      grain: 0,
      sharpness: 0,
      aspectMask: 'none',
    },
  },
  {
    id: 'teal-orange',
    name: 'Teal & Orange',
    subtitle: 'Blockbuster tương phản nóng lạnh',
    swatch: ['#0d5c63', '#e58e3c', '#182b3a'],
    settings: {
      exposure: 2,
      contrast: 16,
      saturation: 14,
      temperature: 8,
      tint: -4,
      fade: 4,
      shadowsHue: 192,
      shadowsSat: 26,
      highlightsHue: 32,
      highlightsSat: 24,
      vignette: 28,
      grain: 8,
      sharpness: 0,
      aspectMask: '2.39:1',
    },
  },
  {
    id: 'kodak-2383',
    name: 'Kodak 2383',
    subtitle: 'Nhựa phim 35mm mật độ sâu',
    swatch: ['#2d1e16', '#c88b48', '#526863'],
    settings: {
      exposure: 4,
      contrast: 22,
      saturation: 6,
      temperature: 12,
      tint: 2,
      fade: 10,
      shadowsHue: 175,
      shadowsSat: 14,
      highlightsHue: 40,
      highlightsSat: 22,
      vignette: 34,
      grain: 18,
      sharpness: 0,
      aspectMask: '1.85:1',
    },
  },
  {
    id: 'noir-35mm',
    name: 'Noir Monochrome',
    subtitle: 'Đen trắng bạc độ tương phản cao',
    swatch: ['#09090b', '#52525b', '#e4e4e7'],
    settings: {
      exposure: -2,
      contrast: 34,
      saturation: -100,
      temperature: 0,
      tint: 0,
      fade: 8,
      shadowsHue: 220,
      shadowsSat: 0,
      highlightsHue: 40,
      highlightsSat: 0,
      vignette: 45,
      grain: 26,
      sharpness: 0,
      aspectMask: '1.85:1',
    },
  },
  {
    id: 'fujifilm-eterna',
    name: 'Fujifilm Eterna',
    subtitle: 'Mềm mại tự nhiên, giữ chi tiết sáng',
    swatch: ['#1e352f', '#84a98c', '#d8cab8'],
    settings: {
      exposure: 4,
      contrast: -6,
      saturation: -14,
      temperature: -4,
      tint: -8,
      fade: 14,
      shadowsHue: 155,
      shadowsSat: 16,
      highlightsHue: 44,
      highlightsSat: 12,
      vignette: 16,
      grain: 10,
      sharpness: 0,
      aspectMask: 'none',
    },
  },
  {
    id: 'golden-vintage',
    name: 'Golden Hour 70s',
    subtitle: 'Nắng chiều hoài niệm Portra',
    swatch: ['#5b3719', '#dfa458', '#f2d0a4'],
    settings: {
      exposure: 6,
      contrast: 8,
      saturation: 10,
      temperature: 26,
      tint: 6,
      fade: 16,
      shadowsHue: 35,
      shadowsSat: 18,
      highlightsHue: 45,
      highlightsSat: 28,
      vignette: 24,
      grain: 20,
      sharpness: 0,
      aspectMask: 'none',
    },
  },
  {
    id: 'nordic-thriller',
    name: 'Nordic Thriller',
    subtitle: 'Lạnh sắc nét, giảm bão hòa màu ấm',
    swatch: ['#122230', '#3e5c76', '#8fa3b0'],
    settings: {
      exposure: -4,
      contrast: 20,
      saturation: -32,
      temperature: -24,
      tint: -6,
      fade: 6,
      shadowsHue: 210,
      shadowsSat: 28,
      highlightsHue: 195,
      highlightsSat: 10,
      vignette: 36,
      grain: 12,
      sharpness: 15,
      aspectMask: '2.39:1',
    },
  },
  {
    id: 'blade-neon',
    name: 'Neon Midnight',
    subtitle: 'Bóng tối lam thẫm, điểm sáng hổ phách',
    swatch: ['#0b2447', '#a8336a', '#f59e0b'],
    settings: {
      exposure: -2,
      contrast: 24,
      saturation: 22,
      temperature: -10,
      tint: 16,
      fade: 5,
      shadowsHue: 205,
      shadowsSat: 34,
      highlightsHue: 330,
      highlightsSat: 22,
      vignette: 42,
      grain: 14,
      sharpness: 0,
      aspectMask: '2.39:1',
    },
  },
];

function hslToRgbUnit(h: number): [number, number, number] {
  const hue = ((h % 360) + 360) % 360;
  const c = 1;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  if (hue < 60) return [c, x, 0];
  if (hue < 120) return [x, c, 0];
  if (hue < 180) return [0, c, x];
  if (hue < 240) return [0, x, c];
  if (hue < 300) return [x, 0, c];
  return [c, 0, x];
}

/**
 * Generates a 4x5 SVG feColorMatrix string (20 floats) that executes directly
 * on the GPU compositor for 60fps 4K video color grading.
 */
export function computeSvgColorMatrix(g: ColorGradingSettings): string {
  const exposureGain = Math.pow(2, g.exposure / 50);
  const contrastFactor = 1 + g.contrast / 100;
  const contrastOffset = 0.5 * (1 - contrastFactor);
  const sat = Math.max(0, 1 + g.saturation / 100);

  // Rec.709 luminance weights
  const lr = 0.2126;
  const lg = 0.7152;
  const lb = 0.0722;

  const invSat = 1 - sat;
  let rR = invSat * lr + sat;
  let rG = invSat * lg;
  let rB = invSat * lb;

  let gR = invSat * lr;
  let gG = invSat * lg + sat;
  let gB = invSat * lb;

  let bR = invSat * lr;
  let bG = invSat * lg;
  let bB = invSat * lb + sat;

  // Temperature (warm = +R, -B; cool = -R, +B) and Tint (+G vs +R/+B)
  const temp = g.temperature / 150;
  const tint = g.tint / 180;

  const gainR = exposureGain * contrastFactor * (1 + temp + tint * 0.4);
  const gainG = exposureGain * contrastFactor * (1 - tint * 0.7);
  const gainB = exposureGain * contrastFactor * (1 - temp + tint * 0.4);

  rR *= gainR;
  rG *= gainR;
  rB *= gainR;
  gR *= gainG;
  gG *= gainG;
  gB *= gainG;
  bR *= gainB;
  bG *= gainB;
  bB *= gainB;

  // Fade lifts black point
  const fadeLift = (g.fade / 100) * 0.24;

  // Split toning shadows / highlights offset approximation
  const [shR, shG, shB] = hslToRgbUnit(g.shadowsHue);
  const [hiR, hiG, hiB] = hslToRgbUnit(g.highlightsHue);
  const shAmt = (g.shadowsSat / 100) * 0.14;
  const hiAmt = (g.highlightsSat / 100) * 0.12;

  const offR = contrastOffset + fadeLift + shR * shAmt - (1 - hiR) * hiAmt * 0.35 + hiR * hiAmt * 0.35;
  const offG = contrastOffset + fadeLift + shG * shAmt - (1 - hiG) * hiAmt * 0.35 + hiG * hiAmt * 0.35;
  const offB = contrastOffset + fadeLift + shB * shAmt - (1 - hiB) * hiAmt * 0.35 + hiB * hiAmt * 0.35;

  const matrix = [
    rR, rG, rB, 0, offR,
    gR, gG, gB, 0, offG,
    bR, bG, bB, 0, offB,
    0,  0,  0,  1, 0,
  ];

  return matrix.map((v) => Number(v.toFixed(4))).join(' ');
}

/**
 * Generates a 3x3 SVG feConvolveMatrix kernel for real-time GPU image sharpening
 * while preserving overall luminance (kernel sum = 1.0).
 */
export function computeSvgSharpenKernel(sharpness: number): string {
  const clamped = Math.max(0, Math.min(100, sharpness || 0));
  const k = (clamped / 100) * 1.25;
  const center = 1 + 4 * k;
  const side = -k;
  const kernel = [0, side, 0, side, center, side, 0, side, 0];
  return kernel.map((v) => Number(v.toFixed(4))).join(' ');
}

