import { describe, expect, it } from "vitest";
import { clipFieldOps, clipFieldValue, fieldContext } from "@/lib/editor/inspector-fields";
import { toggleKeyframeOps } from "@/lib/editor/keyframe-edit";
import { clearKeyframesOps, deleteKeyframeOps, editKeyframeOps, keyframeRows } from "@/lib/editor/keyframe-list";
import { ADJUST_KEYS, KEYFRAME_PROPS, applyOps, basePatch, describe as describeDoc, letterSpacingAt, prepareOps, propValue, textAt, widestSpacing, type Op, type OpInput, type TextClip, type TimelineDoc } from "@/lib/timeline";
import { sampleDoc } from "../editor/fixtures";

// The sample project's x1 is "hi" on frames 0 to 60; x2 sits at 90 to 120.
const x1 = (d: TimelineDoc) => d.tracks[1].clips[0] as TextClip;
const run = (d: TimelineDoc, ops: OpInput[]) => applyOps(d, prepareOps(ops));
const patch = (p: Record<string, unknown>, clipId = "x1", expect?: Record<string, unknown>): OpInput[] => [{ op: "update_clip", clipId, patch: p, ...(expect && { expect }) } as OpInput];
const roundTrip = (inverse: Op[]): Op[] => JSON.parse(JSON.stringify(inverse));
// Tight at the start, wide open a second later.
const OPEN = [{ at: 0, value: 0 }, { at: 30, value: 0.6 }];
const keyed = (list: unknown = OPEN, style: Record<string, unknown> = {}) => run(sampleDoc(), patch({ style, keyframes: { letterSpacing: list } })).doc;

