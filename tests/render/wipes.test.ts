import { describe, expect, it } from "vitest";
import { drawFrame, type Ctx2D, type LayerUse, type ResolvedSource } from "@/lib/render/compositor";
import { DEFAULT_SOFTNESS, clipLook, transitionScalePeak, type Wipe } from "@/lib/render/effects";
import { cutToWipe } from "@/lib/render/wipe";
import { bezierAt, ease, effectiveTransform } from "@/lib/timeline/keyframes";
import { DEFAULT_TRANSFORM, type Clip, type NestClip, type TimelineDoc } from "@/lib/timeline";
import { text, video } from "../editor/fixtures";
import { docWithCaptions } from "../helpers/docs";
import { fakeCtx, type Call, type FakeGradient } from "./fake-ctx";

const doc = { width: 1000, height: 500, fps: 30 };
const tf = { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, fit: "cover" as const };

// A 60-frame video from frame 100.
function media(over: Record<string, unknown> = {}): Clip {
  return { id: "c", type: "video", start: 100, duration: 60, transform: tf, assetId: "a", in: 0, speed: 1, volume: 1, ...over } as Clip;
}
// The look at share p of a 10-frame way in (frames 100 to 109) or way out (150 to 159).
const inAt = (transitionIn: Record<string, unknown>, frame: number) => clipLook(media({ transitionIn: { frames: 10, ...transitionIn } }), frame, doc);
const outAt = (transitionOut: Record<string, unknown>, frame: number) => clipLook(media({ transitionOut: { frames: 10, ...transitionOut } }), frame, doc);

describe("a wipe's look", () => {
  it("is an edge that has crossed a share of the frame the way of its direction, the clip showing behind it", () => {
    expect(DEFAULT_SOFTNESS).toBe(0.15);
    expect(inAt({ kind: "wipe" }, 103).wipe).toEqual({ shape: "edge", direction: "left", along: ease("ease_in_out", 0.4), softness: 0.15, ahead: false });
    expect(inAt({ kind: "wipe", direction: "down", softness: 0.5 }, 100).wipe).toEqual({ shape: "edge", direction: "down", along: ease("ease_in_out", 0.1), softness: 0.5, ahead: false });
    expect(inAt({ kind: "wipe", softness: 0 }, 108).wipe).toEqual({ shape: "edge", direction: "left", along: ease("ease_in_out", 0.9), softness: 0, ahead: false });
  });

  it("on the way out the edge crosses the same way, and the clip shows ahead of it until it is gone", () => {
    expect(outAt({ kind: "wipe", direction: "right" }, 153).wipe).toEqual({ shape: "edge", direction: "right", along: ease("ease_in_out", 0.4), softness: 0.15, ahead: true });
    expect(outAt({ kind: "wipe" }, 159).wipe).toEqual({ shape: "edge", direction: "left", along: 1, softness: 0.15, ahead: true });
  });

  it("leaves the clip where it is and as solid as it is, and is gone once the clip is all in", () => {
    const look = inAt({ kind: "wipe" }, 103);
    expect(look.transform).toEqual(effectiveTransform(media(), 103));
    expect(look.alpha).toBe(1);
    expect(look).not.toHaveProperty("blur");
    // The last frame in, the frames between, and a clip with no transition: no key at all.
    expect(inAt({ kind: "wipe" }, 109)).toEqual(clipLook(media(), 109, doc));
    expect(inAt({ kind: "wipe" }, 130)).not.toHaveProperty("wipe");
    expect(clipLook(media(), 103, doc)).not.toHaveProperty("wipe");
  });

  it("eases in and out when it says nothing, else travels by its ease or curve, and never past either end of the frame", () => {
    // Slow off the mark, quickest through the middle, slow into the far side: a cut that reads as a move.
    const along = Array.from({ length: 10 }, (_, i) => (inAt({ kind: "wipe" }, 100 + i).wipe as Extract<Wipe, { shape: "edge" }> | undefined)?.along ?? 1);
    expect(along.map((a) => +a.toFixed(4))).toEqual([0.004, 0.032, 0.108, 0.256, 0.5, 0.744, 0.892, 0.968, 0.996, 1]);
    expect(inAt({ kind: "wipe", ease: "linear" }, 103).wipe).toMatchObject({ along: 0.4 });
    expect(inAt({ kind: "wipe", ease: "ease_out" }, 103).wipe).toMatchObject({ along: ease("ease_out", 0.4) });
    const curve = [0.6, 0, 0.9, 0.4];
    expect(outAt({ kind: "wipe", curve }, 153).wipe).toMatchObject({ along: bezierAt(curve as never, 0.4) });
    const over = [0.3, 2.4, 0.6, 1]; // well past the end, then back
    for (let i = 0; i < 9; i++) {
      const wipe = inAt({ kind: "wipe", curve: over }, 100 + i).wipe as Extract<Wipe, { shape: "edge" }> | undefined;
      // Where the curve is past its end the clip is all in, and nothing is cut.
      expect(wipe?.along ?? 1).toBeGreaterThanOrEqual(0);
      expect(wipe?.along ?? 1).toBeLessThanOrEqual(1);
    }
    // A hold shows nothing of the clip until the last frame.
    expect(inAt({ kind: "wipe", ease: "hold" }, 108).wipe).toMatchObject({ along: 0 });
    expect(inAt({ kind: "wipe", ease: "hold" }, 109)).not.toHaveProperty("wipe");
  });
});

