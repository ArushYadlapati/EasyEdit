import { describe, expect, it } from "vitest";
import { drawFrame, type Ctx2D, type LayerUse, type ResolvedSource } from "@/lib/render/compositor";
import { MOVE_SHUTTER, moveShutter, tailShutter } from "@/lib/render/effects";
import { DEFAULT_TRANSFORM, type Clip, type TimelineDoc } from "@/lib/timeline";
import { text, video } from "../editor/fixtures";
import { docWithCaptions } from "../helpers/docs";
import { fakeCtx, type Call } from "./fake-ctx";

// A push, and a custom transition that slides its clip across the frame, carry a whole picture a long way in a few
// frames: drawn sharp, that strobes. While one moves its clip, the clip has motion blur of its own, as a whip has its
// smear.

const only = (calls: Call[], ...names: string[]) => calls.filter(([name]) => names.includes(name));
const PICTURE: ResolvedSource = { image: { tag: "frame" } as unknown as CanvasImageSource, width: 1080, height: 1920 };

function project(videos: Clip[], texts: Clip[] = []): TimelineDoc {
  const d = docWithCaptions("short_9x16");
  d.tracks[0].clips = videos;
  d.tracks[1].clips = texts;
  return d;
}
// A, frames 0 to 30, then B from 30, coming in over 10 frames by the transition given.
const cut = (transitionIn: Record<string, unknown>, a: Record<string, unknown> = {}, b: Record<string, unknown> = {}) =>
  project([video("A", 0, 30, a), video("B", 30, 30, { assetId: "b", transitionIn: { frames: 10, ...transitionIn }, ...b })]);
