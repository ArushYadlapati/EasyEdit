import { describe, expect, it } from "vitest";
import { FILM_LOOKS } from "@/lib/color/film-looks";
import { addLight, armCrop, shuffleLight, toggleKeyframe } from "@/lib/editor/actions";
import { summarizeOps } from "@/lib/editor/activity";
import { beginCanvasDrag, resolveCanvasDrag, type CanvasDragInput, type Grip } from "@/lib/editor/canvas-drag";
import { canvasItems, hitTest, type CanvasItem } from "@/lib/editor/canvas-geometry";
import { clipRects, type Sizer } from "@/lib/editor/clip-box";
import { clipMarks } from "@/lib/editor/clip-marks";
import { LIGHT_FIELD_RANGE, clipFieldOps, clipFieldValue, fieldContext, type ClipField } from "@/lib/editor/inspector-fields";
import { OPEN_BY_DEFAULT, SECTION_ORDER, sectionChanges } from "@/lib/editor/inspector-folds";
import { FOLDED_LIGHTS, LIGHT_HINT, LIGHT_SECONDS, addLightOps, lightKindOps, secondColorStart } from "@/lib/editor/lights";
import { clipMenu, laneMenu } from "@/lib/editor/menus";
import { nestOps } from "@/lib/editor/nest";
import { homeKindOf } from "@/lib/editor/placement";
import { searchFeatures, searchItems, type SearchInput } from "@/lib/editor/search";
import { findClip } from "@/lib/editor/store";
import { LIMITS } from "@/lib/limits";
import { LIGHT_BOX, LIGHT_COLORS, LIGHT_KINDS, applyOps, newLightClip, prepareOps, type Clip, type LightClip, type NestClip, type OpInput, type TimelineDoc } from "@/lib/timeline";
import { makeStore, noticesOf, sampleDoc, video } from "./fixtures";

// What the editor's own logic makes of a light clip: the tables and switches that list the kinds of clip.

const flare = (extra: Partial<LightClip> = {}): Clip => ({ id: "l1", ...newLightClip("flare", { start: 0, duration: 60, seed: 3 }), ...extra });
// The sample project with an overlay track o1 over its video track, and a light on it: v1, o1 [l1 0-60], t1, cap, a1.
function lit(clip: Clip = flare()): TimelineDoc {
  return applyOps(sampleDoc(), prepareOps([{ op: "add_track", track: { id: "o1", kind: "overlay", name: "Overlay 1" }, index: 1 }, { op: "add_clip", trackId: "o1", clip }])).doc;
}
const SIZER: Sizer = { source: () => ({ width: 1920, height: 1080 }), measure: (_clip, s) => s.length * 10 };

