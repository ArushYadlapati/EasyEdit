import { expect, it } from "vitest";
import { ZOOM_MAX, ZOOM_MIN, clampZoom, zoomLimits } from "@/lib/editor/geometry";
import {
  assetMenu, clipMenu, editMenu, guideLinkOf, helpMenu, laneMenu, presetMenu, previewMenu, rightClickEntries, topMenuInput, trackMenu, viewMenu,
  type GuideLink, type MenuEntry, type TopMenuInput,
} from "@/lib/editor/menus";
import { LIMITS } from "@/lib/limits";
import { docDuration } from "@/lib/timeline";
import { groupSelection as linkSelection, separateAudio, ungroupSelection } from "@/lib/editor/actions";
import { findClip } from "@/lib/editor/store";
import { captionOps, splitIntoLines } from "@/lib/captions/actions";
import { DEFAULT_BRAND_FONTS } from "@/lib/brand/types";
import { makeStore, sampleDoc, video } from "./fixtures";

// An editor with nothing selected, nothing copied, empty stacks and room to zoom both ways.
const BASE: TopMenuInput = {
  canEdit: true,
  deleted: false,
  busy: false,
  hasSelection: false,
  canUndo: false,
  canRedo: false,
  canPaste: false,
  snapping: true,
  showSafeZones: true,
  showAudioMeter: true,
  canZoomIn: true,
  canZoomOut: true,
};

const enabled = (entries: MenuEntry[]) => entries.filter((e) => !e.disabled).map((e) => e.id);
const byId = (entries: MenuEntry[], id: string) => entries.find((e) => e.id === id)!;

it("the Edit menu lists its items in order", () => {
  const entries = editMenu(BASE);
  expect(entries.map((e) => e.id)).toEqual([
    "undo", "redo", "cut", "copy", "paste", "duplicate", "split", "delete", "ripple-delete", "select-all", "clear-selection", "save-template", "import-timeline", "export-timeline",
  ]);
  expect(entries.map((e) => e.label)).toEqual([
    "Undo", "Redo", "Cut", "Copy", "Paste", "Duplicate", "Split", "Delete", "Ripple delete", "Select all", "Deselect all", "Save as template…", "Import timeline…", "Export timeline…",
  ]);
  expect(entries.filter((e) => e.separatorBefore).map((e) => e.id)).toEqual(["cut", "split", "select-all", "save-template", "import-timeline"]);
  const dialogs = ["save-template", "import-timeline", "export-timeline"]; // opened by the top bar, not commands
  for (const entry of entries.filter((e) => !dialogs.includes(e.id))) expect(entry.command).toBe(entry.id);
  for (const id of dialogs) expect(byId(entries, id).command).toBeUndefined();
  expect(byId(entries, "save-template").command).toBeUndefined();
  // edit follows the shortcut table: copy, select all and deselect change nothing.
  expect(entries.filter((e) => e.edit).map((e) => e.id)).toEqual(["undo", "redo", "cut", "paste", "duplicate", "split", "delete", "ripple-delete", "save-template", "import-timeline"]);
});

it("Save as template is there for an editor and gone for a viewer or a deleted project", () => {
  expect(editMenu(BASE).map((e) => e.id)).toContain("save-template");
  expect(editMenu({ ...BASE, canEdit: false }).map((e) => e.id)).not.toContain("save-template");
  expect(editMenu({ ...BASE, deleted: true }).map((e) => e.id)).not.toContain("save-template");
});

it("a viewer may only copy and select", () => {
  const all = { ...BASE, hasSelection: true, canPaste: true, canUndo: true, canRedo: true };
  // Writing the cut out for another editor changes nothing, so a viewer has that too.
  expect(enabled(editMenu({ ...all, canEdit: false }))).toEqual(["copy", "select-all", "clear-selection", "export-timeline"]);
  expect(byId(editMenu({ ...all, canEdit: false }), "export-timeline").separatorBefore).toBe(true);
  expect(editMenu({ ...all, canEdit: false }).some((e) => e.id === "import-timeline")).toBe(false);
  // The same input for an editor enables everything.
  expect(enabled(editMenu(all))).toEqual(editMenu(all).map((e) => e.id));
});

it("nothing edits while a gesture is live or the project is deleted", () => {
  const all = { ...BASE, hasSelection: true, canPaste: true, canUndo: true, canRedo: true };
  for (const input of [{ ...all, busy: true }, { ...all, deleted: true }]) {
    const entries = editMenu(input);
    const edits = entries.filter((e) => e.edit);
    expect(edits).toHaveLength(input.deleted ? 8 : 10);
    for (const entry of edits) expect(entry.disabled, entry.id).toBe(true);
    // A deleted project has no timeline to write out.
    expect(enabled(entries)).toEqual(input.deleted ? ["copy", "select-all", "clear-selection"] : ["copy", "select-all", "clear-selection", "export-timeline"]);
  }
});

