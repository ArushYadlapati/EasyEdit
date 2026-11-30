import { describe, expect, it } from "vitest";
import { cameraInFront } from "@/lib/editor/camera";
import { CAMERA_FIELD_RANGE, FIELD_LABEL, clipFieldOps, clipFieldValue, fieldContext, type ClipField } from "@/lib/editor/inspector-fields";
import { OPEN_BY_DEFAULT, SECTION_ORDER, sectionChanges } from "@/lib/editor/inspector-folds";
import { findClip } from "@/lib/editor/store";
import { DEFAULT_TRANSFORM, applyOps, prepareOps, type CameraClip, type Clip, type OpInput, type TimelineDoc } from "@/lib/timeline";
import { sampleDoc } from "./fixtures";

// The camera's fields in Inspect (where it looks, its zoom, roll and shake) and the Depth every clip a camera moves
// has, as the inspector reads and sets them.

const camera = (extra: Partial<CameraClip> = {}): Clip => ({ id: "k1", type: "camera", start: 0, duration: 60, transform: { ...DEFAULT_TRANSFORM }, ...extra });
// The sample project (1080 × 1920) with an overlay track o1 over its video track, and a camera on it: v1, o1 [k1 0-60],
// t1, cap, a1.
function filmed(clip: Clip = camera()): TimelineDoc {
  return applyOps(sampleDoc(), prepareOps([{ op: "add_track", track: { id: "o1", kind: "overlay", name: "Overlay 1" }, index: 1 }, { op: "add_clip", trackId: "o1", clip }])).doc;
}
const clipOf = (doc: TimelineDoc, id: string) => findClip(doc, id)!.clip;
const value = (doc: TimelineDoc, id: string, field: ClipField, playhead?: number) => clipFieldValue(clipOf(doc, id), field, fieldContext(doc, clipOf(doc, id), undefined, null, playhead));
const ops = (doc: TimelineDoc, id: string, field: ClipField, raw: string, playhead?: number) => clipFieldOps(clipOf(doc, id), field, raw, fieldContext(doc, clipOf(doc, id), undefined, null, playhead));
const apply = (doc: TimelineDoc, changes: OpInput[] | null) => applyOps(doc, prepareOps(changes!)).doc;

describe("a camera's own fields", () => {
  it("say where it looks in pixels of the frame, its zoom in percent and its roll in degrees", () => {
    const d = filmed(camera({ transform: { ...DEFAULT_TRANSFORM, x: 0.6, y: 0.45, scale: 1.25, rotation: -4 } }));
    expect([value(d, "k1", "x"), value(d, "k1", "y"), value(d, "k1", "scale"), value(d, "k1", "rotation")]).toEqual(["648", "864", "125", "-4"]);
  });

  it("set the move, and key it at the playhead once it is keyed", () => {
    let d = filmed();
    d = apply(d, ops(d, "k1", "x", "648"));
    d = apply(d, ops(d, "k1", "scale", "130"));
    expect(clipOf(d, "k1").transform).toMatchObject({ x: 0.6, scale: 1.3 });
    d = filmed(camera({ keyframes: { scale: [{ at: 0, value: 1 }, { at: 30, value: 1.5 }] } }));
    expect(value(d, "k1", "scale", 15)).toBe("125");
    d = apply(d, ops(d, "k1", "scale", "140", 30));
    expect(clipOf(d, "k1").keyframes?.scale).toEqual([{ at: 0, value: 1 }, { at: 30, value: 1.4 }]);
    expect(clipOf(d, "k1").transform.scale).toBe(1);
  });

  it("Shake is its amount in percent, 0 when it has none; Speed shows only while it shakes", () => {
    expect([value(filmed(), "k1", "shake"), value(filmed(), "k1", "shakeSpeed")]).toEqual(["0", ""]);
    const d = filmed(camera({ shake: { amount: 0.3, speed: 2 } }));
    expect([value(d, "k1", "shake"), value(d, "k1", "shakeSpeed")]).toEqual(["30", "200"]);
    expect(value(filmed(camera({ shake: { amount: 0.3 } })), "k1", "shakeSpeed")).toBe("100");
  });

  it("a shake is set whole, keeping its speed, held inside what the document takes, and taken off at 0", () => {
    expect(ops(filmed(), "k1", "shake", "30")).toEqual([{ op: "update_clip", clipId: "k1", patch: { shake: { amount: 0.3 } } }]);
    const fast = filmed(camera({ shake: { amount: 0.3, speed: 2 } }));
    expect(ops(fast, "k1", "shake", "50")).toEqual([{ op: "update_clip", clipId: "k1", patch: { shake: { amount: 0.5, speed: 2 } } }]);
    expect(ops(fast, "k1", "shake", "250")).toEqual([{ op: "update_clip", clipId: "k1", patch: { shake: { amount: 1, speed: 2 } } }]);
    expect(ops(fast, "k1", "shake", "0")).toEqual([{ op: "update_clip", clipId: "k1", patch: { shake: null } }]);
    expect(ops(fast, "k1", "shake", "30")).toEqual([]);
    expect(ops(filmed(), "k1", "shake", "0")).toEqual([]);
    expect(ops(filmed(), "k1", "shake", "lots")).toBeNull();
  });

  it("its speed is set with the shake's amount, its usual speed left out, and only while it shakes", () => {
    const d = filmed(camera({ shake: { amount: 0.3 } }));
    expect(ops(d, "k1", "shakeSpeed", "200")).toEqual([{ op: "update_clip", clipId: "k1", patch: { shake: { amount: 0.3, speed: 2 } } }]);
    expect(ops(d, "k1", "shakeSpeed", "10")).toEqual([{ op: "update_clip", clipId: "k1", patch: { shake: { amount: 0.3, speed: 0.25 } } }]);
    expect(ops(d, "k1", "shakeSpeed", "100")).toEqual([]);
    const fast = filmed(camera({ shake: { amount: 0.3, speed: 2 } }));
    expect(ops(fast, "k1", "shakeSpeed", "100")).toEqual([{ op: "update_clip", clipId: "k1", patch: { shake: { amount: 0.3 } } }]);
    expect(ops(filmed(), "k1", "shakeSpeed", "200")).toBeNull();
  });

  it("each change the document takes, undoes and labels as a camera's", () => {
    let d = filmed();
    d = apply(d, ops(d, "k1", "shake", "40"));
    d = apply(d, ops(d, "k1", "shakeSpeed", "150"));
    expect((clipOf(d, "k1") as CameraClip).shake).toEqual({ amount: 0.4, speed: 1.5 });
    expect([FIELD_LABEL.shake, FIELD_LABEL.shakeSpeed, FIELD_LABEL.depth]).toEqual(["camera shake", "camera shake", "depth change"]);
  });

  it("are nothing on any other clip", () => {
    const d = filmed();
    expect([value(d, "c1", "shake"), value(d, "c1", "shakeSpeed")]).toEqual(["", ""]);
    expect(ops(d, "c1", "shake", "30")).toBeNull();
    expect(ops(d, "x1", "shakeSpeed", "200")).toBeNull();
  });
});

