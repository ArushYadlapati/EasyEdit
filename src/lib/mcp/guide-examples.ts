import type { Keyframes, OpInput } from "@/lib/timeline";
import type { MediaItem } from "./tools/add-media";

// Example ops for agents, as the notes of the work that built each feature give them, kept in one place so that what
// agents are shown is what the tests apply. Each list is applied, as written and in its order, by the test named
// above it, on that test's sample project (so its clip and track ids are that project's). The editing guide prints
// at most one of them a section, word for word (guide.ts); the skill topics print the others agents are shown, where
// tests/skills/library.test.ts holds each to its constant and applies it.

// The transform a clip is added with when it is placed as the frame's middle: as DEFAULT_TRANSFORM.
const MIDDLE = { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, fit: "cover" } as const;
const TEXT_MIDDLE = { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, fit: "contain" } as const;

// Text looks: tests/timeline/text-style.test.ts, "the designed-title examples". x1 and t1 are the sample project's
// text clip and text track.
export const EXAMPLE_TITLE_SPACED = { op: "update_clip", clipId: "x1", patch: { text: "COMING SOON", style: { letterSpacing: 0.4, wrap: false } } } satisfies OpInput;
export const EXAMPLE_TITLE_GOLD = { op: "update_clip", clipId: "x1", patch: { style: { color: "#fff3b0", gradientColor: "#b8860b" } } } satisfies OpInput;
export const EXAMPLE_TITLE_ACROSS = { op: "update_clip", clipId: "x1", patch: { style: { color: "#00e5ff", gradientColor: "#ff2bd6", gradientAngle: 0 } } } satisfies OpInput;
export const EXAMPLE_TITLE_GLOW = { op: "update_clip", clipId: "x1", patch: { style: { glowColor: "#00c8ff", glowSize: 24 } } } satisfies OpInput;
export const EXAMPLE_TITLE_HOT_GLOW = { op: "update_clip", clipId: "x1", patch: { style: { glowColor: "#ff5a00", glowSize: 30, glowStrength: 3 } } } satisfies OpInput;
export const EXAMPLE_TITLE_FADED_OUTLINE = { op: "update_clip", clipId: "x1", patch: { transform: { opacity: 0.5 }, style: { outlineColor: "#000000", outlineWidth: 6 } } } satisfies OpInput;
export const EXAMPLE_TITLE_LOOKS_OFF = { op: "update_clip", clipId: "x1", patch: { style: { gradientColor: null, glowColor: null } } } satisfies OpInput;
export const EXAMPLE_TITLE_DESIGNED = {
  op: "add_clip",
  trackId: "t1",
  clip: {
    type: "text", start: 120, duration: 90, text: "THE RETURN",
    transform: { ...TEXT_MIDDLE },
    style: { fontFamily: "Geist", fontSize: 120, fontWeight: 700, color: "#ffffff", align: "center", letterSpacing: 0.15, wrap: false, gradientColor: "#ff8a00", glowColor: "#ff5a00", glowSize: 30, glowStrength: 2, outlineColor: "#3a1200", outlineWidth: 3 },
  },
} satisfies OpInput;
// The first word of the spaced title in its own colour: tests/mcp/guide.test.ts, "the Text looks section". The guide
// prints its spans.
export const EXAMPLE_SPANS = { op: "update_clip", clipId: "x1", patch: { spans: [{ from: 0, to: 4, color: "#ffd400" }] } } satisfies OpInput;
export const DESIGNED_TITLE_EXAMPLES: OpInput[] = [
  EXAMPLE_TITLE_SPACED,
  EXAMPLE_TITLE_GOLD,
  EXAMPLE_TITLE_ACROSS,
  EXAMPLE_TITLE_GLOW,
  EXAMPLE_TITLE_HOT_GLOW,
  EXAMPLE_TITLE_FADED_OUTLINE,
  EXAMPLE_TITLE_LOOKS_OFF,
  EXAMPLE_TITLE_DESIGNED,
];

