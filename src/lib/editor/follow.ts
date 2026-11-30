import { LIMITS } from "@/lib/limits";
import { TRACK_HALF, TRACK_SEARCH, grip, thinTo, type Gray } from "@/lib/media/motion";
import { moveAt } from "@/lib/media/steady";
import { mediaSize } from "@/lib/render/compositor";
import { sourceSeconds } from "@/lib/render/source-time";
import { effectiveTransform, movedAlike, type Clip, type MediaClip, type OpInput, type TimelineDoc } from "@/lib/timeline";
import { stretchOf } from "@/lib/timeline/presets";
import { clipRects, type Sizer } from "./clip-box";

// Follow: a text, a shape or an image kept on something in the video under it. Put it where the thing is at the
// playhead; the thing is then followed through the video's frames, and the clip gets position keyframes that keep it
// there. This file works out which video and which part of it, and turns what was found into the edit. Pure.

export const FOLLOW_MAX_SECONDS = 30; // the longest stretch followed at once
export const FOLLOW_TOLERANCE = 0.002; // keyframes are left out while the path stays within this share of the frame
export const FOLLOW_SIDE = 256; // pixels on the longer side of the frames looked at: a face or a ball is still many pixels across
const SMOOTH = 2; // frames on each side a found place is evened out with

// Size and turn come from two places followed, the two ends of the clip's own box: how far apart they are is its
// size, and the angle of the line between them its turn. Each is found to about a third of a pixel, so the nearer
// they are to each other the more size and turn tremble; they are evened out over more frames than position is.
export const PAIR_APART = 48; // pixels the two places should be apart in the frames looked at; a small clip's video is read larger to make it so
export const PAIR_LEAST = 24; // nearer than this the two squares followed are mostly the same pixels, and it is refused
export const PAIR_SIDE_MOST = 512; // the largest the frames are read for it, on their longer side
// A place with less to hold on to than this (motion.ts grip) is bare: flat, or a single soft edge. Measured on real
// footage read 256 pixels across: a night sky is under 0.5 and what is followed there wanders; a soft landscape at
// dusk is 0.5 to 2 and mostly holds; buildings, faces and lettering are 8 and up.
export const PAIR_GRIP_LEAST = 1;
const PAIR_SMOOTH = 6; // frames on each side a size or a turn is evened out with
export const FOLLOW_SIZE_TOLERANCE = 0.004; // size keyframes are left out while the size stays within this share of itself
export const FOLLOW_TURN_TOLERANCE = 0.25; // and turn keyframes while the turn stays within this many degrees

// Stick to the background: the clip is moved as the camera moves the whole picture, with no point to pick.
export const STICK_SIDE = 192; // pixels on the longer side of the frames looked at, as Stabilize reads them
export const STICK_DEPTH_MIN = 0.1; // how much of the picture's move the clip takes: at none it would not move at all
export const STICK_DEPTH_MAX = 2;
export const STICK_TOLERANCE = 0.0005; // keyframes are left out while the path stays within this share of the frame: a pixel of a frame 1920 across, for a clip that should look fixed to the scene
export const STICK_STILL = 0.001; // a clip that would move less than this share of the frame over the whole stretch is on a camera that does not move
export const STICK_UNREAD_MOST = 1 / 3; // the share of frames whose move may go unread before the clip is left alone

type Video = MediaClip & { type: "video" };
export type FollowRefusal = "not-a-follower" | "locked" | "no-video" | "turned" | "too-long" | "camera";
// u, v: where the follower's middle is in the video's whole picture at the playhead, 0 to 1 each way.
// from, to: the frames of the project followed through, the end not included.
export type FollowPlan = { ok: true; follower: Clip; video: Video; from: number; to: number; at: number; u: number; v: number } | { ok: false; why: FollowRefusal };

const FOLLOWERS: readonly Clip["type"][] = ["text", "shape", "image"];
const keyed = (clip: Clip, props: readonly string[]) => props.some((prop) => ((clip.keyframes as Record<string, unknown[]> | undefined)?.[prop]?.length ?? 0) > 0);

