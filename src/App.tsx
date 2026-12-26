import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  FolderOpen,
  PanelRightClose,
  X,
} from 'lucide-react';
import {ColorGradingPanel} from './components/ColorGradingPanel';
import {PlaylistPanel} from './components/PlaylistPanel';
import {SubtitleStudioPanel} from './components/SubtitleStudioPanel';
import {ThemeSettingsPanel} from './components/ThemeSettingsPanel';
import {VideoStage} from './components/VideoStage';
import {VintageReelIcon} from './components/VintageReelIcon';
import {DEFAULT_COLOR_GRADING} from './data/colorPresets';
import {applyThemeToDocument, DEFAULT_THEME_CONFIG} from './data/themes';
import {usePWAInstall} from './hooks/usePWAInstall';
import {
  STANDARD_TRANSLATOR_MODEL_ID,
  STANDARD_WHISPER_MODEL_ID,
  type ABLoopState,
  type ColorGradingSettings,
  type MediaItem,
  type RightPanelTab,
  type SubtitleCue,
  type SubtitleLanguage,
  type SubtitleStyle,
  type ThemeConfig,
  type TranslationTarget,
  type VideoSizeMode,
  type WhisperEngineState,
} from './types/player';
import {
  computeRms,
  downsampleTo16k,
  extractFullAudio16kFromUrl,
  normalizePeakPcm,
  segmentSpeechFrom16kPcm,
  type SpeechSegment16k,
} from './utils/audioResampler';
import {createLivePcm16kNode} from './utils/liveAudioCapture';
import {
  ACCEPT_MEDIA_STRING,
  SUPPORTED_AUDIO_EXTS,
  SUPPORTED_SUB_EXTS,
  detectMediaKind,
  exportToSRT,
  exportToVTT,
  getExtension,
  parseSubtitleFile,
} from './utils/subtitleUtils';

const THEME_STORAGE_KEY = 'hdplayer_theme_v1';
const SUB_STYLE_STORAGE_KEY = 'hdplayer_substyle_v2';
const LEGACY_SUB_STYLE_STORAGE_KEY = 'hdplayer_substyle_v1';
const VIDEO_SIZE_STORAGE_KEY = 'hdplayer_videosize_v1';
const AUDIO_SETTINGS_STORAGE_KEY = 'hdplayer_audio_v1';
const SUB_LANG_STORAGE_KEY = 'hdplayer_sub_lang_v1';
const CACHED_WHISPER_MODELS_KEY = 'hdplayer_cached_whisper_models_v1';

