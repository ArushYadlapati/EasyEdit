import { describe, expect, it } from "vitest";
import { FILM_ADJUST_KEYS, FILM_GLOW_KEYS, FILM_LOOKS, filmLookBefore, filmLookMatch, filmLookOfGrade, filmLookPatch, type FilmLook } from "@/lib/color/film-looks";
import { BANDS, areBandsSet, bandNumbers, curveTable, gradeColor, isCurveSet, isWheelSet, wheelNumbers, type Baked, type Rgb } from "@/lib/color/grade";

const look = (id: string) => FILM_LOOKS.find((l) => l.id === id)!;
// A look's grade as it is drawn.
function baked(l: FilmLook): Baked {
  const { grade } = filmLookPatch(l);
  return { wheels: wheelNumbers(grade.lift, grade.gamma, grade.gain), curves: curveTable({ all: grade.curve, r: grade.curveR, g: grade.curveG, b: grade.curveB }), bands: bandNumbers(grade.colors), lut: null, lutAmount: 0 };
}
const light = (rgb: Rgb) => 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];

describe("the film looks", () => {
  it("are eight, each with an id, a name and a line that says what it does", () => {
    expect(FILM_LOOKS.map((l) => l.id)).toEqual(["teal_orange", "bleach_bypass", "film_print", "cool_thriller", "warm_film", "day_for_night", "faded_matte", "golden_hour"]);
    expect(FILM_LOOKS.map((l) => l.label)).toEqual(["Teal and orange", "Bleach bypass", "Film print", "Cool thriller", "Warm film", "Day for night", "Faded matte", "Golden hour"]);
    for (const l of FILM_LOOKS) {
      expect(l.about.length, l.id).toBeGreaterThan(20);
      expect(l.about.length, l.id).toBeLessThanOrEqual(110);
      expect(l.about.endsWith("."), l.id).toBe(true);
      // A person reads it under the menu, in the editor's own spelling.
      expect(l.about, l.id).not.toMatch(/colour|grey|centre/i);
    }
  });
  it("are each built from wheels or curves and the colour bands, in the ranges a grade takes", () => {
    for (const l of FILM_LOOKS) {
      const { grade } = l;
      expect([grade.lift, grade.gamma, grade.gain].some(isWheelSet) || [grade.curve, grade.curveR, grade.curveG, grade.curveB].some(isCurveSet), l.id).toBe(true);
      expect(areBandsSet(grade.colors), l.id).toBe(true);
      for (const wheel of [grade.lift, grade.gamma, grade.gain]) {
        if (!wheel) continue;
        expect(Math.hypot(wheel.x, wheel.y), l.id).toBeLessThanOrEqual(1);
        expect(Math.abs(wheel.level), l.id).toBeLessThanOrEqual(1);
      }
      for (const curve of [grade.curve, grade.curveR, grade.curveG, grade.curveB]) {
        if (!curve) continue;
        expect(curve.length, l.id).toBeGreaterThanOrEqual(2);
        expect(curve.every((p, i) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 && (i === 0 || p.x > curve[i - 1].x)), l.id).toBe(true);
      }
      for (const band of BANDS) {
        const change = grade.colors?.[band];
        expect(Math.abs(change?.hue ?? 0), `${l.id} ${band}`).toBeLessThanOrEqual(60);
        expect(Math.abs(change?.saturation ?? 0), `${l.id} ${band}`).toBeLessThanOrEqual(1);
        expect(Math.abs(change?.lightness ?? 0), `${l.id} ${band}`).toBeLessThanOrEqual(1);
      }
      // Its own numbers are among the few a film look sets, and a glow comes with its threshold, or it would be a haze.
      for (const key of Object.keys(l.adjust)) expect([...FILM_ADJUST_KEYS, ...FILM_GLOW_KEYS], `${l.id} ${key}`).toContain(key);
      if (l.adjust.glow) expect(l.adjust.glowThreshold, l.id).toBeGreaterThan(0.4);
      else expect(l.adjust.glowThreshold ?? l.adjust.glowSpread, l.id).toBeUndefined();
    }
  });
});