// Text builds and the shine: tests/timeline/text-build.test.ts, "the animated-title examples".
export const EXAMPLE_BUILD_FADE_BY_LETTER = { op: "update_clip", clipId: "x1", patch: { animationIn: { preset: "fade", frames: 24, by: "letter" } } } satisfies OpInput;
export const EXAMPLE_BUILD_RISE_FROM_MIDDLE = { op: "update_clip", clipId: "x1", patch: { animationIn: { preset: "custom", frames: 30, by: "letter", stagger: 0.4, order: "center", from: { y: 0.6, opacity: 0, blur: 12 } } } } satisfies OpInput;
export const EXAMPLE_BUILD_POP_BY_WORD = { op: "update_clip", clipId: "x1", patch: { animationIn: { preset: "pop", frames: 24, by: "word", stagger: 1 } } } satisfies OpInput;
export const EXAMPLE_BUILD_OUT_BY_LINE = { op: "update_clip", clipId: "x1", patch: { animationOut: { preset: "slide_up", frames: 18, by: "line", order: "backward" } } } satisfies OpInput;
export const EXAMPLE_BUILD_WHOLE_CUSTOM = { op: "update_clip", clipId: "x1", patch: { animationIn: { preset: "custom", frames: 20, ease: "ease_out", from: { scale: 1.3, opacity: 0, blur: 16 } } } } satisfies OpInput;
export const EXAMPLE_SHINE = { op: "update_clip", clipId: "x1", patch: { shine: { at: 20, frames: 24 } } } satisfies OpInput;
export const EXAMPLE_SHINE_REPEATING = { op: "update_clip", clipId: "x1", patch: { shine: { at: 0, frames: 20, every: 90, angle: 30, width: 0.3, color: "#ffe9a8", strength: 0.6 } } } satisfies OpInput;
export const EXAMPLE_SPACING_KEYS = { op: "update_clip", clipId: "x1", patch: { style: { wrap: false }, keyframes: { letterSpacing: [{ at: 0, value: 0.05, ease: "ease_out" }, { at: 60, value: 0.35 }] } } } satisfies OpInput;
export const EXAMPLE_BUILD_OFF = { op: "update_clip", clipId: "x1", patch: { animationOut: null, shine: null, keyframes: { letterSpacing: [] } } } satisfies OpInput;
export const EXAMPLE_TITLE_ANIMATED = {
  op: "add_clip",
  trackId: "t1",
  clip: {
    type: "text", start: 120, duration: 90, text: "COMING SOON",
    transform: { ...TEXT_MIDDLE },
    style: { fontFamily: "Geist", fontSize: 120, fontWeight: 700, color: "#ffffff", align: "center", letterSpacing: 0.2, wrap: false },
    animationIn: { preset: "custom", frames: 30, by: "letter", order: "random", from: { y: 0.5, opacity: 0, blur: 10 } },
    animationOut: { preset: "fade", frames: 15, by: "word", order: "backward" },
    shine: { at: 36, frames: 24 },
    keyframes: { letterSpacing: [{ at: 0, value: 0.2 }, { at: 90, value: 0.3 }] },
  },
} satisfies OpInput;
export const ANIMATED_TITLE_EXAMPLES: OpInput[] = [
  EXAMPLE_BUILD_FADE_BY_LETTER,
  EXAMPLE_BUILD_RISE_FROM_MIDDLE,
  EXAMPLE_BUILD_POP_BY_WORD,
  EXAMPLE_BUILD_OUT_BY_LINE,
  EXAMPLE_BUILD_WHOLE_CUSTOM,
  EXAMPLE_SHINE,
  EXAMPLE_SHINE_REPEATING,
  EXAMPLE_SPACING_KEYS,
  EXAMPLE_BUILD_OFF,
  EXAMPLE_TITLE_ANIMATED,
];

// Glow and the two blurs: tests/timeline/glow.test.ts, "every written example is taken as it stands", on a project
// with videos c1 and c2, a nest n1 and an adjustment layer adj.
export const GLOW_EXAMPLES = {
  // A bloom: only the highlights glow, and widely.
  bloom: [{ op: "update_clip", clipId: "c1", patch: { adjust: { glow: 0.6, glowSpread: 0.6, glowThreshold: 0.7 } } }],
  // A soft haze over the whole picture: every part glows a little, close in.
  haze: [{ op: "update_clip", clipId: "c1", patch: { adjust: { glow: 0.2, glowSpread: 0.2, glowThreshold: 0 } } }],
  // A bloom over everything under an adjustment layer.
  bloomOverAll: [{ op: "update_clip", clipId: "adj", patch: { adjust: { glow: 0.5, glowSpread: 0.8, glowThreshold: 0.65 } } }],
  // A title group that glows: the nest it was made into takes the glow.
  glowingNest: [{ op: "update_clip", clipId: "n1", patch: { adjust: { glow: 0.8, glowSpread: 0.4 } } }],
  // A sideways streak, 80 pixels long.
  streak: [{ op: "update_clip", clipId: "c1", patch: { adjust: { dirBlur: 80, dirBlurAngle: 0 } } }],
  // A zoom blur that hits hard on the clip's first frame and is gone ten frames in.
  punchIn: [{ op: "update_clip", clipId: "c2", patch: { keyframes: { zoomBlur: [{ at: 0, value: 0.6, ease: "ease_out" }, { at: 10, value: 0 }] } } }],
  // A glow that swells and settles over a second.
  swell: [{ op: "update_clip", clipId: "c1", patch: { adjust: { glowSpread: 0.5, glowThreshold: 0.6 }, keyframes: { glow: [{ at: 0, value: 0 }, { at: 15, value: 0.9, ease: "ease_in_out" }, { at: 30, value: 0.3 }] } } }],
  // All of it off again, the numbers that shape an effect too.
  off: [{ op: "update_clip", clipId: "c1", patch: { adjust: { glow: 0, glowSpread: 0, glowThreshold: 0, dirBlur: 0, dirBlurAngle: 0, zoomBlur: 0 } } }],
} satisfies Record<string, OpInput[]>;

