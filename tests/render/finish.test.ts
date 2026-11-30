import { describe, expect, it } from "vitest";
import { packBytes } from "@/lib/color/cube";
import { packMoves } from "@/lib/media/steady";
import { drawFrame, type Ctx2D, type LayerUse, type ResolvedSource } from "@/lib/render/compositor";
import { GLOW_KNEE, GLOW_TAPS } from "@/lib/color/glow";
import { BANDS, BAND_AT, GREY_FROM, GREY_TO, LIGHT_REACH, PALE_TO } from "@/lib/color/grade";
import { SMEAR_TAPS } from "@/lib/color/smear";
import { FRAGMENT, GLOW_FRAGMENT, GLOW_UNIFORMS, STYLE_OFF, UNIFORMS, WARP_FRAGMENT, WARP_UNIFORMS, createFinisher, type FinishPass } from "@/lib/render/finish-gl";
import { bakeGrade, lutOf } from "@/lib/render/grade";
import type { Clip, Lut, TimelineDoc } from "@/lib/timeline";
import { video } from "../editor/fixtures";
import { docWithCaptions } from "../helpers/docs";
import { fakeCtx, type Call } from "./fake-ctx";

const PICTURE: ResolvedSource = { image: { tag: "frame" } as unknown as CanvasImageSource, width: 1080, height: 1920 };
const WHOLE = ["drawImage", PICTURE.image, -540, -960, 1080, 1920];
const FINISHED = { tag: "finished" } as unknown as CanvasImageSource;
const lut = (id: string, fill = 9): Lut => ({ id, name: "Film", size: 2, data: packBytes(new Uint8Array(24).fill(fill)) });

type Layer = { ctx: Ctx2D; calls: Call[] };
function layerOf(width = 1080, height = 1920): Layer {
  const layer = fakeCtx();
  (layer.ctx as unknown as { canvas: unknown }).canvas = { width, height, of: layer };
  layer.calls.length = 0;
  return layer;
}

// Draws one clip at frame 10 and says what the frame, each layer and the finisher were asked for.
function draw(clip: Clip, opts: { layers?: Partial<Record<LayerUse, Layer>>; finish?: "none" | "fails"; change?: (d: TimelineDoc) => void; width?: number } = {}) {
  const d = docWithCaptions("short_9x16");
  d.tracks[0].clips = [clip];
  opts.change?.(d);
  const { ctx, calls } = fakeCtx();
  (ctx as unknown as { canvas: unknown }).canvas = { width: opts.width ?? 1080, height: ((opts.width ?? 1080) / 1080) * 1920 };
  const passes: { source: unknown; width: number; height: number; pass: FinishPass }[] = [];
  const asked: LayerUse[] = [];
  drawFrame(ctx, d, 10, {
    resolveSource: () => PICTURE,
    makeLayer: (_w, _h, use) => {
      asked.push(use);
      return opts.layers?.[use]?.ctx ?? null;
    },
    finish:
      opts.finish === "none"
        ? null
        : (source, width, height, pass) => {
            passes.push({ source, width, height, pass });
            return opts.finish === "fails" ? null : FINISHED;
          },
  });
  return { onFrame: calls.slice(calls.findIndex(([name]) => name === "scale") + 1, -1), passes, asked };
}
const pictured = (extra: Record<string, unknown>) => video("c", 0, 30, extra);
// Every number the finisher is handed for the stylised effects, with all of them off.
const OFF = { sharpen: 0, grain: 0, pixelate: 0, split: 0, glitch: 0, vhs: 0, glow: 0, glowSpread: 0, glowThreshold: 0, dirBlur: 0, dirBlurAngle: 0, zoomBlur: 0 };
const canvasOf = (layer: Layer) => (layer.ctx as unknown as { canvas: unknown }).canvas;
const ON_FRAME = (what: unknown) => [["setTransform", 1, 0, 0, 1, 0, 0], ["drawImage", what, 0, 0], ["setTransform", expect.anything()]];

