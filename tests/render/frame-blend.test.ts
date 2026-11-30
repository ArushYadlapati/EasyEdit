import { describe, expect, it } from "vitest";
import { CHROMA_START } from "@/lib/render/chroma";
import { drawFrame, type Ctx2D, type ResolvedSource } from "@/lib/render/compositor";
import type { MediaClip } from "@/lib/timeline";
import { video } from "../editor/fixtures";
import { docWithCaptions } from "../helpers/docs";
import { fakeCtx, type Call } from "./fake-ctx";

// Two frames of a 4 × 2 file, and the canvas the two are mixed on.
const FIRST = { tag: "first" } as unknown as CanvasImageSource;
const SECOND = { tag: "second" } as unknown as CanvasImageSource;
const MIXED = { tag: "mixed" };
const pair = (mix: number): ResolvedSource => ({ image: FIRST, width: 4, height: 2, next: { image: SECOND, mix } });

type Layer = { ctx: Ctx2D; calls: Call[] };
function blendLayer(): Layer {
  const layer = fakeCtx();
  Object.assign(layer.ctx as unknown as Record<string, unknown>, { canvas: MIXED });
  layer.calls.length = 0; // giving the fake its canvas is not something the drawing did
  return layer;
}

function draw(source: ResolvedSource, options: { layer?: Layer | null; clip?: Record<string, unknown>; keyLayer?: Layer } = {}) {
  const d = docWithCaptions("short_9x16");
  d.tracks[0].clips = [video("c", 0, 30, { speed: 0.5, frameBlend: true, ...options.clip }) as MediaClip];
  const { ctx, calls } = fakeCtx();
  const asked: [number, number][] = [];
  drawFrame(ctx, d, 10, {
    resolveSource: () => source,
    finish: null,
    makeBlendLayer: (width, height) => {
      asked.push([width, height]);
      return options.layer === undefined ? null : (options.layer?.ctx ?? null);
    },
    makeKeyLayer: options.keyLayer ? () => options.keyLayer!.ctx : () => null,
  });
  return { calls, asked };
}
const drawn = (calls: Call[]) => calls.find(([name]) => name === "drawImage")![1];