describe("a film look as one change", () => {
  it("gives every wheel, every curve and the colours, so whatever grade was there is replaced, and never names a table", () => {
    for (const l of FILM_LOOKS) {
      const patch = filmLookPatch(l);
      expect(Object.keys(patch.grade), l.id).toEqual(["lift", "gamma", "gain", "curve", "curveR", "curveG", "curveB", "colors"]);
      expect(patch.grade.lift, l.id).toEqual(l.grade.lift ?? { x: 0, y: 0, level: 0 });
      expect(patch.grade.curveG, l.id).toEqual(l.grade.curveG ?? []);
      expect(patch.grade.colors, l.id).toEqual(l.grade.colors);
    }
  });
  it("sets only its own colour and effect numbers, and names none when it has none", () => {
    expect(FILM_ADJUST_KEYS).toEqual(["brightness", "contrast", "saturation", "temperature", "hue", "vignette", "grain", "glow"]);
    expect(FILM_GLOW_KEYS).toEqual(["glowSpread", "glowThreshold"]);
    for (const l of FILM_LOOKS) expect(filmLookPatch(l).adjust, l.id).toEqual(Object.keys(l.adjust).length > 0 ? l.adjust : undefined);
    expect("adjust" in filmLookPatch(look("teal_orange"))).toBe(false);
    expect(Object.keys(filmLookPatch(look("golden_hour")).adjust!)).toEqual(["saturation", "vignette", "glow", "glowSpread", "glowThreshold"]);
  });
  it("in place of another look takes that look's own numbers back to 0 where it does not set them itself", () => {
    expect(filmLookPatch(look("teal_orange"), look("bleach_bypass")).adjust).toEqual({ saturation: 0, grain: 0 });
    expect(filmLookPatch(look("bleach_bypass"), look("golden_hour")).adjust).toEqual({ saturation: -0.4, vignette: 0, grain: 0.12, glow: 0, glowSpread: 0, glowThreshold: 0 });
    expect(filmLookPatch(look("warm_film"), look("film_print")).adjust).toEqual(look("warm_film").adjust);
    expect(filmLookPatch(look("faded_matte"), look("day_for_night")).grade).toEqual(filmLookPatch(look("faded_matte")).grade);
  });
  it("with no look is the same parts at rest, and the last look's numbers at 0 when it is named", () => {
    const off = filmLookPatch(null);
    expect(off.grade).toEqual({ lift: { x: 0, y: 0, level: 0 }, gamma: { x: 0, y: 0, level: 0 }, gain: { x: 0, y: 0, level: 0 }, curve: [], curveR: [], curveG: [], curveB: [], colors: {} });
    expect(off.adjust).toBeUndefined();
    expect(filmLookPatch(null, look("warm_film"))).toEqual({ ...off, adjust: { grain: 0, glow: 0, glowSpread: 0, glowThreshold: 0 } });
  });
  it("is a fresh value each time: changing one patch never changes the look or the next patch", () => {
    const first = filmLookPatch(look("teal_orange"));
    first.grade.lift.x = 0.9;
    first.grade.curve.push({ x: 1, y: 0 });
    (first.grade.colors.orange ??= {}).saturation = -1;
    expect(filmLookPatch(look("teal_orange"))).not.toEqual(first);
    expect(filmLookPatch(look("teal_orange"))).toEqual(filmLookPatch(look("teal_orange")));
  });
});

