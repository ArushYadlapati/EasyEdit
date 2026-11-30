import { describe, expect, it } from "vitest";
import { LIMITS } from "@/lib/limits";
import {
  Clip,
  DEFAULT_TRANSFORM,
  LIGHT_COLORS,
  LIGHT_DEFAULTS,
  LIGHT_KINDS,
  LIGHT_RANGE,
  TRACK_ACCEPTS,
  applyOps,
  describe as describeDoc,
  hasSource,
  lightMotes,
  lightName,
  lightTime,
  newLightClip,
  placedTracks,
  prepareOps,
  slotOf,
  toTemplateDoc,
  type LightClip,
  type NestClip,
  type Op,
  type OpInput,
  type TimelineDoc,
} from "@/lib/timeline";
import { sampleDoc, video } from "../editor/fixtures";

const run = (d: TimelineDoc, ops: OpInput[]) => applyOps(d, prepareOps(ops));
const patch = (clipId: string, p: Record<string, unknown>, expect?: Record<string, unknown>): OpInput[] => [{ op: "update_clip", clipId, patch: p, ...(expect && { expect }) }];
const roundTrip = (inverse: Op[]): Op[] => JSON.parse(JSON.stringify(inverse));
// A light as an agent writes one: its kind, a seed and a colour, and nothing that is optional.
const light = (id: string, start: number, duration: number, extra: Record<string, unknown> = {}) =>
  ({ id, type: "light" as const, light: "dust" as const, seed: 7, color: "#fff4dc", start, duration, transform: { ...DEFAULT_TRANSFORM }, ...extra });
// The sample project with an overlay track o1 right in front of its video track: v1, o1, t1, cap, a1.
const withOverlay = () => run(sampleDoc(), [{ op: "add_track", track: { id: "o1", kind: "overlay", name: "Overlay 1" }, index: 1 }]).doc;
// And a light l1 on that track, over the first two seconds.
const lit = (extra: Record<string, unknown> = {}) => run(withOverlay(), [{ op: "add_clip", trackId: "o1", clip: light("l1", 0, 60, extra) }]).doc;
function find(doc: TimelineDoc, id: string): LightClip {
  for (const t of doc.tracks) for (const c of t.clips) if (c.id === id) return c as LightClip;
  throw new Error(`no clip ${id}`);
}
function refused(fn: () => unknown, message: RegExp) {
  expect(fn).toThrow(expect.objectContaining({ name: "OpError", message: expect.stringMatching(message) }));
}

describe("a light: the clip", () => {
  it("is one of eight kinds, and a new one of each is a valid clip that starts as a screen", () => {
    expect(LIGHT_KINDS).toEqual(["flare", "leak", "rays", "dust", "sparks", "embers", "snow", "bokeh"]);
    for (const kind of LIGHT_KINDS) {
      const clip = { id: "x", ...newLightClip(kind, { start: 30, duration: 150, seed: 12 }) };
      expect(Clip.safeParse(clip).success, kind).toBe(true);
      expect(clip).toMatchObject({ type: "light", light: kind, seed: 12, start: 30, duration: 150, blend: "screen", color: LIGHT_COLORS[kind].color });
      expect(clip.transform).toMatchObject({ scale: 1, rotation: 0, opacity: 1 });
    }
  });

  it("a flare and rays have a source, placed off the middle when new; the others fill the frame from its middle", () => {
    expect(LIGHT_KINDS.filter(hasSource)).toEqual(["flare", "rays"]);
    expect(newLightClip("flare", { start: 0, duration: 30, seed: 1 }).transform).toMatchObject({ x: 0.28, y: 0.3 });
    expect(newLightClip("rays", { start: 0, duration: 30, seed: 1 }).transform).toMatchObject({ x: 0.5, y: 0.08 });
    for (const kind of LIGHT_KINDS.filter((k) => !hasSource(k))) {
      expect(newLightClip(kind, { start: 0, duration: 30, seed: 1 }).transform, kind).toMatchObject({ x: 0.5, y: 0.5 });
    }
    // Asked for somewhere, it goes there.
    expect(newLightClip("flare", { start: 0, duration: 30, seed: 1, x: 0.7, y: 0.2 }).transform).toMatchObject({ x: 0.7, y: 0.2 });
  });

  it("has a second colour only where the kind's own look has two", () => {
    expect(newLightClip("snow", { start: 0, duration: 30, seed: 1 })).not.toHaveProperty("color2");
    expect(newLightClip("embers", { start: 0, duration: 30, seed: 1 }).color2).toBe(LIGHT_COLORS.embers.color2);
  });

  it("is named for its kind", () => {
    expect(LIGHT_KINDS.map(lightName)).toEqual(["Lens flare", "Light leak", "Light rays", "Dust", "Sparks", "Embers", "Snow", "Bokeh"]);
  });

  it("left out, each of its numbers is its neutral value", () => {
    expect(LIGHT_DEFAULTS).toEqual({ color2: null, size: 1, density: 0.5, speed: 1, angle: 0, in: 0 });
  });
});

