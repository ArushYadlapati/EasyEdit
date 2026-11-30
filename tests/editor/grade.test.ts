import { describe, expect, it } from "vitest";
import { FILM_LOOKS, filmLookPatch } from "@/lib/color/film-looks";
import { BANDS, BAND_AT, RED_ANGLE } from "@/lib/color/grade";
import { LIMITS } from "@/lib/limits";
import { BAND_LIST, CURVE_GAP, NO_GRADE, STRAIGHT, addPoint, bandOf, bandOps, curveOf, curveOps, filmLookOf, filmLookOps, importLutOps, isGraded, lutOfClip, movePoint, pickLutOps, puckAt, puckName, readCubeFile, removeLutOps, removePoint, wheelBackground, wheelOps } from "@/lib/editor/grade";
import { clipFieldOps, clipFieldValue, fieldContext, type ClipField } from "@/lib/editor/inspector-fields";
import { findClip } from "@/lib/editor/store";
import { LOOKS, applyOps, lookOf, prepareOps, type MediaClip, type OpInput, type TimelineDoc } from "@/lib/timeline";
import { sampleDoc } from "./fixtures";

const run = (d: TimelineDoc, ops: OpInput[]) => applyOps(d, prepareOps(ops)).doc;
const c1 = (d: TimelineDoc) => findClip(d, "c1")!.clip as MediaClip;
const x1 = (d: TimelineDoc) => findClip(d, "x1")!.clip;
const patch = (p: Record<string, unknown>): OpInput[] => [{ op: "update_clip", clipId: "c1", patch: p }];
const field = (d: TimelineDoc, name: ClipField, raw: string, id = "c1") => clipFieldOps(findClip(d, id)!.clip, name, raw, fieldContext(d, findClip(d, id)!.clip));
const shown = (d: TimelineDoc, name: ClipField, id = "c1") => clipFieldValue(findClip(d, id)!.clip, name, fieldContext(d, findClip(d, id)!.clip));
const cube = (size: number, title = "") => {
  let text = `${title}LUT_3D_SIZE ${size}\n`;
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) text += `${b / (size - 1)} ${g / (size - 1)} ${r / (size - 1)}\n`;
  return text;
};

describe("a wheel's puck", () => {
  it("stays inside the circle and snaps to the middle when all but there", () => {
    expect(puckAt(0.5, -0.25)).toEqual({ x: 0.5, y: -0.25 });
    expect(puckAt(3, 4)).toEqual({ x: 0.6, y: 0.8 });
    expect(puckAt(0.02, -0.02)).toEqual({ x: 0, y: 0 });
  });
  it("is one value in the clip's grade, sent whole, and nothing when it has not moved", () => {
    const d = sampleDoc();
    expect(wheelOps(c1(d), "lift", { x: 0.2, y: 0.1 })).toEqual(patch({ grade: { lift: { x: 0.2, y: 0.1, level: 0 } } }));
    expect(wheelOps(c1(d), "gain", { x: 0, y: 0 })).toEqual([]);
    const pushed = run(d, wheelOps(c1(d), "lift", { x: 0.2, y: 0.1 })!);
    expect(wheelOps(c1(pushed), "lift", { level: -0.5 })).toEqual(patch({ grade: { lift: { x: 0.2, y: 0.1, level: -0.5 } } }));
    expect(wheelOps(x1(d), "lift", { x: 0.2, y: 0.1 })).toBeNull();
  });
  it("is said in words", () => {
    expect(puckName({ x: 0, y: 0, level: 0.4 })).toBe("No push");
    const rad = (deg: number) => (deg * Math.PI) / 180;
    expect(puckName({ x: 0.5 * Math.cos(rad(RED_ANGLE)), y: 0.5 * Math.sin(rad(RED_ANGLE)), level: 0 })).toBe("50% towards red");
    expect(puckName({ x: Math.cos(rad(RED_ANGLE + 240)), y: Math.sin(rad(RED_ANGLE + 240)), level: 0 })).toBe("100% towards blue");
  });
  it("is drawn with every colour where the puck pushes towards it", () => {
    const css = wheelBackground();
    // Red sits 105° counter-clockwise from the right: 345° clockwise from the top, between the stops at 330° and 360°.
    expect(css).toContain("hsl(15 85% 55%) 330deg");
    expect(css).toContain("hsl(345 85% 55%) 0deg");
    expect(css).toContain("hsl(105 85% 55%) 240deg"); // green-yellow, lower left
    expect(css.startsWith("radial-gradient(")).toBe(true);
  });
  it("its brightness is a field, in percent", () => {
    const d = sampleDoc();
    expect(shown(d, "gammaLevel")).toBe("0");
    expect(field(d, "gammaLevel", "30")).toEqual(patch({ grade: { gamma: { x: 0, y: 0, level: 0.3 } } }));
    expect(field(d, "liftLevel", "-500")).toEqual(patch({ grade: { lift: { x: 0, y: 0, level: -1 } } }));
    expect(field(d, "gainLevel", "0")).toEqual([]);
    expect(field(d, "gainLevel", "bright")).toBeNull();
    expect(field(d, "gainLevel", "10", "x1")).toBeNull();
    expect(shown(run(d, field(d, "gammaLevel", "30")!), "gammaLevel")).toBe("30");
    expect(shown(d, "gammaLevel", "x1")).toBe("");
  });
});

