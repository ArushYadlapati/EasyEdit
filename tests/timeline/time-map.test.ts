import { describe, expect, it } from "vitest";
import { valueAt } from "@/lib/timeline/keyframes";
import {
  SPEED_KEY_MAX,
  SPEED_KEY_MIN,
  clipFrameAt,
  footage,
  footageOf,
  isSpeedKeyed,
  sameSpeed,
  sourceFrameAt,
  speedAt,
  speedRange,
  timelineFrameAt,
} from "@/lib/timeline/time-map";
import type { Keyframe } from "@/lib/timeline/types";

type Timing = { start: number; duration: number; in: number; speed: number; keyframes?: { speed?: Keyframe[] } };
const plain = (speed: number, extra: Partial<Timing> = {}): Timing => ({ start: 100, duration: 60, in: 30, speed, ...extra });
const keyed = (speed: Keyframe[], extra: Partial<Timing> = {}): Timing => ({ start: 100, duration: 60, in: 30, speed: 1, keyframes: { speed }, ...extra });

// The footage between two frames of the clip, added up in small steps from the curve's own value: what the map's
// exact sums are checked against.
function summed(keys: Keyframe[], from: number, to: number, steps = 6000): number {
  const step = (to - from) / steps;
  let sum = 0;
  for (let i = 0; i < steps; i++) sum += valueAt(keys, from + (i + 0.5) * step) * step;
  return sum;
}

describe("a clip with one speed", () => {
  const speeds = [1, 2, 0.5, 0.25, 0.1, 16, 1.37, 0.33, -1, -2.5, 0];
  it("shows its in point plus the frames since its start times its speed, to the last digit", () => {
    for (const speed of speeds) {
      for (const clip of [plain(speed), plain(speed, { start: 0, in: 0 }), plain(speed, { start: 7, in: 1234 })]) {
        for (const frame of [clip.start, clip.start + 1, clip.start + 17, clip.start + clip.duration, clip.start - 5, clip.start + 12.375]) {
          expect(sourceFrameAt(clip, frame)).toBe(clip.in + (frame - clip.start) * clip.speed);
        }
      }
    }
  });
  it("uses its speed times the frames between two of its frames", () => {
    for (const speed of speeds) {
      const clip = plain(speed);
      expect(footage(clip, 0, clip.duration)).toBe(clip.duration * clip.speed);
      expect(footage(clip, 13, 60)).toBe(47 * clip.speed);
      expect(footage(clip, -4, 60)).toBe(64 * clip.speed);
    }
  });
  it("shows a frame of its file at its start plus the frames past its in point over its speed, to the last digit", () => {
    for (const speed of speeds.filter((s) => s !== 0)) {
      const clip = plain(speed);
      for (const source of [30, 31, 47.5, 90, 0, 1000.25]) {
        expect(clipFrameAt(clip, source)).toBe((source - clip.in) / clip.speed);
        expect(timelineFrameAt(clip, source)).toBe(clip.start + (source - clip.in) / clip.speed);
      }
    }
  });
  it("has that speed on every frame, and is not keyed", () => {
    expect(isSpeedKeyed(plain(2))).toBe(false);
    expect(isSpeedKeyed(plain(2, { keyframes: {} }))).toBe(false);
    expect(isSpeedKeyed(plain(2, { keyframes: { speed: [] } }))).toBe(false);
    expect(speedAt(plain(2), 0)).toBe(2);
    expect(speedAt(plain(-1), 40)).toBe(-1);
    expect(speedRange(plain(0.5))).toEqual({ min: 0.5, max: 0.5 });
  });
});

