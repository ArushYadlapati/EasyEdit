import { describe, expect, it } from "vitest";
import { drawFrame, type Ctx2D, type LayerUse } from "@/lib/render/compositor";
import { clipLook, shineAt } from "@/lib/render/effects";
import { shineLine } from "@/lib/render/text-layout";
import { DEFAULT_TRANSFORM, type Clip, type TextClip } from "@/lib/timeline";
import { text } from "../editor/fixtures";
import { docWithCaptions } from "../helpers/docs";
import { fakeCtx, type Call, type FakeGradient } from "./fake-ctx";

// "hi" at 64 px in the middle of a 1080 × 1920 frame, on frames 0 to 60: its letters' box is 64 wide and 76.8 tall.
const STYLE = { fontFamily: "Geist", fontSize: 64, fontWeight: 700, color: "#ffffff", align: "center" };
const shiny = (shine: Record<string, unknown> | null, extra: Record<string, unknown> = {}, style: Record<string, unknown> = {}) =>
  text("x", 0, 60, { style: { ...STYLE, ...style }, ...(shine && { shine }), ...extra }) as TextClip;
const at = (clip: TextClip, frame: number) => shineAt(clip, frame);

describe("where a shine's band is at a frame", () => {
  it("a text with none has none, and one crosses once from its start for its length", () => {
    expect(at(shiny(null), 10)).toBeNull();
    const once = shiny({ at: 10, frames: 20 });
    expect(at(once, 9)).toBeNull();
    expect(at(once, 10)).toEqual({ p: 0.025, angle: 20, width: 0.25, color: "#ffffff", strength: 0.8 });
    expect(at(once, 20)!.p).toBeCloseTo(0.525);
    expect(at(once, 29)!.p).toBeCloseTo(0.975);
    expect(at(once, 30)).toBeNull();
    expect(at(once, 55)).toBeNull();
  });

  it("counts from the clip's start, wherever the clip sits", () => {
    const later = { ...shiny({ at: 10, frames: 20 }), start: 300 } as TextClip;
    expect(at(later, 309)).toBeNull();
    expect(at(later, 320)).toEqual(at(shiny({ at: 10, frames: 20 }), 20));
  });

  it("crosses again every so many frames, from the start of one crossing to the start of the next", () => {
    const again = shiny({ at: 0, frames: 10, every: 25 });
    expect(at(again, 0)!.p).toBeCloseTo(0.05);
    expect(at(again, 9)!.p).toBeCloseTo(0.95);
    expect(at(again, 10)).toBeNull();
    expect(at(again, 24)).toBeNull();
    expect(at(again, 25)!.p).toBeCloseTo(0.05);
    expect(at(again, 57)!.p).toBeCloseTo(0.75);
  });

  it("one that started before the clip is already part way across, and repeats in step", () => {
    const early = shiny({ at: -5, frames: 10 });
    expect(at(early, 0)!.p).toBeCloseTo(0.55);
    expect(at(early, 5)).toBeNull();
    const stepped = shiny({ at: -5, frames: 10, every: 20 });
    expect(at(stepped, 15)!.p).toBeCloseTo(0.05);
  });

  it("takes its own angle, width, colour and strength, and none of no strength is drawn", () => {
    expect(at(shiny({ at: 0, frames: 10, angle: -30, width: 0.5, color: "#ffe9a8", strength: 0.4 }), 0)).toEqual({ p: 0.05, angle: -30, width: 0.5, color: "#ffe9a8", strength: 0.4 });
    expect(at(shiny({ at: 0, frames: 10, strength: 0 }), 3)).toBeNull();
  });

  it("is part of the text's look only while it crosses, so a text between crossings is drawn as any other", () => {
    const doc = { width: 1080, height: 1920, fps: 30 };
    const clip = shiny({ at: 10, frames: 20 });
    expect(clipLook(clip, 5, doc)).not.toHaveProperty("shine");
    expect(clipLook(clip, 15, doc).shine).toEqual(at(clip, 15));
    expect(clipLook(clip, 40, doc)).not.toHaveProperty("shine");
  });
});

