import { NO_FX, isPlainFx, type FxSettings } from "@/lib/audio/clean-dsp";
import { ringSeconds } from "@/lib/audio/ring";
import type { Clip, Keyframe, MediaClip, TimelineDoc, Track } from "@/lib/timeline";
import { isKeyframed, volumeAt } from "@/lib/timeline/keyframes";
import { expandNests } from "@/lib/timeline/nest";
import { isSpeedKeyed, speedKeys, speedRange } from "@/lib/timeline/time-map";

// Which clips the preview plays, which of them sound and how loud. The preview's media plan and the export both
// decide from here, so a file sounds like the editor. Worker-safe.

export const MIN_SOUND_SPEED = 0.0625; // the speeds a clip sounds at, both ends included; these may narrow,
export const MAX_SOUND_SPEED = 16; // never widen past the preview's element rates

// A media clip the preview plays: audio wherever it is, a video or image only on a track that is shown. This also
// decides which pictures show, so a muted track's video is still played (and drawn), silent.
export function playsInPreview(track: Track, clip: Clip): clip is MediaClip {
  if (clip.type === "audio") return true;
  return (clip.type === "video" || clip.type === "image") && !track.hidden;
}

// The clip's gain: its volume, linear, where 1 is as recorded, or the loudest its volume keyframes take it. Nothing
// for an image or text, a clip the preview does not play, or any clip on a muted track. Speed plays no part: the
// preview's rate decides that.
export function soundGain(track: Track, clip: Clip): number {
  if (!playsInPreview(track, clip) || clip.type === "image" || track.muted) return 0;
  const keys = clip.keyframes?.volume;
  return (keys && keys.length > 0 ? Math.max(...keys.map((k) => k.value)) : clip.volume) * trackGain(track);
}

// How loud the track makes its clips, on top of their own volume.
export function trackGain(track: Track): number {
  return track.volume ?? 1;
}

// A clip's sound clean-up with every part given, or null when it has none on: such a clip's sound is not processed.
export function fxOf(clip: Clip): FxSettings | null {
  if ((clip.type !== "video" && clip.type !== "audio") || !clip.sound) return null;
  const fx: FxSettings = { ...NO_FX, ...clip.sound };
  return isPlainFx(fx) ? null : fx;
}

// How long a clip goes on sounding after its end, in seconds: its echo's repeats and its reverb's room, as long as
// ringSeconds gives, while the playhead runs on. A clip that fades out has faded its echo and reverb with it, so it
// rings for none; one with neither rings for none.
export function ringOf(clip: Clip): number {
  const fx = fxOf(clip);
  if (!fx || fadeFrames(clip as MediaClip).out > 0) return 0;
  return ringSeconds(fx);
}

// Whether `next` carries on `clip`'s sound with no break: it starts on the frame `clip` ends, at the same speed, volume,
// pan and sound settings, from the in point `clip` reaches, with no volume keyframes on either and no fade at the cut.
// A speed that changes along either clip keeps the two apart. The export plays such a run as one sound, so an echo or
// a reverb rings on through it and a fade out on its last clip takes all of it down; the preview's ring follows the
// same rule. Whether the two play the same file is the caller's to say.
export function carriesOn(clip: MediaClip, next: MediaClip): boolean {
  return (
    !rampOf(clip) &&
    !rampOf(next) &&
    !isKeyframed(clip, "volume") &&
    !isKeyframed(next, "volume") &&
    panOf(clip) === panOf(next) &&
    JSON.stringify(fxOf(clip)) === JSON.stringify(fxOf(next)) &&
    fadeFrames(clip).out === 0 &&
    fadeFrames(next).in === 0 &&
    next.start === clip.start + clip.duration &&
    speedOf(next) === speedOf(clip) &&
    next.volume === clip.volume &&
    next.in === clip.in + clip.duration * speedOf(clip)
  );
}

// A clip's speed keyframes when its speed really changes along it. Keyframes that all say one speed are that speed.
export function rampOf(clip: MediaClip): Keyframe[] | null {
  const keys = speedKeys(clip);
  if (!keys) return null;
  const { min, max } = speedRange(clip);
  return min === max ? null : [...keys];
}

// The one speed a clip plays at when its speed does not change along it: its own, or the one its keyframes all say.
export function speedOf(clip: MediaClip): number {
  return speedKeys(clip) ? speedRange(clip).min : clip.speed;
}

