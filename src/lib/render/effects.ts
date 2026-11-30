import { graphemes } from "@/lib/text";
import { CROP_PROPS, TRANSFORM_PROPS, bezierAt, ease, effectiveTransform, isCropProp, type CropProp, type TransformProp } from "@/lib/timeline/keyframes";
import type { AnimationBy, AnimationFrom, AnimationOrder, Clip, Ease, MediaClip, ShapeClip, TextAnimationIn, TextAnimationOut, TextClip, Transform, TransitionKind } from "@/lib/timeline/types";

export const DEFAULT_DIRECTION = "left" as const;
export const DEFAULT_DIP_COLOR = "#000000";
export const DEFAULT_FLASH_COLOR = "#ffffff";
export const DEFAULT_HIGHLIGHT_COLOR = "#FFD400";
// How soft a wipe's or an iris's edge is when it does not say: enough to read as an edge and not as a seam.
export const DEFAULT_SOFTNESS = 0.15;

// A whip is smeared along its move the way a camera's shutter smears a fast pan: by as far as the clip travels in
// WHIP_SHUTTER seconds at the speed it is going at that frame. So the smear is longest where the move is fastest, gone
// at rest, and the same at any frame rate. It never runs past WHIP_SMEAR_MAX frame sizes. At its fastest a whip moves
// 3 / seconds frame sizes a second, so it smears 0.1 / seconds at its peak: any whip of 0.2 s or less (6 frames at
// 30 fps, 12 at 60) reaches the cap, and the 6-frame whips the skills suggest smear half the frame at their peak.
export const WHIP_SHUTTER = 1 / 30;
export const WHIP_SMEAR_MAX = 0.5;

// A zoom transition draws the clip up to this much larger than its own scale, at the start of a zoom in and the end of
// a zoom out.
export const ZOOM_TRANSITION_SCALE = 1.25;

// A spin turns the clip half way round and draws it down to this share of its size, at the start of a spin in and the
// end of a spin out.
export const SPIN_TURN = 180;
export const SPIN_SCALE = 0.5;

// A blur transition is at its most blurred by this share of the frame's shorter side, so it looks the same in a small
// project and a large one.
export const BLUR_TRANSITION = 0.04;

// The kinds that, as a clip's way in, blend from the clip before it: where a clip ends on the same track exactly where
// this one starts, that clip plays on underneath until this one has arrived, so the cut goes from one picture to the
// other and never by way of what is under them. A spin and a custom one turn, shrink, move or fade the clip in, which
// at a cut would otherwise show black around it. Any other kind brings its clip in over whatever is under it.
export const FROM_BEFORE: ReadonlySet<TransitionKind> = new Set<TransitionKind>(["crossfade", "wipe", "iris", "blur", "push", "spin", "custom"]);

// A shake's three wobbles, in radians a second: across, down and turning. They were once radians a frame, which ran a
// 60 fps project's shake twice as fast as a 30 fps one; these are those numbers at 30 fps, so that one looks the same.
const SHAKE_X = 1.7 * 30;
const SHAKE_Y = 2.3 * 30;
const SHAKE_TURN = 1.3 * 30;
// The furthest, in radians, a wobble turns from one frame to the next. Frames sample it, so a wobble that turned more
// than half a cycle (pi) between them would show as a slower one, the way a wheel on film seems to turn backwards, and
// a faster Speed would shake less. This is the largest step the shake has always taken (down, at 30 fps): a faster
// Speed or a lower frame rate brings a wobble up to it and no further.
const SHAKE_STEP_MAX = 2.3;

export type Dir = "left" | "right" | "up" | "down";

// What a wipe or an iris has let in of a clip so far. It lies over the frame, not the clip: wherever the clip sits and
// whatever its size, the edge crosses the whole frame.
// edge: a straight edge that has crossed `along` of the frame the way of `direction` (0 not begun, 1 all the way). The
// clip shows behind it; `ahead`, in front of it instead, for a way out, which the edge takes away as it passes.
// circle: a circle about the frame's middle, `open` of the way out past its corners (0 shut, 1 open). The clip shows
// inside it.
// softness: the width of the band the clip fades across at the edge, as a share of how far the edge travels.
export type Wipe = { shape: "edge"; direction: Dir; along: number; softness: number; ahead: boolean } | { shape: "circle"; open: number; softness: number };

// How far a clip travels while one frame is exposed, in project pixels along x and y. It is drawn smeared evenly over
// that distance, centred on where it is placed.
export type Smear = { dx: number; dy: number };
export type Look = {
  transform: Transform; // keyframes applied, then in/out offsets and scale factors
  alpha: number; // multiplier on transform.opacity, 0..1
  smear: Smear | null; // a whip's motion blur; null when the clip is not moving
  // A full-frame fill drawn after the clip. add: a flash, whose colour is added to the picture as light is, where a
  // dip's covers it.
  dip: { color: string; alpha: number; add?: true } | null;
  blur?: number; // a transition's blur of the whole clip, in project pixels; absent when it has none
  wipe?: Wipe; // a wipe's or an iris's cut of the clip; absent when all of it shows
  reveal: number | null; // typewriter: graphemes to draw, null = all
  litWord: number | null; // highlight_word: index of the lit word among the text's words, null = none
  litColor: string | null;
  // A text being built or taken apart piece by piece at this frame; absent on every other frame, so a text at rest is
  // drawn whole.
  build?: Build;
  // A band of light crossing a text's letters at this frame; absent on every other frame.
  shine?: ShineLook;
};

