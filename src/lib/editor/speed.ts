import { effectiveTransform, fitsMedia, reversedTiming, type Keyframe, type MediaClip, type OpInput, type TimelineDoc, type Track } from "@/lib/timeline";
import { ADJUST_KEYS, ADJUST_LIMITS, type AdjustKey } from "@/lib/timeline/adjust";
import { adjustAt, isKeyframed, keyframeAt, maskAt, setKeyframe, tiltAt } from "@/lib/timeline/keyframes";
import { footage, sourceFrameAt, speedKeys } from "@/lib/timeline/time-map";
import { ownTilt } from "./keyframe-edit";
import { trimBounds, trimReach } from "./media-clips";

// Pure builders for the commands that change how fast and which way a clip plays. Each returns ops and never touches
// the store.

export const SPEED_MIN = 0.1; // the rates the Speed field takes: a tenth of as recorded to sixteen times
export const SPEED_MAX = 16; // past this the preview and the export play no sound
export const FREEZE_SECONDS = 2; // how long a new freeze frame holds

// A clip whose speed can be set: a video or an audio clip. An image has no speed to hear or see.
export function hasSpeed(clip: { type: string }): clip is MediaClip {
  return clip.type === "video" || clip.type === "audio";
}

// How fast a clip plays, whichever way: 1 is as recorded, 0 a held frame.
export function rateOf(clip: Pick<MediaClip, "speed">): number {
  return Math.abs(clip.speed);
}

// "2× faster", "Half speed", "Normal speed": the rate in words, beside the Speed field.
export function rateLabel(rate: number): string {
  if (rate === 0) return "Holds one frame";
  if (rate === 1) return "Normal speed";
  const times = (n: number) => String(Number(n.toFixed(2)));
  return rate > 1 ? `${times(rate)}× faster` : `${times(1 / rate)}× slower`;
}

// What a clip that does not play as recorded says on the timeline: "2×", "0.5×", "Reverse", "Reverse 2×", "Hold".
export function speedBadge(speed: number): string {
  if (speed === 0) return "Hold";
  const times = `${Number(Math.abs(speed).toFixed(2))}×`;
  if (speed > 0) return times;
  return speed === -1 ? "Reverse" : `Reverse ${times}`;
}

// What a clip whose speed changes as it plays says on the timeline, where a clip with one speed says how fast.
export const RAMP_BADGE = "Ramp";

// The frames between a clip's start and the next clip on its track: how long it can get. Infinity with none after it.
export function roomAfter(track: Track, clip: { id: string; start: number }): number {
  const next = Math.min(Infinity, ...track.clips.filter((c) => c.id !== clip.id && c.start > clip.start).map((c) => c.start));
  return next - clip.start;
}

// Sets how fast a clip plays, keeping its way round and the footage it shows: at twice the speed it is half as long.
// It never grows into the clip after it (room) or past its media (lengthFrames, when known), so slowing a clip down
// with no room shows less of its footage. A held frame keeps its length. Null for a rate that is no number or a clip
// with no speed; [] when nothing changes.
export function speedOps(clip: MediaClip, rate: number, room: number, lengthFrames?: number): OpInput[] | null {
  if (!hasSpeed(clip) || !Number.isFinite(rate)) return null;
  const next = Math.min(SPEED_MAX, Math.max(SPEED_MIN, Math.round(rate * 100) / 100));
  const speed = clip.speed < 0 ? -next : next;
  if (speed === clip.speed) return [];
  const wanted = clip.speed === 0 ? clip.duration : Math.max(1, Math.round(Math.abs(Math.round(clip.duration * clip.speed)) / next));
  const mediaEnd = trimBounds({ ...clip, speed }, lengthFrames)?.maxEnd;
  const longest = Math.min(room, mediaEnd === undefined ? Infinity : mediaEnd - clip.start);
  const duration = Math.max(1, Math.min(wanted, longest));
  const setSpeed: OpInput = { op: "update_clip", clipId: clip.id, patch: { speed } };
  if (duration === clip.duration) return [setSpeed];
  const trim: OpInput = { op: "trim_clip", clipId: clip.id, edge: "end", to: clip.start + duration };
  // A shorter clip is trimmed first and a longer one sped first, so the clip fits its media after each step, and
  // after each step of the undo too.
  return duration < clip.duration ? [trim, setSpeed] : [setSpeed, trim];
}

