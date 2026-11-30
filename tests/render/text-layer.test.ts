import { describe, expect, it } from "vitest";
import { drawFrame, type Ctx2D, type LayerUse } from "@/lib/render/compositor";
import { DEFAULT_TRANSFORM, type Clip, type NestClip, type TextClip, type TimelineDoc } from "@/lib/timeline";
import { text } from "../editor/fixtures";
import { docWithCaptions } from "../helpers/docs";
import { fakeCtx, type Call } from "./fake-ctx";

// "hi" at 64 px in the middle of a 1080 × 1920 frame.
const STYLE = { fontFamily: "Geist", fontSize: 64, fontWeight: 700, color: "#ffffff", align: "center" };
const styled = (style: Record<string, unknown>, extra: Record<string, unknown> = {}) => text("x", 0, 30, { style: { ...STYLE, ...style }, ...extra }) as TextClip;
const at = (opacity: number) => ({ transform: { ...DEFAULT_TRANSFORM, opacity } });
const GLOW = { glowColor: "#00ffff", glowSize: 20 };
const OUTLINE = { outlineColor: "#000000", outlineWidth: 6 };
const SHADOW = { shadowColor: "#000000", shadowBlur: 10, shadowY: 8 };

type Layer = { ctx: Ctx2D; calls: Call[] };

// Draws the clips at frame 10 on a canvas of the project's own size, with a layer for each use asked for (none when
// layers is false: a browser with no canvas to spare).
function draw(clips: Clip[], layered = true, change: (d: TimelineDoc) => void = () => {}) {
  const d = docWithCaptions("short_9x16");
  d.tracks[1].clips = clips;
  change(d);
  const { ctx, calls } = fakeCtx();
  (ctx as unknown as { canvas: unknown }).canvas = { width: 1080, height: 1920 };
  calls.length = 0;
  const layers = new Map<LayerUse, Layer>();
  const asked: LayerUse[] = [];
  drawFrame(ctx, d, 10, {
    finish: null,
    makeLayer: (width, height, use) => {
      asked.push(use);
      if (!layered) return null;
      if (!layers.has(use)) {
        const made = fakeCtx();
        (made.ctx as unknown as { canvas: unknown }).canvas = { width, height, use };
        made.calls.length = 0;
        layers.set(use, made);
      }
      return layers.get(use)!.ctx;
    },
  });
  const canvasOf = (use: LayerUse) => (layers.get(use)?.ctx as unknown as { canvas: unknown } | undefined)?.canvas;
  // What the frame gets after its black: the clips' own drawing.
  return { frame: calls.slice(2), layers, asked, canvasOf };
}
const names = (calls: Call[]) => calls.map(([name]) => name);

