import { describe, expect, it } from "vitest";
import { applyTo, multiply, placement, type Matrix } from "@/lib/render/affine";
import { drawFrame, drawnClips, type ResolvedSource } from "@/lib/render/compositor";
import { pushSeam, tailLook } from "@/lib/render/effects";
import type { FinishPass } from "@/lib/render/finish-gl";
import { thumbnailFrame } from "@/lib/render/thumbnail-frame";
import { effectiveTransform } from "@/lib/timeline/keyframes";
import { DEFAULT_TRANSFORM, applyOps, cameraMatrix, cameraView, prepareOps, type CameraClip, type Clip, type OpInput, type TimelineDoc, type Track, type Transform } from "@/lib/timeline";
import { rangeDoc } from "@/lib/editor/export-range";
import { nestOps, unnestOps } from "@/lib/editor/nest";
import { text, video } from "../editor/fixtures";
import { fakeCtx, type Call } from "./fake-ctx";
import { landing, placedCtx, placedFrame, type Drawn, type Placed } from "./placed-ctx";

// What a camera does to the frame: every clip on the tracks under its own is drawn where the camera's move, at the
// clip's own depth, puts it; nothing else changes.

const W = 1920;
const H = 1080;
const at = (x: number, y: number, extra: Partial<Transform> = {}): Transform => ({ ...DEFAULT_TRANSFORM, x, y, ...extra });
const image = (id: string, start: number, duration: number, extra: Record<string, unknown> = {}) => ({ ...video(id, start, duration, extra), type: "image", assetId: id }) as Clip;
const camera = (id: string, start: number, duration: number, extra: Partial<CameraClip> = {}): CameraClip => ({ id, type: "camera", start, duration, transform: { ...DEFAULT_TRANSFORM }, ...extra });
const track = (id: string, clips: Clip[], extra: Partial<Track> = {}): Track => ({ id, kind: "overlay", name: id, muted: false, hidden: false, locked: false, clips, ...extra });
const project = (tracks: Track[]): TimelineDoc => ({ schemaVersion: 1, format: "long_16x9", width: W, height: H, fps: 30, tracks });

// Each picture is a thing of its own, the size of the frame, so where it lands can be followed.
const pictures = new Map<string, ResolvedSource>();
const pictureOf = (id: string): ResolvedSource => {
  if (!pictures.has(id)) pictures.set(id, { image: { picture: id } as unknown as CanvasImageSource, width: W, height: H });
  return pictures.get(id)!;
};

// Draws a frame k times the project's size, every layer it asks for kept to follow pictures through.
function draw(d: TimelineDoc, frame: number, k = 1) {
  const placed = placedFrame(W, H, k);
  drawFrame(placed.frame.ctx, d, frame, { resolveSource: (clip) => pictureOf(clip.assetId), finish: null, makeLayer: placed.makeLayer });
  const lands = (id: string, x: number, y: number) => landing(placed.frame, placed.layers.values() as Iterable<Placed>, pictureOf(id).image, pictureOf(id), x, y);
  return { ...placed, lands };
}

// Where a point of a full-frame picture placed at t lands on a frame k times the project's size, under a camera's move.
function expected(t: Transform, move: Matrix, k: number, px: number, py: number) {
  const onFrame = multiply({ a: k, b: 0, c: 0, d: k, e: 0, f: 0 }, multiply(move, placement(t, { width: W, height: H })));
  return applyTo(onFrame, px - W / 2, py - H / 2);
}
const CORNERS: [number, number][] = [[0, 0], [W, 0], [W, H], [0, H], [W / 2, H / 2]];

// Every call made on the frame itself. layered: layers are handed out (each a fake of its own, whose calls are not
// counted), as an adjustment layer needs one.
function callsOf(d: TimelineDoc, frame: number, layered = false): Call[] {
  const made = fakeCtx();
  (made.ctx as unknown as { canvas: unknown }).canvas = { width: W, height: H };
  const layer = () => {
    const one = fakeCtx();
    (one.ctx as unknown as { canvas: unknown }).canvas = { width: W, height: H };
    return one.ctx;
  };
  drawFrame(made.ctx, d, frame, { resolveSource: (clip) => pictureOf(clip.assetId), finish: null, makeLayer: layered ? layer : () => null });
  return made.calls;
}