function readCachedWhisperModels(): string[] {
  try {
    const raw = localStorage.getItem(CACHED_WHISPER_MODELS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function markWhisperModelCached(modelId: string): void {
  try {
    const current = new Set(readCachedWhisperModels());
    current.add(modelId);
    localStorage.setItem(CACHED_WHISPER_MODELS_KEY, JSON.stringify(Array.from(current)));
  } catch {
    // Ignore storage failure
  }
}

async function isModelInBrowserCache(modelId: string): Promise<boolean> {
  if (typeof caches === 'undefined') return false;
  try {
    const names = await caches.keys();
    for (const name of names) {
      const cache = await caches.open(name);
      const requests = await cache.keys();
      if (
        requests.some(
          (req) => req.url.includes(modelId) && req.url.includes('.onnx')
        )
      ) {
        return true;
      }
    }
  } catch {
    // Ignore cache access errors
  }
  return false;
}

interface SavedAudioSettings {
  volume: number;
  isMuted: boolean;
}

function loadSavedAudioSettings(): SavedAudioSettings {
  try {
    const raw = localStorage.getItem(AUDIO_SETTINGS_STORAGE_KEY);
    if (!raw) return {volume: 0.5, isMuted: false};
    const parsed = JSON.parse(raw) as Partial<SavedAudioSettings>;
    const vol =
      typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
        ? Math.min(1, Math.max(0, parsed.volume))
        : 0.5;
    const muted = typeof parsed.isMuted === 'boolean' ? parsed.isMuted : vol === 0;
    return {volume: vol, isMuted: muted};
  } catch {
    return {volume: 0.5, isMuted: false};
  }
}

function saveAudioSettings(volume: number, isMuted: boolean): void {
  try {
    localStorage.setItem(
      AUDIO_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        volume: Math.min(1, Math.max(0, volume)),
        isMuted: Boolean(isMuted),
      })
    );
  } catch {
    // Ignore storage failure
  }
}

function detectCueLanguage(
  sampleText: string,
  fallback: SubtitleLanguage
): Exclude<SubtitleLanguage, 'auto'> {
  const jaCount = (sampleText.match(/[\u3040-\u309f\u30a0-\u30ff]/g) ?? []).length;
  const koCount = (sampleText.match(/[\uac00-\ud7af\u1100-\u11ff]/g) ?? []).length;
  const zhCount = (sampleText.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const viCount = (
    sampleText.match(
      /[ăâđêôơưĂÂĐÊÔƠƯàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/gi
    ) ?? []
  ).length;
  const latinCount = (sampleText.match(/[a-zA-Z]/g) ?? []).length;

  if (jaCount > 2 && jaCount >= koCount && jaCount >= zhCount) return 'ja';
  if (koCount > 2 && koCount >= zhCount) return 'ko';
  if (zhCount > 2 && zhCount >= latinCount / 2) return 'zh';
  if (viCount >= 3 && viCount * 5 >= Math.max(1, latinCount)) return 'vi';
  if (latinCount >= 3) return 'en';
  return fallback === 'auto' ? 'en' : fallback;
}

function isCueMostlyTargetLang(
  text: string,
  targetLang: TranslationTarget
): boolean {
  const detected = detectCueLanguage(text, targetLang === 'vi' ? 'en' : 'vi');
  return detected === targetLang;
}

const DEFAULT_SUB_STYLE: SubtitleStyle = {
  fontSize: 22,
  bottomOffset: 6,
  bgOpacity: 0,
  textColor: '#ffffff',
  fontWeight: 'semibold',
};

export default function App() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  // Web Audio singleton nodes for Spectrum + Live 16kHz PCM Capture
  const audioCtxRef = useRef<AudioContext | null>(null);
  const connectedVideoElRef = useRef<HTMLVideoElement | null>(null);
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const audioGraphConnectingRef = useRef<boolean>(false);
  const [analyserNode, setAnalyserNode] = useState<AnalyserNode | null>(null);

  // Live VAD + Whisper Look-Ahead & Streaming Buffer Refs
  const speechChunksRef = useRef<Float32Array[]>([]);
  const preRollChunksRef = useRef<Float32Array[]>([]);
  const speechStartTimeRef = useRef<number | null>(null);
  const silenceFramesRef = useRef<number>(0);
  const isLiveEnabledRef = useRef<boolean>(false);
  const transcriptionModeRef = useRef<'realtime' | 'full'>('realtime');
  const whisperLangRef = useRef<SubtitleLanguage>('vi');
  const livePendingCountRef = useRef<number>(0);
  const livePendingSinceRef = useRef<number>(0);
  const liveSilentChunksRef = useRef<number>(0);
  const liveCueCountRef = useRef<number>(0);
  const queuedFallbackSpeechRef = useRef<{audio: Float32Array; startTimeOffset: number} | null>(null);
  const liveStreamTimerRef = useRef<number | null>(null);
  const whisperWorkerRef = useRef<Worker | null>(null);
  const translatorWorkerRef = useRef<Worker | null>(null);

  // Playhead-first full-video transcription refs (decodes 16kHz PCM once, syncs from current playhead)
  const lookaheadMediaIdRef = useRef<string | null>(null);
  const lookaheadStatusRef = useRef<'idle' | 'decoding' | 'ready' | 'unsupported'>('idle');
  const lookaheadSegmentsRef = useRef<Array<SpeechSegment16k & {transcribed: boolean}>>([]);
  const rawPcmCacheRef = useRef<{mediaId: string; pcm: Float32Array} | null>(null);
  const segmentModeRef = useRef<'realtime' | 'full' | null>(null);
  const lookaheadPumpingRef = useRef<boolean>(false);
  const lastLookaheadPokeRef = useRef<number>(0);
  const lastProgressIntRef = useRef<number>(-1);
  const activeMediaIdRef = useRef<string | null>(null);
  const currentTimeRef = useRef<number>(0);
  const whisperStateRef = useRef<WhisperEngineState>('unloaded');

  const pendingTranslateResolverRef = useRef<
    Map<
      string,
      {
        resolve: (items: Array<{id: string; text: string}>) => void;
        reject: (err: Error) => void;
      }
    >
  >(new Map());
  const pendingBatchResolverRef = useRef<
    Map<
      string,
      {
        resolve: (cues: Array<{startTime: number; endTime: number; text: string}>) => void;
        reject: (err: Error) => void;
      }
    >
  >(new Map());
  const whisperLoadingModelRef = useRef<string | null>(null);
  const translatorPreloadedRef = useRef(false);
  const autoTranslateTargetRef = useRef<'off' | TranslationTarget>('off');
  const liveTranslateQueueRef = useRef<Array<{id: string; text: string}>>([]);
  const pendingLiveTranslateIdsRef = useRef<Set<string>>(new Set());
  const isLiveTranslatingRef = useRef(false);
  const enqueueLiveTranslationRef = useRef<
    ((items: Array<{id: string; text: string}>) => void) | null
  >(null);

  // PWA Install
  const {isInstallable, isInstalled, install} = usePWAInstall();

  // Theme State
  const [theme, setTheme] = useState<ThemeConfig>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      return saved ? {...DEFAULT_THEME_CONFIG, ...JSON.parse(saved)} : DEFAULT_THEME_CONFIG;
    } catch {
      return DEFAULT_THEME_CONFIG;
    }
  });

  useEffect(() => {
    applyThemeToDocument(theme);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(theme));
    } catch {
      // Ignore storage failure
    }
  }, [theme]);

  // Media Queue & Playback State
  const [playlist, setPlaylist] = useState<MediaItem[]>([]);
  const [activeMediaId, setActiveMediaId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState<number>(() => loadSavedAudioSettings().volume);
  const [isMuted, setIsMuted] = useState<boolean>(() => loadSavedAudioSettings().isMuted);
  const [playbackRate, setPlaybackRate] = useState(1);

  useEffect(() => {
    saveAudioSettings(volume, isMuted);
  }, [volume, isMuted]);
  const [isLooping, setIsLooping] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  // Workspace Navigation Tab (collapsed on startup for clean toolbar-only view)
  const [activeTab, setActiveTab] = useState<RightPanelTab>('subtitles');
  const [isPanelOpen, setIsPanelOpen] = useState(false);

  const handleTabToggle = useCallback(
    (tabId: RightPanelTab) => {
      if (isPanelOpen && activeTab === tabId) {
        setIsPanelOpen(false);
      } else {
        setActiveTab(tabId);
        setIsPanelOpen(true);
      }
    },
    [isPanelOpen, activeTab]
  );

  // Color Grading & Sharpening State
  const [colorGrading, setColorGrading] =
    useState<ColorGradingSettings>(DEFAULT_COLOR_GRADING);

  // Subtitles & Offline Whisper Small State
  const [cues, setCues] = useState<SubtitleCue[]>([]);
  const [liveStreamCues, setLiveStreamCues] = useState<SubtitleCue[]>([]);
  const [subtitlesEnabled, setSubtitlesEnabled] = useState(true);
  const [subtitleOffsetSec, setSubtitleOffsetSec] = useState(0);
  const [subtitleStyle, setSubtitleStyle] = useState<SubtitleStyle>(() => {
    try {
      const savedV2 = localStorage.getItem(SUB_STYLE_STORAGE_KEY);
      if (savedV2) {
        return {...DEFAULT_SUB_STYLE, ...JSON.parse(savedV2)};
      }
      const savedLegacy = localStorage.getItem(LEGACY_SUB_STYLE_STORAGE_KEY);
      if (savedLegacy) {
        return {...DEFAULT_SUB_STYLE, ...JSON.parse(savedLegacy), bgOpacity: 0};
      }
      return DEFAULT_SUB_STYLE;
    } catch {
      return DEFAULT_SUB_STYLE;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(SUB_STYLE_STORAGE_KEY, JSON.stringify(subtitleStyle));
    } catch {
      // Ignore storage failure
    }
  }, [subtitleStyle]);

  const [whisperState, setWhisperState] = useState<WhisperEngineState>('unloaded');
  const [cachedWhisperModels, setCachedWhisperModels] = useState<string[]>(() =>
    readCachedWhisperModels()
  );
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [statusMessage, setStatusMessage] = useState('');
  const [whisperLanguage, setWhisperLanguage] = useState<SubtitleLanguage>(() => {
    try {
      const saved = localStorage.getItem(SUB_LANG_STORAGE_KEY);
      if (
        saved === 'vi' ||
        saved === 'auto' ||
        saved === 'en' ||
        saved === 'zh' ||
        saved === 'ko' ||
        saved === 'ja'
      ) {
        return saved;
      }
    } catch {
      // Ignore storage error
    }
    return 'vi';
  });

  useEffect(() => {
    try {
      localStorage.setItem(SUB_LANG_STORAGE_KEY, whisperLanguage);
    } catch {
      // Ignore storage error
    }
  }, [whisperLanguage]);

  const [isGenerating, setIsGenerating] = useState(false);
  const [transcriptionMode, setTranscriptionMode] = useState<'realtime' | 'full'>('realtime');
  const [generationProgress, setGenerationProgress] = useState(0);

  // Real-Time Offline Translation & Video Size Mode State
  const [autoTranslateTarget, setAutoTranslateTarget] = useState<
    'off' | TranslationTarget
  >('off');
  const [isTranslating, setIsTranslating] = useState(false);
  const [translateProgress, setTranslateProgress] = useState(0);
  const [translateStatus, setTranslateStatus] = useState('');
  const [bilingualSubtitles, setBilingualSubtitles] = useState(false);
  const [videoSizeMode, setVideoSizeMode] = useState<VideoSizeMode>(() => {
    try {
      const saved = localStorage.getItem(VIDEO_SIZE_STORAGE_KEY);
      if (saved === 'original' || saved === 'contain' || saved === 'stretch') {
        return saved;
      }
    } catch {
      // Ignore storage error
    }
    return 'contain';
  });

  useEffect(() => {
    try {
      localStorage.setItem(VIDEO_SIZE_STORAGE_KEY, videoSizeMode);
    } catch {
      // Ignore storage error
    }
  }, [videoSizeMode]);

  // A-B Loop State
  const [abLoop, setAbLoop] = useState<ABLoopState>({
    pointA: null,
    pointB: null,
    enabled: false,
  });

  // Prevent screen sleep while video/audio is actively playing (Screen Wake Lock API + Electron powerSaveBlocker)
  useEffect(() => {
    const desktopWin = window as Window & {
      hdDesktop?: {setKeepAwake?: (active: boolean) => void};
    };
    desktopWin.hdDesktop?.setKeepAwake?.(isPlaying);

    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;

    const acquire = async () => {
      if (!isPlaying || document.visibilityState !== 'visible') return;
      if (!('wakeLock' in navigator)) return;
      try {
        sentinel = await navigator.wakeLock.request('screen');
        if (cancelled) {
          await sentinel.release().catch(() => undefined);
          sentinel = null;
        }
      } catch {
        // Ignore if blocked by environment policy
      }
    };

    const release = async () => {
      if (sentinel) {
        await sentinel.release().catch(() => undefined);
        sentinel = null;
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible' && isPlaying) {
        acquire();
      } else {
        release();
      }
    };

    if (isPlaying) {
      acquire();
      document.addEventListener('visibilitychange', onVisibilityChange);
    } else {
      release();
    }

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      desktopWin.hdDesktop?.setKeepAwake?.(false);
      release();
    };
  }, [isPlaying]);

  // High-precision A-B Loop check while playing
  useEffect(() => {
    if (!isPlaying || !abLoop.enabled || abLoop.pointA === null || abLoop.pointB === null) {
      return;
    }
    let rafId = 0;
    const tick = () => {
      const video = videoRef.current;
      if (video && abLoop.pointA !== null && abLoop.pointB !== null) {
        if (video.currentTime >= abLoop.pointB) {
          video.currentTime = abLoop.pointA;
          setCurrentTime(abLoop.pointA);
        }
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, abLoop]);

  useEffect(() => {
    isLiveEnabledRef.current = isGenerating;
  }, [isGenerating]);

  useEffect(() => {
    transcriptionModeRef.current = transcriptionMode;
  }, [transcriptionMode]);

  useEffect(() => {
    whisperLangRef.current = whisperLanguage;
    // Mark upcoming untranscribed/stale segments for re-decoding on language switch
    if (lookaheadSegmentsRef.current.length > 0) {
      lookaheadSegmentsRef.current.forEach((seg) => {
        seg.transcribed = false;
      });
      setGenerationProgress(0);
    }
  }, [whisperLanguage]);

  activeMediaIdRef.current = activeMediaId;
  currentTimeRef.current = currentTime;
  whisperStateRef.current = whisperState;
  autoTranslateTargetRef.current = autoTranslateTarget;

  const activeMedia = useMemo(
    () => playlist.find((item) => item.id === activeMediaId) ?? null,
    [playlist, activeMediaId]
  );

  useEffect(() => {
    document.title = activeMedia
      ? `${activeMedia.name} — HD Player`
      : 'HD Player — Trình phát đa phương tiện Windows 11 Offline';
  }, [activeMedia]);

  const activeIndex = useMemo(
    () => playlist.findIndex((item) => item.id === activeMediaId),
    [playlist, activeMediaId]
  );

  const hasPrev = activeIndex > 0;
  const hasNext = activeIndex >= 0 && activeIndex < playlist.length - 1;
  const prevTitle = hasPrev ? playlist[activeIndex - 1]?.name : undefined;
  const nextTitle = hasNext ? playlist[activeIndex + 1]?.name : undefined;

  const activeSubtitles = useMemo(() => {
    const effectiveTime = currentTime - subtitleOffsetSec;
    const timelineMatches = cues.filter(
      (cue) => effectiveTime + 0.16 >= cue.startTime && effectiveTime <= cue.endTime
    );
    if (timelineMatches.length > 0) return timelineMatches;
    // In live streaming fallback (large/undecodable files), show the latest decoded
    // utterance briefly if inference completed just behind the playhead.
    if (
      isGenerating &&
      lookaheadStatusRef.current === 'unsupported' &&
      liveStreamCues.length > 0
    ) {
      return liveStreamCues;
    }

    // Show brief 5-second author credit once per >= 60s gap with no subtitle dialogue
    if (activeMedia && subtitlesEnabled && (cues.length > 0 || isGenerating)) {
      let prevEnd = 0;
      let nextStart = duration > 0 ? duration : Number.POSITIVE_INFINITY;
      for (const cue of cues) {
        if (cue.endTime <= effectiveTime && cue.endTime > prevEnd) {
          prevEnd = cue.endTime;
        } else if (cue.startTime > effectiveTime && cue.startTime < nextStart) {
          nextStart = cue.startTime;
        }
      }
      const creditStart = prevEnd + 60;
      const creditEnd = Math.min(nextStart - 0.2, creditStart + 5);
      if (
        nextStart - prevEnd >= 60 &&
        effectiveTime >= creditStart &&
        effectiveTime < creditEnd
      ) {
        return [
          {
            id: 'hdplayer-credit-gap',
            startTime: creditStart,
            endTime: creditEnd,
            text: 'Phần mềm tạo bởi: hoiclub\nLiên hệ: hoiclub@gmail.com',
            source: 'manual' as const,
          },
        ];
      }
    }

    return [];
  }, [cues, currentTime, subtitleOffsetSec, duration, isGenerating, liveStreamCues, activeMedia, subtitlesEnabled]);

  // Initialize Offline Whisper Web Worker
  const ensureWorker = useCallback(() => {
    if (whisperWorkerRef.current) return whisperWorkerRef.current;

    const worker = new Worker(
      new URL('./workers/whisperWorker.ts', import.meta.url),
      {type: 'module'}
    );

    worker.addEventListener('error', (errEv) => {
      whisperLoadingModelRef.current = null;
      livePendingCountRef.current = 0;
      livePendingSinceRef.current = 0;
      queuedFallbackSpeechRef.current = null;
      setStatusMessage(
        `Lỗi luồng AI (${errEv.message || 'không xác định'}). Hãy bấm Thời gian thực để thử lại.`
      );
    });

    worker.addEventListener('message', (e: MessageEvent) => {
      const msg = e.data;
      if (msg.type === 'progress') {
        setDownloadProgress(msg.progress ?? 0);
      } else if (msg.type === 'status') {
        setStatusMessage(msg.message ?? '');
      } else if (msg.type === 'ready') {
        whisperLoadingModelRef.current = null;
        if (typeof msg.modelId === 'string' && msg.modelId) {
          markWhisperModelCached(msg.modelId);
          setCachedWhisperModels((prev) =>
            prev.includes(msg.modelId) ? prev : [...prev, msg.modelId]
          );
        }
        setWhisperState('ready');
        setDownloadProgress(100);
        const threadNote =
          typeof msg.threads === 'number' && msg.threads > 1
            ? ` · ${msg.threads} luồng`
            : '';
        const accelLabel =
          msg.device === 'webgpu'
            ? msg.fp16
              ? 'WebGPU FP16'
              : 'WebGPU'
            : `CPU WASM${threadNote}`;
        setStatusMessage(`Sẵn sàng (${accelLabel}).`);
      } else if (msg.type === 'error') {
        whisperLoadingModelRef.current = null;
        livePendingCountRef.current = 0;
        livePendingSinceRef.current = 0;
        setWhisperState('error');
        setIsGenerating(false);
        setStatusMessage(msg.error ?? 'Lỗi nạp mô hình offline.');
      } else if (msg.type === 'transcribe-result') {
        const resolver = pendingBatchResolverRef.current.get(msg.jobId);
        if (resolver) {
          pendingBatchResolverRef.current.delete(msg.jobId);
          resolver.resolve(msg.cues ?? []);
        } else {
          if (typeof msg.jobId === 'string' && msg.jobId.startsWith('live-')) {
            livePendingCountRef.current = Math.max(0, livePendingCountRef.current - 1);
            livePendingSinceRef.current = 0;
            const queued = queuedFallbackSpeechRef.current;
            if (queued && isLiveEnabledRef.current && livePendingCountRef.current === 0) {
              queuedFallbackSpeechRef.current = null;
              livePendingCountRef.current = 1;
              livePendingSinceRef.current = Date.now();
              worker.postMessage(
                {
                  type: 'transcribe',
                  jobId: `live-${Date.now()}`,
                  audio: queued.audio,
                  language: whisperLangRef.current,
                  startTimeOffset: queued.startTimeOffset,
                },
                [queued.audio.buffer]
              );
            }
          }
          if (Array.isArray(msg.cues) && msg.cues.length > 0) {
            liveCueCountRef.current += msg.cues.length;
            const minStart = Math.min(
              ...msg.cues.map((c: {startTime: number}) => c.startTime)
            );
            const maxEnd = Math.max(
              ...msg.cues.map((c: {endTime: number}) => c.endTime)
            );
            const additions: SubtitleCue[] = msg.cues.map(
              (
                c: {startTime: number; endTime: number; text: string},
                idx: number
              ) => ({
                id: `auto-${Date.now()}-${idx}`,
                startTime: c.startTime,
                endTime: c.endTime,
                text: c.text,
                source: 'auto-whisper',
              })
            );
            setSubtitlesEnabled(true);
            setCues((prev) => {
              const cleaned = prev.filter(
                (old) =>
                  old.source !== 'auto-whisper' ||
                  old.endTime < minStart - 0.1 ||
                  old.startTime > maxEnd + 0.1
              );
              return [...cleaned, ...additions].sort((a, b) => a.startTime - b.startTime);
            });
            if (autoTranslateTargetRef.current !== 'off') {
              enqueueLiveTranslationRef.current?.(
                additions.map((c) => ({id: c.id, text: c.text}))
              );
            }
            if (lookaheadStatusRef.current === 'unsupported') {
              const latest = additions.slice(-2);
              setLiveStreamCues(latest);
              if (liveStreamTimerRef.current) {
                window.clearTimeout(liveStreamTimerRef.current);
              }
              liveStreamTimerRef.current = window.setTimeout(() => {
                setLiveStreamCues([]);
              }, 3600);
              if (typeof msg.inferenceMs === 'number' && isLiveEnabledRef.current) {
                setStatusMessage(
                  `Đã bắt ${liveCueCountRef.current} câu · xử lý ${(msg.inferenceMs / 1000).toFixed(1)}s/câu`
                );
              }
              const vid = videoRef.current;
              if (vid && vid.duration > 0 && Number.isFinite(vid.duration)) {
                const livePct = Math.min(
                  99,
                  Math.max(1, Math.round((vid.currentTime / vid.duration) * 100))
                );
                if (livePct !== lastProgressIntRef.current) {
                  lastProgressIntRef.current = livePct;
                  setGenerationProgress(livePct);
                }
              }
            }
          }
        }
      } else if (msg.type === 'transcribe-error') {
        const resolver = pendingBatchResolverRef.current.get(msg.jobId);
        if (resolver) {
          pendingBatchResolverRef.current.delete(msg.jobId);
          resolver.reject(new Error(msg.error || 'Lỗi nhận diện âm thanh'));
        } else if (typeof msg.jobId === 'string' && msg.jobId.startsWith('live-')) {
          livePendingCountRef.current = Math.max(0, livePendingCountRef.current - 1);
          livePendingSinceRef.current = 0;
          queuedFallbackSpeechRef.current = null;
          if (msg.error && isLiveEnabledRef.current) {
            setStatusMessage(`Lỗi đoạn âm thanh (${msg.error}) — đang tiếp tục nghe...`);
          }
        }
      }
    });

    whisperWorkerRef.current = worker;
    return worker;
  }, []);

  const ensureTranslatorWorker = useCallback(() => {
    if (translatorWorkerRef.current) return translatorWorkerRef.current;

    const worker = new Worker(
      new URL('./workers/translatorWorker.ts', import.meta.url),
      {type: 'module'}
    );

    worker.addEventListener('message', (e: MessageEvent) => {
      const msg = e.data;
      if (msg.type === 'status') {
        setTranslateStatus(msg.message ?? '');
      } else if (msg.type === 'model-progress') {
        setTranslateProgress(Math.round(msg.progress ?? 0));
        if (msg.message) {
          setTranslateStatus(msg.message);
        }
      } else if (msg.type === 'translate-chunk') {
        const chunk: Array<{id: string; text: string}> = msg.chunk ?? [];
        if (chunk.length > 0) {
          const chunkMap = new Map(chunk.map((item) => [item.id, item.text]));
          setSubtitlesEnabled(true);
          setCues((prev) =>
            prev.map((c) => {
              const nextText = chunkMap.get(c.id);
              if (nextText === undefined) return c;
              return {
                ...c,
                originalText: c.originalText ?? c.text,
                text: nextText,
              };
            })
          );
          setLiveStreamCues((prev) =>
            prev.map((c) => {
              const nextText = chunkMap.get(c.id);
              if (nextText === undefined) return c;
              return {
                ...c,
                originalText: c.originalText ?? c.text,
                text: nextText,
              };
            })
          );
        }
      } else if (msg.type === 'translate-progress') {
        setTranslateProgress(msg.progress ?? 0);
        const modeTag =
          typeof msg.threads === 'number' && msg.threads > 1
            ? `CPU ${msg.threads} luồng`
            : 'CPU';
        setTranslateStatus(
          `Đang dịch phụ đề (${msg.completed}/${msg.total}) · ${modeTag}...`
        );
      } else if (msg.type === 'translate-result') {
        const resolver = pendingTranslateResolverRef.current.get(msg.jobId);
        if (resolver) {
          pendingTranslateResolverRef.current.delete(msg.jobId);
          resolver.resolve(msg.translated ?? []);
        }
        if (typeof msg.failedCueCount === 'number' && msg.failedCueCount > 0) {
          const detail = msg.lastError ? ` (${msg.lastError})` : '';
          setTranslateStatus(
            `Có ${msg.failedCueCount} câu chưa dịch được${detail}.`
          );
        }
      } else if (msg.type === 'translate-error') {
        const resolver = pendingTranslateResolverRef.current.get(msg.jobId);
        if (resolver) {
          pendingTranslateResolverRef.current.delete(msg.jobId);
          resolver.reject(new Error(msg.error || 'Lỗi dịch phụ đề'));
        }
      }
    });

    worker.addEventListener('error', (err) => {
      const message = err.message || 'Lỗi không xác định trong tiến trình dịch';
      for (const [, resolver] of pendingTranslateResolverRef.current.entries()) {
        resolver.reject(new Error(message));
      }
      pendingTranslateResolverRef.current.clear();
      liveTranslateQueueRef.current = [];
      pendingLiveTranslateIdsRef.current.clear();
      isLiveTranslatingRef.current = false;
      translatorWorkerRef.current = null;
      worker.terminate();
      setIsTranslating(false);
      setTranslateStatus(`Bộ dịch gặp lỗi (${message}) — bạn có thể bấm thử lại.`);
    });

    translatorWorkerRef.current = worker;
    return worker;
  }, []);

  const drainLiveTranslateQueue = useCallback(async () => {
    if (isLiveTranslatingRef.current) return;
    const targetLang = autoTranslateTargetRef.current;
    if (targetLang === 'off') {
      liveTranslateQueueRef.current = [];
      pendingLiveTranslateIdsRef.current.clear();
      return;
    }

    isLiveTranslatingRef.current = true;
    setIsTranslating(true);
    try {
      const worker = ensureTranslatorWorker();
      while (
        autoTranslateTargetRef.current !== 'off' &&
        liveTranslateQueueRef.current.length > 0
      ) {
        const activeTarget = autoTranslateTargetRef.current;
        const batch = liveTranslateQueueRef.current.splice(0, 3);
        const jobId = `ltr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        try {
          await new Promise<Array<{id: string; text: string}>>((resolve, reject) => {
            pendingTranslateResolverRef.current.set(jobId, {resolve, reject});
            worker.postMessage({
              type: 'translate-cues',
              jobId,
              cues: batch,
              sourceLang: 'auto',
              hintLang: whisperLangRef.current,
              targetLang: activeTarget,
              engine: 'envit5',
              streamPerCue: true,
            });
          });
          setTranslateStatus(
            activeTarget === 'vi'
              ? 'Đang dịch trực tiếp sang Tiếng Việt...'
              : 'Đang dịch trực tiếp sang Tiếng Anh...'
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          setTranslateStatus(
            `Không thể tải hoặc chạy bộ dịch (${msg}). Cần có mạng ở lần dịch đầu tiên.`
          );
          liveTranslateQueueRef.current = [];
          pendingLiveTranslateIdsRef.current.clear();
          break;
        } finally {
          for (const item of batch) {
            pendingLiveTranslateIdsRef.current.delete(item.id);
          }
        }
      }
    } finally {
      isLiveTranslatingRef.current = false;
      setIsTranslating(false);
      setTranslateProgress(100);
    }
  }, [ensureTranslatorWorker]);

  const enqueueLiveTranslation = useCallback(
    (items: Array<{id: string; text: string}>, prioritizeFront = true) => {
      if (autoTranslateTargetRef.current === 'off' || items.length === 0) return;
      const fresh = items.filter(
        (item) =>
          item.text.trim().length > 0 && !pendingLiveTranslateIdsRef.current.has(item.id)
      );
      if (fresh.length === 0) return;
      for (const item of fresh) {
        pendingLiveTranslateIdsRef.current.add(item.id);
      }
      if (prioritizeFront) {
        // Put the newest spoken cue ahead of older backlog so screen subtitle stays synced
        liveTranslateQueueRef.current.unshift(...fresh);
      } else {
        liveTranslateQueueRef.current.push(...fresh);
      }
      drainLiveTranslateQueue();
    },
    [drainLiveTranslateQueue]
  );

  enqueueLiveTranslationRef.current = (items) => {
    enqueueLiveTranslation(items, true);
  };

  const clearAllSubtitleSessionData = useCallback(() => {
    speechChunksRef.current = [];
    preRollChunksRef.current = [];
    speechStartTimeRef.current = null;
    silenceFramesRef.current = 0;
    queuedFallbackSpeechRef.current = null;
    livePendingCountRef.current = 0;
    livePendingSinceRef.current = 0;
    liveSilentChunksRef.current = 0;
    liveCueCountRef.current = 0;
    lookaheadMediaIdRef.current = null;
    lookaheadStatusRef.current = 'idle';
    lookaheadSegmentsRef.current = [];
    rawPcmCacheRef.current = null;
    segmentModeRef.current = null;
    lastProgressIntRef.current = -1;
    liveTranslateQueueRef.current = [];
    pendingLiveTranslateIdsRef.current.clear();
    isLiveTranslatingRef.current = false;
    if (liveStreamTimerRef.current) {
      window.clearTimeout(liveStreamTimerRef.current);
      liveStreamTimerRef.current = null;
    }
    setCues([]);
    setLiveStreamCues([]);
    setSubtitleOffsetSec(0);
    setGenerationProgress(0);
    setTranslateProgress(0);
    setIsGenerating(false);
    setIsTranslating(false);
    setTranslateStatus('');
    translatorWorkerRef.current?.postMessage({type: 'clear-cache'});
  }, []);

  useEffect(() => {
    return () => {
      if (liveStreamTimerRef.current) {
        window.clearTimeout(liveStreamTimerRef.current);
      }
      workletNodeRef.current?.disconnect();
      whisperWorkerRef.current?.terminate();
      translatorWorkerRef.current?.terminate();
      audioCtxRef.current?.close().catch(() => undefined);
    };
  }, []);

  const handleLoadWhisperModel = useCallback(
    (silent = false) => {
      if (whisperLoadingModelRef.current === STANDARD_WHISPER_MODEL_ID) return;
      const worker = ensureWorker();
      whisperLoadingModelRef.current = STANDARD_WHISPER_MODEL_ID;
      setWhisperState('downloading');
      setDownloadProgress(0);
      setStatusMessage(
        silent
          ? 'Đang mở nhanh mô hình đã lưu...'
          : 'Đang tải Whisper Small (~238 MB, chỉ 1 lần đầu)...'
      );
      worker.postMessage({type: 'load', modelId: STANDARD_WHISPER_MODEL_ID});
    },
    [ensureWorker]
  );

  // Auto-load previously cached Whisper Small model after initial playback settles
  // so disk/GPU initialization never delays video startup. Clicking Realtime/Scan loads immediately.
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      if (cancelled || whisperStateRef.current === 'ready') return;
      if (whisperLoadingModelRef.current === STANDARD_WHISPER_MODEL_ID) return;
      const knownCached = readCachedWhisperModels().includes(STANDARD_WHISPER_MODEL_ID);
      const actuallyCached =
        knownCached || (await isModelInBrowserCache(STANDARD_WHISPER_MODEL_ID));
      if (cancelled || !actuallyCached) return;
      if (!knownCached) {
        markWhisperModelCached(STANDARD_WHISPER_MODEL_ID);
        setCachedWhisperModels((prev) =>
          prev.includes(STANDARD_WHISPER_MODEL_ID)
            ? prev
            : [...prev, STANDARD_WHISPER_MODEL_ID]
        );
      }
      if (whisperLoadingModelRef.current !== STANDARD_WHISPER_MODEL_ID) {
        handleLoadWhisperModel(true);
      }
    }, 2500);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [handleLoadWhisperModel]);

  // Silently warm up cached EnViT5 EN<->VI translator after Whisper is ready
  useEffect(() => {
    if (whisperState !== 'ready' || translatorPreloadedRef.current) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const cached = await isModelInBrowserCache(STANDARD_TRANSLATOR_MODEL_ID);
      if (cancelled || !cached || translatorPreloadedRef.current) return;
      translatorPreloadedRef.current = true;
      const worker = ensureTranslatorWorker();
      worker.postMessage({
        type: 'preload',
        sourceLang: 'auto',
        targetLang: 'vi',
        engine: 'envit5',
      });
    }, 2000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [whisperState, ensureTranslatorWorker]);

  const handleTranslateCues = useCallback(
    async (targetLang: TranslationTarget) => {
      if (cues.length === 0) return;

      const sourceCues = cues.map((c) => ({
        id: c.id,
        text: c.originalText ?? c.text,
      }));
      const alreadyTargetCount = sourceCues.filter((c) =>
        isCueMostlyTargetLang(c.text, targetLang)
      ).length;

      if (alreadyTargetCount === sourceCues.length) {
        setCues((prev) =>
          prev.map((c) => ({
            ...c,
            text: c.originalText ?? c.text,
          }))
        );
        setTranslateStatus(
          targetLang === 'vi'
            ? 'Phụ đề hiện tại đã là Tiếng Việt.'
            : 'Phụ đề hiện tại đã là Tiếng Anh.'
        );
        return;
      }

      setIsTranslating(true);
      setTranslateProgress(5);
      setTranslateStatus('Đang chuẩn bị bộ dịch AI...');

      try {
        const worker = ensureTranslatorWorker();
        const jobId = `tr-${Date.now()}`;
        const translatedList = await new Promise<Array<{id: string; text: string}>>(
          (resolve, reject) => {
            pendingTranslateResolverRef.current.set(jobId, {resolve, reject});
            worker.postMessage({
              type: 'translate-cues',
              jobId,
              cues: sourceCues,
              sourceLang: 'auto',
              hintLang: whisperLanguage,
              targetLang,
              engine: 'envit5',
            });
          }
        );

        const translatedMap = new Map(
          translatedList.map((item) => [item.id, item.text])
        );
        setSubtitlesEnabled(true);
        setCues((prev) =>
          prev.map((c) => {
            const orig = c.originalText ?? c.text;
            const nextText = translatedMap.get(c.id) ?? orig;
            return {
              ...c,
              originalText: orig,
              text: nextText,
            };
          })
        );
        setTranslateStatus(
          `Đã dịch ${translatedList.length} dòng phụ đề sang ${
            targetLang === 'vi' ? 'Tiếng Việt' : 'Tiếng Anh'
          }.`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setTranslateStatus(
          `Không thể tải gói dịch AI (${msg}). Cần có mạng ở lần dịch đầu tiên để tải vào bộ nhớ đệm.`
        );
      } finally {
        setIsTranslating(false);
        setTranslateProgress(100);
      }
    },
    [cues, ensureTranslatorWorker]
  );

  const handleRestoreOriginalCues = useCallback(() => {
    setCues((prev) =>
      prev.map((c) =>
        c.originalText
          ? {
              ...c,
              text: c.originalText,
              originalText: undefined,
            }
          : c
      )
    );
    setBilingualSubtitles(false);
    setTranslateStatus('Đã khôi phục văn bản phụ đề gốc.');
  }, []);

  const pumpLookahead = useCallback(async () => {
    if (lookaheadPumpingRef.current) return;
    if (
      !isLiveEnabledRef.current ||
      lookaheadStatusRef.current !== 'ready' ||
      whisperStateRef.current !== 'ready'
    ) {
      return;
    }

    const worker = ensureWorker();
    const targetMediaId = activeMediaIdRef.current;
    if (!targetMediaId) return;

    lookaheadPumpingRef.current = true;
    try {
      while (
        isLiveEnabledRef.current &&
        lookaheadStatusRef.current === 'ready' &&
        whisperStateRef.current === 'ready' &&
        activeMediaIdRef.current === targetMediaId
      ) {
        const now = videoRef.current?.currentTime ?? currentTimeRef.current;
        const segments = lookaheadSegmentsRef.current;

        const isRealtime = transcriptionModeRef.current === 'realtime';

        // 1) Prioritize segment right at the current playhead
        let nextSeg = segments.find(
          (s) => !s.transcribed && s.startSec <= now + 0.5 && s.endSec >= now - 0.5
        );
        if (!nextSeg) {
          // 2) In real-time mode, look ahead 30s so lines are ready right when spoken; in full mode, scan through end
          nextSeg = segments.find((s) =>
            isRealtime
              ? !s.transcribed && s.startSec > now && s.startSec <= now + 30
              : !s.transcribed && s.startSec > now
          );
        }
        if (!nextSeg && !isRealtime) {
          // 3) In full mode only, wrap around to finish any earlier untranscribed segments
          nextSeg = segments.find((s) => !s.transcribed);
        }

        if (!nextSeg) {
          if (isRealtime) {
            const remaining = segments.some((s) => !s.transcribed);
            setStatusMessage(
              remaining
                ? 'Đang bám sát lời thoại theo thời gian thực...'
                : 'Đã đồng bộ xong phụ đề cho toàn bộ video.'
            );
            break;
          }
          const totalDone = segments.length;
          lastProgressIntRef.current = 100;
          setGenerationProgress(100);
          setIsGenerating(false);
          setStatusMessage(
            totalDone > 0
              ? 'Đã tạo xong phụ đề cho toàn bộ video.'
              : 'Không phát hiện lời thoại rõ ràng trong video.'
          );
          break;
        }

        nextSeg.transcribed = true;
        const completedBefore = segments.filter((s) => s.transcribed).length;

        const slice = new Float32Array(nextSeg.pcm);
        const jobId = `lookahead-${Date.now()}-${Math.round(nextSeg.startSec * 10)}`;

        setStatusMessage(
          isRealtime
            ? `Đang nghe thời gian thực (+${Math.max(0, Math.round(nextSeg.startSec - now))}s)...`
            : `Đang quét phụ đề (${completedBefore}/${segments.length})...`
        );

        let chunkCues: Array<{startTime: number; endTime: number; text: string}> = [];
        try {
          chunkCues = await new Promise((resolve, reject) => {
            const timeoutMs = isRealtime ? 25000 : 45000;
            const timerId = window.setTimeout(() => {
              if (pendingBatchResolverRef.current.has(jobId)) {
                pendingBatchResolverRef.current.delete(jobId);
                reject(new Error('timeout'));
              }
            }, timeoutMs);
            pendingBatchResolverRef.current.set(jobId, {
              resolve: (res) => {
                window.clearTimeout(timerId);
                resolve(res);
              },
              reject: (err) => {
                window.clearTimeout(timerId);
                reject(err);
              },
            });
            worker.postMessage(
              {
                type: 'transcribe',
                jobId,
                audio: slice,
                language: whisperLangRef.current,
                startTimeOffset: nextSeg.startSec,
              },
              [slice.buffer]
            );
          });
        } catch {
          const pct =
            segments.length > 0 ? Math.round((completedBefore / segments.length) * 100) : 0;
          if (pct !== lastProgressIntRef.current) {
            lastProgressIntRef.current = pct;
            setGenerationProgress(pct);
          }
          continue;
        }

        if (activeMediaIdRef.current !== targetMediaId || !isLiveEnabledRef.current) {
          break;
        }

        const pct =
          segments.length > 0 ? Math.round((completedBefore / segments.length) * 100) : 0;
        if (pct !== lastProgressIntRef.current) {
          lastProgressIntRef.current = pct;
          setGenerationProgress(pct);
        }

        if (chunkCues.length > 0) {
          const additions: SubtitleCue[] = chunkCues.map((c, idx) => ({
            id: `lh-${Math.round(c.startTime * 100)}-${idx}-${Date.now()}`,
            startTime: c.startTime,
            endTime: c.endTime,
            text: c.text,
            source: 'auto-whisper',
          }));

          setSubtitlesEnabled(true);
          setCues((prev) => {
            const cleaned = prev.filter(
              (old) =>
                old.source !== 'auto-whisper' ||
                old.endTime < nextSeg!.startSec - 0.05 ||
                old.startTime > nextSeg!.endSec + 0.05
            );
            return [...cleaned, ...additions].sort((a, b) => a.startTime - b.startTime);
          });
          if (autoTranslateTargetRef.current !== 'off') {
            enqueueLiveTranslationRef.current?.(
              additions.map((c) => ({id: c.id, text: c.text}))
            );
          }
        }

        // Brief breathing yield so video decoding & UI compositor stay silky smooth
        await new Promise<void>((r) => window.setTimeout(r, isRealtime ? 120 : 60));
      }
    } finally {
      lookaheadPumpingRef.current = false;
    }
  }, [ensureWorker]);

  const flushSpeechBufferToWorker = useCallback(() => {
    const chunks = speechChunksRef.current;
    const startOffset = speechStartTimeRef.current;
    speechChunksRef.current = [];
    speechStartTimeRef.current = null;
    silenceFramesRef.current = 0;

    if (lookaheadStatusRef.current !== 'unsupported') return;
    if (chunks.length === 0 || startOffset === null) return;

    const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
    // Require at least 0.6s of speech so short phrases trigger quickly
    if (totalLen < 9600) return;

    const merged = new Float32Array(totalLen);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.length;
    }

    const normalizedSpeech = normalizePeakPcm(merged, 0.85);
    const worker = whisperWorkerRef.current;
    if (!worker) return;

    if (
      livePendingCountRef.current >= 1 &&
      livePendingSinceRef.current > 0 &&
      Date.now() - livePendingSinceRef.current > 22000
    ) {
      // Safety watchdog: never let a single stalled chunk freeze live subtitles for the whole video
      livePendingCountRef.current = 0;
      livePendingSinceRef.current = 0;
    }

    if (livePendingCountRef.current >= 1) {
      queuedFallbackSpeechRef.current = {
        audio: normalizedSpeech,
        startTimeOffset: Math.max(0, startOffset),
      };
      return;
    }

    livePendingCountRef.current += 1;
    livePendingSinceRef.current = Date.now();
    worker.postMessage(
      {
        type: 'transcribe',
        jobId: `live-${Date.now()}`,
        audio: normalizedSpeech,
        language: whisperLangRef.current,
        startTimeOffset: Math.max(0, startOffset),
      },
      [normalizedSpeech.buffer]
    );
  }, []);

  const ingestLivePcm16kChunk = useCallback(
    (pcm16k: Float32Array, rawRms: number) => {
      const vid = videoRef.current;
      if (!isLiveEnabledRef.current || !vid || vid.paused) return;
      if (lookaheadStatusRef.current !== 'unsupported') return;

      // Warn clearly if audio stream stays completely silent (~8 seconds = 80 * 100ms chunks)
      if (rawRms < 0.0002) {
        liveSilentChunksRef.current += 1;
        if (liveSilentChunksRef.current === 80) {
          setStatusMessage(
            vid.muted
              ? 'Video đang tắt tiếng — hãy bật âm lượng để nghe trực tiếp.'
              : 'Chưa nhận được tín hiệu âm thanh từ video (kiểm tra âm lượng / định dạng âm thanh).'
          );
        }
      } else {
        liveSilentChunksRef.current = 0;
      }

      const activeGain = vid.muted ? 0 : Math.max(0.15, vid.volume);
      const gainComp = activeGain > 0 ? Math.min(3.5, 1 / activeGain) : 0;
      const rms = rawRms * gainComp;

      let chunk = pcm16k;
      if (gainComp > 0 && Math.abs(gainComp - 1) > 0.1) {
        chunk = new Float32Array(pcm16k.length);
        for (let i = 0; i < pcm16k.length; i++) {
          const v = pcm16k[i] * gainComp;
          chunk[i] = v > 1 ? 1 : v < -1 ? -1 : v;
        }
      }

      const nowTime = vid.currentTime;
      if (rms > 0.006) {
        if (speechStartTimeRef.current === null) {
          speechStartTimeRef.current = Math.max(0, nowTime - chunk.length / 16000 - 0.15);
          if (preRollChunksRef.current.length > 0) {
            speechChunksRef.current.push(...preRollChunksRef.current);
            preRollChunksRef.current = [];
          }
        }
        speechChunksRef.current.push(chunk);
        silenceFramesRef.current = 0;

        const totalSamples = speechChunksRef.current.reduce(
          (sum, arr) => sum + arr.length,
          0
        );
        // Emit ~2.4s utterances in live streaming mode for tighter real-time sync
        if (totalSamples >= 16000 * 2.4) {
          flushSpeechBufferToWorker();
        }
      } else if (speechStartTimeRef.current !== null) {
        silenceFramesRef.current++;
        speechChunksRef.current.push(chunk);
        // ~0.3s of silence (3 chunks * 100ms) ends the phrase crisply
        if (silenceFramesRef.current >= 3) {
          flushSpeechBufferToWorker();
        }
      } else {
        preRollChunksRef.current.push(chunk);
        if (preRollChunksRef.current.length > 2) {
          preRollChunksRef.current.shift();
        }
      }
    },
    [flushSpeechBufferToWorker]
  );

  // Connect Web Audio Graph using off-main-thread AudioWorklet (falls back to ScriptProcessorNode only if unavailable)
  const ensureAudioGraph = useCallback(() => {
    const video = videoRef.current;
    if (!video || audioGraphConnectingRef.current) return;

    if (audioCtxRef.current && connectedVideoElRef.current !== video) {
      workletNodeRef.current?.disconnect();
      workletNodeRef.current = null;
      silentGainRef.current?.disconnect();
      silentGainRef.current = null;
      audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
      sourceNodeRef.current = null;
      analyserRef.current = null;
      processorRef.current = null;
      connectedVideoElRef.current = null;
      setAnalyserNode(null);
    }

    if (!audioCtxRef.current) {
      audioGraphConnectingRef.current = true;
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      connectedVideoElRef.current = video;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyserRef.current = analyser;
      setAnalyserNode(analyser);

      const source = ctx.createMediaElementSource(video);
      sourceNodeRef.current = source;

      // Untouched audio straight to speakers + analyser tap
      source.connect(ctx.destination);
      source.connect(analyser);

      createLivePcm16kNode(ctx, ingestLivePcm16kChunk)
        .then((workletNode) => {
          if (audioCtxRef.current !== ctx) {
            workletNode?.disconnect();
            return;
          }
          if (workletNode) {
            // Pull AudioWorklet through a muted GainNode into destination so Chromium
            // NEVER suspends or garbage-collects it during long 20+ minute videos.
            const silentGain = ctx.createGain();
            silentGain.gain.value = 0;
            workletNodeRef.current = workletNode;
            silentGainRef.current = silentGain;
            source.connect(workletNode);
            workletNode.connect(silentGain);
            silentGain.connect(ctx.destination);
          } else {
            // Legacy fallback only when AudioWorklet isn't available
            const processor = ctx.createScriptProcessor(4096, 2, 1);
            processorRef.current = processor;
            const silentGain = ctx.createGain();
            silentGain.gain.value = 0;
            silentGainRef.current = silentGain;

            processor.onaudioprocess = (ev) => {
              if (!isLiveEnabledRef.current || lookaheadStatusRef.current !== 'unsupported') {
                return;
              }
              const ch0 = ev.inputBuffer.getChannelData(0);
              const ch1 =
                ev.inputBuffer.numberOfChannels > 1
                  ? ev.inputBuffer.getChannelData(1)
                  : null;
              const mono = new Float32Array(ch0.length);
              for (let i = 0; i < ch0.length; i++) {
                mono[i] = ch1 ? (ch0[i] + ch1[i]) * 0.5 : ch0[i];
              }
              const rms = computeRms(mono);
              const resampled = downsampleTo16k(mono, ctx.sampleRate);
              ingestLivePcm16kChunk(resampled, rms);
            };

            source.connect(processor);
            processor.connect(silentGain);
            silentGain.connect(ctx.destination);
          }
        })
        .finally(() => {
          audioGraphConnectingRef.current = false;
        });
    }

    if (audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => undefined);
    }
  }, [ingestLivePcm16kChunk]);

  useEffect(() => {
    if (!isGenerating || !activeMedia || whisperState !== 'ready') {
      return;
    }

    const buildSegmentsFromPcm = (pcm: Float32Array, mode: 'realtime' | 'full') => {
      const segments =
        mode === 'realtime'
          ? segmentSpeechFrom16kPcm(pcm, 5.0, 3.0)
          : segmentSpeechFrom16kPcm(pcm, 22, 14);
      segmentModeRef.current = mode;
      lookaheadSegmentsRef.current = segments.map((s) => ({
        ...s,
        transcribed: false,
      }));
      lookaheadStatusRef.current = 'ready';
      if (segments.length > 0) {
        pumpLookahead();
      } else {
        setIsGenerating(false);
        setStatusMessage('Không phát hiện lời thoại rõ ràng trong video.');
      }
    };

    if (lookaheadMediaIdRef.current === activeMedia.id) {
      if (lookaheadStatusRef.current === 'ready') {
        if (
          rawPcmCacheRef.current?.mediaId === activeMedia.id &&
          segmentModeRef.current !== transcriptionMode
        ) {
          buildSegmentsFromPcm(rawPcmCacheRef.current.pcm, transcriptionMode);
        } else {
          pumpLookahead();
        }
      } else if (lookaheadStatusRef.current === 'unsupported') {
        ensureAudioGraph();
      }
      return;
    }

    lookaheadMediaIdRef.current = activeMedia.id;
    lookaheadSegmentsRef.current = [];
    segmentModeRef.current = null;

    // Avoid heavy whole-file decodeAudioData on large files to protect RAM on long movies
    // (realtime streams directly via AudioWorklet with ~0 MB PCM buffer overhead).
    const maxDecodeBytes =
      transcriptionModeRef.current === 'realtime'
        ? 50 * 1024 * 1024
        : 200 * 1024 * 1024;

    if (activeMedia.sizeBytes > maxDecodeBytes) {
      lookaheadStatusRef.current = 'unsupported';
      ensureAudioGraph();
      const tooBigForFull = transcriptionModeRef.current === 'full';
      setStatusMessage(
        videoRef.current?.muted
          ? 'Video đang tắt tiếng — hãy bật âm lượng để tạo phụ đề thời gian thực.'
          : tooBigForFull
          ? 'Video lớn (>200 MB) — đã chuyển sang nghe thời gian thực để tránh tràn RAM.'
          : 'Đang nghe thời gian thực trực tiếp theo luồng phát...'
      );
      return;
    }

    let cancelled = false;
    lookaheadStatusRef.current = 'decoding';
    lastProgressIntRef.current = 0;
    setGenerationProgress(0);
    setStatusMessage('Đang chuẩn bị rãnh âm thanh 16kHz...');

    extractFullAudio16kFromUrl(activeMedia.url)
      .then((pcm) => {
        if (cancelled || activeMediaIdRef.current !== activeMedia.id) return;
        rawPcmCacheRef.current = {mediaId: activeMedia.id, pcm};
        buildSegmentsFromPcm(pcm, transcriptionModeRef.current);
      })
      .catch(() => {
        if (cancelled || activeMediaIdRef.current !== activeMedia.id) return;
        lookaheadStatusRef.current = 'unsupported';
        ensureAudioGraph();
        setStatusMessage(
          videoRef.current?.muted
            ? 'Video đang tắt tiếng — hãy bật âm lượng để tạo phụ đề thời gian thực.'
            : 'Đang nghe thời gian thực trực tiếp theo luồng phát...'
        );
      });

    return () => {
      cancelled = true;
    };
  }, [isGenerating, activeMedia, whisperState, transcriptionMode, pumpLookahead, ensureAudioGraph]);

  useEffect(() => {
    // Only attach live AudioWorklet capture when direct audio decode isn't used
    if (isGenerating && activeMedia && lookaheadStatusRef.current === 'unsupported') {
      ensureAudioGraph();
    }
  }, [isGenerating, activeMedia, isPlaying, ensureAudioGraph]);

  // Auto-wipe subtitle session data & translation cache when switching or closing video
  const prevMediaIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (prevMediaIdRef.current !== null && prevMediaIdRef.current !== activeMediaId) {
      clearAllSubtitleSessionData();
    } else if (activeMediaId === null) {
      clearAllSubtitleSessionData();
    }
    prevMediaIdRef.current = activeMediaId;
  }, [activeMediaId, clearAllSubtitleSessionData]);

  // Auto-wipe session subtitle state on window/app exit so no temp data lingers
  useEffect(() => {
    const handleExitWipe = () => {
      translatorWorkerRef.current?.postMessage({type: 'clear-cache'});
    };
    window.addEventListener('pagehide', handleExitWipe);
    window.addEventListener('beforeunload', handleExitWipe);
    return () => {
      window.removeEventListener('pagehide', handleExitWipe);
      window.removeEventListener('beforeunload', handleExitWipe);
    };
  }, []);

  const handleAutoTranslateChange = useCallback(
    (target: 'off' | TranslationTarget) => {
      setAutoTranslateTarget(target);
      autoTranslateTargetRef.current = target;
      if (target === 'off') {
        liveTranslateQueueRef.current = [];
        pendingLiveTranslateIdsRef.current.clear();
        setTranslateStatus('Đã tắt dịch trực tiếp.');
        return;
      }
      setSubtitlesEnabled(true);
      setTranslateStatus(
        target === 'vi'
          ? 'Đã bật dịch trực tiếp sang Tiếng Việt.'
          : 'Đã bật dịch trực tiếp sang Tiếng Anh.'
      );
      if (cues.length > 0) {
        const now = videoRef.current?.currentTime ?? currentTimeRef.current;
        const untranslated = cues
          .filter((c) => !c.originalText || c.originalText === c.text)
          .sort((a, b) => {
            const aAhead = a.endTime >= now ? 0 : 1;
            const bAhead = b.endTime >= now ? 0 : 1;
            if (aAhead !== bAhead) return aAhead - bAhead;
            return Math.abs(a.startTime - now) - Math.abs(b.startTime - now);
          })
          .map((c) => ({id: c.id, text: c.originalText ?? c.text}));
        if (untranslated.length > 0) {
          enqueueLiveTranslation(untranslated, false);
        }
      }
    },
    [cues, enqueueLiveTranslation]
  );

  const handleCloseActiveMedia = useCallback(() => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => undefined);
    }
    if (videoRef.current) {
      videoRef.current.pause();
    }
    setActiveMediaId(null);
    setCurrentTime(0);
    setDuration(0);
    setIsPlaying(false);
    clearAllSubtitleSessionData();
  }, [clearAllSubtitleSessionData]);

  // Toggle Real-Time Playhead-First Subtitle Mode
  const handleToggleRealtime = useCallback(() => {
    if (!activeMedia) return;
    if (isGenerating && transcriptionMode === 'realtime') {
      setIsGenerating(false);
      flushSpeechBufferToWorker();
      if (liveStreamTimerRef.current) {
        window.clearTimeout(liveStreamTimerRef.current);
        liveStreamTimerRef.current = null;
      }
      setLiveStreamCues([]);
      setStatusMessage('Đã tắt phụ đề thời gian thực.');
      return;
    }

    setSubtitlesEnabled(true);
    setTranscriptionMode('realtime');
    transcriptionModeRef.current = 'realtime';
    setIsGenerating(true);

    if (whisperStateRef.current !== 'ready' && whisperStateRef.current !== 'transcribing') {
      handleLoadWhisperModel(cachedWhisperModels.includes(STANDARD_WHISPER_MODEL_ID));
    } else if (lookaheadStatusRef.current === 'unsupported') {
      ensureAudioGraph();
      setStatusMessage('Đang nghe trực tiếp theo luồng phát...');
    } else if (lookaheadStatusRef.current === 'ready') {
      pumpLookahead();
    } else {
      setStatusMessage('Đang bật phụ đề thời gian thực...');
    }
  }, [
    activeMedia,
    isGenerating,
    transcriptionMode,
    cachedWhisperModels,
    ensureAudioGraph,
    flushSpeechBufferToWorker,
    handleLoadWhisperModel,
    pumpLookahead,
  ]);

  // Toggle Full-Video Batch Scan Mode (also starts from playhead, finishes whole video)
  const handleToggleFullScan = useCallback(() => {
    if (!activeMedia) return;
    if (isGenerating && transcriptionMode === 'full') {
      setIsGenerating(false);
      setStatusMessage('Đã tạm dừng quét phụ đề.');
      return;
    }

    setSubtitlesEnabled(true);

    const allDone =
      lookaheadSegmentsRef.current.length > 0 &&
      lookaheadSegmentsRef.current.every((s) => s.transcribed);
    if (allDone || generationProgress >= 99.5) {
      lookaheadSegmentsRef.current.forEach((s) => {
        s.transcribed = false;
      });
      setCues((prev) => prev.filter((c) => c.source !== 'auto-whisper'));
      lastProgressIntRef.current = 0;
      setGenerationProgress(0);
    }

    setTranscriptionMode('full');
    transcriptionModeRef.current = 'full';
    setIsGenerating(true);

    if (whisperStateRef.current !== 'ready' && whisperStateRef.current !== 'transcribing') {
      handleLoadWhisperModel(cachedWhisperModels.includes(STANDARD_WHISPER_MODEL_ID));
    } else if (lookaheadStatusRef.current === 'ready') {
      pumpLookahead();
    }
  }, [
    activeMedia,
    isGenerating,
    transcriptionMode,
    generationProgress,
    cachedWhisperModels,
    handleLoadWhisperModel,
    pumpLookahead,
  ]);

  // File Import, Folder Import & Drag-and-Drop
  const handleFilesAdded = useCallback(
    async (fileList: FileList | File[], replaceQueue = false) => {
      const files = Array.from(fileList).sort((a, b) =>
        a.name.localeCompare(b.name, undefined, {numeric: true, sensitivity: 'base'})
      );
      if (files.length === 0) return;

      const mediaItems: MediaItem[] = [];

      for (const file of files) {
        const kind = detectMediaKind(file);
        if (kind === 'subtitle') {
          const text = await file.text();
          const parsed = parseSubtitleFile(text, getExtension(file.name));
          if (parsed.length > 0) {
            setCues(parsed);
            setSubtitlesEnabled(true);
            setActiveTab('subtitles');
          }
          continue;
        }

        if (kind === 'video' || kind === 'audio') {
          const url = URL.createObjectURL(file);
          mediaItems.push({
            id: `media-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            name: file.name,
            url,
            file,
            format: getExtension(file.name) || 'mp4',
            mediaType: kind,
            sizeBytes: file.size,
            duration: 0,
            addedAt: Date.now(),
          });
        }
      }

      if (mediaItems.length > 0) {
        setPlaylist((prev) => {
          if (replaceQueue) {
            prev.forEach((p) => {
              if (p.url.startsWith('blob:')) URL.revokeObjectURL(p.url);
            });
            return mediaItems;
          }
          return [...mediaItems, ...prev];
        });
        setActiveMediaId(mediaItems[0].id);
        setAbLoop({pointA: null, pointB: null, enabled: false});
        setMediaError(null);
        setCurrentTime(0);
        window.setTimeout(() => {
          videoRef.current?.play().catch(() => undefined);
        }, 80);
      }
    },
    []
  );

  // Open an entire Windows 11 folder so Next/Back navigates all videos inside it
  const handleOpenFolderPicker = useCallback(async () => {
    const win = window as Window & {
      showDirectoryPicker?: () => Promise<{
        values: () => AsyncIterable<{
          kind: 'file' | 'directory';
          name: string;
          getFile?: () => Promise<File>;
        }>;
      }>;
    };

    if (win.showDirectoryPicker) {
      try {
        const dirHandle = await win.showDirectoryPicker();
        const collected: File[] = [];
        for await (const entry of dirHandle.values()) {
          if (entry.kind === 'file' && entry.getFile) {
            const f = await entry.getFile();
            const kind = detectMediaKind(f);
            if (kind === 'video' || kind === 'audio') {
              collected.push(f);
            }
          }
        }
        if (collected.length > 0) {
          await handleFilesAdded(collected, true);
        }
        return;
      } catch (err) {
        if ((err as {name?: string})?.name === 'AbortError') return;
        // Fall through to webkitdirectory input if blocked in iframe
      }
    }

    folderInputRef.current?.click();
  }, [handleFilesAdded]);

  // Windows 11 File Handling Launch Queue API + Electron Explorer "Open With" support
  const ingestDesktopEntriesRef = useRef<
    ((entries: Array<{name: string; url: string; sizeBytes: number; ext: string; selected?: boolean}>) => Promise<void>) | null
  >(null);

  useEffect(() => {
    interface DesktopLaunchEntry {
      name: string;
      url: string;
      sizeBytes: number;
      ext: string;
      selected?: boolean;
    }

    const win = window as Window & {
      launchQueue?: {
        setConsumer: (
          cb: (params: {files: Array<{getFile: () => Promise<File>}>}) => void
        ) => void;
      };
      hdDesktop?: {
        getLaunchFiles?: () => Promise<DesktopLaunchEntry[]>;
        getFolderSiblings?: (selectedUrl: string) => Promise<DesktopLaunchEntry[]>;
        openFileDialog?: () => Promise<DesktopLaunchEntry[]>;
        onOpenFiles?: (cb: (entries: DesktopLaunchEntry[]) => void) => () => void;
      };
    };

    if (win.launchQueue?.setConsumer) {
      win.launchQueue.setConsumer(async (launchParams) => {
        if (!launchParams.files || launchParams.files.length === 0) return;
        const resolved = await Promise.all(launchParams.files.map((h) => h.getFile()));
        handleFilesAdded(resolved);
      });
    }

    const loadSubtitleEntry = (entry: DesktopLaunchEntry, expectedMediaId: string | null) => {
      const ext = entry.ext.toLowerCase();
      fetch(entry.url)
        .then((res) => res.text())
        .then((text) => {
          if (expectedMediaId && activeMediaIdRef.current !== expectedMediaId) return;
          const parsed = parseSubtitleFile(text, ext);
          if (parsed.length > 0) {
            setCues(parsed);
            setSubtitlesEnabled(true);
          }
        })
        .catch(() => {
          // Ignore unreadable subtitle launch entry
        });
    };

    const ingestDesktopEntries = async (entries: DesktopLaunchEntry[]) => {
      if (!entries || entries.length === 0) return;
      const items: MediaItem[] = [];
      const subtitleEntries: DesktopLaunchEntry[] = [];
      let selectedItemId: string | null = null;
      let selectedUrl: string | null = null;

      for (const entry of entries) {
        const ext = entry.ext.toLowerCase();
        if (SUPPORTED_SUB_EXTS.includes(ext)) {
          subtitleEntries.push(entry);
          continue;
        }

        const isAudio = SUPPORTED_AUDIO_EXTS.includes(ext);
        const itemId = `desktop-${Date.now()}-${items.length}-${Math.random()
          .toString(36)
          .slice(2, 6)}`;
        items.push({
          id: itemId,
          name: entry.name,
          url: entry.url,
          format: ext || 'mp4',
          mediaType: isAudio ? 'audio' : 'video',
          sizeBytes: entry.sizeBytes,
          duration: 0,
          addedAt: Date.now(),
        });
        if (entry.selected) {
          selectedItemId = itemId;
          selectedUrl = entry.url;
        }
      }

      if (items.length > 0) {
        const targetId = selectedItemId || items[0].id;
        const targetUrl = selectedUrl || items[0].url;
        setPlaylist((prev) => {
          prev.forEach((p) => {
            if (p.url.startsWith('blob:')) URL.revokeObjectURL(p.url);
          });
          return items;
        });
        setActiveMediaId(targetId);
        if (subtitleEntries.length === 0) {
          setCues([]);
        } else {
          loadSubtitleEntry(subtitleEntries[0], targetId);
        }
        setAbLoop({pointA: null, pointB: null, enabled: false});
        setMediaError(null);
        setCurrentTime(0);

        // When launched with a single media file, load sibling folder items & matching
        // subtitle asynchronously AFTER the video has already started playing.
        if (items.length === 1 && win.hdDesktop?.getFolderSiblings) {
          window.setTimeout(() => {
            win.hdDesktop
              ?.getFolderSiblings?.(targetUrl)
              .then((siblings) => {
                if (!siblings || siblings.length <= 1) return;
                if (activeMediaIdRef.current !== targetId) return;

                const subSiblings: DesktopLaunchEntry[] = [];
                const merged: MediaItem[] = [];
                for (const s of siblings) {
                  const sExt = s.ext.toLowerCase();
                  if (SUPPORTED_SUB_EXTS.includes(sExt)) {
                    subSiblings.push(s);
                    continue;
                  }
                  if (s.url === targetUrl) {
                    merged.push(items[0]);
                  } else {
                    const isAudio = SUPPORTED_AUDIO_EXTS.includes(sExt);
                    merged.push({
                      id: `desktop-sib-${Date.now()}-${merged.length}-${Math.random()
                        .toString(36)
                        .slice(2, 6)}`,
                      name: s.name,
                      url: s.url,
                      format: sExt || 'mp4',
                      mediaType: isAudio ? 'audio' : 'video',
                      sizeBytes: s.sizeBytes,
                      duration: 0,
                      addedAt: Date.now(),
                    });
                  }
                }
                if (merged.length > 1) {
                  setPlaylist(merged);
                }
                if (subtitleEntries.length === 0 && subSiblings.length > 0) {
                  loadSubtitleEntry(subSiblings[0], targetId);
                }
              })
              .catch(() => undefined);
          }, 500);
        }
      } else if (subtitleEntries.length > 0) {
        loadSubtitleEntry(subtitleEntries[0], activeMediaIdRef.current);
      }
    };

    ingestDesktopEntriesRef.current = ingestDesktopEntries;

    win.hdDesktop?.getLaunchFiles?.().then(ingestDesktopEntries).catch(() => undefined);
    const unsubscribe = win.hdDesktop?.onOpenFiles?.((entries) => {
      ingestDesktopEntries(entries);
    });

    return () => {
      ingestDesktopEntriesRef.current = null;
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, [handleFilesAdded]);

  const handleOpenFilePicker = useCallback(async () => {
    const win = window as Window & {
      hdDesktop?: {
        openFileDialog?: () => Promise<
          Array<{
            name: string;
            url: string;
            sizeBytes: number;
            ext: string;
            selected?: boolean;
          }>
        >;
      };
    };

    if (win.hdDesktop?.openFileDialog && ingestDesktopEntriesRef.current) {
      try {
        const entries = await win.hdDesktop.openFileDialog();
        if (entries && entries.length > 0) {
          await ingestDesktopEntriesRef.current(entries);
        }
        return;
      } catch {
        // Fall back to standard file input if desktop dialog fails
      }
    }

    fileInputRef.current?.click();
  }, []);

  // Transport Controls
  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video || !activeMedia) return;
    if (audioCtxRef.current?.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => undefined);
    }
    if (video.paused) {
      video.play().catch(() => undefined);
    } else {
      video.pause();
    }
  }, [activeMedia]);

  const seekTo = useCallback(
    (time: number) => {
      const video = videoRef.current;
      if (!video) return;
      const nextTime = Math.max(0, time);
      video.currentTime = nextTime;
      setCurrentTime(nextTime);
      speechChunksRef.current = [];
      speechStartTimeRef.current = null;
      silenceFramesRef.current = 0;
      setLiveStreamCues([]);
      if (isLiveEnabledRef.current && lookaheadStatusRef.current === 'ready') {
        lastLookaheadPokeRef.current = 0;
        pumpLookahead();
      }
    },
    [pumpLookahead]
  );

  const handleVolumeChange = useCallback(
    (val: number) => {
      const clamped = Math.min(1, Math.max(0, val));
      const muted = clamped === 0;
      setVolume(clamped);
      setIsMuted(muted);
      saveAudioSettings(clamped, muted);
      if (videoRef.current) {
        videoRef.current.volume = clamped;
        videoRef.current.muted = muted;
      }
    },
    []
  );

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      if (videoRef.current) videoRef.current.muted = next;
      saveAudioSettings(volume, next);
      return next;
    });
  }, [volume]);

  const handlePlaybackRate = useCallback((rate: number) => {
    setPlaybackRate(rate);
    if (videoRef.current) videoRef.current.playbackRate = rate;
  }, []);

  const selectMediaById = useCallback(
    (id: string) => {
      setActiveMediaId(id);
      setAbLoop({pointA: null, pointB: null, enabled: false});
      setMediaError(null);
      setCurrentTime(0);
      window.setTimeout(() => {
        if (audioCtxRef.current?.state === 'suspended') {
          audioCtxRef.current.resume().catch(() => undefined);
        }
        videoRef.current?.play().catch(() => undefined);
      }, 60);
    },
    []
  );

  const handlePrevMedia = useCallback(() => {
    if (!hasPrev) return;
    const prevItem = playlist[activeIndex - 1];
    if (prevItem) selectMediaById(prevItem.id);
  }, [hasPrev, playlist, activeIndex, selectMediaById]);

  const handleNextMedia = useCallback(() => {
    if (!hasNext) return;
    const nextItem = playlist[activeIndex + 1];
    if (nextItem) selectMediaById(nextItem.id);
  }, [hasNext, playlist, activeIndex, selectMediaById]);

  const handleMediaEnded = useCallback(() => {
    if (!isLooping && !abLoop.enabled && hasNext) {
      handleNextMedia();
    }
  }, [isLooping, abLoop.enabled, hasNext, handleNextMedia]);

  const handleSetPointA = useCallback(() => {
    setAbLoop({pointA: currentTime, pointB: null, enabled: false});
  }, [currentTime]);

  const handleSetPointB = useCallback(() => {
    setAbLoop((prev) => {
      const a = prev.pointA ?? 0;
      let b = currentTime;
      if (Math.abs(b - a) < 0.3) {
        b = Math.min(duration || a + 1, a + 1);
      }
      const start = Math.min(a, b);
      const end = Math.max(a, b);
      return {pointA: start, pointB: end, enabled: true};
    });
  }, [currentTime, duration]);

  const handleClearABLoop = useCallback(() => {
    setAbLoop({pointA: null, pointB: null, enabled: false});
  }, []);

  const handleABLoopAction = useCallback(() => {
    if (abLoop.pointA === null) {
      handleSetPointA();
    } else if (abLoop.pointB === null) {
      handleSetPointB();
    } else {
      handleClearABLoop();
    }
  }, [abLoop, handleSetPointA, handleSetPointB, handleClearABLoop]);

  // Global Keyboard Shortcuts (Windows 11 Desktop Media Player Standard)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        handleOpenFilePicker();
        return;
      }

      switch (e.key.toLowerCase()) {
        case ' ':
          e.preventDefault();
          togglePlay();
          break;
        case 'j':
          seekTo(currentTime - 10);
          break;
        case 'l':
          seekTo(currentTime + 10);
          break;
        case 'arrowleft':
          seekTo(currentTime - 5);
          break;
        case 'arrowright':
          seekTo(currentTime + 5);
          break;
        case 'pageup':
          e.preventDefault();
          handlePrevMedia();
          break;
        case 'pagedown':
          e.preventDefault();
          handleNextMedia();
          break;
        case '[':
          handleSetPointA();
          break;
        case ']':
          handleSetPointB();
          break;
        case '\\':
          handleClearABLoop();
          break;
        case 'm':
          toggleMute();
          break;
        case 'c':
          setSubtitlesEnabled((s) => !s);
          break;
        case 'z': {
          const step = e.shiftKey ? -0.5 : -0.1;
          setSubtitleOffsetSec((prev) => {
            const next = Math.max(-30, Math.min(30, Math.round((prev + step) * 10) / 10));
            setStatusMessage(
              `Độ trễ phụ đề: ${next > 0 ? '+' : ''}${next.toFixed(1)}s`
            );
            return next;
          });
          break;
        }
        case 'x': {
          const step = e.shiftKey ? 0.5 : 0.1;
          setSubtitleOffsetSec((prev) => {
            const next = Math.max(-30, Math.min(30, Math.round((prev + step) * 10) / 10));
            setStatusMessage(
              `Độ trễ phụ đề: ${next > 0 ? '+' : ''}${next.toFixed(1)}s`
            );
            return next;
          });
          break;
        }
        case 'f':
          if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => undefined);
          } else {
            document
              .querySelector('[data-video-stage="true"]')
              ?.requestFullscreen()
              .catch(() => undefined);
          }
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    togglePlay,
    seekTo,
    currentTime,
    toggleMute,
    handlePrevMedia,
    handleNextMedia,
    handleSetPointA,
    handleSetPointB,
    handleClearABLoop,
    handleOpenFilePicker,
  ]);

  const downloadTextFile = (filename: string, content: string) => {
    const blob = new Blob([content], {type: 'text/plain;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingFile(false);
      }}
      onDrop={async (e) => {
        e.preventDefault();
        setIsDraggingFile(false);

        const items = e.dataTransfer.items;
        if (items && items.length > 0) {
          const collectedFiles: File[] = [];
          let hasDirectory = false;

          const readEntry = async (entry: FileSystemEntry): Promise<void> => {
            if (entry.isFile) {
              const file = await new Promise<File>((resolve, reject) => {
                (entry as FileSystemFileEntry).file(resolve, reject);
              });
              collectedFiles.push(file);
            } else if (entry.isDirectory) {
              hasDirectory = true;
              const reader = (entry as FileSystemDirectoryEntry).createReader();
              const readBatch = (): Promise<FileSystemEntry[]> =>
                new Promise((resolve, reject) => reader.readEntries(resolve, reject));
              let batch = await readBatch();
              while (batch.length > 0) {
                for (const child of batch) {
                  await readEntry(child);
                }
                batch = await readBatch();
              }
            }
          };

          const entries = Array.from(items)
            .map((it) => it.webkitGetAsEntry?.())
            .filter((en): en is FileSystemEntry => Boolean(en));

          if (entries.length > 0) {
            for (const entry of entries) {
              await readEntry(entry);
            }
            if (collectedFiles.length > 0) {
              handleFilesAdded(collectedFiles, hasDirectory);
              return;
            }
          }
        }

        if (e.dataTransfer.files?.length) {
          handleFilesAdded(e.dataTransfer.files);
        }
      }}
      className="relative flex h-full w-full overflow-hidden flex-col bg-[var(--hd-bg-canvas)] text-[var(--hd-text-primary)]"
    >
      {/* Hidden Multi-Format File Picker */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ACCEPT_MEDIA_STRING}
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            handleFilesAdded(e.target.files);
          }
          e.target.value = '';
        }}
      />

      {/* Hidden Directory Picker Fallback for Folder Next/Back Navigation */}
      <input
        ref={folderInputRef}
        type="file"
        multiple
        {...({webkitdirectory: '', directory: ''} as Record<string, string>)}
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            handleFilesAdded(e.target.files, true);
          }
          e.target.value = '';
        }}
      />

      {/* Minimal Title & File Action Bar */}
      <header className="win11-drag shrink-0 z-30 flex items-center justify-between gap-3 border-b border-[var(--hd-border)] bg-[var(--hd-bg-surface)] px-3 py-1">
        <div className="win11-no-drag flex items-center gap-2 min-w-0 flex-1">
          <VintageReelIcon size={20} className="shrink-0" />
          <span
            title={activeMedia ? activeMedia.name : 'HD Player'}
            className="font-display text-xs sm:text-[13px] font-semibold tracking-tight text-[var(--hd-text-primary)] truncate"
          >
            {activeMedia ? activeMedia.name : 'HD Player'}
          </span>
        </div>

        <div className="win11-no-drag flex items-center gap-1.5 shrink-0">
          {activeMedia && (
            <button
              type="button"
              onClick={handleCloseActiveMedia}
              title="Đóng video và tự xóa phụ đề tạm"
              className="inline-flex items-center gap-1 rounded-md border border-[var(--hd-border)] bg-[var(--hd-bg-elevated)] px-2 py-1 text-xs font-medium text-[var(--hd-text-secondary)] hover:border-rose-500/40 hover:text-rose-300 whitespace-nowrap shrink-0 transition cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              Đóng
            </button>
          )}
          <button
            type="button"
            onClick={handleOpenFilePicker}
            style={{
              backgroundColor: 'var(--hd-accent)',
              color: 'var(--hd-accent-contrast)',
              borderRadius: 'var(--hd-radius)',
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold whitespace-nowrap shrink-0 hover:brightness-110 transition cursor-pointer"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            Mở tệp
          </button>
        </div>
      </header>

      {/* Main Seamless Split Workspace */}
      <main className="flex flex-1 flex-col lg:flex-row w-full min-h-0 overflow-hidden bg-black">
        {/* Primary Cinema Viewport */}
        <section className="flex flex-1 flex-col min-w-0 min-h-0 lg:h-full">
          <VideoStage
            media={activeMedia}
            videoRef={videoRef}
            isPlaying={isPlaying}
            currentTime={currentTime}
            duration={duration}
            volume={volume}
            isMuted={isMuted}
            playbackRate={playbackRate}
            isLooping={isLooping}
            colorGrading={colorGrading}
            onSharpnessChange={(sharpness) =>
              setColorGrading((prev) => ({...prev, sharpness}))
            }
            activeSubtitles={activeSubtitles}
            subtitleStyle={subtitleStyle}
            subtitlesEnabled={subtitlesEnabled}
            bilingualSubtitles={bilingualSubtitles}
            videoSizeMode={videoSizeMode}
            onVideoSizeModeChange={setVideoSizeMode}
            hasPrev={hasPrev}
            hasNext={hasNext}
            prevTitle={prevTitle}
            nextTitle={nextTitle}
            onPrev={handlePrevMedia}
            onNext={handleNextMedia}
            onMediaEnded={handleMediaEnded}
            abLoop={abLoop}
            onABLoopAction={handleABLoopAction}
            onClearABLoop={handleClearABLoop}
            analyserNode={analyserNode}
            onTogglePlay={togglePlay}
            onSeek={seekTo}
            onVolumeChange={handleVolumeChange}
            onToggleMute={toggleMute}
            onPlaybackRateChange={handlePlaybackRate}
            onToggleLoop={() => setIsLooping((l) => !l)}
            onOpenFilePicker={handleOpenFilePicker}
            onOpenFolderPicker={handleOpenFolderPicker}
            onCloseMedia={handleCloseActiveMedia}
            onTimeUpdate={(t) => {
              if (
                abLoop.enabled &&
                abLoop.pointA !== null &&
                abLoop.pointB !== null &&
                t >= abLoop.pointB &&
                videoRef.current
              ) {
                videoRef.current.currentTime = abLoop.pointA;
                setCurrentTime(abLoop.pointA);
                return;
              }
              setCurrentTime(t);
              if (isLiveEnabledRef.current && lookaheadStatusRef.current === 'ready') {
                const nowMs = Date.now();
                if (nowMs - lastLookaheadPokeRef.current >= 1200) {
                  lastLookaheadPokeRef.current = nowMs;
                  pumpLookahead();
                }
              }
            }}
            onDurationChange={(dur) => {
              setDuration(dur);
              if (activeMediaId) {
                setPlaylist((prev) =>
                  prev.map((p) => (p.id === activeMediaId ? {...p, duration: dur} : p))
                );
              }
            }}
            onPlayStateChange={(playing) => {
              setIsPlaying(playing);
              if (!playing && isLiveEnabledRef.current) {
                flushSpeechBufferToWorker();
              }
            }}
            onMediaDimensions={(w, h) => {
              if (activeMediaId && w > 0 && h > 0) {
                setPlaylist((prev) =>
                  prev.map((p) =>
                    p.id === activeMediaId ? {...p, width: w, height: h} : p
                  )
                );
              }
            }}
            onMediaError={setMediaError}
            mediaError={mediaError}
            activeTab={activeTab}
            isPanelOpen={isPanelOpen}
            onToggleTab={handleTabToggle}
          />
        </section>

        {/* Right Studio Inspector Sidebar (Seamless hairline docked panel) */}
        {isPanelOpen && (
          <aside className="w-full h-[46%] max-h-[360px] lg:h-auto lg:max-h-none lg:w-[330px] xl:w-[356px] shrink-0 border-t lg:border-t-0 lg:border-l border-[var(--hd-border)] bg-[var(--hd-bg-surface)] overflow-hidden flex flex-col min-h-0">
            <div className="flex items-center justify-between border-b border-[var(--hd-border)] px-3.5 py-2 shrink-0">
              <span className="text-xs font-semibold text-[var(--hd-text-primary)]">
                {activeTab === 'subtitles'
                  ? 'Phụ đề & Dịch thuật'
                  : activeTab === 'color'
                  ? 'Bộ lọc màu điện ảnh'
                  : activeTab === 'playlist'
                  ? 'Danh sách phát'
                  : 'Giao diện & Cài đặt'}
              </span>
              <button
                type="button"
                onClick={() => setIsPanelOpen(false)}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[var(--hd-text-secondary)] hover:bg-white/10 hover:text-[var(--hd-text-primary)] cursor-pointer"
              >
                <PanelRightClose className="h-3.5 w-3.5" />
                Đóng
              </button>
            </div>
            <div className="flex-1 overflow-hidden flex flex-col min-h-0">
              {activeTab === 'subtitles' && (
            <SubtitleStudioPanel
              media={activeMedia}
              cues={cues}
              currentTime={currentTime}
              subtitlesEnabled={subtitlesEnabled}
              onToggleSubtitles={() => setSubtitlesEnabled((s) => !s)}
              subtitleStyle={subtitleStyle}
              onStyleChange={setSubtitleStyle}
              whisperState={whisperState}
              isModelCached={cachedWhisperModels.includes(STANDARD_WHISPER_MODEL_ID)}
              downloadProgress={downloadProgress}
              statusMessage={statusMessage}
              whisperLanguage={whisperLanguage}
              onLanguageChange={setWhisperLanguage}
              isGenerating={isGenerating}
              transcriptionMode={transcriptionMode}
              generationProgress={generationProgress}
              onToggleRealtime={handleToggleRealtime}
              onToggleFullScan={handleToggleFullScan}
              isTranslating={isTranslating}
              translateProgress={translateProgress}
              translateStatus={translateStatus}
              bilingualSubtitles={bilingualSubtitles}
              onToggleBilingual={() => setBilingualSubtitles((b) => !b)}
              subtitleOffsetSec={subtitleOffsetSec}
              onSubtitleOffsetChange={setSubtitleOffsetSec}
              autoTranslateTarget={autoTranslateTarget}
              onAutoTranslateChange={handleAutoTranslateChange}
              onTranslateCues={handleTranslateCues}
              onRestoreOriginalCues={handleRestoreOriginalCues}
              onImportSubtitleFile={async (file) => {
                const text = await file.text();
                const parsed = parseSubtitleFile(text, getExtension(file.name));
                setCues(parsed);
                setSubtitleOffsetSec(0);
                setSubtitlesEnabled(true);
              }}
              onExportSRT={() => {
                const shifted =
                  subtitleOffsetSec === 0
                    ? cues
                    : cues.map((c) => {
                        const start = Math.max(0, c.startTime + subtitleOffsetSec);
                        const end = Math.max(start + 0.2, c.endTime + subtitleOffsetSec);
                        return {...c, startTime: start, endTime: end};
                      });
                downloadTextFile(
                  `${activeMedia?.name ?? 'subtitles'}.srt`,
                  exportToSRT(shifted)
                );
              }}
              onExportVTT={() => {
                const shifted =
                  subtitleOffsetSec === 0
                    ? cues
                    : cues.map((c) => {
                        const start = Math.max(0, c.startTime + subtitleOffsetSec);
                        const end = Math.max(start + 0.2, c.endTime + subtitleOffsetSec);
                        return {...c, startTime: start, endTime: end};
                      });
                downloadTextFile(
                  `${activeMedia?.name ?? 'subtitles'}.vtt`,
                  exportToVTT(shifted)
                );
              }}
              onSeekToCue={seekTo}
              onUpdateCueText={(id, text) =>
                setCues((prev) =>
                  prev.map((c) => (c.id === id ? {...c, text} : c))
                )
              }
              onDeleteCue={(id) =>
                setCues((prev) => prev.filter((c) => c.id !== id))
              }
              onAddManualCue={() => {
                const newCue: SubtitleCue = {
                  id: `manual-${Date.now()}`,
                  startTime: currentTime,
                  endTime: currentTime + 3,
                  text: 'Nhập nội dung phụ đề...',
                  source: 'manual',
                };
                setSubtitlesEnabled(true);
                setCues((prev) =>
                  [...prev, newCue].sort((a, b) => a.startTime - b.startTime)
                );
              }}
              onClearAllCues={() => setCues([])}
            />
          )}

          {activeTab === 'color' && (
            <ColorGradingPanel
              grading={colorGrading}
              onChange={setColorGrading}
              videoRef={videoRef}
              isPlaying={isPlaying}
              hasVideo={Boolean(activeMedia && activeMedia.mediaType === 'video')}
            />
          )}

          {activeTab === 'playlist' && (
            <PlaylistPanel
              items={playlist}
              activeId={activeMediaId}
              onSelect={selectMediaById}
              onRemove={(id) => {
                setPlaylist((prev) => {
                  const target = prev.find((p) => p.id === id);
                  if (target && target.url.startsWith('blob:')) URL.revokeObjectURL(target.url);
                  const next = prev.filter((p) => p.id !== id);
                  if (activeMediaId === id) {
                    setActiveMediaId(next[0]?.id ?? null);
                  }
                  return next;
                });
              }}
              onAddFiles={() => fileInputRef.current?.click()}
              onOpenFolder={handleOpenFolderPicker}
            />
          )}

          {activeTab === 'theme' && (
            <ThemeSettingsPanel
              theme={theme}
              onChange={setTheme}
              isInstallable={isInstallable}
              isInstalled={isInstalled}
              onInstallPWA={install}
            />
          )}
            </div>
          </aside>
        )}
      </main>

      {/* Drag & Drop Window Overlay */}
      {isDraggingFile && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm">
          <div className="rounded-2xl border-2 border-dashed border-[var(--hd-accent)] bg-[var(--hd-bg-surface)] px-10 py-8 text-center shadow-2xl">
            <VintageReelIcon size={56} className="mx-auto mb-3" />
            <p className="font-display text-lg font-semibold text-[var(--hd-text-primary)]">
              Thả tệp vào HD Player để phát ngay
            </p>
            <p className="mt-1 text-xs text-[var(--hd-text-secondary)]">
              Hỗ trợ MP4, MKV, WebM, MOV, MP3, FLAC, WAV và phụ đề SRT / VTT
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
