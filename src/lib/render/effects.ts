import { graphemes } from "@/lib/text";
import { ease, effectiveTransform } from "@/lib/timeline/keyframes";
import type { AnimationBy, AnimationFrom, AnimationOrder, Clip, Ease, MediaClip, ShapeClip, TextAnimationIn, TextAnimationOut, TextClip, Transform } from "@/lib/timeline/types";

export const DEFAULT_DIRECTION = "left" as const;
export const DEFAULT_DIP_COLOR = "#000000";
export const DEFAULT_HIGHLIGHT_COLOR = "#FFD400";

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

type Dir = "left" | "right" | "up" | "down";

// How far a clip travels while one frame is exposed, in project pixels along x and y. It is drawn smeared evenly over
// that distance, centred on where it is placed.
export type Smear = { dx: number; dy: number };
export type Look = {
  transform: Transform; // keyframes applied, then in/out offsets and scale factors
  alpha: number; // multiplier on transform.opacity, 0..1
  smear: Smear | null; // a whip's motion blur; null when the clip is not moving
  dip: { color: string; alpha: number } | null; // full-frame fill drawn after the clip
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

const VECTORS: Record<Dir, [number, number]> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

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

// Back-ease with a ~10% overshoot.
function easeOutBack(p: number): number {
  const c1 = 1.70158;
  return 1 + (c1 + 1) * (p - 1) ** 3 + c1 * (p - 1) ** 2;
}

type Pass = { alpha: number; scale: number; dx: number; dy: number; smear: Smear | null; dip: Look["dip"]; reveal: number | null };

const neutral = (): Pass => ({ alpha: 1, scale: 1, dx: 0, dy: 0, smear: null, dip: null, reveal: null });

// How fast ease_in_out is going at share p of its time, in whole travels per its time: 3 at the middle, 0 at each end.
function easeInOutSlope(p: number): number {
  return p < 0.5 ? 12 * p * p : 3 * (2 - 2 * p) ** 2;
}

// frames: the effect's window, as it draws, which p is a share of.
function mediaEffect(clip: Pick<MediaClip | ShapeClip, "transitionIn" | "transitionOut">, isIn: boolean, p: number, frames: number, doc: Doc): Pass {
  const t = isIn ? clip.transitionIn : clip.transitionOut;
  const out = neutral();
  if (!t) return out;
  // The direction names the way the clip moves. An in-effect starts away on the opposite side and travels to rest; an
  // out-effect travels from rest away along the direction. `a` is the signed distance from rest, in frame sizes.
  const dir = t.direction ?? DEFAULT_DIRECTION;
  const [vx, vy] = VECTORS[dir];
  const sign = isIn ? -1 : 1;
  const a = (e: number) => sign * (isIn ? 1 - e : e);
  switch (t.kind) {
    case "fade":
    case "crossfade":
      out.alpha = isIn ? p : 1 - p;
      break;
    case "slide": {
      const o = a(ease(isIn ? "ease_out" : "ease_in", p));
      out.dx = vx * o;
      out.dy = vy * o;
      break;
    }
    case "zoom":
      out.scale = isIn ? ZOOM_TRANSITION_SCALE - (ZOOM_TRANSITION_SCALE - 1) * p : 1 + (ZOOM_TRANSITION_SCALE - 1) * p;
      out.alpha = isIn ? p : 1 - p;
      break;
    case "whip": {
      const o = a(ease("ease_in_out", p));
      out.dx = vx * o;
      out.dy = vy * o;
      // Its speed in frame sizes a second: the move's slope over the effect's length in seconds. The clip always moves
      // along the direction, so that is the way it smears.
      const speed = easeInOutSlope(p) * (doc.fps / frames);
      const length = Math.min(WHIP_SMEAR_MAX, speed * WHIP_SHUTTER);
      if (length > 0) out.smear = { dx: vx * length * doc.width, dy: vy * length * doc.height };
      break;
    }
    case "dip":
      out.dip = { color: t.color ?? DEFAULT_DIP_COLOR, alpha: isIn ? 1 - p : p };
      break;
  }
  return out;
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

export function clipLook(clip: Clip, frame: number, doc: Doc): Look {
  const base = effectiveTransform(clip, frame);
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
  if (inFrames > 0 && frame - clip.start < inFrames) passes.push(effect(true, progress(frame, clip.start, inFrames), inFrames));
  const outStart = clip.start + clip.duration - outFrames;
  if (outFrames > 0 && frame >= outStart) passes.push(effect(false, progress(frame, outStart, outFrames), outFrames));
  // A text's way in or out may move its pieces on their own. The two never run on the same frame (effectWindows), so
  // a text has at most one build at a time.
  if (clip.type === "text") {
    const build =
      inFrames > 0 && frame - clip.start < inFrames
        ? textBuild(clip, true, progress(frame, clip.start, inFrames), doc)
        : outFrames > 0 && frame >= outStart
          ? textBuild(clip, false, progress(frame, outStart, outFrames), doc)
          : null;
    if (build) look.build = build;
  }

  let x = base.x;
  let y = base.y;
  let scale = base.scale;
  let rotation = base.rotation;
  for (const pass of passes) {
    look.alpha *= pass.alpha;
    scale *= pass.scale;
    x += pass.dx;
    y += pass.dy;
    if (pass.smear) look.smear = pass.smear;
    if (pass.dip) look.dip = pass.dip;
    if (pass.reveal !== null) look.reveal = pass.reveal;
  }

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