describe("a curve's points", () => {
  it("are the straight line's two ends until it has its own", () => {
    expect(curveOf(undefined, "curve")).toBe(STRAIGHT);
    expect(curveOf({ curve: [] }, "curve")).toBe(STRAIGHT);
    const own = [{ x: 0, y: 0.2 }, { x: 1, y: 1 }];
    expect(curveOf({ curveR: own }, "curveR")).toBe(own);
    expect(curveOf({ curveR: own }, "curve")).toBe(STRAIGHT);
  });
  it("move between their neighbours and inside the square", () => {
    const three = [{ x: 0, y: 0 }, { x: 0.5, y: 0.5 }, { x: 1, y: 1 }];
    expect(movePoint(three, 1, 0.3, 0.8)[1]).toEqual({ x: 0.3, y: 0.8 });
    expect(movePoint(three, 1, -5, 9)[1]).toEqual({ x: CURVE_GAP, y: 1 });
    expect(movePoint(three, 1, 5, -9)[1]).toEqual({ x: 1 - CURVE_GAP, y: 0 });
    expect(movePoint(three, 0, 0.9, 0.3)[0]).toEqual({ x: 0.5 - CURVE_GAP, y: 0.3 });
    expect(movePoint(three, 2, 0.1, 0.3)[2]).toEqual({ x: 0.5 + CURVE_GAP, y: 0.3 });
    expect(three[1]).toEqual({ x: 0.5, y: 0.5 }); // the list given is left alone
  });
  it("are added in order, where there is room", () => {
    const added = addPoint(STRAIGHT, 0.25, 0.6)!;
    expect(added).toEqual({ points: [{ x: 0, y: 0 }, { x: 0.25, y: 0.6 }, { x: 1, y: 1 }], index: 1 });
    expect(addPoint(added.points, 0.26, 0.1)).toBeNull(); // on top of another
    const full = Array.from({ length: LIMITS.curvePoints }, (_, i) => ({ x: i / (LIMITS.curvePoints - 1), y: 0.5 }));
    expect(addPoint(full, 0.03, 0.5)).toBeNull();
  });
  it("are taken out down to two", () => {
    expect(removePoint([{ x: 0, y: 0 }, { x: 0.5, y: 0.9 }, { x: 1, y: 1 }], 1)).toEqual([{ x: 0, y: 0 }, { x: 1, y: 1 }]);
    expect(removePoint(STRAIGHT, 0)).toBeNull();
  });
  it("are stored as nothing when they are the straight line, so Reset has nothing left to do", () => {
    const d = sampleDoc();
    const bent = curveOps(c1(d), "curveG", [{ x: 0, y: 0 }, { x: 0.4, y: 0.61234 }, { x: 1, y: 1 }])!;
    expect(bent).toEqual(patch({ grade: { curveG: [{ x: 0, y: 0 }, { x: 0.4, y: 0.612 }, { x: 1, y: 1 }] } }));
    const after = run(d, bent);
    expect(isGraded(c1(after).grade)).toBe(true);
    expect(curveOps(c1(after), "curveG", STRAIGHT)).toEqual(patch({ grade: { curveG: [] } }));
    expect(curveOps(c1(d), "curveG", STRAIGHT)).toEqual([]);
    expect(curveOps(c1(after), "curveG", c1(after).grade!.curveG!)).toEqual([]);
    expect(curveOps(x1(d), "curve", STRAIGHT)).toBeNull();
    expect(() => run(d, bent)).not.toThrow();
  });
});