describe("a light in the ops", () => {
  it("goes on a video or overlay track and nowhere else, and never over another clip", () => {
    expect(TRACK_ACCEPTS.video).toContain("light");
    expect(TRACK_ACCEPTS.overlay).toContain("light");
    const d = withOverlay();
    expect(() => run(d, [{ op: "add_clip", trackId: "o1", clip: light("l1", 0, 30) }])).not.toThrow();
    expect(() => run(d, [{ op: "add_clip", trackId: "v1", clip: light("l1", 200, 30) }])).not.toThrow();
    refused(() => run(d, [{ op: "add_clip", trackId: "t1", clip: light("l1", 200, 30) }]), /light clip "l1" cannot go on text track/);
    refused(() => run(d, [{ op: "add_clip", trackId: "a1", clip: light("l1", 200, 30) }]), /cannot go on audio track/);
    refused(() => run(d, [{ op: "add_clip", trackId: "cap", clip: light("l1", 200, 30) }]), /cannot go on caption track/);
    expect(() => run(d, [{ op: "add_clip", trackId: "v1", clip: light("l1", 10, 10) }])).toThrow(/overlap/);
    expect(() => run(lit(), [{ op: "move_clip", clipId: "l1", start: 100, trackId: "t1" }])).toThrow(/cannot go on text track/);
  });

  it("needs its kind, a seed and a colour", () => {
    const d = withOverlay();
    for (const key of ["light", "seed", "color"]) {
      const rest: Record<string, unknown> = { ...light("l1", 0, 30) };
      delete rest[key];
      expect(() => prepareOps([{ op: "add_clip", trackId: "o1", clip: rest as never }]), key).toThrow(/invalid/);
    }
    expect(() => prepareOps([{ op: "add_clip", trackId: "o1", clip: light("l1", 0, 30, { light: "confetti" }) as never }])).toThrow(/invalid/);
    expect(find(run(d, [{ op: "add_clip", trackId: "o1", clip: light("l1", 0, 30) }]).doc, "l1")).toEqual(light("l1", 0, 30));
  });

  it("a value out of range is refused, when it is added and when it is changed", () => {
    const d = lit();
    const bad: [string, unknown][] = [
      ["seed", -1], ["seed", 1_000_000], ["seed", 1.5],
      ["color", "red"], ["color", "#fff"], ["color2", "orange"],
      ["size", 0.05], ["size", 4.5],
      ["density", -0.1], ["density", 1.1],
      ["speed", -1], ["speed", 4.5],
      ["angle", -181], ["angle", 181],
      ["in", -1], ["in", 2.5],
      ["light", "glitter"],
    ];
    for (const [key, value] of bad) {
      expect(() => prepareOps([{ op: "add_clip", trackId: "o1", clip: light("l2", 100, 30, { [key]: value }) as never }]), `add ${key}=${value}`).toThrow(/invalid/);
      refused(() => run(d, patch("l1", { [key]: value })), /update_clip: clip "l1" patch is invalid/);
    }
    // The ends of each range are fine.
    const ends = { seed: LIGHT_RANGE.seed.max, size: LIGHT_RANGE.size.min, density: 1, speed: 0, angle: -180, in: 0, color2: null };
    expect(find(run(d, patch("l1", ends)).doc, "l1")).toMatchObject(ends);
    expect(LIGHT_RANGE).toEqual({ seed: { min: 0, max: 999_999 }, size: { min: 0.1, max: 4 }, density: { min: 0, max: 1 }, speed: { min: 0, max: 4 }, angle: { min: -180, max: 180 } });
  });

  it("each of its own fields is set, undone to its neutral value through a JSON round trip, and set again by the redo", () => {
    const d = lit();
    const changes = { light: "embers", seed: 99, color: "#ff7a2a", color2: "#ffd08a", size: 2, density: 0.8, speed: 0.5, angle: 20, in: 12 };
    const set = run(d, patch("l1", changes));
    expect(find(set.doc, "l1")).toMatchObject(changes);
    // The undo names what it puts back and what it expects to find: the optional ones go back to their neutral values.
    expect(set.inverse).toEqual([
      {
        op: "update_clip",
        clipId: "l1",
        patch: { light: "dust", seed: 7, color: "#fff4dc", ...LIGHT_DEFAULTS },
        expect: changes,
      },
    ]);
    const undone = applyOps(set.doc, prepareOps(roundTrip(set.inverse)));
    expect(find(undone.doc, "l1")).toEqual({ ...light("l1", 0, 60), ...LIGHT_DEFAULTS });
    const redone = applyOps(undone.doc, prepareOps(roundTrip(undone.inverse)));
    expect(find(redone.doc, "l1")).toEqual(find(set.doc, "l1"));
  });

  it("a change guarded by an expect is refused once the light is no longer as expected", () => {
    const d = lit();
    // A first-time field is expected at its neutral value.
    expect(() => run(d, patch("l1", { size: 2 }, { size: 1, density: 0.5, speed: 1, angle: 0, in: 0, color2: null }))).not.toThrow();
    expect(() => run(d, patch("l1", { size: 2 }, { light: "dust", seed: 7, color: "#fff4dc" }))).not.toThrow();
    for (const stale of [{ size: 3 }, { density: 0.1 }, { speed: 2 }, { angle: 5 }, { in: 4 }, { color2: "#000000" }, { light: "snow" }, { seed: 8 }, { color: "#000000" }]) {
      expect(() => run(d, patch("l1", { size: 2 }, stale)), JSON.stringify(stale)).toThrow(expect.objectContaining({ code: "STALE" }));
    }
  });

  it("the wrong kind of clip refuses a light's fields, and a light refuses what only a picture, a sound or text takes", () => {
    const d = lit();
    for (const key of ["light", "seed", "color", "color2", "size", "density", "angle"]) {
      const value = key === "light" ? "dust" : key.startsWith("color") ? "#ffffff" : 1;
      refused(() => run(d, patch("c1", { [key]: value })), /update_clip: clip "c1" patch is invalid/);
      refused(() => run(d, patch("x1", { [key]: value })), /update_clip: clip "x1" patch is invalid/);
    }
    for (const key of ["adjust", "grade", "chroma", "mask", "rounding", "captions", "sound", "fadeIn", "pan", "steady", "animationIn", "emphasis", "spans", "name", "motionBlur"]) {
      refused(() => run(d, patch("l1", { [key]: key === "rounding" || key === "fadeIn" || key === "pan" || key === "motionBlur" ? 0.5 : key === "captions" ? true : {} })), new RegExp(`"${key}" is not allowed on a light clip`));
    }
    for (const key of ["assetId", "volume", "text", "style", "slot", "width", "stroke"]) {
      refused(() => run(d, patch("l1", { [key]: key === "volume" || key === "width" ? 1 : key === "slot" ? { name: "hero" } : "a" })), /update_clip: clip "l1" patch is invalid/);
    }
    refused(() => run(d, patch("l1", { type: "video" })), /"type" cannot be changed/);
  });

  it("added with what only a picture, a sound or text takes, is refused as a change to it is, not added without it", () => {
    const add = (extra: Record<string, unknown>) => run(withOverlay(), [{ op: "add_clip", trackId: "o1", clip: light("l1", 0, 60, extra) }]);
    refused(() => add({ motionBlur: 0.5 }), /add_clip: "motionBlur" is not allowed on a light clip/);
    refused(() => add({ tilt: { x: 30, y: 0 } }), /add_clip: "tilt" is not allowed on a light clip/);
    refused(() => add({ grade: {} }), /add_clip: "grade" is not allowed on a light clip/);
    // What it takes it keeps, and a field spelt out as none is still fine.
    expect(find(add({ depth: 0.5, blend: "add", mask: null }).doc, "l1")).toMatchObject({ depth: 0.5, blend: "add" });
  });

  it("takes a blend, a group, transitions and keyframes on its place, size, turn and opacity", () => {
    const d = lit();
    const set = run(d, patch("l1", {
      blend: "add",
      group: "g1",
      transitionIn: { kind: "fade", frames: 10 },
      transitionOut: { kind: "whip", frames: 6, direction: "up" },
      keyframes: { x: [{ at: 0, value: 0.2 }, { at: 30, value: 0.8 }], scale: [{ at: 0, value: 1 }], rotation: [{ at: 0, value: 10 }], opacity: [{ at: 0, value: 0 }, { at: 15, value: 1 }] },
    }));
    expect(find(set.doc, "l1")).toMatchObject({ blend: "add", group: "g1", transitionIn: { kind: "fade", frames: 10 }, transitionOut: { kind: "whip" } });
    const undone = applyOps(set.doc, prepareOps(roundTrip(set.inverse))).doc;
    expect(find(undone, "l1")).toMatchObject({ blend: "normal", group: null, transitionIn: null, transitionOut: null, keyframes: { x: [], scale: [], rotation: [], opacity: [] } });
  });

  it("takes no crossfade and no push, since it has nothing to blend from, and no crop, colour, mask, speed or volume keyframes", () => {
    const d = lit();
    // A light's speed is how fast it lives, its own field; it plays no file, so it has no clock for a speed curve.
    refused(() => run(d, patch("l1", { keyframes: { speed: [{ at: 0, value: 1 }, { at: 30, value: 2 }] } })), /only a video or audio clip takes speed keyframes/);
    refused(() => run(lit({ speed: 2 }), patch("l1", { keyframes: { speed: [{ at: 0, value: 2 }] } })), /only a video or audio clip takes speed keyframes/);
    expect(find(run(d, patch("l1", { speed: 2 })).doc, "l1").speed).toBe(2);
    refused(() => run(d, patch("l1", { transitionIn: { kind: "crossfade", frames: 10 } })), /a light takes no crossfade: it has no clip before it to blend from/);
    refused(() => run(d, patch("l1", { transitionIn: { kind: "push", frames: 10 } })), /a light takes no push: it has no clip before it to blend from/);
    refused(() => run(d, patch("l1", { transitionOut: { kind: "crossfade", frames: 10 } })), /crossfade is only an in-transition/);
    refused(() => run(d, patch("l1", { transitionOut: { kind: "push", frames: 10 } })), /push is only an in-transition/);
    refused(() => run(d, patch("l1", { keyframes: { cropLeft: [{ at: 0, value: 0.1 }] } })), /a light takes no crop keyframes/);
    refused(() => run(d, patch("l1", { keyframes: { blur: [{ at: 0, value: 4 }] } })), /only a video or image takes blur keyframes/);
    // A light has no mask, so none of its four can move.
    refused(() => run(d, patch("l1", { keyframes: { maskX: [{ at: 0, value: 0.2 }] } })), /only a video, an image, a nest or an adjustment layer takes maskX keyframes/);
    refused(() => run(d, patch("l1", { keyframes: { maskHeight: [{ at: 0, value: 0.5 }] } })), /only a video, an image, a nest or an adjustment layer takes maskHeight keyframes/);
    refused(() => run(d, patch("l1", { keyframes: { volume: [{ at: 0, value: 1 }] } })), /only a video or audio clip takes volume keyframes/);
    expect(() => prepareOps([{ op: "add_clip", trackId: "o1", clip: light("l2", 100, 30, { transitionIn: { kind: "crossfade", frames: 5 } }) as never }])).toThrow(/invalid/);
  });

  it("never has a slot, so a template leaves it as it is", () => {
    const d = lit();
    expect(slotOf(find(d, "l1"))).toBeUndefined();
    expect(() => run(d, patch("l1", { size: 2 }, { slot: null }))).not.toThrow();
    expect(find(toTemplateDoc(d), "l1")).toEqual(find(d, "l1"));
  });

  it("is moved, trimmed at its end and removed like any clip", () => {
    const d = lit({ size: 2 });
    const moved = run(d, [{ op: "move_clip", clipId: "l1", start: 30 }, { op: "trim_clip", clipId: "l1", edge: "end", to: 70 }]).doc;
    expect(find(moved, "l1")).toEqual(light("l1", 30, 40, { size: 2 }));
    const removed = run(moved, [{ op: "remove_clip", clipId: "l1" }]);
    expect(() => find(removed.doc, "l1")).toThrow();
    expect(find(applyOps(removed.doc, prepareOps(roundTrip(removed.inverse))).doc, "l1")).toEqual(find(moved, "l1"));
  });
});

