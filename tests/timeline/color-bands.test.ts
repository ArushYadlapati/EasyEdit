import { describe, expect, it } from "vitest";
import { BANDS, bandValue } from "@/lib/color/grade";
import { sectionChanges } from "@/lib/editor/inspector-folds";
import { findClip } from "@/lib/editor/store";
import { bakeGrade, needsFinisher } from "@/lib/render/grade";
import { ColorBands, DEFAULT_TRANSFORM, applyOps, describe as describeDoc, prepareOps, type ColorClip, type MediaClip, type NestClip, type Op, type OpInput, type TimelineDoc } from "@/lib/timeline";
import { sampleDoc, video } from "../editor/fixtures";

const c1 = (d: TimelineDoc) => findClip(d, "c1")!.clip as MediaClip;
const colorsOf = (d: TimelineDoc, id: string) => (findClip(d, id)!.clip as ColorClip).grade?.colors;
const run = (d: TimelineDoc, ops: OpInput[]) => applyOps(d, prepareOps(ops));
const patch = (clipId: string, p: Record<string, unknown>, expect?: Record<string, unknown>): OpInput[] => [{ op: "update_clip", clipId, patch: p, ...(expect && { expect }) } as OpInput];
const roundTrip = (inverse: Op[]): Op[] => JSON.parse(JSON.stringify(inverse));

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

// What an agent might send, each applied below as it is written here.
const COLOR_EXAMPLES: Record<string, OpInput[]> = {
  // A sky made deeper: the blues a little darker and richer, and turned a touch towards aqua.
  deeperSky: [{ op: "update_clip", clipId: "c1", patch: { grade: { colors: { blue: { hue: -8, saturation: 0.25, lightness: -0.2 }, aqua: { saturation: 0.15, lightness: -0.1 } } } } }],
  // Skin kept warm while the greens round it are quietened.
  quietGreens: [{ op: "update_clip", clipId: "c1", patch: { grade: { colors: { orange: { saturation: 0.1 }, green: { hue: -10, saturation: -0.4 }, yellow: { saturation: -0.2 } } } } }],
  // Only the reds keep their colour: every other colour is taken down to grey.
  onlyRed: [{ op: "update_clip", clipId: "c2", patch: { grade: { colors: { orange: { saturation: -1 }, yellow: { saturation: -1 }, green: { saturation: -1 }, aqua: { saturation: -1 }, blue: { saturation: -1 }, purple: { saturation: -1 }, magenta: { saturation: -1 } } } } }],
  // The same change for every picture under an adjustment layer.
  overEverything: [{ op: "update_clip", clipId: "adj", patch: { grade: { colors: { blue: { hue: -15, saturation: 0.2 }, orange: { saturation: 0.2 }, green: { saturation: -0.3 } } } } }],
  // The colours are one value: this takes c1's quietened greens off and leaves only a warmer yellow.
  replaced: [{ op: "update_clip", clipId: "c1", patch: { grade: { colors: { yellow: { hue: -12 } } } } }],
  // With a curve beside it, in one change: a wheel, a curve and the colours are each a part of the grade.
  withCurve: [{ op: "update_clip", clipId: "n1", patch: { grade: { curve: [{ x: 0, y: 0.04 }, { x: 0.5, y: 0.52 }, { x: 1, y: 0.97 }], colors: { red: { saturation: 0.15, lightness: -0.1 } } } } }],
  // Off again.
  off: [{ op: "update_clip", clipId: "c2", patch: { grade: { colors: {} } } }],
};