describe("which film look a picture has", () => {
  it("is the look whose grade and numbers it has, whatever its table", () => {
    for (const l of FILM_LOOKS) {
      const { grade, adjust } = filmLookPatch(l);
      expect(filmLookMatch(grade, adjust), l.id).toBe(l.id);
      expect(filmLookMatch({ ...grade, lut: "L1", lutAmount: 0.5 }, adjust), l.id).toBe(l.id);
      // Other numbers of the picture's (a blur, a sharpen) are not the look's to say.
      expect(filmLookMatch(grade, { ...adjust, blur: 4, sharpen: 0.3 }), l.id).toBe(l.id);
    }
  });
  it("is none while no wheel is moved, no curve bent and no colour changed", () => {
    expect(filmLookMatch(undefined, undefined)).toBe("none");
    expect(filmLookMatch({}, {})).toBe("none");
    expect(filmLookMatch(filmLookPatch(null).grade, filmLookPatch(null).adjust)).toBe("none");
    expect(filmLookMatch({ lut: "L1" }, { saturation: 0.4, grain: 0.2 })).toBe("none");
  });
  it("is no look's once a part or a number is another's", () => {
    const { grade, adjust } = filmLookPatch(look("film_print"));
    expect(filmLookMatch({ ...grade, gain: { x: 0, y: 0, level: 0.3 } }, adjust)).toBeNull();
    expect(filmLookMatch({ ...grade, curve: [] }, adjust)).toBeNull();
    expect(filmLookMatch({ ...grade, colors: { ...grade.colors, purple: { hue: 20 } } }, adjust)).toBeNull();
    expect(filmLookMatch(grade, { ...adjust, grain: (adjust!.grain ?? 0) + 0.1 })).toBeNull();
    expect(filmLookMatch({ gain: { x: 0.1, y: 0, level: 0 } }, {})).toBeNull();
    // A look with a glow is told by how its glow is shaped; one without is not.
    const golden = filmLookPatch(look("golden_hour"));
    expect(filmLookMatch(golden.grade, { ...golden.adjust, glowThreshold: 0 })).toBeNull();
    expect(filmLookMatch(grade, { ...adjust, glowSpread: 0.9, glowThreshold: 0.1 })).toBe("film_print");
  });
  it("is still the look when a number that is not the look's own is changed, which is the picture's", () => {
    const { grade, adjust } = filmLookPatch(look("film_print"));
    expect(filmLookMatch(grade, { ...adjust, brightness: 0.2, temperature: -0.3 })).toBe("film_print");
    expect(filmLookMatch(filmLookPatch(look("teal_orange")).grade, { brightness: 0.3, grain: 0.2, vignette: 0.4 })).toBe("teal_orange");
  });
  it("by its grade alone is the look whose wheels, curves and colours it has, whatever its numbers", () => {
    for (const l of FILM_LOOKS) {
      const { grade } = filmLookPatch(l);
      expect(filmLookOfGrade(grade), l.id).toBe(l);
      expect(filmLookOfGrade({ ...grade, lut: "L1" }), l.id).toBe(l);
    }
    expect(filmLookOfGrade(undefined)).toBeNull();
    expect(filmLookOfGrade(filmLookPatch(null).grade)).toBeNull();
    expect(filmLookOfGrade({ ...filmLookPatch(look("film_print")).grade, curve: [] })).toBeNull();
  });
});

describe("the film look a picture had until now", () => {
  const hand = { gain: { x: 0.1, y: 0, level: 0.2 } };
  it("is the look whose grade it has, whatever its numbers", () => {
    for (const l of FILM_LOOKS) expect(filmLookBefore(filmLookPatch(l).grade, { grain: 0.5, saturation: 0.3 }), l.id).toBe(l);
  });
  it("once its grade was changed by hand, is the look whose own numbers it still has, every one of them", () => {
    for (const l of FILM_LOOKS.filter((one) => Object.keys(one.adjust).length > 0)) expect(filmLookBefore(hand, { ...l.adjust, blur: 3 }), l.id).toBe(l);
    // Warm film's numbers hold film print's one number too: the look with the most is the one.
    expect(filmLookBefore(hand, look("warm_film").adjust)).toBe(look("warm_film"));
    // One of them changed, or none of a look's: the numbers are the picture's own.
    expect(filmLookBefore(hand, { ...look("bleach_bypass").adjust, grain: 0.2 })).toBeNull();
    expect(filmLookBefore(hand, { brightness: 0.2, grain: 0.3 })).toBeNull();
    expect(filmLookBefore(hand, undefined)).toBeNull();
    expect(filmLookBefore(undefined, undefined)).toBeNull();
  });
});

