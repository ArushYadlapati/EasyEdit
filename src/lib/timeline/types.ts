import { z } from "zod";
import { ECHO_SECONDS_MAX, ECHO_SECONDS_MIN } from "@/lib/audio/clean-dsp";
import { LIMITS } from "@/lib/limits";
import { UNSTORABLE_TEXT, isStorableText } from "@/lib/text";

export const TrackName = z.string().max(LIMITS.trackNameChars).refine(isStorableText, UNSTORABLE_TEXT);

// The five named sizes. A custom format keeps its own width and height in the doc.
export const PresetId = z.enum(["short_9x16", "feed_4x5", "square_1x1", "long_16x9", "long_4k"]);
export type PresetId = z.infer<typeof PresetId>;
export const FormatId = z.enum([...PresetId.options, "custom"]);
export type FormatId = z.infer<typeof FormatId>;
export type FrameSize = { width: number; height: number };

export const TrackKind = z.enum(["video", "overlay", "text", "caption", "audio", "shape"]);
export type TrackKind = z.infer<typeof TrackKind>;

const CropSide = z.number().min(0).max(1);
// The share cut from each side of a clip's full picture or text box, before scale, stretch and rotation.
export const Crop = z
  .strictObject({ left: CropSide, top: CropSide, right: CropSide, bottom: CropSide })
  .refine((c) => c.left + c.right < 1 && c.top + c.bottom < 1, "a crop must leave part of the picture");
export type Crop = z.infer<typeof Crop>;

export const Transform = z.object({
  x: z.number(), // clip centre, normalised 0..1 of canvas (0.5,0.5 = centre)
  y: z.number(),
  scale: z.number().positive(), // 1 = fitted per `fit`; with a stretch, the height's factor
  stretch: z.number().positive().optional(), // width over height, as a factor of the clip's own shape: 2 = twice as wide for its height; absent = 1
  rotation: z.number(), // degrees
  opacity: z.number().min(0).max(1),
  fit: z.enum(["cover", "contain"]),
  crop: Crop.optional(), // video, image and text; the kept part stays where it was. Audio accepts and ignores it.
  // A video or image mirrored side to side or top to bottom, in place. Other clips accept and ignore them.
  flipH: z.boolean().optional(),
  flipV: z.boolean().optional(),
});
export type Transform = z.infer<typeof Transform>;

// A name on a clip that marks it as a place a person or Claude fills later (a template's slot).
export const Slot = z.strictObject({
  name: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  hint: z.string().max(LIMITS.slotHintChars).refine(isStorableText, UNSTORABLE_TEXT).optional(),
});
export type Slot = z.infer<typeof Slot>;

const HexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "a colour is #rrggbb");

// A video's or image's colour and focus changes (adjust.ts). Each is 0, or absent, when the picture is as recorded.
const AdjustShare = z.number().min(-1).max(1);
const AdjustAmount = z.number().min(0).max(1);
export const Adjust = z.strictObject({
  brightness: AdjustShare.optional(),
  contrast: AdjustShare.optional(),
  saturation: AdjustShare.optional(),
  temperature: AdjustShare.optional(), // below 0 cooler, above 0 warmer
  hue: z.number().min(-180).max(180).optional(), // degrees
  blur: z.number().min(0).max(200).optional(), // project pixels
  vignette: z.number().min(0).max(1).optional(),
  // Stylised effects, drawn on the graphics card (render/finish-gl.ts). Each is how much, 0 to 1, but pixelate, which
  // is the side of its blocks in project pixels.
  sharpen: AdjustAmount.optional(),
  grain: AdjustAmount.optional(),
  pixelate: z.number().min(0).max(200).optional(),
  split: AdjustAmount.optional(), // red and blue pulled apart
  glitch: AdjustAmount.optional(),
  vhs: AdjustAmount.optional(),
  // A glow: the bright parts of the picture, blurred and laid back over it as light. glow is how much, and 0 is off.
  // glowSpread is how far it reaches (0 about 1.5% of the frame's shorter side, 1 about 8%), and glowThreshold how
  // bright a part must be to glow (0: every part, a soft haze over the whole picture; about 0.7: only the highlights).
  glow: AdjustAmount.optional(),
  glowSpread: AdjustAmount.optional(),
  glowThreshold: AdjustAmount.optional(),
  // A blur along one line: its length in project pixels (0 is off), and the line's angle in degrees, 0 sideways and
  // 90 straight up and down.
  dirBlur: z.number().min(0).max(400).optional(),
  dirBlurAngle: z.number().min(-180).max(180).optional(),
  // A blur towards the picture's middle, as a camera zooming in while it shoots: how much, and 0 is off.
  zoomBlur: AdjustAmount.optional(),
});
export type Adjust = z.infer<typeof Adjust>;

const Unit = z.number().min(0).max(1);
export const CurvePoint = z.strictObject({ x: Unit, y: Unit });
export type CurvePoint = z.infer<typeof CurvePoint>;
// A curve from what a channel is (x) to what it becomes (y), through its points from left to right. None, or absent,
// is the straight line, which changes nothing; one point alone says nothing, so there are two or more.
export const Curve = z
  .array(CurvePoint)
  .max(LIMITS.curvePoints)
  .refine((points) => points.length !== 1, "a curve has two points or more, or none")
  .refine((points) => points.every((p, i) => i === 0 || p.x > points[i - 1].x), "a curve's points go from left to right, one per place");
export type Curve = z.infer<typeof Curve>;

// One colour wheel: where its puck sits inside the circle (x right, y up; the colour it pushes towards) and its
// brightness slider, −1 to 1. All 0 changes nothing.
const WheelSide = z.number().min(-1).max(1);
export const Wheel = z
  .strictObject({ x: WheelSide, y: WheelSide, level: WheelSide })
  .refine((w) => Math.hypot(w.x, w.y) <= 1.0001, "a wheel's puck stays inside its circle");
export type Wheel = z.infer<typeof Wheel>;

// What a grade does to one of the picture's own colours and the hues round it: hue turns them round the colour
// circle, in degrees (30 takes a red to orange); saturation takes their colour away (−1: all of it) or gives them
// more (1: twice as much); lightness moves them towards black (−1: half way) or white (1: half way), a strong colour
// by all of that and a pale one by less. Absent is 0.
export const BandChange = z.strictObject({
  hue: z.number().min(-60).max(60).optional(),
  saturation: AdjustShare.optional(),
  lightness: AdjustShare.optional(),
});
export type BandChange = z.infer<typeof BandChange>;
// A change for each of eight colours (color/grade.ts BANDS), which sit round the colour circle at 0 (red), 30, 60,
// 120 (green), 180, 240 (blue), 275 and 315 degrees. A colour between two of them takes a share of each one's change,
// and a grey, which has no hue, is left as it is. A colour that is absent changes nothing. The eight are one value:
// set whole and undone whole, as a curve is.
export const ColorBands = z.strictObject({
  red: BandChange.optional(),
  orange: BandChange.optional(),
  yellow: BandChange.optional(),
  green: BandChange.optional(),
  aqua: BandChange.optional(),
  blue: BandChange.optional(),
  purple: BandChange.optional(),
  magenta: BandChange.optional(),
});
export type ColorBands = z.infer<typeof ColorBands>;

// A video's or image's colour grade (color/grade.ts), worked in this order: the wheels for its shadows (lift), middle
// tones (gamma) and highlights (gain); the curves, one for all three channels and one for each; the change for each
// of eight of the picture's own colours (colors; absent or {}: none); and a look-up table of the project's
// (TimelineDoc.luts) by id, mixed in by lutAmount (absent: all of it). A table the project no longer has changes
// nothing.
export const Grade = z.strictObject({
  lift: Wheel.optional(),
  gamma: Wheel.optional(),
  gain: Wheel.optional(),
  curve: Curve.optional(),
  curveR: Curve.optional(),
  curveG: Curve.optional(),
  curveB: Curve.optional(),
  colors: ColorBands.optional(),
  lut: z.string().min(1).max(64).nullable().optional(),
  lutAmount: Unit.optional(),
});
export type Grade = z.infer<typeof Grade>;