describe("a light's motion through a cut", () => {
  it("runs from its start, further in by `in`, as fast as its speed, the same at any frame rate", () => {
    const clip = { start: 30, in: 0, speed: 1 };
    expect(lightTime(clip, 30, 30)).toBe(0);
    expect(lightTime(clip, 60, 30)).toBe(1);
    expect(lightTime({ start: 30 }, 60, 30)).toBe(1);
    expect(lightTime({ ...clip, in: 15 }, 30, 30)).toBe(0.5);
    expect(lightTime({ ...clip, speed: 2 }, 60, 30)).toBe(2);
    expect(lightTime({ ...clip, speed: 0 }, 90, 30)).toBe(0);
    expect(lightTime({ start: 60 }, 120, 60)).toBe(lightTime({ start: 30 }, 60, 30));
  });

  it("counts `in` in its own motion, before its speed: at its first frame it is that far in at any speed, and held still it holds there", () => {
    for (const speed of [0, 0.5, 1, 3]) expect(lightTime({ start: 30, in: 45, speed }, 30, 30), `speed ${speed}`).toBe(1.5);
    expect(lightTime({ start: 30, in: 45, speed: 0 }, 90, 30)).toBe(1.5);
    expect(lightTime({ start: 30, in: 45, speed: 0.5 }, 90, 30)).toBe(2.5);
  });

  it("a split hands the right piece the motion at the cut, and both pieces keep the whole keyframe curve", () => {
    const d = lit({ in: 5, speed: 2, keyframes: { opacity: [{ at: 0, value: 0 }, { at: 40, value: 1 }] }, transitionIn: { kind: "fade", frames: 6 }, transitionOut: { kind: "fade", frames: 6 } });
    const split = run(d, [{ op: "split_clip", clipId: "l1", at: 25, newClipId: "l2" }]);
    const left = find(split.doc, "l1");
    const right = find(split.doc, "l2");
    expect(left).toMatchObject({ start: 0, duration: 25, in: 5, transitionIn: { kind: "fade" }, transitionOut: null });
    // 25 frames at twice the speed is 50 frames further into its motion.
    expect(right).toMatchObject({ type: "light", start: 25, duration: 35, in: 55, speed: 2, seed: 7, transitionIn: null, transitionOut: { kind: "fade" } });
    expect(right.keyframes).toEqual({ opacity: [{ at: -25, value: 0 }, { at: 15, value: 1 }] });
    // The motion at any frame is what it was before the cut.
    for (const frame of [25, 26, 40, 59]) expect(lightTime(right, frame, 30)).toBe(lightTime(find(d, "l1"), frame, 30));
    expect(find(applyOps(split.doc, prepareOps(roundTrip(split.inverse))).doc, "l1")).toEqual(find(d, "l1"));
  });

  it("a piece of a split whose speed is then changed carries on from where the cut fell, as a video does", () => {
    const whole = find(lit({ light: "snow" }), "l1");
    const split = run(lit({ light: "snow" }), [{ op: "split_clip", clipId: "l1", at: 30, newClipId: "l2" }]).doc;
    for (const speed of [0.5, 0, 3]) {
      const right = find(run(split, patch("l2", { speed })).doc, "l2");
      expect(lightTime(right, 30, 30), `speed ${speed}`).toBe(lightTime(whole, 30, 30));
      expect(lightTime(right, 40, 30), `speed ${speed}`).toBeCloseTo(lightTime(whole, 30, 30) + (10 / 30) * speed);
    }
  });

  it("at a speed other than 1, a split and a start trim carry the motion as far as it went, to the nearest of its frames", () => {
    const slow = lit({ speed: 0.5 });
    const split = find(run(slow, [{ op: "split_clip", clipId: "l1", at: 25, newClipId: "l2" }]).doc, "l2");
    // 12.5 frames of its motion, to the nearest whole one.
    expect(split.in).toBe(13);
    for (let frame = 25; frame < 60; frame++) expect(Math.abs(lightTime(split, frame, 30) - lightTime(find(slow, "l1"), frame, 30))).toBeLessThanOrEqual(0.5 / 30 + 1e-12);
    const quick = lit({ speed: 2 });
    const trimmed = run(quick, [{ op: "trim_clip", clipId: "l1", edge: "start", to: 10 }]);
    expect(find(trimmed.doc, "l1")).toMatchObject({ start: 10, in: 20 });
    for (const frame of [10, 30, 59]) expect(lightTime(find(trimmed.doc, "l1"), frame, 30)).toBe(lightTime(find(quick, "l1"), frame, 30));
    expect(trimmed.inverse).toEqual([{ op: "trim_clip", clipId: "l1", edge: "start", to: 0, in: 0, expect: { start: 10, in: 20 } }]);
    // Held still, it holds the same moment however it is cut.
    const still = lit({ speed: 0, in: 9 });
    expect(find(run(still, [{ op: "trim_clip", clipId: "l1", edge: "start", to: 10 }]).doc, "l1").in).toBe(9);
    expect(find(run(still, [{ op: "split_clip", clipId: "l1", at: 25, newClipId: "l2" }]).doc, "l2").in).toBe(9);
  });

  it("a split of a light that never had an `in` gives the right piece one", () => {
    const split = run(lit(), [{ op: "split_clip", clipId: "l1", at: 20, newClipId: "l2" }]).doc;
    expect(find(split, "l1")).not.toHaveProperty("in");
    expect(find(split, "l2").in).toBe(20);
  });

  it("a start trim carries the motion and the keyframes with it, and the undo puts both back", () => {
    const d = lit({ keyframes: { x: [{ at: 0, value: 0.2 }, { at: 30, value: 0.8 }] } });
    const before = find(d, "l1");
    const trimmed = run(d, [{ op: "trim_clip", clipId: "l1", edge: "start", to: 10 }]);
    const after = find(trimmed.doc, "l1");
    expect(after).toMatchObject({ start: 10, duration: 50, in: 10, keyframes: { x: [{ at: -10, value: 0.2 }, { at: 20, value: 0.8 }] } });
    for (const frame of [10, 30, 59]) expect(lightTime(after, frame, 30)).toBe(lightTime(before, frame, 30));
    expect(trimmed.inverse).toEqual([{ op: "trim_clip", clipId: "l1", edge: "start", to: 0, in: 0, expect: { start: 10, in: 10 } }]);
    const undone = applyOps(trimmed.doc, prepareOps(roundTrip(trimmed.inverse))).doc;
    expect(find(undone, "l1")).toEqual({ ...before, in: 0 });
  });

  it("a start pulled earlier than its motion begins holds `in` at 0, and the undo still puts the old one back", () => {
    const d = run(lit({ in: 4 }), [{ op: "move_clip", clipId: "l1", start: 30 }]).doc;
    const earlier = run(d, [{ op: "trim_clip", clipId: "l1", edge: "start", to: 20 }]);
    expect(find(earlier.doc, "l1")).toMatchObject({ start: 20, duration: 70, in: 0 });
    expect(find(applyOps(earlier.doc, prepareOps(roundTrip(earlier.inverse))).doc, "l1")).toMatchObject({ start: 30, duration: 60, in: 4 });
  });

  it("a start trim may say where in its motion it starts, and an end trim may not", () => {
    const d = lit();
    expect(find(run(d, [{ op: "trim_clip", clipId: "l1", edge: "start", to: 10, in: 90 }]).doc, "l1")).toMatchObject({ start: 10, in: 90 });
    refused(() => run(d, [{ op: "trim_clip", clipId: "l1", edge: "end", to: 40, in: 3 }]), /"in" is only allowed when trimming the start/);
    expect(find(run(d, [{ op: "trim_clip", clipId: "l1", edge: "end", to: 40 }]).doc, "l1")).not.toHaveProperty("in");
  });
});

