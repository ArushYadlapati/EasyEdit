import { describe, expect, it } from "vitest";
import { drawFrame, type Ctx2D, type LayerUse, type ResolvedSource } from "@/lib/render/compositor";
import { STYLE_OFF, type FinishPass, type Finisher } from "@/lib/render/finish-gl";
import { needsFinisher } from "@/lib/render/grade";
import { tiltWarp } from "@/lib/render/tilt";
import { DEFAULT_TRANSFORM, type Clip, type NestClip, type TimelineDoc } from "@/lib/timeline";
import { text, video } from "../editor/fixtures";
import { docWithCaptions } from "../helpers/docs";
import { fakeCtx, type Call } from "./fake-ctx";
import { placedFrame } from "./placed-ctx";

const PICTURE: ResolvedSource = { image: { tag: "frame" } as unknown as CanvasImageSource, width: 1080, height: 1920 };
const WHOLE = ["drawImage", PICTURE.image, -540, -960, 1080, 1920];
const SEEN = { tag: "seen tilted" } as unknown as CanvasImageSource;
const FRAME = { width: 1080, height: 1920 };
// The eye of a tilt with no perspective of its own: 1.2 frame heights, in canvas pixels of a full-size frame.
const EYE = 1.2 * 1920;

type Layer = { ctx: Ctx2D; calls: Call[] };
function layerOf(width = 1080, height = 1920): Layer {
  const layer = fakeCtx();
  (layer.ctx as unknown as { canvas: unknown }).canvas = { width, height, of: layer };
  layer.calls.length = 0;
  return layer;
}
const canvasOf = (layer: Layer) => (layer.ctx as unknown as { canvas: unknown }).canvas;

// One clip at frame 10 on a 1080 × 1920 frame (the video track, or text, shape or nest on its own track), with the
// layers asked for made fresh each time a use is first asked, and a finisher that records what it is handed.
function draw(clips: Clip[], opts: { layers?: LayerUse[]; finish?: "none" | "fails"; frame?: number } = {}) {
  const d = docWithCaptions("short_9x16");
  d.tracks.push({ id: "sh", kind: "shape", name: "Shapes", muted: false, hidden: false, locked: false, clips: [] });
  for (const clip of clips) d.tracks.find((t) => (clip.type === "text" ? t.kind === "text" : clip.type === "shape" ? t.kind === "shape" : t.kind === "video"))!.clips.push(clip);
  const { ctx, calls } = fakeCtx();
  (ctx as unknown as { canvas: unknown }).canvas = { ...FRAME };
  const passes: { source: unknown; width: number; height: number; pass: FinishPass }[] = [];
  const asked: LayerUse[] = [];
  const layers = new Map<LayerUse, Layer>();
  const allowed = opts.layers ?? ["tilt", "finish", "nest", "motion", "motion-spread", "wipe", "blur", "mask", "tone"];
  const finish: Finisher | null =
    opts.finish === "none"
      ? null
      : (source, width, height, pass) => {
          passes.push({ source, width, height, pass });
          return opts.finish === "fails" ? null : pass.warp ? SEEN : ({ tag: "finished" } as unknown as CanvasImageSource);
        };
  drawFrame(ctx, d, opts.frame ?? 10, {
    resolveSource: () => PICTURE,
    makeLayer: (_w, _h, use) => {
      asked.push(use);
      if (!allowed.includes(use)) return null;
      if (!layers.has(use)) layers.set(use, layerOf());
      return layers.get(use)!.ctx;
    },
    finish,
  });
  // What the clip did on the frame: everything after the frame's own black.
  return { onFrame: calls.slice(calls.findIndex(([name]) => name === "fillRect") + 1), all: calls, passes, asked, layers };
}
const pictured = (extra: Record<string, unknown>) => video("c", 0, 30, extra);
// The tilted picture laid on the frame, pixel for pixel, inside the save drawClip makes for the clip's opacity.
const ON_FRAME = (what: unknown, alpha: unknown[][] = [["set globalAlpha", 1]]) => [["save"], ...alpha, ["setTransform", 1, 0, 0, 1, 0, 0], ["drawImage", what, 0, 0], ["setTransform", expect.anything()], ["restore"]];