// The video's picture on the frame, in project pixels: where its middle is and how large it is drawn, its width
// stretched as the compositor stretches it.
function pictureBox(doc: TimelineDoc, video: Video, source: { width: number; height: number } | null) {
  const size = mediaSize(doc, video, source);
  const t = video.transform;
  return { cx: t.x * doc.width, cy: t.y * doc.height, width: size.width * t.scale * stretchOf(t), height: size.height * t.scale };
}

// A place in the video's picture (0 to 1 each way) as a place on the frame (0 to 1 each way), and back.
export function pictureToFrame(doc: TimelineDoc, video: Video, source: { width: number; height: number } | null, u: number, v: number): { x: number; y: number } {
  const box = pictureBox(doc, video, source);
  return { x: (box.cx + (u - 0.5) * box.width) / doc.width, y: (box.cy + (v - 0.5) * box.height) / doc.height };
}
export function frameToPicture(doc: TimelineDoc, video: Video, source: { width: number; height: number } | null, x: number, y: number): { u: number; v: number } {
  const box = pictureBox(doc, video, source);
  return { u: (x * doc.width - box.cx) / box.width + 0.5, v: (y * doc.height - box.cy) / box.height + 0.5 };
}

// A place in a video's own file picture (0 to 1 each way) as the place it is drawn at within the video's picture at a
// frame of the project, and back. They are one and the same but for a stabilized video, whose picture is moved frame
// by frame and drawn larger about its middle (as the compositor draws it).
export function shownPlace(video: Video, frame: number, fps: number, u: number, v: number): { u: number; v: number } {
  if (!video.steady) return { u, v };
  const move = moveAt(video.steady, sourceSeconds(video, frame, fps) * fps);
  return { u: 0.5 + move.dx + (u - 0.5) * video.steady.zoom, v: 0.5 + move.dy + (v - 0.5) * video.steady.zoom };
}
export function filePlace(video: Video, frame: number, fps: number, u: number, v: number): { u: number; v: number } {
  if (!video.steady) return { u, v };
  const move = moveAt(video.steady, sourceSeconds(video, frame, fps) * fps);
  return { u: 0.5 + (u - 0.5 - move.dx) / video.steady.zoom, v: 0.5 + (v - 0.5 - move.dy) / video.steady.zoom };
}

// What following `followerId` at the playhead comes to. The video is the nearest one under the follower's track that
// plays forward at the playhead and has the follower's middle inside its picture; with none under it, the topmost
// such video anywhere. A video that is turned, flipped or itself moving by keyframes is not followed on: where a
// place of its picture lands on the frame would change from frame to frame. Nor is one that a camera moves otherwise
// than the follower (camera.ts movedAlike): the place found in the video would not be where the camera shows it.
// sourceOf: the picture size of a video's file.
export function followPlan(doc: TimelineDoc, followerId: string, playhead: number, sourceOf: (clip: Video) => { width: number; height: number } | null): FollowPlan {
  const home = doc.tracks.findIndex((track) => track.clips.some((clip) => clip.id === followerId));
  const follower = home < 0 ? undefined : doc.tracks[home].clips.find((clip) => clip.id === followerId);
  if (!follower || !FOLLOWERS.includes(follower.type) || playhead < follower.start || playhead >= follower.start + follower.duration) return { ok: false, why: "not-a-follower" };
  if (doc.tracks[home].locked) return { ok: false, why: "locked" };
  const middle = effectiveTransform(follower, playhead);
  const under = (track: (typeof doc.tracks)[number]): { video: Video; u: number; v: number } | null => {
    if (track.hidden) return null;
    for (const clip of track.clips) {
      if (clip.type !== "video" || clip.speed <= 0 || playhead < clip.start || playhead >= clip.start + clip.duration) continue;
      const video = clip as Video;
      const { u, v } = frameToPicture(doc, video, sourceOf(video), middle.x, middle.y);
      if (u >= 0 && u <= 1 && v >= 0 && v <= 1) return { video, u, v };
    }
    return null;
  };
  const below = doc.tracks.slice(0, home).reverse();
  const above = doc.tracks.slice(home + 1).reverse();
  let found: ReturnType<typeof under> = null;
  for (const track of [...below, ...above]) if ((found = under(track))) break;
  if (!found) return { ok: false, why: "no-video" };
  const { video, u, v } = found;
  if (video.transform.rotation !== 0 || video.transform.flipH || video.transform.flipV || keyed(video, ["x", "y", "scale", "rotation"])) return { ok: false, why: "turned" };
  const from = Math.max(follower.start, video.start);
  const to = Math.min(follower.start + follower.duration, video.start + video.duration);
  if (to - from > FOLLOW_MAX_SECONDS * doc.fps) return { ok: false, why: "too-long" };
  if (!movedAlike(doc, follower, video, from, to)) return { ok: false, why: "camera" };
  return { ok: true, follower, video, from, to, at: playhead, u, v };
}

