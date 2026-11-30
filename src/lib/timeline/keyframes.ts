import { ADJUST_KEYS, adjustOf, type AdjustKey, type FullAdjust } from "./adjust";
import { LETTER_SPACING_RANGE, SPEED_KEY_MAX, SPEED_KEY_MIN, TILT_PERSPECTIVE, TILT_RANGE, isColorClip, Mask, type Clip, type Crop, type Ease, type Keyframe, type KeyframeCurve, type KeyframeProp, type Keyframes, type TextClip, type Tilt, type Transform } from "./types";

// The properties that move and fade a clip's picture, which are fields of its transform.
export type TransformProp = "x" | "y" | "scale" | "rotation" | "opacity";
export const TRANSFORM_PROPS: readonly TransformProp[] = ["x", "y", "scale", "rotation", "opacity"];

// The four sides of its crop, each with the side of the transform's crop it sets.
export type CropProp = "cropLeft" | "cropTop" | "cropRight" | "cropBottom";
export const CROP_PROPS: readonly CropProp[] = ["cropLeft", "cropTop", "cropRight", "cropBottom"];
export const CROP_SIDE: Record<CropProp, keyof Crop> = { cropLeft: "left", cropTop: "top", cropRight: "right", cropBottom: "bottom" };

// A mask's middle and size, each with the part of the mask it sets.
export type MaskProp = "maskX" | "maskY" | "maskWidth" | "maskHeight";
export const MASK_PROPS: readonly MaskProp[] = ["maskX", "maskY", "maskWidth", "maskHeight"];
export const MASK_PART: Record<MaskProp, "x" | "y" | "width" | "height"> = { maskX: "x", maskY: "y", maskWidth: "width", maskHeight: "height" };

// The two turns of its tilt, each with the part of the tilt it sets.
export type TiltProp = "tiltX" | "tiltY";
export const TILT_PROPS: readonly TiltProp[] = ["tiltX", "tiltY"];
const TILT_AXIS: Record<TiltProp, "x" | "y"> = { tiltX: "x", tiltY: "y" };

// Every property a clip can key: those, a video's or audio clip's volume, a picture's colour changes and stylised
// effects, its mask's middle and size, the speed of a clip that plays forward, the room between a text's letters, and
// its turns in depth.
export const KEYFRAME_PROPS: readonly KeyframeProp[] = [...TRANSFORM_PROPS, "volume", ...ADJUST_KEYS, ...MASK_PROPS, "speed", "letterSpacing", ...TILT_PROPS, ...CROP_PROPS];

export function isCropProp(prop: KeyframeProp): prop is CropProp {
  return (CROP_PROPS as readonly string[]).includes(prop);
}

export function isMaskProp(prop: KeyframeProp): prop is MaskProp {
  return (MASK_PROPS as readonly string[]).includes(prop);
}

export function isTiltProp(prop: KeyframeProp): prop is TiltProp {
  return (TILT_PROPS as readonly string[]).includes(prop);
}

export function isAdjustProp(prop: KeyframeProp): prop is AdjustKey {
  return (ADJUST_KEYS as readonly string[]).includes(prop);
}

// p runs 0..1 between two keyframes.
export function ease(kind: Ease, p: number): number {
  switch (kind) {
    case "ease_in":
      return p * p * p;
    case "ease_out":
      return 1 - (1 - p) ** 3;
    case "ease_in_out":
      return p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2;
    case "hold":
      return p < 1 ? 0 : 1;
    default:
      return p;
  }
}