describe("the eight colours of a picture", () => {
  it("are offered by name, each with a swatch of its own hue, in the order they sit round the colour circle", () => {
    expect(BAND_LIST.map((b) => b.key)).toEqual([...BANDS]);
    expect(BAND_LIST.map((b) => b.label)).toEqual(["Reds", "Oranges", "Yellows", "Greens", "Aquas", "Blues", "Purples", "Magentas"]);
    expect(BAND_LIST.map((b) => b.color)).toEqual(BAND_AT.map((hue) => `hsl(${hue} 80% 56%)`));
  });
  it("each has three numbers, 0 until set", () => {
    expect(bandOf(undefined, "blue")).toEqual({ hue: 0, saturation: 0, lightness: 0 });
    expect(bandOf({ colors: { blue: { hue: -20 } } }, "blue")).toEqual({ hue: -20, saturation: 0, lightness: 0 });
    expect(bandOf({ colors: { blue: { hue: -20 } } }, "red")).toEqual({ hue: 0, saturation: 0, lightness: 0 });
  });
  it("one number of one colour is sent with every colour's, as one value", () => {
    const d = sampleDoc();
    expect(bandOps(c1(d), "blue", { hue: -20 })).toEqual(patch({ grade: { colors: { blue: { hue: -20 } } } }));
    const blue = run(d, bandOps(c1(d), "blue", { hue: -20 })!);
    // The next change keeps what is there, and the colours stay in their own order whatever order they were set in.
    expect(bandOps(c1(blue), "blue", { saturation: 0.3 })).toEqual(patch({ grade: { colors: { blue: { hue: -20, saturation: 0.3 } } } }));
    const both = run(blue, bandOps(c1(blue), "orange", { lightness: 0.1, saturation: 0.25 })!);
    expect(JSON.stringify(c1(both).grade!.colors)).toBe('{"orange":{"saturation":0.25,"lightness":0.1},"blue":{"hue":-20}}');
    expect(isGraded(c1(both).grade)).toBe(true);
    expect(() => run(both, bandOps(c1(both), "magenta", { hue: 60, saturation: -1, lightness: 1 })!)).not.toThrow();
  });
  it("a number back at 0 is not kept, and a colour with none left is not kept either", () => {
    const d = run(sampleDoc(), patch({ grade: { colors: { blue: { hue: -20, saturation: 0.3 }, red: { lightness: 0.2 } } } }));
    expect(bandOps(c1(d), "blue", { saturation: 0 })).toEqual(patch({ grade: { colors: { red: { lightness: 0.2 }, blue: { hue: -20 } } } }));
    expect(bandOps(c1(d), "red", { lightness: 0 })).toEqual(patch({ grade: { colors: { blue: { hue: -20, saturation: 0.3 } } } }));
    // All three at 0 takes one colour back to as recorded.
    expect(bandOps(c1(d), "blue", { hue: 0, saturation: 0, lightness: 0 })).toEqual(patch({ grade: { colors: { red: { lightness: 0.2 } } } }));
    const none = run(d, [...bandOps(c1(d), "blue", { hue: 0, saturation: 0, lightness: 0 })!]);
    expect(c1(run(none, bandOps(c1(none), "red", { lightness: 0 })!)).grade!.colors).toEqual({});
  });
  it("is nothing when the number is what it was, stays in range, and is kept to three places", () => {
    const d = run(sampleDoc(), patch({ grade: { colors: { blue: { hue: -20 } } } }));
    expect(bandOps(c1(d), "blue", { hue: -20 })).toEqual([]);
    expect(bandOps(c1(d), "green", { hue: 0, saturation: 0 })).toEqual([]);
    expect(bandOps(c1(sampleDoc()), "green", { lightness: 0 })).toEqual([]);
    expect(bandOps(c1(d), "blue", { hue: -500 })).toEqual(patch({ grade: { colors: { blue: { hue: -60 } } } }));
    expect(bandOps(c1(d), "green", { hue: 61, saturation: 3, lightness: -3 })).toEqual(patch({ grade: { colors: { green: { hue: 60, saturation: 1, lightness: -1 }, blue: { hue: -20 } } } }));
    expect(bandOps(c1(d), "red", { saturation: 0.123456, hue: 12.34567 })).toEqual(patch({ grade: { colors: { red: { hue: 12.346, saturation: 0.123 }, blue: { hue: -20 } } } }));
    expect(bandOps(x1(d), "blue", { hue: 10 })).toBeNull();
    // Colours stored with a 0 in them are tidied by the next change, and are no change by themselves.
    const untidy = run(sampleDoc(), patch({ grade: { colors: { red: { hue: 0 }, blue: { hue: -20, lightness: 0 } } } }));
    expect(bandOps(c1(untidy), "blue", { hue: -20 })).toEqual([]);
    expect(bandOps(c1(untidy), "aqua", { hue: 5 })).toEqual(patch({ grade: { colors: { aqua: { hue: 5 }, blue: { hue: -20 } } } }));
  });
});