describe("an iris's look", () => {
  it("is a circle about the frame's middle that opens on the way in and closes on the way out", () => {
    expect(inAt({ kind: "iris" }, 103).wipe).toEqual({ shape: "circle", open: ease("ease_in_out", 0.4), softness: 0.15 });
    expect(inAt({ kind: "iris", softness: 1 }, 100).wipe).toEqual({ shape: "circle", open: ease("ease_in_out", 0.1), softness: 1 });
    expect(inAt({ kind: "iris" }, 109)).not.toHaveProperty("wipe");
    expect(outAt({ kind: "iris" }, 153).wipe).toEqual({ shape: "circle", open: 1 - ease("ease_in_out", 0.4), softness: 0.15 });
    expect(outAt({ kind: "iris", softness: 0 }, 159).wipe).toEqual({ shape: "circle", open: 0, softness: 0 });
    expect(outAt({ kind: "iris" }, 149)).not.toHaveProperty("wipe");
  });

  it("takes no direction, moves nothing, eases in and out when it says nothing, and follows its ease", () => {
    expect(inAt({ kind: "iris", direction: "up" }, 103).wipe).toEqual({ shape: "circle", open: ease("ease_in_out", 0.4), softness: 0.15 });
    expect(inAt({ kind: "iris", ease: "linear" }, 103).wipe).toEqual({ shape: "circle", open: 0.4, softness: 0.15 });
    expect(inAt({ kind: "iris" }, 103).transform).toEqual(effectiveTransform(media(), 103));
    expect(inAt({ kind: "iris", ease: "ease_in" }, 103).wipe).toMatchObject({ open: ease("ease_in", 0.4) });
    expect(outAt({ kind: "iris", ease: "ease_in" }, 153).wipe).toMatchObject({ open: 1 - ease("ease_in", 0.4) });
  });
});

describe("a push's look", () => {
  it("slides the clip in a whole frame along its direction, easing in and out, with nothing else changed", () => {
    const e = ease("ease_in_out", 0.4);
    expect(inAt({ kind: "push" }, 103).transform).toEqual({ ...effectiveTransform(media(), 103), x: 0.5 + (1 - e) });
    expect(inAt({ kind: "push", direction: "right" }, 103).transform.x).toBe(0.5 - (1 - e));
    expect(inAt({ kind: "push", direction: "up" }, 103).transform.y).toBe(0.5 + (1 - e));
    expect(inAt({ kind: "push", direction: "down" }, 103).transform.y).toBe(0.5 - (1 - e));
    const look = inAt({ kind: "push" }, 103);
    expect([look.alpha, look.smear, look.dip]).toEqual([1, null, null]);
    expect(look).not.toHaveProperty("wipe");
    expect(inAt({ kind: "push" }, 109)).toEqual(clipLook(media(), 109, doc));
  });

  it("follows an ease or a curve of its own", () => {
    expect(inAt({ kind: "push", ease: "linear" }, 103).transform.x).toBe(0.5 + (1 - 0.4));
    const curve = [0.2, 0, 0, 1];
    expect(inAt({ kind: "push", curve }, 103).transform.x).toBe(0.5 + (1 - bezierAt(curve as never, 0.4)));
  });

  it("none of the three draws the clip larger than it is", () => {
    for (const kind of ["wipe", "iris", "push"]) expect(transitionScalePeak({ transitionIn: { kind, frames: 10 } as never, transitionOut: null })).toBe(1);
  });
});

