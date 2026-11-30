import { describe, expect, it } from "vitest";
import { builtInSound } from "@/lib/audio/sfx-catalogue";
import { addSoundAtCut } from "@/lib/editor/actions";
import { MESSAGES } from "@/lib/editor/messages";
import { CUT_SOUNDS, cutSoundOps, soundHitFrame, type CutSound } from "@/lib/editor/sound-design";
import { findClip } from "@/lib/editor/store";
import { LIMITS } from "@/lib/limits";
import { applyOps, prepareOps, type MediaClip, type OpInput, type TimelineDoc } from "@/lib/timeline";
import { makeStore, noticesOf, sampleDoc, video } from "./fixtures";

// The sample project: v1 [c1 0-30, c2 30-60] · t1 [x1 0-60, x2 90-120] · cap · a1, at 30 frames a second.
let made = 0;
const genId = () => `n${++made}`;
// The audio clip the ops add, with the track it goes on.
function added(doc: TimelineDoc, clipId: string, kind: CutSound) {
  const result = cutSoundOps(doc, clipId, kind, genId);
  if (!result.ok) throw new Error(result.why);
  const op = result.ops.find((o): o is Extract<OpInput, { op: "add_clip" }> => o.op === "add_clip")!;
  // The ops are ones the engine takes as they are.
  applyOps(doc, prepareOps(result.ops));
  return { ...result, trackId: op.trackId, clip: op.clip as MediaClip };
}

describe("a built-in sound put on the cut where a clip starts", () => {
  it("offers an impact, a whoosh and a riser, each a sound of the kit", () => {
    expect(CUT_SOUNDS.map((s) => [s.kind, s.label, s.sound])).toEqual([
      ["impact", "Add impact here", "sfx:impact-hard"],
      ["whoosh", "Add whoosh here", "sfx:whoosh-short"],
      ["riser", "Add riser here", "sfx:riser-short"],
    ]);
    for (const s of CUT_SOUNDS) expect(builtInSound(s.sound), s.sound).toBeDefined();
  });

  it("an impact starts on the clip's first frame and plays whole", () => {
    const { clip, trackId } = added(sampleDoc(), "c2", "impact");
    expect(trackId).toBe("a1");
    expect(clip).toMatchObject({ type: "audio", assetId: "sfx:impact-hard", start: 30, duration: 36, in: 0, speed: 1, volume: 1 });
  });

  it("a whoosh has its pass on the cut: it starts its anchor's whole frames before it", () => {
    // 0.26 s to the pass is 7.8 frames, so 7: the pass falls inside the cut's own frame, never before the cut. The
    // sound is 15 frames long.
    expect(added(sampleDoc(), "c2", "whoosh").clip).toMatchObject({ assetId: "sfx:whoosh-short", start: 23, duration: 15, in: 0 });
    expect(added(sampleDoc(), "x2", "whoosh").clip).toMatchObject({ start: 83, duration: 15, in: 0 });
  });

  it("a riser reaches its top on the cut and is let go just after it", () => {
    // 1.44 s to the top is 43 frames; the sound is 45 frames long, so it runs two frames past the cut.
    expect(added(sampleDoc(), "x2", "riser").clip).toMatchObject({ assetId: "sfx:riser-short", start: 47, duration: 45, in: 0 });
  });

  it("near the project's start the sound loses its beginning, never its place on the cut", () => {
    // c2 starts at frame 30: the riser's first 13 frames have nowhere to go.
    const { clip } = added(sampleDoc(), "c2", "riser");
    expect(clip).toMatchObject({ start: 0, in: 13, duration: 32 });
    expect(clip.in + (30 - clip.start)).toBe(43); // its top is still on frame 30
  });

  it("is not offered where less than a third of the way to the hit would be heard", () => {
    // c1 starts the project: no riser can build into it, and no whoosh can come past.
    expect(cutSoundOps(sampleDoc(), "c1", "riser", genId)).toEqual({ ok: false, why: "early" });
    expect(cutSoundOps(sampleDoc(), "c1", "whoosh", genId)).toEqual({ ok: false, why: "early" });
    // An impact has nothing before its hit, so it fits anywhere.
    expect(added(sampleDoc(), "c1", "impact").clip).toMatchObject({ start: 0, in: 0 });
    const close = sampleDoc();
    close.tracks[0].clips = [video("c1", 0, 14), video("c2", 14, 30)];
    expect(cutSoundOps(close, "c2", "riser", genId)).toEqual({ ok: false, why: "early" }); // 14 of 43 frames
    close.tracks[0].clips = [video("c1", 0, 15), video("c2", 15, 30)];
    expect(cutSoundOps(close, "c2", "riser", genId).ok).toBe(true);
  });

  it("counts the anchor in the project's own frames", () => {
    const doc = { ...sampleDoc(), fps: 60 };
    // 0.26 s is 15 whole frames at 60 a second, and half a second is 30.
    expect(added(doc, "c2", "whoosh").clip).toMatchObject({ start: 15, duration: 30, in: 0 });
    // An impact's hit is a few milliseconds into its sound, under a frame at any rate, so it starts on the cut.
    expect(added(doc, "c2", "impact").clip).toMatchObject({ start: 30, in: 0 });
  });

  it("goes on an audio track with room, or a new one, and is not linked to the clip", () => {
    const doc = sampleDoc();
    const first = added(doc, "c2", "impact");
    expect(first.clip.group).toBeUndefined();
    expect(first.ops.map((op) => op.op)).toEqual(["add_clip"]);
    const busy = applyOps(doc, prepareOps(first.ops)).doc;
    const second = added(busy, "c2", "whoosh");
    expect(second.ops.map((op) => op.op)).toEqual(["add_track", "add_clip"]);
    expect(second.ops[0]).toMatchObject({ track: { kind: "audio", name: "Audio 2" } });
    expect(findClip(busy, "c2")!.clip.group).toBeUndefined();
  });

  it("has nothing to do for a clip that is not there, or a sound clip, and says when there is no room", () => {
    expect(cutSoundOps(sampleDoc(), "nope", "impact", genId)).toEqual({ ok: false, why: "nothing" });
    const doc = sampleDoc();
    doc.tracks[3].clips = [video("m1", 0, 300, { type: "audio", assetId: "song" })];
    expect(cutSoundOps(doc, "m1", "impact", genId)).toEqual({ ok: false, why: "nothing" });
    // The one audio track is taken at frame 30, and the project has every track it can hold.
    while (doc.tracks.length < LIMITS.tracksPerProject) doc.tracks.push({ id: `t${doc.tracks.length}`, kind: "text", name: `Text ${doc.tracks.length}`, muted: false, hidden: false, locked: false, clips: [] });
    expect(cutSoundOps(doc, "c2", "impact", genId)).toEqual({ ok: false, why: "room" });
  });
});

