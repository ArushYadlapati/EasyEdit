import { describe as group, expect, it } from "vitest";
import { DEFAULT_TRANSFORM, OpInput, TimelineDoc, Transition, applyOps, describe, prepareOps, type Op } from "@/lib/timeline";
import type { Clip, MediaClip } from "@/lib/timeline/types";
import { docWithCaptions } from "../helpers/docs";

const video = (id: string, start: number, duration: number, extra: Record<string, unknown> = {}) =>
  ({ id, type: "video", assetId: "a", start, duration, in: 0, speed: 1, volume: 1, transform: { ...DEFAULT_TRANSFORM }, ...extra }) as Clip;
const shape = (id: string, start: number, duration: number) =>
  ({ id, type: "shape", shape: "rect", width: 200, height: 100, stroke: "#ffffff", strokeWidth: 4, dash: "solid", start, duration, transform: { ...DEFAULT_TRANSFORM } }) as Clip;
const text = (id: string, start: number, duration: number) =>
  ({ id, type: "text", start, duration, transform: { ...DEFAULT_TRANSFORM }, text: "hi", style: { fontFamily: "Inter", fontSize: 64, fontWeight: 700, color: "#fff", align: "center" } }) as Clip;
const nest = (id: string, start: number, duration: number) =>
  ({
    id, type: "nest", start, duration, in: 0, volume: 1, transform: { ...DEFAULT_TRANSFORM },
    tracks: [{ id: "nv", kind: "video", name: "Video 1", muted: false, hidden: false, locked: false, clips: [video("inner", 0, duration)] }],
  }) as Clip;
const slot = (id: string, start: number, duration: number) =>
  ({ id, type: "placeholder", start, duration, transform: { ...DEFAULT_TRANSFORM }, accepts: "visual", slot: { name: "hero_clip" } }) as Clip;

// A project with two videos that meet at a cut (c1 0 to 60, c2 60 to 120), a nest and an empty slot after them, one
// shape (s1) and one text (x1).
function doc0(): TimelineDoc {
  const d = docWithCaptions("short_9x16");
  d.tracks.push({ id: "sh", kind: "shape", name: "Shapes", muted: false, hidden: false, locked: false, clips: [] });
  return applyOps(d, [
    { op: "add_clip", trackId: "v1", clip: video("c1", 0, 60) },
    { op: "add_clip", trackId: "v1", clip: video("c2", 60, 60) },
    { op: "add_clip", trackId: "v1", clip: nest("n1", 120, 60) },
    { op: "add_clip", trackId: "v1", clip: slot("p1", 180, 60) },
    { op: "add_clip", trackId: "sh", clip: shape("s1", 0, 60) },
    { op: "add_clip", trackId: "t1", clip: text("x1", 0, 60) },
  ]).doc;
}
const run = (d: TimelineDoc, ops: unknown[]) => applyOps(d, prepareOps(ops as OpInput[]));
const patch = (clipId: string, patch: Record<string, unknown>, expect?: Record<string, unknown>) => ({ op: "update_clip", clipId, patch, ...(expect ? { expect } : {}) });
// Inverse ops are stored and sent as JSON, so an undo must still work after the trip.
const roundTrip = (inverse: Op[]): Op[] => JSON.parse(JSON.stringify(inverse));
function find(d: TimelineDoc, id: string): MediaClip {
  for (const t of d.tracks) for (const c of t.clips) if (c.id === id) return c as MediaClip;
  throw new Error(`no clip ${id}`);
}
function refused(fn: () => unknown, message: RegExp) {
  expect(fn).toThrow(expect.objectContaining({ name: "OpError", code: "INVALID", message: expect.stringMatching(message) }));
}
const line = (d: TimelineDoc, id: string) => describe(d, { detail: true }).split("\n").find((l) => l.trimStart().startsWith(`${id} `))!;

// The examples the notes for this work give: each is applied here, as written.
export const EXAMPLE_WIPE = { op: "update_clip", clipId: "c2", patch: { transitionIn: { kind: "wipe", frames: 15, direction: "right" } } };
export const EXAMPLE_WIPE_OUT = { op: "update_clip", clipId: "c2", patch: { transitionOut: { kind: "wipe", frames: 12, direction: "up", softness: 0.4, ease: "ease_in" } } };
export const EXAMPLE_IRIS = { op: "update_clip", clipId: "c2", patch: { transitionIn: { kind: "iris", frames: 18, softness: 0 } } };
export const EXAMPLE_IRIS_OUT = { op: "update_clip", clipId: "c2", patch: { transitionOut: { kind: "iris", frames: 24 } } };
export const EXAMPLE_PUSH = { op: "update_clip", clipId: "c2", patch: { transitionIn: { kind: "push", frames: 12, direction: "left" } } };
export const EXAMPLE_BLUR_CUT = { op: "update_clip", clipId: "c2", patch: { transitionIn: { kind: "blur", frames: 14, curve: [0.4, 0, 0.2, 1] } } };
const EXAMPLES = [EXAMPLE_WIPE, EXAMPLE_WIPE_OUT, EXAMPLE_IRIS, EXAMPLE_IRIS_OUT, EXAMPLE_PUSH, EXAMPLE_BLUR_CUT];

