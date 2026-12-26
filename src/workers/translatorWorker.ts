import {env, pipeline} from '@huggingface/transformers';

env.allowLocalModels = false;
env.useBrowserCache = true;

function configureWasmThreads(): number {
  const canUseThreads =
    typeof self.crossOriginIsolated === 'boolean' && self.crossOriginIsolated;
  const cores =
    typeof navigator !== 'undefined' && navigator.hardwareConcurrency
      ? navigator.hardwareConcurrency
      : 4;
  // Reserve at least 2 cores for smooth video decode & Whisper concurrency on multi-core CPUs
  const threads = !canUseThreads
    ? 1
    : cores <= 2
    ? 1
    : Math.min(4, Math.max(2, cores - 2));

  if (env.backends?.onnx?.wasm) {
    env.backends.onnx.wasm.numThreads = threads;
    env.backends.onnx.wasm.simd = true;
  }
  return threads;
}

const activeWasmThreads = configureWasmThreads();

type TranslationPipeline = Awaited<ReturnType<typeof pipeline<'translation'>>>;

interface LoadedModelEntry {
  pipe: TranslationPipeline;
  device: 'wasm';
}

const loadedModels = new Map<string, LoadedModelEntry>();
// Cache translated lines in memory during the current video session so repeated dialogue resolves in 0ms
const translationCache = new Map<string, string>();
const MAX_CACHE_ENTRIES = 2000;

type SourceLang = 'auto' | 'vi' | 'en' | 'zh' | 'ko' | 'ja';
type TranslationEngine = 'envit5' | 'nllb-200' | 'opus-mt';

interface TranslateBatchMessage {
  type: 'translate-cues';
  jobId: string;
  cues: Array<{id: string; text: string}>;
  sourceLang: SourceLang;
  hintLang?: SourceLang;
  targetLang: 'vi' | 'en';
  engine?: TranslationEngine;
  streamPerCue?: boolean;
}

interface PreloadMessage {
  type: 'preload';
  sourceLang: SourceLang;
  targetLang: 'vi' | 'en';
  engine?: TranslationEngine;
}

interface ClearCacheMessage {
  type: 'clear-cache';
}

type WorkerIncoming = TranslateBatchMessage | PreloadMessage | ClearCacheMessage;

// Dedicated bidirectional EN<->VI T5 model (~302 MB q8 vs ~853 MB for NLLB-200).
// Verified fast (~0.37-0.53s/line on 2 CPU cores) with high movie-subtitle accuracy.
const ENVIT5_MODEL_ID = 'huuquyet/envit5-translation';

// Lightweight first-hop models (~104-108 MB q8 each) for ZH/JA/KO -> EN before EnViT5 EN -> VI.
const PIVOT_TO_EN_MODEL: Partial<Record<Exclude<SourceLang, 'auto'>, string>> = {
  zh: 'Xenova/opus-mt-zh-en',
  ko: 'Xenova/opus-mt-ko-en',
  ja: 'Xenova/opus-mt-ja-en',
};

