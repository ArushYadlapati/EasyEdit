// A picture's colour grade as plain numbers: three wheels (shadows, midtones, highlights), curves, a change for each
// of eight colours of the picture's own, and a look-up table (LUT). It imports nothing, so the shader that grades on
// the graphics card and the tests that check it share one definition of every step. Colours are 0 to 1, as stored
// (sRGB), which is what a LUT made for video expects.

export type CurvePoint = { x: number; y: number };
// Where a wheel's puck sits (x right, y up, inside the unit circle) and its brightness slider, −1 to 1.
export type Wheel = { x: number; y: number; level: number };
export type Rgb = [number, number, number];

export const NO_WHEEL: Readonly<Wheel> = Object.freeze({ x: 0, y: 0, level: 0 });

export function isWheelSet(wheel: Wheel | undefined): wheel is Wheel {
  return !!wheel && (wheel.x !== 0 || wheel.y !== 0 || wheel.level !== 0);
}

export function isCurveSet(points: readonly CurvePoint[] | undefined): points is readonly CurvePoint[] {
  return !!points && points.length >= 2 && points.some((p) => p.x !== p.y);
}

// The angle red sits at on a wheel, in degrees counter-clockwise from the right. Yellow, green, cyan, blue and magenta
// follow counter-clockwise, sixty degrees apart, which puts them where a vectorscope and other editors' wheels do.
export const RED_ANGLE = 105;

const RAD = Math.PI / 180;

// The colour a puck pushes towards: how much each of red, green and blue moves, −1 to 1. The three always add up to
// 0, so a push changes the colour and not the brightness.
export function wheelTint(wheel: Wheel): Rgb {
  const reach = Math.min(1, Math.hypot(wheel.x, wheel.y));
  if (reach === 0) return [0, 0, 0];
  const hue = Math.atan2(wheel.y, wheel.x) - RED_ANGLE * RAD;
  return [reach * Math.cos(hue), reach * Math.cos(hue - 120 * RAD), reach * Math.cos(hue - 240 * RAD)];
}

// How far a full push moves each kind of wheel.
const LIFT_TINT = 0.2;
const LIFT_LEVEL = 0.25;
const GAIN_TINT = 0.4;
const GAIN_LEVEL = 0.5;
const GAMMA_TINT = 0.4;
const GAMMA_LEVEL = 0.5;

// The three wheels as the numbers each channel is worked with: lift is added to the dark end, gain multiplies, and
// gamma bends the middle (the channel is raised to its inverse).
export type WheelNumbers = { lift: Rgb; gamma: Rgb; gain: Rgb };

export const NO_WHEELS: WheelNumbers = { lift: [0, 0, 0], gamma: [1, 1, 1], gain: [1, 1, 1] };

export function wheelNumbers(lift: Wheel | undefined, gamma: Wheel | undefined, gain: Wheel | undefined): WheelNumbers {
  const l = lift ?? NO_WHEEL;
  const m = gamma ?? NO_WHEEL;
  const g = gain ?? NO_WHEEL;
  const lt = wheelTint(l);
  const mt = wheelTint(m);
  const gt = wheelTint(g);
  const each = (f: (i: number) => number): Rgb => [f(0), f(1), f(2)];
  return {
    lift: each((i) => LIFT_TINT * lt[i] + LIFT_LEVEL * l.level),
    gamma: each((i) => Math.max(0.1, 1 + GAMMA_TINT * mt[i] + GAMMA_LEVEL * m.level)),
    gain: each((i) => Math.max(0, 1 + GAIN_TINT * gt[i] + GAIN_LEVEL * g.level)),
  };
}

const clamp01 = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n);

// One channel through the wheels: lifted from the dark end, multiplied, then its middle bent.
export function wheelValue(value: number, lift: number, gamma: number, gain: number): number {
  const lifted = clamp01((value + lift * (1 - value)) * gain);
  return Math.pow(lifted, 1 / gamma);
}

