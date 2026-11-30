import { describe, expect, it } from "vitest";
import { drawFrame, type Ctx2D, type LayerUse, type ResolvedSource } from "@/lib/render/compositor";
import { BLUR_TRANSITION, SPIN_SCALE, SPIN_TURN, WHIP_SHUTTER, clipLook, transitionScalePeak } from "@/lib/render/effects";
import { bezierAt, ease, effectiveTransform } from "@/lib/timeline/keyframes";
import { DEFAULT_TRANSFORM, type Clip, type NestClip, type TimelineDoc } from "@/lib/timeline";
import { text, video } from "../editor/fixtures";
import { docWithCaptions } from "../helpers/docs";
import { fakeCtx, type Call } from "./fake-ctx";
import { landing, placedFrame } from "./placed-ctx";

const doc = { width: 1000, height: 500, fps: 30 };
const tf = { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, fit: "cover" as const };

// A 60-frame video from frame 100.
function media(over: Record<string, unknown> = {}): Clip {
  return { id: "c", type: "video", start: 100, duration: 60, transform: tf, assetId: "a", in: 0, speed: 1, volume: 1, ...over } as Clip;
}
// The look at share p of a 10-frame way in (frames 100 to 109) or way out (150 to 159).
const inAt = (transitionIn: Record<string, unknown>, frame: number) => clipLook(media({ transitionIn: { frames: 10, ...transitionIn } }), frame, doc);
const outAt = (transitionOut: Record<string, unknown>, frame: number) => clipLook(media({ transitionOut: { frames: 10, ...transitionOut } }), frame, doc);

describe("a transition's ease and curve", () => {
  it("with neither, every kind travels as it always has", () => {
    // A fade and a zoom run evenly, a slide slows into rest and speeds up out of it, a whip eases in and out.
    expect(inAt({ kind: "fade" }, 103).alpha).toBe(0.4);
    expect(outAt({ kind: "fade" }, 153).alpha).toBe(0.6);
    expect(inAt({ kind: "zoom" }, 103).transform.scale).toBe(1.25 - 0.25 * 0.4);
    expect(inAt({ kind: "slide" }, 103).transform.x).toBe(0.5 + (1 - ease("ease_out", 0.4)));
    expect(outAt({ kind: "slide" }, 153).transform.x).toBe(0.5 - ease("ease_in", 0.4));
    expect(inAt({ kind: "whip" }, 103).transform.x).toBe(0.5 + (1 - ease("ease_in_out", 0.4)));
    expect(inAt({ kind: "dip" }, 103).dip).toEqual({ color: "#000000", alpha: 0.6 });
  });

  it("an ease takes the place of the kind's own way, in and out", () => {
    expect(inAt({ kind: "fade", ease: "ease_in" }, 103).alpha).toBe(ease("ease_in", 0.4));
    expect(outAt({ kind: "fade", ease: "ease_in" }, 153).alpha).toBe(1 - ease("ease_in", 0.4));
    expect(inAt({ kind: "slide", ease: "linear" }, 103).transform.x).toBe(0.5 + (1 - 0.4));
    expect(inAt({ kind: "zoom", ease: "ease_out" }, 103).transform.scale).toBe(1.25 - 0.25 * ease("ease_out", 0.4));
    expect(inAt({ kind: "dip", ease: "ease_out" }, 103).dip!.alpha).toBe(1 - ease("ease_out", 0.4));
    expect(inAt({ kind: "crossfade", ease: "ease_in_out" }, 103).alpha).toBe(ease("ease_in_out", 0.4));
    // A hold waits at the far end and jumps to rest on the last frame.
    expect(inAt({ kind: "slide", ease: "hold" }, 108).transform.x).toBe(1.5);
    expect(inAt({ kind: "slide", ease: "hold" }, 109).transform.x).toBe(0.5);
  });

  it("a curve shapes the travel by hand and wins over an ease", () => {
    const curve = [0.6, 0, 0.9, 0.4];
    expect(inAt({ kind: "fade", curve }, 103).alpha).toBe(bezierAt(curve as never, 0.4));
    expect(inAt({ kind: "fade", curve, ease: "ease_out" }, 103).alpha).toBe(bezierAt(curve as never, 0.4));
    expect(inAt({ kind: "slide", curve, ease: "hold" }, 103).transform.x).toBe(0.5 + (1 - bezierAt(curve as never, 0.4)));
  });

  it("a curve that overshoots carries a move past its end and back, and an opacity never past its own", () => {
    const over = [0.3, 2.4, 0.6, 1]; // well past the end, then back
    const xs = Array.from({ length: 10 }, (_, i) => inAt({ kind: "slide", curve: over }, 100 + i).transform.x);
    expect(Math.min(...xs)).toBeLessThan(0.5); // past rest
    expect(xs[9]).toBe(0.5);
    for (let i = 0; i < 10; i++) {
      const alpha = inAt({ kind: "fade", curve: over }, 100 + i).alpha;
      expect(alpha).toBeGreaterThanOrEqual(0);
      expect(alpha).toBeLessThanOrEqual(1);
    }
    expect(inAt({ kind: "dip", curve: over }, 104).dip!.alpha).toBe(0);
  });

  it("a whip shaped by hand smears by the speed it is really going, and a hold does not smear", () => {
    // Evenly: one frame width in 10 frames, 3 a second, a thirtieth of a second of it, all the way through.
    for (const frame of [100, 104, 108]) expect(inAt({ kind: "whip", ease: "linear" }, frame).smear!.dx).toBeCloseTo(-3 * WHIP_SHUTTER * 1000, 6);
    // ease_in starts from a standstill and is fastest at its end: three times the even speed.
    expect(Math.abs(inAt({ kind: "whip", ease: "ease_in" }, 100).smear?.dx ?? 0)).toBeLessThan(5);
    expect(inAt({ kind: "whip", ease: "ease_in" }, 108).smear!.dx).toBeCloseTo(-3 * 0.9 ** 2 * 3 * WHIP_SHUTTER * 1000, 0);
    expect(inAt({ kind: "whip", ease: "hold" }, 104).smear).toBeNull();
    // With neither, the smear is the one it has always had.
    expect(inAt({ kind: "whip" }, 104).smear).toEqual({ dx: expect.closeTo(-300, 6), dy: 0 });
  });
});

