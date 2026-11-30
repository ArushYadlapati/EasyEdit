import { describe, expect, it } from "vitest";
import type { Peaks } from "@/lib/audio/peaks";
import { clipSpanSeconds, clipWave, stripTiles, type Strip } from "@/lib/media/clip-looks";
import { sourceSeconds } from "@/lib/render/source-time";
import { clipMarks } from "@/lib/editor/clip-marks";
import type { Track } from "@/lib/timeline";
import { UP, media, ramped } from "../helpers/ramp";

describe("the moment of its file a clip with a keyed speed shows", () => {
  it("is its in point plus the footage under its speed curve so far, in seconds", () => {
    const clip = ramped(UP, { start: 30, in: 15 });
    expect(sourceSeconds(clip, 30, 30)).toBe(0.5);
    expect(sourceSeconds(clip, 60, 30)).toBeCloseTo((15 + 45) / 30, 9); // half way up the ramp: 45 frames used
    expect(sourceSeconds(clip, 90, 30)).toBeCloseTo((15 + 120) / 30, 9);
    // Past its end (the tail of a crossfade) it plays on at the last keyframe's speed.
    expect(sourceSeconds(clip, 100, 30)).toBeCloseTo((15 + 120 + 30) / 30, 9);
  });
  it("is what a clip with one speed shows when the keyframes all say that speed", () => {
    const flat = ramped([{ at: 0, value: 2 }], { start: 30, in: 15 });
    const same = media({ start: 30, in: 15, speed: 2 });
    for (let frame = 30; frame < 90; frame++) expect(sourceSeconds(flat, frame, 30)).toBe(sourceSeconds(same, frame, 30));
  });
});

describe("the timeline's picture of a clip with a keyed speed", () => {
  const strip: Strip = { image: {} as CanvasImageSource, tiles: 120, columns: 12, tileWidth: 64, tileHeight: 64, first: 0, every: 1 / 30 };
  it("shows each tile's own frame of the file, bunched up where the clip runs fast", () => {
    // 60 frames drawn 600 px wide with square tiles 60 px wide: a tile every 6 frames.
    const tiles = stripTiles(ramped(UP), 30, 60 / 600, 600, 60, strip).map((t) => t.tile);
    const straight = stripTiles(media({ speed: 2 }), 30, 60 / 600, 600, 60, strip).map((t) => t.tile);
    expect(straight).toEqual([0, 12, 24, 36, 48, 60, 72, 84, 96, 108]);
    // The ramp starts slower than twice and ends faster: early tiles lag the straight clip's, and it ends on the same footage.
    expect(tiles[0]).toBe(0);
    expect(tiles[5]).toBe(45);
    expect(tiles[2]).toBeLessThan(straight[2]);
    for (let i = 1; i < tiles.length; i++) expect(tiles[i] - tiles[i - 1]).toBeGreaterThanOrEqual(tiles[Math.max(1, i - 1)] - tiles[Math.max(0, i - 2)]);
  });
  it("draws its sound where the curve plays it: each column the stretch of the file it really plays", () => {
    // Four seconds of file, 50 peaks a second, loud only in the first second.
    const values = new Uint8Array(200);
    values.fill(255, 0, 50);
    const peaks: Peaks = { perSecond: 50, values };
    // A clip of 60 frames from as recorded to three times as fast plays 4 seconds: its first second lasts 22 frames
    // of the clip, not the 15 a straight clip at twice the speed would give it.
    const keyed = clipWave(ramped(UP, { type: "audio" }), 30, peaks, 60);
    const straight = clipWave(media({ type: "audio", speed: 2 }), 30, peaks, 60);
    expect(straight.filter((bar) => bar === 1)).toHaveLength(15);
    expect(keyed.filter((bar) => bar === 1)).toHaveLength(22);
    expect(keyed.slice(0, 22).every((bar) => bar === 1)).toBe(true);
    expect(keyed).toHaveLength(60);
    expect(clipSpanSeconds(ramped(UP, { type: "audio" }), 30)).toEqual({ from: 0, to: 4 });
  });
  it("says Ramp where a clip with one speed says how fast, and knows when the curve changed", () => {
    const track = { id: "v1", kind: "video", name: "V", clips: [] } as unknown as Track;
    expect(clipMarks(track, media({ speed: 2 })).speed).toBe(2);
    expect(clipMarks(track, media({ speed: 2 })).ramp).toBeUndefined();
    const marks = clipMarks(track, ramped(UP, { speed: 2 }));
    expect(marks.speed).toBeNull();
    expect(marks.ramp).toBe(JSON.stringify(UP));
    expect(clipMarks(track, ramped([{ at: 0, value: 1 }, { at: 60, value: 3, ease: "hold" }])).ramp).not.toBe(marks.ramp);
  });
});