describe("a picture with nothing for the graphics card", () => {
  it("is drawn straight onto the frame: no layer, no finisher", () => {
    for (const extra of [{}, { adjust: { grain: 0, vhs: 0 } }, { grade: {} }, { grade: { lift: { x: 0, y: 0, level: 0 }, curve: [], lut: null } }, { grade: { lut: "gone" } }, { grade: { colors: {} } }, { grade: { colors: { red: { hue: 0 }, blue: {} } } }]) {
      const { onFrame, passes, asked } = draw(pictured(extra), { layers: { finish: layerOf() } });
      expect(onFrame).toEqual([WHOLE]);
      expect(passes).toEqual([]);
      expect(asked).toEqual([]);
    }
  });
  it("stays on the old path when only its colours are changed", () => {
    const { onFrame, passes } = draw(pictured({ adjust: { brightness: 0.1 } }), { layers: { finish: layerOf() } });
    expect(onFrame).toEqual([["set filter", "brightness(1.1)"], WHOLE]);
    expect(passes).toEqual([]);
  });
});

describe("a stylised or graded picture", () => {
  it("is painted on a layer, finished, and the finished picture drawn onto the frame", () => {
    const finish = layerOf();
    const { onFrame, passes, asked } = draw(pictured({ adjust: { grain: 0.4, pixelate: 12 } }), { layers: { finish } });
    expect(finish.calls).toEqual([["save"], ["setTransform", 1, 0, 0, 1, 0, 0], ["clearRect", 0, 0, 1080, 1920], ["setTransform", expect.anything()], WHOLE, ["restore"]]);
    expect(onFrame).toEqual(ON_FRAME(FINISHED));
    expect(asked).toEqual(["finish"]);
    expect(passes).toHaveLength(1);
    expect(passes[0]).toMatchObject({ width: 1080, height: 1920 });
    expect((passes[0].source as { of: Layer }).of).toBe(finish);
    expect(passes[0].pass).toEqual({
      style: { ...OFF, grain: 0.4, pixelate: 12 },
      grade: null,
      project: { width: 1080, height: 1920 },
      scale: 1,
      time: 10 / 30,
    });
  });
  it("tells the finisher how small the canvas is, so an effect is the same share of a preview", () => {
    const { passes } = draw(pictured({ adjust: { pixelate: 12 } }), { layers: { finish: layerOf(540, 960) }, width: 540 });
    expect(passes[0]).toMatchObject({ width: 540, height: 960, pass: { scale: 0.5, project: { width: 1080, height: 1920 } } });
  });
  it("has its colours changed first, on a layer of their own, and that is what is finished", () => {
    const finish = layerOf();
    const tone = layerOf();
    const { onFrame, asked } = draw(pictured({ adjust: { temperature: 1, brightness: 0.2, vhs: 1 } }), { layers: { finish, tone } });
    expect(asked).toEqual(["finish", "tone"]);
    expect(tone.calls).toContainEqual(["set filter", "brightness(1.2)"]);
    expect(tone.calls).toContainEqual(WHOLE);
    // The warmed picture joins the finishing layer, not the frame.
    expect(finish.calls.slice(4, -1)).toEqual([["setTransform", 1, 0, 0, 1, 0, 0], ["drawImage", (tone.ctx as unknown as { canvas: unknown }).canvas, 0, 0], ["setTransform", expect.anything()]]);
    expect(onFrame).toEqual(ON_FRAME(FINISHED));
  });
  it("goes to the finisher for its colours alone, with no wheel, curve or table", () => {
    const { passes, onFrame, asked } = draw(pictured({ grade: { colors: { green: { saturation: -0.4 } } } }), { layers: { finish: layerOf() } });
    expect(asked).toEqual(["finish"]);
    expect(onFrame).toEqual(ON_FRAME(FINISHED));
    expect(passes[0].pass.style).toEqual(OFF);
    expect(passes[0].pass.grade).toMatchObject({ wheels: null, curves: null, lut: null, lutAmount: 0 });
    expect(passes[0].pass.grade!.bands![10]).toBeCloseTo(-0.4, 6);
  });
  it("carries its grade, with the project's table unpacked", () => {
    const grade = { gain: { x: 0, y: 0, level: 0.5 }, curve: [{ x: 0, y: 0.2 }, { x: 1, y: 1 }], colors: { orange: { hue: 12, saturation: 0.25 }, blue: { lightness: -0.5 } }, lut: "L1", lutAmount: 0.6 };
    const { passes } = draw(pictured({ grade }), { layers: { finish: layerOf() }, change: (d) => void (d.luts = [lut("L1")]) });
    const baked = passes[0].pass.grade!;
    expect(baked.wheels!.gain).toEqual([1.25, 1.25, 1.25]);
    expect(baked.curves!.length).toBe(1024);
    expect(baked.curves![0]).toBe(51); // 0.2 of 255
    // The eight colours, three numbers each: orange is the second, blue the sixth.
    expect([...baked.bands!]).toEqual([0, 0, 0, 12, 0.25, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -0.5, 0, 0, 0, 0, 0, 0]);
    expect(baked.lut).toMatchObject({ size: 2 });
    expect([...baked.lut!.data]).toEqual(new Array(24).fill(9));
    expect(baked.lutAmount).toBe(0.6);
    expect(passes[0].pass.style).toEqual(OFF);
  });
  it("keeps its opacity and blend, which the frame sets before the finished picture lands", () => {
    const d = docWithCaptions("short_9x16");
    d.tracks[0].clips = [pictured({ blend: "screen", adjust: { glitch: 1 } })];
    const { ctx, calls } = fakeCtx();
    (ctx as unknown as { canvas: unknown }).canvas = { width: 1080, height: 1920 };
    drawFrame(ctx, d, 10, { resolveSource: () => PICTURE, makeLayer: () => layerOf().ctx, finish: () => FINISHED });
    const names = calls.map(([name]) => name);
    expect(names.indexOf("set globalCompositeOperation")).toBeLessThan(names.lastIndexOf("drawImage"));
    expect(calls[names.lastIndexOf("drawImage")]).toEqual(["drawImage", FINISHED, 0, 0]);
  });
});

