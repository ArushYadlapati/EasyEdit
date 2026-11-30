import { RING_SECONDS_MAX, isPlainFx, type FxSettings } from "@/lib/audio/clean-dsp";
import { carriesOn, clipFadeAt, fxOf, gainAt, panOf, playsInPreview, ringOf } from "@/lib/render/clip-sound";
import { tailAt } from "@/lib/render/compositor";
import { nestSpans } from "@/lib/render/nest-spans";
import { sourceSeconds } from "@/lib/render/source-time";
import type { MediaClip, TimelineDoc, Track } from "@/lib/timeline";
import { expandNests, nestFrame } from "@/lib/timeline/nest";
import { blendsFrames } from "@/lib/timeline/speed";
import { rateAt } from "@/lib/timeline/time-map";

// What the preview's media should be doing at a frame: which clips show and sound, at what moment of their media,
// how fast and how loud. Pure, so the pool that drives the browser's elements only has to follow it.

// volume: the gain the clip should sound at right now, its fades counted in. 1 is as recorded, and it can be more.

// pan: where the clip's sound sits between left (−1) and right (1), given only when it is not where it was recorded.
// fx: the clip's sound clean-up, given only when some of it is on.
// blend: a video whose slow motion is smoothed, given only then: its picture is the frame of its file shown at
// `seconds` mixed with the one after it, which the pool reads for itself beside the playing element. Not given while
// the preview plays backward: the pool's reader walks a file forward and would start over on every frame, so the
// clip is drawn from its element until the playhead stops or turns round.
export type MediaWant = { clipId: string; assetId: string; type: "video" | "image" | "audio"; seconds: number; rate: number; volume: number; pan?: number; fx?: FxSettings; blend?: true };

export const MIN_ELEMENT_RATE = 0.0625; // Edge throws when playbackRate is set outside these two
export const MAX_ELEMENT_RATE = 16;
export const PRELOAD_SECONDS = 2;
export const DRIFT_SECONDS = 0.1; // while playing, an element this far off is moved
export const STILL_SECONDS = 0.02; // while paused

const under = (clip: MediaClip, frame: number) => clip.start <= frame && frame < clip.start + clip.duration;

// What should be showing and sounding at this frame. A clip that cannot play at the browser's rate stands still and
// is moved to each frame instead, silent: backward, paused, or too slow or too fast for the element. A clip whose
// speed is keyed plays at the rate its curve has on this frame, so its rate changes from frame to frame. Under a
// crossfade the outgoing clip plays on past its out point, silent, listed right before the clip fading in over it. A
// nest's clip that the nest draws there as an outgoing clip, where its cut has the clip ended or left out (nestSpans),
// plays on silent too, listed after the rest.
export function mediaWants(doc: TimelineDoc, frame: number, play: { playing: boolean; rate: number }): MediaWant[] {
  const wants: MediaWant[] = [];
  // at: the frame of the clip's own timeline: the project's, or for a nest's clip read whole, the nest's.
  const want = (track: Track, clip: MediaClip, silent: boolean, at = frame): MediaWant => {
    const product = play.rate * rateAt(clip, at - clip.start);
    const rate = play.playing && product >= MIN_ELEMENT_RATE && product <= MAX_ELEMENT_RATE ? product : 0;
    return {
      clipId: clip.id,
      assetId: clip.assetId,
      type: clip.type,
      seconds: sourceSeconds(clip, at, doc.fps),
      rate,
      volume: rate === 0 || silent ? 0 : gainAt(track, clip, at) * clipFadeAt(clip, at),
      ...(panOf(clip) !== 0 && { pan: panOf(clip) }),
      ...(fxOf(clip) && { fx: fxOf(clip)! }),
      ...(blendsFrames(clip) && !(play.playing && play.rate < 0) && { blend: true as const }),
    };
  };
  // A nest's clips play as clips of their own, where the nest plays them.
  for (const track of expandNests(doc).tracks) {
    for (const clip of track.clips) {
      if (!playsInPreview(track, clip) || !under(clip, frame)) continue;
      const tail = tailAt(track, clip, frame);
      if (tail && (tail.type === "video" || tail.type === "image")) wants.push(want(track, tail, true));
      wants.push(want(track, clip, false));
    }
  }
  const spans = nestSpans(doc);
  if (spans.size === 0) return wants;
  const listed = new Set(wants.map((w) => w.clipId));
  for (const span of spans.values()) {
    if (frame < span.from || frame >= span.to || listed.has(span.clip.id)) continue;
    wants.push(want(span.track, span.clip, true, nestFrame(span.nest, frame)));
  }
  return wants;
}

