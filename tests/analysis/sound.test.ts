import { describe, expect, it } from "vitest";
import { soundProfile } from "@/lib/analysis/sound";

const RATE = 8000;

// Seconds of sound: each piece is [seconds, level] of a 300 Hz tone (level 0 is silence).
function pieces(...parts: [number, number][]): Float32Array {
  const total = parts.reduce((a, [s]) => a + s, 0);
  const out = new Float32Array(Math.round(total * RATE));
  let at = 0;
  for (const [seconds, level] of parts) {
    const n = Math.round(seconds * RATE);
    for (let i = 0; i < n; i++) out[at + i] = level * Math.sin((2 * Math.PI * 300 * (at + i)) / RATE);
    at += n;
  }
  return out;
}

describe("a sound's profile", () => {
  it("says where the sound starts and ends, past the silence around it", () => {
    const p = soundProfile([pieces([1.5, 0], [4, 0.3], [2, 0])], RATE)!;
    expect(p.startsAt).toBeCloseTo(1.5, 1);
    expect(p.endsAt).toBeCloseTo(5.5, 1);
    expect(p.perSecond).toHaveLength(8);
    expect(p.perSecond[0]).toBe(-90);
    expect(p.perSecond[3]).toBeGreaterThan(-20);
  });

  it("finds pauses inside the sound to a block's precision, but not a short breath", () => {
    const p = soundProfile([pieces([3, 0.3], [0.25, 0], [3, 0.3], [0.6, 0.001], [3, 0.3], [2, 0.002], [3, 0.3])], RATE)!;
    expect(p.quiet).toHaveLength(2);
    expect(p.quiet[0].start).toBeCloseTo(6.25, 1);
    expect(p.quiet[0].end).toBeCloseTo(6.85, 1);
    expect(p.quiet[1].start).toBeCloseTo(9.85, 1);
    expect(p.quiet[1].end).toBeCloseTo(11.85, 1);
  });

  it("finds the loud moments, a few seconds apart", () => {
    const p = soundProfile([pieces([5, 0.05], [0.5, 0.8], [6, 0.05], [0.5, 0.9], [5, 0.05])], RATE)!;
    expect(p.loud.map((m) => Math.round(m.t))).toEqual([5, 12]);
    expect(p.loud[1].db).toBeGreaterThan(p.loud[0].db);
  });

  it("has no profile for silence", () => {
    expect(soundProfile([new Float32Array(RATE * 3)], RATE)).toBeNull();
    expect(soundProfile([], RATE)).toBeNull();
  });
});