describe("a custom transition", () => {
  const from = { x: 0.25, y: -0.5, scale: 1.4, rotation: -90, opacity: 0.2, blur: 40 };

  it("comes in from its far end to rest, slowing as it arrives", () => {
    const away = (frame: number) => 1 - ease("ease_out", (frame - 99) / 10);
    for (const frame of [100, 103, 108]) {
      const look = inAt({ kind: "custom", from }, frame);
      const far = away(frame);
      expect(look.transform.x).toBeCloseTo(0.5 + 0.25 * far, 12);
      expect(look.transform.y).toBeCloseTo(0.5 - 0.5 * far, 12);
      expect(look.transform.scale).toBeCloseTo(1 + 0.4 * far, 12);
      expect(look.transform.rotation).toBeCloseTo(-90 * far, 12);
      expect(look.alpha).toBeCloseTo(1 - 0.8 * far, 12);
      expect(look.blur).toBeCloseTo(40 * far, 12);
    }
    // The last frame in is at rest: nothing of the transition is left, a blur least of all.
    const rest = inAt({ kind: "custom", from }, 109);
    expect(rest).toEqual({ transform: tf, alpha: 1, smear: null, dip: null, reveal: null, litWord: null, litColor: null });
    expect(rest).not.toHaveProperty("blur");
  });

  it("goes out from rest to the same far end, speeding up as it leaves", () => {
    const look = outAt({ kind: "custom", from }, 153);
    const far = ease("ease_in", 0.4);
    expect(look.transform.x).toBeCloseTo(0.5 + 0.25 * far, 12);
    expect(look.transform.rotation).toBeCloseTo(-90 * far, 12);
    expect(look.alpha).toBeCloseTo(1 - 0.8 * far, 12);
    const last = outAt({ kind: "custom", from }, 159);
    expect(last.transform).toMatchObject({ x: 0.75, y: 0, scale: 1.4, rotation: -90 });
    expect(last.alpha).toBeCloseTo(0.2, 12);
    expect(last.blur).toBe(40);
  });

  it("takes an ease or a curve like any other, and a part left out does not change", () => {
    const look = inAt({ kind: "custom", from: { x: -1 }, ease: "linear" }, 103);
    expect(look.transform).toEqual({ ...tf, x: 0.5 - 0.6 });
    expect(look.alpha).toBe(1);
    expect(look).not.toHaveProperty("blur");
    expect(inAt({ kind: "custom", from: { x: -1 }, curve: [0.6, 0, 0.9, 0.4] }, 103).transform.x).toBeCloseTo(0.5 - (1 - bezierAt([0.6, 0, 0.9, 0.4], 0.4)), 12);
  });

  it("is added to the clip's own place, size and turn, keyframes and all", () => {
    const c = media({
      transform: { ...tf, rotation: 10, scale: 0.5 },
      keyframes: { x: [{ at: 0, value: 0.2 }] },
      transitionIn: { kind: "custom", frames: 10, from: { x: 0.1, scale: 2, rotation: 30 }, ease: "linear" },
    });
    const look = clipLook(c, 104, doc); // half way
    expect(look.transform.x).toBeCloseTo(0.2 + 0.05, 12);
    expect(look.transform.scale).toBeCloseTo(0.5 * 1.5, 12);
    expect(look.transform.rotation).toBeCloseTo(10 + 15, 12);
  });

  it("a scale of 0 is drawn as next to nothing, never as nothing at all, so the clip can still be placed", () => {
    const look = inAt({ kind: "custom", from: { scale: 0 }, ease: "hold" }, 100);
    expect(look.transform.scale).toBeGreaterThan(0);
    expect(look.transform.scale).toBeLessThan(0.01);
  });

  it("a shape takes one as a video does, and text never does", () => {
    const transitionIn = { kind: "custom", frames: 10, from };
    expect(clipLook(media({ type: "shape", transitionIn }), 103, doc)).toEqual(clipLook(media({ transitionIn }), 103, doc));
    const t = { id: "t", type: "text", start: 100, duration: 60, transform: tf, text: "Hello", style: { fontFamily: "Inter", fontSize: 48, fontWeight: 700, color: "#fff", align: "center" }, transitionIn } as unknown as Clip;
    expect(clipLook(t, 103, doc)).toEqual({ transform: tf, alpha: 1, smear: null, dip: null, reveal: null, litWord: null, litColor: null });
  });
});

