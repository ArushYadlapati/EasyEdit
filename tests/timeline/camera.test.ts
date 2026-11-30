import { describe, expect, it } from "vitest";
import {
  CAMERA_PROPS,
  CAMERA_SHAKE,
  Clip,
  DEFAULT_TRANSFORM,
  TRACK_ACCEPTS,
  applyOps,
  describe as describeDoc,
  placedTracks,
  prepareOps,
  slotOf,
  toTemplateDoc,
  type CameraClip,
  type NestClip,
  type Op,
  type OpInput,
  type TimelineDoc,
} from "@/lib/timeline";
import { sampleDoc, video } from "../editor/fixtures";

const run = (d: TimelineDoc, ops: OpInput[]) => applyOps(d, prepareOps(ops));
const patch = (clipId: string, p: Record<string, unknown>, expect?: Record<string, unknown>): OpInput[] => [{ op: "update_clip", clipId, patch: p, ...(expect && { expect }) }];
const roundTrip = (inverse: Op[]): Op[] => JSON.parse(JSON.stringify(inverse));
// A camera as an agent writes one: where it looks, its zoom and its roll, and nothing that is optional.
const camera = (id: string, start: number, duration: number, extra: Record<string, unknown> = {}) => ({ id, type: "camera" as const, start, duration, transform: { ...DEFAULT_TRANSFORM }, ...extra });
// The sample project with an overlay track o1 right in front of its video track: v1, o1, t1, cap, a1.
const withOverlay = () => run(sampleDoc(), [{ op: "add_track", track: { id: "o1", kind: "overlay", name: "Overlay 1" }, index: 1 }]).doc;
// And a camera k1 on that track, over the first two seconds.
const filmed = (extra: Record<string, unknown> = {}) => run(withOverlay(), [{ op: "add_clip", trackId: "o1", clip: camera("k1", 0, 60, extra) }]).doc;
function find(doc: TimelineDoc, id: string): CameraClip {
  for (const t of doc.tracks) for (const c of t.clips) if (c.id === id) return c as CameraClip;
  throw new Error(`no clip ${id}`);
}
function refused(fn: () => unknown, message: RegExp) {
  expect(fn).toThrow(expect.objectContaining({ name: "OpError", message: expect.stringMatching(message) }));
}

describe("a camera: the clip", () => {
  it("is a clip with a transform and nothing else it must have", () => {
    expect(Clip.safeParse(camera("k1", 0, 30)).success).toBe(true);
    expect(Clip.safeParse(camera("k1", 0, 30, { shake: { amount: 0.5, speed: 2 } })).success).toBe(true);
    expect(Clip.safeParse(camera("k1", 0, 30, { shake: null })).success).toBe(true);
  });

  it("keys where it looks, its zoom and its roll", () => {
    expect(CAMERA_PROPS).toEqual(["x", "y", "scale", "rotation"]);
    expect(CAMERA_SHAKE).toEqual({ amount: { min: 0, max: 1 }, speed: { min: 0.25, max: 4 } });
  });
});