// A grade's eight colours: tests/timeline/color-bands.test.ts, "every written example is taken as it stands", on the
// same project as the glow's, with an image i1 too.
export const COLOR_EXAMPLES = {
  // A sky made deeper: the blues a little darker and richer, and turned a touch towards aqua.
  deeperSky: [{ op: "update_clip", clipId: "c1", patch: { grade: { colors: { blue: { hue: -8, saturation: 0.25, lightness: -0.2 }, aqua: { saturation: 0.15, lightness: -0.1 } } } } }],
  // Skin kept warm while the greens round it are quietened.
  quietGreens: [{ op: "update_clip", clipId: "c1", patch: { grade: { colors: { orange: { saturation: 0.1 }, green: { hue: -10, saturation: -0.4 }, yellow: { saturation: -0.2 } } } } }],
  // Only the reds keep their colour: every other colour is taken down to grey.
  onlyRed: [{ op: "update_clip", clipId: "c2", patch: { grade: { colors: { orange: { saturation: -1 }, yellow: { saturation: -1 }, green: { saturation: -1 }, aqua: { saturation: -1 }, blue: { saturation: -1 }, purple: { saturation: -1 }, magenta: { saturation: -1 } } } } }],
  // The same change for every picture under an adjustment layer.
  overEverything: [{ op: "update_clip", clipId: "adj", patch: { grade: { colors: { blue: { hue: -15, saturation: 0.2 }, orange: { saturation: 0.2 }, green: { saturation: -0.3 } } } } }],
  // The colours are one value: this takes c1's quietened greens off and leaves only a warmer yellow.
  replaced: [{ op: "update_clip", clipId: "c1", patch: { grade: { colors: { yellow: { hue: -12 } } } } }],
  // With a curve beside it, in one change: a wheel, a curve and the colours are each a part of the grade.
  withCurve: [{ op: "update_clip", clipId: "n1", patch: { grade: { curve: [{ x: 0, y: 0.04 }, { x: 0.5, y: 0.52 }, { x: 1, y: 0.97 }], colors: { red: { saturation: 0.15, lightness: -0.1 } } } } }],
  // Off again.
  off: [{ op: "update_clip", clipId: "c2", patch: { grade: { colors: {} } } }],
} satisfies Record<string, OpInput[]>;

// Masks that move: tests/editor/mask-follow.test.ts, "a moving mask, as ops anyone could write". c1 is a video with
// a mask on; o1 an overlay track over it.
export const EXAMPLE_MASK_SLIDE = { op: "update_clip", clipId: "c1", patch: { keyframes: { maskX: [{ at: 0, value: 0.2, ease: "ease_in_out" }, { at: 60, value: 0.8 }] } } } satisfies OpInput;
export const EXAMPLE_MASK_GROW = { op: "update_clip", clipId: "c1", patch: { keyframes: { maskWidth: [{ at: 0, value: 0.2 }, { at: 60, value: 0.6 }], maskHeight: [{ at: 0, value: 0.3 }, { at: 60, value: 0.9 }] } } } satisfies OpInput;
// A blurred patch that moves with a face, as an adjustment layer.
export const EXAMPLE_BLUR_A_FACE = {
  op: "add_clip",
  trackId: "o1",
  clip: {
    id: "blur1", type: "adjustment", start: 0, duration: 180, transform: { ...MIDDLE }, adjust: { blur: 24 },
    mask: { shape: "ellipse", x: 0.43, y: 0.27, width: 0.12, height: 0.26, feather: 0.3 },
    keyframes: { maskX: [{ at: 0, value: 0.41 }, { at: 45, value: 0.43 }, { at: 89, value: 0.46 }], maskY: [{ at: 0, value: 0.28 }, { at: 89, value: 0.26 }] },
  },
} satisfies OpInput;
// What Follow in the Mask section wrote over real footage (a blurred face; the first and last of its 41 keyframes).
export const EXAMPLE_MASK_FOLLOWED = { op: "update_clip", clipId: "blur1", patch: { keyframes: { maskX: [{ at: 0, value: 0.4421 }, { at: 179, value: 0.4383 }], maskY: [{ at: 0, value: 0.2767 }, { at: 179, value: 0.2433 }] } } } satisfies OpInput;
export const EXAMPLE_MASK_STILL = { op: "update_clip", clipId: "c1", patch: { keyframes: { maskX: [], maskY: [], maskWidth: [], maskHeight: [] } } } satisfies OpInput;
export const EXAMPLE_MASK_OFF = { op: "update_clip", clipId: "c1", patch: { mask: null, keyframes: { maskX: [], maskY: [] } } } satisfies OpInput;