describe("spin, blur and flash", () => {
  it("a spin arrives from half a turn back, half its size and see-through, turning clockwise", () => {
    const far = (frame: number) => 1 - ease("ease_out", (frame - 99) / 10);
    const look = inAt({ kind: "spin" }, 102);
    expect(look.transform.rotation).toBeCloseTo(-SPIN_TURN * far(102), 12);
    expect(look.transform.scale).toBeCloseTo(1 - (1 - SPIN_SCALE) * far(102), 12);
    expect(look.alpha).toBeCloseTo(1 - far(102), 12);
    const turns = Array.from({ length: 10 }, (_, i) => inAt({ kind: "spin" }, 100 + i).transform.rotation);
    for (let i = 1; i < 10; i++) expect(turns[i]).toBeGreaterThan(turns[i - 1]); // clockwise all the way
    // -0 is rest too: the clip's own turn with nothing added.
    expect(turns[9]).toBeCloseTo(0, 12);
    expect(inAt({ kind: "spin" }, 109).alpha).toBe(1);
  });

  it("a spin out carries on the same way round, and direction left turns it the other way", () => {
    const last = outAt({ kind: "spin" }, 159);
    expect(last.transform.rotation).toBe(SPIN_TURN);
    expect(last.transform.scale).toBe(SPIN_SCALE);
    expect(last.alpha).toBe(0);
    expect(outAt({ kind: "spin", direction: "left" }, 159).transform.rotation).toBe(-SPIN_TURN);
    expect(inAt({ kind: "spin", direction: "left" }, 102).transform.rotation).toBeGreaterThan(0);
    // Only left turns it back: the other directions are a slide's.
    for (const direction of ["right", "up", "down"]) expect(outAt({ kind: "spin", direction }, 159).transform.rotation).toBe(SPIN_TURN);
  });

  it("a blur fades the clip in as it comes into focus, by a share of the frame's shorter side", () => {
    const most = BLUR_TRANSITION * 500;
    const look = inAt({ kind: "blur" }, 103);
    expect(look.alpha).toBe(0.4);
    expect(look.blur).toBeCloseTo(most * 0.6, 12);
    expect(look.transform).toEqual(tf); // nothing moves
    expect(inAt({ kind: "blur" }, 109)).not.toHaveProperty("blur");
    const out = outAt({ kind: "blur" }, 159);
    expect(out.alpha).toBe(0);
    expect(out.blur).toBe(most);
    // The same share of a larger project is more pixels.
    expect(clipLook(media({ transitionOut: { kind: "blur", frames: 10 } }), 159, { width: 3840, height: 2160, fps: 30 }).blur).toBe(BLUR_TRANSITION * 2160);
  });

  it("a flash is a dip whose colour is added to the picture, white unless a colour is given", () => {
    expect(inAt({ kind: "flash" }, 100).dip).toEqual({ color: "#ffffff", alpha: 0.9, add: true });
    expect(inAt({ kind: "flash" }, 109).dip).toEqual({ color: "#ffffff", alpha: 0, add: true });
    expect(outAt({ kind: "flash", color: "#ffd9a0" }, 159).dip).toEqual({ color: "#ffd9a0", alpha: 1, add: true });
    // A dip covers, as it always has.
    expect(outAt({ kind: "dip" }, 159).dip).toEqual({ color: "#000000", alpha: 1 });
    expect(outAt({ kind: "dip" }, 159).dip).not.toHaveProperty("add");
    expect(inAt({ kind: "flash" }, 103).alpha).toBe(1);
  });

  it("two effects at once add their blurs and turns", () => {
    // A 10-frame clip shares itself between its way in and its way out: 5 frames each.
    const c = media({ duration: 10, transitionIn: { kind: "blur", frames: 10 }, transitionOut: { kind: "custom", frames: 10, from: { blur: 30, rotation: 20 }, ease: "linear" } });
    expect(clipLook(c, 102, doc).blur).toBeCloseTo(BLUR_TRANSITION * 500 * 0.4, 12);
    expect(clipLook(c, 107, doc).blur).toBeCloseTo(30 * 0.6, 12);
    expect(clipLook(c, 107, doc).transform.rotation).toBeCloseTo(20 * 0.6, 12);
  });
});

