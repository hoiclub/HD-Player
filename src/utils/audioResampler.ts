/**
 * Resamples an AudioBuffer (any sample rate, multi-channel) to 16kHz mono Float32Array
 * suitable for offline Whisper inference without network dependencies.
 */
export async function audioBufferTo16kMono(buffer: AudioBuffer): Promise<Float32Array> {
  const targetRate = 16000;
  const length = Math.ceil(buffer.duration * targetRate);
  if (length <= 0) return new Float32Array(0);

  const offlineCtx = new OfflineAudioContext(1, length, targetRate);
  const source = offlineCtx.createBufferSource();
  source.buffer = buffer;
  source.connect(offlineCtx.destination);
  source.start(0);

  const rendered = await offlineCtx.startRendering();
  return rendered.getChannelData(0);
}

/**
 * Anti-aliased pre-filtered + linear-interpolated resampling to 16kHz mono
 * so fractional rates (e.g. 44.1kHz) preserve clean speech formants for Whisper.
 */
export function downsampleTo16k(
  input: Float32Array,
  sourceRate: number
): Float32Array {
  const targetRate = 16000;
  if (sourceRate <= targetRate || input.length === 0) return input;
  const ratio = sourceRate / targetRate;
  const outLength = Math.floor(input.length / ratio);
  if (outLength <= 0) return new Float32Array(0);
  const output = new Float32Array(outLength);

  const halfSpan = Math.max(0.5, ratio * 0.5);

  for (let i = 0; i < outLength; i++) {
    const center = i * ratio;
    const start = Math.max(0, Math.floor(center - halfSpan));
    const end = Math.min(input.length - 1, Math.ceil(center + halfSpan));
    let weightedSum = 0;
    let weightTotal = 0;
    for (let j = start; j <= end; j++) {
      const dist = Math.abs(j - center);
      const w = Math.max(0, 1 - dist / (halfSpan + 0.5));
      weightedSum += input[j] * w;
      weightTotal += w;
    }
    output[i] =
      weightTotal > 0
        ? weightedSum / weightTotal
        : input[Math.min(input.length - 1, Math.round(center))];
  }
  return output;
}

/**
 * Computes Root Mean Square amplitude of a PCM chunk for Voice Activity Detection.
 */
export function computeRms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    sum += s * s;
  }
  return Math.sqrt(sum / samples.length);
}

/**
 * Removes DC offset and gently normalizes speech to a target peak (~0.85)
 * with a strict max gain cap (3.5x) so quiet background noise or music is never
 * aggressively amplified into distorted artifacts for Whisper.
 */
export function normalizePeakPcm(samples: Float32Array, targetPeak = 0.85): Float32Array {
  if (samples.length === 0) return samples;
  let mean = 0;
  for (let i = 0; i < samples.length; i++) {
    mean += samples[i];
  }
  mean /= samples.length;

  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const centered = samples[i] - mean;
    const abs = Math.abs(centered);
    if (abs > peak) peak = abs;
    sumSq += centered * centered;
  }

  const rms = Math.sqrt(sumSq / samples.length);
  // Leave silence / ultra-quiet noise untouched to avoid hallucinations
  if (peak < 1e-3 || rms < 0.0025) {
    return samples;
  }

  const gain = Math.min(3.5, targetPeak / peak);
  if (Math.abs(gain - 1) < 0.08 && Math.abs(mean) < 1e-3) {
    return samples;
  }

  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const v = (samples[i] - mean) * gain;
    out[i] = v > 1 ? 1 : v < -1 ? -1 : v;
  }
  return out;
}

export interface SpeechSegment16k {
  startSec: number;
  endSec: number;
  pcm: Float32Array;
}

/**
 * Segments a full 16kHz mono track into natural, sentence-complete speech windows
 * using dual-hysteresis adaptive VAD energy.
 *
 * Designed specifically to keep tonal languages like Vietnamese intact inside
 * Whisper's native <= 30s single-window pass (no mid-phrase cuts, no stride drift).
 */