it("undo and redo follow their stacks; cut and delete need a selection; paste needs something copied", () => {
  expect(enabled(editMenu(BASE))).toEqual(["split", "select-all", "clear-selection", "save-template", "import-timeline", "export-timeline"]);
  expect(enabled(editMenu({ ...BASE, canUndo: true }))).toEqual(["undo", "split", "select-all", "clear-selection", "save-template", "import-timeline", "export-timeline"]);
  expect(enabled(editMenu({ ...BASE, canRedo: true }))).toEqual(["redo", "split", "select-all", "clear-selection", "save-template", "import-timeline", "export-timeline"]);
  expect(enabled(editMenu({ ...BASE, hasSelection: true }))).toEqual([
    "cut", "copy", "duplicate", "split", "delete", "ripple-delete", "select-all", "clear-selection", "save-template", "import-timeline", "export-timeline",
  ]);
  expect(enabled(editMenu({ ...BASE, canPaste: true }))).toEqual(["paste", "split", "select-all", "clear-selection", "save-template", "import-timeline", "export-timeline"]);
});

it("the View menu shows the two switches and the zoom limits", () => {
  const entries = viewMenu(BASE);
  expect(entries.map((e) => e.label)).toEqual([
    "Zoom in on the timeline", "Zoom out on the timeline", "Fit the timeline", "Snapping", "Safe area", "Audio meter", "Reset panel sizes", "Keyboard shortcuts",
  ]);
  expect(entries.map((e) => e.id)).toEqual(["zoom-in", "zoom-out", "zoom-fit", "toggle-snapping", "safe-zones", "toggle-audio-meter", "reset-layout", "show-shortcuts"]);
  expect(entries.map((e) => e.command)).toEqual(["zoom-in", "zoom-out", "zoom-fit", "toggle-snapping", undefined, "toggle-audio-meter", undefined, "show-shortcuts"]);
  expect(entries.filter((e) => e.separatorBefore).map((e) => e.id)).toEqual(["toggle-snapping", "reset-layout"]);
  expect(entries.filter((e) => e.checked !== undefined).map((e) => e.id)).toEqual(["toggle-snapping", "safe-zones", "toggle-audio-meter"]);
  expect(byId(entries, "toggle-snapping").checked).toBe(true);
  expect(byId(entries, "safe-zones").checked).toBe(true);
  expect(byId(entries, "toggle-audio-meter").checked).toBe(true);
  const off = viewMenu({ ...BASE, snapping: false, showSafeZones: false, showAudioMeter: false });
  expect(byId(off, "toggle-snapping").checked).toBe(false);
  expect(byId(off, "safe-zones").checked).toBe(false);
  expect(byId(off, "toggle-audio-meter").checked).toBe(false);
  expect(enabled(entries)).toEqual(entries.map((e) => e.id));
  expect(enabled(viewMenu({ ...BASE, canZoomIn: false }))).not.toContain("zoom-in");
  expect(byId(viewMenu({ ...BASE, canZoomIn: false }), "zoom-in").disabled).toBe(true);
  expect(byId(viewMenu({ ...BASE, canZoomOut: false }), "zoom-out").disabled).toBe(true);
  expect(byId(viewMenu({ ...BASE, canZoomOut: false }), "zoom-in").disabled).toBe(false);
  // Nothing in the View menu changes the project.
  expect(entries.filter((e) => e.edit)).toEqual([]);
  // A viewer and a deleted project still view.
  expect(enabled(viewMenu({ ...BASE, canEdit: false, deleted: true, busy: true }))).toEqual(entries.map((e) => e.id));
});

it("topMenuInput reads the store", () => {
  const store = makeStore();
  const { doc } = store.getState();
  expect(topMenuInput(store.getState(), false)).toEqual({
    canEdit: true,
    deleted: false,
    busy: false,
    hasSelection: false,
    canUndo: false,
    canRedo: false,
    canPaste: false,
    snapping: true,
    showSafeZones: false, // hidden at first
    showAudioMeter: true, // shown at first
    canZoomIn: true,
    canZoomOut: true,
  });
  store.getState().select(["x1"]);
  store.getState().setGesture([{ op: "move_clip", clipId: "x1", start: 5 }]);
  store.getState().setZoom(zoomLimits(docDuration(doc), doc.fps).max);
  const input = topMenuInput(store.getState(), true);
  expect(input).toMatchObject({ hasSelection: true, busy: true, canZoomIn: false, canZoomOut: true, canPaste: true });

  store.getState().commitGesture("move");
  store.getState().setZoom(ZOOM_MIN);
  expect(topMenuInput(store.getState(), false)).toMatchObject({ busy: false, canUndo: true, canRedo: false, canZoomIn: true, canZoomOut: false });
  store.getState().undo();
  store.getState().setSnapping(false);
  store.getState().toggleSafeZones();
  store.getState().setStatus("deleted");
  expect(topMenuInput(store.getState(), false)).toMatchObject({ canUndo: false, canRedo: true, snapping: false, showSafeZones: true, deleted: true });
  expect(topMenuInput(makeStore({ canEdit: false }).getState(), false).canEdit).toBe(false);
});

