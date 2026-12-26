import type {SubtitleCue} from '../types/player';

export const SUPPORTED_VIDEO_EXTS = [
  'mp4',
  'mkv',
  'webm',
  'mov',
  'avi',
  'm4v',
  'ogv',
  'ts',
  'm2ts',
  'mts',
  '3gp',
  '3g2',
  'mpg',
  'mpeg',
  'vob',
  'wmv',
  'asf',
  'flv',
  'f4v',
  'divx',
  'rmvb',
];

export const SUPPORTED_AUDIO_EXTS = [
  'mp3',
  'wav',
  'flac',
  'ogg',
  'oga',
  'aac',
  'm4a',
  'm4b',
  'opus',
  'weba',
  'wma',
  'aiff',
  'aif',
  'mp2',
  'ac3',
  'dts',
  'mka',
  'ape',
  'amr',
];

export const SUPPORTED_SUB_EXTS = ['srt', 'vtt', 'ass', 'ssa'];

export const ACCEPT_MEDIA_STRING = [
  ...SUPPORTED_VIDEO_EXTS.map((e) => `.${e}`),
  ...SUPPORTED_AUDIO_EXTS.map((e) => `.${e}`),
  'video/*',
  'audio/*',
].join(',');

export function getExtension(filename: string): string {
  const parts = filename.toLowerCase().split('.');
  return parts.length > 1 ? parts[parts.length - 1] : '';
}

export function detectMediaKind(file: File): 'video' | 'audio' | 'subtitle' | 'unknown' {
  const ext = getExtension(file.name);
  if (SUPPORTED_SUB_EXTS.includes(ext)) return 'subtitle';
  if (file.type.startsWith('audio/') || SUPPORTED_AUDIO_EXTS.includes(ext)) return 'audio';
  if (file.type.startsWith('video/') || SUPPORTED_VIDEO_EXTS.includes(ext)) return 'video';
  return 'unknown';
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  return `${pad(mins)}:${pad(secs)}`;
}

export function formatTimecodeSRT(seconds: number, separator: ',' | '.' = ','): string {
  const clamped = Math.max(0, seconds);
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = Math.floor(clamped % 60);
  const ms = Math.round((clamped - Math.floor(clamped)) * 1000);
  const safeMs = ms >= 1000 ? 999 : ms;
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}${separator}${pad(safeMs, 3)}`;
}

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  return `${value.toFixed(idx >= 2 ? 1 : 0)} ${units[idx]}`;
}

function parseTimestamp(raw: string): number {
  const clean = raw.trim().replace(',', '.');
  const parts = clean.split(':');
  if (parts.length === 3) {
    return (
      parseFloat(parts[0]) * 3600 +
      parseFloat(parts[1]) * 60 +
      parseFloat(parts[2])
    );
  }
  if (parts.length === 2) {
    return parseFloat(parts[0]) * 60 + parseFloat(parts[1]);
  }
  return parseFloat(clean) || 0;
}

export function parseSubtitleFile(content: string, ext: string): SubtitleCue[] {
  const normalized = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  const cues: SubtitleCue[] = [];

  if (ext === 'ass' || ext === 'ssa') {
    const lines = normalized.split('\n');
    for (const line of lines) {
      if (line.startsWith('Dialogue:')) {
        const rest = line.slice(9).trim();
        const fields = rest.split(',');
        if (fields.length >= 10) {
          const start = parseTimestamp(fields[1]);
          const end = parseTimestamp(fields[2]);
          const rawText = fields.slice(9).join(',');
          const text = rawText
            .replace(/\{[^}]*\}/g, '')
            .replace(/\\N/gi, '\n')
            .trim();
          if (text) {
            cues.push({
              id: `sub-${cues.length}-${Math.round(start * 1000)}`,
              startTime: start,
              endTime: Math.max(end, start + 0.5),
              text,
              source: 'imported',
            });
          }
        }
      }
    }
    return cues;
  }

  // SRT / VTT block parsing
  const blocks = normalized
    .replace(/^WEBVTT[^\n]*\n+/, '')
    .split(/\n{2,}/);

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trimEnd());
    const timingLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (timingLineIdx === -1) continue;

    const timingParts = lines[timingLineIdx].split('-->');
    if (timingParts.length < 2) continue;

    const startTime = parseTimestamp(timingParts[0]);
    const endRaw = timingParts[1].trim().split(/\s+/)[0];
    const endTime = parseTimestamp(endRaw);
    const text = lines
      .slice(timingLineIdx + 1)
      .join('\n')
      .replace(/<[^>]+>/g, '')
      .trim();

    if (text && Number.isFinite(startTime) && Number.isFinite(endTime)) {
      cues.push({
        id: `sub-${cues.length}-${Math.round(startTime * 1000)}`,
        startTime,
        endTime: Math.max(endTime, startTime + 0.4),
        text,
        source: 'imported',
      });
    }
  }

  return cues.sort((a, b) => a.startTime - b.startTime);
}

export function exportToSRT(cues: SubtitleCue[]): string {
  return cues
    .slice()
    .sort((a, b) => a.startTime - b.startTime)
    .map(
      (cue, idx) =>
        `${idx + 1}\n${formatTimecodeSRT(cue.startTime, ',')} --> ${formatTimecodeSRT(cue.endTime, ',')}\n${cue.text}`
    )
    .join('\n\n');
}

export function exportToVTT(cues: SubtitleCue[]): string {
  const body = cues
    .slice()
    .sort((a, b) => a.startTime - b.startTime)
    .map(
      (cue) =>
        `${formatTimecodeSRT(cue.startTime, '.')} --> ${formatTimecodeSRT(cue.endTime, '.')}\n${cue.text}`
    )
    .join('\n\n');
  return `WEBVTT\n\n${body}`;
}