describe("Add sound here, from a clip's menu", () => {
  it("adds the sound as one change and selects it, leaving the clip as it was", () => {
    const store = makeStore();
    const before = findClip(store.getState().doc, "x2")!.clip;
    expect(addSoundAtCut(store, "x2", "whoosh")).toBe(true);
    const [id] = store.getState().selection.clipIds;
    expect(findClip(store.getState().doc, id)).toMatchObject({ track: { id: "a1" }, clip: { type: "audio", assetId: "sfx:whoosh-short", start: 83 } });
    expect(findClip(store.getState().doc, "x2")!.clip).toEqual(before);
    expect(store.getState().queue.map((edit) => edit.label)).toEqual(["add sound"]);
    store.getState().undo();
    expect(findClip(store.getState().doc, id)).toBeNull();
  });

  it("does nothing for a viewer, and says so when the project has no room", () => {
    const viewer = makeStore({ canEdit: false });
    expect(addSoundAtCut(viewer, "x2", "impact")).toBe(false);
    expect(viewer.getState().queue).toEqual([]);
    const doc = sampleDoc();
    doc.tracks[3].clips = [video("m1", 0, 300, { type: "audio", assetId: "song" })];
    while (doc.tracks.length < LIMITS.tracksPerProject) doc.tracks.push({ id: `t${doc.tracks.length}`, kind: "text", name: `Text ${doc.tracks.length}`, muted: false, hidden: false, locked: false, clips: [] });
    const full = makeStore({ doc });
    const notices = noticesOf(full);
    expect(addSoundAtCut(full, "c2", "impact")).toBe(false);
    expect(notices).toEqual([MESSAGES.noRoom]);
  });
});

describe("where a built-in sound clip's hit falls on the timeline", () => {
  const sound = (assetId: string, extra: Record<string, unknown> = {}) => video("s", 100, 30, { type: "audio", assetId, ...extra });
  it("is its anchor's whole frames in, less what is trimmed off its start, at its speed", () => {
    expect(soundHitFrame(sound("sfx:whoosh-short", { duration: 15 }), 30)).toBe(107); // 0.26 s: 7 frames
    expect(soundHitFrame(sound("sfx:whoosh-long", { in: 5 }), 30)).toBe(117); // 0.75 s: 22 frames, less 5
    expect(soundHitFrame(sound("sfx:whoosh-long", { speed: 2, duration: 18 }), 30)).toBe(111); // 22 frames of sound in 11
    expect(soundHitFrame(sound("sfx:whoosh-short"), 60)).toBe(115); // 15 frames at 60 a second
  });

  it("follows a keyed speed's curve, not the speed the clip waits with", () => {
    // Keyed at twice as recorded all along: 22 frames of sound in 11, as at speed 2.
    expect(soundHitFrame(sound("sfx:whoosh-long", { keyframes: { speed: [{ at: 0, value: 2 }] } }), 30)).toBe(111);
    // From as recorded to three times over 20 frames, straight: n + n²/20 frames of sound by frame n, 22 of them a
    // little past 13 frames in.
    expect(soundHitFrame(sound("sfx:whoosh-long", { keyframes: { speed: [{ at: 0, value: 1 }, { at: 20, value: 3 }] } }), 30)).toBe(113);
  });

  it("is none for a file's sound, a hit on the first frame, a drone, a clip played backward or a hit trimmed off", () => {
    expect(soundHitFrame(sound("song"), 30)).toBeNull();
    expect(soundHitFrame(sound("sfx:impact-hard"), 30)).toBeNull();
    expect(soundHitFrame(sound("sfx:drone-dark"), 30)).toBeNull();
    expect(soundHitFrame(sound("sfx:whoosh-long", { speed: -1 }), 30)).toBeNull();
    expect(soundHitFrame(sound("sfx:whoosh-long", { in: 22 }), 30)).toBeNull();
    expect(soundHitFrame(sound("sfx:riser-long", { duration: 60 }), 30)).toBeNull(); // its top is 118 frames in
    expect(soundHitFrame(video("x", 0, 30), 30)).toBeNull();
  });
});
