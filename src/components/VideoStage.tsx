import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Camera,
  Captions,
  Check,
  Download,
  FolderOpen,
  FolderPlus,
  ListVideo,
  Loader2,
  Maximize2,
  Minimize2,
  Minus,
  Palette,
  Pause,
  PictureInPicture2,
  Play,
  Repeat,
  RotateCcw,
  RotateCw,
  Scaling,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {computeSvgColorMatrix} from '../data/colorPresets';
import type {
  ABLoopState,
  ColorGradingSettings,
  MediaItem,
  RightPanelTab,
  SubtitleCue,
  SubtitleStyle,
  VideoSizeMode,
} from '../types/player';
import {formatDuration, formatFileSize} from '../utils/subtitleUtils';
import {VintageReelIcon} from './VintageReelIcon';

interface VideoStageProps {
  media: MediaItem | null;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  playbackRate: number;
  isLooping: boolean;
  colorGrading: ColorGradingSettings;
  onSharpnessChange: (sharpness: number) => void;
  activeSubtitles: SubtitleCue[];
  subtitleStyle: SubtitleStyle;
  subtitlesEnabled: boolean;
  bilingualSubtitles: boolean;
  videoSizeMode: VideoSizeMode;
  onVideoSizeModeChange: (mode: VideoSizeMode) => void;
  hasPrev: boolean;
  hasNext: boolean;
  prevTitle?: string;
  nextTitle?: string;
  onPrev: () => void;
  onNext: () => void;
  onMediaEnded: () => void;
  abLoop: ABLoopState;
  onABLoopAction: () => void;
  onClearABLoop: () => void;
  analyserNode: AnalyserNode | null;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onVolumeChange: (val: number) => void;
  onToggleMute: () => void;
  onPlaybackRateChange: (rate: number) => void;
  onToggleLoop: () => void;
  onOpenFilePicker: () => void;
  onOpenFolderPicker: () => void;
  onTimeUpdate: (time: number) => void;
  onDurationChange: (dur: number) => void;
  onPlayStateChange: (playing: boolean) => void;
  onMediaDimensions: (w: number, h: number) => void;
  onMediaError: (message: string) => void;
  mediaError: string | null;
  activeTab: RightPanelTab;
  isPanelOpen: boolean;
  onToggleTab: (tab: RightPanelTab) => void;
  onRegisterSeekHandler?: (handler: ((time: number) => void) | null) => void;
}