it("zoomLimits gives the toolbar's limits", () => {
  expect(zoomLimits(120, 30)).toEqual({ min: 0.02, max: 40 });
  expect(zoomLimits(120, 30)).toEqual({ min: ZOOM_MIN, max: ZOOM_MAX });
  expect(zoomLimits(1_080_000, 30).max).toBeCloseTo(8_000_000 / 1_080_900, 6);
  expect(zoomLimits(1_080_000, 30).max).toBe(clampZoom(ZOOM_MAX, 1_080_000, 30));
  expect(zoomLimits(1_080_000, 30).min).toBe(0.02);
  const long = zoomLimits(400_000_000, 30);
  expect(long.min).toBe(long.max);
  expect(long.max).toBeLessThan(0.02);
});

it("trackMenu disables Duplicate on Captions and Remove on a locked track", () => {
  const store = makeStore();
  const t1 = trackMenu(store.getState(), "t1");
  expect(t1.map((e) => [e.id, e.label])).toEqual([
    ["rename", "Rename"], ["duplicate", "Duplicate"], ["up", "Move up"], ["down", "Move down"],
    ["locked", "Lock track"], ["hidden", "Hide track"], ["remove", "Remove track"],
  ]);
  for (const entry of t1) expect([entry.edit, entry.command], entry.id).toEqual([true, undefined]);
  expect(t1.filter((e) => e.separatorBefore).map((e) => e.id)).toEqual(["locked", "remove"]);
  expect(t1.filter((e) => e.danger).map((e) => e.id)).toEqual(["remove"]);
  expect(enabled(t1)).toEqual(["rename", "duplicate", "up", "down", "locked", "hidden", "remove"]);

  // Rows top to bottom: cap, t1, v1, then audio a1.
  expect(enabled(trackMenu(store.getState(), "cap"))).toEqual(["rename", "down", "locked", "hidden", "remove"]);
  // A track's switches are in its menu too: a video track hides and mutes, an audio track only mutes.
  expect(enabled(trackMenu(store.getState(), "v1"))).toEqual(["rename", "duplicate", "up", "locked", "hidden", "muted", "remove"]);
  expect(enabled(trackMenu(store.getState(), "a1"))).toEqual(["rename", "duplicate", "locked", "muted", "remove"]);

  store.getState().edit([{ op: "update_track", trackId: "t1", patch: { locked: true } }], "track change");
  const locked = byId(trackMenu(store.getState(), "t1"), "remove");
  expect(locked).toMatchObject({ label: "Remove track (unlock first)", danger: true, separatorBefore: true, disabled: true });
  expect(enabled(trackMenu(store.getState(), "t1"))).toEqual(["rename", "duplicate", "up", "down", "locked", "hidden"]);
  expect(byId(trackMenu(store.getState(), "t1"), "locked").label).toBe("Unlock track");

  const full = sampleDoc();
  for (let i = full.tracks.length; i < LIMITS.tracksPerProject; i++) {
    full.tracks.push({ id: `a${i}`, kind: "audio", name: `Audio ${i}`, muted: false, hidden: false, locked: false, clips: [] });
  }
  expect(byId(trackMenu(makeStore({ doc: full }).getState(), "t1"), "duplicate").disabled).toBe(true);

  const viewer = trackMenu(makeStore({ canEdit: false }).getState(), "t1");
  expect(viewer.map((e) => e.id)).toEqual(["rename", "duplicate", "up", "down", "locked", "hidden", "remove"]);
  expect(enabled(viewer)).toEqual([]);
});

const ids = (entries: MenuEntry[]) => entries.map((e) => e.id);
const lockTrack = (store: ReturnType<typeof makeStore>, trackId: string) =>
  store.getState().edit([{ op: "update_track", trackId, patch: { locked: true } }], "track change");

