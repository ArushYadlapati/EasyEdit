import { describe, expect, it } from "vitest";
import { clipFieldOps, clipFieldValue, fieldContext, type ClipField } from "@/lib/editor/inspector-fields";
import { sectionChanges } from "@/lib/editor/inspector-folds";
import { findClip } from "@/lib/editor/store";
import { needsFinisher } from "@/lib/render/grade";
import { ADJUST_KEYS, ADJUST_LIMITS, DEFAULT_TRANSFORM, STYLIZE_KEYS, KEYFRAME_PROPS, NO_ADJUST, NO_STYLE, SHAPE_KEYS, SHAPE_OF, STYLE_KEYS, adjustAt, applyOps, describe as describeDoc, isAdjusted, isStyled, prepareOps, type ColorClip, type MediaClip, type NestClip, type Op, type OpInput, type TimelineDoc } from "@/lib/timeline";
import { sampleDoc, video } from "../editor/fixtures";

const c1 = (d: TimelineDoc) => findClip(d, "c1")!.clip as MediaClip;
const run = (d: TimelineDoc, ops: OpInput[]) => applyOps(d, prepareOps(ops));
const patch = (clipId: string, p: Record<string, unknown>, expect?: Record<string, unknown>): OpInput[] => [{ op: "update_clip", clipId, patch: p, ...(expect && { expect }) } as OpInput];
const roundTrip = (inverse: Op[]): Op[] => JSON.parse(JSON.stringify(inverse));
const NEW_KEYS = ["glow", "glowSpread", "glowThreshold", "dirBlur", "dirBlurAngle", "zoomBlur"] as const;

// The sample project with an image after its two videos, a nest of one video after that, and an adjustment layer on
// an overlay track of its own: v1 [c1, c2, i1, n1] · o1 [adj] · t1 · cap · a1.
function everyKind(): TimelineDoc {
  const nest: NestClip = {
    id: "n1", type: "nest", start: 90, duration: 30, in: 0, volume: 1, transform: { ...DEFAULT_TRANSFORM },
    tracks: [{ id: "v1", kind: "video", name: "Video 1", muted: false, hidden: false, locked: false, clips: [video("a", 0, 30)] as never }],
  };
  return run(sampleDoc(), [
    { op: "add_clip", trackId: "v1", clip: { ...video("i1", 60, 30), type: "image" } as never },
    { op: "add_clip", trackId: "v1", clip: nest },
    { op: "add_track", track: { id: "o1", kind: "overlay", name: "Overlay 1" }, index: 1 },
    { op: "add_clip", trackId: "o1", clip: { id: "adj", type: "adjustment", start: 0, duration: 60, transform: { ...DEFAULT_TRANSFORM } } },
  ]).doc;
}

// What an agent might send, each applied below as it is written here.
const GLOW_EXAMPLES: Record<string, OpInput[]> = {
  // A bloom: only the highlights glow, and widely.
  bloom: [{ op: "update_clip", clipId: "c1", patch: { adjust: { glow: 0.6, glowSpread: 0.6, glowThreshold: 0.7 } } }],
  // A soft haze over the whole picture: every part glows a little, close in.
  haze: [{ op: "update_clip", clipId: "c1", patch: { adjust: { glow: 0.2, glowSpread: 0.2, glowThreshold: 0 } } }],
  // A bloom over everything under an adjustment layer.
  bloomOverAll: [{ op: "update_clip", clipId: "adj", patch: { adjust: { glow: 0.5, glowSpread: 0.8, glowThreshold: 0.65 } } }],
  // A title group that glows: the nest it was made into takes the glow.
  glowingNest: [{ op: "update_clip", clipId: "n1", patch: { adjust: { glow: 0.8, glowSpread: 0.4 } } }],
  // A sideways streak, 80 pixels long.
  streak: [{ op: "update_clip", clipId: "c1", patch: { adjust: { dirBlur: 80, dirBlurAngle: 0 } } }],
  // A zoom blur that hits hard on the clip's first frame and is gone ten frames in.
  punchIn: [{ op: "update_clip", clipId: "c2", patch: { keyframes: { zoomBlur: [{ at: 0, value: 0.6, ease: "ease_out" }, { at: 10, value: 0 }] } } }],
  // A glow that swells and settles over a second.
  swell: [{ op: "update_clip", clipId: "c1", patch: { adjust: { glowSpread: 0.5, glowThreshold: 0.6 }, keyframes: { glow: [{ at: 0, value: 0 }, { at: 15, value: 0.9, ease: "ease_in_out" }, { at: 30, value: 0.3 }] } } }],
  // All of it off again, the numbers that shape an effect too.
  off: [{ op: "update_clip", clipId: "c1", patch: { adjust: { glow: 0, glowSpread: 0, glowThreshold: 0, dirBlur: 0, dirBlurAngle: 0, zoomBlur: 0 } } }],
};