type Place = { x: number; y: number };
// Two places in a video's picture, 0 to 1 each way: the two ends of a box. reach: how far the box reaches to each
// side of the line between them (half its thickness, and which way), also in shares of the picture.
export type Ends = { a: { u: number; v: number }; b: { u: number; v: number }; reach?: { u: number; v: number } };

// Where the two ends of the follower's own box are at the playhead, as places in the video's picture as drawn: the
// middles of the two short sides of what the clip shows, at its size and turn there. They are pulled in towards
// their own middle as far as it takes for both to lie in the picture. Null for a clip with no box, or one whose
// middle is off the picture.
export function followEnds(doc: TimelineDoc, plan: Extract<FollowPlan, { ok: true }>, sizer: Sizer, source: { width: number; height: number } | null): Ends | null {
  const { follower, video } = plan;
  const t = effectiveTransform(follower, plan.at);
  const rects = clipRects(doc, t === follower.transform ? follower : ({ ...follower, transform: t } as Clip), sizer);
  if (!rects) return null;
  const { left, top, right, bottom } = rects.kept;
  const sx = t.scale * stretchOf(t);
  const sy = t.scale;
  const across = (right - left) * sx >= (bottom - top) * sy;
  const [cx, cy] = [((left + right) / 2) * sx, ((top + bottom) / 2) * sy];
  // The two ends, and a place half the box's thickness to one side of the first.
  const local = across
    ? [{ x: left * sx, y: cy }, { x: right * sx, y: cy }, { x: left * sx, y: bottom * sy }]
    : [{ x: cx, y: top * sy }, { x: cx, y: bottom * sy }, { x: right * sx, y: top * sy }];
  const turn = (t.rotation * Math.PI) / 180;
  const [a, b, side] = local.map((p) => {
    const x = t.x * doc.width + p.x * Math.cos(turn) - p.y * Math.sin(turn);
    const y = t.y * doc.height + p.x * Math.sin(turn) + p.y * Math.cos(turn);
    return frameToPicture(doc, video, source, x / doc.width, y / doc.height);
  });
  const middle = { u: (a.u + b.u) / 2, v: (a.v + b.v) / 2 };
  if (middle.u < 0 || middle.u > 1 || middle.v < 0 || middle.v > 1) return null;
  const half = { u: (b.u - a.u) / 2, v: (b.v - a.v) / 2 };
  const room = (at: number, reach: number) => (reach === 0 ? 1 : Math.min(at, 1 - at) / Math.abs(reach));
  const k = Math.min(1, room(middle.u, half.u), room(middle.v, half.v));
  return { a: { u: middle.u - half.u * k, v: middle.v - half.v * k }, b: { u: middle.u + half.u * k, v: middle.v + half.v * k }, reach: { u: side.u - a.u, v: side.v - a.v } };
}

