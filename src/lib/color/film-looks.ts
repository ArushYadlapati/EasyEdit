import { BANDS, NO_WHEEL, RED_ANGLE, isCurveSet, type BandChange, type ColorBands, type CurvePoint, type Wheel } from "./grade";

// Film looks: ready-made grades with names a person knows from the cinema. Each is made of the same parts a person
// could set by hand: the three wheels, the curves, the eight colours' changes, and a few of the picture's colour and
// effect numbers. One is put on with a single change that gives every wheel, curve and colour, so it takes the place
// of whatever grade was there, and sets its own few numbers. A look-up table is not a look's to give or to take: the
// picture keeps the one it has, and so it keeps every number the look has no use for.
// Like the rest of this folder it imports nothing from outside it.

// The colour and effect numbers a look may set. The first six are the ones the simple colour looks set
// (timeline/adjust.ts LOOK_KEYS).
export const FILM_ADJUST_KEYS = ["brightness", "contrast", "saturation", "temperature", "hue", "vignette", "grain", "glow"] as const;
// The numbers that shape a glow, which a look sets only with a glow.
export const FILM_GLOW_KEYS = ["glowSpread", "glowThreshold"] as const;
const FILM_KEYS = [...FILM_ADJUST_KEYS, ...FILM_GLOW_KEYS];
export type FilmAdjustKey = (typeof FILM_ADJUST_KEYS)[number] | (typeof FILM_GLOW_KEYS)[number];

export type FilmGrade = { lift?: Wheel; gamma?: Wheel; gain?: Wheel; curve?: CurvePoint[]; curveR?: CurvePoint[]; curveG?: CurvePoint[]; curveB?: CurvePoint[]; colors?: ColorBands };
// about: one plain line on what the look does, for a menu's hint and for the guide agents read.
export type FilmLook = { id: string; label: string; about: string; grade: FilmGrade; adjust: Partial<Record<FilmAdjustKey, number>> };

const places = (n: number) => Number(n.toFixed(3));

// A wheel's puck pushed towards a hue of the colour circle (red 0, orange 30, yellow 60, green 120, teal 190,
// blue 240), by a share of the way to the rim, with its brightness slider.
function towards(hue: number, reach: number, level = 0): Wheel {
  const angle = ((RED_ANGLE + hue) * Math.PI) / 180;
  return { x: places(reach * Math.cos(angle)), y: places(reach * Math.sin(angle)), level };
}
// A curve through these places, each [in, out].
const through = (...points: [number, number][]): CurvePoint[] => points.map(([x, y]) => ({ x, y }));