it("clipMenu follows the selection and the playhead", () => {
  const store = makeStore();
  const st = () => store.getState();
  st().select(["x1"]);
  st().seek(30);
  const entries = clipMenu(st());
  expect(entries.map((e) => e.label)).toEqual(["Cut", "Copy", "Duplicate", "Split at the playhead", "Edit text", "Crop", "Reset crop", "Add impact here", "Add whoosh here", "Add riser here", "Nest", "Delete"]);
  expect(ids(entries)).toEqual(["cut", "copy", "duplicate", "split", "edit-text", "crop", "reset-crop", "sound-impact", "sound-whoosh", "sound-riser", "nest", "delete"]);
  const plain = ["edit-text", "crop", "reset-crop", "sound-impact", "sound-whoosh", "sound-riser", "nest"]; // these are no commands: they have no key
  for (const entry of entries.filter((e) => !plain.includes(e.id))) expect(entry.command).toBe(entry.id);
  for (const entry of entries.filter((e) => plain.includes(e.id))) expect(entry.command).toBeUndefined();
  expect(entries.filter((e) => e.separatorBefore).map((e) => e.id)).toEqual(["duplicate", "split", "sound-impact", "nest", "delete"]);
  expect(entries.filter((e) => e.danger).map((e) => e.id)).toEqual(["delete"]);
  // edit follows the shortcut table: Copy changes nothing.
  expect(entries.filter((e) => e.edit).map((e) => e.id)).toEqual(["cut", "duplicate", "split", "edit-text", "crop", "reset-crop", "sound-impact", "sound-whoosh", "sound-riser", "nest", "delete"]);
  // x1 is not cropped, and it starts the project: an impact can land on its first frame, but nothing can lead up to it.
  expect(enabled(entries)).toEqual(["cut", "copy", "duplicate", "split", "edit-text", "crop", "sound-impact", "nest", "delete"]);
  // Two clips keep the original five; the video among them adds its sound's two and its speed's two.
  st().select(["c1", "x1"]);
  expect(clipMenu(st()).map((e) => e.label)).toEqual(["Cut", "Copy", "Duplicate", "Split at the playhead", "Mute", "Separate audio", "Reverse", "Freeze frame", "Link clips", "Nest clips", "Delete"]);
  st().select(["x1"]);

  st().seek(70);
  expect(enabled(clipMenu(st()))).toEqual(["cut", "copy", "duplicate", "edit-text", "crop", "sound-impact", "nest", "delete"]);

  st().seek(30);
  lockTrack(store, "t1");
  // A sound for the clip's cut goes on an audio track and changes nothing on the locked one.
  expect(enabled(clipMenu(st()))).toEqual(["copy", "duplicate", "sound-impact"]);
  // One selected clip on a locked track is enough.
  st().select(["x1", "c1"]);
  expect(byId(clipMenu(st()), "cut").disabled).toBe(true);
  expect(byId(clipMenu(st()), "delete").disabled).toBe(true);
  st().select(["c1"]);
  // The playhead is at c1's end, off the clip, so there is no frame of it to freeze.
  expect(enabled(clipMenu(st()))).toEqual(["cut", "copy", "duplicate", "crop", "mute-clip", "separate-audio", "reverse-clip", "sound-impact", "nest", "delete"]);
});

it("clipMenu offers a sound for the cut where one picture or title starts, and greys what has no room to lead up to it", () => {
  const store = makeStore();
  const st = () => store.getState();
  const sounds = () => clipMenu(st()).filter((e) => e.id.startsWith("sound-")).map((e) => [e.id, e.label, !e.disabled]);
  // x2 starts three seconds in: there is room before it for a whoosh to pass and a riser to build.
  st().select(["x2"]);
  expect(sounds()).toEqual([["sound-impact", "Add impact here", true], ["sound-whoosh", "Add whoosh here", true], ["sound-riser", "Add riser here", true]]);
  // c2 starts one second in: the riser loses its beginning but still fits.
  st().select(["c2"]);
  expect(sounds().map(([, , on]) => on)).toEqual([true, true, true]);
  // c1 starts the project.
  st().select(["c1"]);
  expect(sounds().map(([, , on]) => on)).toEqual([true, false, false]);
  // Not for several clips at once, and not for a sound.
  st().select(["c2", "x2"]);
  expect(sounds()).toEqual([]);
  const withSong = makeStore({ doc: { ...sampleDoc(), tracks: sampleDoc().tracks.map((t) => (t.id === "a1" ? { ...t, clips: [video("m1", 0, 300, { type: "audio", assetId: "song" })] } : t)) } });
  withSong.getState().select(["m1"]);
  expect(clipMenu(withSong.getState()).some((e) => e.id.startsWith("sound-"))).toBe(false);
});

it("clipMenu offers Mute and Separate audio for clips that sound", () => {
  const store = makeStore();
  const st = () => store.getState();
  const sound = () => clipMenu(st()).filter((e) => e.id === "mute-clip" || e.id === "separate-audio");
  // A text clip has no sound.
  st().select(["x1"]);
  expect(sound()).toEqual([]);
  // A video: both, as commands that edit, with a line above the first.
  st().select(["c1"]);
  expect(sound()).toEqual([
    { id: "mute-clip", label: "Mute", command: "mute-clip", disabled: false, separatorBefore: true, edit: true },
    { id: "separate-audio", label: "Separate audio", command: "separate-audio", disabled: false, edit: true },
  ]);
  // Silent already: Unmute, and nothing left to separate.
  st().edit([{ op: "update_clip", clipId: "c1", patch: { volume: 0 } }], "volume change");
  expect(sound().map((e) => [e.label, e.disabled])).toEqual([["Unmute", false], ["Separate audio", true]]);
  // An audio clip is muted too, but has nothing to separate from.
  st().edit([{ op: "add_clip", trackId: "a1", clip: video("m9", 0, 30, { type: "audio", assetId: "song" }) }], "add");
  st().select(["m9"]);
  expect(sound().map((e) => e.label)).toEqual(["Mute"]);
  // On a locked track neither runs.
  lockTrack(store, "a1");
  expect(sound().map((e) => e.disabled)).toEqual([true]);
});