describe("a camera in the ops", () => {
  it("goes on a video or overlay track and nowhere else, and never over another clip", () => {
    expect(TRACK_ACCEPTS.video).toContain("camera");
    expect(TRACK_ACCEPTS.overlay).toContain("camera");
    const d = withOverlay();
    expect(() => run(d, [{ op: "add_clip", trackId: "o1", clip: camera("k1", 0, 30) }])).not.toThrow();
    expect(() => run(d, [{ op: "add_clip", trackId: "v1", clip: camera("k1", 200, 30) }])).not.toThrow();
    refused(() => run(d, [{ op: "add_clip", trackId: "t1", clip: camera("k1", 200, 30) }]), /camera clip "k1" cannot go on text track/);
    refused(() => run(d, [{ op: "add_clip", trackId: "a1", clip: camera("k1", 200, 30) }]), /cannot go on audio track/);
    refused(() => run(d, [{ op: "add_clip", trackId: "cap", clip: camera("k1", 200, 30) }]), /cannot go on caption track/);
    expect(() => run(d, [{ op: "add_clip", trackId: "v1", clip: camera("k1", 10, 10) }])).toThrow(/overlap/);
    expect(() => run(filmed(), [{ op: "move_clip", clipId: "k1", start: 100, trackId: "t1" }])).toThrow(/cannot go on text track/);
    expect(find(run(d, [{ op: "add_clip", trackId: "o1", clip: camera("k1", 0, 30) }]).doc, "k1")).toEqual(camera("k1", 0, 30));
  });

  it("its move is its transform: where it looks, its zoom and its roll, set, undone and keyed as any clip's are", () => {
    const d = filmed();
    const set = run(d, patch("k1", { transform: { x: 0.6, y: 0.4, scale: 1.5, rotation: -8 } }));
    expect(find(set.doc, "k1").transform).toMatchObject({ x: 0.6, y: 0.4, scale: 1.5, rotation: -8 });
    expect(find(applyOps(set.doc, prepareOps(roundTrip(set.inverse))).doc, "k1")).toEqual(camera("k1", 0, 60));
    // A zoom is never 0, as no clip's scale is.
    refused(() => run(d, patch("k1", { transform: { scale: 0 } })), /update_clip: clip "k1" patch is invalid: transform.scale/);
  });

  it("a shake is set whole, undone to none through a JSON round trip, and set again by the redo", () => {
    const d = filmed();
    const set = run(d, patch("k1", { shake: { amount: 0.4, speed: 2 } }));
    expect(find(set.doc, "k1").shake).toEqual({ amount: 0.4, speed: 2 });
    expect(set.inverse).toEqual([{ op: "update_clip", clipId: "k1", patch: { shake: null }, expect: { shake: { amount: 0.4, speed: 2 } } }]);
    const undone = applyOps(set.doc, prepareOps(roundTrip(set.inverse)));
    expect(find(undone.doc, "k1")).toEqual({ ...camera("k1", 0, 60), shake: null });
    const redone = applyOps(undone.doc, prepareOps(roundTrip(undone.inverse)));
    expect(find(redone.doc, "k1")).toEqual(find(set.doc, "k1"));
    // Replaced whole: a new shake without a speed has none.
    expect(find(run(set.doc, patch("k1", { shake: { amount: 0.2 } })).doc, "k1").shake).toEqual({ amount: 0.2 });
    expect(find(run(set.doc, patch("k1", { shake: null })).doc, "k1").shake).toBeNull();
  });

  it("a shake out of range is refused, when it is added and when it is changed", () => {
    const d = filmed();
    for (const shake of [{ amount: -0.1 }, { amount: 1.1 }, { amount: 0.5, speed: 0.2 }, { amount: 0.5, speed: 4.5 }, { speed: 1 }, { amount: 0.5, wobble: 1 }]) {
      expect(() => prepareOps([{ op: "add_clip", trackId: "o1", clip: camera("k2", 100, 30, { shake }) as never }]), JSON.stringify(shake)).toThrow(/invalid/);
      refused(() => run(d, patch("k1", { shake })), /update_clip: clip "k1" patch is invalid: shake/);
    }
    // The ends of each range are fine.
    expect(find(run(d, patch("k1", { shake: { amount: 1, speed: 0.25 } })).doc, "k1").shake).toEqual({ amount: 1, speed: 0.25 });
    expect(find(run(d, patch("k1", { shake: { amount: 0, speed: 4 } })).doc, "k1").shake).toEqual({ amount: 0, speed: 4 });
  });

  it("a change guarded by an expect is refused once the camera is no longer as expected", () => {
    const d = filmed();
    // A first-time shake is expected at none.
    expect(() => run(d, patch("k1", { shake: { amount: 0.3 } }, { shake: null }))).not.toThrow();
    const shaken = run(d, patch("k1", { shake: { amount: 0.3 } })).doc;
    expect(() => run(shaken, patch("k1", { shake: { amount: 0.5 } }, { shake: { amount: 0.3 } }))).not.toThrow();
    for (const stale of [{ shake: null }, { shake: { amount: 0.4 } }, { transform: { x: 0.2 } }]) {
      expect(() => run(shaken, patch("k1", { shake: { amount: 0.5 } }, stale)), JSON.stringify(stale)).toThrow(expect.objectContaining({ code: "STALE" }));
    }
  });

  it("keys only where it looks, its zoom and its roll", () => {
    const d = filmed();
    const keys = { x: [{ at: 0, value: 0.4 }, { at: 60, value: 0.6, ease: "ease_in_out" }], y: [{ at: 0, value: 0.5 }], scale: [{ at: 0, value: 1 }, { at: 60, value: 1.4 }], rotation: [{ at: 0, value: 0 }, { at: 60, value: 5 }] };
    const set = run(d, patch("k1", { keyframes: keys }));
    expect(find(set.doc, "k1").keyframes).toEqual(keys);
    expect(find(applyOps(set.doc, prepareOps(roundTrip(set.inverse))).doc, "k1").keyframes).toEqual({ x: [], y: [], scale: [], rotation: [] });
    for (const prop of ["opacity", "volume", "blur", "brightness", "cropLeft"]) {
      refused(() => run(d, patch("k1", { keyframes: { [prop]: [{ at: 0, value: 0.5 }] } })), /a camera takes only x, y, scale and rotation keyframes/);
    }
    expect(() => prepareOps([{ op: "add_clip", trackId: "o1", clip: camera("k2", 100, 30, { keyframes: { opacity: [{ at: 0, value: 1 }] } }) as never }])).not.toThrow();
    refused(() => run(d, [{ op: "add_clip", trackId: "o1", clip: camera("k2", 100, 30, { keyframes: { opacity: [{ at: 0, value: 1 }] } }) }]), /a camera takes only x, y, scale and rotation keyframes/);
  });

  it("has no way in or out, no blend and no looks, and the wrong kind of clip refuses a shake", () => {
    const d = filmed();
    const values: Record<string, unknown> = {
      transitionIn: { kind: "fade", frames: 10 },
      transitionOut: { kind: "fade", frames: 10 },
      blend: "screen",
      motionBlur: 0.5,
      depth: 0.5,
      adjust: { brightness: 0.1 },
      grade: {},
      mask: null,
      chroma: null,
      rounding: 0.2,
      animationIn: { preset: "fade", frames: 10 },
      emphasis: null,
      captions: true,
      fadeIn: 3,
      pan: 0.5,
      sound: {},
      steady: null,
      spans: null,
      name: "Camera",
    };
    for (const [key, value] of Object.entries(values)) refused(() => run(d, patch("k1", { [key]: value })), new RegExp(`"${key}" is not allowed on a camera clip`));
    for (const key of ["assetId", "volume", "text", "style", "slot", "width", "light", "speed"]) {
      refused(() => run(d, patch("k1", { [key]: key === "volume" || key === "width" || key === "speed" ? 1 : key === "slot" ? { name: "hero" } : "a" })), /update_clip: clip "k1" patch is invalid/);
    }
    refused(() => run(d, patch("k1", { type: "video" })), /"type" cannot be changed/);
    for (const id of ["c1", "x1"]) refused(() => run(d, patch(id, { shake: { amount: 0.5 } })), /"shake" is not allowed on a (video|text) clip/);
    expect(() => prepareOps([{ op: "add_clip", trackId: "o1", clip: camera("k2", 100, 30, { transitionIn: { kind: "fade", frames: 5 } }) as never }])).toThrow(/invalid/);
    // Added with one of them, it is refused as the change is, not added without it.
    for (const key of ["depth", "motionBlur", "grade", "pan"]) {
      refused(() => run(withOverlay(), [{ op: "add_clip", trackId: "o1", clip: camera("k2", 100, 30, { [key]: values[key] }) }]), new RegExp(`add_clip: "${key}" is not allowed on a camera clip`));
    }
    // One spelt out as none is still fine.
    expect(find(run(withOverlay(), [{ op: "add_clip", trackId: "o1", clip: camera("k2", 100, 30, { mask: null, steady: null }) }]).doc, "k2")).toEqual(camera("k2", 100, 30));
  });

  it("takes a group", () => {
    const set = run(filmed(), patch("k1", { group: "g1" }));
    expect(find(set.doc, "k1").group).toBe("g1");
    expect(find(applyOps(set.doc, prepareOps(roundTrip(set.inverse))).doc, "k1").group).toBeNull();
  });

  it("never has a slot, so a template leaves it as it is", () => {
    const d = filmed();
    expect(slotOf(find(d, "k1"))).toBeUndefined();
    expect(() => run(d, patch("k1", { group: "g" }, { slot: null }))).not.toThrow();
    expect(find(toTemplateDoc(d), "k1")).toEqual(find(d, "k1"));
  });

  it("is moved, trimmed and removed like any clip; a start trim carries its keyframes and moves its shake's `in` on", () => {
    const d = filmed({ keyframes: { x: [{ at: 0, value: 0.4 }, { at: 60, value: 0.6 }] } });
    const moved = run(d, [{ op: "move_clip", clipId: "k1", start: 30 }, { op: "trim_clip", clipId: "k1", edge: "end", to: 70 }]).doc;
    expect(find(moved, "k1")).toMatchObject({ start: 30, duration: 40 });
    expect(find(moved, "k1")).not.toHaveProperty("in");
    const trimmed = run(d, [{ op: "trim_clip", clipId: "k1", edge: "start", to: 10 }]);
    expect(find(trimmed.doc, "k1")).toMatchObject({ start: 10, duration: 50, in: 10, keyframes: { x: [{ at: -10, value: 0.4 }, { at: 50, value: 0.6 }] } });
    // The undo puts it back with the `in` its absence meant.
    expect(trimmed.inverse).toEqual([{ op: "trim_clip", clipId: "k1", edge: "start", to: 0, in: 0, expect: { start: 10, in: 10 } }]);
    expect(find(applyOps(trimmed.doc, prepareOps(roundTrip(trimmed.inverse))).doc, "k1")).toEqual({ ...find(d, "k1"), in: 0 });
    // Pulled back earlier than its shake begins, it starts from the beginning.
    const later = run(d, [{ op: "move_clip", clipId: "k1", start: 100 }]).doc;
    expect(find(run(later, [{ op: "trim_clip", clipId: "k1", edge: "start", to: 90 }]).doc, "k1")).toMatchObject({ start: 90, in: 0 });
    expect(find(run(d, [{ op: "trim_clip", clipId: "k1", edge: "start", to: 10, in: 3 }]).doc, "k1")).toMatchObject({ start: 10, in: 3 });
    refused(() => run(d, [{ op: "trim_clip", clipId: "k1", edge: "end", to: 50, in: 3 }]), /"in" is only allowed when trimming the start/);
    const removed = run(moved, [{ op: "remove_clip", clipId: "k1" }]);
    expect(find(applyOps(removed.doc, prepareOps(roundTrip(removed.inverse))).doc, "k1")).toEqual(find(moved, "k1"));
  });

  it("a split leaves both pieces on the one move: the right piece's keyframes go on along the same curve", () => {
    const d = filmed({ shake: { amount: 0.3 }, keyframes: { scale: [{ at: 0, value: 1 }, { at: 60, value: 2 }] } });
    const split = run(d, [{ op: "split_clip", clipId: "k1", at: 20, newClipId: "k2" }]);
    expect(find(split.doc, "k1")).toMatchObject({ start: 0, duration: 20, shake: { amount: 0.3 }, keyframes: { scale: [{ at: 0, value: 1 }, { at: 60, value: 2 }] } });
    expect(find(split.doc, "k2")).toMatchObject({ type: "camera", start: 20, duration: 40, in: 20, shake: { amount: 0.3 }, keyframes: { scale: [{ at: -20, value: 1 }, { at: 40, value: 2 }] } });
    expect(find(split.doc, "k1")).not.toHaveProperty("in");
    expect(find(applyOps(split.doc, prepareOps(roundTrip(split.inverse))).doc, "k1")).toEqual(find(d, "k1"));
    // Split again further on, the piece goes on from further in.
    expect(find(run(split.doc, [{ op: "split_clip", clipId: "k2", at: 50, newClipId: "k3" }]).doc, "k3")).toMatchObject({ start: 50, in: 50 });
  });
});