describe("what each film look does to a colour", () => {
  const grey: Rgb = [0.5, 0.5, 0.5];
  const sky: Rgb = [0.35, 0.55, 0.85];
  const skin: Rgb = [0.85, 0.62, 0.5];
  const leaf: Rgb = [0.3, 0.6, 0.25];
  const through = (id: string, rgb: Rgb) => gradeColor(baked(look(id)), rgb);
  const chroma = (rgb: Rgb) => Math.max(...rgb) - Math.min(...rgb);

  it("teal and orange cools the shadows towards teal, warms the highlights, and turns a sky and a leaf towards teal", () => {
    const dark = through("teal_orange", [0.08, 0.08, 0.08]);
    expect(dark[2]).toBeGreaterThan(dark[0]);
    expect(dark[1]).toBeGreaterThan(dark[0]);
    const bright = through("teal_orange", [0.9, 0.9, 0.9]);
    expect(bright[0]).toBeGreaterThan(bright[2]);
    const blue = through("teal_orange", sky);
    expect(blue[1] - blue[0]).toBeGreaterThan(sky[1] - sky[0]); // more green in it, against its red
    const green = through("teal_orange", leaf);
    expect(green[2] - green[0]).toBeGreaterThan(leaf[2] - leaf[0]);
  });
  it("day for night makes everything much darker and bluer", () => {
    for (const rgb of [grey, sky, skin, leaf]) {
      const out = through("day_for_night", rgb);
      expect(light(out)).toBeLessThan(light(rgb) * 0.75);
      expect(out[2] / out[0]).toBeGreaterThan(rgb[2] / rgb[0]); // more blue to its red than it had
    }
  });
  it("faded matte lifts black off the floor and holds white under the ceiling", () => {
    expect(Math.min(...through("faded_matte", [0, 0, 0]))).toBeGreaterThan(0.05);
    expect(Math.max(...through("faded_matte", [1, 1, 1]))).toBeLessThan(0.97);
  });
  it("cool thriller and bleach bypass take colour out of a leaf; warm film and golden hour warm a grey", () => {
    expect(chroma(through("cool_thriller", leaf))).toBeLessThan(chroma(leaf));
    for (const id of ["warm_film", "golden_hour"]) {
      const out = through(id, [0.7, 0.7, 0.7]);
      expect(out[0], id).toBeGreaterThan(out[2]);
    }
    expect(look("bleach_bypass").adjust.saturation).toBeLessThan(-0.3);
    expect(look("bleach_bypass").adjust.grain).toBeGreaterThan(0);
  });
  it("every look keeps skin a skin colour: more red than green, more green than blue", () => {
    for (const l of FILM_LOOKS) {
      const out = gradeColor(baked(l), skin);
      expect(out[0], l.id).toBeGreaterThan(out[1]);
      expect(out[1], l.id).toBeGreaterThan(out[2] - (l.id === "day_for_night" ? 0.12 : 0));
    }
  });
  it("no look but the matte moves black or white far, and none turns the picture's tones over", () => {
    for (const l of FILM_LOOKS) {
      let last = -1;
      for (let v = 0; v <= 1.0001; v += 0.05) {
        const out = light(gradeColor(baked(l), [v, v, v]));
        expect(out, `${l.id} at ${v.toFixed(2)}`).toBeGreaterThanOrEqual(last - 1e-9);
        last = out;
      }
      if (l.id !== "faded_matte" && l.id !== "day_for_night") {
        expect(light(gradeColor(baked(l), [0, 0, 0])), l.id).toBeLessThan(0.08);
        expect(light(gradeColor(baked(l), [1, 1, 1])), l.id).toBeGreaterThan(0.9);
      }
    }
  });
});