// A clip's sound settings for an element that stands still under the playhead (paused, scrubbed, at a speed it cannot
// play, or waiting to start): its clean-up as it is, but no echo or reverb, which would only go on working on
// silence. They are given back when it plays, starting empty, as an element just started would. Null when nothing is
// left on.
export function stillFx(fx: FxSettings | null): FxSettings | null {
  if (!fx || (!(fx.echo > 0) && !(fx.reverb > 0))) return fx;
  const still = { ...fx, echo: 0, reverb: 0 };
  return isPlainFx(still) ? null : still;
}

// A clip that has ended while its echo or reverb still rings: its element stands still, silent, and its line into the
// mix is kept at the gain the clip ended at, so what rings on is heard. volume, pan and fx as in a MediaWant.
export type Ringing = { clipId: string; volume: number; pan?: number; fx: FxSettings };

// The clips after this one on its track that carry its sound on with no break, in order, as the export joins them
// into one voice with it: the same file picking up where it left off (carriesOn). Empty when the next clip does not.
function carriedOnBy(track: Track, clip: MediaClip): MediaClip[] {
  const run: MediaClip[] = [];
  for (let last = clip; ; ) {
    const end = last.start + last.duration;
    const next = track.clips.find((c): c is MediaClip => c.start === end && playsInPreview(track, c) && c.assetId === last.assetId && carriesOn(last, c));
    if (!next) return run;
    run.push(next);
    last = next;
  }
}

// The clips that ring on at this frame: while playing forward, for as long after a clip's end as its echo and reverb
// ring (ringOf, the export's rule), counted at the speed the playhead moves, under the gain the export gives the ring.
// Only a clip that was heard as it ended rings: on a muted track, at a speed the browser cannot play on its last frame
// (a keyed speed's there, as mediaWants played it), or turned down to nothing, none does. Where the next clips carry
// the sound on, the export plays them and this one as one voice: the ring is then taken down by a fade out on the
// last of them, as the rest of that voice is, and ends with it.
export function ringingAt(doc: TimelineDoc, frame: number, play: { playing: boolean; rate: number }): Ringing[] {
  if (!play.playing || !(play.rate > 0)) return [];
  const rings: Ringing[] = [];
  for (const track of expandNests(doc).tracks) {
    for (const clip of track.clips) {
      if (!playsInPreview(track, clip)) continue;
      const end = clip.start + clip.duration;
      // The time first: a clip that has not ended, or ended longer ago than any ring lasts, is passed over unread.
      if (frame < end || frame >= end + RING_SECONDS_MAX * doc.fps * play.rate) continue;
      const seconds = ringOf(clip);
      if (seconds === 0 || frame >= end + seconds * doc.fps * play.rate) continue;
      const product = play.rate * rateAt(clip, clip.duration - 1);
      if (product < MIN_ELEMENT_RATE || product > MAX_ELEMENT_RATE) continue;
      let fade = 1;
      const run = carriedOnBy(track, clip);
      if (run.length > 0) {
        const last = run[run.length - 1];
        const piece = run.find((next) => under(next, frame));
        if (piece) fade = clipFadeAt(piece, frame);
        else if (ringOf(last) === 0) continue; // the run has ended, faded out, and rings for none
      }
      const volume = gainAt(track, clip, end) * fade;
      if (volume === 0) continue;
      rings.push({ clipId: clip.id, volume, ...(panOf(clip) !== 0 && { pan: panOf(clip) }), fx: fxOf(clip)! });
    }
  }
  return rings;
}

// The assets of the clips under the frame or starting within PRELOAD_SECONDS of it, each once, in document order.
export function upcomingAssetIds(doc: TimelineDoc, frame: number): string[] {
  const ahead = frame + PRELOAD_SECONDS * doc.fps;
  const ids = new Set<string>();
  for (const track of expandNests(doc).tracks) {
    for (const clip of track.clips) {
      if (playsInPreview(track, clip) && clip.start <= ahead && frame < clip.start + clip.duration) ids.add(clip.assetId);
    }
  }
  // And a nest's picture that is drawn as an outgoing clip past the part of it the nest plays.
  for (const span of nestSpans(doc).values()) {
    if (span.from <= ahead && frame < span.to) ids.add(span.clip.assetId);
  }
  return [...ids];
}

// Whether an element that is at elementSeconds should be moved to the wanted moment.
export function needsSeek(elementSeconds: number, want: MediaWant): boolean {
  return Math.abs(elementSeconds - want.seconds) > (want.rate > 0 ? DRIFT_SECONDS : STILL_SECONDS);
}