describe("a look read between frames", () => {
  it("reads keyframes and the way in or out at the moment given, wherever between two frames it falls", () => {
    const c = media({ keyframes: { x: [{ at: 0, value: 0 }, { at: 10, value: 1 }] }, transitionOut: { kind: "fade", frames: 10 } });
    expect(clipLook(c, 104, doc, 104.5).transform.x).toBeCloseTo(0.45, 12);
    expect(clipLook(c, 104, doc, 103.75).transform.x).toBeCloseTo(0.375, 12);
    expect(clipLook(c, 104, doc)).toEqual(clipLook(c, 104, doc, 104));
    // An effect's first frame is a frame's share of the way in, so half a frame before it is half that.
    const slide = media({ transitionIn: { kind: "slide", frames: 10, ease: "linear" }, transitionOut: { kind: "slide", frames: 10, ease: "linear" } });
    expect(clipLook(slide, 100, doc, 99.5).transform.x).toBeCloseTo(0.5 + 0.95, 12);
    expect(clipLook(slide, 100, doc, 100.5).transform.x).toBeCloseTo(0.5 + 0.85, 12);
    expect(clipLook(slide, 109, doc, 109.5).transform.x).toBe(0.5); // at rest, and it stays there
    expect(clipLook(slide, 149, doc, 149.5).transform.x).toBeCloseTo(0.5 - 0.05, 12);
    expect(clipLook(slide, 150, doc, 150).transform.x).toBeCloseTo(0.5 - 0.1, 12);
    expect(clipLook(slide, 149, doc, 149).transform.x).toBe(0.5);
  });

  it("a shake, a pulse and the lit word go by the frame, so the moment does not move them", () => {
    const style = { fontFamily: "Inter", fontSize: 48, fontWeight: 700, color: "#fff", align: "center" };
    const shaken = { id: "t", type: "text", start: 0, duration: 60, transform: tf, text: "go team go", style, emphasis: { preset: "shake" } } as unknown as Clip;
    expect(clipLook(shaken, 7, doc, 7.4).transform).toEqual(clipLook(shaken, 7, doc).transform);
    const moving = { ...shaken, keyframes: { x: [{ at: 0, value: 0 }, { at: 10, value: 1 }] } } as Clip;
    const at = clipLook(moving, 7, doc);
    const later = clipLook(moving, 7, doc, 7.5);
    // The keyframed move goes on by half a frame; the wobble on top of it is the frame's.
    expect(later.transform.x - at.transform.x).toBeCloseTo(0.05, 12);
    expect(later.transform.y).toBe(at.transform.y);
    expect(later.transform.rotation).toBe(at.transform.rotation);
    const lit = { ...shaken, emphasis: { preset: "highlight_word" } } as Clip;
    expect(clipLook(lit, 20, doc, 39.9).litWord).toBe(clipLook(lit, 20, doc).litWord);
  });
});

