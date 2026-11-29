import { describe, expect, it } from "vitest";
import { FILM_ADJUST_KEYS, FILM_GLOW_KEYS, FILM_LOOKS, filmLookMatch, filmLookPatch } from "@/lib/color/film-looks";
import { findClip } from "@/lib/editor/store";
import { bakeGrade, needsFinisher } from "@/lib/render/grade";
import { ADJUST_KEYS, DEFAULT_TRANSFORM, LOOK_KEYS, LOOKS, applyOps, describe as describeDoc, lookOf, prepareOps, type ColorClip, type NestClip, type Op, type OpInput, type TimelineDoc } from "@/lib/timeline";
import { sampleDoc, video } from "../editor/fixtures";

const clipOf = (d: TimelineDoc, id: string) => findClip(d, id)!.clip as ColorClip;
const run = (d: TimelineDoc, ops: OpInput[]) => applyOps(d, prepareOps(ops));
const roundTrip = (inverse: Op[]): Op[] => JSON.parse(JSON.stringify(inverse));
// A film look as an agent or the editor sends it: one update_clip whose patch is the look's.
const put = (clipId: string, id: string | null): OpInput[] => [{ op: "update_clip", clipId, patch: filmLookPatch(id === null ? null : FILM_LOOKS.find((l) => l.id === id)!) }];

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
    // Its blur and sharpening are not a look's; its brightness is one of the six a look sets.
    expect(after.adjust).toEqual({ blur: 3, sharpen: 0.4, ...filmLookPatch(look).adjust });
    expect(after.adjust?.brightness).toBe(0);
  });
  it("one look after another leaves nothing of the first behind that shows", () => {
    const golden = run(sampleDoc(), put("c1", "golden_hour")).doc;
    const then = clipOf(run(golden, put("c1", "bleach_bypass")).doc, "c1");
    const alone = clipOf(run(sampleDoc(), put("c1", "bleach_bypass")).doc, "c1");
    expect(then.grade).toEqual(alone.grade);
    // The glow is off; how it was shaped stays behind, which switches nothing on and is no part of the next look.
    expect(then.adjust).toEqual({ ...alone.adjust, glowSpread: filmLookPatch(FILM_LOOKS.find((l) => l.id === "golden_hour")!).adjust.glowSpread, glowThreshold: filmLookPatch(FILM_LOOKS.find((l) => l.id === "golden_hour")!).adjust.glowThreshold });
    expect(then.adjust?.glow).toBe(0);
    expect(filmLookMatch(then.grade, then.adjust)).toBe("bleach_bypass");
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
  it("is taken off by the same change with nothing on", () => {
    const on = run(sampleDoc(), put("c1", "warm_film")).doc;
    const off = clipOf(run(on, put("c1", null)).doc, "c1");
    expect(filmLookMatch(off.grade, off.adjust)).toBe("none");
    expect(bakeGrade(off.grade, undefined)).toBeNull();
    expect(off.adjust?.glow).toBe(0);
    expect(needsFinisher(run(on, put("c1", null)).doc)).toBe(false);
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
    // And a simple look picked afterwards changes those six, so the picture is no longer the film look's.
    const vivid = LOOKS.find((l) => l.id === "vivid")!;
    const both = clipOf(run(run(sampleDoc(), put("c1", "teal_orange")).doc, [{ op: "update_clip", clipId: "c1", patch: { adjust: vivid.adjust } }]).doc, "c1");
    expect(filmLookMatch(both.grade, both.adjust)).toBeNull();
  });
});