describe("a grade's colours in the ops", () => {
  const sky = { blue: { hue: -20, saturation: 0.3 }, aqua: { lightness: -0.25 } };

  it("are the eight the plain maths works with, each with a hue, a saturation and a lightness", () => {
    expect(Object.keys(ColorBands.shape)).toEqual([...BANDS]);
    expect(Object.keys(ColorBands.shape.red.unwrap().shape)).toEqual(["hue", "saturation", "lightness"]);
  });
  it("are set whole, on a video, an image, a nest and an adjustment layer, and keep the grade's other parts", () => {
    for (const id of ["c1", "i1", "n1", "adj"]) expect(colorsOf(run(everyKind(), patch(id, { grade: { colors: sky } })).doc, id)).toEqual(sky);
    const wheel = { x: 0.2, y: 0.1, level: 0 };
    const both = run(run(sampleDoc(), patch("c1", { grade: { lift: wheel } })).doc, patch("c1", { grade: { colors: sky } })).doc;
    expect(c1(both).grade).toEqual({ lift: wheel, colors: sky });
  });
  it("are one value: a second set replaces the first, it does not join it", () => {
    const first = run(sampleDoc(), patch("c1", { grade: { colors: sky } })).doc;
    const second = run(first, patch("c1", { grade: { colors: { red: { saturation: -0.5 } } } }));
    expect(c1(second.doc).grade?.colors).toEqual({ red: { saturation: -0.5 } });
    // And the undo puts the whole first set back.
    expect(c1(applyOps(second.doc, roundTrip(second.inverse)).doc).grade?.colors).toEqual(sky);
  });
  it("stay in range: a hue within 60 degrees either way, a saturation and a lightness within 1", () => {
    const d = sampleDoc();
    const set = (colors: unknown) => () => run(d, patch("c1", { grade: { colors } }));
    expect(set({ red: { hue: 61 } })).toThrow(/grade\.colors\.red\.hue/);
    expect(set({ red: { hue: -60.5 } })).toThrow(/grade\.colors\.red\.hue/);
    expect(set({ green: { saturation: 1.1 } })).toThrow(/grade\.colors\.green\.saturation/);
    expect(set({ green: { saturation: -1.1 } })).toThrow(/saturation/);
    expect(set({ magenta: { lightness: -1.2 } })).toThrow(/grade\.colors\.magenta\.lightness/);
    expect(set({ magenta: { lightness: 2 } })).toThrow(/lightness/);
    expect(set({ red: { hue: 60, saturation: 1, lightness: -1 }, purple: { hue: -60, saturation: -1, lightness: 1 } })).not.toThrow();
    // A colour that is not one of the eight, a number a colour does not have, and a list in place of the eight.
    expect(set({ teal: { hue: 10 } })).toThrow(/grade\.colors/);
    expect(set({ cyan: { hue: 10 } })).toThrow(/grade\.colors/);
    expect(set({ blue: { luminance: 0.2 } })).toThrow(/grade\.colors\.blue/);
    expect(set({ blue: 0.2 })).toThrow(/grade\.colors\.blue/);
    expect(set([{ hue: 10 }])).toThrow(/grade\.colors/);
    expect(set(null)).toThrow(/grade\.colors/);
  });
  it("are refused on a clip with no picture of its own to grade", () => {
    const d = sampleDoc();
    d.tracks[3].clips = [video("m1", 0, 30, { type: "audio" })];
    expect(() => run(d, patch("x1", { grade: { colors: sky } }))).toThrow(/"grade" is not allowed on a text clip/);
    expect(() => run(d, patch("m1", { grade: { colors: sky } }))).toThrow(/"grade" is not allowed on an audio clip/);
  });
  it("the first set is undone to none through a saved undo, and redone", () => {
    const set = run(sampleDoc(), patch("c1", { grade: { colors: sky } }));
    expect(c1(sampleDoc()).grade).toBeUndefined();
    const undone = applyOps(set.doc, roundTrip(set.inverse));
    expect(c1(undone.doc).grade).toEqual({ colors: {} });
    expect(bakeGrade(c1(undone.doc).grade, undefined)).toBeNull();
    expect(c1(applyOps(undone.doc, roundTrip(undone.inverse)).doc).grade).toEqual({ colors: sky });
  });
  it("an expect guards them whole, and colours never set count as none", () => {
    const guarded = patch("c1", { grade: { colors: sky } }, { grade: { colors: {} } });
    const after = run(sampleDoc(), guarded).doc;
    expect(c1(after).grade?.colors).toEqual(sky);
    // The same change again finds colours it did not expect.
    expect(() => run(after, guarded)).toThrow();
    expect(() => run(after, patch("c1", { grade: { colors: {} } }, { grade: { colors: sky } }))).not.toThrow();
    expect(() => run(after, patch("c1", { grade: { colors: {} } }, { grade: { colors: { blue: { hue: -20 } } } }))).toThrow();
  });
  it("an expect copied from what get_project prints holds, though the colours were sent with numbers at 0", () => {
    const sent = { blue: { hue: -20, lightness: 0 }, red: { hue: 0 }, green: {} };
    const d = run(sampleDoc(), patch("c1", { grade: { colors: sent } })).doc;
    const printed = JSON.parse(describeDoc(d, { detail: true }).match(/grade=(\{.*?\}\}\})/)![1]);
    expect(printed).toEqual({ colors: { blue: { hue: -20 } } });
    expect(c1(run(d, patch("c1", { grade: { colors: {} } }, { grade: printed })).doc).grade?.colors).toEqual({});
    // A number at 0 is no number, either way round; a number that is not at 0 still has to be there.
    expect(() => run(d, patch("c1", { grade: { colors: {} } }, { grade: { colors: { blue: { hue: -20, saturation: 0 }, aqua: {} } } }))).not.toThrow();
    expect(() => run(d, patch("c1", { grade: { colors: {} } }, { grade: { colors: { blue: { hue: -20, saturation: 0.1 } } } }))).toThrow(/changed since/);
    expect(() => run(d, patch("c1", { grade: { colors: {} } }, { grade: { colors: {} } }))).toThrow(/changed since/);
  });
  it("are listed for agents as a patch takes them: only the colours and numbers that change the picture", () => {
    expect(describeDoc(sampleDoc(), { detail: true })).not.toMatch(/grade|colors/);
    const d = run(sampleDoc(), patch("c1", { grade: { colors: { blue: { hue: -20, saturation: 0.3, lightness: 0 }, aqua: { lightness: -0.25 }, red: { hue: 0 }, green: {} } } })).doc;
    expect(describeDoc(d, { detail: true })).toContain('grade={"colors":{"aqua":{"lightness":-0.25},"blue":{"hue":-20,"saturation":0.3}}}');
    // Between the curves and the table, which is the order they are worked in.
    const whole = run(d, [{ op: "add_lut", lut: { id: "L1", name: "Film", size: 2, data: "A".repeat(32) } }, ...patch("c1", { grade: { curve: [{ x: 0, y: 0.1 }, { x: 1, y: 1 }], lut: "L1" } })]).doc;
    expect(describeDoc(whole, { detail: true })).toContain('grade={"curve":[{"x":0,"y":0.1},{"x":1,"y":1}],"colors":{"aqua":{"lightness":-0.25},"blue":{"hue":-20,"saturation":0.3}},"lut":"L1"}');
    // Colours that are all at 0 are not a grade.
    const none = run(sampleDoc(), patch("c1", { grade: { colors: { red: { hue: 0 }, blue: {} } } })).doc;
    expect(describeDoc(none, { detail: true })).not.toMatch(/grade|colors/);
    // What is printed can be sent straight back.
    const printed = JSON.parse(describeDoc(d, { detail: true }).match(/grade=(\{.*?\}\}\})/)![1]);
    expect(colorsOf(run(sampleDoc(), patch("c2", { grade: printed })).doc, "c2")).toEqual({ aqua: { lightness: -0.25 }, blue: { hue: -20, saturation: 0.3 } });
  });
  it("count as a grade where the editor says a folded Color section is changed", () => {
    expect(sectionChanges(c1(run(sampleDoc(), patch("c1", { grade: { colors: sky } })).doc), "color")).toEqual(["Grade"]);
    expect(sectionChanges(c1(run(sampleDoc(), patch("c1", { grade: { colors: { red: { hue: 0 } } } })).doc), "color")).toEqual([]);
  });
  it("stay on both pieces of a split", () => {
    const d = run(sampleDoc(), patch("c1", { grade: { colors: sky } })).doc;
    const split = run(d, [{ op: "split_clip", clipId: "c1", at: c1(d).start + 5, newClipId: "c1b" }]).doc;
    expect(colorsOf(split, "c1")).toEqual(sky);
    expect(colorsOf(split, "c1b")).toEqual(sky);
  });
  it("every written example is taken as it stands", () => {
    let d = everyKind();
    for (const [name, ops] of Object.entries(COLOR_EXAMPLES)) expect(() => (d = run(d, ops).doc), name).not.toThrow();
    expect(colorsOf(d, "c1")).toEqual({ yellow: { hue: -12 } });
    expect(colorsOf(d, "c2")).toEqual({});
    expect(colorsOf(d, "adj")).toEqual({ blue: { hue: -15, saturation: 0.2 }, orange: { saturation: 0.2 }, green: { saturation: -0.3 } });
    expect((findClip(d, "n1")!.clip as ColorClip).grade).toMatchObject({ curve: [{ x: 0, y: 0.04 }, { x: 0.5, y: 0.52 }, { x: 1, y: 0.97 }], colors: { red: { saturation: 0.15, lightness: -0.1 } } });
  });
});