// A change made by hand to a clip's speed keyframes (or to its speed, when the last keyframe goes) keeps the clip's
// length, so a faster curve plays more of its file. Where the changed clip would play past the end of its file, it
// is first cut back to end where the file does, so the change is always one the server takes. ops: the change, for
// `clip` as it is now. Any other ops, a clip with no speed, or an unknown length come back as they are; [] when
// not even one frame of the changed clip would fit.
export function fitSpeedOps(clip: MediaClip, ops: OpInput[], lengthFrames: number | undefined): OpInput[] {
  if (!hasSpeed(clip) || lengthFrames === undefined) return ops;
  const change = ops.find((op) => op.op === "update_clip" && op.clipId === clip.id && speedPatch(op.patch) !== null);
  const patch = change && change.op === "update_clip" ? speedPatch(change.patch) : null;
  if (!patch) return ops;
  const next: MediaClip = { ...clip, speed: patch.speed ?? clip.speed, keyframes: { ...clip.keyframes, ...(patch.keys && { speed: patch.keys }) } };
  if (next.speed <= 0 || fitsMedia(next, lengthFrames)) return ops;
  const longest = trimReach(next, lengthFrames)?.longest ?? 0;
  if (longest < 1) return [];
  return [{ op: "trim_clip", clipId: clip.id, edge: "end", to: clip.start + Math.min(clip.duration, longest) }, ...ops];
}

// The part of an update_clip patch that changes how fast its clip plays: a new speed, new speed keyframes, or both.
function speedPatch(patch: Record<string, unknown>): { speed?: number; keys?: Keyframe[] } | null {
  const keyframes = patch.keyframes as { speed?: Keyframe[] } | undefined;
  const keys = keyframes && typeof keyframes === "object" && Array.isArray(keyframes.speed) ? keyframes.speed : undefined;
  const speed = typeof patch.speed === "number" ? patch.speed : undefined;
  return keys === undefined && speed === undefined ? null : { ...(speed !== undefined && { speed }), ...(keys && { keys }) };
}

// Sets a keyed speed at a timeline frame of the clip: a keyframe there, as the Speed field does while the clip's
// speed is keyed. The rate is kept to two places and inside what a speed may be; the clip keeps its length (see
// fitSpeedOps). Null for a rate that is no number or a clip whose speed is not keyed; [] when nothing changes.
export function speedKeyOps(clip: MediaClip, frame: number, rate: number, lengthFrames?: number): OpInput[] | null {
  const keys = speedKeys(clip);
  if (!hasSpeed(clip) || !keys || !Number.isFinite(rate)) return null;
  const value = Math.min(SPEED_MAX, Math.max(SPEED_MIN, Math.round(rate * 100) / 100));
  const at = frame - clip.start;
  if (keyframeAt(clip, "speed", at)?.value === value) return [];
  return fitSpeedOps(clip, [{ op: "update_clip", clipId: clip.id, patch: { keyframes: { speed: setKeyframe(keys, at, value) } } }], lengthFrames);
}

type Found = { track: Track; clip: MediaClip };

function videosOf(doc: TimelineDoc, clipIds: string[]): Found[] {
  const wanted = new Set(clipIds);
  return doc.tracks.flatMap((track) =>
    track.locked ? [] : track.clips.flatMap((clip) => (wanted.has(clip.id) && clip.type === "video" ? [{ track, clip }] : [])),
  );
}

// Turns each selected video clip round: the same frames, last to first, and back again on a clip that already plays
// backward. A held frame and a clip on a locked track are left out.
export function reverseOps(doc: TimelineDoc, clipIds: string[]): OpInput[] {
  return videosOf(doc, clipIds).flatMap(({ clip }): OpInput[] => {
    const timing = reversedTiming(clip);
    return timing ? [{ op: "update_clip", clipId: clip.id, patch: timing }] : [];
  });
}

