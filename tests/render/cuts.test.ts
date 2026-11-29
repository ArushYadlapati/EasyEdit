import { describe, expect, it } from "vitest";
import { asDrawn, crossfadeFrames, crossfadeFrom, crossfadeInto, drawFrame, drawnClips, tailAt, type Ctx2D, type LayerUse, type ResolvedSource } from "@/lib/render/compositor";
import { BLUR_TRANSITION, FROM_BEFORE, clipLook, tailLook } from "@/lib/render/effects";
import { effectiveTransform } from "@/lib/timeline/keyframes";
import { DEFAULT_TRANSFORM, TransitionKind, type Clip, type MediaClip, type TimelineDoc } from "@/lib/timeline";
import { video } from "../editor/fixtures";
import { docWithCaptions } from "../helpers/docs";
import { fakeCtx, type Call } from "./fake-ctx";

const only = (calls: Call[], ...names: string[]) => calls.filter(([name]) => names.includes(name));
const PICTURE: ResolvedSource = { image: { tag: "frame" } as unknown as CanvasImageSource, width: 1080, height: 1920 };
type Layer = { ctx: Ctx2D; calls: Call[] };

// 1080 × 1920: track 0 holds video.
function project(videos: Clip[]): TimelineDoc {
  const d = docWithCaptions("short_9x16");
  d.tracks[0].clips = videos;
  return d;
}
const size = { width: 1080, height: 1920, fps: 30 };

// A, frames 0 to 30, then B from 30, coming in over 10 frames by the transition given.
const cut = (transitionIn: Record<string, unknown>, a: Record<string, unknown> = {}, b: Record<string, unknown> = {}) =>
  project([video("A", 0, 30, a), video("B", 30, 30, { assetId: "b", transitionIn: { frames: 10, ...transitionIn }, ...b })]);
const names = (d: TimelineDoc, frame: number) => drawnClips(d, frame).map(({ clip, tail }) => `${clip.id}${tail ? " tail" : ""}`);

// Draws a frame k times the project's size, with a layer for each use asked for.
function drawn(d: TimelineDoc, frame: number, k = 1) {
  const made = fakeCtx();
  const ctx = new Proxy(made.ctx as object, {
    get: (target, key) => (key === "getTransform" ? () => ({ a: k, b: 0, c: 0, d: k, e: 0, f: 0 }) : Reflect.get(target, key)),
    set: (target, key, value) => Reflect.set(target, key, value),
  }) as Ctx2D;
  (ctx as unknown as { canvas: unknown }).canvas = { width: 1080 * k, height: 1920 * k };
  made.calls.length = 0;
  const layers = new Map<LayerUse, Layer>();
  const asked: LayerUse[] = [];
  drawFrame(ctx, d, frame, {
    resolveSource: () => PICTURE,
    finish: null,
    makeLayer: (width, height, use) => {
      asked.push(use);
      if (!layers.has(use)) {
        const layer = fakeCtx();
        (layer.ctx as unknown as { canvas: unknown }).canvas = { width, height, use };
        layer.calls.length = 0;
        layers.set(use, layer);
      }
      return layers.get(use)!.ctx;
    },
  });
  const canvasOf = (use: LayerUse) => (layers.get(use)?.ctx as unknown as { canvas: unknown } | undefined)?.canvas;
  return { onFrame: made.calls, layers, asked, canvasOf };
}

describe("the kinds that blend from the clip before", () => {
  it("are a crossfade and a blur; every other kind brings its clip in over whatever is under it", () => {
    expect([...FROM_BEFORE]).toEqual(["crossfade", "blur"]);
    for (const kind of TransitionKind.options) {
      const d = cut(kind === "custom" ? { kind, from: { opacity: 0 } } : { kind });
      const [a, b] = d.tracks[0].clips;
      const paired = FROM_BEFORE.has(kind);
      expect(names(d, 35), kind).toEqual(paired ? ["A tail", "B"] : ["B"]);
      expect(crossfadeFrom(d.tracks[0], b)?.id ?? null, kind).toBe(paired ? "A" : null);
      expect(crossfadeInto(d.tracks[0], a)?.id ?? null, kind).toBe(paired ? "B" : null);
      expect(crossfadeFrames(d.tracks[0], b), kind).toBe(paired ? 10 : 0);
      expect(tailAt(d.tracks[0], b, 39)?.id ?? null, kind).toBe(paired ? "A" : null);
      expect(tailAt(d.tracks[0], b, 40), kind).toBeNull();
    }
  });

  it("each owns its cut: the outgoing clip's own way out is left out, as under a crossfade", () => {
    for (const kind of FROM_BEFORE) {
      const d = cut({ kind }, { transitionOut: { kind: "fade", frames: 10 } });
      const [a] = d.tracks[0].clips;
      expect((asDrawn(d.tracks[0], a) as MediaClip).transitionOut, kind).toBeNull();
      expect(clipLook(asDrawn(d.tracks[0], a), 25, size).alpha, kind).toBe(1);
    }
    // After a kind that does not blend from it, the clip keeps its way out.
    const d = cut({ kind: "fade" }, { transitionOut: { kind: "fade", frames: 10 } });
    expect(asDrawn(d.tracks[0], d.tracks[0].clips[0])).toBe(d.tracks[0].clips[0]);
  });

  it("need a clip that ends exactly at the cut, on the same track, and a video or an image coming in", () => {
    const gap = project([video("A", 0, 29), video("B", 30, 30, { transitionIn: { kind: "blur", frames: 10 } })]);
    expect(names(gap, 35)).toEqual(["B"]);
    const alone = project([video("B", 30, 30, { transitionIn: { kind: "blur", frames: 10 } })]);
    expect(names(alone, 35)).toEqual(["B"]);
  });
});