it("after Separate audio the clip menu offers Unlink clips, which takes the pair apart", () => {
  const store = makeStore();
  const st = () => store.getState();
  const links = () => clipMenu(st()).filter((e) => e.id === "group-clips" || e.id === "ungroup-clips");
  // One clip on its own: neither.
  st().select(["c1"]);
  expect(links()).toEqual([]);
  // Two clips that are not linked: Link clips, a command with a line above it, and no Unlink.
  st().select(["c1", "x1"]);
  expect(links()).toEqual([{ id: "group-clips", label: "Link clips", command: "group-clips", disabled: false, separatorBefore: true, edit: true }]);
  // Separate audio links the video and its new sound clip.
  st().select(["c1"]);
  separateAudio(store);
  // It selects the new sound clip; that one alone is enough to offer Unlink.
  const pair = ["c1", ...st().selection.clipIds];
  expect(pair).toHaveLength(2);
  expect(findClip(st().doc, "c1")!.clip.group).toBeTruthy();
  expect(links()).toEqual([{ id: "ungroup-clips", label: "Unlink clips", command: "ungroup-clips", disabled: false, separatorBefore: true, edit: true }]);
  // The nest entry follows without a line of its own.
  const entries = clipMenu(st());
  expect(byId(entries, "nest").separatorBefore).toBe(false);
  // Unlink runs on the pair: the two are no longer in a group, and the menu stops offering it.
  st().select(pair);
  ungroupSelection(store);
  for (const id of pair) expect(findClip(st().doc, id)!.clip.group ?? null).toBeNull();
  expect(links().map((e) => e.id)).toEqual(["group-clips"]);
  // On a locked track Unlink is greyed.
  linkSelection(store);
  lockTrack(store, findClip(st().doc, "c1")!.track.id);
  expect(links().map((e) => [e.id, e.disabled])).toEqual([["ungroup-clips", true]]);
});

it("the clip menu offers Crop for one video, image or text", () => {
  const store = makeStore();
  const st = () => store.getState();
  const crop = () => clipMenu(st()).find((e) => e.id === "crop");
  for (const id of ["c1", "x1"]) {
    st().select([id]);
    const labels = clipMenu(st()).map((e) => e.label);
    expect(labels.indexOf("Crop"), id).toBe(labels.indexOf("Reset crop") - 1);
    expect(crop(), id).toEqual({ id: "crop", label: "Crop", disabled: false, edit: true });
  }
  // An image too, but not audio.
  const doc = sampleDoc();
  doc.tracks[0].clips[0] = video("c1", 0, 30, { type: "image" });
  doc.tracks[3].clips = [video("au", 0, 30, { type: "audio" })];
  const other = makeStore({ doc });
  other.getState().select(["c1"]);
  expect(ids(clipMenu(other.getState()))).toContain("crop");
  other.getState().select(["au"]);
  expect(ids(clipMenu(other.getState()))).not.toContain("crop");
  // Two clips: none.
  st().select(["c1", "x1"]);
  expect(crop()).toBeUndefined();
  // Mid-gesture or on a locked track it is greyed.
  st().select(["x1"]);
  st().setGesture([{ op: "move_clip", clipId: "x2", start: 95 }]);
  expect(crop()!.disabled).toBe(true);
  st().setGesture(null);
  expect(crop()!.disabled).toBe(false);
  lockTrack(store, "t1");
  expect(crop()!.disabled).toBe(true);
});

