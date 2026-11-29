import { LIGHT_DEFAULTS, lightMotes, lightTime } from "@/lib/timeline/lights";
import type { LightClip, LightKind, Transform } from "@/lib/timeline/types";
import type { Ctx2D } from "./compositor";

// Lights: a lens flare, a light leak, light rays and five fields of motes, drawn with the 2D canvas from nothing but
// the clip and the frame. Nothing is kept from one frame to the next and nothing is random: every mote's place is a
// closed formula of how far the light is into its own motion (lightTime), and what differs from mote to mote comes
// from a whole-number hash of the clip's seed. So scrubbing, the preview, a saved frame and the export all draw the
// same picture. Sizes are shares of the frame's shorter side, so a light looks the same in a small project and in 4K.
//
// drawLight draws in the clip's own space: the context is already moved to the clip's x, y and turned and scaled as
// its transform says, so 0, 0 is a flare's or the rays' source, and the middle of the field for every other kind.
// The compositor paints it on a layer of its own with "lighter" set, so its parts add up as light does, and joins
// that layer to the frame once.

const TAU = Math.PI * 2;
const WHITE = "#ffffff";

type Frame = { width: number; height: number; fps: number };

// Everything a kind's drawing reads. w, h: the frame. unit: its shorter side. time: seconds into the light's motion.
// size: the light's own size, as a factor. turn: its angle, in radians clockwise. alpha: what every part is drawn at
// on top of its own: 1 on a layer, the clip's opacity when it is drawn straight onto the frame.
type Pen = {
  ctx: Ctx2D;
  w: number;
  h: number;
  unit: number;
  time: number;
  seed: number;
  size: number;
  turn: number;
  count: number;
  color: string;
  color2: string;
  alpha: number;
};

