import React, {useState} from 'react';
import {Film, FolderPlus, Music, Play, Search, Trash2} from 'lucide-react';
import type {MediaItem} from '../types/player';
import {formatDuration, formatFileSize} from '../utils/subtitleUtils';

interface PlaylistPanelProps {
  items: MediaItem[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
  onAddFiles: () => void;
  onOpenFolder: () => void;
}

export const PlaylistPanel: React.FC<PlaylistPanelProps> = ({
  items,
  activeId,
  onSelect,
  onRemove,
  onAddFiles,
  onOpenFolder,
}) => {
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'video' | 'audio'>('all');

  const filtered = items.filter((item) => {
    if (typeFilter !== 'all' && item.mediaType !== typeFilter) return false;
    if (query.trim() && !item.name.toLowerCase().includes(query.toLowerCase())) {
      return false;
    }
    return true;
  });

  return (
    <div className="flex h-full flex-col divide-y divide-[var(--hd-border)]">
      {/* Header & Controls */}
      <div className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="font-display text-sm font-semibold text-[var(--hd-text-primary)] truncate">
              Danh sách phát cục bộ
            </h3>
            <p className="text-xs text-[var(--hd-text-muted)] truncate">
              Mở tệp hoặc thư mục Windows 11
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onOpenFolder}
              title="Mở cả thư mục để Next / Back video"
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--hd-border)] bg-[var(--hd-bg-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--hd-text-primary)] hover:bg-white/10 whitespace-nowrap transition cursor-pointer"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              Thư mục
            </button>
            <button
              type="button"
              onClick={onAddFiles}
              style={{
                backgroundColor: 'var(--hd-accent)',
                color: 'var(--hd-accent-contrast)',
              }}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap hover:brightness-110 transition cursor-pointer"
            >
              Thêm tệp
            </button>
          </div>
        </div>

        {/* Search & Segmented Type Filter */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--hd-text-muted)]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm tên phim, bản nhạc..."
              className="w-full rounded-lg border border-[var(--hd-border)] bg-[var(--hd-bg-elevated)] pl-8 pr-3 py-1.5 text-xs text-[var(--hd-text-primary)] placeholder:text-[var(--hd-text-muted)] outline-none focus:border-[var(--hd-accent)]"
            />
          </div>
          <div className="flex items-center rounded-lg border border-[var(--hd-border)] bg-[var(--hd-bg-elevated)] p-0.5">
            {(
              [
                ['all', 'Tất cả'],
                ['video', 'Video'],
                ['audio', 'Audio'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTypeFilter(key)}
                className={`rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap transition cursor-pointer ${
                  typeFilter === key
                    ? 'bg-[var(--hd-accent)] text-[var(--hd-accent-contrast)]'
                    : 'text-[var(--hd-text-secondary)] hover:text-[var(--hd-text-primary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Items List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
            <p className="text-xs text-[var(--hd-text-muted)]">
              {items.length === 0
                ? 'Danh sách đang trống. Kéo thả tệp từ Windows Explorer vào đây để phát ngay.'
                : 'Không tìm thấy tệp phù hợp.'}
            </p>
          </div>
        ) : (
          filtered.map((item) => {
            const isActive = item.id === activeId;
            return (
              <div
                key={item.id}
                onClick={() => onSelect(item.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') onSelect(item.id);
                }}
                className={`group flex items-center gap-3 rounded-lg border p-2.5 transition cursor-pointer ${
                  isActive
                    ? 'border-[var(--hd-accent)] bg-[var(--hd-accent-soft)]'
                    : 'border-[var(--hd-border)] bg-[var(--hd-bg-elevated)]/50 hover:border-[var(--hd-border-strong)]'
                }`}
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-black/40 text-[var(--hd-accent)]">
                  {isActive ? (
                    <Play className="h-4 w-4" />
                  ) : item.mediaType === 'audio' ? (
                    <Music className="h-4 w-4" />
                  ) : (
                    <Film className="h-4 w-4" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-[var(--hd-text-primary)]">
                    {item.name}
                  </p>
                  <p className="mt-0.5 text-[11px] font-mono-tabular text-[var(--hd-text-muted)] truncate">
                    {item.format.toUpperCase()} · {formatFileSize(item.sizeBytes)}
                    {item.duration > 0 ? ` · ${formatDuration(item.duration)}` : ''}
                    {item.width && item.height ? ` · ${item.width}x${item.height}` : ''}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemove(item.id);
                  }}
                  title="Xóa khỏi danh sách"
                  className="opacity-60 group-hover:opacity-100 text-[var(--hd-text-muted)] hover:text-rose-400 transition cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