// A colour look-up table kept with the project: `size` steps along each of red, green and blue, each colour three
// bytes, as base64 text (color/cube.ts). Read from a .cube file and sampled down to at most 17 steps a side.
// The fields alone, for the op that adds one (its id may be left out there); every use checks lutFits.
export const LutFields = z.strictObject({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(LIMITS.lutNameChars).refine(isStorableText, UNSTORABLE_TEXT),
  size: z.number().int().min(2).max(LIMITS.lutSize),
  data: z.string().regex(/^[A-Za-z0-9+/]*$/, "a table is base64 text"),
});
// Three bytes a colour is four characters of base64, with nothing left over.
export const lutFits = (lut: { size: number; data: string }) => lut.data.length === lut.size ** 3 * 4;
export const LUT_FITS = "a table has size × size × size colours";
export const Lut = LutFields.refine(lutFits, LUT_FITS);
export type Lut = z.infer<typeof Lut>;

// A colour taken out of a video or image, as a green screen is: pixels within `tolerance` of it go see-through, and
// over the next `softness` they fade back in. Both are shares, 0 to 1.
export const Chroma = z.strictObject({ color: HexColor, tolerance: z.number().min(0).max(1), softness: z.number().min(0).max(1) });
export type Chroma = z.infer<typeof Chroma>;

// A mask: the part of a picture (or of what an adjustment layer changes) that shows. A box or an ellipse, placed and
// sized in shares of the picture as it is shown (x, y its centre: 0.5, 0.5 the middle; width and height 1 the whole),
// its edge softened by `feather` (a share of its shorter side). Inverted, it is the part that does not show.
export const Mask = z.strictObject({
  shape: z.enum(["rect", "ellipse"]),
  x: z.number().min(-1).max(2),
  y: z.number().min(-1).max(2),
  width: z.number().min(0.01).max(3),
  height: z.number().min(0.01).max(3),
  feather: z.number().min(0).max(1),
  invert: z.boolean().optional(),
});
export type Mask = z.infer<typeof Mask>;

// A video's or audio clip's sound clean-up. Each is off, or 0, when absent: a rumble filter, a noise gate, a
// compressor and noise reduction by how much (0 to 1), and three tone bands in decibels.
// Then where the sound is put, after the clean-up:
// echo: how much of the sound comes back as an echo, 0 (none, or absent) to 1 (the first repeat as loud as the sound).
// echoTime: the seconds between the echo's repeats; absent 0.3. Alone it switches nothing on.
// reverb: how much of a room's ringing is added, 0 (none, or absent) to 1 (about as loud as the sound).
// reverbSize: the room, 0 a small one that dies in a third of a second to 1 a hall that takes three; absent 0.5.
// Alone it switches nothing on.
// width: how far apart the two sides are: 0, or absent, as recorded, −1 one channel, 1 wide.
// An echo or a reverb rings on after the clip ends, for at most three seconds, unless the clip fades out.
const ToneDb = z.number().min(-12).max(12);
export const SoundFx = z.strictObject({
  lowCut: z.boolean().optional(),
  gate: z.number().min(0).max(1).optional(),
  bass: ToneDb.optional(),
  mid: ToneDb.optional(),
  treble: ToneDb.optional(),
  compress: z.number().min(0).max(1).optional(),
  denoise: z.number().min(0).max(1).optional(),
  echo: z.number().min(0).max(1).optional(),
  echoTime: z.number().min(ECHO_SECONDS_MIN).max(ECHO_SECONDS_MAX).optional(),
  reverb: z.number().min(0).max(1).optional(),
  reverbSize: z.number().min(0).max(1).optional(),
  width: z.number().min(-1).max(1).optional(),
});
export type SoundFx = z.infer<typeof SoundFx>;

// How a clip mixes with what is drawn under it. Absent means "normal".
export const BlendMode = z.enum(["normal", "multiply", "screen", "overlay", "darken", "lighten", "add", "soft-light", "hard-light", "difference"]);
export type BlendMode = z.infer<typeof BlendMode>;

// How a value travels from one keyframe to the next. "hold" stays put until the next keyframe, then jumps.
export const Ease = z.enum(["linear", "ease_in", "ease_out", "ease_in_out", "hold"]);
export type Ease = z.infer<typeof Ease>;

// The first five move and fade a clip's picture. volume is a video's or audio clip's loudness over time, and the next
// are a video's or image's colour changes and stylised effects (the keys of Adjust), so a filter can fade in or
// change as the clip plays. Which kind of clip takes which is checked in the ops.
const ADJUST_PROPS = ["brightness", "contrast", "saturation", "temperature", "hue", "blur", "vignette", "sharpen", "grain", "pixelate", "split", "glitch", "vhs", "glow", "glowSpread", "glowThreshold", "dirBlur", "dirBlurAngle", "zoomBlur"] as const;
// A mask's middle and its size can be keyed, so a mask can move and grow over the picture: each in the mask's own
// shares and range (Mask above). The rest of the mask (its shape, soft edge and Invert) stays the mask's own.
const MASK_PROPS = ["maskX", "maskY", "maskWidth", "maskHeight"] as const;
const MASK_PART = { maskX: "x", maskY: "y", maskWidth: "width", maskHeight: "height" } as const;
// A clip's two turns in depth (its tilt's x and y, below), in degrees, and how far its eye is when it has no tilt of
// its own to say, in frame heights.
const TILT_PROPS = ["tiltX", "tiltY"] as const;
export const TILT_RANGE = { turn: { min: -80, max: 80 }, perspective: { min: 0.2, max: 5 } } as const;
export const TILT_PERSPECTIVE = 1.2;
// The four sides of a clip's crop can be keyed too, each a share of the picture cut from that side.
const CROP_PROPS = ["cropLeft", "cropTop", "cropRight", "cropBottom"] as const;
// speed is how fast a video or audio clip that plays forward runs at that frame of the clip (1 is as recorded). While
// it has any keyframes they take the place of the clip's own `speed`, and the clip plays the footage under the curve
// (time-map.ts): a speed ramp.
// And the room between a text's letters (its style's letterSpacing), so a title can open out or close up as it plays.
export const KeyframeProp = z.enum(["x", "y", "scale", "rotation", "opacity", "volume", ...ADJUST_PROPS, ...MASK_PROPS, "speed", "letterSpacing", ...TILT_PROPS, ...CROP_PROPS]);
export type KeyframeProp = z.infer<typeof KeyframeProp>;

// `at` counts frames from the clip's start. It may be negative or past the end: a keyframe outside the clip only
// shapes the curve, so trimming a clip never has to throw one away. `ease` is the travel to the next keyframe.
// `curve` shapes the travel to the next keyframe by hand: the two handles of a cubic bezier from (0, 0) to (1, 1), as
// x1, y1, x2, y2 (what CSS calls cubic-bezier). Time runs along x, so each x stays between 0 and 1; a y past 0 or 1
// overshoots and comes back. It takes the place of `ease`, except a "hold", which still holds.
const BezierX = z.number().min(0).max(1);
const BezierY = z.number().min(-2).max(3);
export const KeyframeCurve = z.tuple([BezierX, BezierY, BezierX, BezierY]);
export type KeyframeCurve = z.infer<typeof KeyframeCurve>;
export const Keyframe = z.strictObject({ at: z.number().int(), value: z.number(), ease: Ease.optional(), curve: KeyframeCurve.optional() });
export type Keyframe = z.infer<typeof Keyframe>;

// The room a text adds after each of its characters, as a share of its font size: what its style takes, and what a
// keyframe of it takes. A hand-shaped curve between two keyframes that overshoots is drawn inside it too.
export const LETTER_SPACING_RANGE = { min: -0.2, max: 2 } as const;
const LetterSpacing = z.number().min(LETTER_SPACING_RANGE.min).max(LETTER_SPACING_RANGE.max);