describe("glow and the two blurs in the ops", () => {
  it("are stylised effects, each followed in the list by the numbers that shape it", () => {
    expect(STYLE_KEYS).toEqual(["sharpen", "grain", "pixelate", "split", "glitch", "vhs", "glow", "dirBlur", "zoomBlur"]);
    expect(SHAPE_KEYS).toEqual(["glowSpread", "glowThreshold", "dirBlurAngle"]);
    expect(SHAPE_OF).toEqual({ glowSpread: "glow", glowThreshold: "glow", dirBlurAngle: "dirBlur" });
    expect(ADJUST_KEYS.slice(-6)).toEqual([...NEW_KEYS]);
    expect(STYLIZE_KEYS).toEqual([...STYLE_KEYS, ...SHAPE_KEYS]);
    // Every key has its 0 and its range, in the list's own order, and can be keyed.
    expect(Object.keys(NO_ADJUST)).toEqual([...ADJUST_KEYS]);
    expect(Object.keys(ADJUST_LIMITS)).toEqual([...ADJUST_KEYS]);
    for (const key of NEW_KEYS) expect(KEYFRAME_PROPS).toContain(key);
  });
  it("set one at a time, 0 until set, undone to 0 and redone", () => {
    const one = run(sampleDoc(), patch("c1", { adjust: { glow: 0.6 } }));
    expect(c1(one.doc).adjust).toEqual({ glow: 0.6 });
    const two = run(one.doc, patch("c1", { adjust: { glowSpread: 0.5, glowThreshold: 0.7, dirBlur: 120, dirBlurAngle: -45, zoomBlur: 0.25 } }));
    expect(c1(two.doc).adjust).toEqual({ glow: 0.6, glowSpread: 0.5, glowThreshold: 0.7, dirBlur: 120, dirBlurAngle: -45, zoomBlur: 0.25 });
    const undone = applyOps(two.doc, roundTrip(two.inverse));
    expect(c1(undone.doc).adjust).toEqual({ glow: 0.6, glowSpread: 0, glowThreshold: 0, dirBlur: 0, dirBlurAngle: 0, zoomBlur: 0 });
    expect(c1(applyOps(undone.doc, roundTrip(undone.inverse)).doc).adjust).toEqual(c1(two.doc).adjust);
    const first = applyOps(one.doc, roundTrip(one.inverse)).doc;
    expect(c1(first).adjust).toEqual({ glow: 0 });
    expect(isStyled(c1(first).adjust)).toBe(false);
  });
  it("stay in range", () => {
    const d = sampleDoc();
    for (const key of ["glow", "glowSpread", "glowThreshold", "zoomBlur"]) {
      expect(() => run(d, patch("c1", { adjust: { [key]: 1.01 } }))).toThrow(new RegExp(key));
      expect(() => run(d, patch("c1", { adjust: { [key]: -0.01 } }))).toThrow(new RegExp(key));
      expect(() => run(d, patch("c1", { adjust: { [key]: 1 } }))).not.toThrow();
    }
    expect(() => run(d, patch("c1", { adjust: { dirBlur: 401 } }))).toThrow(/dirBlur/);
    expect(() => run(d, patch("c1", { adjust: { dirBlur: -1 } }))).toThrow(/dirBlur/);
    expect(() => run(d, patch("c1", { adjust: { dirBlur: 400 } }))).not.toThrow();
    expect(() => run(d, patch("c1", { adjust: { dirBlurAngle: 181 } }))).toThrow(/dirBlurAngle/);
    expect(() => run(d, patch("c1", { adjust: { dirBlurAngle: -181 } }))).toThrow(/dirBlurAngle/);
    expect(() => run(d, patch("c1", { adjust: { dirBlurAngle: -180 } }))).not.toThrow();
    expect(() => run(d, patch("c1", { adjust: { glow: "bright" } }))).toThrow(/glow/);
    expect(() => run(d, patch("c1", { adjust: { glowSize: 0.5 } }))).toThrow();
  });
  it("work on a video, an image, a nest and an adjustment layer, and on nothing else", () => {
    const d = everyKind();
    d.tracks[4].clips = [video("m1", 0, 30, { type: "audio" })];
    for (const id of ["c1", "i1", "n1", "adj"]) {
      const set = run(d, patch(id, { adjust: { glow: 0.5, dirBlur: 30, zoomBlur: 0.1 } })).doc;
      expect((findClip(set, id)!.clip as ColorClip).adjust).toEqual({ glow: 0.5, dirBlur: 30, zoomBlur: 0.1 });
    }
    expect(() => run(d, patch("x1", { adjust: { glow: 0.5 } }))).toThrow(/"adjust" is not allowed on a text clip/);
    expect(() => run(d, patch("m1", { adjust: { dirBlur: 20 } }))).toThrow(/"adjust" is not allowed on an audio clip/);
    expect(() => run(d, patch("x1", { keyframes: { glow: [{ at: 0, value: 1 }] } }))).toThrow();
  });
  it("an expect guards one of them, and one never set counts as 0", () => {
    const guarded = patch("c1", { adjust: { glow: 0.4 } }, { adjust: { glow: 0, glowSpread: 0 } });
    const after = run(sampleDoc(), guarded).doc;
    expect(c1(after).adjust?.glow).toBe(0.4);
    expect(() => run(after, guarded)).toThrow();
    expect(() => run(after, patch("c1", { adjust: { dirBlurAngle: 90 } }, { adjust: { glow: 0.4, dirBlurAngle: 0 } }))).not.toThrow();
  });
  it("can be keyed, each in its own range, and travel between their keyframes", () => {
    const d = sampleDoc();
    expect(() => run(d, patch("c1", { keyframes: { glow: [{ at: 0, value: 1.5 }] } }))).toThrow(/glow keyframes must be in glow's own range/);
    expect(() => run(d, patch("c1", { keyframes: { dirBlur: [{ at: 0, value: 500 }] } }))).toThrow(/dirBlur/);
    expect(() => run(d, patch("c1", { keyframes: { dirBlurAngle: [{ at: 0, value: 200 }] } }))).toThrow(/dirBlurAngle/);
    const keyed = run(d, patch("c1", { adjust: { glowThreshold: 0.7 }, keyframes: { glow: [{ at: 0, value: 0 }, { at: 10, value: 1 }], dirBlurAngle: [{ at: 0, value: -180 }, { at: 10, value: 180 }], zoomBlur: [{ at: 0, value: 0.6 }, { at: 10, value: 0 }] } })).doc;
    const at = adjustAt(c1(keyed), c1(keyed).start + 5);
    expect(at.glow).toBeCloseTo(0.5);
    expect(at.dirBlurAngle).toBeCloseTo(0);
    expect(at.zoomBlur).toBeCloseTo(0.3);
    expect(at.glowThreshold).toBe(0.7);
    expect(at.glowSpread).toBe(0);
  });
  it("keep their keyframes in step through a split, as every keyed number does", () => {
    const d = run(sampleDoc(), patch("c1", { adjust: { glowSpread: 0.4 }, keyframes: { glow: [{ at: 0, value: 0 }, { at: 20, value: 1 }] } })).doc;
    const split = run(d, [{ op: "split_clip", clipId: "c1", at: c1(d).start + 8, newClipId: "c1b" }]).doc;
    const second = findClip(split, "c1b")!.clip as MediaClip;
    expect(second.adjust).toEqual({ glowSpread: 0.4 });
    expect(second.keyframes!.glow).toEqual([{ at: -8, value: 0 }, { at: 12, value: 1 }]);
    expect(adjustAt(second, second.start + 2).glow).toBeCloseTo(adjustAt(c1(d), c1(d).start + 10).glow);
  });
  it("are taken off together with the numbers that shape them", () => {
    expect(Object.keys(NO_STYLE)).toEqual([...STYLIZE_KEYS]);
    const set = run(sampleDoc(), patch("c1", { adjust: { brightness: 0.2, glow: 0.6, glowSpread: 0.5, glowThreshold: 0.7, dirBlur: 40, dirBlurAngle: 30, zoomBlur: 0.2 } })).doc;
    const off = run(set, patch("c1", { adjust: { ...NO_STYLE } })).doc;
    expect(c1(off).adjust).toMatchObject({ brightness: 0.2, glow: 0, glowSpread: 0, glowThreshold: 0, dirBlur: 0, dirBlurAngle: 0, zoomBlur: 0 });
    expect(Object.values(c1(off).adjust!).filter((v) => v !== 0)).toEqual([0.2]);
  });
  it("are listed for agents where they are set, each effect followed by the numbers that shape it", () => {
    const d = run(sampleDoc(), patch("c1", { adjust: { zoomBlur: 0.2, dirBlurAngle: -30, dirBlur: 40, glowThreshold: 0.7, glowSpread: 0.5, glow: 0.6, grain: 0.1 }, keyframes: { glow: [{ at: 0, value: 0 }, { at: 10, value: 0.6, ease: "ease_out" }] } })).doc;
    const said = describeDoc(d, { detail: true });
    expect(said).toContain('adjust={"grain":0.1,"glow":0.6,"glowSpread":0.5,"glowThreshold":0.7,"dirBlur":40,"dirBlurAngle":-30,"zoomBlur":0.2}');
    expect(said).toContain("kf.glow=0:0,10:0.6~ease_out");
    // A number that shapes an effect is in the document, so it is printed even while its effect is off.
    const shaped = run(sampleDoc(), patch("c1", { adjust: { glowSpread: 0.5 } })).doc;
    expect(describeDoc(shaped, { detail: true })).toContain('adjust={"glowSpread":0.5}');
  });
  it("show in the editor's fields in percent, pixels and degrees, and a keyed one is typed at the playhead", () => {
    const d = run(sampleDoc(), patch("c1", { adjust: { glow: 0.6, glowSpread: 0.25, glowThreshold: 0.7, dirBlur: 120, dirBlurAngle: -45, zoomBlur: 0.1 } })).doc;
    const shown = (doc: TimelineDoc, name: ClipField, playhead?: number) => clipFieldValue(c1(doc), name, fieldContext(doc, c1(doc), undefined, undefined, playhead));
    expect((["glow", "glowSpread", "glowThreshold", "dirBlur", "dirBlurAngle", "zoomBlur"] as const).map((name) => shown(d, name))).toEqual(["60", "25", "70", "120", "-45", "10"]);
    expect(shown(d, "glow")).toBe("60");
    expect(clipFieldValue(findClip(d, "x1")!.clip, "glow", fieldContext(d, findClip(d, "x1")!.clip))).toBe("");
    const typed = (doc: TimelineDoc, name: ClipField, raw: string, playhead?: number) => clipFieldOps(c1(doc), name, raw, fieldContext(doc, c1(doc), undefined, undefined, playhead));
    expect(typed(d, "glowThreshold", "55")).toEqual(patch("c1", { adjust: { glowThreshold: 0.55 } }));
    expect(typed(d, "dirBlurAngle", "270")).toEqual(patch("c1", { adjust: { dirBlurAngle: 180 } }));
    expect(typed(d, "dirBlur", "-5")).toEqual(patch("c1", { adjust: { dirBlur: 0 } }));
    expect(typed(d, "zoomBlur", "10")).toEqual([]);
    expect(typed(d, "glow", "bright")).toBeNull();
    expect(clipFieldOps(findClip(d, "x1")!.clip, "glow", "50", fieldContext(d, findClip(d, "x1")!.clip))).toBeNull();
    // Keyed: the field shows the value at the playhead, and typing sets a keyframe there.
    const keyed = run(d, patch("c1", { keyframes: { glowSpread: [{ at: 0, value: 0 }, { at: 10, value: 1 }] } })).doc;
    expect(shown(keyed, "glowSpread", c1(keyed).start + 5)).toBe("50");
    const after = run(keyed, typed(keyed, "glowSpread", "80", c1(keyed).start + 5)!).doc;
    expect(c1(after).keyframes!.glowSpread).toEqual([{ at: 0, value: 0 }, { at: 5, value: 0.8 }, { at: 10, value: 1 }]);
  });
  it("every written example is taken as it stands", () => {
    let d = everyKind();
    for (const [name, ops] of Object.entries(GLOW_EXAMPLES)) {
      expect(() => (d = run(d, ops).doc), name).not.toThrow();
    }
    expect(c1(d).adjust).toMatchObject({ glow: 0, glowSpread: 0, glowThreshold: 0, dirBlur: 0, dirBlurAngle: 0, zoomBlur: 0 });
    expect((findClip(d, "adj")!.clip as ColorClip).adjust).toEqual({ glow: 0.5, glowSpread: 0.8, glowThreshold: 0.65 });
    expect((findClip(d, "c2")!.clip as MediaClip).keyframes!.zoomBlur).toHaveLength(2);
  });
});

describe("a number that only shapes an effect", () => {
  const shaped = (adjust: Record<string, number>, keyframes?: Record<string, unknown>) => run(sampleDoc(), patch("c1", { adjust, ...(keyframes && { keyframes }) })).doc;

  it("alone is no effect: the picture counts as unchanged", () => {
    const alone: Record<string, number>[] = [{ glowSpread: 0.5 }, { glowThreshold: 0.7 }, { dirBlurAngle: 45 }, { glowSpread: 1, glowThreshold: 1, dirBlurAngle: -180 }];
    for (const adjust of alone) {
      const clip = c1(shaped(adjust));
      expect(isStyled(clip.adjust)).toBe(false);
      expect(sectionChanges(clip, "stylize")).toEqual([]);
    }
    expect(isStyled({ glow: 0.01 })).toBe(true);
    expect(isStyled({ dirBlur: 1 })).toBe(true);
    expect(isStyled({ zoomBlur: 0.5 })).toBe(true);
    expect(sectionChanges(c1(shaped({ glow: 0.3, glowSpread: 0.5 })), "stylize")).toEqual(["Effects"]);
    // It is still a number the document holds.
    expect(isAdjusted({ glowSpread: 0.5 })).toBe(true);
  });
  it("alone, or keyed alone, never makes an export need the graphics card", () => {
    expect(needsFinisher(shaped({ glowSpread: 0.5, glowThreshold: 0.7, dirBlurAngle: 45 }))).toBe(false);
    expect(needsFinisher(shaped({}, { glowSpread: [{ at: 0, value: 0 }, { at: 10, value: 1 }], dirBlurAngle: [{ at: 0, value: 90 }] }))).toBe(false);
    const keyedOnly = c1(shaped({}, { glowThreshold: [{ at: 0, value: 0.2 }, { at: 10, value: 0.9 }] }));
    expect(sectionChanges(keyedOnly, "stylize")).toEqual([]);
  });
  it("counts once its effect is on, at any moment", () => {
    expect(needsFinisher(shaped({ glow: 0.2 }))).toBe(true);
    expect(needsFinisher(shaped({ dirBlur: 12 }))).toBe(true);
    expect(needsFinisher(shaped({ zoomBlur: 0.1 }))).toBe(true);
    expect(needsFinisher(shaped({}, { glow: [{ at: 0, value: 0 }, { at: 10, value: 0.5 }] }))).toBe(true);
    expect(needsFinisher(shaped({}, { zoomBlur: [{ at: 0, value: 0 }, { at: 10, value: 0 }] }))).toBe(false);
    expect(needsFinisher(run(everyKind(), patch("adj", { adjust: { glow: 0.5 } })).doc)).toBe(true);
    expect(needsFinisher(run(everyKind(), patch("n1", { adjust: { dirBlur: 5 } })).doc)).toBe(true);
  });
});