describe("how far into its shake a camera starts, its `in`", () => {
  it("is a whole number of frames, 0 or more, set and undone to 0 through a JSON round trip, and set again by the redo", () => {
    const d = filmed({ shake: { amount: 0.5 } });
    const set = run(d, patch("k1", { in: 45 }));
    expect(find(set.doc, "k1").in).toBe(45);
    expect(set.inverse).toEqual([{ op: "update_clip", clipId: "k1", patch: { in: 0 }, expect: { in: 45 } }]);
    const undone = applyOps(set.doc, prepareOps(roundTrip(set.inverse)));
    expect(find(undone.doc, "k1")).toEqual({ ...find(d, "k1"), in: 0 });
    const redone = applyOps(undone.doc, prepareOps(roundTrip(undone.inverse)));
    expect(find(redone.doc, "k1")).toEqual(find(set.doc, "k1"));
    for (const value of [-1, 2.5, "3"]) refused(() => run(d, patch("k1", { in: value })), /update_clip: clip "k1" patch is invalid: in/);
    expect(() => prepareOps([{ op: "add_clip", trackId: "o1", clip: camera("k2", 100, 30, { in: -4 }) as never }])).toThrow(/invalid/);
    expect(find(run(withOverlay(), [{ op: "add_clip", trackId: "o1", clip: camera("k2", 100, 30, { in: 12 }) }]).doc, "k2").in).toBe(12);
  });

  it("is refused on a clip that is not a camera and has none of its own", () => {
    const d = filmed();
    refused(() => run(d, patch("x1", { in: 10 })), /update_clip: clip "x1" patch is invalid/);
    refused(() => run(d, [{ op: "trim_clip", clipId: "x1", edge: "start", to: 10, in: 3 }]), /"in" is only allowed when trimming the start/);
  });

  it("a change guarded by an expect is refused once it is no longer as expected; one that never had an `in` is expected at 0", () => {
    const d = filmed();
    expect(() => run(d, patch("k1", { in: 30 }, { in: 0 }))).not.toThrow();
    expect(() => run(d, patch("k1", { in: 30 }, { in: 5 }))).toThrow(expect.objectContaining({ code: "STALE" }));
    const set = run(d, patch("k1", { in: 30 })).doc;
    expect(() => run(set, patch("k1", { in: 60 }, { in: 30 }))).not.toThrow();
    expect(() => run(set, patch("k1", { in: 60 }, { in: 0 }))).toThrow(expect.objectContaining({ code: "STALE" }));
    expect(() => run(d, [{ op: "trim_clip", clipId: "k1", edge: "start", to: 10, expect: { start: 0, in: 0 } }])).not.toThrow();
  });

  it("is printed for agents in whole frames when it is not 0, as a patch that sets it again", () => {
    const d = run(filmed({ shake: { amount: 0.3 } }), patch("k1", { in: 0 })).doc;
    expect(describeDoc(d, { detail: true })).toContain('  k1  camera  0.00–2.00s  frames 0–60  x=0.5 y=0.5 shake={"amount":0.3}\n');
    const later = run(d, patch("k1", { in: 24 })).doc;
    expect(describeDoc(later, { detail: true })).toContain('  k1  camera  0.00–2.00s  frames 0–60  x=0.5 y=0.5 shake={"amount":0.3} in=24\n');
    expect(describeDoc(later)).toContain('  k1  camera  0.00–2.00s  x=0.5 y=0.5 shake={"amount":0.3} in=24\n');
    const printed = Number(/ in=(\d+)\n/.exec(describeDoc(later))![1]);
    expect(find(run(d, patch("k1", { in: printed })).doc, "k1")).toEqual(find(later, "k1"));
  });
});