const KeyframeList = z
  .array(Keyframe)
  .max(LIMITS.keyframesPerProperty)
  .refine((list) => list.every((k, i) => i === 0 || k.at > list[i - 1].at), "keyframes must be in time order, one per frame");

// A property with no list, or an empty one, is not keyframed and uses the clip's own value.
export const Keyframes = z
  .strictObject({
    x: KeyframeList.optional(),
    y: KeyframeList.optional(),
    scale: KeyframeList.optional(),
    rotation: KeyframeList.optional(),
    opacity: KeyframeList.optional(),
    volume: KeyframeList.optional(),
    brightness: KeyframeList.optional(),
    contrast: KeyframeList.optional(),
    saturation: KeyframeList.optional(),
    temperature: KeyframeList.optional(),
    hue: KeyframeList.optional(),
    blur: KeyframeList.optional(),
    vignette: KeyframeList.optional(),
    sharpen: KeyframeList.optional(),
    grain: KeyframeList.optional(),
    pixelate: KeyframeList.optional(),
    split: KeyframeList.optional(),
    glitch: KeyframeList.optional(),
    vhs: KeyframeList.optional(),
    glow: KeyframeList.optional(),
    glowSpread: KeyframeList.optional(),
    glowThreshold: KeyframeList.optional(),
    dirBlur: KeyframeList.optional(),
    dirBlurAngle: KeyframeList.optional(),
    zoomBlur: KeyframeList.optional(),
    maskX: KeyframeList.optional(),
    maskY: KeyframeList.optional(),
    maskWidth: KeyframeList.optional(),
    maskHeight: KeyframeList.optional(),
    speed: KeyframeList.optional(),
    letterSpacing: KeyframeList.optional(),
    tiltX: KeyframeList.optional(),
    tiltY: KeyframeList.optional(),
    cropLeft: KeyframeList.optional(),
    cropTop: KeyframeList.optional(),
    cropRight: KeyframeList.optional(),
    cropBottom: KeyframeList.optional(),
  })
  .superRefine((k, ctx) => {
    if (k.volume?.some((f) => f.value < 0 || f.value > VOLUME_MAX)) {
      ctx.addIssue({ code: "custom", path: ["volume"], message: `volume keyframes must be between 0 and ${VOLUME_MAX}` });
    }
    if (k.opacity?.some((f) => f.value < 0 || f.value > 1)) {
      ctx.addIssue({ code: "custom", path: ["opacity"], message: "opacity keyframes must be between 0 and 1" });
    }
    if (k.scale?.some((f) => f.value <= 0)) {
      ctx.addIssue({ code: "custom", path: ["scale"], message: "scale keyframes must be above 0" });
    }
    // A keyed speed stays inside the speeds a clip may play at. Its hand-shaped curves may not overshoot: the speed
    // between two keyframes stays between their two values, so the clip never stops or turns back along the way.
    if (k.speed?.some((f) => f.value < SPEED_KEY_MIN || f.value > SPEED_KEY_MAX)) {
      ctx.addIssue({ code: "custom", path: ["speed"], message: `speed keyframes must be between ${SPEED_KEY_MIN} and ${SPEED_KEY_MAX}` });
    }
    if (k.speed?.some((f) => f.curve && (f.curve[1] < 0 || f.curve[1] > 1 || f.curve[3] < 0 || f.curve[3] > 1))) {
      ctx.addIssue({ code: "custom", path: ["speed"], message: "a speed keyframe's curve must stay between its two keyframes: y1 and y2 between 0 and 1" });
    }
    // A crop side is a share of the picture. Two opposite sides may add up to all of it at some moment: the picture
    // drawn then keeps a sliver (keyframes.ts), so no keyframe has to know of the others.
    for (const key of CROP_PROPS) {
      if (k[key]?.some((f) => f.value < 0 || f.value > CROP_KEY_MAX)) {
        ctx.addIssue({ code: "custom", path: [key], message: `${key} keyframes must be between 0 and ${CROP_KEY_MAX}` });
      }
    }
    if (k.letterSpacing?.some((f) => !LetterSpacing.safeParse(f.value).success)) {
      ctx.addIssue({ code: "custom", path: ["letterSpacing"], message: "letterSpacing keyframes must be between -0.2 and 2" });
    }
    // A colour keyframe takes what the colour itself takes.
    for (const key of ADJUST_PROPS) {
      if (k[key]?.some((f) => !Adjust.shape[key].safeParse(f.value).success)) {
        ctx.addIssue({ code: "custom", path: [key], message: `${key} keyframes must be in ${key}'s own range` });
      }
    }
    // And a mask's, what that part of the mask takes.
    for (const key of MASK_PROPS) {
      const part = Mask.shape[MASK_PART[key]];
      if (k[key]?.some((f) => !part.safeParse(f.value).success)) {
        ctx.addIssue({ code: "custom", path: [key], message: `${key} keyframes must be between ${part.minValue} and ${part.maxValue}` });
      }
    }
    // A turn in depth takes what the tilt's own turn takes.
    for (const key of TILT_PROPS) {
      if (k[key]?.some((f) => f.value < TILT_RANGE.turn.min || f.value > TILT_RANGE.turn.max)) {
        ctx.addIssue({ code: "custom", path: [key], message: `${key} keyframes must be between ${TILT_RANGE.turn.min} and ${TILT_RANGE.turn.max}` });
      }
    }
  });
export type Keyframes = z.infer<typeof Keyframes>;

// The most one side's keyframe may cut.
export const CROP_KEY_MAX = 0.95;

// What a keyed speed may be: the speeds the editor's Speed field takes, a tenth of as recorded to sixteen times.
export const SPEED_KEY_MIN = 0.1;
export const SPEED_KEY_MAX = 16;

const EffectFrames = z.number().int().min(1).max(LIMITS.effectFramesMax);

// spin is a half turn with a scale and a fade, blur a fade through a blur, flash a dip that adds its colour's light to
// the picture instead of covering it, and custom travels between the clip at rest and a state of its own (`from`).
// wipe is a straight edge that crosses the frame, the clip showing behind it; iris a circle about the frame's middle
// that opens on the clip (and, as a way out, closes on it); push slides the clip in a whole frame, the clip before it
// sliding out the same way.
// As a way in, a crossfade, a wipe, an iris, a blur, a push, a spin and a custom one blend from the clip that ends on
// the same track exactly where this one starts, when there is one: that clip plays on underneath until this one has
// arrived.
export const TransitionKind = z.enum(["fade", "crossfade", "slide", "zoom", "whip", "dip", "spin", "blur", "flash", "wipe", "iris", "push", "custom"]);
export type TransitionKind = z.infer<typeof TransitionKind>;

// The far end of a custom transition: where the clip starts on its way in, and where it ends up on its way out. Each
// part is how the clip differs there from the clip at rest, and one left out does not differ. x and y move it, in
// frame widths and heights (−1 is one whole frame to the left or up). scale is a factor of its own size and opacity of
// its own opacity. rotation is degrees added to its own. blur is in project pixels.
export const TransitionFrom = z.strictObject({
  x: z.number().min(-2).max(2).optional(),
  y: z.number().min(-2).max(2).optional(),
  scale: z.number().min(0).max(8).optional(),
  rotation: z.number().min(-720).max(720).optional(),
  opacity: z.number().min(0).max(1).optional(),
  blur: z.number().min(0).max(200).optional(),
});
export type TransitionFrom = z.infer<typeof TransitionFrom>;