// A small picture coming in by a transition, over nothing.
const alone = (transitionIn: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  project([video("B", 30, 30, { transform: { ...DEFAULT_TRANSFORM, scale: 0.25 }, transitionIn: { frames: 10, ...transitionIn }, ...extra })]);

function drawn(d: TimelineDoc, frame: number) {
  const made = fakeCtx();
  (made.ctx as unknown as { canvas: unknown }).canvas = { width: 1080, height: 1920 };
  made.calls.length = 0;
  const layers = new Map<LayerUse, { ctx: Ctx2D; calls: Call[] }>();
  const asked: LayerUse[] = [];
  drawFrame(made.ctx, d, frame, {
    resolveSource: () => PICTURE,
    finish: null,
    makeLayer: (width, height, use) => {
      asked.push(use);
      if (!layers.has(use)) {
        const layer = fakeCtx();
        (layer.ctx as unknown as { canvas: unknown }).canvas = { width, height, use };
        layer.calls.length = 0;
        layers.set(use, layer);
      }
      return layers.get(use)!.ctx;
    },
  });
  // How many copies were added up for each smeared clip: those drawn onto the spread layer from the motion layer
  // between a clear of the spread layer and the next restore.
  const spread = layers.get("motion-spread")?.calls ?? [];
  const motion = (layers.get("motion")?.ctx as unknown as { canvas: unknown } | undefined)?.canvas;
  const counts: number[] = [];
  let adding = false;
  for (const call of spread) {
    if (call[0] === "clearRect" && spread[spread.indexOf(call) + 1]?.[0] === "set fillStyle") {
      adding = true;
      counts.push(0);
    }
    if (call[0] === "restore") adding = false;
    if (adding && call[0] === "drawImage" && call[1] === motion) counts[counts.length - 1]++;
  }
  return { onFrame: made.calls, asked, counts };
}

describe("the shutter a clip's own way in or out gives it", () => {
  it("is half a frame while a push brings it in, and only then", () => {
    expect(MOVE_SHUTTER).toBe(0.5);
    const b = cut({ kind: "push" }).tracks[0].clips[1];
    expect([29, 30, 34, 39, 40, 59].map((f) => moveShutter(b, f))).toEqual([0, 0.5, 0.5, 0.5, 0, 0]);
  });

  it("is half a frame while a custom one moves its clip across or down, on the way in or out, and none for one that only turns, sizes or fades it", () => {
    const sliding = video("c", 0, 30, { transitionIn: { kind: "custom", frames: 10, from: { x: -0.4, opacity: 0 } }, transitionOut: { kind: "custom", frames: 8, from: { y: 0.3 } } });
    expect([0, 9, 10, 21, 22, 29].map((f) => moveShutter(sliding, f))).toEqual([0.5, 0.5, 0, 0, 0.5, 0.5]);
    const still = video("c", 0, 30, { transitionIn: { kind: "custom", frames: 10, from: { scale: 1.3, rotation: -6, opacity: 0, blur: 20 } } });
    expect(moveShutter(still, 3)).toBe(0);
    expect(moveShutter(video("c", 0, 30, { transitionIn: { kind: "custom", frames: 10, from: { x: 0 } } }), 3)).toBe(0);
  });

  it("is none for every other kind, which are as they always were, and for text, which has no transitions", () => {
    for (const kind of ["fade", "crossfade", "slide", "zoom", "whip", "dip", "spin", "blur", "flash", "wipe", "iris"]) {
      expect(moveShutter(video("c", 0, 30, { transitionIn: { kind, frames: 10 }, transitionOut: { kind: kind === "crossfade" ? "fade" : kind, frames: 10 } }), 3), kind).toBe(0);
    }
    expect(moveShutter(text("t", 0, 30, { animationIn: { preset: "slide_left", frames: 10 } } as never), 3)).toBe(0);
  });

  it("for the clip that plays on under a cut, is half a frame while the clip coming in pushes it out, and none under anything else", () => {
    const [, b] = cut({ kind: "push" }).tracks[0].clips;
    expect([30, 39, 40].map((f) => tailShutter(b, f))).toEqual([0.5, 0.5, 0]);
    for (const transitionIn of [{ kind: "crossfade" }, { kind: "wipe" }, { kind: "custom", from: { x: 0.3 } }]) {
      expect(tailShutter(cut(transitionIn).tracks[0].clips[1], 34), transitionIn.kind).toBe(0);
    }
  });
});

describe("a push and a custom slide, drawn", () => {
  it("a push smears its two clips along their slide with no motion blur set, as one picture: both painted at each of 8 moments, added up once", () => {
    const { asked, onFrame, counts } = drawn(cut({ kind: "push" }), 34);
    expect(asked).toEqual(["motion", "motion-spread"]);
    expect(counts).toEqual([8]);
    expect(only(onFrame, "rect")).toEqual([]);
  });

  it("a clip's own wider motion blur wins, and a narrower one gives way to the push's", () => {
    // How far the old clip travels while the shutter is open: from its first moment to its last, and the share each
    // stands for. A tenth of the width a frame: half a frame's shutter is 54 pixels, a whole one 108.
    const travel = (a: Record<string, unknown>, b: Record<string, unknown>) => {
      const made = fakeCtx();
      (made.ctx as unknown as { canvas: unknown }).canvas = { width: 1080, height: 1920 };
      const motion = fakeCtx();
      (motion.ctx as unknown as { canvas: unknown }).canvas = { width: 1080, height: 1920 };
      const other = fakeCtx();
      (other.ctx as unknown as { canvas: unknown }).canvas = { width: 1080, height: 1920 };
      drawFrame(made.ctx, cut({ kind: "push", ease: "linear" }, a, b), 34, { resolveSource: () => PICTURE, finish: null, makeLayer: (_w, _h, use) => (use === "motion" ? motion.ctx : other.ctx) });
      const old = only(motion.calls, "translate").map(([, x]) => x as number).filter((_, i) => i % 2 === 0);
      return ((Math.max(...old) - Math.min(...old)) * old.length) / (old.length - 1);
    };
    expect(travel({}, {})).toBeCloseTo(0.05 * 1080, 6);
    expect(travel({ motionBlur: 0.2 }, { motionBlur: 0.2 })).toBeCloseTo(0.05 * 1080, 6);
    expect(travel({ motionBlur: 1 }, {})).toBeCloseTo(0.1 * 1080, 6);
    expect(travel({}, { motionBlur: 1 })).toBeCloseTo(0.1 * 1080, 6);
  });

  it("a push that holds still jumps, and is drawn sharp on every frame", () => {
    for (const frame of [34, 39]) expect(drawn(cut({ kind: "push", ease: "hold" }), frame).asked, `frame ${frame}`).toEqual([]);
  });

  it("with no clip before it, a push sliding in on its own is smeared along its slide", () => {
    expect(drawn(alone({ kind: "push" }), 34).asked).toEqual(["motion", "motion-spread"]);
  });

  it("a custom one that slides its clip is smeared along it, and one that only turns, sizes or fades it is not", () => {
    expect(drawn(alone({ kind: "custom", from: { x: 0.4, opacity: 0 } }), 32).asked).toEqual(["motion", "motion-spread"]);
    expect(drawn(alone({ kind: "custom", from: { scale: 1.5, rotation: 20, opacity: 0 } }), 32).asked).toEqual([]);
    // Once it has arrived it is still, and costs nothing.
    expect(drawn(alone({ kind: "custom", from: { x: 0.4 } }), 45).asked).toEqual([]);
  });

  it("a slide, the kind that was always there, is drawn as it always was", () => {
    const plain = fakeCtx();
    drawFrame(plain.ctx, alone({ kind: "slide" }), 33, { resolveSource: () => PICTURE, finish: null });
    expect(drawn(alone({ kind: "slide" }), 33).asked).toEqual([]);
    expect(only(plain.calls, "translate")).toHaveLength(1);
  });
});
