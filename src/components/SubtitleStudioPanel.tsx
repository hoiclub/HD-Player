import React, {useRef, useState} from 'react';
import {
  AudioLines,
  Captions,
  Clock,
  Download,
  FileUp,
  Languages,
  Loader2,
  Mic,
  Plus,
  RotateCcw,
  Square,
  Trash2,
} from 'lucide-react';
import type {
  MediaItem,
  SubtitleCue,
  SubtitleLanguage,
  SubtitleStyle,
  TranslationTarget,
  WhisperEngineState,
} from '../types/player';
import {formatTimecodeSRT} from '../utils/subtitleUtils';

interface SubtitleStudioPanelProps {
  media: MediaItem | null;
  cues: SubtitleCue[];
  currentTime: number;
  subtitlesEnabled: boolean;
  onToggleSubtitles: () => void;
  subtitleStyle: SubtitleStyle;
  onStyleChange: (style: SubtitleStyle) => void;
  whisperState: WhisperEngineState;
  isModelCached: boolean;
  downloadProgress: number;
  statusMessage: string;
  whisperLanguage: SubtitleLanguage;
  onLanguageChange: (lang: SubtitleLanguage) => void;
  isGenerating: boolean;
  transcriptionMode: 'realtime' | 'full';
  generationProgress: number;
  onToggleRealtime: () => void;
  onToggleFullScan: () => void;
  isTranslating: boolean;
  translateProgress: number;
  translateStatus: string;
  bilingualSubtitles: boolean;
  onToggleBilingual: () => void;
  subtitleOffsetSec: number;
  onSubtitleOffsetChange: (offsetSec: number) => void;
  autoTranslateTarget: 'off' | TranslationTarget;
  onAutoTranslateChange: (target: 'off' | TranslationTarget) => void;
  onTranslateCues: (target: TranslationTarget) => void;
  onRestoreOriginalCues: () => void;
  onImportSubtitleFile: (file: File) => void;
  onExportSRT: () => void;
  onExportVTT: () => void;
  onSeekToCue: (time: number) => void;
  onUpdateCueText: (id: string, text: string) => void;
  onDeleteCue: (id: string) => void;
  onAddManualCue: () => void;
  onClearAllCues: () => void;
}

type StudioSubTab = 'ai' | 'list' | 'style';

const SUB_COLOR_OPTIONS: Array<{value: SubtitleStyle['textColor']; label: string}> = [
  {value: '#ffffff', label: 'Trắng'},
  {value: '#fde047', label: 'Vàng'},
  {value: '#93c5fd', label: 'Xanh'},
];

const WEIGHT_OPTIONS: Array<{value: SubtitleStyle['fontWeight']; label: string}> = [
  {value: 'medium', label: 'Thường'},
  {value: 'semibold', label: 'Vừa'},
  {value: 'bold', label: 'Đậm'},
];

