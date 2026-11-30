import { PAIR_FRAMES_HELD, createPairReader } from "@/lib/editor/pair-reader";
import { pace } from "@/lib/media/pace";
import type { ResolvedSource } from "@/lib/render/compositor";
import { noLargerThan, type SizeRule } from "@/lib/render/decode-image";
import { pairSource, pairsAt, type TimedFrame } from "@/lib/render/frame-pairs";
import type { PairDecoder } from "./media-pool";

export { decodeImage } from "@/lib/render/decode-image";

// The frame shown at `seconds` of a video, at the size its rule gives (a number: no longer than that), with the file's rotation
// kept. A time before the file's first frame shows that first frame, as the export worker floors every moment, so a
// file whose video starts a little after 0 draws its opening frames. Null when the file has no video track. mediabunny
// loads on the first call, so it stays out of the editor's first bundle.
// The one place the page loads mediabunny from. The export worker imports it outright, and a second import() beside
// that one breaks the chunk they share, so everything on the page that reads a video goes through here.
export const loadMediabunny = () => import("mediabunny");

type PageCanvas = HTMLCanvasElement | OffscreenCanvas;

// A sink's canvases, as the walk over a file's frames that frame-pairs.ts mixes from.
function timedFrames(canvases: AsyncGenerator<{ canvas: PageCanvas; timestamp: number }, void, unknown>): AsyncIterator<TimedFrame<PageCanvas>> {
  return {
    async next() {
      const got = await canvases.next();
      return got.done ? { done: true, value: undefined } : { done: false, value: { picture: got.value.canvas, timestamp: got.value.timestamp } };
    },
    async return() {
      await canvases.return();
      return { done: true, value: undefined };
    },
  };
}

// blend: for a clip whose slow motion is smoothed. The picture then comes with the frame after it and how far the
// moment is from the one to the other (ResolvedSource.next), each on a canvas of its own, for the drawing to mix;
// alone when the moment is on a frame or nothing follows it.
export async function decodeVideoFrame(blob: Blob, seconds: number, size: number | SizeRule, blend = false): Promise<ResolvedSource | null> {
  const { ALL_FORMATS, BlobSource, CanvasSink, Input } = await loadMediabunny();
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob) });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) return null;
    const shownWidth = await track.getDisplayWidth();
    const shownHeight = await track.getDisplayHeight();
    const rule = typeof size === "number" ? noLargerThan(size) : size;
    const wanted = rule({ width: shownWidth, height: shownHeight });
    const sized = wanted.width < shownWidth || wanted.height < shownHeight ? { width: wanted.width, height: wanted.height, fit: "fill" as const } : {};
    const at = Math.max(seconds, await track.getFirstTimestamp());
    if (blend) {
      // The file's frames from the one shown at the moment: two are decoded, and the walk is let go.
      const walk = pairsAt(timedFrames(new CanvasSink(track, sized).canvases(at)), [at]);
      try {
        const pair = (await walk.next()).value;
        return pair ? pairSource(pair) : null;
      } finally {
        await walk.return();
      }
    }
    const frame = await new CanvasSink(track, sized).getCanvas(at);
    if (!frame) return null;
    return { image: frame.canvas, width: frame.canvas.width, height: frame.canvas.height };
  } finally {
    input.dispose();
  }
}

// Every frame of a video between two moments of its file, in order, small: its pixels at about `side` pixels on the
// longer side, with the moment it is shown at. For looking a video over (finding its cuts), not for showing it. each
// may return false to stop early. False when the file has no video track. Now and then between frames the page is
// given a turn, so that what `each` does to a frame (follow something in it, measure how it moved) never holds the
// page up for long: progress is drawn, and a press on Cancel is heard.
export async function scanFrames(
  blob: Blob,
  from: number,
  to: number,
  side: number,
  each: (seconds: number, rgba: Uint8ClampedArray, width: number, height: number) => boolean | void,
): Promise<boolean> {
  const { ALL_FORMATS, BlobSource, CanvasSink, Input } = await loadMediabunny();
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob) });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) return false;
    const shownWidth = await track.getDisplayWidth();
    const shownHeight = await track.getDisplayHeight();
    const k = Math.min(1, side / Math.max(shownWidth, shownHeight));
    const width = Math.max(2, Math.round(shownWidth * k));
    const height = Math.max(2, Math.round(shownHeight * k));
    const sink = new CanvasSink(track, { width, height, fit: "fill", poolSize: 2 });
    const breathe = pace();
    for await (const frame of sink.canvases(Math.max(from, await track.getFirstTimestamp()), to)) {
      const ctx = (frame.canvas as OffscreenCanvas).getContext("2d", { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D | null;
      if (!ctx) return false;
      if (each(frame.timestamp, ctx.getImageData(0, 0, width, height).data, width, height) === false) break;
      await breathe();
    }
    return true;
  } finally {
    input.dispose();
  }
}

// The preview's reader of two frames, for a clip whose slow motion is smoothed (the media pool asks for one per such
// clip under the playhead). A decoder of its own walks the file's frames, at the file's own size, which is the size the
// video element draws at, and keeps the few around the wanted moment (pair-reader.ts). Slow motion needs fewer frames a
// second than the file has, so it keeps up. The file is opened when a moment is first asked for and let go on close.
// onReady: the pair for the wanted moment has just been read.
export function openPairDecoder(blob: Blob, onReady: () => void): PairDecoder {
  type Opened = { walk(from: number): AsyncIterator<TimedFrame<PageCanvas>>; dispose(): void } | null; // null: no video in it
  let opening: Promise<Opened> | null = null;
  let closed = false;
  const opened = () =>
    (opening ??= (async (): Promise<Opened> => {
      const { ALL_FORMATS, BlobSource, CanvasSink, Input } = await loadMediabunny();
      const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob) });
      try {
        const track = await input.getPrimaryVideoTrack();
        if (!track || closed) {
          input.dispose();
          return null;
        }
        // The sink reuses its canvases in turn. One more than the reader holds, so a frame being read never lands on a
        // canvas that is still being drawn from.
        const sink = new CanvasSink(track, { poolSize: PAIR_FRAMES_HELD + 1 });
        return { walk: (from) => timedFrames(sink.canvases(from)), dispose: () => input.dispose() };
      } catch (error) {
        input.dispose();
        throw error;
      }
    })());

  // A walk that opens the file on its first read. A moment before the file's first frame begins at that frame.
  const walk = (from: number): AsyncIterator<TimedFrame<PageCanvas>> => {
    const done = { done: true as const, value: undefined };
    let frames: AsyncIterator<TimedFrame<PageCanvas>> | null = null;
    let over = false;
    return {
      async next() {
        if (!frames && !over) {
          const file = await opened();
          if (file && !over) frames = file.walk(from);
        }
        return frames && !over ? frames.next() : done;
      },
      async return() {
        over = true;
        await frames?.return?.();
        return done;
      },
    };
  };

  const reader = createPairReader(walk, onReady);
  return {
    want: (seconds) => reader.want(seconds),
    current() {
      const pair = reader.current();
      return pair && pairSource(pair);
    },
    close() {
      if (closed) return;
      closed = true;
      reader.close();
      // The walk is let go first; the file after it, once it has opened.
      void opening?.then((file) => file?.dispose()).catch(() => {});
    },
  };
}