describe("three pictures at depths 0, 1 and 2 under a keyed pan and zoom", () => {
  const panning = camera("k1", 0, 60, { keyframes: { x: [{ at: 0, value: 0.5 }, { at: 59, value: 0.7 }], scale: [{ at: 0, value: 1 }, { at: 59, value: 1.5 }] } });
  const pinned = image("pin", 0, 60, { depth: 0, transform: at(0.3, 0.3, { scale: 0.25 }) });
  const middle = image("mid", 0, 60, { transform: at(0.5, 0.5, { scale: 0.25 }) });
  const near = image("near", 0, 60, { depth: 2, transform: at(0.7, 0.7, { scale: 0.25 }) });
  const d = project([track("v1", [pinned]), track("v2", [middle]), track("v3", [near]), track("cam", [panning])]);

  it("each lands where the camera's move at its own depth puts it, at every frame and at any canvas size", () => {
    for (const frame of [0, 20, 40, 59]) {
      const view = cameraView(panning, effectiveTransform(panning, frame), frame, d);
      for (const k of [1, 0.5]) {
        const drawn = draw(d, frame, k);
        for (const [clip, depth] of [[pinned, 0], [middle, 1], [near, 2]] as const) {
          for (const [x, y] of CORNERS) {
            const got = drawn.lands(clip.id, x, y)!;
            const want = expected(clip.transform, cameraMatrix(view, depth, d), k, x, y);
            expect(got.x, `${clip.id} frame ${frame} k ${k}`).toBeCloseTo(want.x, 6);
            expect(got.y, `${clip.id} frame ${frame} k ${k}`).toBeCloseTo(want.y, 6);
          }
        }
      }
    }
  });

  it("moves each by its share: the pinned one not at all, the near one twice the middle one's pan and the square of its zoom", () => {
    const middleOf = (frame: number, id: string) => draw(d, frame, 1).lands(id, W / 2, H / 2)!;
    const widthOf = (frame: number, id: string) => {
      const drawn = draw(d, frame, 1);
      return drawn.lands(id, W, H / 2)!.x - drawn.lands(id, 0, H / 2)!.x;
    };
    // At the first frame the camera is at rest: everything is where it was.
    expect(middleOf(0, "pin")).toEqual({ x: 0.3 * W, y: 0.3 * H });
    expect(middleOf(0, "mid")).toEqual({ x: 0.5 * W, y: 0.5 * H });
    // At the last the camera looks 0.2 of the frame to the right and is half as close again.
    expect(middleOf(59, "pin")).toEqual({ x: 0.3 * W, y: 0.3 * H });
    expect(widthOf(59, "pin")).toBeCloseTo(0.25 * W, 9);
    expect(middleOf(59, "mid").x).toBeCloseTo(W / 2 - 0.2 * W * 1.5, 6);
    expect(widthOf(59, "mid")).toBeCloseTo(0.25 * W * 1.5, 6);
    expect(middleOf(59, "near").x).toBeCloseTo(W / 2 + (0.2 - 0.2 * 2) * W * 1.5 ** 2, 6);
    expect(widthOf(59, "near")).toBeCloseTo(0.25 * W * 1.5 ** 2, 6);
  });
});

describe("which clips a camera moves", () => {
  it("only those on the tracks under its own, while it is on, and not while its track is hidden", () => {
    const under = image("under", 0, 90, { transform: at(0.5, 0.5, { scale: 0.5 }) });
    const over = image("over", 0, 90, { transform: at(0.5, 0.5, { scale: 0.5 }) });
    const look = camera("k1", 0, 60, { transform: at(0.6, 0.5) });
    const d = project([track("v1", [under]), track("cam", [look]), track("v2", [over])]);
    expect(draw(d, 10).lands("under", W / 2, H / 2)!.x).toBeCloseTo(0.4 * W, 9);
    expect(draw(d, 10).lands("over", W / 2, H / 2)!.x).toBe(0.5 * W);
    expect(draw(d, 70).lands("under", W / 2, H / 2)!.x).toBe(0.5 * W);
    const hidden = project([track("v1", [under]), track("cam", [look], { hidden: true }), track("v2", [over])]);
    expect(draw(hidden, 10).lands("under", W / 2, H / 2)!.x).toBe(0.5 * W);
  });

  it("text, shapes and lights move with it as pictures do", () => {
    const look = camera("k1", 0, 60, { transform: at(0.6, 0.5, { scale: 2 }) });
    const words = text("x1", 0, 60, { transform: at(0.5, 0.25) });
    const shape = { id: "s1", type: "shape", shape: "rect", width: 100, height: 100, stroke: null, strokeWidth: 1, dash: "solid", fill: "#ff0000", start: 0, duration: 60, transform: at(0.25, 0.5) } as Clip;
    const lit = { id: "l1", type: "light", light: "flare", seed: 3, color: "#ffffff", start: 0, duration: 60, transform: at(0.75, 0.75) } as Clip;
    const still = callsOf(project([track("t1", [words]), track("s1", [shape]), track("o1", [lit])]), 10);
    const moved = callsOf(project([track("t1", [words]), track("s1", [shape]), track("o1", [lit]), track("cam", [look])]), 10);
    const places = (calls: Call[]) => calls.filter(([name]) => name === "translate" || name === "scale");
    // Each is placed where the camera puts it: x = 0.5 + (x - 0.6) * 2, and twice its size. (A light then draws its
    // own parts with moves of its own, the same with the camera as without.)
    expect(places(moved).slice(0, 6)).toEqual([
      ["translate", (0.5 + (0.5 - 0.6) * 2) * W, 0.5 * H - 0.25 * H * 2],
      ["scale", 2, 2],
      ["translate", (0.5 + (0.25 - 0.6) * 2) * W, 0.5 * H],
      ["scale", 2, 2],
      ["translate", (0.5 + (0.75 - 0.6) * 2) * W, 0.5 * H + 0.25 * H * 2],
      ["scale", 2, 2],
    ].map(([name, ...rest]) => [name, ...rest.map((n) => expect.closeTo(n as number, 6))]));
    expect(places(moved).slice(6)).toEqual(places(still).slice(6));
  });

  it("captions, adjustment layers and a dip stay where they are on the frame", () => {
    const look = camera("k1", 0, 60, { transform: at(0.7, 0.4, { scale: 2, rotation: 10 }) });
    // A video that is moved, with a dip and with captions; then the captions' track, an adjustment layer with a mask,
    // the camera, and a picture in front of it that it does not move.
    const talk = video("talk", 0, 60, { assetId: "talk", captions: true, transitionIn: { kind: "dip", frames: 20 } });
    const layer = { id: "j1", type: "adjustment", start: 0, duration: 60, transform: { ...DEFAULT_TRANSFORM }, adjust: { brightness: 0.2 }, mask: { shape: "rect", x: 0.3, y: 0.3, width: 0.2, height: 0.2, feather: 0, invert: false } } as Clip;
    const scene = (cameras: Track[]): TimelineDoc => ({
      ...project([track("v0", [talk]), { ...track("cap", []), kind: "caption" }, track("j", [layer]), ...cameras, track("v2", [image("over", 0, 60)])]),
      captions: { transcripts: { talk: [{ t: "hello", s: 0, e: 900 }, { t: "there", s: 900, e: 1800 }] } },
    });
    const without = callsOf(scene([]), 5, true);
    const withCamera = callsOf(scene([track("cam", [look])]), 5, true);
    // The video at the back is moved; everything drawn after it is drawn exactly as without the camera.
    const after = (calls: Call[]) => calls.slice(calls.findIndex(([name], i) => name === "restore" && i > calls.findIndex(([n]) => n === "drawImage")) + 1);
    expect(withCamera.slice(0, -after(withCamera).length)).not.toEqual(without.slice(0, -after(without).length));
    expect(after(withCamera)).toEqual(after(without));
    expect(after(without).some(([name]) => name === "fillText")).toBe(true);
    expect(after(without).filter(([name]) => name === "drawImage").length).toBe(2);
    expect(after(without).some(([name, ...args]) => name === "fillRect" && args[2] === W && args[3] === H)).toBe(true);
  });
});