describe("a camera in a nest", () => {
  const nest = (inner: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
    id: "n1",
    type: "nest" as const,
    start: 100,
    duration: 60,
    in: 0,
    volume: 1,
    transform: { ...DEFAULT_TRANSFORM },
    tracks: [
      { id: "nv", kind: "video" as const, name: "Video 1", muted: false, hidden: false, locked: false, clips: [video("c9", 0, 60)] },
      { id: "no", kind: "overlay" as const, name: "Overlay 1", muted: false, hidden: false, locked: false, clips: [inner] },
    ],
    ...extra,
  });

  it("is held on a video or overlay track of the nest, by the rules for a camera anywhere", () => {
    const d = withOverlay();
    expect(() => run(d, [{ op: "add_clip", trackId: "o1", clip: nest(camera("k1", 0, 60)) as never }])).not.toThrow();
    refused(() => run(d, [{ op: "add_clip", trackId: "o1", clip: nest(camera("k1", 0, 60, { keyframes: { opacity: [{ at: 0, value: 0.2 }] } })) as never }]), /a camera takes only x, y, scale and rotation keyframes/);
    expect(() => prepareOps([{ op: "add_clip", trackId: "o1", clip: nest(camera("k1", 0, 60, { shake: { amount: 2 } })) as never }])).toThrow(/invalid/);
    expect(() => prepareOps([{ op: "add_clip", trackId: "o1", clip: nest(camera("k1", 0, 60, { transitionIn: { kind: "fade", frames: 5 } })) as never }])).toThrow(/invalid/);
  });

  it("cut at the nest's start, its keyframes are cut with it", () => {
    const d = run(withOverlay(), [{ op: "add_clip", trackId: "o1", clip: nest(camera("k1", 0, 60, { keyframes: { x: [{ at: 0, value: 0.4 }, { at: 60, value: 0.6 }] } }), { in: 20, duration: 40 }) as never }]).doc;
    const held = d.tracks.flatMap((t) => t.clips).find((c) => c.id === "n1") as NestClip;
    expect(placedTracks(held).flatMap((t) => t.clips).find((c) => c.type === "camera")).toMatchObject({ start: 100, duration: 40, in: 20, keyframes: { x: [{ at: -20, value: 0.4 }, { at: 40, value: 0.6 }] } });
  });
});