describe("a picture that glows or is smeared", () => {
  const ROUNDED = [["beginPath"], ["moveTo", expect.anything(), expect.anything()], ...new Array(4).fill(["arcTo", expect.anything(), expect.anything(), expect.anything(), expect.anything(), expect.anything()]), ["closePath"], ["clip"]];

  it("goes to the finisher with its glow, its blurs and the numbers that shape them", () => {
    const { passes, onFrame, asked } = draw(pictured({ adjust: { glow: 0.6, glowSpread: 0.5, glowThreshold: 0.7, dirBlur: 40, dirBlurAngle: -30 } }), { layers: { finish: layerOf() } });
    expect(asked).toEqual(["finish"]);
    expect(onFrame).toEqual(ON_FRAME(FINISHED));
    // Nothing more than the pass a grain has: no middle is worked out for a picture with no zoom blur.
    expect(passes[0].pass).toEqual({
      style: { ...OFF, glow: 0.6, glowSpread: 0.5, glowThreshold: 0.7, dirBlur: 40, dirBlurAngle: -30 },
      grade: null,
      project: { width: 1080, height: 1920 },
      scale: 1,
      time: 10 / 30,
    });
  });
  it("is drawn straight onto the frame when only a number that shapes an effect is set: no layer, no finisher", () => {
    for (const adjust of [{ glowSpread: 0.5 }, { glowThreshold: 0.7 }, { dirBlurAngle: 45 }, { glow: 0, glowSpread: 1, glowThreshold: 1, dirBlur: 0, dirBlurAngle: 180, zoomBlur: 0 }]) {
      const { onFrame, passes, asked } = draw(pictured({ adjust }), { layers: { finish: layerOf() } });
      expect(onFrame).toEqual([WHOLE]);
      expect(passes).toEqual([]);
      expect(asked).toEqual([]);
    }
  });
  it("each of the three is enough by itself to send it there", () => {
    for (const adjust of [{ glow: 0.01 }, { dirBlur: 1 }, { zoomBlur: 0.01 }]) expect(draw(pictured({ adjust }), { layers: { finish: layerOf() } }).passes).toHaveLength(1);
  });
  it("tells a zoom blur where the middle of what is shown sits on the frame, as shares of it", () => {
    // The fake frame stands at its top left corner, so a whole picture's middle is that corner.
    expect(draw(pictured({ adjust: { zoomBlur: 0.5 } }), { layers: { finish: layerOf() } }).passes[0].pass.middle).toEqual({ x: 0, y: 0 });
    // With its left half cropped off, what is shown is the right half, whose middle is a quarter of the frame across.
    const cropped = pictured({ adjust: { zoomBlur: 0.5 }, transform: { ...video("c", 0, 30).transform, crop: { left: 0.5, top: 0, right: 0, bottom: 0.5 } } });
    expect(draw(cropped, { layers: { finish: layerOf() } }).passes[0].pass.middle).toEqual({ x: 0.25, y: -0.25 });
    expect(draw(cropped, { layers: { finish: layerOf(540, 960) }, width: 540 }).passes[0].pass.middle).toEqual({ x: 0.5, y: -0.5 });
  });
  it("has its rounded corners cut on the layer, not on the frame, so the glow can pass its own edge", () => {
    for (const adjust of [{ glow: 0.5 }, { dirBlur: 20 }, { zoomBlur: 0.2 }]) {
      const finish = layerOf();
      const { onFrame, asked } = draw(pictured({ rounding: 0.5, adjust }), { layers: { finish } });
      expect(asked).toEqual(["finish"]);
      expect(finish.calls).toEqual([["save"], ["setTransform", 1, 0, 0, 1, 0, 0], ["clearRect", 0, 0, 1080, 1920], ["setTransform", expect.anything()], ["save"], ...ROUNDED, WHOLE, ["restore"], ["restore"]]);
      // The frame is never cut: the finished picture lands on all of it.
      expect(onFrame).toEqual(ON_FRAME(FINISHED));
    }
  });
  it("without one of them, rounded corners are cut on the frame as before, whatever else the card does", () => {
    const finish = layerOf();
    const { onFrame } = draw(pictured({ rounding: 0.5, adjust: { grain: 0.5, glowSpread: 1 } }), { layers: { finish } });
    expect(onFrame).toEqual([...ROUNDED, ...ON_FRAME(FINISHED)]);
    expect(finish.calls).toEqual([["save"], ["setTransform", 1, 0, 0, 1, 0, 0], ["clearRect", 0, 0, 1080, 1920], ["setTransform", expect.anything()], WHOLE, ["restore"]]);
  });
  it("a steadied one is held in its own box on the layer, and what is past the box's edge is the glow's alone", () => {
    const steady = { from: 0, zoom: 1.1, data: packMoves(new Array(30).fill({ dx: 0.01, dy: 0 })) };
    const finish = layerOf();
    const { onFrame } = draw(pictured({ steady, adjust: { glow: 0.5 } }), { layers: { finish } });
    const names = finish.calls.map(([name]) => name);
    expect(names).toEqual(["save", "setTransform", "clearRect", "setTransform", "save", "beginPath", "rect", "clip", "translate", "scale", "drawImage", "restore", "restore"]);
    expect(finish.calls[6]).toEqual(["rect", -540, -960, 1080, 1920]);
    expect(onFrame).toEqual(ON_FRAME(FINISHED));
    // With no glow, the box is cut on the frame, as it was.
    const plain = draw(pictured({ steady, adjust: { grain: 0.5 } }), { layers: { finish: layerOf() } });
    expect(plain.onFrame.map(([name]) => name)).toEqual(["beginPath", "rect", "clip", "translate", "scale", "setTransform", "drawImage", "setTransform"]);
  });
  it("is cut to its mask first and finished after, so the glow passes the mask's edge too", () => {
    const mask = { shape: "ellipse", x: 0.5, y: 0.5, width: 0.5, height: 0.5, feather: 0 };
    const finish = layerOf();
    const masked = layerOf();
    const { onFrame, asked, passes } = draw(pictured({ mask, adjust: { glow: 0.5 } }), { layers: { finish, mask: masked } });
    expect(asked).toEqual(["finish", "mask"]);
    expect(masked.calls).toContainEqual(WHOLE);
    expect(masked.calls).toContainEqual(["set globalCompositeOperation", "destination-in"]);
    // The masked picture joins the finishing layer, and what the card hands back joins the frame whole.
    expect(finish.calls).toContainEqual(["drawImage", canvasOf(masked), 0, 0]);
    expect((passes[0].source as { of: Layer }).of).toBe(finish);
    expect(onFrame).toEqual(ON_FRAME(FINISHED));
    // A mask with no glow is as before: the finished picture is what is masked.
    const plain = draw(pictured({ mask, adjust: { grain: 0.5 } }), { layers: { finish: layerOf(), mask: layerOf() } });
    expect(plain.asked).toEqual(["mask", "finish"]);
  });
  it("keeps a hard mask edge hard under a blur of its colours, as it is with any other effect of the card", () => {
    // The canvas filter in force when the mask's shape is filled, from the calls made on that layer.
    const filterAtFill = (calls: Call[]) => {
      const kept: unknown[] = [];
      let filter: unknown = "none";
      for (const [name, value] of calls) {
        if (name === "save") kept.push(filter);
        else if (name === "restore") filter = kept.pop();
        else if (name === "set filter") filter = value;
        else if (name === "fill") return filter;
      }
      throw new Error("the mask was never filled");
    };
    const mask = { shape: "rect", x: 0.5, y: 0.5, width: 0.5, height: 0.5, feather: 0 };
    for (const adjust of [{ blur: 10, glow: 0.5 }, { blur: 10, dirBlur: 20 }, { blur: 10, zoomBlur: 0.3 }]) {
      const masked = layerOf();
      draw(pictured({ mask, adjust }), { layers: { finish: layerOf(), mask: masked } });
      // The blurred picture is painted on the mask's layer, and then the shape is cut with no blur.
      expect(masked.calls).toContainEqual(["set filter", "blur(10px)"]);
      expect(filterAtFill(masked.calls)).toBe("none");
    }
    // With grain the picture is blurred on the card's layer, and the mask's layer never has a blur.
    const grained = layerOf();
    draw(pictured({ mask, adjust: { blur: 10, grain: 0.5 } }), { layers: { finish: layerOf(), mask: grained } });
    expect(filterAtFill(grained.calls)).toBe("none");
    // A soft edge is still the mask's own feather.
    const soft = layerOf();
    draw(pictured({ mask: { ...mask, feather: 0.2 }, adjust: { blur: 10, glow: 0.5 } }), { layers: { finish: layerOf(), mask: soft } });
    expect(filterAtFill(soft.calls)).toBe("blur(54px)");
  });
  it("is cut to a moving mask where the mask is at the frame drawn, as a picture that does not glow is", () => {
    // Keyed from 0.25 to 0.75 across over 20 frames, so 0.5 at frame 10; the mask's own x is 0.2.
    const mask = { shape: "rect", x: 0.2, y: 0.5, width: 0.5, height: 0.5, feather: 0 };
    const keyframes = { maskX: [{ at: 0, value: 0.25 }, { at: 20, value: 0.75 }] };
    const rectOf = (layer: Layer) => layer.calls.find(([name]) => name === "rect");
    for (const adjust of [{ glow: 0.5 }, { dirBlur: 20 }, { zoomBlur: 0.3 }, { grain: 0.5 }]) {
      const masked = layerOf();
      draw(pictured({ mask, keyframes, adjust }), { layers: { finish: layerOf(), mask: masked } });
      expect(rectOf(masked)).toEqual(["rect", -270, -480, 540, 960]);
    }
  });
  it("with no layer to work on is drawn plain, inside its own corners", () => {
    expect(draw(pictured({ rounding: 0.5, adjust: { glow: 0.5 } })).onFrame).toEqual([["save"], ...ROUNDED, WHOLE, ["restore"]]);
    expect(draw(pictured({ adjust: { glow: 0.5, contrast: 0.5 } })).onFrame).toEqual([["save"], ["set filter", "contrast(1.5)"], WHOLE, ["restore"]]);
  });
});

