import { DEFAULT_DIP_COLOR, DEFAULT_DIRECTION, DEFAULT_HIGHLIGHT_COLOR, SHINE_DEFAULTS } from "@/lib/render/effects";
import { LIMITS } from "@/lib/limits";
import {
  EMPHASIS_AMOUNT,
  EMPHASIS_SPEED,
  type AnimationBy,
  type AnimationFrom,
  type AnimationOrder,
  type Emphasis,
  type MediaClip,
  type OpInput,
  type Shine,
  type TextAnimationIn,
  type TextAnimationOut,
  type TextClip,
  type Transition,
  type TransitionKind,
} from "@/lib/timeline";

export const DEFAULT_EFFECT_SECONDS = 0.5;

export const TRANSITION_KINDS: { value: TransitionKind; label: string; in: boolean; out: boolean }[] = [
  { value: "fade", label: "Fade", in: true, out: true },
  { value: "crossfade", label: "Crossfade", in: true, out: false },
  { value: "slide", label: "Slide", in: true, out: true },
  { value: "zoom", label: "Zoom", in: true, out: true },
  { value: "whip", label: "Whip", in: true, out: true },
  { value: "dip", label: "Dip to color", in: true, out: true },
];

export const DIRECTIONS: { value: NonNullable<Transition["direction"]>; label: string }[] = [
  { value: "left", label: "Left" },
  { value: "right", label: "Right" },
  { value: "up", label: "Up" },
  { value: "down", label: "Down" },
];

export const ANIMATION_IN: { value: TextAnimationIn["preset"]; label: string }[] = [
  { value: "fade", label: "Fade" },
  { value: "pop", label: "Pop" },
  { value: "slide_up", label: "Slide up" },
  { value: "slide_down", label: "Slide down" },
  { value: "slide_left", label: "Slide left" },
  { value: "slide_right", label: "Slide right" },
  { value: "typewriter", label: "Typewriter" },
  { value: "scale_punch", label: "Scale punch" },
  { value: "custom", label: "Custom" },
];

export const ANIMATION_OUT: { value: TextAnimationOut["preset"]; label: string }[] = ANIMATION_IN.filter(
  (a): a is { value: TextAnimationOut["preset"]; label: string } => a.value !== "typewriter" && a.value !== "scale_punch",
);

// What a text animation moves on its own, and the order its lines, words or letters go in.
export const ANIMATION_BY: { value: AnimationBy; label: string }[] = [
  { value: "clip", label: "Whole text" },
  { value: "line", label: "Line" },
  { value: "word", label: "Word" },
  { value: "letter", label: "Letter" },
];

export const ANIMATION_ORDER: { value: AnimationOrder; label: string }[] = [
  { value: "forward", label: "First to last" },
  { value: "backward", label: "Last to first" },
  { value: "center", label: "From the middle" },
  { value: "edges", label: "From the ends" },
  { value: "random", label: "Shuffled" },
];

type TextAnimation = TextAnimationIn | TextAnimationOut;

// Where a Custom animation starts from when it is first picked: half a font size below its place, and see-through.
export const CUSTOM_START: AnimationFrom = { y: 0.5, opacity: 0 };

// A typewriter always types letter by letter, so it is not asked what it moves.
export const movesPieces = (a: TextAnimation | null | undefined): a is TextAnimation => !!a && a.preset !== "typewriter";

// The whole value of the chosen preset: the length it had, what it moved and how (a typewriter moves nothing of its
// own), its ease, and for Custom its state, or the one it starts with.
export function pickAnimation(prev: TextAnimation | null | undefined, preset: TextAnimationIn["preset"], fps: number): TextAnimation {
  const next: Record<string, unknown> = { preset, frames: prev?.frames ?? defaultEffectFrames(fps) };
  if (preset !== "typewriter") for (const key of ["by", "stagger", "order"] as const) if (prev?.[key] !== undefined) next[key] = prev[key];
  if (prev?.ease !== undefined) next.ease = prev.ease;
  if (preset === "custom") next.from = prev?.preset === "custom" && prev.from ? prev.from : { ...CUSTOM_START };
  return next as TextAnimation;
}

// What the animation moves. The whole text has no pieces to set apart or put in order, so those go.
export function withAnimationBy<A extends TextAnimation>(a: A, by: AnimationBy): A {
  const next = { ...a };
  delete next.by;
  if (by === "clip") {
    delete next.stagger;
    delete next.order;
    return next;
  }
  return { ...next, by };
}

// How much the pieces overlap, in whole percent: the other end of the stagger. 100% is all together, 0% one after
// another. Half, which a build has when it says nothing, is kept as no value.
export function overlapPercent(a: TextAnimation): number {
  return Math.round((1 - (a.stagger ?? 0.5)) * 100);
}

export function withOverlapPercent<A extends TextAnimation>(a: A, percent: number): A {
  const stagger = Number((1 - Math.min(100, Math.max(0, percent)) / 100).toFixed(2));
  const next = { ...a };
  delete next.stagger;
  return stagger === 0.5 ? next : { ...next, stagger };
}

