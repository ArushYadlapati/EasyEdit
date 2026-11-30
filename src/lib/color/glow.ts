// A glow: the bright parts of a picture, blurred and laid back over it as light. The graphics card draws it
// (render/finish-gl.ts) in three small steps: the bright parts are gathered into a smaller picture, that picture is
// blurred sideways and then up and down, and the light is laid over the picture it came from. Every number those steps
// work from is worked out here in plain code, which imports nothing, so it can be tested where no graphics card is.

export type Size = { width: number; height: number };
type Rgb = [number, number, number];
type Rgba = [number, number, number, number];

// How far a glow reaches, as a share of the frame's shorter side: with no spread and with all of it.
export const GLOW_REACH_LEAST = 0.015;
export const GLOW_REACH_MOST = 0.08;
// How soft the threshold is: a part starts to glow this share under the threshold and glows in full this share over.
export const GLOW_KNEE = 0.25;
// At full strength the light laid over the picture is this many times the light gathered.
export const GLOW_GAIN = 2;
// The blur reads this many pixels to each side of the one it is working out, and is at most this wide (the width of
// a bell curve, in the small picture's own pixels). The reach is two widths.
export const GLOW_TAPS = 8;
export const GLOW_SIGMA = 3;
// The bright parts are gathered about this many project pixels fine, in a preview of any size and in the export, so
// a small highlight glows the same in both: a whole number of canvas pixels to each pixel gathered, never more than
// GLOW_COARSEST.
export const GLOW_FINE = 2;
export const GLOW_COARSEST = 4;

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

// How far the glow reaches, in project pixels. spread: 0 to 1.
export function glowRadius(spread: number, frame: Size): number {
  return Math.min(frame.width, frame.height) * (GLOW_REACH_LEAST + (GLOW_REACH_MOST - GLOW_REACH_LEAST) * clamp(spread, 0, 1));
}

// How far past what gives it a glow's light can land, in project pixels: the blur reads GLOW_TAPS of its small
// picture's pixels to each side, and one more for a read between two of them, where GLOW_SIGMA of them are the bell's
// width, half the reach. spread: 0 to 1.
export function glowSpill(spread: number, frame: Size): number {
  return ((GLOW_TAPS + 1) / GLOW_SIGMA) * (glowRadius(spread, frame) / 2);
}

// How much of its own light a part gives the glow, 0 to 1. light: how bright the part is, 0 to 1. threshold: how
// bright a part must be to glow, 0 to 1; at 0 every part gives all of its light.
export function glowWeight(light: number, threshold: number): number {
  if (threshold <= 0) return 1;
  const low = threshold * (1 - GLOW_KNEE);
  const high = threshold * (1 + GLOW_KNEE);
  const t = clamp((light - low) / (high - low), 0, 1);
  return t * t * (3 - 2 * t);
}

// The light one colour gives the glow. A colour is as bright as its brightest part, so a strong red or blue glows as
// a white does, and the light keeps the colour's own hue.
export function glowLight(rgb: Readonly<Rgb>, threshold: number): Rgb {
  const w = glowWeight(Math.max(rgb[0], rgb[1], rgb[2]), threshold);
  return [rgb[0] * w, rgb[1] * w, rgb[2] * w];
}

// The blur's weights: the middle pixel's, then each step out from it. Both sides counted, they add up to 1, so the
// blur spreads the light and neither adds any nor loses any. sigma: the bell's width, in pixels.
export function gaussWeights(sigma: number, taps = GLOW_TAPS): number[] {
  const weights = [1];
  for (let i = 1; i <= taps; i++) weights.push(sigma > 0.01 ? Math.exp(-(i * i) / (2 * sigma * sigma)) : 0);
  const sum = weights[0] + 2 * weights.slice(1).reduce((a, b) => a + b, 0);
  return weights.map((w) => w / sum);
}

// The sizes a glow is worked at. bright: the picture the bright parts are gathered into. gather: how far from the
// middle of each of its pixels the four places it is gathered from lie, in its own pixels. A quarter puts each on a
// canvas pixel of its own when two go into one; when bright is the canvas's own size it is 0, the one pixel read four
// times, because a place between two pixels is a mix of them and a mix is judged dimmer than the brighter of the two.
// small: the picture the light is blurred in. lod: which of bright's smaller copies the blur reads (0 its own size, 1
// half, and so on, parts between allowed). sigma: the blur's width in small's own pixels, sideways and up and down.
export type GlowPlan = { bright: Size; gather: number; small: Size; lod: number; sigma: { x: number; y: number } };

// project: the project's size. scale: canvas pixels per project pixel. canvas: the canvas being drawn, in its own
// pixels. A half-size preview and the full export come out with the same bright and small pictures, which is what
// makes them glow alike.
export function glowPlan(spread: number, project: Size, scale: number, canvas: Size): GlowPlan {
  // The blur is half the reach wide, in canvas pixels.
  const sigma = (glowRadius(spread, project) / 2) * scale;
  // Canvas pixels to one pixel of the small picture: enough that the blur is GLOW_SIGMA of them wide. A canvas too
  // small for that is blurred at its own size, with a narrower bell.
  const coarse = Math.max(1, sigma / GLOW_SIGMA);
  // Canvas pixels to one pixel of the bright picture: a whole number, and never so many that it is the smaller.
  const fine = clamp(Math.round(GLOW_FINE * scale), 1, Math.min(Math.floor(coarse), GLOW_COARSEST));
  const sized = (by: number): Size => ({ width: Math.max(1, Math.ceil(canvas.width / by)), height: Math.max(1, Math.ceil(canvas.height / by)) });
  const bright = sized(fine);
  const small = sized(coarse);
  return {
    bright,
    gather: fine === 1 ? 0 : 0.25,
    small,
    lod: Math.max(0, Math.log2(bright.width / small.width)),
    sigma: { x: (sigma * small.width) / canvas.width, y: (sigma * small.height) / canvas.height },
  };
}

// The picture with the glow's light laid over it. under: the picture's colour there, each part already multiplied by
// how solid it is (as a canvas keeps it), then how solid. light: the glow's light there. The light brightens what is
// there as a screen does, so nothing goes past white; where the picture is see-through the light lands by itself, as
// solid as its brightest part. The result is always a colour a canvas can take: no part brighter than it is solid.
export function glowOver(under: Readonly<Rgba>, light: Readonly<Rgb>): Rgba {
  const g = light.map((v) => clamp(v, 0, 1));
  const solid = Math.max(g[0], g[1], g[2]);
  const over = (c: number, l: number) => c + l - c * l;
  return [over(under[0], g[0]), over(under[1], g[1]), over(under[2], g[2]), over(under[3], solid)];
}
