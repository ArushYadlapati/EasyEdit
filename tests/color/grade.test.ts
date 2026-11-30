import { describe, expect, it } from "vitest";
import {
  BANDS,
  BAND_AT,
  CURVE_STEPS,
  GREY_FROM,
  GREY_TO,
  LIGHT_REACH,
  NO_WHEEL,
  PALE_TO,
  areBandsSet,
  bandChange,
  bandNumbers,
  bandValue,
  curveFn,
  curveTable,
  gradeColor,
  isBaked,
  isBandSet,
  isCurveSet,
  isWheelSet,
  lutValue,
  tableValue,
  wheelNumbers,
  wheelTint,
  wheelValue,
  RED_ANGLE,
  type Baked,
  type ColorBands,
  type Lut,
  type Rgb,
} from "@/lib/color/grade";

const near = (a: number, b: number, by = 1e-9) => expect(Math.abs(a - b)).toBeLessThanOrEqual(by);
const at = (deg: number, reach = 1) => ({ x: reach * Math.cos((deg * Math.PI) / 180), y: reach * Math.sin((deg * Math.PI) / 180), level: 0 });

// A table that hands every colour back, and one that swaps red and blue.
function table(size: number, make: (r: number, g: number, b: number) => Rgb): Lut {
  const data = new Uint8Array(size ** 3 * 3);
  let o = 0;
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) for (const v of make(r / (size - 1), g / (size - 1), b / (size - 1))) data[o++] = Math.round(v * 255);
  return { size, data };
}

describe("a colour wheel's puck", () => {
  it("in the middle pushes nothing", () => {
    expect(wheelTint(NO_WHEEL)).toEqual([0, 0, 0]);
    expect(isWheelSet(NO_WHEEL)).toBe(false);
    expect(isWheelSet(undefined)).toBe(false);
    expect(isWheelSet({ x: 0, y: 0, level: 0.1 })).toBe(true);
  });
  it("pushes towards the colour it is dragged to, and never changes the brightness", () => {
    const red = wheelTint(at(RED_ANGLE));
    near(red[0], 1);
    near(red[1], -0.5);
    near(red[2], -0.5);
    const green = wheelTint(at(RED_ANGLE + 120));
    near(green[1], 1);
    const blue = wheelTint(at(RED_ANGLE + 240));
    near(blue[2], 1);
    for (const deg of [0, 37, 90, 200, 311]) near(wheelTint(at(deg, 0.6)).reduce((a, b) => a + b, 0), 0);
  });
  it("pushes by how far it is from the middle, and no further than the rim", () => {
    near(wheelTint(at(RED_ANGLE, 0.5))[0], 0.5);
    near(wheelTint({ x: 3 * Math.cos((RED_ANGLE * Math.PI) / 180), y: 3 * Math.sin((RED_ANGLE * Math.PI) / 180), level: 0 })[0], 1);
  });
});

describe("the three wheels", () => {
  it("at rest change no colour", () => {
    const n = wheelNumbers(undefined, undefined, undefined);
    expect(n).toEqual({ lift: [0, 0, 0], gamma: [1, 1, 1], gain: [1, 1, 1] });
    for (const v of [0, 0.2, 0.5, 1]) near(wheelValue(v, 0, 1, 1), v);
  });
  it("lift moves the dark end and leaves white, gain moves the bright end and leaves black, gamma moves only the middle", () => {
    const lift = wheelNumbers({ x: 0, y: 0, level: 1 }, undefined, undefined).lift[0];
    expect(wheelValue(0, lift, 1, 1)).toBeGreaterThan(0.2);
    near(wheelValue(1, lift, 1, 1), 1);
    const gain = wheelNumbers(undefined, undefined, { x: 0, y: 0, level: -1 }).gain[0];
    near(wheelValue(0, 0, 1, gain), 0);
    near(wheelValue(1, 0, 1, gain), 0.5);
    const gamma = wheelNumbers(undefined, { x: 0, y: 0, level: 1 }, undefined).gamma[0];
    near(wheelValue(0, 0, gamma, 1), 0);
    near(wheelValue(1, 0, gamma, 1), 1);
    expect(wheelValue(0.5, 0, gamma, 1)).toBeGreaterThan(0.6);
  });
  it("stay in range however hard they are pushed", () => {
    const n = wheelNumbers({ x: 1, y: 0, level: 1 }, { x: 0, y: 1, level: -1 }, { x: -1, y: 0, level: 1 });
    for (const v of [0, 0.3, 1]) for (let c = 0; c < 3; c++) {
      const out = wheelValue(v, n.lift[c], n.gamma[c], n.gain[c]);
      expect(out).toBeGreaterThanOrEqual(0);
      expect(out).toBeLessThanOrEqual(1);
    }
    expect(Math.min(...n.gamma)).toBeGreaterThanOrEqual(0.1);
  });
});

