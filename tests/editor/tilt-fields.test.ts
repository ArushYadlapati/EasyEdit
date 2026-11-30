import { describe, expect, it } from "vitest";
import { summarizeOps } from "@/lib/editor/activity";
import { clipFieldOps, clipFieldValue, FIELD_LABEL, showsTiltEye, takesTilt, type FieldContext } from "@/lib/editor/inspector-fields";
import { sectionChanges } from "@/lib/editor/inspector-folds";
import { toggleKeyframeOps, writeTiltOps } from "@/lib/editor/keyframe-edit";
import { clearKeyframesOps, deleteKeyframeOps } from "@/lib/editor/keyframe-list";
import { searchFeatures, searchItems, type SearchInput } from "@/lib/editor/search";
import { applyOps, prepareOps, DEFAULT_TRANSFORM, describe as listing, type Clip, type Op, type OpInput } from "@/lib/timeline";
import { sampleDoc, text, video } from "./fixtures";

const ctx: FieldContext = { fps: 30, frame: { width: 1080, height: 1920 }, units: "px", box: null, lockAspect: true };
const at = (playhead: number): FieldContext => ({ ...ctx, playhead });
const patch = (clipId: string, p: Record<string, unknown>) => [{ op: "update_clip", clipId, patch: p }];
const image = (id: string, extra: Record<string, unknown> = {}) => ({ ...video(id, 0, 30, extra), type: "image" }) as Clip;
const shape = { id: "s1", type: "shape", shape: "rect", width: 200, height: 100, stroke: "#ffffff", strokeWidth: 4, dash: "solid", start: 0, duration: 30, transform: { ...DEFAULT_TRANSFORM } } as Clip;
const nest = { id: "n1", type: "nest", start: 0, duration: 30, in: 0, volume: 1, transform: { ...DEFAULT_TRANSFORM }, tracks: [] } as unknown as Clip;
const slot = { id: "p1", type: "placeholder", accepts: "visual", slot: { name: "hero" }, start: 0, duration: 30, transform: { ...DEFAULT_TRANSFORM } } as Clip;
const layer = { id: "j1", type: "adjustment", start: 0, duration: 30, transform: { ...DEFAULT_TRANSFORM } } as Clip;
const light = { id: "l1", type: "light", light: "dust", seed: 7, color: "#fff4dc", start: 0, duration: 30, transform: { ...DEFAULT_TRANSFORM } } as Clip;
const sound = { ...video("a1", 0, 30), type: "audio" } as Clip;
// x1 runs from frame 0; its turn keyed from −80 at frame 0 to 0 at frame 20, so −40 at frame 10.
const swung = (extra: Record<string, unknown> = {}) => text("x1", 0, 60, { keyframes: { tiltY: [{ at: 0, value: -80 }, { at: 20, value: 0 }] }, ...extra });