// Lights: tests/timeline/light.test.ts, "the examples in the lane's notes", in order, on a project whose first track
// is a video track.
export const EXAMPLE_LIGHTS_TRACK = { op: "add_track", track: { id: "lights", kind: "overlay", name: "Lights" }, index: 1 } satisfies OpInput;
export const EXAMPLE_FLARE = {
  op: "add_clip",
  trackId: "lights",
  clip: { id: "flare1", type: "light", light: "flare", seed: 7, color: "#ffe2b8", color2: "#7fb4ff", start: 0, duration: 90, blend: "screen", transform: { x: 0.28, y: 0.3, scale: 1, rotation: 0, opacity: 1, fit: "cover" } },
} satisfies OpInput;
// A flare that crosses the frame and fades in and out.
export const EXAMPLE_FLARE_CROSSING = {
  op: "update_clip",
  clipId: "flare1",
  patch: { keyframes: { x: [{ at: 0, value: 0.2, ease: "ease_in_out" }, { at: 90, value: 0.8 }] }, transitionIn: { kind: "fade", frames: 12 }, transitionOut: { kind: "fade", frames: 12 } },
} satisfies OpInput;
// A light leak from the right edge, larger and quicker than usual, at 80%.
export const EXAMPLE_LEAK = {
  op: "add_clip",
  trackId: "lights",
  clip: { id: "leak1", type: "light", light: "leak", seed: 21, color: "#ff7a2f", color2: "#ffc46b", angle: 180, size: 1.2, speed: 1.5, start: 90, duration: 60, blend: "screen", transform: { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 0.8, fit: "cover" } },
} satisfies OpInput;
// Heavy snow blown a little to the left.
export const EXAMPLE_SNOW = {
  op: "add_clip",
  trackId: "lights",
  clip: { id: "snow1", type: "light", light: "snow", seed: 3, color: "#ffffff", density: 0.8, angle: 15, start: 150, duration: 150, blend: "screen", transform: { ...MIDDLE } },
} satisfies OpInput;
// Fewer, larger, slower flakes, only if the density is still what was read.
export const EXAMPLE_SNOW_LIGHTER = { op: "update_clip", clipId: "snow1", patch: { density: 0.3, size: 1.5, speed: 0.6 }, expect: { density: 0.8 } } satisfies OpInput;
export const EXAMPLE_SNOW_SPLIT = { op: "split_clip", clipId: "snow1", at: 210, newClipId: "snow2" } satisfies OpInput;
// The right piece becomes embers that add to the picture: the kind alone changes nothing else, so its colours go with it.
export const EXAMPLE_SNOW_TO_EMBERS = { op: "update_clip", clipId: "snow2", patch: { light: "embers", color: "#ff7a2a", color2: "#ffb347", blend: "add" } } satisfies OpInput;
export const LIGHT_EXAMPLES: OpInput[] = [EXAMPLE_LIGHTS_TRACK, EXAMPLE_FLARE, EXAMPLE_FLARE_CROSSING, EXAMPLE_LEAK, EXAMPLE_SNOW, EXAMPLE_SNOW_LIGHTER, EXAMPLE_SNOW_SPLIT, EXAMPLE_SNOW_TO_EMBERS];

// A push in shaped by hand: it runs past its size and settles back, as a curve's y above 1 does. The
// transitions-and-motion topic prints it; tests/skills/library.test.ts applies it to a video and a text.
export const EXAMPLE_CURVED_KEYFRAMES: Keyframes = { scale: [{ at: 0, value: 1, curve: [0.3, 0, 0.2, 1.4] }, { at: 20, value: 1.2 }] };

