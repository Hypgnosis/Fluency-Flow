const TARGET_RATE = 16000;
/** Speech detail is kept up to about 7 kHz; everything above 8 kHz is removed. */
const CUTOFF_HZ = 7300;
const TRANSITION_HZ = 1400;

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

const toInt16 = (v: number): number => {
    const s = Math.max(-1, Math.min(1, v));
    return s < 0 ? s * 0x8000 : s * 0x7FFF;
};

/**
 * Converts microphone audio to the 16 kHz the voice tutor listens at.
 *
 * Skipping samples without filtering first folds high sounds (s, š, č, breath, hiss) down into the
 * speech range, which blurs consonants. This filters before reducing the rate. It also carries its
 * position from chunk to chunk, so use one instance per microphone stream.
 */
export class MicResampler {
    private readonly step: number;
    private readonly phases: number;
    private readonly half: number;
    private readonly kernels: Float32Array[] = [];
    private history: Float32Array;
    /** Position of the next output sample, in 1/phases of an input sample, relative to `history`. */
    private position: number;

    readonly inputRate: number;

    constructor(inputRate: number) {
        this.inputRate = inputRate;
        const inRate = Math.round(inputRate);
        const divisor = gcd(inRate, TARGET_RATE);
        this.step = inRate / divisor;
        this.phases = TARGET_RATE / divisor;

        const cutoff = Math.min(CUTOFF_HZ, inRate * 0.45) / inRate;
        this.half = Math.ceil((5.5 * inRate) / TRANSITION_HZ / 2);
        for (let p = 0; p < this.phases; p++) {
            const kernel = new Float32Array(this.half * 2);
            let sum = 0;
            for (let i = 0; i < kernel.length; i++) {
                const x = i - this.half + 1 - p / this.phases;
                const sinc = x === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * x) / (Math.PI * x);
                const w = (x / this.half + 1) / 2;
                const blackman = w <= 0 || w >= 1 ? 0 : 0.42 - 0.5 * Math.cos(2 * Math.PI * w) + 0.08 * Math.cos(4 * Math.PI * w);
                kernel[i] = sinc * blackman;
                sum += kernel[i];
            }
            for (let i = 0; i < kernel.length; i++) kernel[i] /= sum;
            this.kernels.push(kernel);
        }
        this.history = new Float32Array(this.half - 1);
        this.position = (this.half - 1) * this.phases;
    }

    /** Converts the next chunk. The last couple of milliseconds are held back for the next call. */
    process(chunk: Float32Array): Int16Array {
        if (this.inputRate === TARGET_RATE) return Int16Array.from(chunk, toInt16);

        const data = new Float32Array(this.history.length + chunk.length);
        data.set(this.history);
        data.set(chunk, this.history.length);

        const out: number[] = [];
        let base = Math.floor(this.position / this.phases);
        while (base + this.half < data.length) {
            const kernel = this.kernels[this.position % this.phases];
            const start = base - this.half + 1;
            let sum = 0;
            for (let i = 0; i < kernel.length; i++) sum += kernel[i] * data[start + i];
            out.push(toInt16(sum));
            this.position += this.step;
            base = Math.floor(this.position / this.phases);
        }

        const drop = Math.min(data.length, base - this.half + 1);
        this.history = data.slice(drop);
        this.position -= drop * this.phases;
        return Int16Array.from(out);
    }
}

/** Converts a complete recording in one go. */
export function resampleRecording(input: Float32Array, inputRate: number): Int16Array {
    const length = Math.ceil(input.length / (inputRate / TARGET_RATE));
    const resampler = new MicResampler(inputRate);
    const padded = new Float32Array(input.length + Math.ceil(inputRate / 100) * 2);
    padded.set(input);
    return resampler.process(padded).slice(0, length);
}