describe("a clip that is not tilted", () => {
  it("is drawn exactly as before: no layer for it, nothing for the graphics card", () => {
    const plain = draw([pictured({})]);
    for (const extra of [{ tilt: null }, { tilt: { x: 0, y: 0 } }, { tilt: { x: 0, y: 0, perspective: 0.3 } }, { tilt: { x: 30, y: 0 }, keyframes: { tiltX: [{ at: 0, value: 0 }] } }, { keyframes: { tiltY: [{ at: 0, value: 0 }, { at: 20, value: 0 }] } }]) {
      const got = draw([pictured(extra)]);
      expect(got.all, JSON.stringify(extra)).toEqual(plain.all);
      expect(got.asked).toEqual([]);
      expect(got.passes).toEqual([]);
    }
    // Text and a shape too.
    const words = draw([text("x", 0, 30)]);
    expect(draw([text("x", 0, 30, { tilt: { x: 0, y: 0 } })]).all).toEqual(words.all);
  });

  it("is turned only on the frames where a keyed turn has left 0", () => {
    const keyed = pictured({ keyframes: { tiltY: [{ at: 0, value: 0 }, { at: 10, value: 0 }, { at: 20, value: 40 }] } });
    expect(draw([keyed], { frame: 5 }).passes).toEqual([]);
    expect(draw([keyed], { frame: 15 }).passes).toHaveLength(1);
  });
});

describe("a tilted picture", () => {
  it("is painted flat on a layer of its own, seen tilted by the graphics card, and that picture drawn onto the frame once", () => {
    const { onFrame, passes, asked, layers } = draw([pictured({ tilt: { x: 30, y: -20 } })]);
    expect(asked).toEqual(["tilt"]);
    const flat = layers.get("tilt")!;
    expect(flat.calls).toEqual([
      ["save"],
      ["setTransform", 1, 0, 0, 1, 0, 0],
      ["clearRect", 0, 0, 1080, 1920],
      ["setTransform", expect.anything()],
      ["translate", 540, 960],
      ["rotate", 0],
      ["scale", 1, 1],
      WHOLE,
      ["restore"],
    ]);
    expect(passes).toHaveLength(1);
    expect((passes[0].source as { of: Layer }).of).toBe(flat);
    expect(passes[0]).toMatchObject({ width: 1080, height: 1920 });
    // Turned about its own middle on the canvas, seen from 1.2 frame heights away.
    expect(passes[0].pass).toEqual({ style: STYLE_OFF, grade: null, project: FRAME, scale: 1, time: 10 / 30, warp: tiltWarp({ x: 540, y: 960 }, { x: 30, y: -20 }, EYE, FRAME) });
    expect(onFrame).toEqual(ON_FRAME(SEEN));
  });

  it("keeps its opacity and blend, which the frame carries as the tilted picture lands", () => {
    const transform = { ...DEFAULT_TRANSFORM, opacity: 0.5 };
    const { onFrame } = draw([pictured({ tilt: { x: 10, y: 10 }, blend: "screen", transform })]);
    expect(onFrame).toEqual(ON_FRAME(SEEN, [["set globalAlpha", 0.5], ["set globalCompositeOperation", "screen"]]));
  });

  it("turns about where it is placed, with its own eye, and keyed turns take the place of its own", () => {
    const transform = { ...DEFAULT_TRANSFORM, x: 0.25, y: 0.75, scale: 0.5, rotation: 20 };
    const keyframes = { tiltX: [{ at: 0, value: 0 }, { at: 20, value: 60 }] };
    const { passes } = draw([pictured({ transform, tilt: { x: 5, y: 15, perspective: 0.5 }, keyframes })]);
    expect(passes[0].pass.warp).toEqual(tiltWarp({ x: 270, y: 1440 }, { x: 30, y: 15 }, 0.5 * 1920, FRAME));
  });

  it("is the same share of the frame on a half-size canvas", () => {
    const at = (k: number) => {
      const d = docWithCaptions("short_9x16");
      d.tracks[0].clips = [pictured({ tilt: { x: 40, y: 25 }, transform: { ...DEFAULT_TRANSFORM, x: 0.3 } })];
      const { frame, makeLayer } = placedFrame(1080, 1920, k);
      const passes: FinishPass[] = [];
      drawFrame(frame.ctx, d, 10, { resolveSource: () => PICTURE, makeLayer, finish: (_s, _w, _h, pass) => (passes.push(pass), SEEN) });
      return passes[0].warp!;
    };
    const canvas = { width: 540, height: 960 };
    // Turned in the frame's axes, as the half-size canvas has them, with the eye 1.2 frame heights away: which is the
    // same as an eye 1.2 canvas heights away on that canvas.
    expect(at(0.5)).toEqual(tiltWarp({ x: 0.3 * 540, y: 480 }, { x: 40, y: 25 }, 1.2 * 1920, canvas, { a: 0.5, b: 0, c: 0, d: 0.5 }));
    tiltWarp({ x: 0.3 * 540, y: 480 }, { x: 40, y: 25 }, 1.2 * 960, canvas).forEach((n, i) => expect(at(0.5)[i]).toBeCloseTo(n, 12));
    // A warp is shares of the flat picture, so a point and its half-size twin land on the same share.
    const [full, half] = [at(1), at(0.5)];
    const share = (w: readonly number[], x: number, y: number) => {
      const z = w[6] * x + w[7] * y + w[8];
      return [(w[0] * x + w[1] * y + w[2]) / z, (w[3] * x + w[4] * y + w[5]) / z];
    };
    const [a, b] = [share(full, 400, 700), share(half, 200, 350)];
    expect(a[0]).toBeCloseTo(b[0], 9);
    expect(a[1]).toBeCloseTo(b[1], 9);
  });

  it("is graded and stylised flat first, on the card, and then turned", () => {
    const { passes, asked, layers } = draw([pictured({ tilt: { x: 20, y: 0 }, adjust: { grain: 0.4 } })]);
    expect(asked).toEqual(["tilt", "finish"]);
    expect(passes.map((p) => !!p.pass.warp)).toEqual([false, true]);
    expect(passes[0].pass.style.grain).toBe(0.4);
    // The finished flat picture lands on the tilt's layer, which is what is turned.
    expect(layers.get("tilt")!.calls).toContainEqual(["drawImage", { tag: "finished" }, 0, 0]);
    expect((passes[1].source as { of: Layer }).of).toBe(layers.get("tilt"));
  });

  it("with no layer is drawn flat, as it was; with no graphics card, or one that cannot, the flat picture is drawn from its layer", () => {
    const plain = draw([pictured({})]);
    expect(draw([pictured({ tilt: { x: 30, y: 0 } })], { layers: [] }).all).toEqual(plain.all);
    for (const finish of ["none", "fails"] as const) {
      const { onFrame, layers } = draw([pictured({ tilt: { x: 30, y: 0 } })], { finish });
      expect(onFrame).toEqual(ON_FRAME(canvasOf(layers.get("tilt")!)));
    }
  });
});