it("the clip menu offers Edit text for one text clip", () => {
  const store = makeStore();
  const st = () => store.getState();
  const editText = () => clipMenu(st()).find((e) => e.id === "edit-text");
  st().select(["x1"]);
  const labels = clipMenu(st()).map((e) => e.label);
  expect(labels.indexOf("Edit text")).toBe(labels.indexOf("Split at the playhead") + 1);
  expect(editText()).toEqual({ id: "edit-text", label: "Edit text", disabled: false, edit: true });
  // Not for a video, an image, audio, or two clips.
  st().select(["c1"]);
  expect(editText()).toBeUndefined();
  const doc = sampleDoc();
  doc.tracks[0].clips[0] = video("c1", 0, 30, { type: "image" });
  doc.tracks[3].clips = [video("au", 0, 30, { type: "audio" })];
  const other = makeStore({ doc });
  for (const id of ["c1", "au"]) {
    other.getState().select([id]);
    expect(ids(clipMenu(other.getState())), id).not.toContain("edit-text");
  }
  st().select(["x1", "x2"]);
  expect(editText()).toBeUndefined();
  // Greyed mid-gesture and on a locked track.
  st().select(["x1"]);
  st().setGesture([{ op: "move_clip", clipId: "x2", start: 95 }]);
  expect(editText()!.disabled).toBe(true);
  st().setGesture(null);
  lockTrack(store, "t1");
  expect(editText()!.disabled).toBe(true);
  // A viewer never sees it.
  const viewer = makeStore({ canEdit: false });
  viewer.getState().select(["x1"]);
  expect(ids(rightClickEntries(clipMenu(viewer.getState()), false))).toEqual(["copy"]);
});

it("the clip menu offers Reset crop for one video, image or text", () => {
  const store = makeStore();
  const st = () => store.getState();
  const crop = (clipId: string) =>
    st().edit([{ op: "update_clip", clipId, patch: { transform: { crop: { left: 0.1, top: 0, right: 0, bottom: 0 } } } }], "crop");
  const resetCrop = () => clipMenu(st()).find((e) => e.id === "reset-crop");
  for (const id of ["c1", "x1"]) {
    st().select([id]);
    const labels = clipMenu(st()).map((e) => e.label);
    expect(labels.indexOf("Reset crop"), id).toBeGreaterThan(labels.indexOf("Split at the playhead"));
    expect(labels.indexOf("Reset crop"), id).toBe(labels.indexOf("Crop") + 1);
    expect(resetCrop(), id).toMatchObject({ label: "Reset crop", edit: true, disabled: true });
    expect(resetCrop()!.command).toBeUndefined();
    expect(resetCrop()!.separatorBefore).toBeUndefined();
  }
  // An image too, but not audio.
  const doc = sampleDoc();
  doc.tracks[0].clips[0] = video("c1", 0, 30, { type: "image" });
  doc.tracks[3].clips = [video("au", 0, 30, { type: "audio" })];
  const other = makeStore({ doc });
  other.getState().select(["c1"]);
  expect(ids(clipMenu(other.getState()))).toContain("reset-crop");
  other.getState().select(["au"]);
  expect(ids(clipMenu(other.getState()))).not.toContain("reset-crop");
  // Two clips: none.
  st().select(["c1", "x1"]);
  expect(resetCrop()).toBeUndefined();

  // Cropped, it can run; on a locked track or mid-gesture it cannot.
  crop("x1");
  st().select(["x1"]);
  expect(resetCrop()!.disabled).toBe(false);
  st().setGesture([{ op: "move_clip", clipId: "x2", start: 95 }]);
  expect(resetCrop()!.disabled).toBe(true);
  st().setGesture(null);
  lockTrack(store, "t1");
  expect(resetCrop()!.disabled).toBe(true);
});

it("laneMenu on a track's row offers Duplicate track and Remove track; below the last row it does not", () => {
  const store = makeStore();
  const st = () => store.getState();
  const row = laneMenu(st(), true, "v1");
  expect(ids(row)).toEqual(["paste", "track-duplicate", "track-remove", "add-video", "add-overlay", "add-text", "add-shape", "add-audio", "adjustment-layer", "light", "camera"]);
  expect(row.map((e) => e.label)).toEqual([
    "Paste", "Duplicate track", "Remove track", "Add video track", "Add overlay track", "Add text track", "Add shapes track", "Add audio track", "Add adjustment layer", "Add light", "Add camera",
  ]);
  expect(row.filter((e) => e.separatorBefore).map((e) => e.id)).toEqual(["track-duplicate", "add-video", "adjustment-layer"]);
  expect(row.filter((e) => e.danger).map((e) => e.id)).toEqual(["track-remove"]);
  for (const entry of row) expect([entry.edit, entry.command], entry.id).toEqual([true, undefined]);
  expect(enabled(row)).toEqual(ids(row));

  const below = laneMenu(st(), true, null);
  expect(ids(below)).toEqual(["paste", "add-video", "add-overlay", "add-text", "add-shape", "add-audio", "adjustment-layer", "light", "camera"]);
  expect(below.filter((e) => e.separatorBefore).map((e) => e.id)).toEqual(["add-video", "adjustment-layer"]);
  // A track that is not there is the same as none.
  expect(ids(laneMenu(st(), true, "gone"))).toEqual(ids(below));

  expect(byId(laneMenu(st(), false, "v1"), "paste").disabled).toBe(true);
  expect(byId(laneMenu(st(), true, "cap"), "track-duplicate").disabled).toBe(true);
  lockTrack(store, "v1");
  const locked = byId(laneMenu(st(), true, "v1"), "track-remove");
  expect(locked).toMatchObject({ label: "Remove track (unlock first)", danger: true, disabled: true });
  expect(byId(laneMenu(st(), true, "v1"), "track-duplicate").disabled).toBe(false);
});

