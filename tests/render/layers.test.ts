import { describe, expect, it } from "vitest";
import { joinLayer, paintOnLayer, type Ctx2D, type LayerUse } from "@/lib/render/compositor";
import { fakeCtx, type Call } from "./fake-ctx";

type Fake = { ctx: Ctx2D; calls: Call[]; canvas: unknown };

// A context on a canvas of its own, 1080 by 1920, drawn at k times the project's size, with nothing recorded yet.
function canvased(tag: string, k = 1): Fake {
  const made = fakeCtx();
  const canvas = { width: 1080, height: 1920, tag };
  const ctx = new Proxy(made.ctx as object, {
    get: (target, key) => (key === "getTransform" ? () => ({ a: k, b: 0, c: 0, d: k, e: 0, f: 0 }) : Reflect.get(target, key)),
    set: (target, key, value) => Reflect.set(target, key, value),
  }) as Ctx2D;
  (ctx as unknown as { canvas: unknown }).canvas = canvas;
  made.calls.length = 0;
  return { ctx, calls: made.calls, canvas };
}

describe("a clip on a layer of its own", () => {
  it("is painted on the layer for its use, emptied first and standing as the frame stands", () => {
    const frame = canvased("frame", 0.5);
    const layer = canvased("layer");
    const asked: [number, number, LayerUse][] = [];
    const got = paintOnLayer(frame.ctx, { makeLayer: (width, height, use) => (asked.push([width, height, use]), layer.ctx) }, "motion", (target) => {
      target.globalAlpha = 0.5;
      target.fillRect(0, 0, 10, 10);
    });
    expect(got).toBe(layer.ctx);
    expect(asked).toEqual([[1080, 1920, "motion"]]);
    expect(layer.calls).toEqual([
      ["save"],
      ["setTransform", 1, 0, 0, 1, 0, 0],
      ["clearRect", 0, 0, 1080, 1920],
      ["setTransform", { a: 0.5, b: 0, c: 0, d: 0.5, e: 0, f: 0 }],
      ["set globalAlpha", 0.5],
      ["fillRect", 0, 0, 10, 10],
      ["restore"],
    ]);
    // The frame is not drawn on until the layer joins it.
    expect(frame.calls).toEqual([]);
  });

  it("with no layer to be had, nothing is painted and the caller is told", () => {
    const frame = canvased("frame");
    let painted = false;
    expect(paintOnLayer(frame.ctx, { makeLayer: () => null }, "motion", () => (painted = true))).toBeNull();
    expect(painted).toBe(false);
    expect(frame.calls).toEqual([]);
  });

  it("leaves the layer as it found it even when the painting fails", () => {
    const frame = canvased("frame");
    const layer = canvased("layer");
    expect(() =>
      paintOnLayer(frame.ctx, { makeLayer: () => layer.ctx }, "motion", () => {
        throw new Error("no picture");
      }),
    ).toThrow("no picture");
    expect(layer.calls.at(-1)).toEqual(["restore"]);
  });

  it("joins the frame once, pixel for pixel, and leaves the frame as it was", () => {
    const frame = canvased("frame", 0.5);
    const layer = canvased("layer");
    joinLayer(frame.ctx, layer.ctx);
    expect(frame.calls).toEqual([["save"], ["setTransform", 1, 0, 0, 1, 0, 0], ["drawImage", layer.canvas, 0, 0], ["restore"]]);
    expect(layer.calls).toEqual([]);
  });

  it("joins with an opacity, a blend and a filter of its own, for that one draw", () => {
    const frame = canvased("frame");
    const layer = canvased("layer");
    joinLayer(frame.ctx, layer.ctx, { alpha: 0.6, composite: "screen", filter: "blur(4px)" });
    expect(frame.calls).toEqual([
      ["save"],
      ["setTransform", 1, 0, 0, 1, 0, 0],
      ["set globalAlpha", 0.6],
      ["set globalCompositeOperation", "screen"],
      ["set filter", "blur(4px)"],
      ["drawImage", layer.canvas, 0, 0],
      ["restore"],
    ]);
    // No blend and no filter are none set: the frame's own stand.
    const plain = canvased("frame");
    joinLayer(plain.ctx, layer.ctx, { alpha: 1, composite: null, filter: null });
    expect(plain.calls).toEqual([["save"], ["setTransform", 1, 0, 0, 1, 0, 0], ["set globalAlpha", 1], ["drawImage", layer.canvas, 0, 0], ["restore"]]);
  });
});