describe("text, a shape and a nest", () => {
  it("text is painted flat on the layer, letters and all, and turned as one picture", () => {
    const { passes, asked, layers, onFrame } = draw([text("x", 0, 30, { tilt: { x: 65, y: 0 }, style: { fontFamily: "Geist", fontSize: 64, fontWeight: 700, color: "#ffffff", align: "center", outlineColor: "#000000", outlineWidth: 4 }, transform: { ...DEFAULT_TRANSFORM, opacity: 0.5 } })]);
    expect(asked).toEqual(["tilt"]);
    const names = layers.get("tilt")!.calls.map(([name]) => name);
    expect(names).toContain("strokeText");
    expect(names).toContain("fillText");
    // At half opacity the outline and the letters fade as one picture: nothing on the frame but the tilted picture.
    expect(onFrame).toEqual(ON_FRAME(SEEN, [["set globalAlpha", 0.5]]));
    expect(passes[0].pass.warp).toEqual(tiltWarp({ x: 540, y: 960 }, { x: 65, y: 0 }, EYE, FRAME));
  });

  it("a shape the same way", () => {
    const shape = { id: "s", type: "shape", shape: "rect", width: 200, height: 100, stroke: "#ffffff", strokeWidth: 4, dash: "solid", start: 0, duration: 30, transform: { ...DEFAULT_TRANSFORM }, tilt: { x: 0, y: -45 } } as Clip;
    const { passes, layers } = draw([shape]);
    expect(layers.get("tilt")!.calls.map(([name]) => name)).toContain("stroke");
    expect(passes[0].pass.warp).toEqual(tiltWarp({ x: 540, y: 960 }, { x: 0, y: -45 }, EYE, FRAME));
  });

  it("a nest's clips are drawn first, each with its own tilt, and the nest's picture is then turned whole", () => {
    const inner = video("inner", 0, 30, { tilt: { x: 0, y: 30 } });
    const nest: NestClip = {
      id: "n", type: "nest", start: 0, duration: 30, in: 0, volume: 1, transform: { ...DEFAULT_TRANSFORM }, tilt: { x: 50, y: 0 },
      tracks: [{ id: "nv", kind: "video", name: "Video 1", muted: false, hidden: false, locked: false, clips: [inner as never] }],
    };
    const { passes, asked, layers } = draw([nest]);
    // The tilt's layer is asked for, then the nest's clips are drawn on theirs; its own clip is turned there, on the
    // tilt's layer, which the nest has not yet painted on.
    expect(asked).toEqual(["tilt", "nest", "tilt"]);
    expect(passes.map((p) => p.pass.warp)).toEqual([tiltWarp({ x: 540, y: 960 }, { x: 0, y: 30 }, EYE, FRAME), tiltWarp({ x: 540, y: 960 }, { x: 50, y: 0 }, EYE, FRAME)]);
    // The inner clip's turned picture lands on the nest's picture, and the nest's picture is what is painted flat.
    expect(layers.get("nest")!.calls).toContainEqual(["drawImage", SEEN, 0, 0]);
    expect(layers.get("tilt")!.calls).toContainEqual(["drawImage", canvasOf(layers.get("nest")!), -540, -960, 1080, 1920]);
  });
});