describe("the most a clip's transitions scale it up", () => {
  const peak = (transitionIn: unknown, transitionOut: unknown = null) => transitionScalePeak({ transitionIn, transitionOut } as never);
  it("is 1 for a clip with none, or with ones that only move, fade or shrink it", () => {
    expect(peak(null)).toBe(1);
    expect(peak({ kind: "fade", frames: 10 }, { kind: "slide", frames: 10 })).toBe(1);
    expect(peak({ kind: "spin", frames: 10 }, { kind: "blur", frames: 10 })).toBe(1);
    expect(peak({ kind: "custom", frames: 10, from: { scale: 0.3, x: 1 } })).toBe(1);
  });
  it("is a zoom's quarter more, a custom one's far end, and more than either when a curve overshoots", () => {
    expect(peak({ kind: "zoom", frames: 10 })).toBe(1.25);
    expect(peak(null, { kind: "zoom", frames: 10 })).toBe(1.25);
    expect(peak({ kind: "custom", frames: 10, from: { scale: 3 } })).toBe(3);
    expect(peak({ kind: "fade", frames: 10 }, { kind: "custom", frames: 10, from: { scale: 2 } })).toBe(2);
    expect(peak({ kind: "zoom", frames: 10 }, { kind: "custom", frames: 10, from: { scale: 1.1 } })).toBe(1.25);
    // A pop: from nothing, past its own size, and back.
    const pop = peak({ kind: "custom", frames: 10, from: { scale: 0 }, curve: [0.3, 2.4, 0.6, 1] });
    expect(pop).toBeGreaterThan(1.2);
    expect(pop).toBeLessThan(1.6);
  });
});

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

