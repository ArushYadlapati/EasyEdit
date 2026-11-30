import { describe, expect, it } from "vitest";
import { blendsFrames, fitsMedia, isSlowed, reversedTiming, slowAt, sourceRange } from "@/lib/timeline";
import { UP, media, ramped } from "../helpers/ramp";

describe("the frames of its file a clip with a keyed speed uses", () => {
  it("are the footage under its speed curve, from its in point", () => {
    expect(sourceRange(ramped(UP, { in: 10 }))).toEqual({ from: 10, to: 130 });
    expect(sourceRange(ramped(UP, { in: 10, duration: 30 }))).toEqual({ from: 10, to: 55 }); // 30 frames from 1 to 2
    // Its own speed waits while the keyframes are there.
    expect(sourceRange(ramped(UP, { in: 10, speed: 8 }))).toEqual({ from: 10, to: 130 });
  });
  it("must all be in the file", () => {
    expect(fitsMedia(ramped(UP), 120)).toBe(true);
    expect(fitsMedia(ramped(UP), 119)).toBe(false);
    expect(fitsMedia(ramped(UP, { in: 1 }), 120)).toBe(false);
    // The same length as recorded would fit a file half as long.
    expect(fitsMedia(media(), 60)).toBe(true);
    expect(fitsMedia(ramped(UP), 60)).toBe(false);
  });
  it("cannot be turned round: a keyed speed only plays forward", () => {
    expect(reversedTiming(ramped(UP))).toBeNull();
    expect(reversedTiming(media())).toEqual({ in: 59, speed: -1 });
  });
});

describe("slow motion along a keyed speed", () => {
  const dip = [{ at: 0, value: 2 }, { at: 30, value: 0.5 }, { at: 60, value: 2 }];
  it("is a clip that plays slower than recorded anywhere along itself", () => {
    expect(isSlowed(ramped(UP))).toBe(false);
    expect(isSlowed(ramped(dip))).toBe(true);
    expect(isSlowed(ramped(dip, { speed: 4 }))).toBe(true);
    // The slow part lies past the clip's end: this clip never plays it.
    expect(isSlowed(ramped([{ at: 0, value: 2 }, { at: 100, value: 2 }, { at: 130, value: 0.5 }]))).toBe(false);
    // Its own speed says nothing while the keyframes are there.
    expect(isSlowed(ramped(UP, { speed: 0.5 }))).toBe(false);
  });
  it("is smoothed when the switch is on, as a clip with one slow speed is", () => {
    expect(blendsFrames(ramped(dip, { frameBlend: true }))).toBe(true);
    expect(blendsFrames(ramped(dip))).toBe(false);
    expect(blendsFrames(ramped(UP, { frameBlend: true }))).toBe(false);
    expect(blendsFrames(ramped(dip, { type: "audio", frameBlend: true }))).toBe(false);
  });
  it("is mixed only on the frames that play slower than recorded, so its fast stretches show one frame at a time", () => {
    // The dip runs from twice the speed down to half at frame 30 and back: below 1 from frame 21 to frame 39.
    const clip = ramped(dip, { start: 100, frameBlend: true });
    const slow = Array.from({ length: 60 }, (_, i) => 100 + i).filter((frame) => slowAt(clip, frame));
    expect(slow).toEqual(Array.from({ length: 19 }, (_, i) => 121 + i));
    // A clip with one speed is slow on every frame or on none, wherever the frame is.
    expect(slowAt(media({ speed: 0.5 }), 30)).toBe(true);
    expect(slowAt(media({ speed: 0.5 }), -5)).toBe(true);
    expect(slowAt(media({ speed: 1 }), 30)).toBe(false);
    expect(slowAt(media({ speed: -0.5 }), 30)).toBe(false);
    expect(slowAt(media({ speed: 0 }), 30)).toBe(false);
  });
});