describe("where the graphics card or a layer is missing", () => {
  it("no layer: the picture is drawn plain, its colour changes still on", () => {
    expect(draw(pictured({ adjust: { grain: 1 } })).onFrame).toEqual([WHOLE]);
    expect(draw(pictured({ adjust: { grain: 1, contrast: 0.5 } })).onFrame).toEqual([["set filter", "contrast(1.5)"], WHOLE]);
  });
  it("no finisher, or one that cannot run: the layer is drawn as it is", () => {
    for (const finish of ["none", "fails"] as const) {
      const layer = layerOf();
      const { onFrame } = draw(pictured({ adjust: { grain: 1 } }), { layers: { finish: layer }, finish });
      expect(onFrame).toEqual(ON_FRAME((layer.ctx as unknown as { canvas: unknown }).canvas));
    }
  });
  it("a finisher with no canvas to work on gives null every time, and asks only once", () => {
    let asked = 0;
    const finisher = createFinisher(() => {
      asked++;
      return null;
    });
    const pass: FinishPass = { style: { ...OFF, grain: 1 }, grade: null, project: { width: 10, height: 10 }, scale: 1, time: 0 };
    expect(finisher({} as TexImageSource, 10, 10, pass)).toBeNull();
    expect(finisher({} as TexImageSource, 10, 10, pass)).toBeNull();
    expect(asked).toBe(1);
  });
});

