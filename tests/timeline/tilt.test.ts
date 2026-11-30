import { describe as group, expect, it } from "vitest";
import { DEFAULT_TRANSFORM, KEYFRAME_PROPS, KeyframeProp, OpInput, TILT_PERSPECTIVE, TILT_PROPS, TimelineDoc, applyOps, basePatch, describe, mayTilt, prepareOps, propValue, shiftKeyframes, tiltAt, type Op } from "@/lib/timeline";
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

// A project with one of every kind of clip: video c1, image i1 and nest n1 on v1, text x1, shape s1, audio a1c, an
// adjustment layer j1, a light l1, a caption clip k1 and an empty slot p1.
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
    { op: "add_clip", trackId: "o1", clip: { id: "l1", type: "light", light: "dust", seed: 7, color: "#fff4dc", start: 60, duration: 30, transform: { ...DEFAULT_TRANSFORM } } as Clip },
  ]).doc;
}
const run = (d: TimelineDoc, ops: unknown[]) => applyOps(d, prepareOps(ops as OpInput[]));
const patch = (clipId: string, patch: Record<string, unknown>, expect?: Record<string, unknown>) => ({ op: "update_clip", clipId, patch, ...(expect ? { expect } : {}) });
// Inverse ops are stored and sent as JSON, so an undo must still work after the trip.
const roundTrip = (inverse: Op[]): Op[] => JSON.parse(JSON.stringify(inverse));
type Tilted = Clip & { tilt?: { x: number; y: number; perspective?: number } | null };
function find(d: TimelineDoc, id: string): Tilted {
  for (const t of d.tracks) for (const c of t.clips) if (c.id === id) return c;
  throw new Error(`no clip ${id}`);
}
function refused(fn: () => unknown, message: RegExp) {
  expect(fn).toThrow(expect.objectContaining({ name: "OpError", code: "INVALID", message: expect.stringMatching(message) }));
}
const line = (d: TimelineDoc, id: string) => describe(d, { detail: true }).split("\n").find((l) => l.trimStart().startsWith(`${id} `))!;

// The examples the notes for this work give: each is applied here, as written.
// A title laid back like a floor.
export const EXAMPLE_TILT_FLOOR = { op: "update_clip", clipId: "x1", patch: { tilt: { x: 65, y: 0 } } };
// A picture standing on a wall to the right, seen with a strong wide lens.
export const EXAMPLE_TILT_WALL = { op: "update_clip", clipId: "c1", patch: { tilt: { x: 0, y: 40, perspective: 0.6 } } };
// A title that swings in like a door over its first 15 frames, then rests flat.
export const EXAMPLE_TILT_SWING = { op: "update_clip", clipId: "x1", patch: { keyframes: { tiltY: [{ at: 0, value: -80, ease: "ease_out" }, { at: 15, value: 0 }] } } };
// A nest of clips that tips back while it plays, kept nearly flat by a far eye.
export const EXAMPLE_TILT_LEAN = { op: "update_clip", clipId: "n1", patch: { tilt: { x: 0, y: 0, perspective: 3 }, keyframes: { tiltX: [{ at: 0, value: 0 }, { at: 30, value: 30, ease: "ease_in_out" }] } } };
// Back to flat.
export const EXAMPLE_TILT_OFF = { op: "update_clip", clipId: "c1", patch: { tilt: null } };

