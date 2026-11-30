import { describe, expect, it } from "vitest";
import { toggleKeyframe } from "@/lib/editor/actions";
import { MASK_START, clipFieldOps, clipFieldValue, fieldContext, type ClipField } from "@/lib/editor/inspector-fields";
import { sectionChanges } from "@/lib/editor/inspector-folds";
import { toggleKeyframeOps, writeMaskOps } from "@/lib/editor/keyframe-edit";
import { clearKeyframesOps, deleteKeyframeOps } from "@/lib/editor/keyframe-list";
import { findClip } from "@/lib/editor/store";
import { drawFrame, type Ctx2D, type LayerUse, type ResolvedSource } from "@/lib/render/compositor";
import {
  ADJUST_KEYS, DEFAULT_TRANSFORM, KEYFRAME_PROPS, MASK_PROPS, applyOps, basePatch, describe as describeDoc, effectiveTransform, isMaskProp, maskAt, nestTracks, prepareOps, propValue,
  type ColorClip, type MediaClip, type NestClip, type OpInput, type TimelineDoc,
} from "@/lib/timeline";
import { placedTracks } from "@/lib/timeline/nest";
import { makeStore, sampleDoc, video } from "../editor/fixtures";
import { docWithCaptions } from "../helpers/docs";
import { fakeCtx, type Call } from "../render/fake-ctx";

const c1 = (d: TimelineDoc) => findClip(d, "c1")!.clip as MediaClip;
const run = (d: TimelineDoc, ops: OpInput[]) => applyOps(d, prepareOps(ops));
const patch = (clipId: string, p: Record<string, unknown>): OpInput[] => [{ op: "update_clip", clipId, patch: p }];
const MASK = { shape: "ellipse" as const, x: 0.5, y: 0.25, width: 0.5, height: 0.25, feather: 0.2 };
// The sample project with a mask on c1, and these keyframes on it.
const keyed = (keyframes: Record<string, unknown>, mask: Record<string, unknown> | null = MASK) => run(sampleDoc(), patch("c1", { mask, keyframes })).doc;
const SLIDE = { maskX: [{ at: 0, value: 0.2 }, { at: 20, value: 0.8 }] };
const ADJUSTMENT = { id: "adj", type: "adjustment" as const, start: 0, duration: 30, transform: { ...DEFAULT_TRANSFORM } };
const NEST: NestClip = {
  id: "n1", type: "nest", start: 60, duration: 30, in: 0, volume: 1, transform: { ...DEFAULT_TRANSFORM },
  tracks: [{ id: "v1", kind: "video", name: "Video 1", muted: false, hidden: false, locked: false, clips: [video("a", 0, 30)] as never }],
};
// The sample project with an adjustment layer over c1, a nest after c2, a shape, a sound and an empty picture slot.
function everyKind(): TimelineDoc {
  const d = sampleDoc();
  d.tracks[3].clips = [video("m1", 0, 30, { type: "audio" })];
  return run(d, [
    { op: "add_track", track: { id: "o1", kind: "overlay", name: "Overlay 1" }, index: 1 },
    { op: "add_clip", trackId: "o1", clip: ADJUSTMENT },
    { op: "add_clip", trackId: "o1", clip: { id: "slot", type: "placeholder", start: 40, duration: 20, transform: { ...DEFAULT_TRANSFORM }, accepts: "visual", slot: { name: "b_roll" } } },
    { op: "add_clip", trackId: "v1", clip: NEST },
    { op: "add_track", track: { id: "s1", kind: "shape", name: "Shapes 1" } },
    { op: "add_clip", trackId: "s1", clip: { id: "box", type: "shape", start: 0, duration: 30, transform: { ...DEFAULT_TRANSFORM }, shape: "rect", width: 0.2, height: 0.2, stroke: "#ffffff", strokeWidth: 4, dash: "solid" } },
  ]).doc;
}