export const FILM_LOOKS: readonly FilmLook[] = [
  {
    id: "teal_orange",
    label: "Teal and orange",
    about: "Shadows and skies go teal while skin stays warm: the look of a big action film.",
    grade: {
      lift: towards(195, 0.4),
      gamma: towards(35, 0.08),
      gain: towards(35, 0.12),
      curve: through([0, 0], [0.25, 0.21], [0.75, 0.79], [1, 1]),
      colors: {
        orange: { saturation: 0.2 },
        yellow: { hue: -8, saturation: -0.1 },
        green: { hue: 25, saturation: -0.35 },
        aqua: { hue: 6, saturation: 0.15 },
        blue: { hue: -22, saturation: 0.1 },
        purple: { hue: -15, saturation: -0.3 },
        magenta: { saturation: -0.3 },
      },
    },
    adjust: {},
  },
  {
    id: "bleach_bypass",
    label: "Bleach bypass",
    about: "Hard contrast with most of the color drained out, silvery and gritty.",
    grade: {
      lift: towards(210, 0.15),
      curve: through([0, 0], [0.2, 0.12], [0.5, 0.5], [0.8, 0.9], [1, 1]),
      colors: { red: { saturation: -0.1 }, orange: { saturation: 0.15 }, blue: { saturation: -0.2 } },
    },
    adjust: { saturation: -0.4, grain: 0.12 },
  },
  {
    id: "film_print",
    label: "Film print",
    about: "A cinema print: gentle contrast, warm highlights, cooler shadows, deeper reds and quieter greens.",
    grade: {
      lift: towards(215, 0.25),
      gain: towards(45, 0.1),
      curve: through([0, 0.03], [0.2, 0.17], [0.5, 0.52], [0.8, 0.86], [1, 0.97]),
      curveB: through([0, 0.02], [0.5, 0.48], [1, 0.96]),
      colors: {
        red: { hue: 4, saturation: 0.08, lightness: -0.08 },
        orange: { saturation: 0.08 },
        yellow: { hue: -6, saturation: -0.1 },
        green: { hue: 10, saturation: -0.25, lightness: -0.05 },
        aqua: { hue: 5, saturation: -0.1 },
        blue: { hue: -10, saturation: -0.1, lightness: -0.1 },
      },
    },
    adjust: { grain: 0.1 },
  },
  {
    id: "cool_thriller",
    label: "Cool thriller",
    about: "Cold and tense: blue-green shadows, crushed blacks, and the warm colors held back.",
    grade: {
      lift: towards(225, 0.22),
      gamma: towards(195, 0.12, -0.06),
      gain: towards(205, 0.14),
      curve: through([0, 0], [0.25, 0.17], [0.7, 0.72], [1, 0.96]),
      colors: {
        red: { saturation: -0.25 },
        orange: { saturation: -0.1 },
        yellow: { hue: 10, saturation: -0.5 },
        green: { hue: 15, saturation: -0.45 },
        blue: { lightness: -0.1 },
        purple: { saturation: -0.3 },
        magenta: { saturation: -0.4 },
      },
    },
    adjust: { saturation: -0.2, vignette: 0.2 },
  },
  {
    id: "warm_film",
    label: "Warm film",
    about: "Soft and nostalgic: warm light, lifted blacks, muted blues, a little grain and a soft glow.",
    grade: {
      lift: towards(20, 0.12),
      gamma: towards(35, 0.1),
      gain: towards(40, 0.15),
      curve: through([0, 0.04], [0.3, 0.3], [0.7, 0.74], [1, 0.96]),
      colors: {
        orange: { saturation: 0.15 },
        yellow: { hue: -8, saturation: 0.05 },
        green: { hue: -14, saturation: -0.2 },
        aqua: { saturation: -0.15 },
        blue: { hue: -6, saturation: -0.2 },
        purple: { saturation: -0.2 },
      },
    },
    adjust: { grain: 0.1, glow: 0.15, glowSpread: 0.5, glowThreshold: 0.7 },
  },
  {
    id: "day_for_night",
    label: "Day for night",
    about: "Daylight footage made to read as night: dark, blue, and nearly colorless.",
    grade: {
      lift: towards(230, 0.2),
      gamma: towards(215, 0.2, -0.25),
      gain: towards(220, 0.35, -0.45),
      curve: through([0, 0], [0.5, 0.4], [1, 0.85]),
      colors: {
        red: { saturation: -0.5 },
        orange: { saturation: -0.5, lightness: -0.15 },
        yellow: { saturation: -0.6, lightness: -0.2 },
        green: { saturation: -0.5, lightness: -0.1 },
        aqua: { saturation: -0.2 },
        blue: { lightness: -0.15 },
        magenta: { saturation: -0.5 },
      },
    },
    adjust: { contrast: 0.1, saturation: -0.3, vignette: 0.35 },
  },
  {
    id: "faded_matte",
    label: "Faded matte",
    about: "Blacks lifted to a soft gray and whites held back, with the colors a little quieter.",
    grade: {
      lift: towards(170, 0.08),
      gain: towards(45, 0.08),
      curve: through([0, 0.1], [0.25, 0.28], [0.75, 0.76], [1, 0.93]),
      colors: { red: { saturation: -0.1 }, green: { saturation: -0.2 }, blue: { hue: -6, saturation: -0.15 }, magenta: { saturation: -0.2 } },
    },
    adjust: { saturation: -0.12 },
  },
  {
    id: "golden_hour",
    label: "Golden hour",
    about: "Low evening sun: golden highlights that glow, warm greens and a deeper sky.",
    grade: {
      lift: towards(340, 0.1),
      gamma: towards(35, 0.1, 0.04),
      gain: towards(42, 0.2),
      curve: through([0, 0], [0.3, 0.28], [0.7, 0.74], [1, 1]),
      colors: {
        red: { saturation: 0.1 },
        orange: { saturation: 0.2, lightness: 0.05 },
        yellow: { hue: -12, saturation: 0.15 },
        green: { hue: -18, saturation: -0.15 },
        aqua: { hue: 14, saturation: -0.1 },
        blue: { saturation: -0.15, lightness: -0.1 },
      },
    },
    adjust: { saturation: 0.08, vignette: 0.12, glow: 0.2, glowSpread: 0.6, glowThreshold: 0.65 },
  },
];

export type FilmPatch = {
  // Left out when there is no number to set.
  adjust?: Partial<Record<FilmAdjustKey, number>>;
  grade: { lift: Wheel; gamma: Wheel; gain: Wheel; curve: CurvePoint[]; curveR: CurvePoint[]; curveG: CurvePoint[]; curveB: CurvePoint[]; colors: ColorBands };
};

const copyBands = (colors: ColorBands | undefined): ColorBands => Object.fromEntries(Object.entries(colors ?? {}).map(([band, change]) => [band, { ...change }]));
const copyCurve = (points: readonly CurvePoint[] | undefined): CurvePoint[] => (points ?? []).map((p) => ({ ...p }));

