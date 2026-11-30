import { describe as group, expect, it } from "vitest";
import { LIMITS } from "@/lib/limits";
import { DEFAULT_TRANSFORM, OpInput, TimelineDoc, Transition, applyOps, describe, prepareOps, type Op } from "@/lib/timeline";
import type { Clip, MediaClip } from "@/lib/timeline/types";
import { docWithCaptions } from "../helpers/docs";

const video = (id: string, start: number, duration: number, extra: Record<string, unknown> = {}) =>
  ({ id, type: "video", assetId: "a", start, duration, in: 0, speed: 1, volume: 1, transform: { ...DEFAULT_TRANSFORM }, ...extra }) as Clip;
const shape = (id: string, start: number, duration: number) =>
  ({ id, type: "shape", shape: "rect", width: 200, height: 100, stroke: "#ffffff", strokeWidth: 4, dash: "solid", start, duration, transform: { ...DEFAULT_TRANSFORM } }) as Clip;
const text = (id: string, start: number, duration: number) =>
  ({ id, type: "text", start, duration, transform: { ...DEFAULT_TRANSFORM }, text: "hi", style: { fontFamily: "Inter", fontSize: 64, fontWeight: 700, color: "#fff", align: "center" } }) as Clip;

// A project with one video (c1), one shape (s1) and one text (x1).
function doc0(): TimelineDoc {
  const d = docWithCaptions("short_9x16");
  d.tracks.push({ id: "sh", kind: "shape", name: "Shapes", muted: false, hidden: false, locked: false, clips: [] });
  return applyOps(d, [
    { op: "add_clip", trackId: "v1", clip: video("c1", 0, 60) },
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
export const EXAMPLE_CUSTOM_IN = { op: "update_clip", clipId: "c1", patch: { transitionIn: { kind: "custom", frames: 12, from: { x: 0.25, scale: 1.4, rotation: -8, opacity: 0, blur: 30 } } } };
export const EXAMPLE_CUSTOM_OUT = { op: "update_clip", clipId: "c1", patch: { transitionOut: { kind: "custom", frames: 10, from: { y: -0.3, opacity: 0 }, curve: [0.6, 0, 0.9, 0.4] } } };
export const EXAMPLE_EASED_SLIDE = { op: "update_clip", clipId: "c1", patch: { transitionIn: { kind: "slide", frames: 14, direction: "up", ease: "ease_in_out" } } };
export const EXAMPLE_SPIN = { op: "update_clip", clipId: "c1", patch: { transitionIn: { kind: "spin", frames: 12 }, transitionOut: { kind: "spin", frames: 12, direction: "left" } } };
export const EXAMPLE_BLUR = { op: "update_clip", clipId: "c1", patch: { transitionIn: { kind: "blur", frames: 18 } } };
export const EXAMPLE_FLASH = { op: "update_clip", clipId: "c1", patch: { transitionIn: { kind: "flash", frames: 6 } } };

group("a transition's ease, curve and new kinds", () => {
  it("every example in the notes is taken as written, and is what the clip then holds", () => {
    for (const example of [EXAMPLE_CUSTOM_IN, EXAMPLE_CUSTOM_OUT, EXAMPLE_EASED_SLIDE, EXAMPLE_SPIN, EXAMPLE_BLUR, EXAMPLE_FLASH]) {
      expect(OpInput.safeParse(example).success, JSON.stringify(example)).toBe(true);
      const { doc } = run(doc0(), [example]);
      expect(find(doc, "c1")).toMatchObject(example.patch);
    }
  });

  it("a custom transition is set whole, undone to none through JSON, and set again by the redo", () => {
    const d = doc0();
    const first = run(d, [EXAMPLE_CUSTOM_IN]);
    expect(find(first.doc, "c1").transitionIn).toEqual(EXAMPLE_CUSTOM_IN.patch.transitionIn);
    const undo = roundTrip(first.inverse);
    expect(undo).toEqual([{ op: "update_clip", clipId: "c1", patch: { transitionIn: null }, expect: { transitionIn: EXAMPLE_CUSTOM_IN.patch.transitionIn } }]);
    const undone = run(first.doc, undo);
    expect(find(undone.doc, "c1").transitionIn).toBeNull();
    const redone = run(undone.doc, roundTrip(undone.inverse));
    expect(find(redone.doc, "c1").transitionIn).toEqual(EXAMPLE_CUSTOM_IN.patch.transitionIn);
  });

  it("a new one replaces the old whole: nothing of a custom one's far end or curve is left on the fade that follows it", () => {
    const d = run(doc0(), [EXAMPLE_CUSTOM_OUT]).doc;
    const { doc, inverse } = run(d, [patch("c1", { transitionOut: { kind: "fade", frames: 8 } })]);
    expect(find(doc, "c1").transitionOut).toEqual({ kind: "fade", frames: 8 });
    expect(find(run(doc, roundTrip(inverse)).doc, "c1").transitionOut).toEqual(EXAMPLE_CUSTOM_OUT.patch.transitionOut);
  });

  it("an expect guard compares the whole transition, its ease and far end too", () => {
    const d = run(doc0(), [EXAMPLE_EASED_SLIDE]).doc;
    const next = { transitionIn: { kind: "slide", frames: 14, direction: "up", ease: "ease_out" } };
    expect(() => run(d, [patch("c1", next, { transitionIn: { kind: "slide", frames: 14, direction: "up" } })])).toThrow(expect.objectContaining({ code: "STALE" }));
    expect(find(run(d, [patch("c1", next, { transitionIn: EXAMPLE_EASED_SLIDE.patch.transitionIn })]).doc, "c1").transitionIn).toEqual(next.transitionIn);
  });

  it("what get_project says of a transition holds as an expect: a spin's way round, and a direction or colour its kind takes when it has none", () => {
    const stale = expect.objectContaining({ code: "STALE" });
    const off = { transitionIn: null };
    // A spin that turns clockwise, written with a direction that says so, is said as a spin.
    const spun = run(doc0(), [patch("c1", { transitionIn: { kind: "spin", frames: 10, direction: "right" } })]).doc;
    expect(line(spun, "c1")).toContain(" in=spin 0.33s");
    expect(() => run(spun, [patch("c1", off, { transitionIn: { kind: "spin", frames: 10 } })])).not.toThrow();
    expect(() => run(spun, [patch("c1", off, { transitionIn: { kind: "spin", frames: 10, direction: "left" } })])).toThrow(stale);
    // A wipe and a push with no direction are said going left, and a dip with no colour going through black.
    for (const kind of ["wipe", "push", "slide", "whip"]) {
      const d = run(doc0(), [{ op: "add_clip", trackId: "v1", clip: video("c0", 60, 60) }, patch("c0", { transitionIn: { kind, frames: 10 } })]).doc;
      expect(line(d, "c0"), kind).toContain(` in=${kind}-left 0.33s`);
      expect(() => run(d, [patch("c0", off, { transitionIn: { kind, frames: 10, direction: "left" } })]), kind).not.toThrow();
      expect(() => run(d, [patch("c0", off, { transitionIn: { kind, frames: 10, direction: "right" } })]), kind).toThrow(stale);
    }
    const dipped = run(doc0(), [patch("c1", { transitionIn: { kind: "dip", frames: 10 } })]).doc;
    expect(line(dipped, "c1")).toContain(" in=dip-#000000 0.33s");
    expect(() => run(dipped, [patch("c1", off, { transitionIn: { kind: "dip", frames: 10, color: "#000000" } })])).not.toThrow();
    expect(() => run(dipped, [patch("c1", off, { transitionIn: { kind: "dip", frames: 10, color: "#ffffff" } })])).toThrow(stale);
  });

  it("a custom transition needs its far end, and no other kind takes one", () => {
    refused(() => run(doc0(), [patch("c1", { transitionIn: { kind: "custom", frames: 10 } })]), /a custom transition needs from/);
    refused(() => run(doc0(), [patch("c1", { transitionIn: { kind: "fade", frames: 10, from: { opacity: 0 } } })]), /only a custom transition takes from/);
    // Nothing set in it is a transition that changes nothing, which is allowed.
    expect(find(run(doc0(), [patch("c1", { transitionIn: { kind: "custom", frames: 10, from: {} } })]).doc, "c1").transitionIn).toEqual({ kind: "custom", frames: 10, from: {} });
  });

  it("each part of the far end stays in its range, and a part it does not have is refused", () => {
    const from = (part: Record<string, unknown>) => () => run(doc0(), [patch("c1", { transitionIn: { kind: "custom", frames: 10, from: part } })]);
    for (const [key, low, high] of [["x", -2, 2], ["y", -2, 2], ["scale", 0, 8], ["rotation", -720, 720], ["opacity", 0, 1], ["blur", 0, 200]] as const) {
      expect(from({ [key]: low }), `${key} ${low}`).not.toThrow();
      expect(from({ [key]: high }), `${key} ${high}`).not.toThrow();
      refused(from({ [key]: low - 0.01 }), /patch is invalid/);
      refused(from({ [key]: high + 0.01 }), /patch is invalid/);
    }
    refused(from({ skew: 1 }), /patch is invalid/);
    refused(from({ x: "0.5" }), /patch is invalid/);
  });

  it("an ease is one of the eases, a curve is four numbers with time kept between 0 and 1, and the length keeps its limits", () => {
    const t = (extra: Record<string, unknown>) => () => run(doc0(), [patch("c1", { transitionIn: { kind: "fade", frames: 10, ...extra } })]);
    for (const ease of ["linear", "ease_in", "ease_out", "ease_in_out", "hold"]) expect(t({ ease })).not.toThrow();
    refused(t({ ease: "bounce" }), /patch is invalid/);
    expect(t({ curve: [0.4, -0.5, 0.2, 1.6] })).not.toThrow();
    refused(t({ curve: [1.2, 0, 0.2, 1] }), /patch is invalid/);
    refused(t({ curve: [0.4, 0, 0.2] }), /patch is invalid/);
    refused(() => run(doc0(), [patch("c1", { transitionIn: { kind: "spin", frames: LIMITS.effectFramesMax + 1 } })]), /patch is invalid/);
    refused(() => run(doc0(), [patch("c1", { transitionIn: { kind: "swirl", frames: 10 } })]), /patch is invalid/);
  });

  it("a shape takes them as a video does, text takes no transition at all, and none of them is a crossfade's way out", () => {
    const d = doc0();
    for (const example of [EXAMPLE_CUSTOM_IN, EXAMPLE_SPIN, EXAMPLE_BLUR, EXAMPLE_FLASH]) {
      expect(find(run(d, [{ ...example, clipId: "s1" }]).doc, "s1")).toMatchObject(example.patch);
      refused(() => run(d, [{ ...example, clipId: "x1" }]), /"transitionIn" is not allowed on a text clip/);
    }
    for (const kind of ["spin", "blur", "flash"]) expect(Transition.safeParse({ kind, frames: 10 }).success).toBe(true);
    refused(() => run(d, [patch("c1", { transitionOut: { kind: "crossfade", frames: 10, ease: "ease_in" } })]), /crossfade is only an in-transition/);
  });

  it("a split hands each half its own way in or out, whatever its kind", () => {
    const d = run(doc0(), [EXAMPLE_CUSTOM_IN, EXAMPLE_CUSTOM_OUT]).doc;
    const { doc } = run(d, [{ op: "split_clip", clipId: "c1", at: 30, newClipId: "c2" }]);
    expect(find(doc, "c1").transitionIn).toEqual(EXAMPLE_CUSTOM_IN.patch.transitionIn);
    expect(find(doc, "c1").transitionOut ?? null).toBeNull();
    expect(find(doc, "c2").transitionIn ?? null).toBeNull();
    expect(find(doc, "c2").transitionOut).toEqual(EXAMPLE_CUSTOM_OUT.patch.transitionOut);
  });

  it("get_project shows each one's kind, what it is set to and how it travels", () => {
    const shown = (transitionIn: Record<string, unknown>, transitionOut: Record<string, unknown> | null = null) => {
      const l = line(run(doc0(), [patch("c1", { transitionIn, transitionOut })]).doc, "c1");
      return l.slice(l.indexOf(" in=", l.indexOf(" fit=")));
    };
    expect(shown(EXAMPLE_CUSTOM_IN.patch.transitionIn)).toBe(' in=custom{"x":0.25,"scale":1.4,"rotation":-8,"opacity":0,"blur":30} 0.40s');
    expect(shown({ kind: "fade", frames: 15 }, EXAMPLE_CUSTOM_OUT.patch.transitionOut)).toBe(' in=fade 0.50s out=custom{"y":-0.3,"opacity":0}~curve(0.6 0 0.9 0.4) 0.33s');
    expect(shown(EXAMPLE_EASED_SLIDE.patch.transitionIn)).toBe(" in=slide-up~ease_in_out 0.47s");
    expect(shown(EXAMPLE_SPIN.patch.transitionIn, EXAMPLE_SPIN.patch.transitionOut)).toBe(" in=spin 0.40s out=spin-left 0.40s");
    expect(shown(EXAMPLE_BLUR.patch.transitionIn)).toBe(" in=blur 0.60s");
    expect(shown(EXAMPLE_FLASH.patch.transitionIn, { kind: "flash", frames: 6, color: "#ffd9a0", ease: "linear" })).toBe(" in=flash-#ffffff 0.20s out=flash-#ffd9a0~linear 0.20s");
    // A curve wins over an ease, so it is the one shown.
    expect(shown({ kind: "zoom", frames: 15, ease: "ease_in", curve: [0.2, 0, 0, 1] })).toBe(" in=zoom~curve(0.2 0 0 1) 0.50s");
    // Without the detail, the kinds alone.
    const brief = describe(run(doc0(), [EXAMPLE_CUSTOM_IN]).doc).split("\n").find((l) => l.trimStart().startsWith("c1 "))!;
    expect(brief).toContain(' in=custom{"x":0.25,"scale":1.4,"rotation":-8,"opacity":0,"blur":30} 0.40s');
  });

  it("a project from before them reads and draws as it did: an old transition has no ease, curve or far end", () => {
    const old = { kind: "slide", frames: 12, direction: "left" };
    expect(Transition.parse(old)).toEqual(old);
    expect(line(run(doc0(), [patch("c1", { transitionIn: old })]).doc, "c1")).toContain(" in=slide-left 0.40s");
  });
});