describe("a camera as agents read it", () => {
  it("is listed with where it looks", () => {
    const plain = filmed();
    expect(describeDoc(plain)).toContain("  k1  camera  0.00–2.00s  x=0.5 y=0.5\n");
    expect(describeDoc(plain, { detail: true })).toContain("  k1  camera  0.00–2.00s  frames 0–60  x=0.5 y=0.5\n");
  });

  it("prints its zoom, its roll, its shake, its group and its keyframes as an update_clip takes them, and nothing it does not use", () => {
    const d = filmed({
      transform: { ...DEFAULT_TRANSFORM, x: 0.6, y: 0.45, scale: 1.25, rotation: -4, opacity: 0.5, stretch: 2, flipH: true, crop: { left: 0.1, top: 0, right: 0, bottom: 0 } },
      shake: { amount: 0.3, speed: 2 },
      group: "g1",
      keyframes: { x: [{ at: 0, value: 0.4 }, { at: 60, value: 0.6, ease: "ease_in_out" }], scale: [{ at: 0, value: 1 }, { at: 60, value: 1.5 }] },
    });
    expect(describeDoc(d, { detail: true })).toContain(
      '  k1  camera  0.00–2.00s  frames 0–60  x=0.6 y=0.45 scale=1.25 rotation=-4 shake={"amount":0.3,"speed":2} group=g1 kf.x=0:0.4,60:0.6~ease_in_out kf.scale=0:1,60:1.5\n',
    );
    expect(describeDoc(d)).toContain('  k1  camera  0.00–2.00s  x=0.6 y=0.45 scale=1.25 rotation=-4 shake={"amount":0.3,"speed":2} group=g1 kf=x,scale\n');
  });

  it("a printed shake is a patch that sets it as it was", () => {
    const d = filmed({ shake: { amount: 0.3, speed: 2 } });
    const printed = /shake=(\{[^}]*\})/.exec(describeDoc(d, { detail: true }))![1];
    const again = run(filmed(), patch("k1", { shake: JSON.parse(printed) })).doc;
    expect(find(again, "k1").shake).toEqual(find(d, "k1").shake);
  });
});