describe("drawing a picture handed over as two frames and a mix", () => {
  it("mixes the two on a canvas of the picture's own size: the first whole, the second over it at the mix", () => {
    const layer = blendLayer();
    const { calls, asked } = draw(pair(0.25), { layer });
    expect(asked).toEqual([[4, 2]]);
    expect(layer.calls).toEqual([
      ["set globalAlpha", 1],
      ["clearRect", 0, 0, 4, 2],
      ["drawImage", FIRST, 0, 0, 4, 2],
      ["set globalAlpha", 0.25],
      ["drawImage", SECOND, 0, 0, 4, 2],
      ["set globalAlpha", 1],
    ]);
    // The frame draws the mixed canvas once, where the file's picture would have gone.
    expect(calls.filter(([name]) => name === "drawImage")).toHaveLength(1);
    expect(drawn(calls)).toBe(MIXED);
  });

  it("draws the frame exactly as it draws one picture, but for the picture itself", () => {
    const mixed = draw(pair(0.5), { layer: blendLayer() }).calls;
    const plain = draw({ image: MIXED as unknown as CanvasImageSource, width: 4, height: 2 }).calls;
    expect(mixed).toEqual(plain);
  });

  it("draws the first frame alone when the moment is on it, and never asks for a canvas", () => {
    for (const mix of [0, -0.2, Number.NaN]) {
      const { calls, asked } = draw(pair(mix), { layer: blendLayer() });
      expect(asked).toEqual([]);
      expect(drawn(calls)).toBe(FIRST);
    }
  });

  it("draws the second frame alone when the moment is on it or past it", () => {
    for (const mix of [1, 1.4]) {
      const { calls, asked } = draw(pair(mix), { layer: blendLayer() });
      expect(asked).toEqual([]);
      expect(drawn(calls)).toBe(SECOND);
    }
  });

  it("draws the first frame where there is no canvas to mix on", () => {
    const { calls, asked } = draw(pair(0.5), { layer: null });
    expect(asked).toEqual([[4, 2]]);
    expect(drawn(calls)).toBe(FIRST);
  });

  it("mixes before the clip's green screen, which then keys the mixed picture", () => {
    const layer = blendLayer();
    const keyLayer = fakeCtx();
    const keyed = { tag: "keyed" };
    Object.assign(keyLayer.ctx as unknown as Record<string, unknown>, { getImageData: () => ({ data: new Uint8ClampedArray(32) }), canvas: keyed });
    const { calls } = draw(pair(0.5), { layer, keyLayer, clip: { chroma: CHROMA_START } });
    expect(keyLayer.calls.find(([name]) => name === "drawImage")).toEqual(["drawImage", MIXED, 0, 0, 4, 2]);
    expect(drawn(calls)).toBe(keyed);
  });

  it("mixes whatever pair it is handed on a slowed frame, so the frame source alone decides which clips are smoothed", () => {
    // The switch is read by what hands the pictures over (blendsFrames), not by the drawing.
    const layer = blendLayer();
    expect(drawn(draw(pair(0.5), { layer, clip: { speed: 0.5, frameBlend: false } }).calls)).toBe(MIXED);
  });

  it("mixes a ramp only where it plays slower than recorded: on its fast stretches the first frame is drawn alone", () => {
    // Frame 10 is drawn. Slowing from twice the speed to half by frame 10, it is slow there; speeding up from half
    // to twice by frame 5, it is fast there, and draws the frame shown at the moment as a plain clip would.
    const slowing = { keyframes: { speed: [{ at: 0, value: 2 }, { at: 10, value: 0.5 }] } };
    const quick = { keyframes: { speed: [{ at: 0, value: 0.5 }, { at: 5, value: 2 }] } };
    expect(drawn(draw(pair(0.5), { layer: blendLayer(), clip: slowing }).calls)).toBe(MIXED);
    const { calls, asked } = draw(pair(0.5), { layer: blendLayer(), clip: quick });
    expect(asked).toEqual([]);
    expect(drawn(calls)).toBe(FIRST);
    expect(calls).toEqual(draw({ image: FIRST, width: 4, height: 2 }, { layer: blendLayer(), clip: quick }).calls);
    // At exactly as recorded nothing is between two frames either.
    expect(drawn(draw(pair(0.5), { layer: blendLayer(), clip: { keyframes: { speed: [{ at: 0, value: 1 }] } } }).calls)).toBe(FIRST);
  });

  it("leaves a picture handed over alone as it was: no canvas asked for, the same calls", () => {
    const one: ResolvedSource = { image: FIRST, width: 4, height: 2 };
    const { calls, asked } = draw(one, { layer: blendLayer() });
    expect(asked).toEqual([]);
    expect(drawn(calls)).toBe(FIRST);
    expect(calls).toEqual(draw(one, { layer: blendLayer(), clip: { frameBlend: false } }).calls);
  });

  it("mixes on a canvas kept for each picture size, so two smoothed clips of different sizes do not make new ones every frame", () => {
    const made: string[] = [];
    const original = globalThis.OffscreenCanvas;
    globalThis.OffscreenCanvas = class {
      constructor(width: number, height: number) {
        made.push(`${width}x${height}`);
      }
      getContext() {
        return fakeCtx().ctx;
      }
    } as unknown as typeof OffscreenCanvas;
    try {
      const d = docWithCaptions("short_9x16");
      d.tracks[0].clips = [video("c", 0, 30, { speed: 0.5, frameBlend: true }) as MediaClip];
      const wide: ResolvedSource = { image: FIRST, width: 1280, height: 720, next: { image: SECOND, mix: 0.5 } };
      const tall: ResolvedSource = { image: FIRST, width: 720, height: 1280, next: { image: SECOND, mix: 0.5 } };
      for (const source of [wide, tall, wide, tall, wide]) drawFrame(fakeCtx().ctx, d, 10, { resolveSource: () => source, finish: null });
      expect(made).toEqual(["1280x720", "720x1280"]);
    } finally {
      globalThis.OffscreenCanvas = original;
    }
  });
});
