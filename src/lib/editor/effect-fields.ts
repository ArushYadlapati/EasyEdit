import { DEFAULT_DIP_COLOR, DEFAULT_DIRECTION, DEFAULT_FLASH_COLOR, DEFAULT_HIGHLIGHT_COLOR, DEFAULT_SOFTNESS } from "@/lib/render/effects";
import { LIMITS } from "@/lib/limits";
import {
  EMPHASIS_AMOUNT,
  EMPHASIS_SPEED,
  type Ease,
  type Emphasis,
  type KeyframeCurve,
  type MediaClip,
  type OpInput,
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
// crossfade, a push), and a shape or a light never has a clip before it, so neither is offered one.
export function transitionKinds(side: "in" | "out", clipType: string | undefined): typeof TRANSITION_KINDS {
  return TRANSITION_KINDS.filter((k) => (side === "in" ? k.in : k.out) && (k.out || (clipType !== "shape" && clipType !== "light")));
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
];

export const ANIMATION_OUT: { value: TextAnimationOut["preset"]; label: string }[] = ANIMATION_IN.filter(
  (a): a is { value: TextAnimationOut["preset"]; label: string } => a.value !== "typewriter" && a.value !== "scale_punch",
);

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
