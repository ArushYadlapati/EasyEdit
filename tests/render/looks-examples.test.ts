import { describe, expect, it } from "vitest";
import { previewSheetFrames } from "@/lib/editor/preview-sheet";
import { drawFrame, drawnClips, type Ctx2D, type LayerUse, type ResolvedSource } from "@/lib/render/compositor";
import { clipLook, moveShutter, tailShutter } from "@/lib/render/effects";
import { applyOps, prepareOps, type Clip, type OpInput, type TimelineDoc } from "@/lib/timeline";
import { ease } from "@/lib/timeline/keyframes";
import { sampleDoc } from "../editor/fixtures";
import { fakeCtx, type Call } from "./fake-ctx";

// The looks this lane changed, reached through ordinary ops on the sample project (Video 1: c1 from 0 to 30, c2 from
// 30 to 60, so c2 starts at a cut; Text 1: x1 from 0 to 60). No field or op is new: each example is one an agent
// already sends, which now looks as the lane's notes say. These are the examples the notes print.

export const EXAMPLE_CUSTOM_AT_A_CUT: OpInput = {
  op: "update_clip",
  clipId: "c2",
  patch: { transitionIn: { kind: "custom", frames: 15, from: { x: 0.2, scale: 1.3, rotation: -6, opacity: 0, blur: 30 }, curve: [0.16, 0.84, 0.3, 1] } },
};
export const EXAMPLE_SPIN_AT_A_CUT: OpInput = { op: "update_clip", clipId: "c2", patch: { transitionIn: { kind: "spin", frames: 12 } } };
export const EXAMPLE_PUSH: OpInput = { op: "update_clip", clipId: "c2", patch: { transitionIn: { kind: "push", frames: 12, direction: "left" } } };
export const EXAMPLE_WIPE_EASED: OpInput = { op: "update_clip", clipId: "c2", patch: { transitionIn: { kind: "wipe", frames: 15, direction: "right" } } };
export const EXAMPLE_WIPE_EVEN: OpInput = { op: "update_clip", clipId: "c2", patch: { transitionIn: { kind: "wipe", frames: 15, direction: "right", ease: "linear" } } };
export const EXAMPLE_FLY_IN: OpInput = {
  op: "update_clip",
  clipId: "x1",
  patch: { motionBlur: 0.6, keyframes: { x: [{ at: 0, value: -0.35, ease: "ease_out" }, { at: 10, value: 0.5 }] } },
};
// A camera over Video 1 that pushes in and ends on the cut, with a crossfade there.
export const EXAMPLE_CAMERA_TO_THE_CUT: OpInput[] = [
  { op: "add_track", track: { id: "cam", kind: "overlay", name: "Camera" }, index: 1 },
  {
    op: "add_clip",
    trackId: "cam",
    clip: { id: "k1", type: "camera", start: 0, duration: 30, transform: { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, fit: "cover" }, keyframes: { scale: [{ at: 0, value: 1 }, { at: 29, value: 1.3 }] } },
  },
  { op: "update_clip", clipId: "c2", patch: { transitionIn: { kind: "crossfade", frames: 10 } } },
];
// Twelve markers: every one gets its tile on the contact sheet.
export const EXAMPLE_TWELVE_MARKERS: OpInput[] = [2, 6, 10, 14, 18, 22, 26, 30, 34, 38, 42, 46].map((at, i) => ({ op: "add_marker", marker: { id: `m${i + 1}`, at, name: `beat ${i + 1}` } }));

const run = (d: TimelineDoc, ops: OpInput[]) => applyOps(d, prepareOps(ops)).doc;
const clip = (d: TimelineDoc, id: string) => d.tracks.flatMap((t) => t.clips).find((c) => c.id === id) as Clip;
const names = (d: TimelineDoc, frame: number) => drawnClips(d, frame).map(({ clip: c, tail }) => `${c.id}${tail ? " tail" : ""}`);
const PICTURE: ResolvedSource = { image: { tag: "frame" } as unknown as CanvasImageSource, width: 1080, height: 1920 };