function detectSingleTextLanguage(
  text: string,
  targetLang: 'vi' | 'en',
  fallback: Exclude<SourceLang, 'auto'> = 'en'
): Exclude<SourceLang, 'auto'> {
  const jaCount = (text.match(/[\u3040-\u309f\u30a0-\u30ff]/g) ?? []).length;
  if (jaCount > 0) return 'ja';
  const koCount = (text.match(/[\uac00-\ud7af\u1100-\u11ff]/g) ?? []).length;
  if (koCount > 0) return 'ko';
  const zhCount = (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
  if (zhCount > 0) {
    return fallback === 'ja' ? 'ja' : 'zh';
  }

  const viCount = (
    text.match(
      /[ăâđêôơưĂÂĐÊÔƠƯàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/gi
    ) ?? []
  ).length;
  const latinCount = (text.match(/[a-zA-Z]/g) ?? []).length;

  if (viCount >= 2 || (viCount >= 1 && viCount * 5 >= Math.max(1, latinCount))) {
    return 'vi';
  }
  if (latinCount > 0) {
    // If target is Vietnamese and there are no Vietnamese diacritics, treat Latin text as English
    // so a mismatched Whisper language hint never skips translating English lines.
    if (targetLang === 'vi') return 'en';
    return 'en';
  }
  return fallback;
}

function normalizeInputCase(text: string): string {
  const letters = text.match(/[A-Za-zÀ-ỹ]/g) ?? [];
  if (letters.length < 3) return text;
  // EnViT5 echoes ALL-CAPS English untranslated (e.g. "HELLO EVERYONE" -> "HELLO EVERYONE").
  // Converting ALL-CAPS strings to sentence case fixes translation accuracy immediately.
  const isAllCaps = text === text.toUpperCase() && text !== text.toLowerCase();
  if (!isAllCaps) return text;
  const lower = text.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function cleanEnViT5Output(raw: string, sourceText: string): string {
  let out = raw.replace(/^(vi|en)\s*:\s*/i, '').trim();

  // Strip stray unmatched quotes sometimes emitted on very short exclamations (e.g. " Đúng. " ')
  const srcHasQuotes = /["'“”‘’]/.test(sourceText);
  if (!srcHasQuotes) {
    out = out
      .replace(/^["'“”‘’\s]+/, '')
      .replace(/["'“”‘’\s]+$/, '')
      .replace(/\s+([,.!?;:])/g, '$1')
      .trim();
  }

  return out || sourceText;
}

function setCacheValue(key: string, value: string): void {
  if (translationCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = translationCache.keys().next().value;
    if (oldestKey !== undefined) {
      translationCache.delete(oldestKey);
    }
  }
  translationCache.set(key, value);
}

async function getTranslator(modelId: string): Promise<LoadedModelEntry> {
  const existing = loadedModels.get(modelId);
  if (existing) return existing;

  const isEnViT5 = modelId === ENVIT5_MODEL_ID;
  const shortName = isEnViT5
    ? 'EnViT5 Anh-Việt (~302 MB)'
    : modelId.split('/')[1] ?? modelId;

  const progressCallback = (info: {
    status?: string;
    file?: string;
    progress?: number;
  }) => {
    if ('progress' in info && typeof info.progress === 'number') {
      const pct = Math.round(info.progress);
      self.postMessage({
        type: 'model-progress',
        modelId,
        progress: pct,
        message: `Đang tải bộ dịch (${shortName}): ${pct}%`,
      });
    }
  };

  // Run directly on CPU WASM SIMD (q8) — avoids WebGPU INT8 silent hangs and
  // keeps GPU free for smooth DirectComposition video decoding.
  self.postMessage({
    type: 'status',
    message:
      activeWasmThreads > 1
        ? `Đang nạp ${shortName} trên CPU (${activeWasmThreads} luồng)...`
        : `Đang nạp ${shortName} trên CPU/WASM...`,
  });

  const pipe = await pipeline('translation', modelId, {
    device: 'wasm',
    dtype: 'q8',
    progress_callback: progressCallback,
  });

  const entry: LoadedModelEntry = {pipe, device: 'wasm'};
  loadedModels.set(modelId, entry);
  return entry;
}

async function translateSingleLine(
  cleanText: string,
  cueSource: Exclude<SourceLang, 'auto'>,
  targetLang: 'vi' | 'en'
): Promise<string> {
  if (!cleanText || cueSource === targetLang) {
    return cleanText;
  }

  const normalized = normalizeInputCase(cleanText);
  const cacheKey = `${cueSource}->${targetLang}:${normalized}`;
  const cached = translationCache.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }

  const dynamicMaxTokens = Math.min(180, Math.max(32, normalized.length * 2 + 16));
  let intermediateText = normalized;
  let currentLang: Exclude<SourceLang, 'auto'> = cueSource;

  // Step 1: If source is ZH / JA / KO, pivot to English with lightweight Opus-MT (~104-108 MB)
  if (currentLang !== 'en' && currentLang !== 'vi') {
    const pivotModel = PIVOT_TO_EN_MODEL[currentLang];
    if (pivotModel) {
      const pivotEntry = await getTranslator(pivotModel);
      const pivotOut = await pivotEntry.pipe(intermediateText, {
        max_new_tokens: dynamicMaxTokens,
      });
      const pivotItem = Array.isArray(pivotOut) ? pivotOut[0] : pivotOut;
      const pivotText = (pivotItem as {translation_text?: string})?.translation_text;
      if (typeof pivotText === 'string' && pivotText.trim()) {
        intermediateText = normalizeInputCase(pivotText.trim());
        currentLang = 'en';
      }
    }
  }

  if (currentLang === targetLang) {
    setCacheValue(cacheKey, intermediateText);
    return intermediateText;
  }

  // Step 2: Translate EN <-> VI using dedicated EnViT5 model (~302 MB q8)
  const envit5Entry = await getTranslator(ENVIT5_MODEL_ID);
  const prefixedInput = `${currentLang}: ${intermediateText}`;
  const out = await envit5Entry.pipe(prefixedInput, {
    max_new_tokens: dynamicMaxTokens,
  });
  const item = Array.isArray(out) ? out[0] : out;
  const rawTranslated = (item as {translation_text?: string})?.translation_text;

  const finalText =
    typeof rawTranslated === 'string' && rawTranslated.trim()
      ? cleanEnViT5Output(rawTranslated, intermediateText)
      : intermediateText;

  setCacheValue(cacheKey, finalText);
  return finalText;
}

self.addEventListener('message', async (event: MessageEvent<WorkerIncoming>) => {
  const msg = event.data;

  if (msg.type === 'clear-cache') {
    translationCache.clear();
    return;
  }

  if (msg.type === 'preload') {
    try {
      const entry = await getTranslator(ENVIT5_MODEL_ID);
      self.postMessage({
        type: 'ready',
        device: entry.device,
        threads: activeWasmThreads,
      });
    } catch (err) {
      self.postMessage({
        type: 'error',
        error: err instanceof Error ? err.message : String(err),
      });
    }
    return;
  }

  if (msg.type === 'translate-cues') {
    try {
      const translated: Array<{id: string; text: string}> = [];
      let pendingChunk: Array<{id: string; text: string}> = [];
      let failedCueCount = 0;
      let lastError = '';

      const total = msg.cues.length;
      const chunkFlushSize = msg.streamPerCue ? 1 : 3;
      const fallbackSrc: Exclude<SourceLang, 'auto'> =
        msg.hintLang && msg.hintLang !== 'auto'
          ? msg.hintLang
          : msg.sourceLang && msg.sourceLang !== 'auto'
          ? msg.sourceLang
          : msg.targetLang === 'vi'
          ? 'en'
          : 'vi';

      const emitChunk = (force = false) => {
        if (pendingChunk.length === 0) return;
        if (force || pendingChunk.length >= chunkFlushSize || translated.length === 1) {
          self.postMessage({
            type: 'translate-chunk',
            jobId: msg.jobId,
            chunk: pendingChunk,
          });
          pendingChunk = [];
        }
      };

      for (let i = 0; i < total; i++) {
        const cue = msg.cues[i];
        const cleanText = cue.text.replace(/\s*\n+\s*/g, ' ').trim();
        let outText = cleanText || cue.text;

        if (cleanText) {
          const cueSource =
            msg.sourceLang === 'auto'
              ? detectSingleTextLanguage(cleanText, msg.targetLang, fallbackSrc)
              : msg.sourceLang;

          if (cueSource !== msg.targetLang) {
            try {
              outText = await translateSingleLine(cleanText, cueSource, msg.targetLang);
            } catch (cueErr) {
              if (loadedModels.size === 0) {
                throw cueErr;
              }
              failedCueCount += 1;
              lastError = cueErr instanceof Error ? cueErr.message : String(cueErr);
              outText = cleanText;
            }
          }
        }

        const item = {id: cue.id, text: outText};
        translated.push(item);
        pendingChunk.push(item);

        emitChunk(i === total - 1);

        self.postMessage({
          type: 'translate-progress',
          jobId: msg.jobId,
          progress: Math.round(((i + 1) / total) * 100),
          completed: i + 1,
          total,
          device: 'wasm',
          threads: activeWasmThreads,
        });
      }

      self.postMessage({
        type: 'translate-result',
        jobId: msg.jobId,
        translated,
        failedCueCount,
        lastError,
        device: 'wasm',
        threads: activeWasmThreads,
      });
    } catch (err) {
      self.postMessage({
        type: 'translate-error',
        jobId: msg.jobId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
});