describe("with the text lane's own layer", () => {
  const STYLE = { fontFamily: "Geist", fontSize: 64, fontWeight: 700, color: "#ffffff", align: "center" };
  const faded = { ...DEFAULT_TRANSFORM, opacity: 0.5 };
  const looks = [
    { style: { ...STYLE, glowColor: "#ff00ff", glowSize: 20 } },
    { style: { ...STYLE, outlineColor: "#000000", outlineWidth: 4 }, transform: faded },
    { style: { ...STYLE, shadowColor: "#000000", shadowBlur: 8 }, blend: "screen" },
  ];

  it("a tilted text that glows, or fades or blends with an outline or a shadow, is joined once, from the tilt's layer alone", () => {
    for (const look of looks) {
      const { asked, layers, onFrame } = draw([text("x", 0, 30, { tilt: { x: 40, y: 0 }, ...look })], { layers: ["tilt", "text"] });
      expect(asked, JSON.stringify(look)).toEqual(["tilt"]);
      expect(layers.get("tilt")!.calls.map(([name]) => name)).toContain("fillText");
      expect(onFrame.filter(([name]) => name === "drawImage"), JSON.stringify(look)).toEqual([["drawImage", SEEN, 0, 0]]);
    }
  });

  it("where the tilt's layer cannot be made, a tilted text that needs a layer is drawn flat on its own text layer and joined once", () => {
    for (const look of looks) {
      const { asked, layers, onFrame } = draw([text("x", 0, 30, { tilt: { x: 40, y: 0 }, ...look })], { layers: ["text"] });
      expect(asked, JSON.stringify(look)).toEqual(["tilt", "text"]);
      expect(layers.get("text")!.calls.map(([name]) => name), JSON.stringify(look)).toContain("fillText");
      // Nothing of the text on the frame but its layer, once: the outline and the letters fade or blend as one.
      expect(onFrame.filter(([name]) => name === "fillText" || name === "strokeText"), JSON.stringify(look)).toEqual([]);
      expect(onFrame.filter(([name]) => name === "drawImage"), JSON.stringify(look)).toEqual([["drawImage", canvasOf(layers.get("text")!), 0, 0]]);
      // Flat, as any clip is with no tilt's layer: drawn as the same text with no tilt would be.
      const flat = draw([text("x", 0, 30, look)], { layers: ["text"] });
      expect(layers.get("text")!.calls, JSON.stringify(look)).toEqual(flat.layers.get("text")!.calls);
    }
  });

  it("with no layer at all, a tilted text is drawn flat straight onto the frame, as a flat one is", () => {
    for (const look of looks) {
      const tilted = draw([text("x", 0, 30, { tilt: { x: 40, y: 0 }, ...look })], { layers: [] });
      const flat = draw([text("x", 0, 30, look)], { layers: [] });
      expect(tilted.onFrame, JSON.stringify(look)).toEqual(flat.onFrame);
      expect(tilted.asked, JSON.stringify(look)).toEqual(["tilt", "text"]);
    }
  });

  it("while its keyed turn is at 0 it takes its own text layer, as a flat text does", () => {
    const keyframes = { tiltX: [{ at: 0, value: 0 }, { at: 10, value: 0 }, { at: 20, value: 40 }] };
    for (const look of looks) {
      expect(draw([text("x", 0, 30, { keyframes, ...look })], { layers: ["tilt", "text"], frame: 5 }).asked, JSON.stringify(look)).toEqual(["text"]);
      expect(draw([text("x", 0, 30, { keyframes, ...look })], { layers: ["tilt", "text"], frame: 15 }).asked, JSON.stringify(look)).toEqual(["tilt"]);
    }
  });
});