describe("a light in a nest", () => {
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

  it("is held on a video or overlay track of the nest, by the rules for a light anywhere", () => {
    const d = withOverlay();
    expect(() => run(d, [{ op: "add_clip", trackId: "o1", clip: nest(light("l1", 0, 60)) as never }])).not.toThrow();
    refused(() => run(d, [{ op: "add_clip", trackId: "o1", clip: nest(light("l1", 0, 60, { keyframes: { cropTop: [{ at: 0, value: 0.2 }] } })) as never }]), /a light takes no crop keyframes/);
  });

  it("cut at the nest's start, it starts that much further into its motion, as its keyframes do", () => {
    const d = run(withOverlay(), [{ op: "add_clip", trackId: "o1", clip: nest(light("l1", 0, 60, { in: 3, keyframes: { opacity: [{ at: 0, value: 0 }, { at: 30, value: 1 }] } }), { in: 20, duration: 40 }) as never }]).doc;
    const held = d.tracks.flatMap((t) => t.clips).find((c) => c.id === "n1") as NestClip;
    const placed = placedTracks(held).flatMap((t) => t.clips).find((c) => c.type === "light") as LightClip;
    expect(placed).toMatchObject({ start: 100, duration: 40, in: 23, keyframes: { opacity: [{ at: -20, value: 0 }, { at: 10, value: 1 }] } });
    // At twice the speed the cut is twice as far into its motion.
    const quick = run(withOverlay(), [{ op: "add_clip", trackId: "o1", clip: nest(light("l1", 0, 60, { in: 3, speed: 2 }), { in: 20, duration: 40 }) as never }]).doc;
    const quickNest = quick.tracks.flatMap((t) => t.clips).find((c) => c.id === "n1") as NestClip;
    expect(placedTracks(quickNest).flatMap((t) => t.clips).find((c) => c.type === "light")).toMatchObject({ in: 43 });
  });
});