// The example ops in the lane's notes (.superpowers/sdd/2026-11-29-pro-look/notes/camera.md), as written there, on the
// sample project: v1 [c1, c2], t1 [x1, x2], cap, a1.
export const CAMERA_EXAMPLES: OpInput[] = [
  { op: "add_track", track: { id: "cam", kind: "overlay", name: "Camera" }, index: 2 },
  {
    op: "add_clip",
    trackId: "cam",
    clip: {
      id: "push",
      type: "camera",
      start: 0,
      duration: 60,
      transform: { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, fit: "cover" },
      keyframes: { scale: [{ at: 0, value: 1 }, { at: 60, value: 1.3, ease: "ease_in_out" }], x: [{ at: 0, value: 0.5 }, { at: 60, value: 0.56 }] },
    },
  },
  { op: "update_clip", clipId: "x1", patch: { depth: 0 } },
  { op: "update_clip", clipId: "c1", patch: { depth: 0.5 } },
  { op: "update_clip", clipId: "push", patch: { shake: { amount: 0.3, speed: 0.8 } } },
  { op: "update_clip", clipId: "push", patch: { keyframes: { rotation: [{ at: 0, value: 0 }, { at: 60, value: -4, ease: "ease_out" }] } } },
  { op: "update_clip", clipId: "push", patch: { shake: null }, expect: { shake: { amount: 0.3, speed: 0.8 } } },
  { op: "split_clip", clipId: "push", at: 30, newClipId: "push2" },
];