describe("the band across the letters' box", () => {
  const box = { left: -80, top: -40, right: 80, bottom: 40 };

  it("upright, it is a quarter of the box wide and travels from wholly off the left to wholly off the right", () => {
    // 40 wide: its middle goes from −100 to 100.
    expect(shineLine(box, 0, 0, 0.25)).toEqual({ x0: -120, y0: 0, x1: -80, y1: 0 });
    expect(shineLine(box, 0.5, 0, 0.25)).toEqual({ x0: -20, y0: 0, x1: 20, y1: 0 });
    expect(shineLine(box, 1, 0, 0.25)).toEqual({ x0: 80, y0: 0, x1: 120, y1: 0 });
  });

  it("leaning, its top is to the right, it is thinner across, and it starts and ends further out so no corner is lit early", () => {
    const leaning = shineLine(box, 0.5, 45, 0.25);
    // Across a band at 45 degrees is down and to the right: the line runs that way, through the box's middle.
    expect(leaning.x0).toBeCloseTo(-10);
    expect(leaning.y0).toBeCloseTo(-10);
    expect(leaning.x1).toBeCloseTo(10);
    expect(leaning.y1).toBeCloseTo(10);
    // At 45 degrees it leans 40 at the top and the foot: the middle starts at −140.
    const start = shineLine(box, 0, 45, 0.25);
    expect((start.x0 + start.x1) / 2).toBeCloseTo(-140);
    const end = shineLine(box, 1, -45, 0.25);
    expect((end.x0 + end.x1) / 2).toBeCloseTo(140);
    // The other way, across it is up and to the right.
    expect(shineLine(box, 0.5, -45, 0.25).y0).toBeCloseTo(10);
  });
});

type Layer = { ctx: Ctx2D; calls: Call[] };

// Draws the clips at a frame on a canvas of the project's own size, with a layer for each use asked for (none when
// layers is false: a browser with no canvas to spare).
function draw(clips: Clip[], frame: number, layered = true) {
  const d = docWithCaptions("short_9x16");
  d.tracks[1].clips = clips;
  const { ctx, calls } = fakeCtx();
  (ctx as unknown as { canvas: unknown }).canvas = { width: 1080, height: 1920 };
  calls.length = 0;
  const layers = new Map<LayerUse, Layer>();
  const asked: LayerUse[] = [];
  drawFrame(ctx, d, frame, {
    finish: null,
    makeLayer: (width, height, use) => {
      asked.push(use);
      if (!layered) return null;
      if (!layers.has(use)) {
        const made = fakeCtx();
        (made.ctx as unknown as { canvas: unknown }).canvas = { width, height, use };
        // A real canvas starts opaque; the fake has no opacity until one is set.
        made.ctx.globalAlpha = 1;
        made.calls.length = 0;
        layers.set(use, made);
      }
      return layers.get(use)!.ctx;
    },
  });
  const canvasOf = (use: LayerUse) => (layers.get(use)?.ctx as unknown as { canvas: unknown } | undefined)?.canvas;
  return { frame: calls.slice(2), layer: layers.get("text")?.calls ?? [], asked, canvasOf };
}
const names = (calls: Call[]) => calls.map(([name]) => name);
const only = (calls: Call[], ...wanted: string[]) => calls.filter(([name]) => wanted.includes(name));
// What a layer draws after the clip is placed on it.
const body = (calls: Call[]) => calls.slice(calls.findIndex(([name]) => name === "set font"));