// How large to read the video's frames for following the two ends, in pixels on the longer side: as large as puts
// them PAIR_APART apart once each is pulled in by the square's reach, no smaller than usual and no larger than
// PAIR_SIDE_MOST. A picture whose size is not known is read as usual.
export function pairSide(ends: Ends, source: { width: number; height: number } | null): number {
  if (!source) return FOLLOW_SIDE;
  const length = Math.hypot((ends.b.u - ends.a.u) * source.width, (ends.b.v - ends.a.v) * source.height) / Math.max(source.width, source.height);
  if (!(length > 0)) return PAIR_SIDE_MOST;
  return Math.min(PAIR_SIDE_MOST, Math.max(FOLLOW_SIDE, Math.ceil((PAIR_APART + 2 * TRACK_HALF) / length)));
}

// How far a thing may move between two frames read at a size: the same share of the picture as at the usual size.
export const searchAt = (side: number): number => Math.round((TRACK_SEARCH * side) / FOLLOW_SIDE);

// Whether two ends are far enough apart in frames of a size to say anything of size or turn: each is followed by a
// square, and pulled in by its reach the two must still be PAIR_LEAST apart.
export function pairFits(ends: Ends, width: number, height: number): boolean {
  const length = Math.hypot((ends.b.u - ends.a.u) * (width - 1), (ends.b.v - ends.a.v) * (height - 1));
  return length - 2 * TRACK_HALF >= PAIR_LEAST - 1e-9;
}

// The two places followed for size and turn in the playhead's frame, in its pixels. Any two places on the thing say
// how it grows and turns, so near each end of the box the one with the most to hold on to is taken: a corner or a
// pattern, where a square stays put, before a flat patch or a single edge, along which it would slide. Each is
// looked for from its end inward (no further than keeps the two PAIR_LEAST apart, and a third of the way at most)
// and across the box's thickness, the whole square inside the box. "small": the ends are too near each other.
// "bare": near one end there is nothing to hold on to.
export function pairStart(frame: Gray, ends: Ends): { a: Place; b: Place } | "small" | "bare" {
  const { width, height } = frame;
  if (!pairFits(ends, width, height)) return "small";
  const a = { x: ends.a.u * (width - 1), y: ends.a.v * (height - 1) };
  const b = { x: ends.b.u * (width - 1), y: ends.b.v * (height - 1) };
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const along = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  const reach = { x: (ends.reach?.u ?? 0) * (width - 1), y: (ends.reach?.v ?? 0) * (height - 1) };
  const thick = Math.hypot(reach.x, reach.y);
  const across = thick > 0 ? { x: reach.x / thick, y: reach.y / thick } : { x: 0, y: 0 };
  const inward = Math.max(TRACK_HALF, Math.min(length / 3, (length - PAIR_LEAST) / 2));
  const sideways = Math.max(0, thick - TRACK_HALF);
  const best = (end: Place, way: 1 | -1) => {
    let found = { x: 0, y: 0, grip: -1 };
    for (let i = TRACK_HALF; i <= inward + 1e-9; i += 2) {
      for (let j = 0; j <= sideways + 1e-9; j += 2) {
        for (const sign of j === 0 ? [1] : [1, -1]) {
          const at = { x: end.x + along.x * i * way + across.x * j * sign, y: end.y + along.y * i * way + across.y * j * sign };
          const held = grip(frame, at.x, at.y, TRACK_HALF);
          if (held > found.grip) found = { ...at, grip: held };
        }
      }
    }
    return found;
  };
  const [first, second] = [best(a, 1), best(b, -1)];
  if (first.grip < PAIR_GRIP_LEAST || second.grip < PAIR_GRIP_LEAST) return "bare";
  return { a: { x: first.x, y: first.y }, b: { x: second.x, y: second.y } };
}