// The frame's calls, and the calls on each layer it asked for.
function drawn(d: TimelineDoc, frame: number) {
  const made = fakeCtx();
  (made.ctx as unknown as { canvas: unknown }).canvas = { width: 1080, height: 1920 };
  made.calls.length = 0;
  const layers = new Map<LayerUse, { ctx: Ctx2D; calls: Call[] }>();
  drawFrame(made.ctx, d, frame, {
    resolveSource: () => PICTURE,
    finish: null,
    makeLayer: (width, height, use) => {
      if (!layers.has(use)) {
        const layer = fakeCtx();
        (layer.ctx as unknown as { canvas: unknown }).canvas = { width, height, use };
        layer.calls.length = 0;
        layers.set(use, layer);
      }
      return layers.get(use)!.ctx;
    },
  });
  return { onFrame: made.calls, layers };
}

describe("the examples in the looks lane's notes", () => {
  it("a custom way in and a spin at a cut go from the clip before, which plays on underneath", () => {
    for (const example of [EXAMPLE_CUSTOM_AT_A_CUT, EXAMPLE_SPIN_AT_A_CUT]) {
      const d = run(sampleDoc(), [example]);
      expect(clip(d, "c2")).toMatchObject((example as { patch: object }).patch);
      expect(names(d, 33)).toEqual(["c1 tail", "c2", "x1"]);
    }
  });

  it("a push has its own half-open shutter while it runs, for both clips, and the two are drawn as one smear", () => {
    const d = run(sampleDoc(), [EXAMPLE_PUSH]);
    expect(moveShutter(clip(d, "c2"), 35)).toBe(0.5);
    expect(tailShutter(clip(d, "c2"), 35)).toBe(0.5);
    expect(moveShutter(clip(d, "c2"), 42)).toBe(0);
    const { layers } = drawn(d, 35);
    // Both pictures painted at each of 8 moments, on the one layer.
    expect(only(layers.get("motion")!.calls, "drawImage").filter((call) => call[1] === PICTURE.image)).toHaveLength(16);
  });

  it("a wipe that says nothing eases in and out, and one that asks for linear travels evenly", () => {
    const along = (example: OpInput, frame: number) => (clipLook(clip(run(sampleDoc(), [example]), "c2"), frame, { width: 1080, height: 1920, fps: 30 }).wipe as { along: number }).along;
    expect(along(EXAMPLE_WIPE_EASED, 35)).toBeCloseTo(ease("ease_in_out", 0.4), 12);
    expect(along(EXAMPLE_WIPE_EVEN, 35)).toBeCloseTo(0.4, 12);
  });

  it("a fast fly-in with motion blur has its copies smeared together after they are added up", () => {
    const d = run(sampleDoc(), [EXAMPLE_FLY_IN]);
    expect(clip(d, "x1")).toMatchObject({ motionBlur: 0.6 });
    const { layers } = drawn(d, 2);
    // The smear's steps clear the layers to add the copies to themselves with "lighter", beyond the adding up.
    const steps = [...layers.values()].flatMap((l) => l.calls).filter(([name], i, all) => name === "clearRect" && all[i + 1]?.[0] === "set globalCompositeOperation");
    expect(steps.length).toBeGreaterThan(0);
  });

  it("a camera that ends on the cut holds the outgoing shot where it last had it, through the crossfade", () => {
    const d = run(sampleDoc(), EXAMPLE_CAMERA_TO_THE_CUT);
    const scaleOf = (frame: number) => only(drawn(d, frame).onFrame, "scale")[0];
    // Zoomed 1.3 on its last frame, and still on the frames under the crossfade.
    expect(scaleOf(29)).toEqual(["scale", expect.closeTo(1.3, 9), expect.closeTo(1.3, 9)]);
    expect(scaleOf(33)).toEqual(scaleOf(29));
  });

  it("with twelve markers every tile of the contact sheet is a marker", () => {
    const d = run(sampleDoc(), EXAMPLE_TWELVE_MARKERS);
    expect(previewSheetFrames(d)).toEqual({ frames: [2, 6, 10, 14, 18, 22, 26, 30, 34, 38, 42, 46], markers: [2, 6, 10, 14, 18, 22, 26, 30, 34, 38, 42, 46] });
  });
});

const only = (calls: Call[], ...names: string[]) => calls.filter(([name]) => names.includes(name));