describe("a camera with nothing to do", () => {
  const scene = (extra: Track[] = []) => project([track("v1", [image("a", 0, 60, { transform: at(0.4, 0.6, { scale: 0.5, rotation: 8 }) })]), track("t1", [text("x1", 0, 60)]), ...extra]);

  it("draws the frame call for call as with no camera: at rest, not on yet, or with every clip at depth 0", () => {
    const plain = callsOf(scene(), 10);
    expect(callsOf(scene([track("cam", [camera("k1", 0, 60)])]), 10)).toEqual(plain);
    expect(callsOf(scene([track("cam", [camera("k1", 30, 60, { transform: at(0.7, 0.2, { scale: 3 }) })])]), 10)).toEqual(plain);
    const pinned = project([track("v1", [image("a", 0, 60, { depth: 0, transform: at(0.4, 0.6, { scale: 0.5, rotation: 8 }) })]), track("t1", [text("x1", 0, 60, { depth: 0 })]), track("cam", [camera("k1", 0, 60, { transform: at(0.7, 0.2, { scale: 3, rotation: 30 }), shake: { amount: 1 } })])]);
    expect(callsOf(pinned, 10)).toEqual(plain);
  });

  it("is never drawn, never the outgoing clip of a crossfade, and never the thumbnail's frame", () => {
    const d = project([track("v1", [camera("k1", 0, 30), video("c2", 30, 30, { transitionIn: { kind: "crossfade", frames: 10 } })]), track("v2", [image("late", 90, 60)])]);
    expect(drawnClips(d, 35).map(({ clip, tail }) => `${clip.id}${tail ? " tail" : ""}`)).toEqual(["c2"]);
    expect(drawnClips(d, 10)).toEqual([]);
    expect(thumbnailFrame(project([track("v1", [camera("k1", 0, 300)]), track("v2", [image("late", 90, 60)])]))).toBe(120);
  });

  it("made a nest on its own, is still never the thumbnail's frame: the nest shows nothing", () => {
    const d = project([track("v1", [image("late", 90, 60)]), track("o1", [camera("k1", 0, 30)])]);
    const nesting = nestOps(d, ["k1"], () => "n1");
    if (!nesting.ok) throw new Error(nesting.why);
    const nested = applyOps(d, prepareOps(nesting.ops)).doc;
    expect(nested.tracks.flatMap((t) => t.clips).find((c) => c.id === "n1")?.type).toBe("nest");
    expect(thumbnailFrame(nested)).toBe(120);
    // Held with a picture, the nest is one.
    const both = project([track("v1", [image("late", 90, 60)]), track("v2", [image("early", 0, 30)]), track("o1", [camera("k1", 0, 30)])]);
    const withPicture = nestOps(both, ["early", "k1"], () => "n1");
    if (!withPicture.ok) throw new Error(withPicture.why);
    expect(thumbnailFrame(applyOps(both, prepareOps(withPicture.ops)).doc)).toBe(15);
  });
});

describe("a camera's shake", () => {
  it("moves what it films a little, differently from one frame to the next, and the same each time a frame is drawn", () => {
    const shaky = camera("k1", 0, 90, { shake: { amount: 1 } });
    const d = project([track("v1", [image("a", 0, 90, { transform: at(0.5, 0.5, { scale: 0.5 }) })]), track("cam", [shaky])]);
    const middle = (frame: number) => draw(d, frame).lands("a", W / 2, H / 2)!;
    const seen = [10, 11, 12, 40].map(middle);
    for (const p of seen) {
      expect(Math.abs(p.x - W / 2)).toBeLessThanOrEqual(0.02 * H + 1e-9);
      expect(Math.abs(p.y - H / 2)).toBeLessThanOrEqual(0.02 * H + 1e-9);
    }
    expect(new Set(seen.map((p) => `${p.x},${p.y}`)).size).toBe(4);
    expect(middle(11)).toEqual(seen[1]);
  });
});

