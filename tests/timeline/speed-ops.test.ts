import { describe, expect, it } from "vitest";
import { findClip } from "@/lib/editor/store";
import { assetIdsToCheck, findMediaProblem } from "@/lib/media/refs";
import type { AssetFact } from "@/lib/media/service";
import { sourceSeconds } from "@/lib/render/source-time";
import { ADJUST_KEYS, DEFAULT_TRANSFORM, applyOps, describe as describeDoc, prepareOps, sourceRange, toTemplateDoc, type Keyframe, type MediaClip, type Op, type OpInput, type TimelineDoc } from "@/lib/timeline";
import { KEYFRAME_PROPS, basePatch, propValue, speedValueAt } from "@/lib/timeline/keyframes";
import { placedTracks } from "@/lib/timeline/nest";
import { speedAt } from "@/lib/timeline/time-map";
import type { NestClip } from "@/lib/timeline/types";
import { clipMarks } from "@/lib/editor/clip-marks";
import { LIMITS } from "@/lib/limits";
import { sampleDoc, video } from "../editor/fixtures";
import { UP, ramped } from "../helpers/ramp";

const run = (d: TimelineDoc, ops: OpInput[]) => applyOps(d, prepareOps(ops));
const clipOf = (d: TimelineDoc, id = "c1") => findClip(d, id)!.clip as MediaClip;
const keys = (clipId: string, speed: unknown, extra: Record<string, unknown> = {}): OpInput[] => [{ op: "update_clip", clipId, patch: { keyframes: { speed }, ...extra } as never }];
// Undo data is stored and sent as JSON, so it must still work after the trip.
const roundTrip = (inverse: Op[]): Op[] => JSON.parse(JSON.stringify(inverse));

// The ops a person or an agent sends, each applied below. The sample project's v1 holds c1 on frames 0 to 30 and c2
// on 30 to 60, both of asset "a" from its first frame, as recorded.
// A speed curve never changes a clip's length: c1 still lasts 30 frames, and plays 60 frames of its file (a mean of
// twice the speed) where it played 30.
const RAMP_UP: OpInput = { op: "update_clip", clipId: "c1", patch: { keyframes: { speed: [{ at: 0, value: 1 }, { at: 30, value: 3 }] } } };
// The same footage as before, on a ramp: c2 played 30 frames of its file. From as recorded down to half speed, eased,
// is a mean of 0.75, so the clip is made 40 frames long (to 70) to play the same 30.
const RAMP_DOWN_KEEPING_ITS_FOOTAGE: OpInput[] = [
  { op: "update_clip", clipId: "c2", patch: { keyframes: { speed: [{ at: 0, value: 1, ease: "ease_in_out" }, { at: 40, value: 0.5 }] } } },
  { op: "trim_clip", clipId: "c2", edge: "end", to: 70 },
];
// A slow-motion moment in the middle with a hand-shaped way out of it, smoothed: slow from frame 10 to 20.
const SLOW_MOMENT: OpInput = {
  op: "update_clip",
  clipId: "c1",
  patch: { frameBlend: true, keyframes: { speed: [{ at: 0, value: 1 }, { at: 6, value: 1, ease: "ease_in_out" }, { at: 10, value: 0.25 }, { at: 20, value: 0.25, curve: [0.4, 0, 0.2, 1] }, { at: 26, value: 1 }] } },
};
// Only if the clip still has no ramp and still plays as recorded.
const RAMP_IF_STILL_PLAIN: OpInput = { op: "update_clip", clipId: "c1", patch: { keyframes: { speed: [{ at: 0, value: 1 }, { at: 30, value: 2 }] } }, expect: { keyframes: { speed: [] }, speed: 1 } };
// The ramp off again: the clip plays at its own speed.
const RAMP_OFF: OpInput = { op: "update_clip", clipId: "c1", patch: { keyframes: { speed: [] } } };
// A new clip with its ramp on it: 60 frames from frame 0 of the file, a mean of twice the speed, 120 frames of footage.
const ADD_RAMPED: OpInput = {
  op: "add_clip",
  trackId: "v1",
  clip: { id: "r1", type: "video", assetId: "a", start: 60, duration: 60, in: 0, speed: 1, volume: 1, keyframes: { speed: [{ at: 0, value: 1 }, { at: 60, value: 3 }] }, transform: { ...DEFAULT_TRANSFORM } },
};