describe("a light as agents read it", () => {
  it("is listed with its kind and colour, and in detail with every field an update_clip takes", () => {
    const plain = lit();
    expect(describeDoc(plain)).toContain("  l1  light(dust)  0.00–2.00s  #fff4dc");
    expect(describeDoc(plain, { detail: true })).toContain('  l1  light  0.00–2.00s  frames 0–60  light="dust" seed=7 color="#fff4dc"  x=0.5 y=0.5');
  });

  it("prints what is set and not neutral, the blend, the transitions and the keyframes", () => {
    const d = lit({
      light: "flare",
      color2: "#7fb4ff",
      size: 1.5,
      density: 0.8,
      speed: 0.5,
      angle: -30,
      in: 12,
      blend: "screen",
      transform: { ...DEFAULT_TRANSFORM, x: 0.3, y: 0.25, scale: 1.2, rotation: 15, opacity: 0.8 },
      transitionIn: { kind: "fade", frames: 15 },
      keyframes: { x: [{ at: 0, value: 0.3 }, { at: 60, value: 0.7, ease: "ease_out" }] },
    });
    expect(describeDoc(d, { detail: true })).toContain(
      '  l1  light  0.00–2.00s  frames 0–60  light="flare" seed=7 color="#fff4dc" color2="#7fb4ff" size=1.5 density=0.8 speed=0.5 angle=-30 in=12  x=0.3 y=0.25 scale=1.2 rotation=15 opacity=0.8 in=fade 0.50s blend=screen kf.x=0:0.3,60:0.7~ease_out',
    );
    expect(describeDoc(d)).toContain("  l1  light(flare)  0.00–2.00s  #fff4dc in=fade 0.50s blend=screen kf=x");
  });

  it("leaves out what was set back to its neutral value", () => {
    const d = run(lit(), patch("l1", { ...LIGHT_DEFAULTS, blend: "normal" })).doc;
    expect(describeDoc(d, { detail: true })).toContain('  l1  light  0.00–2.00s  frames 0–60  light="dust" seed=7 color="#fff4dc"  x=0.5 y=0.5\n');
  });
});

