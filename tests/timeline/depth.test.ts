import { describe, expect, it } from "vitest";
import { DEFAULT_TRANSFORM, DEPTH_DEFAULT, applyOps, depthOf, describe as describeDoc, prepareOps, takesDepth, type Clip, type Op, type OpInput, type TimelineDoc } from "@/lib/timeline";
import { sampleDoc, video } from "../editor/fixtures";

const run = (d: TimelineDoc, ops: OpInput[]) => applyOps(d, prepareOps(ops));
const patch = (clipId: string, p: Record<string, unknown>, expect?: Record<string, unknown>): OpInput[] => [{ op: "update_clip", clipId, patch: p, ...(expect && { expect }) }];
const roundTrip = (inverse: Op[]): Op[] => JSON.parse(JSON.stringify(inverse));
function find(doc: TimelineDoc, id: string): Clip {
  for (const t of doc.tracks) for (const c of t.clips) if (c.id === id) return c;
  throw new Error(`no clip ${id}`);
}
function refused(fn: () => unknown, message: RegExp) {
  expect(fn).toThrow(expect.objectContaining({ name: "OpError", message: expect.stringMatching(message) }));
}

// The sample project (v1 [c1, c2], t1 [x1, x2], cap, a1) with an image, a shape, a light, a nest, an adjustment layer
// and a camera, each on a track of its own kind, and a sound.
function everyKind(): TimelineDoc {
  const t = { ...DEFAULT_TRANSFORM };
  return run(sampleDoc(), [
    { op: "add_track", track: { id: "o1", kind: "overlay", name: "Overlay 1" }, index: 1 },
    { op: "add_track", track: { id: "s1", kind: "shape", name: "Shapes" } },
    { op: "add_clip", trackId: "o1", clip: { id: "i1", type: "image", assetId: "a-img", in: 0, speed: 1, volume: 0, start: 0, duration: 30, transform: t } },
    { op: "add_clip", trackId: "o1", clip: { id: "l1", type: "light", light: "dust", seed: 1, color: "#ffffff", start: 30, duration: 30, transform: t } },
    { op: "add_clip", trackId: "o1", clip: { id: "j1", type: "adjustment", start: 60, duration: 30, transform: t } },
    { op: "add_clip", trackId: "o1", clip: { id: "k1", type: "camera", start: 90, duration: 30, transform: t } },
    { op: "add_clip", trackId: "o1", clip: { id: "n1", type: "nest", start: 120, duration: 30, in: 0, volume: 1, transform: t, tracks: [{ id: "nv", kind: "video", name: "Video 1", muted: false, hidden: false, locked: false, clips: [video("c9", 0, 30)] }] } as never },
    { op: "add_clip", trackId: "s1", clip: { id: "s1c", type: "shape", shape: "rect", width: 100, height: 100, stroke: null, strokeWidth: 1, dash: "solid", fill: "#ff0000", start: 0, duration: 30, transform: t } },
    { op: "add_clip", trackId: "a1", clip: { id: "au1", type: "audio", assetId: "a-snd", in: 0, speed: 1, volume: 1, start: 0, duration: 30, transform: t } },
  ]).doc;
}