describe("a clip's depth", () => {
  it("is shown in percent, 100 when it has none", () => {
    const d = filmed();
    expect([value(d, "c1", "depth"), value(d, "x1", "depth")]).toEqual(["100", "100"]);
    expect(value(apply(d, [{ op: "update_clip", clipId: "c1", patch: { depth: 0.5 } }]), "c1", "depth")).toBe("50");
  });

  it("is set, held inside 0 to 200%, and goes back to none in one undo", () => {
    const d = filmed();
    expect(ops(d, "c1", "depth", "50")).toEqual([{ op: "update_clip", clipId: "c1", patch: { depth: 0.5 } }]);
    expect(ops(d, "c1", "depth", "300")).toEqual([{ op: "update_clip", clipId: "c1", patch: { depth: 2 } }]);
    expect(ops(d, "c1", "depth", "-20")).toEqual([{ op: "update_clip", clipId: "c1", patch: { depth: 0 } }]);
    expect(ops(d, "c1", "depth", "100")).toEqual([]);
    const result = applyOps(d, prepareOps(ops(d, "x1", "depth", "0")!));
    expect((clipOf(result.doc, "x1") as { depth?: number }).depth).toBe(0);
    const back = applyOps(result.doc, JSON.parse(JSON.stringify(result.inverse))).doc;
    expect(value(back, "x1", "depth")).toBe("100");
    expect(CAMERA_FIELD_RANGE.depth).toEqual({ min: 0, max: 200 });
  });

  it("is nothing on a clip a camera never moves: a camera, captions or an adjustment layer", () => {
    const d = apply(filmed(), [{ op: "add_clip", trackId: "o1", clip: { id: "adj", type: "adjustment", start: 70, duration: 30, transform: { ...DEFAULT_TRANSFORM } } }]);
    for (const id of ["k1", "adj"]) {
      expect(value(d, id, "depth")).toBe("");
      expect(ops(d, id, "depth", "50")).toBeNull();
    }
  });
});

describe("where Depth has something to do", () => {
  it("only on a clip a camera sits in front of, at any time", () => {
    const d = filmed();
    // v1 is behind the camera's track; t1's text is in front of it.
    expect(cameraInFront(d, "c1")).toBe(true);
    expect(cameraInFront(d, "c2")).toBe(true);
    expect(cameraInFront(d, "x1")).toBe(false);
    expect(cameraInFront(d, "k1")).toBe(false);
    expect(cameraInFront(sampleDoc(), "c1")).toBe(false);
    expect(cameraInFront(d, "gone")).toBe(false);
  });
});

describe("the inspector's sections for a camera", () => {
  it("are its Camera section and its timing, both open at first", () => {
    expect(SECTION_ORDER.camera).toEqual(["camera", "timing"]);
    expect(OPEN_BY_DEFAULT.camera).toEqual(["camera", "timing"]);
  });

  it("a folded Camera section says what it does to the picture", () => {
    expect(sectionChanges(camera(), "camera")).toEqual([]);
    const moved = camera({ transform: { ...DEFAULT_TRANSFORM, x: 0.6, scale: 1.2, rotation: 3 }, shake: { amount: 0.2 }, keyframes: { y: [{ at: 0, value: 0.5 }, { at: 30, value: 0.4 }] } });
    expect(sectionChanges(moved, "camera")).toEqual(["Look at", "Zoom", "Roll", "Shake", "Keyframes"]);
  });

  it("a folded Position section says a clip's depth is not 100%", () => {
    const d = apply(filmed(), [{ op: "update_clip", clipId: "c1", patch: { depth: 0.5 } }]);
    expect(sectionChanges(clipOf(d, "c1"), "position")).toEqual(["Depth"]);
    expect(sectionChanges(clipOf(filmed(), "c1"), "position")).toEqual([]);
  });
});