export type Frozen = { ok: true; ops: OpInput[]; clipId: string } | { ok: false };

// What a held frame takes from its clip to look as the clip does at that frame, of what the clip has: its colours,
// those it keys at their value there (held to what each may be, as a shaped curve can carry one past), its grade, how
// it mixes with what is under it, its green screen, its mask, keyed parts at their value there, its corners, its
// steadying, which is read at the frame of the file the hold shows, and its motion blur, which blurs a still clip only
// where a camera moves it, as it blurs the frames either side.
function heldLook(clip: MediaClip, frame: number): Partial<MediaClip> {
  const keyed = ADJUST_KEYS.filter((key) => isKeyframed(clip, key));
  const now = adjustAt(clip, frame);
  const within = (key: AdjustKey) => Math.min(ADJUST_LIMITS[key].max, Math.max(ADJUST_LIMITS[key].min, now[key]));
  const adjust = clip.adjust || keyed.length > 0 ? { ...clip.adjust, ...Object.fromEntries(keyed.map((key) => [key, within(key)])) } : null;
  const mask = maskAt(clip, frame);
  return {
    ...(adjust && { adjust }),
    ...(clip.grade && { grade: structuredClone(clip.grade) }),
    ...(clip.blend && { blend: clip.blend }),
    ...(clip.chroma && { chroma: { ...clip.chroma } }),
    ...(mask && { mask: { ...mask } }),
    ...(clip.rounding !== undefined && { rounding: clip.rounding }),
    ...(clip.steady && { steady: { ...clip.steady } }),
    ...(clip.motionBlur !== undefined && { motionBlur: clip.motionBlur }),
  };
}

// Holds the frame under the playhead: the selected video clip there is cut at the playhead and a clip that holds that
// frame for FREEZE_SECONDS goes in at the cut, pushing what follows on its track later. The held clip looks as the
// clip does on that frame, keyframes counted in. Not ok when no selected video clip on an unlocked track is under the
// playhead, or the one there already holds a frame.
export function freezeFrameOps(doc: TimelineDoc, clipIds: string[], playhead: number, genId: () => string): Frozen {
  const under = videosOf(doc, clipIds).find(({ clip }) => clip.start <= playhead && playhead < clip.start + clip.duration && clip.speed !== 0);
  if (!under) return { ok: false };
  const { track, clip } = under;
  const at = playhead - clip.start;
  const clipId = genId();
  const turned = tiltAt(clip, playhead);
  const tilt = turned.x !== 0 || turned.y !== 0 ? ownTilt(turned.x, turned.y, turned.perspective) : null;
  const held: OpInput = {
    op: "add_clip",
    trackId: track.id,
    ripple: true,
    clip: {
      id: clipId,
      type: "video",
      assetId: clip.assetId,
      start: playhead,
      duration: Math.max(1, Math.round(FREEZE_SECONDS * doc.fps)),
      in: Math.max(0, Math.floor(sourceFrameAt(clip, playhead))),
      speed: 0,
      volume: clip.volume,
      transform: structuredClone(effectiveTransform(clip, playhead)),
      // As near a camera as the clip, so a camera moves the held frame as it moves the frames either side.
      ...(clip.depth !== undefined && { depth: clip.depth }),
      // Turned in depth as the clip is at that moment (keyframes counted in, as for its place), so a tilted shot's
      // held frame does not go flat. A clip flat there gives it none.
      ...(tilt && { tilt }),
      ...heldLook(clip, playhead),
    },
  };
  const ops: OpInput[] = at > 0 ? [{ op: "split_clip", clipId: clip.id, at: playhead, newClipId: genId() }, held] : [held];
  return { ok: true, ops, clipId };
}

// Whether any of these clips is a video on an unlocked track: one that could be turned round or frozen.
export function hasVideo(doc: TimelineDoc, clipIds: string[]): boolean {
  return videosOf(doc, clipIds).length > 0;
}