// A look as the `patch` of one update_clip: every wheel, every curve and the eight colours (at rest where the look
// leaves one alone), and the look's own colour and effect numbers. Every other number is the picture's and is left
// as it is. from: the look the picture had until now, whose own numbers go back to 0 where the new look does not set
// them, so one look after another leaves nothing of the first. null: a look taken off, its grade at rest.
export function filmLookPatch(look: FilmLook | null, from: FilmLook | null = null): FilmPatch {
  const adjust: Partial<Record<FilmAdjustKey, number>> = {};
  for (const key of FILM_KEYS) {
    const value = look?.adjust[key] ?? (from?.adjust[key] === undefined ? undefined : 0);
    if (value !== undefined) adjust[key] = value;
  }
  const grade = look?.grade ?? {};
  return {
    ...(Object.keys(adjust).length > 0 && { adjust }),
    grade: {
      lift: { ...(grade.lift ?? NO_WHEEL) },
      gamma: { ...(grade.gamma ?? NO_WHEEL) },
      gain: { ...(grade.gain ?? NO_WHEEL) },
      curve: copyCurve(grade.curve),
      curveR: copyCurve(grade.curveR),
      curveG: copyCurve(grade.curveG),
      curveB: copyCurve(grade.curveB),
      colors: copyBands(grade.colors),
    },
  };
}

const WHEEL_KEYS = ["lift", "gamma", "gain"] as const;
const CURVE_KEYS = ["curve", "curveR", "curveG", "curveB"] as const;
const BAND_PARTS: readonly (keyof BandChange)[] = ["hue", "saturation", "lightness"];

const sameWheel = (a: Wheel | undefined, b: Wheel | undefined) => (a?.x ?? 0) === (b?.x ?? 0) && (a?.y ?? 0) === (b?.y ?? 0) && (a?.level ?? 0) === (b?.level ?? 0);
// Two curves are the same when both are the straight line, or point for point.
function sameCurve(a: readonly CurvePoint[] | undefined, b: readonly CurvePoint[] | undefined): boolean {
  if (!isCurveSet(a) || !isCurveSet(b)) return !isCurveSet(a) && !isCurveSet(b);
  return a.length === b.length && a.every((p, i) => p.x === b[i].x && p.y === b[i].y);
}
const sameBands = (a: ColorBands | undefined, b: ColorBands | undefined) => BANDS.every((band) => BAND_PARTS.every((part) => (a?.[band]?.[part] ?? 0) === (b?.[band]?.[part] ?? 0)));

type GradeOf = (FilmGrade & { lut?: string | null; lutAmount?: number }) | undefined;

// Whether a picture's wheels, curves and colours are these, whatever its table.
const sameGrade = (grade: GradeOf, to: FilmPatch["grade"]) =>
  WHEEL_KEYS.every((key) => sameWheel(grade?.[key], to[key])) && CURVE_KEYS.every((key) => sameCurve(grade?.[key], to[key])) && sameBands(grade?.colors, to.colors);

// The look whose wheels, curves and colours a picture has, whatever its numbers (one may have been changed by hand
// since): the look whose numbers it may still carry. Null for a grade at rest and for a grade that is no look's.
export function filmLookOfGrade(grade: GradeOf): FilmLook | null {
  return FILM_LOOKS.find((look) => sameGrade(grade, filmLookPatch(look).grade)) ?? null;
}

// The look whose numbers a picture may still carry, which the next look (or None) takes back to 0: the look whose
// wheels, curves and colours it has, or, once those were changed by hand, the look whose own numbers it still has,
// every one of them (the one with the most, where several fit). Null when neither: its numbers are its own.
export function filmLookBefore(grade: GradeOf, adjust: Partial<Record<string, number>> | undefined): FilmLook | null {
  const byGrade = filmLookOfGrade(grade);
  if (byGrade) return byGrade;
  let best: FilmLook | null = null;
  for (const look of FILM_LOOKS) {
    const own = Object.entries(look.adjust);
    if (own.length === 0 || !own.every(([key, value]) => (adjust?.[key] ?? 0) === value)) continue;
    if (!best || own.length > Object.keys(best.adjust).length) best = look;
  }
  return best;
}

// The look a picture has: the one whose wheels, curves, colours and own numbers it has, whatever table it has and
// whatever its other numbers are. "none" while no wheel is moved, no curve bent and no colour changed; null when
// those are no look's (a grade made by hand, or a look changed since).
export function filmLookMatch(grade: GradeOf, adjust: Partial<Record<string, number>> | undefined): string | null {
  if (sameGrade(grade, filmLookPatch(null).grade)) return "none";
  const look = filmLookOfGrade(grade);
  return look && Object.entries(look.adjust).every(([key, value]) => (adjust?.[key] ?? 0) === value) ? look.id : null;
}