describe("the room between a text's letters over time", () => {
  it("is a property a clip can key, after a picture's colours and before the crop's sides", () => {
    // Other properties may come to sit beside it there, so only its side of each is held to.
    const at = KEYFRAME_PROPS.indexOf("letterSpacing");
    expect(at).toBeGreaterThan(KEYFRAME_PROPS.indexOf(ADJUST_KEYS[ADJUST_KEYS.length - 1]));
    expect(at).toBeLessThan(KEYFRAME_PROPS.indexOf("cropLeft"));
    expect(KEYFRAME_PROPS.slice(-4)).toEqual(["cropLeft", "cropTop", "cropRight", "cropBottom"]);
  });

  it("travels between its keyframes, holds the nearest outside them, and is the style's own without any", () => {
    const clip = x1(keyed(OPEN, { letterSpacing: 0.1 }));
    expect(letterSpacingAt(clip, 0)).toBe(0);
    expect(letterSpacingAt(clip, 15)).toBeCloseTo(0.3);
    expect(letterSpacingAt(clip, 30)).toBe(0.6);
    expect(letterSpacingAt(clip, 55)).toBe(0.6);
    expect(propValue(clip, "letterSpacing", 15)).toBeCloseTo(0.3);
    const plain = x1(run(sampleDoc(), patch({ style: { letterSpacing: 0.1 } })).doc);
    expect(letterSpacingAt(plain, 15)).toBe(0.1);
    expect(letterSpacingAt(x1(sampleDoc()), 15)).toBe(0);
    // A clip that is not a text has none.
    expect(letterSpacingAt(sampleDoc().tracks[0].clips[0], 5)).toBe(0);
  });

  it("an ease and a hand-shaped curve shape it, as they shape any keyframe", () => {
    const eased = x1(keyed([{ at: 0, value: 0, ease: "ease_out" }, { at: 30, value: 0.6 }]));
    expect(letterSpacingAt(eased, 15)).toBeCloseTo(0.6 * (1 - 0.5 ** 3));
    const held = x1(keyed([{ at: 0, value: 0, ease: "hold" }, { at: 30, value: 0.6 }]));
    expect([letterSpacingAt(held, 29), letterSpacingAt(held, 30)]).toEqual([0, 0.6]);
  });

  it("gives the text as it stands at a frame, and the widest its keyframes reach", () => {
    const clip = x1(keyed());
    expect(textAt(clip, 15).style.letterSpacing).toBeCloseTo(0.3);
    expect(textAt(clip, 15).keyframes).toBe(clip.keyframes);
    expect(widestSpacing(clip)).toBe(0.6);
    expect(widestSpacing(x1(keyed([{ at: 0, value: 0.5 }, { at: 10, value: -0.1 }, { at: 20, value: 0.2 }])))).toBe(0.5);
    // A text whose spacing is not keyed is handed back as it is.
    const plain = x1(sampleDoc());
    expect(textAt(plain, 15)).toBe(plain);
    expect(widestSpacing(plain)).toBeNull();
    expect(widestSpacing(x1(keyed([])))).toBeNull();
  });

  it("the widest takes in how far a hand-shaped curve overshoots between two keyframes, and is never past the range", () => {
    // A curve that rises past its end: from 0 to 0.6, it reaches 0.6 times the curve's highest, 2.394, on the way.
    const over = x1(keyed([{ at: 0, value: 0, curve: [0.3, 3, 0.7, 3] }, { at: 60, value: 0.6 }]));
    expect(widestSpacing(over)).toBeCloseTo(1.436, 3);
    let most = -Infinity;
    for (let frame = 0; frame <= 60; frame++) most = Math.max(most, letterSpacingAt(over, frame));
    expect(most).toBeGreaterThan(1.4);
    expect(most).toBeLessThanOrEqual(widestSpacing(over)!);
    // Closing up, a curve that runs past its end goes tighter, so the widest is still the larger keyframe; one that
    // first runs back the other way opens out past where it started, to 0.5 + 0.3 × 1.394.
    expect(widestSpacing(x1(keyed([{ at: 0, value: 0.5, curve: [0.3, 3, 0.7, 3] }, { at: 60, value: 0.2 }])))).toBe(0.5);
    expect(widestSpacing(x1(keyed([{ at: 0, value: 0.5, curve: [0.3, -2, 0.7, -2] }, { at: 60, value: 0.2 }])))).toBeCloseTo(0.918, 3);
    // An ease never overshoots, and a hold's curve is not travelled.
    expect(widestSpacing(x1(keyed([{ at: 0, value: 0.1, ease: "ease_in_out" }, { at: 60, value: 0.4 }])))).toBe(0.4);
    expect(widestSpacing(x1(keyed([{ at: 0, value: 0.1, ease: "hold", curve: [0.3, 3, 0.7, 3] }, { at: 60, value: 0.4 }])))).toBe(0.4);
    // The editor's own handles reach 1.5: from 0.1 to 0.6 that is about 0.75 on the way.
    const handles = x1(keyed([{ at: 0, value: 0.1, curve: [0.2, 1.5, 0.8, 1.5] }, { at: 60, value: 0.6 }]));
    expect(widestSpacing(handles)).toBeGreaterThan(0.7);
    for (let frame = 0; frame <= 60; frame++) expect(letterSpacingAt(handles, frame)).toBeLessThanOrEqual(widestSpacing(handles)!);
  });

  it("a curve that overshoots is drawn no wider than 2 and no tighter than −0.2, the style's own range", () => {
    const wide = x1(keyed([{ at: 0, value: 0, curve: [0.2, 3, 0.8, 3] }, { at: 60, value: 2 }]));
    const tight = x1(keyed([{ at: 0, value: 0, curve: [0.2, -2, 0.8, -2] }, { at: 60, value: 0.5 }]));
    const spacings = (clip: TextClip) => Array.from({ length: 61 }, (_, frame) => letterSpacingAt(clip, frame));
    expect(Math.max(...spacings(wide))).toBe(2);
    expect(Math.min(...spacings(tight))).toBe(-0.2);
    expect(widestSpacing(wide)).toBe(2);
    expect(propValue(wide, "letterSpacing", 30)).toBe(2);
    expect(textAt(tight, 30).style.letterSpacing).toBe(-0.2);
  });

  it("stays in the style's own range, −0.2 to 2", () => {
    expect(() => keyed([{ at: 0, value: -0.2 }, { at: 10, value: 2 }])).not.toThrow();
    expect(() => keyed([{ at: 0, value: 2.1 }])).toThrow(/keyframes\.letterSpacing: letterSpacing keyframes must be between -0.2 and 2/);
    expect(() => keyed([{ at: 0, value: -0.3 }])).toThrow(/keyframes\.letterSpacing/);
    expect(() => keyed([{ at: 5, value: 0 }, { at: 5, value: 1 }])).toThrow(/keyframes must be in time order/);
  });

  it("only a text takes it", () => {
    expect(() => run(sampleDoc(), patch({ keyframes: { letterSpacing: OPEN } }, "c1"))).toThrow(/update_clip: only a text takes letterSpacing keyframes/);
    expect(() => applyOps(sampleDoc(), [{ op: "add_clip", trackId: "v1", clip: { ...sampleDoc().tracks[0].clips[0], id: "c9", start: 200, keyframes: { letterSpacing: OPEN } } } as Op])).toThrow(/only a text takes letterSpacing keyframes/);
    // An empty list is no keyframes, on any clip.
    expect(() => run(sampleDoc(), patch({ keyframes: { letterSpacing: [] } }, "c1"))).not.toThrow();
  });

  it("the first keyframes are undone to none through the stored undo, and redone", () => {
    const set = run(sampleDoc(), patch({ keyframes: { letterSpacing: OPEN } }));
    expect(roundTrip(set.inverse)).toEqual([{ op: "update_clip", clipId: "x1", patch: { keyframes: { letterSpacing: [] } }, expect: { keyframes: { letterSpacing: OPEN } } }]);
    const undone = applyOps(set.doc, prepareOps(roundTrip(set.inverse)));
    expect(x1(undone.doc).keyframes!.letterSpacing).toEqual([]);
    expect(letterSpacingAt(x1(undone.doc), 15)).toBe(0);
    const redone = applyOps(undone.doc, prepareOps(roundTrip(undone.inverse)));
    expect(x1(redone.doc).keyframes!.letterSpacing).toEqual(OPEN);
  });

  it("an expect guards its list, and one never set holds an empty one", () => {
    const d = keyed();
    expect(() => run(d, patch({ keyframes: { letterSpacing: [] } }, "x1", { keyframes: { letterSpacing: OPEN } }))).not.toThrow();
    expect(() => run(d, patch({ keyframes: { letterSpacing: [] } }, "x1", { keyframes: { letterSpacing: [{ at: 0, value: 0.1 }] } }))).toThrow();
    expect(() => run(sampleDoc(), patch({ keyframes: { letterSpacing: OPEN } }, "x1", { keyframes: { letterSpacing: [] } }))).not.toThrow();
  });

  it("moves with a start trim and carries on across a split, as every keyframe does", () => {
    const trimmed = x1(run(keyed(), [{ op: "trim_clip", clipId: "x1", edge: "start", to: 10 }]).doc);
    expect(trimmed.keyframes!.letterSpacing!.map((k) => k.at)).toEqual([-10, 20]);
    expect(letterSpacingAt(trimmed, 15)).toBeCloseTo(0.3);
    const split = run(keyed(), [{ op: "split_clip", clipId: "x1", at: 15, newClipId: "x1b" }]).doc;
    const right = split.tracks[1].clips[1] as TextClip;
    expect(right.keyframes!.letterSpacing!.map((k) => k.at)).toEqual([-15, 15]);
    expect(letterSpacingAt(right, 15)).toBeCloseTo(0.3);
  });

  it("is listed for agents as every keyframed property is", () => {
    expect(describeDoc(keyed(), { detail: true })).toContain(" kf.letterSpacing=0:0,30:0.6");
    expect(describeDoc(keyed())).toContain(" kf=letterSpacing");
  });
});