describe("a clip's speed keyframes in the ops", () => {
  it("are a keyframe property after the colours and before the crop sides", () => {
    // After every colour key and the mask's four, which came in before it, and before a text's letter spacing and the
    // tilt's two turns, which came in after it.
    expect(KEYFRAME_PROPS.indexOf("speed")).toBeGreaterThan(Math.max(...ADJUST_KEYS.map((key) => KEYFRAME_PROPS.indexOf(key))));
    expect(KEYFRAME_PROPS.indexOf("speed")).toBe(KEYFRAME_PROPS.indexOf("maskHeight") + 1);
    expect(KEYFRAME_PROPS.indexOf("speed")).toBe(KEYFRAME_PROPS.indexOf("letterSpacing") - 1);
    expect(KEYFRAME_PROPS.slice(KEYFRAME_PROPS.indexOf("letterSpacing"))).toEqual(["letterSpacing", "tiltX", "tiltY", "cropLeft", "cropTop", "cropRight", "cropBottom"]);
  });
  it("are set, undone back to none through JSON, and set again by the redo", () => {
    const before = sampleDoc();
    const set = run(before, [RAMP_UP]);
    expect(clipOf(set.doc).keyframes!.speed).toEqual([{ at: 0, value: 1 }, { at: 30, value: 3 }]);
    expect(clipOf(set.doc)).toMatchObject({ duration: 30, speed: 1 }); // its length and its own speed stay
    expect(sourceRange(clipOf(set.doc))).toEqual({ from: 0, to: 60 });
    expect(set.inverse).toEqual([{ op: "update_clip", clipId: "c1", patch: { keyframes: { speed: [] } }, expect: { keyframes: { speed: [{ at: 0, value: 1 }, { at: 30, value: 3 }] } } }]);
    const undone = applyOps(set.doc, roundTrip(set.inverse));
    expect(clipOf(undone.doc).keyframes!.speed).toEqual([]);
    expect(sourceRange(clipOf(undone.doc))).toEqual({ from: 0, to: 30 });
    const redone = applyOps(undone.doc, roundTrip(undone.inverse));
    expect(clipOf(redone.doc).keyframes!.speed).toEqual([{ at: 0, value: 1 }, { at: 30, value: 3 }]);
    expect(clipOf(run(set.doc, [RAMP_OFF]).doc).keyframes!.speed).toEqual([]);
  });
  it("go with a trim that keeps the footage, with other fields, with an expect, and on a new clip", () => {
    const kept = run(sampleDoc(), RAMP_DOWN_KEEPING_ITS_FOOTAGE);
    expect(clipOf(kept.doc, "c2")).toMatchObject({ start: 30, duration: 40, in: 0, speed: 1 });
    expect(sourceRange(clipOf(kept.doc, "c2"))).toEqual({ from: 0, to: 30 });
    expect(clipOf(applyOps(kept.doc, roundTrip(kept.inverse)).doc, "c2")).toMatchObject({ duration: 30, keyframes: { speed: [] } });
    const slow = clipOf(run(sampleDoc(), [SLOW_MOMENT]).doc);
    expect(slow.frameBlend).toBe(true);
    expect(speedAt(slow, 15)).toBe(0.25);
    expect(slow.keyframes!.speed![3].curve).toEqual([0.4, 0, 0.2, 1]);
    expect(clipOf(run(sampleDoc(), [RAMP_IF_STILL_PLAIN]).doc).keyframes!.speed).toHaveLength(2);
    expect(() => run(run(sampleDoc(), [RAMP_UP]).doc, [RAMP_IF_STILL_PLAIN])).toThrow(/changed/i);
    expect(() => run(run(sampleDoc(), [{ op: "update_clip", clipId: "c1", patch: { speed: 2 } }]).doc, [RAMP_IF_STILL_PLAIN])).toThrow(/changed/i);
    const added = clipOf(run(sampleDoc(), [ADD_RAMPED]).doc, "r1");
    expect(sourceRange(added)).toEqual({ from: 0, to: 120 });
  });
  it("take speeds from a tenth of as recorded to sixteen times, and no others", () => {
    expect(clipOf(run(sampleDoc(), keys("c1", [{ at: 0, value: 0.1 }, { at: 9, value: 16 }])).doc).keyframes!.speed).toHaveLength(2);
    for (const value of [0, 0.09, -1, 16.5, 100]) {
      expect(() => run(sampleDoc(), keys("c1", [{ at: 0, value }])), String(value)).toThrow(/speed keyframes must be between 0.1 and 16/);
    }
    expect(() => run(sampleDoc(), keys("c1", [{ at: 5, value: 1 }, { at: 5, value: 2 }]))).toThrow(/time order/);
    expect(() => run(sampleDoc(), keys("c1", Array.from({ length: LIMITS.keyframesPerProperty + 1 }, (_, at) => ({ at, value: 1 }))))).toThrow(/invalid/);
  });
  it("take a hand-shaped curve that stays between its two keyframes, and refuse one that overshoots", () => {
    const fine = keys("c1", [{ at: 0, value: 1, curve: [0.4, 0, 0.2, 1] }, { at: 30, value: 3 }]);
    expect(clipOf(run(sampleDoc(), fine).doc).keyframes!.speed![0].curve).toEqual([0.4, 0, 0.2, 1]);
    for (const curve of [[0.4, -0.2, 0.2, 1], [0.4, 0, 0.2, 1.3]]) {
      expect(() => run(sampleDoc(), keys("c1", [{ at: 0, value: 1, curve }, { at: 30, value: 3 }]))).toThrow(/curve must stay between its two keyframes/);
    }
    // The same curve is still fine on any other property.
    expect(() => run(sampleDoc(), [{ op: "update_clip", clipId: "c1", patch: { keyframes: { opacity: [{ at: 0, value: 0, curve: [0.4, -0.2, 0.2, 1.3] }, { at: 30, value: 1 }] } } }])).not.toThrow();
  });
  it("are taken only by a video or an audio clip that plays forward", () => {
    const d = sampleDoc();
    d.tracks[0].clips.push(video("i1", 60, 30, { type: "image" }), video("back", 90, 30, { in: 29, speed: -1 }), video("held", 120, 30, { speed: 0 }));
    d.tracks[3].clips = [video("m1", 0, 30, { type: "audio" })];
    expect(clipOf(run(d, keys("m1", UP)).doc, "m1").keyframes!.speed).toEqual(UP);
    expect(() => run(d, keys("i1", UP))).toThrow(/only a video or audio clip takes speed keyframes/);
    expect(() => run(d, keys("x1", UP))).toThrow(/only a video or audio clip takes speed keyframes/);
    expect(() => run(d, keys("back", UP))).toThrow(/only a clip that plays forward takes speed keyframes/);
    expect(() => run(d, keys("held", UP))).toThrow(/only a clip that plays forward takes speed keyframes/);
    // A clip with a ramp cannot be turned round or held without taking the ramp off in the same change.
    const keyed = run(d, keys("c1", UP)).doc;
    expect(() => run(keyed, [{ op: "update_clip", clipId: "c1", patch: { speed: -1, in: 29 } }])).toThrow(/only a clip that plays forward takes speed keyframes/);
    expect(() => run(keyed, [{ op: "update_clip", clipId: "c1", patch: { speed: 0 } }])).toThrow(/plays forward/);
    expect(clipOf(run(keyed, keys("c1", [], { speed: -1, in: 29 })).doc)).toMatchObject({ speed: -1, keyframes: { speed: [] } });
    // An audio clip still takes no keyframes of a picture.
    expect(() => run(d, [{ op: "update_clip", clipId: "m1", patch: { keyframes: { opacity: [{ at: 0, value: 1 }] } } }])).toThrow(/an audio clip takes only volume and speed keyframes/);
  });
  it("are read as the clip's speed at a frame, and removing the last one leaves that speed on the clip", () => {
    const clip = clipOf(run(sampleDoc(), [RAMP_UP]).doc);
    expect(propValue(clip, "speed", 15)).toBe(2);
    expect(speedValueAt(clip, 15)).toBe(speedAt(clip, 15));
    expect(propValue(clipOf(sampleDoc()), "speed", 15)).toBe(1);
    expect(propValue(findClip(sampleDoc(), "x1")!.clip, "speed", 15)).toBe(1); // a text has no speed
    expect(basePatch(clip, "speed", 2)).toEqual({ speed: 2 });
  });
  it("print in the project's read-out in a form that can be sent back", () => {
    const d = run(sampleDoc(), [SLOW_MOMENT]).doc;
    const line = describeDoc(d, { detail: true }).split("\n").find((l) => l.trimStart().startsWith("c1"))!;
    expect(line).toContain(" speed=1 ");
    expect(line).toContain(" frameBlend=true");
    expect(line).toContain(" kf.speed=0:1,6:1~ease_in_out,10:0.25,20:0.25~curve(0.4 0 0.2 1),26:1");
    const short = describeDoc(d).split("\n").find((l) => l.trimStart().startsWith("c1"))!;
    expect(short).toContain("kf=speed");
  });
  it("are marked on the timeline's clip like any other keyframes", () => {
    const d = run(sampleDoc(), [SLOW_MOMENT]).doc;
    expect(clipMarks(d.tracks[0], clipOf(d)).keyframes).toEqual([0, 6, 10, 20, 26]);
  });
});

