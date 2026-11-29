import { ON_FRAME_SECONDS, pairOf, type FramePair, type TimedFrame } from "@/lib/render/frame-pairs";

// The preview's own reader of a file's frames, for a clip whose slow motion is smoothed. The playing video element
// shows one frame, whichever the browser has reached; mixing needs the frame shown at the playhead's moment and the
// one after it, exactly. So this walks the file's frames itself, keeps the few around the wanted moment, and hands
// over the pair when it holds it. Until then, and whenever it cannot keep up, the preview draws the element instead.
// Pure: what opens a walk and what is told of a new pair are passed in. T is whatever holds a picture.

export type PairReader<T> = {
  want(seconds: number): void; // the moment of the file the preview shows now
  current(): FramePair<T> | null; // the frames around that moment, when they are held; null until then
  close(): void; // lets the walk go; it reads nothing more and shows nothing more
};

// The frames kept: the two being mixed and the one after them, so that as the moment plays on the next pair is
// already there. Whatever hands the frames out may reuse a picture once it has handed out this many more.
export const PAIR_FRAMES_HELD = 3;
// A moment this far past the last frame held starts a new walk there. Nearer, the frames between are read through:
// a new walk decodes from the key frame before the moment, and a preview copy has one a second.
export const PAIR_JUMP_SECONDS = 0.5;

// open: a walk over the file's frames in order, beginning with the frame shown at the moment given (the file's first
// frame for a moment before it). onReady: the pair for the wanted moment has just arrived, so there is something new to
// draw; not told when a pair was there already as the moment moved on.
export function createPairReader<T>(open: (from: number) => AsyncIterator<TimedFrame<T>>, onReady: () => void): PairReader<T> {
  let held: TimedFrame<T>[] = []; // the frames kept, in order
  let walk: AsyncIterator<TimedFrame<T>> | null = null;
  let openedAt = 0; // the moment the walk began at
  let atStart = true; // the first frame held is the walk's first, so it is also what shows before it
  let ended = false; // the walk has given the file's last frame
  let target: number | null = null;
  let ready = false; // whether the wanted moment's pair was held when last looked
  let running = false;
  let closed = false;
  let failed = false;

  // Whether a moment is before the frames held, with nothing held to show for it.
  const behind = (moment: number) => held.length > 0 && moment < held[0].timestamp - ON_FRAME_SECONDS && !(atStart && moment >= openedAt - ON_FRAME_SECONDS);

  function pairAt(moment: number): FramePair<T> | null {
    if (held.length === 0 || behind(moment)) return null;
    let shown = 0;
    while (shown + 1 < held.length && held[shown + 1].timestamp - moment <= ON_FRAME_SECONDS) shown += 1;
    if (shown + 1 < held.length) return pairOf(held[shown], held[shown + 1], moment);
    // The last frame held is the one shown only if nothing follows it in the file.
    return ended ? pairOf(held[shown], null, moment) : null;
  }

  const look = () => {
    const now = target !== null && pairAt(target) !== null;
    if (now && !ready) onReady();
    ready = now;
  };

  function release(): void {
    const old = walk;
    walk = null;
    held = [];
    try {
      void Promise.resolve(old?.return?.()).catch(() => {});
    } catch {
      // gone already
    }
  }

  // One loop at a time reads the walk, so frames come in order and a new walk starts only after the old one stopped.
  async function run(): Promise<void> {
    if (running) return;
    running = true;
    try {
      while (!closed && target !== null) {
        const moment = target;
        const last = held[held.length - 1];
        const ahead = !ended && last !== undefined && moment - last.timestamp > PAIR_JUMP_SECONDS;
        if (walk === null || behind(moment) || ahead) {
          const old = walk;
          walk = null;
          held = [];
          ended = false;
          atStart = true;
          if (old) await old.return?.();
          if (closed) break;
          openedAt = moment;
          walk = open(moment);
          continue;
        }
        // Frames before the one shown are done with.
        while (held.length > 1 && held[1].timestamp - moment <= ON_FRAME_SECONDS) {
          held.shift();
          atStart = false;
        }
        if (ended || held.length >= PAIR_FRAMES_HELD) break; // nothing to read until the moment moves on
        const got = await walk.next();
        if (closed) break;
        if (got.done) ended = true;
        else held.push(got.value);
        look();
      }
    } catch {
      // A file that cannot be read here is not tried again: the preview keeps to the playing video for this clip.
      failed = true;
      held = [];
    } finally {
      running = false;
      if (closed || failed) release();
    }
  }

  return {
    want(seconds) {
      if (closed || failed) return;
      target = seconds;
      ready = pairAt(seconds) !== null;
      void run();
    },
    current: () => (closed || failed || target === null ? null : pairAt(target)),
    close() {
      if (closed) return;
      closed = true;
      target = null;
      if (!running) release();
    },
  };
}
