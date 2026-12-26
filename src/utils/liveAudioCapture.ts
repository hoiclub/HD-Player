/**
 * Off-main-thread 16kHz mono PCM capture using Web Audio AudioWorklet.
 * Keeps video playback and UI rendering silky smooth by moving downsampling
 * and RMS computation completely off the JavaScript main thread.
 */
const WORKLET_PROCESSOR_CODE = `
class HdPlayerPcm16kProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._targetRate = 16000;
    this._ratio = sampleRate / this._targetRate;
    this._acc = [];
    this._phase = 0;
    this._sum = 0;
    this._count = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) return true;
    const ch0 = input[0];
    if (!ch0 || ch0.length === 0) return true;
    const ch1 = input.length > 1 ? input[1] : null;

    const len = ch0.length;
    if (this._ratio <= 1.001) {
      for (let i = 0; i < len; i++) {
        this._acc.push(ch1 ? (ch0[i] + ch1[i]) * 0.5 : ch0[i]);
      }
    } else {
      for (let i = 0; i < len; i++) {
        this._sum += ch1 ? (ch0[i] + ch1[i]) * 0.5 : ch0[i];
        this._count++;
        this._phase += 1;
        if (this._phase >= this._ratio) {
          this._acc.push(this._sum / this._count);
          this._sum = 0;
          this._count = 0;
          this._phase -= this._ratio;
        }
      }
    }

    // Emit ~100ms chunks (1600 samples at 16kHz) to keep main-thread messages rare
    if (this._acc.length >= 1600) {
      const out = new Float32Array(this._acc.length);
      let sq = 0;
      for (let i = 0; i < this._acc.length; i++) {
        const s = this._acc[i];
        out[i] = s;
        sq += s * s;
      }
      const rms = Math.sqrt(sq / out.length);
      this._acc.length = 0;
      this.port.postMessage({pcm: out, rms}, [out.buffer]);
    }
    return true;
  }
}
registerProcessor('hdplayer-pcm16k-processor', HdPlayerPcm16kProcessor);
`;

export async function createLivePcm16kNode(
  ctx: AudioContext,
  onChunk: (pcm16k: Float32Array, rms: number) => void
): Promise<AudioWorkletNode | null> {
  if (!ctx.audioWorklet) return null;
  let blobUrl: string | null = null;
  try {
    const blob = new Blob([WORKLET_PROCESSOR_CODE], {type: 'application/javascript'});
    blobUrl = URL.createObjectURL(blob);
    await ctx.audioWorklet.addModule(blobUrl);
    const node = new AudioWorkletNode(ctx, 'hdplayer-pcm16k-processor', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 2,
    });
    node.port.onmessage = (event: MessageEvent<{pcm: Float32Array; rms: number}>) => {
      if (event.data?.pcm) {
        onChunk(event.data.pcm, event.data.rms ?? 0);
      }
    };
    return node;
  } catch {
    return null;
  } finally {
    if (blobUrl) URL.revokeObjectURL(blobUrl);
  }
}
