import { describe, expect, it } from "vitest";
import { FIELD_LABEL, clipFieldOps, clipFieldValue, fieldContext } from "@/lib/editor/inspector-fields";
import { sectionChanges } from "@/lib/editor/inspector-folds";
import { findClip } from "@/lib/editor/store";
import { DEFAULT_TRANSFORM, applyOps, blendsFrames, describe as describeDoc, prepareOps, type MediaClip, type Op, type OpInput, type TimelineDoc } from "@/lib/timeline";
import { sampleDoc, video } from "../editor/fixtures";

const run = (d: TimelineDoc, ops: OpInput[]) => applyOps(d, prepareOps(ops));
const c1 = (d: TimelineDoc) => findClip(d, "c1")!.clip as MediaClip;
const patch = (clipId: string, frameBlend: unknown): OpInput[] => [{ op: "update_clip", clipId, patch: { frameBlend } as never }];
// Undo data is stored and sent as JSON, so it must still work after the trip.
const roundTrip = (inverse: Op[]): Op[] => JSON.parse(JSON.stringify(inverse));

// The ops a person or an agent sends, each applied below. The sample project's v1 holds c1 on frames 0 to 30 and c2
// on 30 to 60, both of asset "a" from its first frame.
const SMOOTH_ON: OpInput = { op: "update_clip", clipId: "c1", patch: { frameBlend: true } };
const SMOOTH_OFF: OpInput = { op: "update_clip", clipId: "c1", patch: { frameBlend: false } };
// A speed never changes a clip's length: at a quarter of the speed c1 still lasts 30 frames and shows 7.5 of its file's.
const SLOW_AND_SMOOTH: OpInput = { op: "update_clip", clipId: "c1", patch: { speed: 0.25, frameBlend: true } };
// The same footage at half speed: the speed first, then the clip made twice as long.
const SLOW_TO_HALF_KEEPING_ITS_FOOTAGE: OpInput[] = [
  { op: "update_clip", clipId: "c2", patch: { speed: 0.5, frameBlend: true } },
  { op: "trim_clip", clipId: "c2", edge: "end", to: 90 },
];
const SMOOTH_IF_STILL_OFF: OpInput = { op: "update_clip", clipId: "c1", patch: { frameBlend: true }, expect: { frameBlend: false, speed: 0.5 } };
const ADD_SLOWED_AND_SMOOTHED: OpInput = {
  op: "add_clip",
  trackId: "v1",
  clip: { id: "s1", type: "video", assetId: "a", start: 60, duration: 60, in: 0, speed: 0.5, volume: 1, frameBlend: true, transform: { ...DEFAULT_TRANSFORM } },
};

describe("a clip's smooth slow motion in the ops", () => {
  it("is a switch on a video: set, undone back to off through JSON, and set again by the redo", () => {
    const before = sampleDoc();
    expect("frameBlend" in c1(before)).toBe(false);
    const set = run(before, [SMOOTH_ON]);
    expect(c1(set.doc).frameBlend).toBe(true);
    expect(set.inverse).toEqual([{ op: "update_clip", clipId: "c1", patch: { frameBlend: false }, expect: { frameBlend: true } }]);
    const undone = applyOps(set.doc, roundTrip(set.inverse));
    expect(c1(undone.doc).frameBlend).toBe(false); // off, the same as the field being absent
    const redone = applyOps(undone.doc, roundTrip(undone.inverse));
    expect(c1(redone.doc).frameBlend).toBe(true);
    expect(c1(run(set.doc, [SMOOTH_OFF]).doc).frameBlend).toBe(false);
  });

  it("goes with a speed in one change, with a trim after it to keep the footage, and on a new clip", () => {
    expect(c1(run(sampleDoc(), [SLOW_AND_SMOOTH]).doc)).toMatchObject({ speed: 0.25, frameBlend: true, duration: 30 });
    const kept = run(sampleDoc(), SLOW_TO_HALF_KEEPING_ITS_FOOTAGE);
    expect(findClip(kept.doc, "c2")!.clip).toMatchObject({ start: 30, duration: 60, in: 0, speed: 0.5, frameBlend: true });
    // One undo of the pair goes back to the clip as it was, the switch off.
    expect(findClip(applyOps(kept.doc, roundTrip(kept.inverse)).doc, "c2")!.clip).toMatchObject({ duration: 30, speed: 1, frameBlend: false });
    const added = run(sampleDoc(), [ADD_SLOWED_AND_SMOOTHED]).doc;
    expect(findClip(added, "s1")!.clip).toMatchObject({ speed: 0.5, frameBlend: true });
    expect(blendsFrames(findClip(added, "s1")!.clip as MediaClip)).toBe(true);
  });

  it("takes only on or off", () => {
    for (const value of [1, "on", null, { on: true }]) expect(() => run(sampleDoc(), patch("c1", value))).toThrow(/frameBlend/);
  });

  it("is refused on anything but a video", () => {
    expect(() => run(sampleDoc(), patch("x1", true))).toThrow('"frameBlend" is not allowed on a text clip');
    const sound = sampleDoc();
    sound.tracks[3].clips = [video("m1", 0, 30, { type: "audio" })];
    expect(() => run(sound, patch("m1", true))).toThrow('"frameBlend" is not allowed on an audio clip');
    const still = sampleDoc();
    (still.tracks[0].clips[0] as MediaClip).type = "image";
    expect(() => run(still, patch("c1", true))).toThrow('"frameBlend" is not allowed on an image clip');
    // A new clip is held to the same rule.
    const added: OpInput = { op: "add_clip", trackId: "v1", clip: video("i1", 60, 30, { type: "image", frameBlend: true }) };
    expect(() => run(sampleDoc(), [added])).toThrow('"frameBlend" is not allowed on an image clip');
    expect(c1(run(sampleDoc(), [{ op: "add_clip", trackId: "v1", clip: video("c9", 60, 30, { frameBlend: true }) }]).doc)).toBeDefined();
  });

  it("is compared by an expect like any other field, a missing one counting as off", () => {
    const half = sampleDoc();
    (half.tracks[0].clips[0] as MediaClip).speed = 0.5;
    expect(c1(run(half, [SMOOTH_IF_STILL_OFF]).doc).frameBlend).toBe(true);
    const already = run(half, [SMOOTH_ON]).doc;
    expect(() => run(already, [SMOOTH_IF_STILL_OFF])).toThrow();
    expect(() => run(sampleDoc(), [{ op: "update_clip", clipId: "c1", patch: { volume: 0.5 }, expect: { frameBlend: true } }])).toThrow();
  });

  it("goes with both halves of a split clip", () => {
    const set = run(sampleDoc(), [SMOOTH_ON]).doc;
    const cut = run(set, [{ op: "split_clip", clipId: "c1", at: 12, newClipId: "c9" }]).doc;
    expect(c1(cut).frameBlend).toBe(true);
    expect((findClip(cut, "c9")!.clip as MediaClip).frameBlend).toBe(true);
  });

  it("is listed for agents as the patch that sets it, and only while it is on", () => {
    const on = run(sampleDoc(), [SMOOTH_ON]).doc;
    expect(describeDoc(on, { detail: true })).toContain(" frameBlend=true");
    expect(describeDoc(on)).toContain(" frameBlend=true");
    expect(describeDoc(sampleDoc(), { detail: true })).not.toContain("frameBlend");
    expect(describeDoc(run(on, [SMOOTH_OFF]).doc, { detail: true })).not.toContain("frameBlend");
  });
});

