import { describe, expect, it } from "vitest";
import { asDrawn, crossfadeFrames, crossfadeFrom, crossfadeInto, drawFrame, drawnClips, tailAt, type Ctx2D, type LayerUse, type ResolvedSource } from "@/lib/render/compositor";
import { BLUR_TRANSITION, FROM_BEFORE, clipLook, pushSeam, tailLook } from "@/lib/render/effects";
import { bezierAt, ease, effectiveTransform } from "@/lib/timeline/keyframes";
import { DEFAULT_TRANSFORM, TransitionKind, type Clip, type MediaClip, type NestClip, type TimelineDoc } from "@/lib/timeline";
import { text, video } from "../editor/fixtures";
import { docWithCaptions } from "../helpers/docs";
import { fakeCtx, type Call } from "./fake-ctx";
import { landing, picturesIn, placedFrame } from "./placed-ctx";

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
  it("are a crossfade, a wipe, an iris, a blur, a push, a spin and a custom one; every other kind brings its clip in over whatever is under it", () => {
    expect([...FROM_BEFORE]).toEqual(["crossfade", "wipe", "iris", "blur", "push", "spin", "custom"]);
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

  it("a nest whose own timeline goes on past its end plays on solid under the new clip, its own way out left out, and never fades to nothing and back", () => {
    // N plays 30 frames of a clip 60 long, so it has the next 30 to show under the cut.
    const nest = (inner: number): NestClip => ({
      id: "N", type: "nest", start: 0, duration: 30, in: 0, volume: 1, transform: { ...DEFAULT_TRANSFORM }, transitionOut: { kind: "fade", frames: 15 },
      tracks: [{ id: "v1", kind: "video", name: "Video 1", muted: false, hidden: false, locked: false, clips: [video("a", 0, inner)] as never }],
    });
    // The opacity the inner clip's picture is laid on the frame at: its nest layer's, each time it is drawn.
    const B: ResolvedSource = { image: { tag: "B" } as unknown as CanvasImageSource, width: 1080, height: 1920 };
    const laid = (d: TimelineDoc, at: number) => {
      const { frame, layers, makeLayer } = placedFrame(1080, 1920);
      drawFrame(frame.ctx, d, at, { resolveSource: (clip) => (clip.id === "B" ? B : PICTURE), finish: null, makeLayer });
      const all = [frame, ...layers.values()];
      return frame.drawn.filter((one) => picturesIn(all, one).has(PICTURE.image)).map((one) => Number(one.alpha.toFixed(2)));
    };
    for (const kind of FROM_BEFORE) {
      const d = project([nest(60), video("B", 30, 30, { assetId: "b", transitionIn: { kind, frames: 10 } })]);
      const [n] = d.tracks[0].clips;
      expect((asDrawn(d.tracks[0], n) as NestClip).transitionOut, kind).toBeNull();
      for (const at of [20, 25, 29, 30, 35]) expect(laid(d, at), `${kind} ${at}`).toEqual([1]);
      // One that has played to the end of its timeline has nothing to show under the cut: it keeps its way out, and
      // still fades.
      const ended = project([nest(30), video("B", 30, 30, { assetId: "b", transitionIn: { kind, frames: 10 } })]);
      expect(asDrawn(ended.tracks[0], ended.tracks[0].clips[0]), kind).toBe(ended.tracks[0].clips[0]);
      expect(laid(ended, 29), kind).toEqual([0]);
    }
  });

  it("a shape or a text before the new clip plays on solid under it too, its own way out left out, and never fades to nothing and back", () => {
    const shape = { id: "A", type: "shape", shape: "ellipse", width: 300, height: 300, stroke: null, strokeWidth: 1, dash: "solid", fill: "#ff0000", start: 0, duration: 30, transform: { ...DEFAULT_TRANSFORM }, transitionOut: { kind: "fade", frames: 10 } } as Clip;
    const words = text("A", 0, 30, { animationOut: { preset: "fade", frames: 10 } });
    for (const kind of FROM_BEFORE) {
      for (const a of [shape, words]) {
        const d = project([a, video("B", 30, 30, { assetId: "b", transitionIn: { kind, frames: 10, ...(kind === "custom" ? { from: { opacity: 0 } } : {}) } })]);
        const drawnA = asDrawn(d.tracks[0], d.tracks[0].clips[0]);
        expect(a.type === "shape" ? (drawnA as { transitionOut?: unknown }).transitionOut : (drawnA as { animationOut?: unknown }).animationOut, `${kind} ${a.type}`).toBeNull();
        // Solid up to the cut, where it goes on under the new clip as it is.
        for (const at of [20, 25, 29]) expect(clipLook(drawnA, at, size).alpha, `${kind} ${a.type} ${at}`).toBe(1);
        expect(names(d, 30), `${kind} ${a.type}`).toEqual(["A tail", "B"]);
      }
    }
    // After a kind that does not blend from it, each keeps its way out.
    for (const a of [shape, words]) {
      const d = project([a, video("B", 30, 30, { assetId: "b", transitionIn: { kind: "fade", frames: 10 } })]);
      expect(asDrawn(d.tracks[0], d.tracks[0].clips[0])).toBe(d.tracks[0].clips[0]);
      expect(clipLook(d.tracks[0].clips[0], 29, size).alpha).toBe(0);
    }
  });

  it("need a clip that ends exactly at the cut, on the same track, and a video or an image coming in", () => {
    for (const kind of FROM_BEFORE) {
      const gap = project([video("A", 0, 29), video("B", 30, 30, { transitionIn: { kind, frames: 10 } })]);
      expect(names(gap, 35), kind).toEqual(["B"]);
      const alone = project([video("B", 30, 30, { transitionIn: { kind, frames: 10 } })]);
      expect(names(alone, 35), kind).toEqual(["B"]);
      // On another track the clip under it has not ended: it is drawn as any clip is, and is no tail.
      const across = project([video("A", 0, 60)]);
      across.tracks.splice(1, 0, { id: "o1", kind: "overlay", name: "Overlay 1", muted: false, hidden: false, locked: false, clips: [video("B", 30, 30, { transitionIn: { kind, frames: 10 } })] });
      expect(names(across, 35), kind).toEqual(["A", "B"]);
      // A nest coming in has its own clips to play, and blends from nothing.
      const nest: NestClip = {
        id: "N", type: "nest", start: 30, duration: 30, in: 0, volume: 1, transform: { ...DEFAULT_TRANSFORM }, transitionIn: { kind, frames: 10 },
        tracks: [{ id: "v1", kind: "video", name: "Video 1", muted: false, hidden: false, locked: false, clips: [video("a", 0, 30)] as never }],
      };
      expect(names(project([video("A", 0, 30), nest]), 35), kind).toEqual(["N"]);
    }
  });

  it("after an empty slot each plays as if nothing came before it, and the slot never draws", () => {
    const slot = { id: "S", type: "placeholder", start: 0, duration: 30, transform: { ...DEFAULT_TRANSFORM }, accepts: "visual", slot: { name: "hero_clip" }, transitionOut: { kind: "dip", frames: 10 } } as Clip;
    for (const kind of FROM_BEFORE) {
      const b = video("B", 30, 30, { transitionIn: { kind, frames: 10 } });
      const withSlot = project([slot, b]);
      expect(crossfadeFrom(withSlot.tracks[0], b), kind).toBeNull();
      for (const frame of [29, 30, 35, 39, 40]) {
        const after = drawn(withSlot, frame);
        const alone = drawn(project([b]), frame);
        expect(after.onFrame, `${kind} ${frame}`).toEqual(alone.onFrame);
        expect(after.asked, `${kind} ${frame}`).toEqual(alone.asked);
      }
    }
  });

  it("one that is too short to hold a frame leaves the cut, and the outgoing clip's own way out, as they are", () => {
    for (const kind of FROM_BEFORE) {
      // A one-frame clip with an effect at each end has room for neither.
      const d = project([video("A", 0, 30, { transitionOut: { kind: "fade", frames: 10 } }), video("B", 30, 1, { transitionIn: { kind, frames: 10 }, transitionOut: { kind: "fade", frames: 10 } })]);
      expect(names(d, 30), kind).toEqual(["B"]);
      expect(asDrawn(d.tracks[0], d.tracks[0].clips[0]), kind).toBe(d.tracks[0].clips[0]);
    }
  });
});

