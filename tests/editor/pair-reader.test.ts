import { describe, expect, it, vi } from "vitest";
import { PAIR_FRAMES_HELD, PAIR_JUMP_SECONDS, createPairReader } from "@/lib/editor/pair-reader";
import type { FramePair, TimedFrame } from "@/lib/render/frame-pairs";

// Everything the reads and the promises started has run.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const said = (pair: FramePair<string> | null) => (pair === null ? "none" : pair.second === null ? pair.first : `${pair.first}+${pair.second}@${Number(pair.mix.toFixed(4))}`);

// A file of `count` frames, `fps` a second, named f0, f1, …. It writes down each walk opened and each frame pulled,
// and a walk begins with the frame shown at the moment it is opened at, as mediabunny's does.
function file(count: number, options: { fps?: number; gate?: () => Promise<void>; breaksAt?: number } = {}) {
  const fps = options.fps ?? 30;
  const log: string[] = [];
  const open = (from: number): AsyncIterator<TimedFrame<string>> => {
    let index = Math.max(0, Math.min(count - 1, Math.floor(from * fps + 1e-6)));
    log.push(`open ${Number(from.toFixed(4))}`);
    return {
      async next() {
        await options.gate?.();
        if (index >= count) return { done: true, value: undefined };
        if (index === options.breaksAt) throw new Error("decoder closed");
        log.push(`f${index}`);
        const frame = { picture: `f${index}`, timestamp: index / fps };
        index += 1;
        return { done: false, value: frame };
      },
      async return() {
        log.push("stop");
        return { done: true, value: undefined };
      },
    };
  };
  return { open, log };
}