describe("a transition's blur on the frame", () => {
  const blurIn = (extra: Record<string, unknown> = {}) => video("c", 0, 30, { transitionIn: { kind: "blur", frames: 10 }, ...extra });
  const most = BLUR_TRANSITION * 1080;

  it("paints the clip once, plain, on a layer of its own, and joins the frame once through the blur with the clip's opacity and blend", () => {
    const { onFrame, layers, asked, canvasOf } = drawn(project([blurIn({ transform: { ...DEFAULT_TRANSFORM, opacity: 0.5 }, blend: "screen" })]), 3);
    expect(asked).toEqual(["blur"]);
    const layer = layers.get("blur")!.calls;
    expect(layer.slice(0, 4)).toEqual([["save"], ["setTransform", 1, 0, 0, 1, 0, 0], ["clearRect", 0, 0, 1080, 1920], ["setTransform", expect.anything()]]);
    expect(only(layer, "drawImage").filter((call) => call[1] === PICTURE.image)).toEqual([["drawImage", PICTURE.image, -540, -960, 1080, 1920]]);
    expect(layer.at(-1)).toEqual(["restore"]);
    // On its layer the clip is solid and sharp: none of its opacity, blend or blur is used twice.
    expect(only(layer, "set globalAlpha", "set globalCompositeOperation", "set filter")).toEqual([]);
    // Four of ten frames in: four tenths of the clip's opacity, six tenths of the blur.
    expect(onFrame.slice(-7)).toEqual([
      ["save"],
      ["setTransform", expect.any(Number), 0, 0, expect.any(Number), expect.any(Number), expect.any(Number)],
      ["set globalAlpha", 0.5 * 0.4],
      ["set globalCompositeOperation", "screen"],
      ["set filter", `blur(${Number((most * 0.6).toFixed(2))}px)`],
      ["drawImage", canvasOf("blur"), 0, 0],
      ["restore"],
    ]);
    expect(only(onFrame, "translate")).toEqual([]); // the frame gets the clip only as the blurred layer
  });

  it("gives the blur room past the frame's edge: the clip is drawn smaller with its border stretched across the room, and joined back at its size", () => {
    // 25.92 pixels of blur takes in three times that around each pixel: 78 whole pixels of room on every side.
    const { onFrame, layers, canvasOf } = drawn(project([blurIn()]), 3);
    const layer = layers.get("blur")!.calls;
    const room = Math.ceil(3 * Number((most * 0.6).toFixed(2)));
    expect(room).toBe(78);
    const [across, down] = [1080 - 2 * room, 1920 - 2 * room];
    // Smaller about the middle: the frame's own corners land `room` in from the layer's.
    expect(layer[4]).toEqual(["setTransform", across / 1080, 0, 0, down / 1920, room, room]);
    const own = canvasOf("blur");
    const restored = layer.findIndex(([name]) => name === "restore");
    expect(layer.slice(restored + 1)).toEqual([
      ["save"],
      ["setTransform", 1, 0, 0, 1, 0, 0],
      ["drawImage", own, room, room, 1, down, 0, room, room, down], // the left column across the room on the left
      ["drawImage", own, 1080 - room - 1, room, 1, down, 1080 - room, room, room, down],
      ["drawImage", own, 0, room, 1080, 1, 0, 0, 1080, room], // then the top row, corners and all
      ["drawImage", own, 0, 1920 - room - 1, 1080, 1, 0, 1920 - room, 1080, room],
      ["restore"],
    ]);
    // Drawn back so that what was `room` in from the layer's corner is the frame's corner again.
    const [, a, b, c, d, e, f] = only(onFrame, "setTransform").at(-1)!;
    expect([b, c]).toEqual([0, 0]);
    expect((a as number) * room + (e as number)).toBeCloseTo(0, 9);
    expect((d as number) * room + (f as number)).toBeCloseTo(0, 9);
    expect((a as number) * (1080 - room) + (e as number)).toBeCloseTo(1080, 9);
    expect((d as number) * (1920 - room) + (f as number)).toBeCloseTo(1920, 9);
    // A faint blur needs little room, a heavy one never more than a quarter of the canvas's shorter side.
    const roomOf = (blur: number, k = 1) => {
      const d2 = project([video("c", 0, 30, { transitionIn: { kind: "custom", frames: 10, from: { blur }, ease: "hold" } })]);
      return (drawn(d2, 0, { k }).layers.get("blur")!.calls[4] as number[])[5];
    };
    expect(roomOf(1)).toBe(3);
    expect(roomOf(0.2)).toBe(1);
    expect(roomOf(200)).toBe(270);
    expect(roomOf(40, 0.5)).toBe(60); // the same share of a half-size canvas
  });

  it("is the same share of the picture in a half-size preview as in the export", () => {
    const filterAt = (k: number) => only(drawn(project([blurIn()]), 3, { k }).onFrame, "set filter")[0][1];
    expect(filterAt(1)).toBe(`blur(${Number((most * 0.6).toFixed(2))}px)`);
    expect(filterAt(0.5)).toBe(`blur(${Number((most * 0.6 * 0.5).toFixed(2))}px)`);
  });

  it("costs nothing once the clip is in focus, and nothing for a clip with no blur", () => {
    expect(drawn(project([blurIn()]), 9).asked).toEqual([]); // the last frame in
    expect(drawn(project([blurIn()]), 20).asked).toEqual([]);
    expect(drawn(project([video("c", 0, 30, { transitionIn: { kind: "fade", frames: 10 } })]), 3).asked).toEqual([]);
    const plain = fakeCtx();
    const sharp = fakeCtx();
    drawFrame(plain.ctx, project([video("c", 0, 30)]), 20);
    drawFrame(sharp.ctx, project([blurIn()]), 20);
    expect(sharp.calls).toEqual(plain.calls);
  });

  it("with no layer to be had, the clip is drawn sharp where it is, at its faded opacity", () => {
    const { onFrame, asked } = drawn(project([blurIn()]), 3, { layers: false });
    expect(asked).toEqual(["blur"]);
    expect(only(onFrame, "set filter")).toEqual([]);
    expect(only(onFrame, "set globalAlpha").map(([, v]) => v)).toEqual([0.4]);
    expect(onFrame).toContainEqual(["drawImage", PICTURE.image, -540, -960, 1080, 1920]);
  });

  it("blurs a shape and text with an outline as one picture, as it does a video", () => {
    const d = docWithCaptions("short_9x16");
    d.tracks.push({ id: "sh", kind: "shape", name: "Shapes", muted: false, hidden: false, locked: false, clips: [] });
    d.tracks[2].clips = [];
    const box = { id: "s", type: "shape", shape: "rect", width: 200, height: 100, stroke: "#ffffff", strokeWidth: 4, dash: "solid", fill: "#ff0000", start: 0, duration: 30, transform: { ...DEFAULT_TRANSFORM }, transitionOut: { kind: "custom", frames: 10, from: { blur: 20 }, ease: "linear" } } as Clip;
    d.tracks.at(-1)!.clips = [box];
    const { onFrame, layers, asked } = drawn(d, 24); // half way out
    expect(asked).toEqual(["blur"]);
    expect(only(layers.get("blur")!.calls, "fill", "stroke").map(([name]) => name)).toEqual(["fill", "stroke"]);
    expect(only(onFrame, "set filter")).toEqual([["set filter", "blur(10px)"]]);
    expect(only(onFrame, "fill", "stroke")).toEqual([]);
  });

  it("a whip on its own is smeared as ever, with no blur and no third layer, and a blur on its own asks only for its layer", () => {
    // A 10-frame clip gives each effect 5 frames: at frame 2 the whip in is mid-move; the custom way out has not begun.
    const both = video("c", 0, 10, { transitionIn: { kind: "whip", frames: 10, direction: "right" }, transitionOut: { kind: "custom", frames: 10, from: { blur: 40 } } });
    expect(drawn(project([both]), 2).asked).toEqual(["motion", "motion-spread"]);
    expect(only(drawn(project([both]), 2).onFrame, "set filter")).toEqual([]);
    expect(drawn(project([both]), 7).asked).toEqual(["blur"]);
  });

  it("a clip blurring inside a nest that is blurring too keeps its own blur, drawn on the nest before the nest is blurred whole", () => {
    const inner = video("a", 0, 30, { transitionIn: { kind: "blur", frames: 10 } });
    const nest: NestClip = {
      id: "n1", type: "nest", start: 0, duration: 30, in: 0, volume: 1, transform: { ...DEFAULT_TRANSFORM },
      transitionIn: { kind: "blur", frames: 10 },
      tracks: [{ id: "v1", kind: "video", name: "Video 1", muted: false, hidden: false, locked: false, clips: [inner] as never }],
    };
    const { asked, layers, onFrame, canvasOf } = drawn(project([nest]), 3);
    // The nest's clips first, the inner one through the blur's layer and onto the nest's; then the nest through it.
    expect(asked).toEqual(["nest", "blur", "blur"]);
    expect(only(layers.get("nest")!.calls, "set filter")).toEqual([["set filter", `blur(${Number((most * 0.6).toFixed(2))}px)`]]);
    expect(only(layers.get("nest")!.calls, "drawImage")).toEqual([["drawImage", canvasOf("blur"), 0, 0]]);
    expect(only(onFrame, "set filter")).toEqual([["set filter", `blur(${Number((most * 0.6).toFixed(2))}px)`]]);
    // A nest that is not blurring lets its clip blur on its own, as before.
    const alone = drawn(project([{ ...nest, transitionIn: null }]), 3);
    expect(alone.asked).toEqual(["nest", "blur"]);
    expect(only(alone.layers.get("nest")!.calls, "set filter")).toHaveLength(1);
  });
});

