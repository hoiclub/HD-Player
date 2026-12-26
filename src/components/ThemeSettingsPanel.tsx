import React, {useEffect, useState} from 'react';
import {
  Check,
  Download,
  Keyboard,
  Loader2,
  Monitor,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import {
  ACCENT_PRESETS,
  DEFAULT_THEME_CONFIG,
  SURFACE_PRESETS,
} from '../data/themes';
import type {RadiusMode, ThemeConfig} from '../types/player';

interface ThemeSettingsPanelProps {
  theme: ThemeConfig;
  onChange: (next: ThemeConfig) => void;
  isInstallable: boolean;
  isInstalled: boolean;
  onInstallPWA: () => void;
}

interface DesktopUpdateInfo {
  exeVersion: string;
  activeVersion: string;
  hasWebUpdate: boolean;
  updateUrl: string;
  updatedAt: string | null;
}

interface DesktopUpdateCheckResult {
  ok: boolean;
  error?: string;
  baseUrl?: string;
  remoteVersion?: string;
  activeVersion?: string;
  totalFiles?: number;
  changedCount?: number;
  totalDownloadBytes?: number;
  upToDate?: boolean;
}

interface DesktopUpdateProgress {
  completed: number;
  total: number;
  bytesDownloaded: number;
  totalBytes: number;
  currentFile: string;
}

interface DesktopUpdateBridge {
  getUpdateInfo?: () => Promise<DesktopUpdateInfo>;
  checkUpdate?: (customUrl?: string) => Promise<DesktopUpdateCheckResult>;
  applyUpdate?: () => Promise<{
    ok: boolean;
    error?: string;
    version?: string;
    updatedFiles?: number;
    bytesDownloaded?: number;
  }>;
  resetWebUpdate?: () => Promise<{ok: boolean; error?: string}>;
  onUpdateProgress?: (cb: (info: DesktopUpdateProgress) => void) => () => void;
}

function formatBytesCompact(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const ThemeSettingsPanel: React.FC<ThemeSettingsPanelProps> = ({
  theme,
  onChange,
  isInstallable,
  isInstalled,
  onInstallPWA,
}) => {
  const desktopBridge = (
    window as Window & {hdDesktop?: DesktopUpdateBridge}
  ).hdDesktop;
  const hasDesktopUpdater = Boolean(desktopBridge?.checkUpdate);

  const [updateInfo, setUpdateInfo] = useState<DesktopUpdateInfo | null>(null);
  const [updateUrlInput, setUpdateUrlInput] = useState('');
  const [showUrlEditor, setShowUrlEditor] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [applyingUpdate, setApplyingUpdate] = useState(false);
  const [checkResult, setCheckResult] = useState<DesktopUpdateCheckResult | null>(null);
  const [updateProgress, setUpdateProgress] = useState<DesktopUpdateProgress | null>(null);
  const [updateNotice, setUpdateNotice] = useState('');

  useEffect(() => {
    if (!hasDesktopUpdater) return;
    desktopBridge
      ?.getUpdateInfo?.()
      .then((info) => {
        if (!info) return;
        setUpdateInfo(info);
        let savedUrl = '';
        try {
          savedUrl = window.localStorage.getItem('hd-player-custom-update-url') || '';
        } catch {
          savedUrl = '';
        }
        const initialUrl = info.hasWebUpdate
          ? info.updateUrl || savedUrl
          : savedUrl || info.updateUrl || '';
        setUpdateUrlInput(initialUrl);
      })
      .catch(() => undefined);

    const unsubscribe = desktopBridge?.onUpdateProgress?.((progress) => {
      setUpdateProgress(progress);
    });
    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, [hasDesktopUpdater, desktopBridge]);

  const handleCheckUpdate = async () => {
    if (!desktopBridge?.checkUpdate) return;
    setCheckingUpdate(true);
    setUpdateNotice('');
    setCheckResult(null);
    try {
      const trimmedUrl = updateUrlInput.trim();
      if (trimmedUrl) {
        try {
          window.localStorage.setItem('hd-player-custom-update-url', trimmedUrl);
        } catch {
          // Ignore storage error
        }
      }
      const res = await desktopBridge.checkUpdate(trimmedUrl || undefined);
      setCheckResult(res);
      if (!res.ok) {
        setUpdateNotice(res.error || 'Không kiểm tra được cập nhật.');
        if (res.error?.includes('Nguồn')) {
          setShowUrlEditor(true);
        }
      } else if (res.upToDate) {
        setUpdateNotice(
          `Bạn đang dùng bản mới nhất (v${res.activeVersion}, không cần tải thêm).`
        );
      } else {
        setUpdateNotice(
          `Có bản v${res.remoteVersion}: chỉ cần tải ${res.changedCount}/${res.totalFiles} tệp thay đổi (${formatBytesCompact(res.totalDownloadBytes || 0)}).`
        );
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleApplyUpdate = async () => {
    if (!desktopBridge?.applyUpdate) return;
    setApplyingUpdate(true);
    setUpdateProgress(null);
    try {
      const res = await desktopBridge.applyUpdate();
      if (!res.ok) {
        setUpdateNotice(res.error || 'Cập nhật không thành công.');
      } else {
        setCheckResult(null);
        setUpdateNotice(
          `Đã cập nhật v${res.version} (${res.updatedFiles} tệp · ${formatBytesCompact(res.bytesDownloaded || 0)}). Đang nạp lại...`
        );
      }
    } finally {
      setApplyingUpdate(false);
    }
  };

  const handleResetUpdate = async () => {
    if (!desktopBridge?.resetWebUpdate) return;
    const res = await desktopBridge.resetWebUpdate();
    if (res.ok) {
      setUpdateNotice('Đã khôi phục bản gốc. Đang nạp lại...');
    } else {
      setUpdateNotice(res.error || 'Không thể khôi phục bản gốc.');
    }
  };

  return (
    <div className="flex h-full flex-col divide-y divide-[var(--hd-border)] overflow-y-auto">
      {/* Surface Dark Mode Presets */}
      <div className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-display text-sm font-semibold text-[var(--hd-text-primary)]">
              Tùy chỉnh Dark Mode
            </h3>
            <p className="text-xs text-[var(--hd-text-muted)]">
              Chất liệu bề mặt và màu nhấn kiểu Windows 11
            </p>
          </div>
          <button
            type="button"
            onClick={() => onChange(DEFAULT_THEME_CONFIG)}
            title="Mặc định"
            className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--hd-bg-elevated)] text-[var(--hd-text-secondary)] hover:text-[var(--hd-text-primary)] cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="space-y-1.5">
          {SURFACE_PRESETS.map((surf) => {
            const active = theme.surfaceId === surf.id;
            return (
              <button
                key={surf.id}
                type="button"
                onClick={() => onChange({...theme, surfaceId: surf.id})}
                className={`flex w-full items-center justify-between rounded-lg border p-2.5 text-left transition cursor-pointer ${
                  active
                    ? 'border-[var(--hd-accent)] bg-[var(--hd-accent-soft)]'
                    : 'border-[var(--hd-border)] bg-[var(--hd-bg-elevated)]/60 hover:border-[var(--hd-border-strong)]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    style={{
                      backgroundColor: surf.canvas,
                      borderColor: surf.borderStrong,
                    }}
                    className="h-6 w-6 shrink-0 rounded-md border"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[var(--hd-text-primary)] truncate">
                      {surf.name}
                    </p>
                    <p className="text-[11px] text-[var(--hd-text-muted)] truncate">
                      {surf.description}
                    </p>
                  </div>
                </div>
                {active && (
                  <Check className="h-4 w-4 shrink-0 text-[var(--hd-accent)]" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Accent Color & Surface Controls */}
      <div className="p-4 space-y-4">
        <div>
          <div className="text-xs font-medium text-[var(--hd-text-secondary)] mb-2">
            Màu điểm nhấn (Accent Color)
          </div>
          <div className="grid grid-cols-5 gap-2">
            {ACCENT_PRESETS.map((acc) => {
              const active = theme.accentId === acc.id;
              return (
                <button
                  key={acc.id}
                  type="button"
                  title={acc.name}
                  onClick={() => onChange({...theme, accentId: acc.id})}
                  className={`flex flex-col items-center gap-1 rounded-lg border p-2 transition cursor-pointer ${
                    active
                      ? 'border-[var(--hd-accent)] bg-[var(--hd-accent-soft)]'
                      : 'border-[var(--hd-border)] bg-[var(--hd-bg-elevated)]/60'
                  }`}
                >
                  <span
                    style={{backgroundColor: acc.hex}}
                    className="h-4 w-4 rounded-full"
                  />
                  <span className="text-[10px] text-[var(--hd-text-secondary)] truncate w-full text-center">
                    {acc.name.split(' ')[0]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Mica Glass & Corner Radius */}
        <div className="space-y-2.5">
          <button
            type="button"
            onClick={() => onChange({...theme, micaGlass: !theme.micaGlass})}
            className="flex w-full items-center justify-between rounded-lg border border-[var(--hd-border)] bg-[var(--hd-bg-elevated)]/60 px-3 py-2 text-xs font-medium text-[var(--hd-text-primary)] cursor-pointer"
          >
            <span>Hiệu ứng kính mờ Windows 11 Mica</span>
            <span className="font-mono-tabular text-[11px] text-[var(--hd-accent)]">
              {theme.micaGlass ? 'BẬT' : 'TẮT'}
            </span>
          </button>

          <div>
            <div className="text-xs font-medium text-[var(--hd-text-secondary)] mb-1.5">
              Bo góc cửa sổ
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ['sharp', 'Sắc nét'],
                  ['win11', 'Windows 11'],
                  ['soft', 'Mềm mại'],
                ] as Array<[RadiusMode, string]>
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onChange({...theme, radiusMode: mode})}
                  className={`rounded-lg border py-1.5 text-[11px] font-medium transition cursor-pointer ${
                    theme.radiusMode === mode
                      ? 'border-[var(--hd-accent)] bg-[var(--hd-accent-soft)] text-[var(--hd-accent)]'
                      : 'border-[var(--hd-border)] bg-[var(--hd-bg-elevated)] text-[var(--hd-text-secondary)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Windows 11 64-bit Offline Installation */}
      <div className="p-4 space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--hd-text-primary)]">
          <Monitor className="h-4 w-4 text-[var(--hd-accent)]" />
          <span>Cài đặt lên Windows 11 64-bit (Offline)</span>
        </div>

        {isInstalled ? (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-300">
            HD Player đang chạy ở chế độ ứng dụng độc lập (Standalone) và đã lưu bộ nhớ đệm để hoạt động ngoại tuyến.
          </div>
        ) : isInstallable ? (
          <button
            type="button"
            onClick={onInstallPWA}
            style={{
              backgroundColor: 'var(--hd-accent)',
              color: 'var(--hd-accent-contrast)',
              borderRadius: 'var(--hd-radius)',
            }}
            className="flex w-full items-center justify-center gap-2 px-3 py-2.5 text-xs font-semibold hover:brightness-110 transition cursor-pointer"
          >
            <Download className="h-4 w-4" />
            Cài đặt HD Player vào Start Menu &amp; Taskbar
          </button>
        ) : (
          <p className="text-xs leading-relaxed text-[var(--hd-text-secondary)]">
            Trong Microsoft Edge hoặc Chrome trên Windows 11, nhấn biểu tượng{' '}
            <strong className="text-[var(--hd-text-primary)]">Cài đặt ứng dụng</strong> trên thanh địa chỉ (hoặc Menu → Ứng dụng → Cài đặt HD Player) để ghim vào Taskbar và mở tệp video trực tiếp ngoại tuyến.
          </p>
        )}
      </div>

      {/* Direct Delta Update (Only Changed Files) */}
      <div className="p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--hd-text-primary)]">
            <RefreshCw className="h-4 w-4 text-[var(--hd-accent)]" />
            <span>Cập nhật trực tiếp</span>
          </div>
          {updateInfo && (
            <span className="font-mono-tabular text-[11px] text-[var(--hd-text-muted)]">
              v{updateInfo.activeVersion}
              {updateInfo.hasWebUpdate ? ' · vá nhanh' : ''}
            </span>
          )}
        </div>

        {hasDesktopUpdater ? (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={checkingUpdate || applyingUpdate}
                onClick={handleCheckUpdate}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--hd-border)] bg-[var(--hd-bg-elevated)] px-3 py-2 text-xs font-medium text-[var(--hd-text-primary)] hover:border-[var(--hd-accent)] disabled:opacity-45 transition cursor-pointer"
              >
                {checkingUpdate ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                <span>Kiểm tra cập nhật</span>
              </button>
              <button
                type="button"
                onClick={() => setShowUrlEditor((v) => !v)}
                className="rounded-lg border border-[var(--hd-border)] bg-[var(--hd-bg-elevated)] px-2.5 py-2 text-[11px] text-[var(--hd-text-secondary)] hover:text-[var(--hd-text-primary)] cursor-pointer"
              >
                Nguồn
              </button>
            </div>

            {showUrlEditor && (
              <div className="space-y-1.5">
                <input
                  type="url"
                  value={updateUrlInput}
                  onChange={(e) => setUpdateUrlInput(e.target.value)}
                  placeholder="https://ten-mien-cong-khai..."
                  className="w-full rounded-lg border border-[var(--hd-border)] bg-[var(--hd-bg-elevated)] px-2.5 py-1.5 text-[11px] text-[var(--hd-text-primary)] outline-none focus:border-[var(--hd-accent)]"
                />
                {/https?:\/\/ais-(pre|dev)-/i.test(updateUrlInput) && (
                  <p className="text-[10px] leading-snug text-amber-300">
                    Link <span className="font-mono-tabular">ais-pre/ais-dev</span> là link xem trước riêng tư (cần đăng nhập Google). Hãy xuất bản công khai rồi dán link công khai vào đây.
                  </p>
                )}
              </div>
            )}

            {checkResult?.ok && !checkResult.upToDate && (
              <button
                type="button"
                disabled={applyingUpdate}
                onClick={handleApplyUpdate}
                style={{
                  backgroundColor: 'var(--hd-accent)',
                  color: 'var(--hd-accent-contrast)',
                  borderRadius: 'var(--hd-radius)',
                }}
                className="flex w-full items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold hover:brightness-110 disabled:opacity-50 transition cursor-pointer"
              >
                {applyingUpdate ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                <span>
                  Cập nhật ngay ({formatBytesCompact(checkResult.totalDownloadBytes || 0)})
                </span>
              </button>
            )}

            {applyingUpdate && updateProgress && (
              <div className="space-y-1">
                <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          (updateProgress.completed / Math.max(1, updateProgress.total)) *
                            100
                        )
                      )}%`,
                      backgroundColor: 'var(--hd-accent)',
                    }}
                    className="h-full transition-all duration-150"
                  />
                </div>
                <p className="text-[10px] font-mono-tabular text-[var(--hd-text-muted)] truncate">
                  {updateProgress.completed}/{updateProgress.total} ·{' '}
                  {updateProgress.currentFile}
                </p>
              </div>
            )}

            {updateNotice && (
              <p className="text-[11px] leading-snug text-[var(--hd-text-secondary)]">
                {updateNotice}
              </p>
            )}

            <div className="flex items-center justify-between gap-2 text-[10px] text-[var(--hd-text-muted)]">
              <span>Chỉ tải tệp thay đổi (~vài trăm KB), không tải lại cả .exe</span>
              {updateInfo?.hasWebUpdate && (
                <button
                  type="button"
                  onClick={handleResetUpdate}
                  className="shrink-0 text-amber-300 hover:underline cursor-pointer"
                >
                  Bản gốc
                </button>
              )}
            </div>
          </div>
        ) : (
          <p className="text-[11px] leading-relaxed text-[var(--hd-text-muted)]">
            Trong bản cài Windows (.exe), bạn có thể kiểm tra và tải riêng từng tệp cập nhật mới để tiết kiệm dung lượng mạng vệ tinh.
          </p>
        )}
      </div>

      {/* Keyboard Shortcuts */}
      <div className="p-4 space-y-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--hd-text-primary)]">
          <Keyboard className="h-4 w-4 text-[var(--hd-accent)]" />
          <span>Phím tắt nhanh</span>
        </div>
        <div className="grid grid-cols-2 gap-y-1.5 gap-x-3 text-[11px]">
          <div className="flex justify-between text-[var(--hd-text-secondary)]">
            <span>Phát / Tạm dừng</span>
            <kbd className="font-mono-tabular text-[var(--hd-text-primary)]">Space</kbd>
          </div>
          <div className="flex justify-between text-[var(--hd-text-secondary)]">
            <span>Toàn màn hình</span>
            <kbd className="font-mono-tabular text-[var(--hd-text-primary)]">F</kbd>
          </div>
          <div className="flex justify-between text-[var(--hd-text-secondary)]">
            <span>Tua -10s / +10s</span>
            <kbd className="font-mono-tabular text-[var(--hd-text-primary)]">J / L</kbd>
          </div>
          <div className="flex justify-between text-[var(--hd-text-secondary)]">
            <span>Tắt / Bật tiếng</span>
            <kbd className="font-mono-tabular text-[var(--hd-text-primary)]">M</kbd>
          </div>
          <div className="flex justify-between text-[var(--hd-text-secondary)]">
            <span>Bật / Tắt phụ đề</span>
            <kbd className="font-mono-tabular text-[var(--hd-text-primary)]">C</kbd>
          </div>
          <div className="flex justify-between text-[var(--hd-text-secondary)]">
            <span>Mở tệp cục bộ</span>
            <kbd className="font-mono-tabular text-[var(--hd-text-primary)]">Ctrl+O</kbd>
          </div>
          <div className="flex justify-between text-[var(--hd-text-secondary)]">
            <span>Video trước / tiếp</span>
            <kbd className="font-mono-tabular text-[var(--hd-text-primary)]">PgUp / PgDn</kbd>
          </div>
          <div className="flex justify-between text-[var(--hd-text-secondary)]">
            <span>Lặp đoạn A-B</span>
            <kbd className="font-mono-tabular text-[var(--hd-text-primary)]">[ / ] / \</kbd>
          </div>
          <div className="flex justify-between text-[var(--hd-text-secondary)]">
            <span>Toàn màn hình (chuột)</span>
            <kbd className="font-mono-tabular text-[var(--hd-text-primary)]">Nhấn con lăn</kbd>
          </div>
          <div className="flex justify-between text-[var(--hd-text-secondary)]">
            <span>Tăng / giảm âm lượng</span>
            <kbd className="font-mono-tabular text-[var(--hd-text-primary)]">Lăn chuột</kbd>
          </div>
          <div className="flex justify-between text-[var(--hd-text-secondary)]">
            <span>Độ trễ phụ đề ±0.1s</span>
            <kbd className="font-mono-tabular text-[var(--hd-text-primary)]">Z / X</kbd>
          </div>
          <div className="flex justify-between text-[var(--hd-text-secondary)]">
            <span>Độ trễ phụ đề ±0.5s</span>
            <kbd className="font-mono-tabular text-[var(--hd-text-primary)]">Shift+Z/X</kbd>
          </div>
        </div>
      </div>
    </div>
  );
};
