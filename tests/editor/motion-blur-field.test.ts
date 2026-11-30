import { describe, expect, it } from "vitest";
import { summarizeOps } from "@/lib/editor/activity";
import { clipFieldOps, clipFieldValue, FIELD_LABEL, takesMotionBlur, type FieldContext } from "@/lib/editor/inspector-fields";
import { sectionChanges } from "@/lib/editor/inspector-folds";
import { applyOps, prepareOps, DEFAULT_TRANSFORM, type Clip, type Op } from "@/lib/timeline";
import { sampleDoc, text, video } from "./fixtures";

const ctx: FieldContext = { fps: 30, frame: { width: 1080, height: 1920 }, units: "px", box: null, lockAspect: true };
const patch = (clipId: string, p: Record<string, unknown>) => [{ op: "update_clip", clipId, patch: p }];
const shape = { id: "s1", type: "shape", shape: "rect", width: 200, height: 100, stroke: "#ffffff", strokeWidth: 4, dash: "solid", start: 0, duration: 30, transform: { ...DEFAULT_TRANSFORM } } as Clip;
const slot = { id: "p1", type: "placeholder", accepts: "visual", slot: { name: "hero" }, start: 0, duration: 30, transform: { ...DEFAULT_TRANSFORM } } as Clip;
const layer = { id: "j1", type: "adjustment", start: 0, duration: 30, transform: { ...DEFAULT_TRANSFORM } } as Clip;

describe("the Motion blur field", () => {
  it("shows the share of a frame the shutter is open as a percent, 0 for a clip that has never had one", () => {
    expect(clipFieldValue(video("c1", 0, 30), "motionBlur", ctx)).toBe("0");
    expect(clipFieldValue(video("c1", 0, 30, { motionBlur: 0.5 }), "motionBlur", ctx)).toBe("50");
    expect(clipFieldValue(text("x1", 0, 30, { motionBlur: 0.125 }), "motionBlur", ctx)).toBe("12.5");
    expect(clipFieldValue({ ...shape, motionBlur: 1 } as Clip, "motionBlur", ctx)).toBe("100");
  });

  it("saves a typed percent as that share, kept between none and the whole frame, and nothing when it is the same", () => {
    expect(clipFieldOps(video("c1", 0, 30), "motionBlur", "50", ctx)).toEqual(patch("c1", { motionBlur: 0.5 }));
    expect(clipFieldOps(text("x1", 0, 30), "motionBlur", "12.5", ctx)).toEqual(patch("x1", { motionBlur: 0.125 }));
    expect(clipFieldOps(shape, "motionBlur", "250", ctx)).toEqual(patch("s1", { motionBlur: 1 }));
    expect(clipFieldOps(video("c1", 0, 30, { motionBlur: 0.5 }), "motionBlur", "-20", ctx)).toEqual(patch("c1", { motionBlur: 0 }));
    expect(clipFieldOps(video("c1", 0, 30, { motionBlur: 0.5 }), "motionBlur", "50", ctx)).toEqual([]);
    expect(clipFieldOps(video("c1", 0, 30), "motionBlur", "0", ctx)).toEqual([]);
    expect(clipFieldOps(video("c1", 0, 30), "motionBlur", "fast", ctx)).toBeNull();
  });

  it("what it saves is a change the project takes, and its undo puts none back", () => {
    const doc = sampleDoc();
    const ops = clipFieldOps(doc.tracks[0].clips[0], "motionBlur", "50", ctx)!;
    const { doc: after, inverse } = applyOps(doc, prepareOps(ops));
    expect(after.tracks[0].clips[0]).toMatchObject({ motionBlur: 0.5 });
    const undone = applyOps(after, JSON.parse(JSON.stringify(inverse)) as Op[]).doc;
    expect(undone.tracks[0].clips[0]).toMatchObject({ motionBlur: 0 });
  });

  it("is only for what is placed on the frame: sound, an adjustment layer and an empty slot have none", () => {
    const sound = { ...video("a1", 0, 30), type: "audio" } as Clip;
    for (const clip of [sound, layer, slot]) {
      expect(takesMotionBlur(clip), clip.type).toBe(false);
      expect(clipFieldValue(clip, "motionBlur", ctx), clip.type).toBe("");
      expect(clipFieldOps(clip, "motionBlur", "50", ctx), clip.type).toBeNull();
    }
    for (const clip of [video("c1", 0, 30), { ...video("i1", 0, 30), type: "image" } as Clip, text("x1", 0, 30), shape]) expect(takesMotionBlur(clip), clip.type).toBe(true);
  });

  it("is named in the undo button, in a folded Position section and in Activity", () => {
    expect(FIELD_LABEL.motionBlur).toBe("motion blur");
    expect(sectionChanges(video("c1", 0, 30, { motionBlur: 0.5 }), "position")).toEqual(["Motion blur"]);
    expect(sectionChanges(video("c1", 0, 30, { motionBlur: 0 }), "position")).toEqual([]);
    expect(sectionChanges(text("x1", 0, 30, { motionBlur: 1 }), "position")).toEqual(["Motion blur"]);
    expect(summarizeOps(prepareOps(patch("c1", { motionBlur: 0.5 }) as never), () => "video")).toBe("Changed a video clip: motion blur");
  });
});
