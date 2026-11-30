import { describe, expect, it } from "vitest";
import { addCamera } from "@/lib/editor/actions";
import { CAMERA_SECONDS, addCameraOps } from "@/lib/editor/camera";
import { laneMenu } from "@/lib/editor/menus";
import { MESSAGES } from "@/lib/editor/messages";
import { findClip } from "@/lib/editor/store";
import { LIMITS } from "@/lib/limits";
import { DEFAULT_TRANSFORM, applyOps, prepareOps, type TimelineDoc } from "@/lib/timeline";
import { makeStore, noticesOf, sampleDoc, video } from "./fixtures";

// Adding a camera from the editor: at the playhead, in front of every picture, as an adjustment layer goes.

const ids = { clip: "k1", track: "o1" };
const run = (doc: TimelineDoc, plan: ReturnType<typeof addCameraOps>) => {
  if (!plan.ok) throw new Error(plan.reason);
  return applyOps(doc, prepareOps(plan.ops)).doc;
};

describe("a new camera", () => {
  it("goes on the front-most picture track where it is free, for five seconds, looking at the middle at its own size", () => {
    const doc = sampleDoc();
    const plan = addCameraOps(doc, 70, ids);
    expect(plan).toEqual({ ok: true, clipId: "k1", ops: [{ op: "add_clip", trackId: "v1", clip: { id: "k1", type: "camera", start: 70, duration: CAMERA_SECONDS * doc.fps, transform: { ...DEFAULT_TRANSFORM } } }] });
    expect(findClip(run(doc, plan), "k1")?.track.id).toBe("v1");
  });

  it("stops before the next clip on that track", () => {
    const doc = sampleDoc();
    doc.tracks[0].clips.push(video("c3", 100, 30));
    const plan = addCameraOps(doc, 70, ids);
    expect(plan.ok && plan.ops[0]).toMatchObject({ op: "add_clip", trackId: "v1", clip: { start: 70, duration: 30 } });
  });

  it("gets an overlay track of its own right in front of the pictures where that track is taken, under the text", () => {
    const doc = run(sampleDoc(), addCameraOps(sampleDoc(), 10, ids));
    expect(doc.tracks.map((t) => [t.id, t.kind])).toEqual([["v1", "video"], ["o1", "overlay"], ["t1", "text"], ["cap", "caption"], ["a1", "audio"]]);
    expect(doc.tracks[1].name).toBe("Overlay 1");
    expect(findClip(doc, "k1")?.clip).toMatchObject({ type: "camera", start: 10 });
  });

  it("is refused when it needs a track and the project holds as many as it can", () => {
    const doc = sampleDoc();
    while (doc.tracks.length < LIMITS.tracksPerProject) doc.tracks.push({ id: `x${doc.tracks.length}`, kind: "overlay", name: `Extra ${doc.tracks.length}`, muted: false, hidden: false, locked: false, clips: [] });
    // The top picture track is the last overlay, which is free: it goes there.
    expect(addCameraOps(doc, 10, ids).ok).toBe(true);
    doc.tracks.at(-1)!.locked = true;
    expect(addCameraOps(doc, 10, ids)).toEqual({ ok: false, reason: "tracks" });
  });
});

describe("from the editor", () => {
  it("lands at the playhead, is selected, and undoes in one step", () => {
    const store = makeStore();
    store.getState().seek(12);
    const id = addCamera(store)!;
    expect(store.getState().selection.clipIds).toEqual([id]);
    expect(findClip(store.getState().doc, id)?.clip).toMatchObject({ type: "camera", start: 12, duration: CAMERA_SECONDS * store.getState().doc.fps });
    expect(store.getState().queue.map((edit) => edit.label)).toEqual(["add camera"]);
    store.getState().undo();
    expect(findClip(store.getState().doc, id)).toBeNull();
    expect(store.getState().doc.tracks.map((t) => t.kind)).toEqual(["video", "text", "caption", "audio"]);
  });

  it("a viewer adds nothing, and a full project says why", () => {
    const viewer = makeStore({ canEdit: false });
    expect(addCamera(viewer)).toBeNull();
    expect(viewer.getState().queue).toEqual([]);
    const doc = sampleDoc();
    while (doc.tracks.length < LIMITS.tracksPerProject) doc.tracks.push({ id: `x${doc.tracks.length}`, kind: "overlay", name: `Extra ${doc.tracks.length}`, muted: false, hidden: false, locked: true, clips: [] });
    const full = makeStore({ doc });
    const notices = noticesOf(full);
    expect(addCamera(full)).toBeNull();
    expect(notices).toEqual([MESSAGES.noRoomForCamera]);
  });

  it("the timeline's menu offers it, greyed where it has no room and for a viewer", () => {
    const entry = (store: ReturnType<typeof makeStore>) => laneMenu(store.getState(), false, null).find((e) => e.id === "camera")!;
    expect(entry(makeStore())).toMatchObject({ label: "Add camera", disabled: false, edit: true });
    expect(entry(makeStore({ canEdit: false })).disabled).toBe(true);
    const doc = sampleDoc();
    while (doc.tracks.length < LIMITS.tracksPerProject) doc.tracks.push({ id: `x${doc.tracks.length}`, kind: "overlay", name: `Extra ${doc.tracks.length}`, muted: false, hidden: false, locked: true, clips: [] });
    expect(entry(makeStore({ doc })).disabled).toBe(true);
  });
});