// direction is used by slide, whip, wipe and push (default left: the way the clip, or a wipe's edge, moves) and by
// spin (left turns it anticlockwise; anything else, or absent, clockwise). color is used by dip (default black) and
// flash (default white).
// softness is how soft a wipe's or an iris's edge is, 0 to 1: the width of the band the clip fades across, as a share
// of how far the edge travels (the frame's width or height for a wipe, from its middle to a corner for an iris).
// 0 is a hard edge. Absent: 0.15. Only a wipe and an iris take it.
// ease is how the transition travels through its length, in place of the kind's own way (a slide, a spin and a custom
// one slow into rest and speed up out of it, a whip, a wipe, an iris and a push ease in and out, the others run
// evenly). curve shapes the travel by hand, as a keyframe's does, and wins over ease. Absent: the kind's own.
// from is a custom transition's far end; only a custom one takes it, and it needs one.
export const Transition = z
  .strictObject({
    kind: TransitionKind,
    frames: EffectFrames,
    direction: z.enum(["left", "right", "up", "down"]).optional(),
    color: HexColor.optional(),
    ease: Ease.optional(),
    curve: KeyframeCurve.optional(),
    from: TransitionFrom.optional(),
    softness: Unit.optional(),
  })
  .superRefine((t, ctx) => {
    if (t.kind === "custom" && !t.from) ctx.addIssue({ code: "custom", path: ["from"], message: "a custom transition needs from" });
    if (t.kind !== "custom" && t.from) ctx.addIssue({ code: "custom", path: ["from"], message: "only a custom transition takes from" });
    if (t.softness !== undefined && t.kind !== "wipe" && t.kind !== "iris") ctx.addIssue({ code: "custom", path: ["softness"], message: "only a wipe or an iris takes softness" });
  });
export type Transition = z.infer<typeof Transition>;

// A transition as it changes the picture: a direction only where its kind goes a way (left for a slide, whip, wipe or
// push that has none; for a spin only left, the way it turns anticlockwise), and a colour only where its kind lays one
// (black for a dip that has none, white for a flash). The rest as it is. get_project says a transition so, and an
// expect compares it so, so what is said holds.
export function transitionAsDrawn<T extends { kind: string; direction?: string; color?: string }>(t: T): Omit<T, "direction" | "color"> & { direction?: string; color?: string } {
  const { direction, color, ...rest } = t;
  const out: Omit<T, "direction" | "color"> & { direction?: string; color?: string } = rest;
  if (t.kind === "slide" || t.kind === "whip" || t.kind === "wipe" || t.kind === "push") out.direction = direction ?? "left";
  else if (t.kind === "spin" && direction === "left") out.direction = "left";
  if (t.kind === "dip") out.color = color ?? "#000000";
  else if (t.kind === "flash") out.color = color ?? "#ffffff";
  return out;
}

// The kinds that are nothing without a clip before this one: a crossfade is a blend with it, and a push slides it out.
// The other kinds that blend from a clip before (a wipe, an iris, a blur, a spin, a custom one) bring their clip in
// over whatever is under it when there is none, so a shape or a light takes them.
const NEEDS_CLIP_BEFORE: readonly TransitionKind[] = ["crossfade", "push"];

// So they only make sense at a clip's start.
const TransitionOut = Transition.superRefine((t, ctx) => {
  if (NEEDS_CLIP_BEFORE.includes(t.kind)) ctx.addIssue({ code: "custom", message: `${t.kind} is only an in-transition` });
});

// And not at the start of a kind of clip that never has a clip before it to blend from. what: that kind of clip, as
// the refusal names it ("a shape").
const transitionInAlone = (what: string) =>
  Transition.superRefine((t, ctx) => {
    if (NEEDS_CLIP_BEFORE.includes(t.kind)) ctx.addIssue({ code: "custom", message: `${what} takes no ${t.kind}: it has no clip before it to blend from` });
  });
const ShapeTransitionIn = transitionInAlone("a shape");
const LightTransitionIn = transitionInAlone("a light");

// What a text animation moves on its own: the whole text at once ("clip"), or each line, each word or each letter
// in turn.
export const AnimationBy = z.enum(["clip", "line", "word", "letter"]);
export type AnimationBy = z.infer<typeof AnimationBy>;

// The order the lines, words or letters go in: as they are read, the last one first, from the middle outwards, from
// both ends inwards, or shuffled (the same shuffle every time, for the same number of them).
export const AnimationOrder = z.enum(["forward", "backward", "center", "edges", "random"]);
export type AnimationOrder = z.infer<typeof AnimationOrder>;

// Where a custom animation starts from on the way in, and ends at on the way out; a part left out is as the text is
// at rest. x and y are in font sizes (x to the right, y down), scale is a factor of the text's own size, rotation is
// in degrees, opacity a share, and blur is in project pixels.
export const AnimationFrom = z.strictObject({
  x: z.number().min(-4).max(4).optional(),
  y: z.number().min(-4).max(4).optional(),
  scale: z.number().min(0).max(4).optional(),
  rotation: z.number().min(-360).max(360).optional(),
  opacity: z.number().min(0).max(1).optional(),
  blur: z.number().min(0).max(100).optional(),
});
export type AnimationFrom = z.infer<typeof AnimationFrom>;

// What every text animation may also say. frames is the whole of it, however many pieces it moves.
// by: what moves on its own; absent, the whole text ("clip"). A typewriter always types letter by letter.
// stagger: how far apart the pieces start, from 0 (all together) to 1 (one after another, no two moving at once);
// absent, 0.5 when `by` is not the whole text.
// order: which piece goes first; absent, "forward".
// ease: how each piece travels through its own share of the time. Absent, a preset keeps its own look, and custom
// eases out on the way in and eases in on the way out.
// from: custom's own, and custom must have it.
const animationKeys = {
  frames: EffectFrames,
  by: AnimationBy.optional(),
  stagger: z.number().min(0).max(1).optional(),
  order: AnimationOrder.optional(),
  ease: Ease.optional(),
  from: AnimationFrom.optional(),
};

function animationRules(a: { preset: string; from?: AnimationFrom }, ctx: z.RefinementCtx) {
  if (a.preset === "custom" && !a.from) ctx.addIssue({ code: "custom", message: 'custom needs "from", the state it travels from' });
  if (a.preset !== "custom" && a.from) ctx.addIssue({ code: "custom", message: 'only custom takes "from"' });
}

export const TextAnimationIn = z
  .strictObject({
    preset: z.enum(["fade", "pop", "slide_up", "slide_down", "slide_left", "slide_right", "typewriter", "scale_punch", "custom"]),
    ...animationKeys,
  })
  .superRefine(animationRules);
export type TextAnimationIn = z.infer<typeof TextAnimationIn>;

export const TextAnimationOut = z
  .strictObject({
    preset: z.enum(["fade", "pop", "slide_up", "slide_down", "slide_left", "slide_right", "custom"]),
    ...animationKeys,
  })
  .superRefine(animationRules);
export type TextAnimationOut = z.infer<typeof TextAnimationOut>;

// A band of light that crosses a text's letters from left to right, lighting only the letters.
// at: the frame it starts crossing, counted from the clip's start as a keyframe's is; it may be negative or past the
// end, and moves with a start trim and a split as keyframes do.
// frames: how long one crossing takes.
// every: the frames from the start of one crossing to the start of the next; absent, it crosses once.
// angle: how far the band leans off upright, in degrees, its top to the right; absent, 20.
// width: how wide the band is, as a share of the text's width; absent, 0.25.
// color: the light's colour; absent, white. strength: how much light the band adds to the letters at its middle, 0 to
// 1, and with it how bright it blooms past them and how much pale letters are dimmed away from it; absent, 0.8.
export const Shine = z
  .strictObject({
    at: z.number().int(),
    frames: EffectFrames,
    every: z.number().int().min(1).optional(),
    angle: z.number().min(-80).max(80).optional(),
    width: z.number().min(0.02).max(1).optional(),
    color: HexColor.optional(),
    strength: z.number().min(0).max(1).optional(),
  })
  .refine((s) => s.every === undefined || s.every >= s.frames, { path: ["every"], message: "every must be at least frames: one crossing ends before the next starts" });
export type Shine = z.infer<typeof Shine>;

