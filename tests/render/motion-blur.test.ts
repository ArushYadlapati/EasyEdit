import { describe, expect, it } from "vitest";
import { affineThrough, applyTo, invert, multiply, placement, toward, type Matrix } from "@/lib/render/affine";
import { drawFrame, type Ctx2D, type LayerUse, type ResolvedSource } from "@/lib/render/compositor";
import { DEFAULT_TRANSFORM, type Clip, type NestClip, type TimelineDoc } from "@/lib/timeline";
import { text, video } from "../editor/fixtures";
import { docWithCaptions } from "../helpers/docs";
import { fakeCtx, type Call } from "./fake-ctx";

const only = (calls: Call[], ...names: string[]) => calls.filter(([name]) => names.includes(name));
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
function drawn(d: TimelineDoc, frame: number, { k = 1, layers: withLayers = true, without = null as LayerUse | null } = {}) {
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
      if (!withLayers || use === without) return null;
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
  // The copies are added up on the spread layer between its first save and restore. Anything after that is the smear
  // that fills the gaps between copies a fast move leaves, which goes back and forth between the two layers: on the
  // motion layer it begins where the layer is cleared to add copies with "lighter", as a painting never is.
  const motionAll = layers.get("motion")?.calls ?? [];
  const spreadAll = layers.get("motion-spread")?.calls ?? [];
  const summed = spreadAll.findIndex(([name]) => name === "restore") + 1 || spreadAll.length;
  const fillAt = motionAll.findIndex((call, i) => call[0] === "save" && motionAll[i + 2]?.[0] === "clearRect" && motionAll[i + 3]?.[0] === "set globalCompositeOperation");
  const fillStart = fillAt < 0 ? motionAll.length : fillAt;
  const motion = motionAll.slice(0, fillStart);
  const spread = spreadAll.slice(0, summed);
  const fill = { motion: motionAll.slice(fillStart), spread: spreadAll.slice(summed) };
  // Each copy added to the spread layer: the transform it was drawn under (as setTransform's six numbers).
  const copies: number[][] = [];
  let at: number[] = [1, 0, 0, 1, 0, 0];
  for (const call of spread) {
    if (call[0] === "setTransform") at = call.slice(1) as number[];
    if (call[0] === "drawImage" && call[1] === canvasOf("motion")) copies.push(at);
  }
  // How many times the clip itself was painted on its own layer.
  const paints = only(motion, "clearRect").length;
  // How much of each copy is in the finished blur. A copy is added at a strength ("lighter" at an opacity), and what
  // was there before it is first thinned by as much (a fill that takes that share of everything away).
  const weights: number[] = [];
  let alpha = 1;
  let mode = "source-over";
  for (const call of spread) {
    if (call[0] === "set globalAlpha") alpha = call[1] as number;
    if (call[0] === "set globalCompositeOperation") mode = call[1] as string;
    if (call[0] === "clearRect") weights.length = 0;
    if (call[0] === "fillRect") weights.forEach((w, i) => (weights[i] = mode === "destination-out" ? w * (1 - alpha) : NaN));
    if (call[0] === "drawImage" && call[1] === canvasOf("motion")) weights.push(mode === "lighter" ? alpha : NaN);
  }
  return { onFrame: made.calls, layers, asked, canvasOf, motion, spread, copies, paints, weights, fill };
}

// The same, with every layer to be had but the one for that use.
const drawnWithout = (d: TimelineDoc, frame: number, without: LayerUse) => drawn(d, frame, { without });

// A small picture in the middle that crosses the frame from left to right in 10 frames: 0.04 of the width a frame,
// 43.2 project pixels.
const mover = (extra: Record<string, unknown> = {}) =>
  video("c", 0, 30, {
    transform: { ...DEFAULT_TRANSFORM, scale: 0.25 },
    keyframes: { x: [{ at: 0, value: 0.3 }, { at: 10, value: 0.7 }] },
    motionBlur: 0.5,
    ...extra,
  });

