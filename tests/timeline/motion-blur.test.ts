import { describe as group, expect, it } from "vitest";
import { DEFAULT_TRANSFORM, OpInput, TimelineDoc, applyOps, describe, prepareOps, type Op } from "@/lib/timeline";
import type { Clip, NestClip } from "@/lib/timeline/types";
import { docWithCaptions } from "../helpers/docs";

const media = (id: string, type: "video" | "image" | "audio", start: number, extra: Record<string, unknown> = {}) =>
  ({ id, type, assetId: "a", start, duration: 30, in: 0, speed: 1, volume: 1, transform: { ...DEFAULT_TRANSFORM }, ...extra }) as Clip;
const text = (id: string, extra: Record<string, unknown> = {}) =>
  ({ id, type: "text", start: 0, duration: 30, transform: { ...DEFAULT_TRANSFORM }, text: "hi", style: { fontFamily: "Inter", fontSize: 64, fontWeight: 700, color: "#fff", align: "center" }, ...extra }) as Clip;
const shape = (id: string) =>
  ({ id, type: "shape", shape: "rect", width: 200, height: 100, stroke: "#ffffff", strokeWidth: 4, dash: "solid", start: 0, duration: 30, transform: { ...DEFAULT_TRANSFORM } }) as Clip;
const nest = (id: string, start: number): NestClip => ({
  id, type: "nest", start, duration: 30, in: 0, volume: 1, transform: { ...DEFAULT_TRANSFORM },
  tracks: [{ id: "n1", kind: "video", name: "Video 1", muted: false, hidden: false, locked: false, clips: [media("inner", "video", 0)] as never }],
});

// A project with one of every kind of clip: video c1, image i1 and nest n1 on v1, text x1, shape s1, audio a1, an
// adjustment layer j1, a caption clip k1 and an empty slot p1.
function doc0(): TimelineDoc {
  const d = docWithCaptions("short_9x16");
  d.tracks.push({ id: "sh", kind: "shape", name: "Shapes", muted: false, hidden: false, locked: false, clips: [] });
  d.tracks.push({ id: "o1", kind: "overlay", name: "Overlay 1", muted: false, hidden: false, locked: false, clips: [] });
  return applyOps(d, [
    { op: "add_clip", trackId: "v1", clip: media("c1", "video", 0) },
    { op: "add_clip", trackId: "v1", clip: media("i1", "image", 30) },
    { op: "add_clip", trackId: "v1", clip: nest("n1", 60) },
    { op: "add_clip", trackId: "t1", clip: text("x1") },
    { op: "add_clip", trackId: "sh", clip: shape("s1") },
    { op: "add_clip", trackId: "a1", clip: media("a1c", "audio", 0) },
    { op: "add_clip", trackId: "cap", clip: { id: "k1", type: "caption", assetId: "a", start: 0, duration: 30, transform: { ...DEFAULT_TRANSFORM } } as Clip },
    { op: "add_clip", trackId: "o1", clip: { id: "j1", type: "adjustment", start: 0, duration: 30, transform: { ...DEFAULT_TRANSFORM } } as Clip },
    { op: "add_clip", trackId: "o1", clip: { id: "p1", type: "placeholder", accepts: "visual", slot: { name: "hero" }, start: 30, duration: 30, transform: { ...DEFAULT_TRANSFORM } } as Clip },
  ]).doc;
}
const run = (d: TimelineDoc, ops: unknown[]) => applyOps(d, prepareOps(ops as OpInput[]));
const patch = (clipId: string, patch: Record<string, unknown>, expect?: Record<string, unknown>) => ({ op: "update_clip", clipId, patch, ...(expect ? { expect } : {}) });
// Inverse ops are stored and sent as JSON, so an undo must still work after the trip.
const roundTrip = (inverse: Op[]): Op[] => JSON.parse(JSON.stringify(inverse));
function find(d: TimelineDoc, id: string): Clip & { motionBlur?: number } {
  for (const t of d.tracks) for (const c of t.clips) if (c.id === id) return c;
  throw new Error(`no clip ${id}`);
}
function refused(fn: () => unknown, message: RegExp) {
  expect(fn).toThrow(expect.objectContaining({ name: "OpError", code: "INVALID", message: expect.stringMatching(message) }));
}
const line = (d: TimelineDoc, id: string) => describe(d, { detail: true }).split("\n").find((l) => l.trimStart().startsWith(`${id} `))!;

// The examples the notes for this work give: each is applied here, as written.
export const EXAMPLE_MOTION_BLUR = { op: "update_clip", clipId: "x1", patch: { motionBlur: 0.5, keyframes: { x: [{ at: 0, value: -0.3, ease: "ease_out" }, { at: 12, value: 0.5 }] } } };
export const EXAMPLE_MOTION_BLUR_OFF = { op: "update_clip", clipId: "x1", patch: { motionBlur: 0 } };