group("a tilt on a clip", () => {
  it("is one value set through update_clip, undone to none through JSON, and set again by the redo", () => {
    const d = doc0();
    expect(find(d, "c1")).not.toHaveProperty("tilt");
    const first = run(d, [patch("c1", { tilt: { x: 30, y: -20 } })]);
    expect(find(first.doc, "c1").tilt).toEqual({ x: 30, y: -20 });
    const undo = roundTrip(first.inverse);
    // A clip that never had one goes back to null, which is flat.
    expect(undo).toEqual([{ op: "update_clip", clipId: "c1", patch: { tilt: null }, expect: { tilt: { x: 30, y: -20 } } }]);
    const undone = run(first.doc, undo);
    expect(find(undone.doc, "c1").tilt).toBeNull();
    const redone = run(undone.doc, roundTrip(undone.inverse));
    expect(find(redone.doc, "c1").tilt).toEqual({ x: 30, y: -20 });
  });

  it("is replaced whole: a second tilt does not keep the first one's perspective", () => {
    const d = run(doc0(), [patch("c1", { tilt: { x: 10, y: 0, perspective: 2 } })]).doc;
    expect(find(run(d, [patch("c1", { tilt: { x: 20, y: 5 } })]).doc, "c1").tilt).toEqual({ x: 20, y: 5 });
  });

  it("the examples in the notes are taken as written", () => {
    const examples = [EXAMPLE_TILT_FLOOR, EXAMPLE_TILT_WALL, EXAMPLE_TILT_SWING, EXAMPLE_TILT_LEAN, EXAMPLE_TILT_OFF];
    for (const example of examples) expect(OpInput.safeParse(example).success).toBe(true);
    const d = run(doc0(), examples.slice(0, 4)).doc;
    expect(find(d, "x1").tilt).toEqual({ x: 65, y: 0 });
    expect(find(d, "x1").keyframes).toEqual(EXAMPLE_TILT_SWING.patch.keyframes);
    expect(find(d, "c1").tilt).toEqual({ x: 0, y: 40, perspective: 0.6 });
    expect(find(d, "n1")).toMatchObject(EXAMPLE_TILT_LEAN.patch);
    expect(find(run(d, [EXAMPLE_TILT_OFF]).doc, "c1").tilt).toBeNull();
  });

  it("turns from −80 to 80 degrees each way, with a perspective of 0.2 to 5 frame heights", () => {
    for (const tilt of [{ x: -80, y: 80 }, { x: 0, y: 0 }, { x: 12.5, y: -3, perspective: 0.2 }, { x: 1, y: 1, perspective: 5 }]) {
      expect(find(run(doc0(), [patch("c1", { tilt })]).doc, "c1").tilt).toEqual(tilt);
    }
    for (const tilt of [{ x: 80.1, y: 0 }, { x: 0, y: -81 }, { x: 0, y: 0, perspective: 0.19 }, { x: 0, y: 0, perspective: 5.1 }, { x: 10 }, { y: 10 }, { x: 0, y: 0, z: 10 }, { x: "10", y: 0 }, 45, true]) {
      refused(() => run(doc0(), [patch("c1", { tilt })]), /patch is invalid/);
    }
  });

  it("goes on what is placed on the frame as a picture: a video, an image, text, a shape and a nest", () => {
    const d = doc0();
    for (const id of ["c1", "i1", "x1", "s1", "n1"]) expect(find(run(d, [patch(id, { tilt: { x: 20, y: 0 } })]).doc, id).tilt, id).toEqual({ x: 20, y: 0 });
  });

  it("is refused on a clip with no picture of its own to turn: sound, an adjustment layer, a light, a caption clip and an empty slot", () => {
    const d = doc0();
    const tilt = { x: 20, y: 0 };
    refused(() => run(d, [patch("a1c", { tilt })]), /"tilt" is not allowed on an audio clip/);
    refused(() => run(d, [patch("j1", { tilt })]), /"tilt" is not allowed on an adjustment clip/);
    refused(() => run(d, [patch("l1", { tilt })]), /"tilt" is not allowed on a light clip/);
    refused(() => run(d, [patch("k1", { tilt })]), /"tilt" is not allowed on a caption clip/);
    refused(() => run(d, [patch("p1", { tilt })]), /"tilt" is not allowed on a visual placeholder clip/);
    // The same when the clip is added with one; a video added with one keeps it.
    refused(() => run(d, [{ op: "add_clip", trackId: "a1", clip: media("a2", "audio", 60, { tilt }) }]), /"tilt" is not allowed on an audio clip/);
    expect(find(run(d, [{ op: "add_clip", trackId: "v1", clip: media("c9", "video", 120, { tilt }) }]).doc, "c9").tilt).toEqual(tilt);
  });

  it("an expect guard holds the change back when the clip's tilt is no longer what was seen", () => {
    const d = run(doc0(), [patch("c1", { tilt: { x: 30, y: 0 } })]).doc;
    expect(() => run(d, [patch("c1", { tilt: { x: 40, y: 0 } }, { tilt: { x: 20, y: 0 } })])).toThrow(expect.objectContaining({ code: "STALE" }));
    expect(find(run(d, [patch("c1", { tilt: { x: 40, y: 0 } }, { tilt: { x: 30, y: 0 } })]).doc, "c1").tilt).toEqual({ x: 40, y: 0 });
    // A clip that has never had one is expected flat, as null.
    expect(find(run(doc0(), [patch("s1", { tilt: { x: 5, y: 5 } }, { tilt: null })]).doc, "s1").tilt).toEqual({ x: 5, y: 5 });
    expect(() => run(doc0(), [patch("s1", { tilt: { x: 5, y: 5 } }, { tilt: { x: 1, y: 0 } })])).toThrow(expect.objectContaining({ code: "STALE" }));
  });

  it("both halves of a split keep it, and a nest's own clips may carry one of their own", () => {
    const d = run(doc0(), [patch("c1", { tilt: { x: 30, y: 10 } })]).doc;
    const split = run(d, [{ op: "split_clip", clipId: "c1", at: 10, newClipId: "c2" }]).doc;
    expect([find(split, "c1").tilt, find(split, "c2").tilt]).toEqual([{ x: 30, y: 10 }, { x: 30, y: 10 }]);
    const inside = nest("n2", 120);
    (inside.tracks[0].clips[0] as { tilt?: unknown }).tilt = { x: 0, y: 45 };
    const held = find(run(doc0(), [{ op: "add_clip", trackId: "v1", clip: inside }]).doc, "n2") as NestClip;
    expect((held.tracks[0].clips[0] as { tilt?: unknown }).tilt).toEqual({ x: 0, y: 45 });
    // And a nest refuses one inside it that a clip of that kind could not take.
    const bad = nest("n3", 150);
    bad.tracks[0].clips = [media("s", "audio", 0, { tilt: { x: 1, y: 0 } })] as never;
    bad.tracks[0].kind = "audio";
    refused(() => run(doc0(), [{ op: "add_clip", trackId: "v1", clip: bad }]), /"tilt" is not allowed on an audio clip/);
  });

  it("get_project shows it as update_clip takes it, and says nothing for a clip with none", () => {
    const d = run(doc0(), [patch("c1", { tilt: { x: 30, y: -20 } }), patch("x1", { tilt: { x: 65, y: 0, perspective: 0.8 } }), patch("s1", { tilt: { x: 0, y: 0 } })]).doc;
    expect(line(d, "c1")).toContain(' tilt={"x":30,"y":-20}');
    expect(line(d, "x1")).toContain(' tilt={"x":65,"y":0,"perspective":0.8}');
    // None is said for a clip with no tilt.
    expect(line(run(d, [patch("c1", { tilt: null })]).doc, "c1")).not.toContain("tilt");
    expect(describe(doc0(), { detail: true })).not.toContain("tilt");
    // A tilt set with both turns 0 draws flat, but is not none: it is said, so what is said holds as an expect.
    expect(line(d, "s1")).toContain(' tilt={"x":0,"y":0}');
    const said = JSON.parse(line(d, "s1").match(/ tilt=(\{[^}]*\})/)![1]);
    expect(find(run(d, [patch("s1", { tilt: { x: 10, y: 0 } }, { tilt: said })]).doc, "s1").tilt).toEqual({ x: 10, y: 0 });
    // A perspective with both turns 0 is said, since keyframes may turn it: it shapes them.
    expect(line(run(d, [patch("s1", { tilt: { x: 0, y: 0, perspective: 2 } })]).doc, "s1")).toContain(' tilt={"x":0,"y":0,"perspective":2}');
    // The short listing names it too.
    expect(describe(d)).toContain(' tilt={"x":30,"y":-20}');
  });
});

