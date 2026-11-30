import { DEFAULT_DIP_COLOR, DEFAULT_DIRECTION, DEFAULT_FLASH_COLOR, DEFAULT_HIGHLIGHT_COLOR, DEFAULT_SOFTNESS, SHINE_DEFAULTS } from "@/lib/render/effects";
import { LIMITS } from "@/lib/limits";
import {
  EMPHASIS_AMOUNT,
  EMPHASIS_SPEED,
  type AnimationBy,
  type AnimationFrom,
  type AnimationOrder,
  type Ease,
  type Emphasis,
  type KeyframeCurve,
  type MediaClip,
  type OpInput,
  type Shine,
  type TextAnimationIn,
  type TextAnimationOut,
  type TextClip,
  type Transition,
  type TransitionFrom,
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
  { value: "spin", label: "Spin", in: true, out: true },
  { value: "blur", label: "Blur", in: true, out: true },
  { value: "flash", label: "Flash", in: true, out: true },
  { value: "wipe", label: "Wipe", in: true, out: true },
  { value: "iris", label: "Iris", in: true, out: true },
  { value: "push", label: "Push", in: true, out: false },
  { value: "custom", label: "Custom", in: true, out: true },
];

// What a side's menu offers a clip. A kind that is only a way in is one that takes over from the clip before (a
// crossfade, a push), which only a video or an image does (crossfadeFrom in compositor.ts): a shape, a light or a nest
// is drawn over whatever is under it, so none is offered one.
export function transitionKinds(side: "in" | "out", clipType: string | undefined): typeof TRANSITION_KINDS {
  return TRANSITION_KINDS.filter((k) => (side === "in" ? k.in : k.out) && (k.out || (clipType !== "shape" && clipType !== "light" && clipType !== "nest")));
}

// The kinds whose direction is one of the four ways across the frame, and the two with an edge that has a softness.
const GOES_A_WAY: readonly TransitionKind[] = ["slide", "whip", "wipe", "push"];
export const goesAWay = (t: Transition): boolean => GOES_A_WAY.includes(t.kind);
export const hasSoftEdge = (t: Transition): boolean => t.kind === "wipe" || t.kind === "iris";

// A wipe's or an iris's softness as its field shows it: a whole percent, the kind's own when it has none.
export function softnessPercent(t: Transition): number {
  return Math.round((t.softness ?? DEFAULT_SOFTNESS) * 100);
}

// The transition with its softness set from a percent, whole and kept in range. The kind's own is kept as no value.
export function withSoftness(t: Transition, percent: number): Transition {
  const softness = Math.min(100, Math.max(0, Math.round(percent))) / 100;
  const next: Transition = { ...t };
  delete next.softness;
  if (softness !== DEFAULT_SOFTNESS) next.softness = softness;
  return next;
}

export const DIRECTIONS: { value: NonNullable<Transition["direction"]>; label: string }[] = [
  { value: "left", label: "Left" },
  { value: "right", label: "Right" },
  { value: "up", label: "Up" },
  { value: "down", label: "Down" },
];

// A spin's two ways round, as the direction it keeps: clockwise unless it is "left".
export const SPIN_WAYS: { value: "right" | "left"; label: string }[] = [
  { value: "right", label: "Clockwise" },
  { value: "left", label: "Counterclockwise" },
];

// The eases a menu offers, for a keyframe's travel and a transition's. "hold" is not offered, but an agent may set it.
export const EASES: { value: Ease; label: string }[] = [
  { value: "linear", label: "Linear" },
  { value: "ease_in", label: "Ease in" },
  { value: "ease_out", label: "Ease out" },
  { value: "ease_in_out", label: "Ease in-out" },
];

// An Ease menu's value for a curve shaped by hand, and the curve it starts as (a gentle ease in and out).
export const CUSTOM_CURVE = "custom";
export const START_CURVE: KeyframeCurve = [0.4, 0, 0.2, 1];

// What a transition's Ease menu shows: "" while it travels its kind's own way, "custom" for a curve shaped by hand
// (which wins over an ease), else its ease.
export function transitionEase(t: Transition): string {
  return t.curve ? CUSTOM_CURVE : (t.ease ?? "");
}

// The transition with the Ease menu's choice: one of an ease, a curve to shape, or neither.
export function withTransitionEase(t: Transition, choice: string): Transition {
  const rest: Transition = { ...t };
  delete rest.ease;
  delete rest.curve;
  if (choice === "") return rest;
  if (choice === CUSTOM_CURVE) return { ...rest, curve: t.curve ?? START_CURVE };
  return { ...rest, ease: choice as Ease };
}

// The parts of a custom transition's far end, as its fields show them. X and Y are percents of the frame's width and
// height, scale and opacity percents of the clip's own, rotation degrees and blur project pixels. rest: the value of
// a part that is left out, where the far end is no different from the clip at rest.
export const FROM_FIELDS = [
  { key: "x", label: "X", suffix: "%", per: 100, min: -200, max: 200, step: 5, rest: 0 },
  { key: "y", label: "Y", suffix: "%", per: 100, min: -200, max: 200, step: 5, rest: 0 },
  { key: "scale", label: "Scale", suffix: "%", per: 100, min: 0, max: 800, step: 5, rest: 1 },
  { key: "rotation", label: "Rotation", suffix: "°", per: 1, min: -720, max: 720, step: 5, rest: 0 },
  { key: "opacity", label: "Opacity", suffix: "%", per: 100, min: 0, max: 100, step: 5, rest: 1 },
  { key: "blur", label: "Blur", suffix: "px", per: 1, min: 0, max: 200, step: 1, rest: 0 },
] as const;
export type FromField = (typeof FROM_FIELDS)[number]["key"];