// A curve through its points, as a function from 0–1 to 0–1. It never overshoots between two points (a monotone
// cubic), so pulling one point never makes a bump somewhere else. Before the first point and after the last it is
// flat. Fewer than two points is the straight line.
export function curveFn(points: readonly CurvePoint[] | undefined): (x: number) => number {
  if (!points || points.length < 2) return clamp01;
  const n = points.length;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) slope.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  // Each point's tangent: the mean of the slopes either side, flattened where the curve turns and held back where it
  // would overshoot (Fritsch and Carlson).
  const tangent: number[] = [slope[0]];
  for (let i = 1; i < n - 1; i++) tangent.push(slope[i - 1] * slope[i] <= 0 ? 0 : (slope[i - 1] + slope[i]) / 2);
  tangent.push(slope[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (slope[i] === 0) {
      tangent[i] = 0;
      tangent[i + 1] = 0;
      continue;
    }
    const a = tangent[i] / slope[i];
    const b = tangent[i + 1] / slope[i];
    const far = a * a + b * b;
    if (far > 9) {
      const pull = 3 / Math.sqrt(far);
      tangent[i] = pull * a * slope[i];
      tangent[i + 1] = pull * b * slope[i];
    }
  }
  return (x: number) => {
    if (x <= xs[0]) return clamp01(ys[0]);
    if (x >= xs[n - 1]) return clamp01(ys[n - 1]);
    let i = 0;
    while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i];
    const t = (x - xs[i]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return clamp01((2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * tangent[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * tangent[i + 1]);
  };
}

export type Curves = { all?: readonly CurvePoint[]; r?: readonly CurvePoint[]; g?: readonly CurvePoint[]; b?: readonly CurvePoint[] };

export const CURVE_STEPS = 256;

// The curves as one table of 256 steps, four bytes a step (red, green, blue, and a spare that is always 255), which
// is the picture a shader reads them from. Each channel goes through the curve for all three first, then its own.
// Null when no curve bends anything.
export function curveTable(curves: Curves): Uint8Array | null {
  if (![curves.all, curves.r, curves.g, curves.b].some(isCurveSet)) return null;
  const all = curveFn(curves.all);
  const each = [curveFn(curves.r), curveFn(curves.g), curveFn(curves.b)];
  const table = new Uint8Array(CURVE_STEPS * 4);
  for (let i = 0; i < CURVE_STEPS; i++) {
    const through = all(i / (CURVE_STEPS - 1));
    for (let c = 0; c < 3; c++) table[i * 4 + c] = Math.round(each[c](through) * 255);
    table[i * 4 + 3] = 255;
  }
  return table;
}

// One channel through the table, between its two nearest steps, as a shader's sampler reads it.
export function tableValue(table: Uint8Array, channel: number, value: number): number {
  const at = clamp01(value) * (CURVE_STEPS - 1);
  const i = Math.min(CURVE_STEPS - 2, Math.floor(at));
  const t = at - i;
  return (table[i * 4 + channel] * (1 - t) + table[(i + 1) * 4 + channel] * t) / 255;
}

// The eight colours a picture's own colours can be changed by, and where each sits round the colour circle, in
// degrees: red at 0, green at 120, blue at 240. Each stands for the hues round it, as far as the next one each way.
export const BANDS = ["red", "orange", "yellow", "green", "aqua", "blue", "purple", "magenta"] as const;
export type Band = (typeof BANDS)[number];
export const BAND_AT: readonly number[] = [0, 30, 60, 120, 180, 240, 275, 315];
// What one of them does to the colours near it: hue turns them round the circle, in degrees; saturation takes their
// colour away (−1: all of it) or gives them more (1: twice as much); lightness moves them towards black (−1) or
// white (1), a strong colour by all of it and a pale one by less. Absent is 0, which changes nothing.
export type BandChange = { hue?: number; saturation?: number; lightness?: number };
export type ColorBands = Partial<Record<Band, BandChange>>;
// How far a full lightness takes a colour: this share of the way to white, or to black.
export const LIGHT_REACH = 0.5;
// A grey has no hue, and the little colour that noise gives it changes hue from one frame to the next. So a colour is
// changed by how far it is from grey: not at all up to GREY_FROM between its strongest and weakest channel, in full
// from GREY_TO on, and smoothly in between.
export const GREY_FROM = 0.02;
export const GREY_TO = 0.1;
// Lightness comes in over a wider stretch, in full only from PALE_TO. A turn of hue or a change of saturation moves
// a pale colour only a little, as it has little colour to move; a change of lightness would move it as far as a
// strong one, and a pale sky, whose little colour is uneven from pixel to pixel, would come out in blotches.
export const PALE_TO = 0.4;

export function isBandSet(change: BandChange | undefined): boolean {
  return !!change && ((change.hue ?? 0) !== 0 || (change.saturation ?? 0) !== 0 || (change.lightness ?? 0) !== 0);
}

export function areBandsSet(colors: ColorBands | undefined): boolean {
  return !!colors && BANDS.some((band) => isBandSet(colors[band]));
}

// The colours' changes that change the picture, in the bands' own order: each colour with a number off 0, with only
// those numbers. A number at 0 and a number left out are the same, so two sets that change the picture alike come out
// the same here.
export function bandsSet(colors: ColorBands | undefined): ColorBands {
  const set: ColorBands = {};
  for (const band of BANDS) {
    const change = Object.entries(colors?.[band] ?? {}).filter(([, value]) => value !== 0);
    if (change.length > 0) set[band] = Object.fromEntries(change);
  }
  return set;
}

// The eight colours' changes as the numbers the shader is handed: hue, saturation and lightness for each, in the
// bands' own order. Null when none changes anything.
export function bandNumbers(colors: ColorBands | undefined): Float32Array | null {
  if (!colors || !areBandsSet(colors)) return null;
  const numbers = new Float32Array(BANDS.length * 3);
  BANDS.forEach((band, i) => numbers.set([colors[band]?.hue ?? 0, colors[band]?.saturation ?? 0, colors[band]?.lightness ?? 0], i * 3));
  return numbers;
}

// From 0 to 1 with no corner at either end.
const ease = (t: number) => t * t * (3 - 2 * t);

// The change a hue takes: [hue, saturation, lightness]. A hue sits between two of the eight colours and shares their
// changes, more of the nearer one, so the two shares always add up to 1 and a colour's change fades into the next
// colour's with no edge. Written as red's change plus each step to the next colour, taken as far as the hue has gone
// between the two: that has no "which two" to decide, so a hue on a colour's own place is never in doubt. hue: degrees.
export function bandChange(numbers: ArrayLike<number>, hue: number): Rgb {
  const out: Rgb = [numbers[0], numbers[1], numbers[2]];
  for (let i = 0; i < BANDS.length; i++) {
    const from = BAND_AT[i];
    const to = i + 1 < BANDS.length ? BAND_AT[i + 1] : 360;
    const share = ease(clamp01((hue - from) / (to - from)));
    const next = ((i + 1) % BANDS.length) * 3;
    for (let c = 0; c < 3; c++) out[c] += (numbers[next + c] - numbers[i * 3 + c]) * share;
  }
  return out;
}

// One colour through the eight colours' changes. It is read as a hue, how much colour it has and how light it is
// (HSL); its hue picks the change, which is then made to those three, and it is put back together.
export function bandValue(numbers: ArrayLike<number>, rgb: Rgb): Rgb {
  const high = Math.max(rgb[0], rgb[1], rgb[2]);
  const low = Math.min(rgb[0], rgb[1], rgb[2]);
  const chroma = high - low;
  const fade = ease(clamp01((chroma - GREY_FROM) / (GREY_TO - GREY_FROM)));
  if (!(fade > 0)) return rgb;
  let hue: number;
  if (high === rgb[0]) hue = ((((rgb[1] - rgb[2]) / chroma) % 6) + 6) % 6;
  else if (high === rgb[1]) hue = (rgb[2] - rgb[0]) / chroma + 2;
  else hue = (rgb[0] - rgb[1]) / chroma + 4;
  hue *= 60;
  const change = bandChange(numbers, hue);
  let light = (high + low) / 2;
  // How much colour it has, as a share of the most a colour this light can hold.
  let colour = chroma / (1 - Math.abs(2 * light - 1));
  hue += change[0] * fade;
  colour = clamp01(colour * (1 + change[1] * fade));
  const lighter = change[2] * ease(clamp01((chroma - GREY_FROM) / (PALE_TO - GREY_FROM)));
  light += lighter * LIGHT_REACH * (lighter > 0 ? 1 - light : light);
  const reach = colour * Math.min(light, 1 - light);
  const channel = (n: number) => {
    const k = (((n + hue / 30) % 12) + 12) % 12;
    return light - reach * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [channel(0), channel(8), channel(4)];
}

// A look-up table: `size` steps along each of red, green and blue, three bytes a colour, red changing fastest and blue
// slowest (the order a .cube file lists them in).
export type Lut = { size: number; data: Uint8Array };

// A colour through a table, blended between the eight table colours around it.
export function lutValue(lut: Lut, rgb: Rgb): Rgb {
  const { size, data } = lut;
  const last = size - 1;
  const at = rgb.map((v) => clamp01(v) * last);
  const lo = at.map((v) => Math.min(last - 1, Math.floor(v)));
  const t = at.map((v, i) => v - lo[i]);
  const out: Rgb = [0, 0, 0];
  for (let corner = 0; corner < 8; corner++) {
    const dr = corner & 1;
    const dg = (corner >> 1) & 1;
    const db = (corner >> 2) & 1;
    const weight = (dr ? t[0] : 1 - t[0]) * (dg ? t[1] : 1 - t[1]) * (db ? t[2] : 1 - t[2]);
    if (weight === 0) continue;
    const i = ((lo[2] + db) * size * size + (lo[1] + dg) * size + (lo[0] + dr)) * 3;
    out[0] += (data[i] / 255) * weight;
    out[1] += (data[i + 1] / 255) * weight;
    out[2] += (data[i + 2] / 255) * weight;
  }
  return out;
}

// Everything a grade does to one colour, ready to run: the wheels' numbers, the curves' table, the eight colours'
// changes (bandNumbers) and the look-up table with how much of it is mixed in. A part that changes nothing is null.
export type Baked = { wheels: WheelNumbers | null; curves: Uint8Array | null; bands: Float32Array | null; lut: Lut | null; lutAmount: number };

export function isBaked(baked: Baked): boolean {
  return baked.wheels !== null || baked.curves !== null || baked.bands !== null || (baked.lut !== null && baked.lutAmount > 0);
}

// One colour through a grade: wheels, then curves, then the eight colours' changes, then the look-up table. The
// shader does the same four steps in the same order.
export function gradeColor(baked: Baked, rgb: Rgb): Rgb {
  let out: Rgb = [clamp01(rgb[0]), clamp01(rgb[1]), clamp01(rgb[2])];
  const { wheels, curves, bands, lut } = baked;
  if (wheels) out = [0, 1, 2].map((i) => wheelValue(out[i], wheels.lift[i], wheels.gamma[i], wheels.gain[i])) as Rgb;
  if (curves) out = [0, 1, 2].map((i) => tableValue(curves, i, out[i])) as Rgb;
  if (bands) out = bandValue(bands, out);
  if (lut && baked.lutAmount > 0) {
    const through = lutValue(lut, out);
    out = [0, 1, 2].map((i) => out[i] + (through[i] - out[i]) * baked.lutAmount) as Rgb;
  }
  return out;
}