describe("the outgoing clip under a blur", () => {
  const most = BLUR_TRANSITION * 1080;

  it("plays on where it is, blurring as the new clip clears", () => {
    const d = cut({ kind: "blur" }, { transform: { ...DEFAULT_TRANSFORM, x: 0.4 } });
    const [a, b] = d.tracks[0].clips;
    // Four of ten frames in.
    const under = tailLook(a, b, 33, size);
    expect(under.transform).toEqual(effectiveTransform(a, 33));
    expect(under.blur).toBeCloseTo(most * 0.4, 9);
    expect(clipLook(b, 33, size).blur).toBeCloseTo(most * 0.6, 9);
    // The last frame in: the new clip is sharp and whole, and covers the old one at its most blurred.
    expect(tailLook(a, b, 39, size).blur).toBeCloseTo(most, 9);
    expect(clipLook(b, 39, size)).not.toHaveProperty("blur");
  });

  it("follows the new clip's ease and curve, so the two always add up to the whole blur", () => {
    for (const travel of [{ ease: "ease_in" }, { ease: "ease_out" }, { curve: [0.6, 0, 0.9, 0.4] }]) {
      const d = cut({ kind: "blur", ...travel });
      const [a, b] = d.tracks[0].clips;
      for (const frame of [30, 33, 37]) {
        expect((tailLook(a, b, frame, size).blur ?? 0) + (clipLook(b, frame, size).blur ?? 0), JSON.stringify(travel)).toBeCloseTo(most, 9);
      }
    }
  });

  it("is read between frames too, for a motion blur's samples", () => {
    const d = cut({ kind: "blur" });
    const [a, b] = d.tracks[0].clips;
    expect(tailLook(a, b, 33, size, 33.5).blur).toBeCloseTo(most * 0.45, 9);
  });

  it("draws each through the blur's layer in turn: the old one solid, the new one over it at its faded opacity", () => {
    const { onFrame, asked, canvasOf } = drawn(cut({ kind: "blur" }, { transform: { ...DEFAULT_TRANSFORM, opacity: 0.8 } }), 33);
    expect(asked).toEqual(["blur", "blur"]);
    expect(only(onFrame, "set globalAlpha", "set filter", "drawImage")).toEqual([
      ["set globalAlpha", 0.8],
      ["set filter", `blur(${Number((most * 0.4).toFixed(2))}px)`],
      ["drawImage", canvasOf("blur"), 0, 0],
      ["set globalAlpha", 0.4],
      ["set filter", `blur(${Number((most * 0.6).toFixed(2))}px)`],
      ["drawImage", canvasOf("blur"), 0, 0],
    ]);
  });

  it("a crossfade's is drawn as it always was: whole, sharp and plain, call for call", () => {
    const crossfade = cut({ kind: "crossfade" }, { transform: { ...DEFAULT_TRANSFORM, opacity: 0.8 }, transitionOut: { kind: "fade", frames: 5 } });
    const [a, b] = crossfade.tracks[0].clips;
    expect(tailLook(a, b, 35, size)).toEqual({ transform: effectiveTransform(a, 35) });
    const { onFrame, asked } = drawn(crossfade, 35);
    expect(asked).toEqual([]);
    // A alone at its place, then B alone fading in over nothing: together, what the crossfade draws.
    const first = drawn(project([video("A", 0, 60, { transform: { ...DEFAULT_TRANSFORM, opacity: 0.8 } })]), 35).onFrame;
    const second = drawn(project([video("B", 30, 30, { assetId: "b", transitionIn: { kind: "fade", frames: 10 } })]), 35).onFrame;
    const black = 2; // the frame's own fill
    expect(onFrame).toEqual([...first, ...second.slice(black)]);
  });
});