const only = (calls: Call[], ...names: string[]) => calls.filter(([name]) => names.includes(name));
const SMOOTH = [0, 0.1563, 0.5, 0.8438, 1];
const rising = SMOOTH.map((a, i) => [i / 4, `rgba(0,0,0,${a})`]);
const falling = SMOOTH.map((_, i) => [i / 4, `rgba(0,0,0,${SMOOTH[4 - i]})`]);

// What cutToWipe does to a layer that stands as a 1000 × 500 frame does, drawn k times its size.
function cut(wipe: Wipe, k = 1) {
  const { ctx, calls } = fakeCtx();
  cutToWipe(ctx, doc, wipe, k);
  const fill = only(calls, "set fillStyle")[0][1];
  const stops = typeof fill === "string" ? fill : (fill as FakeGradient).stops;
  return { calls: calls.map((call): Call => (call[0] === "set fillStyle" ? ["set fillStyle"] : call)), stops };
}
const edge = (over: Partial<Extract<Wipe, { shape: "edge" }>> = {}): Wipe => ({ shape: "edge", direction: "right", along: 0.5, softness: 0.2, ahead: false, ...over });

describe("a wipe's cut of a layer", () => {
  it("keeps what is behind the edge, through a soft band as wide as its softness of the frame, and fills past the frame on every side", () => {
    // Going right over a frame 1000 wide: a band of 200, so the edge's front travels 1200 in all and is at 600.
    expect(cut(edge())).toEqual({
      calls: [["set globalCompositeOperation", "destination-in"], ["createLinearGradient", 600, 0, 400, 0], ["set fillStyle"], ["fillRect", -1000, -500, 3000, 1500]],
      stops: rising,
    });
  });

  it("starts with nothing of the clip in the frame and ends with all of it, whatever the softness", () => {
    for (const softness of [0, 0.15, 1]) {
      const band = Math.max(softness * 1000, 1);
      // Not begun: the front is at the frame's left edge, where the band is still wholly outside.
      expect(only(cut(edge({ along: 0, softness })).calls, "createLinearGradient")).toEqual([["createLinearGradient", 0, 0, -band, 0]]);
      // Done: the band's solid end has reached the right edge.
      const [, x0, , x1] = only(cut(edge({ along: 1, softness })).calls, "createLinearGradient")[0] as number[];
      expect(x0).toBeCloseTo(1000 + band, 9);
      expect(x1).toBeCloseTo(1000, 9);
    }
  });

  it("crosses from the side its direction comes from", () => {
    const line = (direction: "left" | "right" | "up" | "down") => only(cut(edge({ direction })).calls, "createLinearGradient")[0].slice(1);
    expect(line("right")).toEqual([600, 0, 400, 0]);
    expect(line("left")).toEqual([400, 0, 600, 0]); // from the right edge, the clip showing to the right of it
    // Up and down cross the frame's height: 500, with a band of 100.
    expect(line("down")).toEqual([0, 300, 0, 200]);
    expect(line("up")).toEqual([0, 200, 0, 300]);
  });

  it("on the way out takes away what is behind the edge, by the same band", () => {
    const out = cut(edge({ ahead: true }));
    expect(out.calls[0]).toEqual(["set globalCompositeOperation", "destination-out"]);
    expect(out.calls.slice(1)).toEqual(cut(edge()).calls.slice(1));
    expect(out.stops).toEqual(rising);
  });

  it("with no softness has an edge one canvas pixel wide, so it is clean and never jagged at any size", () => {
    expect(only(cut(edge({ softness: 0 })).calls, "createLinearGradient")).toEqual([["createLinearGradient", 500.5, 0, 499.5, 0]]);
    // A half-size canvas: one of its pixels is two of the project's.
    expect(only(cut(edge({ softness: 0 }), 0.5).calls, "createLinearGradient")).toEqual([["createLinearGradient", 501, 0, 499, 0]]);
    // A band wider than that is the same share of the frame at any size.
    expect(cut(edge(), 0.5)).toEqual(cut(edge(), 1));
  });
});