describe("a grade made ready to draw", () => {
  it("is worked out once for the same grade and tables", () => {
    const grade = { lift: { x: 0.1, y: 0, level: 0 }, lut: "L1" };
    const luts = [lut("L1")];
    const first = bakeGrade(grade, luts);
    expect(bakeGrade(grade, luts)).toBe(first);
    expect(bakeGrade({ ...grade }, luts)).not.toBe(first);
    expect(bakeGrade({ ...grade }, luts)!.lut).toBe(first!.lut); // the table itself is unpacked once
    expect(bakeGrade(grade, [])!.lut).toBeNull(); // the table left the project
    expect(bakeGrade(grade, luts)!.lut).not.toBeNull(); // and came back
  });
  it("is nothing when no part changes the picture", () => {
    expect(bakeGrade(undefined, undefined)).toBeNull();
    expect(bakeGrade({}, undefined)).toBeNull();
    expect(bakeGrade({ lut: "L1", lutAmount: 0 }, [lut("L1")])).toBeNull();
    expect(bakeGrade({ lut: "L1" }, [{ ...lut("L1"), data: "AAAA" }])).toBeNull(); // not a table of its size
  });
  it("reads a table again when its text has changed under the same id", () => {
    expect([...lutOf([lut("L9", 9)], "L9")!.data.slice(0, 2)]).toEqual([9, 9]);
    expect([...lutOf([lut("L9", 4)], "L9")!.data.slice(0, 2)]).toEqual([4, 4]);
    expect(lutOf([lut("L9", 9)], "nope")).toBeNull();
    expect(lutOf(undefined, "L9")).toBeNull();
  });
});