describe("a text on a layer of its own", () => {
  it("plain text never has one: it is drawn straight onto the frame, faded and blended as it always was", () => {
    for (const clip of [styled({}), styled({}, at(0.5)), styled({}, { blend: "screen" }), styled({ underline: true, gradientColor: "#ff0000" }, at(0.5))]) {
      const { frame, asked } = draw([clip]);
      expect(asked).toEqual([]);
      expect(names(frame)).toContain("fillText");
    }
    expect(draw([styled({}, at(0.5))]).frame).toEqual([
      ["save"], ["set globalAlpha", 0.5], ["translate", 540, 960], ["rotate", 0], ["scale", 1, 1],
      ["set font", '700 64px "Geist", sans-serif'], ["set fillStyle", "#ffffff"], ["set textAlign", "center"], ["set textBaseline", "middle"],
      ["fillText", "hi", 0, 0],
      ["restore"],
    ]);
  });

  it("a glowing text is painted whole on its layer, and the frame gets it once", () => {
    const { frame, layers, asked, canvasOf } = draw([styled(GLOW)]);
    expect(asked).toEqual(["text"]);
    const layer = layers.get("text")!.calls;
    expect(layer.slice(0, 7)).toEqual([
      ["save"], ["setTransform", 1, 0, 0, 1, 0, 0], ["clearRect", 0, 0, 1080, 1920], ["setTransform", expect.anything()],
      ["translate", 540, 960], ["rotate", 0], ["scale", 1, 1],
    ]);
    // Once with the glow's wide pass, once with its core.
    expect(layer.filter(([name]) => name === "fillText")).toEqual([["fillText", "hi", 0, 0], ["fillText", "hi", 0, 0]]);
    expect(layer.at(-1)).toEqual(["restore"]);
    // Nothing of the text is drawn on the frame but the finished layer.
    expect(frame).toEqual([["save"], ["setTransform", 1, 0, 0, 1, 0, 0], ["set globalAlpha", 1], ["drawImage", canvasOf("text"), 0, 0], ["restore"]]);
  });

  it("the layer is painted opaque and unblended: the opacity and the blend are the join's", () => {
    const { frame, layers, canvasOf } = draw([styled(GLOW, { ...at(0.4), blend: "screen" })]);
    const layer = names(layers.get("text")!.calls);
    expect(layer).not.toContain("set globalAlpha");
    expect(layer).not.toContain("set globalCompositeOperation");
    expect(frame).toEqual([
      ["save"], ["setTransform", 1, 0, 0, 1, 0, 0], ["set globalAlpha", 0.4], ["set globalCompositeOperation", "screen"], ["drawImage", canvasOf("text"), 0, 0], ["restore"],
    ]);
  });

  it("an outline or a shadow alone needs none: at full opacity and a normal blend it is drawn as it always was", () => {
    for (const look of [OUTLINE, SHADOW, { ...OUTLINE, ...SHADOW }]) {
      const { frame, asked } = draw([styled(look)]);
      expect(asked).toEqual([]);
      expect(names(frame)).toContain("fillText");
    }
  });

  it("an outlined or shadowed text that is faded fades as one picture", () => {
    for (const look of [OUTLINE, SHADOW]) {
      const { frame, layers, asked, canvasOf } = draw([styled(look, at(0.5))]);
      expect(asked).toEqual(["text"]);
      expect(names(frame)).toEqual(["save", "setTransform", "set globalAlpha", "drawImage", "restore"]);
      expect(frame).toContainEqual(["set globalAlpha", 0.5]);
      expect(frame).toContainEqual(["drawImage", canvasOf("text"), 0, 0]);
      expect(names(layers.get("text")!.calls)).toContain("fillText");
    }
    // The outline is under the letters on the layer, where neither is see-through.
    const outlined = names(draw([styled(OUTLINE, at(0.5))]).layers.get("text")!.calls);
    expect(outlined.indexOf("strokeText")).toBeLessThan(outlined.indexOf("fillText"));
    expect(outlined).not.toContain("set globalAlpha");
  });

  it("a fade in or out counts as faded", () => {
    const fading = styled(OUTLINE, { animationIn: { preset: "fade", frames: 20 } });
    const { frame, asked } = draw([fading]);
    expect(asked).toEqual(["text"]);
    const alpha = frame.find(([name]) => name === "set globalAlpha")![1] as number;
    expect(alpha).toBeGreaterThan(0);
    expect(alpha).toBeLessThan(1);
    // Once it has faded in, it is drawn straight again.
    expect(draw([{ ...fading, animationIn: { preset: "fade", frames: 5 } }]).asked).toEqual([]);
  });

  it("an outlined or shadowed text with a blend is blended as one picture", () => {
    const { frame, asked, canvasOf } = draw([styled(SHADOW, { blend: "add" })]);
    expect(asked).toEqual(["text"]);
    expect(frame).toEqual([
      ["save"], ["setTransform", 1, 0, 0, 1, 0, 0], ["set globalAlpha", 1], ["set globalCompositeOperation", "lighter"], ["drawImage", canvasOf("text"), 0, 0], ["restore"],
    ]);
    expect(draw([styled(OUTLINE, { blend: "normal" })]).asked).toEqual([]);
  });

  it("a background alone asks for none, faded or not", () => {
    expect(draw([styled({ backgroundColor: "#000000" }, at(0.5))]).asked).toEqual([]);
  });

  it("where no layer can be made, the text is drawn straight onto the frame as it was", () => {
    const direct = draw([styled({ ...GLOW, ...OUTLINE }, at(0.5))], false);
    expect(direct.asked).toEqual(["text"]);
    expect(direct.frame.slice(0, 5)).toEqual([["save"], ["set globalAlpha", 0.5], ["translate", 540, 960], ["rotate", 0], ["scale", 1, 1]]);
    // The glow's wide pass and its core, then the clean outline and letters.
    expect(names(direct.frame).filter((name) => name === "fillText" || name === "strokeText")).toEqual(["strokeText", "fillText", "strokeText", "fillText", "strokeText", "fillText"]);
    expect(names(direct.frame)).not.toContain("drawImage");
    // And exactly what a canvas that was never offered a layer draws.
    const d = docWithCaptions("short_9x16");
    d.tracks[1].clips = [styled({ ...GLOW, ...OUTLINE }, at(0.5))];
    const { ctx, calls } = fakeCtx();
    drawFrame(ctx, d, 10);
    expect(direct.frame).toEqual(calls.slice(2));
  });

  it("two glowing texts take the layer in turn, each joined before the next is painted", () => {
    const d = (dd: TimelineDoc) => {
      dd.tracks.splice(2, 0, { id: "t2", kind: "text", name: "Text 2", muted: false, hidden: false, locked: false, clips: [styled(GLOW, { id: "y", text: "yo" })] });
    };
    const { frame, layers, asked } = draw([styled(GLOW)], true, d);
    expect(asked).toEqual(["text", "text"]);
    expect(names(frame).filter((name) => name === "drawImage")).toHaveLength(2);
    const layer = layers.get("text")!.calls;
    expect(names(layer).filter((name) => name === "clearRect")).toHaveLength(2);
    expect(layer.filter(([name]) => name === "fillText").map((call) => call[1])).toEqual(["hi", "hi", "yo", "yo"]);
  });

  it("inside a nest, the text's layer joins the nest's own picture, not the frame", () => {
    const nest: NestClip = {
      id: "n1", type: "nest", start: 0, duration: 60, in: 0, volume: 1, transform: { ...DEFAULT_TRANSFORM },
      tracks: [{ id: "nt", kind: "text", name: "Text 1", muted: false, hidden: false, locked: false, clips: [styled(GLOW)] as never }],
    };
    const { frame, layers, asked, canvasOf } = draw([], true, (d) => {
      d.tracks[0].clips = [nest];
    });
    expect(asked).toEqual(["nest", "text"]);
    expect(layers.get("nest")!.calls).toContainEqual(["drawImage", canvasOf("text"), 0, 0]);
    expect(frame.filter(([name]) => name === "drawImage").map((call) => call[1])).toEqual([canvasOf("nest")]);
  });
});