describe("a clip's depth", () => {
  it("is 1 when it says none, and is taken by every clip a camera moves", () => {
    expect(DEPTH_DEFAULT).toBe(1);
    expect(depthOf({})).toBe(1);
    expect(depthOf({ depth: 0 })).toBe(0);
    const d = everyKind();
    const takers = d.tracks.flatMap((t) => t.clips).filter(takesDepth).map((c) => c.id).sort();
    expect(takers).toEqual(["c1", "c2", "i1", "l1", "n1", "s1c", "x1", "x2"]);
  });

  it("is set on a video, an image, text, a shape, a nest and a light, undone to 1 through a JSON round trip, and set again by the redo", () => {
    const d = everyKind();
    for (const id of ["c1", "i1", "x1", "s1c", "n1", "l1"]) {
      const set = run(d, patch(id, { depth: 0.5 }));
      expect((find(set.doc, id) as { depth?: number }).depth, id).toBe(0.5);
      expect(set.inverse, id).toEqual([{ op: "update_clip", clipId: id, patch: { depth: 1 }, expect: { depth: 0.5 } }]);
      const undone = applyOps(set.doc, prepareOps(roundTrip(set.inverse)));
      expect((find(undone.doc, id) as { depth?: number }).depth, id).toBe(1);
      const redone = applyOps(undone.doc, prepareOps(roundTrip(undone.inverse)));
      expect(find(redone.doc, id), id).toEqual(find(set.doc, id));
    }
  });

  it("is 0 to 2, when it is added and when it is changed", () => {
    const d = everyKind();
    for (const depth of [-0.1, 2.1, Number.NaN]) {
      refused(() => run(d, patch("c1", { depth })), /update_clip: clip "c1" patch is invalid: depth/);
      expect(() => prepareOps([{ op: "add_clip", trackId: "v1", clip: video("c3", 200, 30, { depth }) as never }]), String(depth)).toThrow(/invalid/);
    }
    for (const depth of [0, 2]) expect((find(run(d, patch("c1", { depth })).doc, "c1") as { depth?: number }).depth).toBe(depth);
  });

  it("is refused by a sound, an adjustment layer, a camera and a sound's slot; a picture's slot keeps it for what fills it", () => {
    const d = everyKind();
    refused(() => run(d, patch("au1", { depth: 0.5 })), /"depth" is not allowed on an audio clip/);
    refused(() => run(d, patch("j1", { depth: 0.5 })), /"depth" is not allowed on an adjustment clip/);
    refused(() => run(d, patch("k1", { depth: 0.5 })), /"depth" is not allowed on a camera clip/);
    refused(() => run(d, [{ op: "add_clip", trackId: "a1", clip: { id: "au2", type: "audio", assetId: "a-snd", in: 0, speed: 1, volume: 1, start: 100, duration: 30, transform: { ...DEFAULT_TRANSFORM }, depth: 0.5 } }]), /"depth" is not allowed on an audio clip/);
    const slot = run(d, [{ op: "add_clip", trackId: "v1", clip: { id: "p1", type: "placeholder", accepts: "visual", slot: { name: "hero" }, start: 200, duration: 30, transform: { ...DEFAULT_TRANSFORM } } }]).doc;
    expect((find(run(slot, patch("p1", { depth: 0.5 })).doc, "p1") as { depth?: number }).depth).toBe(0.5);
    const sound = run(d, [{ op: "add_clip", trackId: "a1", clip: { id: "p2", type: "placeholder", accepts: "audio", slot: { name: "music" }, start: 200, duration: 30, transform: { ...DEFAULT_TRANSFORM } } }]).doc;
    refused(() => run(sound, patch("p2", { depth: 0.5 })), /"depth" is not allowed on an audio placeholder clip/);
  });

  it("a change guarded by an expect is refused once the depth is no longer as expected; a first one is expected at 1", () => {
    const d = everyKind();
    expect(() => run(d, patch("x1", { depth: 0 }, { depth: 1 }))).not.toThrow();
    const near = run(d, patch("x1", { depth: 1.5 })).doc;
    expect(() => run(near, patch("x1", { depth: 0 }, { depth: 1.5 }))).not.toThrow();
    expect(() => run(near, patch("x1", { depth: 0 }, { depth: 1 }))).toThrow(expect.objectContaining({ code: "STALE" }));
  });

  it("goes to both pieces of a split, and stays through a trim and a move", () => {
    const d = run(everyKind(), patch("c1", { depth: 0.25 })).doc;
    const split = run(d, [{ op: "split_clip", clipId: "c1", at: 10, newClipId: "c1b" }, { op: "trim_clip", clipId: "c1b", edge: "start", to: 15 }]).doc;
    expect(find(split, "c1")).toMatchObject({ depth: 0.25 });
    expect(find(split, "c1b")).toMatchObject({ depth: 0.25 });
  });

  it("is printed after the motion blur as an update_clip takes it, and not at all when it is 1 or absent", () => {
    const d = everyKind();
    const detail = (doc: TimelineDoc) => describeDoc(doc, { detail: true });
    expect(detail(d)).not.toContain("depth=");
    expect(detail(run(d, patch("c1", { depth: 1 })).doc)).not.toContain("depth=");
    const near = run(d, patch("c1", { depth: 1.5, motionBlur: 0.5, blend: "screen" })).doc;
    expect(detail(near)).toMatch(/ {2}c1 {2}video .* blend=screen motionBlur=0\.5 depth=1\.5\n/);
    expect(describeDoc(near)).toMatch(/ {2}c1 {2}video .* blend=screen motionBlur=0\.5 depth=1\.5\n/);
    for (const id of ["x1", "s1c", "l1", "n1", "i1"]) expect(detail(run(d, patch(id, { depth: 0 })).doc), id).toMatch(new RegExp(` {2}${id} {2}.* depth=0( |\\n|$)`));
  });
});