// How a clip grows and turns with its two ends. ends: where they are on the frame, in project pixels, at frames of
// the project in order. At the frame `at` (the playhead's) the clip has its own size and turn, `base`; at the others
// it is as much larger as the ends are further apart, and turned as far as the line between them has turned from
// there, clockwise as drawn, going on past half a turn the way it was going. Nothing when `at` is not among them.
export function turnsOf(base: { scale: number; rotation: number }, at: number, ends: readonly { frame: number; a: Place; b: Place }[]): { frame: number; scale: number; rotation: number }[] {
  const anchor = ends.findIndex((end) => end.frame === at);
  if (anchor < 0) return [];
  const spans = ends.map(({ a, b }) => ({ length: Math.hypot(b.x - a.x, b.y - a.y), angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI }));
  if (!(spans[anchor].length > 0)) return [];
  // From one frame to the next the line turns the short way round.
  const step = (from: number, to: number) => {
    const d = spans[to].angle - spans[from].angle;
    return d - 360 * Math.round(d / 360);
  };
  const turned = new Array<number>(ends.length).fill(0);
  for (let i = anchor + 1; i < ends.length; i++) turned[i] = turned[i - 1] + step(i - 1, i);
  for (let i = anchor - 1; i >= 0; i--) turned[i] = turned[i + 1] + step(i + 1, i);
  return ends.map((end, i) => ({ frame: end.frame, scale: Math.max(0.01, (base.scale * spans[i].length) / spans[anchor].length), rotation: base.rotation + turned[i] }));
}

// Where a clip goes at each frame to stay on the background as the camera moves. path: how far the camera has moved
// the picture at frames of the project, in shares of the video's own picture (any frame may be its nothing). The
// clip stays where it is at the playhead, and from there moves as far as the background under it is drawn to have
// moved, times `depth`: 1 pinned to the background, below 1 lagging behind it like something far off, above 1
// running ahead of it like something near. Nothing when the playhead's frame is not in the path.
export function stuckPlaces(
  doc: TimelineDoc,
  plan: Extract<FollowPlan, { ok: true }>,
  source: { width: number; height: number } | null,
  fps: number,
  path: readonly { frame: number; dx: number; dy: number }[],
  depth: number,
): { frame: number; x: number; y: number }[] {
  const { video } = plan;
  const start = path.find((p) => p.frame === plan.at);
  if (!start) return [];
  // The place of the file's picture that is under the clip at the playhead.
  const under = filePlace(video, plan.at, fps, plan.u, plan.v);
  return path.map(({ frame, dx, dy }) => {
    const drawn = shownPlace(video, frame, fps, under.u + dx - start.dx, under.v + dy - start.dy);
    return { frame, ...pictureToFrame(doc, video, source, plan.u + (drawn.u - plan.u) * depth, plan.v + (drawn.v - plan.v) * depth) };
  });
}

// A value evened out by the straight line that best fits the values of the 2 × reach + 1 frames about it. In the
// middle of a run that is their plain average. Near an end, where there are too few frames on one side, as many
// more are taken from the other, and the line carries a steady change on to the end, where an average would pull
// the end towards the middle.
function lineAt(points: readonly { at: number; value: number }[], i: number, reach: number): number {
  const [first, last] = [points[0].at, points[points.length - 1].at];
  const from = Math.max(first, Math.min(points[i].at - reach, last - 2 * reach));
  const to = Math.min(last, from + 2 * reach);
  let n = 0;
  let st = 0;
  let sv = 0;
  let stt = 0;
  let stv = 0;
  const add = (j: number) => {
    const t = points[j].at - points[i].at;
    n++;
    st += t;
    sv += points[j].value;
    stt += t * t;
    stv += t * points[j].value;
  };
  for (let j = i; j >= 0 && points[j].at >= from; j--) add(j);
  for (let j = i + 1; j < points.length && points[j].at <= to; j++) add(j);
  const spread = n * stt - st * st;
  return spread === 0 ? sv / n : (sv * stt - st * stv) / spread;
}