describe("a mask that moves over a clip", () => {
  it("its middle and its size are four properties a clip can key, after the colours and before the crop's sides", () => {
    expect(MASK_PROPS).toEqual(["maskX", "maskY", "maskWidth", "maskHeight"]);
    // Together, somewhere after the last colour key and before the first side of the crop.
    const at = KEYFRAME_PROPS.indexOf("maskX");
    expect(KEYFRAME_PROPS.slice(at, at + 4)).toEqual(MASK_PROPS);
    expect(at).toBeGreaterThan(KEYFRAME_PROPS.indexOf(ADJUST_KEYS[ADJUST_KEYS.length - 1]));
    expect(at + 4).toBeLessThanOrEqual(KEYFRAME_PROPS.indexOf("cropLeft"));
    expect([...MASK_PROPS.map(isMaskProp), isMaskProp("x"), isMaskProp("cropLeft"), isMaskProp("blur")]).toEqual([true, true, true, true, false, false, false]);
  });
  it("is the clip's mask with its keyed parts at their value at the frame, travelling between keyframes and holding outside them", () => {
    const clip = c1(keyed({ maskX: [{ at: 0, value: 0.2 }, { at: 20, value: 0.8 }], maskHeight: [{ at: 5, value: 0.5, ease: "hold" }, { at: 8, value: 1 }] }));
    const at = (frame: number) => maskAt(clip, clip.start + frame)!;
    expect(at(10)).toEqual({ ...MASK, x: 0.5, height: 1 });
    expect(at(5)).toEqual({ ...MASK, x: expect.closeTo(0.35, 9), height: 0.5 });
    expect([at(-3).x, at(40).x]).toEqual([0.2, 0.8]);
    expect([at(0).height, at(7).height, at(8).height]).toEqual([0.5, 0.5, 1]);
    // A part that is not keyed is the mask's own, and so are its shape, soft edge and Invert.
    expect([at(10).y, at(10).width, at(10).shape, at(10).feather]).toEqual([0.25, 0.5, "ellipse", 0.2]);
    expect(propValue(clip, "maskX", clip.start + 10)).toBe(0.5);
    expect(propValue(clip, "maskY", clip.start + 10)).toBe(0.25);
    // Its keyframes never move the clip itself.
    expect(effectiveTransform(clip, clip.start + 10)).toBe(clip.transform);
  });
  it("hands back the clip's own mask when none of it is keyed, and is nothing on a clip with no mask, keyed or not", () => {
    const plain = c1(run(sampleDoc(), patch("c1", { mask: MASK })).doc);
    expect(maskAt(plain, 5)).toBe(plain.mask);
    expect(maskAt(c1(sampleDoc()), 5)).toBeNull();
    const off = c1(keyed(SLIDE, null));
    expect(off.keyframes!.maskX).toHaveLength(2);
    expect(maskAt(off, 5)).toBeNull();
    // With no mask to read, a keyed part reads as a mask over the whole picture would.
    expect(MASK_PROPS.map((prop) => propValue(c1(sampleDoc()), prop, 5))).toEqual([0.5, 0.5, 1, 1]);
    expect(maskAt(findClip(sampleDoc(), "x1")!.clip, 5)).toBeNull();
  });
  it("a hand-shaped curve that overshoots never takes it past what a mask may be", () => {
    const clip = c1(keyed({ maskWidth: [{ at: 0, value: 0.01, curve: [0.3, -2, 0.6, 1] }, { at: 20, value: 0.5 }], maskX: [{ at: 0, value: 2, curve: [0.3, -2, 0.6, 1] }, { at: 20, value: 1 }] }));
    const early = maskAt(clip, clip.start + 3)!;
    expect(early.width).toBe(0.01);
    expect(early.x).toBe(2);
  });
  it("stays in the mask's own range", () => {
    const d = run(sampleDoc(), patch("c1", { mask: MASK })).doc;
    const set = (keyframes: Record<string, unknown>) => run(d, patch("c1", { keyframes }));
    expect(() => set({ maskX: [{ at: 0, value: 2.5 }] })).toThrow(/maskX keyframes must be between -1 and 2/);
    expect(() => set({ maskY: [{ at: 0, value: -1.01 }] })).toThrow(/maskY keyframes must be between -1 and 2/);
    expect(() => set({ maskWidth: [{ at: 0, value: 0 }] })).toThrow(/maskWidth keyframes must be between 0.01 and 3/);
    expect(() => set({ maskHeight: [{ at: 0, value: 3.5 }] })).toThrow(/maskHeight keyframes must be between 0.01 and 3/);
    expect(() => set({ maskX: [{ at: 0, value: -1 }, { at: 9, value: 2 }], maskY: [{ at: 0, value: 2 }], maskWidth: [{ at: 0, value: 0.01 }], maskHeight: [{ at: 0, value: 3 }] })).not.toThrow();
    expect(() => set({ maskX: Array.from({ length: 101 }, (_, at) => ({ at, value: 0.5 })) })).toThrow();
    expect(() => set({ maskX: [{ at: 5, value: 0.5 }, { at: 5, value: 0.6 }] })).toThrow(/time order/);
  });
  it("is taken by every clip that takes a mask, and the slot a picture will fill, and by nothing else", () => {
    const d = everyKind();
    for (const id of ["c1", "adj", "n1", "slot"]) expect(() => run(d, patch(id, { keyframes: SLIDE })), id).not.toThrow();
    expect(() => run(d, patch("x1", { keyframes: SLIDE }))).toThrow(/update_clip: only a video, an image, a nest or an adjustment layer takes maskX keyframes/);
    expect(() => run(d, patch("box", { keyframes: { maskHeight: [{ at: 0, value: 0.5 }] } }))).toThrow(/takes maskHeight keyframes/);
    expect(() => run(d, patch("m1", { keyframes: SLIDE }))).toThrow(/takes maskX keyframes/);
    // An adjustment layer still takes none that would move it.
    expect(() => run(d, patch("adj", { keyframes: { x: [{ at: 0, value: 0.5 }] } }))).toThrow(/an adjustment layer takes only opacity, colour and mask keyframes/);
    // On a new clip too, also inside a nest.
    const add = (clip: Record<string, unknown>): OpInput[] => [{ op: "add_clip", trackId: "t1", clip: clip as never }];
    expect(() => run(d, add({ ...findClip(d, "x1")!.clip, id: "x9", start: 200, keyframes: SLIDE }))).toThrow(/add_clip: only a video, an image, a nest or an adjustment layer takes maskX keyframes/);
  });
  it("is undone to not keyed through its stored undo, set again by the redo, and guarded by an expect", () => {
    const before = run(sampleDoc(), patch("c1", { mask: MASK })).doc;
    const set = run(before, patch("c1", { keyframes: SLIDE }));
    expect(c1(set.doc).keyframes).toEqual(SLIDE);
    const undo = applyOps(set.doc, prepareOps(JSON.parse(JSON.stringify(set.inverse))));
    expect(c1(undo.doc).keyframes).toEqual({ maskX: [] });
    expect(maskAt(c1(undo.doc), 10)).toEqual(MASK);
    const redo = applyOps(undo.doc, prepareOps(JSON.parse(JSON.stringify(undo.inverse))));
    expect(c1(redo.doc).keyframes).toEqual(SLIDE);
    const guarded: OpInput[] = [{ op: "update_clip", clipId: "c1", patch: { keyframes: { maskX: [{ at: 0, value: 0.4 }] } }, expect: { keyframes: SLIDE } }];
    expect(c1(run(set.doc, guarded).doc).keyframes!.maskX).toEqual([{ at: 0, value: 0.4 }]);
    expect(() => run(before, guarded)).toThrow();
  });
  it("moves with a trim from the start, is split onto both pieces, and is cut with its clip inside a nest", () => {
    const d = keyed(SLIDE);
    const start = c1(d).start;
    const trimmed = run(d, [{ op: "trim_clip", clipId: "c1", edge: "start", to: start + 4 }]).doc;
    expect(c1(trimmed).keyframes!.maskX).toEqual([{ at: -4, value: 0.2 }, { at: 16, value: 0.8 }]);
    expect(maskAt(c1(trimmed), start + 10)!.x).toBe(0.5); // the same frame has the mask where it was
    const split = run(d, [{ op: "split_clip", clipId: "c1", at: start + 10, newClipId: "c1b" }]).doc;
    const right = findClip(split, "c1b")!.clip as MediaClip;
    expect(right.keyframes!.maskX).toEqual([{ at: -10, value: 0.2 }, { at: 10, value: 0.8 }]);
    expect([right.mask, maskAt(right, start + 10)!.x, maskAt(c1(split), start + 5)!.x]).toEqual([MASK, 0.5, expect.closeTo(0.35, 9)]);
    const nest: NestClip = { ...NEST, in: 10, duration: 20, tracks: [{ ...NEST.tracks[0], clips: [video("a", 0, 30, { mask: MASK, keyframes: SLIDE })] as never }] };
    expect(nestTracks(nest)[0].clips[0]).toMatchObject({ keyframes: SLIDE });
    const inside = placedTracks(nest)[0].clips[0] as MediaClip;
    expect(inside.keyframes!.maskX).toEqual([{ at: -10, value: 0.2 }, { at: 10, value: 0.8 }]);
    expect(maskAt(inside, nest.start)!.x).toBe(0.5);
  });
  it("is listed for agents, each list as a patch takes it", () => {
    const d = keyed({ maskX: [{ at: 0, value: 0.2 }, { at: 20, value: 0.8, ease: "ease_out" }], maskWidth: [{ at: 0, value: 0.25 }] });
    const told = describeDoc(d, { detail: true });
    expect(told).toContain(`mask=${JSON.stringify(MASK)}`);
    expect(told).toContain("kf.maskX=0:0.2,20:0.8~ease_out kf.maskWidth=0:0.25");
    expect(describeDoc(d)).toContain("kf=maskX,maskWidth");
    expect(describeDoc(sampleDoc(), { detail: true })).not.toContain("kf.mask");
  });
});