describe("a film look in the editor", () => {
  const look = (id: string) => FILM_LOOKS.find((l) => l.id === id)!;
  it("is put on as one change that carries the whole look", () => {
    const d = sampleDoc();
    const ops = filmLookOps(c1(d), "teal_orange")!;
    expect(ops).toEqual(patch(filmLookPatch(look("teal_orange"))));
    const after = run(d, ops);
    expect(filmLookOf(c1(after))).toBe("teal_orange");
    expect(isGraded(c1(after).grade)).toBe(true);
    // Picked again it is no change; another one takes its place.
    expect(filmLookOps(c1(after), "teal_orange")).toEqual([]);
    expect(filmLookOf(c1(run(after, filmLookOps(c1(after), "day_for_night")!)))).toBe("day_for_night");
  });
  it("is told apart from no look and from a grade that is no look's", () => {
    const d = sampleDoc();
    expect(filmLookOf(c1(d))).toBe("none");
    expect(filmLookOf(x1(d))).toBe("none");
    expect(filmLookOf(c1(run(d, patch({ adjust: { saturation: 0.3 }, grade: { lut: "L1" } }))))).toBe("none");
    expect(filmLookOf(c1(run(d, patch({ grade: { gain: { x: 0.1, y: 0, level: 0 } } }))))).toBeNull();
    const changed = run(run(d, filmLookOps(c1(d), "film_print")!), patch({ adjust: { grain: 0.5 } }));
    expect(filmLookOf(c1(changed))).toBeNull();
  });
  it("keeps the picture's own colour and effect numbers, and its simple look, where the film look has none of its own", () => {
    const warm = LOOKS.find((l) => l.id === "warm")!;
    const d = run(sampleDoc(), patch({ adjust: { ...warm.adjust, grain: 0.3 } }));
    const own = c1(d).adjust;
    const teal = run(d, filmLookOps(c1(d), "teal_orange")!);
    expect(c1(teal).adjust).toEqual(own);
    expect(filmLookOf(c1(teal))).toBe("teal_orange");
    expect(lookOf(c1(teal).adjust)).toBe("warm");
    // A look with numbers of its own sets those, and no other.
    const bleach = run(d, filmLookOps(c1(d), "bleach_bypass")!);
    expect(c1(bleach).adjust).toEqual({ ...own, saturation: -0.4, grain: 0.12 });
    expect(filmLookOf(c1(bleach))).toBe("bleach_bypass");
  });
  it("put on in place of another look takes the first look's own numbers off, and keeps the picture's", () => {
    const d = run(sampleDoc(), patch({ adjust: { brightness: 0.2, sharpen: 0.3 } }));
    const golden = run(d, filmLookOps(c1(d), "golden_hour")!);
    const bleach = run(golden, filmLookOps(c1(golden), "bleach_bypass")!);
    expect(c1(bleach).adjust).toEqual({ brightness: 0.2, sharpen: 0.3, saturation: -0.4, grain: 0.12, vignette: 0, glow: 0, glowSpread: 0, glowThreshold: 0 });
    expect(filmLookOf(c1(bleach))).toBe("bleach_bypass");
    // The same when one of the first look's numbers was changed by hand since: its grade still says which look it was.
    const tuned = run(golden, patch({ adjust: { vignette: 0.5 } }));
    expect(filmLookOf(c1(tuned))).toBeNull();
    expect(c1(run(tuned, filmLookOps(c1(tuned), "teal_orange")!)).adjust).toEqual({ brightness: 0.2, sharpen: 0.3, saturation: 0, vignette: 0, glow: 0, glowSpread: 0, glowThreshold: 0 });
    // And picked again, a look changed by hand gets its own numbers back.
    expect(c1(run(tuned, filmLookOps(c1(tuned), "golden_hour")!)).adjust).toEqual(c1(golden).adjust);
    // Once its wheels were moved by hand, the numbers it still has say which look it was.
    const moved = run(golden, patch({ grade: { gain: { x: 0, y: 0, level: 0.2 } } }));
    expect(filmLookOf(c1(moved))).toBeNull();
    expect(c1(run(moved, filmLookOps(c1(moved), "teal_orange")!)).adjust).toEqual({ brightness: 0.2, sharpen: 0.3, saturation: 0, vignette: 0, glow: 0, glowSpread: 0, glowThreshold: 0 });
    const plain = run(moved, filmLookOps(c1(moved), null)!);
    expect(filmLookOf(c1(plain))).toBe("none");
    expect(c1(plain).adjust).toEqual({ brightness: 0.2, sharpen: 0.3, saturation: 0, vignette: 0, glow: 0, glowSpread: 0, glowThreshold: 0 });
  });
  it("None takes the look off: the wheels, curves and colours at rest and the look's numbers at 0, the table kept", () => {
    const d = run(sampleDoc(), patch({ grade: { lut: "L1", lutAmount: 0.5 }, adjust: { blur: 2 } }));
    const on = run(d, filmLookOps(c1(d), "warm_film")!);
    expect(c1(on).adjust?.glow).toBeGreaterThan(0);
    const off = run(on, filmLookOps(c1(on), null)!);
    expect(filmLookOf(c1(off))).toBe("none");
    expect(c1(off).grade).toMatchObject({ lut: "L1", lutAmount: 0.5, colors: {}, curve: [] });
    expect(c1(off).adjust).toEqual({ blur: 2, grain: 0, glow: 0, glowSpread: 0, glowThreshold: 0 });
    // With no look and no grade there is nothing to take off, whatever the picture's own numbers are.
    expect(filmLookOps(c1(d), null)).toEqual([]);
    expect(filmLookOps(c1(run(d, patch({ adjust: { saturation: 0.4 } }))), null)).toEqual([]);
    // A grade made by hand is taken off by None too, and the numbers beside it are the picture's own and stay.
    const hand = run(d, patch({ grade: { gain: { x: 0.1, y: 0, level: 0 } }, adjust: { grain: 0.2, vignette: 0.3 } }));
    const plain = run(hand, filmLookOps(c1(hand), null)!);
    expect(filmLookOf(c1(plain))).toBe("none");
    expect(c1(plain).adjust).toEqual({ blur: 2, grain: 0.2, vignette: 0.3 });
  });
  it("is refused for a clip with no picture and for a look there is not", () => {
    const d = sampleDoc();
    expect(filmLookOps(x1(d), "teal_orange")).toBeNull();
    expect(filmLookOps(c1(d), "sepia_dream")).toBeNull();
  });
});