// A share from 0 up to 1 for one thing about one mote: the same for the same seed, mote and channel, on any machine.
// Whole-number steps only (the mixing a murmur hash ends with), so no two browsers can round it differently.
export function lightShare(seed: number, index: number, channel: number): number {
  let h = (seed | 0) ^ Math.imul(index + 1, 0x9e3779b1) ^ Math.imul(channel + 1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// A place along a span that goes round: past one end it comes back in at the other.
function wrap(at: number, span: number): number {
  return ((at % span) + span) % span;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const smooth = (from: number, to: number, n: number) => {
  const p = clamp01((n - from) / (to - from));
  return p * p * (3 - 2 * p);
};

// --- Sprites: one small picture per look and colour, drawn once and then stamped for every mote. ---

// soft: a dot that fades evenly to nothing (dust, snow). hot: the same with a white heart (embers, sparks). disc: a
// flat disc with a brighter rim, as an out-of-focus light is (bokeh). beam: a wedge of light from the middle of its
// left side, fading along its length and across it (rays).
type SpriteLook = "soft" | "hot" | "disc" | "beam";
type Sprite = { image: CanvasImageSource; width: number; height: number };

const SPRITE_SIZE: Record<SpriteLook, [width: number, height: number]> = { soft: [64, 64], hot: [64, 64], disc: [256, 256], beam: [256, 128] };

// What one pixel of a sprite is: how solid, and how far towards white. x and y run 0 to 1 across the sprite.
const SPRITE_PIXEL: Record<SpriteLook, (x: number, y: number) => { alpha: number; white: number }> = {
  soft: (x, y) => {
    const d = Math.min(1, Math.hypot(x - 0.5, y - 0.5) * 2);
    return { alpha: (1 - d * d) ** 3, white: 0 };
  },
  hot: (x, y) => {
    const d = Math.min(1, Math.hypot(x - 0.5, y - 0.5) * 2);
    return { alpha: (1 - d * d) ** 2.5, white: clamp01(1 - d * 1.9) ** 1.3 };
  },
  disc: (x, y) => {
    const d = Math.hypot(x - 0.5, y - 0.5) * 2;
    const rim = Math.max(0, 1 - Math.abs(d - 0.9) / 0.09);
    return { alpha: (1 - smooth(0.93, 1, d)) * (0.7 + 0.3 * rim * rim), white: 0 };
  },
  beam: (x, y) => {
    // Its half width grows with its length: a quarter of it, so the wedge just fills the sprite at its far end.
    const across = x <= 0 ? 1 : Math.abs(y - 0.5) / 0.5 / x;
    const along = (1 - x) ** 1.6;
    return { alpha: across >= 1 ? 0 : along * (1 - across * across) ** 2, white: 0 };
  },
};
// The beam sprite's half width over its length, which a beam's own half angle is scaled from.
const BEAM_SLOPE = 0.25;

// Kept between frames by look and colour. A colour dragged through a picker makes many: the oldest go first.
const sprites = new Map<string, Sprite>();
const SPRITES_KEPT = 48;

function rgbOf(color: string): [number, number, number] {
  const n = parseInt(color.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// Null where there is no OffscreenCanvas to draw one on: a mote is then drawn as a plain shape.
function spriteOf(look: SpriteLook, color: string): Sprite | null {
  const key = `${look}${color}`;
  const kept = sprites.get(key);
  if (kept) return kept;
  if (typeof OffscreenCanvas === "undefined") return null;
  const [width, height] = SPRITE_SIZE[look];
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const pixels = ctx.createImageData(width, height);
  const [r, g, b] = rgbOf(color);
  const pixel = SPRITE_PIXEL[look];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const { alpha, white } = pixel((x + 0.5) / width, (y + 0.5) / height);
      const at = (y * width + x) * 4;
      pixels.data[at] = Math.round(r + (255 - r) * white);
      pixels.data[at + 1] = Math.round(g + (255 - g) * white);
      pixels.data[at + 2] = Math.round(b + (255 - b) * white);
      pixels.data[at + 3] = Math.round(clamp01(alpha) * 255);
    }
  }
  ctx.putImageData(pixels, 0, 0);
  const sprite = { image: canvas as CanvasImageSource, width, height };
  if (sprites.size >= SPRITES_KEPT) sprites.delete(sprites.keys().next().value!);
  sprites.set(key, sprite);
  return sprite;
}

// One round mote, r across from its middle to where it has faded out. Without a sprite it is a plain dot, half as
// wide, so it weighs about the same.
function mote(pen: Pen, look: SpriteLook, color: string, x: number, y: number, r: number, alpha: number): void {
  if (alpha <= 0 || r <= 0) return;
  const { ctx } = pen;
  const sprite = spriteOf(look, color);
  ctx.globalAlpha = pen.alpha * Math.min(1, alpha);
  if (sprite) {
    ctx.drawImage(sprite.image, x - r, y - r, r * 2, r * 2);
    return;
  }
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r * (look === "disc" ? 0.9 : 0.5), 0, TAU);
  ctx.fill();
}

// A colour with an opacity, as a canvas gradient's stop takes one.
function tint(color: string, alpha: number): string {
  const [r, g, b] = rgbOf(color);
  return `rgba(${r}, ${g}, ${b}, ${Number(clamp01(alpha).toFixed(4))})`;
}

// A round glow at x, y that fades through its stops (each a share of r and an opacity) to nothing at r.
function glow(pen: Pen, x: number, y: number, r: number, stops: readonly (readonly [at: number, color: string, alpha: number])[], alpha = 1): void {
  if (r <= 0 || alpha <= 0) return;
  const { ctx } = pen;
  const fill = ctx.createRadialGradient(x, y, 0, x, y, r);
  for (const [at, color, a] of stops) fill.addColorStop(at, tint(color, a));
  ctx.globalAlpha = pen.alpha * Math.min(1, alpha);
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

// The same glow squeezed into an ellipse: `long` from its middle to its end along the way it is turned, `thin`
// across. A flare's streak, and a leak's patch.
function streak(pen: Pen, x: number, y: number, turn: number, long: number, thin: number, stops: readonly (readonly [at: number, color: string, alpha: number])[], alpha = 1): void {
  if (long <= 0 || thin <= 0 || alpha <= 0) return;
  const { ctx } = pen;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(turn);
  ctx.scale(1, thin / long);
  glow(pen, 0, 0, long, stops, alpha);
  ctx.restore();
}

// --- The fields of motes. Each mote keeps to a box a little larger than the frame and comes back in at the far side
// when it leaves, so the field never runs out. The box's margin is at least as wide as the largest mote reaches, so
// one goes round only where none of it shows. ---

type Field = { spanX: number; spanY: number };

function fieldOf(pen: Pen, margin: number): Field {
  return { spanX: pen.w + margin * 2, spanY: pen.h + margin * 2 };
}

// Where a mote is: from its own start, along its own heading for the time gone, moved by `off` (its sway or its
// wander), kept inside the field. The sway is worked in before the field is gone round, so a mote only ever goes
// round at the field's edge, where the margin keeps it wholly off the frame: none pops in or out where it is seen.
function driftTo(field: Field, startX: number, startY: number, heading: number, far: number, off = { x: 0, y: 0 }): { x: number; y: number } {
  return {
    x: wrap(startX * field.spanX + Math.cos(heading) * far + off.x, field.spanX) - field.spanX / 2,
    y: wrap(startY * field.spanY + Math.sin(heading) * far + off.y, field.spanY) - field.spanY / 2,
  };
}

// Small soft motes drifting slowly at several depths: the near ones larger, quicker and brighter, and a few so near
// they are out of focus. Each wanders a little off its line and catches the light now and then.
function drawDust(pen: Pen): void {
  const { unit, time, seed } = pen;
  const field = fieldOf(pen, unit * 0.04 * pen.size);
  for (let i = 0; i < pen.count; i++) {
    const s = (channel: number) => lightShare(seed, i, channel);
    const depth = s(0) ** 1.5;
    const near = s(11) < 0.15;
    const r = unit * (0.003 + 0.01 * depth) * pen.size * (near ? 2.4 : 1);
    const heading = pen.turn + (s(1) - 0.5) * 2.2;
    const wander = { x: unit * 0.012 * Math.sin(time * (0.3 + 0.5 * s(4)) + TAU * s(5)), y: unit * 0.012 * Math.sin(time * (0.25 + 0.45 * s(6)) + TAU * s(7)) };
    const at = driftTo(field, s(2), s(3), heading, unit * (0.012 + 0.05 * depth) * time, wander);
    const twinkle = 0.5 + 0.5 * Math.sin(time * (0.6 + 1.6 * s(8)) + TAU * s(9));
    mote(pen, "soft", s(10) < 0.33 ? pen.color2 : pen.color, at.x, at.y, r, (0.16 + 0.5 * depth) * (0.35 + 0.65 * twinkle) * (near ? 0.4 : 1));
  }
}

// Falling flakes at several depths, each swaying from side to side as it falls. The nearest are large, soft and
// faint, as flakes close to a lens are.
function drawSnow(pen: Pen): void {
  const { unit, time, seed } = pen;
  const field = fieldOf(pen, unit * 0.035 * pen.size);
  const heading = Math.PI / 2 + pen.turn;
  for (let i = 0; i < pen.count; i++) {
    const s = (channel: number) => lightShare(seed, i, channel);
    const depth = s(0);
    const close = depth ** 8;
    const r = unit * (0.0022 + 0.0065 * depth + 0.024 * close) * pen.size;
    const sway = unit * (0.006 + 0.022 * depth) * Math.sin(time * (0.6 + 0.8 * s(3)) + TAU * s(4));
    // The sway is across the way it falls.
    const at = driftTo(field, s(1), s(2), heading, pen.h * (0.1 + 0.3 * depth + 0.25 * close) * time, { x: -Math.sin(heading) * sway, y: Math.cos(heading) * sway });
    mote(pen, "soft", s(5) < 0.25 ? pen.color2 : pen.color, at.x, at.y, r, 0.3 + 0.6 * depth - 0.62 * close);
  }
}

// Slow rising glows that sway and flicker. They come up over the edge they rise from at their brightest and burn
// down as they climb, so most are spent before they are across the frame; each then starts again.
function drawEmbers(pen: Pen): void {
  const { unit, time, seed } = pen;
  const heading = -Math.PI / 2 + pen.turn;
  const ax = Math.cos(heading);
  const ay = Math.sin(heading);
  // The stream they rise in: as long as the frame is along their way and as wide as it is across it.
  const margin = unit * 0.05 * pen.size;
  const long = Math.abs(ax) * pen.w + Math.abs(ay) * pen.h + margin * 2;
  const wide = Math.abs(ay) * pen.w + Math.abs(ax) * pen.h + margin * 2;
  for (let i = 0; i < pen.count; i++) {
    const s = (channel: number) => lightShare(seed, i, channel);
    const depth = s(0);
    const gone = wrap(s(1) * long + long * (0.07 + 0.13 * depth) * time, long);
    const sway = unit * (0.012 + 0.03 * s(3)) * Math.sin(time * (0.5 + 0.9 * s(4)) + TAU * s(5)) + unit * 0.006 * Math.sin(time * (1.7 + s(6)) + TAU * s(7));
    const across = (s(2) - 0.5) * wide + sway;
    const x = ax * (gone - long / 2) - ay * across;
    const y = ay * (gone - long / 2) + ax * across;
    // How much of its climb is behind it. Each burns out at its own height.
    const spent = clamp01(gone / (long * (0.45 + 0.55 * s(8))));
    const life = Math.min(1, spent / 0.04) * (1 - spent) ** 0.9;
    const flicker = 0.72 + 0.28 * Math.sin(time * (7 + 9 * s(10)) + TAU * s(11)) * Math.sin(time * (2.3 + 3 * s(12)) + TAU * s(13));
    const r = unit * (0.0045 + 0.008 * depth) * pen.size * (1 - 0.4 * spent);
    const color = s(14) < 0.4 ? pen.color2 : pen.color;
    const alpha = life * flicker * (0.55 + 0.45 * depth);
    // Its glow, its body, then its hot heart, which shows only while it burns brightly.
    mote(pen, "soft", color, x, y, r * 3.2, alpha * 0.3);
    mote(pen, "soft", color, x, y, r * 1.25, alpha);
    mote(pen, "hot", color, x, y, r * 0.6, alpha * alpha * 0.7);
  }
}

// Large soft discs that drift and breathe, as lights far out of focus do.
function drawBokeh(pen: Pen): void {
  const { unit, time, seed } = pen;
  const field = fieldOf(pen, unit * 0.135 * pen.size);
  for (let i = 0; i < pen.count; i++) {
    const s = (channel: number) => lightShare(seed, i, channel);
    const depth = s(0);
    const breath = 1 + 0.1 * Math.sin(time * (0.35 + 0.5 * s(1)) + TAU * s(2));
    const r = unit * (0.03 + 0.09 * depth * depth) * pen.size * breath;
    const heading = pen.turn + (s(3) - 0.5) * 2.4;
    const at = driftTo(field, s(4), s(5), heading, unit * (0.006 + 0.02 * depth) * time);
    const glimmer = 0.65 + 0.35 * Math.sin(time * (0.25 + 0.4 * s(6)) + TAU * s(7));
    mote(pen, "disc", s(8) < 0.5 ? pen.color2 : pen.color, at.x, at.y, r, (0.25 + 0.45 * s(9)) * glimmer);
  }
}

// Sparks: how long one is drawn smeared along its flight, in seconds of its own motion, and how hard it is pulled back
// down, in frame heights a second each second.
const SPARK_SHUTTER = 0.08;
const SPARK_FALL = 1.5;

// Quick bright streaks thrown up from the lower part of the frame: each rises, slows, falls and dies, and another is
// thrown from somewhere else. A spark's life is its own length; each new life has its own start and throw.
function drawSparks(pen: Pen): void {
  const { ctx, unit, time, seed } = pen;
  const spanX = pen.w + unit * 0.1;
  const sprite = { young: spriteOf("hot", pen.color), old: spriteOf("hot", pen.color2) };
  for (let i = 0; i < pen.count; i++) {
    const length = 0.7 + 1.1 * lightShare(seed, i, 0);
    const lived = time / length + lightShare(seed, i, 1);
    const life = Math.floor(lived);
    const age = (lived - life) * length;
    // This life's own numbers.
    const s = (channel: number) => lightShare(seed + Math.imul(life + 1, 7919), i, channel);
    const throwAt = -Math.PI / 2 + pen.turn + (s(2) - 0.5) * 1.3;
    const speed = pen.h * (0.5 + 0.8 * s(3));
    const vx = Math.cos(throwAt) * speed;
    const vy = Math.sin(throwAt) * speed + pen.h * SPARK_FALL * age;
    const x = (s(4) - 0.5) * spanX + Math.cos(throwAt) * speed * age;
    const y = pen.h * (0.12 + 0.5 * s(5)) + Math.sin(throwAt) * speed * age + 0.5 * pen.h * SPARK_FALL * age * age;
    const thick = unit * (0.0045 + 0.005 * s(6)) * pen.size;
    const long = Math.hypot(vx, vy) * SPARK_SHUTTER + thick * 2;
    const spent = age / length;
    const alpha = Math.min(1, age / 0.05) * (1 - spent) ** 0.9 * (0.75 + 0.25 * s(7));
    if (alpha <= 0.003) continue;
    // The glow around it, then the streak itself.
    mote(pen, "soft", pen.color, x, y, thick * 3.5, alpha * 0.22);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(vy, vx));
    // It cools as it goes: the first colour gives way to the second. Each is a soft streak with a thin bright line
    // through it.
    for (const [made, color, share] of [[sprite.young, pen.color, 1 - spent], [sprite.old, pen.color2, spent]] as const) {
      if (made) {
        ctx.globalAlpha = pen.alpha * alpha * share * 0.6;
        ctx.drawImage(made.image, -long / 2, -thick, long, thick * 2);
        ctx.globalAlpha = pen.alpha * alpha * share;
        ctx.drawImage(made.image, -long / 2, -thick * 0.4, long, thick * 0.8);
      } else {
        ctx.globalAlpha = pen.alpha * alpha * share;
        ctx.fillStyle = color;
        ctx.fillRect(-long / 2, -thick / 4, long, thick / 2);
      }
    }
    ctx.restore();
  }
}

// --- The lights with a shape of their own. ---

// A lens flare. At the source: a wide glow, a bright core and a long thin streak across it. Then its rings: soft
// discs and hoops strung along the line from the source through the middle of the frame and out the far side, as a
// lens throws them, so they swing across the picture as the source moves. centre: the middle of the frame, in the
// clip's own space.
function drawFlare(pen: Pen, centre: { x: number; y: number }): void {
  const { time, seed } = pen;
  const g = pen.unit * pen.size;
  const phase = (channel: number) => TAU * lightShare(seed, 0, channel);
  const shimmer = 1 + 0.035 * Math.sin(time * 2.3 + phase(20)) + 0.025 * Math.sin(time * 5.1 + phase(21));
  const flutter = 1 + 0.05 * Math.sin(time * 3.1 + phase(22)) + 0.03 * Math.sin(time * 7.3 + phase(23));
  glow(pen, 0, 0, g * 0.5 * shimmer, [[0, pen.color, 0.5], [0.12, pen.color, 0.3], [0.3, pen.color, 0.12], [0.6, pen.color, 0.03], [1, pen.color, 0]]);
  // The streak takes the second colour, as a wide lens tints one; two shorter spikes cross it.
  streak(pen, 0, 0, pen.turn, g * 1.25 * flutter, g * 0.02, [[0, pen.color2, 0.85], [0.25, pen.color2, 0.35], [1, pen.color2, 0]]);
  streak(pen, 0, 0, pen.turn, g * 0.55 * flutter, g * 0.008, [[0, WHITE, 0.9], [0.4, WHITE, 0.3], [1, WHITE, 0]]);
  for (const side of [-1, 1]) streak(pen, 0, 0, pen.turn + side * 1.05, g * 0.3 * shimmer, g * 0.007, [[0, pen.color, 0.5], [1, pen.color, 0]]);
  glow(pen, 0, 0, g * 0.075 * shimmer, [[0, WHITE, 1], [0.35, pen.color, 0.9], [1, pen.color, 0]]);
  for (let i = 0; i < pen.count; i++) {
    const s = (channel: number) => lightShare(seed, i, channel);
    const color = i % 2 === 0 ? pen.color2 : pen.color;
    const breath = 1 + 0.04 * Math.sin(time * (0.9 + s(4)) + TAU * s(5));
    if (i === 0) {
      // The first ring is a faint hoop around the source itself.
      glow(pen, 0, 0, g * 0.3 * breath, [[0, color, 0], [0.8, color, 0], [0.92, color, 0.14], [1, color, 0]]);
      continue;
    }
    // The rest are spread from just off the source to as far past the middle again, each a little off its even place.
    const along = 0.3 + (1.95 * (i - 0.5 + (s(0) - 0.5) * 0.7)) / Math.max(1, pen.count - 1);
    const r = g * (0.022 + 0.075 * s(1)) * (1 + 0.6 * Math.abs(along - 1)) * breath;
    const alpha = 0.12 + 0.2 * s(2);
    const hoop = s(3) < 0.4;
    glow(pen, centre.x * along, centre.y * along, r, hoop ? [[0, color, 0.1], [0.7, color, 0.14], [0.9, color, 1], [1, color, 0]] : [[0, color, 0.55], [0.8, color, 0.75], [0.93, color, 1], [1, color, 0]], alpha);
  }
}

// A light leak: large warm patches that drift in over one edge and back, each at its own slow pace, glowing and
// dimming as it goes, with a hotter heart of the second colour. The edge is the one the leak travels in from: the
// left one, turned by the angle.
function drawLeak(pen: Pen): void {
  const { time, seed } = pen;
  const along = { x: Math.cos(pen.turn), y: Math.sin(pen.turn) };
  // How far the frame reaches along the leak's way and across it, from its middle.
  const reach = (Math.abs(along.x) * pen.w + Math.abs(along.y) * pen.h) / 2;
  const breadth = (Math.abs(along.y) * pen.w + Math.abs(along.x) * pen.h) / 2;
  for (let i = 0; i < pen.count; i++) {
    const s = (channel: number) => lightShare(seed, i, channel);
    const r = breadth * (1.25 + 0.7 * s(0)) * pen.size;
    const inward = 0.5 - 0.5 * Math.cos(time * (0.25 + 0.4 * s(1)) + TAU * s(2));
    const across = (((i + 0.5) / pen.count - 0.5) * 1.7 + (s(3) - 0.5) * 0.5 + 0.14 * Math.sin(time * (0.2 + 0.3 * s(4)) + TAU * s(5))) * breadth;
    const deep = r * (0.5 + 0.3 * s(8));
    const far = -reach - deep * 0.3 + inward * deep * 0.7;
    const strength = 0.6 + 0.3 * Math.sin(time * (0.3 + 0.5 * s(6)) + TAU * s(7));
    const x = along.x * far - along.y * across;
    const y = along.y * far + along.x * across;
    // Much longer along the edge than it reaches in, so the patches run into one band of light.
    streak(pen, x, y, pen.turn + Math.PI / 2, r, deep, [[0, pen.color, 0.85], [0.2, pen.color, 0.6], [0.45, pen.color, 0.3], [0.7, pen.color, 0.1], [1, pen.color, 0]], strength);
    streak(pen, x, y, pen.turn + Math.PI / 2, r * 0.6, deep * 0.45, [[0, pen.color2, 0.7], [0.4, pen.color2, 0.3], [1, pen.color2, 0]], strength * 0.8);
  }
}

// How wide the fan of rays opens, in radians.
const RAYS_FAN = 1.25;

// Light rays: a fan of soft beams from the source, pointing down and turned by the angle, over a faint wash of
// light that fills the fan. Each beam has its own width, length and brightness, sways a little and shimmers slowly.
function drawRays(pen: Pen): void {
  const { time, seed } = pen;
  const reach = Math.hypot(pen.w, pen.h) * pen.size;
  const toward = Math.PI / 2 + pen.turn;
  glow(pen, 0, 0, pen.unit * 0.2 * pen.size, [[0, pen.color, 0.55], [0.25, pen.color, 0.22], [0.6, pen.color, 0.05], [1, pen.color, 0]]);
  beam(pen, pen.color, toward, RAYS_FAN * 0.62, reach * 0.9, 0.16);
  for (let i = 0; i < pen.count; i++) {
    const s = (channel: number) => lightShare(seed, i, channel);
    const place = ((i + 0.5) / pen.count - 0.5) * RAYS_FAN + ((s(0) - 0.5) * RAYS_FAN * 0.9) / pen.count;
    const turn = toward + place + 0.03 * Math.sin(time * (0.25 + 0.5 * s(1)) + TAU * s(2));
    const alpha = (0.2 + 0.3 * s(5)) * (0.6 + 0.4 * Math.sin(time * (0.4 + 0.9 * s(6)) + TAU * s(7)));
    beam(pen, i % 3 === 2 ? pen.color2 : pen.color, turn, 0.035 + 0.11 * s(3) * s(3), reach * (0.7 + 0.5 * s(4)), alpha);
  }
}

// One beam from 0, 0: `long` to where it has faded out, opening by `half` radians to either side of the way it
// points. Without a sprite it is a plain wedge, fainter, since it does not fade.
function beam(pen: Pen, color: string, turn: number, half: number, long: number, alpha: number): void {
  if (alpha <= 0 || long <= 0) return;
  const { ctx } = pen;
  const sprite = spriteOf("beam", color);
  ctx.save();
  ctx.rotate(turn);
  if (sprite) {
    ctx.globalAlpha = pen.alpha * Math.min(1, alpha);
    // The sprite's wedge, stretched to this beam's length and squeezed to its width.
    ctx.scale(long / sprite.width, (long * Math.tan(half)) / (sprite.width * BEAM_SLOPE));
    ctx.drawImage(sprite.image, 0, -sprite.height / 2);
  } else {
    ctx.globalAlpha = pen.alpha * Math.min(1, alpha) * 0.4;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(long, -long * Math.tan(half));
    ctx.lineTo(long, long * Math.tan(half));
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

// The middle of the frame in the clip's own space: back through its place, its turn and its scale.
function frameCentre(frame: Frame, t: Transform): { x: number; y: number } {
  const dx = (0.5 - t.x) * frame.width;
  const dy = (0.5 - t.y) * frame.height;
  const turn = (-t.rotation * Math.PI) / 180;
  return {
    x: (dx * Math.cos(turn) - dy * Math.sin(turn)) / (t.scale * (t.stretch ?? 1)),
    y: (dx * Math.sin(turn) + dy * Math.cos(turn)) / t.scale,
  };
}

const FIELDS: Record<Exclude<LightKind, "flare" | "leak" | "rays">, (pen: Pen) => void> = { dust: drawDust, snow: drawSnow, embers: drawEmbers, bokeh: drawBokeh, sparks: drawSparks };

// One light at one frame. t: the clip's transform at that frame, as it is placed (keyframes and transitions worked
// in); the context already stands at it. alpha: what its parts are drawn at when it goes straight onto the frame; 1
// on a layer of its own.
export function drawLight(ctx: Ctx2D, frame: Frame, clip: LightClip, at: number, t: Transform, alpha = 1): void {
  // A light drawn at no size (a scale keyframe's curve can dip to 0) shows nothing, and the middle of the frame,
  // worked back through that scale, is at no place a canvas can take: a gradient there would stop the whole frame.
  // So such a frame has none of it.
  const centre = frameCentre(frame, t);
  if (!Number.isFinite(centre.x) || !Number.isFinite(centre.y)) return;
  const pen: Pen = {
    ctx,
    w: frame.width,
    h: frame.height,
    unit: Math.min(frame.width, frame.height),
    time: lightTime(clip, at, frame.fps),
    seed: clip.seed,
    size: clip.size ?? LIGHT_DEFAULTS.size,
    turn: ((clip.angle ?? LIGHT_DEFAULTS.angle) * Math.PI) / 180,
    count: lightMotes(clip),
    color: clip.color,
    color2: clip.color2 ?? clip.color,
    alpha,
  };
  if (clip.light === "flare") drawFlare(pen, centre);
  else if (clip.light === "leak") drawLeak(pen);
  else if (clip.light === "rays") drawRays(pen);
  else FIELDS[clip.light](pen);
}
