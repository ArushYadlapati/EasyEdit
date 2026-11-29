import { describe, expect, it } from "vitest";
import { addLight, armCrop, toggleKeyframe } from "@/lib/editor/actions";
import { summarizeOps } from "@/lib/editor/activity";
import { canvasItems } from "@/lib/editor/canvas-geometry";
import { clipRects, type Sizer } from "@/lib/editor/clip-box";
import { clipMarks } from "@/lib/editor/clip-marks";
import { clipFieldOps, clipFieldValue, fieldContext } from "@/lib/editor/inspector-fields";
import { OPEN_BY_DEFAULT, SECTION_ORDER, sectionChanges } from "@/lib/editor/inspector-folds";
import { FOLDED_LIGHTS, LIGHT_SECONDS, addLightOps } from "@/lib/editor/lights";
import { clipMenu, laneMenu } from "@/lib/editor/menus";
import { nestOps } from "@/lib/editor/nest";
import { homeKindOf } from "@/lib/editor/placement";
import { searchFeatures, searchItems, type SearchInput } from "@/lib/editor/search";
import { findClip } from "@/lib/editor/store";
import { LIMITS } from "@/lib/limits";
import { LIGHT_KINDS, applyOps, newLightClip, prepareOps, type Clip, type LightClip, type NestClip, type OpInput, type TimelineDoc } from "@/lib/timeline";
import { makeStore, noticesOf, sampleDoc, video } from "./fixtures";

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

