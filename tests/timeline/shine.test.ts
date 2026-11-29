import { describe, expect, it } from "vitest";
import { LIMITS } from "@/lib/limits";
import { DEFAULT_TRANSFORM, Shine, applyOps, describe as describeDoc, expandNests, prepareOps, type NestClip, type Op, type OpInput, type TextClip, type TimelineDoc } from "@/lib/timeline";
import { sampleDoc, text } from "../editor/fixtures";

// The sample project's x1 is "hi" on frames 0 to 60.
const x1 = (d: TimelineDoc) => d.tracks[1].clips[0] as TextClip;
const run = (d: TimelineDoc, ops: OpInput[]) => applyOps(d, prepareOps(ops));
const shine = (value: unknown, expect?: unknown): OpInput[] => [{ op: "update_clip", clipId: "x1", patch: { shine: value }, ...(expect !== undefined && { expect: { shine: expect } }) } as OpInput];
const roundTrip = (inverse: Op[]): Op[] => JSON.parse(JSON.stringify(inverse));
const ALL = { at: 10, frames: 20, every: 45, angle: -30, width: 0.4, color: "#ffe9a8", strength: 0.6 };

describe("a text's shine", () => {
  it("a text has none until it is given one, and it is one value: set whole, and taken off with null", () => {
    expect(x1(sampleDoc()).shine).toBeUndefined();
    const d = run(sampleDoc(), shine({ at: 0, frames: 15 })).doc;
    expect(x1(d).shine).toEqual({ at: 0, frames: 15 });
    const full = run(d, shine(ALL)).doc;
    expect(x1(full).shine).toEqual(ALL);
    // A new one leaves nothing of the old.
    expect(x1(run(full, shine({ at: 5, frames: 9 })).doc).shine).toEqual({ at: 5, frames: 9 });
    expect(x1(run(full, shine(null)).doc).shine).toBeNull();
  });

  it("the first one is undone to none through the stored undo, and redone", () => {
    const set = run(sampleDoc(), shine(ALL));
    expect(roundTrip(set.inverse)).toEqual([{ op: "update_clip", clipId: "x1", patch: { shine: null }, expect: { shine: ALL } }]);
    const undone = applyOps(set.doc, prepareOps(roundTrip(set.inverse)));
    expect(x1(undone.doc).shine).toBeNull();
    const redone = applyOps(undone.doc, prepareOps(roundTrip(undone.inverse)));
    expect(x1(redone.doc).shine).toEqual(ALL);
  });

  it("an expect guards the whole of it", () => {
    const d = run(sampleDoc(), shine(ALL)).doc;
    expect(x1(run(d, shine(null, ALL)).doc).shine).toBeNull();
    expect(() => run(d, shine(null, { ...ALL, at: 11 }))).toThrow();
    expect(() => run(d, shine(null, null))).toThrow();
    // A text that never had one holds none.
    expect(x1(run(sampleDoc(), shine({ at: 0, frames: 10 }, null)).doc).shine).toEqual({ at: 0, frames: 10 });
  });

  it("starts at any frame, before the clip too, and takes its other parts only in their ranges", () => {
    const ok = (value: Record<string, unknown>) => expect(() => run(sampleDoc(), shine({ at: 0, frames: 10, ...value }))).not.toThrow();
    const bad = (value: Record<string, unknown>, path: RegExp) => expect(() => run(sampleDoc(), shine({ at: 0, frames: 10, ...value }))).toThrow(path);
    ok({ at: -40 });
    ok({ at: 5000 });
    ok({ frames: 1 });
    ok({ frames: LIMITS.effectFramesMax });
    ok({ every: 10 });
    ok({ angle: -80 });
    ok({ angle: 80 });
    ok({ width: 0.02 });
    ok({ width: 1 });
    ok({ strength: 0 });
    ok({ strength: 1 });
    bad({ at: 1.5 }, /shine\.at/);
    bad({ frames: 0 }, /shine\.frames/);
    bad({ frames: LIMITS.effectFramesMax + 1 }, /shine\.frames/);
    bad({ every: 0 }, /shine\.every/);
    bad({ every: 12.5 }, /shine\.every/);
    bad({ angle: 81 }, /shine\.angle/);
    bad({ angle: -81 }, /shine\.angle/);
    bad({ width: 0.01 }, /shine\.width/);
    bad({ width: 1.1 }, /shine\.width/);
    bad({ color: "white" }, /shine\.color/);
    bad({ strength: 1.2 }, /shine\.strength/);
    bad({ speed: 2 }, /shine/);
    expect(() => run(sampleDoc(), shine({ frames: 10 }))).toThrow(/shine\.at/);
    expect(() => run(sampleDoc(), shine({ at: 0 }))).toThrow(/shine\.frames/);
    expect(() => run(sampleDoc(), shine(true))).toThrow(/shine/);
  });

  it("a crossing must be over before the next one starts", () => {
    expect(() => run(sampleDoc(), shine({ at: 0, frames: 20, every: 19 }))).toThrow(/shine.*every/);
    expect(Shine.safeParse({ at: 0, frames: 20, every: 20 }).success).toBe(true);
  });

  it("only a text takes one", () => {
    expect(() => run(sampleDoc(), [{ op: "update_clip", clipId: "c1", patch: { shine: { at: 0, frames: 10 } } }])).toThrow(/"shine" is not allowed on a video clip/);
    // The same for a clip added with one; a null says "none", which any clip may say.
    const video = { id: "c9", type: "video", assetId: "a", start: 200, duration: 30, in: 0, speed: 1, volume: 1, transform: { ...DEFAULT_TRANSFORM } };
    expect(() => applyOps(sampleDoc(), [{ op: "add_clip", trackId: "v1", clip: { ...video, shine: { at: 0, frames: 10 } } } as unknown as Op])).toThrow(/"shine" is not allowed on a video clip/);
    expect(() => applyOps(sampleDoc(), [{ op: "add_clip", trackId: "v1", clip: { ...video, shine: null } } as unknown as Op])).not.toThrow();
    const added = run(sampleDoc(), [{ op: "add_clip", trackId: "t1", clip: { ...text("x9", 200, 30), shine: { at: 3, frames: 10 } } } as OpInput]).doc;
    expect((added.tracks[1].clips[2] as TextClip).shine).toEqual({ at: 3, frames: 10 });
  });

  it("is listed for agents as an update_clip takes it, and not at all while a text has none", () => {
    expect(describeDoc(sampleDoc(), { detail: true })).not.toMatch(/shine/);
    const d = run(sampleDoc(), shine(ALL)).doc;
    expect(describeDoc(d, { detail: true })).toContain(` shine=${JSON.stringify(ALL)}`);
    expect(describeDoc(d)).toContain(` shine=${JSON.stringify(ALL)}`);
    expect(describeDoc(run(d, shine(null)).doc, { detail: true })).not.toMatch(/shine/);
  });
});

