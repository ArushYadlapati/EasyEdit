import type { TextStyle } from "./types";

// What a text clip's optional style fields mean when they are absent. Lengths that follow the text (spacing, the
// background's padding and rounding) are shares of the font size; the glow's size, the outline, the shadow's blur and
// its offsets are project pixels.
export const TEXT_STYLE_DEFAULTS = {
  italic: false,
  underline: false,
  letterSpacing: 0, // × font size, added after each character
  lineHeight: 1.2, // × font size, from one line to the next
  wrap: true, // a line too wide for 90% of the frame is broken; false keeps every typed line whole, as typed
  gradientColor: null as string | null, // null: the letters are one colour
  gradientAngle: 90, // degrees: 0 travels from left to right, 90 from top to bottom
  glowColor: null as string | null, // null: no glow
  glowSize: 0, // how far the glow reaches out from the letters
  glowStrength: 1, // 1 a soft glow, 3 a hot one
  outlineColor: null as string | null, // null: no outline
  outlineWidth: 0, // how far the outline reaches out from the letters
  shadowColor: null as string | null, // null: no shadow
  shadowBlur: 0,
  shadowX: 0,
  shadowY: 0,
  shadowOpacity: 0.6,
  backgroundColor: null as string | null, // null: no box behind the text
  backgroundOpacity: 1,
  backgroundPadding: 0.3, // × font size, around the lines
  backgroundRadius: 0.2, // × font size
};

export type TextExtraKey = keyof typeof TEXT_STYLE_DEFAULTS;
export type TextExtras = typeof TEXT_STYLE_DEFAULTS;

export const TEXT_EXTRA_KEYS = Object.keys(TEXT_STYLE_DEFAULTS) as TextExtraKey[];

// A style with every optional field given its value.
export function textExtras(style: TextStyle): TextExtras {
  const all: Record<string, unknown> = { ...TEXT_STYLE_DEFAULTS };
  for (const key of TEXT_EXTRA_KEYS) if (style[key] !== undefined) all[key] = style[key];
  return all as TextExtras;
}

export function hasGradient(look: Pick<TextExtras, "gradientColor">): look is TextExtras & { gradientColor: string } {
  return look.gradientColor !== null;
}

// A glow is on with a colour, a size and a strength that lays down at least one pass: a strength too small for even
// one faint pass is none, so the letters are never left undrawn waiting for a glow that does not come.
export function hasGlow(look: Pick<TextExtras, "glowColor" | "glowSize" | "glowStrength">): look is TextExtras & { glowColor: string } {
  return look.glowColor !== null && look.glowSize > 0 && glowPasses(look.glowStrength).length > 0;
}

// How a glow of a strength is laid down: once for each whole part of it, and once more at what is left over, kept to
// a thousandth.
export function glowPasses(strength: number): number[] {
  const whole = Math.floor(strength);
  const rest = Math.round((strength - whole) * 1000) / 1000;
  return [...Array<number>(whole).fill(1), ...(rest > 0 ? [rest] : [])];
}

export function hasOutline(look: Pick<TextExtras, "outlineColor" | "outlineWidth">): look is TextExtras & { outlineColor: string } {
  return look.outlineColor !== null && look.outlineWidth > 0;
}

export function hasShadow(look: Pick<TextExtras, "shadowColor" | "shadowOpacity">): look is TextExtras & { shadowColor: string } {
  return look.shadowColor !== null && look.shadowOpacity > 0;
}

export function hasBackground(look: Pick<TextExtras, "backgroundColor" | "backgroundOpacity">): look is TextExtras & { backgroundColor: string } {
  return look.backgroundColor !== null && look.backgroundOpacity > 0;
}

// What turning each of them on gives a text of this size, when it has no values of its own yet.
export function outlineStart(fontSize: number) {
  return { outlineColor: "#000000", outlineWidth: Math.max(1, Math.round(fontSize * 0.08)) };
}

export function shadowStart(fontSize: number) {
  return { shadowColor: "#000000", shadowBlur: Math.round(fontSize * 0.15), shadowX: 0, shadowY: Math.max(1, Math.round(fontSize * 0.06)) };
}

// The second colour a gradient starts with: a shade of the text's own, darker for a light colour and lighter for a
// dark one, so the gradient shows at once and stays in the text's colour. A colour not written as #rrggbb gets a grey.
export function gradientStart(color: string): { gradientColor: string } {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return { gradientColor: "#808080" };
  const n = parseInt(color.slice(1), 16);
  const parts = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const light = (0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2]) / 255 >= 0.2;
  const shade = (part: number) => Math.round(light ? part * 0.45 : part + (255 - part) * 0.55);
  return { gradientColor: `#${parts.map((part) => shade(part).toString(16).padStart(2, "0")).join("")}` };
}

// color: the text's own colour, where it is one a glow can take.
export function glowStart(fontSize: number, color = "#ffffff") {
  return { glowColor: color, glowSize: Math.max(1, Math.round(fontSize * 0.25)) };
}

export const BACKGROUND_START = { backgroundColor: "#000000", backgroundOpacity: 0.8 };