describe("a camera's shake is the camera's own", () => {
  // A picture from frame 100 for 100 frames under a camera over the same frames that shakes as hard as it can. Where
  // the picture's corner lands says where the camera looked and how it rolled.
  const shaky = (extra: Partial<CameraClip> = {}) => camera("k1", 100, 100, { shake: { amount: 1 }, ...extra });
  const scene = (cam = shaky()) => project([track("v1", [image("a", 100, 100, { transform: at(0.5, 0.5, { scale: 0.5 }) })]), track("cam", [cam])]);
  const corner = (d: TimelineDoc, frame: number) => draw(d, frame).lands("a", W, H)!;
  const run = (d: TimelineDoc, ops: OpInput[]) => applyOps(d, prepareOps(ops)).doc;
  const ids = (prefix: string) => {
    let n = 0;
    return () => `${prefix}${++n}`;
  };
  const close = (got: { x: number; y: number }, want: { x: number; y: number }, why: string) => {
    expect(got.x, why).toBeCloseTo(want.x, 6);
    expect(got.y, why).toBeCloseTo(want.y, 6);
  };

  it("is the same in a part of the project exported on its own as in the whole at that moment", () => {
    const whole = scene();
    for (const from of [100, 130]) {
      const part = rangeDoc(whole, { from, to: 200 });
      for (const frame of [Math.max(from, 110), 150, 199]) close(corner(part, frame - from), corner(whole, frame), `from ${from} frame ${frame}`);
    }
  });

  it("moves with the camera: the camera and its picture a second later shake as they did", () => {
    const later = run(scene(), [{ op: "move_clip", clipId: "a", start: 130 }, { op: "move_clip", clipId: "k1", start: 130 }]);
    for (const frame of [100, 125, 150, 199]) expect(corner(later, frame + 30), `frame ${frame}`).toEqual(corner(scene(), frame));
  });

  it("is the same after the camera and its picture are made one nest, and after that nest is taken apart", () => {
    const whole = scene();
    const nesting = nestOps(whole, ["a", "k1"], ids("n"));
    if (!nesting.ok) throw new Error(nesting.why);
    const nested = run(whole, nesting.ops);
    for (const frame of [110, 150, 199]) close(corner(nested, frame), corner(whole, frame), `nested, frame ${frame}`);
    // Cut at its start, the nest still shows each frame it keeps as it was.
    const cut = run(nested, [{ op: "trim_clip", clipId: nesting.clipId, edge: "start", to: 140 }]);
    for (const frame of [140, 170, 199]) close(corner(cut, frame), corner(whole, frame), `cut nest, frame ${frame}`);
    const apart = unnestOps(cut, nesting.clipId, ids("u"));
    if (!apart.ok) throw new Error(apart.why);
    const unnested = run(cut, apart.ops);
    for (const frame of [140, 170, 199]) close(corner(unnested, frame), corner(whole, frame), `taken apart, frame ${frame}`);
  });

  it("never jumps at a split or where the camera's start is trimmed", () => {
    const whole = scene();
    const split = run(whole, [{ op: "split_clip", clipId: "k1", at: 150, newClipId: "k2" }]);
    const trimmed = run(whole, [{ op: "trim_clip", clipId: "k1", edge: "start", to: 140 }]);
    for (const frame of [149, 150, 151, 199]) expect(corner(split, frame), `split, frame ${frame}`).toEqual(corner(whole, frame));
    for (const frame of [140, 141, 199]) expect(corner(trimmed, frame), `trimmed, frame ${frame}`).toEqual(corner(whole, frame));
  });
});