describe("an iris's cut of a layer", () => {
  const reach = Math.hypot(1000, 500) / 2;
  const circle = (open: number, softness = 0.2): Wipe => ({ shape: "circle", open, softness });

  it("keeps what is inside a circle about the frame's middle, through a soft band as wide as its softness of the way to a corner", () => {
    const band = 0.2 * reach;
    const outer = 0.5 * (reach + band);
    const made = cut(circle(0.5));
    expect(made.calls).toEqual([
      ["set globalCompositeOperation", "destination-in"],
      ["createRadialGradient", 500, 250, outer - band, 500, 250, outer],
      ["set fillStyle"],
      ["fillRect", -1000, -500, 3000, 1500],
    ]);
    expect(made.stops).toEqual(falling);
  });

  it("is open past the corners when it is all the way open, and shows nothing when it is shut", () => {
    const [, , , inner, , , outer] = only(cut(circle(1)).calls, "createRadialGradient")[0] as number[];
    expect(inner).toBeCloseTo(reach, 9); // solid out to the frame's corners
    expect(outer).toBeCloseTo(1.2 * reach, 9);
    // Shut, there is no circle to draw: the whole layer is emptied.
    const shut = cut(circle(0));
    expect(shut.calls).toEqual([["set globalCompositeOperation", "destination-in"], ["set fillStyle"], ["fillRect", -1000, -500, 3000, 1500]]);
    expect(shut.stops).toBe("rgba(0,0,0,0)");
  });

  it("while it is still smaller than its own soft band, is only as solid at its middle as it has opened", () => {
    // A fifth open with a band as wide as the reach: its outer edge is two fifths of the band from the middle, so
    // its middle is as solid as two fifths of the way into the band is.
    const made = cut(circle(0.2, 1));
    const [, , , inner, , , outer] = only(made.calls, "createRadialGradient")[0] as number[];
    expect(inner).toBe(0);
    expect(outer).toBeCloseTo(0.4 * reach, 9);
    expect(made.stops).toEqual([[0, "rgba(0,0,0,0.352)"], [0.25, "rgba(0,0,0,0.216)"], [0.5, "rgba(0,0,0,0.104)"], [0.75, "rgba(0,0,0,0.028)"], [1, "rgba(0,0,0,0)"]]);
  });

  it("with no softness has an edge one canvas pixel wide", () => {
    const [, , , inner, , , outer] = only(cut(circle(0.5, 0), 0.5).calls, "createRadialGradient")[0] as number[];
    expect(outer - inner).toBeCloseTo(2, 9);
  });
});

const PICTURE: ResolvedSource = { image: { tag: "frame" } as unknown as CanvasImageSource, width: 1080, height: 1920 };
type Layer = { ctx: Ctx2D; calls: Call[] };

// 1080 × 1920: track 0 holds video, track 1 text.
function project(videos: Clip[], texts: Clip[] = []): TimelineDoc {
  const d = docWithCaptions("short_9x16");
  d.tracks[0].clips = videos;
  d.tracks[1].clips = texts;
  return d;
}