describe("trims and splits of a clip whose speed is keyed", () => {
  // c1 on frames 0 to 60 from frame 10 of its file, ramping from as recorded to three times: frames 10 to 130.
  const start = () => {
    const d = sampleDoc();
    d.tracks[0].clips = [ramped(UP, { in: 10, start: 100 }) as never];
    return d;
  };
  it("a start trim keeps the clip's last frame of footage and its keyframes on their footage", () => {
    const { doc, inverse } = run(start(), [{ op: "trim_clip", clipId: "c1", edge: "start", to: 130 }]);
    const clip = clipOf(doc);
    // 30 frames in, the ramp had played 45 frames of footage.
    expect(clip).toMatchObject({ start: 130, duration: 30, in: 55, keyframes: { speed: [{ at: -30, value: 1 }, { at: 30, value: 3 }] } });
    expect(sourceRange(clip)).toEqual({ from: 55, to: 130 });
    // Every frame it still has shows the frame of the file it showed before.
    for (let frame = 130; frame < 160; frame++) expect(sourceSeconds(clip, frame, 30)).toBeCloseTo(sourceSeconds(clipOf(start()), frame, 30), 9);
    expect(applyOps(doc, roundTrip(inverse)).doc).toEqual(start());
  });
  it("a start trim outward plays on back along the curve, as far as the file's first frame", () => {
    // Before its first keyframe the curve holds as recorded: 10 frames of file before its in point, 10 frames back.
    const { doc } = run(start(), [{ op: "trim_clip", clipId: "c1", edge: "start", to: 90 }]);
    expect(clipOf(doc)).toMatchObject({ start: 90, duration: 70, in: 0, keyframes: { speed: [{ at: 10, value: 1 }, { at: 70, value: 3 }] } });
    expect(() => run(start(), [{ op: "trim_clip", clipId: "c1", edge: "start", to: 89 }])).toThrow(/cannot start before the start of its source/);
  });
  it("an end trim plays on along the curve and changes nothing else", () => {
    const { doc } = run(start(), [{ op: "trim_clip", clipId: "c1", edge: "end", to: 170 }]);
    expect(clipOf(doc)).toMatchObject({ start: 100, duration: 70, in: 10, keyframes: { speed: UP } });
    expect(sourceRange(clipOf(doc))).toEqual({ from: 10, to: 160 }); // ten more frames at three times the speed
  });
  it("a split leaves two clips that together play what the one did, each frame the same picture", () => {
    const { doc, inverse } = run(start(), [{ op: "split_clip", clipId: "c1", at: 130, newClipId: "c9" }]);
    const left = clipOf(doc);
    const right = clipOf(doc, "c9");
    expect(left).toMatchObject({ start: 100, duration: 30, in: 10, keyframes: { speed: UP } });
    expect(right).toMatchObject({ start: 130, duration: 30, in: 55, keyframes: { speed: [{ at: -30, value: 1 }, { at: 30, value: 3 }] } });
    expect(sourceRange(left)).toEqual({ from: 10, to: 55 });
    expect(sourceRange(right)).toEqual({ from: 55, to: 130 });
    const whole = clipOf(start());
    for (let frame = 100; frame < 160; frame++) expect(sourceSeconds(frame < 130 ? left : right, frame, 30)).toBeCloseTo(sourceSeconds(whole, frame, 30), 9);
    expect(applyOps(doc, roundTrip(inverse)).doc).toEqual(start());
  });
  it("inside a nest, cut at the nest's edge, starts on the footage its curve had reached and carries on along it", () => {
    const inner = ramped(UP, { id: "in", start: 0, in: 10 });
    const nest = { id: "n", type: "nest", start: 100, duration: 30, in: 30, volume: 1, tracks: [{ id: "v", kind: "video", name: "V", clips: [inner] }] } as unknown as NestClip;
    const [placed] = placedTracks(nest)[0].clips;
    expect(placed).toMatchObject({ start: 100, duration: 30, in: 55, keyframes: { speed: [{ at: -30, value: 1 }, { at: 30, value: 3 }] } });
    expect(sourceRange(placed as MediaClip)).toEqual({ from: 55, to: 130 });
  });
});