describe("a grade's colours made ready to draw", () => {
  it("are part of the baked grade, and alone are enough to need the graphics card", () => {
    const d = run(everyKind(), patch("c1", { grade: { colors: { blue: { hue: -60 } } } })).doc;
    const baked = bakeGrade(c1(d).grade, d.luts)!;
    expect(baked).toMatchObject({ wheels: null, curves: null, lut: null, lutAmount: 0 });
    expect([...baked.bands!.slice(15, 18)]).toEqual([-60, 0, 0]);
    expect(bandValue(baked.bands!, [0, 0, 1])[1]).toBeCloseTo(1, 6);
    expect(needsFinisher(d)).toBe(true);
    expect(needsFinisher(everyKind())).toBe(false);
    for (const id of ["i1", "n1", "adj"]) expect(needsFinisher(run(everyKind(), patch(id, { grade: { colors: { red: { lightness: 0.1 } } } })).doc)).toBe(true);
  });
  it("are nothing when no colour has a number off 0", () => {
    expect(bakeGrade({ colors: {} }, undefined)).toBeNull();
    expect(bakeGrade({ colors: { red: {}, blue: { hue: 0, saturation: 0, lightness: 0 } } }, undefined)).toBeNull();
    expect(needsFinisher(run(sampleDoc(), patch("c1", { grade: { colors: { green: { saturation: 0 } } } })).doc)).toBe(false);
  });
});