describe("the placement maths", () => {
  const close = (m: Matrix, n: Matrix) => (["a", "b", "c", "d", "e", "f"] as const).forEach((key) => expect(m[key], key).toBeCloseTo(n[key], 9));
  const frame = { width: 1000, height: 500 };

  it("a clip's placement is its move, then its turn, then its scale and stretch, as a canvas would have it", () => {
    expect(placement({ x: 0.5, y: 0.5, scale: 1, rotation: 0 }, frame)).toEqual({ a: 1, b: 0, c: -0, d: 1, e: 500, f: 250 });
    const m = placement({ x: 0.2, y: 0.8, scale: 2, rotation: 90, stretch: 1.5 }, frame);
    // A quarter turn clockwise: the clip's own right (3 wide for 1) points down the frame, its own down points left.
    close(m, { a: 0, b: 3, c: -2, d: 0, e: 200, f: 400 });
    expect(applyTo(m, 10, 0).x).toBeCloseTo(200, 9);
    expect(applyTo(m, 10, 0).y).toBeCloseTo(430, 9);
    expect(applyTo(m, 0, 10).x).toBeCloseTo(180, 9);
  });

  it("multiplying applies the second first, and an inverse undoes its transform", () => {
    const move: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 10, f: 20 };
    const double: Matrix = { a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 };
    expect(applyTo(multiply(move, double), 3, 4)).toEqual({ x: 16, y: 28 }); // doubled, then moved
    expect(applyTo(multiply(double, move), 3, 4)).toEqual({ x: 26, y: 48 }); // moved, then doubled
    const m = placement({ x: 0.3, y: 0.6, scale: 0.7, rotation: 33, stretch: 1.2 }, frame);
    close(multiply(m, invert(m)!), { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
    close(multiply(invert(m)!, m), { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
    expect(invert({ a: 0, b: 0, c: 0, d: 0, e: 5, f: 5 })).toBeNull();
  });

  it("three points and where they go give the one move that takes them there, and none for three on a line", () => {
    const m = placement({ x: 0.3, y: 0.6, scale: 0.7, rotation: 33, stretch: 1.2 }, frame);
    const from = [{ x: -10, y: -20 }, { x: 40, y: -20 }, { x: -10, y: 30 }] as const;
    const to = from.map((p) => applyTo(m, p.x, p.y)) as unknown as Parameters<typeof affineThrough>[1];
    close(affineThrough(from, to)!, m);
    expect(affineThrough([{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }], to)).toBeNull();
  });

  it("a share of a move is that much of it, none at 0, all of it at 1, and as much the other way below 0", () => {
    const move: Matrix = { a: 1.02, b: 0.03, c: -0.03, d: 1.02, e: 12, f: -4 };
    close(toward(move, 0), { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
    close(toward(move, 1), move);
    close(toward(move, -0.5), { a: 0.99, b: -0.015, c: 0.015, d: 0.99, e: -6, f: 2 });
    // A share of a move and the same share the other way, one after the other, are no move, to the second order.
    const there = multiply(toward(move, 0.25), toward(move, -0.25));
    for (const key of ["a", "b", "c", "d"] as const) expect(Math.abs(there[key] - (key === "a" || key === "d" ? 1 : 0))).toBeLessThan(1e-3);
  });
});

describe("motion blur on a clip that is not moving", () => {
  it("costs nothing: the frame is drawn call for call as it is without it, and no layer is asked for", () => {
    for (const clip of [video("c", 0, 30), video("c", 0, 30, { keyframes: { x: [{ at: 0, value: 0.3 }] } }), video("c", 0, 30, { transitionIn: { kind: "fade", frames: 10 } })]) {
      const plain = fakeCtx();
      const blurred = fakeCtx();
      drawFrame(plain.ctx, project([clip]), 4);
      drawFrame(blurred.ctx, project([{ ...clip, motionBlur: 1 } as Clip]), 4);
      expect(blurred.calls).toEqual(plain.calls);
      expect(drawn(project([{ ...clip, motionBlur: 1 } as Clip]), 4).asked).toEqual([]);
    }
  });

  it("a clip is still before its first keyframe and after its last, and is blurred only between them", () => {
    const d = project([video("c", 0, 60, { transform: { ...DEFAULT_TRANSFORM, scale: 0.25 }, keyframes: { x: [{ at: 20, value: 0.3 }, { at: 30, value: 0.7 }] }, motionBlur: 0.5 })]);
    expect(drawn(d, 10).asked).toEqual([]);
    expect(drawn(d, 25).asked).toEqual(["motion", "motion-spread"]);
    expect(drawn(d, 40).asked).toEqual([]);
    // The frame it sets off on is blurred over the half of its shutter that is already moving.
    expect(drawn(d, 20).asked).toEqual(["motion", "motion-spread"]);
  });

  it("a move of under one canvas pixel while the shutter is open is not blurred", () => {
    // 0.4 of the width in 600 frames: 0.72 of a pixel a frame, 0.36 with the shutter half open.
    const slow = video("c", 0, 600, { transform: { ...DEFAULT_TRANSFORM, scale: 0.25 }, keyframes: { x: [{ at: 0, value: 0.3 }, { at: 600, value: 0.7 }] }, motionBlur: 0.5 });
    expect(drawn(project([slow]), 300).asked).toEqual([]);
    // The same move is a pixel and a half on a canvas four times the size, and is blurred there.
    expect(drawn(project([slow]), 300, { k: 4 }).asked).toEqual(["motion", "motion-spread"]);
  });
});

describe("motion blur at a hold", () => {
  // A small picture that waits at 0.3 of the width and jumps to 0.7 on frame 10.
  const held = { x: [{ at: 0, value: 0.3, ease: "hold" }, { at: 10, value: 0.7 }] };
  const jumper = (extra: Record<string, unknown> = {}) => video("c", 0, 30, { transform: { ...DEFAULT_TRANSFORM, scale: 0.25 }, keyframes: held, motionBlur: 0.5, ...extra });

  it("a hold is a jump, not a move: on the frame it lands, the clip is drawn once, where it lands", () => {
    for (const frame of [9, 10, 11]) {
      const plain = fakeCtx();
      const blurred = fakeCtx();
      drawFrame(plain.ctx, project([jumper({ motionBlur: 0 })]), frame);
      drawFrame(blurred.ctx, project([jumper()]), frame);
      expect(blurred.calls, `frame ${frame}`).toEqual(plain.calls);
      expect(drawn(project([jumper()]), frame).asked, `frame ${frame}`).toEqual([]);
    }
    expect(drawn(project([jumper({ motionBlur: 1 })]), 10).asked).toEqual([]);
  });

  it("only what jumps is held: another part moving across the same frame is still blurred, along its own move alone", () => {
    const both = jumper({ keyframes: { ...held, y: [{ at: 0, value: 0.3 }, { at: 20, value: 0.7 }] } });
    const { asked, copies } = drawn(project([both]), 10);
    expect(asked).toEqual(["motion", "motion-spread"]);
    // Each copy is moved from where the frame has the clip by its y alone: never back to where x was.
    expect(copies.length).toBeGreaterThan(2);
    for (const [, , , , e, f] of copies) {
      expect(e).toBeCloseTo(0, 9);
      expect(Math.abs(f)).toBeLessThan(0.02 * 0.5 * 1920);
    }
    expect(Math.max(...copies.map((m) => Math.abs(m[5])))).toBeGreaterThan(1);
  });

  it("a way in or out that holds jumps on its last frame, and is not blurred there either", () => {
    const slide = video("c", 0, 30, {
      transform: { ...DEFAULT_TRANSFORM, scale: 0.25 },
      transitionIn: { kind: "slide", frames: 10, ease: "hold" },
      transitionOut: { kind: "spin", frames: 10, ease: "hold" },
      motionBlur: 1,
    });
    for (const frame of [8, 9, 10, 28, 29]) expect(drawn(project([slide]), frame).asked, `frame ${frame}`).toEqual([]);
    // A curve wins over a hold, and is a move: that is blurred as any move is.
    expect(drawn(project([{ ...slide, transitionIn: { kind: "slide", frames: 10, ease: "hold", curve: [0.4, 0, 0.6, 1] } } as Clip]), 5).asked).toEqual(["motion", "motion-spread"]);
  });
});

describe("motion blur on a clip that sits inside the frame", () => {
  it("paints the clip once, plain, where the frame has it, and adds it to itself at each place it passes while the shutter is open", () => {
    const { asked, motion, spread, copies, paints, weights, canvasOf } = drawn(project([mover()]), 5);
    expect(asked).toEqual(["motion", "motion-spread"]);
    expect(paints).toBe(1);
    expect(motion.slice(0, 4)).toEqual([["save"], ["setTransform", 1, 0, 0, 1, 0, 0], ["clearRect", 0, 0, 1080, 1920], ["setTransform", expect.anything()]]);
    expect(only(motion, "translate")).toEqual([["translate", 0.5 * 1080, 960]]); // frame 5: half way
    expect(only(motion, "drawImage")).toEqual([["drawImage", PICTURE.image, -540, -960, 1080, 1920]]);
    // Half a frame of a 43.2-pixel move is 21.6 pixels: 11 copies, under two pixels apart.
    expect(copies).toHaveLength(11);
    expect(spread.slice(0, 4)).toEqual([["save"], ["setTransform", 1, 0, 0, 1, 0, 0], ["clearRect", 0, 0, 1080, 1920], ["set fillStyle", "#000000"]]);
    expect(spread.at(-1)).toEqual(["restore"]);
    // Each ends up an eleventh of the whole, and together they are exactly the clip: nothing brighter, nothing fainter.
    expect(weights).toHaveLength(11);
    for (const weight of weights) expect(weight).toBeCloseTo(1 / 11, 12);
    // They are kept as a running average, not eleven faint additions that a canvas would round away: the first copy
    // whole, then each later one let in by its share after what is there has given that share up.
    expect(spread.slice(4, 8)).toEqual([["set globalCompositeOperation", "lighter"], ["set globalAlpha", 1], ["setTransform", ...copies[0]], ["drawImage", canvasOf("motion"), 0, 0]]);
    expect(spread.slice(8, 16)).toEqual([
      ["setTransform", 1, 0, 0, 1, 0, 0],
      ["set globalCompositeOperation", "destination-out"],
      ["set globalAlpha", 1 / 2],
      ["fillRect", 0, 0, 1080, 1920],
      ["set globalCompositeOperation", "lighter"],
      ["set globalAlpha", 1 / 2],
      ["setTransform", ...copies[1]],
      ["drawImage", canvasOf("motion"), 0, 0],
    ]);
    expect(only(spread, "set globalAlpha").map(([, v]) => v)).toEqual([1, ...Array.from({ length: 10 }, (_, i) => [1 / (i + 2), 1 / (i + 2)]).flat()]);
    expect(only(spread, "drawImage").every((call) => call[1] === canvasOf("motion") && call[2] === 0 && call[3] === 0)).toBe(true);
    // They are spread evenly about where the frame has the clip, a straight move across and nothing else.
    const moves = copies.map(([, , , , e]) => e);
    for (const [a, b, c, d, , f] of copies) [a - 1, b, c, d - 1, f].forEach((n) => expect(n).toBeCloseTo(0, 9));
    for (let j = 0; j < 11; j++) expect(moves[j]).toBeCloseTo(43.2 * (-0.25 + (0.5 * (j + 0.5)) / 11), 6);
    expect(moves[0] + moves[10]).toBeCloseTo(0, 6);
    expect(moves[1] - moves[0]).toBeLessThanOrEqual(2);
  });

  it("joins the frame once, with the clip's own opacity and blend, and none of either on its own layer", () => {
    const { onFrame, motion, canvasOf } = drawn(project([mover({ transform: { ...DEFAULT_TRANSFORM, scale: 0.25, opacity: 0.6 }, blend: "screen" })]), 5);
    expect(onFrame.slice(-6)).toEqual([
      ["save"],
      ["setTransform", 1, 0, 0, 1, 0, 0],
      ["set globalAlpha", 0.6],
      ["set globalCompositeOperation", "screen"],
      ["drawImage", canvasOf("motion-spread"), 0, 0],
      ["restore"],
    ]);
    expect(only(motion, "set globalAlpha", "set globalCompositeOperation")).toEqual([]);
    expect(only(onFrame, "translate")).toEqual([]); // the frame gets the clip only as the finished blur
  });

  it("a wider shutter smears further, by its share of a frame's travel, with never more than 16 copies", () => {
    const span = (motionBlur: number, k = 1) => {
      const { copies } = drawn(project([mover({ motionBlur })]), 5, { k });
      const moves = copies.map(([, , , , e]) => e);
      // From the first copy to the last, plus the share each stands for: the whole of the travel.
      return { count: copies.length, travel: ((moves.at(-1)! - moves[0]) * copies.length) / (copies.length - 1) };
    };
    expect(span(0.25)).toEqual({ count: 6, travel: expect.closeTo(43.2 * 0.25, 6) });
    expect(span(0.5)).toEqual({ count: 11, travel: expect.closeTo(43.2 * 0.5, 6) });
    expect(span(1)).toEqual({ count: 16, travel: expect.closeTo(43.2, 6) });
    // The same share of the frame in a half-size preview, with fewer copies where fewer will do.
    expect(span(0.5, 0.5)).toEqual({ count: 6, travel: expect.closeTo(43.2 * 0.5 * 0.5, 6) });
    // The least is two.
    expect(span(0.05).count).toBe(2);
  });

  it("smears a turn and a change of size about the clip's own middle, not only a straight move", () => {
    const turning = video("c", 0, 30, { transform: { ...DEFAULT_TRANSFORM, scale: 0.25 }, keyframes: { rotation: [{ at: 0, value: 0 }, { at: 10, value: 90 }], scale: [{ at: 0, value: 0.25 }, { at: 10, value: 0.5 }] }, motionBlur: 1 });
    const { copies, paints } = drawn(project([turning]), 5);
    expect(paints).toBe(1);
    expect(copies.length).toBeGreaterThan(2);
    const middle = { x: 540, y: 960 };
    for (const [a, b, c, d, e, f] of copies) {
      // Each copy leaves the clip's middle where it is.
      expect(a * middle.x + c * middle.y + e).toBeCloseTo(middle.x, 6);
      expect(b * middle.x + d * middle.y + f).toBeCloseTo(middle.y, 6);
    }
    // From a little back and smaller to a little on and larger: 9 degrees and a tenth of its size a frame.
    const turnOf = ([a, b]: number[]) => (Math.atan2(b, a) * 180) / Math.PI;
    const sizeOf = ([a, b]: number[]) => Math.hypot(a, b);
    expect(turnOf(copies[0])).toBeLessThan(0);
    expect(turnOf(copies.at(-1)!)).toBeGreaterThan(0);
    expect(turnOf(copies.at(-1)!) - turnOf(copies[0])).toBeCloseTo((9 * (copies.length - 1)) / copies.length, 6);
    expect(sizeOf(copies[0])).toBeLessThan(1);
    expect(sizeOf(copies.at(-1)!)).toBeGreaterThan(1);
  });
});

describe("motion blur on a fast move", () => {
  // The small picture in the middle crossing 0.4 of the width in 2 frames: 216 pixels a frame, 108 with the shutter
  // half open, so its 16 copies would sit 6.75 pixels apart.
  const fast = (extra: Record<string, unknown> = {}) => mover({ keyframes: { x: [{ at: 0, value: 0.3 }, { at: 2, value: 0.7 }] }, ...extra });
  const shifts = (calls: Call[]) => only(calls, "setTransform").slice(1).map((call) => call.slice(1) as number[]);

  it("fills the gaps: the added copies are smeared along the move from one to the next, until they sit two canvas pixels apart or closer", () => {
    const { copies, fill, canvasOf, onFrame } = drawn(project([fast()]), 1);
    expect(copies).toHaveLength(16);
    const gap = copies[1][4] - copies[0][4];
    expect(gap).toBeCloseTo(6.75, 9);
    // Two steps, each adding the picture to itself a share of a gap either way at half strength: from the spread layer
    // onto the motion layer and back.
    const step = (calls: Call[], from: unknown, half: number) => {
      expect(calls.map((call): Call => (call[0] === "setTransform" && call.length === 7 && call[5] !== 0 ? ["setTransform", "moved"] : call))).toEqual([
        ["save"],
        ["setTransform", 1, 0, 0, 1, 0, 0],
        ["clearRect", 0, 0, 1080, 1920],
        ["set globalCompositeOperation", "lighter"],
        ["set globalAlpha", 0.5],
        ["setTransform", "moved"],
        ["drawImage", from, 0, 0],
        ["setTransform", "moved"],
        ["drawImage", from, 0, 0],
        ["restore"],
      ]);
      const moves = shifts(calls);
      for (const [a, b, c, d, , f] of moves) [a - 1, b, c, d - 1, f].forEach((n) => expect(n).toBeCloseTo(0, 9));
      expect(moves.map((m) => m[4])).toEqual([expect.closeTo(-half * gap, 9), expect.closeTo(half * gap, 9)]);
    };
    step(fill.motion, canvasOf("motion-spread"), 1 / 8);
    step(fill.spread, canvasOf("motion"), 1 / 4);
    // So each copy becomes four, a quarter of it each, at −3/8, −1/8, 1/8 and 3/8 of a gap about it: 1.69 pixels
    // apart, and the last of one copy's four as far from the first of the next's. The frame gets the smear once, from
    // the layer it ends on.
    expect(only(onFrame, "drawImage")).toEqual([["drawImage", canvasOf("motion-spread"), 0, 0]]);
  });

  it("smears as many steps as the gap needs: one more for each doubling, at most six, and none where the copies sit close enough", () => {
    const stepsOf = (d: TimelineDoc, frame: number, k = 1) => {
      const { fill } = drawn(d, frame, { k });
      return only(fill.motion, "clearRect").length + only(fill.spread, "clearRect").length;
    };
    expect(stepsOf(project([fast()]), 1)).toBe(2);
    expect(stepsOf(project([fast({ motionBlur: 1 })]), 1)).toBe(3); // 13.5 pixels apart
    expect(stepsOf(project([fast()]), 1, 0.5)).toBe(1); // a half-size preview: 3.4 pixels apart
    expect(stepsOf(project([fast()]), 1, 4)).toBe(4); // a frame four times the size: 27 pixels apart
    expect(stepsOf(project([fast({ motionBlur: 1 })]), 1, 16)).toBe(6); // 216 pixels apart: the most
    expect(stepsOf(project([mover()]), 5)).toBe(0); // 1.96 pixels apart
  });

  it("smears a turn and a change of size along its own turn and growth, about the clip's middle", () => {
    const turning = video("c", 0, 30, { transform: { ...DEFAULT_TRANSFORM, scale: 0.25 }, keyframes: { rotation: [{ at: 0, value: 0 }, { at: 2, value: 90 }], scale: [{ at: 0, value: 0.25 }, { at: 2, value: 0.3 }] }, motionBlur: 1 });
    const { fill, copies } = drawn(project([turning]), 1);
    expect(copies).toHaveLength(16);
    const moves = [...shifts(fill.motion), ...shifts(fill.spread)];
    expect(moves.length).toBeGreaterThanOrEqual(4);
    for (const [a, b, c, d, e, f] of moves) {
      expect(a * 540 + c * 960 + e).toBeCloseTo(540, 6);
      expect(b * 540 + d * 960 + f).toBeCloseTo(960, 6);
    }
    // Turned either way about it by a share of the turn between two copies (about 2.8 degrees), and grown or shrunk.
    const turnOf = ([a, b]: number[]) => (Math.atan2(b, a) * 180) / Math.PI;
    const [back, on] = shifts(fill.motion);
    expect(turnOf(on)).toBeCloseTo(-turnOf(back), 3);
    expect(Math.abs(turnOf(on))).toBeGreaterThan(0.1);
    expect(Math.abs(turnOf(on))).toBeLessThan(2.8);
    expect(Math.hypot(on[0], on[1])).toBeGreaterThan(Math.hypot(back[0], back[1]));
  });

  it("a clip that fills the frame or passes its edge has the edge's own pixels stretched across the strip a moved copy leaves bare", () => {
    // The whole frame sliding 0.4 of the width in 2 frames, past the right edge: painted afresh 8 times, 13.5 pixels
    // apart.
    const wide = video("c", 0, 30, { keyframes: { x: [{ at: 0, value: 0.4 }, { at: 2, value: 0.8 }] }, motionBlur: 0.5 });
    const { fill, canvasOf, paints } = drawn(project([wide]), 1);
    expect(paints).toBe(8);
    // Three steps: the first and the third on the motion layer. The first moves an eighth of a gap either way.
    expect(only(fill.motion, "clearRect")).toHaveLength(2);
    const first = fill.motion.slice(0, fill.motion.findIndex(([name], i) => i > 2 && name === "clearRect") - 2);
    const from = canvasOf("motion-spread");
    // Moved left by an eighth of a gap (0.84 pixels), the copy is drawn over the whole pixels it covers, all but the
    // last column, and the canvas's last column is stretched across that one, out past the edge and in under the copy
    // as far as its whole pixels begin; moved right, the same on the left from the first column. Nothing is bare at the
    // top or bottom of a move straight across, so nothing is stretched there.
    expect(only(first, "rect", "drawImage")).toEqual([
      ["rect", 0, 0, 1079, 1920],
      ["drawImage", from, 0, 0, 1080, 1920, 0, 0, 1080, 1920],
      ["rect", 1079, 0, 1, 1920],
      ["drawImage", from, 1079, 0, 1, 1920, 1078, 0, 4, 1920],
      ["rect", 1, 0, 1079, 1920],
      ["drawImage", from, 0, 0, 1080, 1920, 0, 0, 1080, 1920],
      ["rect", 0, 0, 1, 1920],
      ["drawImage", from, 0, 0, 1, 1920, -2, 0, 4, 1920],
    ]);
    const shifts = only(first, "setTransform").filter((call) => call[1] === 1 && call[5] !== 0).map((call) => call[5] as number);
    expect(shifts).toEqual([expect.closeTo(-13.5 / 16, 9), expect.closeTo(-13.5 / 16, 9), expect.closeTo(13.5 / 16, 9), expect.closeTo(13.5 / 16, 9)]);
    // A picture that sits inside the frame never reaches it: it is drawn whole, and nothing is stretched.
    expect(only(drawn(project([fast()]), 1).fill.motion, "rect", "drawImage")).toEqual([
      ["drawImage", canvasOf("motion-spread"), 0, 0],
      ["drawImage", canvasOf("motion-spread"), 0, 0],
    ]);
  });
});

describe("motion blur on a clip that fills the frame or passes its edge", () => {
  // The whole frame, pushed in from 1 to 1.5 times its size over 10 frames.
  const push = (extra: Record<string, unknown> = {}) => video("c", 0, 30, { keyframes: { scale: [{ at: 0, value: 1 }, { at: 10, value: 1.5 }] }, motionBlur: 0.5, ...extra });

  it("draws the clip afresh at each place, so no bare strip shows where a copy of the layer would have run out", () => {
    const { asked, motion, spread, copies, paints, weights, canvasOf } = drawn(project([push()]), 5);
    expect(asked).toEqual(["motion", "motion-spread"]);
    // A corner travels 0.025 of its half-diagonal in half a frame, about 27 pixels: 14 would do, and 8 is the most.
    expect(paints).toBe(8);
    expect(copies).toHaveLength(8);
    expect(only(motion, "drawImage")).toHaveLength(8);
    expect(only(motion, "drawImage").every((call) => call[1] === PICTURE.image)).toBe(true);
    // Each is drawn at its own size, from just under the frame's to just over it.
    const scales = only(motion, "scale").map(([, x]) => x as number);
    for (let j = 0; j < 8; j++) expect(scales[j]).toBeCloseTo(1.25 + 0.05 * (-0.25 + (0.5 * (j + 0.5)) / 8), 9);
    // And added as it is, with nothing moved, to end up an eighth of the whole.
    expect(spread.slice(0, 4)).toEqual([["save"], ["setTransform", 1, 0, 0, 1, 0, 0], ["clearRect", 0, 0, 1080, 1920], ["set fillStyle", "#000000"]]);
    expect(only(spread, "setTransform")).toHaveLength(1);
    expect(weights).toHaveLength(8);
    for (const weight of weights) expect(weight).toBeCloseTo(1 / 8, 12);
    expect(only(spread, "fillRect")).toEqual(Array.from({ length: 7 }, () => ["fillRect", 0, 0, 1080, 1920]));
    expect(only(spread, "drawImage")).toEqual(Array.from({ length: 8 }, () => ["drawImage", canvasOf("motion"), 0, 0]));
  });

  it("a clip sliding in over the edge is drawn afresh too, and one that has come to sit inside is painted once", () => {
    const slide = video("c", 0, 30, { transform: { ...DEFAULT_TRANSFORM, scale: 0.25 }, transitionIn: { kind: "slide", frames: 10, ease: "linear" }, motionBlur: 0.5 });
    // Frame 2: 0.7 of the width still to go, its middle past the right edge.
    expect(drawn(project([slide]), 2).paints).toBe(8);
    // Frame 8: 0.1 to go, and a quarter-size picture reaches no further than 0.725 of the width.
    const inside = drawn(project([slide]), 8);
    expect(inside.paints).toBe(1);
    expect(inside.copies).toHaveLength(16);
  });
});

describe("motion blur on text and shapes", () => {
  const flying = (extra: Record<string, unknown> = {}) => text("t", 0, 30, { text: "Hello", keyframes: { x: [{ at: 0, value: 0.3 }, { at: 10, value: 0.7 }] }, motionBlur: 0.5, ...extra } as never);

  it("draws the letters afresh at each place, up to 16 times, since they are quick to draw and stay sharp that way", () => {
    const { asked, motion, copies, paints } = drawn(project([], [flying()]), 5);
    expect(asked).toEqual(["motion", "motion-spread"]);
    expect(paints).toBe(11);
    expect(copies).toHaveLength(11);
    expect(only(motion, "fillText").map(([, s]) => s)).toEqual(Array.from({ length: 11 }, () => "Hello"));
    const places = only(motion, "translate").map(([, x]) => x as number);
    for (let j = 0; j < 11; j++) expect(places[j]).toBeCloseTo(540 + 43.2 * (-0.25 + (0.5 * (j + 0.5)) / 11), 6);
    expect(drawn(project([], [flying({ motionBlur: 1 })]), 5).paints).toBe(16);
  });

  it("a text that casts a soft light round its letters, a glow or a blurred shadow, is painted afresh no more than 8 times, as a picture is", () => {
    const style = { fontFamily: "Geist", fontSize: 120, fontWeight: 700, color: "#ffffff", align: "center" };
    // Each copy of a glow of strength 3 with an outline is twelve strokes and fills under a canvas blur: three wide
    // passes and three hot cores (glowLayers), each filled and outlined.
    const blurred = (calls: Call[]) => {
      let blur = 0;
      let lit = false;
      let n = 0;
      for (const call of calls) {
        if (call[0] === "set shadowBlur") blur = call[1] as number;
        if (call[0] === "set shadowColor") lit = call[1] !== "transparent";
        if ((call[0] === "fillText" || call[0] === "strokeText") && blur > 0 && lit) n++;
      }
      return n;
    };
    const glowing = drawn(project([], [flying({ motionBlur: 1, style: { ...style, glowColor: "#ff00ff", glowSize: 120, glowStrength: 3, outlineColor: "#000000", outlineWidth: 6 } })]), 5);
    expect(glowing.paints).toBe(8);
    expect(glowing.copies).toHaveLength(8);
    expect(blurred(glowing.motion)).toBe(8 * 12);
    const shadowed = drawn(project([], [flying({ motionBlur: 1, style: { ...style, shadowColor: "#000000", shadowBlur: 18 } })]), 5);
    expect(shadowed.paints).toBe(8);
    expect(blurred(shadowed.motion)).toBe(8);
    // A hard shadow, an outline and plain letters are quick to draw: 16 copies, as before.
    expect(drawn(project([], [flying({ motionBlur: 1, style: { ...style, shadowColor: "#000000", shadowBlur: 0, shadowY: 6 } })]), 5).paints).toBe(16);
    expect(drawn(project([], [flying({ motionBlur: 1, style: { ...style, outlineColor: "#000000", outlineWidth: 6 } })]), 5).paints).toBe(16);
    expect(drawn(project([], [flying({ motionBlur: 1, style })]), 5).paints).toBe(16);
  });

  it("a shake is not blurred: the letters wobble as sharp as ever, and a move under the shake is blurred with the shake's own place for the frame", () => {
    const shaken = text("t", 0, 30, { text: "Hello", emphasis: { preset: "shake" }, motionBlur: 1 } as never);
    expect(drawn(project([], [shaken]), 7).asked).toEqual([]);
    const plain = fakeCtx();
    const blurred = fakeCtx();
    drawFrame(plain.ctx, project([], [text("t", 0, 30, { text: "Hello", emphasis: { preset: "shake" } })]), 7);
    drawFrame(blurred.ctx, project([], [shaken]), 7);
    expect(blurred.calls).toEqual(plain.calls);
    const both = drawn(project([], [flying({ emphasis: { preset: "shake" } })]), 5);
    const turns = only(both.motion, "rotate").map(([, r]) => r);
    expect(new Set(turns).size).toBe(1); // every copy has the frame's one wobble
    expect(turns[0]).not.toBe(0);
    const places = only(both.motion, "translate").map(([, x]) => x as number);
    expect(places.at(-1)! - places[0]).toBeCloseTo((43.2 * 0.5 * 10) / 11, 6);
  });

  it("a text animation that moves the text is blurred like any move, and the letters typed so far are the frame's", () => {
    const sliding = text("t", 0, 30, { text: "Hello", animationIn: { preset: "slide_left", frames: 4 }, motionBlur: 1 } as never);
    const { paints, motion } = drawn(project([], [sliding]), 1);
    expect(paints).toBeGreaterThan(2);
    expect(new Set(only(motion, "translate").map(([, x]) => x)).size).toBe(paints);
    const typed = text("t", 0, 30, { text: "Hello", animationIn: { preset: "typewriter", frames: 5 }, keyframes: { x: [{ at: 0, value: 0.3 }, { at: 10, value: 0.7 }] }, motionBlur: 0.5 } as never);
    const shown = only(drawn(project([], [typed]), 1).motion, "fillText").map(([, s]) => s);
    expect(new Set(shown)).toEqual(new Set(["He"]));
  });

  it("a custom way in of the whole text, which moves, turns and sizes the letters inside their own place, is blurred like a slide", () => {
    const flown = (extra: Record<string, unknown> = {}) =>
      text("t", 0, 30, { text: "Hello", animationIn: { preset: "custom", frames: 10, from: { x: 4, rotation: 90, scale: 3 } }, motionBlur: 1, ...extra } as never);
    const { asked, paints, copies, motion } = drawn(project([], [flown()]), 3);
    expect(asked).toEqual(["motion", "motion-spread"]);
    expect(paints).toBeGreaterThan(2);
    expect(copies).toHaveLength(paints);
    // Each copy is turned by the way in as it stands at its own moment, a little less turned each time.
    const turns = only(motion, "rotate")
      .map(([, r]) => r as number)
      .filter((r) => r !== 0);
    expect(turns).toHaveLength(paints);
    for (let j = 1; j < turns.length; j++) expect(turns[j]).toBeLessThan(turns[j - 1]);
    // The frame's own turn is in the middle of them.
    const sharp = fakeCtx();
    drawFrame(sharp.ctx, project([], [flown({ motionBlur: 0 })]), 3);
    const own = only(sharp.calls, "rotate")
      .map(([, r]) => r as number)
      .find((r) => r !== 0)!;
    expect(turns[0]).toBeGreaterThan(own);
    expect(turns.at(-1)!).toBeLessThan(own);
    // Only the move: still blurred.
    expect(drawn(project([], [flown({ animationIn: { preset: "custom", frames: 10, from: { x: 4 } } })]), 3).asked).toEqual(["motion", "motion-spread"]);
    // Once the way in is over, the title stands still and costs nothing.
    expect(drawn(project([], [flown()]), 15).asked).toEqual([]);
  });

  it("the gaps between the copies of a whole text's custom way in are filled along that way in, as a slide's are, though the text's place stands still", () => {
    const flown = (from: Record<string, number>) => text("t", 0, 30, { text: "Hello", animationIn: { preset: "custom", frames: 10, from }, motionBlur: 1 } as never);
    // The fill's moves: every transform it draws a copy under but the plain one it clears and clips with.
    const moves = (fill: { motion: Call[]; spread: Call[] }) =>
      [...fill.motion, ...fill.spread].filter(([name, ...m]) => name === "setTransform" && m.join() !== "1,0,0,1,0,0").map(([, ...m]) => m as number[]);
    // Four font sizes across in ten frames: the copies sit far apart, and are smeared straight across between them.
    const slid = drawn(project([], [flown({ x: 4 })]), 3);
    expect(slid.paints).toBeGreaterThan(2);
    const across = moves(slid.fill);
    expect(across.length).toBeGreaterThanOrEqual(2);
    for (const [a, b, c, d, e, f] of across) {
      [a - 1, b, c, d - 1, f].forEach((n) => expect(n).toBeCloseTo(0, 9));
      expect(Math.abs(e)).toBeGreaterThan(0);
    }
    // Turning as it comes, the smear turns with it.
    const turned = moves(drawn(project([], [flown({ rotation: 90 })]), 3).fill);
    expect(turned.length).toBeGreaterThanOrEqual(2);
    expect(turned.some(([, b]) => Math.abs(b) > 1e-3)).toBe(true);
  });

  it("a text's way in or out that holds jumps on its last frame, as a transition's does, and is not blurred there", () => {
    const held = text("t", 0, 30, { text: "Hello", animationIn: { preset: "slide_left", frames: 10, ease: "hold" }, animationOut: { preset: "slide_up", frames: 10, ease: "hold" }, motionBlur: 1 } as never);
    for (const frame of [8, 9, 10, 28, 29]) expect(drawn(project([], [held]), frame).asked, `frame ${frame}`).toEqual([]);
    // Without the hold the same way in is a move, and is blurred.
    const eased = text("t", 0, 30, { text: "Hello", animationIn: { preset: "slide_left", frames: 10, ease: "ease_out" }, motionBlur: 1 } as never);
    expect(drawn(project([], [eased]), 1).asked).toEqual(["motion", "motion-spread"]);
  });

  it("a shape is drawn afresh at each place, as text is", () => {
    const d = docWithCaptions("short_9x16");
    d.tracks.push({ id: "sh", kind: "shape", name: "Shapes", muted: false, hidden: false, locked: false, clips: [] });
    d.tracks.at(-1)!.clips = [
      { id: "s", type: "shape", shape: "rect", width: 200, height: 100, stroke: "#ffffff", strokeWidth: 4, dash: "solid", start: 0, duration: 30, transform: { ...DEFAULT_TRANSFORM }, keyframes: { rotation: [{ at: 0, value: 0 }, { at: 10, value: 180 }] }, motionBlur: 0.5 } as Clip,
    ];
    const { paints, motion, copies } = drawn(d, 5);
    // A corner of a 200 by 100 box is 112 pixels out, and turns 9 degrees in half a frame: 17.6 pixels, 9 copies.
    expect(paints).toBe(9);
    expect(copies).toHaveLength(9);
    expect(only(motion, "stroke")).toHaveLength(9);
    expect(new Set(only(motion, "rotate").map(([, r]) => r)).size).toBe(9);
  });
});

describe("motion blur beside the other effects", () => {
  it("a whip wins: the clip is smeared along its whip as it always is, and not blurred a second time", () => {
    const whipped = video("c", 0, 30, { transitionIn: { kind: "whip", frames: 10, direction: "right" } });
    const plain = drawn(project([whipped]), 4);
    const both = drawn(project([{ ...whipped, motionBlur: 1 } as Clip]), 4);
    expect(both.asked).toEqual(["motion", "motion-spread"]);
    expect(both.spread).toEqual(plain.spread);
    expect(both.motion).toEqual(plain.motion);
    expect(both.onFrame).toEqual(plain.onFrame);
  });

  it("a transition's own move, turn and change of size are blurred, and its blur is laid over the result", () => {
    const spun = video("c", 0, 30, { transform: { ...DEFAULT_TRANSFORM, scale: 0.25 }, transitionIn: { kind: "spin", frames: 10 }, motionBlur: 0.5 });
    const turning = drawn(project([spun]), 2);
    expect(turning.asked).toEqual(["motion", "motion-spread"]);
    expect(turning.copies.length).toBeGreaterThan(2);
    expect(turning.copies.some(([, b]) => Math.abs(b) > 1e-6)).toBe(true); // the copies are turned
    expect(only(turning.onFrame, "set globalAlpha").at(-1)![1]).toBeCloseTo(1 - (1 - 0.3) ** 3, 9); // the frame's fade, once
    const custom = video("c", 0, 30, { transform: { ...DEFAULT_TRANSFORM, scale: 0.25 }, transitionIn: { kind: "custom", frames: 10, from: { x: 0.3, blur: 40 }, ease: "linear" }, motionBlur: 0.5 });
    const { asked, onFrame, canvasOf, layers } = drawn(project([custom]), 4);
    // The smear is a picture the size of the canvas: it is put on the blur's layer, smaller, with room around it for
    // the blur to take in, and the frame gets that.
    expect(asked).toEqual(["motion", "motion-spread", "blur"]);
    const blur = layers.get("blur")!.calls;
    const room = 60; // three times 20 pixels of blur
    const smaller = ["setTransform", (1080 - 2 * room) / 1080, 0, 0, (1920 - 2 * room) / 1920, room, room];
    // (Set twice: once as for a clip still to be placed, once for a picture that is in canvas pixels already.)
    expect(blur.slice(4, 8)).toEqual([smaller, smaller, ["drawImage", canvasOf("motion-spread"), 0, 0], ["restore"]]);
    expect(only(blur, "drawImage")).toHaveLength(5); // the smear, and its border stretched across the room on four sides
    expect(onFrame.slice(-6)).toEqual([
      ["save"],
      ["setTransform", 1080 / (1080 - 2 * room), 0, 0, 1920 / (1920 - 2 * room), expect.any(Number), expect.any(Number)],
      ["set globalAlpha", 1],
      ["set filter", "blur(20px)"],
      ["drawImage", canvasOf("blur"), 0, 0],
      ["restore"],
    ]);
    // With no layer for the blur, the smear joins the frame as it is, through the blur.
    const made = drawnWithout(project([custom]), 4, "blur");
    expect(made.asked).toEqual(["motion", "motion-spread", "blur"]);
    expect(made.onFrame.slice(-6)).toEqual([
      ["save"],
      ["setTransform", 1, 0, 0, 1, 0, 0],
      ["set globalAlpha", 1],
      ["set filter", "blur(20px)"],
      ["drawImage", made.canvasOf("motion-spread"), 0, 0],
      ["restore"],
    ]);
  });

  it("a glow's light or a blur's smear that would pass the frame's edge has the clip drawn afresh at each place, as a clip passing it does", () => {
    // At frame 5 a fifth of the way across: the picture's left side 81 pixels in from the frame's.
    const nearEdge = (adjust: Record<string, number> = {}) => mover({ keyframes: { x: [{ at: 0, value: 0 }, { at: 10, value: 0.4 }] }, adjust });
    expect(drawn(project([nearEdge()]), 5).paints).toBe(1);
    // A tight glow, a short smear along a line and a light zoom blur stay inside the frame: painted once.
    expect(drawn(project([nearEdge({ glow: 0.5 })]), 5).paints).toBe(1);
    expect(drawn(project([nearEdge({ dirBlur: 100 })]), 5).paints).toBe(1);
    expect(drawn(project([nearEdge({ zoomBlur: 0.2 })]), 5).paints).toBe(1);
    // A number that only shapes an effect reaches nowhere by itself.
    expect(drawn(project([nearEdge({ glowSpread: 1, dirBlurAngle: 90 })]), 5).paints).toBe(1);
    // A wide glow (about 130 pixels of light), a long smear (100 pixels to each side) and a strong zoom blur reach
    // past it: one painting placed again would bring a hard cut in its light or smear into the frame.
    expect(drawn(project([nearEdge({ glow: 0.5, glowSpread: 1 })]), 5).paints).toBe(8);
    expect(drawn(project([nearEdge({ dirBlur: 200 })]), 5).paints).toBe(8);
    expect(drawn(project([nearEdge({ zoomBlur: 1 })]), 5).paints).toBe(8);
    // In the middle of the frame the same wide glow is far from the edge: still painted once.
    expect(drawn(project([mover({ adjust: { glow: 0.5, glowSpread: 1 } })]), 5).paints).toBe(1);
  });

  it("with no layer to be had, the clip is drawn sharp where the frame has it", () => {
    const { onFrame, asked } = drawn(project([mover()]), 5, { layers: false });
    expect(asked).toEqual(["motion"]);
    expect(only(onFrame, "translate")).toEqual([["translate", 540, 960]]);
    expect(only(onFrame, "drawImage")).toEqual([["drawImage", PICTURE.image, -540, -960, 1080, 1920]]);
  });

  it("a crossfade's outgoing clip, which plays on under the cut, keeps its blur for as long as it still moves there", () => {
    const moving = (until: number) => video("A", 0, 30, { transform: { ...DEFAULT_TRANSFORM, scale: 0.25 }, keyframes: { x: [{ at: 0, value: 0 }, { at: until, value: 1 }] }, motionBlur: 1 });
    const b = video("B", 30, 30, { transitionIn: { kind: "crossfade", frames: 10 } });
    expect(drawn(project([moving(40), b]), 20).asked).toEqual(["motion", "motion-spread"]);
    // Past its cut it travels on along its keyframes, so it is smeared as it was the frame before the cut.
    expect(drawn(project([moving(40), b]), 33).asked).toEqual(["motion", "motion-spread"]);
    // One that has come to rest by the cut is drawn as it is, and costs nothing more.
    expect(drawn(project([moving(25), b]), 33).asked).toEqual([]);
  });
});

describe("motion blur on a nest", () => {
  const inner = (extra: Record<string, unknown> = {}) => video("a", 0, 30, extra);
  const nestOf = (clips: Clip[], extra: Record<string, unknown> = {}): NestClip => ({
    id: "n1", type: "nest", start: 0, duration: 30, in: 0, volume: 1, transform: { ...DEFAULT_TRANSFORM },
    tracks: [{ id: "v1", kind: "video", name: "Video 1", muted: false, hidden: false, locked: false, clips: clips as never }],
    ...extra,
  });

  it("draws what the nest holds once, and places that one picture at each moment of the shutter", () => {
    const pushed = nestOf([inner()], { keyframes: { scale: [{ at: 0, value: 1 }, { at: 10, value: 1.5 }] }, motionBlur: 0.5 });
    const { asked, layers, paints, canvasOf, motion } = drawn(project([pushed]), 5);
    expect(asked).toEqual(["motion", "motion-spread", "nest"]);
    expect(only(layers.get("nest")!.calls, "drawImage")).toEqual([["drawImage", PICTURE.image, -540, -960, 1080, 1920]]);
    expect(paints).toBe(8);
    expect(only(motion, "drawImage").every((call) => call[1] === canvasOf("nest"))).toBe(true);
    expect(only(motion, "drawImage")).toHaveLength(8);
  });

  it("a clip moving inside it keeps its own blur, drawn before the nest's begins", () => {
    const moving = inner({ transform: { ...DEFAULT_TRANSFORM, scale: 0.25 }, keyframes: { x: [{ at: 0, value: 0.3 }, { at: 10, value: 0.7 }] }, motionBlur: 0.5 });
    const pushed = nestOf([moving], { keyframes: { scale: [{ at: 0, value: 1 }, { at: 10, value: 1.5 }] }, motionBlur: 0.5 });
    const { asked, layers, canvasOf } = drawn(project([pushed]), 5);
    expect(asked).toEqual(["motion", "motion-spread", "nest", "motion", "motion-spread"]);
    // The nest's layer holds the inner clip already blurred: the spread layer, joined once.
    expect(only(layers.get("nest")!.calls, "drawImage")).toEqual([["drawImage", canvasOf("motion-spread"), 0, 0]]);
    // A nest that is not moving leaves its clip's blur as it is.
    const still = drawn(project([nestOf([moving])]), 5);
    expect(still.asked).toEqual(["nest", "motion", "motion-spread"]);
    expect(still.copies).toHaveLength(11);
  });

  it("a whip inside a nest that is whipping is still smeared once, with the nest", () => {
    const whipping = nestOf([inner({ transitionIn: { kind: "whip", frames: 10, direction: "left" }, motionBlur: 1 })], { transitionIn: { kind: "whip", frames: 10, direction: "right" }, motionBlur: 1 });
    expect(drawn(project([whipping]), 4).asked).toEqual(["motion", "motion-spread", "nest"]);
  });
});
