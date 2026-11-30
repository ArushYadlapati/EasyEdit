import { expect, it } from "vitest";
import { armCrop } from "@/lib/editor/actions";
import { summarizeOps } from "@/lib/editor/activity";
import { canvasItems } from "@/lib/editor/canvas-geometry";
import { clipRects, type Sizer } from "@/lib/editor/clip-box";
import { clipMarks } from "@/lib/editor/clip-marks";
import { OPEN_BY_DEFAULT, SECTION_ORDER } from "@/lib/editor/inspector-folds";
import { clipMenu } from "@/lib/editor/menus";
import { nestOps } from "@/lib/editor/nest";
import { homeKindOf } from "@/lib/editor/placement";
import { freezeFrameOps } from "@/lib/editor/speed";
import { findClip } from "@/lib/editor/store";
import { DEFAULT_TRANSFORM, applyOps, prepareOps, type CameraClip, type Clip, type NestClip, type TimelineDoc } from "@/lib/timeline";
import { makeStore, sampleDoc } from "./fixtures";

// What the editor's own logic makes of a camera clip: the tables and switches that list the kinds of clip.

const camera = (extra: Partial<CameraClip> = {}): Clip => ({ id: "k1", type: "camera", start: 0, duration: 60, transform: { ...DEFAULT_TRANSFORM }, ...extra });
// The sample project with an overlay track o1 over its video track, and a camera on it: v1, o1 [k1 0-60], t1, cap, a1.
function filmed(clip: Clip = camera()): TimelineDoc {
  return applyOps(sampleDoc(), prepareOps([{ op: "add_track", track: { id: "o1", kind: "overlay", name: "Overlay 1" }, index: 1 }, { op: "add_clip", trackId: "o1", clip }])).doc;
}
const SIZER: Sizer = { source: () => ({ width: 1920, height: 1080 }), measure: (_clip, s) => s.length * 10 };

it("a camera has no box on the frame, so the board neither outlines nor picks it", () => {
  const d = filmed();
  expect(clipRects(d, camera(), SIZER)).toBeNull();
  expect(canvasItems(d, 10, SIZER).map((item) => item.clipId)).toEqual(["c1", "x1"]);
});

it("the inspector shows a camera its own section, then its timing", () => {
  expect(SECTION_ORDER.camera).toEqual(["camera", "timing"]);
  expect(OPEN_BY_DEFAULT.camera).toEqual(["camera", "timing"]);
});

it("a camera is never cropped", () => {
  const store = makeStore({ doc: filmed() });
  store.getState().select(["k1"]);
  // A built-in sound goes on its start as on any clip that is not itself sound: a whoosh as the move begins.
  expect(clipMenu(store.getState()).map((entry) => entry.label)).toEqual(["Cut", "Copy", "Duplicate", "Split at the playhead", "Add impact here", "Add whoosh here", "Add riser here", "Nest", "Delete"]);
  armCrop(store, "k1", false);
  expect(store.getState().cropArmed).toBeNull();
});

it("a camera shows its keyframes on the timeline, and no transition, speed or volume mark", () => {
  const d = filmed(camera({ keyframes: { x: [{ at: 0, value: 0.4 }, { at: 30, value: 0.6 }] } }));
  const track = d.tracks.find((t) => t.id === "o1")!;
  expect(clipMarks(track, track.clips[0])).toEqual({ keyframes: [0, 30], inFrames: 0, outFrames: 0, fadeIn: 0, fadeOut: 0, volume: null, speed: null });
});

it("a camera belongs on a video or overlay track, and the activity list calls it a camera", () => {
  expect(homeKindOf(camera())).toBe("video");
  expect(summarizeOps(prepareOps([{ op: "add_clip", trackId: "o1", clip: camera() }]), () => "camera")).toBe("Added a camera");
  expect(summarizeOps(prepareOps([{ op: "update_clip", clipId: "k1", patch: { shake: { amount: 0.4 } } }]), () => "camera")).toBe("Changed a camera: shake");
  // Its transform is its move, so its parts are named for what they are to a camera.
  expect(summarizeOps(prepareOps([{ op: "update_clip", clipId: "k1", patch: { transform: { x: 0.6, scale: 1.4 } } }]), () => "camera")).toBe("Changed a camera: look at and zoom");
  expect(summarizeOps(prepareOps([{ op: "update_clip", clipId: "k1", patch: { transform: { rotation: 3 } } }]), () => "camera")).toBe("Changed a camera: roll");
  expect(summarizeOps(prepareOps([{ op: "update_clip", clipId: "k1", patch: { in: 30 } }]), () => "camera")).toBe("Changed a camera: shake");
  expect(summarizeOps(prepareOps([{ op: "update_clip", clipId: "c1", patch: { transform: { x: 0.6, scale: 1.4 } } }]), () => "video")).toBe("Changed a video clip: position and scale");
  expect(summarizeOps(prepareOps([{ op: "update_clip", clipId: "x1", patch: { depth: 0 } }]), () => "text")).toBe("Changed text: depth");
});

it("a camera is nested with the clips under it, on a track of its own in front of theirs", () => {
  const d = filmed();
  const nesting = nestOps(d, ["c1", "k1"], () => "n1");
  if (!nesting.ok) throw new Error(nesting.why);
  const nested = applyOps(d, prepareOps(nesting.ops)).doc;
  const nest = findClip(nested, nesting.clipId)!.clip as NestClip;
  expect(nest.tracks.map((track) => track.clips.map((clip) => clip.type))).toEqual([["video"], ["camera"]]);
  expect(findClip(nested, "k1")).toBeNull();
});

it("a freeze frame keeps the clip's depth on the frame it holds, so a camera moves it as the frames either side", () => {
  const d = filmed();
  d.tracks[0].clips[0] = { ...d.tracks[0].clips[0], depth: 0.5 } as Clip;
  let n = 0;
  const frozen = freezeFrameOps(d, ["c1"], 10, () => `g${++n}`);
  if (!frozen.ok) throw new Error("not frozen");
  const after = applyOps(d, prepareOps(frozen.ops)).doc;
  expect(after.tracks[0].clips.map((clip) => [clip.id, (clip as { depth?: number }).depth])).toEqual([["c1", 0.5], ["g1", 0.5], ["g2", 0.5], ["c2", undefined]]);
  // A clip with no depth of its own gives the held frame none either.
  const plain = freezeFrameOps(filmed(), ["c1"], 10, () => `h${++n}`);
  if (!plain.ok) throw new Error("not frozen");
  expect(applyOps(filmed(), prepareOps(plain.ops)).doc.tracks[0].clips.every((clip) => !("depth" in clip))).toBe(true);
});