// First to last is kept as no value.
export function withOrder<A extends TextAnimation>(a: A, order: AnimationOrder): A {
  const next = { ...a };
  delete next.order;
  return order === "forward" ? next : { ...next, order };
}

// A Custom animation's state as its fields show it: moves in percent of the font size, scale and opacity in percent,
// the turn in degrees and the blur in pixels. per: what one of the state's own units is as shown; rest: what the
// text has at rest, shown when the part is left out.
export const FROM_FIELDS = [
  { key: "x", label: "X", suffix: "%", per: 100, min: -400, max: 400, step: 5, rest: 0 },
  { key: "y", label: "Y", suffix: "%", per: 100, min: -400, max: 400, step: 5, rest: 0 },
  { key: "scale", label: "Scale", suffix: "%", per: 100, min: 0, max: 400, step: 5, rest: 1 },
  { key: "rotation", label: "Rotation", suffix: "°", per: 1, min: -360, max: 360, step: 5, rest: 0 },
  { key: "opacity", label: "Opacity", suffix: "%", per: 100, min: 0, max: 100, step: 5, rest: 1 },
  { key: "blur", label: "Blur", suffix: "px", per: 1, min: 0, max: 100, step: 1, rest: 0 },
] as const;
export type FromField = (typeof FROM_FIELDS)[number]["key"];

export function fromShown(from: AnimationFrom, key: FromField): number {
  const field = FROM_FIELDS.find((f) => f.key === key)!;
  return Number(((from[key] ?? field.rest) * field.per).toFixed(1));
}

// The animation with one part of its state set from what was typed, kept in range. A part at rest is kept as no value.
export function withFromShown<A extends TextAnimation>(a: A, key: FromField, typed: number): A {
  const field = FROM_FIELDS.find((f) => f.key === key)!;
  const value = Number((Math.min(field.max, Math.max(field.min, typed)) / field.per).toFixed(3));
  const from = { ...a.from };
  delete from[key];
  if (value !== field.rest) from[key] = value;
  return { ...a, from };
}

// A shine turned on: one crossing, 0.8 seconds long, starting once the text's way in is over.
export function shineStart(clip: Pick<TextClip, "animationIn">, fps: number): Shine {
  return { at: clip.animationIn?.frames ?? 0, frames: clampEffectFrames(Math.round(0.8 * fps)) };
}

// A shine as its fields show it: its times in seconds, its angle in degrees, its width and strength in percent.
// Repeat every 0 means it crosses once.
export const SHINE_FIELDS = [
  { key: "at", label: "Starts at", suffix: "s", min: -3600, max: 3600, step: 0.1 },
  { key: "frames", label: "Length", suffix: "s", min: 0, max: LIMITS.effectFramesMax, step: 0.1 },
  { key: "every", label: "Repeat every", suffix: "s", min: 0, max: 3600, step: 0.1 },
  { key: "angle", label: "Angle", suffix: "°", min: -80, max: 80, step: 5 },
  { key: "width", label: "Width", suffix: "%", min: 2, max: 100, step: 5 },
  { key: "strength", label: "Strength", suffix: "%", min: 0, max: 100, step: 5 },
] as const;
export type ShineField = (typeof SHINE_FIELDS)[number]["key"];

export function shineShown(shine: Shine, key: ShineField, fps: number): number {
  if (key === "at" || key === "frames" || key === "every") return Number(((shine[key] ?? 0) / fps).toFixed(2));
  if (key === "angle") return shine.angle ?? SHINE_DEFAULTS.angle;
  return Number(((shine[key] ?? SHINE_DEFAULTS[key]) * 100).toFixed(1));
}

// The shine with one part set from what was typed: times to whole frames, everything in range, and a part that is
// what a shine has anyway kept as no value. It never repeats before a crossing is over: the repeat is at least as
// long as the crossing, and a longer crossing pushes it out.
export function withShineShown(shine: Shine, key: ShineField, typed: number, fps: number): Shine {
  const field = SHINE_FIELDS.find((f) => f.key === key)!;
  const kept = Math.min(field.max, Math.max(field.min, typed));
  const next = { ...shine };
  if (key === "at") next.at = Math.round(kept * fps) || 0;
  else if (key === "frames") next.frames = clampEffectFrames(kept * fps);
  else if (key === "every") {
    delete next.every;
    if (kept > 0) next.every = Math.max(1, Math.round(kept * fps));
  } else {
    delete next[key];
    const value = key === "angle" ? Number(kept.toFixed(1)) : Number((kept / 100).toFixed(3));
    if (value !== SHINE_DEFAULTS[key]) next[key] = value;
  }
  if (next.every !== undefined && next.every < next.frames) next.every = next.frames;
  return next;
}

// The light's colour; white, which a shine has anyway, is kept as no value.
export function withShineColor(shine: Shine, color: string): Shine {
  const next = { ...shine };
  delete next.color;
  return color.toLowerCase() === SHINE_DEFAULTS.color ? next : { ...next, color: color.toLowerCase() };
}