describe("with the motion lane's steps", () => {
  const moving = { x: [{ at: 0, value: 0.2 }, { at: 20, value: 0.8 }] };

  it("motion blur paints each copy afresh, each turned about where it is then, at most eight", () => {
    for (const clip of [pictured({ tilt: { x: 30, y: 0 }, motionBlur: 1, keyframes: moving }), text("x", 0, 30, { tilt: { x: 30, y: 0 }, motionBlur: 1, keyframes: moving })]) {
      const { passes } = draw([clip]);
      const warps = passes.filter((p) => p.pass.warp);
      expect(warps.length, clip.type).toBeGreaterThanOrEqual(2);
      expect(warps.length, clip.type).toBeLessThanOrEqual(8);
      // Each copy is turned about its own place, so no two are the same.
      expect(new Set(warps.map((p) => JSON.stringify(p.pass.warp))).size).toBe(warps.length);
    }
    // Not moving, it is turned once.
    expect(draw([pictured({ tilt: { x: 30, y: 0 }, motionBlur: 1 })]).passes).toHaveLength(1);
  });

  it("a wipe cuts the tilted picture", () => {
    const { asked, layers } = draw([pictured({ tilt: { x: 30, y: 0 }, transitionIn: { kind: "wipe", frames: 20, direction: "right" } })]);
    expect(asked).toEqual(["wipe", "tilt"]);
    const wiped = layers.get("wipe")!.calls;
    const landed = wiped.findIndex((call) => call[0] === "drawImage" && call[1] === SEEN);
    expect(landed).toBeGreaterThan(0);
    // The cut comes after the tilted picture is on the layer.
    expect(wiped.findIndex((call, i) => i > landed && call[0] === "set globalCompositeOperation" && call[1] === "destination-in")).toBeGreaterThan(landed);
  });

  it("a transition's blur blurs the tilted picture", () => {
    const { asked, layers } = draw([pictured({ tilt: { x: 30, y: 0 }, transitionIn: { kind: "blur", frames: 20 } })]);
    expect(asked).toEqual(["blur", "tilt"]);
    expect(layers.get("blur")!.calls).toContainEqual(["drawImage", SEEN, 0, 0]);
  });
});

describe("whether a project needs the graphics card", () => {
  const docWith = (clip: Clip): TimelineDoc => {
    const d = docWithCaptions("short_9x16");
    d.tracks[clip.type === "text" ? 1 : 0].clips = [clip];
    return d;
  };

  it("it does for a clip turned in depth at any moment, text or picture, in a nest or not", () => {
    expect(needsFinisher(docWith(pictured({ tilt: { x: 10, y: 0 } })))).toBe(true);
    expect(needsFinisher(docWith(text("x", 0, 30, { keyframes: { tiltY: [{ at: 0, value: 0 }, { at: 10, value: 5 }] } })))).toBe(true);
    const nest: NestClip = {
      id: "n", type: "nest", start: 0, duration: 30, in: 0, volume: 1, transform: { ...DEFAULT_TRANSFORM },
      tracks: [{ id: "nt", kind: "text", name: "Text 1", muted: false, hidden: false, locked: false, clips: [text("x", 0, 30, { tilt: { x: 0, y: 20 } }) as never] }],
    };
    expect(needsFinisher(docWith(nest))).toBe(true);
  });

  it("it does not for one that is flat throughout, whatever its eye", () => {
    for (const extra of [{}, { tilt: null }, { tilt: { x: 0, y: 0, perspective: 0.4 } }, { keyframes: { tiltX: [{ at: 0, value: 0 }] } }]) expect(needsFinisher(docWith(pictured(extra)))).toBe(false);
    expect(needsFinisher(docWith(text("x", 0, 30)))).toBe(false);
  });
});
