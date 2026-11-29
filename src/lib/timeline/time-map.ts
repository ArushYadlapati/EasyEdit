import { valueAt } from "./keyframes";
import { SPEED_KEY_MAX, SPEED_KEY_MIN, type Keyframe } from "./types";

// The clock of a clip that plays a file: which frame of the file it shows on each frame of the timeline, and back.
// A clip with one speed runs straight: its in point plus the frames since its start, times its speed. A clip whose
// speed is keyed (keyframes.speed, on a clip that plays forward) runs along the footage under its speed curve
// instead, and its own `speed` waits until the keyframes are gone. Everything that asks where a clip is in its file
// asks here, so the picture, the sound, the captions and the lengths all agree. Worker-safe; imports no page code.
//
// The footage under the curve is worked out exactly, keyframe by keyframe, from the shape of each ease (never by
// adding frames up), so a place an hour in is as exact as the first frame and a clip of any length costs the same.
// Per list of keyframes, the footage up to each keyframe is kept, so a question is one search and one sum.

// What a keyed speed may be (SPEED_KEY_MIN to SPEED_KEY_MAX, in types.ts). A keyframe outside them is refused by the
// ops; read from anywhere else it counts as the nearest of the two, so a clip never stops or runs backward along its
// curve.
export { SPEED_KEY_MAX, SPEED_KEY_MIN };

type Keys = readonly Keyframe[];
// The part of a clip the clock reads. `speed` is its one speed; the keyframes take its place when there are any.
export type Clocked = { in: number; speed: number; keyframes?: { readonly [prop: string]: Keys | undefined } | undefined };

const inRange = (value: number) => Math.min(SPEED_KEY_MAX, Math.max(SPEED_KEY_MIN, value));

// The clip's speed keyframes when its speed is keyed, else null.
export function speedKeys(clip: Pick<Clocked, "keyframes">): Keys | null {
  const keys = clip.keyframes?.speed;
  return keys && keys.length > 0 ? keys : null;
}

export function isSpeedKeyed(clip: Pick<Clocked, "keyframes">): boolean {
  return speedKeys(clip) !== null;
}

// How far a keyframe's travel has carried, added up over the first share p of the way to the next keyframe: the area
// under travel() from 0 to p (keyframes.ts). Each named ease has its own exact sum.
function travelled(from: Pick<Keyframe, "ease" | "curve">, p: number): number {
  if (from.ease === "hold") return 0; // it stays put until the next keyframe
  if (from.curve) return curveTravelled(from.curve, p);
  switch (from.ease ?? "linear") {
    case "ease_in":
      return p ** 4 / 4;
    case "ease_out":
      return p - (1 - (1 - p) ** 4) / 4;
    case "ease_in_out":
      return p < 0.5 ? p ** 4 : 1 / 16 + (p - 0.5) - (1 - (2 - 2 * p) ** 4) / 16;
    default:
      return (p * p) / 2;
  }
}

// The same for a hand-shaped curve. The curve gives time and distance both along its own parameter, so the parameter
// at p is found first (time only runs forward, so halving the range closes in on it), and the area is then one sum
// of powers. A handle that overshoots is brought back to the box: a speed must stay between its two keyframes.
function curveTravelled(curve: readonly [number, number, number, number], p: number): number {
  const x1 = Math.min(1, Math.max(0, curve[0]));
  const x2 = Math.min(1, Math.max(0, curve[2]));
  const y1 = Math.min(1, Math.max(0, curve[1]));
  const y2 = Math.min(1, Math.max(0, curve[3]));
  // Each side as a·t³ + b·t² + c·t.
  const cx = 3 * x1;
  const bx = 3 * x2 - 6 * x1;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * y2 - 6 * y1;
  const ay = 1 - cy - by;
  let t = p;
  if (p <= 0) t = 0;
  else if (p >= 1) t = 1;
  else {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 60; i++) {
      t = (lo + hi) / 2;
      if (((ax * t + bx) * t + cx) * t < p) lo = t;
      else hi = t;
    }
    t = (lo + hi) / 2;
  }
  // The area under distance against time: distance times how fast time moves, summed along the parameter.
  const t2 = t * t;
  return (
    (3 * ay * ax * t2 * t2 * t2) / 6 +
    ((2 * ay * bx + 3 * by * ax) * t2 * t2 * t) / 5 +
    ((ay * cx + 2 * by * bx + 3 * cy * ax) * t2 * t2) / 4 +
    ((by * cx + 2 * cy * bx) * t2 * t) / 3 +
    (cy * cx * t2) / 2
  );
}

// A list of speed keyframes with the footage from its first keyframe up to each one.
type Curve = { keys: Keys; values: number[]; upTo: number[] };
const CURVES = new WeakMap<Keys, Curve>();

// The footage between keyframe i and the first share p of the way to the next one.
function part(curve: Curve, i: number, p: number): number {
  const a = curve.keys[i];
  const b = curve.keys[i + 1];
  const from = curve.values[i];
  return (b.at - a.at) * (from * p + (curve.values[i + 1] - from) * travelled(a, p));
}

function curveOf(keys: Keys): Curve {
  const kept = CURVES.get(keys);
  if (kept) return kept;
  const curve: Curve = { keys, values: keys.map((k) => inRange(k.value)), upTo: [0] };
  for (let i = 0; i + 1 < keys.length; i++) curve.upTo.push(curve.upTo[i] + part(curve, i, 1));
  CURVES.set(keys, curve);
  return curve;
}