describe("the preview's reader of a smoothed clip's frames", () => {
  it("has nothing until the frames around the wanted moment are read, then says so once", async () => {
    const { open, log } = file(100);
    const ready = vi.fn();
    const reader = createPairReader(open, ready);
    expect(reader.current()).toBeNull();
    reader.want(1.5 / 30);
    expect(reader.current()).toBeNull();
    await settle();
    expect(said(reader.current())).toBe("f1+f2@0.5");
    expect(ready).toHaveBeenCalledTimes(1);
    // It reads one frame further than the two it mixes, and then waits.
    expect(PAIR_FRAMES_HELD).toBe(3);
    expect(log).toEqual(["open 0.05", "f1", "f2", "f3"]);
  });

  it("follows the moment as it plays on, with the next pair there before it is needed", async () => {
    const { open, log } = file(100);
    const ready = vi.fn();
    const reader = createPairReader(open, ready);
    reader.want(0);
    await settle();
    ready.mockClear();
    const seen: string[] = [];
    for (let i = 1; i <= 6; i++) {
      reader.want(i / 60); // half speed: a 60th of a second of the file each frame
      seen.push(said(reader.current())); // read at once, as a draw reads it right after asking
      await settle();
    }
    expect(seen).toEqual(["f0+f1@0.5", "f1", "f1+f2@0.5", "f2", "f2+f3@0.5", "f3"]);
    expect(ready).not.toHaveBeenCalled(); // nothing new to say: every pair was there when asked for
    expect(log.filter((line) => line.startsWith("open"))).toEqual(["open 0"]);
    expect(log.filter((line) => line.startsWith("f"))).toEqual(["f0", "f1", "f2", "f3", "f4", "f5"]); // never more than one ahead of the pair
  });

  it("never holds more frames than it says, however far the moment has gone on", async () => {
    let waiting: (() => void)[] = [];
    const gate = () => new Promise<void>((resolve) => waiting.push(resolve));
    const release = async () => {
      const now = waiting;
      waiting = [];
      now.forEach((resolve) => resolve());
      await settle();
    };
    const { open, log } = file(100, { gate });
    const reader = createPairReader(open, () => {});
    reader.want(0);
    for (let i = 0; i < 3; i++) await release();
    expect(log.filter((line) => line.startsWith("f"))).toEqual(["f0", "f1", "f2"]);
    await release();
    expect(log.filter((line) => line.startsWith("f"))).toEqual(["f0", "f1", "f2"]); // full: it waits for the moment to move
    reader.want(2.5 / 30);
    await release();
    await release();
    // f0 and f1 are behind the moment and let go before f3 and f4 are read.
    expect(log.filter((line) => line.startsWith("f"))).toEqual(["f0", "f1", "f2", "f3", "f4"]);
    expect(said(reader.current())).toBe("f2+f3@0.5");
  });

  it("starts a new walk when the moment goes back, or jumps further ahead than it is worth decoding up to", async () => {
    const { open, log } = file(300);
    const ready = vi.fn();
    const reader = createPairReader(open, ready);
    reader.want(2);
    await settle();
    expect(said(reader.current())).toBe("f60");
    ready.mockClear();

    reader.want(1);
    expect(reader.current()).toBeNull(); // the frames held are not the ones around the new moment
    await settle();
    expect(said(reader.current())).toBe("f30");
    expect(ready).toHaveBeenCalledTimes(1);

    reader.want(1 + PAIR_JUMP_SECONDS + 0.2);
    expect(reader.current()).toBeNull();
    await settle();
    expect(said(reader.current())).toBe("f51");
    expect(log.filter((line) => line.startsWith("open") || line === "stop")).toEqual(["open 2", "stop", "open 1", "stop", "open 1.7"]);

    // A short step ahead is read up to, not jumped to.
    reader.want(1.7 + 0.2);
    await settle();
    expect(said(reader.current())).toBe("f57");
    expect(log.filter((line) => line.startsWith("open"))).toHaveLength(3);
  });

  it("holds the file's last frame for a moment past its end, as a crossfade's tail asks for, without walking again", async () => {
    const { open, log } = file(4);
    const reader = createPairReader(open, () => {});
    reader.want(2.5 / 30);
    await settle();
    expect(said(reader.current())).toBe("f2+f3@0.5");
    for (const moment of [3 / 30, 5 / 30, 9]) {
      reader.want(moment);
      await settle();
      expect(said(reader.current())).toBe("f3");
    }
    expect(log.filter((line) => line.startsWith("open"))).toEqual(["open 0.0833"]);
  });

  it("shows the first frame for a moment before it, when the file's frames start late", async () => {
    // The walk opened at 0 begins with the file's first frame, which starts at a 30th of a second here.
    const log: string[] = [];
    const frames = [1, 2, 3, 4].map((n) => ({ picture: `f${n}`, timestamp: n / 30 }));
    const open = (from: number): AsyncIterator<TimedFrame<string>> => {
      log.push(`open ${from}`);
      let index = 0;
      return { next: async () => (index < frames.length ? { done: false, value: frames[index++] } : { done: true, value: undefined }) };
    };
    const reader = createPairReader(open, () => {});
    reader.want(0);
    await settle();
    expect(said(reader.current())).toBe("f1");
    reader.want(1.5 / 30);
    await settle();
    expect(said(reader.current())).toBe("f1+f2@0.5");
    expect(log).toEqual(["open 0"]);
  });

  it("gives up for good when the file cannot be read, so the playing video is shown instead", async () => {
    const { open, log } = file(100, { breaksAt: 2 });
    const ready = vi.fn();
    const reader = createPairReader(open, ready);
    reader.want(1.5 / 30);
    await settle();
    expect(reader.current()).toBeNull();
    reader.want(0);
    reader.want(3);
    await settle();
    expect(reader.current()).toBeNull();
    expect(ready).not.toHaveBeenCalled();
    expect(log.filter((line) => line.startsWith("open"))).toHaveLength(1);
  });

  it("lets its walk go when it is closed, reads nothing more and has nothing more to show", async () => {
    const { open, log } = file(100);
    const ready = vi.fn();
    const reader = createPairReader(open, ready);
    reader.want(0);
    await settle();
    reader.close();
    expect(reader.current()).toBeNull();
    reader.want(1);
    await settle();
    expect(log).toEqual(["open 0", "f0", "f1", "f2", "stop"]);
    // Closed while a read is on its way: what arrives is dropped, and nobody is told.
    const late = file(100);
    const second = createPairReader(late.open, ready);
    ready.mockClear();
    second.want(0);
    second.close();
    await settle();
    expect(second.current()).toBeNull();
    expect(ready).not.toHaveBeenCalled();
    expect(late.log.at(-1)).toBe("stop");
  });
});