describe("a light on the board", () => {
  const of = (kind: LightClip["light"], extra: Partial<LightClip> = {}): Clip => ({ id: "l1", ...newLightClip(kind, { start: 0, duration: 60, seed: 3 }), ...extra });
  // The sample project is 1080 wide and 1920 tall, so a box's side at a size of 1 is a fifth of 1080.
  const HALF = (LIGHT_BOX * 1080) / 2;
  const square = (half: number) => ({ left: -half, top: -half, right: half, bottom: half });
  const itemOf = (d: TimelineDoc, frame = 10): CanvasItem => canvasItems(d, frame, SIZER).find((item) => item.clipId === "l1")!;
  const input = (pointer: { x: number; y: number }, mods: Partial<CanvasDragInput> = {}): CanvasDragInput => ({ pointer, shift: false, crop: false, centre: false, snapping: false, snapPx: 12, ...mods });
  const dragOn = (d: TimelineDoc, grip: Grip, grab: { x: number; y: number }, at?: number) => {
    const drag = beginCanvasDrag(d, itemOf(d, at ?? 10), grip, grab, undefined, [], [], at);
    if (!drag) throw new Error("no drag");
    return (pointer: { x: number; y: number }, mods: Partial<CanvasDragInput> = {}) => resolveCanvasDrag(drag, input(pointer, mods));
  };
  const SOURCE = { x: 0.28 * 1080, y: 0.3 * 1920 };

  it("a flare and rays have a square box round their source, which grows with the light's own size", () => {
    expect(LIGHT_BOX).toBe(0.2);
    expect(clipRects(lit(), of("flare"), SIZER)).toEqual({ full: square(HALF), kept: square(HALF) });
    expect(clipRects(lit(), of("rays", { size: 2 }), SIZER)).toEqual({ full: square(HALF * 2), kept: square(HALF * 2) });
    // The frame's shorter side sets it, whichever way the project is turned.
    const wide = { ...lit(), width: 1920, height: 1080 };
    expect(clipRects(wide, of("flare"), SIZER)?.kept).toEqual(square(HALF));
  });

  it("the kinds that fill the frame have none, so the board neither outlines nor picks them", () => {
    for (const kind of ["leak", "dust", "sparks", "embers", "snow", "bokeh"] as const) {
      expect(clipRects(lit(of(kind)), of(kind), SIZER), kind).toBeNull();
      expect(canvasItems(lit(of(kind)), 10, SIZER).map((item) => item.clipId), kind).toEqual(["c1", "x1"]);
    }
  });

  it("the board draws a flare's box at its source, over the video under it and under the text in front", () => {
    const d = lit();
    expect(canvasItems(d, 10, SIZER).map((item) => item.clipId)).toEqual(["c1", "l1", "x1"]);
    expect(itemOf(d)).toEqual({ clipId: "l1", trackId: "o1", type: "light", locked: false, opacity: 1, center: SOURCE, rotation: 0, sx: 1, sy: 1, full: square(HALF), rect: square(HALF) });
    // Scaled, stretched and turned, the box is too.
    const turned = lit(of("flare", { transform: { ...flare().transform, scale: 2, stretch: 1.5, rotation: 30, opacity: 0.5 } }));
    expect(itemOf(turned)).toMatchObject({ sx: 3, sy: 2, rotation: 30, opacity: 0.5, rect: square(HALF) });
  });

  it("the box follows a keyframed source", () => {
    const d = lit(of("flare", { keyframes: { x: [{ at: 0, value: 0.2 }, { at: 60, value: 0.8 }] } }));
    expect(itemOf(d, 0).center.x).toBeCloseTo(0.2 * 1080);
    expect(itemOf(d, 30).center.x).toBeCloseTo(0.5 * 1080);
  });

  it("a press inside the box picks the light, and one outside it picks what is under", () => {
    const items = canvasItems(lit(), 20, SIZER).filter((item) => item.clipId !== "x1");
    expect(hitTest(items, { x: SOURCE.x + HALF - 2, y: SOURCE.y })?.clipId).toBe("l1");
    expect(hitTest(items, { x: SOURCE.x + HALF + 2, y: SOURCE.y })?.clipId).toBe("c1");
    expect(hitTest(items, { x: SOURCE.x + HALF + 2, y: SOURCE.y }, 4)?.clipId).toBe("l1"); // within the slop
  });

  it("dragging the box moves the source", () => {
    const r = dragOn(lit(), "body", SOURCE)({ x: SOURCE.x + 108, y: SOURCE.y - 192 });
    expect(r).toEqual({ ops: [{ op: "update_clip", clipId: "l1", patch: { transform: { x: 0.38, y: 0.2 } } }], label: "position change", guides: { x: null, y: null } });
    expect(() => applyOps(lit(), prepareOps(r.ops))).not.toThrow();
  });

  it("a handle sizes the light about its source, which stays where it is", () => {
    const corner = { x: SOURCE.x + HALF, y: SOURCE.y + HALF };
    const drag = dragOn(lit(), "se", corner);
    // Twice as far from the source: twice the scale, and no move.
    expect(drag({ x: SOURCE.x + HALF * 2, y: SOURCE.y + HALF * 2 })).toEqual({ ops: [{ op: "update_clip", clipId: "l1", patch: { transform: { scale: 2 } } }], label: "size change", guides: { x: null, y: null } });
    // A side handle too, and with Alt (centre) it is no different.
    const side = dragOn(lit(), "e", { x: SOURCE.x + HALF, y: SOURCE.y });
    expect(side({ x: SOURCE.x + HALF * 1.5, y: SOURCE.y }).ops).toEqual([{ op: "update_clip", clipId: "l1", patch: { transform: { scale: 1.5 } } }]);
    expect(side({ x: SOURCE.x + HALF * 1.5, y: SOURCE.y }, { centre: true }).ops).toEqual([{ op: "update_clip", clipId: "l1", patch: { transform: { scale: 1.5 } } }]);
    // Shift widens it alone, still about the source.
    expect(side({ x: SOURCE.x + HALF * 1.5, y: SOURCE.y }, { shift: true }).ops).toEqual([{ op: "update_clip", clipId: "l1", patch: { transform: { stretch: 1.5 } } }]);
  });

  it("a handle never crops a light: with Ctrl or the Crop tool it sizes it all the same", () => {
    const drag = dragOn(lit(), "se", { x: SOURCE.x + HALF, y: SOURCE.y + HALF });
    const r = drag({ x: SOURCE.x + HALF * 2, y: SOURCE.y + HALF * 2 }, { crop: true });
    expect(r.label).toBe("size change");
    expect(r.ops).toEqual([{ op: "update_clip", clipId: "l1", patch: { transform: { scale: 2 } } }]);
  });

  it("the rotate handle turns it", () => {
    const r = dragOn(lit(), "rotate", { x: SOURCE.x, y: SOURCE.y - 200 })({ x: SOURCE.x + 200, y: SOURCE.y });
    expect(r.ops).toEqual([{ op: "update_clip", clipId: "l1", patch: { transform: { rotation: 90 } } }]);
  });

  it("at a playhead frame a keyframed source is keyed there instead", () => {
    const d = lit(of("flare", { keyframes: { x: [{ at: 0, value: 0.28 }, { at: 60, value: 0.28 }] } }));
    const r = dragOn(d, "body", SOURCE, 30)({ x: SOURCE.x + 108, y: SOURCE.y + 192 });
    expect(r.ops).toEqual([
      { op: "update_clip", clipId: "l1", patch: { keyframes: { x: [{ at: 0, value: 0.28 }, { at: 30, value: 0.38 }, { at: 60, value: 0.28 }] }, transform: { y: 0.4 } } },
    ]);
    expect(() => applyOps(d, prepareOps(r.ops))).not.toThrow();
  });
});