// Transitions' eases, curves and new kinds: tests/timeline/transition-parts.test.ts, "every example in the notes is
// taken as written", on a project with a video c1.
export const EXAMPLE_CUSTOM_IN = { op: "update_clip", clipId: "c1", patch: { transitionIn: { kind: "custom", frames: 12, from: { x: 0.25, scale: 1.4, rotation: -8, opacity: 0, blur: 30 } } } } satisfies OpInput;
export const EXAMPLE_CUSTOM_OUT = { op: "update_clip", clipId: "c1", patch: { transitionOut: { kind: "custom", frames: 10, from: { y: -0.3, opacity: 0 }, curve: [0.6, 0, 0.9, 0.4] } } } satisfies OpInput;
export const EXAMPLE_EASED_SLIDE = { op: "update_clip", clipId: "c1", patch: { transitionIn: { kind: "slide", frames: 14, direction: "up", ease: "ease_in_out" } } } satisfies OpInput;
export const EXAMPLE_SPIN = { op: "update_clip", clipId: "c1", patch: { transitionIn: { kind: "spin", frames: 12 }, transitionOut: { kind: "spin", frames: 12, direction: "left" } } } satisfies OpInput;
export const EXAMPLE_BLUR = { op: "update_clip", clipId: "c1", patch: { transitionIn: { kind: "blur", frames: 18 } } } satisfies OpInput;
export const EXAMPLE_FLASH = { op: "update_clip", clipId: "c1", patch: { transitionIn: { kind: "flash", frames: 6 } } } satisfies OpInput;

// Motion blur: tests/timeline/motion-blur.test.ts, "the examples in the notes are taken as written"; x1 is a text.
export const EXAMPLE_MOTION_BLUR = { op: "update_clip", clipId: "x1", patch: { motionBlur: 0.5, keyframes: { x: [{ at: 0, value: -0.3, ease: "ease_out" }, { at: 12, value: 0.5 }] } } } satisfies OpInput;
export const EXAMPLE_MOTION_BLUR_OFF = { op: "update_clip", clipId: "x1", patch: { motionBlur: 0 } } satisfies OpInput;

// Wipes, an iris and a push: tests/timeline/wipe-parts.test.ts, "every example in the notes is taken as written". c1
// runs 0 to 60 and c2 60 to 120 on one track, so each way in on c2 is at a cut and blends from c1.
export const EXAMPLE_WIPE = { op: "update_clip", clipId: "c2", patch: { transitionIn: { kind: "wipe", frames: 15, direction: "right" } } } satisfies OpInput;
export const EXAMPLE_WIPE_OUT = { op: "update_clip", clipId: "c2", patch: { transitionOut: { kind: "wipe", frames: 12, direction: "up", softness: 0.4, ease: "ease_in" } } } satisfies OpInput;
export const EXAMPLE_IRIS = { op: "update_clip", clipId: "c2", patch: { transitionIn: { kind: "iris", frames: 18, softness: 0 } } } satisfies OpInput;
export const EXAMPLE_IRIS_OUT = { op: "update_clip", clipId: "c2", patch: { transitionOut: { kind: "iris", frames: 24 } } } satisfies OpInput;
export const EXAMPLE_PUSH = { op: "update_clip", clipId: "c2", patch: { transitionIn: { kind: "push", frames: 12, direction: "left" } } } satisfies OpInput;
export const EXAMPLE_BLUR_CUT = { op: "update_clip", clipId: "c2", patch: { transitionIn: { kind: "blur", frames: 14, curve: [0.4, 0, 0.2, 1] } } } satisfies OpInput;

// Tilt in depth: tests/timeline/tilt.test.ts, "the examples in the notes are taken as written". c1 is a video, x1 a
// text and n1 a nest.
// A title laid back like a floor.
export const EXAMPLE_TILT_FLOOR = { op: "update_clip", clipId: "x1", patch: { tilt: { x: 65, y: 0 } } } satisfies OpInput;
// A picture standing on a wall to the right, seen with a strong wide lens.
export const EXAMPLE_TILT_WALL = { op: "update_clip", clipId: "c1", patch: { tilt: { x: 0, y: 40, perspective: 0.6 } } } satisfies OpInput;
// A title that swings in like a door over its first 15 frames, then rests flat.
export const EXAMPLE_TILT_SWING = { op: "update_clip", clipId: "x1", patch: { keyframes: { tiltY: [{ at: 0, value: -80, ease: "ease_out" }, { at: 15, value: 0 }] } } } satisfies OpInput;
// A nest of clips that tips back while it plays, kept nearly flat by a far eye.
export const EXAMPLE_TILT_LEAN = { op: "update_clip", clipId: "n1", patch: { tilt: { x: 0, y: 0, perspective: 3 }, keyframes: { tiltX: [{ at: 0, value: 0, ease: "ease_in_out" }, { at: 30, value: 30 }] } } } satisfies OpInput;
// Back to flat.
export const EXAMPLE_TILT_OFF = { op: "update_clip", clipId: "c1", patch: { tilt: null } } satisfies OpInput;