describe("nesting clips a camera moves, the camera left out", () => {
  // A camera outside a nest moves it as one picture, by the nest's own depth: the depths of the clips inside are read
  // only by a camera inside it. So a nest takes the depth its clips share, and is refused where they have none.
  const look = camera("k1", 0, 60, { transform: at(0.7, 0.5) });
  const picture = (id: string, depth: number, x = 0.5) => image(id, 0, 60, { depth, transform: at(x, 0.5, { scale: 0.3 }) });
  const middle = (d: TimelineDoc, id: string) => draw(d, 30).lands(id, W / 2, H / 2)!;
  const nested = (d: TimelineDoc, clipIds: string[]) => {
    const nesting = nestOps(d, clipIds, () => `n${clipIds.length}`);
    if (!nesting.ok) throw new Error(nesting.why);
    return applyOps(d, prepareOps(nesting.ops)).doc;
  };

  it("draws a clip where it was, at any depth: a title pinned to the lens stays put", () => {
    for (const depth of [0, 0.5, 1, 2]) {
      const d = project([track("v1", [picture("bg", 1)]), track("v2", [picture("title", depth)]), track("cam", [look])]);
      expect(middle(nested(d, ["title"]), "title"), `depth ${depth}`).toEqual(middle(d, "title"));
    }
    // The title pinned at 0 is not moved at all, nested or not.
    const pinned = project([track("v2", [picture("title", 0)]), track("cam", [look])]);
    expect(middle(nested(pinned, ["title"]), "title")).toEqual({ x: W / 2, y: H / 2 });
  });

  it("draws clips that share a depth where they were", () => {
    const d = project([track("v1", [picture("a", 0.5, 0.3)]), track("v2", [picture("b", 0.5, 0.7)]), track("cam", [look])]);
    const after = nested(d, ["a", "b"]);
    for (const id of ["a", "b"]) expect(middle(after, id), id).toEqual(middle(d, id));
  });

  it("is refused where the camera moves them differently, and works with the camera nested too", () => {
    const d = project([track("v1", [picture("bg", 1)]), track("v2", [picture("title", 0)]), track("cam", [look])]);
    expect(nestOps(d, ["bg", "title"], () => "n1")).toEqual({ ok: false, why: "depth" });
    // One in front of the camera and one under it, at the same depth: the camera moves only the one under it.
    const split = project([track("v1", [picture("bg", 1)]), track("cam", [look]), track("v2", [picture("title", 1)])]);
    expect(nestOps(split, ["bg", "title"], () => "n1")).toEqual({ ok: false, why: "depth" });
    // With the camera in the nest, it moves each by its own depth there.
    const all = nested(d, ["bg", "title", "k1"]);
    for (const id of ["bg", "title"]) expect(middle(all, id), id).toEqual(middle(d, id));
  });
});

describe("a nest under a camera", () => {
  const nest = (inner: Clip[], extra: Record<string, unknown> = {}): Clip =>
    ({
      id: "n1",
      type: "nest",
      start: 0,
      duration: 60,
      in: 0,
      volume: 1,
      transform: { ...DEFAULT_TRANSFORM },
      tracks: inner.map((clip, i) => ({ id: `nt${i}`, kind: "overlay", name: `Inner ${i}`, muted: false, hidden: false, locked: false, clips: [clip] })),
      ...extra,
    }) as Clip;

  it("is moved as one picture: what it holds is drawn where it sits inside it, once, and the whole moved by the camera", () => {
    const view = { x: 0.6, y: 0.45, zoom: 1.5, roll: 12 };
    const look = camera("k1", 0, 60, { transform: at(view.x, view.y, { scale: view.zoom, rotation: view.roll }) });
    const held = image("held", 0, 60, { transform: at(0.3, 0.6, { scale: 0.4 }) });
    const d = project([track("v1", [nest([held], { depth: 0.5 })]), track("cam", [look])]);
    for (const k of [1, 0.5]) {
      const drawn = draw(d, 10, k);
      for (const [x, y] of CORNERS) {
        const got = drawn.lands("held", x, y)!;
        const want = expected(held.transform, cameraMatrix(view, 0.5, d), k, x, y);
        expect(got.x, `k ${k}`).toBeCloseTo(want.x, 6);
        expect(got.y, `k ${k}`).toBeCloseTo(want.y, 6);
      }
    }
  });

  it("a camera inside a nest moves what the nest holds under it, and nothing outside the nest", () => {
    const outside = image("outside", 0, 60, { transform: at(0.5, 0.5, { scale: 0.3 }) });
    const held = image("held", 0, 60, { transform: at(0.5, 0.5, { scale: 0.3 }) });
    const look = camera("k1", 0, 60, { transform: at(0.65, 0.5) });
    const d = project([track("v1", [outside]), track("v2", [nest([held, look])])]);
    const drawn = draw(d, 10);
    expect(drawn.lands("held", W / 2, H / 2)!.x).toBeCloseTo(0.35 * W, 9);
    expect(drawn.lands("outside", W / 2, H / 2)!.x).toBe(0.5 * W);
  });
});

describe("motion blur under a camera", () => {
  const blurred = (cam: CameraClip) => project([track("v1", [image("a", 0, 60, { motionBlur: 1, transform: at(0.5, 0.5, { scale: 0.3 }) })]), track("cam", [cam])]);

  it("sees the camera's move as the clip's own: a clip that is still in itself is blurred while the camera pans", () => {
    const panning = camera("k1", 0, 60, { keyframes: { x: [{ at: 0, value: 0.3 }, { at: 59, value: 0.7 }] } });
    expect(draw(blurred(panning), 30).asked).toContain("motion-spread");
    // A camera that holds still blurs nothing.
    expect(draw(blurred(camera("k1", 0, 60, { transform: at(0.7, 0.4, { scale: 2 }) })), 30).asked).not.toContain("motion-spread");
    // A hold is a jump: on the frame a held camera jumps, the clip is drawn once, where it lands.
    const jumping = camera("k1", 0, 60, { keyframes: { x: [{ at: 0, value: 0.3, ease: "hold" }, { at: 30, value: 0.7 }] } });
    expect(draw(blurred(jumping), 30).asked).not.toContain("motion-spread");
    expect(draw(blurred(jumping), 30).lands("a", W / 2, H / 2)!.x).toBeCloseTo(0.3 * W, 9);
  });

  it("each copy is placed where the camera had the clip at that moment of the shutter", () => {
    const panning = camera("k1", 0, 60, { keyframes: { x: [{ at: 0, value: 0.3 }, { at: 60, value: 0.9 }] } });
    const drawn = draw(blurred(panning), 30);
    const spread = drawn.layers.get("motion-spread")!;
    // The clip sits inside the frame, so it is painted once and placed again for each moment: the copies' moves are
    // the camera's pan between those moments, 0.01 of the frame a frame here, the other way.
    const moves = spread.drawn.map((one) => one.m.e);
    expect(Math.max(...moves) - Math.min(...moves)).toBeGreaterThan(0.009 * W * ((moves.length - 1) / moves.length));
    expect(Math.max(...moves) - Math.min(...moves)).toBeLessThanOrEqual(0.01 * W);
  });
});