describe("a nest under a transition's blur", () => {
  const nestOf = (transitionIn: Record<string, unknown> | null, inner: Record<string, unknown> = {}): NestClip => ({
    id: "n1", type: "nest", start: 0, duration: 30, in: 0, volume: 1, transform: { ...DEFAULT_TRANSFORM },
    transitionIn: transitionIn as never,
    tracks: [{ id: "v1", kind: "video", name: "Video 1", muted: false, hidden: false, locked: false, clips: [video("a", 0, 30, inner)] as never }],
  });
  // Where the corners of the picture inside land on the frame, drawn k times the project's size.
  const corners = (clip: Clip, frame: number, k = 1) => {
    const { frame: onFrame, layers, makeLayer } = placedFrame(1080, 1920, k);
    drawFrame(onFrame.ctx, project([clip]), frame, { resolveSource: () => PICTURE, finish: null, makeLayer });
    const at = (x: number, y: number) => landing(onFrame, layers.values(), PICTURE.image, PICTURE, x, y);
    return [at(0, 0), at(1080, 1920)];
  };
  const whole = (k = 1) => [{ x: expect.closeTo(0, 6), y: expect.closeTo(0, 6) }, { x: expect.closeTo(1080 * k, 6), y: expect.closeTo(1920 * k, 6) }];

  it("is drawn where it sits, at its own size, as a video under the same blur is", () => {
    // The plain video under the same blur, followed the same way, as the measure of right.
    expect(corners(video("a", 0, 30, { transitionIn: { kind: "blur", frames: 10 } }), 3)).toEqual(whole());
    expect(corners(nestOf({ kind: "blur", frames: 10 }), 3)).toEqual(whole());
    expect(corners(nestOf({ kind: "custom", frames: 10, from: { blur: 30 }, ease: "hold" }), 3)).toEqual(whole());
    // At half size too, and as the blur ends.
    expect(corners(nestOf({ kind: "blur", frames: 10 }), 3, 0.5)).toEqual(whole(0.5));
    expect(corners(nestOf({ kind: "blur", frames: 10 }), 9)).toEqual(whole());
    // And with a clip blurring inside it, which is drawn before the nest's own blur.
    expect(corners(nestOf({ kind: "blur", frames: 10 }, { transitionIn: { kind: "blur", frames: 10 } }), 3)).toEqual(whole());
  });
});