describe("keying the room between letters from the editor", () => {
  it("a keyframe added at a frame takes the spacing shown there, and the last one removed leaves it on the style", () => {
    const d = run(sampleDoc(), patch({ style: { letterSpacing: 0.2 } })).doc;
    const added = run(d, toggleKeyframeOps(x1(d), "letterSpacing", 12)).doc;
    expect(x1(added).keyframes!.letterSpacing).toEqual([{ at: 12, value: 0.2 }]);
    const wide = run(added, patch({ keyframes: { letterSpacing: [{ at: 12, value: 0.5 }] } })).doc;
    const removed = run(wide, toggleKeyframeOps(x1(wide), "letterSpacing", 12)).doc;
    expect(x1(removed).keyframes!.letterSpacing).toEqual([]);
    expect(x1(removed).style.letterSpacing).toBe(0.5);
    expect(basePatch(x1(d), "letterSpacing", 0.4)).toEqual({ style: { letterSpacing: 0.4 } });
  });

  it("the Letter spacing field shows it at the playhead and keys it there, in percent", () => {
    const d = keyed();
    const ctx = (playhead: number) => fieldContext(d, x1(d), undefined, null, playhead);
    expect(clipFieldValue(x1(d), "letterSpacing", ctx(0))).toBe("0");
    expect(clipFieldValue(x1(d), "letterSpacing", ctx(15))).toBe("30");
    expect(clipFieldValue(x1(d), "letterSpacing", ctx(45))).toBe("60");
    const ops = clipFieldOps(x1(d), "letterSpacing", "45", ctx(15))!;
    expect(ops).toEqual([{ op: "update_clip", clipId: "x1", patch: { keyframes: { letterSpacing: [{ at: 0, value: 0 }, { at: 15, value: 0.45 }, { at: 30, value: 0.6 }] } } }]);
    // The value shown there changes nothing; one out of range is brought back in.
    expect(clipFieldOps(x1(d), "letterSpacing", "30", ctx(15))).toEqual([]);
    const keys = (ops: OpInput[] | null) => (ops![0] as unknown as { patch: { keyframes: { letterSpacing: { at: number; value: number }[] } } }).patch.keyframes.letterSpacing;
    expect(keys(clipFieldOps(x1(d), "letterSpacing", "900", ctx(30)))[1].value).toBe(2);
    expect(clipFieldOps(x1(d), "letterSpacing", "wide", ctx(15))).toBeNull();
    // With the playhead off the clip, it is keyed at the clip's nearest frame.
    expect(keys(clipFieldOps(x1(d), "letterSpacing", "10", ctx(500))).map((k) => k.at)).toEqual([0, 30, 59]);
  });

  it("the text's Width is measured with the room it has at the playhead", () => {
    const d = keyed();
    // A character is half the font size wide, plus the room after it.
    const sizer = { source: () => null, measure: (clip: TextClip, s: string) => s.length * (clip.style.fontSize / 2 + (clip.style.letterSpacing ?? 0) * clip.style.fontSize) };
    const width = (playhead: number) => fieldContext(d, x1(d), undefined, sizer, playhead).box!.width;
    // "hi" at 64 px: 64 wide with no room; with 0.3 of a font size after each letter, 102.4 less the room after the last.
    expect(width(0)).toBeCloseTo(64);
    expect(width(15)).toBeCloseTo(83.2);
    expect(width(30)).toBeCloseTo(102.4);
  });

  it("a text whose spacing is not keyed still sets its style", () => {
    const d = sampleDoc();
    expect(clipFieldOps(x1(d), "letterSpacing", "25", fieldContext(d, x1(d), undefined, null, 15))).toEqual([{ op: "update_clip", clipId: "x1", patch: { style: { letterSpacing: 0.25 } } }]);
    expect(clipFieldValue(x1(d), "letterSpacing", fieldContext(d, x1(d)))).toBe("0");
  });

  it("the Effects tab lists its keyframes, and edits, deletes and clears them", () => {
    const d = keyed();
    expect(keyframeRows(x1(d))).toEqual([{ prop: "letterSpacing", keyframes: OPEN }]);
    const edited = run(d, editKeyframeOps(x1(d), "letterSpacing", 30, { value: 1 })).doc;
    expect(x1(edited).keyframes!.letterSpacing).toEqual([{ at: 0, value: 0 }, { at: 30, value: 1 }]);
    const one = run(d, deleteKeyframeOps(x1(d), "letterSpacing", 0)).doc;
    expect(x1(one).keyframes!.letterSpacing).toEqual([{ at: 30, value: 0.6 }]);
    // The last one deleted leaves what it showed on the style.
    const none = run(one, deleteKeyframeOps(x1(one), "letterSpacing", 30)).doc;
    expect(x1(none)).toMatchObject({ keyframes: { letterSpacing: [] }, style: { letterSpacing: 0.6 } });
    // Clear keeps what the clip's first frame shows.
    const cleared = run(d, clearKeyframesOps(x1(d), "letterSpacing")).doc;
    expect(x1(cleared)).toMatchObject({ keyframes: { letterSpacing: [] }, style: { letterSpacing: 0 } });
  });
});
