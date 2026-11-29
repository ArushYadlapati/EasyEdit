import { describe, expect, it } from "vitest";
import { slipRange } from "@/lib/editor/inspector-fields";
import { trimBounds, trimReach } from "@/lib/editor/media-clips";
import { fitsMedia, sourceRange } from "@/lib/timeline";
import { UP, media, ramped } from "../helpers/ramp";

// A start trim keeps the keyframes on their footage: they move against the trim, as the engine moves them.
const earlier = (clip: ReturnType<typeof media>, by: number) => {
  const speed = clip.keyframes ? (clip.keyframes as Record<string, { at: number; value: number }[]>).speed.map((k) => ({ ...k, at: k.at + by })) : undefined;
  return { ...clip, start: clip.start - by, duration: clip.duration + by, ...(speed && { keyframes: { speed } }) };
};

describe("how far the edges of a clip with a keyed speed can go", () => {
  it("is as far as its footage lasts along its speed curve", () => {
    // 120 frames used of a file 200 long, from frame 20: 60 frames of file left past its end, played at 3 times.
    const clip = ramped(UP, { start: 100, in: 20 });
    const reach = trimReach(clip, 200)!;
    expect(reach.longest).toBe(80);
    expect(fitsMedia({ ...clip, duration: reach.longest }, 200)).toBe(true);
    expect(fitsMedia({ ...clip, duration: reach.longest + 1 }, 200)).toBe(false);
    // Before its start the curve holds its first speed, as recorded: 20 frames of file, 20 frames back.
    expect(reach.back).toBe(20);
    expect(trimBounds(clip, 200)).toEqual({ minStart: 80, maxEnd: 180 });
  });
  it("agrees with the engine's own sums at every length, for a curve with a slow start", () => {
    const keys = [{ at: -10, value: 0.3, ease: "ease_in_out" as const }, { at: 25, value: 2.2, curve: [0.4, 0, 0.2, 1] as [number, number, number, number] }, { at: 70, value: 0.6 }];
    for (const length of [90, 133, 200, 417]) {
      const clip = ramped(keys, { start: 500, in: 37 });
      const reach = trimReach(clip, length)!;
      expect(fitsMedia({ ...clip, duration: reach.longest }, length)).toBe(true);
      expect(fitsMedia({ ...clip, duration: reach.longest + 1 }, length)).toBe(false);
      // The engine counts a start trim's new in point back from where the clip ends in its file.
      const used = (c: typeof clip) => sourceRange(c).to - c.in;
      const inAfter = (by: number) => clip.in + used(clip) - used(earlier(clip, by) as typeof clip);
      expect(inAfter(reach.back)).toBeGreaterThanOrEqual(0);
      expect(inAfter(reach.back + 1)).toBeLessThan(0);
    }
  });
  it("leaves a clip with one speed exactly where it was", () => {
    expect(trimBounds(media({ start: 100, in: 20 }), 200)).toEqual({ minStart: 80, maxEnd: 280 });
    expect(trimBounds(media({ start: 100, in: 20, speed: 2 }), 200)).toEqual({ minStart: 90, maxEnd: 190 });
  });
  it("lets its in point slip only while the footage under its curve still fits", () => {
    expect(slipRange(ramped(UP), 200)).toEqual({ min: 0, max: 80 });
    expect(slipRange(media(), 200)).toEqual({ min: 0, max: 140 });
  });
});