// How far and how fast a shake or pulse moves, as factors of its own look: 1, or absent, is the look it has always had.
export const EMPHASIS_AMOUNT = { min: 0.1, max: 3 };
export const EMPHASIS_SPEED = { min: 0.25, max: 4 };

// Runs for the whole clip. highlight_word lights the words in `color` (default #FFD400) and ignores amount and speed;
// the editor and the agents' guide no longer offer it, but projects that have it keep it and draw it as before.
export const Emphasis = z.strictObject({
  preset: z.enum(["shake", "pulse", "highlight_word"]),
  color: HexColor.optional(),
  amount: z.number().min(EMPHASIS_AMOUNT.min).max(EMPHASIS_AMOUNT.max).optional(),
  speed: z.number().min(EMPHASIS_SPEED.min).max(EMPHASIS_SPEED.max).optional(),
});
export type Emphasis = z.infer<typeof Emphasis>;

// A clip's motion blur: the share of each frame its shutter is open, as a camera's is. While the clip is moved, sized
// or turned by its keyframes or by its way in or out, it is drawn smeared over as far as it travels in that share of a
// frame: 0.5 is the half-open shutter most cameras film with, 1 smears over the whole frame's travel. 0, or absent: none,
// and a clip that is not moving is never blurred. Video, image, text, shape and nest clips take it (checked in the ops).
const MotionBlur = z.number().min(0).max(1);

// A clip turned in depth, as if its picture were a flat card seen in perspective (render/tilt.ts), so a title can lie
// on a floor, stand on a wall or swing in. x leans it back about its level middle line, in degrees: positive takes its
// top away from the eye, so a title lies back like a floor. y turns it about its upright middle line: positive takes
// its right side away. Each is −80 to 80. perspective is how far away the eye is, in frame heights, 0.2 to 5: small is
// a strong wide-lens look, large is nearly flat; absent, TILT_PERSPECTIVE. It turns about the clip's own place (its
// transform's x and y), as its rotation does. Both turns 0 is flat, as null or absent is. Replaced whole. Video, image,
// text, shape and nest clips take it (checked in the ops); keyframes tiltX and tiltY take the place of its turns.
export const Tilt = z.strictObject({
  x: z.number().min(TILT_RANGE.turn.min).max(TILT_RANGE.turn.max),
  y: z.number().min(TILT_RANGE.turn.min).max(TILT_RANGE.turn.max),
  perspective: z.number().min(TILT_RANGE.perspective.min).max(TILT_RANGE.perspective.max).optional(),
});
export type Tilt = z.infer<typeof Tilt>;

// How near a clip is to a camera that moves it (camera.ts): it moves by the camera's pan times its depth, and zooms by
// the camera's zoom to the power of its depth. 1, or absent, moves with the camera. 0 is pinned to the lens: it stays
// put while the shot moves, as a title laid over a camera move does. 2 is twice as near, moving twice as far as the
// camera pans. Any depth above 0 rolls fully with the camera. Video, image, text, shape, nest and light clips take it
// (checked in the ops).
export const DEPTH_RANGE = { min: 0, max: 2 } as const;
const Depth = z.number().min(DEPTH_RANGE.min).max(DEPTH_RANGE.max);

const ClipBase = {
  id: z.string().min(1),
  start: z.number().int().min(0),
  duration: z.number().int().min(1),
  transform: Transform,
  // Clips that share a group's name are linked: on the timeline they are selected, and so moved and deleted, together.
  // Null or absent: the clip is on its own.
  group: z.string().min(1).max(40).nullable().optional(),
};

// The loudest a clip can be set: four times as recorded, about +12 dB. 1 is as recorded.
export const VOLUME_MAX = 4;

// A video clip's steadying: how far each frame of its file is moved back to take the camera's shake out, and how much
// larger the picture is drawn so the moves never show its edges. from: the file's frame, counted at the project's
// frame rate, of the first move. data: two signed 16-bit numbers a frame (across, down; in 20,000ths of the picture's
// width and height), in base64. See media/steady.ts.
export const Steady = z.strictObject({
  from: z.number().int().min(0),
  zoom: z.number().min(1).max(1.25),
  data: z.string().max(Math.ceil((LIMITS.steadyFrames * 4) / 3) * 4 + 4),
});
export type Steady = z.infer<typeof Steady>;

export const MediaClip = z.object({
  ...ClipBase,
  // An audio clip may also name a video file, and then plays that file's sound alone.
  type: z.enum(["video", "image", "audio"]),
  assetId: z.string().min(1),
  in: z.number().int().min(0),
  // 1 is as recorded. A video may also run backward (below 0) or hold one frame (0): see speed.ts. Audio and image
  // clips stay above 0 (checked in the ops).
  speed: z.number(),
  volume: z.number().min(0).max(VOLUME_MAX),
  // Video and audio only (checked in the ops): the frames over which the clip's sound rises from silence at its start
  // and falls back to it at its end. Absent means 0. Together they never count for more than the clip is long.
  fadeIn: z.number().int().min(0).optional(),
  fadeOut: z.number().int().min(0).optional(),
  slot: Slot.optional(),
  // Video and image only; Audio clips are checked where clips are added and changed.
  keyframes: Keyframes.optional(),
  transitionIn: Transition.nullable().optional(),
  transitionOut: TransitionOut.nullable().optional(),
  // Video and audio only (checked in the ops): this clip's speech is captioned. Absent means off.
  captions: z.boolean().optional(),
  // Video and image only (checked in the ops).
  adjust: Adjust.optional(),
  grade: Grade.optional(),
  blend: BlendMode.optional(),
  // Video and audio only (checked in the ops): where its sound sits between the left side (−1) and the right (1).
  pan: z.number().min(-1).max(1).optional(),
  // Video and audio only (checked in the ops): its sound's clean-up.
  sound: SoundFx.optional(),
  chroma: Chroma.nullable().optional(), // null or absent: no colour is taken out
  mask: Mask.nullable().optional(), // video and image only (checked in the ops); null or absent: all of it shows
  rounding: z.number().min(0).max(1).optional(), // how round its corners are: 0 square, 1 as round as its short side allows
  steady: Steady.nullable().optional(), // video only (checked in the ops); null or absent: drawn as recorded
  motionBlur: MotionBlur.optional(), // video and image only (checked in the ops)
  // Video only (checked in the ops): smooth slow motion. While the clip plays forward slower than recorded, each
  // picture drawn is the two frames of its file nearest that moment, mixed by how far the moment is from the first to
  // the second. It mixes frames; it makes no new ones. Absent means off. See speed.ts.
  frameBlend: z.boolean().optional(),
  tilt: Tilt.nullable().optional(), // video and image only (checked in the ops); null or absent: flat
  depth: Depth.optional(), // video and image only (checked in the ops)
});
export type MediaClip = z.infer<typeof MediaClip>;