describe("the Tilt fields", () => {
  it("show each turn in degrees and the eye in frame heights, flat and 1.2 for a clip that has never been tilted", () => {
    expect(clipFieldValue(video("c1", 0, 30), "tiltX", ctx)).toBe("0");
    expect(clipFieldValue(video("c1", 0, 30), "tiltY", ctx)).toBe("0");
    expect(clipFieldValue(video("c1", 0, 30), "tiltPerspective", ctx)).toBe("1.2");
    const tilted = text("x1", 0, 60, { tilt: { x: 62.5, y: -20, perspective: 0.65 } });
    expect([clipFieldValue(tilted, "tiltX", ctx), clipFieldValue(tilted, "tiltY", ctx), clipFieldValue(tilted, "tiltPerspective", ctx)]).toEqual(["62.5", "-20", "0.65"]);
    expect(clipFieldValue({ ...shape, tilt: { x: 10, y: 0 } } as Clip, "tiltX", ctx)).toBe("10");
    expect(clipFieldValue({ ...nest, tilt: { x: 0, y: 30, perspective: 3 } } as Clip, "tiltPerspective", ctx)).toBe("3");
  });

  it("set a turn as a whole tilt, keeping the other turn and the eye, and the first turn of a flat clip as that turn alone", () => {
    expect(clipFieldOps(video("c1", 0, 30), "tiltX", "30", ctx)).toEqual(patch("c1", { tilt: { x: 30, y: 0 } }));
    expect(clipFieldOps(text("x1", 0, 60, { tilt: { x: 30, y: 0, perspective: 0.6 } }), "tiltY", "-45", ctx)).toEqual(patch("x1", { tilt: { x: 30, y: -45, perspective: 0.6 } }));
    // Kept to the tenth of a degree the field shows.
    expect(clipFieldOps(image("i1"), "tiltY", "12.34", ctx)).toEqual(patch("i1", { tilt: { x: 0, y: 12.3 } }));
    expect(clipFieldOps(shape, "tiltX", "65", ctx)).toEqual(patch("s1", { tilt: { x: 65, y: 0 } }));
    expect(clipFieldOps(nest, "tiltY", "40", ctx)).toEqual(patch("n1", { tilt: { x: 0, y: 40 } }));
  });

  it("hold a turn inside −80 to 80, do nothing when it is the same, and refuse what is not a number", () => {
    expect(clipFieldOps(video("c1", 0, 30), "tiltX", "95", ctx)).toEqual(patch("c1", { tilt: { x: 80, y: 0 } }));
    expect(clipFieldOps(video("c1", 0, 30), "tiltY", "-200", ctx)).toEqual(patch("c1", { tilt: { x: 0, y: -80 } }));
    expect(clipFieldOps(video("c1", 0, 30, { tilt: { x: 30, y: 0 } }), "tiltX", "30", ctx)).toEqual([]);
    expect(clipFieldOps(video("c1", 0, 30), "tiltX", "0", ctx)).toEqual([]);
    expect(clipFieldOps(video("c1", 0, 30), "tiltX", "steep", ctx)).toBeNull();
  });

  it("take the tilt off when both turns come back to 0 and the eye is the usual one, and keep an eye of its own", () => {
    expect(clipFieldOps(video("c1", 0, 30, { tilt: { x: 30, y: 0 } }), "tiltX", "0", ctx)).toEqual(patch("c1", { tilt: null }));
    expect(clipFieldOps(video("c1", 0, 30, { tilt: { x: 30, y: 0, perspective: 2 } }), "tiltX", "0", ctx)).toEqual(patch("c1", { tilt: { x: 0, y: 0, perspective: 2 } }));
  });

  it("set the eye kept between 0.2 and 5 frame heights, with the turns as they are, and the usual eye as no eye of its own", () => {
    expect(clipFieldOps(video("c1", 0, 30, { tilt: { x: 30, y: -10 } }), "tiltPerspective", "0.6", ctx)).toEqual(patch("c1", { tilt: { x: 30, y: -10, perspective: 0.6 } }));
    expect(clipFieldOps(video("c1", 0, 30, { tilt: { x: 30, y: 0 } }), "tiltPerspective", "9", ctx)).toEqual(patch("c1", { tilt: { x: 30, y: 0, perspective: 5 } }));
    expect(clipFieldOps(video("c1", 0, 30, { tilt: { x: 30, y: 0 } }), "tiltPerspective", "0", ctx)).toEqual(patch("c1", { tilt: { x: 30, y: 0, perspective: 0.2 } }));
    expect(clipFieldOps(video("c1", 0, 30, { tilt: { x: 30, y: 0, perspective: 2 } }), "tiltPerspective", "1.2", ctx)).toEqual(patch("c1", { tilt: { x: 30, y: 0 } }));
    expect(clipFieldOps(video("c1", 0, 30, { tilt: { x: 30, y: 0 } }), "tiltPerspective", "1.2", ctx)).toEqual([]);
    // A flat clip whose turns are keyed is still seen by this eye.
    expect(clipFieldOps(swung(), "tiltPerspective", "3", ctx)).toEqual(patch("x1", { tilt: { x: 0, y: 0, perspective: 3 } }));
    expect(clipFieldOps(video("c1", 0, 30), "tiltPerspective", "far", ctx)).toBeNull();
  });

  it("read a keyed turn at the playhead, and a change there keys it there, leaving the tilt's own turns alone", () => {
    expect(clipFieldValue(swung(), "tiltY", at(10))).toBe("-40");
    expect(clipFieldValue(swung(), "tiltY", at(30))).toBe("0");
    // Without a playhead the field reads the tilt's own turn, as the colour fields do.
    expect(clipFieldValue(swung({ tilt: { x: 0, y: 15 } }), "tiltY", ctx)).toBe("15");
    expect(clipFieldOps(swung(), "tiltY", "-10", at(10))).toEqual(patch("x1", { keyframes: { tiltY: [{ at: 0, value: -80 }, { at: 10, value: -10 }, { at: 20, value: 0 }] } }));
    // The other turn is not keyed and goes on the tilt.
    expect(clipFieldOps(swung(), "tiltX", "20", at(10))).toEqual(patch("x1", { tilt: { x: 20, y: 0 } }));
    expect(clipFieldOps(swung(), "tiltY", "-40", at(10))).toEqual([]);
    // A playhead past the clip keys its last frame.
    expect(clipFieldOps(swung(), "tiltY", "5", at(200))).toEqual(patch("x1", { keyframes: { tiltY: [{ at: 0, value: -80 }, { at: 20, value: 0 }, { at: 59, value: 5 }] } }));
  });

  it("writeTiltOps keys a keyed turn and otherwise sends the whole tilt", () => {
    expect(writeTiltOps(swung(), 5, "tiltY", 12)).toEqual(patch("x1", { keyframes: { tiltY: [{ at: 0, value: -80 }, { at: 5, value: 12 }, { at: 20, value: 0 }] } }));
    expect(writeTiltOps(text("x1", 0, 60, { tilt: { x: 10, y: 20, perspective: 4 } }), 5, "tiltX", -30)).toEqual(patch("x1", { tilt: { x: -30, y: 20, perspective: 4 } }));
    expect(writeTiltOps(text("x1", 0, 60, { tilt: { x: 10, y: 0 } }), 5, "tiltX", 0)).toEqual(patch("x1", { tilt: null }));
  });

  it("a turn's diamond keys what the field shows, and taking its last key off leaves the turn on the tilt", () => {
    const flat = text("x1", 0, 60, { tilt: { x: 30, y: 0 } });
    expect(toggleKeyframeOps(flat, "tiltX", 12)).toEqual(patch("x1", { keyframes: { tiltX: [{ at: 12, value: 30 }] } }));
    const keyed = text("x1", 0, 60, { keyframes: { tiltX: [{ at: 12, value: 45 }] } });
    expect(toggleKeyframeOps(keyed, "tiltX", 12)).toEqual(patch("x1", { keyframes: { tiltX: [] }, tilt: { x: 45, y: 0 } }));
  });

  it("a turn's diamond clicked on and then off leaves a clip that had no tilt with none, so what an agent reads it can expect", () => {
    const doc = sampleDoc();
    const c1 = () => doc.tracks[0].clips[0];
    const on = applyOps(doc, prepareOps(toggleKeyframeOps(c1(), "tiltX", 5) as OpInput[])).doc;
    const offOps = toggleKeyframeOps(on.tracks[0].clips[0], "tiltX", 5);
    expect(offOps).toEqual(patch("c1", { keyframes: { tiltX: [] }, tilt: null }));
    const off = applyOps(on, prepareOps(offOps as OpInput[])).doc;
    expect(off.tracks[0].clips[0]).toMatchObject({ tilt: null, keyframes: { tiltX: [] } });
    // get_project says nothing of a tilt, and an agent that takes it as flat is right.
    expect(listing(off, { detail: true })).not.toContain("tilt");
    const guarded = [{ op: "update_clip", clipId: "c1", patch: { tilt: { x: 10, y: 0 } }, expect: { tilt: null } }];
    expect((applyOps(off, prepareOps(guarded as OpInput[])).doc.tracks[0].clips[0] as { tilt?: unknown }).tilt).toEqual({ x: 10, y: 0 });
    // Clear and a delete in the Effects tab do the same for a turn that ends at 0; an eye of its own is kept.
    const ending = text("x1", 0, 60, { keyframes: { tiltY: [{ at: 0, value: 0 }, { at: 20, value: 30 }] } });
    expect(clearKeyframesOps(ending, "tiltY")).toEqual(patch("x1", { keyframes: { tiltY: [] }, tilt: null }));
    expect(deleteKeyframeOps(text("x1", 0, 60, { keyframes: { tiltY: [{ at: 0, value: 0 }] } }), "tiltY", 0)).toEqual(patch("x1", { keyframes: { tiltY: [] }, tilt: null }));
    expect(clearKeyframesOps({ ...ending, tilt: { x: 0, y: 0, perspective: 2 } } as Clip, "tiltY")).toEqual(patch("x1", { keyframes: { tiltY: [] }, tilt: { x: 0, y: 0, perspective: 2 } }));
  });

  it("a slot's turn keys come off with Clear, a delete or the diamond, as a slot has no tilt of its own to keep the turn on", () => {
    const keyed = (keys: unknown) => {
      const doc = applyOps(sampleDoc(), prepareOps([{ op: "add_clip", trackId: "v1", clip: { ...slot, start: 60, keyframes: { tiltY: keys } } }] as OpInput[])).doc;
      return { doc, p1: doc.tracks[0].clips.find((c) => c.id === "p1")! };
    };
    const two = keyed([{ at: 0, value: -80 }, { at: 15, value: 0 }]);
    const one = keyed([{ at: 0, value: -80 }]);
    const cases: [string, ReturnType<typeof keyed>, OpInput[]][] = [
      ["clear", two, clearKeyframesOps(two.p1, "tiltY")],
      ["delete the last", one, deleteKeyframeOps(one.p1, "tiltY", 0)],
      ["diamond off the last", one, toggleKeyframeOps(one.p1, "tiltY", 60)],
    ];
    for (const [what, { doc }, ops] of cases) {
      expect(ops, what).toEqual(patch("p1", { keyframes: { tiltY: [] } }));
      const after = applyOps(doc, prepareOps(ops)).doc.tracks[0].clips.find((c) => c.id === "p1")!;
      expect(after.keyframes?.tiltY, what).toEqual([]);
      expect(after, what).not.toHaveProperty("tilt");
    }
  });

  it("what they save is a change the project takes, and its undo puts the clip back flat", () => {
    const doc = sampleDoc();
    const x1 = doc.tracks[1].clips[0];
    for (const [field, raw] of [["tiltX", "65"], ["tiltY", "-30"], ["tiltPerspective", "0.6"]] as const) {
      const ops = clipFieldOps(x1, field, raw, at(10))!;
      const { doc: after, inverse } = applyOps(doc, prepareOps(ops as OpInput[]));
      expect(after.tracks[1].clips[0], field).toHaveProperty("tilt");
      const undone = applyOps(after, JSON.parse(JSON.stringify(inverse)) as Op[]).doc;
      expect(undone.tracks[1].clips[0], field).toMatchObject({ tilt: null });
    }
    // Keying a turn at the playhead is taken as well.
    const keyed = applyOps(doc, prepareOps(toggleKeyframeOps(x1, "tiltY", 10) as OpInput[])).doc;
    const ops = clipFieldOps(keyed.tracks[1].clips[0], "tiltY", "-70", at(20))!;
    expect(applyOps(keyed, prepareOps(ops as OpInput[])).doc.tracks[1].clips[0].keyframes?.tiltY).toEqual([{ at: 10, value: 0 }, { at: 20, value: -70 }]);
  });

  it("are only for what is drawn and turned on the frame: sound, an adjustment layer, a light and an empty slot have none", () => {
    for (const clip of [sound, layer, light, slot]) {
      expect(takesTilt(clip), clip.type).toBe(false);
      for (const field of ["tiltX", "tiltY", "tiltPerspective"] as const) {
        expect(clipFieldValue(clip, field, ctx), `${clip.type} ${field}`).toBe("");
        expect(clipFieldOps(clip, field, "30", ctx), `${clip.type} ${field}`).toBeNull();
      }
    }
    for (const clip of [video("c1", 0, 30), image("i1"), text("x1", 0, 30), shape, nest]) expect(takesTilt(clip), clip.type).toBe(true);
  });

  it("show Perspective once a clip is turned at some time, or while it has an eye of its own", () => {
    expect(showsTiltEye(video("c1", 0, 30))).toBe(false);
    expect(showsTiltEye(video("c1", 0, 30, { tilt: { x: 30, y: 0 } }))).toBe(true);
    expect(showsTiltEye(video("c1", 0, 30, { tilt: { x: 0, y: 0, perspective: 2 } }))).toBe(true);
    expect(showsTiltEye(swung())).toBe(true);
    expect(showsTiltEye(text("x1", 0, 30, { keyframes: { tiltX: [{ at: 0, value: 0 }] } }))).toBe(false);
    expect(showsTiltEye({ ...light, tilt: { x: 30, y: 0 } } as Clip)).toBe(false);
  });

  it("are named in the undo button, in a folded Position section and in Activity", () => {
    expect([FIELD_LABEL.tiltX, FIELD_LABEL.tiltY, FIELD_LABEL.tiltPerspective]).toEqual(["tilt", "tilt", "tilt"]);
    expect(sectionChanges(text("x1", 0, 30, { tilt: { x: 60, y: 0 } }), "position")).toEqual(["Tilt"]);
    expect(sectionChanges(video("c1", 0, 30, { tilt: { x: 0, y: -20, perspective: 0.5 } }), "position")).toEqual(["Tilt"]);
    // Keys that turn it say both; keys that stay at 0 say only that it is keyed; flat, or an eye alone, says nothing.
    expect(sectionChanges(swung(), "position")).toEqual(["Tilt", "Keyframes"]);
    expect(sectionChanges(text("x1", 0, 30, { keyframes: { tiltX: [{ at: 0, value: 0 }] } }), "position")).toEqual(["Keyframes"]);
    expect(sectionChanges(video("c1", 0, 30, { tilt: { x: 0, y: 0, perspective: 3 } }), "position")).toEqual([]);
    expect(sectionChanges(video("c1", 0, 30, { tilt: null }), "position")).toEqual([]);
    expect(summarizeOps(prepareOps(patch("c1", { tilt: { x: 30, y: 0 } }) as never), () => "video")).toBe("Changed a video clip: tilt");
    expect(summarizeOps(prepareOps(patch("x1", { tilt: null }) as never), () => "text")).toBe("Changed text: tilt");
  });
});

describe("the search", () => {
  const input: SearchInput = {
    canEdit: true, deleted: false, busy: false, hasSelection: true, canUndo: false, canRedo: false, canPaste: false, snapping: true,
    showSafeZones: false, showAudioMeter: true, canZoomIn: true, canZoomOut: true, leftTabs: [], trackCount: 3, hasCaptions: false, canSaveTemplate: true,
    rightTabs: [{ id: "inspect", label: "Inspect" }, { id: "activity", label: "Activity" }, { id: "effects", label: "Effects" }, { id: "review", label: "Review" }],
  };

  it.each(["tilt", "3d", "3D", "perspective", "floor", "wall", "lean back", "swing in"])("“%s” finds Tilt first, in Inspect", (query) => {
    const [first] = searchFeatures(searchItems(input), query);
    expect(first).toMatchObject({ label: "Tilt", group: "Inspect", action: { kind: "panel", side: "right", tab: "inspect" } });
  });

  it("Tilt needs a selected clip, as the other parts of a clip's panel do", () => {
    expect(searchItems({ ...input, hasSelection: false }).find((i) => i.label === "Tilt")).toMatchObject({ disabled: true, note: "Select a clip first" });
  });
});