// A shine as it stands at a frame. p: how far the band has come across the text, above 0 and below 1. The rest is the
// shine as it was set, with its absent values filled in.
export type ShineLook = { p: number; angle: number; width: number; color: string; strength: number };

export const SHINE_DEFAULTS = { angle: 20, width: 0.25, color: "#ffffff", strength: 0.8 };

// The band of a text's shine at a frame, or null while none is crossing: before its start, between two crossings,
// after its one crossing, or when it has no strength. A crossing is on its way in on its first frame and on its way
// off on its last, so p never sits at 0 or 1.
export function shineAt(clip: TextClip, frame: number): ShineLook | null {
  const s = clip.shine;
  if (!s) return null;
  let n = frame - clip.start - s.at;
  if (n < 0) return null;
  if (s.every !== undefined) n %= s.every;
  if (n >= s.frames) return null;
  const strength = s.strength ?? SHINE_DEFAULTS.strength;
  if (strength <= 0) return null;
  return { p: (n + 0.5) / s.frames, angle: s.angle ?? SHINE_DEFAULTS.angle, width: s.width ?? SHINE_DEFAULTS.width, color: s.color ?? SHINE_DEFAULTS.color, strength };
}

// A shine's band is light added to the letters, so on white letters it has nothing to be brighter than. It blooms a
// little past their edges where it crosses them, a tight glint and a wider glow, each reaching that share of the font
// size, and pale letters are first dimmed a little away from the band: by at most SHINE_SHADE of their light, for
// white letters at the shine's full strength in the middle of a crossing.
export const SHINE_BLOOM = [0.08, 0.3] as const;
export const SHINE_SHADE = 0.2;

