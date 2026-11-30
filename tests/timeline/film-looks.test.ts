import { describe, expect, it } from "vitest";
import { FILM_ADJUST_KEYS, FILM_GLOW_KEYS, FILM_LOOKS, filmLookMatch, filmLookPatch } from "@/lib/color/film-looks";
import { findClip } from "@/lib/editor/store";
import { bakeGrade, needsFinisher } from "@/lib/render/grade";
import { ADJUST_KEYS, DEFAULT_TRANSFORM, LOOK_KEYS, LOOKS, applyOps, describe as describeDoc, lookOf, prepareOps, type ColorClip, type NestClip, type Op, type OpInput, type TimelineDoc } from "@/lib/timeline";
import { sampleDoc, video } from "../editor/fixtures";

const clipOf = (d: TimelineDoc, id: string) => findClip(d, id)!.clip as ColorClip;
const run = (d: TimelineDoc, ops: OpInput[]) => applyOps(d, prepareOps(ops));
const roundTrip = (inverse: Op[]): Op[] => JSON.parse(JSON.stringify(inverse));
// A film look as an agent or the editor sends it: one update_clip whose patch is the look's. from: the look the
// picture had until then, whose own numbers the patch takes back to 0.
const lookNamed = (id: string | null) => (id === null ? null : FILM_LOOKS.find((l) => l.id === id)!);
const put = (clipId: string, id: string | null, from: string | null = null): OpInput[] => [{ op: "update_clip", clipId, patch: filmLookPatch(lookNamed(id), lookNamed(from)) }];

// The sample project with an image after its two videos, a nest of one video after that, and an adjustment layer on
// an overlay track of its own: v1 [c1, c2, i1, n1] · o1 [adj] · t1 · cap · a1.
function everyKind(): TimelineDoc {
  const nest: NestClip = {
    id: "n1", type: "nest", start: 90, duration: 30, in: 0, volume: 1, transform: { ...DEFAULT_TRANSFORM },
    tracks: [{ id: "v1", kind: "video", name: "Video 1", muted: false, hidden: false, locked: false, clips: [video("a", 0, 30)] as never }],
  };
  return run(sampleDoc(), [
    { op: "add_clip", trackId: "v1", clip: { ...video("i1", 60, 30), type: "image" } as never },
    { op: "add_clip", trackId: "v1", clip: nest },
    { op: "add_track", track: { id: "o1", kind: "overlay", name: "Overlay 1" }, index: 1 },
    { op: "add_clip", trackId: "o1", clip: { id: "adj", type: "adjustment", start: 0, duration: 60, transform: { ...DEFAULT_TRANSFORM } } },
  ]).doc;
}