describe("drawing a shine", () => {
  it("before, between and after its crossings the text is still on its own layer, drawn there as one with none, so nothing changes as a crossing starts", () => {
    const plain = draw([shiny(null)], 15);
    expect(plain.asked).toEqual([]);
    for (const frame of [5, 30, 59]) {
      const quiet = draw([shiny({ at: 10, frames: 20 })], frame);
      expect(quiet.asked).toEqual(["text"]);
      expect(body(quiet.layer)).toEqual(body(plain.frame));
    }
    // A shine with no strength lights nothing, and the text is drawn straight onto the frame as one with none.
    const dark = draw([shiny({ at: 10, frames: 20, strength: 0 })], 20);
    expect(dark.asked).toEqual([]);
    expect(dark.frame).toEqual(plain.frame);
  });

  it("while it crosses, the text is painted on its own layer and the band is laid over its letters there", () => {
    // Half way across: frame 19.5 of 10 to 30 would be the middle; frame 20 is just past it.
    const { frame, layer, asked, canvasOf } = draw([shiny({ at: 10, frames: 20 })], 20);
    expect(asked).toEqual(["text"]);
    expect(frame).toEqual([["save"], ["setTransform", 1, 0, 0, 1, 0, 0], ["set globalAlpha", 1], ["drawImage", canvasOf("text"), 0, 0], ["restore"]]);
    const drawn = body(layer);
    expect(names(drawn)).toEqual([
      "set font", "set fillStyle", "set textAlign", "set textBaseline", "fillText",
      "save", "set globalCompositeOperation", "createLinearGradient", "set fillStyle", "fillText", "restore",
      "restore",
    ]);
    expect(only(drawn, "set globalCompositeOperation")).toEqual([["set globalCompositeOperation", "source-atop"]]);
    // The same letters, in the same place, filled with the band.
    expect(only(drawn, "fillText")).toEqual([["fillText", "hi", 0, 0], ["fillText", "hi", 0, 0]]);
    const band = only(drawn, "set fillStyle")[1][1] as FakeGradient;
    expect(band.stops).toEqual([[0, "rgba(255,255,255,0)"], [0.5, "rgba(255,255,255,0.8)"], [1, "rgba(255,255,255,0)"]]);
    // The line across the band is where shineLine puts it on the letters' box.
    const line = shineLine({ left: -32, top: -38.4, right: 32, bottom: 38.4 }, 0.525, 20, 0.25);
    const made = only(drawn, "createLinearGradient")[0];
    expect(made[1]).toBeCloseTo(line.x0);
    expect(made[2]).toBeCloseTo(line.y0);
    expect(made[3]).toBeCloseTo(line.x1);
    expect(made[4]).toBeCloseTo(line.y1);
  });

  it("takes its colour and strength, and joins the frame with the clip's own opacity and blend", () => {
    const clip = shiny({ at: 0, frames: 10, color: "#ffe9a8", strength: 0.5 }, { transform: { ...DEFAULT_TRANSFORM, opacity: 0.4 }, blend: "screen" });
    const { frame, layer, canvasOf } = draw([clip], 4);
    const band = only(body(layer), "set fillStyle")[1][1] as FakeGradient;
    expect(band.stops).toEqual([[0, "rgba(255,233,168,0)"], [0.5, "rgba(255,233,168,0.5)"], [1, "rgba(255,233,168,0)"]]);
    expect(frame).toEqual([
      ["save"], ["setTransform", 1, 0, 0, 1, 0, 0], ["set globalAlpha", 0.4], ["set globalCompositeOperation", "screen"], ["drawImage", canvasOf("text"), 0, 0], ["restore"],
    ]);
  });

  it("comes after the outline, the glow and the shadow, and lights the letters, not those", () => {
    const clip = shiny({ at: 0, frames: 10 }, {}, { outlineColor: "#000000", outlineWidth: 4, shadowColor: "#000000", shadowBlur: 6, glowColor: "#00ffff", glowSize: 10 });
    const drawn = body(draw([clip], 4).layer);
    const marks = only(drawn, "strokeText", "fillText", "set globalCompositeOperation").map(([name]) => name);
    // Glow, shadow and the clean pass each draw outline then letters; the band is one more fill and no outline.
    expect(marks).toEqual(["strokeText", "fillText", "strokeText", "fillText", "strokeText", "fillText", "set globalCompositeOperation", "fillText"]);
    // The glow and the shadow are off again by then.
    const before = drawn.slice(0, drawn.findIndex(([name]) => name === "set globalCompositeOperation"));
    expect(only(before, "set shadowColor").pop()).toEqual(["set shadowColor", "transparent"]);
  });

  it("stays on the letters when the room between them moves the line", () => {
    const drawn = body(draw([shiny({ at: 0, frames: 10, angle: 0 }, {}, { letterSpacing: 0.25 })], 4).layer);
    // The fake canvas adds no room, so the letters count as 48 wide (64 less the 16 after the last). They are drawn 8
    // to the right of where they were laid out, so the band is made 8 to the left of where it stands on their box.
    const line = shineLine({ left: -24, top: -38.4, right: 24, bottom: 38.4 }, 0.45, 0, 0.25);
    const made = only(drawn, "createLinearGradient")[0];
    expect(only(drawn, "translate")).toEqual([["translate", 8, 0]]);
    expect(made[1]).toBeCloseTo(line.x0 - 8);
    expect(made[3]).toBeCloseTo(line.x1 - 8);
  });

  it("lights only the letters a typewriter has typed so far", () => {
    const clip = shiny({ at: 0, frames: 30 }, { text: "Hello", animationIn: { preset: "typewriter", frames: 10 } });
    const drawn = body(draw([clip], 3).layer);
    expect(only(drawn, "fillText").map((call) => call[1])).toEqual(["He", "He"]);
  });

  it("takes the place of a styled word's colour and a lit word's, in the same fonts", () => {
    const clip = shiny({ at: 0, frames: 30 }, { text: "hi yo", spans: [{ from: 0, to: 2, color: "#ff0000", fontWeight: 900 }], emphasis: { preset: "highlight_word", color: "#00ff00" } });
    const drawn = body(draw([clip], 3).layer);
    const pass = drawn.slice(drawn.findIndex(([name]) => name === "set globalCompositeOperation"));
    const fills = only(pass, "set fillStyle").map((call) => call[1]);
    expect(fills.length).toBeGreaterThan(0);
    for (const fill of fills) expect((fill as FakeGradient).stops).toHaveLength(3);
    expect(only(pass, "fillText").map((call) => call[1]).join("")).toBe("hi yo");
    expect(only(pass, "set font").map((call) => call[1])).toContain('900 64px "Geist", sans-serif');
  });

  it("follows the letters of a text that is being built, each where the animation has brought it", () => {
    const clip = shiny({ at: 0, frames: 30 }, { text: "hi", animationIn: { preset: "custom", frames: 10, by: "letter", stagger: 0, ease: "linear", from: { y: 1, opacity: 0 } } });
    const drawn = body(draw([clip], 4).layer);
    // Half way in: both letters half a font size down and half there, in the letters' pass and in the band's.
    expect(only(drawn, "translate")).toEqual([["translate", 0, 32], ["translate", 0, 32], ["translate", 0, 32], ["translate", 0, 32]]);
    expect(only(drawn, "set globalAlpha").map((call) => call[1])).toEqual([0.5, 0.5, 0.5, 0.5]);
    expect(only(drawn, "fillText").map((call) => call[1])).toEqual(["h", "i", "h", "i"]);
  });

  it("where no layer can be made, the band is laid straight over the letters on the frame", () => {
    const { frame, asked } = draw([shiny({ at: 10, frames: 20 })], 20, false);
    expect(asked).toEqual(["text"]);
    expect(names(frame)).toEqual([
      "save", "set globalAlpha", "translate", "rotate", "scale",
      "set font", "set fillStyle", "set textAlign", "set textBaseline", "fillText",
      "save", "set globalCompositeOperation", "createLinearGradient", "set fillStyle", "fillText", "restore",
      "restore",
    ]);
  });
});