describe("how many motes a light has", () => {
  it("is its density's share of the most its kind draws, never more than the limit", () => {
    expect(LIMITS.lightMotes).toBe(600);
    for (const kind of LIGHT_KINDS) {
      // A leak and rays are never none: their fewest is what the kind needs to read as itself.
      expect(lightMotes({ light: kind, density: 0 }), kind).toBe(kind === "leak" ? 2 : kind === "rays" ? 3 : 0);
      expect(lightMotes({ light: kind, density: 1 }), kind).toBeLessThanOrEqual(LIMITS.lightMotes);
      expect(lightMotes({ light: kind }), kind).toBe(lightMotes({ light: kind, density: 0.5 }));
    }
    expect(lightMotes({ light: "snow", density: 1 })).toBe(LIMITS.lightMotes);
    expect(lightMotes({ light: "dust", density: 0.5 })).toBe(160);
    expect(lightMotes({ light: "bokeh", density: 0.5 })).toBe(24);
    // A flare's rings, a leak's patches and its rays are counted the same way.
    expect([0, 0.5, 1].map((density) => lightMotes({ light: "flare", density }))).toEqual([0, 5, 10]);
    expect([0, 0.5, 1].map((density) => lightMotes({ light: "leak", density }))).toEqual([2, 3, 4]);
    expect([0, 0.5, 1].map((density) => lightMotes({ light: "rays", density }))).toEqual([3, 9, 15]);
  });
});