describe("a film look in the ops", () => {
  it("sets only numbers a picture's adjust has, the simple looks' six among them", () => {
    for (const key of [...FILM_ADJUST_KEYS, ...FILM_GLOW_KEYS]) expect(ADJUST_KEYS).toContain(key);
    expect(FILM_ADJUST_KEYS.slice(0, LOOK_KEYS.length)).toEqual([...LOOK_KEYS]);
  });
  it("every one is taken whole, as written, by a video, an image, a nest and an adjustment layer", () => {
    for (const look of FILM_LOOKS) {
      for (const id of ["c1", "i1", "n1", "adj"]) {
        const d = run(everyKind(), put(id, look.id)).doc;
        const clip = clipOf(d, id);
        expect(clip.grade, `${look.id} on ${id}`).toEqual(filmLookPatch(look).grade);
        expect(clip.adjust, `${look.id} on ${id}`).toEqual(filmLookPatch(look).adjust);
        expect(filmLookMatch(clip.grade, clip.adjust), `${look.id} on ${id}`).toBe(look.id);
        expect(bakeGrade(clip.grade, d.luts), look.id).not.toBeNull();
        expect(needsFinisher(d), look.id).toBe(true);
      }
    }
  });
  it("is refused on a clip with no picture to grade, with nothing changed", () => {
    expect(() => run(sampleDoc(), put("x1", "film_print"))).toThrow(/is not allowed on a text clip/);
  });
  it("takes the place of the grade that was there and keeps the picture's table and its other numbers", () => {
    const start = run(sampleDoc(), [
      { op: "add_lut", lut: { id: "L1", name: "Film", size: 2, data: "A".repeat(32) } },
      { op: "update_clip", clipId: "c1", patch: { adjust: { blur: 3, sharpen: 0.4, brightness: 0.2 }, grade: { gamma: { x: 0.3, y: 0.3, level: 0.5 }, curveR: [{ x: 0, y: 0.3 }, { x: 1, y: 1 }], colors: { purple: { hue: 40 } }, lut: "L1", lutAmount: 0.6 } } },
    ]).doc;
    const look = FILM_LOOKS.find((l) => l.id === "faded_matte")!;
    const after = clipOf(run(start, put("c1", look.id)).doc, "c1");
    expect(after.grade).toEqual({ ...filmLookPatch(look).grade, lut: "L1", lutAmount: 0.6 });
    expect(after.grade?.gamma).toEqual({ x: 0, y: 0, level: 0 });
    expect(after.grade?.curveR).toEqual([]);
    expect(after.grade?.colors?.purple).toBeUndefined();
    // Its blur, sharpening and brightness are its own: the look sets only its saturation.
    expect(after.adjust).toEqual({ blur: 3, sharpen: 0.4, brightness: 0.2, saturation: -0.12 });
  });
  it("one look in place of another, sent with the first one's name, leaves nothing of the first behind", () => {
    const golden = run(sampleDoc(), put("c1", "golden_hour")).doc;
    const then = clipOf(run(golden, put("c1", "bleach_bypass", "golden_hour")).doc, "c1");
    const alone = clipOf(run(sampleDoc(), put("c1", "bleach_bypass")).doc, "c1");
    expect(then.grade).toEqual(alone.grade);
    // Golden hour's own numbers are back at 0, where bleach bypass sets none of its own.
    expect(then.adjust).toEqual({ ...alone.adjust, vignette: 0, glow: 0, glowSpread: 0, glowThreshold: 0 });
    expect(filmLookMatch(then.grade, then.adjust)).toBe("bleach_bypass");
    // Sent alone, a look's patch sets only its own numbers, so the first look's others stay on.
    const kept = clipOf(run(golden, put("c1", "bleach_bypass")).doc, "c1");
    expect(kept.adjust).toEqual({ saturation: -0.4, vignette: 0.12, grain: 0.12, glow: 0.2, glowSpread: 0.6, glowThreshold: 0.65 });
    expect(kept.grade).toEqual(alone.grade);
  });
  it("is undone to the picture as it was through a saved undo, and redone", () => {
    const set = run(sampleDoc(), put("c1", "teal_orange"));
    const undone = applyOps(set.doc, roundTrip(set.inverse));
    const back = clipOf(undone.doc, "c1");
    expect(bakeGrade(back.grade, undefined)).toBeNull();
    expect(filmLookMatch(back.grade, back.adjust)).toBe("none");
    expect(Object.values(back.adjust ?? {}).every((value) => value === 0)).toBe(true);
    expect(clipOf(applyOps(undone.doc, roundTrip(undone.inverse)).doc, "c1")).toEqual(clipOf(set.doc, "c1"));
  });
  it("is taken off by the same change with nothing on, which names the look to take its numbers off too", () => {
    const on = run(sampleDoc(), put("c1", "warm_film")).doc;
    const off = clipOf(run(on, put("c1", null, "warm_film")).doc, "c1");
    expect(filmLookMatch(off.grade, off.adjust)).toBe("none");
    expect(bakeGrade(off.grade, undefined)).toBeNull();
    expect(off.adjust).toEqual({ grain: 0, glow: 0, glowSpread: 0, glowThreshold: 0 });
    expect(needsFinisher(run(on, put("c1", null, "warm_film")).doc)).toBe(false);
    // Without the look's name only the grade goes: its grain and glow stay, and still need the card.
    const graded = run(on, put("c1", null)).doc;
    expect(clipOf(graded, "c1").adjust).toEqual(clipOf(on, "c1").adjust);
    expect(needsFinisher(graded)).toBe(true);
  });
  it("is listed for agents as the grade and the numbers it set, which can be sent back", () => {
    const d = run(sampleDoc(), put("c1", "film_print")).doc;
    const line = describeDoc(d, { detail: true }).split("\n").find((l) => l.includes("c1"))!;
    expect(line).toContain('adjust={"grain":0.1}');
    expect(line).toContain('grade={"lift":{"x":');
    expect(line).toContain('"colors":{"red":{"hue":4,"saturation":0.08,"lightness":-0.08},"orange":{"saturation":0.08}');
    const printed = JSON.parse(line.match(/ grade=(\{.*\}\}\})/)![1]);
    const copy = clipOf(run(sampleDoc(), [{ op: "update_clip", clipId: "c2", patch: { grade: printed, adjust: { grain: 0.1 } } }]).doc, "c2");
    expect(filmLookMatch(copy.grade, copy.adjust)).toBe("film_print");
  });
  it("leaves the simple look menu saying what the six colour numbers now are", () => {
    // A film look that sets none of the six leaves them at none; one that sets some is no simple look's.
    expect(lookOf(clipOf(run(sampleDoc(), put("c1", "teal_orange")).doc, "c1").adjust)).toBe("none");
    expect(lookOf(clipOf(run(sampleDoc(), put("c1", "bleach_bypass")).doc, "c1").adjust)).toBeNull();
    // A simple look picked afterwards changes those six: a film look that sets none of them is still that look, and
    // one that sets some of them is no longer.
    const vivid = LOOKS.find((l) => l.id === "vivid")!;
    const after = (id: string) => clipOf(run(run(sampleDoc(), put("c1", id)).doc, [{ op: "update_clip", clipId: "c1", patch: { adjust: vivid.adjust } }]).doc, "c1");
    expect(filmLookMatch(after("teal_orange").grade, after("teal_orange").adjust)).toBe("teal_orange");
    expect(filmLookMatch(after("bleach_bypass").grade, after("bleach_bypass").adjust)).toBeNull();
    // And a simple look picked before a film look that sets none of the six is still there after it.
    const warm = LOOKS.find((l) => l.id === "warm")!;
    const warmFirst = run(sampleDoc(), [{ op: "update_clip", clipId: "c1", patch: { adjust: warm.adjust } }]).doc;
    expect(lookOf(clipOf(run(warmFirst, put("c1", "teal_orange")).doc, "c1").adjust)).toBe("warm");
  });
});