// How pale a #rrggbb colour is, 0 to 1: nothing up to a light grey (its brightness 0.65 of white), all of it at white,
// eased between. A colour written any other way counts as not pale.
function paleness(color: string | null | undefined): number {
  if (!color || !/^#[0-9a-f]{6}$/i.test(color)) return 0;
  const n = parseInt(color.slice(1), 16);
  const light = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  const p = Math.min(1, Math.max(0, (light - 0.65) / 0.35));
  return p * p * (3 - 2 * p);
}

// How much a text's letters are dimmed away from its shine's band at a frame, as the opacity of black laid over them:
// as pale as the paler of its colours makes them, as strong as the shine, and eased in as the band comes on and out
// as it leaves, so nothing jumps when a crossing starts or ends. 0 for letters that are not pale.
export function shineShade(style: { color: string; gradientColor?: string | null }, shine: ShineLook): number {
  const pale = Math.max(paleness(style.color), paleness(style.gradientColor));
  return Math.round(SHINE_SHADE * pale * shine.strength * Math.sin(Math.PI * shine.p) * 10000) / 10000;
}

// A text's glow is light, not an even halo round each letter: a wide soft falloff that runs on from letter to letter,
// reaching GLOW_WIDE of the glow's size, and a tight hot core along the letters' edges, reaching GLOW_CORE of it, in
// the glow's colour taken GLOW_CORE_WHITE of the way to white.
export const GLOW_WIDE = 1.5;
export const GLOW_CORE = 0.35;
export const GLOW_CORE_WHITE = 0.45;

// One pass of a glow: the letters' own shadow, this soft (in project pixels, as a canvas shadow's blur) and this colour.
export type GlowPass = { blur: number; color: string };

// The passes a glow is laid down in, in order: a wide one for each share its strength asks for (glowPasses), then a
// core for each, so the cores lie on top. color: #rrggbb; size: the glow's size in project pixels.
export function glowLayers(color: string, size: number, shares: readonly number[]): GlowPass[] {
  const n = parseInt(color.slice(1), 16);
  const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const hot = rgb.map((c) => Math.round(c + (255 - c) * GLOW_CORE_WHITE));
  const rgba = ([r, g, b]: number[], alpha: number) => `rgba(${r},${g},${b},${alpha})`;
  return [
    ...shares.map((share) => ({ blur: size * GLOW_WIDE, color: rgba(rgb, share) })),
    ...shares.map((share) => ({ blur: size * GLOW_CORE, color: rgba(hot, share) })),
  ];
}

// How one piece of a text stands while it is animated, as it differs from where it rests: moved by dx and dy project
// pixels in the text's own space (so it turns and scales with the clip), scaled and turned (in degrees) about its own
// middle, at a share of its opacity, and blurred by so many project pixels.
export type UnitState = { dx: number; dy: number; scale: number; rotation: number; alpha: number; blur: number };

// A text animation that is running at a frame and moves the text's pieces on their own. by: what a piece is; "clip"
// is a custom animation of the whole text, which is one piece. p: how far the whole animation has come, above 0 and
// up to 1. The rest is the animation as it was set, with its absent values filled in, and the sizes its distances are
// measured in: the font size for a custom state, the frame for a slide.
export type Build = {
  by: AnimationBy;
  isIn: boolean;
  p: number;
  stagger: number;
  order: AnimationOrder;
  preset: Exclude<TextAnimationIn["preset"], "typewriter">;
  ease: Ease | null;
  from: AnimationFrom | null;
  fontSize: number;
  width: number;
  height: number;
};

type Doc = { width: number; height: number; fps: number };

export const VECTORS: Record<Dir, [number, number]> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

function declared(clip: Clip): { inFrames: number; outFrames: number } {
  if (clip.type === "audio" || clip.type === "adjustment") return { inFrames: 0, outFrames: 0 };
  if (clip.type === "text") {
    return { inFrames: clip.animationIn?.frames ?? 0, outFrames: clip.animationOut?.frames ?? 0 };
  }
  return { inFrames: clip.transitionIn?.frames ?? 0, outFrames: clip.transitionOut?.frames ?? 0 };
}

// When the two effects together outrun the clip, one that fits in half the clip keeps its length and the other gets
// the rest; when neither fits, each gets half. A lone effect can fill the whole clip. This happens at draw time only,
// so trimming a clip never has to rewrite its effects.
export function effectWindows(clip: Clip): { inFrames: number; outFrames: number } {
  const { inFrames, outFrames } = declared(clip);
  const d = clip.duration;
  if (inFrames + outFrames <= d) return { inFrames, outFrames };
  const half = Math.floor(d / 2);
  if (inFrames <= half) return { inFrames, outFrames: d - inFrames };
  if (outFrames <= half) return { inFrames: d - outFrames, outFrames };
  return { inFrames: half, outFrames: half };
}

// The first frame of an effect is already partly in and the last is fully in, so p never sits at 0.
function progress(frame: number, from: number, frames: number): number {
  return Math.min(1, Math.max(0, (frame - from + 1) / frames));
}

// A hold is a jump, not a move: it keeps its value until the frame it jumps on, and has the next one from there. A
// motion blur's sample on the far side of a jump from the frame being drawn would draw the clip at both its places at
// once, so whatever jumps between the two is read at the frame instead. Whether a jump at `jump` lies between them.
const jumpsBetween = (jump: number, frame: number, moment: number) => (moment < frame ? moment < jump && jump <= frame : frame < jump && jump <= moment);

// The moment a way in or out is read at, for a sample at `moment` of the frame `frame`: a transition or a text's
// animation that holds jumps on its last frame, where its progress reaches the end. One shaped by a curve does not hold.
function heldAt(t: { ease?: Ease; curve?: unknown } | null | undefined, from: number, frames: number, frame: number, moment: number): number {
  return t && t.ease === "hold" && !t.curve && frames > 0 && jumpsBetween(from + frames - 1, frame, moment) ? frame : moment;
}

// The keyed parts of a transform a sample reads, and the clip's transform at a sample of a frame: as at that moment,
// but for each keyed part that jumps by a hold between the two, which is as at the frame.
const SAMPLED: readonly (TransformProp | CropProp)[] = [...TRANSFORM_PROPS, ...CROP_PROPS];
export function transformAt(clip: Clip, frame: number, moment: number): Transform {
  const at = effectiveTransform(clip, moment);
  const keys = clip.keyframes;
  if (moment === frame || !keys) return at;
  const jumped = SAMPLED.filter((prop) => {
    const list = keys[prop];
    return !!list && list.some((k, i) => k.ease === "hold" && i + 1 < list.length && jumpsBetween(clip.start + list[i + 1].at, frame, moment));
  });
  if (jumped.length === 0) return at;
  const still = effectiveTransform(clip, frame);
  const out = { ...at };
  for (const prop of jumped) {
    if (isCropProp(prop)) out.crop = still.crop;
    else out[prop] = still[prop];
  }
  return out;
}

// A scale of exactly 0 cannot be drawn, nor turned back into the clip's own pixels; where a clip is this small it shows
// nothing anyway.
const SCALE_LEAST = 0.001;

// Back-ease with a ~10% overshoot.
function easeOutBack(p: number): number {
  const c1 = 1.70158;
  return 1 + (c1 + 1) * (p - 1) ** 3 + c1 * (p - 1) ** 2;
}

type Pass = { alpha: number; scale: number; dx: number; dy: number; rotation: number; blur: number; smear: Smear | null; dip: Look["dip"]; wipe: Wipe | null; reveal: number | null };

const neutral = (): Pass => ({ alpha: 1, scale: 1, dx: 0, dy: 0, rotation: 0, blur: 0, smear: null, dip: null, wipe: null, reveal: null });

// How fast ease_in_out is going at share p of its time, in whole travels per its time: 3 at the middle, 0 at each end.
function easeInOutSlope(p: number): number {
  return p < 0.5 ? 12 * p * p : 3 * (2 - 2 * p) ** 2;
}

const within = (n: number) => Math.min(1, Math.max(0, n));

type Transitioned = Pick<MediaClip | ShapeClip, "transitionIn" | "transitionOut">;

// frames: the effect's window, as it draws, which p is a share of.
function mediaEffect(clip: Transitioned, isIn: boolean, p: number, frames: number, doc: Doc): Pass {
  const t = isIn ? clip.transitionIn : clip.transitionOut;
  const out = neutral();
  if (!t) return out;
  // How far along the transition is at share q of its time: by its own curve or ease when it has one, else the way of
  // its kind. A curve may overshoot, so this can pass 0 or 1; whatever cannot (an opacity, a blur) is held in range.
  const along = (own: Ease, q = p) => (t.curve ? bezierAt(t.curve, q) : ease(t.ease ?? own, q));
  // How far the clip is from rest, 1 at the far end of the transition: an in-effect comes from there, an out-effect
  // goes there.
  const away = (own: Ease) => (isIn ? 1 - along(own) : along(own));
  // The direction names the way the clip moves. An in-effect starts away on the opposite side and travels to rest; an
  // out-effect travels from rest away along the direction. `a` is the signed distance from rest, in frame sizes.
  const dir = t.direction ?? DEFAULT_DIRECTION;
  const [vx, vy] = VECTORS[dir];
  const sign = isIn ? -1 : 1;
  const a = (own: Ease) => sign * away(own);
  switch (t.kind) {
    case "fade":
    case "crossfade": {
      const e = along("linear");
      out.alpha = within(isIn ? e : 1 - e);
      break;
    }
    case "slide": {
      const o = a(isIn ? "ease_out" : "ease_in");
      out.dx = vx * o;
      out.dy = vy * o;
      break;
    }
    case "zoom": {
      const e = along("linear");
      out.scale = isIn ? ZOOM_TRANSITION_SCALE - (ZOOM_TRANSITION_SCALE - 1) * e : 1 + (ZOOM_TRANSITION_SCALE - 1) * e;
      out.alpha = within(isIn ? e : 1 - e);
      break;
    }
    case "whip": {
      const o = a("ease_in_out");
      out.dx = vx * o;
      out.dy = vy * o;
      // Its speed in frame sizes a second: the move's slope over the effect's length in seconds. The clip always moves
      // along the direction, so that is the way it smears. A whip shaped by hand is measured: how far it gets over a
      // sliver of its time. A hold does not move, it jumps.
      const shaped = t.curve !== undefined || t.ease !== undefined;
      const lo = Math.max(0, p - 0.001);
      const hi = Math.min(1, p + 0.001);
      const slope = !shaped ? easeInOutSlope(p) : !t.curve && t.ease === "hold" ? 0 : Math.abs(along("ease_in_out", hi) - along("ease_in_out", lo)) / (hi - lo);
      const length = Math.min(WHIP_SMEAR_MAX, slope * (doc.fps / frames) * WHIP_SHUTTER);
      if (length > 0) out.smear = { dx: vx * length * doc.width, dy: vy * length * doc.height };
      break;
    }
    case "dip":
      out.dip = { color: t.color ?? DEFAULT_DIP_COLOR, alpha: within(away("linear")) };
      break;
    case "flash":
      out.dip = { color: t.color ?? DEFAULT_FLASH_COLOR, alpha: within(away("linear")), add: true };
      break;
    case "spin": {
      // It turns one way throughout: in, it arrives from half a turn back; out, it carries on half a turn further.
      const far = away(isIn ? "ease_out" : "ease_in");
      const turn = (t.direction === "left" ? -1 : 1) * SPIN_TURN;
      out.rotation = sign * turn * far;
      out.scale = Math.max(SCALE_LEAST, 1 + (SPIN_SCALE - 1) * far);
      out.alpha = within(1 - far);
      break;
    }
    case "blur": {
      const far = away("linear");
      out.alpha = within(1 - far);
      out.blur = Math.max(0, far) * BLUR_TRANSITION * Math.min(doc.width, doc.height);
      break;
    }
    case "wipe": {
      // The edge crosses the same way in and out: in, it brings the clip with it; out, it takes the clip away. Unless
      // told otherwise it eases in and out, as a hand would move it: an edge at one even speed reads as a machine.
      const crossed = within(along("ease_in_out"));
      // Nothing is cut once a clip is all in, nor before any of it has gone.
      if (isIn ? crossed < 1 : crossed > 0) out.wipe = { shape: "edge", direction: dir, along: crossed, softness: t.softness ?? DEFAULT_SOFTNESS, ahead: !isIn };
      break;
    }
    case "iris": {
      // In, the circle opens on the clip; out, it closes on it. It eases in and out unless told otherwise, as a wipe does.
      const gone = within(along("ease_in_out"));
      const open = isIn ? gone : 1 - gone;
      if (open < 1) out.wipe = { shape: "circle", open, softness: t.softness ?? DEFAULT_SOFTNESS };
      break;
    }
    case "push": {
      // In, the clip arrives as a slide does. Read as a way out, it is how the clip before it leaves (tailLook): by
      // the same ease, so the two stay edge to edge the whole way.
      const o = a("ease_in_out");
      out.dx = vx * o;
      out.dy = vy * o;
      break;
    }
    case "custom": {
      const from = t.from ?? {};
      const far = away(isIn ? "ease_out" : "ease_in");
      out.dx = (from.x ?? 0) * far;
      out.dy = (from.y ?? 0) * far;
      out.rotation = (from.rotation ?? 0) * far;
      out.scale = Math.max(SCALE_LEAST, 1 + ((from.scale ?? 1) - 1) * far);
      out.alpha = within(1 + ((from.opacity ?? 1) - 1) * far);
      out.blur = Math.max(0, (from.blur ?? 0) * far);
      break;
    }
  }
  return out;
}

// The most a clip's transitions draw it larger than its own scale, as a factor of that scale: 1 when neither does.
// A zoom starts or ends larger, a custom one may, and a curve that overshoots carries either past its far end. Read
// at a hundred moments of each, which is close enough to size a picture by.
export function transitionScalePeak(clip: Transitioned): number {
  const doc = { width: 1, height: 1, fps: 1 };
  let peak = 1;
  for (const isIn of [true, false]) {
    if (!(isIn ? clip.transitionIn : clip.transitionOut)) continue;
    for (let i = 0; i <= 100; i++) peak = Math.max(peak, mediaEffect(clip, isIn, i / 100, 1, doc).scale);
  }
  return peak;
}

// A push and a custom transition that slides its clip carry the whole picture a long way in a few frames: drawn sharp,
// that strobes. While one moves its clip, the clip is drawn with motion blur of at least this share of a frame (a
// shutter open half the time, as most cameras film), as a whip is always drawn smeared. A clip's own wider motionBlur
// wins; its own narrower one, 0 included, gives way to this while the transition runs, and is its own again after.
export const MOVE_SHUTTER = 0.5;

// Whether a transition carries its clip across the frame: a push, or a custom one whose far end is moved across or
// down.
const slides = (t: Transitioned["transitionIn"]) => !!t && (t.kind === "push" || (t.kind === "custom" && ((t.from?.x ?? 0) !== 0 || (t.from?.y ?? 0) !== 0)));

// The shutter a clip's own way in or out gives it at a frame: MOVE_SHUTTER while one that slides it runs, 0 at any
// other frame and for every other kind. clip: as drawn (asDrawn), so a way out the cut leaves out gives none.
export function moveShutter(clip: Clip, frame: number): number {
  if (clip.type !== "video" && clip.type !== "image" && clip.type !== "shape" && clip.type !== "nest") return 0;
  const { inFrames, outFrames } = effectWindows(clip);
  const end = clip.start + clip.duration;
  const coming = frame >= clip.start && frame - clip.start < inFrames && slides(clip.transitionIn);
  const going = frame < end && frame >= end - outFrames && slides(clip.transitionOut);
  return coming || going ? MOVE_SHUTTER : 0;
}

// And the shutter of the clip that plays on under a cut, while the clip coming in over it (into, as drawn) pushes it
// out: it slides as far and as fast as the new one, so it is smeared as the new one is. 0 under any other kind.
export function tailShutter(into: Clip, frame: number): number {
  return (into.type === "video" || into.type === "image") && into.transitionIn?.kind === "push" ? moveShutter(into, frame) : 0;
}

// How the outgoing clip is drawn while the clip that blends from it comes in over it: where it is placed, and how
// much it is blurred, in project pixels (no blur, no key). It plays on as it is, its own way out left to the cut, but
// for what the new clip's transition asks of it: under a blur it blurs as the new clip clears, by as much as that one
// has yet to lose, so the two together are always one whole blur; under a push it slides out the way the new clip
// slides in, the two edge to edge. Under a crossfade, a wipe, an iris, a spin and a custom one it stays as it is: the
// new clip covers it.
// into: the clip coming in, as drawn. moment: where in time it is read, as for clipLook.
export function tailLook(tail: Clip, into: Clip, frame: number, doc: Doc, moment: number = frame): { transform: Transform; blur?: number } {
  const transform = transformAt(tail, frame, moment);
  const t = into.type === "video" || into.type === "image" ? into.transitionIn : null;
  if (t?.kind !== "blur" && t?.kind !== "push") return { transform };
  const { inFrames } = effectWindows(into);
  if (inFrames <= 0) return { transform };
  // The new clip's own transition, played at the same moment as a way out: the far end it is coming from is the one
  // this clip is going to.
  const when = heldAt(t, into.start, inFrames, frame, moment);
  const pass = mediaEffect({ transitionOut: t }, false, progress(when, into.start, inFrames), inFrames, doc);
  const moved = pass.dx === 0 && pass.dy === 0 ? transform : { ...transform, x: transform.x + pass.dx, y: transform.y + pass.dy };
  return pass.blur > 0 ? { transform: moved, blur: pass.blur } : { transform: moved };
}

// Where the line between the two clips of a push lies at a moment: the edge of the frame the new clip comes in from,
// carried as far as the push has gone. horizontal: the push goes left or right, and `at` is a place across the frame;
// else it is one down it. In project pixels. toward: which way along that the line travels, −1 to the left or up.
// Null for a clip that is not pushing in. into: the clip coming in, as drawn. frame: the frame whose shutter the moment
// is part of, for a push that holds (heldAt).
export function pushSeam(into: Clip, doc: Doc, moment: number, frame: number = moment): { horizontal: boolean; at: number; toward: -1 | 1 } | null {
  const moves = pushMoves(into, doc, moment, frame);
  if (!moves) return null;
  const [vx, vy] = moves.way;
  const horizontal = vx !== 0;
  const toward = (horizontal ? vx : vy) < 0 ? -1 : 1;
  const extent = horizontal ? doc.width : doc.height;
  return { horizontal, at: (toward < 0 ? extent : 0) + (horizontal ? moves.out.dx : moves.out.dy) * extent, toward };
}

// How far a push has carried each of its two clips from rest at a moment, in frame sizes: the clip it pushes out
// (out, as tailLook moves it) and the clip coming in (in, as clipLook moves it), which is one frame further back
// along the way the push goes (way), the two edge to edge. Null for a clip that is not pushing in. into: the clip
// coming in, as drawn. frame: as for pushSeam.
type Move = { dx: number; dy: number };
export function pushMoves(into: Clip, doc: Doc, moment: number, frame: number = moment): { out: Move; in: Move; way: [number, number] } | null {
  const t = into.type === "video" || into.type === "image" ? into.transitionIn : null;
  if (t?.kind !== "push") return null;
  const { inFrames } = effectWindows(into);
  if (inFrames <= 0) return null;
  const when = heldAt(t, into.start, inFrames, frame, moment);
  const pass = mediaEffect({ transitionOut: t }, false, progress(when, into.start, inFrames), inFrames, doc);
  const way = VECTORS[t.direction ?? DEFAULT_DIRECTION];
  return { out: { dx: pass.dx, dy: pass.dy }, in: { dx: pass.dx - way[0], dy: pass.dy - way[1] }, way };
}

const SLIDE_PRESETS: Record<string, Dir> = {
  slide_up: "up",
  slide_down: "down",
  slide_left: "left",
  slide_right: "right",
};

type TextAnimation = TextAnimationIn | TextAnimationOut;

// A preset's own look at share p of its time: how see-through, how large, and how far from rest in frame sizes. The
// whole text takes it, or each of its pieces at the piece's own share.
function presetMove(preset: TextAnimation["preset"], isIn: boolean, p: number): { alpha: number; scale: number; dx: number; dy: number } {
  const out = { alpha: 1, scale: 1, dx: 0, dy: 0 };
  if (preset === "fade") {
    out.alpha = isIn ? p : 1 - p;
  } else if (preset === "pop") {
    const q = isIn ? p : 1 - p;
    // A scale of exactly 0 would break text drawing; alpha is 0 there anyway.
    out.scale = Math.max(0.001, easeOutBack(q));
    out.alpha = Math.min(1, 2 * q);
  } else if (preset in SLIDE_PRESETS) {
    const [vx, vy] = VECTORS[SLIDE_PRESETS[preset]];
    // 8% of the frame width for left and right, 8% of its height for up and down (offsets are in frame sizes).
    // The preset names the way the text moves, so an in-slide starts on the opposite side.
    const o = 0.08 * (isIn ? -(1 - ease("ease_out", p)) : ease("ease_in", p));
    out.dx = vx * o;
    out.dy = vy * o;
    out.alpha = isIn ? p : 1 - p;
  } else if (preset === "scale_punch" && isIn) {
    out.scale = 1.4 - 0.4 * ease("ease_out", p);
  }
  return out;
}

// How a custom animation's piece stands at share q of its own time: on the way in it travels from the state it was
// given to rest, easing out unless told otherwise; on the way out from rest to that state, easing in.
function customState(from: AnimationFrom, kind: Ease | null, isIn: boolean, q: number, fontSize: number): UnitState {
  const t = ease(kind ?? (isIn ? "ease_out" : "ease_in"), q);
  const away = isIn ? 1 - t : t; // 1 at the state, 0 at rest
  return {
    dx: (from.x ?? 0) * fontSize * away + 0,
    dy: (from.y ?? 0) * fontSize * away + 0,
    scale: 1 + ((from.scale ?? 1) - 1) * away,
    rotation: (from.rotation ?? 0) * away + 0,
    alpha: 1 + ((from.opacity ?? 1) - 1) * away,
    blur: (from.blur ?? 0) * away,
  };
}

// The place of a piece in the order its build goes in, and how many places there are. From the middle and from the
// ends, two pieces as far from the middle as each other share a place and go together. A shuffle is the same every
// time for the same number of pieces: each piece's place comes from a whole-number hash of that number and its index.
export function unitRank(index: number, count: number, order: AnimationOrder): { rank: number; ranks: number } {
  if (order === "backward") return { rank: count - 1 - index, ranks: count };
  if (order === "center" || order === "edges") {
    const ranks = Math.ceil(count / 2);
    const out = Math.floor(Math.abs(index - (count - 1) / 2));
    return { rank: order === "center" ? out : ranks - 1 - out, ranks };
  }
  if (order === "random") return { rank: shuffled(count)[index] ?? 0, ranks: count };
  return { rank: index, ranks: count };
}

// A whole number from two, well mixed.
function mix(seed: number, index: number): number {
  let h = (Math.imul(seed + 1, 0x9e3779b1) ^ Math.imul(index + 1, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

// The place of each of `count` pieces in their shuffle. Kept for the last few counts asked for, since every piece of
// a text asks on every frame of its build.
const SHUFFLES = new Map<number, number[]>();
function shuffled(count: number): number[] {
  let places = SHUFFLES.get(count);
  if (!places) {
    const order = Array.from({ length: count }, (_, i) => i).sort((a, b) => mix(count, a) - mix(count, b) || a - b);
    places = new Array<number>(count);
    order.forEach((index, place) => (places![index] = place));
    if (SHUFFLES.size >= 8) SHUFFLES.clear();
    SHUFFLES.set(count, places);
  }
  return places;
}

// How far one piece of a build has come, from how far the whole has (p), which piece it is and of how many, how far
// apart the pieces start (stagger: 0 all together, 1 one after another with no two moving at once) and their order.
// Every piece takes the same share of the time, the first starts with the whole and the last ends with it.
export function unitProgress(p: number, index: number, count: number, stagger: number, order: AnimationOrder): number {
  if (count <= 1 || stagger <= 0) return p;
  const { rank, ranks } = unitRank(index, count, order);
  if (ranks <= 1) return p;
  const length = 1 / (1 + stagger * (ranks - 1));
  const q = (p - rank * stagger * length) / length;
  // A hair short of done is done: the last piece ends exactly with the whole.
  return q >= 1 - 1e-9 ? 1 : q <= 0 ? 0 : q;
}

// How piece `index` of `count` stands in a build, or null when it is at rest: in already, not yet on its way out, or
// not changed by the animation at all. The whole text as one piece (by "clip") keeps its opacity, which the clip
// itself is faded by (clipLook), so it fades as one picture.
export function unitState(build: Build, index: number, count: number): UnitState | null {
  const q = build.by === "clip" ? build.p : unitProgress(build.p, index, count, build.stagger, build.order);
  if (build.isIn ? q >= 1 : q <= 0) return null;
  const state = pieceState(build.preset, build.ease, build.from, build.isIn, q, build);
  if (build.by === "clip") state.alpha = 1;
  const rests = state.dx === 0 && state.dy === 0 && state.scale === 1 && state.rotation === 0 && state.alpha === 1 && state.blur === 0;
  return rests ? null : state;
}

// A piece at share q of its own time in an animation: a custom one's travel, or a preset's own look with its
// distances in project pixels. An ease on a preset re-times it; left out, the preset is as it always was.
function pieceState(preset: Build["preset"], kind: Ease | null, from: AnimationFrom | null, isIn: boolean, q: number, size: { fontSize: number; width: number; height: number }): UnitState {
  if (preset === "custom") return customState(from ?? {}, kind, isIn, q, size.fontSize);
  const move = presetMove(preset, isIn, kind ? ease(kind, q) : q);
  return { dx: move.dx * size.width + 0, dy: move.dy * size.height + 0, scale: move.scale, rotation: 0, alpha: move.alpha, blur: 0 };
}

// Scripts whose letters join into one stroke or stack into one shape, so a letter drawn on its own is not the letter
// it is inside its word: Arabic and its relatives, and the scripts of India and south-east Asia.
const JOINED =
  /[\p{Script=Arabic}\p{Script=Syriac}\p{Script=Nko}\p{Script=Mandaic}\p{Script=Mongolian}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Tibetan}]/u;

// The most letters a text moves one by one; past it, it moves word by word.
export const BUILD_LETTERS_MAX = 400;

// What an animation's pieces are for this text. Letters that join, and more letters than can each be drawn on their
// own every frame, go word by word.
function piecesOf(clip: TextClip, a: TextAnimation): AnimationBy {
  const by = a.by ?? "clip";
  if (by !== "letter") return by;
  if (JOINED.test(clip.text)) return "word";
  let letters = 0;
  for (const g of graphemes(clip.text)) if (!/^\s+$/.test(g) && ++letters > BUILD_LETTERS_MAX) return "word";
  return "letter";
}

// The text's build at share p of its way in or out, or null when that animation moves the text whole (a preset that
// is not told to move pieces, and every typewriter) or has brought every piece to rest.
function textBuild(clip: TextClip, isIn: boolean, p: number, doc: Doc): Build | null {
  const a = isIn ? clip.animationIn : clip.animationOut;
  if (!a || a.preset === "typewriter") return null;
  const by = piecesOf(clip, a);
  if (by === "clip" && a.preset !== "custom") return null;
  if (isIn && p >= 1) return null;
  return {
    by,
    isIn,
    p,
    stagger: by === "clip" ? 0 : (a.stagger ?? 0.5),
    order: a.order ?? "forward",
    preset: a.preset,
    ease: a.ease ?? null,
    from: a.from ?? null,
    fontSize: clip.style.fontSize,
    width: doc.width,
    height: doc.height,
  };
}

// What an animation does to the text as a whole. One that moves its pieces leaves the whole alone, and a custom one
// of the whole text only fades it here: the rest is drawn with the text (see Build).
function textEffect(clip: TextClip, isIn: boolean, p: number): Pass {
  const a = isIn ? clip.animationIn : clip.animationOut;
  const out = neutral();
  if (!a) return out;
  // An ease re-times the animation; left out, it runs as it always did.
  const q = a.ease ? ease(a.ease, p) : p;
  if (a.preset === "typewriter") {
    if (isIn) out.reveal = Math.ceil(q * graphemes(clip.text).length - 1e-9);
    return out;
  }
  if (a.preset === "custom") {
    if (piecesOf(clip, a) === "clip") out.alpha = customState(a.from ?? {}, a.ease ?? null, isIn, p, clip.style.fontSize).alpha;
    return out;
  }
  if (piecesOf(clip, a) !== "clip") return out;
  const move = presetMove(a.preset, isIn, q);
  out.alpha = move.alpha;
  out.scale = move.scale;
  out.dx = move.dx;
  out.dy = move.dy;
  return out;
}

// moment: where in time its keyframes and its way in or out are read, for a clip drawn as it is part of a frame
// before or after this one (a motion blur's samples). It may fall between frames. Everything that goes by whole frames
// (a shake, a pulse, the lit word) is still read at the frame, and so is anything that jumps by a hold between the
// moment and the frame (see jumpsBetween).
export function clipLook(clip: Clip, frame: number, doc: Doc, moment: number = frame): Look {
  const base = transformAt(clip, frame, moment);
  const look: Look = {
    transform: base,
    alpha: 1,
    smear: null,
    dip: null,
    reveal: null,
    litWord: null,
    litColor: null,
  };
  // Sound has no picture, an empty slot draws nothing (its effects wait for the clip that fills it), and an
  // adjustment layer has no way in or out but its opacity's keyframes.
  if (clip.type === "audio" || clip.type === "placeholder" || clip.type === "adjustment") return look;

  const { inFrames, outFrames } = effectWindows(clip);
  const passes: Pass[] = [];
  const effect = (isIn: boolean, p: number, frames: number) =>
    clip.type === "text" ? textEffect(clip, isIn, p) : mediaEffect(clip, isIn, p, frames, doc);
  const outStart = clip.start + clip.duration - outFrames;
  // Text has its own animations, which hold as a transition does when their ease is a hold.
  const inAt = heldAt(clip.type === "text" ? clip.animationIn : clip.transitionIn, clip.start, inFrames, frame, moment);
  const outAt = heldAt(clip.type === "text" ? clip.animationOut : clip.transitionOut, outStart, outFrames, frame, moment);
  if (inFrames > 0 && inAt - clip.start < inFrames) passes.push(effect(true, progress(inAt, clip.start, inFrames), inFrames));
  // An effect's first frame is one frame's share of the way in, so between frames it has begun a frame before that.
  if (outFrames > 0 && outAt > outStart - 1) passes.push(effect(false, progress(outAt, outStart, outFrames), outFrames));
  // A text's way in or out may move its pieces on their own. The two never run on the same frame (effectWindows), so
  // a text has at most one build at a time. It is read at the moment, as the passes are; a moment between the last
  // frame of the way in and the first of the way out takes the way out once the way in is at rest.
  if (clip.type === "text") {
    const build =
      (inFrames > 0 && inAt - clip.start < inFrames ? textBuild(clip, true, progress(inAt, clip.start, inFrames), doc) : null) ??
      (outFrames > 0 && outAt > outStart - 1 ? textBuild(clip, false, progress(outAt, outStart, outFrames), doc) : null);
    if (build) look.build = build;
  }

  let x = base.x;
  let y = base.y;
  let scale = base.scale;
  let rotation = base.rotation;
  let blur = 0;
  for (const pass of passes) {
    look.alpha *= pass.alpha;
    scale *= pass.scale;
    x += pass.dx;
    y += pass.dy;
    rotation += pass.rotation;
    blur += pass.blur;
    if (pass.smear) look.smear = pass.smear;
    if (pass.dip) look.dip = pass.dip;
    if (pass.wipe) look.wipe = pass.wipe;
    if (pass.reveal !== null) look.reveal = pass.reveal;
  }
  if (blur > 0) look.blur = blur;

  if (clip.type === "text") {
    const shine = shineAt(clip, frame);
    if (shine) look.shine = shine;
  }

  if (clip.type === "text" && clip.emphasis) {
    const e = clip.emphasis;
    // Frames into the clip, so a shake looks the same wherever the clip sits.
    const n = frame - clip.start;
    const amount = e.amount ?? 1;
    const speed = e.speed ?? 1;
    if (e.preset === "shake") {
      // A wobble's step a frame: its rate a second, so it runs at the same rate at any frame rate, held to what a
      // frame can show.
      const step = (perSecond: number) => Math.min((perSecond * speed) / doc.fps, SHAKE_STEP_MAX);
      x += amount * 0.006 * Math.sin(n * step(SHAKE_X));
      // The vertical jitter is a share of the width too, so a shake is the same distance in both directions.
      y += amount * 0.006 * (doc.width / doc.height) * Math.sin(n * step(SHAKE_Y) + 1);
      rotation += amount * 1.5 * Math.sin(n * step(SHAKE_TURN));
    } else if (e.preset === "pulse") {
      scale *= 1 + amount * 0.05 * Math.sin((2 * Math.PI * (n / doc.fps) * speed) / 0.8);
    } else if (e.preset === "highlight_word") {
      const n = clip.text.split(/\s+/).filter(Boolean).length;
      if (n > 0) {
        look.litWord = Math.min(n - 1, Math.max(0, Math.floor(((frame - clip.start) / clip.duration) * n)));
        look.litColor = e.color ?? DEFAULT_HIGHLIGHT_COLOR;
      }
    }
  }

  look.transform = { ...base, x, y, scale, rotation };
  return look;
}