describe("a clip whose speed is keyed", () => {
  it("takes its speed from the keyframes in place of its own", () => {
    const clip = keyed([{ at: 0, value: 2 }], { speed: 0.5 });
    expect(isSpeedKeyed(clip)).toBe(true);
    expect(speedAt(clip, 0)).toBe(2);
    expect(speedAt(clip, 40)).toBe(2);
    expect(sourceFrameAt(clip, 130)).toBe(30 + 30 * 2);
  });
  it("with one keyframe plays exactly as a clip with that one speed", () => {
    for (const value of [1, 2, 0.5, 0.1, 16, 1.37]) {
      const one = keyed([{ at: 0, value }]);
      const same = plain(value);
      for (const frame of [100, 101, 117, 160, 95, 112.375]) expect(sourceFrameAt(one, frame)).toBe(sourceFrameAt(same, frame));
      for (const source of [30, 31, 47.5, 90, 0]) expect(clipFrameAt(one, source)).toBe(clipFrameAt(same, source));
    }
  });
  it("with several keyframes of one value plays as a clip with that speed, to the frame", () => {
    const flat = keyed([{ at: -10, value: 1.37 }, { at: 20, value: 1.37, ease: "ease_in_out" }, { at: 45, value: 1.37, curve: [0.4, 0, 0.2, 1] }, { at: 90, value: 1.37 }]);
    const same = plain(1.37);
    for (let frame = 90; frame <= 170; frame++) expect(sourceFrameAt(flat, frame)).toBeCloseTo(sourceFrameAt(same, frame), 9);
    for (const source of [20, 30, 47.5, 90, 140]) expect(clipFrameAt(flat, source)).toBeCloseTo(clipFrameAt(same, source), 9);
  });
  it("holds its first keyframe's speed before it and its last one's after", () => {
    const clip = keyed([{ at: 10, value: 2 }, { at: 20, value: 4 }]);
    expect(speedAt(clip, -5)).toBe(2);
    expect(speedAt(clip, 0)).toBe(2);
    expect(speedAt(clip, 60)).toBe(4);
    expect(footage(clip, 0, 10)).toBeCloseTo(20, 9);
    expect(footage(clip, -7, 0)).toBeCloseTo(14, 9);
    expect(footage(clip, 20, 60)).toBeCloseTo(160, 9);
    expect(footage(clip, 60, 1000)).toBeCloseTo(940 * 4, 6);
  });
  it("uses the footage under a straight ramp: the mean of its two speeds times its length", () => {
    const clip = keyed([{ at: 0, value: 1 }, { at: 30, value: 3 }]);
    expect(footage(clip, 0, 30)).toBeCloseTo(60, 9);
    expect(footage(clip, 0, 15)).toBeCloseTo(15 * 1.5, 9); // from 1 to 2: a mean of 1.5
    expect(sourceFrameAt(clip, 130)).toBeCloseTo(90, 9);
    expect(sourceFrameAt(clip, 160)).toBeCloseTo(90 + 30 * 3, 9);
  });
  it("adds up each named ease as the curve itself runs", () => {
    for (const ease of ["linear", "ease_in", "ease_out", "ease_in_out", "hold"] as const) {
      const keys: Keyframe[] = [{ at: 5, value: 0.4, ease }, { at: 47, value: 2.75 }];
      const clip = keyed(keys);
      for (const [from, to] of [[5, 47], [5, 20], [20, 31.5], [0, 60], [26, 47], [-3, 9]]) {
        expect(footage(clip, from, to), `${ease} ${from}–${to}`).toBeCloseTo(summed(keys, from, to), 4);
      }
    }
  });
  it("adds up a hand-shaped curve as the curve itself runs", () => {
    for (const curve of [[0.4, 0, 0.2, 1], [0.1, 0.9, 0.9, 0.1], [0, 0, 1, 1], [1, 0, 0, 1], [0.25, 0.1, 0.25, 1], [0.6, 1, 0.9, 1]] as const) {
      const keys: Keyframe[] = [{ at: 0, value: 3, curve: [...curve] }, { at: 40, value: 0.25, ease: "ease_out" }, { at: 55, value: 1 }];
      const clip = keyed(keys);
      for (const [from, to] of [[0, 40], [0, 11], [11, 33.25], [0, 60], [38, 56]]) {
        expect(footage(clip, from, to), `${curve.join(" ")} ${from}–${to}`).toBeCloseTo(summed(keys, from, to), 4);
      }
    }
  });
  it("lets a hold keep its curve out of it, as the keyframes do", () => {
    const keys: Keyframe[] = [{ at: 0, value: 2, ease: "hold", curve: [0.4, 0, 0.2, 1] }, { at: 30, value: 4 }];
    expect(footage(keyed(keys), 0, 30)).toBeCloseTo(60, 9);
    expect(footage(keyed(keys), 0, 40)).toBeCloseTo(100, 9);
  });
  it("is the same footage whichever way the frames are cut up", () => {
    const clip = keyed([{ at: 3, value: 0.5, ease: "ease_in_out" }, { at: 25, value: 4, curve: [0.3, 0.2, 0.6, 0.9] }, { at: 52, value: 1 }]);
    const whole = footage(clip, 0, 60);
    let parts = 0;
    for (let f = 0; f < 60; f++) parts += footage(clip, f, f + 1);
    expect(parts).toBeCloseTo(whole, 8);
    expect(footage(clip, 0, 17.5) + footage(clip, 17.5, 60)).toBeCloseTo(whole, 9);
    expect(footage(clip, 60, 0)).toBeCloseTo(-whole, 9);
  });
  it("never runs backward, and goes back from a frame of its file to the frame that shows it", () => {
    const clip = keyed([{ at: -8, value: 16 }, { at: 3, value: 0.1, ease: "ease_in" }, { at: 25, value: 4, curve: [0.9, 0, 0.1, 1] }, { at: 52, value: 1, ease: "hold" }, { at: 70, value: 0.3 }]);
    let before = sourceFrameAt(clip, 80);
    for (let frame = 80.25; frame <= 190; frame += 0.25) {
      const now = sourceFrameAt(clip, frame);
      expect(now).toBeGreaterThan(before);
      expect(timelineFrameAt(clip, now)).toBeCloseTo(frame, 6);
      before = now;
    }
  });
  it("finds the frame that shows a frame of its file before its first keyframe and after its last", () => {
    const clip = keyed([{ at: 10, value: 2 }, { at: 20, value: 4 }]);
    expect(clipFrameAt(clip, 30)).toBeCloseTo(0, 9);
    expect(clipFrameAt(clip, 30 - 8)).toBeCloseTo(-4, 9); // at 2 before the first keyframe
    expect(clipFrameAt(clip, 30 + 20 + 30 + 40)).toBeCloseTo(30, 9); // 20 to the first, 30 across the ramp, then at 4
  });
  it("keeps every speed inside what a clip may play at", () => {
    const wild = keyed([{ at: 0, value: 0 }, { at: 30, value: 100 }]);
    expect(speedAt(wild, 0)).toBe(SPEED_KEY_MIN);
    expect(speedAt(wild, 30)).toBe(SPEED_KEY_MAX);
    expect(footage(wild, 0, 30)).toBeCloseTo(30 * ((SPEED_KEY_MIN + SPEED_KEY_MAX) / 2), 9);
    // A curve that overshoots is read with its handles brought back inside, so the clip never slows to a stop.
    const over = keyed([{ at: 0, value: 0.1, curve: [0.3, -2, 0.7, 3] }, { at: 30, value: 16 }]);
    const inside = keyed([{ at: 0, value: 0.1, curve: [0.3, 0, 0.7, 1] }, { at: 30, value: 16 }]);
    expect(footage(over, 0, 30)).toBeCloseTo(footage(inside, 0, 30), 9);
    for (let f = 0; f < 30; f++) expect(footage(over, f, f + 1)).toBeGreaterThanOrEqual(SPEED_KEY_MIN - 1e-9);
  });
  it("says the slowest and the fastest it plays over its own length", () => {
    expect(speedRange(keyed([{ at: 0, value: 1 }, { at: 60, value: 3 }]))).toEqual({ min: 1, max: 3 });
    expect(speedRange(keyed([{ at: 0, value: 2 }, { at: 30, value: 0.25 }, { at: 60, value: 2 }]))).toEqual({ min: 0.25, max: 2 });
    // Keyframes outside the clip only shape the curve: half way from 1 to 3 at its end.
    const part = speedRange(keyed([{ at: 0, value: 1 }, { at: 120, value: 3 }]));
    expect(part.min).toBe(1);
    expect(part.max).toBeCloseTo(2, 9);
    expect(speedRange(keyed([{ at: -30, value: 0.2 }, { at: -10, value: 4 }]))).toEqual({ min: 4, max: 4 });
  });
  it("gives the footage of a list of keyframes with no clip around it", () => {
    const keys: Keyframe[] = [{ at: 0, value: 1 }, { at: 30, value: 3 }];
    expect(footageOf(keys, 0, 30)).toBeCloseTo(60, 9);
    expect(footageOf(keys, 0, 30)).toBe(footage(keyed(keys), 0, 30));
  });
});

describe("two clips that play at the same speed", () => {
  it("have the same speed and the same speed keyframes", () => {
    const keys: Keyframe[] = [{ at: 0, value: 1 }, { at: 30, value: 3, ease: "ease_in" }];
    expect(sameSpeed(plain(2), plain(2))).toBe(true);
    expect(sameSpeed(plain(2), plain(1))).toBe(false);
    expect(sameSpeed(plain(2), plain(2, { keyframes: { speed: [] } }))).toBe(true);
    expect(sameSpeed(keyed(keys), keyed(structuredClone(keys)))).toBe(true);
    expect(sameSpeed(keyed(keys), plain(1))).toBe(false);
    expect(sameSpeed(keyed(keys), keyed([{ at: 0, value: 1 }, { at: 30, value: 3 }]))).toBe(false);
  });
});