// A camera: tests/timeline/camera.test.ts, "the examples in the lane's notes", in order, on the sample project
// (v1 [c1, c2], t1 [x1, x2], cap, a1).
// A camera track in front of the video and the text, so it moves both.
export const EXAMPLE_CAMERA_TRACK = { op: "add_track", track: { id: "cam", kind: "overlay", name: "Camera" }, index: 2 } satisfies OpInput;
// A slow push in that drifts right over two seconds.
export const EXAMPLE_CAMERA_PUSH = {
  op: "add_clip",
  trackId: "cam",
  clip: {
    id: "push",
    type: "camera",
    start: 0,
    duration: 60,
    transform: { ...MIDDLE },
    keyframes: { scale: [{ at: 0, value: 1, ease: "ease_in_out" }, { at: 60, value: 1.3 }], x: [{ at: 0, value: 0.5 }, { at: 60, value: 0.56 }] },
  },
} satisfies OpInput;
// The title stays where it is while the shot moves.
export const EXAMPLE_DEPTH_PINNED = { op: "update_clip", clipId: "x1", patch: { depth: 0 } } satisfies OpInput;
// The footage moves half as far, like a far background.
export const EXAMPLE_DEPTH_FAR = { op: "update_clip", clipId: "c1", patch: { depth: 0.5 } } satisfies OpInput;
// A little hand-held feel.
export const EXAMPLE_CAMERA_SHAKE = { op: "update_clip", clipId: "push", patch: { shake: { amount: 0.3, speed: 0.8 } } } satisfies OpInput;
// A slow Dutch roll as it pushes in.
export const EXAMPLE_CAMERA_ROLL = { op: "update_clip", clipId: "push", patch: { keyframes: { rotation: [{ at: 0, value: 0, ease: "ease_out" }, { at: 60, value: -4 }] } } } satisfies OpInput;
// The shake off again, only if it is still what was read.
export const EXAMPLE_CAMERA_STEADY = { op: "update_clip", clipId: "push", patch: { shake: null }, expect: { shake: { amount: 0.3, speed: 0.8 } } } satisfies OpInput;
// A split: both pieces keep the whole move.
export const EXAMPLE_CAMERA_SPLIT = { op: "split_clip", clipId: "push", at: 30, newClipId: "push2" } satisfies OpInput;
export const CAMERA_EXAMPLES: OpInput[] = [
  EXAMPLE_CAMERA_TRACK,
  EXAMPLE_CAMERA_PUSH,
  EXAMPLE_DEPTH_PINNED,
  EXAMPLE_DEPTH_FAR,
  EXAMPLE_CAMERA_SHAKE,
  EXAMPLE_CAMERA_ROLL,
  EXAMPLE_CAMERA_STEADY,
  EXAMPLE_CAMERA_SPLIT,
];

// Smooth slow motion: tests/timeline/frame-blend.test.ts. The sample project's v1 holds c1 on frames 0 to 30 and c2
// on 30 to 60, both of asset "a" from its first frame.
export const EXAMPLE_SMOOTH_ON = { op: "update_clip", clipId: "c1", patch: { frameBlend: true } } satisfies OpInput;
export const EXAMPLE_SMOOTH_OFF = { op: "update_clip", clipId: "c1", patch: { frameBlend: false } } satisfies OpInput;
// A speed never changes a clip's length: at a quarter of the speed c1 still lasts 30 frames and shows 7.5 of its file's.
export const EXAMPLE_SLOW_AND_SMOOTH = { op: "update_clip", clipId: "c1", patch: { speed: 0.25, frameBlend: true } } satisfies OpInput;
// The same footage at half speed: the speed first, then the clip made twice as long.
export const EXAMPLE_SLOW_TO_HALF_KEEPING_ITS_FOOTAGE: OpInput[] = [
  { op: "update_clip", clipId: "c2", patch: { speed: 0.5, frameBlend: true } },
  { op: "trim_clip", clipId: "c2", edge: "end", to: 90 },
];
export const EXAMPLE_SMOOTH_IF_STILL_OFF = { op: "update_clip", clipId: "c1", patch: { frameBlend: true }, expect: { frameBlend: false, speed: 0.5 } } satisfies OpInput;
export const EXAMPLE_ADD_SLOWED_AND_SMOOTHED = {
  op: "add_clip",
  trackId: "v1",
  clip: { id: "s1", type: "video", assetId: "a", start: 60, duration: 60, in: 0, speed: 0.5, volume: 1, frameBlend: true, transform: { ...MIDDLE } },
} satisfies OpInput;

