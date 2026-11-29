import { expect, it } from "vitest";
import { armCrop, toggleKeyframe } from "@/lib/editor/actions";
import { summarizeOps } from "@/lib/editor/activity";
import { canvasItems } from "@/lib/editor/canvas-geometry";
import { clipRects, type Sizer } from "@/lib/editor/clip-box";
import { clipMarks } from "@/lib/editor/clip-marks";
import { clipFieldOps, clipFieldValue, fieldContext } from "@/lib/editor/inspector-fields";
import { OPEN_BY_DEFAULT, SECTION_ORDER, sectionChanges } from "@/lib/editor/inspector-folds";
import { clipMenu } from "@/lib/editor/menus";
import { nestOps } from "@/lib/editor/nest";
import { homeKindOf } from "@/lib/editor/placement";
import { findClip } from "@/lib/editor/store";
import { applyOps, newLightClip, prepareOps, type Clip, type LightClip, type NestClip, type TimelineDoc } from "@/lib/timeline";
import { makeStore, sampleDoc } from "./fixtures";

// What the editor's own logic makes of a light clip: the tables and switches that list the kinds of clip.

const flare = (extra: Partial<LightClip> = {}): Clip => ({ id: "l1", ...newLightClip("flare", { start: 0, duration: 60, seed: 3 }), ...extra });
// The sample project with an overlay track o1 over its video track, and a light on it: v1, o1 [l1 0-60], t1, cap, a1.
function lit(clip: Clip = flare()): TimelineDoc {
  return applyOps(sampleDoc(), prepareOps([{ op: "add_track", track: { id: "o1", kind: "overlay", name: "Overlay 1" }, index: 1 }, { op: "add_clip", trackId: "o1", clip }])).doc;
}
const SIZER: Sizer = { source: () => ({ width: 1920, height: 1080 }), measure: (_clip, s) => s.length * 10 };

it("a light has no box on the frame, so the board neither outlines nor picks it", () => {
  const d = lit();
  expect(clipRects(d, flare(), SIZER)).toBeNull();
  expect(canvasItems(d, 10, SIZER).map((item) => item.clipId)).toEqual(["c1", "x1"]);
});

it("the inspector shows a light its place, its timing and its blend", () => {
  expect(SECTION_ORDER.light).toEqual(["position", "timing", "blend"]);
  expect(OPEN_BY_DEFAULT.light).toEqual(["position", "timing"]);
  const d = lit(flare({ transform: { ...flare().transform, scale: 2 } }));
  const clip = findClip(d, "l1")!.clip;
  expect(sectionChanges(clip, "position")).toEqual(["Scale"]);
  expect(sectionChanges(clip, "blend")).toEqual(["Blend mode"]);
});

it("a light's place, turn, opacity, timing and blend are set through the same fields as any clip's", () => {
  const d = lit();
  const clip = findClip(d, "l1")!.clip;
  const ctx = fieldContext(d, clip, undefined, SIZER);
  expect(clipFieldValue(clip, "x", ctx)).toBe("302");
  expect(clipFieldValue(clip, "blend", ctx)).toBe("screen");
  expect(clipFieldValue(clip, "duration", ctx)).toBe("2.00");
  // It has no width or height of its own.
  expect(clipFieldValue(clip, "width", ctx)).toBe("");
  expect(clipFieldOps(clip, "width", "200", ctx)).toBeNull();
  expect(clipFieldOps(clip, "rotation", "30", ctx)).toEqual([{ op: "update_clip", clipId: "l1", patch: { transform: { rotation: 30 } } }]);
  expect(clipFieldOps(clip, "blend", "add", ctx)).toEqual([{ op: "update_clip", clipId: "l1", patch: { blend: "add" } }]);
  expect(clipFieldOps(clip, "duration", "3", ctx)).toEqual([{ op: "trim_clip", clipId: "l1", edge: "end", to: 90 }]);
  for (const ops of [clipFieldOps(clip, "rotation", "30", ctx)!, clipFieldOps(clip, "blend", "add", ctx)!, clipFieldOps(clip, "duration", "3", ctx)!]) {
    expect(() => applyOps(d, prepareOps(ops))).not.toThrow();
  }
});

it("a light can be keyed where it is placed, and never cropped", () => {
  const store = makeStore({ doc: lit() });
  store.getState().select(["l1"]);
  store.getState().seek(12);
  toggleKeyframe(store, "l1", "x");
  expect((findClip(store.getState().doc, "l1")!.clip as LightClip).keyframes).toEqual({ x: [{ at: 12, value: 0.28 }] });
  expect(clipMenu(store.getState()).map((entry) => entry.label)).toEqual(["Cut", "Copy", "Duplicate", "Split at the playhead", "Nest", "Delete"]);
  armCrop(store, "l1", false);
  expect(store.getState().cropArmed).toBeNull();
});

it("a light shows its transitions and keyframes on the timeline, and no speed or volume mark", () => {
  const d = lit(flare({ speed: 2, transitionIn: { kind: "fade", frames: 8 }, keyframes: { opacity: [{ at: 4, value: 0 }] } }));
  const track = d.tracks.find((t) => t.id === "o1")!;
  expect(clipMarks(track, track.clips[0])).toEqual({ keyframes: [4], inFrames: 8, outFrames: 0, fadeIn: 0, fadeOut: 0, volume: null, speed: null });
});

it("a light belongs on a video or overlay track, and the activity list calls it a light", () => {
  expect(homeKindOf(flare())).toBe("video");
  expect(summarizeOps(prepareOps([{ op: "add_clip", trackId: "o1", clip: flare() }]), () => "light")).toBe("Added a light");
  expect(summarizeOps(prepareOps([{ op: "update_clip", clipId: "l1", patch: { speed: 2 } }]), () => "light")).toBe("Changed a light: speed");
});

it("a light is nested with the clips around it, and plays on inside the nest", () => {
  const d = lit();
  const nesting = nestOps(d, ["c1", "l1"], () => "n1");
  if (!nesting.ok) throw new Error(nesting.why);
  const nested = applyOps(d, prepareOps(nesting.ops)).doc;
  const nest = findClip(nested, nesting.clipId)!.clip as NestClip;
  expect(nest.tracks.flatMap((track) => track.clips.map((clip) => clip.type)).sort()).toEqual(["light", "video"]);
  expect(findClip(nested, "l1")).toBeNull();
});