describe("a look-up table from a file", () => {
  it("is read, named and packed", () => {
    const read = readCubeFile("Teal.cube", cube(2));
    expect(read).toMatchObject({ ok: true, lut: { name: "Teal", size: 2 } });
    expect(readCubeFile("a.cube", cube(2, 'TITLE "Bleach"\n'))).toMatchObject({ ok: true, lut: { name: "Bleach" } });
    expect(readCubeFile("a.cube", "nothing here")).toEqual({ ok: false, message: "That file has no look-up table in it." });
    const big = readCubeFile("big.cube", cube(33));
    expect(big.ok && big.lut.size).toBe(LIMITS.lutSize);
  });
  it("joins the project and the clip takes it, as one change that undoes whole", () => {
    const d = sampleDoc();
    const read = readCubeFile("Teal.cube", cube(2));
    if (!read.ok) throw new Error("unread");
    const ops = importLutOps(d, c1(d), read.lut, "L1")!;
    const done = applyOps(d, prepareOps(ops));
    expect(done.doc.luts).toEqual([{ id: "L1", ...read.lut }]);
    expect(c1(done.doc).grade).toEqual({ lut: "L1" });
    expect(lutOfClip(done.doc, c1(done.doc))?.name).toBe("Teal");
    expect(isGraded(c1(done.doc).grade)).toBe(true);
    const undone = applyOps(done.doc, done.inverse).doc;
    expect(undone.luts).toBeUndefined();
    expect(c1(undone).grade?.lut ?? null).toBeNull();
  });
  it("is not kept twice: the same table again only picks the one there", () => {
    const d = sampleDoc();
    const read = readCubeFile("Teal.cube", cube(2));
    if (!read.ok) throw new Error("unread");
    const once = run(d, importLutOps(d, c1(d), read.lut, "L1")!);
    expect(importLutOps(once, c1(once), { ...read.lut, name: "Other name" }, "L2")).toEqual([]);
    const off = run(once, pickLutOps(c1(once), null)!);
    expect(importLutOps(off, c1(off), read.lut, "L2")).toEqual(patch({ grade: { lut: "L1" } }));
  });
  it("is refused when the project is full, and for a clip with no picture", () => {
    let d = sampleDoc();
    for (let i = 0; i < LIMITS.lutsPerProject; i++) {
      const read = readCubeFile(`${i}.cube`, `${cube(2)}`.replace("LUT_3D_SIZE 2\n0 0 0", `LUT_3D_SIZE 2\n0 0 ${i / 100}`));
      if (!read.ok) throw new Error("unread");
      d = run(d, importLutOps(d, c1(d), read.lut, `l${i}`)!);
    }
    const one = readCubeFile("more.cube", cube(3));
    if (!one.ok) throw new Error("unread");
    expect(importLutOps(d, c1(d), one.lut, "more")).toBeNull();
    expect(importLutOps(sampleDoc(), x1(sampleDoc()), one.lut, "more")).toBeNull();
  });
  it("leaves the project with every clip letting go of it first, and comes back whole on undo", () => {
    const d = sampleDoc();
    const read = readCubeFile("Teal.cube", cube(2));
    if (!read.ok) throw new Error("unread");
    const once = run(d, importLutOps(d, c1(d), read.lut, "L1")!);
    const ops = removeLutOps(once, "L1");
    expect(ops).toEqual([...patch({ grade: { lut: null } }), { op: "remove_lut", lutId: "L1" }]);
    const removed = applyOps(once, prepareOps(ops));
    expect(removed.doc.luts).toBeUndefined();
    expect(lutOfClip(removed.doc, c1(removed.doc))).toBeNull();
    const back = applyOps(removed.doc, removed.inverse).doc;
    expect(lutOfClip(back, c1(back))?.id).toBe("L1");
    expect(removeLutOps(d, "L1")).toEqual([]);
  });
  it("its strength is a field while the picture has one", () => {
    const d = sampleDoc();
    expect(shown(d, "lutAmount")).toBe("");
    expect(field(d, "lutAmount", "50")).toBeNull();
    const withLut = run(d, patch({ grade: { lut: "L1" } }));
    expect(shown(withLut, "lutAmount")).toBe("100");
    expect(field(withLut, "lutAmount", "40")).toEqual(patch({ grade: { lutAmount: 0.4 } }));
    expect(field(withLut, "lutAmount", "100")).toEqual([]);
    expect(field(withLut, "lutAmount", "900")).toEqual([]);
  });
});