describe("the outgoing clip under a wipe and an iris", () => {
  it("plays on as it is, whole, while the new clip is cut over it", () => {
    for (const kind of ["wipe", "iris"]) {
      const d = cut({ kind }, { transform: { ...DEFAULT_TRANSFORM, opacity: 0.8 } });
      const [a, b] = d.tracks[0].clips;
      expect(tailLook(a, b, 33, size), kind).toEqual({ transform: effectiveTransform(a, 33) });
      const { onFrame, asked, canvasOf, layers } = drawn(d, 33);
      expect(asked, kind).toEqual(["wipe"]);
      // A straight onto the frame, then B as the cut layer over it.
      expect(only(onFrame, "set globalAlpha", "drawImage"), kind).toEqual([
        ["set globalAlpha", 0.8],
        ["drawImage", PICTURE.image, -540, -960, 1080, 1920],
        ["set globalAlpha", 1],
        ["drawImage", canvasOf("wipe"), 0, 0],
      ]);
      expect(only(layers.get("wipe")!.calls, "set globalCompositeOperation"), kind).toEqual([["set globalCompositeOperation", "destination-in"]]);
    }
  });
});

describe("the outgoing clip under a spin and a custom one", () => {
  it("plays on as it is, whole, while the new clip turns or travels in over it, so the cut never goes by way of black", () => {
    for (const transitionIn of [{ kind: "spin" }, { kind: "custom", from: { x: 0.2, scale: 1.3, rotation: -6, opacity: 0, blur: 30 }, curve: [0.16, 0.84, 0.3, 1] }]) {
      const d = cut(transitionIn, { transform: { ...DEFAULT_TRANSFORM, opacity: 0.8 } });
      const [a, b] = d.tracks[0].clips;
      expect(names(d, 33), transitionIn.kind).toEqual(["A tail", "B"]);
      expect(tailLook(a, b, 33, size), transitionIn.kind).toEqual({ transform: effectiveTransform(a, 33) });
      const { onFrame } = drawn(d, 33);
      // A straight onto the frame at its own opacity, where it sits, before anything of B.
      const first = onFrame.findIndex(([name]) => name === "drawImage");
      expect(onFrame[first], transitionIn.kind).toEqual(["drawImage", PICTURE.image, -540, -960, 1080, 1920]);
      expect(only(onFrame.slice(0, first), "set globalAlpha").at(-1), transitionIn.kind).toEqual(["set globalAlpha", 0.8]);
      expect(only(onFrame.slice(0, first), "translate"), transitionIn.kind).toEqual([["translate", 540, 960]]);
      // Once B has arrived, A is gone.
      expect(names(d, 40), transitionIn.kind).toEqual(["B"]);
    }
  });
});

