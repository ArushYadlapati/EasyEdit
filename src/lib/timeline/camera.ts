import { effectiveTransform } from "./keyframes";
import type { CameraClip, CameraShake, Clip, KeyframeProp, TimelineDoc, Track, Transform } from "./types";

// Cameras: clips with no picture that move every clip on the tracks under their own (types.ts CameraClip). This file
// has what the rest needs to know about them: what a camera keys, how near each kind of clip is to it, which camera
// moves which track, where it looks at a moment (its shake included), and where a clip lands under it. Pure.

// What a camera's keyframes may key: where it looks, its zoom and its roll.
export const CAMERA_PROPS: readonly KeyframeProp[] = ["x", "y", "scale", "rotation"];

// The depth a clip has when it says none: it moves with the camera.
export const DEPTH_DEFAULT = 1;

// The clips a camera moves: every clip that is placed on the frame, but captions (drawn from their lines), an
// adjustment layer (which changes the frame where it stands) and a camera itself. An empty slot draws nothing.
export type DepthClip = Extract<Clip, { type: "video" | "image" | "text" | "shape" | "nest" | "light" }>;
export function takesDepth<C extends Pick<Clip, "type">>(clip: C): clip is Extract<C, { type: DepthClip["type"] }> {
  return clip.type === "video" || clip.type === "image" || clip.type === "text" || clip.type === "shape" || clip.type === "nest" || clip.type === "light";
}

// How near a clip is to the camera: its own depth, else 1.
export function depthOf(clip: { depth?: number }): number {
  return clip.depth ?? DEPTH_DEFAULT;
}

export function isCamera(clip: Pick<Clip, "type"> | undefined): clip is CameraClip {
  return clip?.type === "camera";
}

// Where a camera looks: the point of the frame drawn at its middle (shares of the frame, 0.5 the middle), how close it
// is (2 twice as close) and its roll in degrees (clockwise; the picture turns the other way).
export type CameraView = { x: number; y: number; zoom: number; roll: number };
export const AT_REST: CameraView = { x: 0.5, y: 0.5, zoom: 1, roll: 0 };

// How far a shake of amount 1 moves where the camera looks, as a share of the frame's shorter side (so it is the same
// distance across and down, and the same in a wide frame as in a tall one), and how far it rolls it, in degrees.
export const CAMERA_SHAKE_REACH = 0.02;
export const CAMERA_SHAKE_ROLL = 1.5;

// A shake's wobbles: for each way it moves, waves of [share of its reach, cycles a second at a speed of 1, where it
// starts in its cycle]. The shares of each way add up to 1, so together they never go past the reach. No two rates
// keep in step, so the shake wanders as a hand-held camera does, and the eye finds no beat in it.
const SHAKE_WAVES = {
  x: [[0.55, 0.83, 0.4], [0.3, 1.91, 2.1], [0.15, 4.3, 5.0]],
  y: [[0.55, 0.71, 1.3], [0.3, 2.27, 3.7], [0.15, 3.9, 0.9]],
  roll: [[0.6, 0.57, 2.6], [0.4, 1.63, 4.4]],
} as const;
// The fastest a wobble may run, in cycles a frame: frames sample it, so one that turned more than half a cycle between
// them would seem to slow or run backwards, as a wheel on film does. This is the most the text shake ever turns in a
// frame (2.3 radians). Below it a shake is the same at any frame rate; a faster Speed at a low frame rate is held to it.
const SHAKE_CYCLES_MOST = 2.3 / (2 * Math.PI);

// The `in` of a camera that says none: its shake starts from the beginning.
export const CAMERA_IN_DEFAULT = 0;

// How far a camera is into its own shake at a moment of the timeline it is on (a frame, or a moment between frames),
// in seconds: its `in` frames at its start, then on from there. The camera's own time, so a move, a nest or a part
// exported on its own (each of which moves the camera's start and the moment together) keeps every frame's shake, and
// a split and a start trim, which move its `in` on as far as its start, never make it jump.
export function cameraTime(camera: Pick<CameraClip, "start" | "in">, moment: number, fps: number): number {
  return ((camera.in ?? CAMERA_IN_DEFAULT) + moment - camera.start) / fps;
}

