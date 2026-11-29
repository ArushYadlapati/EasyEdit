// Smooth slow motion's two frames. A clip slower than recorded shows each frame of its file for more than one frame of
// the project; mixing each with the one after it, by where the moment falls between them, fills the steps in. This is
// frame blending: it fades one frame into the next and makes no new pictures, so fast movement shows as a double
// image. Which frames, and how much of each, is worked out here for the export, Save frame, thumbnails and the
// preview alike. Worker-safe; T is whatever holds a picture.
import type { ResolvedSource } from "./compositor";

// One frame of a file, and the moment of the file, in seconds, it starts being shown at.
export type TimedFrame<T> = { picture: T; timestamp: number };

// What is drawn at a moment: the frame shown then, and the one after it with how far the moment is from the first to
// it (above 0, at most 1). second is null, and mix 0, when the first is drawn alone: the moment is on it, or nothing
// follows it.
export type FramePair<T> = { first: T; second: T | null; mix: number };

// A moment this near a frame's start is on it: the moment and the frame's time are worked out in different ways, and
// may differ in their last digits.
export const ON_FRAME_SECONDS = 1e-6;

// The pair for a moment, from the frame shown at it and the frame after (null: there is none).
export function pairOf<T>(shown: TimedFrame<T>, after: TimedFrame<T> | null, seconds: number): FramePair<T> {
  const alone = { first: shown.picture, second: null, mix: 0 };
  const into = seconds - shown.timestamp;
  if (!after || !(after.timestamp > shown.timestamp) || !(into > ON_FRAME_SECONDS)) return alone;
  return { first: shown.picture, second: after.picture, mix: Math.min(1, into / (after.timestamp - shown.timestamp)) };
}

// The pair for each of a clip's moments, which must not go backward, from its file's frames in order. frames: the
// file's frames from the one shown at the first moment on (an earlier start only costs the frames skipped). Two frames
// are held at a time and the next is pulled only when a moment reaches the second, so a reader that reuses two
// canvases never draws over one still being mixed. A moment before the first frame shows that frame; one past the last
// shows the last. Null for each moment when the file has no frame at all. The frames are let go when this is done or
// stopped.
export async function* pairsAt<T>(frames: AsyncIterator<TimedFrame<T>>, seconds: Iterable<number>): AsyncGenerator<FramePair<T> | null, void, unknown> {
  let ended = false;
  const pull = async (): Promise<TimedFrame<T> | null> => {
    if (ended) return null;
    const got = await frames.next();
    if (!got.done) return got.value;
    ended = true;
    return null;
  };
  try {
    let shown = await pull();
    let after = shown ? await pull() : null;
    for (const moment of seconds) {
      while (after && after.timestamp - moment <= ON_FRAME_SECONDS) {
        shown = after;
        after = await pull();
      }
      yield shown ? pairOf(shown, after, moment) : null;
    }
  } finally {
    await frames.return?.();
  }
}

// A pair of decoded frames as the picture the compositor draws: the first, with the second and the mix when there is
// one to mix in.
export function pairSource<T extends CanvasImageSource & { width: number; height: number }>(pair: FramePair<T>): ResolvedSource {
  const { first, second, mix } = pair;
  return { image: first, width: first.width, height: first.height, ...(second && { next: { image: second, mix } }) };
}