it("laneMenu leaves out Captions when the project has one, and disables adding in a full project", () => {
  const doc = sampleDoc();
  doc.tracks = doc.tracks.filter((t) => t.kind !== "caption");
  const noCaptions = laneMenu(makeStore({ doc }).getState(), true, null);
  expect(ids(noCaptions)).toEqual(["paste", "add-video", "add-overlay", "add-text", "add-shape", "add-audio", "add-caption", "adjustment-layer", "light", "camera"]);
  expect(byId(noCaptions, "add-caption").label).toBe("Add captions track");
  expect(enabled(noCaptions)).toEqual(ids(noCaptions));

  const full = sampleDoc();
  for (let i = full.tracks.length; i < LIMITS.tracksPerProject; i++) {
    full.tracks.push({ id: `a${i}`, kind: "audio", name: `Audio ${i}`, muted: false, hidden: false, locked: false, clips: [] });
  }
  const entries = laneMenu(makeStore({ doc: full }).getState(), true, "v1");
  expect(enabled(entries)).toEqual(["paste", "track-remove"]);
  // One short of full, they come back.
  full.tracks.pop();
  expect(enabled(laneMenu(makeStore({ doc: full }).getState(), true, null))).toEqual(["paste", "add-video", "add-overlay", "add-text", "add-shape", "add-audio", "adjustment-layer", "light", "camera"]);
});

it("clipMenu and laneMenu grey every editing entry once the project is deleted", () => {
  const store = makeStore();
  store.getState().select(["x1"]);
  store.getState().seek(30);
  store.getState().setStatus("deleted");
  expect(enabled(clipMenu(store.getState()))).toEqual(["copy"]);
  expect(enabled(laneMenu(store.getState(), true, "v1"))).toEqual([]);
});

it("clipMenu and laneMenu grey every editing entry while a gesture is live", () => {
  const store = makeStore();
  const st = () => store.getState();
  st().select(["x1"]);
  st().seek(30);
  st().setGesture([{ op: "move_clip", clipId: "x1", start: 5 }]);
  const clip = clipMenu(st());
  expect(clip.filter((e) => e.edit)).toHaveLength(11);
  expect(enabled(clip)).toEqual(["copy"]);
  const lane = laneMenu(st(), true, "v1");
  expect(lane.filter((e) => e.edit)).toHaveLength(lane.length);
  expect(enabled(lane)).toEqual([]);
});

it("the media tile and text preset menus", () => {
  const asset = assetMenu();
  expect(asset.map((e) => [e.id, e.label])).toEqual([["add", "Add to timeline"], ["monitor", "Open in source monitor"], ["rename", "Rename"], ["event", "Set event"], ["remove", "Remove"]]);
  expect(asset.filter((e) => e.separatorBefore).map((e) => e.id)).toEqual(["rename"]);
  expect(asset.filter((e) => e.danger).map((e) => e.id)).toEqual(["remove"]);
  for (const entry of asset) expect([entry.edit, !!entry.disabled], entry.id).toEqual([true, false]);
  expect(presetMenu()).toEqual([{ id: "add", label: "Add to timeline", edit: true }]);
});

it("a viewer's right-click keeps only what a viewer can use", () => {
  const store = makeStore({ canEdit: false });
  store.getState().select(["x1"]);
  store.getState().seek(30);
  const clip = rightClickEntries(clipMenu(store.getState()), false);
  expect(ids(clip)).toEqual(["copy"]);
  expect(clip[0].separatorBefore).toBeUndefined();
  expect("separatorBefore" in clip[0]).toBe(false);
  expect(rightClickEntries(laneMenu(store.getState(), true, "v1"), false)).toEqual([]);
  expect(rightClickEntries(laneMenu(store.getState(), true, null), false)).toEqual([]);
  expect(rightClickEntries(trackMenu(store.getState(), "t1"), false)).toEqual([]);
  expect(rightClickEntries(assetMenu(), false)).toEqual([]);
  expect(rightClickEntries(presetMenu(), false)).toEqual([]);
  // An editor keeps everything, as it was.
  const editor = makeStore();
  editor.getState().select(["x1"]);
  expect(rightClickEntries(clipMenu(editor.getState()), true)).toEqual(clipMenu(editor.getState()));
});