const fromField = (key: FromField) => FROM_FIELDS.find((f) => f.key === key)!;

// One part of a custom transition's far end, as its field shows it.
export function fromShown(t: Transition, key: FromField): number {
  const field = fromField(key);
  return Number((((t.from?.[key] ?? field.rest) as number) * field.per).toFixed(1));
}

// The transition with one part of its far end set from what was typed, kept in range. A part at rest is left out, as
// one never set is.
export function withFrom(t: Transition, key: FromField, typed: number): Transition {
  const field = fromField(key);
  const value = Number((Math.min(field.max, Math.max(field.min, typed)) / field.per).toFixed(4));
  const from: TransitionFrom = { ...t.from };
  delete from[key];
  if (value !== field.rest) from[key] = value;
  return { ...t, from };
}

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
  { value: "center", label: "Middle out" },
  { value: "edges", label: "Ends in" },
  { value: "random", label: "Shuffled" },
];

type TextAnimation = TextAnimationIn | TextAnimationOut;

// Where a Custom animation starts from when it is first picked: half a font size below its place, and see-through.
export const CUSTOM_ANIMATION_START: AnimationFrom = { y: 0.5, opacity: 0 };

// A typewriter always types letter by letter, so it is not asked what it moves.
export const movesPieces = (a: TextAnimation | null | undefined): a is TextAnimation => !!a && a.preset !== "typewriter";

// The whole value of the chosen preset: the length it had, what it moved and how (a typewriter moves nothing of its
// own), its ease, and for Custom its state, or the one it starts with.
export function pickAnimation(prev: TextAnimation | null | undefined, preset: TextAnimationIn["preset"], fps: number): TextAnimation {
  const next: Record<string, unknown> = { preset, frames: prev?.frames ?? defaultEffectFrames(fps) };
  if (preset !== "typewriter") for (const key of ["by", "stagger", "order"] as const) if (prev?.[key] !== undefined) next[key] = prev[key];
  if (prev?.ease !== undefined) next.ease = prev.ease;
  if (preset === "custom") next.from = prev?.preset === "custom" && prev.from ? prev.from : { ...CUSTOM_ANIMATION_START };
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
export const ANIMATION_FROM_FIELDS = [
  { key: "x", label: "X", suffix: "%", per: 100, min: -400, max: 400, step: 5, rest: 0 },
  { key: "y", label: "Y", suffix: "%", per: 100, min: -400, max: 400, step: 5, rest: 0 },
  { key: "scale", label: "Scale", suffix: "%", per: 100, min: 0, max: 400, step: 5, rest: 1 },
  { key: "rotation", label: "Rotation", suffix: "°", per: 1, min: -360, max: 360, step: 5, rest: 0 },
  { key: "opacity", label: "Opacity", suffix: "%", per: 100, min: 0, max: 100, step: 5, rest: 1 },
  { key: "blur", label: "Blur", suffix: "px", per: 1, min: 0, max: 100, step: 1, rest: 0 },
] as const;
export type AnimationFromField = (typeof ANIMATION_FROM_FIELDS)[number]["key"];

export function animationFromShown(from: AnimationFrom, key: AnimationFromField): number {
  const field = ANIMATION_FROM_FIELDS.find((f) => f.key === key)!;
  return Number(((from[key] ?? field.rest) * field.per).toFixed(1));
}

// The animation with one part of its state set from what was typed, kept in range. A part at rest is kept as no value.
export function withAnimationFromShown<A extends TextAnimation>(a: A, key: AnimationFromField, typed: number): A {
  const field = ANIMATION_FROM_FIELDS.find((f) => f.key === key)!;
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

// Where a custom transition starts when it is first chosen: a little smaller and see-through, so there is something
// to see and to change.
export const CUSTOM_START: TransitionFrom = { scale: 0.8, opacity: 0 };

// The whole value of the chosen kind: its own extras, and the length and the ease or curve it had if it had them. A
// dip and a flash each keep only their own colour (a dip's black would make a flash of no light), a spin its own
// direction, and a custom one its own far end. A direction across the frame goes from any kind that has one to any
// other, and a softness between a wipe and an iris.
export function pickTransition(prev: Transition | null | undefined, kind: TransitionKind, fps: number): Transition {
  const frames = prev?.frames ?? defaultEffectFrames(fps);
  const travel: Pick<Transition, "ease" | "curve"> = prev?.curve ? { curve: prev.curve } : prev?.ease ? { ease: prev.ease } : {};
  const own = prev?.kind === kind ? prev : null;
  const direction = (prev?.kind === "spin" ? null : prev?.direction) ?? DEFAULT_DIRECTION;
  const soft: Pick<Transition, "softness"> = prev?.softness !== undefined ? { softness: prev.softness } : {};
  if (kind === "slide" || kind === "whip" || kind === "push") return { kind, frames, direction, ...travel };
  if (kind === "wipe") return { kind, frames, direction, ...soft, ...travel };
  if (kind === "iris") return { kind, frames, ...soft, ...travel };
  if (kind === "dip") return { kind, frames, color: (prev?.kind === "flash" ? null : prev?.color) ?? DEFAULT_DIP_COLOR, ...travel };
  if (kind === "flash") return { kind, frames, color: own?.color ?? DEFAULT_FLASH_COLOR, ...travel };
  if (kind === "spin") return { kind, frames, ...(own?.direction ? { direction: own.direction } : {}), ...travel };
  if (kind === "custom") return { kind, frames, from: own?.from ?? { ...CUSTOM_START }, ...travel };
  return { kind, frames, ...travel };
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