describe("whether a clip's frames are blended", () => {
  const clip = (extra: Record<string, unknown>) => video("c", 0, 30, extra) as MediaClip;
  it("only a video with the switch on that plays forward, slower than recorded", () => {
    expect(blendsFrames(clip({ frameBlend: true, speed: 0.5 }))).toBe(true);
    expect(blendsFrames(clip({ frameBlend: true, speed: 0.99 }))).toBe(true);
    expect(blendsFrames(clip({ frameBlend: true, speed: 1 }))).toBe(false); // as recorded: every frame is its own
    expect(blendsFrames(clip({ frameBlend: true, speed: 2 }))).toBe(false);
    expect(blendsFrames(clip({ frameBlend: true, speed: 0 }))).toBe(false); // a held frame has no neighbour to mix with
    expect(blendsFrames(clip({ frameBlend: true, speed: -0.5 }))).toBe(false); // backward
    expect(blendsFrames(clip({ frameBlend: false, speed: 0.5 }))).toBe(false);
    expect(blendsFrames(clip({ speed: 0.5 }))).toBe(false);
    expect(blendsFrames(clip({ type: "image", frameBlend: true, speed: 0.5 }))).toBe(false);
  });
});

describe("smooth slow motion as an inspector field", () => {
  const slowed = (extra: Record<string, unknown> = {}) => {
    const d = sampleDoc();
    d.tracks[0].clips[0] = video("c1", 0, 30, { speed: 0.5, ...extra });
    return d;
  };
  const field = (d: TimelineDoc, raw: string, id = "c1") => clipFieldOps(findClip(d, id)!.clip, "frameBlend", raw, fieldContext(d, findClip(d, id)!.clip));
  const shown = (d: TimelineDoc, id = "c1") => clipFieldValue(findClip(d, id)!.clip, "frameBlend", fieldContext(d, findClip(d, id)!.clip));

  it("reads on or off on a video, and nothing on any other clip", () => {
    expect(shown(slowed())).toBe("off");
    expect(shown(slowed({ frameBlend: true }))).toBe("on");
    expect(shown(slowed({ frameBlend: false }))).toBe("off");
    expect(shown(sampleDoc(), "x1")).toBe("");
    expect(shown(slowed({ type: "image" }))).toBe("");
  });

  it("is switched by one update, changes nothing when it is already so, and refuses anything else", () => {
    expect(field(slowed(), "on")).toEqual([{ op: "update_clip", clipId: "c1", patch: { frameBlend: true } }]);
    expect(field(slowed({ frameBlend: true }), "off")).toEqual([{ op: "update_clip", clipId: "c1", patch: { frameBlend: false } }]);
    expect(field(slowed(), "off")).toEqual([]);
    expect(field(slowed({ frameBlend: true }), "on")).toEqual([]);
    expect(field(slowed(), "yes")).toBeNull();
    expect(field(sampleDoc(), "on", "x1")).toBeNull();
    expect(field(slowed({ type: "image" }), "on")).toBeNull();
    const on = run(slowed(), field(slowed(), "on")!).doc;
    expect(c1(on).frameBlend).toBe(true);
    expect(FIELD_LABEL.frameBlend).toBe("smooth slow motion");
  });

  it("is named on a folded Speed section while it is at work, beside the speed itself", () => {
    expect(sectionChanges(c1(slowed({ frameBlend: true })), "speed")).toEqual(["Speed", "Smooth slow motion"]);
    expect(sectionChanges(c1(slowed()), "speed")).toEqual(["Speed"]);
    // On, but waiting at full speed: nothing in the picture is changed.
    expect(sectionChanges(c1(slowed({ speed: 1, frameBlend: true })), "speed")).toEqual([]);
  });
});
