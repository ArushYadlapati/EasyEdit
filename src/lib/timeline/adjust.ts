import { BlendMode, type Adjust } from "./types";

// A picture's colour and focus changes. Every one is 0 when the picture is as recorded: brightness, contrast,
// saturation and temperature run from −1 to 1 (temperature: cooler to warmer), hue is degrees round the colour wheel,
// blur is project pixels and vignette how dark the corners get, 0 to 1.
export const TONE_KEYS = ["brightness", "contrast", "saturation", "temperature", "hue", "blur", "vignette"] as const;
// The stylised effects: how sharp, how grainy, how far red and blue are pulled apart, how glitchy, how much like a
// worn video tape, how much its bright parts glow and how far it is blurred towards its middle, each 0 to 1; the side
// of a pixelated picture's blocks and the length of a blur along one line, in project pixels. Each is off at 0.
export const STYLE_KEYS = ["sharpen", "grain", "pixelate", "split", "glitch", "vhs", "glow", "dirBlur", "zoomBlur"] as const;
// Numbers that only shape one of those effects, each with the effect it shapes: how far a glow reaches and how bright
// a part must be to glow, each 0 to 1, and the angle of the line a directional blur runs along, in degrees. Their 0
// is a value like any other, so alone they switch nothing on: a picture with only these set is as recorded, counts as
// unchanged, and asks nothing of the graphics card.
export const SHAPE_OF = { glowSpread: "glow", glowThreshold: "glow", dirBlurAngle: "dirBlur" } as const satisfies Record<string, (typeof STYLE_KEYS)[number]>;
export const SHAPE_KEYS = ["glowSpread", "glowThreshold", "dirBlurAngle"] as const satisfies readonly (keyof typeof SHAPE_OF)[];
export type StyleKey = (typeof STYLE_KEYS)[number];
export type ShapeKey = (typeof SHAPE_KEYS)[number];
export type AdjustKey = (typeof TONE_KEYS)[number] | StyleKey | ShapeKey;
// Every key: the colour and focus changes, then each effect followed by the numbers that shape it.
export const ADJUST_KEYS: readonly AdjustKey[] = [...TONE_KEYS, ...STYLE_KEYS.flatMap((key) => [key, ...SHAPE_KEYS.filter((shape) => SHAPE_OF[shape] === key)])];
export type FullAdjust = Record<AdjustKey, number>;

export const NO_ADJUST: Readonly<FullAdjust> = Object.freeze({
  brightness: 0,
  contrast: 0,
  saturation: 0,
  temperature: 0,
  hue: 0,
  blur: 0,
  vignette: 0,
  sharpen: 0,
  grain: 0,
  pixelate: 0,
  split: 0,
  glitch: 0,
  vhs: 0,
  glow: 0,
  glowSpread: 0,
  glowThreshold: 0,
  dirBlur: 0,
  dirBlurAngle: 0,
  zoomBlur: 0,
});

// The least and most each may be.
export const ADJUST_LIMITS: Record<AdjustKey, { min: number; max: number }> = {
  brightness: { min: -1, max: 1 },
  contrast: { min: -1, max: 1 },
  saturation: { min: -1, max: 1 },
  temperature: { min: -1, max: 1 },
  hue: { min: -180, max: 180 },
  blur: { min: 0, max: 200 },
  vignette: { min: 0, max: 1 },
  sharpen: { min: 0, max: 1 },
  grain: { min: 0, max: 1 },
  pixelate: { min: 0, max: 200 },
  split: { min: 0, max: 1 },
  glitch: { min: 0, max: 1 },
  vhs: { min: 0, max: 1 },
  glow: { min: 0, max: 1 },
  glowSpread: { min: 0, max: 1 },
  glowThreshold: { min: 0, max: 1 },
  dirBlur: { min: 0, max: 400 },
  dirBlurAngle: { min: -180, max: 180 },
  zoomBlur: { min: 0, max: 1 },
};

// Every key given its value.
export function adjustOf(adjust: Adjust | undefined): FullAdjust {
  return { ...NO_ADJUST, ...adjust };
}

export function isAdjusted(adjust: Adjust | undefined): boolean {
  return adjust !== undefined && ADJUST_KEYS.some((key) => (adjust[key] ?? 0) !== 0);
}

// Whether any colour or focus change is on (what a canvas draws), and whether any stylised effect is (what the
// graphics card draws). A number that only shapes an effect is not one.
export function isToned(adjust: Adjust | undefined): boolean {
  return adjust !== undefined && TONE_KEYS.some((key) => (adjust[key] ?? 0) !== 0);
}
export function isStyled(adjust: Adjust | undefined): boolean {
  return adjust !== undefined && STYLE_KEYS.some((key) => (adjust[key] ?? 0) !== 0);
}

// The stylised effects together with the numbers that shape them: every number the editor's Stylize section holds.
export const STYLIZE_KEYS: readonly (StyleKey | ShapeKey)[] = [...STYLE_KEYS, ...SHAPE_KEYS];

// Each kind's keys at 0, as an update_clip patch that takes that kind off. The stylised effects go with the numbers
// that shape them, so a picture reset has none of either left.
export const NO_TONE = Object.freeze(Object.fromEntries(TONE_KEYS.map((key) => [key, 0]))) as Readonly<Record<(typeof TONE_KEYS)[number], number>>;
export const NO_STYLE = Object.freeze(Object.fromEntries(STYLIZE_KEYS.map((key) => [key, 0]))) as Readonly<Record<StyleKey | ShapeKey, number>>;

