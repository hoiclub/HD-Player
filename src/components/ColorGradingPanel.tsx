import React, {useEffect, useRef, useState} from 'react';
import {BookmarkPlus, RotateCcw, Sparkles, Trash2} from 'lucide-react';
import {
  CINEMA_COLOR_PRESETS,
  DEFAULT_COLOR_GRADING,
} from '../data/colorPresets';
import type {
  AspectMask,
  ColorGradingSettings,
  ColorPreset,
} from '../types/player';

interface ColorGradingPanelProps {
  grading: ColorGradingSettings;
  onChange: (next: ColorGradingSettings) => void;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  isPlaying: boolean;
  hasVideo: boolean;
}

const CUSTOM_PRESETS_KEY = 'hdplayer_custom_luts_v1';

export const ColorGradingPanel: React.FC<ColorGradingPanelProps> = ({
  grading,
  onChange,
  videoRef,
  isPlaying,
  hasVideo,
}) => {
  const histCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [customPresets, setCustomPresets] = useState<ColorPreset[]>(() => {
    try {
      const raw = localStorage.getItem(CUSTOM_PRESETS_KEY);
      return raw ? (JSON.parse(raw) as ColorPreset[]) : [];
    } catch {
      return [];
    }
  });
  const [newPresetName, setNewPresetName] = useState('');

  useEffect(() => {
    try {
      localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(customPresets));
    } catch {
      // Ignore storage quota issues
    }
  }, [customPresets]);

  // Real-time RGB Histogram sampler from current video frame
  useEffect(() => {
    const histCanvas = histCanvasRef.current;
    if (!histCanvas) return;
    const hCtx = histCanvas.getContext('2d');
    if (!hCtx) return;

    if (!sampleCanvasRef.current) {
      sampleCanvasRef.current = document.createElement('canvas');
      sampleCanvasRef.current.width = 96;
      sampleCanvasRef.current.height = 54;
    }
    const sCanvas = sampleCanvasRef.current;
    const sCtx = sCanvas.getContext('2d', {willReadFrequently: true});
    if (!sCtx) return;

    const renderHistogram = () => {
      const w = histCanvas.width;
      const h = histCanvas.height;
      hCtx.clearRect(0, 0, w, h);

      const video = videoRef.current;
      if (!video || !hasVideo || video.videoWidth === 0 || video.readyState < 2) {
        hCtx.strokeStyle = 'rgba(148,163,184,0.2)';
        hCtx.beginPath();
        hCtx.moveTo(0, h - 2);
        hCtx.lineTo(w, h - 2);
        hCtx.stroke();
        return;
      }

      try {
        sCtx.drawImage(video, 0, 0, sCanvas.width, sCanvas.height);
        const pixels = sCtx.getImageData(0, 0, sCanvas.width, sCanvas.height).data;
        const bins = 48;
        const rHist = new Uint32Array(bins);
        const gHist = new Uint32Array(bins);
        const bHist = new Uint32Array(bins);

        const gain = Math.pow(2, grading.exposure / 50);
        const contrast = 1 + grading.contrast / 100;

        for (let i = 0; i < pixels.length; i += 4) {
          const adj = (val: number) => {
            const c = ((val / 255 - 0.5) * contrast + 0.5) * gain;
            return Math.min(255, Math.max(0, Math.round(c * 255)));
          };
          const r = Math.floor((adj(pixels[i]) / 256) * bins);
          const g = Math.floor((adj(pixels[i + 1]) / 256) * bins);
          const b = Math.floor((adj(pixels[i + 2]) / 256) * bins);
          rHist[r]++;
          gHist[g]++;
          bHist[b]++;
        }

        let maxVal = 1;
        for (let i = 0; i < bins; i++) {
          maxVal = Math.max(maxVal, rHist[i], gHist[i], bHist[i]);
        }

        const drawChannel = (arr: Uint32Array, color: string) => {
          hCtx.fillStyle = color;
          hCtx.beginPath();
          hCtx.moveTo(0, h);
          for (let i = 0; i < bins; i++) {
            const x = (i / (bins - 1)) * w;
            const y = h - (arr[i] / maxVal) * (h - 4);
            hCtx.lineTo(x, y);
          }
          hCtx.lineTo(w, h);
          hCtx.closePath();
          hCtx.fill();
        };

        hCtx.globalCompositeOperation = 'screen';
        drawChannel(rHist, 'rgba(239, 68, 68, 0.45)');
        drawChannel(gHist, 'rgba(34, 197, 94, 0.45)');
        drawChannel(bHist, 'rgba(59, 130, 246, 0.45)');
        hCtx.globalCompositeOperation = 'source-over';
      } catch {
        // Ignore cross-origin or unready frames
      }
    };

    renderHistogram();
    const interval = window.setInterval(renderHistogram, isPlaying ? 160 : 450);
    return () => window.clearInterval(interval);
  }, [videoRef, hasVideo, isPlaying, grading]);

  const applyPreset = (preset: ColorPreset) => {
    onChange({
      presetId: preset.id,
      ...preset.settings,
    });
  };

  const updateField = <K extends keyof ColorGradingSettings>(
    key: K,
    value: ColorGradingSettings[K]
  ) => {
    onChange({
      ...grading,
      presetId: 'custom',
      [key]: value,
    });
  };

  const handleSaveCustomPreset = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newPresetName.trim();
    if (!trimmed) return;
    const id = `custom-${Date.now()}`;
    const {presetId: _, ...rest} = grading;
    const preset: ColorPreset = {
      id,
      name: trimmed,
      subtitle: 'Bộ lọc tự tạo offline',
      swatch: ['#334155', '#e59a3c', '#94a3b8'],
      settings: rest,
    };
    setCustomPresets((prev) => [preset, ...prev]);
    onChange({...grading, presetId: id});
    setNewPresetName('');
  };

  const allPresets = [...customPresets, ...CINEMA_COLOR_PRESETS];

  return (
    <div className="flex h-full flex-col divide-y divide-[var(--hd-border)] overflow-y-auto">
      {/* Header + RGB Histogram + Split Toggle */}
      <div className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-semibold text-[var(--hd-text-primary)]">
              Bộ lọc màu điện ảnh GPU
            </h3>
            <p className="text-xs text-[var(--hd-text-muted)]">
              Xử lý trực tiếp 60fps không cần kết nối mạng
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                updateField('sharpness', (grading.sharpness ?? 0) > 0 ? 0 : 45)
              }
              disabled={!hasVideo}
              title="Bật/tắt làm nét hình ảnh GPU"
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition cursor-pointer disabled:opacity-40 ${
                (grading.sharpness ?? 0) > 0
                  ? 'bg-[var(--hd-accent-soft)] text-[var(--hd-accent)]'
                  : 'bg-[var(--hd-bg-elevated)] text-[var(--hd-text-secondary)] hover:text-[var(--hd-text-primary)]'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              Làm nét{(grading.sharpness ?? 0) > 0 ? ` ${grading.sharpness}%` : ''}
            </button>
            <button
              type="button"
              onClick={() => onChange(DEFAULT_COLOR_GRADING)}
              title="Khôi phục màu gốc"
              className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--hd-bg-elevated)] text-[var(--hd-text-secondary)] hover:text-[var(--hd-text-primary)] transition cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Live RGB Histogram */}
        <div className="rounded-lg border border-[var(--hd-border)] bg-black/50 p-2">
          <div className="flex items-center justify-between text-[10px] font-mono-tabular text-[var(--hd-text-muted)] mb-1">
            <span>Biểu đồ quang phổ RGB</span>
            <span>Rec.709</span>
          </div>
          <canvas
            ref={histCanvasRef}
            width={280}
            height={52}
            className="w-full h-[52px] block"
          />
        </div>
      </div>

      {/* Presets Grid */}
      <div className="p-4 space-y-2.5">
        <div className="text-xs font-medium text-[var(--hd-text-secondary)]">
          Bảng màu phim mẫu (LUT Presets)
        </div>
        <div className="grid grid-cols-2 gap-2">
          {allPresets.map((preset) => {
            const active = grading.presetId === preset.id;
            const isCustom = preset.id.startsWith('custom-');
            return (
              <div
                key={preset.id}
                onClick={() => applyPreset(preset)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') applyPreset(preset);
                }}
                className={`group relative flex flex-col justify-between rounded-lg border p-2.5 text-left transition cursor-pointer ${
                  active
                    ? 'border-[var(--hd-accent)] bg-[var(--hd-accent-soft)]'
                    : 'border-[var(--hd-border)] bg-[var(--hd-bg-elevated)]/60 hover:border-[var(--hd-border-strong)]'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-[var(--hd-text-primary)] truncate">
                    {preset.name}
                  </span>
                  {isCustom && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setCustomPresets((prev) =>
                          prev.filter((p) => p.id !== preset.id)
                        );
                      }}
                      className="text-[var(--hd-text-muted)] hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
                <div className="mt-2 flex items-center gap-1">
                  {preset.swatch.map((hex, i) => (
                    <span
                      key={i}
                      style={{backgroundColor: hex}}
                      className="h-2 flex-1 rounded-sm"
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Fine-Tuning Sliders */}
      <div className="p-4 space-y-4">
        <div className="text-xs font-medium text-[var(--hd-text-secondary)]">
          Tinh chỉnh thông số màu
        </div>

        <SliderRow
          label="Phơi sáng (Exposure)"
          value={grading.exposure}
          min={-50}
          max={50}
          onChange={(v) => updateField('exposure', v)}
        />
        <SliderRow
          label="Tương phản (Contrast)"
          value={grading.contrast}
          min={-50}
          max={50}
          onChange={(v) => updateField('contrast', v)}
        />
        <SliderRow
          label="Độ bão hòa (Saturation)"
          value={grading.saturation}
          min={-100}
          max={100}
          onChange={(v) => updateField('saturation', v)}
        />
        <SliderRow
          label="Nhiệt độ màu (Warm/Cool)"
          value={grading.temperature}
          min={-50}
          max={50}
          onChange={(v) => updateField('temperature', v)}
        />
        <SliderRow
          label="Sắc thái (Tint)"
          value={grading.tint}
          min={-50}
          max={50}
          onChange={(v) => updateField('tint', v)}
        />
        <SliderRow
          label="Mờ phim nhựa (Film Fade)"
          value={grading.fade}
          min={0}
          max={40}
          onChange={(v) => updateField('fade', v)}
        />

        <div className="pt-2 border-t border-[var(--hd-border)] space-y-3">
          <div className="text-xs font-medium text-[var(--hd-text-secondary)]">
            Ám màu vùng tối / sáng &amp; Quang học
          </div>
          <SliderRow
            label="Ám màu vùng tối (Shadows)"
            value={grading.shadowsSat}
            min={0}
            max={50}
            onChange={(v) => updateField('shadowsSat', v)}
          />
          <SliderRow
            label="Ám màu vùng sáng (Highlights)"
            value={grading.highlightsSat}
            min={0}
            max={50}
            onChange={(v) => updateField('highlightsSat', v)}
          />
          <SliderRow
            label="Làm nét hình ảnh (Sharpness)"
            value={grading.sharpness ?? 0}
            min={0}
            max={100}
            onChange={(v) => updateField('sharpness', v)}
          />
          <SliderRow
            label="Tối viền ống kính (Vignette)"
            value={grading.vignette}
            min={0}
            max={85}
            onChange={(v) => updateField('vignette', v)}
          />
          <SliderRow
            label="Nhiễu hạt 35mm (Film Grain)"
            value={grading.grain}
            min={0}
            max={50}
            onChange={(v) => updateField('grain', v)}
          />
        </div>

        {/* Cinema Aspect Mask */}
        <div className="pt-2 border-t border-[var(--hd-border)] space-y-2">
          <div className="text-xs font-medium text-[var(--hd-text-secondary)]">
            Khung hình rạp chiếu (Letterbox)
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {(['none', '2.39:1', '1.85:1', '4:3'] as AspectMask[]).map((mask) => (
              <button
                key={mask}
                type="button"
                onClick={() => updateField('aspectMask', mask)}
                className={`rounded-lg border py-1.5 text-[11px] font-mono-tabular transition cursor-pointer ${
                  grading.aspectMask === mask
                    ? 'border-[var(--hd-accent)] bg-[var(--hd-accent-soft)] text-[var(--hd-accent)]'
                    : 'border-[var(--hd-border)] bg-[var(--hd-bg-elevated)] text-[var(--hd-text-secondary)]'
                }`}
              >
                {mask === 'none' ? 'Gốc' : mask}
              </button>
            ))}
          </div>
        </div>

        {/* Save Custom Preset */}
        <form
          onSubmit={handleSaveCustomPreset}
          className="pt-2 border-t border-[var(--hd-border)] flex gap-2"
        >
          <input
            type="text"
            value={newPresetName}
            onChange={(e) => setNewPresetName(e.target.value)}
            placeholder="Tên bộ lọc tự lưu..."
            className="flex-1 rounded-lg border border-[var(--hd-border)] bg-[var(--hd-bg-elevated)] px-2.5 py-1.5 text-xs text-[var(--hd-text-primary)] placeholder:text-[var(--hd-text-muted)] outline-none focus:border-[var(--hd-accent)]"
          />
          <button
            type="submit"
            disabled={!newPresetName.trim()}
            className="inline-flex items-center gap-1 rounded-lg bg-[var(--hd-bg-elevated)] border border-[var(--hd-border)] px-3 py-1.5 text-xs font-medium text-[var(--hd-text-primary)] hover:bg-white/10 disabled:opacity-40 cursor-pointer"
          >
            <BookmarkPlus className="h-3.5 w-3.5" />
            Lưu
          </button>
        </form>
      </div>
    </div>
  );
};

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}

const SliderRow: React.FC<SliderRowProps> = ({label, value, min, max, onChange}) => (
  <div>
    <div className="flex items-center justify-between text-[11px] mb-1">
      <span className="text-[var(--hd-text-secondary)]">{label}</span>
      <span className="font-mono-tabular text-[var(--hd-text-primary)]">
        {value > 0 && min < 0 ? `+${value}` : value}
      </span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      value={value}
      onChange={(e) => onChange(parseInt(e.target.value, 10))}
      className="hd-slider w-full"
    />
  </div>
);