// The ops the lane's notes give as examples, as an agent would send them, in order, to a project with one video
// track. Kept here so they cannot go stale: each is checked and applied by the real engine.
const LIGHT_EXAMPLES: OpInput[] = [
  { op: "add_track", track: { id: "lights", kind: "overlay", name: "Lights" }, index: 1 },
  {
    op: "add_clip",
    trackId: "lights",
    clip: { id: "flare1", type: "light", light: "flare", seed: 7, color: "#ffe2b8", color2: "#7fb4ff", start: 0, duration: 90, blend: "screen", transform: { x: 0.28, y: 0.3, scale: 1, rotation: 0, opacity: 1, fit: "cover" } },
  },
  {
    op: "update_clip",
    clipId: "flare1",
    patch: { keyframes: { x: [{ at: 0, value: 0.2 }, { at: 90, value: 0.8, ease: "ease_in_out" }] }, transitionIn: { kind: "fade", frames: 12 }, transitionOut: { kind: "fade", frames: 12 } },
  },
  {
    op: "add_clip",
    trackId: "lights",
    clip: { id: "leak1", type: "light", light: "leak", seed: 21, color: "#ff7a2f", color2: "#ffc46b", angle: 180, size: 1.2, speed: 1.5, start: 90, duration: 60, blend: "screen", transform: { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 0.8, fit: "cover" } },
  },
  {
    op: "add_clip",
    trackId: "lights",
    clip: { id: "snow1", type: "light", light: "snow", seed: 3, color: "#ffffff", density: 0.8, angle: 15, start: 150, duration: 150, blend: "screen", transform: { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, fit: "cover" } },
  },
  { op: "update_clip", clipId: "snow1", patch: { density: 0.3, size: 1.5, speed: 0.6 }, expect: { density: 0.8 } },
  { op: "split_clip", clipId: "snow1", at: 210, newClipId: "snow2" },
  { op: "update_clip", clipId: "snow2", patch: { light: "embers", color: "#ff7a2a", color2: "#ffb347", blend: "add" } },
];