describe("the outgoing clip under a push", () => {
  it("slides out the way the new clip slides in, the two edge to edge the whole way", () => {
    for (const [direction, axis, way] of [["left", "x", -1], ["right", "x", 1], ["up", "y", -1], ["down", "y", 1]] as const) {
      const d = cut({ kind: "push", direction });
      const [a, b] = d.tracks[0].clips;
      for (const frame of [30, 33, 36, 39]) {
        const gone = ease("ease_in_out", (frame - 29) / 10);
        const under = tailLook(a, b, frame, size).transform;
        const over = clipLook(b, frame, size).transform;
        expect(under[axis], `${direction} ${frame}`).toBeCloseTo(0.5 + way * gone, 12);
        expect(under[axis] - over[axis], `${direction} ${frame}`).toBeCloseTo(way, 12);
        expect(tailLook(a, b, frame, size), direction).not.toHaveProperty("blur");
      }
    }
  });

  it("goes by the new clip's ease or curve, from its own place and with its own keyframes", () => {
    const d = cut({ kind: "push", curve: [0.2, 0, 0, 1] }, { transform: { ...DEFAULT_TRANSFORM, x: 0.4, scale: 0.5 }, keyframes: { y: [{ at: 0, value: 0.2 }, { at: 40, value: 0.6 }] } });
    const [a, b] = d.tracks[0].clips;
    const gone = bezierAt([0.2, 0, 0, 1], 0.4);
    expect(tailLook(a, b, 33, size).transform).toEqual({ ...effectiveTransform(a, 33), x: 0.4 - gone });
    expect(clipLook(b, 33, size).transform.x).toBe(0.5 + (1 - gone));
    expect(tailLook(cut({ kind: "push", ease: "linear" }).tracks[0].clips[0], cut({ kind: "push", ease: "linear" }).tracks[0].clips[1], 33, size).transform.x).toBe(0.5 - 0.4);
  });

  it("is drawn with the new clip as one picture, smeared along their slide: both painted at each moment, the old one first, where the push has each", () => {
    const { onFrame, asked, layers, canvasOf } = drawn(cut({ kind: "push", ease: "linear" }), 33);
    expect(asked).toEqual(["motion", "motion-spread"]);
    // Neither is drawn on the frame itself, and nothing is laid under the line: the frame gets the one smear, once.
    expect(only(onFrame, "translate", "rect")).toEqual([]);
    expect(only(onFrame, "drawImage")).toEqual([["drawImage", canvasOf("motion-spread"), 0, 0]]);
    // Eight moments of a half-open shutter, two pictures at each, centred on where the push has each at the frame.
    const places = only(layers.get("motion")!.calls, "translate").map(([, x]) => x as number);
    expect(places).toHaveLength(16);
    const mean = (xs: number[]) => xs.reduce((n, x) => n + x, 0) / xs.length;
    expect(mean(places.filter((_, i) => i % 2 === 0))).toBeCloseTo((0.5 - 0.4) * 1080, 6);
    expect(mean(places.filter((_, i) => i % 2 === 1))).toBeCloseTo((0.5 + 0.6) * 1080, 6);
    // At each moment the two are edge to edge.
    for (let i = 0; i < 16; i += 2) expect(places[i + 1] - places[i]).toBeCloseTo(1080, 6);
  });

  it("is smeared along its slide whatever its own motion blur, with the new clip", () => {
    for (const [a, b] of [[{}, {}], [{ motionBlur: 0.5 }, {}], [{ motionBlur: 0.5 }, { motionBlur: 0.5 }]]) {
      expect(drawn(cut({ kind: "push" }, a, b), 34).asked).toEqual(["motion", "motion-spread"]);
    }
    // Two that cannot be one picture (here the new clip a little see-through) keep their own: none, and each is sharp;
    // with their own, each is smeared on its own.
    expect(drawn(cut({ kind: "push" }, {}, { transform: { ...DEFAULT_TRANSFORM, opacity: 0.9 } }), 34).asked).toEqual([]);
    expect(drawn(cut({ kind: "push" }, { motionBlur: 0.5 }, { motionBlur: 0.5, transform: { ...DEFAULT_TRANSFORM, opacity: 0.9 } }), 34).asked).toEqual(["motion", "motion-spread", "motion", "motion-spread"]);
    // Under a wipe it stands still, so there is nothing to smear.
    expect(drawn(cut({ kind: "wipe" }, { motionBlur: 0.5 }), 34).asked).toEqual(["wipe"]);
  });

  it("two clips that cannot be one picture are drawn as a push always was: sharp, and with no floor, unless a clip's own motion blur asks", () => {
    const B = (b: Record<string, unknown> = {}) => video("B", 30, 30, { assetId: "b", transitionIn: { kind: "push", frames: 10 }, ...b });
    const nest: NestClip = {
      id: "A", type: "nest", start: 0, duration: 30, in: 0, volume: 1, transform: { ...DEFAULT_TRANSFORM },
      tracks: [{ id: "v1", kind: "video", name: "Video 1", muted: false, hidden: false, locked: false, clips: [video("a", 0, 60)] as never }],
    };
    const shape = { id: "A", type: "shape", shape: "ellipse", width: 300, height: 300, stroke: null, strokeWidth: 1, dash: "solid", fill: "#ff0000", start: 0, duration: 30, transform: { ...DEFAULT_TRANSFORM } } as Clip;
    const apart: [string, TimelineDoc][] = [
      ["a nest before it", project([nest, B()])],
      ["a shape before it", project([shape, B()])],
      ["a text before it", project([text("A", 0, 30), B()])],
      ["the new clip tilted", cut({ kind: "push" }, {}, { tilt: { x: 30, y: 0 } })],
      ["the new clip in a blend of its own", cut({ kind: "push" }, {}, { blend: "screen" })],
      ["the new clip a little see-through", cut({ kind: "push" }, {}, { transform: { ...DEFAULT_TRANSFORM, opacity: 0.9 } })],
    ];
    for (const [what, d] of apart) {
      expect(names(d, 34), what).toEqual(["A tail", "B"]);
      const { onFrame, asked } = drawn(d, 34);
      expect(asked.filter((use) => use === "motion" || use === "motion-spread" || use === "seam"), what).toEqual([]);
      expect(only(onFrame, "clip"), what).toEqual([]);
    }
    // The old clip's own motion blur still smears it, and lays the floor under the line.
    const own = drawn(cut({ kind: "push" }, { motionBlur: 0.5 }, { blend: "screen" }), 34);
    expect(own.asked).toEqual(["motion", "motion-spread"]);
    expect(only(own.onFrame, "clip")).toEqual([["clip"]]);
  });

  it("the line between the two is where the frame's own edge has been pushed to", () => {
    const seam = (direction: string, moment: number) => pushSeam(cut({ kind: "push", direction, ease: "linear" }).tracks[0].clips[1], size, moment);
    // Four tenths of the way: to the left, the new clip's left edge has come in from 1080 to 648.
    expect(seam("left", 33)).toEqual({ horizontal: true, at: expect.closeTo(0.6 * 1080, 9), toward: -1 });
    expect(seam("right", 33)).toEqual({ horizontal: true, at: expect.closeTo(0.4 * 1080, 9), toward: 1 });
    expect(seam("up", 33)).toEqual({ horizontal: false, at: expect.closeTo(0.6 * 1920, 9), toward: -1 });
    expect(seam("down", 33.5)).toEqual({ horizontal: false, at: expect.closeTo(0.45 * 1920, 9), toward: 1 });
    // No other kind has one, nor a push that has no frames to run in.
    for (const kind of ["crossfade", "wipe", "iris", "blur", "slide"]) expect(pushSeam(cut({ kind }).tracks[0].clips[1], size, 33), kind).toBeNull();
    expect(pushSeam(video("B", 30, 30), size, 33)).toBeNull();
  });

  it("drawn apart, the old clip is laid once more under the strip the line crosses while the shutter is open, so nothing under the two shows between them", () => {
    // Half open, at frame 34: the shutter runs from 33.75 to 34.25, the line from 0.525 to 0.475 of the width. The new
    // clip is a little see-through, so the two are not drawn as one.
    const { onFrame, canvasOf } = drawn(cut({ kind: "push", ease: "linear" }, { motionBlur: 0.5 }, { motionBlur: 0.5, transform: { ...DEFAULT_TRANSFORM, opacity: 0.9 } }), 34);
    const [lo, hi] = [0.475 * 1080, 0.525 * 1080];
    const strip = onFrame.slice(2, 14);
    expect(strip).toEqual([
      ["save"],
      ["beginPath"],
      ["rect", expect.closeTo(lo, 9), 0, expect.closeTo(hi - lo, 9), 1920],
      ["clip"],
      // The old clip as it was when the shutter opened: it still reaches the far side of the strip.
      ["save"],
      ["set globalAlpha", 1],
      ["translate", expect.closeTo((0.5 - 0.475) * 1080, 9), 960],
      ["rotate", 0],
      ["scale", 1, 1],
      ["drawImage", PICTURE.image, -540, -960, 1080, 1920],
      ["restore"],
      ["restore"],
    ]);
    // Then each as its own smear.
    expect(only(onFrame.slice(14), "drawImage")).toEqual([["drawImage", canvasOf("motion-spread"), 0, 0], ["drawImage", canvasOf("motion-spread"), 0, 0]]);
  });

  it("a see-through or blended old clip is laid with its floor on one layer, and joins the frame once with its own opacity and blend", () => {
    const A: ResolvedSource = { image: { tag: "A" } as unknown as CanvasImageSource, width: 1080, height: 1920 };
    const joins = (a: Record<string, unknown>, b: Record<string, unknown>, without: LayerUse | null = null) => {
      const { frame, layers, makeLayer } = placedFrame(1080, 1920);
      const d = cut({ kind: "push", ease: "linear" }, a, b);
      const offered = (w: number, h: number, use: LayerUse) => (use === without ? null : makeLayer(w, h, use));
      drawFrame(frame.ctx, d, 34, { resolveSource: (clip) => (clip.id === "A" ? A : PICTURE), finish: null, makeLayer: offered });
      const all = [frame, ...layers.values()];
      // Each drawing on the frame that puts down any of A, with what it was drawn with and whether the floor is in it.
      return frame.drawn
        .filter((d) => picturesIn(all, d).has(A.image))
        .map((d) => {
          const layer = all.find((placed) => placed.canvas === d.image);
          const floored = d.clipped || !!layer?.drawn.some((one) => one.image === A.image && one.clipped);
          return { alpha: d.alpha, composite: d.composite, floored };
        });
    };
    const half = { transform: { ...DEFAULT_TRANSFORM, opacity: 0.5 } };
    const once = (alpha: number, composite = "source-over") => [{ alpha, composite, floored: true }];
    expect(joins({ ...half, motionBlur: 0.5 }, { motionBlur: 0.5 })).toEqual(once(0.5));
    expect(joins(half, { motionBlur: 0.5 })).toEqual(once(0.5)); // the old clip sharp, the new one blurred
    expect(joins({ ...half, motionBlur: 0.5 }, {})).toEqual(once(0.5));
    expect(joins({ blend: "screen", motionBlur: 0.5 }, { motionBlur: 0.5 })).toEqual(once(1, "screen"));
    expect(joins({ ...half, blend: "multiply" }, { motionBlur: 1 })).toEqual(once(0.5, "multiply"));
    // With no layer for it, the old clip is drawn once without its floor, rather than twice.
    expect(joins(half, { motionBlur: 0.5 }, "seam")).toEqual([{ alpha: 0.5, composite: "source-over", floored: false }]);
    // Only these ask for the layer: a solid old clip in the normal blend is floored on the frame, as it was.
    expect(drawn(cut({ kind: "push" }, half, { motionBlur: 0.5 }), 34).asked).toEqual(["seam", "motion", "motion-spread"]);
    // Two drawn alike are one picture, with no floor and no seam.
    expect(drawn(cut({ kind: "push" }, {}, { motionBlur: 0.5 }), 34).asked).toEqual(["motion", "motion-spread"]);
  });

  it("the strip is as wide as the wider shutter of the two, whichever clip has it, and going down it lies across the frame", () => {
    // Drawn apart: the new clip a little see-through.
    const strip = (a: Record<string, unknown>, b: Record<string, unknown>, direction = "left") =>
      only(drawn(cut({ kind: "push", direction, ease: "linear" }, a, { ...b, transform: { ...DEFAULT_TRANSFORM, opacity: 0.9 } }), 34).onFrame, "rect").map((call) => call.slice(1));
    expect(strip({ motionBlur: 1 }, {})).toEqual([[expect.closeTo(0.45 * 1080, 9), 0, expect.closeTo(0.1 * 1080, 9), 1920]]);
    expect(strip({}, { motionBlur: 1 })).toEqual([[expect.closeTo(0.45 * 1080, 9), 0, expect.closeTo(0.1 * 1080, 9), 1920]]);
    expect(strip({ motionBlur: 0.2 }, { motionBlur: 1 })).toEqual([[expect.closeTo(0.45 * 1080, 9), 0, expect.closeTo(0.1 * 1080, 9), 1920]]);
    expect(strip({ motionBlur: 1 }, {}, "down")).toEqual([[0, expect.closeTo(0.45 * 1920, 9), 1080, expect.closeTo(0.1 * 1920, 9)]]);
  });

  it("drawn apart, a push lays it only where a clip's own motion blur asks; drawn as one, or under any other kind, nothing more is drawn", () => {
    const apart = { transform: { ...DEFAULT_TRANSFORM, opacity: 0.9 } };
    expect(only(drawn(cut({ kind: "push" }, {}, apart), 34).onFrame, "rect", "clip")).toEqual([]);
    expect(only(drawn(cut({ kind: "push" }, { motionBlur: 0.5 }, apart), 34).onFrame, "rect", "clip").map(([name]) => name)).toEqual(["rect", "clip"]);
    expect(only(drawn(cut({ kind: "push" }), 34).onFrame, "rect", "clip")).toEqual([]);
    for (const kind of ["crossfade", "wipe", "iris", "blur"]) {
      expect(only(drawn(cut({ kind }, { motionBlur: 1 }, { motionBlur: 1 }), 34).onFrame, "rect", "clip"), kind).toEqual([]);
    }
  });

  it("a push that holds jumps both clips on its last frame: neither is blurred there, and no floor is laid", () => {
    const d = cut({ kind: "push", ease: "hold" }, { motionBlur: 1 }, { motionBlur: 1 });
    const [a, b] = d.tracks[0].clips;
    // Read just before its last frame, for that frame's shutter, the old clip is where that frame has it: gone.
    expect(tailLook(a, b, 39, size, 38.75).transform).toEqual(tailLook(a, b, 39, size).transform);
    expect(pushSeam(b, size, 38.75, 39)).toEqual(pushSeam(b, size, 39));
    for (const frame of [38, 39, 40]) {
      const { onFrame, asked } = drawn(d, frame);
      expect(asked, `frame ${frame}`).toEqual([]);
      expect(only(onFrame, "rect", "clip"), `frame ${frame}`).toEqual([]);
    }
  });

  it("with no clip before it, a push is a slide in on its own, smeared along it", () => {
    const alone = project([video("B", 30, 30, { transitionIn: { kind: "push", frames: 10, ease: "linear" } })]);
    const { asked, layers } = drawn(alone, 33);
    expect(asked).toEqual(["motion", "motion-spread"]);
    const places = only(layers.get("motion")!.calls, "translate").map(([, x]) => x as number);
    expect(places.reduce((n, x) => n + x, 0) / places.length).toBeCloseTo((0.5 + 0.6) * 1080, 6);
    // Held, it does not move until its last frame, and is drawn once.
    const held = project([video("B", 30, 30, { transitionIn: { kind: "push", frames: 10, ease: "hold" } })]);
    expect(only(drawn(held, 33).onFrame, "translate")).toEqual([["translate", (0.5 + 1) * 1080, 960]]);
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

  it("a nest as the outgoing clip is drawn where it sits, at its own size, while it blurs", () => {
    // A nest whose clip runs on past the nest's own end, so it still has something to show under the cut.
    const nest: NestClip = {
      id: "A", type: "nest", start: 0, duration: 30, in: 0, volume: 1, transform: { ...DEFAULT_TRANSFORM },
      tracks: [{ id: "v1", kind: "video", name: "Video 1", muted: false, hidden: false, locked: false, clips: [video("a", 0, 60)] as never }],
    };
    const B: ResolvedSource = { image: { tag: "B" } as unknown as CanvasImageSource, width: 1080, height: 1920 };
    for (const k of [1, 0.5]) {
      const d = project([nest, video("B", 30, 30, { assetId: "b", transitionIn: { kind: "blur", frames: 10 } })]);
      const { frame, layers, makeLayer } = placedFrame(1080, 1920, k);
      drawFrame(frame.ctx, d, 34, { resolveSource: (clip) => (clip.id === "B" ? B : PICTURE), finish: null, makeLayer });
      const at = (x: number, y: number) => landing(frame, layers.values(), PICTURE.image, PICTURE, x, y);
      expect([at(0, 0), at(1080, 1920)], `at ${k}`).toEqual([{ x: expect.closeTo(0, 6), y: expect.closeTo(0, 6) }, { x: expect.closeTo(1080 * k, 6), y: expect.closeTo(1920 * k, 6) }]);
    }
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