// Where a shake has moved the camera at a time of its own, in seconds (cameraTime): across and down as shares of the
// frame's shorter side, and its roll in degrees. A function of the time alone, so the preview, a saved frame and the
// export agree, and a motion blur can read it between frames.
export function cameraShake(shake: CameraShake | null | undefined, seconds: number, fps: number): { dx: number; dy: number; roll: number } {
  if (!shake || shake.amount <= 0) return { dx: 0, dy: 0, roll: 0 };
  const speed = shake.speed ?? 1;
  const most = SHAKE_CYCLES_MOST * fps;
  const wave = (waves: readonly (readonly [number, number, number])[]) =>
    waves.reduce((sum, [share, rate, phase]) => sum + share * Math.sin(2 * Math.PI * Math.min(rate * speed, most) * seconds + phase), 0);
  return {
    dx: shake.amount * CAMERA_SHAKE_REACH * wave(SHAKE_WAVES.x),
    dy: shake.amount * CAMERA_SHAKE_REACH * wave(SHAKE_WAVES.y),
    roll: shake.amount * CAMERA_SHAKE_ROLL * wave(SHAKE_WAVES.roll),
  };
}

// The least a camera zooms: a curve shaped by hand can carry its zoom to 0 or past it between two keyframes, where
// nothing could be placed (and a zoom below 0 has no power for a depth between whole numbers). At this it shows next
// to nothing anyway.
const ZOOM_LEAST = 0.001;

// Where a camera looks at a moment of the timeline it is on (a frame, or a moment between frames): its placement
// there, which the caller reads with its keyframes counted in, and its shake at that moment of its own time.
export function cameraView(camera: Pick<CameraClip, "shake" | "start" | "in">, placed: Pick<Transform, "x" | "y" | "scale" | "rotation">, moment: number, frame: { width: number; height: number; fps: number }): CameraView {
  const seen = { x: placed.x, y: placed.y, zoom: Math.max(ZOOM_LEAST, placed.scale), roll: placed.rotation };
  if (!camera.shake || camera.shake.amount <= 0) return seen;
  const shake = cameraShake(camera.shake, cameraTime(camera, moment, frame.fps), frame.fps);
  const side = Math.min(frame.width, frame.height);
  return { x: seen.x + (shake.dx * side) / frame.width, y: seen.y + (shake.dy * side) / frame.height, zoom: seen.zoom, roll: seen.roll + shake.roll };
}

const isAtRest = (view: CameraView) => view.x === 0.5 && view.y === 0.5 && view.zoom === 1 && view.roll === 0;

// The camera's move for a clip at a depth, as a canvas transform in project pixels: what the camera looks at is
// brought to the middle (the pan, times the depth), then the picture is zoomed (by the zoom to the power of the depth)
// and turned (by the whole roll, the other way to the camera) about the middle. Nothing at depth 0 or at rest.
export function cameraMatrix(view: CameraView, depth: number, frame: { width: number; height: number }): { a: number; b: number; c: number; d: number; e: number; f: number } {
  if (depth <= 0 || isAtRest(view)) return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  const zoom = view.zoom ** depth;
  const turn = (-view.roll * Math.PI) / 180;
  const a = zoom * Math.cos(turn);
  const b = zoom * Math.sin(turn);
  const cx = frame.width / 2;
  const cy = frame.height / 2;
  // The point that lands on the middle.
  const px = cx + (view.x - 0.5) * frame.width * depth;
  const py = cy + (view.y - 0.5) * frame.height * depth;
  return { a, b, c: -b, d: a, e: cx - (a * px - b * py), f: cy - (b * px + a * py) };
}

// A clip's transform as the camera shows it: the camera's move at this clip's depth laid over its own placement. A
// camera is a pan, a zoom and a roll about the frame's middle, so the two together are one placement again: the clip's
// middle goes where the camera puts it, its size is multiplied by the zoom and its turn by the roll. Its stretch,
// opacity and crop are its own. The very transform it was given at depth 0 or with the camera at rest.
export function throughCamera(t: Transform, view: CameraView, depth: number, frame: { width: number; height: number }): Transform {
  if (depth <= 0 || isAtRest(view)) return t;
  if (view.zoom === 1 && view.roll === 0) {
    // A pan alone moves the clip by the pan, in shares: worked out as one, so a clip off to one side lands exactly.
    return { ...t, x: t.x - (view.x - 0.5) * depth, y: t.y - (view.y - 0.5) * depth };
  }
  const m = cameraMatrix(view, depth, frame);
  const x = t.x * frame.width;
  const y = t.y * frame.height;
  return {
    ...t,
    x: (m.a * x + m.c * y + m.e) / frame.width,
    y: (m.b * x + m.d * y + m.f) / frame.height,
    scale: t.scale * view.zoom ** depth,
    rotation: t.rotation - view.roll,
  };
}

// A camera on at a frame, and the place of its track among the project's (back to front).
export type ActiveCamera = { clip: CameraClip; at: number };