// What was found at frames of the project, as what the clip gets at its own frames, counted from its start and in
// order: a frame given twice counts once, and frames the clip is not on are left out.
function ownFrames<T extends { frame: number }>(follower: Pick<Clip, "start" | "duration">, found: readonly T[]): (T & { at: number })[] {
  const byFrame = new Map<number, T & { at: number }>();
  for (const point of found) {
    const at = Math.round(point.frame) - follower.start;
    if (at < 0 || at >= follower.duration || byFrame.has(at)) continue;
    byFrame.set(at, { ...point, at });
  }
  return [...byFrame.values()].sort((a, b) => a.at - b.at);
}

// The edit that makes a clip follow: x and y keyframes through the places found, as few as keep the path (no more
// than a clip may hold), in place of any it had. found: where the thing is on the frame (0 to 1 each way) at frames
// of the project, in any order; a frame given twice counts once. [] with fewer than two frames to go by.
// turns: the clip's size and turn at frames of the project (turnsOf), when it is to grow and turn with the thing
// too. With two frames of them or more it also gets scale and rotation keyframes, in place of any it had; with
// fewer, or none given, its size and turn are left as they are.
// how: a path that is to be kept as it was read (the camera's own, whose every jolt the clip must share) is given
// smooth 0 and a closer tolerance; without it, the path is evened out as a thing followed needs.
export function followOps(
  follower: Pick<Clip, "id" | "start" | "duration">,
  found: readonly { frame: number; x: number; y: number }[],
  turns: readonly { frame: number; scale: number; rotation: number }[] = [],
  how: { smooth?: number; tolerance?: number } = {},
): OpInput[] {
  const smooth = how.smooth ?? SMOOTH;
  const raw = ownFrames(follower, found);
  if (raw.length < 2) return [];
  // A place is found to about a pixel of a small frame, so the path found trembles a little around the true one, and
  // a clip on it would visibly shake. Each point is evened out with the frames just before and just after it, as
  // many on one side as on the other, so the ends stay where they were found and a straight path stays straight.
  const points = raw.map((point, i) => {
    let reach = 0;
    while (reach < smooth && i - reach - 1 >= 0 && i + reach + 1 < raw.length && raw[i - reach - 1].at === point.at - reach - 1 && raw[i + reach + 1].at === point.at + reach + 1) reach++;
    const near = raw.slice(i - reach, i + reach + 1);
    return { at: point.at, x: near.reduce((sum, p) => sum + p.x, 0) / near.length, y: near.reduce((sum, p) => sum + p.y, 0) / near.length };
  });
  const kept = thinTo(points, LIMITS.keyframesPerProperty, how.tolerance ?? FOLLOW_TOLERANCE);
  const round = (value: number, places = 4) => Math.round(value * 10 ** places) / 10 ** places + 0; // + 0: never −0
  const keyframes: Record<string, { at: number; value: number }[]> = { x: kept.map((p) => ({ at: p.at, value: round(p.x) })), y: kept.map((p) => ({ at: p.at, value: round(p.y) })) };
  const turned = ownFrames(follower, turns);
  if (turned.length >= 2) {
    const sizes = turned.map((p) => ({ at: p.at, value: p.scale }));
    const angles = turned.map((p) => ({ at: p.at, value: p.rotation }));
    // Thinned as one path, each measured by what it may be off: a size as a share of the first, a turn in degrees.
    const even = turned.map((p, i) => {
      const [scale, rotation] = [Math.max(0.01, lineAt(sizes, i, PAIR_SMOOTH)), lineAt(angles, i, PAIR_SMOOTH)];
      return { at: p.at, scale, rotation, x: scale / turned[0].scale, y: (rotation * FOLLOW_SIZE_TOLERANCE) / FOLLOW_TURN_TOLERANCE };
    });
    const few = thinTo(even, LIMITS.keyframesPerProperty, FOLLOW_SIZE_TOLERANCE);
    keyframes.scale = few.map((p) => ({ at: p.at, value: round(p.scale) }));
    keyframes.rotation = few.map((p) => ({ at: p.at, value: round(p.rotation, 2) }));
  }
  return [{ op: "update_clip", clipId: follower.id, patch: { keyframes } }];
}