describe("a flash on the frame", () => {
  it("adds its colour over the whole frame after the clip, where a dip covers it", () => {
    const fills = (transitionOut: Record<string, unknown>) => {
      const { ctx, calls } = fakeCtx();
      drawFrame(ctx, project([video("c", 0, 30, { transitionOut: { frames: 10, ...transitionOut } })]), 25);
      const last = calls.map((call, i) => [call, i] as const).filter(([[name]]) => name === "fillRect").at(-1)!;
      expect(last[0]).toEqual(["fillRect", 0, 0, 1080, 1920]);
      const save = calls.slice(0, last[1]).map(([name]) => name).lastIndexOf("save");
      return calls.slice(save, last[1] + 2);
    };
    expect(fills({ kind: "flash" })).toEqual([
      ["save"],
      ["set globalAlpha", 0.6],
      ["set globalCompositeOperation", "lighter"],
      ["set fillStyle", "#ffffff"],
      ["fillRect", 0, 0, 1080, 1920],
      ["restore"],
    ]);
    expect(fills({ kind: "dip", color: "#ffffff" })).toEqual([["save"], ["set globalAlpha", 0.6], ["set fillStyle", "#ffffff"], ["fillRect", 0, 0, 1080, 1920], ["restore"]]);
  });

  it("at no strength draws nothing over the clip", () => {
    const { ctx, calls } = fakeCtx();
    drawFrame(ctx, project([video("c", 0, 30, { transitionIn: { kind: "flash", frames: 10 } })]), 9);
    expect(only(calls, "fillRect")).toHaveLength(2); // the black frame and the placeholder
    expect(only(calls, "set globalCompositeOperation")).toEqual([]);
  });
});

describe("a spin and a custom move on the frame", () => {
  it("turn, place and scale the clip where the look says, with nothing else added", () => {
    const c = video("c", 0, 30, { transitionIn: { kind: "custom", frames: 10, from: { x: 0.5, rotation: 90, scale: 2 }, ease: "linear" } });
    const { ctx, calls } = fakeCtx();
    drawFrame(ctx, project([c]), 4); // half way in
    expect(only(calls, "translate", "rotate", "scale")).toEqual([
      ["translate", (0.5 + 0.25) * 1080, 0.5 * 1920],
      ["rotate", (45 * Math.PI) / 180],
      ["scale", 1.5, 1.5],
    ]);
    const look = clipLook(c, 4, { width: 1080, height: 1920, fps: 30 });
    expect(look.transform).toEqual({ ...effectiveTransform(c, 4), x: 0.75, rotation: 45, scale: 1.5 });
  });

  it("text keeps its own animations: a transition set on it by hand is not read", () => {
    const t = text("t", 0, 30, { transitionIn: { kind: "spin", frames: 10 } } as never);
    const a = fakeCtx();
    const b = fakeCtx();
    drawFrame(a.ctx, project([], [t]), 3);
    drawFrame(b.ctx, project([], [text("t", 0, 30)]), 3);
    expect(a.calls).toEqual(b.calls);
  });
});