export const VideoStage: React.FC<VideoStageProps> = ({
  media,
  videoRef,
  isPlaying,
  currentTime,
  duration,
  volume,
  isMuted,
  playbackRate,
  isLooping,
  colorGrading,
  onSharpnessChange,
  activeSubtitles,
  subtitleStyle,
  subtitlesEnabled,
  bilingualSubtitles,
  videoSizeMode,
  onVideoSizeModeChange,
  hasPrev,
  hasNext,
  prevTitle,
  nextTitle,
  onPrev,
  onNext,
  onMediaEnded,
  abLoop,
  onABLoopAction,
  onClearABLoop,
  analyserNode,
  onTogglePlay,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onPlaybackRateChange,
  onToggleLoop,
  onOpenFilePicker,
  onOpenFolderPicker,
  onTimeUpdate,
  onDurationChange,
  onPlayStateChange,
  onMediaDimensions,
  onMediaError,
  mediaError,
  activeTab,
  isPanelOpen,
  onToggleTab,
  onRegisterSeekHandler,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const sharpenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sizeMenuRef = useRef<HTMLDivElement | null>(null);
  const sharpenMenuRef = useRef<HTMLDivElement | null>(null);
  const spectrumCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [hoverX, setHoverX] = useState(0);
  const [topBarVisible, setTopBarVisible] = useState(false);
  const [bottomBarVisible, setBottomBarVisible] = useState(false);
  const [cursorHidden, setCursorHidden] = useState(false);
  const [snapshotNotice, setSnapshotNotice] = useState<string | null>(null);
  const [volumeOsd, setVolumeOsd] = useState<number | null>(null);
  const [showSizeMenu, setShowSizeMenu] = useState(false);
  const [showSharpenMenu, setShowSharpenMenu] = useState(false);
  const [sharpenWebglReady, setSharpenWebglReady] = useState(false);
  const [altMimeMediaId, setAltMimeMediaId] = useState<string | null>(null);
  const [engineMode, setEngineMode] = useState<'native' | 'mpegts' | 'transcode'>('native');
  const [transcodeOffsetSec, setTranscodeOffsetSec] = useState(0);
  const [transcodeDurationSec, setTranscodeDurationSec] = useState(0);
  const [transcodeGen, setTranscodeGen] = useState(0);
  const [transcodeFailedMediaId, setTranscodeFailedMediaId] = useState<string | null>(null);
  const [mpegtsFailedMediaId, setMpegtsFailedMediaId] = useState<string | null>(null);
  const [mpegtsOffsetSec, setMpegtsOffsetSec] = useState(0);
  const [mpegtsByteOffset, setMpegtsByteOffset] = useState(0);
  const [mpegtsGen, setMpegtsGen] = useState(0);
  const [tsDurationSec, setTsDurationSec] = useState(0);
  const [tsPacketSize, setTsPacketSize] = useState(188);
  const [tsFileSize, setTsFileSize] = useState(0);
  const [ffmpegStatus, setFfmpegStatus] = useState<{
    available: boolean;
    source?: 'bundled' | 'system' | null;
    downloadSizeMb?: number;
  } | null>(null);
  const [installingFfmpeg, setInstallingFfmpeg] = useState(false);
  const [ffmpegProgress, setFfmpegProgress] = useState<{
    percent: number;
    phase?: string;
    bytesDownloaded?: number;
    totalBytes?: number;
  } | null>(null);
  const [ffmpegInstallError, setFfmpegInstallError] = useState<string | null>(null);
  const [viewportWidth, setViewportWidth] = useState(960);
  const mpegtsPlayerRef = useRef<{
    pause: () => void;
    unload: () => void;
    detachMediaElement: () => void;
    destroy: () => void;
  } | null>(null);
  const cursorTimerRef = useRef<number | null>(null);
  const overTopBarRef = useRef(false);
  const overBottomBarRef = useRef(false);
  const volumeOsdTimerRef = useRef<number | null>(null);
  const volumeStateRef = useRef({volume, isMuted});
  volumeStateRef.current = {volume, isMuted};

  const altMimeEligibleExts = new Set([
    'mkv',
    'mov',
    'm4v',
    'mp4',
    'webm',
    'm4a',
    'aac',
    'opus',
  ]);
  const mpegtsExts = new Set(['ts', 'm2ts', 'mts', 'flv']);
  const transcodeFirstExts = new Set([
    'avi',
    'divx',
    'wmv',
    'asf',
    'mpg',
    'mpeg',
    'vob',
    'rmvb',
    'wma',
    'ac3',
    'dts',
    'ape',
    'amr',
  ]);
  const legacyContainerExts = new Set([
    ...mpegtsExts,
    ...transcodeFirstExts,
  ]);
  const mediaExt = (media?.format || '').toLowerCase();
  const isLocalDesktopFile = Boolean(
    media && media.url.startsWith('/__hdplayer_local_file__/')
  );
  const localToken = isLocalDesktopFile && media
    ? media.url.slice('/__hdplayer_local_file__/'.length).split('?')[0]
    : '';
  const desktopBridge = (
    window as Window & {
      hdDesktop?: {
        openExternalPlayer?: (url: string) => Promise<{ok: boolean; error?: string}>;
        minimizeWindow?: () => void;
        quitApp?: () => void;
        getFfmpegStatus?: () => Promise<{
          available: boolean;
          source?: 'bundled' | 'system' | null;
          downloadSizeMb?: number;
        }>;
        installFfmpeg?: () => Promise<{ok: boolean; error?: string}>;
        onFfmpegProgress?: (
          cb: (info: {
            percent: number;
            phase?: string;
            bytesDownloaded?: number;
            totalBytes?: number;
          }) => void
        ) => () => void;
      };
    }
  ).hdDesktop;
  const effectiveMediaSrc = media
    ? engineMode === 'transcode' && localToken
      ? `/__hdplayer_transcode__/${localToken}?start=${transcodeOffsetSec.toFixed(2)}&g=${transcodeGen}`
      : altMimeMediaId === media.id && isLocalDesktopFile
      ? `${media.url}${media.url.includes('?') ? '&' : '?'}altMime=1`
      : media.url
    : '';

  // Query optional FFmpeg codec engine once in Electron desktop mode
  useEffect(() => {
    if (!desktopBridge?.getFfmpegStatus) {
      setFfmpegStatus({available: false});
      return;
    }
    desktopBridge
      .getFfmpegStatus()
      .then((status) => setFfmpegStatus(status || {available: false}))
      .catch(() => setFfmpegStatus({available: false}));
    const unsub = desktopBridge.onFfmpegProgress?.((info) => {
      setFfmpegProgress(info);
    });
    return () => {
      if (typeof unsub === 'function') unsub();
    };
  }, [desktopBridge]);

  const destroyMpegtsPlayer = useCallback(() => {
    const player = mpegtsPlayerRef.current;
    if (player) {
      mpegtsPlayerRef.current = null;
      try {
        player.pause();
        player.unload();
        player.detachMediaElement();
        player.destroy();
      } catch {
        // Ignore teardown errors
      }
    }
  }, []);

  // Select optimal playback engine whenever media changes
  useEffect(() => {
    destroyMpegtsPlayer();
    setTranscodeOffsetSec(0);
    setTranscodeDurationSec(0);
    setMpegtsOffsetSec(0);
    setMpegtsByteOffset(0);
    setTsDurationSec(0);
    setTsFileSize(media?.sizeBytes || 0);
    setTsPacketSize(mediaExt === 'm2ts' || mediaExt === 'mts' ? 192 : 188);
    setFfmpegInstallError(null);
    if (!media) {
      setEngineMode('native');
      return;
    }
    // Prefer FFmpeg remux/transcode for .ts/.m2ts/.mts when available so scrubbing, +10s, and AC-3/MPEG-2 work perfectly
    if (
      mpegtsExts.has(mediaExt) &&
      isLocalDesktopFile &&
      ffmpegStatus?.available &&
      transcodeFailedMediaId !== media.id
    ) {
      setEngineMode('transcode');
      return;
    }
    if (
      mpegtsExts.has(mediaExt) &&
      mpegtsFailedMediaId !== media.id
    ) {
      setEngineMode('mpegts');
      return;
    }
    if (
      transcodeFirstExts.has(mediaExt) &&
      isLocalDesktopFile &&
      ffmpegStatus?.available &&
      transcodeFailedMediaId !== media.id
    ) {
      setEngineMode('transcode');
      return;
    }
    setEngineMode('native');
  }, [
    media?.id,
    media?.sizeBytes,
    mediaExt,
    isLocalDesktopFile,
    ffmpegStatus?.available,
    mpegtsFailedMediaId,
    transcodeFailedMediaId,
    destroyMpegtsPlayer,
  ]);

  // Probe real MPEG-TS duration & packet size for mpegts.js seeking (works even without FFmpeg installed)
  useEffect(() => {
    if (engineMode !== 'mpegts' || !localToken) return;
    let cancelled = false;
    fetch(`/__hdplayer_probe__/${localToken}`, {cache: 'no-store'})
      .then((r) => r.json())
      .then((info) => {
        if (cancelled) return;
        const dur = Number(info?.durationSec) || 0;
        if (dur > 0 && Number.isFinite(dur)) {
          setTsDurationSec(dur);
          onDurationChange(dur);
        }
        if (info?.packetSize === 188 || info?.packetSize === 192) {
          setTsPacketSize(info.packetSize);
        }
        if (Number(info?.fileSize) > 0) {
          setTsFileSize(Number(info.fileSize));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [engineMode, localToken, onDurationChange]);

  // Attach lazy-loaded mpegts.js MSE player for .ts/.m2ts/.mts/.flv files
  useEffect(() => {
    if (engineMode !== 'mpegts' || !media) return;
    const video = videoRef.current;
    if (!video) return;

    let cancelled = false;
    const streamUrl =
      mpegtsByteOffset > 0 && isLocalDesktopFile
        ? `${media.url}${media.url.includes('?') ? '&' : '?'}bstart=${mpegtsByteOffset}&g=${mpegtsGen}`
        : media.url;
    (async () => {
      try {
        const mod = await import('mpegts.js');
        const mpegts = mod.default || mod;
        if (cancelled) return;
        if (!mpegts.isSupported()) {
          throw new Error('MSE không được hỗ trợ cho luồng TS/FLV.');
        }
        destroyMpegtsPlayer();
        const player = mpegts.createPlayer(
          {
            type: mediaExt === 'flv' ? 'flv' : 'mpegts',
            url: streamUrl,
            isLive: false,
            cors: true,
            duration: tsDurationSec > 0 ? Math.round(tsDurationSec * 1000) : undefined,
          },
          {
            enableWorker: false,
            lazyLoad: true,
            lazyLoadMaxDuration: 60,
            autoCleanupSourceBuffer: true,
            accurateSeek: true,
            seekType: 'range',
            enableStashBuffer: true,
            stashInitialSize: 512 * 1024,
          }
        );
        mpegtsPlayerRef.current = player;
        player.on(mpegts.Events.ERROR, () => {
          if (cancelled) return;
          destroyMpegtsPlayer();
          setMpegtsFailedMediaId(media.id);
          if (isLocalDesktopFile && ffmpegStatus?.available) {
            onMediaError('');
            setEngineMode('transcode');
          } else {
            onMediaError(
              `Luồng .${mediaExt.toUpperCase()} dùng codec bên trong (như MPEG-2 hoặc âm thanh AC-3/DTS) mà trình phát nhẹ chưa giải mã được.${
                desktopBridge?.installFfmpeg
                  ? ' Bạn có thể tải bộ giải mã mở rộng (28 MB, 1 lần) ngay bên dưới để phát trực tiếp trong HD Player.'
                  : ' Vui lòng đóng gói lại bản .exe mới để cài bộ giải mã mở rộng hoặc mở bằng Windows Player.'
              }`
            );
          }
        });
        player.attachMediaElement(video);
        player.load();
        const playPromise = player.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => undefined);
        }
      } catch {
        if (cancelled) return;
        setMpegtsFailedMediaId(media.id);
        if (isLocalDesktopFile && ffmpegStatus?.available) {
          onMediaError('');
          setEngineMode('transcode');
        } else {
          onMediaError(
            `Không thể khởi tạo trình giải mã .${mediaExt.toUpperCase()}. Bạn có thể cài bộ giải mã mở rộng hoặc mở bằng Windows Player.`
          );
        }
      }
    })();

    return () => {
      cancelled = true;
      destroyMpegtsPlayer();
    };
  }, [
    engineMode,
    media?.id,
    media?.url,
    mediaExt,
    mpegtsByteOffset,
    mpegtsGen,
    isLocalDesktopFile,
    ffmpegStatus?.available,
    desktopBridge,
    destroyMpegtsPlayer,
    onMediaError,
    videoRef,
  ]);

  // Probe total duration via FFmpeg when playing in transcode streaming mode
  useEffect(() => {
    if (engineMode !== 'transcode' || !localToken) return;
    let cancelled = false;
    fetch(`/__hdplayer_probe__/${localToken}`, {cache: 'no-store'})
      .then((r) => r.json())
      .then((info) => {
        if (cancelled || !info?.ok) return;
        const dur = Number(info.durationSec) || 0;
        if (dur > 0) {
          setTranscodeDurationSec(dur);
          onDurationChange(dur);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [engineMode, localToken, onDurationChange]);

  // Register custom seek handler for App.tsx when in FFmpeg transcode pipe mode or raw MPEG-TS byte-offset mode
  useEffect(() => {
    if (!onRegisterSeekHandler) return;
    if (engineMode === 'transcode') {
      onRegisterSeekHandler((targetTime: number) => {
        const clamped =
          transcodeDurationSec > 0
            ? Math.max(0, Math.min(transcodeDurationSec - 0.5, targetTime))
            : Math.max(0, targetTime);
        setTranscodeOffsetSec(clamped);
        setTranscodeGen((g) => g + 1);
        onTimeUpdate(clamped);
      });
      return () => onRegisterSeekHandler(null);
    }
    if (engineMode === 'mpegts') {
      onRegisterSeekHandler((targetTime: number) => {
        const video = videoRef.current;
        const clamped =
          tsDurationSec > 0
            ? Math.max(0, Math.min(tsDurationSec - 0.5, targetTime))
            : Math.max(0, targetTime);
        const relTime = clamped - mpegtsOffsetSec;
        if (video && relTime >= 0) {
          for (let i = 0; i < video.buffered.length; i++) {
            if (relTime >= video.buffered.start(i) && relTime <= video.buffered.end(i)) {
              video.currentTime = relTime;
              onTimeUpdate(clamped);
              return;
            }
          }
        }
        // Unbuffered jump in raw MPEG-TS without FFmpeg -> packet-aligned byte-offset reload
        const totalSize = tsFileSize || media?.sizeBytes || 0;
        if (isLocalDesktopFile && tsDurationSec > 0 && totalSize > tsPacketSize * 10) {
          const rawOffset = Math.floor((clamped / tsDurationSec) * totalSize);
          const alignedOffset = Math.max(
            0,
            Math.min(
              totalSize - tsPacketSize * 4,
              Math.floor(rawOffset / tsPacketSize) * tsPacketSize
            )
          );
          setMpegtsOffsetSec(clamped);
          setMpegtsByteOffset(alignedOffset);
          setMpegtsGen((g) => g + 1);
          onTimeUpdate(clamped);
        } else if (video) {
          video.currentTime = Math.max(0, relTime);
          onTimeUpdate(clamped);
        }
      });
      return () => onRegisterSeekHandler(null);
    }
    onRegisterSeekHandler(null);
  }, [
    engineMode,
    transcodeDurationSec,
    tsDurationSec,
    tsFileSize,
    tsPacketSize,
    mpegtsOffsetSec,
    media?.sizeBytes,
    isLocalDesktopFile,
    onRegisterSeekHandler,
    onTimeUpdate,
    videoRef,
  ]);

  const handleInstallFfmpeg = useCallback(async () => {
    if (!desktopBridge?.installFfmpeg || installingFfmpeg) return;
    setInstallingFfmpeg(true);
    setFfmpegInstallError(null);
    setFfmpegProgress({percent: 0, phase: 'downloading'});
    try {
      const res = await desktopBridge.installFfmpeg();
      if (!res?.ok) {
        setFfmpegInstallError(res?.error || 'Không thể tải bộ giải mã mở rộng.');
        return;
      }
      setFfmpegStatus({available: true, source: 'bundled'});
      setTranscodeFailedMediaId(null);
      onMediaError('');
      if (media && isLocalDesktopFile) {
        setTranscodeOffsetSec(0);
        setTranscodeGen((g) => g + 1);
        setEngineMode('transcode');
      }
    } finally {
      setInstallingFfmpeg(false);
    }
  }, [desktopBridge, installingFfmpeg, media, isLocalDesktopFile, onMediaError]);

  // Track video viewport width for proportional subtitle scaling (compact window -> 4K fullscreen)
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const updateWidth = () => {
      if (el.clientWidth > 0) setViewportWidth(el.clientWidth);
    };
    updateWidth();
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const subtitleScale = Math.min(1.45, Math.max(0.62, viewportWidth / 960));
  const computedSubFontPx = Math.round(subtitleStyle.fontSize * subtitleScale);

  const colorMatrix = useMemo(
    () => computeSvgColorMatrix(colorGrading),
    [colorGrading]
  );

  const isNeutralColorGrading =
    colorGrading.exposure === 0 &&
    colorGrading.contrast === 0 &&
    colorGrading.saturation === 0 &&
    colorGrading.temperature === 0 &&
    colorGrading.tint === 0 &&
    colorGrading.fade === 0 &&
    colorGrading.shadowsSat === 0 &&
    colorGrading.highlightsSat === 0;

  const sharpenLevel = colorGrading.sharpness ?? 0;
  const sharpenEnabled =
    sharpenLevel > 0 && Boolean(media && media.mediaType === 'video');

  const scheduleFullscreenIdleHide = useCallback(() => {
    if (cursorTimerRef.current) {
      window.clearTimeout(cursorTimerRef.current);
      cursorTimerRef.current = null;
    }
    if (!showSizeMenu && !showSharpenMenu) {
      cursorTimerRef.current = window.setTimeout(() => {
        overTopBarRef.current = false;
        overBottomBarRef.current = false;
        setTopBarVisible(false);
        setBottomBarVisible(false);
        setCursorHidden(true);
      }, 2000);
    }
  }, [showSizeMenu, showSharpenMenu]);

  // Show fullscreen top/bottom toolbars while cursor is over their edge zone; hide immediately on move-away or after 2s idle
  const handleStageMouseMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!isFullscreen) return;
      setCursorHidden(false);

      const rect = e.currentTarget.getBoundingClientRect();
      const yFromTop = e.clientY - rect.top;
      const yFromBottom = rect.bottom - e.clientY;

      const nearTop = overTopBarRef.current || yFromTop <= 58;
      const nearBottom =
        overBottomBarRef.current ||
        showSizeMenu ||
        showSharpenMenu ||
        yFromBottom <= 108;

      setTopBarVisible(nearTop);
      setBottomBarVisible(nearBottom);

      scheduleFullscreenIdleHide();
    },
    [isFullscreen, showSizeMenu, showSharpenMenu, scheduleFullscreenIdleHide]
  );

  const handleStageMouseLeave = useCallback(() => {
    overTopBarRef.current = false;
    overBottomBarRef.current = false;
    if (cursorTimerRef.current) {
      window.clearTimeout(cursorTimerRef.current);
      cursorTimerRef.current = null;
    }
    setTopBarVisible(false);
    if (!showSizeMenu && !showSharpenMenu) {
      setBottomBarVisible(false);
    }
  }, [showSizeMenu, showSharpenMenu]);

  // Manage fullscreen state & close popovers on outside click
  useEffect(() => {
    const onFsChange = () => {
      const fs = Boolean(document.fullscreenElement);
      setIsFullscreen(fs);
      overTopBarRef.current = false;
      overBottomBarRef.current = false;
      setTopBarVisible(false);
      setBottomBarVisible(false);
      setCursorHidden(false);
      if (cursorTimerRef.current) {
        window.clearTimeout(cursorTimerRef.current);
        cursorTimerRef.current = null;
      }
      if (fs) {
        cursorTimerRef.current = window.setTimeout(() => {
          setCursorHidden(true);
        }, 2000);
      }
    };
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (sizeMenuRef.current && !sizeMenuRef.current.contains(target)) {
        setShowSizeMenu(false);
      }
      if (sharpenMenuRef.current && !sharpenMenuRef.current.contains(target)) {
        setShowSharpenMenu(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('mousedown', onDocClick);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('mousedown', onDocClick);
    };
  }, []);

  useEffect(() => {
    if (showSizeMenu || showSharpenMenu) {
      setBottomBarVisible(true);
      setCursorHidden(false);
    }
    return () => {
      if (cursorTimerRef.current) {
        window.clearTimeout(cursorTimerRef.current);
        cursorTimerRef.current = null;
      }
    };
  }, [showSizeMenu, showSharpenMenu]);

  // Keep <video> audio & speed properties synced cleanly with React state
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = volume;
    video.muted = isMuted;
    video.playbackRate = playbackRate;
  }, [videoRef, media?.id, media?.url, volume, isMuted, playbackRate]);

  const hasMediaRef = useRef(Boolean(media));
  hasMediaRef.current = Boolean(media);
  const mediaErrorRef = useRef(mediaError);
  mediaErrorRef.current = mediaError;
  const onVolumeChangeRef = useRef(onVolumeChange);
  onVolumeChangeRef.current = onVolumeChange;

  // Clear volume OSD when switching/closing media or on error, and cancel timer only on unmount
  useEffect(() => {
    if (!media?.id || mediaError) {
      if (volumeOsdTimerRef.current) {
        window.clearTimeout(volumeOsdTimerRef.current);
        volumeOsdTimerRef.current = null;
      }
      setVolumeOsd(null);
    }
  }, [media?.id, mediaError]);

  useEffect(() => {
    return () => {
      if (volumeOsdTimerRef.current) {
        window.clearTimeout(volumeOsdTimerRef.current);
        volumeOsdTimerRef.current = null;
      }
    };
  }, []);

  // Mouse wheel on video viewport adjusts volume smoothly (non-passive to stop page scroll)
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const handleWheel = (e: WheelEvent) => {
      if (!hasMediaRef.current || mediaErrorRef.current) return;
      e.preventDefault();
      if (e.deltaY === 0) return;

      const {volume: curVol, isMuted: curMuted} = volumeStateRef.current;
      const base = curMuted ? 0 : curVol;
      const step = e.deltaY < 0 ? 0.05 : -0.05;
      const next = Math.min(1, Math.max(0, Math.round((base + step) * 100) / 100));

      onVolumeChangeRef.current(next);
      setVolumeOsd(Math.round(next * 100));
      if (volumeOsdTimerRef.current) {
        window.clearTimeout(volumeOsdTimerRef.current);
      }
      volumeOsdTimerRef.current = window.setTimeout(() => {
        volumeOsdTimerRef.current = null;
        setVolumeOsd(null);
      }, 1100);
    };

    viewport.addEventListener('wheel', handleWheel, {passive: false});
    return () => {
      viewport.removeEventListener('wheel', handleWheel);
    };
  }, []);

  const sharpenLevelRef = useRef(sharpenLevel);
  sharpenLevelRef.current = sharpenLevel;
  const redrawSharpenRef = useRef<(() => void) | null>(null);

  // Real-time GPU WebGL 9-tap Contrast-Adaptive Sharpening renderer
  useEffect(() => {
    const canvas = sharpenCanvasRef.current;
    const video = videoRef.current;
    if (!sharpenEnabled || !canvas || !video) {
      setSharpenWebglReady(false);
      redrawSharpenRef.current = null;
      return;
    }

    const gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    if (!gl) {
      setSharpenWebglReady(false);
      redrawSharpenRef.current = null;
      return;
    }

    const vertSrc = `
      attribute vec2 a_pos;
      varying vec2 v_uv;
      void main() {
        v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
        gl_Position = vec4(a_pos, 0.0, 1.0);
      }
    `;

    const fragSrc = `
      precision highp float;
      uniform sampler2D u_tex;
      uniform vec2 u_texel;
      uniform float u_amount;
      varying vec2 v_uv;
      void main() {
        vec3 c  = texture2D(u_tex, v_uv).rgb;
        vec3 n  = texture2D(u_tex, v_uv + vec2(0.0, -u_texel.y)).rgb;
        vec3 s  = texture2D(u_tex, v_uv + vec2(0.0,  u_texel.y)).rgb;
        vec3 e  = texture2D(u_tex, v_uv + vec2( u_texel.x, 0.0)).rgb;
        vec3 w  = texture2D(u_tex, v_uv + vec2(-u_texel.x, 0.0)).rgb;
        vec3 nw = texture2D(u_tex, v_uv + vec2(-u_texel.x, -u_texel.y)).rgb;
        vec3 ne = texture2D(u_tex, v_uv + vec2( u_texel.x, -u_texel.y)).rgb;
        vec3 sw = texture2D(u_tex, v_uv + vec2(-u_texel.x,  u_texel.y)).rgb;
        vec3 se = texture2D(u_tex, v_uv + vec2( u_texel.x,  u_texel.y)).rgb;

        vec3 blur = (n + s + e + w) * 0.175 + (nw + ne + sw + se) * 0.075;
        vec3 minC = min(min(min(n, s), min(e, w)), c);
        vec3 maxC = max(max(max(n, s), max(e, w)), c);
        vec3 detail = c - blur;
        vec3 sharpened = clamp(c + detail * u_amount, minC - 0.09 * u_amount, maxC + 0.09 * u_amount);
        gl_FragColor = vec4(clamp(sharpened, 0.0, 1.0), 1.0);
      }
    `;

    const compileShader = (type: number, source: string) => {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, source);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    };

    const vs = compileShader(gl.VERTEX_SHADER, vertSrc);
    const fs = compileShader(gl.FRAGMENT_SHADER, fragSrc);
    if (!vs || !fs) {
      setSharpenWebglReady(false);
      return;
    }

    const program = gl.createProgram();
    if (!program) {
      setSharpenWebglReady(false);
      return;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      setSharpenWebglReady(false);
      return;
    }

    gl.useProgram(program);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW
    );
    const posLoc = gl.getAttribLocation(program, 'a_pos');
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    const texLoc = gl.getUniformLocation(program, 'u_tex');
    const texelLoc = gl.getUniformLocation(program, 'u_texel');
    const amountLoc = gl.getUniformLocation(program, 'u_amount');
    gl.uniform1i(texLoc, 0);

    let disposed = false;
    let rafId = 0;

    const drawFrame = () => {
      if (disposed) return;
      if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
        const maxDim = 2560;
        const scale =
          video.videoWidth > maxDim ? maxDim / video.videoWidth : 1;
        const w = Math.max(2, Math.round(video.videoWidth * scale));
        const h = Math.max(2, Math.round(video.videoHeight * scale));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          video
        );
        gl.uniform2f(texelLoc, 1 / video.videoWidth, 1 / video.videoHeight);
        gl.uniform1f(amountLoc, (sharpenLevelRef.current / 100) * 2.4);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        setSharpenWebglReady(true);
      }
      if (!video.paused && !video.ended) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    const scheduleRedraw = () => {
      cancelAnimationFrame(rafId);
      drawFrame();
    };

    redrawSharpenRef.current = scheduleRedraw;
    scheduleRedraw();
    video.addEventListener('play', scheduleRedraw);
    video.addEventListener('seeked', scheduleRedraw);
    video.addEventListener('loadeddata', scheduleRedraw);

    return () => {
      disposed = true;
      redrawSharpenRef.current = null;
      cancelAnimationFrame(rafId);
      video.removeEventListener('play', scheduleRedraw);
      video.removeEventListener('seeked', scheduleRedraw);
      video.removeEventListener('loadeddata', scheduleRedraw);
      gl.deleteTexture(tex);
      gl.deleteBuffer(buf);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, [sharpenEnabled, media?.url, videoRef]);

  useEffect(() => {
    if (sharpenEnabled) {
      redrawSharpenRef.current?.();
    }
  }, [sharpenEnabled, sharpenLevel, isPlaying, currentTime]);

  // Real-time audio frequency spectrum visualizer (runs from Web Audio AnalyserNode)
  useEffect(() => {
    const canvas = spectrumCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const bins = analyserNode ? analyserNode.frequencyBinCount : 32;
    const data = new Uint8Array(bins);

    const draw = (time: number) => {
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const accent =
        getComputedStyle(document.documentElement)
          .getPropertyValue('--hd-accent')
          .trim() || '#e59a3c';

      const barCount = 24;
      const barWidth = Math.max(2, (w - (barCount - 1) * 2) / barCount);

      if (analyserNode && isPlaying) {
        analyserNode.getByteFrequencyData(data);
        const step = Math.max(1, Math.floor(bins / barCount));
        for (let i = 0; i < barCount; i++) {
          const val = data[i * step] / 255;
          const barH = Math.max(2, val * (h - 2));
          ctx.fillStyle = accent;
          ctx.globalAlpha = 0.35 + val * 0.65;
          ctx.fillRect(i * (barWidth + 2), h - barH, barWidth, barH);
        }
      } else if (isPlaying && !isMuted && volume > 0) {
        for (let i = 0; i < barCount; i++) {
          const wave =
            0.35 +
            0.45 * Math.abs(Math.sin(time * 0.0055 + i * 0.62)) *
              (0.4 + volume * 0.6);
          const barH = Math.max(3, wave * (h - 3));
          ctx.fillStyle = accent;
          ctx.globalAlpha = 0.4 + wave * 0.45;
          ctx.fillRect(i * (barWidth + 2), h - barH, barWidth, barH);
        }
      } else {
        ctx.fillStyle = accent;
        ctx.globalAlpha = 0.25;
        for (let i = 0; i < barCount; i++) {
          ctx.fillRect(i * (barWidth + 2), h - 3, barWidth, 3);
        }
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [analyserNode, isPlaying, isMuted, volume]);

  const toggleFullscreen = async () => {
    if (!stageRef.current) return;
    if (!document.fullscreenElement) {
      await stageRef.current.requestFullscreen().catch(() => undefined);
    } else {
      await document.exitFullscreen().catch(() => undefined);
    }
  };

  const togglePiP = async () => {
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await video.requestPictureInPicture();
      }
    } catch {
      // Ignore if media has no video track
    }
  };

  const captureGradedSnapshot = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Approximate LUT grading on export canvas (and preserve sharpening if active)
    ctx.filter = `brightness(${1 + colorGrading.exposure / 60}) contrast(${
      1 + colorGrading.contrast / 100
    }) saturate(${Math.max(0, 1 + colorGrading.saturation / 100)})`;
    const sourceEl =
      sharpenEnabled && sharpenWebglReady && sharpenCanvasRef.current
        ? sharpenCanvasRef.current
        : video;
    ctx.drawImage(sourceEl, 0, 0, canvas.width, canvas.height);

    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `hd-player-frame-${Math.floor(currentTime)}s.png`;
      a.click();
      URL.revokeObjectURL(url);
      setSnapshotNotice('Đã lưu ảnh khung hình đã lọc màu');
      window.setTimeout(() => setSnapshotNotice(null), 2400);
    }, 'image/png');
  };

  const aspectMaskHeightPct = useMemo(() => {
    switch (colorGrading.aspectMask) {
      case '2.39:1':
        return 11.5;
      case '1.85:1':
        return 3.5;
      case '4:3':
        return 0;
      default:
        return 0;
    }
  }, [colorGrading.aspectMask]);

  const videoScaleClass = useMemo(() => {
    switch (videoSizeMode) {
      case 'original':
        return 'w-auto h-auto max-w-none max-h-none object-none';
      case 'stretch':
        return 'max-h-full max-w-full h-full w-full object-fill';
      case 'contain':
      default:
        return 'max-h-full max-w-full h-full w-full object-contain';
    }
  }, [videoSizeMode]);

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div
      ref={stageRef}
      data-video-stage="true"
      onMouseMove={handleStageMouseMove}
      onMouseLeave={handleStageMouseLeave}
      onMouseDown={(e) => {
        if (e.button === 1) e.preventDefault();
        if (isFullscreen) {
          setCursorHidden(false);
        }
      }}
      className={`relative overflow-hidden bg-black select-none h-full w-full min-h-0 min-w-0 flex-1 ${
        isFullscreen
          ? cursorHidden && !topBarVisible && !bottomBarVisible
            ? 'block cursor-none'
            : 'block'
          : 'grid grid-rows-[minmax(0,1fr)_auto]'
      }`}
    >
      {/* Hidden SVG Filter Definition for GPU 60fps Video Color LUT */}
      <svg className="absolute h-0 w-0 pointer-events-none" aria-hidden="true">
        <defs>
          <filter id="hd-cinema-lut" colorInterpolationFilters="sRGB">
            <feColorMatrix type="matrix" values={colorMatrix} />
          </filter>
          <filter id="hd-film-grain">
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.82"
              numOctaves="2"
              stitchTiles="stitch"
            />
            <feColorMatrix type="saturate" values="0" />
          </filter>
        </defs>
      </svg>

      {/* Main Viewport Area (Middle-click toggles fullscreen, wheel adjusts volume) */}
      <div
        ref={viewportRef}
        onMouseDown={(e) => {
          if (e.button === 1) e.preventDefault();
        }}
        onAuxClick={(e) => {
          if (e.button === 1) {
            e.preventDefault();
            e.stopPropagation();
            toggleFullscreen();
          }
        }}
        className="relative h-full w-full min-h-0 min-w-0 overflow-hidden bg-[#050608]"
      >
        {!media ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6 py-6 overflow-y-auto bg-[radial-gradient(circle_at_center,rgba(255,255,255,0.035),transparent_60%)]">
            <div className="flex flex-col items-center justify-center max-w-md">
              <VintageReelIcon size={54} className="mb-4 opacity-95" />
              <h2 className="font-display text-lg sm:text-xl font-semibold tracking-tight text-slate-100 [text-wrap:balance]">
                Kéo thả video hoặc âm thanh để phát
              </h2>
              <div className="mt-5 flex items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={onOpenFilePicker}
                  style={{
                    backgroundColor: 'var(--hd-accent)',
                    color: 'var(--hd-accent-contrast)',
                    borderRadius: 'var(--hd-radius)',
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-transform active:scale-[0.98] hover:brightness-110 cursor-pointer"
                >
                  <FolderOpen className="h-4 w-4" />
                  Mở tệp
                </button>
                <button
                  type="button"
                  onClick={onOpenFolderPicker}
                  style={{borderRadius: 'var(--hd-radius)'}}
                  className="inline-flex items-center gap-1.5 border border-white/12 bg-white/5 px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-200 whitespace-nowrap shrink-0 hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <FolderPlus className="h-4 w-4" />
                  Thư mục
                </button>
              </div>
              <p className="mt-4 text-[11px] text-slate-500 font-mono-tabular">
                MP4 · MKV · WebM · MOV · AVI · MP3 · FLAC · WAV · SRT · VTT
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* Graded Video Element (absolute inset-0 prevents intrinsic video size from pushing toolbar off-screen) */}
            <div className="absolute inset-0 flex items-center justify-center overflow-hidden">
              <video
                ref={videoRef}
                src={engineMode === 'mpegts' ? undefined : effectiveMediaSrc}
                autoPlay
                preload="auto"
                loop={engineMode === 'transcode' ? false : isLooping}
                playsInline
                crossOrigin="anonymous"
                onClick={onTogglePlay}
                onDoubleClick={toggleFullscreen}
                onEnded={() => {
                  if (engineMode === 'transcode' && isLooping) {
                    setTranscodeOffsetSec(0);
                    setTranscodeGen((g) => g + 1);
                    onTimeUpdate(0);
                    return;
                  }
                  onMediaEnded();
                }}
                onTimeUpdate={(e) => {
                  const t = e.currentTarget.currentTime;
                  if (engineMode === 'transcode') {
                    onTimeUpdate(transcodeOffsetSec + t);
                  } else if (engineMode === 'mpegts') {
                    onTimeUpdate(mpegtsOffsetSec + t);
                  } else {
                    onTimeUpdate(t);
                  }
                }}
                onLoadStart={(e) => {
                  const v = e.currentTarget;
                  v.volume = volume;
                  v.muted = isMuted;
                  v.playbackRate = playbackRate;
                }}
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  if (engineMode === 'transcode') {
                    if (transcodeDurationSec > 0) {
                      onDurationChange(transcodeDurationSec);
                    }
                  } else if (engineMode === 'mpegts') {
                    if (tsDurationSec > 0) {
                      onDurationChange(tsDurationSec);
                    } else if (Number.isFinite(v.duration) && v.duration > 0) {
                      onDurationChange(v.duration);
                    }
                  } else if (Number.isFinite(v.duration) && v.duration > 0) {
                    onDurationChange(v.duration);
                  }
                  onMediaDimensions(v.videoWidth, v.videoHeight);
                  v.volume = volume;
                  v.muted = isMuted;
                  v.playbackRate = playbackRate;
                }}
                onPlay={() => onPlayStateChange(true)}
                onPause={() => onPlayStateChange(false)}
                onError={(e) => {
                  if (engineMode === 'mpegts') {
                    return;
                  }
                  const err = e.currentTarget.error;
                  const canRetryAltMime =
                    engineMode === 'native' &&
                    isLocalDesktopFile &&
                    altMimeMediaId !== media.id &&
                    altMimeEligibleExts.has(mediaExt) &&
                    (err?.code === 3 || err?.code === 4);

                  if (canRetryAltMime) {
                    setAltMimeMediaId(media.id);
                    return;
                  }

                  const canFallbackTranscode =
                    engineMode === 'native' &&
                    isLocalDesktopFile &&
                    Boolean(ffmpegStatus?.available) &&
                    transcodeFailedMediaId !== media.id;

                  if (canFallbackTranscode) {
                    onMediaError('');
                    setEngineMode('transcode');
                    return;
                  }

                  if (engineMode === 'transcode') {
                    setTranscodeFailedMediaId(media.id);
                  }

                  const extLabel = mediaExt ? `.${mediaExt.toUpperCase()}` : 'này';
                  let reason = '';
                  if (legacyContainerExts.has(mediaExt)) {
                    reason = `Định dạng ${extLabel} dùng bộ giải mã cũ (như Xvid/DivX/MPEG-2/VC-1/AC-3/DTS) mà nhân trình phát Chromium không tích hợp sẵn.`;
                  } else if (mediaExt === 'mkv' || mediaExt === 'mov' || mediaExt === 'mp4') {
                    reason = `Tệp ${extLabel} có thể chứa luồng hình HEVC (H.265) / ProRes / 10-bit hoặc âm thanh AC-3/DTS chưa được Windows hỗ trợ sẵn.`;
                  } else if (err?.code === 2) {
                    reason = 'Lỗi đọc tệp từ ổ đĩa hoặc tệp bị khóa / di chuyển.';
                  } else {
                    reason = `Trình giải mã hệ thống chưa hỗ trợ codec bên trong tệp ${extLabel} (mã lỗi ${err?.code ?? '?'}).`;
                  }
                  const hint =
                    isLocalDesktopFile &&
                    !ffmpegStatus?.available &&
                    desktopBridge?.installFfmpeg
                      ? ' Bấm "Tải bộ giải mã mở rộng" bên dưới (28 MB, chỉ tải 1 lần) để phát trực tiếp trong HD Player.'
                      : isLocalDesktopFile && !ffmpegStatus?.available
                      ? ' Hãy đóng gói lại bản .exe mới (v2.1.0) để bật bộ giải mã mở rộng cho AVI/WMV/MPEG-2/AC-3.'
                      : ' Bạn có thể mở bằng trình phát mặc định của Windows.';
                  onMediaError(`${reason}${hint}`);
                }}
                style={{
                  filter: isNeutralColorGrading ? 'none' : 'url(#hd-cinema-lut)',
                }}
                className={`${videoScaleClass} cursor-pointer transition-opacity ${
                  media.mediaType === 'audio'
                    ? 'opacity-0 pointer-events-none'
                    : sharpenEnabled && sharpenWebglReady
                    ? 'opacity-0'
                    : 'opacity-100'
                }`}
              />
            </div>

            {/* Real-time WebGL Sharpened Video Output Layer */}
            {sharpenEnabled && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden">
                <canvas
                  ref={sharpenCanvasRef}
                  style={{filter: 'url(#hd-cinema-lut)'}}
                  className={videoScaleClass}
                />
              </div>
            )}

            {/* Audio-Only Studio Turntable / Film Reel Stage */}
            {media.mediaType === 'audio' && (
              <div
                onClick={onTogglePlay}
                className="absolute inset-0 flex flex-col items-center justify-center px-6 py-4 text-center cursor-pointer"
              >
                <VintageReelIcon size={120} spinning={isPlaying} className="shadow-2xl mb-4" />
                <p className="font-display text-base sm:text-lg font-semibold text-slate-100 max-w-md truncate">
                  {media.name}
                </p>
                <p className="mt-1 text-xs text-slate-400 font-mono-tabular">
                  {media.format.toUpperCase()} · {formatFileSize(media.sizeBytes)} · Âm thanh Offline
                </p>
              </div>
            )}

            {/* Vignette Overlay */}
            {colorGrading.vignette > 0 && media.mediaType === 'video' && (
              <div
                className="pointer-events-none absolute inset-0"
                style={{
                  background: `radial-gradient(circle at center, transparent ${
                    75 - colorGrading.vignette * 0.45
                  }%, rgba(0, 0, 0, ${Math.min(
                    0.92,
                    colorGrading.vignette / 95
                  )}) 100%)`,
                }}
              />
            )}

            {/* 35mm Film Grain Overlay */}
            {colorGrading.grain > 0 && media.mediaType === 'video' && (
              <div
                className="pointer-events-none absolute inset-0 mix-blend-overlay"
                style={{
                  filter: 'url(#hd-film-grain)',
                  opacity: colorGrading.grain / 120,
                }}
              />
            )}

            {/* Cinema Aspect Ratio Letterbox Bars */}
            {aspectMaskHeightPct > 0 && (
              <>
                <div
                  style={{height: `${aspectMaskHeightPct}%`}}
                  className="pointer-events-none absolute top-0 left-0 right-0 bg-black transition-all duration-200"
                />
                <div
                  style={{height: `${aspectMaskHeightPct}%`}}
                  className="pointer-events-none absolute bottom-0 left-0 right-0 bg-black transition-all duration-200"
                />
              </>
            )}

            {/* Side Pillarboxes for 4:3 Classic Mask */}
            {colorGrading.aspectMask === '4:3' && (
              <>
                <div className="pointer-events-none absolute top-0 bottom-0 left-0 w-[12%] bg-black" />
                <div className="pointer-events-none absolute top-0 bottom-0 right-0 w-[12%] bg-black" />
              </>
            )}

            {/* Fullscreen Top Toolbar (matches windowed header + window minimize / exit fullscreen / quit app; hides immediately on mouse leave) */}
            {isFullscreen && (
              <div
                style={{backgroundColor: 'rgba(8, 10, 14, 0.84)'}}
                onMouseEnter={() => {
                  overTopBarRef.current = true;
                  setTopBarVisible(true);
                  setCursorHidden(false);
                  scheduleFullscreenIdleHide();
                }}
                onMouseLeave={() => {
                  overTopBarRef.current = false;
                  setTopBarVisible(false);
                }}
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                className={`absolute top-0 left-0 right-0 z-30 flex items-center justify-between gap-3 border-b border-white/10 px-3 py-1.5 shadow-xl transition-[opacity,transform] duration-150 ${
                  topBarVisible
                    ? 'opacity-100 translate-y-0 pointer-events-auto'
                    : 'opacity-0 -translate-y-full pointer-events-none'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <VintageReelIcon size={20} className="shrink-0" />
                  <span
                    title={media.name}
                    className="font-display truncate text-xs sm:text-[13px] font-semibold tracking-tight text-slate-100"
                  >
                    {media.name}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={onOpenFilePicker}
                    style={{
                      backgroundColor: 'var(--hd-accent)',
                      color: 'var(--hd-accent-contrast)',
                      borderRadius: 'var(--hd-radius)',
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold whitespace-nowrap shrink-0 hover:brightness-110 transition cursor-pointer"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span>Mở tệp</span>
                  </button>

                  <div className="h-4 w-px shrink-0 bg-white/15 mx-0.5" />

                  {desktopBridge?.minimizeWindow && (
                    <button
                      type="button"
                      onClick={() => desktopBridge.minimizeWindow?.()}
                      title="Thu nhỏ xuống thanh tác vụ"
                      aria-label="Thu nhỏ xuống thanh tác vụ"
                      className="flex h-7 w-8 shrink-0 items-center justify-center rounded-md text-slate-200 hover:bg-white/15 transition cursor-pointer"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={toggleFullscreen}
                    title="Thoát toàn màn hình (F / Esc)"
                    aria-label="Thoát toàn màn hình"
                    className="flex h-7 w-8 shrink-0 items-center justify-center rounded-md text-slate-200 hover:bg-white/15 transition cursor-pointer"
                  >
                    <Minimize2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (desktopBridge?.quitApp) {
                        desktopBridge.quitApp();
                      } else {
                        window.close();
                      }
                    }}
                    title="Tắt hẳn phần mềm"
                    aria-label="Tắt hẳn phần mềm"
                    className="flex h-7 w-8 shrink-0 items-center justify-center rounded-md text-slate-200 hover:bg-rose-600 hover:text-white transition cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}

            {/* Mouse Wheel Volume OSD Indicator */}
            {volumeOsd !== null && (
              <div
                className={`pointer-events-none absolute left-1/2 -translate-x-1/2 z-30 flex items-center gap-2.5 rounded-xl border border-white/15 bg-black/82 px-3.5 py-2 text-xs font-mono-tabular text-white shadow-xl transition-[top,opacity] duration-150 ${
                  isFullscreen && topBarVisible ? 'top-14' : 'top-5'
                }`}
              >
                {volumeOsd === 0 ? (
                  <VolumeX className="h-4 w-4 text-rose-400" />
                ) : (
                  <Volume2 className="h-4 w-4 text-[var(--hd-accent)]" />
                )}
                <div className="h-1.5 w-24 rounded-full bg-white/20 overflow-hidden">
                  <div
                    style={{
                      width: `${volumeOsd}%`,
                      backgroundColor: 'var(--hd-accent)',
                    }}
                    className="h-full rounded-full transition-all duration-75"
                  />
                </div>
                <span className="w-9 text-right">{volumeOsd}%</span>
              </div>
            )}

            {/* Cinema-Grade Single & Bilingual Subtitle Overlay (no backdrop-filter so hardware video overlay stays locked at 60fps) */}
            {subtitlesEnabled && activeSubtitles.length > 0 && (
              <div
                style={{
                  bottom: `${
                    isFullscreen
                      ? bottomBarVisible
                        ? Math.max(subtitleStyle.bottomOffset + 11, 14)
                        : Math.max(subtitleStyle.bottomOffset - 1, 4)
                      : Math.max(subtitleStyle.bottomOffset - 2, 3)
                  }%`,
                  contain: 'layout style',
                }}
                className="pointer-events-none absolute left-0 right-0 z-20 flex flex-col items-center gap-1.5 px-[6%] transition-[bottom] duration-150"
              >
                {activeSubtitles.map((cue) => {
                  const hasTranslation = Boolean(
                    cue.originalText && cue.originalText !== cue.text
                  );
                  const showBilingual = bilingualSubtitles && hasTranslation;
                  const bgAlpha = Math.min(0.92, Math.max(0, subtitleStyle.bgOpacity));
                  const origAlpha = Math.min(0.84, bgAlpha * 0.85);
                  const weightValue =
                    subtitleStyle.fontWeight === 'bold'
                      ? 700
                      : subtitleStyle.fontWeight === 'semibold'
                      ? 600
                      : 500;
                  const getShadow = (alpha: number) =>
                    alpha >= 0.4
                      ? '0 1px 2px rgba(0,0,0,0.85)'
                      : '0 1px 2px rgba(0,0,0,0.98), 0 0 6px rgba(0,0,0,0.92), 0 2px 10px rgba(0,0,0,0.82)';

                  return (
                    <div
                      key={cue.id}
                      className="flex flex-col items-center gap-1 max-w-[min(86%,860px)] text-center"
                    >
                      {showBilingual && (
                        <div
                          style={{
                            fontSize: `${Math.max(12, Math.round(computedSubFontPx * 0.78))}px`,
                            color: 'rgba(241, 245, 249, 0.92)',
                            backgroundColor:
                              origAlpha > 0 ? `rgba(6, 8, 12, ${origAlpha})` : 'transparent',
                            textShadow: getShadow(origAlpha),
                            fontWeight: 500,
                          }}
                          className={`leading-[1.32] whitespace-pre-line [text-wrap:balance] ${
                            origAlpha > 0 ? 'rounded-md px-2.5 py-0.5' : 'px-1'
                          }`}
                        >
                          {cue.originalText}
                        </div>
                      )}
                      <div
                        style={{
                          fontSize: `${Math.max(13, computedSubFontPx)}px`,
                          color: subtitleStyle.textColor,
                          backgroundColor:
                            bgAlpha > 0 ? `rgba(6, 8, 12, ${bgAlpha})` : 'transparent',
                          textShadow: getShadow(bgAlpha),
                          fontWeight: weightValue,
                        }}
                        className={`leading-[1.32] tracking-[0.005em] whitespace-pre-line [text-wrap:balance] ${
                          bgAlpha > 0 ? 'rounded-md px-3 py-1' : 'px-1'
                        }`}
                      >
                        {cue.text}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Error Overlay if unsupported codec */}
            {mediaError && (
              <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/85 p-6">
                <div className="max-w-md rounded-xl border border-rose-500/30 bg-[#14171f] p-5 text-center">
                  <p className="text-sm font-semibold text-rose-300">
                    Không thể phát định dạng này
                  </p>
                  <p className="mt-2 text-xs leading-relaxed text-slate-300">
                    {mediaError}
                  </p>
                  {installingFfmpeg && ffmpegProgress && (
                    <div className="mt-3 space-y-1.5 text-left">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                        <div
                          style={{
                            width: `${Math.min(100, Math.max(2, ffmpegProgress.percent))}%`,
                            backgroundColor: 'var(--hd-accent)',
                          }}
                          className="h-full transition-all duration-150"
                        />
                      </div>
                      <p className="text-[11px] font-mono-tabular text-slate-300 text-center">
                        {ffmpegProgress.phase === 'verifying'
                          ? 'Đang kiểm tra tệp giải nén...'
                          : `Đang tải bộ giải mã mở rộng: ${ffmpegProgress.percent}%`}
                      </p>
                    </div>
                  )}
                  {ffmpegInstallError && (
                    <p className="mt-2 text-[11px] text-rose-300">{ffmpegInstallError}</p>
                  )}
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    {isLocalDesktopFile &&
                      !ffmpegStatus?.available &&
                      desktopBridge?.installFfmpeg && (
                        <button
                          type="button"
                          disabled={installingFfmpeg}
                          onClick={handleInstallFfmpeg}
                          style={{
                            backgroundColor: 'var(--hd-accent)',
                            color: 'var(--hd-accent-contrast)',
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold hover:brightness-110 disabled:opacity-50 cursor-pointer"
                        >
                          {installingFfmpeg ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Download className="h-3.5 w-3.5" />
                          )}
                          <span>
                            Tải bộ giải mã mở rộng ({ffmpegStatus?.downloadSizeMb || 28.2} MB)
                          </span>
                        </button>
                      )}
                    {isLocalDesktopFile && desktopBridge?.openExternalPlayer && (
                      <button
                        type="button"
                        onClick={() => {
                          if (media) {
                            desktopBridge
                              .openExternalPlayer?.(media.url)
                              .catch(() => undefined);
                          }
                        }}
                        className="rounded-lg bg-white/10 px-4 py-2 text-xs font-medium text-white hover:bg-white/15 cursor-pointer"
                      >
                        Mở bằng Windows Player
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onOpenFilePicker}
                      className="rounded-lg bg-white/10 px-4 py-2 text-xs font-medium text-white hover:bg-white/15 cursor-pointer"
                    >
                      Chọn tệp khác
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Snapshot Saved Feedback */}
            {snapshotNotice && (
              <div className="absolute top-4 right-4 z-30 rounded-lg border border-white/15 bg-black/85 px-3 py-1.5 text-xs font-medium text-slate-100">
                {snapshotNotice}
              </div>
            )}
          </>
        )}
      </div>

      {/* Transport & Scrubber Bar */}
      <div
        onMouseEnter={() => {
          if (isFullscreen) {
            overBottomBarRef.current = true;
            setBottomBarVisible(true);
            setCursorHidden(false);
            scheduleFullscreenIdleHide();
          }
        }}
        onMouseLeave={() => {
          if (isFullscreen) {
            overBottomBarRef.current = false;
            if (!showSizeMenu && !showSharpenMenu) {
              setBottomBarVisible(false);
            }
          }
        }}
        style={
          isFullscreen
            ? ({
                backgroundColor: 'rgba(8, 10, 14, 0.56)',
                '--hd-text-primary': '#f8fafc',
                '--hd-text-secondary': '#e2e8f0',
                '--hd-text-muted': '#94a3b8',
              } as React.CSSProperties)
            : undefined
        }
        className={
          isFullscreen
            ? `@container absolute bottom-3 left-1/2 -translate-x-1/2 z-30 w-[min(860px,calc(100%-24px))] rounded-xl border border-white/15 backdrop-blur-xl px-3 py-2 shadow-2xl transition-[opacity,transform] duration-150 ${
                !bottomBarVisible
                  ? 'opacity-0 translate-y-3 pointer-events-none'
                  : media
                  ? 'opacity-100 translate-y-0'
                  : 'opacity-50 translate-y-0 pointer-events-none'
              }`
            : `@container relative shrink-0 border-t border-[var(--hd-border)] bg-[var(--hd-bg-surface)] px-2.5 @[600px]:px-3.5 pt-2.5 pb-1.5 transition-opacity duration-200`
        }
      >
        {/* Interactive Timeline Scrubber (Flush top edge in windowed mode) */}
        <div
          className={`group flex items-center ${
            media ? 'cursor-pointer' : 'opacity-40 pointer-events-none'
          } ${
            isFullscreen
              ? 'relative h-3.5'
              : 'absolute -top-[7px] left-0 right-0 h-3.5 z-20'
          }`}
          onMouseMove={(e) => {
            if (!duration) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
            setHoverTime(ratio * duration);
            setHoverX(e.clientX - rect.left);
          }}
          onMouseLeave={() => setHoverTime(null)}
          onClick={(e) => {
            if (!Number.isFinite(duration) || duration <= 0) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
            onSeek(ratio * duration);
          }}
        >
          <div
            className={`relative w-full overflow-hidden transition-all ${
              isFullscreen
                ? 'h-1 rounded-full bg-white/20 group-hover:h-1.5'
                : 'h-[3px] bg-white/10 group-hover:h-[5px]'
            }`}
          >
            {/* Highlighted A-B Loop Region */}
            {duration > 0 && abLoop.pointA !== null && abLoop.pointB !== null && (
              <div
                style={{
                  left: `${(abLoop.pointA / duration) * 100}%`,
                  width: `${Math.max(0.5, ((abLoop.pointB - abLoop.pointA) / duration) * 100)}%`,
                }}
                className="absolute top-0 bottom-0 bg-emerald-400/45"
              />
            )}
            <div
              style={{
                width: `${progressPct}%`,
                backgroundColor: 'var(--hd-accent)',
              }}
              className="relative h-full"
            />
          </div>

          {/* Hover Scrubber Handle Dot */}
          {media && duration > 0 && (
            <div
              style={{
                left: `${progressPct}%`,
                backgroundColor: 'var(--hd-accent)',
              }}
              className="pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 h-2.5 w-2.5 rounded-full shadow-md scale-0 group-hover:scale-100 transition-transform"
            />
          )}

          {/* A / B Pin Markers on Scrubber */}
          {duration > 0 && abLoop.pointA !== null && (
            <div
              style={{left: `${(abLoop.pointA / duration) * 100}%`}}
              className="pointer-events-none absolute top-0.5 bottom-0.5 w-0.5 bg-emerald-400"
              title={`Điểm A: ${formatDuration(abLoop.pointA)}`}
            />
          )}
          {duration > 0 && abLoop.pointB !== null && (
            <div
              style={{left: `${(abLoop.pointB / duration) * 100}%`}}
              className="pointer-events-none absolute top-0.5 bottom-0.5 w-0.5 bg-emerald-400"
              title={`Điểm B: ${formatDuration(abLoop.pointB)}`}
            />
          )}

          {hoverTime !== null && (
            <div
              style={{left: `${hoverX}px`}}
              className="pointer-events-none absolute -top-7 -translate-x-1/2 rounded-md bg-black/90 px-2 py-0.5 text-[11px] font-mono-tabular text-white border border-white/15 shadow-lg"
            >
              {formatDuration(hoverTime)}
            </div>
          )}
        </div>

        {/* Clean Control Buttons Row */}
        <div
          className={`flex items-center justify-between gap-2 min-w-0 ${
            isFullscreen ? 'mt-1' : ''
          }`}
        >
          {/* Left: Open File (windowed) + Back, Play, Next, Seek & Timecode */}
          <div className="flex items-center gap-0.5 @[560px]:gap-1 min-w-0">
            {!isFullscreen && (
              <div className="flex items-center pr-1.5 mr-0.5 border-r border-[var(--hd-border)] shrink-0">
                <button
                  type="button"
                  onClick={onOpenFilePicker}
                  title="Mở tệp video hoặc âm thanh (Ctrl+O)"
                  style={{
                    backgroundColor: 'var(--hd-accent)',
                    color: 'var(--hd-accent-contrast)',
                  }}
                  className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold whitespace-nowrap shrink-0 hover:brightness-110 transition cursor-pointer"
                >
                  <FolderOpen className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden @[480px]:inline">Mở tệp</span>
                </button>
              </div>
            )}

            <div
              className={`flex items-center gap-0.5 @[560px]:gap-1 min-w-0 ${
                !media ? 'opacity-45 pointer-events-none' : ''
              }`}
            >
            <button
              type="button"
              onClick={onPrev}
              disabled={!hasPrev}
              title={prevTitle ? `Video trước: ${prevTitle}` : 'Video trước (PageUp)'}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--hd-text-secondary)] hover:bg-white/10 hover:text-[var(--hd-text-primary)] disabled:opacity-30 disabled:pointer-events-none transition cursor-pointer shrink-0"
            >
              <SkipBack className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              title="Phát / Tạm dừng (Space)"
              style={{
                backgroundColor: 'var(--hd-accent)',
                color: 'var(--hd-accent-contrast)',
              }}
              className="flex h-7 w-7 items-center justify-center rounded-lg hover:brightness-110 transition cursor-pointer shrink-0"
            >
              {isPlaying ? (
                <Pause className="h-3.5 w-3.5" />
              ) : (
                <Play className="h-3.5 w-3.5 ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              disabled={!hasNext}
              title={nextTitle ? `Video tiếp theo: ${nextTitle}` : 'Video tiếp theo (PageDown)'}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--hd-text-secondary)] hover:bg-white/10 hover:text-[var(--hd-text-primary)] disabled:opacity-30 disabled:pointer-events-none transition cursor-pointer shrink-0"
            >
              <SkipForward className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => onSeek(Math.max(0, currentTime - 10))}
              title="Lùi 10 giây (J)"
              className="hidden @[720px]:flex h-7 w-7 items-center justify-center rounded-lg text-[var(--hd-text-secondary)] hover:bg-white/10 hover:text-[var(--hd-text-primary)] transition cursor-pointer shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() =>
                onSeek(
                  Number.isFinite(duration) && duration > 0
                    ? Math.min(duration, currentTime + 10)
                    : currentTime + 10
                )
              }
              title="Tới 10 giây (L)"
              className="hidden @[720px]:flex h-7 w-7 items-center justify-center rounded-lg text-[var(--hd-text-secondary)] hover:bg-white/10 hover:text-[var(--hd-text-primary)] transition cursor-pointer shrink-0"
            >
              <RotateCw className="h-3.5 w-3.5" />
            </button>

            <span
              className={`ml-0.5 @[560px]:ml-1 font-mono-tabular text-[var(--hd-text-secondary)] whitespace-nowrap ${
                isFullscreen ? 'text-[11px]' : 'text-[11px] @[640px]:text-xs'
              }`}
            >
              <span className="text-[var(--hd-text-primary)] font-medium">
                {formatDuration(currentTime)}
              </span>{' '}
              / {formatDuration(duration)}
            </span>

            {/* Volume + Audio Spectrum */}
            <div
              className={`hidden @[380px]:flex items-center border-l shrink-0 ${
                isFullscreen
                  ? 'gap-1 ml-1 pl-1 border-white/15'
                  : 'gap-1 @[560px]:gap-1.5 ml-1 @[560px]:ml-1.5 pl-1 @[560px]:pl-1.5 border-[var(--hd-border)]'
              }`}
            >
              <button
                type="button"
                onClick={onToggleMute}
                title="Tắt / Bật tiếng (M)"
                className={`flex items-center justify-center rounded-lg text-[var(--hd-text-secondary)] hover:bg-white/10 hover:text-[var(--hd-text-primary)] transition cursor-pointer shrink-0 ${
                  isFullscreen ? 'h-7 w-7' : 'h-7 w-7 @[640px]:h-8 @[640px]:w-8'
                }`}
              >
                {isMuted || volume === 0 ? (
                  <VolumeX className={isFullscreen ? 'h-3.5 w-3.5' : 'h-3.5 w-3.5 @[640px]:h-4 @[640px]:w-4'} />
                ) : (
                  <Volume2 className={isFullscreen ? 'h-3.5 w-3.5' : 'h-3.5 w-3.5 @[640px]:h-4 @[640px]:w-4'} />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={isMuted ? 0 : volume}
                onChange={(e) => {
                  onVolumeChange(parseFloat(e.target.value));
                  if (isFullscreen) scheduleFullscreenIdleHide();
                }}
                aria-label="Âm lượng"
                className={`hd-slider ${
                  isFullscreen ? 'w-12 @[560px]:w-14' : 'w-10 @[480px]:w-14 @[680px]:w-20'
                }`}
              />
              {!isFullscreen && (
                <canvas
                  ref={spectrumCanvasRef}
                  width={72}
                  height={16}
                  className="hidden @[1120px]:block rounded opacity-85"
                  aria-label="Phổ tần âm thanh thời gian thực"
                />
              )}
            </div>
            </div>
          </div>

          {/* Right: Streamlined Media Utilities + Inspector Tabs */}
          <div className="flex items-center gap-1 ml-auto min-w-0 shrink-0">
            <div
              className={`flex items-center gap-0.5 shrink-0 ${
                !media ? 'opacity-40 pointer-events-none' : ''
              }`}
            >
            {/* A-B Loop Control (flat minimal) */}
            <div className="hidden @[500px]:flex items-center rounded-lg overflow-hidden shrink-0">
              <button
                type="button"
                onClick={onABLoopAction}
                title={
                  abLoop.pointA === null
                    ? 'Đặt điểm A (phím [ )'
                    : abLoop.pointB === null
                    ? 'Đặt điểm B và lặp đoạn A-B (phím ] )'
                    : 'Đang lặp A-B — Nhấn để tắt (phím \\ )'
                }
                className={`flex items-center gap-1 px-1.5 h-7 rounded-lg text-[11px] font-mono-tabular whitespace-nowrap transition cursor-pointer ${
                  abLoop.enabled
                    ? 'bg-emerald-500/20 text-emerald-300 font-semibold'
                    : abLoop.pointA !== null
                    ? 'bg-[var(--hd-accent-soft)] text-[var(--hd-accent)] font-semibold'
                    : 'text-[var(--hd-text-secondary)] hover:bg-white/10 hover:text-[var(--hd-text-primary)]'
                }`}
              >
                {abLoop.pointA === null && 'A-B'}
                {abLoop.pointA !== null && abLoop.pointB === null && (
                  <span>A {formatDuration(abLoop.pointA)}</span>
                )}
                {abLoop.pointA !== null && abLoop.pointB !== null && (
                  <span>
                    {formatDuration(abLoop.pointA)}–{formatDuration(abLoop.pointB)}
                  </span>
                )}
              </button>
              {abLoop.pointA !== null && (
                <button
                  type="button"
                  onClick={onClearABLoop}
                  title="Xóa lặp đoạn A-B"
                  className="flex h-7 w-5 items-center justify-center text-[var(--hd-text-muted)] hover:text-rose-400 transition cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <select
              value={playbackRate}
              onChange={(e) => onPlaybackRateChange(parseFloat(e.target.value))}
              aria-label="Tốc độ phát"
              className="h-7 rounded-lg bg-transparent hover:bg-white/10 px-1 font-mono-tabular text-[11px] text-[var(--hd-text-secondary)] hover:text-[var(--hd-text-primary)] outline-none cursor-pointer shrink-0 transition"
            >
              <option value={0.5} className="bg-[#10131a] text-slate-100">0.5x</option>
              <option value={0.75} className="bg-[#10131a] text-slate-100">0.75x</option>
              <option value={1} className="bg-[#10131a] text-slate-100">1.0x</option>
              <option value={1.25} className="bg-[#10131a] text-slate-100">1.25x</option>
              <option value={1.5} className="bg-[#10131a] text-slate-100">1.5x</option>
              <option value={2} className="bg-[#10131a] text-slate-100">2.0x</option>
            </select>

            {/* Video Size / Aspect Scaling Menu (3 choices) */}
            <div ref={sizeMenuRef} className="relative shrink-0">
              <button
                type="button"
                onClick={() => setShowSizeMenu((v) => !v)}
                title="Kích cỡ hiển thị video"
                className={`flex h-7 items-center gap-1 rounded-lg px-1.5 text-[11px] font-medium whitespace-nowrap transition cursor-pointer ${
                  showSizeMenu || videoSizeMode !== 'contain'
                    ? 'bg-[var(--hd-accent-soft)] text-[var(--hd-accent)]'
                    : 'text-[var(--hd-text-secondary)] hover:bg-white/10 hover:text-[var(--hd-text-primary)]'
                }`}
              >
                <Scaling className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden @[1040px]:inline">
                  {videoSizeMode === 'original'
                    ? 'Gốc'
                    : videoSizeMode === 'stretch'
                    ? 'Giãn'
                    : 'Vừa'}
                </span>
              </button>

              {showSizeMenu && (
                <div className="absolute bottom-full right-0 mb-2 z-40 w-52 max-w-[calc(100vw-24px)] rounded-xl border border-[var(--hd-border-strong)] bg-[var(--hd-bg-surface)]/95 backdrop-blur-md p-1.5 shadow-2xl">
                  <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--hd-text-muted)]">
                    Kích cỡ video
                  </div>
                  {(
                    [
                      ['original', 'Nguyên gốc'],
                      ['contain', 'Vừa màn hình'],
                      ['stretch', 'Kéo giãn vừa khít màn hình'],
                    ] as Array<[VideoSizeMode, string]>
                  ).map(([mode, label]) => {
                    const active = videoSizeMode === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => {
                          onVideoSizeModeChange(mode);
                          setShowSizeMenu(false);
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition cursor-pointer ${
                          active
                            ? 'bg-[var(--hd-accent-soft)] text-[var(--hd-accent)] font-semibold'
                            : 'text-[var(--hd-text-primary)] hover:bg-white/5'
                        }`}
                      >
                        <span>{label}</span>
                        {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Image Sharpening (Làm nét hình ảnh) Menu */}
            <div ref={sharpenMenuRef} className="relative shrink-0">
              <button
                type="button"
                onClick={() => setShowSharpenMenu((v) => !v)}
                title={sharpenLevel > 0 ? `Làm nét (${sharpenLevel}%)` : 'Làm nét hình ảnh'}
                className={`flex h-7 items-center gap-1 rounded-lg px-1.5 text-[11px] font-medium whitespace-nowrap transition cursor-pointer ${
                  showSharpenMenu || sharpenLevel > 0
                    ? 'bg-[var(--hd-accent-soft)] text-[var(--hd-accent)]'
                    : 'text-[var(--hd-text-secondary)] hover:bg-white/10 hover:text-[var(--hd-text-primary)]'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                {sharpenLevel > 0 && (
                  <span className="font-mono-tabular text-[10px]">{sharpenLevel}%</span>
                )}
              </button>

              {showSharpenMenu && (
                <div className="absolute bottom-full right-0 mb-2 z-40 w-56 max-w-[calc(100vw-24px)] rounded-xl border border-[var(--hd-border-strong)] bg-[var(--hd-bg-surface)]/95 backdrop-blur-md p-2.5 shadow-2xl space-y-2.5">
                  <div className="flex items-center justify-between text-[11px] font-medium">
                    <span className="text-[var(--hd-text-muted)]">Làm nét hình ảnh</span>
                    <span className="font-mono-tabular text-[var(--hd-accent)]">
                      {sharpenLevel}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={sharpenLevel}
                    onChange={(e) => onSharpnessChange(parseInt(e.target.value, 10))}
                    aria-label="Mức độ làm nét hình ảnh"
                    className="hd-slider w-full"
                  />
                  <div className="grid grid-cols-4 gap-1">
                    {[
                      [0, 'Tắt'],
                      [25, 'Nhẹ'],
                      [50, 'Vừa'],
                      [80, 'Cao'],
                    ].map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => {
                          onSharpnessChange(Number(val));
                          setShowSharpenMenu(false);
                        }}
                        className={`rounded-md py-1 text-[11px] font-medium transition cursor-pointer ${
                          sharpenLevel === val
                            ? 'bg-[var(--hd-accent-soft)] text-[var(--hd-accent)] font-semibold'
                            : 'bg-[var(--hd-bg-elevated)] text-[var(--hd-text-secondary)] hover:text-[var(--hd-text-primary)]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={captureGradedSnapshot}
              title="Chụp khung hình"
              className="hidden @[580px]:flex h-7 w-7 items-center justify-center rounded-lg text-[var(--hd-text-secondary)] hover:bg-white/10 hover:text-[var(--hd-text-primary)] transition cursor-pointer shrink-0"
            >
              <Camera className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={onToggleLoop}
              title="Lặp lại"
              className={`hidden @[540px]:flex h-7 w-7 items-center justify-center rounded-lg transition cursor-pointer shrink-0 ${
                isLooping
                  ? 'bg-[var(--hd-accent-soft)] text-[var(--hd-accent)]'
                  : 'text-[var(--hd-text-secondary)] hover:bg-white/10 hover:text-[var(--hd-text-primary)]'
              }`}
            >
              <Repeat className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={togglePiP}
              title="Cửa sổ nổi (PiP)"
              className="hidden @[640px]:flex h-7 w-7 items-center justify-center rounded-lg text-[var(--hd-text-secondary)] hover:bg-white/10 hover:text-[var(--hd-text-primary)] transition cursor-pointer shrink-0"
            >
              <PictureInPicture2 className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              title="Toàn màn hình (F)"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--hd-text-secondary)] hover:bg-white/10 hover:text-[var(--hd-text-primary)] transition cursor-pointer shrink-0"
            >
              {isFullscreen ? (
                <Minimize2 className="h-3.5 w-3.5" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
            </button>
            </div>

            {!isFullscreen && (
              <div className="flex items-center gap-0.5 border-l border-[var(--hd-border)] pl-1.5 ml-1 shrink-0">
                {(
                  [
                    ['subtitles', 'Phụ đề', Captions],
                    ['color', 'Màu sắc', Palette],
                    ['playlist', 'Danh sách', ListVideo],
                    ['theme', 'Cài đặt', SlidersHorizontal],
                  ] as Array<[RightPanelTab, string, React.FC<{className?: string}>]>
                ).map(([tabId, label, Icon]) => {
                  const active = isPanelOpen && activeTab === tabId;
                  return (
                    <button
                      key={tabId}
                      type="button"
                      onClick={() => onToggleTab(tabId)}
                      title={label}
                      className={`inline-flex h-7 items-center gap-1 rounded-lg px-1.5 @[960px]:px-2 text-[11px] font-medium whitespace-nowrap shrink-0 transition cursor-pointer ${
                        active
                          ? 'bg-[var(--hd-accent-soft)] text-[var(--hd-accent)] font-semibold'
                          : 'text-[var(--hd-text-secondary)] hover:bg-white/10 hover:text-[var(--hd-text-primary)]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="hidden @[960px]:inline">{label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