it("the preview menu offers Paste and the Safe area switch, and a viewer only the switch", () => {
  const store = makeStore();
  const st = () => store.getState();
  const entries = previewMenu(st(), false);
  expect(entries).toEqual([
    { id: "paste", label: "Paste", command: "paste", disabled: true, edit: true },
    { id: "safe-zones", label: "Safe area", checked: false, separatorBefore: true },
  ]);
  expect(byId(previewMenu(st(), true), "paste").disabled).toBe(false);
  st().toggleSafeZones();
  expect(byId(previewMenu(st(), true), "safe-zones").checked).toBe(true);
  // Paste is an edit: greyed while a gesture is live, and in a deleted project.
  st().setGesture([{ op: "update_clip", clipId: "x1", patch: { transform: { x: 0.4 } } }]);
  expect(byId(previewMenu(st(), true), "paste").disabled).toBe(true);
  st().setGesture(null);
  expect(byId(previewMenu(st(), true), "paste").disabled).toBe(false);
  st().setStatus("deleted");
  expect(byId(previewMenu(st(), true), "paste").disabled).toBe(true);

  const viewer = makeStore({ canEdit: false }).getState();
  const kept = rightClickEntries(previewMenu(viewer, false), false);
  expect(ids(kept)).toEqual(["safe-zones"]);
  expect("separatorBefore" in kept[0]).toBe(false);
  expect(byId(previewMenu(viewer, true), "paste").disabled).toBe(true);
});

it("rightClickEntries drops the separator before the first entry left", () => {
  const entries: MenuEntry[] = [{ id: "a", label: "A", edit: true }, { id: "b", label: "B", separatorBefore: true }];
  expect(rightClickEntries(entries, false)).toEqual([{ id: "b", label: "B" }]);
  expect("separatorBefore" in rightClickEntries(entries, false)[0]).toBe(false);
  expect(rightClickEntries(entries, true)).toEqual(entries);
  expect(rightClickEntries([{ id: "a", label: "A", separatorBefore: true }, { id: "b", label: "B", separatorBefore: true }], true)).toEqual([
    { id: "a", label: "A" },
    { id: "b", label: "B", separatorBefore: true },
  ]);
});

const LESSONS: GuideLink[] = [
  { title: "The basics", path: "/learn", chapters: ["Welcome", "Export"] },
  { title: "Sound", path: "/learn/sound", chapters: ["Levels"] },
];

it("Help lists the guide's lessons by name, then the keyboard shortcuts under a line", () => {
  const entries = helpMenu(BASE, LESSONS);
  expect(entries.map((e) => [e.id, e.label, e.separatorBefore ?? false])).toEqual([
    ["guide:0", "The basics", false],
    ["guide:1", "Sound", false],
    ["help:agents", "AI agents", true],
    ["show-shortcuts", "Keyboard shortcuts", false],
  ]);
  // Without the guide, Help still leads to the AI agents page and the shortcuts.
  expect(helpMenu(BASE, []).map((e) => [e.id, e.separatorBefore ?? false])).toEqual([["help:agents", false], ["show-shortcuts", false]]);
  // Opening a lesson changes nothing in the project, so a viewer and a deleted project's editor have it too.
  expect(helpMenu({ ...BASE, canEdit: false, deleted: true }, LESSONS).every((e) => !e.disabled)).toBe(true);
});

it("a Help entry leads to its lesson, and nothing else is taken for one", () => {
  expect(guideLinkOf("guide:1", LESSONS)).toBe(LESSONS[1]);
  expect(guideLinkOf("help:agents", [])).toMatchObject({ title: "AI agents", path: "/agents" });
  for (const id of ["guide:2", "guide:", "guide:x", "undo", "xguide:0", "guide:0 "]) expect(guideLinkOf(id, LESSONS)).toBeUndefined();
});


it("a caption clip's menu offers Split into lines, no Crop, and no Nest", () => {
  const doc = sampleDoc();
  doc.tracks[0].clips = [video("c1", 0, 90)];
  const words = [
    { t: "hello", s: 0, e: 400 },
    { t: "there.", s: 450, e: 900 },
    { t: "second", s: 1000, e: 1400 },
  ];
  const store = makeStore({ doc });
  const st = () => store.getState();
  expect(st().edit(captionOps(st().doc, { assetId: "a", words, clipIds: ["c1"], fonts: DEFAULT_BRAND_FONTS }), "auto captions").ok).toBe(true);
  const cap = st().doc.tracks.find((t) => t.kind === "caption")!.clips[0];
  st().select([cap.id]);
  const entries = clipMenu(st());
  expect(entries.map((e) => e.id)).not.toContain("crop");
  expect(byId(entries, "split-lines")).toMatchObject({ label: "Split into lines", disabled: false, edit: true });
  expect(byId(entries, "nest").disabled).toBe(true);
  splitIntoLines(store);
  expect(st().doc.tracks.find((t) => t.kind === "caption")!.clips).toHaveLength(2);
  expect(st().undoStack.at(-1)?.label).toBe("split captions into lines");
  // One line each now: nothing more to split.
  st().select([cap.id]);
  expect(byId(clipMenu(st()), "split-lines").disabled).toBe(true);
});
