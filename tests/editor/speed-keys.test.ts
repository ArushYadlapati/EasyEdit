import { describe, expect, it } from "vitest";
import { slipRange } from "@/lib/editor/inspector-fields";
import { trimBounds, trimReach } from "@/lib/editor/media-clips";
import { mediaWants } from "@/lib/editor/media-plan";
import { syncPlan } from "@/lib/editor/sound-sync";
import { freezeFrameOps, reverseOps } from "@/lib/editor/speed";
import { exportTimeline } from "@/lib/interchange/plan";
import { projectFacts } from "@/lib/style/project-facts";
import { clipSound } from "@/lib/render/clip-sound";
import { fitsMedia, sourceRange, type Clip, type Track } from "@/lib/timeline";
import { docWithCaptions } from "../helpers/docs";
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

describe("what the preview plays of a clip with a keyed speed", () => {
  const doc = (clip: Clip) => {
    const d = docWithCaptions("short_9x16");
    d.tracks[0].clips = [clip];
    return d;
  };
  it("is at the moment the curve has reached, at the rate the curve has on that frame", () => {
    const d = doc(ramped(UP, { start: 30, in: 15 }) as Clip);
    const [first] = mediaWants(d, 30, { playing: true, rate: 1 });
    expect(first).toMatchObject({ seconds: 0.5, volume: 1 });
    expect(first.rate).toBeCloseTo(1 + 1 / 60, 9); // the mean of the curve across the frame: from 1 to 1 + 2/60
    const [middle] = mediaWants(d, 60, { playing: true, rate: 1 });
    expect(middle.seconds).toBeCloseTo((15 + 45) / 30, 9);
    expect(middle.rate).toBeCloseTo(2 + 1 / 60, 9);
    expect(mediaWants(d, 60, { playing: false, rate: 1 })[0]).toMatchObject({ rate: 0, volume: 0 });
  });
  it("ends each frame where the next one starts: the rates add up to the moments", () => {
    const keys = [{ at: 0, value: 0.3, ease: "ease_in_out" as const }, { at: 25, value: 2.2, curve: [0.4, 0, 0.2, 1] as [number, number, number, number] }, { at: 50, value: 0.6 }];
    const d = doc(ramped(keys, { start: 30, in: 15 }) as Clip);
    let seconds = mediaWants(d, 30, { playing: true, rate: 1 })[0].seconds;
    for (let frame = 30; frame < 89; frame++) {
      const [want] = mediaWants(d, frame, { playing: true, rate: 1 });
      expect(want.seconds).toBeCloseTo(seconds, 9);
      seconds += want.rate / 30;
    }
  });
  it("stands still when the curve times the playback rate is past what an element plays", () => {
    const d = doc(ramped([{ at: 0, value: 12 }], { start: 0 }) as Clip);
    expect(mediaWants(d, 10, { playing: true, rate: 1 })[0].rate).toBe(12);
    expect(mediaWants(d, 10, { playing: true, rate: 2 })[0]).toMatchObject({ rate: 0, volume: 0 });
  });
  it("sounds in the export whatever its own speed is while the keyframes take its place", () => {
    const track = { id: "v1", kind: "video", name: "V", clips: [] } as unknown as Track;
    expect(clipSound(track, media({ speed: 0.01 }) as Clip)).toBeNull();
    expect(clipSound(track, ramped(UP, { speed: 0.01 }) as Clip)).toEqual({ gain: 1 });
  });
});

describe("the editor's commands on a clip whose speed is keyed", () => {
  const doc = (...clips: Clip[]) => {
    const d = docWithCaptions("short_9x16");
    d.tracks[0].clips = clips;
    return d;
  };
  it("freeze the frame of its file the curve shows under the playhead", () => {
    const frozen = freezeFrameOps(doc(ramped(UP, { in: 10 }) as Clip), ["c1"], 30, () => "new");
    expect(frozen.ok).toBe(true);
    const held = frozen.ok ? frozen.ops.find((op) => op.op === "add_clip") : undefined;
    expect(held && held.op === "add_clip" ? held.clip : null).toMatchObject({ in: 55, speed: 0, start: 30 }); // 45 frames of footage in
  });
  it("do not turn it round: its curve only plays forward", () => {
    expect(reverseOps(doc(ramped(UP) as Clip), ["c1"])).toEqual([]);
    expect(reverseOps(doc(media() as Clip), ["c1"])).toHaveLength(1);
  });
  it("leave it out of a sync by sound, as a clip at another speed is", () => {
    const d = doc(ramped([{ at: 0, value: 1 }, { at: 30, value: 2 }], { id: "c1" }) as Clip, media({ id: "c2", start: 60 }) as Clip, media({ id: "c3", start: 120 }) as Clip);
    const plan = syncPlan(d, ["c1", "c2", "c3"])!;
    expect([plan.stays.clip.id, ...plan.moves.map((m) => m.clip.id)]).toEqual(["c2", "c3"]);
    expect(plan.skipped).toBe(1);
  });
  it("count it as a change of speed in what the space's style learns", () => {
    const kinds = { a: "video" as const };
    expect(projectFacts(doc(ramped(UP) as Clip), kinds).speedChanges).toBe(1);
    expect(projectFacts(doc(media() as Clip), kinds).speedChanges).toBe(0);
  });
  it("write it to a timeline file at its average speed, with a note", () => {
    const library = [{ id: "a", name: "shot", fileName: "shot.mp4", kind: "video" as const, durationMs: 10_000, hasAudio: true }];
    const out = exportTimeline(doc(ramped(UP, { in: 10 }) as Clip), "Cut", library as never, "otio");
    const clip = JSON.parse(out.text).tracks.children[0].children[0];
    expect(clip.effects).toEqual([{ OTIO_SCHEMA: "LinearTimeWarp.1", name: "", effect_name: "LinearTimeWarp", time_scalar: 2, metadata: {} }]); // 120 frames of footage in 60
    expect(clip.source_range.start_time.value).toBe(10);
    expect(out.notes).toContain("1 clip whose speed changes as it plays is written at its average speed: the same footage, without the ramp.");
    expect(exportTimeline(doc(media({ speed: 2 }) as Clip), "Cut", library as never, "otio").notes.some((note) => note.includes("average"))).toBe(false);
    // The Final Cut file ends the clip on the same frame of its file: its in point plus the footage under the curve.
    const xml = exportTimeline(doc(ramped(UP, { in: 10 }) as Clip), "Cut", library as never, "fcp7").text;
    expect(xml).toContain("<in>10</in><out>130</out>");
  });
});
