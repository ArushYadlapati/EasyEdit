import { applyTo, multiply, type Matrix } from "@/lib/render/affine";
import type { Ctx2D, LayerUse } from "@/lib/render/compositor";

// A canvas as a placed context has one: its size, and a name to tell it by.
export type PlacedCanvas = { width: number; height: number; name: string };

// One picture drawn on a context: what was drawn (a picture, or another context's canvas), drawImage's numbers after
// it, and the transform, opacity, blend and clip in force as it was drawn. seq: when, counted across every context
// that shares a clock, since a layer is used again and again in one frame. box: the box the clip leaves to draw in,
// in the context's own pixels (the bounds of the rectangles clipped to, under their transforms), or null for none.
export type Box = { x0: number; y0: number; x1: number; y1: number };
export type Drawn = { image: unknown; args: number[]; m: Matrix; alpha: number; composite: string; clipped: boolean; box: Box | null; seq: number };

// cleared: when the context was emptied (clearRect), on the same clock.
export type Placed = { ctx: Ctx2D; canvas: PlacedCanvas; drawn: Drawn[]; cleared: number[] };

type State = { m: Matrix; alpha: number; composite: string; clipped: boolean; box: Box | null };

const IDENTITY: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

// A fake 2D context that keeps its transform as a canvas does (save, restore, setTransform, translate, rotate, scale)
// and its opacity, blend and clip with it, and records each picture drawn on it under them. Anything else it is told
// to do, it does nothing with. For following a picture from the layer it is painted on to where it lands on the frame,
// which fakeCtx cannot do: its transform is only ever the one it was made with.
export function placedCtx(width: number, height: number, name: string, start: Matrix = IDENTITY, clock = { n: 0 }): Placed {
  const canvas: PlacedCanvas = { width, height, name };
  const drawn: Drawn[] = [];
  const cleared: number[] = [];
  let state: State = { m: { ...start }, alpha: 1, composite: "source-over", clipped: false, box: null };
  const kept: State[] = [];
  // The rectangles of the path being made, each as its bounds on the context.
  let path: Box[] = [];
  const props: Record<string, unknown> = { font: "10px sans-serif" };
  const then = (n: Matrix) => (state.m = multiply(state.m, n));
  const methods: Record<string, (...args: never[]) => unknown> = {
    save: () => kept.push({ ...state, m: { ...state.m } }),
    restore: () => (state = kept.pop() ?? state),
    getTransform: () => ({ ...state.m }),
    setTransform: (...args: unknown[]) => {
      const [first] = args;
      if (args.length === 0) state.m = { ...IDENTITY };
      else if (typeof first === "object" && first) {
        const { a, b, c, d, e, f } = first as Matrix;
        state.m = { a, b, c, d, e, f };
      } else {
        const [a, b, c, d, e, f] = args as number[];
        state.m = { a, b, c, d, e, f };
      }
    },
    resetTransform: () => (state.m = { ...IDENTITY }),
    transform: (a: number, b: number, c: number, d: number, e: number, f: number) => then({ a, b, c, d, e, f }),
    translate: (x: number, y: number) => then({ a: 1, b: 0, c: 0, d: 1, e: x, f: y }),
    rotate: (r: number) => then({ a: Math.cos(r), b: Math.sin(r), c: -Math.sin(r), d: Math.cos(r), e: 0, f: 0 }),
    scale: (x: number, y: number) => then({ a: x, b: 0, c: 0, d: y, e: 0, f: 0 }),
    beginPath: () => (path = []),
    rect: (x: number, y: number, w: number, h: number) => {
      const corners = [applyTo(state.m, x, y), applyTo(state.m, x + w, y), applyTo(state.m, x, y + h), applyTo(state.m, x + w, y + h)];
      const xs = corners.map((p) => p.x);
      const ys = corners.map((p) => p.y);
      path.push({ x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) });
    },
    clip: () => {
      state.clipped = true;
      if (path.length === 0) return;
      const around = { x0: Math.min(...path.map((b) => b.x0)), y0: Math.min(...path.map((b) => b.y0)), x1: Math.max(...path.map((b) => b.x1)), y1: Math.max(...path.map((b) => b.y1)) };
      const was = state.box;
      state.box = was ? { x0: Math.max(was.x0, around.x0), y0: Math.max(was.y0, around.y0), x1: Math.min(was.x1, around.x1), y1: Math.min(was.y1, around.y1) } : around;
    },
    clearRect: () => cleared.push(clock.n++),
    drawImage: (image: unknown, ...args: number[]) =>
      drawn.push({ image, args, m: { ...state.m }, alpha: state.alpha, composite: state.composite, clipped: state.clipped, box: state.box, seq: clock.n++ }),
    measureText: (s: string) => ({ width: (s.length * parseFloat(/([\d.]+)px/.exec(String(props.font))![1])) / 2 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    createConicGradient: () => ({ addColorStop() {} }),
  };
  const ctx = new Proxy({}, {
    get(_target, key: string) {
      if (key === "canvas") return canvas;
      if (key === "globalAlpha") return state.alpha;
      if (key === "globalCompositeOperation") return state.composite;
      if (key in methods) return methods[key];
      if (key in props) return props[key];
      return () => {};
    },
    set(_target, key: string, value: unknown) {
      if (key === "globalAlpha") state.alpha = value as number;
      else if (key === "globalCompositeOperation") state.composite = value as string;
      else props[key] = value;
      return true;
    },
  });
  return { ctx: ctx as unknown as Ctx2D, canvas, drawn, cleared };
}

// A frame and every layer a drawing asks for, each a placed context the size of the frame's canvas, so a test can
// follow a picture through all of them. The frame is k times the project's size, as a preview's or a thumbnail's is.
export function placedFrame(width: number, height: number, k = 1) {
  const clock = { n: 0 };
  const frame = placedCtx(width * k, height * k, "frame", { a: k, b: 0, c: 0, d: k, e: 0, f: 0 }, clock);
  const layers = new Map<LayerUse, Placed>();
  const asked: LayerUse[] = [];
  const makeLayer = (w: number, h: number, use: LayerUse) => {
    asked.push(use);
    if (!layers.has(use)) layers.set(use, placedCtx(w, h, use, IDENTITY, clock));
    return layers.get(use)!.ctx;
  };
  return { frame, layers, asked, makeLayer };
}

// Where a point of a picture lands on the frame, in the frame's canvas pixels: through each layer it was drawn on in
// turn, as each was drawn on the next, until one was drawn on the frame. (x, y) is in the picture's own pixels, and
// `size` is how many it has. The first drawing of the picture is followed, then at each step the first drawing of
// that layer after it: a layer is used again later in the frame for something else. A layer's drawing of itself (to
// stretch its border) is not a step. Null if the picture never reaches the frame.
export function landing(frame: Placed, layers: Iterable<Placed>, image: unknown, size: { width: number; height: number }, x: number, y: number): { x: number; y: number } | null {
  const all = [frame, ...layers];
  let source = image;
  let from = size;
  let point = { x, y };
  let after = -1;
  for (let hop = 0; hop < 12; hop++) {
    const next = all
      .filter((placed) => placed.canvas !== source)
      .flatMap((placed) => placed.drawn.filter((one) => one.image === source && one.seq > after).map((one) => ({ on: placed, d: one })))
      .sort((p, q) => p.d.seq - q.d.seq)[0];
    if (!next) return null;
    const { on, d } = next;
    after = d.seq;
    const n = d.args;
    const [sx, sy, sw, sh, dx, dy, dw, dh] =
      n.length === 8 ? n : n.length === 4 ? [0, 0, from.width, from.height, ...n] : [0, 0, from.width, from.height, n[0], n[1], from.width, from.height];
    point = applyTo(d.m, dx + ((point.x - sx) * dw) / sw, dy + ((point.y - sy) * dh) / sh);
    if (on === frame) return point;
    source = on.canvas;
    from = on.canvas;
  }
  return null;
}

// The pictures a drawing put down: the picture itself, or for a layer, every picture on that layer when it was drawn
// (since it was last emptied), followed through the layers drawn on it in turn.
export function picturesIn(all: Placed[], d: Drawn): Set<unknown> {
  const layer = all.find((placed) => placed.canvas === d.image);
  if (!layer) return new Set([d.image]);
  const since = Math.max(-1, ...layer.cleared.filter((seq) => seq < d.seq));
  const found = new Set<unknown>();
  for (const one of layer.drawn) {
    if (one.seq <= since || one.seq >= d.seq || one.image === layer.canvas) continue;
    for (const picture of picturesIn(all, one)) found.add(picture);
  }
  return found;
}