// The first five are always there. The rest are optional, and absent means the value in TEXT_STYLE_DEFAULTS
// (text-style.ts): slanted and underlined letters, the room between letters and between lines (as shares of the font
// size), whether a long line is wrapped, a second colour the letters' fill travels to, a glow and an outline around
// the letters, a shadow under them and a box behind the lines.
export const TextStyle = z.object({
  fontFamily: z.string(),
  fontSize: z.number().positive(),
  fontWeight: z.number().int(),
  color: z.string(),
  align: z.enum(["left", "center", "right"]),
  italic: z.boolean().optional(),
  underline: z.boolean().optional(),
  letterSpacing: LetterSpacing.optional(),
  lineHeight: z.number().min(0.5).max(4).optional(),
  // False keeps each typed line on one line, as it was typed: it is never broken at 90% of the frame's width, a word
  // wider than that is never cut, and the spaces typed inside it all stay. Absent or true: wrapped, as a text always was.
  wrap: z.boolean().optional(),
  // A second colour makes the fill a gradient: it travels from `color` to this one across the letters. null or
  // absent: the one colour.
  gradientColor: HexColor.nullable().optional(),
  gradientAngle: z.number().min(-180).max(180).optional(), // degrees, the way the colour travels: 0 left to right, 90 top to bottom
  // A light around the letters, in this colour: a hot core along their edges, nearer white, and a soft falloff that
  // runs on from letter to letter. null or absent: none. It also needs a size above 0.
  glowColor: HexColor.nullable().optional(),
  // Project pixels, how far it reaches out from the letters: the falloff fades out by about one and a half times this,
  // the core within about a third of it.
  glowSize: z.number().min(0).max(400).optional(),
  // How strong: each whole 1 lays the glow down once more and the rest once more at that share, so 1 is soft and 3 hot.
  glowStrength: z.number().min(0).max(3).optional(),
  outlineColor: HexColor.nullable().optional(),
  outlineWidth: z.number().min(0).max(200).optional(), // project pixels
  shadowColor: HexColor.nullable().optional(),
  shadowBlur: z.number().min(0).max(400).optional(), // project pixels, like its offsets
  shadowX: z.number().min(-1000).max(1000).optional(),
  shadowY: z.number().min(-1000).max(1000).optional(),
  shadowOpacity: z.number().min(0).max(1).optional(),
  backgroundColor: HexColor.nullable().optional(),
  backgroundOpacity: z.number().min(0).max(1).optional(),
  backgroundPadding: z.number().min(0).max(3).optional(), // × font size
  backgroundRadius: z.number().min(0).max(2).optional(), // × font size
});
export type TextStyle = z.infer<typeof TextStyle>;

// A stretch of a text clip's words with a look of its own: from the character at `from` up to, not including, the one
// at `to` (counted as a text field counts them), and what differs there from the clip's style. See spans.ts.
export const TextSpan = z.strictObject({
  from: z.number().int().min(0),
  to: z.number().int().min(1),
  color: HexColor.optional(),
  fontWeight: z.number().int().min(100).max(900).optional(),
  italic: z.boolean().optional(),
  underline: z.boolean().optional(),
});
export type TextSpan = z.infer<typeof TextSpan>;

export const TextClip = z.object({
  ...ClipBase,
  type: z.literal("text"),
  text: z.string().max(LIMITS.textClipChars).refine(isStorableText, UNSTORABLE_TEXT),
  style: TextStyle,
  // In order, not overlapping, inside the text (checked in the ops). null or absent: one look throughout.
  spans: z.array(TextSpan).max(LIMITS.textSpansPerClip).nullable().optional(),
  slot: Slot.optional(),
  keyframes: Keyframes.optional(),
  animationIn: TextAnimationIn.nullable().optional(),
  animationOut: TextAnimationOut.nullable().optional(),
  emphasis: Emphasis.nullable().optional(),
  blend: BlendMode.optional(),
  motionBlur: MotionBlur.optional(),
  shine: Shine.nullable().optional(), // null or absent: no band of light crosses it
  tilt: Tilt.nullable().optional(),
  depth: Depth.optional(),
});
export type TextClip = z.infer<typeof TextClip>;

// An empty slot: it holds a place on a track, takes no media yet, and draws nothing. Always has its slot.
// A visual slot can carry the effects a video or image clip takes, so the clip that fills it keeps them;
// an audio slot takes none (checked where clips are added and changed, as for audio clips).
export const PlaceholderClip = z.object({
  ...ClipBase,
  type: z.literal("placeholder"),
  accepts: z.enum(["visual", "audio"]),
  slot: Slot,
  keyframes: Keyframes.optional(),
  transitionIn: Transition.nullable().optional(),
  transitionOut: TransitionOut.nullable().optional(),
  // A visual slot's place under a camera, as its transform is its place on the frame: the clip that fills it takes it.
  depth: Depth.optional(),
});
export type PlaceholderClip = z.infer<typeof PlaceholderClip>;

// A drawn shape: a box (rect), an ellipse, a many-sided shape (triangle, diamond, pentagon, hexagon, star), or an
// arrow. An arrow with no heads is a line. Its size is its own, in project pixels, so resizing never thickens its
// outline; scale (and its keyframes) scales the whole drawing. A many-sided shape fills its width by height box, its
// first corner at the top.
// An arrow lies along its own x-axis from tail (left) to tip (right), centred on the transform's x, y and turned by
// its rotation; `width` is its length and `height` is unused (0). Its line passes through each of its `points` on the
// way, in order, as a smooth curve; with none it is straight. A point is given in shares of the arrow's length from
// its middle: x along it (−0.5 the tail, 0.5 the tip), y sideways (positive towards its own +y). `bend` is the older
// way to say one point in the middle, {x: 0, y: bend}; it is read only while the arrow has no points.
export const ShapeKind = z.enum(["rect", "ellipse", "triangle", "diamond", "pentagon", "hexagon", "star", "arrow"]);
export type ShapeKind = z.infer<typeof ShapeKind>;
export const ShapeDash = z.enum(["solid", "dashed", "dotted"]);
export type ShapeDash = z.infer<typeof ShapeDash>;
export const ArrowHeads = z.enum(["end", "start", "both", "none"]);
export type ArrowHeads = z.infer<typeof ArrowHeads>;
export const ArrowHead = z.enum(["triangle", "open", "bar"]);
export type ArrowHead = z.infer<typeof ArrowHead>;
const ShapeSide = z.number().min(0).max(LIMITS.shapeSideMax);
const ArrowReach = z.number().min(-LIMITS.arrowPointReach).max(LIMITS.arrowPointReach);
export const ArrowPoint = z.strictObject({ x: ArrowReach, y: ArrowReach });
export type ArrowPoint = z.infer<typeof ArrowPoint>;

// The fields alone, for schemas that extend them (op input, strict update); every use goes through shapeRules.
export const ShapeClipFields = z.object({
  ...ClipBase,
  type: z.literal("shape"),
  shape: ShapeKind,
  width: ShapeSide.refine((w) => w > 0, "a shape's width must be above 0"),
  height: ShapeSide,
  stroke: HexColor.nullable(), // the outline's (an arrow's line's) colour; null: none, for a filled box or ellipse
  strokeWidth: z.number().min(1).max(LIMITS.shapeStrokeMax),
  dash: ShapeDash,
  fill: HexColor.nullable().optional(), // every shape but an arrow; absent or null: see-through
  radius: z.number().min(0).max(LIMITS.shapeSideMax).optional(), // corner rounding in project pixels, for every shape with corners; drawn at most as far as the sides allow
  heads: ArrowHeads.optional(), // arrow: absent = "end"
  head: ArrowHead.optional(), // arrow: absent = "triangle"
  headSize: z.number().min(1).max(8).optional(), // arrow: the head's length as a multiple of strokeWidth; absent = 4
  bend: z.number().min(-0.5).max(0.5).optional(), // arrow: absent = 0, straight
  points: z.array(ArrowPoint).max(LIMITS.arrowPoints).optional(), // arrow: absent = none
  keyframes: Keyframes.optional(),
  transitionIn: ShapeTransitionIn.nullable().optional(), // no crossfade and no push: a shape has nothing to blend from
  transitionOut: TransitionOut.nullable().optional(),
  blend: BlendMode.optional(),
  motionBlur: MotionBlur.optional(),
  tilt: Tilt.nullable().optional(),
  depth: Depth.optional(),
});

export function shapeRules(c: Omit<z.infer<typeof ShapeClipFields>, "id">, ctx: z.RefinementCtx): void {
  if ((c.transform.stretch ?? 1) !== 1) {
    ctx.addIssue({ code: "custom", path: ["transform", "stretch"], message: "a shape takes no stretch: set its width and height" });
  }
  if (c.shape === "arrow") {
    if (c.stroke === null) ctx.addIssue({ code: "custom", path: ["stroke"], message: "an arrow needs a stroke colour" });
    if (c.fill != null) ctx.addIssue({ code: "custom", path: ["fill"], message: "an arrow has no fill" });
  } else {
    if (c.height <= 0) ctx.addIssue({ code: "custom", path: ["height"], message: "a shape's height must be above 0" });
    if (c.stroke === null && c.fill == null) ctx.addIssue({ code: "custom", path: ["stroke"], message: "a shape needs a stroke or a fill" });
    for (const key of ["heads", "head", "headSize", "bend", "points"] as const) {
      if (c[key] !== undefined) ctx.addIssue({ code: "custom", path: [key], message: `only an arrow takes ${key}` });
    }
  }
  if ((c.shape === "ellipse" || c.shape === "arrow") && c.radius !== undefined) {
    ctx.addIssue({ code: "custom", path: ["radius"], message: `${c.shape === "arrow" ? "an arrow" : "an ellipse"} takes no radius` });
  }
}