describe("the shader", () => {
  it("reads the curves at the middle of each of their 256 steps", () => {
    expect(FRAGMENT).toContain("(rgb * 255.0 + 0.5) / 256.0");
    expect(FRAGMENT.startsWith("#version 300 es")).toBe(true);
  });
  it("takes its glow and smear numbers from the plain code that is tested", () => {
    // The most places read along a smear, and when their shake comes in and the fine work goes out.
    expect(FRAGMENT).toContain(`i < ${SMEAR_TAPS}`);
    expect(FRAGMENT).toContain(`${SMEAR_TAPS}.0`);
    // The blur reads as many pixels to each side as it has weights for, and the threshold is as soft as the plain one.
    expect(GLOW_FRAGMENT).toContain(`uWeights[${GLOW_TAPS + 1}]`);
    expect(GLOW_FRAGMENT).toContain(`i <= ${GLOW_TAPS}`);
    expect(GLOW_FRAGMENT).toContain(`uThreshold * ${1 - GLOW_KNEE}`);
    expect(GLOW_FRAGMENT).toContain(`uThreshold * ${1 + GLOW_KNEE}`);
    expect(GLOW_FRAGMENT.startsWith("#version 300 es")).toBe(true);
  });
  it("takes the eight colours' places, the edge of grey and how far a lightness reaches from the plain code", () => {
    // One step for each colour to the next one round the circle, the last one back to red at a full turn.
    BANDS.forEach((_, i) => {
      const next = (i + 1) % BANDS.length;
      expect(FRAGMENT).toContain(`(uBands[${next}] - uBands[${i}]) * smoothstep(${BAND_AT[i]}.0, ${next === 0 ? 360 : BAND_AT[next]}.0, hue)`);
    });
    expect(FRAGMENT.match(/smoothstep\([\d.]+, [\d.]+, hue\)/g)).toHaveLength(BANDS.length);
    expect(FRAGMENT).toContain(`uniform vec3 uBands[${BANDS.length}]`);
    expect(FRAGMENT).toContain(`smoothstep(${GREY_FROM}, ${GREY_TO}, chroma)`);
    expect(FRAGMENT).toContain(`change.z * smoothstep(${GREY_FROM}, ${PALE_TO}, chroma)`);
    expect(FRAGMENT).toContain(`lighter * ${LIGHT_REACH} * `);
    // Worked after the curves and before the table, as the plain code works them.
    const order = ["uHasCurves > 0.5", "uHasBands > 0.5", "uLutAmount > 0.0"].map((text) => FRAGMENT.indexOf(text));
    expect(order.every((at) => at > 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
  it("sees a tilted clip through its warp: smooth where it is squeezed, soft at its edge, nothing behind the eye", () => {
    expect(WARP_FRAGMENT.startsWith("#version 300 es")).toBe(true);
    // Each pixel's place on the flat picture, undone by its own third number.
    expect(WARP_FRAGMENT).toContain("vec3 at = vec3(vUv * uRes, 1.0)");
    expect(WARP_FRAGMENT).toContain("uWarp * at");
    // Read through the picture's smaller copies, by how fast the place moves from pixel to pixel.
    expect(WARP_FRAGMENT).toContain("textureGrad(uPicture");
    // Behind the eye and past the flat picture's edge there is nothing: each edge measured as the straight line it is.
    expect(WARP_FRAGMENT).toContain("step(1e-6, h.z)");
    expect(WARP_FRAGMENT).toContain("transpose(uWarp)");
    // A pass that only sees a picture tilted hands over every effect off: the same list as the one above.
    expect(STYLE_OFF).toEqual(OFF);
  });
  it("names every number it is handed, so none is left without a place to go", () => {
    for (const [text, names] of [[FRAGMENT, UNIFORMS], [GLOW_FRAGMENT, GLOW_UNIFORMS], [WARP_FRAGMENT, WARP_UNIFORMS]] as const) {
      const declared = [...text.matchAll(/^uniform \w+ (\w+)/gm)].map((m) => m[1]).sort();
      expect([...names].sort()).toEqual(declared);
    }
  });
});