// Draws a frame k times the project's size, with a layer for each use asked for. layers: false, with none to be had.
function drawn(d: TimelineDoc, frame: number, { k = 1, layers: withLayers = true } = {}) {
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
      if (!withLayers) return null;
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

describe("a wipe on the frame", () => {
  const wipeIn = (extra: Record<string, unknown> = {}, transition: Record<string, unknown> = {}) =>
    video("c", 0, 30, { transitionIn: { kind: "wipe", frames: 10, direction: "right", ...transition }, ...extra });

  it("paints the clip once, plain, on a layer of its own, cuts it there over the frame, and joins the frame once with the clip's opacity and blend", () => {
    const { onFrame, layers, asked, canvasOf } = drawn(project([wipeIn({ transform: { ...DEFAULT_TRANSFORM, x: 0.25, scale: 0.5, opacity: 0.5 }, blend: "screen" })]), 3);
    expect(asked).toEqual(["wipe"]);
    const layer = layers.get("wipe")!.calls;
    // Four of ten frames in, over a frame 1080 wide with a band of 162: the front has eased to 0.256 of 1242.
    const band = 0.15 * 1080;
    const front = ease("ease_in_out", 0.4) * (1080 + band);
    expect(layer.map((call): Call => (call[0] === "set fillStyle" ? ["set fillStyle"] : call))).toEqual([
      ["save"],
      ["setTransform", 1, 0, 0, 1, 0, 0],
      ["clearRect", 0, 0, 1080, 1920],
      ["setTransform", expect.anything()],
      ["save"],
      ["translate", 270, 960],
      ["rotate", 0],
      ["scale", 0.5, 0.5],
      ["drawImage", PICTURE.image, -540, -960, 1080, 1920],
      // The cut is over the frame, wherever the clip sits in it and whatever its size.
      ["restore"],
      ["set globalCompositeOperation", "destination-in"],
      ["createLinearGradient", front, 0, front - band, 0],
      ["set fillStyle"],
      ["fillRect", -1080, -1920, 3240, 5760],
      ["restore"],
    ]);
    expect(onFrame.slice(-6)).toEqual([
      ["save"],
      ["setTransform", 1, 0, 0, 1, 0, 0],
      ["set globalAlpha", 0.5],
      ["set globalCompositeOperation", "screen"],
      ["drawImage", canvasOf("wipe"), 0, 0],
      ["restore"],
    ]);
    expect(only(onFrame, "translate")).toEqual([]); // the frame gets the clip only as the cut layer
  });

  it("is the same share of the picture in a half-size preview as in the export", () => {
    const line = (k: number) => only(drawn(project([wipeIn()]), 3, { k }).layers.get("wipe")!.calls, "createLinearGradient");
    expect(line(0.5)).toEqual(line(1));
  });

  it("the cut is made with nothing of the clip's own drawing left on the layer: not its filter, its corners or its place", () => {
    const toned = wipeIn({ adjust: { brightness: 0.5, blur: 12 }, rounding: 0.2, transform: { ...DEFAULT_TRANSFORM, rotation: 30 } });
    const layer = drawn(project([toned]), 3).layers.get("wipe")!.calls;
    const names = layer.map(([name]) => name);
    // The clip sets a filter and a clip region while it is drawn, inside a save of its own.
    const saved = names.indexOf("save", 1);
    const restored = names.indexOf("restore");
    expect(saved).toBeGreaterThan(0);
    for (const name of ["set filter", "clip", "rotate", "drawImage"]) {
      expect(names.indexOf(name), name).toBeGreaterThan(saved);
      expect(names.lastIndexOf(name), name).toBeLessThan(restored);
    }
    // Everything of the cut comes after it is undone.
    expect(names.slice(restored + 1)).toEqual(["set globalCompositeOperation", "createLinearGradient", "set fillStyle", "fillRect", "restore"]);
  });

  it("costs nothing once the clip is all in, and nothing for a clip with no wipe", () => {
    expect(drawn(project([wipeIn()]), 9).asked).toEqual([]); // the last frame in
    expect(drawn(project([wipeIn()]), 20).asked).toEqual([]);
    const plain = fakeCtx();
    const done = fakeCtx();
    drawFrame(plain.ctx, project([video("c", 0, 30)]), 20);
    drawFrame(done.ctx, project([wipeIn()]), 20);
    expect(done.calls).toEqual(plain.calls);
  });

  it("with no layer to be had, the clip is drawn whole where it is", () => {
    const { onFrame, asked } = drawn(project([wipeIn()]), 3, { layers: false });
    expect(asked).toEqual(["wipe"]);
    expect(only(onFrame, "createLinearGradient", "set globalCompositeOperation")).toEqual([]);
    expect(onFrame).toContainEqual(["drawImage", PICTURE.image, -540, -960, 1080, 1920]);
  });

  it("on the way out takes the clip away behind the edge, and an iris closes on it until nothing is left", () => {
    const out = video("c", 0, 30, { transitionOut: { kind: "wipe", frames: 10 } });
    expect(only(drawn(project([out]), 25).layers.get("wipe")!.calls, "set globalCompositeOperation")).toEqual([["set globalCompositeOperation", "destination-out"]]);
    const iris = video("c", 0, 30, { transitionOut: { kind: "iris", frames: 10 } });
    const closing = drawn(project([iris]), 25).layers.get("wipe")!.calls;
    expect(only(closing, "createRadialGradient")).toHaveLength(1);
    expect(only(closing, "createRadialGradient")[0].slice(1, 3)).toEqual([540, 960]);
    const shut = drawn(project([iris]), 29).layers.get("wipe")!.calls;
    expect(only(shut, "createRadialGradient")).toEqual([]);
    expect(only(shut, "set fillStyle")).toEqual([["set fillStyle", "rgba(0,0,0,0)"]]);
  });

  it("cuts a shape as it does a video, as one picture", () => {
    const d = docWithCaptions("short_9x16");
    d.tracks.push({ id: "sh", kind: "shape", name: "Shapes", muted: false, hidden: false, locked: false, clips: [] });
    const box = { id: "s", type: "shape", shape: "rect", width: 200, height: 100, stroke: "#ffffff", strokeWidth: 4, dash: "solid", fill: "#ff0000", start: 0, duration: 30, transform: { ...DEFAULT_TRANSFORM }, transitionIn: { kind: "iris", frames: 10 } } as Clip;
    d.tracks.at(-1)!.clips = [box];
    const { onFrame, layers, asked } = drawn(d, 3);
    expect(asked).toEqual(["wipe"]);
    expect(only(layers.get("wipe")!.calls, "fill", "stroke", "createRadialGradient", "fillRect").map(([name]) => name)).toEqual(["fill", "stroke", "createRadialGradient", "fillRect"]);
    expect(only(onFrame, "fill", "stroke")).toEqual([]);
  });

  it("text keeps its own animations: a wipe set on it by hand is not read", () => {
    const t = text("t", 0, 30, { transitionIn: { kind: "wipe", frames: 10 } } as never);
    const a = fakeCtx();
    const b = fakeCtx();
    drawFrame(a.ctx, project([], [t]), 3);
    drawFrame(b.ctx, project([], [text("t", 0, 30)]), 3);
    expect(a.calls).toEqual(b.calls);
  });
});

describe("a wipe beside the other effects", () => {
  it("cuts a clip with motion blur after it is smeared: the smear is what the edge crosses", () => {
    const mover = video("c", 0, 30, {
      transform: { ...DEFAULT_TRANSFORM, scale: 0.25 },
      keyframes: { x: [{ at: 0, value: 0.2 }, { at: 10, value: 0.8 }] },
      motionBlur: 1,
      transitionIn: { kind: "wipe", frames: 10 },
    });
    const { asked, layers, onFrame, canvasOf } = drawn(project([mover]), 3);
    expect(asked).toEqual(["motion", "motion-spread", "wipe"]);
    const layer = layers.get("wipe")!.calls;
    expect(layer.slice(3, 8)).toEqual([
      ["setTransform", expect.anything()],
      ["save"],
      ["setTransform", 1, 0, 0, 1, 0, 0],
      ["drawImage", canvasOf("motion-spread"), 0, 0],
      ["restore"],
    ]);
    expect(only(layer, "createLinearGradient")).toHaveLength(1);
    expect(only(onFrame, "drawImage")).toEqual([["drawImage", canvasOf("wipe"), 0, 0]]);
  });

  it("a nest is drawn whole before its own wipe begins, so a clip wiping inside it keeps its own", () => {
    const inner = video("a", 0, 30, { transitionIn: { kind: "wipe", frames: 10, direction: "up" } });
    const nest: NestClip = {
      id: "n1", type: "nest", start: 0, duration: 30, in: 0, volume: 1, transform: { ...DEFAULT_TRANSFORM },
      transitionIn: { kind: "iris", frames: 10 },
      tracks: [{ id: "v1", kind: "video", name: "Video 1", muted: false, hidden: false, locked: false, clips: [inner] as never }],
    };
    const { asked, layers, onFrame, canvasOf } = drawn(project([nest]), 3);
    expect(asked).toEqual(["wipe", "nest", "wipe"]);
    const layer = layers.get("wipe")!.calls;
    // The layer is used twice, one use after the other: the inner clip's, joined to the nest's layer, then the nest's.
    expect(only(layer, "clearRect")).toHaveLength(2);
    expect(only(layer, "save", "restore").map(([name]) => name)).toEqual(["save", "save", "restore", "restore", "save", "save", "restore", "restore"]);
    expect(only(layer, "createLinearGradient", "createRadialGradient").map(([name]) => name)).toEqual(["createLinearGradient", "createRadialGradient"]);
    expect(only(layers.get("nest")!.calls, "drawImage")).toEqual([["drawImage", canvasOf("wipe"), 0, 0]]);
    const second = layer.slice(layer.findIndex(([name]) => name === "restore") + 1);
    expect(only(second, "drawImage")).toEqual([["drawImage", canvasOf("nest"), -540, -960, 1080, 1920]]);
    expect(only(onFrame, "drawImage")).toEqual([["drawImage", canvasOf("wipe"), 0, 0]]);
  });
});
