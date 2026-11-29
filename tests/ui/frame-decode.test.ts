import { beforeEach, describe, expect, it, vi } from "vitest";
import { decodeVideoFrame, openPairDecoder } from "@/components/editor/media/frame-decode";
import { PAIR_FRAMES_HELD } from "@/lib/editor/pair-reader";

// A stand-in for mediabunny: a file of ten frames, 30 a second, 640 × 360, whose first frame starts at FIRST. Every
// canvas says which frame it holds. What was asked of it is written down.
const seen = vi.hoisted(() => ({ log: [] as string[], first: 0, hasVideo: true }));
vi.mock("mediabunny", () => {
  const frame = (n: number) => ({ canvas: { frame: n, width: 640, height: 360 }, timestamp: seen.first + n / 30, duration: 1 / 30 });
  const shownAt = (seconds: number) => Math.max(0, Math.min(9, Math.floor((seconds - seen.first) * 30 + 1e-6)));
  class Input {
    constructor() {
      seen.log.push("open");
    }
    async getPrimaryVideoTrack() {
      return seen.hasVideo ? { getDisplayWidth: async () => 640, getDisplayHeight: async () => 360, getFirstTimestamp: async () => seen.first } : null;
    }
    dispose() {
      seen.log.push("dispose");
    }
  }
  class CanvasSink {
    constructor(_track: unknown, options: { poolSize?: number; width?: number; height?: number } = {}) {
      seen.log.push(`sink${options.poolSize === undefined ? "" : ` pool ${options.poolSize}`}${options.width === undefined ? "" : ` ${options.width}x${options.height}`}`);
    }
    async getCanvas(seconds: number) {
      seen.log.push(`one ${Number(seconds.toFixed(4))}`);
      return frame(shownAt(seconds));
    }
    async *canvases(from: number) {
      seen.log.push(`walk ${Number(from.toFixed(4))}`);
      try {
        for (let n = shownAt(from); n < 10; n++) yield frame(n);
      } finally {
        seen.log.push("stop");
      }
    }
  }
  return { ALL_FORMATS: [], BlobSource: class {}, CanvasSink, Input };
});

const FILE = new Blob(["a video"]);
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const frameOf = (image: unknown) => (image as { frame: number }).frame;

beforeEach(() => {
  seen.log.length = 0;
  seen.first = 0;
  seen.hasVideo = true;
});

describe("decoding a frame of a video on the page", () => {
  it("gives the one frame shown at a moment, as it always did", async () => {
    const got = await decodeVideoFrame(FILE, 2.5 / 30, 1280);
    expect(got).toMatchObject({ width: 640, height: 360 });
    expect(frameOf(got!.image)).toBe(2);
    expect(got).not.toHaveProperty("next");
    expect(seen.log).toEqual(["open", "sink", "one 0.0833", "dispose"]);
  });

  it("for smooth slow motion, gives that frame with the one after it and how far the moment is between them", async () => {
    const got = await decodeVideoFrame(FILE, 2.5 / 30, 1280, true);
    expect(frameOf(got!.image)).toBe(2);
    expect(frameOf(got!.next!.image)).toBe(3);
    expect(got!.next!.mix).toBeCloseTo(0.5, 6);
    expect(got).toMatchObject({ width: 640, height: 360 });
    // Two frames are read from a walk that begins at the moment, and the walk is let go before the file is.
    expect(seen.log).toEqual(["open", "sink", "walk 0.0833", "stop", "dispose"]);
  });

  it("gives the frame alone when the moment is on it, and floors a moment before the file's first frame", async () => {
    const on = await decodeVideoFrame(FILE, 4 / 30, 1280, true);
    expect([frameOf(on!.image), "next" in on!]).toEqual([4, false]);
    seen.first = 0.05;
    seen.log.length = 0;
    const early = await decodeVideoFrame(FILE, 0, 1280, true);
    expect([frameOf(early!.image), "next" in early!]).toEqual([0, false]);
    expect(seen.log).toContain("walk 0.05");
  });

  it("decodes both frames at the size asked for", async () => {
    await decodeVideoFrame(FILE, 0.05, 320, true);
    expect(seen.log).toContain("sink 320x180");
  });

  it("gives nothing for a file with no video, either way", async () => {
    seen.hasVideo = false;
    expect(await decodeVideoFrame(FILE, 0, 1280)).toBeNull();
    expect(await decodeVideoFrame(FILE, 0, 1280, true)).toBeNull();
  });
});

describe("the preview's reader of two frames", () => {
  it("opens the file only when a moment is first asked for, and reads at the file's own size with a canvas to spare", async () => {
    const ready = vi.fn();
    const reader = openPairDecoder(FILE, ready);
    await settle();
    expect(seen.log).toEqual([]);
    expect(reader.current()).toBeNull();
    reader.want(2.5 / 30);
    await settle();
    // One canvas more than the frames held: a frame being read never lands on one still being drawn from.
    expect(seen.log).toEqual(["open", `sink pool ${PAIR_FRAMES_HELD + 1}`, "walk 0.0833"]);
    expect(ready).toHaveBeenCalledTimes(1);
    const got = reader.current()!;
    expect([frameOf(got.image), frameOf(got.next!.image), got.width, got.height]).toEqual([2, 3, 640, 360]);
    expect(got.next!.mix).toBeCloseTo(0.5, 6);
  });

  it("follows the moment through the same walk, and holds the last frame past the file's end", async () => {
    const reader = openPairDecoder(FILE, () => {});
    reader.want(0);
    await settle();
    const shown: string[] = [];
    for (const moment of [1 / 60, 2 / 60, 3 / 60, 8.5 / 30, 9 / 30, 2]) {
      reader.want(moment);
      await settle();
      const got = reader.current();
      shown.push(got ? `${frameOf(got.image)}${got.next ? `+${frameOf(got.next.image)}` : ""}` : "none");
    }
    expect(shown).toEqual(["0+1", "1", "1+2", "8+9", "9", "9"]);
    expect(seen.log.filter((line) => line.startsWith("walk"))).toEqual(["walk 0"]);
  });

  it("lets the walk and the file go when it is closed, in that order, and then has nothing to show", async () => {
    const reader = openPairDecoder(FILE, () => {});
    reader.want(0);
    await settle();
    reader.close();
    await settle();
    expect(seen.log.slice(-2)).toEqual(["stop", "dispose"]);
    expect(reader.current()).toBeNull();
    reader.want(1);
    await settle();
    expect(seen.log.filter((line) => line === "open")).toHaveLength(1);
  });

  it("closed before it was ever asked, opens nothing; closed while the file opens, lets the file go", async () => {
    openPairDecoder(FILE, () => {}).close();
    await settle();
    expect(seen.log).toEqual([]);
    const reader = openPairDecoder(FILE, () => {});
    reader.want(0);
    reader.close();
    await settle();
    expect(seen.log.filter((line) => line.startsWith("walk"))).toEqual([]);
    expect(seen.log.filter((line) => line === "open").length).toBe(seen.log.filter((line) => line === "dispose").length);
  });

  it("has nothing to show for a file with no video, and never says it has", async () => {
    seen.hasVideo = false;
    const ready = vi.fn();
    const reader = openPairDecoder(FILE, ready);
    reader.want(0);
    await settle();
    expect(reader.current()).toBeNull();
    expect(ready).not.toHaveBeenCalled();
    expect(seen.log).toEqual(["open", "dispose"]);
  });
});