describe("adding a light", () => {
  const light = (kind: LightClip["light"], start: number, duration: number, seed: number) => ({ id: "l1", ...newLightClip(kind, { start, duration, seed }) });
  const ids = { clip: "l1", track: "tNew" };

  it("goes on the front-most picture track where it is free, for five seconds or until the next clip", () => {
    const d = sampleDoc(); // v1 holds clips up to frame 60
    expect(addLightOps(d, 70, "flare", ids, 7)).toEqual({ ok: true, clipId: "l1", ops: [{ op: "add_clip", trackId: "v1", clip: light("flare", 70, LIGHT_SECONDS * d.fps, 7) }] });
    d.tracks[0].clips.push(video("later", 100, 30));
    const before = addLightOps(d, 70, "snow", ids, 9);
    expect(before.ok && before.ops).toEqual([{ op: "add_clip", trackId: "v1", clip: light("snow", 70, 30, 9) }]);
    expect(() => applyOps(d, prepareOps(before.ok ? before.ops : []))).not.toThrow();
    // With an overlay track in front, that is the one it goes on.
    const over = applyOps(sampleDoc(), prepareOps([{ op: "add_track", track: { id: "o1", kind: "overlay", name: "Overlay 1" }, index: 1 }])).doc;
    expect((addLightOps(over, 12, "leak", ids, 1) as { ops: OpInput[] }).ops).toEqual([{ op: "add_clip", trackId: "o1", clip: light("leak", 12, LIGHT_SECONDS * over.fps, 1) }]);
  });

  it("gets an overlay track of its own, right in front of the pictures, when that track is taken or locked", () => {
    const d = sampleDoc();
    const plan = addLightOps(d, 12, "bokeh", ids, 3); // frame 12 is inside c1
    expect(plan.ok && plan.ops[0]).toMatchObject({ op: "add_track", track: { id: "tNew", kind: "overlay", name: "Overlay 1" }, index: 1 });
    const done = applyOps(d, prepareOps(plan.ok ? plan.ops : [])).doc;
    expect(done.tracks.map((t) => t.id)).toEqual(["v1", "tNew", "t1", "cap", "a1"]); // text stays in front of it
    expect(done.tracks[1].clips).toEqual([light("bokeh", 12, LIGHT_SECONDS * d.fps, 3)]);
    const locked = sampleDoc();
    locked.tracks[0].locked = true;
    expect((addLightOps(locked, 70, "dust", ids, 3) as { ops: OpInput[] }).ops[0]).toMatchObject({ op: "add_track" });
  });

  it("is refused when it needs a track and the project is full", () => {
    const d = sampleDoc();
    while (d.tracks.length < LIMITS.tracksPerProject) d.tracks.push({ id: `extra${d.tracks.length}`, kind: "audio", name: `Extra ${d.tracks.length}`, muted: false, hidden: false, locked: false, clips: [] });
    expect(addLightOps(d, 12, "flare", ids, 3)).toEqual({ ok: false, reason: "tracks" });
  });

  it("from the editor: lands at the playhead as a screen, with a seed of its own, is selected, and undoes in one step", () => {
    const store = makeStore();
    store.getState().seek(15);
    const id = addLight(store, "embers", 4242)!;
    expect(findClip(store.getState().doc, id)!.clip).toEqual({ id, ...newLightClip("embers", { start: 15, duration: LIGHT_SECONDS * store.getState().doc.fps, seed: 4242 }) });
    expect(findClip(store.getState().doc, id)!.clip).toMatchObject({ blend: "screen", color: "#ff7a2a", color2: "#ffb347" });
    expect(store.getState().selection.clipIds).toEqual([id]);
    expect(store.getState().queue.map((edit) => edit.label)).toEqual(["add light"]);
    store.getState().undo();
    expect(findClip(store.getState().doc, id)).toBeNull();
    // Left to itself it picks a seed the document takes: a whole number from 0 to 999999.
    for (let i = 0; i < 20; i++) {
      const added = addLight(store, "dust")!;
      const seed = (findClip(store.getState().doc, added)!.clip as LightClip).seed;
      expect(Number.isInteger(seed) && seed >= 0 && seed <= 999_999).toBe(true);
      store.getState().undo();
    }
  });

  it("from the editor: a viewer adds nothing, and a full project says why", () => {
    const viewer = makeStore({ canEdit: false });
    expect(addLight(viewer, "flare", 1)).toBeNull();
    expect(noticesOf(viewer)).toEqual([]);
    const d = sampleDoc();
    while (d.tracks.length < LIMITS.tracksPerProject) d.tracks.push({ id: `extra${d.tracks.length}`, kind: "audio", name: `Extra ${d.tracks.length}`, muted: false, hidden: false, locked: false, clips: [] });
    const full = makeStore({ doc: d });
    const notices = noticesOf(full);
    full.getState().seek(12);
    expect(addLight(full, "flare", 1)).toBeNull();
    expect(notices).toEqual(["This project has as many tracks as it can hold. Remove one, or clear room on the top video track, to add a light."]);
  });

  it("the timeline's menu adds one, greyed where it has no room and for a viewer", () => {
    const row = laneMenu(makeStore().getState(), false, "v1");
    expect(row.at(-1)).toEqual({ id: "light", label: "Add light", disabled: false, edit: true });
    expect(row.at(-2)).toMatchObject({ id: "adjustment-layer", separatorBefore: true });
    expect(laneMenu(makeStore({ canEdit: false }).getState(), false, null).at(-1)).toMatchObject({ id: "light", disabled: true });
    const d = sampleDoc();
    while (d.tracks.length < LIMITS.tracksPerProject) d.tracks.push({ id: `extra${d.tracks.length}`, kind: "audio", name: `Extra ${d.tracks.length}`, muted: false, hidden: false, locked: false, clips: [] });
    expect(laneMenu(makeStore({ doc: d }).getState(), false, null).at(-1)).toMatchObject({ id: "light", disabled: true });
  });

  describe("in the search", () => {
    const input = (over: Partial<SearchInput> = {}): SearchInput => ({
      canEdit: true, deleted: false, busy: false, hasSelection: false, canUndo: false, canRedo: false, canPaste: false, snapping: true, showSafeZones: false, showAudioMeter: true, canZoomIn: true, canZoomOut: true,
      leftTabs: [{ id: "builtin", label: "Built-in" }], rightTabs: [{ id: "inspect", label: "Inspect" }], trackCount: 3, hasCaptions: false, canSaveTemplate: false,
      ...over,
    });
    const labels = (query: string, over: Partial<SearchInput> = {}) => searchFeatures(searchItems(input(over)), query).map((i) => i.label);
    const item = (id: string, over: Partial<SearchInput> = {}) => searchItems(input(over)).find((i) => i.id === id);

    it("each of the eight is an Add entry by its own name, after the adjustment layer", () => {
      const added = searchItems(input()).filter((i) => i.id.startsWith("light:"));
      expect(added.map((i) => [i.id, i.label, i.group, i.action])).toEqual(LIGHT_KINDS.map((kind) => [`light:${kind}`, { flare: "Add lens flare", leak: "Add light leak", rays: "Add light rays", dust: "Add dust", sparks: "Add sparks", embers: "Add embers", snow: "Add snow", bokeh: "Add bokeh" }[kind], "Add", { kind: "light", light: kind }]));
      const all = searchItems(input()).map((i) => i.id);
      expect(all.indexOf("light:flare")).toBe(all.indexOf("adjustment-layer") + 1);
    });

    it.each<[string, string]>([
      ["lens flare", "Add lens flare"],
      ["flare", "Add lens flare"],
      ["light leak", "Add light leak"],
      ["film burn", "Add light leak"],
      ["rays", "Add light rays"],
      ["god rays", "Add light rays"],
      ["sunbeams", "Add light rays"],
      ["dust", "Add dust"],
      ["sparks", "Add sparks"],
      ["embers", "Add embers"],
      ["snow", "Add snow"],
      ["snowfall", "Add snow"],
      ["bokeh", "Add bokeh"],
    ])("“%s” finds %s first", (query, label) => {
      expect(labels(query)[0]).toBe(label);
    });

    it("“particles” finds the fields of motes, and “light” the lights and the tab that lists them", () => {
      expect(labels("particles").slice(0, 5)).toEqual(["Add dust", "Add sparks", "Add embers", "Add snow", "Add bokeh"]);
      expect(labels("light")).toEqual(expect.arrayContaining(["Add lens flare", "Add light leak", "Add light rays", "Built-in panel"]));
      expect(labels("lights")[0]).toBe("Built-in panel");
    });

    it("sparks and snow are found by name but not listed until something is typed, as they sit in a fold", () => {
      expect(searchItems(input()).filter((i) => i.id.startsWith("light:") && i.findOnly).map((i) => i.id)).toEqual(FOLDED_LIGHTS.map((kind) => `light:${kind}`));
      expect(FOLDED_LIGHTS).toEqual(["sparks", "snow"]);
      expect(labels("")).toContain("Add bokeh");
      expect(labels("")).not.toContain("Add snow");
    });

    it("none can be added by a viewer, during a drag or in a deleted project", () => {
      for (const over of [{ canEdit: false }, { busy: true }, { deleted: true }]) expect(item("light:flare", over)?.disabled, JSON.stringify(over)).toBe(true);
      expect(item("light:flare")?.disabled).toBe(false);
    });

    it("the inspector's Light section is found by name, with a clip selected", () => {
      expect(labels("light", { hasSelection: true })[0]).toBe("Light");
      expect(item("feature:light")).toMatchObject({ group: "Inspect", disabled: true, note: "Select a clip first", action: { kind: "panel", side: "right", tab: "inspect" } });
    });
  });
});