describe("the examples in the lane's notes", () => {
  it("are taken by the engine as written, one after another, and undone whole", () => {
    const start = sampleDoc();
    const done = run(start, LIGHT_EXAMPLES);
    const lights = done.doc.tracks.find((t) => t.id === "lights")!.clips as LightClip[];
    expect(lights.map((c) => [c.id, c.light, c.start, c.duration])).toEqual([["flare1", "flare", 0, 90], ["leak1", "leak", 90, 60], ["snow1", "snow", 150, 60], ["snow2", "embers", 210, 90]]);
    expect(find(done.doc, "flare1")).toMatchObject({ transitionIn: { kind: "fade", frames: 12 }, keyframes: { x: [{ at: 0, value: 0.2 }, { at: 90, value: 0.8, ease: "ease_in_out" }] } });
    expect(find(done.doc, "snow1")).toMatchObject({ density: 0.3, size: 1.5, speed: 0.6, angle: 15 });
    // The right piece of the split carries on from the cut: 60 frames at 60% is 36 frames into its motion.
    expect(find(done.doc, "snow2")).toMatchObject({ in: 36, density: 0.3, blend: "add", color2: "#ffb347" });
    expect(applyOps(done.doc, prepareOps(roundTrip(done.inverse))).doc).toEqual(start);
  });

  it("read back as agents are shown them", () => {
    const text = describeDoc(run(sampleDoc(), LIGHT_EXAMPLES).doc, { detail: true });
    expect(text).toContain('Track lights [overlay] "Lights"');
    expect(text).toContain('  flare1  light  0.00–3.00s  frames 0–90  light="flare" seed=7 color="#ffe2b8" color2="#7fb4ff"  x=0.28 y=0.3 in=fade 0.40s out=fade 0.40s blend=screen kf.x=0:0.2,90:0.8~ease_in_out');
    expect(text).toContain('  leak1  light  3.00–5.00s  frames 90–150  light="leak" seed=21 color="#ff7a2f" color2="#ffc46b" size=1.2 speed=1.5 angle=180  x=0.5 y=0.5 opacity=0.8 blend=screen');
    expect(text).toContain('  snow2  light  7.00–10.00s  frames 210–300  light="embers" seed=3 color="#ff7a2a" color2="#ffb347" size=1.5 density=0.3 speed=0.6 angle=15 in=36  x=0.5 y=0.5 blend=add');
  });
});