group("a tilt that changes over a clip", () => {
  it("is two keyframe properties, after every other one and right before the crop's four sides", () => {
    expect(TILT_PROPS).toEqual(["tiltX", "tiltY"]);
    expect(KEYFRAME_PROPS.slice(-6)).toEqual(["tiltX", "tiltY", "cropLeft", "cropTop", "cropRight", "cropBottom"]);
    expect(KeyframeProp.options.slice(-6)).toEqual(["tiltX", "tiltY", "cropLeft", "cropTop", "cropRight", "cropBottom"]);
  });

  it("takes the place of the tilt's own turn while keyed, on a clip with or without a tilt", () => {
    const keys = { tiltX: [{ at: 0, value: 0 }, { at: 10, value: 40 }] };
    const withTilt = find(run(doc0(), [patch("c1", { tilt: { x: 5, y: 15, perspective: 2 }, keyframes: keys })]).doc, "c1");
    expect(tiltAt(withTilt, 5)).toEqual({ x: 20, y: 15, perspective: 2 });
    expect(tiltAt(withTilt, 40)).toEqual({ x: 40, y: 15, perspective: 2 });
    // With no tilt at all the other turn is 0 and the eye at its own distance.
    const keyedOnly = find(run(doc0(), [patch("x1", { keyframes: keys })]).doc, "x1");
    expect(tiltAt(keyedOnly, 5)).toEqual({ x: 20, y: 0, perspective: TILT_PERSPECTIVE });
    expect(TILT_PERSPECTIVE).toBe(1.2);
    // A flat clip is flat, and so is one whose tilt is null.
    expect(tiltAt(find(doc0(), "c1"), 5)).toEqual({ x: 0, y: 0, perspective: TILT_PERSPECTIVE });
    // The keys count from the clip's start.
    const later = find(run(doc0(), [patch("i1", { keyframes: { tiltY: [{ at: 0, value: -80 }, { at: 10, value: 0 }] } })]).doc, "i1");
    expect(tiltAt(later, 35).y).toBe(-40);
  });

  it("is held inside −80 to 80 where a hand-shaped curve would carry it past", () => {
    const keys = { tiltY: [{ at: 0, value: 0, curve: [0.3, 2, 0.6, 2] }, { at: 10, value: 80 }] };
    const clip = find(run(doc0(), [patch("c1", { keyframes: keys })]).doc, "c1");
    const most = Math.max(...Array.from({ length: 11 }, (_, i) => tiltAt(clip, i).y));
    expect(most).toBe(80);
  });

  it("says whether a clip is ever tilted at all, so a flat one costs nothing", () => {
    const d = doc0();
    expect(mayTilt(find(d, "c1"))).toBe(false);
    expect(mayTilt(find(run(d, [patch("c1", { tilt: { x: 0, y: 0, perspective: 3 } })]).doc, "c1"))).toBe(false);
    expect(mayTilt(find(run(d, [patch("c1", { tilt: { x: 0, y: 1 } })]).doc, "c1"))).toBe(true);
    // Keys that stay at 0 tilt nothing; one that leaves 0 does.
    expect(mayTilt(find(run(d, [patch("c1", { keyframes: { tiltX: [{ at: 0, value: 0 }, { at: 9, value: 0 }] } })]).doc, "c1"))).toBe(false);
    expect(mayTilt(find(run(d, [patch("c1", { keyframes: { tiltX: [{ at: 0, value: 0 }, { at: 9, value: 2 }] } })]).doc, "c1"))).toBe(true);
    // A keyed turn takes the place of the tilt's own: a tilt of 30 under keys at 0 is flat.
    expect(mayTilt(find(run(d, [patch("c1", { tilt: { x: 30, y: 0 }, keyframes: { tiltX: [{ at: 0, value: 0 }] } })]).doc, "c1"))).toBe(false);
  });

  it("is keyed where a tilt can be set, and on the slot a video or image will fill; nowhere else", () => {
    const keys = (prop: string) => ({ keyframes: { [prop]: [{ at: 0, value: 10 }] } });
    const d = doc0();
    for (const id of ["c1", "i1", "x1", "s1", "n1", "p1"]) for (const prop of TILT_PROPS) expect(find(run(d, [patch(id, keys(prop))]).doc, id).keyframes?.[prop], `${id} ${prop}`).toEqual([{ at: 0, value: 10 }]);
    refused(() => run(d, [patch("a1c", keys("tiltX"))]), /an audio clip takes no tilt keyframes/);
    refused(() => run(d, [patch("j1", keys("tiltY"))]), /an adjustment layer takes no tilt keyframes/);
    refused(() => run(d, [patch("l1", keys("tiltX"))]), /a light takes no tilt keyframes/);
  });

  it("stays in −80 to 80", () => {
    for (const value of [-80, 80, 0.5]) expect(find(run(doc0(), [patch("c1", { keyframes: { tiltX: [{ at: 0, value }] } })]).doc, "c1").keyframes?.tiltX).toEqual([{ at: 0, value }]);
    for (const value of [-80.5, 81, 360]) refused(() => run(doc0(), [patch("c1", { keyframes: { tiltY: [{ at: 0, value }] } })]), /tiltY keyframes must be between -80 and 80/);
  });

  it("is undone back to no keys, guarded by an expect, and moves with the clip's start on a trim and a split", () => {
    const keys = { tiltX: [{ at: 0, value: 0 }, { at: 20, value: 40 }] };
    const first = run(doc0(), [patch("c1", { keyframes: keys })]);
    const undo = roundTrip(first.inverse);
    expect(undo).toEqual([{ op: "update_clip", clipId: "c1", patch: { keyframes: { tiltX: [] } }, expect: { keyframes: keys } }]);
    expect(find(run(first.doc, undo).doc, "c1").keyframes?.tiltX).toEqual([]);
    expect(() => run(first.doc, [patch("c1", { keyframes: { tiltX: [] } }, { keyframes: { tiltX: [{ at: 0, value: 1 }] } })])).toThrow(expect.objectContaining({ code: "STALE" }));
    // A start trim and a split keep each key on the same moment of the footage.
    const trimmed = find(run(first.doc, [{ op: "trim_clip", clipId: "c1", edge: "start", to: 5 }]).doc, "c1");
    expect(trimmed.keyframes?.tiltX).toEqual([{ at: -5, value: 0 }, { at: 15, value: 40 }]);
    const right = find(run(first.doc, [{ op: "split_clip", clipId: "c1", at: 10, newClipId: "c2" }]).doc, "c2");
    expect(right.keyframes?.tiltX).toEqual([{ at: -10, value: 0 }, { at: 10, value: 40 }]);
    expect(shiftKeyframes({ tiltY: [{ at: 3, value: 1 }] }, 2)).toEqual({ tiltY: [{ at: 5, value: 1 }] });
  });

  it("reads at a frame through propValue, and is set flat through basePatch with the other turn and the eye kept", () => {
    const clip = find(run(doc0(), [patch("c1", { tilt: { x: 5, y: 15, perspective: 2 }, keyframes: { tiltX: [{ at: 0, value: 0 }, { at: 10, value: 40 }] } })]).doc, "c1");
    expect(propValue(clip, "tiltX", 5)).toBe(20);
    expect(propValue(clip, "tiltY", 5)).toBe(15);
    expect(basePatch(clip, "tiltX", 12)).toEqual({ tilt: { x: 12, y: 15, perspective: 2 } });
    expect(basePatch(find(doc0(), "x1"), "tiltY", -30)).toEqual({ tilt: { x: 0, y: -30 } });
    // What basePatch writes is taken by update_clip.
    expect(find(run(doc0(), [patch("x1", basePatch(find(doc0(), "x1"), "tiltY", -30))]).doc, "x1").tilt).toEqual({ x: 0, y: -30 });
    // Flat with no eye of its own is no tilt, as an untilted clip has; an eye of its own is kept.
    expect(basePatch(find(doc0(), "c1"), "tiltX", 0)).toEqual({ tilt: null });
    expect(basePatch(find(run(doc0(), [patch("c1", { tilt: { x: 30, y: 0 } })]).doc, "c1"), "tiltX", 0)).toEqual({ tilt: null });
    expect(basePatch(find(run(doc0(), [patch("c1", { tilt: { x: 30, y: 0, perspective: 2 } })]).doc, "c1"), "tiltX", 0)).toEqual({ tilt: { x: 0, y: 0, perspective: 2 } });
    // A visual slot takes the keys but no tilt: there is nowhere to set a turn, so nothing is set.
    expect(basePatch(find(doc0(), "p1"), "tiltY", -30)).toEqual({});
  });

  it("get_project lists the keys as update_clip takes them", () => {
    const d = run(doc0(), [EXAMPLE_TILT_SWING]).doc;
    expect(line(d, "x1")).toContain(" kf.tiltY=0:-80~ease_out,15:0");
    expect(describe(d)).toContain(" kf=tiltY");
  });
});