export const SubtitleStudioPanel: React.FC<SubtitleStudioPanelProps> = ({
  media,
  cues,
  currentTime,
  subtitlesEnabled,
  onToggleSubtitles,
  subtitleStyle,
  onStyleChange,
  whisperState,
  isModelCached,
  downloadProgress,
  statusMessage,
  whisperLanguage,
  onLanguageChange,
  isGenerating,
  transcriptionMode,
  generationProgress,
  onToggleRealtime,
  onToggleFullScan,
  isTranslating,
  translateProgress,
  translateStatus,
  bilingualSubtitles,
  onToggleBilingual,
  subtitleOffsetSec,
  onSubtitleOffsetChange,
  autoTranslateTarget,
  onAutoTranslateChange,
  onTranslateCues,
  onRestoreOriginalCues,
  onImportSubtitleFile,
  onExportSRT,
  onExportVTT,
  onSeekToCue,
  onUpdateCueText,
  onDeleteCue,
  onAddManualCue,
  onClearAllCues,
}) => {
  const subInputRef = useRef<HTMLInputElement | null>(null);
  const [subTab, setSubTab] = useState<StudioSubTab>('ai');

  const isLoadingModel = whisperState === 'downloading';
  const hasTranslated = cues.some((c) => Boolean(c.originalText && c.originalText !== c.text));
  const effectiveSubTime = currentTime - subtitleOffsetSec;
  const activePreviewCue = cues.find(
    (c) => effectiveSubTime + 0.16 >= c.startTime && effectiveSubTime <= c.endTime
  );
  const clampOffset = (val: number) =>
    Math.max(-30, Math.min(30, Math.round(val * 10) / 10));
  const formattedOffset = `${subtitleOffsetSec > 0 ? '+' : ''}${subtitleOffsetSec.toFixed(1)}s`;

  return (
    <div className="flex h-full flex-col min-h-0">
      {/* Hidden Subtitle File Input */}
      <input
        ref={subInputRef}
        type="file"
        accept=".srt,.vtt,.ass,.ssa"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            onImportSubtitleFile(file);
            setSubTab('list');
          }
          e.target.value = '';
        }}
      />

      {/* Minimal Top Sub-Tab Bar + Quick Visibility Toggle */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-[var(--hd-border)] shrink-0">
        <div className="flex items-center gap-0.5 rounded-lg bg-[var(--hd-bg-elevated)] p-0.5">
          {(
            [
              ['ai', 'Tạo & Dịch'],
              ['list', cues.length > 0 ? `Danh sách (${cues.length})` : 'Danh sách'],
              ['style', 'Hiển thị'],
            ] as Array<[StudioSubTab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap transition cursor-pointer ${
                subTab === id
                  ? 'bg-[var(--hd-bg-surface)] text-[var(--hd-text-primary)] shadow-sm'
                  : 'text-[var(--hd-text-muted)] hover:text-[var(--hd-text-primary)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onToggleSubtitles}
          title={subtitlesEnabled ? 'Ẩn phụ đề (C)' : 'Hiện phụ đề (C)'}
          className={`inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-medium whitespace-nowrap shrink-0 transition cursor-pointer ${
            subtitlesEnabled
              ? 'bg-[var(--hd-accent-soft)] text-[var(--hd-accent)]'
              : 'text-[var(--hd-text-muted)] hover:bg-white/5'
          }`}
        >
          <Captions className="h-3.5 w-3.5" />
          {subtitlesEnabled ? 'Bật' : 'Tắt'}
        </button>
      </div>

      {/* Sub-Tab 1: Streamlined One-Click Create & Translate */}
      {subTab === 'ai' && (
        <div className="flex-1 overflow-y-auto divide-y divide-[var(--hd-border)] min-h-0">
          {/* Speech-to-Subtitle (Single Standard Model · One Click) */}
          <div className="p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--hd-text-primary)]">
                Tạo phụ đề tự động
              </span>
              <button
                type="button"
                onClick={() => subInputRef.current?.click()}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--hd-text-secondary)] hover:text-[var(--hd-text-primary)] cursor-pointer"
              >
                <FileUp className="h-3 w-3" />
                Nạp tệp
              </button>
            </div>

            <select
              value={whisperLanguage}
              onChange={(e) => onLanguageChange(e.target.value as SubtitleLanguage)}
              aria-label="Ngôn ngữ âm thanh"
              className="w-full rounded-lg border border-[var(--hd-border)] bg-[var(--hd-bg-elevated)] px-2.5 py-2 text-xs text-[var(--hd-text-primary)] outline-none"
            >
              <option value="vi">Ngôn ngữ: Tiếng Việt (Khuyên dùng)</option>
              <option value="auto">Ngôn ngữ: Tự động nhận diện</option>
              <option value="en">Ngôn ngữ: Tiếng Anh (English)</option>
              <option value="zh">Ngôn ngữ: Tiếng Trung (中文)</option>
              <option value="ko">Ngôn ngữ: Tiếng Hàn (한국어)</option>
              <option value="ja">Ngôn ngữ: Tiếng Nhật (日本語)</option>
            </select>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={onToggleRealtime}
                disabled={!media}
                style={
                  isGenerating
                    ? undefined
                    : {
                        backgroundColor: 'var(--hd-accent)',
                        color: 'var(--hd-accent-contrast)',
                        borderRadius: 'var(--hd-radius)',
                      }
                }
                className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2.5 text-xs font-semibold whitespace-nowrap transition cursor-pointer disabled:opacity-45 ${
                  isGenerating && transcriptionMode === 'realtime'
                    ? 'border border-[var(--hd-accent)] bg-[var(--hd-accent-soft)] text-[var(--hd-accent)] hover:brightness-110'
                    : isGenerating
                    ? 'border border-[var(--hd-border)] bg-[var(--hd-bg-elevated)] text-[var(--hd-text-secondary)] hover:bg-white/10'
                    : 'hover:brightness-110'
                }`}
              >
                <Mic className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {isGenerating && transcriptionMode === 'realtime'
                    ? 'Đang nghe'
                    : 'Thời gian thực'}
                </span>
              </button>

              <button
                type="button"
                onClick={onToggleFullScan}
                disabled={!media}
                className={`flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2.5 text-xs font-medium whitespace-nowrap transition cursor-pointer disabled:opacity-45 ${
                  isGenerating && transcriptionMode === 'full'
                    ? 'border-rose-500/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
                    : 'border-[var(--hd-border)] bg-[var(--hd-bg-elevated)] text-[var(--hd-text-primary)] hover:bg-white/10'
                }`}
              >
                {isGenerating && transcriptionMode === 'full' ? (
                  <>
                    <Square className="h-3 w-3 fill-current shrink-0" />
                    <span>Dừng ({Math.round(generationProgress)}%)</span>
                  </>
                ) : (
                  <>
                    <AudioLines className="h-3.5 w-3.5 shrink-0" />
                    <span>Quét cả video</span>
                  </>
                )}
              </button>
            </div>

            {(isLoadingModel || isGenerating) && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-[var(--hd-text-secondary)]">
                  <span className="inline-flex items-center gap-1.5">
                    <Loader2 className="h-3 w-3 animate-spin text-[var(--hd-accent)]" />
                    {isLoadingModel
                      ? isModelCached
                        ? 'Đang mở mô hình đã lưu...'
                        : 'Đang tải Whisper Small (~238 MB, 1 lần đầu)...'
                      : transcriptionMode === 'realtime'
                      ? cues.length > 0
                        ? `Đang nghe thời gian thực (${cues.length} câu)...`
                        : 'Đang lắng nghe lời thoại đầu tiên...'
                      : 'Đang quét toàn bộ video...'}
                  </span>
                  <span className="font-mono-tabular">
                    {isLoadingModel
                      ? `${Math.round(downloadProgress)}%`
                      : transcriptionMode === 'realtime' && generationProgress <= 0
                      ? 'LIVE'
                      : `${Math.round(generationProgress)}%`}
                  </span>
                </div>
                <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    style={{
                      width:
                        !isLoadingModel &&
                        transcriptionMode === 'realtime' &&
                        generationProgress <= 0
                          ? '38%'
                          : `${Math.min(
                              100,
                              Math.max(
                                4,
                                isLoadingModel ? downloadProgress : generationProgress
                              )
                            )}%`,
                      backgroundColor: 'var(--hd-accent)',
                    }}
                    className={`h-full transition-[width] duration-150 ${
                      !isLoadingModel &&
                      transcriptionMode === 'realtime' &&
                      generationProgress <= 0
                        ? 'animate-pulse'
                        : ''
                    }`}
                  />
                </div>
              </div>
            )}

            <p className="text-[11px] leading-snug text-[var(--hd-text-muted)]">
              {statusMessage || 'Whisper Small (~238 MB) · Tự lưu offline sau lần tải đầu.'}
            </p>
          </div>

          {/* Real-Time Auto Translation */}
          <div className="p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Languages className="h-3.5 w-3.5 text-[var(--hd-accent)]" />
                <span className="text-xs font-semibold text-[var(--hd-text-primary)]">
                  Dịch thời gian thực
                </span>
              </div>
              {hasTranslated && (
                <button
                  type="button"
                  onClick={onRestoreOriginalCues}
                  className="inline-flex items-center gap-1 text-[11px] text-[var(--hd-text-secondary)] hover:text-[var(--hd-text-primary)] cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  Bản gốc
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  ['off', 'Tắt'],
                  ['vi', '→ Việt'],
                  ['en', '→ Anh'],
                ] as Array<['off' | TranslationTarget, string]>
              ).map(([target, label]) => {
                const active = autoTranslateTarget === target;
                return (
                  <button
                    key={target}
                    type="button"
                    onClick={() => onAutoTranslateChange(target)}
                    className={`flex items-center justify-center gap-1 rounded-lg border px-2 py-2 text-xs font-medium whitespace-nowrap transition cursor-pointer ${
                      active
                        ? 'border-[var(--hd-accent)] bg-[var(--hd-accent-soft)] text-[var(--hd-accent)]'
                        : 'border-[var(--hd-border)] bg-[var(--hd-bg-elevated)] text-[var(--hd-text-primary)] hover:border-[var(--hd-border-strong)]'
                    }`}
                  >
                    {active && isTranslating && target !== 'off' && (
                      <Loader2 className="h-3 w-3 animate-spin shrink-0" />
                    )}
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            {autoTranslateTarget !== 'off' && cues.length > 0 && (
              <button
                type="button"
                disabled={isTranslating}
                onClick={() => onTranslateCues(autoTranslateTarget)}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--hd-border)] bg-[var(--hd-bg-elevated)]/70 px-2.5 py-1.5 text-[11px] font-medium text-[var(--hd-text-secondary)] hover:text-[var(--hd-text-primary)] hover:border-[var(--hd-accent)] disabled:opacity-45 transition cursor-pointer"
              >
                {isTranslating ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin" />
                    <span>Đang dịch ({Math.round(translateProgress)}%)...</span>
                  </>
                ) : (
                  <span>
                    Dịch lại toàn bộ câu đã có ({cues.length})
                  </span>
                )}
              </button>
            )}

            {isTranslating && (
              <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  style={{
                    width: `${Math.max(6, translateProgress)}%`,
                    backgroundColor: 'var(--hd-accent)',
                  }}
                  className="h-full transition-all duration-150"
                />
              </div>
            )}

            {hasTranslated && (
              <button
                type="button"
                onClick={onToggleBilingual}
                className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition cursor-pointer ${
                  bilingualSubtitles
                    ? 'border-[var(--hd-accent)] bg-[var(--hd-accent-soft)] text-[var(--hd-text-primary)]'
                    : 'border-[var(--hd-border)] bg-[var(--hd-bg-elevated)]/60 text-[var(--hd-text-secondary)]'
                }`}
              >
                <span>Hiện song ngữ (Gốc + Dịch)</span>
                <span className="font-mono-tabular">
                  {bilingualSubtitles ? 'BẬT' : 'TẮT'}
                </span>
              </button>
            )}

            <p className="text-[11px] leading-snug text-[var(--hd-text-muted)]">
              {translateStatus ||
                (autoTranslateTarget === 'off'
                  ? 'Bật → Việt / → Anh để tự dịch ngay từng câu khi video phát (~302 MB lần đầu).'
                  : 'Mỗi câu phụ đề mới tạo sẽ được dịch ngay sát lời thoại.')}
            </p>
          </div>

          {/* Manual Subtitle Delay / Timing Sync */}
          <div className="p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-[var(--hd-accent)]" />
                <span className="text-xs font-semibold text-[var(--hd-text-primary)]">
                  Độ trễ phụ đề
                </span>
              </div>
              <button
                type="button"
                onClick={() => onSubtitleOffsetChange(0)}
                title="Đặt lại về 0.0s"
                className={`rounded-md px-1.5 py-0.5 font-mono-tabular text-[11px] font-semibold transition cursor-pointer ${
                  subtitleOffsetSec === 0
                    ? 'text-[var(--hd-text-muted)]'
                    : 'bg-[var(--hd-accent-soft)] text-[var(--hd-accent)] hover:brightness-110'
                }`}
              >
                {formattedOffset}
                {subtitleOffsetSec !== 0 ? ' · Đặt lại' : ''}
              </button>
            </div>

            <div className="grid grid-cols-4 gap-1">
              {[-0.5, -0.1, 0.1, 0.5].map((delta) => (
                <button
                  key={delta}
                  type="button"
                  onClick={() => onSubtitleOffsetChange(clampOffset(subtitleOffsetSec + delta))}
                  className="rounded-md border border-[var(--hd-border)] bg-[var(--hd-bg-elevated)] py-1.5 font-mono-tabular text-[11px] font-medium text-[var(--hd-text-primary)] hover:border-[var(--hd-accent)] transition cursor-pointer"
                >
                  {delta > 0 ? `+${delta.toFixed(1)}s` : `${delta.toFixed(1)}s`}
                </button>
              ))}
            </div>

            <input
              type="range"
              min={-15}
              max={15}
              step={0.1}
              value={Math.max(-15, Math.min(15, subtitleOffsetSec))}
              onChange={(e) => onSubtitleOffsetChange(clampOffset(parseFloat(e.target.value)))}
              aria-label="Thanh trượt độ trễ phụ đề"
              className="w-full h-1.5 cursor-pointer accent-[var(--hd-accent)]"
            />
            <p className="text-[10px] leading-snug text-[var(--hd-text-muted)]">
              Âm (−): hiện sớm hơn · Dương (+): hiện trễ hơn · Phím nhanh Z / X
            </p>
          </div>

          {/* Session Saved Subtitles Quick Actions */}
          {cues.length > 0 && (
            <div className="p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--hd-text-primary)]">
                  Phụ đề phiên này ({cues.length} câu)
                </span>
                <span className="text-[10px] text-[var(--hd-text-muted)]">
                  Tự xóa khi thoát video
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={onExportSRT}
                  className="inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--hd-border)] bg-[var(--hd-bg-elevated)] px-2 py-1.5 text-[11px] font-medium text-[var(--hd-text-primary)] hover:border-[var(--hd-accent)] transition cursor-pointer"
                >
                  <Download className="h-3 w-3" />
                  SRT
                </button>
                <button
                  type="button"
                  onClick={onExportVTT}
                  className="inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--hd-border)] bg-[var(--hd-bg-elevated)] px-2 py-1.5 text-[11px] font-medium text-[var(--hd-text-primary)] hover:border-[var(--hd-accent)] transition cursor-pointer"
                >
                  <Download className="h-3 w-3" />
                  VTT
                </button>
                <button
                  type="button"
                  onClick={onClearAllCues}
                  className="inline-flex items-center justify-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1.5 text-[11px] font-medium text-rose-300 hover:bg-rose-500/20 transition cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                  Xóa
                </button>
              </div>
            </div>
          )}

          {/* Active Cue Quick Preview */}
          {activePreviewCue && (
            <div className="p-3.5 space-y-1">
              <div className="flex items-center justify-between text-[11px] text-[var(--hd-text-muted)]">
                <span>Câu đang phát</span>
                <span className="font-mono-tabular">
                  {formatTimecodeSRT(activePreviewCue.startTime, '.')}
                </span>
              </div>
              {activePreviewCue.originalText &&
                activePreviewCue.originalText !== activePreviewCue.text && (
                  <p className="text-[11px] text-[var(--hd-text-muted)] leading-snug">
                    {activePreviewCue.originalText}
                  </p>
                )}
              <p className="text-xs font-medium text-[var(--hd-text-primary)] leading-snug">
                {activePreviewCue.text}
              </p>
            </div>
          )}
        </div>
      )}

      {/* Sub-Tab 2: Full-Height Subtitle Cue List */}
      {subTab === 'list' && (
        <div className="flex flex-1 flex-col min-h-0">
          <div className="flex flex-wrap items-center gap-1 px-3 py-2 border-b border-[var(--hd-border)] shrink-0">
            <button
              type="button"
              onClick={() => subInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-md bg-[var(--hd-bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--hd-text-primary)] hover:bg-white/10 transition cursor-pointer"
            >
              <FileUp className="h-3 w-3" />
              Nạp
            </button>
            <button
              type="button"
              onClick={onExportSRT}
              disabled={cues.length === 0}
              className="inline-flex items-center gap-1 rounded-md bg-[var(--hd-bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--hd-text-primary)] hover:bg-white/10 disabled:opacity-40 transition cursor-pointer"
            >
              <Download className="h-3 w-3" />
              .SRT
            </button>
            <button
              type="button"
              onClick={onExportVTT}
              disabled={cues.length === 0}
              className="inline-flex items-center gap-1 rounded-md bg-[var(--hd-bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--hd-text-primary)] hover:bg-white/10 disabled:opacity-40 transition cursor-pointer"
            >
              <Download className="h-3 w-3" />
              .VTT
            </button>
            <button
              type="button"
              onClick={onAddManualCue}
              disabled={!media}
              title="Thêm câu phụ đề tại thời điểm hiện tại"
              className="inline-flex items-center gap-1 rounded-md bg-white/10 px-2 py-1 text-[11px] font-medium text-[var(--hd-text-primary)] hover:bg-white/15 disabled:opacity-40 transition cursor-pointer"
            >
              <Plus className="h-3 w-3" />
              Thêm
            </button>
            {cues.length > 0 && (
              <button
                type="button"
                onClick={onClearAllCues}
                className="ml-auto text-[11px] text-rose-400 hover:text-rose-300 cursor-pointer"
              >
                Xóa hết
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5 min-h-0">
            {cues.length === 0 ? (
              <div className="py-12 px-4 text-center space-y-2">
                <p className="text-xs text-[var(--hd-text-muted)] leading-relaxed">
                  Chưa có phụ đề. Bấm Tạo phụ đề hoặc nạp tệp .SRT / .VTT.
                </p>
              </div>
            ) : (
              cues.map((cue) => {
                const isActive =
                  effectiveSubTime + 0.16 >= cue.startTime &&
                  effectiveSubTime <= cue.endTime;
                return (
                  <div
                    key={cue.id}
                    className={`rounded-lg border px-2.5 py-2 transition-colors ${
                      isActive
                        ? 'border-[var(--hd-accent)] bg-[var(--hd-accent-soft)]'
                        : 'border-[var(--hd-border)] bg-[var(--hd-bg-elevated)]/45 hover:border-[var(--hd-border-strong)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <button
                        type="button"
                        onClick={() => onSeekToCue(cue.startTime)}
                        className="text-[11px] font-mono-tabular text-[var(--hd-accent)] hover:underline cursor-pointer"
                      >
                        {formatTimecodeSRT(cue.startTime, '.')} →{' '}
                        {formatTimecodeSRT(cue.endTime, '.')}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteCue(cue.id)}
                        title="Xóa dòng phụ đề"
                        className="text-[var(--hd-text-muted)] hover:text-rose-400 transition cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    {cue.originalText && cue.originalText !== cue.text && (
                      <p className="mb-1 pb-1 border-b border-[var(--hd-border)] text-[11px] text-[var(--hd-text-muted)] leading-snug">
                        {cue.originalText}
                      </p>
                    )}
                    <textarea
                      rows={2}
                      value={cue.text}
                      onChange={(e) => onUpdateCueText(cue.id, e.target.value)}
                      className="w-full resize-none bg-transparent text-xs leading-relaxed text-[var(--hd-text-primary)] outline-none"
                    />
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Sub-Tab 3: Subtitle Visual Styling + Live Preview */}
      {subTab === 'style' && (
        <div className="flex-1 overflow-y-auto p-3.5 space-y-4 min-h-0">
          {/* Mini Live Cinema Preview */}
          <div className="relative h-28 rounded-lg overflow-hidden bg-gradient-to-b from-slate-800 via-slate-900 to-black flex flex-col items-center justify-end pb-3 px-3">
            {bilingualSubtitles && (
              <div
                style={{
                  fontSize: `${Math.max(10, Math.round(subtitleStyle.fontSize * 0.56))}px`,
                  color: 'rgba(241, 245, 249, 0.92)',
                  backgroundColor:
                    subtitleStyle.bgOpacity > 0
                      ? `rgba(6, 8, 12, ${Math.min(0.84, subtitleStyle.bgOpacity * 0.85)})`
                      : 'transparent',
                  textShadow:
                    '0 1px 2px rgba(0,0,0,0.98), 0 0 6px rgba(0,0,0,0.92), 0 2px 10px rgba(0,0,0,0.82)',
                }}
                className={`mb-1 text-center leading-snug ${
                  subtitleStyle.bgOpacity > 0 ? 'rounded px-2 py-0.5' : ''
                }`}
              >
                Sample original dialogue line
              </div>
            )}
            <div
              style={{
                fontSize: `${Math.max(11, Math.round(subtitleStyle.fontSize * 0.72))}px`,
                color: subtitleStyle.textColor,
                backgroundColor:
                  subtitleStyle.bgOpacity > 0
                    ? `rgba(6, 8, 12, ${subtitleStyle.bgOpacity})`
                    : 'transparent',
                fontWeight:
                  subtitleStyle.fontWeight === 'bold'
                    ? 700
                    : subtitleStyle.fontWeight === 'semibold'
                    ? 600
                    : 500,
                textShadow:
                  '0 1px 2px rgba(0,0,0,0.98), 0 0 6px rgba(0,0,0,0.92), 0 2px 10px rgba(0,0,0,0.82)',
              }}
              className={`text-center leading-snug ${
                subtitleStyle.bgOpacity > 0 ? 'rounded px-2.5 py-0.5' : ''
              }`}
            >
              Bản dịch phụ đề hiển thị sắc nét
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleBilingual}
            className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-xs font-medium transition cursor-pointer ${
              bilingualSubtitles
                ? 'border-[var(--hd-accent)] bg-[var(--hd-accent-soft)] text-[var(--hd-text-primary)]'
                : 'border-[var(--hd-border)] bg-[var(--hd-bg-elevated)] text-[var(--hd-text-secondary)]'
            }`}
          >
            <span>Chế độ song ngữ (Gốc + Dịch)</span>
            <span className="font-mono-tabular text-[11px]">
              {bilingualSubtitles ? 'BẬT' : 'TẮT'}
            </span>
          </button>

          {/* Sliders */}
          <div className="space-y-3">
            <div>
              <div className="flex justify-between text-[11px] text-[var(--hd-text-secondary)] mb-1">
                <span>Cỡ chữ</span>
                <span className="font-mono-tabular">{subtitleStyle.fontSize}px</span>
              </div>
              <input
                type="range"
                min={16}
                max={38}
                value={subtitleStyle.fontSize}
                onChange={(e) =>
                  onStyleChange({
                    ...subtitleStyle,
                    fontSize: parseInt(e.target.value, 10),
                  })
                }
                className="hd-slider w-full"
              />
            </div>

            <div>
              <div className="flex justify-between text-[11px] text-[var(--hd-text-secondary)] mb-1">
                <span>Độ mờ nền</span>
                <span className="font-mono-tabular">
                  {Math.round(subtitleStyle.bgOpacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={0.9}
                step={0.05}
                value={subtitleStyle.bgOpacity}
                onChange={(e) =>
                  onStyleChange({
                    ...subtitleStyle,
                    bgOpacity: parseFloat(e.target.value),
                  })
                }
                className="hd-slider w-full"
              />
            </div>

            <div>
              <div className="flex justify-between text-[11px] text-[var(--hd-text-secondary)] mb-1">
                <span>Vị trí cách đáy</span>
                <span className="font-mono-tabular">{subtitleStyle.bottomOffset}%</span>
              </div>
              <input
                type="range"
                min={4}
                max={24}
                value={subtitleStyle.bottomOffset}
                onChange={(e) =>
                  onStyleChange({
                    ...subtitleStyle,
                    bottomOffset: parseInt(e.target.value, 10),
                  })
                }
                className="hd-slider w-full"
              />
            </div>
          </div>

          {/* Color & Weight Pickers */}
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div>
              <div className="text-[11px] text-[var(--hd-text-secondary)] mb-1.5">
                Màu chữ chính
              </div>
              <div className="grid grid-cols-3 gap-1">
                {SUB_COLOR_OPTIONS.map((opt) => {
                  const active = subtitleStyle.textColor === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() =>
                        onStyleChange({...subtitleStyle, textColor: opt.value})
                      }
                      className={`flex flex-col items-center gap-1 rounded-lg border py-1.5 text-[10px] transition cursor-pointer ${
                        active
                          ? 'border-[var(--hd-accent)] bg-[var(--hd-accent-soft)] text-[var(--hd-text-primary)] font-semibold'
                          : 'border-[var(--hd-border)] bg-[var(--hd-bg-elevated)] text-[var(--hd-text-secondary)]'
                      }`}
                    >
                      <span
                        style={{backgroundColor: opt.value}}
                        className="h-3 w-3 rounded-full border border-black/30"
                      />
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="text-[11px] text-[var(--hd-text-secondary)] mb-1.5">
                Độ đậm chữ
              </div>
              <div className="grid grid-cols-3 gap-1">
                {WEIGHT_OPTIONS.map((opt) => {
                  const active = subtitleStyle.fontWeight === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() =>
                        onStyleChange({...subtitleStyle, fontWeight: opt.value})
                      }
                      className={`flex items-center justify-center rounded-lg border py-2.5 text-[10px] transition cursor-pointer ${
                        active
                          ? 'border-[var(--hd-accent)] bg-[var(--hd-accent-soft)] text-[var(--hd-text-primary)] font-semibold'
                          : 'border-[var(--hd-border)] bg-[var(--hd-bg-elevated)] text-[var(--hd-text-secondary)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