describe("a curve", () => {
  it("with no points, or the straight line's two, changes nothing", () => {
    for (const x of [0, 0.25, 0.9, 1]) {
      near(curveFn(undefined)(x), x);
      near(curveFn([])(x), x);
      near(curveFn([{ x: 0, y: 0 }, { x: 1, y: 1 }])(x), x);
    }
    expect(isCurveSet([])).toBe(false);
    expect(isCurveSet([{ x: 0, y: 0 }, { x: 1, y: 1 }])).toBe(false);
    expect(isCurveSet([{ x: 0, y: 0 }, { x: 0.5, y: 0.5 }, { x: 1, y: 1 }])).toBe(false);
    expect(isCurveSet([{ x: 0, y: 0.1 }, { x: 1, y: 1 }])).toBe(true);
    expect(curveTable({})).toBeNull();
    expect(curveTable({ all: [{ x: 0, y: 0 }, { x: 1, y: 1 }] })).toBeNull();
  });
  it("passes through every point, and is flat outside the first and last", () => {
    const points = [{ x: 0.1, y: 0.3 }, { x: 0.4, y: 0.2 }, { x: 0.7, y: 0.9 }, { x: 0.9, y: 0.8 }];
    const f = curveFn(points);
    for (const p of points) near(f(p.x), p.y, 1e-9);
    near(f(0), 0.3);
    near(f(1), 0.8);
  });
  it("never overshoots between two points", () => {
    const f = curveFn([{ x: 0, y: 0 }, { x: 0.45, y: 0.02 }, { x: 0.5, y: 0.98 }, { x: 1, y: 1 }]);
    let last = -1;
    for (let i = 0; i <= 400; i++) {
      const y = f(i / 400);
      expect(y).toBeGreaterThanOrEqual(last - 1e-12);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(1);
      last = y;
    }
  });
  it("is baked into a table: each colour through the curve for all, then its own", () => {
    const all = [{ x: 0, y: 0 }, { x: 0.5, y: 0.7 }, { x: 1, y: 1 }];
    const r = [{ x: 0, y: 1 }, { x: 1, y: 0 }];
    const baked = curveTable({ all, r })!;
    expect(baked.length).toBe(CURVE_STEPS * 4);
    const mid = Math.round(0.5 * (CURVE_STEPS - 1));
    near(baked[mid * 4 + 1] / 255, curveFn(all)(mid / 255), 1 / 255);
    near(baked[mid * 4] / 255, 1 - curveFn(all)(mid / 255), 1 / 255);
    expect(baked[3]).toBe(255);
    near(tableValue(baked, 1, 0.5), curveFn(all)(0.5), 2 / 255);
    near(tableValue(baked, 1, 2), 1, 1e-9); // out of range is the end
  });
});

describe("a look-up table", () => {
  it("that hands colours back changes nothing, at its steps and between them", () => {
    const same = table(5, (r, g, b) => [r, g, b]);
    for (const c of [[0, 0, 0], [1, 1, 1], [0.25, 0.5, 0.75], [0.13, 0.77, 0.41]] as Rgb[]) {
      const out = lutValue(same, c);
      for (let i = 0; i < 3; i++) near(out[i], c[i], 1 / 255);
    }
  });
  it("reads red fastest and blue slowest", () => {
    const swap = table(3, (r, g, b) => [b, g, r]);
    const out = lutValue(swap, [1, 0.5, 0]);
    near(out[0], 0, 1e-9);
    near(out[1], 0.5, 1 / 255);
    near(out[2], 1, 1e-9);
  });
});