// A hand-shaped travel: how far along (0 to 1, and past either when the curve overshoots) at share p of the time. The
// curve gives time and distance both as functions of its own parameter, so that parameter is found for p first: time
// only ever runs forward (each x handle is between 0 and 1), so halving the range always closes in on it.
export function bezierAt(curve: KeyframeCurve, p: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const [x1, y1, x2, y2] = curve;
  const along = (a: number, b: number, t: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  let lo = 0;
  let hi = 1;
  let t = p;
  for (let i = 0; i < 40; i++) {
    const x = along(x1, x2, t);
    if (Math.abs(x - p) < 1e-7) break;
    if (x < p) lo = t;
    else hi = t;
    t = (lo + hi) / 2;
  }
  return along(y1, y2, t);
}

// How far a keyframe's travel has come at share p of the way to the next one.
export function travel(from: Pick<Keyframe, "ease" | "curve">, p: number): number {
  if (from.curve && from.ease !== "hold") return bezierAt(from.curve, p);
  return ease(from.ease ?? "linear", p);
}

// The list must be sorted and not empty. Outside its first and last keyframe the nearest value holds.
export function valueAt(list: readonly Keyframe[], at: number): number {
  if (at <= list[0].at) return list[0].value;
  const last = list[list.length - 1];
  if (at >= last.at) return last.value;
  let i = 0;
  while (list[i + 1].at <= at) i++;
  const a = list[i];
  const b = list[i + 1];
  return a.value + (b.value - a.value) * travel(a, (at - a.at) / (b.at - a.at));
}

export function isKeyframed(clip: Clip, prop: KeyframeProp): boolean {
  return (clip.keyframes?.[prop]?.length ?? 0) > 0;
}

// The least of a picture a crop leaves across or down, whatever its keyframes say at one moment.
const CROP_LEAST = 0.02;

// A crop with two opposite sides brought back, in proportion, where they would leave less than that.
function fitCrop(crop: Crop): Crop {
  const fit = (a: number, b: number): [number, number] => {
    const most = 1 - CROP_LEAST;
    return a + b <= most ? [a, b] : [(a * most) / (a + b), (b * most) / (a + b)];
  };
  const [left, right] = fit(crop.left, crop.right);
  const [top, bottom] = fit(crop.top, crop.bottom);
  return { left, top, right, bottom };
}

// The clip's transform at a timeline frame: each keyed property at its value there, the sides of its crop among
// them. Hands back the clip's own object when nothing is keyframed, so callers can tell cheaply that nothing moves.
export function effectiveTransform(clip: Clip, frame: number): Transform {
  const keyed = TRANSFORM_PROPS.filter((p) => isKeyframed(clip, p));
  const sides = CROP_PROPS.filter((p) => isKeyframed(clip, p));
  if (keyed.length === 0 && sides.length === 0) return clip.transform;
  const out = { ...clip.transform };
  for (const p of keyed) out[p] = valueAt(clip.keyframes![p]!, frame - clip.start);
  if (sides.length > 0) {
    const crop = { left: 0, top: 0, right: 0, bottom: 0, ...clip.transform.crop };
    for (const p of sides) crop[CROP_SIDE[p]] = Math.min(1, Math.max(0, valueAt(clip.keyframes![p]!, frame - clip.start)));
    out.crop = fitCrop(crop);
  }
  return out;
}

// How loud a clip is at a timeline frame: its keyframed volume there, else its volume. 0 for a clip with no sound.
export function volumeAt(clip: Clip, frame: number): number {
  if (clip.type !== "video" && clip.type !== "audio") return 0;
  return isKeyframed(clip, "volume") ? valueAt(clip.keyframes!.volume!, frame - clip.start) : clip.volume;
}

// A picture's, a nest's or an adjustment layer's colour changes and stylised effects at a timeline frame: each one's
// keyframed value there, else the clip's own. Every key is given; any other clip has them all at 0.
export function adjustAt(clip: Clip, frame: number): FullAdjust {
  if (!isColorClip(clip)) return adjustOf(undefined);
  const out = adjustOf(clip.adjust);
  if (!clip.keyframes) return out;
  for (const key of ADJUST_KEYS) {
    const list = clip.keyframes[key];
    if (list && list.length > 0) out[key] = valueAt(list, frame - clip.start);
  }
  return out;
}

// A clip's mask at a timeline frame: its keyed parts at their value there, held to what a mask may be (a hand-shaped
// curve may overshoot), and its shape, soft edge and Invert as they are. Hands back the clip's own mask when none of
// it is keyed. Null for a clip with no mask: keyframes alone draw none.
export function maskAt(clip: Clip, frame: number): Mask | null {
  if (!isColorClip(clip) || !clip.mask) return null;
  const keyed = MASK_PROPS.filter((p) => isKeyframed(clip, p));
  if (keyed.length === 0) return clip.mask;
  const out = { ...clip.mask };
  for (const p of keyed) {
    const part = Mask.shape[MASK_PART[p]];
    out[MASK_PART[p]] = Math.min(part.maxValue ?? Infinity, Math.max(part.minValue ?? -Infinity, valueAt(clip.keyframes![p]!, frame - clip.start)));
  }
  return out;
}

// What a mask part reads as on a clip with no mask: a mask over the whole picture would show all of it.
const MASK_WHOLE: Record<MaskProp, number> = { maskX: 0.5, maskY: 0.5, maskWidth: 1, maskHeight: 1 };

// How fast a clip plays at a timeline frame: its speed curve's value there, kept inside the speeds a clip may play
// at, else its one speed. 1 for a clip with no speed. The clock itself is in time-map.ts, which reads the same value.
export function speedValueAt(clip: Clip, frame: number): number {
  if (clip.type !== "video" && clip.type !== "audio") return 1;
  if (!isKeyframed(clip, "speed")) return clip.speed;
  return Math.min(SPEED_KEY_MAX, Math.max(SPEED_KEY_MIN, valueAt(clip.keyframes!.speed!, frame - clip.start)));
}

// Room between letters kept in the style's own range, where a hand-shaped curve may throw it past either end.
const keptSpacing = (value: number) => Math.min(LETTER_SPACING_RANGE.max, Math.max(LETTER_SPACING_RANGE.min, value));

// The room between a text's letters at a timeline frame, as a share of its font size: its keyframed value there, else
// its style's own. 0 for a clip that is not a text.
export function letterSpacingAt(clip: Clip, frame: number): number {
  if (clip.type !== "text") return 0;
  return isKeyframed(clip, "letterSpacing") ? keptSpacing(valueAt(clip.keyframes!.letterSpacing!, frame - clip.start)) : (clip.style.letterSpacing ?? 0);
}

// The least and the most of the way a hand-shaped travel goes, 0 at its start and 1 at its end, past either where the
// curve overshoots. The travel's distance is a cubic in the curve's own parameter, so it turns where its slope, a
// quadratic, is 0.
function curveReach(curve: KeyframeCurve): { least: number; most: number } {
  const [, y1, , y2] = curve;
  const along = (t: number) => 3 * y1 * t * (1 - t) ** 2 + 3 * y2 * t * t * (1 - t) + t ** 3;
  // The slope over 3 is a·(1 − t)² + 2b·t(1 − t) + c·t², or A·t² + B·t + C.
  const a = y1;
  const b = y2 - y1;
  const c = 1 - y2;
  const A = a - 2 * b + c;
  const B = 2 * (b - a);
  const C = a;
  const turns: number[] = [];
  if (Math.abs(A) < 1e-12) {
    if (Math.abs(B) > 1e-12) turns.push(-C / B);
  } else {
    const d = B * B - 4 * A * C;
    if (d >= 0) turns.push((-B - Math.sqrt(d)) / (2 * A), (-B + Math.sqrt(d)) / (2 * A));
  }
  const values = [0, 1, ...turns.filter((t) => t > 0 && t < 1).map(along)];
  return { least: Math.min(...values), most: Math.max(...values) };
}

// A text as it stands at a timeline frame: with the room between its letters that its keyframes give there. Hands
// back the clip's own object when that room is not keyed.
export function textAt(clip: TextClip, frame: number): TextClip {
  if (!isKeyframed(clip, "letterSpacing")) return clip;
  return { ...clip, style: { ...clip.style, letterSpacing: letterSpacingAt(clip, frame) } };
}

// The widest room between letters a text's keyframes reach, or null when that room is not keyed: the largest a
// keyframe holds, or a hand-shaped curve between two of them overshoots to, kept in the style's range as it is drawn.
// A text's lines are broken once, as if it were this wide all along, so no line breaks differently half way through
// an opening title and no frame draws a line wider than its breaks allow.
export function widestSpacing(clip: TextClip): number | null {
  const list = clip.keyframes?.letterSpacing;
  if (!list || list.length === 0) return null;
  let most = -Infinity;
  list.forEach((k, i) => {
    most = Math.max(most, k.value);
    const next = list[i + 1];
    if (!next || !k.curve || k.ease === "hold") return;
    // An ease never leaves the two values; a curve may, on either side, as the change between them is up or down.
    const reach = curveReach(k.curve);
    const change = next.value - k.value;
    most = Math.max(most, k.value + change * reach.least, k.value + change * reach.most);
  });
  return keptSpacing(most);
}

// The kinds of clip that are turned in depth: a video, an image, text, a shape and a nest. (A visual slot carries
// the keys for the clip that fills it, and draws nothing itself.)
function tiltable(clip: Clip): clip is Extract<Clip, { type: "video" | "image" | "text" | "shape" | "nest" }> {
  return clip.type === "video" || clip.type === "image" || clip.type === "text" || clip.type === "shape" || clip.type === "nest";
}

// A clip's own tilt: null for one that has none, and for every kind of clip that takes none.
function tiltOf(clip: Clip): Tilt | null {
  return tiltable(clip) ? (clip.tilt ?? null) : null;
}

// A clip's tilt at a timeline frame: each turn its keyframed value there, else the tilt's own, else 0, and how far
// away the eye is, in frame heights. A turn that a hand-shaped curve carries past the range is held at its end. A clip
// that takes no tilt is flat. Flat is both turns at 0.
export function tiltAt(clip: Clip, frame: number): { x: number; y: number; perspective: number } {
  const own = tiltOf(clip);
  const turn = (prop: TiltProp) => {
    const list = tiltable(clip) ? clip.keyframes?.[prop] : undefined;
    if (!list || list.length === 0) return own?.[TILT_AXIS[prop]] ?? 0;
    return Math.min(TILT_RANGE.turn.max, Math.max(TILT_RANGE.turn.min, valueAt(list, frame - clip.start)));
  };
  return { x: turn("tiltX"), y: turn("tiltY"), perspective: own?.perspective ?? TILT_PERSPECTIVE };
}

// False only when the clip is flat for its whole length, so a flat one never asks for the graphics card. A keyed turn
// takes the place of the tilt's own, and keys that all sit at 0 never leave it (no ease or curve leaves a value both
// its ends share).
export function mayTilt(clip: Clip): boolean {
  if (!tiltable(clip)) return false;
  const own = tiltOf(clip);
  const turns = (prop: TiltProp) => (isKeyframed(clip, prop) ? clip.keyframes![prop]!.some((k) => k.value !== 0) : (own?.[TILT_AXIS[prop]] ?? 0) !== 0);
  return turns("tiltX") || turns("tiltY");
}

// A property's value at a timeline frame, keyframes counted in.
export function propValue(clip: Clip, prop: KeyframeProp, frame: number): number {
  if (prop === "volume") return volumeAt(clip, frame);
  if (prop === "speed") return speedValueAt(clip, frame);
  if (prop === "letterSpacing") return letterSpacingAt(clip, frame);
  if (isAdjustProp(prop)) return adjustAt(clip, frame)[prop];
  if (isMaskProp(prop)) return maskAt(clip, frame)?.[MASK_PART[prop]] ?? MASK_WHOLE[prop];
  if (isTiltProp(prop)) return tiltAt(clip, frame)[TILT_AXIS[prop]];
  const t = effectiveTransform(clip, frame);
  return isCropProp(prop) ? (t.crop?.[CROP_SIDE[prop]] ?? 0) : t[prop];
}

// The update_clip patch that sets a property where it lives when it is not keyframed: the transform, the volume, the
// speed, the colour changes, the mask, a text's style, or the tilt. A crop is one value in the transform, so a side is
// set with the clip's other three; a mask is one value too, sent whole, and with no mask there is nowhere to set it. A
// tilt is one value too, so a turn is set with its other turn and its eye. A tilt left flat with no eye of its own is
// none (null), as on a clip never tilted; and a visual slot, which takes the turn's keys but no tilt, has nowhere to
// set a turn, so nothing is set. The same for a slot's colour keys: it has no colours of its own to set.
export function basePatch(clip: Clip, prop: KeyframeProp, value: number): Record<string, unknown> {
  if (prop === "volume") return { volume: value };
  if (prop === "speed") return { speed: value };
  if (prop === "letterSpacing") return { style: { letterSpacing: value } };
  if (isAdjustProp(prop)) return isColorClip(clip) ? { adjust: { [prop]: value } } : {};
  if (isMaskProp(prop)) return isColorClip(clip) && clip.mask ? { mask: { ...clip.mask, [MASK_PART[prop]]: value } } : {};
  if (isTiltProp(prop)) {
    if (!tiltable(clip)) return {};
    const tilt = { ...(tiltOf(clip) ?? { x: 0, y: 0 }), [TILT_AXIS[prop]]: value };
    return { tilt: tilt.x === 0 && tilt.y === 0 && tilt.perspective === undefined ? null : tilt };
  }
  if (isCropProp(prop)) return { transform: { crop: fitCrop({ left: 0, top: 0, right: 0, bottom: 0, ...clip.transform.crop, [CROP_SIDE[prop]]: value }) } };
  return { transform: { [prop]: value } };
}

// False only when the clip is invisible for its whole length, so it can be skipped when drawing.
export function mayShow(clip: Clip): boolean {
  return clip.transform.opacity > 0 || (clip.keyframes?.opacity?.some((k) => k.value > 0) ?? false);
}

export function keyframeAt(clip: Clip, prop: KeyframeProp, at: number): Keyframe | undefined {
  return clip.keyframes?.[prop]?.find((k) => k.at === at);
}

export function setKeyframe(list: readonly Keyframe[], at: number, value: number): Keyframe[] {
  const i = list.findIndex((k) => k.at >= at);
  if (i === -1) return [...list, { at, value }];
  if (list[i].at === at) return list.map((k, j) => (j === i ? { ...k, value } : k));
  return [...list.slice(0, i), { at, value }, ...list.slice(i)];
}

export function removeKeyframe(list: readonly Keyframe[], at: number): Keyframe[] {
  return list.filter((k) => k.at !== at);
}

// A text's shine starts at a frame counted from the clip's start, as a keyframe is, so it moves with them: whatever
// shifts a clip's keyframes shifts this by as much.
export function shiftShine<T extends { at: number }>(shine: T, by: number): T {
  return by === 0 ? shine : { ...shine, at: shine.at + by };
}

export function shiftKeyframes(k: Keyframes | undefined, by: number): Keyframes | undefined {
  if (!k) return k;
  const out: Keyframes = {};
  for (const p of KEYFRAME_PROPS) {
    const list = k[p];
    if (list) out[p] = list.map((f) => ({ ...f, at: f.at + by }));
  }
  return out;
}