// The colour keys a look sets. Blur is a focus change, so a look leaves it alone.
export const LOOK_KEYS = ["brightness", "contrast", "saturation", "temperature", "hue", "vignette"] as const;

export type Look = { id: string; label: string; adjust: Partial<FullAdjust> };

// Ready-made colour looks, each a set of the same numbers a person could type.
export const LOOKS: readonly Look[] = [
  { id: "vivid", label: "Vivid", adjust: { contrast: 0.15, saturation: 0.35 } },
  { id: "warm", label: "Warm", adjust: { temperature: 0.35, saturation: 0.1 } },
  { id: "cool", label: "Cool", adjust: { temperature: -0.35, saturation: 0.05 } },
  { id: "dusk", label: "Dusk", adjust: { contrast: 0.1, saturation: 0.15, temperature: -0.2, hue: -12, vignette: 0.25 } },
  { id: "fade", label: "Fade", adjust: { brightness: 0.08, contrast: -0.2, saturation: -0.15 } },
  { id: "vintage", label: "Vintage", adjust: { contrast: -0.1, saturation: -0.25, temperature: 0.3, vignette: 0.45 } },
  { id: "moody", label: "Moody", adjust: { brightness: -0.1, contrast: 0.2, saturation: -0.3, temperature: -0.15, vignette: 0.3 } },
  { id: "drama", label: "Drama", adjust: { brightness: -0.05, contrast: 0.35, saturation: -0.1, vignette: 0.35 } },
  { id: "mono", label: "B&W", adjust: { saturation: -1, contrast: 0.15 } },
  { id: "sepia", label: "Sepia", adjust: { contrast: 0.05, saturation: -1, temperature: 0.55 } },
];

// Looks the editor once had and took out as near copies of the ones above, each with the kept look nearest it (now).
// A clip keeps the numbers such a look gave it, which the Color section shows as Custom. A space's Style names its
// look by id, and a past project's facts count looks by id, so these are kept to read old ones as the kept look.
export const RETIRED_LOOKS: readonly (Look & { now: string })[] = [
  { id: "pop", label: "Pop", now: "vivid", adjust: { brightness: 0.03, contrast: 0.25, saturation: 0.6 } },
  { id: "golden", label: "Golden", now: "warm", adjust: { brightness: 0.05, contrast: 0.05, saturation: 0.2, temperature: 0.5 } },
  { id: "soft", label: "Soft", now: "fade", adjust: { brightness: 0.06, contrast: -0.12, saturation: 0.1, temperature: 0.1 } },
  { id: "noir", label: "Noir", now: "mono", adjust: { brightness: -0.05, contrast: 0.45, saturation: -1, vignette: 0.5 } },
];

// The kept look a look id stands for: a retired look's nearest kept one, any other id as it is.
export function keptLook(id: string): string {
  return RETIRED_LOOKS.find((look) => look.id === id)?.now ?? id;
}

const places = (n: number) => Number(n.toFixed(4));

// The colour keys as a look sets them: its own values, and 0 for the rest. strength: how much of the look, 0 to 1;
// every value is that share of the look's own.
export function lookPatch(look: Look | null, strength = 1): Record<(typeof LOOK_KEYS)[number], number> {
  const patch = {} as Record<(typeof LOOK_KEYS)[number], number>;
  for (const key of LOOK_KEYS) patch[key] = places((look?.adjust[key] ?? 0) * strength);
  return patch;
}

// How far two numbers stored to four places may be apart and still be the same share of a look.
const NEAR = 0.00016;

// The look a picture's colours are, and how much of it: every colour the same share of the look's own, above none and
// at most the whole. "none" when every colour key is 0; null when the colours are no look's. looks: the looks it may
// be, the editor's own unless said.
export function lookMatch(adjust: Adjust | undefined, looks: readonly Look[] = LOOKS): { id: string; strength: number } | null {
  const now = adjustOf(adjust);
  if (LOOK_KEYS.every((key) => now[key] === 0)) return { id: "none", strength: 1 };
  for (const look of looks) {
    // The share is read off the look's largest colour, where rounding moves it least.
    const lead = LOOK_KEYS.reduce((a, b) => (Math.abs(look.adjust[b] ?? 0) > Math.abs(look.adjust[a] ?? 0) ? b : a));
    const strength = now[lead] / look.adjust[lead]!;
    if (!(strength > 0) || strength > 1 + NEAR) continue;
    if (LOOK_KEYS.every((key) => Math.abs(now[key] - (look.adjust[key] ?? 0) * strength) <= NEAR)) return { id: look.id, strength: Math.min(1, places(strength)) };
  }
  return null;
}

// The look a picture's colours are, at any strength, or null: "none" when every colour key is 0.
export function lookOf(adjust: Adjust | undefined): string | null {
  return lookMatch(adjust)?.id ?? null;
}

// How a clip mixes with what is under it. "normal" covers it; the rest are the canvas's own blends ("add" brightens by
// adding the two).
export const BLEND_MODES: readonly BlendMode[] = BlendMode.options;

export const BLEND_LABEL: Record<BlendMode, string> = {
  normal: "Normal",
  multiply: "Multiply",
  screen: "Screen",
  overlay: "Overlay",
  darken: "Darken",
  lighten: "Lighten",
  add: "Add",
  "soft-light": "Soft light",
  "hard-light": "Hard light",
  difference: "Difference",
};