// A colour of a hue, as strong as a colour gets: red at 0, green at 120, blue at 240.
function pure(hue: number, lightness = 0.5, saturation = 1): Rgb {
  const a = saturation * Math.min(lightness, 1 - lightness);
  const f = (n: number) => {
    const k = (n + hue / 30) % 12;
    return lightness - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
}
const bands = (colors: ColorBands) => bandNumbers(colors)!;
const nearRgb = (a: Rgb, b: Rgb, by = 1e-6) => a.forEach((v, i) => near(v, b[i], by));

describe("the eight colours a picture's own colours are changed by", () => {
  it("sit round the colour circle from red, each at its own place", () => {
    expect(BANDS).toEqual(["red", "orange", "yellow", "green", "aqua", "blue", "purple", "magenta"]);
    expect(BAND_AT).toEqual([0, 30, 60, 120, 180, 240, 275, 315]);
  });
  it("change nothing until one of them has a number that is not 0", () => {
    expect(bandNumbers(undefined)).toBeNull();
    expect(bandNumbers({})).toBeNull();
    expect(bandNumbers({ red: {}, blue: { hue: 0, saturation: 0, lightness: 0 } })).toBeNull();
    expect([areBandsSet(undefined), areBandsSet({}), areBandsSet({ aqua: { hue: 0 } }), areBandsSet({ aqua: { lightness: -0.1 } })]).toEqual([false, false, false, true]);
    expect([isBandSet(undefined), isBandSet({}), isBandSet({ saturation: 0 }), isBandSet({ saturation: 0.2 })]).toEqual([false, false, false, true]);
  });
  it("are handed on as three numbers each, in their own order: hue, saturation, lightness", () => {
    const numbers = bands({ orange: { hue: 12, lightness: -0.25 }, magenta: { saturation: 0.5 } });
    expect(numbers).toBeInstanceOf(Float32Array);
    expect(numbers.length).toBe(24);
    expect([...numbers.slice(3, 6)]).toEqual([12, 0, -0.25]);
    expect([...numbers.slice(21, 24)]).toEqual([0, 0.5, 0]);
    expect([...numbers.slice(0, 3), ...numbers.slice(6, 21)].every((n) => n === 0)).toBe(true);
  });
});

describe("how a hue shares its change between the two colours it sits between", () => {
  const numbers = bands({ red: { hue: 10 }, orange: { hue: 40, saturation: 0.5 }, magenta: { lightness: -1 } });
  it("at a colour's own place the change is that colour's alone", () => {
    nearRgb(bandChange(numbers, 0), [10, 0, 0]);
    nearRgb(bandChange(numbers, 30), [40, 0.5, 0]);
    nearRgb(bandChange(numbers, 315), [0, 0, -1]);
    nearRgb(bandChange(numbers, 120), [0, 0, 0]);
  });
  it("half way between two it is half of each, and nearer one it is more of that one", () => {
    nearRgb(bandChange(numbers, 15), [25, 0.25, 0]);
    const nearRed = bandChange(numbers, 5)[0];
    expect(nearRed).toBeGreaterThan(10);
    expect(nearRed).toBeLessThan(15); // a sixth of the way: well under a sixth of the difference, the top of a colour is flat
    nearRgb(bandChange(numbers, 45), [20, 0.25, 0]); // orange to yellow, which changes nothing
  });
  it("goes round: just under a full turn is between magenta and red, and a full turn is red again", () => {
    nearRgb(bandChange(numbers, 337.5), [5, 0, -0.5]);
    nearRgb(bandChange(numbers, 360), bandChange(numbers, 0));
    near(bandChange(numbers, 359.999)[0], 10, 1e-3);
  });
  it("the shares always add up to 1: the same change on every colour is that change at every hue", () => {
    const same = bands(Object.fromEntries(BANDS.map((band) => [band, { hue: -35, saturation: 0.4, lightness: -0.6 }])));
    for (let hue = 0; hue <= 360; hue += 0.75) nearRgb(bandChange(same, hue), [-35, 0.4, -0.6], 1e-6);
  });
});

describe("a colour through the colour bands", () => {
  it("is left exactly as it was when it is grey, or all but grey", () => {
    const all = bands(Object.fromEntries(BANDS.map((band) => [band, { hue: 60, saturation: 1, lightness: 1 }])));
    for (const grey of [0, 0.2, 0.5, 1]) expect(bandValue(all, [grey, grey, grey])).toEqual([grey, grey, grey]);
    expect(bandValue(all, [0.5, 0.5 + GREY_FROM / 2, 0.5])).toEqual([0.5, 0.5 + GREY_FROM / 2, 0.5]);
    expect(bandValue(all, [0.3, 0.31, 0.305])).toEqual([0.3, 0.31, 0.305]);
  });
  it("has its hue turned and its colour taken more the further it is from grey, and in full from a little colour on", () => {
    const drained = bands({ red: { saturation: -1 } });
    // How much of its colour a red of that much colour keeps.
    const kept = (chroma: number) => {
      const out = bandValue(drained, [0.5 + chroma / 2, 0.5 - chroma / 2, 0.5 - chroma / 2]);
      return (Math.max(...out) - Math.min(...out)) / chroma;
    };
    near(kept(GREY_FROM), 1, 1e-9);
    expect(kept(0.04)).toBeLessThan(1);
    expect(kept(0.06)).toBeLessThan(kept(0.04));
    near(kept(GREY_TO), 0, 1e-9);
    near(kept(0.5), 0, 1e-9);
    // No jump where the change comes in: a hair past the edge is a hair of change.
    expect(1 - kept(GREY_FROM + 1e-4)).toBeLessThan(1e-5);
  });
  it("is made lighter or darker by how much colour it has, over a wider stretch, so a pale colour is moved less than a strong one", () => {
    expect(PALE_TO).toBeGreaterThan(GREY_TO * 2);
    const dim = bands({ red: { lightness: -1 } });
    // How far towards black a red of that much colour goes, as a share of how far the strongest red goes.
    const fall = (chroma: number) => {
      const red: Rgb = [0.5 + chroma / 2, 0.5 - chroma / 2, 0.5 - chroma / 2];
      const out = bandValue(dim, red);
      return (0.5 - (Math.max(...out) + Math.min(...out)) / 2) / (0.5 * LIGHT_REACH);
    };
    near(fall(GREY_FROM), 0, 1e-9);
    expect(fall(GREY_TO)).toBeGreaterThan(0.05);
    expect(fall(GREY_TO)).toBeLessThan(0.2);
    expect(fall(0.25)).toBeGreaterThan(fall(GREY_TO));
    expect(fall(0.25)).toBeLessThan(1);
    near(fall(PALE_TO), 1, 1e-9);
    near(fall(0.8), 1, 1e-9);
    // Gentle all the way: for this red, one level of 255 more colour never moves its lightness by a whole level.
    let steepest = 0;
    for (let chroma = GREY_FROM; chroma < PALE_TO; chroma += 1 / 255) steepest = Math.max(steepest, (fall(chroma + 1 / 255) - fall(chroma)) * 0.5 * LIGHT_REACH * 255);
    expect(steepest).toBeGreaterThan(0.5);
    expect(steepest).toBeLessThan(1);
  });
  it("turns round the colour circle by its colour's hue", () => {
    nearRgb(bandValue(bands({ blue: { hue: -60 } }), pure(240)), pure(180));
    nearRgb(bandValue(bands({ orange: { hue: 30 } }), pure(30)), pure(60));
    nearRgb(bandValue(bands({ red: { hue: -45 } }), pure(0)), pure(315));
    // A pale and a dark one turn the same way and keep how pale or dark they are.
    nearRgb(bandValue(bands({ green: { hue: 60 } }), pure(120, 0.8, 0.5)), pure(180, 0.8, 0.5));
    nearRgb(bandValue(bands({ green: { hue: 60 } }), pure(120, 0.2, 0.9)), pure(180, 0.2, 0.9));
  });
  it("loses all its colour at saturation −1 and has twice as much at 1, never more than a colour can hold", () => {
    nearRgb(bandValue(bands({ green: { saturation: -1 } }), pure(120, 0.4, 0.8)), [0.4, 0.4, 0.4]);
    nearRgb(bandValue(bands({ green: { saturation: 1 } }), pure(120, 0.4, 0.3)), pure(120, 0.4, 0.6));
    nearRgb(bandValue(bands({ green: { saturation: 1 } }), pure(120, 0.4, 0.8)), pure(120, 0.4, 1));
    nearRgb(bandValue(bands({ green: { saturation: -0.5 } }), pure(120, 0.4, 0.8)), pure(120, 0.4, 0.4));
  });
  it("goes half the way to white at lightness 1 and half the way to black at −1", () => {
    expect(LIGHT_REACH).toBe(0.5);
    nearRgb(bandValue(bands({ red: { lightness: 1 } }), [1, 0, 0]), [1, 0.5, 0.5]);
    nearRgb(bandValue(bands({ red: { lightness: -1 } }), [1, 0, 0]), [0.5, 0, 0]);
    nearRgb(bandValue(bands({ blue: { lightness: -0.5 } }), pure(240, 0.6, 0.5)), pure(240, 0.45, 0.5));
    nearRgb(bandValue(bands({ blue: { lightness: 0.5 } }), pure(240, 0.6, 0.5)), pure(240, 0.7, 0.5));
  });
  it("leaves the colours of the other bands alone", () => {
    const blue = bands({ blue: { hue: 40, saturation: -1, lightness: -1 } });
    for (const hue of [0, 30, 60, 120, 180, 275, 315]) nearRgb(bandValue(blue, pure(hue, 0.4, 0.7)), pure(hue, 0.4, 0.7));
    // Between blue and its neighbours a colour takes part of the change.
    expect(bandValue(blue, pure(210))[2]).toBeLessThan(pure(210)[2]);
    expect(bandValue(blue, pure(258))[2]).toBeLessThan(pure(258)[2]);
  });
  it("stays a colour however hard every band is pushed, with no jump between one colour and the next", () => {
    const hard = bands({ red: { hue: 60, saturation: 1, lightness: 1 }, orange: { hue: -60, saturation: -1, lightness: -1 }, yellow: { hue: 60, lightness: 1 }, green: { hue: -60, saturation: 1 }, aqua: { saturation: -1, lightness: 1 }, blue: { hue: 60, saturation: 1, lightness: -1 }, purple: { hue: -60 }, magenta: { hue: 60, saturation: -1, lightness: 1 } });
    for (const [lightness, saturation] of [[0.5, 1], [0.15, 0.6], [0.85, 0.9], [0.5, 0.12]]) {
      let last = bandValue(hard, pure(0, lightness, saturation));
      let least = 1;
      let most = 0;
      let jump = 0;
      for (let hue = 0.05; hue <= 360.0001; hue += 0.05) {
        const out = bandValue(hard, pure(hue % 360, lightness, saturation));
        for (let i = 0; i < 3; i++) {
          least = Math.min(least, out[i]);
          most = Math.max(most, out[i]);
          jump = Math.max(jump, Math.abs(out[i] - last[i]));
        }
        last = out;
      }
      expect(least).toBeGreaterThanOrEqual(0);
      expect(most).toBeLessThanOrEqual(1);
      // A twentieth of a degree of hue never moves a channel by more than a few levels of 255.
      expect(jump).toBeGreaterThan(0);
      expect(jump).toBeLessThan(0.02);
    }
  });
});

describe("a whole grade", () => {
  const none: Baked = { wheels: null, curves: null, bands: null, lut: null, lutAmount: 0 };
  it("with no part changes nothing", () => {
    expect(isBaked(none)).toBe(false);
    expect(gradeColor(none, [0.2, 0.4, 0.6])).toEqual([0.2, 0.4, 0.6]);
    expect(isBaked({ ...none, lut: table(2, (r, g, b) => [r, g, b]), lutAmount: 0 })).toBe(false);
  });
  it("works the wheels, then the curves, then the table by its amount", () => {
    const wheels = wheelNumbers(undefined, undefined, { x: 0, y: 0, level: -1 }); // halves
    const curves = curveTable({ all: [{ x: 0, y: 1 }, { x: 1, y: 0 }] })!; // turns over
    const lut = table(2, (r, g, b) => [b, g, r]); // swaps red and blue
    const out = gradeColor({ wheels, curves, bands: null, lut, lutAmount: 1 }, [1, 1, 0]);
    // Halved: .5 .5 0. Turned over: .5 .5 1. Swapped: 1 .5 .5.
    near(out[0], 1, 2 / 255);
    near(out[1], 0.5, 2 / 255);
    near(out[2], 0.5, 2 / 255);
    const half = gradeColor({ wheels: null, curves: null, bands: null, lut, lutAmount: 0.5 }, [1, 0, 0]);
    near(half[0], 0.5, 1e-9);
    near(half[2], 0.5, 1e-9);
  });
  it("works the colour bands after the curves and before the table", () => {
    const curves = curveTable({ all: [{ x: 0, y: 1 }, { x: 1, y: 0 }] })!; // turns over
    const lut = table(2, (r, g, b) => [b, g, r]); // swaps red and blue
    const blueToAqua = bandNumbers({ blue: { hue: -60 } })!;
    expect(isBaked({ ...none, bands: blueToAqua })).toBe(true);
    // Yellow turned over is blue, which the bands turn to aqua, which the table swaps back to yellow. Were the bands
    // worked first they would find a yellow and leave it, and the end would be red.
    nearRgb(gradeColor({ wheels: null, curves, bands: blueToAqua, lut, lutAmount: 1 }, [1, 1, 0]), [1, 1, 0], 2 / 255);
    nearRgb(gradeColor({ ...none, bands: blueToAqua }, [0, 0, 1]), [0, 1, 1]);
  });
});
