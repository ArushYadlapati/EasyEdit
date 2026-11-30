import { footage, isSpeedKeyed, speedAt, speedRange, type Clocked } from "./time-map";
import type { MediaClip } from "./types";

// A video clip's speed is signed. Above 0 it plays forward at that rate. Below 0 it plays backward, and `in` is then
// the frame of its file it shows first, the latest one it uses. At 0 it holds the one frame at `in` for its whole
// length (a freeze frame). Audio and image clips only run forward. A clip that plays backward or holds has no sound.
// A clip that plays forward may have its speed keyed instead (keyframes.speed): it then changes along the clip, and
// how much of its file the clip uses is the footage under that curve (time-map.ts).

type Timed = Pick<MediaClip, "in" | "duration" | "speed"> & Pick<Clocked, "keyframes">;

export function isHeld(clip: Pick<MediaClip, "speed">): boolean {
  return clip.speed === 0;
}

export function isReversed(clip: Pick<MediaClip, "speed">): boolean {
  return clip.speed < 0;
}

// Whether a clip is slow motion: it plays forward, slower than recorded, so it shows each frame of its file for more
// than one of the project's. A clip whose speed is keyed is slow motion when it is that slow anywhere along itself.
export function isSlowed(clip: Pick<MediaClip, "speed" | "duration"> & Pick<Clocked, "keyframes">): boolean {
  if (isSpeedKeyed(clip)) return speedRange({ ...clip, in: 0 }).min < 1;
  return clip.speed > 0 && clip.speed < 1;
}

// Whether a clip's pictures are mixed from two frames of its file: a video with smooth slow motion on, while it is
// slow motion. At any other speed the switch waits and changes nothing. The preview, Save frame, thumbnails and the
// export all ask here, so they blend the same clips.
export function blendsFrames(clip: Pick<MediaClip, "type" | "speed" | "duration" | "frameBlend"> & Pick<Clocked, "keyframes">): boolean {
  return clip.type === "video" && clip.frameBlend === true && isSlowed(clip);
}

// Whether a clip plays slower than recorded on one timeline frame: forward, and below as recorded there. A clip with
// one speed is that on every frame or on none; a ramp only along its slow stretches. The drawing mixes a smoothed
// clip's two frames only on such a frame (compositor.ts), so a ramp's fast stretches show one frame of the file at a
// time, as they would with the switch off.
export function slowAt(clip: Clocked & { start: number }, frame: number): boolean {
  const speed = speedAt(clip, frame - clip.start);
  return speed > 0 && speed < 1;
}

// The frames of its file a clip uses: `from` is the earliest, `to` the one after the latest.
export function sourceRange(clip: Timed): { from: number; to: number } {
  if (clip.speed === 0) return { from: clip.in, to: clip.in + 1 };
  const end = clip.in + Math.round(footage(clip, 0, clip.duration));
  return clip.speed > 0 ? { from: clip.in, to: end } : { from: end + 1, to: clip.in + 1 };
}

// Whether a clip stays inside a file that is `frames` long. No frame over is allowed at any speed.
export function fitsMedia(clip: Timed, frames: number): boolean {
  const { from, to } = sourceRange(clip);
  return from >= 0 && to <= frames;
}

// The same frames played the other way round: the `in` and speed to give the clip. Null for a clip that holds one
// frame, which has no way round, and for one whose speed is keyed, which only plays forward.
export function reversedTiming(clip: Timed): { in: number; speed: number } | null {
  if (clip.speed === 0 || isSpeedKeyed(clip)) return null;
  const { from, to } = sourceRange(clip);
  return { in: Math.max(0, clip.speed > 0 ? Math.max(from, to - 1) : from), speed: -clip.speed };
}