describe("the server's check of a keyed clip against its file", () => {
  const fact = (durationMs: number): Map<string, AssetFact> => new Map([["a", { id: "a", kind: "video", ready: true, removed: false, durationMs } as AssetFact]]);
  const check = (d: TimelineDoc, inputs: OpInput[], durationMs: number) => {
    const ops = prepareOps(inputs);
    const after = applyOps(d, ops).doc;
    return { ids: assetIdsToCheck(after, ops), problem: findMediaProblem(after, ops, fact(durationMs)) };
  };
  it("is made when the speed keyframes change, and refuses a curve that plays past the end", () => {
    // c1 lasts 30 frames; the ramp to three times plays 60 frames: two seconds of file.
    expect(check(sampleDoc(), [RAMP_UP], 2000)).toEqual({ ids: ["a"], problem: null });
    expect(check(sampleDoc(), [RAMP_UP], 1900)).toMatchObject({ ids: ["a"], problem: { code: "past_end", clipId: "c1", opIndex: 0, frames: 57 } });
    // Shorter first, then the ramp: the batch is judged by where it ends up.
    expect(check(sampleDoc(), [{ op: "trim_clip", clipId: "c1", edge: "end", to: 20 }, RAMP_UP], 1900).problem).toBeNull();
    // Taking a ramp off is checked too: the clip's own speed is back.
    const fast = run(sampleDoc(), keys("c1", [{ at: 0, value: 0.5 }], { speed: 3 })).doc;
    expect(check(fast, [RAMP_OFF], 2000).problem).toMatchObject({ code: "past_end", clipId: "c1" });
  });
  it("is not made for keyframes that leave the clock alone", () => {
    const fade: Keyframe[] = [{ at: 0, value: 0 }, { at: 10, value: 1 }];
    expect(check(sampleDoc(), [{ op: "update_clip", clipId: "c1", patch: { keyframes: { opacity: fade, volume: fade } } }], 100)).toEqual({ ids: [], problem: null });
  });
  it("covers a trim of a keyed clip", () => {
    const keyed = run(sampleDoc(), [{ op: "remove_clip", clipId: "c2" }, RAMP_UP]).doc;
    expect(check(keyed, [{ op: "trim_clip", clipId: "c1", edge: "end", to: 40 }], 3000).problem).toBeNull(); // 60 + 10 × 3
    expect(check(keyed, [{ op: "trim_clip", clipId: "c1", edge: "end", to: 41 }], 3000).problem).toMatchObject({ code: "past_end" });
  });
});

describe("a template made from a project with a ramp", () => {
  it("leaves the ramp behind with the clip's speed: the slot keeps the clip's other keyframes only", () => {
    const d = sampleDoc();
    d.tracks[0].clips = [ramped(UP, { duration: 30, slot: { name: "hero" }, keyframes: { opacity: [{ at: 0, value: 0 }, { at: 10, value: 1 }] } }) as never];
    const [slot] = toTemplateDoc(d).tracks[0].clips;
    expect(slot).toMatchObject({ type: "placeholder", duration: 30 });
    expect(slot.keyframes).toEqual({ opacity: [{ at: 0, value: 0 }, { at: 10, value: 1 }] });
    expect("speed" in slot.keyframes!).toBe(false);
  });
});
