import { LIMITS } from "@/lib/limits";
import { DEFAULT_TRANSFORM } from "./presets";
import type { LightClip, LightKind } from "./types";

// Lights: clips that draw light by themselves (types.ts LightClip; drawn in render/lights.ts). This file has what
// the rest needs to know about them: the kinds, what a light's numbers are when left out, what a new one starts as,
// how many things one draws and how far it is into its own motion at a frame. Pure.

export const LIGHT_KINDS = ["flare", "leak", "rays", "dust", "sparks", "embers", "snow", "bokeh"] as const satisfies readonly LightKind[];

// A light's optional fields, each with the value its absence means.
export const LIGHT_DEFAULTS = { color2: null, size: 1, density: 0.5, speed: 1, angle: 0, in: 0 } as const;

const NAMES: Record<LightKind, string> = {
  flare: "Lens flare",
  leak: "Light leak",
  rays: "Light rays",
  dust: "Dust",
  sparks: "Sparks",
  embers: "Embers",
  snow: "Snow",
  bokeh: "Bokeh",
};

export function lightName(kind: LightKind): string {
  return NAMES[kind];
}

// A flare and rays shine from a place on the frame: the clip's x, y. Every other kind fills the frame, with x, y the
// middle of its field.
export function hasSource(kind: LightKind): boolean {
  return kind === "flare" || kind === "rays";
}

// The box the board draws round a light that has a source, so it can be picked, moved, sized and turned by hand: a
// square round the bright heart of a flare or of rays, from its centre in project pixels, before the clip's scale. Its
// side is LIGHT_BOX of the frame's shorter side at a size of 1, and grows with the light's own size. Null for a kind
// that fills the frame: there is no one place to take hold of it by.
export const LIGHT_BOX = 0.2;
export function lightBox(clip: Pick<LightClip, "light"> & { size?: number }, frame: { width: number; height: number }): { left: number; top: number; right: number; bottom: number } | null {
  if (!hasSource(clip.light)) return null;
  const half = (Math.min(frame.width, frame.height) * LIGHT_BOX * (clip.size ?? LIGHT_DEFAULTS.size)) / 2;
  return { left: -half, top: -half, right: half, bottom: half };
}

// The colours a new light of each kind starts with. A kind with one colour has no second.
export const LIGHT_COLORS: Record<LightKind, { color: string; color2?: string }> = {
  flare: { color: "#ffe2b8", color2: "#7fb4ff" },
  leak: { color: "#ff7a2f", color2: "#ffc46b" },
  rays: { color: "#fff0cc" },
  dust: { color: "#fff4dc" },
  sparks: { color: "#ffd27a", color2: "#ff5a1f" },
  embers: { color: "#ff7a2a", color2: "#ffb347" },
  snow: { color: "#ffffff" },
  bokeh: { color: "#ffd9a8", color2: "#a8d0ff" },
};

// Where a new light with a source starts, in shares of the frame: a flare up and to the left, so its rings have the
// frame to cross, and rays just under the top edge, pointing down.
const SOURCE_START: Partial<Record<LightKind, { x: number; y: number }>> = { flare: { x: 0.28, y: 0.3 }, rays: { x: 0.5, y: 0.08 } };

// Where a new light of this kind is placed, in shares of the frame: a source at its own start, a field in the middle.
export function lightStart(kind: LightKind): { x: number; y: number } {
  return SOURCE_START[kind] ?? { x: DEFAULT_TRANSFORM.x, y: DEFAULT_TRANSFORM.y };
}

// A new light of this kind. It starts as a screen, which adds its light to what is under it and leaves the dark alone.
// x, y: where its source or its field's middle goes, in shares of the frame; left out, the kind's own place.
export function newLightClip(kind: LightKind, at: { start: number; duration: number; seed: number; x?: number; y?: number }): Omit<LightClip, "id"> {
  const place = lightStart(kind);
  const { color, color2 } = LIGHT_COLORS[kind];
  return {
    type: "light",
    start: at.start,
    duration: at.duration,
    transform: { ...DEFAULT_TRANSFORM, x: at.x ?? place.x, y: at.y ?? place.y },
    light: kind,
    seed: at.seed,
    color,
    ...(color2 !== undefined && { color2 }),
    blend: "screen",
  };
}

// The most motes a field of each kind draws, at a density of 1. None is more than LIMITS.lightMotes.
const MOTES_MOST = { dust: 320, sparks: 160, embers: 240, snow: LIMITS.lightMotes, bokeh: 48 } as const;
const FLARE_RINGS_MOST = 10;
const LEAK_PATCHES = { fewest: 2, most: 4 };
const RAYS = { fewest: 3, most: 15 };

// How many things a light draws: a field's motes, a flare's rings, a leak's patches, the beams of its rays. A
// density of 0 is none of them, but for a leak and rays, which are never fewer than it takes to read as themselves.
export function lightMotes(clip: Pick<LightClip, "light"> & { density?: number }): number {
  const density = clip.density ?? LIGHT_DEFAULTS.density;
  if (clip.light === "flare") return Math.round(density * FLARE_RINGS_MOST);
  if (clip.light === "leak") return LEAK_PATCHES.fewest + Math.round(density * (LEAK_PATCHES.most - LEAK_PATCHES.fewest));
  if (clip.light === "rays") return RAYS.fewest + Math.round(density * (RAYS.most - RAYS.fewest));
  return Math.min(LIMITS.lightMotes, Math.round(density * MOTES_MOST[clip.light]));
}

// How far a light is into its own motion at a frame of the project, in seconds: its `in` frames of motion at its
// start, then on from there as fast as its speed. So `in` is where its motion is at its first frame whatever its
// speed, a change of speed never moves that, and a light held still at a speed of 0 holds the moment its `in` names.
// Counted in seconds so it runs at the same rate at any frame rate.
export function lightTime(clip: Pick<LightClip, "start"> & { in?: number; speed?: number }, frame: number, fps: number): number {
  return ((clip.in ?? LIGHT_DEFAULTS.in) + (frame - clip.start) * (clip.speed ?? LIGHT_DEFAULTS.speed)) / fps;
}

// How many frames of a light's own motion go by over that many frames of the project: that many times its speed, to
// the nearest whole frame, as `in` is counted. A split, a start trim and a nest's cut move `in` on by this much, so
// the picture at the cut stays as it was (exactly at whole speeds, else within half a frame of its motion).
export function lightFramesOver(clip: { speed?: number }, frames: number): number {
  return Math.round(frames * (clip.speed ?? LIGHT_DEFAULTS.speed));
}
