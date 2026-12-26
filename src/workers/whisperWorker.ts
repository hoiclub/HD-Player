import {env, pipeline} from '@huggingface/transformers';

// Allow browser Cache API persistence so the model works 100% offline once downloaded
env.allowLocalModels = false;
env.useBrowserCache = true;

const STANDARD_MODEL_ID = 'onnx-community/whisper-small';

function configureWasmThreads(): number {
  const canUseThreads =
    typeof self.crossOriginIsolated === 'boolean' && self.crossOriginIsolated;
  const cores =
    typeof navigator !== 'undefined' && navigator.hardwareConcurrency
      ? navigator.hardwareConcurrency
      : 4;
  // Always reserve CPU cores for smooth video decoding and UI rendering
  const threads = canUseThreads
    ? cores <= 2
      ? 1
      : Math.min(4, Math.max(2, cores - 2))
    : 1;

  if (env.backends?.onnx?.wasm) {
    env.backends.onnx.wasm.numThreads = threads;
    env.backends.onnx.wasm.simd = true;
  }
  return threads;
}

const activeWasmThreads = configureWasmThreads();

type AsrPipeline = Awaited<ReturnType<typeof pipeline<'automatic-speech-recognition'>>>;

let transcriber: AsrPipeline | null = null;
let loadedDevice: 'webgpu' | 'wasm' = 'wasm';
let loadedFp16 = false;

interface LoadMessage {
  type: 'load';
  modelId?: string;
}

interface TranscribeMessage {
  type: 'transcribe';
  jobId: string;
  audio: Float32Array;
  language: string;
  startTimeOffset: number;
}

type WorkerIncoming = LoadMessage | TranscribeMessage;

const LANGUAGE_NAME_MAP: Record<string, string> = {
  vi: 'vietnamese',
  en: 'english',
  zh: 'chinese',
  ko: 'korean',
  ja: 'japanese',
};

const HALLUCINATION_PATTERNS = [
  /^[\s.,!?…\-–—~*♪♫\[\]()]+$/,
  /^(thank you( for watching)?|thanks( for watching)?|subscribe|bye|you|okay|oh)\.?$/i,
  /^(subtitles by|amara\.org|transcribed by|captions by)/i,
  /(ghiền mì gõ|lala school|subscribe cho kênh|đăng ký kênh để ủng hộ|hãy đăng ký kênh|đừng quên đăng ký kênh|để không bỏ lỡ những video hấp dẫn)/i,
  /^(cảm ơn (các )?bạn đã (xem|theo dõi|lắng nghe)( video)?|hẹn gặp lại( các bạn)?|tạm biệt|xin chào và hẹn gặp lại)\.?$/i,
  /^(phụ đề được thực hiện bởi|phụ đề bởi|biên tập bởi)/i,
  /^\[(music|âm nhạc|nhạc|applause|tiếng vỗ tay|laughter|cười|silence|im lặng|tiếng ồn|noise|blank_audio)\]$/i,
  /^\((music|âm nhạc|nhạc|applause|laughter|silence|cười)\)$/i,
];

function isCleanSpeechText(raw: string): string | null {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (!clean || clean.length < 2) return null;
  // Filter obvious repetitive garbage loops (e.g., same word/syllable repeated >= 6 times)
  const words = clean.split(' ');
  if (words.length >= 6) {
    let streak = 1;
    for (let i = 1; i < words.length; i++) {
      if (words[i].toLowerCase() === words[i - 1].toLowerCase()) {
        streak++;
        if (streak >= 5) return null;
      } else {
        streak = 1;
      }
    }
  }
  for (const re of HALLUCINATION_PATTERNS) {
    if (re.test(clean)) return null;
  }
  return clean;
}

/**
 * Splits overly long subtitle segments (> 84 chars) into readable timed cues
 * along natural sentence / clause punctuation so captions match spoken cadence.
 */