// What the Emphasis menu offers. Highlight word is no longer one of them: it lights the words for equal shares of the
// clip, which doesn't follow speech. A clip that has it keeps it, and its own menu lists it (emphasisOptions).
export const EMPHASIS: { value: Emphasis["preset"]; label: string }[] = [
  { value: "shake", label: "Shake" },
  { value: "pulse", label: "Pulse" },
];

const HIGHLIGHT_WORD = { value: "highlight_word", label: "Highlight word" } as const;

// The menu for a clip with this emphasis: the presets offered, and highlight word too when it is the clip's own, so
// the menu shows what the clip has.
export function emphasisOptions(current: Emphasis["preset"] | undefined): { value: Emphasis["preset"]; label: string }[] {
  return current === "highlight_word" ? [...EMPHASIS, HIGHLIGHT_WORD] : EMPHASIS;
}

// A shake or a pulse, the emphases that move the text, can move further or less and faster or slower: amount and
// speed, shown in whole percents of the look it has always had.
export const EMPHASIS_FIELDS = [
  { key: "amount", label: "Amount", range: EMPHASIS_AMOUNT },
  { key: "speed", label: "Speed", range: EMPHASIS_SPEED },
] as const;
export type EmphasisField = (typeof EMPHASIS_FIELDS)[number]["key"];

export const movesText = (e: Emphasis | null | undefined): e is Emphasis => e?.preset === "shake" || e?.preset === "pulse";

export function emphasisPercent(e: Emphasis, key: EmphasisField): number {
  return Math.round((e[key] ?? 1) * 100);
}

// The emphasis with its amount or speed set from a percent, whole and kept in range. 100% is kept as no value, as
// projects from before these fields have it.
export function withEmphasisPercent(e: Emphasis, key: EmphasisField, percent: number): Emphasis {
  const { range } = EMPHASIS_FIELDS.find((f) => f.key === key)!;
  const factor = Math.min(range.max * 100, Math.max(range.min * 100, Math.round(percent))) / 100;
  const next = { ...e };
  delete next[key];
  if (factor !== 1) next[key] = factor;
  return next;
}

// A new effect starts half a second long, and never outside what a project accepts.
export function defaultEffectFrames(fps: number): number {
  return clampEffectFrames(Math.round(DEFAULT_EFFECT_SECONDS * fps));
}

export function clampEffectFrames(frames: number): number {
  return Math.min(LIMITS.effectFramesMax, Math.max(1, Math.round(frames)));
}

// The whole value of the chosen kind: its own extras, and the length it had if it had one.
export function pickTransition(prev: Transition | null | undefined, kind: TransitionKind, fps: number): Transition {
  const frames = prev?.frames ?? defaultEffectFrames(fps);
  if (kind === "slide" || kind === "whip") return { kind, frames, direction: prev?.direction ?? DEFAULT_DIRECTION };
  if (kind === "dip") return { kind, frames, color: prev?.color ?? DEFAULT_DIP_COLOR };
  return { kind, frames };
}

// A shake turned into a pulse, or back, keeps its amount and speed: both are shares of the preset's own look.
export function pickEmphasis(prev: Emphasis | null | undefined, preset: Emphasis["preset"]): Emphasis {
  if (preset === "highlight_word") return { preset, color: prev?.color ?? DEFAULT_HIGHLIGHT_COLOR };
  const next: Emphasis = { preset };
  if (movesText(prev)) {
    if (prev.amount !== undefined) next.amount = prev.amount;
    if (prev.speed !== undefined) next.speed = prev.speed;
  }
  return next;
}

// Key order does not matter, and an absent value is the same as null.
function canon(value: unknown): string {
  return JSON.stringify(value ?? null, (_k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v));
}

const same = (a: unknown, b: unknown) => canon(a) === canon(b);

function update(clipId: string, current: unknown, patch: Record<string, unknown>, key: string): OpInput[] {
  return same(current, patch[key]) ? [] : [{ op: "update_clip", clipId, patch } as OpInput];
}

// Each builder sends the complete new value, because the project replaces a transition or animation whole.
export function transitionOps(clip: Pick<MediaClip, "id" | "transitionIn" | "transitionOut">, side: "in" | "out", next: Transition | null): OpInput[] {
  const key = side === "in" ? "transitionIn" : "transitionOut";
  return update(clip.id, clip[key], { [key]: next }, key);
}

export function animationOps(clip: TextClip, side: "in" | "out", next: TextAnimationIn | TextAnimationOut | null): OpInput[] {
  const key = side === "in" ? "animationIn" : "animationOut";
  return update(clip.id, clip[key], { [key]: next }, key);
}

export function emphasisOps(clip: TextClip, next: Emphasis | null): OpInput[] {
  return update(clip.id, clip.emphasis, { emphasis: next }, "emphasis");
}

export function shineOps(clip: TextClip, next: Shine | null): OpInput[] {
  return update(clip.id, clip.shine, { shine: next }, "shine");
}