describe("a whole grade", () => {
  it("is on when a wheel is moved, a curve bent, a colour of the eight changed or a table named, and off after NO_GRADE", () => {
    expect([isGraded(undefined), isGraded({}), isGraded({ lift: { x: 0, y: 0, level: 0 }, curve: [], colors: { red: { hue: 0 }, blue: {} }, lut: null, lutAmount: 0.3 })]).toEqual([false, false, false]);
    expect([isGraded({ colors: { aqua: { lightness: -0.1 } } }), isGraded({ colors: {} })]).toEqual([true, false]);
    const d = run(sampleDoc(), patch({ grade: { gain: { x: 0.1, y: 0, level: 0 }, curveB: [{ x: 0, y: 0.3 }, { x: 1, y: 1 }], colors: { blue: { hue: -20 } }, lut: "gone", lutAmount: 0.4 } }));
    expect(isGraded(c1(d).grade)).toBe(true);
    const reset = run(d, patch({ grade: { ...NO_GRADE } }));
    expect(isGraded(c1(reset).grade)).toBe(false);
    expect(c1(reset).grade?.lutAmount).toBe(1);
    expect(c1(reset).grade?.colors).toEqual({});
    // Colours alone are a grade to reset too.
    const tinted = run(sampleDoc(), patch({ grade: { colors: { green: { saturation: -0.5 } } } }));
    expect(isGraded(c1(run(tinted, patch({ grade: { ...NO_GRADE } }))).grade)).toBe(false);
  });
  it("the effect fields show percents and pixels and stay in range", () => {
    const d = sampleDoc();
    expect(field(d, "grain", "35")).toEqual(patch({ adjust: { grain: 0.35 } }));
    expect(field(d, "pixelate", "12.5")).toEqual(patch({ adjust: { pixelate: 12.5 } }));
    expect(field(d, "vhs", "400")).toEqual(patch({ adjust: { vhs: 1 } }));
    expect(field(d, "glitch", "-3")).toEqual([]);
    expect(field(d, "sharpen", "50", "x1")).toBeNull();
    const set = run(d, patch({ adjust: { split: 0.2, pixelate: 8 } }));
    expect((["split", "pixelate", "sharpen"] as const).map((f) => shown(set, f))).toEqual(["20", "8", "0"]);
  });
});
