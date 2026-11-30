import { describe, expect, it } from "vitest";
import { createFft } from "@/lib/analysis/fft";
import { MUSIC_LIMITS, musicFacts } from "@/lib/analysis/music";

const RATE = 22_050;

// A seeded noise, so every run makes the same drums.
function noise(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 31 - 1;
  };
}

// A drum loop in four: a kick on the first beat of each bar (and the third), a snare on the second and fourth, a
// closed hi-hat on every half beat. `loud` gives each bar's level (1 full); `offset` puts silence before the first beat.
function drums(bpm: number, bars: number, loud: (bar: number) => number, offset = 0): Float32Array {
  const beat = 60 / bpm;
  const out = new Float32Array(Math.ceil((offset + bars * 4 * beat + 1) * RATE));
  const rand = noise(7);
  const add = (at: number, seconds: number, level: number, sample: (t: number) => number) => {
    const from = Math.round(at * RATE);
    for (let i = 0; i < seconds * RATE && from + i < out.length; i++) out[from + i] += level * sample(i / RATE);
  };
  for (let bar = 0; bar < bars; bar++) {
    const level = loud(bar);
    for (let b = 0; b < 4; b++) {
      const at = offset + (bar * 4 + b) * beat;
      if (b === 0) add(at, 0.25, 0.9 * level, (t) => Math.sin(2 * Math.PI * (55 + 90 * Math.exp(-t * 30)) * t) * Math.exp(-t * 12));
      if (b === 2) add(at, 0.25, 0.6 * level, (t) => Math.sin(2 * Math.PI * (55 + 90 * Math.exp(-t * 30)) * t) * Math.exp(-t * 12));
      if (b === 1 || b === 3) add(at, 0.18, 0.5 * level, (t) => rand() * Math.exp(-t * 25));
      for (const half of [0, 0.5]) add(at + half * beat, 0.04, 0.15 * level, (t) => rand() * Math.exp(-t * 90));
    }
  }
  return out;
}

const spacing = (times: readonly number[]) => times.slice(1).map((t, i) => t - times[i]);
const median = (values: readonly number[]) => [...values].sort((a, b) => a - b)[values.length >> 1];

describe("the Fourier transform", () => {
  it("puts a pure tone at its own pitch", () => {
    const size = 64;
    const re = Float32Array.from({ length: size }, (_, i) => Math.cos((2 * Math.PI * 5 * i) / size));
    const im = new Float32Array(size);
    createFft(size)(re, im);
    const mags = Array.from(re, (r, i) => Math.hypot(r, im[i]));
    expect(mags[5]).toBeCloseTo(size / 2, 3);
    expect(mags[59]).toBeCloseTo(size / 2, 3);
    expect(Math.max(...mags.filter((_, i) => i !== 5 && i !== 59))).toBeLessThan(1e-3);
  });

  it("refuses a size that is not a power of two", () => {
    expect(() => createFft(48)).toThrow();
  });
});

describe("finding a song's beat", () => {
  it.each([90, 120, 128, 140])("finds %i beats a minute in a drum loop, a beat apart", (bpm) => {
    const facts = musicFacts([drums(bpm, 16, () => 1)], RATE)!;
    expect(facts).not.toBeNull();
    expect(Math.abs(facts.bpm - bpm)).toBeLessThan(0.5);
    expect(facts.confidence).toBeGreaterThan(0.3);
    expect(Math.abs(median(spacing(facts.beats)) - 60 / bpm)).toBeLessThan(0.03);
    expect(facts.beats.length).toBeGreaterThanOrEqual(16 * 4 - 3);
  });

  it("puts the beats on the drums, and the bars on the kick", () => {
    const bpm = 120;
    const offset = 1.3;
    const facts = musicFacts([drums(bpm, 16, () => 1, offset)], RATE)!;
    for (const t of facts.beats) {
      const fromBeat = ((t - offset) / 0.5) % 1;
      expect(Math.min(fromBeat, 1 - fromBeat) * 0.5, `beat at ${t}`).toBeLessThan(0.02);
    }
    // no beat in the silence before the music
    expect(facts.beats[0]).toBeGreaterThan(offset - 0.15);
    for (const t of facts.barStarts) {
      const fromBar = ((t - offset) / 2) % 1;
      expect(Math.min(fromBar, 1 - fromBar) * 2, `bar at ${t}`).toBeLessThan(0.02);
    }
    expect(Math.abs(median(spacing(facts.barStarts)) - 2)).toBeLessThan(0.05);
  });

  it("tells a quiet start from a loud part, and says how big the jump is", () => {
    const facts = musicFacts([drums(120, 24, (bar) => (bar < 8 ? 0.12 : 1))], RATE)!;
    expect(facts.parts.length).toBeGreaterThanOrEqual(2);
    expect(facts.parts[0].level).toBe("quiet");
    const loud = facts.parts.find((p) => p.level === "loud")!;
    expect(loud).toBeDefined();
    expect(Math.abs(loud.start - 16)).toBeLessThan(1.1); // bar 8 at 2 s a bar
    expect(loud.jump).toBeGreaterThan(0.5);
    // parts run on from each other through the song
    for (let i = 1; i < facts.parts.length; i++) expect(facts.parts[i].start).toBe(facts.parts[i - 1].end);
  });

  it("lists the hardest hits in time order, half a second apart at least", () => {
    const facts = musicFacts([drums(120, 16, () => 1)], RATE)!;
    expect(facts.hits.length).toBeGreaterThan(0);
    expect(facts.hits.length).toBeLessThanOrEqual(MUSIC_LIMITS.hits);
    for (const gap of spacing(facts.hits.map((h) => h.t))) expect(gap).toBeGreaterThanOrEqual(0.5 - 1e-9);
    expect(Math.max(...facts.hits.map((h) => h.strength))).toBe(1);
  });

  it("finds no beat in silence, in steady noise, or in a sound too short", () => {
    expect(musicFacts([new Float32Array(RATE * 20)], RATE)).toBeNull();
    const rand = noise(3);
    expect(musicFacts([Float32Array.from({ length: RATE * 20 }, () => 0.2 * rand())], RATE)).toBeNull();
    expect(musicFacts([drums(120, 2, () => 1)], RATE)).toBeNull();
  });

  it("hears both sides of a stereo song", () => {
    const left = drums(120, 16, () => 1);
    const facts = musicFacts([left, new Float32Array(left.length)], RATE)!;
    expect(Math.abs(facts.bpm - 120)).toBeLessThan(3);
  });
});
