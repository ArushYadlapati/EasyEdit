import { describe, expect, it } from "vitest";
import { pairOf, pairSource, pairsAt, type FramePair, type TimedFrame } from "@/lib/render/frame-pairs";

// A file of frames a 30th of a second apart, named by their number, and what was pulled from it so far.
function file(count: number, from = 0, fps = 30) {
  const pulled: number[] = [];
  let returned = 0;
  let index = from;
  const frames: AsyncIterator<TimedFrame<string>> = {
    async next() {
      if (index >= count) return { done: true, value: undefined };
      pulled.push(index);
      const frame = { picture: `f${index}`, timestamp: index / fps };
      index += 1;
      return { done: false, value: frame };
    },
    async return() {
      returned += 1;
      return { done: true, value: undefined };
    },
  };
  return { frames, pulled, returned: () => returned };
}

async function all(frames: AsyncIterator<TimedFrame<string>>, seconds: number[]) {
  const got: (FramePair<string> | null)[] = [];
  for await (const pair of pairsAt(frames, seconds)) got.push(pair);
  return got;
}
const said = (pair: FramePair<string> | null) => (pair === null ? "none" : pair.second === null ? pair.first : `${pair.first}+${pair.second}@${Number(pair.mix.toFixed(4))}`);

describe("the two frames around a moment", () => {
  const a = { picture: "a", timestamp: 1 };
  const b = { picture: "b", timestamp: 1.5 };
  it("are mixed by how far the moment is from the first to the second", () => {
    expect(pairOf(a, b, 1.125)).toEqual({ first: "a", second: "b", mix: 0.25 });
    expect(pairOf(a, b, 1.375)).toEqual({ first: "a", second: "b", mix: 0.75 });
  });
  it("are the first alone when the moment is on it or before it, and when nothing follows it", () => {
    expect(pairOf(a, b, 1)).toEqual({ first: "a", second: null, mix: 0 });
    expect(pairOf(a, b, 0.2)).toEqual({ first: "a", second: null, mix: 0 });
    expect(pairOf(a, null, 9)).toEqual({ first: "a", second: null, mix: 0 });
    // Two frames with one time have nothing between them.
    expect(pairOf(a, { picture: "b", timestamp: 1 }, 1)).toEqual({ first: "a", second: null, mix: 0 });
  });
  it("never mix past the second frame, and a moment a rounding error from a frame is on it", () => {
    expect(pairOf(a, b, 1.75).mix).toBe(1);
    expect(pairOf(a, b, 1 + 1e-9)).toEqual({ first: "a", second: null, mix: 0 });
  });
});

describe("a slowed clip's moments walked over its file's frames", () => {
  it("at half speed shows each frame, then that frame half mixed with the next", async () => {
    const { frames } = file(10);
    const seconds = Array.from({ length: 6 }, (_, i) => i / 60);
    expect((await all(frames, seconds)).map(said)).toEqual(["f0", "f0+f1@0.5", "f1", "f1+f2@0.5", "f2", "f2+f3@0.5"]);
  });

  it("at a quarter of the speed mixes a quarter more of the next frame each time", async () => {
    const { frames } = file(10, 3);
    const seconds = Array.from({ length: 5 }, (_, i) => (3 + i * 0.25) / 30);
    expect((await all(frames, seconds)).map(said)).toEqual(["f3", "f3+f4@0.25", "f3+f4@0.5", "f3+f4@0.75", "f4"]);
  });

  it("never holds more than the two frames it is mixing: the next is pulled only once the first is done with", async () => {
    const { frames, pulled } = file(10);
    const walk = pairsAt(frames, [0, 1 / 60, 2 / 60, 3 / 60, 4 / 60]);
    const seen: number[][] = [];
    for await (const pair of walk) {
      void pair;
      seen.push([...pulled]);
    }
    // f2 is pulled only when the moment reaches f1, f3 only when it reaches f2.
    expect(seen).toEqual([[0, 1], [0, 1], [0, 1, 2], [0, 1, 2], [0, 1, 2, 3]]);
  });

  it("skips frames a moment has passed, as a clip faster than its file's frames come does", async () => {
    // A file at 60 frames a second, a moment every 40th of a second.
    const { frames } = file(20, 0, 60);
    const got = await all(frames, [0, 1 / 40, 2 / 40, 3 / 40]);
    expect(got.map(said)).toEqual(["f0", "f1+f2@0.5", "f3", "f4+f5@0.5"]);
  });

  it("holds the last frame once the file has run out, as a moment past the end shows", async () => {
    const { frames } = file(3);
    expect((await all(frames, [1.5 / 30, 2 / 30, 2.5 / 30, 9]).then((pairs) => pairs.map(said)))).toEqual(["f1+f2@0.5", "f2", "f2", "f2"]);
  });

  it("shows the first frame it is given for a moment before it", async () => {
    const { frames } = file(5, 2);
    expect((await all(frames, [0, 2 / 30, 2.5 / 30])).map(said)).toEqual(["f2", "f2", "f2+f3@0.5"]);
  });

  it("gives no picture for a file with no frames, and lets the file go when it is stopped early or done", async () => {
    const empty = file(0);
    expect(await all(empty.frames, [0, 1])).toEqual([null, null]);
    expect(empty.returned()).toBe(1);
    const stopped = file(10);
    const walk = pairsAt(stopped.frames, [0, 1 / 60, 2 / 60]);
    await walk.next();
    await walk.return();
    expect(stopped.returned()).toBe(1);
    expect(stopped.pulled).toEqual([0, 1]);
  });
});

describe("a pair of decoded frames as a picture to draw", () => {
  const canvas = (tag: string) => ({ tag, width: 640, height: 360 }) as unknown as OffscreenCanvas;
  it("is the first frame at its own size, with the second and the mix when the two are mixed", () => {
    const [a, b] = [canvas("a"), canvas("b")];
    expect(pairSource({ first: a, second: b, mix: 0.25 })).toEqual({ image: a, width: 640, height: 360, next: { image: b, mix: 0.25 } });
    const alone = pairSource({ first: a, second: null, mix: 0 });
    expect(alone).toEqual({ image: a, width: 640, height: 360 });
    expect("next" in alone).toBe(false);
  });
});