group("motion blur on a clip", () => {
  it("is one number set through update_clip, undone to none through JSON, and set again by the redo", () => {
    const d = doc0();
    expect(find(d, "c1")).not.toHaveProperty("motionBlur");
    const first = run(d, [patch("c1", { motionBlur: 0.5 })]);
    expect(find(first.doc, "c1").motionBlur).toBe(0.5);
    const undo = roundTrip(first.inverse);
    // A clip that never had one goes back to 0, which is none.
    expect(undo).toEqual([{ op: "update_clip", clipId: "c1", patch: { motionBlur: 0 }, expect: { motionBlur: 0.5 } }]);
    const undone = run(first.doc, undo);
    expect(find(undone.doc, "c1").motionBlur).toBe(0);
    const redone = run(undone.doc, roundTrip(undone.inverse));
    expect(find(redone.doc, "c1").motionBlur).toBe(0.5);
  });

  it("the examples in the notes are taken as written", () => {
    for (const example of [EXAMPLE_MOTION_BLUR, EXAMPLE_MOTION_BLUR_OFF]) expect(OpInput.safeParse(example).success).toBe(true);
    const on = run(doc0(), [EXAMPLE_MOTION_BLUR]).doc;
    expect(find(on, "x1")).toMatchObject(EXAMPLE_MOTION_BLUR.patch);
    expect(find(run(on, [EXAMPLE_MOTION_BLUR_OFF]).doc, "x1").motionBlur).toBe(0);
  });

  it("stays between 0 and 1, and is a number", () => {
    for (const value of [0, 0.01, 0.5, 1]) expect(find(run(doc0(), [patch("c1", { motionBlur: value })]).doc, "c1").motionBlur).toBe(value);
    for (const value of [-0.01, 1.01, 180, "0.5", true, null]) refused(() => run(doc0(), [patch("c1", { motionBlur: value })]), /patch is invalid/);
  });

  it("goes on whatever is placed on the frame: a video, an image, text, a shape and a nest", () => {
    const d = doc0();
    for (const id of ["c1", "i1", "x1", "s1", "n1"]) expect(find(run(d, [patch(id, { motionBlur: 0.25 })]).doc, id).motionBlur, id).toBe(0.25);
  });

  it("is refused on a clip with nothing to move: sound, an adjustment layer, a caption clip and an empty slot", () => {
    const d = doc0();
    refused(() => run(d, [patch("a1c", { motionBlur: 0.5 })]), /"motionBlur" is not allowed on an audio clip/);
    refused(() => run(d, [patch("j1", { motionBlur: 0.5 })]), /"motionBlur" is not allowed on an adjustment clip/);
    refused(() => run(d, [patch("k1", { motionBlur: 0.5 })]), /"motionBlur" is not allowed on a caption clip/);
    refused(() => run(d, [patch("p1", { motionBlur: 0.5 })]), /"motionBlur" is not allowed on a visual placeholder clip/);
    // The same when the clip is added with one.
    refused(() => run(d, [{ op: "add_clip", trackId: "a1", clip: media("a2", "audio", 60, { motionBlur: 0.5 }) }]), /"motionBlur" is not allowed on an audio clip/);
    expect(find(run(d, [{ op: "add_clip", trackId: "v1", clip: media("c9", "video", 120, { motionBlur: 0.5 }) }]).doc, "c9").motionBlur).toBe(0.5);
  });

  it("an expect guard holds the change back when the clip's motion blur is no longer what was seen", () => {
    const d = run(doc0(), [patch("c1", { motionBlur: 0.5 })]).doc;
    expect(() => run(d, [patch("c1", { motionBlur: 1 }, { motionBlur: 0.25 })])).toThrow(expect.objectContaining({ code: "STALE" }));
    expect(find(run(d, [patch("c1", { motionBlur: 1 }, { motionBlur: 0.5 })]).doc, "c1").motionBlur).toBe(1);
    // A clip that has never had one is expected at 0.
    expect(find(run(doc0(), [patch("s1", { motionBlur: 1 }, { motionBlur: 0 })]).doc, "s1").motionBlur).toBe(1);
    expect(() => run(doc0(), [patch("s1", { motionBlur: 1 }, { motionBlur: 0.5 })])).toThrow(expect.objectContaining({ code: "STALE" }));
  });

  it("both halves of a split keep it, and a nest's own clips may carry one of their own", () => {
    const d = run(doc0(), [patch("c1", { motionBlur: 0.5 })]).doc;
    const split = run(d, [{ op: "split_clip", clipId: "c1", at: 10, newClipId: "c2" }]).doc;
    expect([find(split, "c1").motionBlur, find(split, "c2").motionBlur]).toEqual([0.5, 0.5]);
    const inside = nest("n2", 120);
    (inside.tracks[0].clips[0] as { motionBlur?: number }).motionBlur = 0.75;
    const held = find(run(doc0(), [{ op: "add_clip", trackId: "v1", clip: inside }]).doc, "n2") as NestClip;
    expect((held.tracks[0].clips[0] as { motionBlur?: number }).motionBlur).toBe(0.75);
  });

  it("get_project shows it as update_clip takes it, and says nothing for a clip with none", () => {
    const d = run(doc0(), [patch("c1", { motionBlur: 0.5 }), patch("x1", { motionBlur: 1 }), patch("s1", { motionBlur: 0.25 }), patch("n1", { motionBlur: 0.5 })]).doc;
    expect(line(d, "c1")).toContain(" motionBlur=0.5");
    expect(line(d, "x1")).toContain(" motionBlur=1");
    expect(line(d, "s1")).toContain(" motionBlur=0.25");
    expect(line(d, "n1")).toContain(" motionBlur=0.5");
    expect(line(d, "i1")).not.toContain("motionBlur");
    // Set and then taken off again is none.
    expect(line(run(d, [patch("c1", { motionBlur: 0 })]).doc, "c1")).not.toContain("motionBlur");
    expect(describe(doc0(), { detail: true })).not.toContain("motionBlur");
  });
});
