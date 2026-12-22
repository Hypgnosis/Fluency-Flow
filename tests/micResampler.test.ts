import { describe, expect, it } from 'vitest';
import { MicResampler, resampleRecording } from '../utils/micResampler';

const tone = (hz: number, rate: number, seconds = 1) =>
    Float32Array.from({ length: rate * seconds }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / rate));
const rms = (s: ArrayLike<number>) => {
    const mid = Array.from(s).slice(400, -400);
    return Math.sqrt(mid.reduce((a, v) => a + (v / 32768) ** 2, 0) / mid.length);
};
const stream = (input: Float32Array, rate: number, size = 2048) => {
    const r = new MicResampler(rate);
    const out: number[] = [];
    for (let i = 0; i < input.length; i += size) out.push(...r.process(input.subarray(i, i + size)));
    return out;
};

describe.each([44100, 48000, 96000])('MicResampler at %i Hz', rate => {
    it.each([200, 1000, 3000, 6000])('keeps speech at %i Hz', hz => {
        expect(rms(stream(tone(hz, rate), rate))).toBeCloseTo(0.5 / Math.SQRT2, 2);
    });
    it.each([9000, 12000, 15000])('removes %i Hz instead of folding it into speech', hz => {
        expect(rms(stream(tone(hz, rate), rate))).toBeLessThan(0.001);
    });
    it('gives the same audio in chunks as in one piece, without drift', () => {
        const input = tone(700, rate, 2);
        const whole = Array.from(new MicResampler(rate).process(input));
        expect(stream(input, rate)).toEqual(whole);
        expect(stream(input, rate, 128)).toEqual(whole);
        expect(Math.abs(whole.length - 32000)).toBeLessThan(60);
    });
});

it('converts a whole recording to the exact expected length', () => {
    expect(resampleRecording(tone(500, 44100), 44100).length).toBe(16000);
    expect(resampleRecording(new Float32Array(0), 48000).length).toBe(0);
});