describe("the examples in the lane's notes", () => {
  it("are taken as written, in order, are what the project then holds and prints, and are undone whole", () => {
    const start = sampleDoc();
    let d = start;
    const undo: Op[][] = [];
    for (const op of CAMERA_EXAMPLES) {
      const done = run(d, [op]);
      d = done.doc;
      undo.push(roundTrip(done.inverse));
    }
    expect(d.tracks.map((t) => t.id)).toEqual(["v1", "t1", "cam", "cap", "a1"]);
    expect(find(d, "push")).toMatchObject({ start: 0, duration: 30, shake: null, keyframes: { rotation: [{ at: 0, value: 0 }, { at: 60, value: -4, ease: "ease_out" }] } });
    expect(find(d, "push2")).toMatchObject({ start: 30, duration: 30, in: 30, keyframes: { scale: [{ at: -30, value: 1 }, { at: 30, value: 1.3, ease: "ease_in_out" }] } });
    const printed = describeDoc(d, { detail: true });
    expect(printed).toContain("  push  camera  0.00–1.00s  frames 0–30  x=0.5 y=0.5 kf.x=0:0.5,60:0.56 kf.scale=0:1,60:1.3~ease_in_out kf.rotation=0:0,60:-4~ease_out\n");
    expect(printed).toContain("  push2  camera  1.00–2.00s  frames 30–60  x=0.5 y=0.5 in=30 kf.x=-30:0.5,30:0.56 kf.scale=-30:1,30:1.3~ease_in_out kf.rotation=-30:0,30:-4~ease_out\n");
    expect(printed).toMatch(/ {2}x1 {2}text .* depth=0\n/);
    expect(printed).toMatch(/ {2}c1 {2}video .* depth=0\.5\n/);
    for (const inverse of undo.reverse()) d = applyOps(d, prepareOps(inverse)).doc;
    // Back as it was, but for the neutral values the first changes filled in (a depth of 1, no shake).
    expect(d.tracks.map((t) => t.id)).toEqual(start.tracks.map((t) => t.id));
    expect(d.tracks[0].clips[0]).toEqual({ ...start.tracks[0].clips[0], depth: 1 });
    expect(d.tracks[1].clips[0]).toEqual({ ...start.tracks[1].clips[0], depth: 1 });
  });
});
