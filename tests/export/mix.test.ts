import { describe, expect, it } from "vitest";
import { EDGE_RAMP_SAMPLES, applyGain, edgeGain, mixParts, rampOut } from "@/lib/export/mix";

const part = (at: number, left: number[], right: number[]) => ({ at, left: Float32Array.from(left), right: Float32Array.from(right) });
const rounded = (x: Float32Array) => [...x].map((v) => +v.toFixed(6));

describe("edges, gain and the sum", () => {
  it("ramps a voice in and out over 4 ms with a raised cosine", () => {
    expect(EDGE_RAMP_SAMPLES).toBe(192);
    const n = 48_000;
    expect([edgeGain(0, n), edgeGain(192, n), edgeGain(n - 1, n), edgeGain(n - 193, n)]).toEqual([0, 1, 0, 1]);
    expect(edgeGain(96, n)).toBeCloseTo(0.5, 12);
    expect(edgeGain(n - 97, n)).toBeCloseTo(0.5, 12);
    expect(edgeGain(191, n)).toBeGreaterThan(0.9999);
    for (let i = 1; i <= 192; i++) expect(edgeGain(i, n)).toBeGreaterThan(edgeGain(i - 1, n));
  });

  it("ramps a short voice over half its length each way, and a one-sample voice not at all", () => {
    expect(edgeGain(25, 100)).toBeCloseTo(0.5, 12);
    expect(edgeGain(74, 100)).toBeCloseTo(0.5, 12);
    expect([edgeGain(0, 100), edgeGain(99, 100), edgeGain(0, 1)]).toEqual([0, 0, 1]);
  });

  it("applies the voice's gain and its ramps where the part sits in the voice", () => {
    const p = { at: 0, left: new Float32Array(400).fill(0.8), right: new Float32Array(400).fill(-0.8) };
    applyGain(p, 0.5, 47_600, 48_000); // the voice's last 400 samples
    expect(p.left[0]).toBeCloseTo(0.4, 6);
    expect(p.left[399]).toBe(0);
    expect(p.right[300]).toBeCloseTo(-0.4 * edgeGain(47_900, 48_000), 6);
  });

  it("puts a ringing voice's ramp out at the end of its ring, and holds its gain over the ring", () => {
    const p = { at: 0, left: new Float32Array(1_000).fill(1), right: new Float32Array(1_000).fill(1) };
    applyGain(p, 0.5, 47_600, 48_000, undefined, undefined, 0, 600); // the voice's last 400 samples and 600 of its ring
    expect(p.left[399]).toBe(0.5); // its own last sample, no ramp there
    expect(p.left[700]).toBe(0.5);
    expect(p.left[999]).toBe(0); // the ring's last sample
    expect(p.left[900]).toBeCloseTo(0.5 * edgeGain(48_500, 48_600), 6);
    // With no ring it is as before.
    const plain = { at: 0, left: new Float32Array(400).fill(1), right: new Float32Array(400).fill(1) };
    const ringless = { at: 0, left: new Float32Array(400).fill(1), right: new Float32Array(400).fill(1) };
    applyGain(plain, 0.5, 47_600, 48_000);
    applyGain(ringless, 0.5, 47_600, 48_000, undefined, undefined, 0, 0);
    expect(ringless.left).toEqual(plain.left);
  });

  it("eases a ringing voice's own sound out over its last 4 ms, and touches nothing else", () => {
    const n = 48_000;
    const p = { at: 0, left: new Float32Array(1_000).fill(1), right: new Float32Array(1_000).fill(-1) };
    rampOut(p, n - 600, n); // the voice's last 600 samples and 400 after them
    expect(p.left.subarray(0, 600 - EDGE_RAMP_SAMPLES).every((x) => x === 1)).toBe(true);
    for (let i = 600 - EDGE_RAMP_SAMPLES; i < 600; i++) expect(p.left[i]).toBe(Math.fround(edgeGain(n - 600 + i, n)));
    expect(p.right[599]).toBe(-0);
    expect(p.left.subarray(600).every((x) => x === 1)).toBe(true); // what lies past its end is left as it is
    // A part that does not reach the last 4 ms is left whole, and a short voice is eased over half its length.
    const early = { at: 0, left: new Float32Array(100).fill(1), right: new Float32Array(100).fill(1) };
    rampOut(early, 0, n);
    expect(early.left.every((x) => x === 1)).toBe(true);
    const short = { at: 0, left: new Float32Array(100).fill(1), right: new Float32Array(100).fill(1) };
    rampOut(short, 0, 100);
    expect(short.left[49]).toBe(1);
    expect(short.left[74]).toBeCloseTo(0.5, 6);
  });

  it("fades a voice by the preview's rule, on top of its gain and its edge ramps", () => {
    const n = 48_000;
    const flat = () => ({ at: 0, left: new Float32Array(n).fill(1), right: new Float32Array(n).fill(-1) });
    const p = flat();
    applyGain(p, 2, 0, n, { in: 12_000, out: 24_000 });
    expect(p.left[0]).toBe(0);
    expect(p.left[6_000]).toBeCloseTo(2 * 0.25, 6); // half way through the fade in
    expect(p.left[12_000]).toBeCloseTo(2, 6);
    expect(p.left[20_000]).toBeCloseTo(2, 6);
    expect(p.right[36_000]).toBeCloseTo(-2 * 0.25, 6); // half way through the fade out
    expect(p.left[n - 1]).toBe(0);
    // A part from the middle of the voice is faded by where it sits in the voice.
    const late = { at: 0, left: new Float32Array(10).fill(1), right: new Float32Array(10).fill(1) };
    applyGain(late, 1, 36_000, n, { in: 0, out: 24_000 });
    expect(late.left[0]).toBeCloseTo(0.25, 6);
    // Without fades nothing changes: as before.
    const plain = flat();
    const none = flat();
    applyGain(plain, 0.5, 0, n);
    applyGain(none, 0.5, 0, n, { in: 0, out: 0 });
    expect(none.left).toEqual(plain.left);
  });

  it("sums parts where they sit, clamps at ±1 and interleaves left and right", () => {
    const out = mixParts(4, [part(0, [0.7, 0.7, 0.25], [0, -0.7, -0.7]), part(1, [0.7, 0.1, 0.1], [-0.7, -0.1, 0.2])]);
    expect(rounded(out)).toEqual([0.7, 0, 1, -1, 0.35, -0.8, 0.1, 0.2]);
  });

  it("sums in the order given, so the same parts make the same file every time", () => {
    const tiny = 2 ** -25; // half a step of a float at 0.5: added to 0.5 alone it rounds away, added to its twin first it does not
    const parts = [part(0, [0.5], [0]), part(0, [tiny], [0]), part(0, [tiny], [0])];
    expect(mixParts(1, parts)[0]).toBe(0.5);
    expect(mixParts(1, [...parts].reverse())[0]).toBe(0.5 + 2 ** -24);
  });

  it("turns a sample that is not a number into silence, and clamps the infinities", () => {
    expect([...mixParts(3, [part(0, [Number.NaN, Infinity, -Infinity], [0, 0, 0])])]).toEqual([0, 0, 1, 0, -1, 0]);
  });

  it("turns the whole sum up or down by the mix's volume, before the limiter and the clamp", () => {
    const parts = () => [part(0, [0.2, 0.4], [-0.2, 0.1]), part(0, [0.2, 0], [0, 0.1])];
    expect(rounded(mixParts(2, parts(), undefined, 0.5))).toEqual([0.2, -0.1, 0.2, 0.1]);
    expect(rounded(mixParts(2, parts(), undefined, 2))).toEqual([0.8, -0.4, 0.8, 0.4]);
    expect(rounded(mixParts(2, parts(), undefined, 4))).toEqual([1, -0.8, 1, 0.8]); // 1.6 is clamped
    expect([...mixParts(2, parts(), undefined, 0)]).toEqual([0, -0, 0, 0]);
    // The limiter sees the mix as loud as its volume makes it: turned up past the ceiling it is held, turned down it is let be.
    const limit = (seen: number[]) => ({ processInterleaved: (samples: Float32Array) => void seen.push(...samples) });
    const seen: number[] = [];
    mixParts(2, parts(), limit(seen), 2);
    expect(seen.map((x) => +x.toFixed(6))).toEqual([0.8, -0.4, 0.8, 0.4]);
  });

  it("leaves the sum exactly as it was at a volume of 1", () => {
    const parts = [part(0, [0.3, 1 / 3], [0.1, -0.7]), part(1, [0.123456], [0.654321])];
    expect(mixParts(2, parts, undefined, 1)).toEqual(mixParts(2, parts));
  });

  it("gives silence for a block no voice reaches, in a fresh array each time", () => {
    const a = mixParts(3, []);
    expect([...a]).toEqual([0, 0, 0, 0, 0, 0]);
    expect(mixParts(3, [])).not.toBe(a);
  });
});