group("a wipe, an iris and a push", () => {
  it("every example in the notes is taken as written, and is what the clip then holds", () => {
    for (const example of EXAMPLES) {
      expect(OpInput.safeParse(example).success, JSON.stringify(example)).toBe(true);
      const { doc } = run(doc0(), [example]);
      expect(find(doc, "c2")).toMatchObject(example.patch);
    }
  });

  it("a wipe with its softness is set whole, undone to none through JSON, and set again by the redo", () => {
    const first = run(doc0(), [EXAMPLE_WIPE_OUT]);
    expect(find(first.doc, "c2").transitionOut).toEqual(EXAMPLE_WIPE_OUT.patch.transitionOut);
    const undo = roundTrip(first.inverse);
    expect(undo).toEqual([{ op: "update_clip", clipId: "c2", patch: { transitionOut: null }, expect: { transitionOut: EXAMPLE_WIPE_OUT.patch.transitionOut } }]);
    const undone = run(first.doc, undo);
    expect(find(undone.doc, "c2").transitionOut).toBeNull();
    const redone = run(undone.doc, roundTrip(undone.inverse));
    expect(find(redone.doc, "c2").transitionOut).toEqual(EXAMPLE_WIPE_OUT.patch.transitionOut);
  });

  it("a softness changed is the whole transition replaced, and the undo puts the old softness back", () => {
    const d = run(doc0(), [EXAMPLE_WIPE_OUT]).doc;
    const softer = { ...EXAMPLE_WIPE_OUT.patch.transitionOut, softness: 0.9 };
    const { doc, inverse } = run(d, [patch("c2", { transitionOut: softer })]);
    expect(find(doc, "c2").transitionOut).toEqual(softer);
    expect(find(run(doc, roundTrip(inverse)).doc, "c2").transitionOut).toEqual(EXAMPLE_WIPE_OUT.patch.transitionOut);
    // Left out, it is the kind's own softness, and nothing of the old one stays behind.
    const plain = { kind: "wipe", frames: 12, direction: "up" };
    expect(find(run(doc, [patch("c2", { transitionOut: plain })]).doc, "c2").transitionOut).toEqual(plain);
  });

  it("an expect guard compares the whole transition, its softness too", () => {
    const d = run(doc0(), [EXAMPLE_IRIS]).doc;
    const next = { transitionIn: { kind: "iris", frames: 18, softness: 0.5 } };
    expect(() => run(d, [patch("c2", next, { transitionIn: { kind: "iris", frames: 18 } })])).toThrow(expect.objectContaining({ code: "STALE" }));
    expect(find(run(d, [patch("c2", next, { transitionIn: EXAMPLE_IRIS.patch.transitionIn })]).doc, "c2").transitionIn).toEqual(next.transitionIn);
  });

  it("softness runs from 0 to 1, and only a wipe or an iris takes it", () => {
    const soft = (kind: string, softness: unknown) => () => run(doc0(), [patch("c2", { transitionIn: { kind, frames: 10, softness } })]);
    for (const kind of ["wipe", "iris"]) {
      for (const softness of [0, 0.15, 1]) expect(soft(kind, softness), `${kind} ${softness}`).not.toThrow();
      refused(soft(kind, -0.01), /patch is invalid/);
      refused(soft(kind, 1.01), /patch is invalid/);
      refused(soft(kind, "soft"), /patch is invalid/);
    }
    for (const kind of ["fade", "crossfade", "slide", "zoom", "whip", "dip", "spin", "blur", "flash", "push"]) {
      refused(soft(kind, 0.3), /only a wipe or an iris takes softness/);
    }
    refused(() => run(doc0(), [patch("c2", { transitionIn: { kind: "custom", frames: 10, from: {}, softness: 0.3 } })]), /only a wipe or an iris takes softness/);
  });

  it("a wipe and an iris are a way in or a way out; a push, like a crossfade, is only a way in", () => {
    for (const kind of ["wipe", "iris"]) {
      expect(find(run(doc0(), [patch("c2", { transitionOut: { kind, frames: 10 } })]).doc, "c2").transitionOut).toEqual({ kind, frames: 10 });
    }
    refused(() => run(doc0(), [patch("c2", { transitionOut: { kind: "push", frames: 10 } })]), /push is only an in-transition/);
    refused(() => run(doc0(), [patch("c2", { transitionOut: { kind: "crossfade", frames: 10 } })]), /crossfade is only an in-transition/);
    // On the nest and the empty slot too.
    for (const id of ["n1", "p1"]) {
      refused(() => run(doc0(), [patch(id, { transitionOut: { kind: "push", frames: 10 } })]), /push is only an in-transition/);
      expect(find(run(doc0(), [patch(id, { transitionIn: { kind: "push", frames: 10 } })]).doc, id).transitionIn).toEqual({ kind: "push", frames: 10 });
    }
  });

  it("a shape takes a wipe and an iris, and neither kind that needs a clip before it; text takes no transition at all", () => {
    const d = doc0();
    for (const example of [EXAMPLE_WIPE, EXAMPLE_WIPE_OUT, EXAMPLE_IRIS, EXAMPLE_IRIS_OUT]) {
      expect(find(run(d, [{ ...example, clipId: "s1" }]).doc, "s1")).toMatchObject(example.patch);
    }
    refused(() => run(d, [{ ...EXAMPLE_PUSH, clipId: "s1" }]), /a shape takes no push: it has no clip before it to blend from/);
    refused(() => run(d, [patch("s1", { transitionIn: { kind: "crossfade", frames: 10 } })]), /a shape takes no crossfade: it has no clip before it to blend from/);
    refused(() => run(d, [patch("s1", { transitionOut: { kind: "push", frames: 10 } })]), /push is only an in-transition/);
    for (const example of EXAMPLES) {
      const key = Object.keys(example.patch)[0];
      refused(() => run(d, [{ ...example, clipId: "x1" }]), new RegExp(`"${key}" is not allowed on a text clip`));
    }
  });

  it("a direction is one of the four, and the length keeps its limits", () => {
    const t = (extra: Record<string, unknown>) => () => run(doc0(), [patch("c2", { transitionIn: { kind: "wipe", frames: 10, ...extra } })]);
    for (const direction of ["left", "right", "up", "down"]) expect(t({ direction })).not.toThrow();
    refused(t({ direction: "diagonal" }), /patch is invalid/);
    refused(t({ angle: 45 }), /patch is invalid/);
    refused(() => run(doc0(), [patch("c2", { transitionIn: { kind: "iris", frames: 0 } })]), /patch is invalid/);
    for (const kind of ["wipe", "iris", "push"]) expect(Transition.safeParse({ kind, frames: 10 }).success, kind).toBe(true);
  });

  it("a split hands each half its own way in or out, softness and all", () => {
    const d = run(doc0(), [EXAMPLE_IRIS, EXAMPLE_WIPE_OUT]).doc;
    const { doc } = run(d, [{ op: "split_clip", clipId: "c2", at: 90, newClipId: "c3" }]);
    expect(find(doc, "c2").transitionIn).toEqual(EXAMPLE_IRIS.patch.transitionIn);
    expect(find(doc, "c2").transitionOut ?? null).toBeNull();
    expect(find(doc, "c3").transitionIn ?? null).toBeNull();
    expect(find(doc, "c3").transitionOut).toEqual(EXAMPLE_WIPE_OUT.patch.transitionOut);
  });

  it("get_project shows each one's kind, its direction, its softness when that is its own, and how it travels", () => {
    const shown = (transitionIn: Record<string, unknown> | null, transitionOut: Record<string, unknown> | null = null) => {
      const l = line(run(doc0(), [patch("c2", { transitionIn, transitionOut })]).doc, "c2");
      return l.slice(l.indexOf(transitionIn ? " in=" : " out=", l.indexOf(" fit=")));
    };
    expect(shown(EXAMPLE_WIPE.patch.transitionIn)).toBe(" in=wipe-right 0.50s");
    expect(shown(null, EXAMPLE_WIPE_OUT.patch.transitionOut)).toBe(' out=wipe-up{"softness":0.4}~ease_in 0.40s');
    expect(shown(EXAMPLE_IRIS.patch.transitionIn, EXAMPLE_IRIS_OUT.patch.transitionOut)).toBe(' in=iris{"softness":0} 0.60s out=iris 0.80s');
    expect(shown(EXAMPLE_PUSH.patch.transitionIn)).toBe(" in=push-left 0.40s");
    expect(shown(EXAMPLE_BLUR_CUT.patch.transitionIn)).toBe(" in=blur~curve(0.4 0 0.2 1) 0.47s");
    // A wipe and a push with no direction go left, as a slide does, and say so.
    expect(shown({ kind: "wipe", frames: 15 })).toBe(" in=wipe-left 0.50s");
    expect(shown({ kind: "push", frames: 15, curve: [0.2, 0, 0, 1] })).toBe(" in=push-left~curve(0.2 0 0 1) 0.50s");
    // The softness a wipe has when none is given is not printed; the same number set by hand is.
    expect(shown({ kind: "wipe", frames: 15, softness: 0.15 })).toBe(' in=wipe-left{"softness":0.15} 0.50s');
  });

  it("a project from before them reads as it did", () => {
    for (const old of [{ kind: "slide", frames: 12, direction: "left" }, { kind: "crossfade", frames: 12 }, { kind: "dip", frames: 12, color: "#ffffff" }]) {
      expect(Transition.parse(old)).toEqual(old);
    }
  });
});