describe("an outgoing clip under a cut, under a camera", () => {
  // A on Video 1 to frame 30, B from 30 coming in by `kind` over 10 frames; a camera over the track from 0 for `length`
  // frames, pushing in and drifting right over its first 30 frames, shaking a little.
  const pushing = (length: number) =>
    camera("k1", 0, length, { shake: { amount: 0.4 }, keyframes: { scale: [{ at: 0, value: 1 }, { at: 29, value: 1.3 }], x: [{ at: 0, value: 0.5 }, { at: 29, value: 0.56 }] } });
  const cut = (kind: string, cameras: CameraClip[]) =>
    project([track("v1", [image("A", 0, 30, { transform: at(0.5, 0.5, { scale: 1.05 }) }), image("B", 30, 30, { transitionIn: { kind, frames: 10 } })]), track("cam", cameras)]);
  const landsAt = (d: TimelineDoc, frame: number, id: string) => CORNERS.map(([x, y]) => draw(d, frame).lands(id, x, y)!);
  const moved = (d: TimelineDoc, k: CameraClip, frame: number, t: Transform) =>
    CORNERS.map(([x, y]) => expected(t, cameraMatrix(cameraView(k, effectiveTransform(k, frame), frame, d), 1, d), 1, x, y));
  const close = (got: { x: number; y: number }[], want: { x: number; y: number }[], what: string) =>
    got.forEach((p, i) => {
      expect(p.x, what).toBeCloseTo(want[i].x, 6);
      expect(p.y, what).toBeCloseTo(want[i].y, 6);
    });

  it("is seen through the camera as it was on that clip's last frame when the camera ends on the cut, so the shot does not jump back to its own framing", () => {
    for (const kind of ["crossfade", "wipe", "push"]) {
      const k = pushing(30);
      const d = cut(kind, [k]);
      const last = landsAt(d, 29, "A");
      close(last, moved(d, k, 29, at(0.5, 0.5, { scale: 1.05 })), `${kind} at 29`);
      // Under a crossfade and a wipe the outgoing shot stays exactly where the camera last had it, shake and all.
      if (kind !== "push") for (const frame of [30, 34, 39]) close(landsAt(d, frame, "A"), last, `${kind} at ${frame}`);
      // Under a push it slides out from there, through the same held camera. (A push is drawn smeared along its slide,
      // so here it holds, which leaves the old shot where it stands, drawn once, until the push's last frame.)
      if (kind === "push") {
        const held = cut(kind, [k]);
        (held.tracks[0].clips[1] as unknown as { transitionIn: Record<string, unknown> }).transitionIn.ease = "hold";
        for (const frame of [30, 34, 38]) close(landsAt(held, frame, "A"), last, `${kind} at ${frame}`);
        const [a, b] = held.tracks[0].clips;
        expect(tailLook(a, b, 34, held).transform).toEqual(effectiveTransform(a, 34));
      }
      // The clip coming in has no camera over it: it is drawn as it is.
      close(landsAt(d, 40, "B"), CORNERS.map(([x, y]) => ({ x, y })), `${kind} B at 40`);
    }
  });

  it("goes on moving with a camera that goes on past the cut, held where that camera ends, and is not taken by a camera that starts at the cut", () => {
    // On past the cut: as the camera is at each frame.
    const longer = camera("k1", 0, 60, { keyframes: { scale: [{ at: 0, value: 1 }, { at: 59, value: 1.6 }] } });
    const on = cut("crossfade", [longer]);
    close(landsAt(on, 35, "A"), moved(on, longer, 35, at(0.5, 0.5, { scale: 1.05 })), "on past the cut");
    // Ending four frames into the crossfade: as it is while it is on, then as on its own last frame.
    const short = camera("k1", 0, 34, { keyframes: { scale: [{ at: 0, value: 1 }, { at: 33, value: 1.4 }] } });
    const ends = cut("crossfade", [short]);
    close(landsAt(ends, 32, "A"), moved(ends, short, 32, at(0.5, 0.5, { scale: 1.05 })), "while it is on");
    for (const frame of [34, 37]) close(landsAt(ends, frame, "A"), moved(ends, short, 33, at(0.5, 0.5, { scale: 1.05 })), `held at ${frame}`);
    // A camera that starts at the cut moves the clip coming in, and leaves the outgoing one as it was on its last frame.
    const late = camera("k2", 30, 30, { transform: at(0.6, 0.5, { scale: 1.5 }) });
    const starts = cut("crossfade", [late]);
    close(landsAt(starts, 34, "A"), CORNERS.map(([x, y]) => expected(at(0.5, 0.5, { scale: 1.05 }), { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }, 1, x, y)), "not taken by a later camera");
    close(landsAt(starts, 34, "B"), moved(starts, late, 34, at(0.5, 0.5)), "the later camera moves B");
  });
});