describe("keying a mask from the editor", () => {
  const ctx = (d: TimelineDoc, playhead?: number) => fieldContext(d, c1(d), undefined, null, playhead);
  const field = (d: TimelineDoc, name: ClipField, raw: string, playhead?: number) => clipFieldOps(c1(d), name, raw, ctx(d, playhead));
  const shown = (d: TimelineDoc, name: ClipField, playhead?: number) => clipFieldValue(c1(d), name, ctx(d, playhead));

  it("the diamond adds a keyframe with the value shown, and taking the last one off keeps that value in the mask, sent whole", () => {
    const d = run(sampleDoc(), patch("c1", { mask: MASK })).doc;
    const start = c1(d).start;
    const added = run(d, toggleKeyframeOps(c1(d), "maskX", start + 3)).doc;
    expect(c1(added).keyframes).toEqual({ maskX: [{ at: 3, value: 0.5 }] });
    const moved = run(added, patch("c1", { keyframes: { maskX: [{ at: 3, value: 0.7 }] } })).doc;
    const removed = run(moved, toggleKeyframeOps(c1(moved), "maskX", start + 3)).doc;
    expect(c1(removed).keyframes).toEqual({ maskX: [] });
    expect(c1(removed).mask).toEqual({ ...MASK, x: 0.7 });
    expect(basePatch(c1(d), "maskWidth", 0.3)).toEqual({ mask: { ...MASK, width: 0.3 } });
    // With no mask there is nothing to keep the value in.
    expect(basePatch(c1(sampleDoc()), "maskWidth", 0.3)).toEqual({});
    expect(c1(run(moved, deleteKeyframeOps(c1(moved), "maskX", 3)).doc).mask).toEqual({ ...MASK, x: 0.7 });
    const slid = keyed(SLIDE);
    const cleared = c1(run(slid, clearKeyframesOps(c1(slid), "maskX")).doc);
    expect([cleared.keyframes, cleared.mask]).toEqual([{ maskX: [] }, { ...MASK, x: 0.2 }]);
  });
  it("the diamond does nothing on a clip whose mask is off", () => {
    const store = makeStore();
    toggleKeyframe(store, "c1", "maskX");
    toggleKeyframe(store, "x1", "maskX");
    expect(store.getState().queue).toEqual([]);
    store.getState().edit(patch("c1", { mask: MASK }), "mask");
    toggleKeyframe(store, "c1", "maskX");
    expect(c1(store.getState().doc).keyframes).toEqual({ maskX: [{ at: 0, value: 0.5 }] });
  });
  it("a keyed field shows the value at the playhead and types a keyframe there, and one not keyed sets the mask as before", () => {
    const d = keyed(SLIDE);
    const start = c1(d).start;
    expect([shown(d, "maskX", start + 10), shown(d, "maskX", start + 500), shown(d, "maskY", start + 10)]).toEqual(["50", "80", "25"]);
    expect(shown(d, "maskX")).toBe("50"); // with no playhead given, the mask's own
    expect(field(d, "maskX", "50", start + 10)).toEqual([]);
    expect(field(d, "maskX", "30", start + 10)).toEqual(patch("c1", { keyframes: { maskX: [{ at: 0, value: 0.2 }, { at: 10, value: 0.3 }, { at: 20, value: 0.8 }] } }));
    expect(field(d, "maskX", "900", start + 10)).toEqual(patch("c1", { keyframes: { maskX: [{ at: 0, value: 0.2 }, { at: 10, value: 2 }, { at: 20, value: 0.8 }] } }));
    expect(field(d, "maskY", "30", start + 10)).toEqual(patch("c1", { mask: { ...MASK, y: 0.3 } }));
    expect(field(d, "maskFeather", "30", start + 10)).toEqual(patch("c1", { mask: { ...MASK, feather: 0.3 } }));
    for (const ops of [field(d, "maskX", "30", start + 10), field(d, "maskY", "30", start + 10)]) expect(() => run(d, ops!)).not.toThrow();
    expect(writeMaskOps(c1(d) as ColorClip, start + 20, "maskX", 0.4)).toEqual(patch("c1", { keyframes: { maskX: [{ at: 0, value: 0.2 }, { at: 20, value: 0.4 }] } }));
    expect(writeMaskOps(c1(d) as ColorClip, start + 20, "maskHeight", 0.4)).toEqual(patch("c1", { mask: { ...MASK, height: 0.4 } }));
  });
  it("turning the mask off takes its keyframes with it, in one change that one undo brings back", () => {
    const d = keyed({ ...SLIDE, maskWidth: [{ at: 0, value: 0.3 }], opacity: [{ at: 0, value: 1 }] });
    const off = field(d, "mask", "off")!;
    expect(off).toEqual(patch("c1", { mask: null, keyframes: { maskX: [], maskWidth: [] } }));
    const done = run(d, off);
    expect(c1(done.doc)).toMatchObject({ mask: null, keyframes: { maskX: [], maskWidth: [], opacity: [{ at: 0, value: 1 }] } });
    const back = c1(applyOps(done.doc, prepareOps(JSON.parse(JSON.stringify(done.inverse)))).doc);
    expect([back.mask, back.keyframes!.maskX, back.keyframes!.maskWidth]).toEqual([MASK, SLIDE.maskX, [{ at: 0, value: 0.3 }]]);
    // A mask with nothing keyed is turned off as before.
    const plain = run(sampleDoc(), patch("c1", { mask: MASK_START })).doc;
    expect(field(plain, "mask", "off")).toEqual(patch("c1", { mask: null }));
  });
  it("a folded Mask section says its keyframes are a change too", () => {
    expect(sectionChanges(c1(keyed(SLIDE)), "mask")).toEqual(["Mask", "Keyframes"]);
    expect(sectionChanges(c1(run(sampleDoc(), patch("c1", { mask: MASK })).doc), "mask")).toEqual(["Mask"]);
    expect(sectionChanges(c1(keyed(SLIDE, null)), "mask")).toEqual([]);
  });
});