// The last keyframe at or before a place found by `past`, which says whether keyframe i lies beyond it.
function before(count: number, past: (i: number) => boolean): number {
  let lo = 0;
  let hi = count - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (past(mid)) hi = mid;
    else lo = mid;
  }
  return lo;
}

// The footage from the first keyframe to `at` (frames from the clip's start; below 0 before the first keyframe).
function footageTo(curve: Curve, at: number): number {
  const { keys, values, upTo } = curve;
  const last = keys.length - 1;
  if (at <= keys[0].at) return (at - keys[0].at) * values[0];
  if (at >= keys[last].at) return upTo[last] + (at - keys[last].at) * values[last];
  const i = before(keys.length, (k) => keys[k].at > at);
  return upTo[i] + part(curve, i, (at - keys[i].at) / (keys[i + 1].at - keys[i].at));
}

// Where that much footage from the first keyframe has been played: the inverse of footageTo. The speed is never
// below SPEED_KEY_MIN, so the footage only grows and halving the range between two keyframes closes in on it.
function whenFootage(curve: Curve, amount: number): number {
  const { keys, values, upTo } = curve;
  const last = keys.length - 1;
  if (amount <= 0) return keys[0].at + amount / values[0];
  if (amount >= upTo[last]) return keys[last].at + (amount - upTo[last]) / values[last];
  const i = before(keys.length, (k) => upTo[k] > amount);
  const rest = amount - upTo[i];
  const length = keys[i + 1].at - keys[i].at;
  if (values[i] === values[i + 1] || keys[i].ease === "hold") return keys[i].at + rest / values[i];
  let lo = 0;
  let hi = 1;
  for (let n = 0; n < 60; n++) {
    const mid = (lo + hi) / 2;
    if (part(curve, i, mid) < rest) lo = mid;
    else hi = mid;
  }
  return keys[i].at + ((lo + hi) / 2) * length;
}

// The footage a list of speed keyframes plays between two frames counted from the clip's start, in frames of the
// file. For the export's sound, which carries the keyframes without their clip.
export function footageOf(keys: Keys, from: number, to: number): number {
  const curve = curveOf(keys);
  return footageTo(curve, to) - footageTo(curve, from);
}

// The clip's speed at a frame counted from its start: its speed curve's value there, else its one speed.
export function speedAt(clip: Clocked, at: number): number {
  const keys = speedKeys(clip);
  return keys ? inRange(valueAt(keys, at)) : clip.speed;
}

// How fast the clip's file should run while the playhead is on one of its frames (counted from its start): the
// footage that frame plays. Its one speed, or the mean of its speed curve across the frame, so a player set to this
// rate on every frame ends each frame where the curve does.
export function rateAt(clip: Clocked, at: number): number {
  const keys = speedKeys(clip);
  return keys ? footageOf(keys, at, at + 1) : clip.speed;
}

// The frames of its file a clip plays between two of its own frames (counted from its start; either may lie outside
// it). Below 0 for a clip that plays backward, as its speed times the frames is.
export function footage(clip: Clocked, from: number, to: number): number {
  const keys = speedKeys(clip);
  return keys ? footageOf(keys, from, to) : (to - from) * clip.speed;
}

// The frame of its file a clip shows at a timeline frame, fractions and all.
export function sourceFrameAt(clip: Clocked & { start: number }, frame: number): number {
  const keys = speedKeys(clip);
  return keys ? clip.in + footageOf(keys, 0, frame - clip.start) : clip.in + (frame - clip.start) * clip.speed;
}

// The clip's own frame (counted from its start, not rounded, perhaps outside it) on which it shows a frame of its
// file. For a clip that plays forward or backward; one that holds a frame has no such frame.
export function clipFrameAt(clip: Clocked, sourceFrame: number): number {
  const keys = speedKeys(clip);
  if (!keys) return (sourceFrame - clip.in) / clip.speed;
  const curve = curveOf(keys);
  return whenFootage(curve, sourceFrame - clip.in + footageTo(curve, 0));
}

// The same as a timeline frame.
export function timelineFrameAt(clip: Clocked & { start: number }, sourceFrame: number): number {
  return clip.start + clipFrameAt(clip, sourceFrame);
}

// The slowest and the fastest the clip plays over its own length. A keyframe outside the clip only shapes the curve.
export function speedRange(clip: Clocked & { duration: number }): { min: number; max: number } {
  const keys = speedKeys(clip);
  if (!keys) return { min: clip.speed, max: clip.speed };
  // Between two keyframes the speed stays between their two values, so the ends and the keyframes inside are enough.
  const speeds = [speedAt(clip, 0), speedAt(clip, clip.duration), ...keys.filter((k) => k.at > 0 && k.at < clip.duration).map((k) => inRange(k.value))];
  return { min: Math.min(...speeds), max: Math.max(...speeds) };
}

// Whether two clips (or one clip then and now) play at the same speed all the way: the same speed and the same speed
// keyframes.
export function sameSpeed(a: Clocked, b: Clocked): boolean {
  const mine = speedKeys(a);
  const theirs = speedKeys(b);
  if (!mine && !theirs) return a.speed === b.speed;
  return a.speed === b.speed && JSON.stringify(mine) === JSON.stringify(theirs);
}