const NONE: readonly ActiveCamera[] = Object.freeze([]);
// Whether a list of tracks holds a camera anywhere, worked out once for each list: a project with none pays nothing
// more for cameras on any frame.
const HAS_CAMERA = new WeakMap<readonly Track[], boolean>();
function hasCamera(tracks: readonly Track[]): boolean {
  let has = HAS_CAMERA.get(tracks);
  if (has === undefined) {
    has = tracks.some((track) => track.clips.some(isCamera));
    HAS_CAMERA.set(tracks, has);
  }
  return has;
}

// The cameras on at a frame, in track order, leaving out those on hidden tracks (a hidden camera moves nothing).
export function camerasAt(tracks: readonly Track[], frame: number): readonly ActiveCamera[] {
  if (!hasCamera(tracks)) return NONE;
  const on: ActiveCamera[] = [];
  tracks.forEach((track, at) => {
    if (track.hidden) return;
    for (const clip of track.clips) if (isCamera(clip) && clip.start <= frame && frame < clip.start + clip.duration) on.push({ clip, at });
  });
  return on;
}

// The camera that moves the clips of the track at this place: the one on the nearest track in front of it, of those
// on now. Null when none is.
export function cameraOver(cameras: readonly ActiveCamera[], trackAt: number): CameraClip | null {
  return cameras.find((camera) => camera.at > trackAt)?.clip ?? null;
}

// The most a camera draws a picture larger than it is, while the two overlap: the largest zoom any camera in front of
// the picture's track reaches, to the power of the picture's depth. Never less than 1, since a picture is also drawn
// where no camera moves it. For sizing what a picture is decoded at; a curve that overshoots is not counted, as for a
// clip's own scale. trackAt: the place of the picture's track in `tracks`.
export function cameraPeakZoom(tracks: readonly Track[], trackAt: number, clip: Clip): number {
  const depth = takesDepth(clip) ? depthOf(clip) : 0;
  if (depth <= 0 || !hasCamera(tracks)) return 1;
  let peak = 1;
  tracks.forEach((track, at) => {
    if (at <= trackAt || track.hidden) return;
    for (const camera of track.clips) {
      if (!isCamera(camera) || camera.start >= clip.start + clip.duration || clip.start >= camera.start + camera.duration) continue;
      const keyed = camera.keyframes?.scale;
      const zoom = keyed && keyed.length > 0 ? Math.max(...keyed.map((k) => k.value)) : camera.transform.scale;
      peak = Math.max(peak, zoom ** depth);
    }
  });
  return peak;
}

// Whether the cameras move two clips alike at every frame from `from` up to (not including) `to`: whatever moves each
// (the camera over its track at its depth, or none) draws it through the same move at each of those frames. So one
// camera at one depth does, and so does a camera at rest, or one that moves only outside those frames, whatever is
// over the other. A clip no camera moves (an adjustment layer, or one at depth 0) is drawn as it is. Something read
// through one clip's own place and written to the other's (Follow, a mask that follows) lands on the thing only where
// this holds.
export function movedAlike(doc: Pick<TimelineDoc, "tracks" | "width" | "height" | "fps">, a: Clip, b: Clip, from: number, to: number): boolean {
  const tracks = doc.tracks;
  const reach = (clip: Clip) => ({ at: tracks.findIndex((track) => track.clips.includes(clip)), depth: takesDepth(clip) ? depthOf(clip) : 0 });
  const [one, two] = [reach(a), reach(b)];
  if ((one.depth <= 0 && two.depth <= 0) || !hasCamera(tracks)) return true;
  for (let frame = from; frame < to; frame++) {
    const on = camerasAt(tracks, frame);
    if (on.length === 0) continue;
    const move = (clip: { at: number; depth: number }) => {
      const camera = clip.depth > 0 ? cameraOver(on, clip.at) : null;
      return camera ? cameraMatrix(cameraView(camera, effectiveTransform(camera, frame), frame, doc), clip.depth, doc) : STILL;
    };
    if (!sameMove(move(one), move(two))) return false;
  }
  return true;
}

type Move = ReturnType<typeof cameraMatrix>;
const STILL: Move = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
// Two moves that place every point of a frame the same, to far under a pixel: rounding is never a difference.
const sameMove = (m: Move, n: Move) =>
  Math.abs(m.a - n.a) < 1e-9 && Math.abs(m.b - n.b) < 1e-9 && Math.abs(m.c - n.c) < 1e-9 && Math.abs(m.d - n.d) < 1e-9 && Math.abs(m.e - n.e) < 1e-6 && Math.abs(m.f - n.f) < 1e-6;