export const ShapeClip = ShapeClipFields.superRefine(shapeRules);
export type ShapeClip = z.infer<typeof ShapeClip>;

// An adjustment layer: a clip with no picture of its own. While it lasts it changes everything drawn under it (the
// tracks before its own) with the colour changes, stylised effects and grade a video takes. Its transform's opacity
// is how much of the change shows, so keyframes on opacity fade a filter in; its place, size and turn are unused.
export const AdjustmentClip = z.object({
  ...ClipBase,
  type: z.literal("adjustment"),
  adjust: Adjust.optional(),
  grade: Grade.optional(),
  mask: Mask.nullable().optional(), // the part of the frame it changes; null or absent: all of it
  keyframes: Keyframes.optional(), // opacity and the colours only (checked in the ops)
});
export type AdjustmentClip = z.infer<typeof AdjustmentClip>;

// A light: a clip that draws light by itself, with no file (render/lights.ts). Its kind is one of eight: a lens
// flare, a light leak, light rays, and five fields of motes (dust, sparks, embers, snow, bokeh). The transform's x, y
// is the source of a flare and of rays, and the middle of the field for the others; its scale, rotation and opacity
// work as on any clip. What it draws is worked out from its seed and how far it is into its own motion, so the same
// frame is always the same picture.
export const LightKind = z.enum(["flare", "leak", "rays", "dust", "sparks", "embers", "snow", "bokeh"]);
export type LightKind = z.infer<typeof LightKind>;
// What each of a light's numbers may be. Absent, each is the value in LIGHT_DEFAULTS (lights.ts).
export const LIGHT_RANGE = {
  seed: { min: 0, max: 999_999 },
  size: { min: 0.1, max: 4 },
  density: { min: 0, max: 1 },
  speed: { min: 0, max: 4 },
  angle: { min: -180, max: 180 },
} as const;
export const LightClip = z.object({
  ...ClipBase,
  type: z.literal("light"),
  light: LightKind,
  seed: z.number().int().min(LIGHT_RANGE.seed.min).max(LIGHT_RANGE.seed.max), // a whole number: another seed is another scatter of the same light
  color: HexColor,
  color2: HexColor.nullable().optional(), // the second tint; null or absent: one colour
  size: z.number().min(LIGHT_RANGE.size.min).max(LIGHT_RANGE.size.max).optional(), // the light's own size, as a factor: a flare's glare, a mote's size; absent = 1
  density: z.number().min(LIGHT_RANGE.density.min).max(LIGHT_RANGE.density.max).optional(), // how many: motes, a flare's rings, a leak's patches, rays; absent = 0.5
  speed: z.number().min(LIGHT_RANGE.speed.min).max(LIGHT_RANGE.speed.max).optional(), // how fast it lives, as a factor; 0 holds it still; absent = 1
  // Degrees, turning clockwise away from the kind's own way: motes drift, rays point, a leak travels and a flare's
  // streak lies that much turned. Absent = 0.
  angle: z.number().min(LIGHT_RANGE.angle.min).max(LIGHT_RANGE.angle.max).optional(),
  // How far into its own motion it is at the clip's start, in frames of that motion (as many as go by in a frame at a
  // speed of 1), so a change of speed never moves it. A split and a start trim carry it on. Absent = 0.
  in: z.number().int().min(0).optional(),
  keyframes: Keyframes.optional(), // its place, size, turn and opacity only (checked in the ops)
  transitionIn: LightTransitionIn.nullable().optional(), // no crossfade and no push: a light has nothing to blend from
  transitionOut: TransitionOut.nullable().optional(),
  blend: BlendMode.optional(),
  depth: Depth.optional(),
});
export type LightClip = z.infer<typeof LightClip>;

// A camera shake, as a hand-held camera has: how much, 0 to 1 (1 moves the picture up to about 2% of the frame's
// shorter side and rolls it up to about 1.5 degrees), and how fast, as a factor (absent 1). It is worked out from the
// camera's own time (its `in`, then the seconds since its start), so it is the same at any frame rate, goes where the
// camera goes (a move, a nest, a part exported on its own) and never jumps at a split or a trim.
export const CAMERA_SHAKE = { amount: { min: 0, max: 1 }, speed: { min: 0.25, max: 4 } } as const;
export const CameraShake = z.strictObject({
  amount: z.number().min(CAMERA_SHAKE.amount.min).max(CAMERA_SHAKE.amount.max),
  speed: z.number().min(CAMERA_SHAKE.speed.min).max(CAMERA_SHAKE.speed.max).optional(),
});
export type CameraShake = z.infer<typeof CameraShake>;

// A camera: a clip with no picture of its own. While it lasts it moves every clip on the tracks before (under) its
// own, each by its depth, as an adjustment layer changes them (camera.ts). Its transform is the move: x and y are the
// point of the frame it looks at, which is drawn at the frame's middle (0.5, 0.5 looks at the middle; 0.6 looks right
// of it, so the picture slides left); scale is the zoom (2 is twice as close); rotation is its roll in degrees (the
// camera turns clockwise, so the picture turns the other way). Its opacity, fit, crop, stretch and flips are unused.
export const CameraClip = z.object({
  ...ClipBase,
  type: z.literal("camera"),
  shake: CameraShake.nullable().optional(), // null or absent: held steady
  // How far into its shake it is at its start, in frames. A split and a start trim carry it on, so the shake goes on
  // from where the cut falls. Absent = 0.
  in: z.number().int().min(0).optional(),
  keyframes: Keyframes.optional(), // its x, y, scale and rotation only (checked in the ops)
  // None of these: named only so code that reads them from any clip may (they are always absent).
  transitionIn: z.undefined().optional(),
  transitionOut: z.undefined().optional(),
  blend: z.undefined().optional(),
  slot: z.undefined().optional(),
});
export type CameraClip = z.infer<typeof CameraClip>;

// A nest: several clips made into one. It holds a small timeline of its own (tracks of clips, starting at frame 0)
// and plays `duration` frames of it from frame `in`, at the speed it was made. On the frame it is one picture: its
// tracks are drawn together first, then placed, faded, graded and masked as a whole. Its sound is its clips' sound.
// A nest holds every kind of clip but an empty slot and another nest. Its clips' ids are its own: two nests (the
// halves of a split one, say) can hold clips of the same ids. See nest.ts.
const NestedClip = z.discriminatedUnion("type", [MediaClip, TextClip, ShapeClip, AdjustmentClip, LightClip, CameraClip]);
export type NestedClip = z.infer<typeof NestedClip>;
export const NestTrack = z.object({
  id: z.string().min(1),
  kind: TrackKind.exclude(["caption"]),
  name: TrackName,
  muted: z.boolean(),
  hidden: z.boolean(),
  locked: z.boolean(),
  volume: z.number().min(0).max(VOLUME_MAX).optional(),
  clips: z.array(NestedClip),
});
export type NestTrack = z.infer<typeof NestTrack>;
export const NestClip = z.object({
  ...ClipBase,
  type: z.literal("nest"),
  name: z.string().max(LIMITS.nestNameChars).refine(isStorableText, UNSTORABLE_TEXT).nullable().optional(), // null or absent: named for what it holds
  in: z.number().int().min(0),
  volume: z.number().min(0).max(VOLUME_MAX), // on top of each of its clips' own
  tracks: z.array(NestTrack).min(1).max(LIMITS.tracksPerProject),
  keyframes: Keyframes.optional(), // its place, size, turn and opacity, and its colours (checked in the ops)
  transitionIn: Transition.nullable().optional(),
  transitionOut: TransitionOut.nullable().optional(),
  adjust: Adjust.optional(),
  grade: Grade.optional(),
  blend: BlendMode.optional(),
  mask: Mask.nullable().optional(),
  motionBlur: MotionBlur.optional(),
  tilt: Tilt.nullable().optional(),
  depth: Depth.optional(),
});
export type NestClip = z.infer<typeof NestClip>;