// Whether any of these clips is a video on an unlocked track whose speed is keyed: one Reverse leaves as it is, since
// a speed curve only plays forward.
export function hasRampedVideo(doc: TimelineDoc, clipIds: string[]): boolean {
  return videosOf(doc, clipIds).some(({ clip }) => speedKeys(clip) !== null);
}

// Speed ramps: a clip that changes speed as it plays. Its speed is keyed (keyframes.speed, which take the place of
// the clip's own speed), so a ramp is one clip: a preset writes the keyframes, and each one's speed, time and curve
// can then be changed by hand in the Effects tab. Ramps made before speed could be keyed are rows of short clips,
// each at its own speed; those are ordinary clips and stay as they are.

// How fast each part of the clip plays, as a multiple of its own speed, at share p (0 to 1) of the way through its
// footage. points: the shares of the footage where the speed turns, which is where the keyframes go.
export type RampId = "speed_up" | "slow_down" | "hero" | "bullet" | "flash_in" | "flash_out";
const smooth = (p: number) => p * p * (3 - 2 * p);
const between = (a: number, b: number, p: number) => a + (b - a) * smooth(Math.min(1, Math.max(0, p)));
export const RAMPS: readonly { id: RampId; label: string; says: string; points: readonly number[]; at(p: number): number }[] = [
  { id: "speed_up", label: "Speed up", says: "Starts as it is and ends three times as fast.", points: [0, 1], at: (p) => between(1, 3, p) },
  { id: "slow_down", label: "Slow down", says: "Starts as it is and ends at a third of the speed.", points: [0, 1], at: (p) => between(1, 1 / 3, p) },
  { id: "hero", label: "Fast, slow, fast", says: "Starts fast, slows to under half speed in the middle, then speeds up again.", points: [0, 0.5, 1], at: (p) => between(0.4, 2.5, Math.abs(p - 0.5) * 2) },
  { id: "bullet", label: "Slow-motion moment", says: "Plays as it is, with a moment at a quarter of the speed in the middle.", points: [0, 0.2, 0.4, 0.6, 0.8, 1], at: (p) => between(0.25, 1, (Math.abs(p - 0.5) - 0.1) / 0.2) },
  { id: "flash_in", label: "Fast start", says: "Starts four times as fast and settles to as it is a third of the way in.", points: [0, 0.35, 1], at: (p) => between(4, 1, p / 0.35) },
  { id: "flash_out", label: "Fast finish", says: "Plays as it is, then speeds up to four times as fast over the last third.", points: [0, 0.65, 1], at: (p) => between(1, 4, (p - 0.65) / 0.35) },
];

// The least footage a ramp needs, in frames: a few for each change of speed.
export const RAMP_MIN_FOOTAGE = 6;

export type Ramped = { ok: true; ops: OpInput[]; clipIds: string[] } | { ok: false; why: "not-a-clip" | "too-short" };

const twoPlaces = (speed: number) => Math.min(SPEED_MAX, Math.max(SPEED_MIN, Math.round(speed * 100) / 100));

// The frames of footage a clip plays, rounded as the engine rounds them.
const usedBy = (clip: MediaClip) => Math.round(footage(clip, 0, clip.duration));

// The clip as long as `used` frames of its footage last along its speed curve, or at its one speed: the longest it
// can be without playing a frame more.
function lasting(clip: MediaClip, used: number): number {
  return trimReach(clip, clip.in + used)?.longest ?? clip.duration;
}

// The ops that set a clip's speed keyframes (none: its one speed again), make it `duration` long and move every
// later clip on its track by the difference, so nothing is covered and no gap is left. Longer: what follows makes
// room first, the last clip going first. Shorter: the clip shrinks, then what follows closes up.
function retimeOps(track: Track, clip: MediaClip, keys: Keyframe[], duration: number): OpInput[] {
  const by = duration - clip.duration;
  const later = track.clips.filter((c) => c.id !== clip.id && c.start >= clip.start + clip.duration).sort((a, b) => a.start - b.start);
  const shift = (order: typeof later): OpInput[] => order.map((c) => ({ op: "move_clip", clipId: c.id, start: c.start + by }));
  const key: OpInput = { op: "update_clip", clipId: clip.id, patch: { keyframes: { speed: keys } } };
  const trim: OpInput = { op: "trim_clip", clipId: clip.id, edge: "end", to: clip.start + duration };
  if (by > 0) return [...shift([...later].reverse()), key, trim];
  return by < 0 ? [trim, key, ...shift(later)] : [key];
}