describe("drawing a mask that moves", () => {
  const PICTURE: ResolvedSource = { image: { tag: "frame" } as unknown as CanvasImageSource, width: 1080, height: 1920 };
  function layersAt(d: TimelineDoc, frame: number) {
    const { ctx } = fakeCtx();
    (ctx as unknown as { canvas: unknown }).canvas = { width: 1080, height: 1920 };
    const layers = new Map<LayerUse, { ctx: Ctx2D; calls: Call[] }>();
    drawFrame(ctx, d, frame, {
      resolveSource: () => PICTURE,
      finish: null,
      makeLayer: (_w, _h, use) => {
        if (!layers.has(use)) {
          const made = fakeCtx();
          (made.ctx as unknown as { canvas: unknown }).canvas = { width: 1080, height: 1920, use };
          made.calls.length = 0;
          layers.set(use, made);
        }
        return layers.get(use)!.ctx;
      },
    });
    return layers;
  }
  const shapeAt = (d: TimelineDoc, frame: number) => layersAt(d, frame).get("mask")?.calls.find(([name]) => name === "ellipse" || name === "rect");
  const BOX = { shape: "rect" as const, x: 0.5, y: 0.5, width: 0.5, height: 0.5, feather: 0 };

  it("a picture's mask is cut where and as large as it is at the frame being drawn", () => {
    const d = docWithCaptions("short_9x16");
    d.tracks[0].clips = [video("c", 0, 30, { mask: MASK, keyframes: { maskX: [{ at: 0, value: 0.25 }, { at: 20, value: 0.75 }], maskWidth: [{ at: 0, value: 0.5 }, { at: 20, value: 1 }] } })];
    // The ellipse's middle across, in the clip's own pixels: 1080 × x − 540. Its half width: 1080 × width / 2.
    expect(shapeAt(d, 0)).toEqual(["ellipse", -270, -480, 270, 240, 0, 0, Math.PI * 2]);
    expect(shapeAt(d, 10)).toEqual(["ellipse", 0, -480, 405, 240, 0, 0, Math.PI * 2]);
    expect(shapeAt(d, 25)).toEqual(["ellipse", 270, -480, 540, 240, 0, 0, Math.PI * 2]);
    // Its soft edge is a share of its shorter side at that frame.
    const blurAt = (frame: number) => layersAt(d, frame).get("mask")!.calls.find(([name, value]) => name === "set filter" && String(value).startsWith("blur"))?.[1];
    expect([blurAt(0), blurAt(25)]).toEqual(["blur(48px)", "blur(48px)"]);
  });
  it("a clip that starts later counts its keyframes from its own start", () => {
    const d = docWithCaptions("short_9x16");
    d.tracks[0].clips = [video("c", 40, 30, { mask: BOX, keyframes: { maskY: [{ at: 0, value: 0.25 }, { at: 20, value: 0.75 }] } })];
    expect(shapeAt(d, 50)).toEqual(["rect", -270, -480, 540, 960]);
    expect(shapeAt(d, 40)).toEqual(["rect", -270, -960, 540, 960]);
  });
  it("an adjustment layer's mask moves over the frame, and a nest's over the nest", () => {
    const d = docWithCaptions("short_9x16");
    d.tracks[0].clips = [video("c", 0, 30)];
    d.tracks.splice(1, 0, { id: "o1", kind: "overlay", name: "Overlay 1", muted: false, hidden: false, locked: false, clips: [{ ...ADJUSTMENT, adjust: { blur: 20 }, mask: BOX, keyframes: { maskX: [{ at: 0, value: 0.25 }, { at: 20, value: 0.75 }] } }] });
    expect(shapeAt(d, 0)).toEqual(["rect", 0, 480, 540, 960]);
    expect(shapeAt(d, 20)).toEqual(["rect", 540, 480, 540, 960]);
    const nested = docWithCaptions("short_9x16");
    nested.tracks[0].clips = [{ ...NEST, start: 0, mask: BOX, keyframes: { maskHeight: [{ at: 0, value: 0.5 }, { at: 20, value: 1 }] } }];
    expect(shapeAt(nested, 0)).toEqual(["rect", -270, -480, 540, 960]);
    expect(shapeAt(nested, 20)).toEqual(["rect", -270, -960, 540, 1920]);
  });
  it("keyframes on a clip with no mask draw nothing more: the picture goes straight to the frame", () => {
    const d = docWithCaptions("short_9x16");
    d.tracks[0].clips = [video("c", 0, 30, { keyframes: { maskX: [{ at: 0, value: 0.25 }, { at: 20, value: 0.75 }] } })];
    expect(layersAt(d, 10).size).toBe(0);
  });
});