describe("a push with motion blur under a camera", () => {
  it("lays the old clip's floor under the line where the camera shows it", () => {
    const view = { x: 0.55, y: 0.5, zoom: 1.2, roll: 10 };
    const look = camera("k1", 0, 90, { transform: at(view.x, view.y, { scale: view.zoom, rotation: view.roll }) });
    // The new clip a little see-through, so the two are drawn apart and the floor is laid.
    const pushed = (cameras: Track[]) =>
      project([track("v1", [image("A", 0, 30, { motionBlur: 0.5 }), image("B", 30, 30, { motionBlur: 0.5, transitionIn: { kind: "push", frames: 10 }, transform: at(0.5, 0.5, { opacity: 0.9 }) })]), ...cameras]);
    const transforms = (calls: Call[]) => calls.filter(([name]) => name === "transform");
    const m = cameraMatrix(view, 1, pushed([]));
    const under = callsOf(pushed([track("cam", [look])]), 35, true);
    const strip = under.findIndex(([name]) => name === "rect");
    expect(under[strip - 2]).toEqual(["transform", m.a, m.b, m.c, m.d, m.e, m.f]);
    expect(under.slice(strip + 1, strip + 3).map(([name]) => name)).toEqual(["clip", "setTransform"]);
    expect(transforms(callsOf(pushed([]), 35, true))).toEqual([]);
  });
});

describe("a push between two shots the camera frames apart", () => {
  // A on Video 1 to frame 30, B from 30 pushing in from the right over 10 frames; `cameras` frame one shot or both.
  const push = (cameras: CameraClip[], ease: string | null, b: Record<string, unknown> = {}, a: Record<string, unknown> = {}) =>
    project([
      track("v1", [image("A", 0, 30, a), image("B", 30, 30, { transitionIn: { kind: "push", frames: 10, direction: "left", ...(ease ? { ease } : {}) }, ...b })]),
      track("cam", cameras),
    ]);
  // A camera pushing in and drifting right that ends on the cut, and one looking right of middle, closer, from it.
  const ends = camera("k1", 0, 30, { keyframes: { scale: [{ at: 0, value: 1 }, { at: 29, value: 1.3 }], x: [{ at: 0, value: 0.5 }, { at: 29, value: 0.56 }] } });
  const starts = camera("k2", 30, 30, { transform: at(0.6, 0.5, { scale: 1.5 }) });
  const spans = camera("k3", 0, 60, { transform: at(0.5, 0.5, { scale: 1.3 }) });
  // Where a drawing of a picture shows across the frame: its own width on its context, cut to the box its clip leaves.
  const across = (one: Drawn, size: { width: number; height: number }) => {
    const [dx, dy, dw, dh] = one.args.length === 4 ? one.args : [0, 0, size.width, size.height];
    const xs = [applyTo(one.m, dx, dy).x, applyTo(one.m, dx + dw, dy + dh).x];
    return { left: Math.max(Math.min(...xs), one.box?.x0 ?? -Infinity), right: Math.min(Math.max(...xs), one.box?.x1 ?? Infinity) };
  };
  const shotsAt = (d: TimelineDoc, frame: number) => {
    const drawn = draw(d, frame);
    const last = (id: string) => drawn.frame.drawn.filter((one) => one.image === pictureOf(id).image).at(-1)!;
    return { drawn, a: last("A"), b: last("B") };
  };
  const seamAt = (d: TimelineDoc, frame: number) => pushSeam(d.tracks[0].clips[1], d, frame)!.at;
  const seen = (d: TimelineDoc, k: CameraClip, frame: number, t: Transform, px: number, py: number) =>
    expected(t, cameraMatrix(cameraView(k, effectiveTransform(k, frame), frame, d), 1, d), 1, px, py);
  // Drawn sharp (the new clip a little see-through, so no shutter of the push's own), each shows its whole window.
  const apart = { transform: at(0.5, 0.5, { opacity: 0.9 }) };
  const cases: [string, CameraClip[]][] = [
    ["a camera that ends on the cut", [ends]],
    ["a camera that starts at it", [starts]],
    ["both", [ends, starts]],
  ];

  it("keeps them edge to edge: each shot as its own camera frames it, slid across the frame by the push and cut to its own window, the two meeting on the line", () => {
    for (const [what, cameras] of cases) {
      for (const ease of [null, "linear"]) {
        const d = push(cameras, ease, apart);
        for (const frame of [30, 31, 33, 35, 37, 39]) {
          const { a, b } = shotsAt(d, frame);
          const line = seamAt(d, frame);
          expect(across(a, d).right, `${what} ${ease} ${frame} A`).toBeCloseTo(line, 6);
          expect(across(b, d).left, `${what} ${ease} ${frame} B`).toBeCloseTo(line, 6);
          // Its window is the frame's own, slid as far: what lay past the frame's edges is never brought into view.
          expect(across(a, d).left, `${what} ${ease} ${frame}`).toBeCloseTo(line - W, 6);
        }
      }
    }
  });

  it("the old shot keeps the framing its camera had on its last frame, and the new one has its own camera's, each moved only by the push", () => {
    const d = push([ends, starts], "linear", apart);
    const { a, b } = shotsAt(d, 34);
    const slid = seamAt(d, 34) - W;
    const lands = (one: Drawn, px: number, py: number) => applyTo(one.m, one.args[0] + px, one.args[1] + py);
    for (const [px, py] of CORNERS) {
      const held = seen(d, ends, 29, DEFAULT_TRANSFORM, px, py);
      expect(lands(a, px, py).x).toBeCloseTo(held.x + slid, 6);
      expect(lands(a, px, py).y).toBeCloseTo(held.y, 6);
      const own = seen(d, starts, 34, DEFAULT_TRANSFORM, px, py);
      expect(lands(b, px, py).x).toBeCloseTo(own.x + slid + W, 6);
      expect(lands(b, px, py).y).toBeCloseTo(own.y, 6);
    }
  });

  it("smeared as one picture, each of their copies is cut to its own window at that moment, the two meeting on the line", () => {
    for (const [what, cameras] of cases) {
      const motion = draw(push(cameras, null), 35).layers.get("motion")!;
      const copies = motion.drawn.filter((one) => one.image === pictureOf("A").image || one.image === pictureOf("B").image);
      expect(copies.map((one) => (one.image === pictureOf("A").image ? "A" : "B")), what).toEqual(Array.from({ length: 16 }, (_, i) => (i % 2 ? "B" : "A")));
      for (let i = 0; i < 16; i += 2) expect(across(copies[i], motion.canvas).right, `${what} ${i}`).toBeCloseTo(across(copies[i + 1], motion.canvas).left, 6);
    }
  });

  it("two depths under one camera are framed apart too", () => {
    const d = push([spans], "linear", { ...apart, depth: 0.5 });
    for (const frame of [31, 35, 39]) {
      const { a, b } = shotsAt(d, frame);
      expect(across(a, d).right, `${frame}`).toBeCloseTo(seamAt(d, frame), 6);
      expect(across(b, d).left, `${frame}`).toBeCloseTo(seamAt(d, frame), 6);
    }
  });

  it("under one camera move, or none, the push happens under it as it always did, with no window", () => {
    for (const cameras of [[spans], []]) {
      const d = push(cameras, "linear", apart);
      const { a, b } = shotsAt(d, 35);
      expect([a.box, b.box]).toEqual([null, null]);
      expect(across(a, d).right).toBeCloseTo(across(b, d).left, 6);
    }
  });
});