// Where a clip's sound sits between left (−1) and right (1); 0 is as recorded.
export function panOf(clip: Clip): number {
  return clip.type === "video" || clip.type === "audio" ? (clip.pan ?? 0) : 0;
}

// A stereo sound moved towards one side, as a browser's own panner does it, so the preview and the export agree:
// towards the left, the right side is folded into the left and fades out; towards the right, the other way round.
// Returns what each output side takes of each input side.
export function panGains(pan: number): { ll: number; lr: number; rl: number; rr: number } {
  const p = Math.max(-1, Math.min(1, pan));
  if (p === 0) return { ll: 1, lr: 0, rl: 0, rr: 1 };
  const x = ((p <= 0 ? p + 1 : p) * Math.PI) / 2;
  // ll: left out from left in; lr: left out from right in; rl: right out from left in; rr: right out from right in.
  return p <= 0 ? { ll: 1, lr: Math.cos(x), rl: 0, rr: Math.sin(x) } : { ll: Math.cos(x), lr: 0, rl: Math.sin(x), rr: 1 };
}

// The clip's gain while the playhead is on `frame`: its volume there, keyframes counted in. 0 where it has no gain.
export function gainAt(track: Track, clip: Clip, frame: number): number {
  return soundGain(track, clip) === 0 ? 0 : volumeAt(clip, frame) * trackGain(track);
}

// How long the clip's fades really are, in frames: the fade in first, as much of it as the clip is long, then the
// fade out in what is left. So the two never overlap, whatever the clip was trimmed to since they were set.
export function fadeFrames(clip: Pick<MediaClip, "duration" | "fadeIn" | "fadeOut">): { in: number; out: number } {
  const fadeIn = Math.min(clip.fadeIn ?? 0, clip.duration);
  return { in: fadeIn, out: Math.min(clip.fadeOut ?? 0, clip.duration - fadeIn) };
}

// A fade's gain `t` of the way through it, 0 at silence and 1 at full: the square, which the ear takes as an even
// rise where a straight line seems to arrive all at once.
export function fadeCurve(t: number): number {
  const x = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return x * x;
}

// What the fades leave of a sound `at` units after it starts, when it is `length` long and fades over `fadeIn` at its
// start and `fadeOut` at its end, all in one unit (frames in the preview, samples in the export). 1 where neither reaches.
export function fadeGain(at: number, length: number, fadeIn: number, fadeOut: number): number {
  let gain = 1;
  if (fadeIn > 0 && at < fadeIn) gain = fadeCurve(at / fadeIn);
  if (fadeOut > 0 && at > length - fadeOut) gain *= fadeCurve((length - at) / fadeOut);
  return gain;
}

// The fades' share of a clip's gain while the playhead is on `frame`, read at the middle of the frame so the first
// frame of a fade in is already heard.
export function clipFadeAt(clip: MediaClip, frame: number): number {
  const fade = fadeFrames(clip);
  if (fade.in === 0 && fade.out === 0) return 1;
  return fadeGain(frame - clip.start + 0.5, clip.duration, fade.in, fade.out);
}

// What the export hears: nothing where the clip's gain is 0 or its speed is outside the speeds that sound. A clip
// whose volume is keyframed has only its track's gain here, and its keyframes shape it sample by sample.
export function clipSound(track: Track, clip: Clip): { gain: number } | null {
  const gain = soundGain(track, clip);
  if (gain === 0) return null;
  const media = clip as MediaClip; // a clip with a gain is a media clip
  // A keyed speed stays inside the speeds that sound (time-map.ts), whatever the clip's own speed is while it waits.
  if (!isSpeedKeyed(media) && (media.speed < MIN_SOUND_SPEED || media.speed > MAX_SOUND_SPEED)) return null;
  return { gain: isKeyframed(clip, "volume") ? trackGain(track) : gain };
}

export type SoundingClip = { track: Track; clip: MediaClip; gain: number };

// Every clip the export hears, tracks in order, each track's clips in order.
export function soundingClips(doc: TimelineDoc): SoundingClip[] {
  const sounding: SoundingClip[] = [];
  // A nest's clips sound as clips of their own, as loud as the nest and its track make them.
  for (const track of expandNests(doc).tracks) {
    for (const clip of track.clips) {
      const sound = clipSound(track, clip);
      if (sound) sounding.push({ track, clip: clip as MediaClip, gain: sound.gain });
    }
  }
  return sounding;
}