// Speed that changes along a clip: tests/timeline/speed-ops.test.ts, on the same sample project.
// A speed curve never changes a clip's length: c1 still lasts 30 frames, and plays 60 frames of its file (a mean of
// twice the speed) where it played 30.
export const EXAMPLE_RAMP_UP = { op: "update_clip", clipId: "c1", patch: { keyframes: { speed: [{ at: 0, value: 1 }, { at: 30, value: 3 }] } } } satisfies OpInput;
// The same footage as before, on a ramp: c2 played 30 frames of its file. From as recorded down to half speed, eased,
// is a mean of 0.75, so the clip is made 40 frames long (to 70) to play the same 30.
export const EXAMPLE_RAMP_DOWN_KEEPING_ITS_FOOTAGE: OpInput[] = [
  { op: "update_clip", clipId: "c2", patch: { keyframes: { speed: [{ at: 0, value: 1, ease: "ease_in_out" }, { at: 40, value: 0.5 }] } } },
  { op: "trim_clip", clipId: "c2", edge: "end", to: 70 },
];
// A slow-motion moment in the middle with a hand-shaped way out of it, smoothed: slow from frame 10 to 20.
export const EXAMPLE_SLOW_MOMENT = {
  op: "update_clip",
  clipId: "c1",
  patch: { frameBlend: true, keyframes: { speed: [{ at: 0, value: 1 }, { at: 6, value: 1, ease: "ease_in_out" }, { at: 10, value: 0.25 }, { at: 20, value: 0.25, curve: [0.4, 0, 0.2, 1] }, { at: 26, value: 1 }] } },
} satisfies OpInput;
// Only if the clip still has no ramp and still plays as recorded.
export const EXAMPLE_RAMP_IF_STILL_PLAIN = { op: "update_clip", clipId: "c1", patch: { keyframes: { speed: [{ at: 0, value: 1 }, { at: 30, value: 2 }] } }, expect: { keyframes: { speed: [] }, speed: 1 } } satisfies OpInput;
// The ramp off again: the clip plays at its own speed.
export const EXAMPLE_RAMP_OFF = { op: "update_clip", clipId: "c1", patch: { keyframes: { speed: [] } } } satisfies OpInput;
// A new clip with its ramp on it: 60 frames from frame 0 of the file, a mean of twice the speed, 120 frames of footage.
export const EXAMPLE_ADD_RAMPED = {
  op: "add_clip",
  trackId: "v1",
  clip: { id: "r1", type: "video", assetId: "a", start: 60, duration: 60, in: 0, speed: 1, volume: 1, keyframes: { speed: [{ at: 0, value: 1 }, { at: 60, value: 3 }] }, transform: { ...MIDDLE } },
} satisfies OpInput;

// Backward and held: tests/mcp/guide.test.ts, "the Speed section", on the same sample project. A video played
// backward shows its footage from `in` down, so `in` is the latest frame it uses: c2 here plays its first 30 frames
// in reverse. A speed of 0 holds one frame, the frame at `in`.
export const EXAMPLE_BACKWARD = { op: "update_clip", clipId: "c2", patch: { speed: -1, in: 29 } } satisfies OpInput;
export const EXAMPLE_FREEZE = { op: "update_clip", clipId: "c1", patch: { speed: 0, in: 12 } } satisfies OpInput;

