const ZERO_CROSSINGS = 16;
const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : a;

/**
 * Converts microphone audio to the recognizer's rate with a windowed-sinc filter that keeps its state between frames.
 * The filter delay is padded at both ends, so the first and the last input sample are both in the output.
 */
export class SpeechResampler {
  private readonly half: number;
  private readonly phases: number;
  private readonly kernels = new Map<number, Float32Array>();
  private input: Float32Array;
  private start: number;
  private received = 0;
  private produced = 0;
  constructor(readonly inputRate: number, private readonly outputRate: number) {
    if (!Number.isSafeInteger(inputRate) || inputRate < 8000 || inputRate > 384_000) throw new Error(`The microphone reported an unsupported sample rate (${inputRate} Hz).`);
    this.half = Math.ceil(ZERO_CROSSINGS * Math.max(1, inputRate / outputRate));
    this.phases = outputRate / gcd(inputRate, outputRate);
    this.input = new Float32Array(this.half);
    this.start = -this.half;
  }
  private kernel(index: number): Float32Array {
    const phase = index % this.phases, cached = this.kernels.get(phase);
    if (cached) return cached;
    const kernel = new Float32Array(this.half * 2 + 1), cutoff = Math.min(1, this.outputRate / this.inputRate);
    const fraction = (phase * this.inputRate % this.outputRate) / this.outputRate;
    let sum = 0;
    for (let tap = 0; tap < kernel.length; tap++) {
      const distance = tap - this.half - fraction, x = Math.PI * distance * cutoff;
      const window = Math.abs(distance) > this.half ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * distance / this.half);
      kernel[tap] = (x === 0 ? 1 : Math.sin(x) / x) * window; sum += kernel[tap]!;
    }
    for (let tap = 0; tap < kernel.length; tap++) kernel[tap]! /= sum;
    this.kernels.set(phase, kernel);
    return kernel;
  }
  private drain(limit: number): Float32Array {
    const end = this.start + this.input.length, output: number[] = [];
    for (; this.produced < limit; this.produced++) {
      const center = Math.floor(this.produced * this.inputRate / this.outputRate);
      if (center + this.half >= end) break;
      const kernel = this.kernel(this.produced), offset = center - this.half - this.start;
      let value = 0;
      for (let tap = 0; tap < kernel.length; tap++) value += this.input[offset + tap]! * kernel[tap]!;
      output.push(value);
    }
    const keep = Math.max(0, Math.floor(this.produced * this.inputRate / this.outputRate) - this.half - this.start);
    const rest = this.input.slice(keep); this.input.fill(0);
    this.input = rest; this.start += keep;
    return Float32Array.from(output);
  }
  private append(samples: Float32Array): void {
    const joined = new Float32Array(this.input.length + samples.length);
    joined.set(this.input); joined.set(samples, this.input.length); this.input.fill(0); this.input = joined;
  }
  push(samples: Float32Array): Float32Array {
    this.received += samples.length;
    if (this.inputRate === this.outputRate) return samples.slice();
    this.append(samples);
    return this.drain(Infinity);
  }
  flush(): Float32Array {
    if (this.inputRate === this.outputRate) return new Float32Array();
    this.append(new Float32Array(this.half + 1));
    return this.drain(Math.ceil(this.received * this.outputRate / this.inputRate));
  }
}