export function segmentSpeechFrom16kPcm(
  pcm: Float32Array,
  maxSegmentSec = 22,
  softSplitSec = 14
): SpeechSegment16k[] {
  const sampleRate = 16000;
  const frameSamples = 480; // 30ms frames
  const totalFrames = Math.floor(pcm.length / frameSamples);
  if (totalFrames === 0) return [];

  const frameRms = new Float32Array(totalFrames);
  const sampleStep = Math.max(1, Math.floor(totalFrames / 4096));
  const sampleCount = Math.ceil(totalFrames / sampleStep);
  const sampledRms = new Float32Array(sampleCount);
  let sIdx = 0;

  for (let f = 0; f < totalFrames; f++) {
    const off = f * frameSamples;
    let sum = 0;
    for (let i = 0; i < frameSamples; i++) {
      const s = pcm[off + i];
      sum += s * s;
    }
    const rms = Math.sqrt(sum / frameSamples);
    frameRms[f] = rms;
    if (f % sampleStep === 0 && sIdx < sampleCount) {
      sampledRms[sIdx++] = rms;
    }
  }

  const trimmedSample = sampledRms.subarray(0, sIdx);
  trimmedSample.sort();
  const noiseFloor = trimmedSample[Math.floor(sIdx * 0.2)] || 0.002;
  const speechHigh = trimmedSample[Math.floor(sIdx * 0.92)] || 0.05;

  // Dual-hysteresis thresholds preserve soft final consonants and low Vietnamese tones
  const startThreshold = Math.max(
    0.006,
    Math.min(speechHigh * 0.32, noiseFloor * 2.8 + 0.0035)
  );
  const keepThreshold = startThreshold * 0.58;

  const isShortRealtime = maxSegmentSec <= 12;
  const minSpeechFrames = 10; // ~0.30s
  const bridgeSilenceFrames = isShortRealtime ? 15 : 22; // ~0.45s realtime / ~0.66s full
  const softSplitPauseFrames = isShortRealtime ? 8 : 10;
  const padFrames = 7; // ~0.21s pre/post padding
  const maxFrames = Math.round((Math.min(27, maxSegmentSec) * sampleRate) / frameSamples);
  const softSplitFrames = Math.round((softSplitSec * sampleRate) / frameSamples);

  const segments: SpeechSegment16k[] = [];
  let inSpeech = false;
  let segStartFrame = 0;
  let lastActiveFrame = 0;
  let silentCount = 0;

  const pushSegment = (startF: number, endF: number) => {
    const paddedStart = Math.max(0, startF - padFrames);
    const paddedEnd = Math.min(totalFrames, endF + padFrames);
    if (paddedEnd - paddedStart < minSpeechFrames) return;

    const sSample = paddedStart * frameSamples;
    const eSample = Math.min(pcm.length, paddedEnd * frameSamples);
    const rawSlice = pcm.subarray(sSample, eSample);

    // Skip ultra-quiet segments that only contain hiss/room tone
    if (computeRms(rawSlice) < 0.0022) return;

    segments.push({
      startSec: sSample / sampleRate,
      endSec: eSample / sampleRate,
      pcm: normalizePeakPcm(rawSlice, 0.85),
    });
  };

  for (let f = 0; f < totalFrames; f++) {
    const rms = frameRms[f];
    const active = inSpeech ? rms >= keepThreshold : rms >= startThreshold;

    if (!inSpeech) {
      if (active) {
        inSpeech = true;
        segStartFrame = f;
        lastActiveFrame = f;
        silentCount = 0;
      }
      continue;
    }

    if (active) {
      lastActiveFrame = f;
      silentCount = 0;
    } else {
      silentCount++;
    }

    const span = f - segStartFrame;
    const hitPauseSplit = !active && silentCount >= softSplitPauseFrames && span >= softSplitFrames;
    const hitEndOfUtterance = silentCount >= bridgeSilenceFrames;
    const hitMaxLength = span >= maxFrames;

    if (hitEndOfUtterance || hitPauseSplit || hitMaxLength) {
      let cutEnd = hitMaxLength ? f : lastActiveFrame + 1;
      if (hitMaxLength) {
        // Split at the quietest moment in the trailing 2.4s window instead of mid-word
        let bestFrame = f;
        let minVal = Infinity;
        const searchStart = Math.max(segStartFrame + minSpeechFrames, f - 80);
        for (let k = searchStart; k <= f; k++) {
          if (frameRms[k] < minVal) {
            minVal = frameRms[k];
            bestFrame = k;
          }
        }
        cutEnd = bestFrame;
      }

      pushSegment(segStartFrame, cutEnd);
      inSpeech = false;
      silentCount = 0;

      // Resume scanning immediately after the forced split frame so zero speech is dropped
      if (hitMaxLength && cutEnd < f) {
        f = cutEnd;
      }
    }
  }

  if (inSpeech) {
    pushSegment(segStartFrame, lastActiveFrame + 1);
  }

  // Fallback for tracks with continuous audio/music bed where VAD sees no silence gaps
  if (segments.length === 0 && pcm.length >= sampleRate * 0.5) {
    const stepSamples = sampleRate * 20;
    for (let s = 0; s < pcm.length; s += stepSamples) {
      const e = Math.min(pcm.length, s + stepSamples);
      const slice = pcm.subarray(s, e);
      if (computeRms(slice) > 0.001) {
        segments.push({
          startSec: s / sampleRate,
          endSec: e / sampleRate,
          pcm: normalizePeakPcm(slice, 0.85),
        });
      }
    }
  }

  return segments;
}

/**
 * Decodes an entire local File/Blob audio stream into 16kHz mono PCM for synced transcription.
 */
export async function extractFullAudio16kFromUrl(url: string): Promise<Float32Array> {
  const response = await fetch(url);
  const arrayBuffer = await response.arrayBuffer();
  const audioCtx = new AudioContext();
  try {
    const decoded = await audioCtx.decodeAudioData(arrayBuffer);
    return await audioBufferTo16kMono(decoded);
  } finally {
    await audioCtx.close();
  }
}