// The speed keyframes a ramp gives a clip that plays `used` frames of footage at `base` times as recorded: one at
// each of the ramp's points, at the frame of the clip where it has played that share of its footage, easing in and
// out to the next where the speed changes. An eased change of speed plays its footage at the mean of its two speeds,
// so each stretch lasts its footage over that mean. Null when the footage is too short to tell the points apart.
function rampKeys(ramp: (typeof RAMPS)[number], base: number, used: number): Keyframe[] | null {
  const values = ramp.points.map((p) => twoPlaces(base * ramp.at(p)));
  const keys: Keyframe[] = [];
  let time = 0;
  ramp.points.forEach((p, i) => {
    if (i > 0) time += ((p - ramp.points[i - 1]) * used) / ((values[i - 1] + values[i]) / 2);
    keys.push({ at: Math.round(time), value: values[i], ...(i + 1 < values.length && values[i + 1] !== values[i] && { ease: "ease_in_out" as const }) });
  });
  return keys.every((k, i) => i === 0 || k.at > keys[i - 1].at) ? keys : null;
}

// The ops that turn one forward video or audio clip into a ramp: its speed keyed along the ramp, the clip made as
// long as its footage lasts along that curve, and every later clip on its track moved by the difference. It starts
// on the same frame of its file and never plays past the frame it ended on; a ramp that ends fast can stop short of
// that frame by less than its last frame's worth of footage, since the clip ends on a whole frame (at 4× up to 3 file
// frames). A clip that already has a ramp gets the new one in its place.
export function rampOps(doc: TimelineDoc, clipId: string, rampId: RampId): Ramped {
  const track = doc.tracks.find((t) => t.clips.some((c) => c.id === clipId));
  const clip = track?.clips.find((c) => c.id === clipId);
  const ramp = RAMPS.find((r) => r.id === rampId);
  if (!track || track.locked || !clip || !ramp || !hasSpeed(clip) || clip.speed <= 0) return { ok: false, why: "not-a-clip" };
  const used = usedBy(clip);
  const keys = used < RAMP_MIN_FOOTAGE ? null : rampKeys(ramp, clip.speed, used);
  if (!keys) return { ok: false, why: "too-short" };
  // As long as it takes to play all of its footage, and no longer: where a slow ending leaves several lengths that
  // round to the same footage, the shortest of them.
  const keyed: MediaClip = { ...clip, keyframes: { ...clip.keyframes, speed: keys } };
  let duration = lasting(keyed, used);
  while (duration > 2 && Math.round(footage(keyed, 0, duration - 1)) === used) duration--;
  if (duration < 2) return { ok: false, why: "too-short" };
  return { ok: true, ops: retimeOps(track, clip, keys, duration), clipIds: [clip.id] };
}

export type Unramped = { ok: true; ops: OpInput[] } | { ok: false; why: "locked" | "not-ramped" };

// The ops that take a clip's ramp off: its speed keyframes go, it plays at its own speed again, and it is made as
// long as the same footage lasts at that speed, with every later clip on its track moved by the difference. Not ok
// for a clip with no ramp (or no clip) and for one on a locked track, with which it is.
export function removeRampOps(doc: TimelineDoc, clipId: string): Unramped {
  const track = doc.tracks.find((t) => t.clips.some((c) => c.id === clipId));
  const clip = track?.clips.find((c) => c.id === clipId);
  if (!track || !clip || !hasSpeed(clip) || !speedKeys(clip)) return { ok: false, why: "not-ramped" };
  if (track.locked) return { ok: false, why: "locked" };
  const plain: MediaClip = { ...clip, keyframes: { ...clip.keyframes, speed: [] } };
  return { ok: true, ops: retimeOps(track, clip, [], Math.max(1, lasting(plain, usedBy(clip)))) };
}