// A caption clip: the captions of one media file, shown while it lasts. It lives on the Captions track only. Its lines
// are the words heard in the file's video and audio clips (captions/cues.ts), those that fall inside the clip; it
// draws them in the project's caption style and nothing else. It is linked (by group) to the clip it was made for, so
// the two move together; split it, trim it or delete a piece to change where captions show.
export const CaptionClip = z.object({
  ...ClipBase,
  type: z.literal("caption"),
  assetId: z.string().min(1),
  // None of these: named only so code that reads them from any clip may (they are always absent).
  keyframes: z.undefined().optional(),
  transitionIn: z.undefined().optional(),
  transitionOut: z.undefined().optional(),
  blend: z.undefined().optional(),
  slot: z.undefined().optional(),
});
export type CaptionClip = z.infer<typeof CaptionClip>;

export const Clip = z.discriminatedUnion("type", [MediaClip, TextClip, PlaceholderClip, ShapeClip, AdjustmentClip, NestClip, CaptionClip, LightClip, CameraClip]);
export type Clip = z.infer<typeof Clip>;

export function isCaptionClip(clip: Clip): clip is CaptionClip {
  return clip.type === "caption";
}

export function isPlaceholder(clip: Clip): clip is PlaceholderClip {
  return clip.type === "placeholder";
}

// A clip that plays a file from the library: video, image or audio. Text, slots and shapes name no asset.
export function isMediaClip<C extends Pick<Clip, "type">>(clip: C): clip is Extract<C, { type: MediaClip["type"] }> {
  return clip.type === "video" || clip.type === "image" || clip.type === "audio";
}

// A clip's slot, if it has one. Shapes, adjustment layers, nests, lights and cameras never do.
export function slotOf(clip: Clip): Slot | undefined {
  return clip.type === "shape" || clip.type === "adjustment" || clip.type === "nest" || clip.type === "light" || clip.type === "camera" ? undefined : clip.slot;
}

// A clip that takes colour changes, stylised effects and a grade: a video, an image, an adjustment layer or a nest.
export type ColorClip = (MediaClip & { type: "video" | "image" }) | AdjustmentClip | NestClip;
export function isColorClip(clip: Clip | undefined): clip is ColorClip {
  return !!clip && (clip.type === "video" || clip.type === "image" || clip.type === "adjustment" || clip.type === "nest");
}

export const Track = z.object({
  id: z.string().min(1),
  kind: TrackKind,
  name: TrackName,
  muted: z.boolean(),
  hidden: z.boolean(),
  locked: z.boolean(),
  // How loud every clip on the track is, on top of each clip's own volume: 1, or absent, changes nothing.
  volume: z.number().min(0).max(VOLUME_MAX).optional(),
  clips: z.array(Clip),
});
export type Track = z.infer<typeof Track>;

// The safe area's size as a share of the frame. It is centred sideways and starts at its format's default top
// (SAFE_AREA_DEFAULTS), so its height can be at most what is left below that top.
const SafeAreaSide = z.number().min(0.05).max(1);
export const SafeArea = z.strictObject({ width: SafeAreaSide, height: SafeAreaSide });
export type SafeArea = z.infer<typeof SafeArea>;

// A line across the frame that clips snap to, kept with the project for everyone in it. axis "x" is a vertical line
// at that share of the width, "y" a horizontal one at that share of the height. It has no time: it shows throughout.
export const Guide = z.strictObject({ id: z.string().min(1), axis: z.enum(["x", "y"]), at: z.number().min(0).max(1) });
export type Guide = z.infer<typeof Guide>;

// A named point in time on the timeline, kept with the project for everyone in it: a place to come back to, and one
// the playhead and clips snap to. at: its frame. An empty name is a marker with no label.
export const Marker = z.strictObject({
  id: z.string().min(1),
  at: z.number().int().min(0),
  name: z.string().max(LIMITS.markerNameChars).refine(isStorableText, UNSTORABLE_TEXT),
});
export type Marker = z.infer<typeof Marker>;

// One spoken word: its text and when it starts and ends, in milliseconds of the media file it was heard in.
export const CaptionWord = z
  .strictObject({
    // One word: no whitespace inside it, so lines wrap and highlight word by word.
    t: z
      .string()
      .min(1)
      .max(LIMITS.captionWordChars)
      .refine(isStorableText, UNSTORABLE_TEXT)
      .refine((t) => !/\s/u.test(t), "a caption word cannot hold whitespace"),
    s: z.number().int().min(0),
    e: z.number().int().min(0),
  })
  .refine((w) => w.e >= w.s, "a word cannot end before it starts");
export type CaptionWord = z.infer<typeof CaptionWord>;

export const CaptionPreset = z.enum(["block", "karaoke", "word", "bar"]);
export type CaptionPreset = z.infer<typeof CaptionPreset>;

// How every caption in the project looks. y is the share of the frame's height where the lines sit.
export const CaptionStyle = z.strictObject({
  preset: CaptionPreset,
  fontFamily: z.string().min(1).max(100),
  fontWeight: z.number().int().min(100).max(900),
  fontSize: z.number().positive().max(2000),
  color: HexColor,
  highlight: HexColor,
  y: z.number().min(0).max(1),
  uppercase: z.boolean(),
});
export type CaptionStyle = z.infer<typeof CaptionStyle>;

export const CaptionWords = z
  .array(CaptionWord)
  .max(LIMITS.captionWordsPerFile)
  .refine((words) => words.every((w, i) => i === 0 || w.s >= words[i - 1].s), "caption words must be in time order");
export type CaptionWords = z.infer<typeof CaptionWords>;

// Words are kept per media file (by asset id), so every clip cut from a file shares them. Both parts are optional.
export const Captions = z.strictObject({
  style: CaptionStyle.optional(),
  transcripts: z.record(z.string().min(1), CaptionWords).optional(),
});
export type Captions = z.infer<typeof Captions>;

// What is set for the whole mix, not for one clip or track. volume: how loud everything together is, before the
// limiter holds it under full scale: 1, or absent, is as mixed, 0 is silent, and it can go up to four times.
export const Mix = z.strictObject({ volume: z.number().min(0).max(VOLUME_MAX).optional() });
export type Mix = z.infer<typeof Mix>;

export const TimelineDoc = z.object({
  schemaVersion: z.literal(1),
  format: FormatId,
  width: z.number().int(),
  height: z.number().int(),
  fps: z.number().int(),
  tracks: z.array(Track),
  // A size per format, set in Settings; a format with none uses its default. Older projects have no field.
  safeAreas: z.partialRecord(FormatId, SafeArea).optional(),
  // In the order they were added. Older projects, and a project whose last guide was removed, have no field.
  guides: z.array(Guide).optional(),
  // The caption style and the words heard in each media file. Absent until captions are first used.
  captions: Captions.optional(),
  // In the order they were added. Older projects, and a project whose last marker was removed, have no field.
  markers: z.array(Marker).optional(),
  // Colour look-up tables read from files, in the order they were added, for clips' grades to name. Older projects,
  // and a project whose last table was removed, have no field.
  luts: z.array(Lut).max(LIMITS.lutsPerProject).optional(),
  // The whole mix's settings. Older projects, and a project whose mix was never set, have no field.
  mix: Mix.optional(),
});
export type TimelineDoc = z.infer<typeof TimelineDoc>;