function splitLongCue(
  startTime: number,
  endTime: number,
  text: string
): Array<{startTime: number; endTime: number; text: string}> {
  const totalDur = Math.max(0.6, endTime - startTime);
  if (text.length <= 84) {
    return [{startTime, endTime, text}];
  }

  // First try splitting on sentence boundaries (. ? ! …)
  const sentences = text
    .split(/(?<=[.?!…])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  let parts: string[] = [];
  if (sentences.length > 1) {
    parts = sentences;
  } else {
    // Fall back to splitting near commas / semicolons into balanced chunks
    const clauses = text
      .split(/(?<=[,;:])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    let buffer = '';
    for (const c of clauses) {
      if (!buffer) {
        buffer = c;
      } else if ((buffer + ' ' + c).length <= 76) {
        buffer += ' ' + c;
      } else {
        parts.push(buffer);
        buffer = c;
      }
    }
    if (buffer) parts.push(buffer);
  }

  // If still a single giant unpunctuated string, split cleanly on spaces near ~68 chars
  if (parts.length <= 1 && text.length > 92) {
    const words = text.split(' ');
    parts = [];
    let buffer = '';
    for (const w of words) {
      if (!buffer) {
        buffer = w;
      } else if ((buffer + ' ' + w).length <= 68) {
        buffer += ' ' + w;
      } else {
        parts.push(buffer);
        buffer = w;
      }
    }
    if (buffer) parts.push(buffer);
  }

  if (parts.length <= 1) {
    return [{startTime, endTime, text}];
  }

  const totalChars = parts.reduce((sum, p) => sum + Math.max(1, p.length), 0);
  const out: Array<{startTime: number; endTime: number; text: string}> = [];
  let cursor = startTime;

  for (let i = 0; i < parts.length; i++) {
    const weight = Math.max(1, parts[i].length) / totalChars;
    const isLast = i === parts.length - 1;
    const nextEnd = isLast ? endTime : Math.min(endTime, cursor + Math.max(0.7, totalDur * weight));
    out.push({
      startTime: cursor,
      endTime: Math.max(cursor + 0.5, nextEnd),
      text: parts[i],
    });
    cursor = Math.max(cursor + 0.5, nextEnd);
  }

  return out;
}

async function loadStandardModel(
  progressCallback: (info: {status?: string; file?: string; progress?: number}) => void
): Promise<{pipe: AsrPipeline; device: 'webgpu' | 'wasm'; fp16: boolean}> {
  // Run verified INT8 Whisper Small (237.5 MB) on multi-threaded CPU WASM SIMD.
  // Dynamic INT8 (_quantized.onnx) is built for CPU WASM — running it on WebGPU causes
  // silent driver hangs / empty outputs on Windows GPUs, while WASM keeps the GPU 100%
  // dedicated to silky-smooth hardware video playback with exact Vietnamese accuracy.
  const wasmAttempts: Array<Record<string, 'q8' | 'q4'>> = [
    {encoder_model: 'q8', decoder_model_merged: 'q8'},
    {encoder_model: 'q4', decoder_model_merged: 'q8'},
  ];

  self.postMessage({
    type: 'status',
    message:
      activeWasmThreads > 1
        ? `Đang nạp Whisper Small (CPU ${activeWasmThreads} luồng)...`
        : 'Đang nạp Whisper Small (CPU/WASM)...',
  });

  let lastErr: unknown;
  for (const dtype of wasmAttempts) {
    try {
      const pipe = await pipeline('automatic-speech-recognition', STANDARD_MODEL_ID, {
        device: 'wasm',
        dtype: dtype as never,
        progress_callback: progressCallback,
      });
      return {pipe, device: 'wasm', fp16: false};
    } catch (err) {
      lastErr = err;
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

self.addEventListener('message', async (event: MessageEvent<WorkerIncoming>) => {
  const msg = event.data;

  if (msg.type === 'load') {
    try {
      if (transcriber) {
        self.postMessage({
          type: 'ready',
          modelId: STANDARD_MODEL_ID,
          device: loadedDevice,
          fp16: loadedFp16,
          threads: activeWasmThreads,
        });
        return;
      }

      const progressCallback = (info: {
        status?: string;
        file?: string;
        progress?: number;
      }) => {
        self.postMessage({
          type: 'progress',
          status: info.status ?? 'loading',
          file: info.file ?? '',
          progress: typeof info.progress === 'number' ? info.progress : 0,
        });
      };

      const loaded = await loadStandardModel(progressCallback);
      transcriber = loaded.pipe;
      loadedDevice = loaded.device;
      loadedFp16 = loaded.fp16;

      self.postMessage({
        type: 'ready',
        modelId: STANDARD_MODEL_ID,
        device: loadedDevice,
        fp16: loadedFp16,
        threads: activeWasmThreads,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      self.postMessage({
        type: 'error',
        error: `Không thể nạp mô hình Whisper Small (${message}). Kiểm tra kết nối mạng ở lần tải đầu tiên.`,
      });
    }
    return;
  }

  if (msg.type === 'transcribe') {
    if (!transcriber) {
      self.postMessage({
        type: 'transcribe-error',
        jobId: msg.jobId,
        error: 'Mô hình Whisper chưa được nạp.',
      });
      return;
    }

    try {
      const durationSec = msg.audio.length / 16000;
      const mappedLang =
        msg.language && msg.language !== 'auto'
          ? LANGUAGE_NAME_MAP[msg.language] ?? msg.language
          : undefined;

      // For pre-segmented speech <= 29s, OMIT chunk_length_s & stride_length_s completely
      // so Whisper runs a single exact native pass anchored strictly to [0, durationSec]
      // with zero stride-trimming drift.
      // Cap max_new_tokens and block 3-gram loops so music/noise can never
      // stall the decoder during real-time playback.
      const maxNewTokens = Math.min(140, Math.max(40, Math.ceil(durationSec * 12)));
      const startedAt = performance.now();

      const options: Record<string, unknown> = {
        return_timestamps: true,
        task: 'transcribe',
        temperature: 0,
        no_repeat_ngram_size: 3,
        max_new_tokens: maxNewTokens,
        ...(mappedLang ? {language: mappedLang} : {}),
        ...(durationSec > 29 ? {chunk_length_s: 30, stride_length_s: 5} : {}),
      };

      const output = await transcriber(msg.audio, options as never);
      const inferenceMs = Math.round(performance.now() - startedAt);
      const result = Array.isArray(output) ? output[0] : output;
      const chunks = (
        result as {
          text?: string;
          chunks?: Array<{text: string; timestamp: [number | null, number | null]}>;
        }
      ).chunks;

      const rawCues: Array<{startTime: number; endTime: number; text: string}> = [];

      if (Array.isArray(chunks) && chunks.length > 0) {
        let prevEnd = 0;
        for (const c of chunks) {
          const clean = isCleanSpeechText(c.text);
          if (!clean) continue;

          const tsStart =
            typeof c.timestamp?.[0] === 'number' && Number.isFinite(c.timestamp[0])
              ? c.timestamp[0]
              : prevEnd;
          const relStart = Math.max(
            prevEnd,
            Math.max(0, Math.min(tsStart, Math.max(0, durationSec - 0.35)))
          );

          const tsEnd =
            typeof c.timestamp?.[1] === 'number' && Number.isFinite(c.timestamp[1])
              ? c.timestamp[1]
              : durationSec;
          const relEnd = Math.max(relStart + 0.5, Math.min(durationSec, tsEnd));
          prevEnd = relEnd;

          rawCues.push({
            startTime: msg.startTimeOffset + relStart,
            endTime: msg.startTimeOffset + relEnd,
            text: clean,
          });
        }
      }

      if (
        rawCues.length === 0 &&
        result &&
        typeof (result as {text?: string}).text === 'string'
      ) {
        const clean = isCleanSpeechText((result as {text: string}).text);
        if (clean) {
          rawCues.push({
            startTime: msg.startTimeOffset,
            endTime: msg.startTimeOffset + Math.max(0.8, durationSec),
            text: clean,
          });
        }
      }

      const cues: Array<{startTime: number; endTime: number; text: string}> = [];
      for (const cue of rawCues) {
        cues.push(...splitLongCue(cue.startTime, cue.endTime, cue.text));
      }

      self.postMessage({
        type: 'transcribe-result',
        jobId: msg.jobId,
        cues,
        inferenceMs,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      self.postMessage({
        type: 'transcribe-error',
        jobId: msg.jobId,
        error: message,
      });
    }
  }
});