it("the inspector shows a light what it is first, then its place, its timing and its blend", () => {
  expect(SECTION_ORDER.light).toEqual(["light", "position", "timing", "blend"]);
  expect(OPEN_BY_DEFAULT.light).toEqual(["light", "position", "timing"]);
  const d = lit(flare({ transform: { ...flare().transform, scale: 2 } }));
  const clip = findClip(d, "l1")!.clip;
  expect(sectionChanges(clip, "position")).toEqual(["Scale"]);
});

it("a folded section says what is not as a new light of that kind has it", () => {
  // A new light is a screen, so that is not a change; another blend is.
  expect(sectionChanges(flare(), "blend")).toEqual([]);
  expect(sectionChanges(flare({ blend: "add" }), "blend")).toEqual(["Blend mode"]);
  expect(sectionChanges(flare({ blend: undefined }), "blend")).toEqual(["Blend mode"]);
  expect(sectionChanges(flare(), "light")).toEqual([]);
  // Numbers left out and numbers set to what they mean when left out are the same.
  expect(sectionChanges(flare({ size: 1, density: 0.5, speed: 1, angle: 0, color2: "#7fb4ff" }), "light")).toEqual([]);
  expect(sectionChanges(flare({ color: "#ff0000" }), "light")).toEqual(["Colors"]);
  expect(sectionChanges(flare({ color2: null }), "light")).toEqual(["Colors"]);
  expect(sectionChanges(flare({ size: 2, density: 0.9, speed: 0, angle: -30 }), "light")).toEqual(["Size", "Amount", "Speed", "Direction"]);
  // A video has no such section to speak of.
  expect(sectionChanges(findClip(lit(), "c1")!.clip, "light")).toEqual([]);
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
  // A light is a picture on its cut, so it takes a built-in sound there as any picture does.
  expect(clipMenu(store.getState()).map((entry) => entry.label)).toEqual(["Cut", "Copy", "Duplicate", "Split at the playhead", "Add impact here", "Add whoosh here", "Add riser here", "Nest", "Delete"]);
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

it("the activity list names what of a light was changed", () => {
  const changed = (patch: Record<string, unknown>) => summarizeOps(prepareOps([{ op: "update_clip", clipId: "l1", patch }]), () => "light");
  expect(changed({ light: "snow" })).toBe("Changed a light: kind");
  expect(changed({ color: "#ff0000" })).toBe("Changed a light: color");
  expect(changed({ color2: null })).toBe("Changed a light: color");
  expect(changed({ size: 2, density: 0.2 })).toBe("Changed a light: size and amount");
  expect(changed({ angle: 40 })).toBe("Changed a light: direction");
  expect(changed({ seed: 12 })).toBe("Changed a light: scatter");
  expect(changed({ light: "snow", color: "#ffffff", color2: null, transform: { x: 0.5, y: 0.5 } })).toBe("Changed a light: kind, color and position");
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

  it("never goes on a hidden track, where it would not be seen: it gets a track of its own in front of that one", () => {
    const over = applyOps(sampleDoc(), prepareOps([{ op: "add_track", track: { id: "o1", kind: "overlay", name: "Overlay 1" }, index: 1 }])).doc;
    over.tracks[1].hidden = true;
    const plan = addLightOps(over, 70, "flare", ids, 7);
    expect(plan.ok && plan.ops).toEqual([
      { op: "add_track", track: { id: "tNew", kind: "overlay", name: "Overlay 2" }, index: 2 },
      { op: "add_clip", trackId: "tNew", clip: light("flare", 70, LIGHT_SECONDS * over.fps, 7) },
    ]);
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
    const at = row.findIndex((e) => e.id === "light");
    expect(row[at]).toEqual({ id: "light", label: "Add light", disabled: false, edit: true });
    expect(row[at - 1]).toMatchObject({ id: "adjustment-layer", separatorBefore: true });
    expect(laneMenu(makeStore({ canEdit: false }).getState(), false, null).find((e) => e.id === "light")).toMatchObject({ id: "light", disabled: true });
    const d = sampleDoc();
    while (d.tracks.length < LIMITS.tracksPerProject) d.tracks.push({ id: `extra${d.tracks.length}`, kind: "audio", name: `Extra ${d.tracks.length}`, muted: false, hidden: false, locked: false, clips: [] });
    expect(laneMenu(makeStore({ doc: d }).getState(), false, null).find((e) => e.id === "light")).toMatchObject({ id: "light", disabled: true });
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

    it("a light is never ahead of another part of the editor for that part's own words", () => {
      // Glow, blur, shine and effect belong to Stylize, text and the Effects tab, and warm and a film look's name to
      // Color: no light answers to them.
      for (const query of ["glow", "blur", "shine", "effect", "effects", "warm", ...FILM_LOOKS.map((look) => look.label)]) expect(labels(query, { hasSelection: true }).filter((label) => label.startsWith("Add ") && /flare|leak|rays|dust|sparks|embers|snow|bokeh/.test(label)), query).toEqual([]);
      expect(labels("overlay")[0]).toBe("Add overlay track");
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

describe("a light's own fields", () => {
  const d = lit();
  const clip = findClip(d, "l1")!.clip as LightClip;
  const ctx = fieldContext(d, clip);
  const shown = (field: ClipField, of: Clip = clip) => clipFieldValue(of, field, ctx);
  const typed = (field: ClipField, raw: string, of: Clip = clip) => clipFieldOps(of, field, raw, ctx);
  const patch = (p: Record<string, unknown>) => [{ op: "update_clip", clipId: "l1", patch: p }];
  const FIELDS = ["lightKind", "lightColor", "lightColor2", "lightSize", "lightDensity", "lightSpeed", "lightAngle"] as const;

  it("show its kind, its colours, and its numbers as percents and degrees, each as it is when left out", () => {
    expect(FIELDS.map((field) => shown(field))).toEqual(["flare", "#ffe2b8", "#7fb4ff", "100", "50", "100", "0"]);
    const set = flare({ color: "#AABBCC", color2: null, size: 2.5, density: 0.125, speed: 0.5, angle: -45.5 });
    expect(FIELDS.map((field) => shown(field, set))).toEqual(["flare", "#aabbcc", "", "250", "12.5", "50", "-45.5"]);
  });

  it("set its numbers, kept inside what the document takes", () => {
    expect(typed("lightSize", "150")).toEqual(patch({ size: 1.5 }));
    expect(typed("lightSize", "900")).toEqual(patch({ size: 4 }));
    expect(typed("lightSize", "1")).toEqual(patch({ size: 0.1 }));
    expect(typed("lightDensity", "80")).toEqual(patch({ density: 0.8 }));
    expect(typed("lightDensity", "-5")).toEqual(patch({ density: 0 }));
    expect(typed("lightSpeed", "0")).toEqual(patch({ speed: 0 }));
    expect(typed("lightSpeed", "1000")).toEqual(patch({ speed: 4 }));
    expect(typed("lightAngle", "-30")).toEqual(patch({ angle: -30 }));
    expect(typed("lightAngle", "270")).toEqual(patch({ angle: 180 }));
    expect(LIGHT_FIELD_RANGE).toEqual({ lightSize: { min: 10, max: 400 }, lightDensity: { min: 0, max: 100 }, lightSpeed: { min: 0, max: 400 }, lightAngle: { min: -180, max: 180 } });
  });

  it("change nothing when the value typed is the one it has, and refuse what is not a number", () => {
    expect([typed("lightSize", "100"), typed("lightDensity", "50"), typed("lightSpeed", "100"), typed("lightAngle", "0")]).toEqual([[], [], [], []]);
    expect([typed("lightSize", "big"), typed("lightDensity", ""), typed("lightSpeed", "1e2"), typed("lightAngle", "north")]).toEqual([null, null, null, null]);
  });

  it("set its colours, and give or take away the second", () => {
    expect(typed("lightColor", "#FF8800")).toEqual(patch({ color: "#ff8800" }));
    expect(typed("lightColor", "#ffe2b8")).toEqual([]);
    expect(typed("lightColor", "orange")).toBeNull();
    expect(typed("lightColor", "")).toBeNull(); // a light always has its first colour
    expect(typed("lightColor2", "#00ff00")).toEqual(patch({ color2: "#00ff00" }));
    expect(typed("lightColor2", "#7FB4FF")).toEqual([]);
    expect(typed("lightColor2", "green")).toBeNull();
    // An emptied hex box is a colour being retyped, not one taken away: only Two colors takes it away.
    expect(typed("lightColor2", "")).toBeNull();
    expect(typed("lightTwoColors", "off")).toEqual(patch({ color2: null }));
    expect(typed("lightTwoColors", "off", flare({ color2: null }))).toEqual([]);
    expect(typed("lightTwoColors", "on")).toEqual([]);
    expect(typed("lightTwoColors", "on", flare({ color2: null }))).toEqual(patch({ color2: "#7fb4ff" }));
    expect(typed("lightTwoColors", "on", { id: "l1", ...newLightClip("snow", { start: 0, duration: 60, seed: 1 }) })).toEqual(patch({ color2: secondColorStart("snow") }));
    expect(typed("lightTwoColors", "maybe")).toBeNull();
    expect([shown("lightTwoColors"), shown("lightTwoColors", flare({ color2: null }))]).toEqual(["on", "off"]);
  });

  it("every change is taken by the document and undone to what it was", () => {
    for (const [field, raw] of [["lightSize", "250"], ["lightDensity", "10"], ["lightSpeed", "300"], ["lightAngle", "90"], ["lightColor", "#123456"], ["lightTwoColors", "off"], ["lightKind", "embers"]] as const) {
      const done = applyOps(d, prepareOps(typed(field, raw)!));
      expect(findClip(done.doc, "l1")!.clip, field).not.toEqual(clip);
      const undone = applyOps(done.doc, JSON.parse(JSON.stringify(done.inverse))).doc;
      expect(FIELDS.map((f) => clipFieldValue(findClip(undone, "l1")!.clip, f, ctx)), field).toEqual(FIELDS.map((f) => shown(f)));
    }
  });

  it("are a light's alone: any other clip shows nothing and takes nothing", () => {
    const c1 = findClip(d, "c1")!.clip;
    const x1 = findClip(d, "x1")!.clip;
    for (const field of FIELDS) {
      expect([shown(field, c1), shown(field, x1)], field).toEqual(["", ""]);
      expect([typed(field, "50", c1), typed(field, "#ffffff", x1)], field).toEqual([null, null]);
    }
  });

  it("each kind has a line that says what it is, and a second colour to start from", () => {
    for (const kind of LIGHT_KINDS) {
      expect(LIGHT_HINT[kind].length, kind).toBeGreaterThan(20);
      expect(LIGHT_HINT[kind].endsWith("."), kind).toBe(true);
      expect(secondColorStart(kind), kind).toMatch(/^#[0-9a-f]{6}$/);
      // A kind that starts with two colours gets its own second one back.
      if (LIGHT_COLORS[kind].color2) expect(secondColorStart(kind)).toBe(LIGHT_COLORS[kind].color2);
      else expect(secondColorStart(kind)).not.toBe(LIGHT_COLORS[kind].color);
    }
    // Only the two with a source can be dragged on the preview, and their lines say so.
    expect(LIGHT_KINDS.filter((kind) => LIGHT_HINT[kind].includes("on the preview"))).toEqual(["flare", "rays"]);
    // Sparks and embers say where they come from, and how to move it.
    expect(LIGHT_KINDS.filter((kind) => LIGHT_HINT[kind].includes("from the lower part of the frame"))).toEqual(["sparks", "embers"]);
  });
});

describe("changing a light's kind", () => {
  const of = (kind: LightClip["light"], extra: Partial<LightClip> = {}): LightClip => ({ id: "l1", ...newLightClip(kind, { start: 0, duration: 60, seed: 3 }), ...extra });
  const at = (clip: LightClip, x: number, y: number): LightClip => ({ ...clip, transform: { ...clip.transform, x, y } });
  const patchOf = (clip: LightClip, kind: LightClip["light"]) => (lightKindOps(clip, kind)[0] as { patch: Record<string, unknown> } | undefined)?.patch;

  it("a light left as it was added becomes a new light of the other kind: its colours and its place", () => {
    expect(lightKindOps(of("flare"), "snow")).toEqual([{ op: "update_clip", clipId: "l1", patch: { light: "snow", color: "#ffffff", color2: null, transform: { x: 0.5, y: 0.5 } } }]);
    expect(patchOf(of("dust"), "rays")).toEqual({ light: "rays", color: "#fff0cc", transform: { x: 0.5, y: 0.08 } });
    expect(patchOf(of("rays"), "flare")).toEqual({ light: "flare", color: "#ffe2b8", color2: "#7fb4ff", transform: { x: 0.28, y: 0.3 } });
    // Two kinds that fill the frame share a place, so only the colours go.
    expect(patchOf(of("embers"), "bokeh")).toEqual({ light: "bokeh", color: "#ffd9a8", color2: "#a8d0ff" });
  });

  it("colours picked by hand stay", () => {
    expect(patchOf(of("flare", { color: "#ff0000" }), "leak")).toEqual({ light: "leak", transform: { x: 0.5, y: 0.5 } });
    expect(patchOf(of("flare", { color2: null }), "bokeh")).toEqual({ light: "bokeh", transform: { x: 0.5, y: 0.5 } });
    // The same colours written in capitals are still the kind's own.
    expect(patchOf(of("flare", { color: "#FFE2B8", color2: "#7FB4FF" }), "dust")).toEqual({ light: "dust", color: "#fff4dc", color2: null, transform: { x: 0.5, y: 0.5 } });
  });

  it("a source moved by hand stays for another kind with a source, and goes back to the middle for one that fills the frame", () => {
    const moved = at(of("flare"), 0.7, 0.2);
    expect(patchOf(moved, "rays")).toEqual({ light: "rays", color: "#fff0cc", color2: null });
    expect(patchOf(moved, "dust")).toEqual({ light: "dust", color: "#fff4dc", color2: null, transform: { x: 0.5, y: 0.5 } });
    // A field moved off the middle by hand keeps its place for another field, and gives it to a source.
    const shifted = at(of("dust"), 0.4, 0.6);
    expect(patchOf(shifted, "snow")).toEqual({ light: "snow", color: "#ffffff" });
    expect(patchOf(shifted, "flare")).toEqual({ light: "flare", color: "#ffe2b8", color2: "#7fb4ff" });
  });

  it("a light whose place is keyframed keeps its place and its keyframes", () => {
    const keyed = of("flare", { keyframes: { x: [{ at: 0, value: 0.2 }, { at: 60, value: 0.8 }] } });
    expect(patchOf(keyed, "snow")).toEqual({ light: "snow", color: "#ffffff", color2: null });
  });

  it("the kind it already is changes nothing, and the change is one step to undo", () => {
    expect(lightKindOps(of("flare"), "flare")).toEqual([]);
    const d = lit();
    const done = applyOps(d, prepareOps(lightKindOps(findClip(d, "l1")!.clip as LightClip, "snow")));
    expect(findClip(done.doc, "l1")!.clip).toMatchObject({ light: "snow", color: "#ffffff", color2: null, transform: { x: 0.5, y: 0.5 }, blend: "screen", seed: 3 });
    expect(applyOps(done.doc, JSON.parse(JSON.stringify(done.inverse))).doc).toEqual(d);
  });

  it("through its field: a kind that is not one is refused", () => {
    const d = lit();
    const clip = findClip(d, "l1")!.clip;
    const ctx = fieldContext(d, clip);
    expect(clipFieldOps(clip, "lightKind", "snow", ctx)).toEqual(lightKindOps(clip as LightClip, "snow"));
    expect(clipFieldOps(clip, "lightKind", "flare", ctx)).toEqual([]);
    expect(clipFieldOps(clip, "lightKind", "confetti", ctx)).toBeNull();
  });
});

describe("shuffling a light", () => {
  it("gives it another seed, as one change to undo, and leaves the rest of it alone", () => {
    const store = makeStore({ doc: lit() });
    const before = findClip(store.getState().doc, "l1")!.clip as LightClip;
    shuffleLight(store, "l1", 99);
    expect(findClip(store.getState().doc, "l1")!.clip).toEqual({ ...before, seed: 99 });
    expect(store.getState().queue.map((edit) => edit.label)).toEqual(["shuffle light"]);
    store.getState().undo();
    expect(findClip(store.getState().doc, "l1")!.clip).toEqual(before);
  });

  it("never lands on the seed it has, and picks one the document takes when left to itself", () => {
    const store = makeStore({ doc: lit() });
    shuffleLight(store, "l1", 3); // the seed it has
    expect((findClip(store.getState().doc, "l1")!.clip as LightClip).seed).toBe(4);
    const top = makeStore({ doc: lit(flare({ seed: 999_999 })) });
    shuffleLight(top, "l1", 999_999);
    expect((findClip(top.getState().doc, "l1")!.clip as LightClip).seed).toBe(0);
    for (let i = 0; i < 20; i++) {
      const was = (findClip(store.getState().doc, "l1")!.clip as LightClip).seed;
      shuffleLight(store, "l1");
      const seed = (findClip(store.getState().doc, "l1")!.clip as LightClip).seed;
      expect(Number.isInteger(seed) && seed >= 0 && seed <= 999_999 && seed !== was).toBe(true);
    }
  });

  it("does nothing for a viewer, on a locked track, or for a clip that is not a light", () => {
    const viewer = makeStore({ doc: lit(), canEdit: false });
    shuffleLight(viewer, "l1", 99);
    expect(viewer.getState().queue).toEqual([]);
    const store = makeStore({ doc: lit() });
    shuffleLight(store, "c1", 99);
    expect(store.getState().queue).toEqual([]);
    const d = lit();
    d.tracks.find((t) => t.id === "o1")!.locked = true;
    const locked = makeStore({ doc: d });
    shuffleLight(locked, "l1", 99);
    expect((findClip(locked.getState().doc, "l1")!.clip as LightClip).seed).toBe(3);
    expect(locked.getState().queue).toEqual([]);
  });
});