describe("a whip under a zooming camera", () => {
  it("is smeared as far as the camera draws its move, its zoom counted in", () => {
    const whip = (zoom: number) =>
      project([track("v1", [image("a", 0, 60, { transitionIn: { kind: "whip", frames: 8 } })]), track("cam", [camera("k1", 0, 60, { transform: at(0.5, 0.5, { scale: zoom }) })])]);
    // The furthest one step of the smear moves the picture: drawImage(picture, ±half, 0) (the other draws stretch its
    // edge pixels).
    const reach = (zoom: number) => {
      const layers = draw(whip(zoom), 3).layers;
      const steps = [...layers.get("motion")!.drawn, ...layers.get("motion-spread")!.drawn].filter((one) => one.args.length === 2);
      return Math.max(...steps.map((one) => Math.abs(one.args[0])));
    };
    expect(reach(2)).toBeCloseTo(2 * reach(1), 6);
  });
});

describe("a tilted clip under a camera", () => {
  // The tilt's warp the graphics card is handed for the frame: drawn on a frame whose canvas has `start`.
  const warpOf = (d: TimelineDoc, frame: number, start?: Matrix) => {
    const clock = { n: 0 };
    const onFrame = placedCtx(W, H, "frame", start, clock);
    const passes: FinishPass[] = [];
    const layers = new Map<string, Placed>();
    const makeLayer = (w: number, h: number, use: string) => {
      if (!layers.has(use)) layers.set(use, placedCtx(w, h, use, undefined, clock));
      return layers.get(use)!.ctx;
    };
    const seen = { tag: "seen" } as unknown as CanvasImageSource;
    drawFrame(onFrame.ctx, d, frame, { resolveSource: (clip) => pictureOf(clip.assetId), makeLayer, finish: (_s, _w, _h, pass) => (passes.push(pass), seen) });
    return passes.find((pass) => pass.warp)!.warp!;
  };

  it("is seen through the camera's roll and zoom, as the frame turned and zoomed on its canvas by that move would show it", () => {
    const view = { x: 0.56, y: 0.45, zoom: 1.4, roll: 12 };
    const look = camera("k1", 0, 60, { transform: at(view.x, view.y, { scale: view.zoom, rotation: view.roll }) });
    for (const depth of [1, 2, 0.5]) {
      const tilted = image("a", 0, 60, { depth, tilt: { x: 35, y: -20 }, transform: at(0.4, 0.6, { scale: 0.5, rotation: 10 }) });
      const under = warpOf(project([track("v1", [tilted]), track("cam", [look])]), 20);
      // The same picture with no camera, on a canvas that has the camera's move at its depth.
      const moved = cameraMatrix(view, depth, project([]));
      const want = warpOf(project([track("v1", [tilted])]), 20, moved);
      want.forEach((n, i) => expect(under[i], `depth ${depth}, entry ${i}`).toBeCloseTo(n, 9));
    }
  });
});