describe("a shine's start stays on the same moment of the text", () => {
  it("a start trim moves it against the trim, as it moves keyframes, and the undo moves it back", () => {
    const d = run(sampleDoc(), shine({ at: 20, frames: 10, every: 30 })).doc;
    const trimmed = run(d, [{ op: "trim_clip", clipId: "x1", edge: "start", to: 15 }]);
    expect(x1(trimmed.doc)).toMatchObject({ start: 15, duration: 45, shine: { at: 5, frames: 10, every: 30 } });
    const undone = applyOps(trimmed.doc, prepareOps(roundTrip(trimmed.inverse))).doc;
    expect(undone).toEqual(d);
    // An end trim leaves it alone.
    expect(x1(run(d, [{ op: "trim_clip", clipId: "x1", edge: "end", to: 40 }]).doc).shine).toEqual({ at: 20, frames: 10, every: 30 });
  });

  it("a split leaves it on both pieces, the right one's counted from its own start", () => {
    const d = run(sampleDoc(), shine({ at: 20, frames: 10, every: 30 })).doc;
    const split = run(d, [{ op: "split_clip", clipId: "x1", at: 25, newClipId: "x1b" }]);
    const [left, right] = split.doc.tracks[1].clips as TextClip[];
    expect(left.shine).toEqual({ at: 20, frames: 10, every: 30 });
    expect(right.shine).toEqual({ at: -5, frames: 10, every: 30 });
    expect(applyOps(split.doc, prepareOps(roundTrip(split.inverse))).doc).toEqual(d);
  });

  it("a text cut at the start of the part its nest plays has it moved with the cut", () => {
    const nest: NestClip = {
      id: "n1", type: "nest", start: 100, duration: 30, in: 12, volume: 1, transform: { ...DEFAULT_TRANSFORM },
      tracks: [{ id: "nt", kind: "text", name: "Text 1", muted: false, hidden: false, locked: false, clips: [text("x", 0, 60, { shine: { at: 20, frames: 10 } })] as never }],
    };
    const d = sampleDoc();
    d.tracks[0].clips = [...d.tracks[0].clips, nest];
    const [placed] = expandNests(d).tracks.find((t) => t.id === "n1/nt")!.clips as TextClip[];
    expect(placed).toMatchObject({ start: 100, duration: 30, shine: { at: 8, frames: 10 } });
  });
});