// Built-in sounds: tests/mcp/built-in-sounds.test.ts, "a plain add_clip takes one", sent through the connector at 30
// frames a second. A sound starts floor(anchor × fps) frames before the cut it is for.
// - hit: an impact (anchor 0.016 s, under a frame) starts on its cut, frame 120.
// - pass: a whoosh (anchor 0.26 s, 7 frames) for a cut at frame 90 starts at 83.
// - build: a long riser (anchor 3.94 s, 118 frames) for a cut at frame 300 starts at 182 and is let go by 302.
// - short-build: the same riser's last two seconds for a cut at frame 480: its first 60 frames are left off (in 60),
//   so it starts at 480 - (118 - 60) = 422.
// - bed: a drone has no hit and starts on its cut; it is turned down and faded out like any music.
export const EXAMPLE_IMPACT = { op: "add_clip", trackId: "a1", clip: { id: "hit", type: "audio", assetId: "sfx:impact-deep", start: 120, duration: 84, in: 0, speed: 1, volume: 1, transform: { ...MIDDLE } } } satisfies OpInput;
export const EXAMPLE_SOUND_TRACK = { op: "add_track", track: { id: "a2", kind: "audio", name: "Audio 2" } } satisfies OpInput;
export const EXAMPLE_WHOOSH = { op: "add_clip", trackId: "a2", clip: { id: "pass", type: "audio", assetId: "sfx:whoosh-short", start: 83, duration: 15, in: 0, speed: 1, volume: 0.8, transform: { ...MIDDLE } } } satisfies OpInput;
export const EXAMPLE_RISER = { op: "add_clip", trackId: "a2", clip: { id: "build", type: "audio", assetId: "sfx:riser-long", start: 182, duration: 120, in: 0, speed: 1, volume: 0.7, transform: { ...MIDDLE } } } satisfies OpInput;
export const EXAMPLE_SHORT_RISER = { op: "add_clip", trackId: "a2", clip: { id: "short-build", type: "audio", assetId: "sfx:riser-long", start: 422, duration: 60, in: 60, speed: 1, volume: 0.7, transform: { ...MIDDLE } } } satisfies OpInput;
export const EXAMPLE_DRONE = { op: "add_clip", trackId: "a1", clip: { id: "bed", type: "audio", assetId: "sfx:drone-dark", start: 300, duration: 240, in: 0, speed: 1, volume: 0.5, fadeOut: 30, transform: { ...MIDDLE } } } satisfies OpInput;
export const EXAMPLE_HIT_TONE = { op: "update_clip", clipId: "hit", patch: { volume: 0.9, pan: -0.2, sound: { bass: 3 } } } satisfies OpInput;
export const SOUND_KIT_EXAMPLES: OpInput[] = [EXAMPLE_IMPACT, EXAMPLE_SOUND_TRACK, EXAMPLE_WHOOSH, EXAMPLE_RISER, EXAMPLE_SHORT_RISER, EXAMPLE_DRONE, EXAMPLE_HIT_TONE];
// The same impact through add_media, four seconds in: tests/mcp/built-in-sounds.test.ts, "add_media takes one by its
// id".
export const EXAMPLE_ADD_IMPACT = { asset_id: "sfx:impact-deep", start_seconds: 4 } satisfies MediaItem;

// Mixing: tests/mcp/mixing.test.ts, "takes the notes' example ops as written", sent through the connector at 30
// frames a second.
// - hit: an impact on a cut at frame 90 with an echo a quarter of a second apart, which rings on two seconds past it.
// - pass: a whoosh on a second audio track in a large room, then faded out over its last 6 frames, so its reverb is
//   taken down with it and nothing rings on after it.
// - bed: a drone under the scene, made wider.
// - the whole mix turned down to 80%, then up to 120% with a guard that it was still at 80%.
export const EXAMPLE_ECHO = { op: "update_clip", clipId: "hit", patch: { sound: { echo: 0.4, echoTime: 0.25 } } } satisfies OpInput;
export const EXAMPLE_REVERB_FADED = { op: "update_clip", clipId: "pass", patch: { sound: { reverb: 0.5, reverbSize: 0.8 }, fadeOut: 6 } } satisfies OpInput;
export const EXAMPLE_MIX_DOWN = { op: "set_mix", patch: { volume: 0.8 } } satisfies OpInput;
// A track's volume, which update_track takes though the op reference's line for it names only four fields: the guide's
// Sound section prints it, and tests/mcp/guide.test.ts applies it to the sample project's audio track.
export const EXAMPLE_TRACK_VOLUME = { op: "update_track", trackId: "a1", patch: { volume: 0.5 } } satisfies OpInput;
export const EXAMPLE_MIX_UP_IF_STILL = { op: "set_mix", patch: { volume: 1.2 }, expect: { volume: 0.8 } } satisfies OpInput;
export const MIX_EXAMPLES: OpInput[] = [
  { op: "add_clip", trackId: "a1", clip: { id: "hit", type: "audio", assetId: "sfx:impact-hard", start: 90, duration: 36, in: 0, speed: 1, volume: 1, transform: { ...MIDDLE } } },
  EXAMPLE_ECHO,
  EXAMPLE_SOUND_TRACK,
  EXAMPLE_WHOOSH,
  EXAMPLE_REVERB_FADED,
  { op: "add_clip", trackId: "a1", clip: { id: "bed", type: "audio", assetId: "sfx:drone-dark", start: 150, duration: 240, in: 0, speed: 1, volume: 0.5, sound: { width: 0.6 }, transform: { ...MIDDLE } } },
  EXAMPLE_MIX_DOWN,
  EXAMPLE_MIX_UP_IF_STILL,
];

// Seeing your work: tests/mcp/guide.test.ts, "the Seeing your work section". A marker one second in at 30 frames a
// second, and the op that takes it away again (its id is the one the project's Markers line shows).
export const EXAMPLE_LOOK_MARKER = { op: "add_marker", marker: { at: 30, name: "look" } } satisfies OpInput;
export const EXAMPLE_LOOK_MARKER_GONE = { op: "remove_marker", markerId: "M" } satisfies OpInput;
